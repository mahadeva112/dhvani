// Heavy save bench: what editing the timing of a dub writes to disk in a
// project with a big video, a long dub and its bank. Each edit saves the
// project as the app does: the edit, then the dub rendered again (a new
// file), then its peaks. Run by bench/heavy-save.cjs in the app's own
// Electron, in a profile of its own; the app's projects are never touched.
import { deleteJobFromStorage, getAllJobsFromStorage, saveJobToStorage } from '../services/storageService';
import type { BatchJob } from '../types';

const MB = 1024 * 1024;
/** `mb` megabytes that do not compress, made a piece at a time. */
const noise = (mb: number, name?: string) => {
  const parts: BlobPart[] = [];
  for (let left = mb; left > 0; left -= 8) {
    const part = new Uint8Array(Math.min(8, left) * MB);
    for (let at = 0; at < part.length; at += 65536) crypto.getRandomValues(part.subarray(at, at + 65536));
    parts.push(part);
  }
  return name ? new File(parts, name, { type: 'video/mp4', lastModified: 1 }) : new Blob(parts, { type: 'audio/wav' });
};

const segments = Array.from({ length: 810 }, (_, i) => ({
  id: i + 1,
  startTime: i * 4,
  endTime: i * 4 + 3,
  originalText: `line ${i}`,
  targetText: `पंक्ति ${i}`,
  words: Array.from({ length: 10 }, (_, k) => ({ text: `w${k}`, start: i * 4 + k * 0.3, end: i * 4 + k * 0.3 + 0.2, type: 'word' })),
}));

/** How many files the storage holds for projects. */
const rows = () =>
  new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('DhvaniDB');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const count = open.result.transaction(['projectFiles']).objectStore('projectFiles').count();
      count.onsuccess = () => (open.result.close(), resolve(count.result));
    };
  });

const api = {
  /** Makes the project and saves it once; the files are in megabytes. */
  async make({ video, dub, bank }: { video: number; dub: number; bank: number }) {
    const job = {
      id: 'heavy',
      name: 'heavy',
      updatedAt: 1,
      file: noise(video, 'video.mp4'),
      syncedBlob: noise(dub),
      syncBankBlob: noise(bank),
      segments,
      syncEdits: {},
    } as unknown as BatchJob;
    (window as any).job = job;
    await saveJobToStorage(job);
    return true;
  },
  /** `edits` edits, `gap` ms apart; `renders` false when the dub is not rendered after each. */
  async edit({ edits, gap, dub, renders = true }: { edits: number; gap: number; dub: number; renders?: boolean }) {
    let job = (window as any).job as BatchJob;
    const made = Array.from({ length: renders ? edits : 1 }, () => noise(dub));
    await new Promise((r) => setTimeout(r, 1500));
    // The longest the page stood still, as a frame would feel it.
    let worst = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last - 10);
      last = now;
    }, 10);
    const saves: Promise<void>[] = [];
    const times: number[] = [];
    const save = (updates: Partial<BatchJob>) => {
      job = { ...job, ...updates, updatedAt: job.updatedAt + 1 };
      const t0 = performance.now();
      saves.push(saveJobToStorage(job).then(() => void times.push(performance.now() - t0)));
    };
    for (let n = 0; n < edits; n++) {
      save({ syncEdits: { [n]: { parts: [] } } as any });
      await new Promise((r) => setTimeout(r, gap / 2));
      if (renders || n === edits - 1) {
        save({ syncedBlob: made[renders ? n : 0] });
        save({ lastStep: 3 });
      }
      await new Promise((r) => setTimeout(r, gap / 2));
    }
    const typed = performance.now();
    await Promise.all(saves);
    clearInterval(beat);
    (window as any).job = job;
    times.sort((a, b) => a - b);
    return { saves: times.length, medianMs: Math.round(times[times.length >> 1]), slowestMs: Math.round(times[times.length - 1]), stillWritingMs: Math.round(performance.now() - typed), pageStoodStillMs: Math.round(worst) };
  },
  /** Opens the project as it is on disk, as a restart does. */
  async open() {
    const { jobs, unreadable } = await getAllJobsFromStorage();
    (window as any).job = jobs.find((j) => j.id === 'heavy');
    return { projects: jobs.length, unreadable: unreadable.length };
  },
  /** The first bytes of the hashes of the project's files, to know them again after a restart. */
  async hashes() {
    const job = (window as any).job as BatchJob;
    const out: string[] = [];
    for (const blob of [job.file, job.syncBankBlob!]) out.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))).slice(0, 6).join('.'));
    return out.join(' ');
  },
  /** A clip taken away, saved, and brought back by Undo: its file was let go on disk meanwhile. */
  async undoClip() {
    const with_ = { ...((window as any).job as BatchJob), videoInserts: [{ id: 'c', file: noise(5, 'clip.mp4') }] } as unknown as BatchJob;
    await saveJobToStorage(with_);
    const rowsWith = await rows();
    await saveJobToStorage({ ...with_, videoInserts: null });
    const rowsWithout = await rows();
    await saveJobToStorage(with_);
    const back = (await getAllJobsFromStorage()).jobs.find((j) => j.id === 'heavy')!;
    const clip = back.videoInserts![0].file;
    const a = new Uint8Array(await clip.arrayBuffer());
    const b = new Uint8Array(await with_.videoInserts![0].file.arrayBuffer());
    await saveJobToStorage((window as any).job);
    return { rowsWith, rowsWithout, clipBack: clip.name === 'clip.mp4' && a.length === b.length && a.every((v, i) => v === b[i]) };
  },
  /** A save with a file in it that is no longer on the disk (window.gone). */
  async saveGone() {
    const job = { ...((window as any).job as BatchJob), videoInserts: [{ id: 'g', file: (window as any).gone }], syncEdits: { lost: { parts: [] } } } as unknown as BatchJob;
    const file = (window as any).gone as File;
    const here = await file.arrayBuffer().then((b) => `${b.byteLength} bytes`, (err) => err.name);
    const saved = await saveJobToStorage(job).then(() => 'SAVED', (err) => `refused: ${err?.name} ${err?.message}`);
    const back = (await getAllJobsFromStorage()).jobs.find((j) => j.id === 'heavy');
    const clip = back?.videoInserts?.[0]?.file;
    const onDisk = clip ? await clip.arrayBuffer().then((b) => `${b.byteLength} bytes`, (err) => err.name) : 'no clip';
    return JSON.stringify({ size: file.size, readableNow: here, saved, clipOnDisk: onDisk });
  },
  /** Deleted while saves of it wait. */
  async deleteWhileSaving() {
    const job = (window as any).job as BatchJob;
    for (let n = 0; n < 5; n++) void saveJobToStorage({ ...job, syncedBlob: noise(5), updatedAt: n });
    await deleteJobFromStorage('heavy');
    await new Promise((r) => setTimeout(r, 1500));
    return { projects: (await getAllJobsFromStorage()).jobs.length, rows: await rows() };
  },
  /** Saves new dubs one after another, without end: for the bench to be killed in the middle. */
  async saveOn(dub: number) {
    let job = (window as any).job as BatchJob;
    for (let n = 0; ; n++) await saveJobToStorage((job = { ...job, syncedBlob: noise(dub), updatedAt: n } as BatchJob));
  },
  /** Reads the project back and compares its files, byte for byte, with the ones in memory. */
  async check() {
    const job = (window as any).job as BatchJob;
    const back = (await getAllJobsFromStorage()).jobs.find((j) => j.id === 'heavy');
    const hash = async (b: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).slice(0, 8).join();
    const same: Record<string, boolean> = {};
    for (const key of ['file', 'syncedBlob', 'syncBankBlob'] as const) same[key] = Boolean(back?.[key]) && (await hash(back![key]!)) === (await hash(job[key]!));
    return { ...same, name: back?.file?.name === 'video.mp4', edits: JSON.stringify(back?.syncEdits) === JSON.stringify(job.syncEdits), lines: back?.segments.length };
  },
  remove: () => deleteJobFromStorage('heavy').then(() => true),
};
(window as any).heavy = api;

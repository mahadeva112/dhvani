import { useSyncExternalStore } from 'react';
import { apiGet, apiJson, apiPutBlobWithProgress } from './apiClient.ts';
import { parseMediaLink } from '../server/lib/mediaLink.js';
import type { FolderInfo, VideoInfo } from './linkImport';

/**
 * "Dub many": what the window shows. The work is on the backend
 * (server/lib/batchDub.js); here are the files and languages before the start,
 * the batch as the backend last told it, and the calls between them. All of it
 * outlives the window, so closing it loses nothing.
 */

export type BatchDubState = 'wait' | 'translating' | 'ask' | 'queued' | 'voicing' | 'fitting' | 'checking' | 'writing' | 'done' | 'fail' | 'skip';

/** A line of a finished dub for a person to hear. */
export interface BatchFlag {
  key: string;
  why: string;
  at: number;
  from: number;
  to: number;
  dubFrom: number | null;
  dubTo: number | null;
  source: string;
  dub: string;
  /** How it would be read again; null when it can't be here. */
  read: 'same' | 'faster' | 'slower' | null;
  reads?: number;
  ok: boolean;
}

export interface BatchDub {
  id: string;
  fileId: string;
  language: string;
  state: BatchDubState;
  progress: number;
  count: [number, number] | null;
  voices: Record<string, string> | null;
  /** Lines in sync, per cent. */
  fit: number | null;
  flags: BatchFlag[];
  error: string | null;
  errorCode: string | null;
  failedAt: string | null;
  note: string | null;
  busy: string | null;
  folder: string | null;
  files: string[];
  needsProject: boolean;
  projectId: string | null;
}

export interface BatchFile {
  id: string;
  name: string;
  isVideo: boolean;
  duration: number;
  state: 'wait' | 'now' | 'done' | 'fail';
  progress: number;
  lines: number | null;
  speakers: number | null;
  chars: number | null;
  error: string | null;
}

export type FileKind = 'mp4' | 'wav' | 'srt' | 'project';

export interface Batch {
  id: string;
  startedAt: number;
  paused: boolean;
  over: boolean;
  spent: number;
  lanes: number;
  options: { ask: boolean; retake: boolean; limit: number | null; kinds: FileKind[]; creditFactor: number };
  files: BatchFile[];
  dubs: BatchDub[];
}

/** A file picked for the next batch. */
export interface DraftFile {
  id: string;
  name: string;
  isVideo: boolean;
  /** Where it is on this computer; null while it is still on its way. */
  path: string | null;
  duration: number;
  /** On its way: how much is in, and what is being done. */
  coming: { share: number | null; what: string } | null;
  error: string | null;
}

/** What is asked for, kept for next time. */
export interface BatchSetup {
  languages: string[];
  ask: boolean;
  retake: boolean;
  /** The user's own limit; null: a little over the estimate. */
  limit: number | null;
  kinds: FileKind[];
  /** The user picks the voices of men and women; otherwise Dhvani does. */
  pickVoices: boolean;
  men: string | null;
  women: string | null;
}

/* ---------- Rules (tested) ---------- */

/** Characters spoken in a minute, about, and what a dub reads for each: its own length and the lines read twice. */
const CHARS_PER_MINUTE = 900;
const CREDITS_PER_CHAR = 1.5;
const RETAKE_SHARE = 0.1;

/** Credits one dub of a file takes, about. */
export const dubCredits = (seconds: number, { retake, factor = 1 }: { retake: boolean; factor?: number }) =>
  Math.round((Math.max(0, seconds) / 60) * CHARS_PER_MINUTE * CREDITS_PER_CHAR * factor * (retake ? 1 + RETAKE_SHARE : 1));

/** Minutes one dub takes on its own, about. */
export const dubMinutes = (seconds: number) => (Math.max(0, seconds) / 60) * 0.9 + 2;

/** The limit set when the user gives none: a quarter over the estimate, rounded up. */
export const usualLimit = (credits: number) => Math.max(1000, Math.ceil((credits * 1.25) / 1000) * 1000);

const STARTS: Record<BatchDubState, [number, number]> = {
  wait: [0, 0],
  translating: [0, 0.25],
  ask: [0.25, 0],
  queued: [0.25, 0],
  voicing: [0.25, 0.5],
  fitting: [0.75, 0.12],
  checking: [0.87, 0.06],
  writing: [0.93, 0.07],
  done: [1, 0],
  fail: [1, 0],
  skip: [1, 0],
};

/** How far one dub is, 0 to 1. */
export const dubShare = (dub: Pick<BatchDub, 'state' | 'progress'>) => {
  const [from, span] = STARTS[dub.state];
  return from + span * Math.min(1, Math.max(0, dub.progress));
};

export const flagsLeft = (dub: Pick<BatchDub, 'flags'>) => dub.flags.filter((f) => !f.ok);

/** The batch in numbers: for the window's foot and the header's chip. */
export const batchSummary = (batch: Batch) => {
  const seconds = new Map(batch.files.map((f) => [f.id, f.duration]));
  const live = batch.dubs.filter((d) => d.state !== 'skip');
  const weight = (d: BatchDub) => dubMinutes(seconds.get(d.fileId) ?? 0);
  const whole = live.reduce((sum, d) => sum + weight(d), 0);
  const count = (...states: BatchDubState[]) => batch.dubs.filter((d) => states.includes(d.state)).length;
  return {
    total: live.length,
    ready: count('done'),
    failed: count('fail'),
    asking: count('ask'),
    voicing: count('voicing'),
    translating: count('translating'),
    waiting: count('wait', 'queued'),
    finishing: count('fitting', 'checking', 'writing'),
    toHear: batch.dubs.reduce((sum, d) => sum + flagsLeft(d).length, 0),
    share: whole > 0 ? live.reduce((sum, d) => sum + dubShare(d) * weight(d), 0) / whole : 0,
    minutesLeft: live.reduce((sum, d) => sum + (1 - dubShare(d)) * weight(d), 0) / Math.max(1, batch.lanes),
  };
};

/** "45 min", "1 h 15 min": to the nearest five past ten. */
export const minutesText = (minutes: number) => {
  const m = minutes < 10 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

export const clockText = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const minutes = `${Math.floor((s % 3600) / 60)}`;
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:${minutes.padStart(2, '0')}` : minutes}:${String(s % 60).padStart(2, '0')}`;
};

/* ---------- The store ---------- */

export interface BatchStore {
  open: boolean;
  batch: Batch | null;
  /** The backend has answered at least once. */
  known: boolean;
  drafts: DraftFile[];
  setup: BatchSetup;
  /** Draft file and language pairs not to be made: `${draft.id}:${language}`. */
  off: string[];
  problem: string | null;
}

const SETUP_KEY = 'dhvani_dub_many';
const FIRST: BatchSetup = { languages: ['Hindi'], ask: false, retake: true, limit: null, kinds: ['mp4', 'wav', 'srt', 'project'], pickVoices: false, men: null, women: null };
const readSetup = (): BatchSetup => {
  try {
    const kept = JSON.parse(localStorage.getItem(SETUP_KEY) || '{}');
    // A credit limit belongs to one batch: the next is given its own.
    return { ...FIRST, ...kept, limit: null };
  } catch {
    return FIRST;
  }
};

let store: BatchStore = { open: false, batch: null, known: false, drafts: [], setup: readSetup(), off: [], problem: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<BatchStore>) => {
  store = { ...store, ...patch };
  listeners.forEach((l) => l());
};
export const batchStore = () => store;
export const useBatchStore = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    batchStore
  );

export const openBatchWindow = () => {
  set({ open: true, problem: null });
  void refreshBatch();
};
export const closeBatchWindow = () => set({ open: false });
export const clearBatchProblem = () => set({ problem: null });

export const changeSetup = (patch: Partial<BatchSetup>) => {
  const setup = { ...store.setup, ...patch };
  set({ setup });
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch {
    // Storage refused: asked again next time.
  }
};
export const togglePair = (draft: string, language: string) => {
  const key = `${draft}:${language}`;
  set({ off: store.off.includes(key) ? store.off.filter((k) => k !== key) : [...store.off, key] });
};

const said = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/* ---------- The batch on the backend ---------- */

let asked = 0;
let shown = 0;
/** Answers come back out of order now and then: only a newer one is taken. */
const take = async (call: () => Promise<{ batch: Batch | null }>) => {
  const mine = ++asked;
  const { batch } = await call();
  if (mine > shown) {
    shown = mine;
    set({ batch, known: true });
  }
  return batch;
};

export const refreshBatch = () => take(() => apiGet('/batch', { retry: false })).catch(() => null);

/** Asks how far it is while there is something to follow; answers how to stop. */
export const followBatch = () => {
  let timer = 0;
  let live = true;
  const tick = async () => {
    await refreshBatch();
    if (!live) return;
    const { batch } = store;
    const busy = batch && (!batch.over || batch.dubs.some((d) => d.busy));
    timer = window.setTimeout(tick, busy && !batch.paused ? 1000 : busy ? 3000 : 15000);
  };
  void tick();
  return () => {
    live = false;
    window.clearTimeout(timer);
  };
};

/** A change the user asked for: what the backend refuses is said in the window. */
const act = async (path: string, body: unknown = {}, method: 'POST' | 'DELETE' = 'POST') => {
  set({ problem: null });
  try {
    return await take(() => apiJson<{ batch: Batch | null }>(path, { method, body }));
  } catch (err) {
    set({ problem: said(err) });
    void refreshBatch();
    return null;
  }
};

const dubPath = (id: string, rest: string) => `/batch/dubs/${encodeURIComponent(id)}/${rest}`;
export const pauseBatch = () => act('/batch/pause');
export const resumeBatch = () => act('/batch/resume');
export const allowDubs = (ids?: string[]) => act('/batch/allow', ids ? { ids } : {});
export const raiseLimit = (limit: number) => act('/batch/limit', { limit });
export const skipDub = (id: string) => act(dubPath(id, 'skip'));
export const retryDub = (id: string) => act(dubPath(id, 'retry'));
export const soundsRight = (id: string, key: string) => act(dubPath(id, 'right'), { key });
export const readLineAgain = (id: string, key: string) => {
  const pending = act(dubPath(id, 'read'), { key });
  // It takes a while: the line shows it is being read.
  window.setTimeout(() => void refreshBatch(), 300);
  return pending;
};
export const markOpened = (id: string, projectId: string) => act(dubPath(id, 'opened'), { projectId });
export const revealDub = (id: string) => act2(() => apiJson(dubPath(id, 'reveal'), { body: {} }));
const act2 = async (call: () => Promise<unknown>) => {
  set({ problem: null });
  await call().catch((err) => set({ problem: said(err) }));
};
/** Lets go of the batch (its files stay), with the window back at picking. */
export const clearBatch = async () => {
  await act('/batch', {}, 'DELETE');
  set({ drafts: [], off: [] });
};

export const clipUrl = (id: string, of: 'original' | 'dub', from: number, to: number, nth = 0) => `/api${dubPath(id, 'clip')}?of=${of}&from=${from.toFixed(2)}&to=${to.toFixed(2)}&n=${nth}`;

export interface BatchWords {
  lines: { id: string; start: number; speaker: string; source: string; dub: string }[];
}
export const readWords = (id: string) => apiGet<BatchWords>(dubPath(id, 'words'));
export const saveWords = (id: string, words: Record<string, string>) => apiJson<BatchWords>(dubPath(id, 'words'), { method: 'PUT', body: { words } });

/* ---------- Files for the next batch ---------- */

interface Described {
  path: string;
  name: string;
  isVideo: boolean;
  duration: number;
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const stops = new Map<string, () => void>();
const patchDraft = (id: string, patch: Partial<DraftFile>) => set({ drafts: store.drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)) });
const here = (id: string) => store.drafts.some((d) => d.id === id);
const addDraft = (draft: Partial<DraftFile>) => {
  const made: DraftFile = { id: newId(), name: '', isVideo: false, path: null, duration: 0, coming: { share: null, what: 'Reading' }, error: null, ...draft };
  set({ drafts: [...store.drafts, made] });
  return made.id;
};
const arrived = (id: string, file: Described) => {
  // The same file twice would only be paid for twice.
  if (store.drafts.some((d) => d.id !== id && d.path === file.path)) return dropDraft(id);
  patchDraft(id, { ...file, coming: null, error: file.duration > 0 ? null : 'Its length could not be read' });
};

const stem = (name: string) => name.replace(/\.[^.]+$/, '');
const looksVideo = (file: File) => file.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(file.name);

type DesktopFiles = { pathOf?: (file: File) => string | null };
/** Where the desktop app says a picked file is; null in a browser, where the file itself is sent. */
const placeOf = (file: File) => {
  try {
    return (window as unknown as { dhvaniFiles?: DesktopFiles }).dhvaniFiles?.pathOf?.(file) || null;
  } catch {
    return null;
  }
};

let sending = Promise.resolve();
/** Files picked or dropped: read where they are, or sent one after another. */
export const addFiles = (files: Iterable<File>) => {
  for (const file of files) {
    const place = placeOf(file);
    const id = addDraft({ name: stem(file.name), isVideo: looksVideo(file) });
    const failed = (err: unknown) => here(id) && patchDraft(id, { coming: null, error: said(err) });
    if (place) {
      void apiJson<Described>('/batch/files', { body: { path: place } }).then((d) => here(id) && arrived(id, d), failed);
      continue;
    }
    const stop = new AbortController();
    stops.set(id, () => stop.abort());
    sending = sending
      .then(async () => {
        if (!here(id)) return;
        const made = await apiPutBlobWithProgress<Described>(`/batch/upload?name=${encodeURIComponent(file.name)}`, file, {
          signal: stop.signal,
          onProgress: (sent, total) => patchDraft(id, { coming: { share: total ? sent / total : null, what: 'Copying' } }),
        });
        if (here(id)) arrived(id, made);
      })
      .catch(failed)
      .finally(() => stops.delete(id));
  }
};

export const dropDraft = (id: string) => {
  stops.get(id)?.();
  stops.delete(id);
  // A copy sent to the backend goes with it; a file read where it is on the computer is never touched there.
  const place = store.drafts.find((d) => d.id === id)?.path;
  if (place) void apiJson('/batch/upload/drop', { body: { path: place } }).catch(() => {});
  set({ drafts: store.drafts.filter((d) => d.id !== id), off: store.off.filter((k) => !k.startsWith(`${id}:`)) });
};

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const MOST_PICTURE = 1080;

const fetchLink = async (id: string, url: string, info: VideoInfo) => {
  // 1080p, or the next one down.
  const choice = info.choices.find((c) => Number(c.id) > 0 && Number(c.id) <= MOST_PICTURE) ?? info.choices[0];
  patchDraft(id, { name: info.title, duration: info.seconds || 0, isVideo: true, coming: { share: 0, what: 'Downloading' } });
  const { id: job } = await apiJson<{ id: string }>('/link/jobs', { body: { url, format: choice.format, bytes: choice.bytes, title: info.title, ext: choice.ext } });
  const drop = () => void fetch(`/api/link/jobs/${job}`, { method: 'DELETE' }).catch(() => {});
  stops.set(id, drop);
  try {
    for (;;) {
      if (!here(id)) return;
      const now = await apiGet<{ state: string; got: number; total: number; error: string | null }>(`/link/jobs/${job}`);
      if (now.state === 'stopped') throw new Error(now.error || 'The download stopped.');
      if (now.state === 'done') break;
      patchDraft(id, { coming: { share: now.total ? now.got / now.total : null, what: 'Downloading' } });
      await pause(800);
    }
    patchDraft(id, { coming: { share: 1, what: 'Opening' } });
    const made = await apiJson<Described>('/batch/link', { body: { id: job } });
    stops.delete(id);
    if (here(id)) arrived(id, made);
  } catch (err) {
    drop();
    throw err;
  }
};

/** A YouTube or Drive link; a Drive folder brings every audio and video in it. False when it is no such link. */
export const addLink = (raw: string): boolean => {
  const url = raw.trim();
  if (!parseMediaLink(url)) return false;
  const one = async (id: string, link: string) => {
    try {
      const info = await apiJson<VideoInfo | FolderInfo>('/link/info', { body: { url: link } });
      if (!here(id)) return;
      if (info.kind !== 'folder') return await fetchLink(id, link, info);
      const files = info.files.filter((f) => !f.folder);
      if (!files.length) throw new Error('No audio or video in this folder');
      dropDraft(id);
      for (const f of files) await one(addDraft({ name: stem(f.name), coming: { share: null, what: 'Reading the link' } }), f.link);
    } catch (err) {
      if (here(id)) patchDraft(id, { coming: null, error: said(err) });
    }
  };
  void one(addDraft({ name: url.replace(/^https?:\/\/(www\.)?/, ''), coming: { share: null, what: 'Reading the link' } }), url);
  return true;
};

/** The dubs the picked files and languages make. */
export const plannedDubs = ({ drafts, setup, off }: Pick<BatchStore, 'drafts' | 'setup' | 'off'>) =>
  drafts.filter((d) => !d.error).flatMap((draft) => setup.languages.filter((l) => !off.includes(`${draft.id}:${l}`)).map((language) => ({ draft, language })));

export interface StartWith {
  mainVoice: string | null;
  modelId: string;
  creditFactor: number;
  limit: number;
  /** Voices of the user's last dubs, by language, the latest first. */
  used: Record<string, string[]>;
}

export const startBatch = async (given: StartWith) => {
  const { setup, drafts } = store;
  const planned = plannedDubs(store);
  const files = drafts.flatMap((d) => {
    const languages = planned.filter((p) => p.draft.id === d.id).map((p) => p.language);
    return d.path && languages.length ? [{ path: d.path, languages }] : [];
  });
  const { ask, retake, kinds, pickVoices, men, women } = setup;
  return act('/batch/start', { files, options: { ...given, ask, retake, kinds, ...(pickVoices && { men, women }) } });
};

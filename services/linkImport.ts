import { useSyncExternalStore } from 'react';
import { apiGet, apiJson, DhvaniApiError } from './apiClient.ts';
import { badLinkMessage, mediaTypeOf, parseMediaLink } from '../server/lib/mediaLink.js';

/*
 * The link on the first page (Mock A of docs/link-import-mocks.html,
 * 2026-12-23): what it holds, its download, and the file handed over as one
 * dropped there. Kept outside the page, so the download goes on while another
 * project is open; the card is there again on the way back.
 */

export interface LinkChoice {
  id: string;
  label: string;
  format: string;
  bytes: number;
  ext: string;
}
export interface VideoInfo {
  kind: 'youtube' | 'drive';
  title: string;
  by: string;
  seconds: number;
  thumb: string | null;
  choices: LinkChoice[];
}
export interface FolderInfo {
  kind: 'folder';
  title: string;
  by: string;
  files: { name: string; folder: boolean; link: string }[];
  others: number;
}

export type LinkItem = { url: string; source: 'youtube' | 'drive'; back: LinkItem | null } & (
  | { phase: 'reading'; firstTime: boolean }
  | { phase: 'refused'; message: string; code: string }
  | { phase: 'folder'; info: FolderInfo }
  | { phase: 'found'; info: VideoInfo; quality: string; problem?: string }
  | {
      phase: 'download';
      info: VideoInfo;
      quality: string;
      jobId: string;
      got: number;
      total: number;
      /** Seconds left, once the speed is known. */
      left: number | null;
      step: 'coming' | 'joining' | 'opening';
      /** Cut short: why. Continue goes on from there. */
      stopped: string | null;
    }
  | { phase: 'ready'; info: VideoInfo; quality: string; file: File; handed: boolean }
);

export interface LinkState {
  item: LinkItem | null;
  /** Transcribe as soon as the file is in. */
  auto: boolean;
  /** A link that cannot be used, said under the field. */
  error: string | null;
}

const AUTO_KEY = 'dhvani_link_transcribe';
const QUALITY_KEY = 'dhvani_link_quality';
const kept = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage refused (a private window): asked again next time.
  }
};

let state: LinkState = { item: null, auto: kept(AUTO_KEY) !== '0', error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<LinkState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const linkState = () => state;
export const useLinkImport = () => useSyncExternalStore(subscribe, linkState);

/** Counts up with every link taken or dropped, so a late answer for an earlier one is not shown. */
let turn = 0;

const said = (err: unknown) => (err instanceof Error && err.message ? err.message : 'The link could not be read.');
const codeOf = (err: unknown) => (err instanceof DhvaniApiError ? err.code : '');

/** The size picked last time, else 1080p; where there is none, the next one down, else the smallest picture. */
export const startQuality = (choices: LinkChoice[], wanted: string | null): string => {
  if (choices.some((c) => c.id === wanted)) return wanted!;
  const pictures = choices.filter((c) => Number(c.id) > 0);
  const most = Number(wanted) > 0 ? Number(wanted) : 1080;
  return (pictures.find((c) => Number(c.id) <= most) ?? pictures[pictures.length - 1] ?? choices[0]).id;
};

/** Reads a pasted or typed link. False when it is not one, which is said under the field. */
export const takeLink = (raw: string, back: LinkItem | null = null): boolean => {
  const link = parseMediaLink(raw);
  if (!link) {
    if (raw.trim()) set({ error: badLinkMessage(raw) });
    return false;
  }
  const mine = ++turn;
  const base = { url: raw.trim(), source: link.kind === 'youtube' ? ('youtube' as const) : ('drive' as const), back };
  set({ error: null, item: { ...base, phase: 'reading', firstTime: false } });
  void (async () => {
    try {
      if (link.kind === 'youtube') {
        // The first time, the part that reads YouTube is downloaded; say so, as it takes longer.
        const { ready } = await apiGet<{ ready: boolean }>('/link/tool');
        if (mine !== turn) return;
        if (!ready) set({ item: { ...base, phase: 'reading', firstTime: true } });
      }
      const info = await apiJson<VideoInfo | FolderInfo>('/link/info', { body: { url: base.url } });
      if (mine !== turn) return;
      set({ item: info.kind === 'folder' ? { ...base, phase: 'folder', info } : { ...base, phase: 'found', info, quality: startQuality(info.choices, kept(QUALITY_KEY)) } });
    } catch (err) {
      if (mine === turn) set({ item: { ...base, phase: 'refused', message: said(err), code: codeOf(err) } });
    }
  })();
  return true;
};

export const clearLinkError = () => state.error && set({ error: null });

export const setLinkAuto = (auto: boolean) => {
  keep(AUTO_KEY, auto ? '1' : '0');
  set({ auto });
};

export const setLinkQuality = (quality: string) => {
  if (state.item?.phase !== 'found') return;
  keep(QUALITY_KEY, quality);
  set({ item: { ...state.item, quality } });
};

const dropJob = (id: string) => void fetch(`/api/link/jobs/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {});

/** Cancel or Stop: back to the folder it was picked from, or to the empty drop area. */
export const dropLink = () => {
  const item = state.item;
  turn += 1;
  if (item?.phase === 'download') dropJob(item.jobId);
  set({ item: item?.back ?? null, error: null });
};

/** The file became a project: the first page starts afresh next time. */
export const linkFileOpened = (file: File) => {
  if (state.item?.phase === 'ready' && state.item.file === file) set({ item: null, error: null });
};

/** The page handed the file on (or did again, on Open). */
export const linkFileHanded = () => {
  if (state.item?.phase === 'ready' && !state.item.handed) set({ item: { ...state.item, handed: true } });
};

interface JobState {
  state: 'running' | 'stopped' | 'done';
  joining: boolean;
  got: number;
  total: number;
  left: number | null;
  error: string | null;
  name: string;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const follow = async (mine: number, jobId: string) => {
  let misses = 0;
  const now = () => (mine === turn && state.item?.phase === 'download' ? state.item : null);
  while (now()) {
    let job: JobState;
    try {
      job = await apiGet<JobState>(`/link/jobs/${jobId}`);
      misses = 0;
    } catch (err) {
      const item = now();
      if (!item) return;
      // The engine started again and forgot it: the video is asked for afresh.
      if (codeOf(err) === 'download_gone') {
        const { phase: _p, jobId: _j, got: _g, total: _t, left: _l, step: _s, stopped: _x, ...found } = item;
        return set({ item: { ...found, phase: 'found', problem: 'The download was lost. Start it again.' } });
      }
      if (++misses > 20) return set({ item: { ...item, stopped: said(err) } });
      await pause(1500);
      continue;
    }
    const item = now();
    if (!item) return;
    if (job.state === 'stopped') return set({ item: { ...item, got: job.got, total: job.total, left: null, stopped: job.error || 'The download stopped.' } });
    if (job.state === 'done') {
      set({ item: { ...item, got: job.total, total: job.total, left: null, step: 'opening' } });
      try {
        const res = await fetch(`/api/link/jobs/${jobId}/file`);
        if (!res.ok) throw new Error('The downloaded file could not be read.');
        const blob = await res.blob();
        const last = now();
        if (!last) return;
        dropJob(jobId);
        const { phase: _p, jobId: _j, got: _g, total: _t, left: _l, step: _s, stopped: _x, ...found } = last;
        set({ item: { ...found, phase: 'ready', file: new File([blob], job.name, { type: mediaTypeOf(job.name) || blob.type }), handed: false } });
      } catch (err) {
        const last = now();
        // The file is still there: Continue reads it again.
        if (last) set({ item: { ...last, stopped: err instanceof TypeError ? 'The downloaded file could not be read. The disk may be full.' : said(err) } });
      }
      return;
    }
    set({ item: { ...item, got: job.got, total: job.total, left: job.left, step: job.joining ? 'joining' : 'coming' } });
    await pause(600);
  }
};

export const startLinkDownload = async () => {
  const item = state.item;
  if (item?.phase !== 'found') return;
  const choice = item.info.choices.find((c) => c.id === item.quality) ?? item.info.choices[0];
  const mine = ++turn;
  const { phase: _phase, problem: _problem, ...rest } = item;
  try {
    const { id } = await apiJson<{ id: string }>('/link/jobs', {
      body: { url: item.url, format: choice.format, bytes: choice.bytes, title: item.info.title, ext: choice.ext },
    });
    // Cancelled while it was being started.
    if (mine !== turn) return dropJob(id);
    set({ item: { ...rest, phase: 'download', jobId: id, got: 0, total: choice.bytes, left: null, step: 'coming', stopped: null } });
    void follow(mine, id);
  } catch (err) {
    if (mine === turn) set({ item: { ...item, problem: said(err) } });
  }
};

/** Continue, after a download was cut short. */
export const resumeLinkDownload = async () => {
  const item = state.item;
  if (item?.phase !== 'download') return;
  const mine = ++turn;
  set({ item: { ...item, stopped: null, left: null, step: 'coming' } });
  await apiJson(`/link/jobs/${item.jobId}/resume`, { body: {} }).catch(() => {});
  void follow(mine, item.jobId);
};

// The page going away takes its download with it.
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => {
    if (state.item?.phase === 'download') dropJob(state.item.jobId);
  });

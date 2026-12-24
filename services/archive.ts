import { useSyncExternalStore } from 'react';
import { DhvaniApiError, apiJson, apiPutBlob } from './apiClient';
import { categoryById, languageCode, tryBuildArchive } from '../server/lib/archiveNamer.js';
import type { BatchJob } from '../types';
import { setArchiveSaver, type ArchiveRole } from './saveFile';

/*
 * Archive (Mock A + C, 2026-12-12): a project can carry its ILP archive name
 * (built by server/lib/archiveNamer.js, the Namer's rules) and a folder the
 * archive goes in. While it is on, every export that knows its role (a voice,
 * the script, the subtitles, the MP4, the project) is written straight into
 * root\<archive name>\<its folder>\<its name> instead of asking where. A file
 * already there is never written over unless the user says Replace.
 */

/** What an export is, in the archive: decides its folder and name. */
export type { ArchiveRole };

/** Kept with the project (BatchJob.archive). */
export interface ProjectArchive {
  /** Exports go to the archive; off asks where to save, as always. */
  on: boolean;
  category: string;
  /** The Namer's fields: channel, lang, video_id, title, date… */
  fields: Record<string, string>;
  /** The folder the archive folder is made in (E:\ILP_Archive). */
  root: string;
  /** The link pasted, as pasted. */
  link?: string;
}

export interface ArchiveFile {
  role: ArchiveRole;
  label: string;
  name: string;
  folder: string;
  mandatory: boolean;
}

export interface ArchivePlan {
  /** The archive folder's name, or null while a field is missing. */
  folder: string | null;
  /** Why it can't be built yet. */
  error: string | null;
  segments: { kind: 'part' | 'sep'; label: string; text: string; field: string | null; flag: 'error' | 'warning' | null }[];
  issues: { level: 'error' | 'warning'; message: string; rule: string }[];
  /** root\folder, or null. */
  target: string | null;
  files: ArchiveFile[];
  nas: { path: string; label: string } | null;
  /** On, named, legal and with a folder to go in: exports go there. */
  active: boolean;
}

const sepOf = (root: string) => (root.includes('/') && !root.includes('\\') ? '/' : '\\');
export const joinPath = (...parts: string[]) => {
  const first = parts[0] || '';
  const s = sepOf(first);
  return parts
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') : p.replace(/^[\\/]+|[\\/]+$/g, '')))
    .join(s);
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const thisMonth = () => today().slice(0, 7);

const ROOT_KEY = 'dhvani.archiveRoot';
export const lastRoot = () => {
  try {
    return localStorage.getItem(ROOT_KEY) || '';
  } catch {
    return '';
  }
};
export const keepRoot = (root: string) => {
  try {
    if (root) localStorage.setItem(ROOT_KEY, root);
  } catch {
    /* the next project starts empty */
  }
};

/** A first archive for a project: #1 Dubbed YouTube in its dub language, dated today. Off until the user turns it on. */
export const newArchive = (job: BatchJob | null, root = lastRoot()): ProjectArchive => ({
  on: false,
  category: 'dubbed_yt',
  fields: { channel: 'SGYT', lang: languageCode(job?.language) || '', date: today(), month: thisMonth(), satsang_kind: 'video' },
  root,
});

/** The defaults a category's fields start from, over what is set. */
export const withCategory = (archive: ProjectArchive, category: string): ProjectArchive => {
  const cat = categoryById(category);
  const fields = { ...archive.fields };
  for (const f of cat?.fields ?? []) if (f.default && !fields[f.key]) fields[f.key] = f.default;
  // A channel from another category does not carry over.
  const channelField = cat?.fields.find((f: { key: string }) => f.key === 'channel') as { default?: string } | undefined;
  if (channelField?.default) fields.channel = channelField.default;
  return { ...archive, category, fields };
};

/** How many voices the dub has: one per speaker's track. */
export const voiceCount = (job: BatchJob | null) => Math.max(1, job?.syncedStems?.length || job?.dubStems?.length || 1);

/** Everything the window and the exports need, worked out from the project's archive. */
export const planArchive = (archive: ProjectArchive | null | undefined, voices = 1): ArchivePlan => {
  const empty: ArchivePlan = { folder: null, error: null, segments: [], issues: [], target: null, files: [], nas: null, active: false };
  if (!archive) return empty;
  const { result, error } = tryBuildArchive(archive.category, archive.fields, { voices });
  if (!result) return { ...empty, error };
  const target = archive.root.trim() ? joinPath(archive.root.trim(), result.folder) : null;
  return {
    folder: result.folder,
    error: null,
    segments: result.segments,
    issues: result.issues,
    target,
    files: result.files as ArchiveFile[],
    nas: result.nas,
    active: Boolean(archive.on && target && result.ok && result.files.length),
  };
};

/* --------------------------------------------- the open project's archive */

interface ArchiveState {
  jobId: string | null;
  archive: ProjectArchive | null;
  voices: number;
  plan: ArchivePlan;
}

let state: ArchiveState = { jobId: null, archive: null, voices: 1, plan: planArchive(null) };
let change: ((next: ProjectArchive | null) => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** App tells which project is open and how to change its archive. */
export const setArchiveProject = (jobId: string | null, archive: ProjectArchive | null | undefined, voices: number, onChange: (next: ProjectArchive | null) => void) => {
  change = onChange;
  if (state.jobId === jobId && state.archive === (archive ?? null) && state.voices === voices) return;
  state = { jobId, archive: archive ?? null, voices, plan: planArchive(archive, voices) };
  emit();
};

export const updateArchive = (next: ProjectArchive | null) => {
  if (next?.root) keepRoot(next.root);
  change?.(next);
};

export const useArchive = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );

export const archiveState = () => state;

/** The archive file for a role, while exports go to the archive. */
export const archiveFileFor = (role: ArchiveRole | undefined | null) => {
  if (!role || !state.plan.active || !state.plan.target) return null;
  const file = state.plan.files.find((f) => f.role === role);
  return file ? { ...file, target: state.plan.target, path: joinPath(state.plan.target, file.folder, file.name) } : null;
};

/** The folder an export window writes into itself (Video edit's MP4, DaVinci), while on. */
export const archiveFolderFor = (folder: string) => (state.plan.active && state.plan.target ? joinPath(state.plan.target, folder) : null);

/* --------------------------------------------------------------- saving */

export interface ArchiveSaved {
  name: string;
  folder: string;
  path: string;
  target: string;
  replaced: boolean;
}

/** Announced after each save, for the notice (components/ArchiveNotice.tsx). */
export const ARCHIVE_SAVED_EVENT = 'dhvani:archive-saved';
export interface ArchiveNoticeDetail {
  saved?: ArchiveSaved;
  /** Already there: Replace writes it over. */
  exists?: { name: string; folder: string; replace: () => Promise<void> };
  error?: string;
}
const announce = (detail: ArchiveNoticeDetail) => window.dispatchEvent(new CustomEvent<ArchiveNoticeDetail>(ARCHIVE_SAVED_EVENT, { detail }));

/** Tells the window to read the folder again. */
export const ARCHIVE_CHANGED_EVENT = 'dhvani:archive-changed';

const writeFile = async (file: NonNullable<ReturnType<typeof archiveFileFor>>, blob: Blob, replace: boolean): Promise<ArchiveSaved> => {
  const q = new URLSearchParams({ target: file.target, folder: file.folder, name: file.name, category: state.archive?.category ?? '' });
  if (replace) q.set('replace', '1');
  // As plain bytes, so a JSON-typed file is never read as a request body.
  const res = await apiPutBlob<{ path: string }>(`/archive/file?${q}`, new Blob([blob], { type: 'application/octet-stream' }));
  window.dispatchEvent(new Event(ARCHIVE_CHANGED_EVENT));
  return { name: file.name, folder: file.folder, path: res.path, target: file.target, replaced: replace };
};

/**
 * Writes an export into the archive when the open project's archive is on and
 * has a place for `role`. Answers null when it doesn't (the caller saves as
 * usual), else what happened. A file already there is not touched, unless
 * `replace`: the notice offers it. `quiet`: no notice, for one that says so itself.
 */
export const saveToArchive = async (role: ArchiveRole | undefined | null, data: Blob | (() => Promise<Blob>), { replace = false, quiet = false }: { replace?: boolean; quiet?: boolean } = {}): Promise<{ status: 'saved'; saved: ArchiveSaved } | { status: 'exists' } | null> => {
  const file = archiveFileFor(role);
  if (!file) return null;
  const blob = data instanceof Blob ? data : await data();
  try {
    const saved = await writeFile(file, blob, replace);
    if (!quiet) announce({ saved });
    return { status: 'saved', saved };
  } catch (err) {
    if (err instanceof DhvaniApiError && err.code === 'archive_exists') {
      if (quiet) return { status: 'exists' };
      announce({
        exists: {
          name: file.name,
          folder: file.folder,
          replace: async () => {
            try {
              announce({ saved: await writeFile(file, blob, true) });
            } catch (again) {
              announce({ error: again instanceof Error ? again.message : String(again) });
            }
          },
        },
      });
      return { status: 'exists' };
    }
    throw err;
  }
};

// Every saveFileAs that names its role goes through the archive.
setArchiveSaver((role, data) => saveToArchive(role, data));

/** Shows a file or the archive folder in Explorer. */
export const revealInArchive = (path: string) => apiJson('/archive/reveal', { body: { path } });

export interface ArchiveStatus {
  exists: boolean;
  files: { exists: boolean; bytes: number; modified: number | null }[];
  before: { at: string; target: string }[];
}
export const readArchiveStatus = (target: string, files: ArchiveFile[]) =>
  apiJson<ArchiveStatus>('/archive/status', { body: { target, files: files.map((f) => ({ folder: f.folder, name: f.name })) } });

export const lookupVideo = (link: string) => apiJson<{ id: string; platform: string; channel: string; title: string }>('/archive/lookup', { body: { link } });
export const archiveDefaults = () => apiJson<{ root: string }>('/archive/defaults', { method: 'GET' });
/** Makes the folder and its template before an export window writes into it itself. */
export const prepareArchive = () =>
  state.plan.active && state.plan.target ? apiJson('/archive/prepare', { body: { target: state.plan.target, category: state.archive?.category } }) : Promise.resolve(null);
/** Records a file another export wrote into the archive, and says so. */
export const loggedToArchive = async (role: ArchiveRole, path: string, bytes = 0) => {
  const file = archiveFileFor(role);
  if (!file) return;
  await apiJson('/archive/log', { body: { target: file.target, category: state.archive?.category, file: `${file.folder}\\${file.name}`, bytes } }).catch(() => {});
  window.dispatchEvent(new Event(ARCHIVE_CHANGED_EVENT));
  announce({ saved: { name: file.name, folder: file.folder, path, target: file.target, replaced: false } });
};

/** The Electron folder picker, where there is one. */
export const pickFolder = (window as unknown as { dhvaniFiles?: { pickFolder?: (start?: string) => Promise<string | null> } }).dhvaniFiles?.pickFolder;

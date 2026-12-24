import { useSyncExternalStore } from 'react';
import { DhvaniApiError, apiPutBlob } from './apiClient';
import { revealInArchive, saveToArchive, type ArchiveRole } from './archive';
import { downloadBlob } from './saveFile';
import { defaultVideoFolder, revealExportedVideo } from './videoExport';
import { TakenError, type Made, type MakeContext } from './exportRun';
import type { TargetScriptFormat } from './srtService';
import type { TranscriptFormat } from '../components/TranscriptExportMenu';
import type { AudioSegment } from '../types';

/*
 * Where an export goes: one name and one folder for every file of it, set at
 * the Export window's foot. The folder is the last one used (kept on this
 * computer), Documents\DHVANI\Videos until another is picked.
 */

export interface ExportPlace {
  name: string;
  folder: string;
}

/** The same place the MP4 always kept its folder in. */
const FOLDER_KEY = 'dhvani.videoExportFolder';
const readFolder = () => {
  try {
    return localStorage.getItem(FOLDER_KEY) || '';
  } catch {
    return '';
  }
};

let place: ExportPlace = { name: '', folder: '' };
const listeners = new Set<() => void>();
const set = (next: ExportPlace) => {
  if (next.name === place.name && next.folder === place.folder) return;
  place = next;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
export const useExportPlace = () => useSyncExternalStore(subscribe, () => place);
export const exportPlace = () => place;
export const setExportName = (name: string) => set({ ...place, name });
export const setExportFolder = (folder: string) => set({ ...place, folder });

/** As the window opens: the project's name, and the last folder used. */
export const startPlace = (name: string) => {
  set({ name, folder: readFolder() });
  if (!place.folder)
    defaultVideoFolder()
      .then((folder) => !place.folder && setExportFolder(folder))
      .catch(() => {});
};

/** The next export starts in this one's folder. */
export const keepFolder = () => {
  if (!place.folder.trim()) return;
  try {
    localStorage.setItem(FOLDER_KEY, place.folder.trim());
  } catch {
    /* Not kept: the next export starts in the Videos folder. */
  }
};

export const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes >= 1e5 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

/** A file made for an export, before it is anywhere. */
export interface MadeFile {
  blob: Blob;
  /** ".srt" */
  ext: string;
  /** What it is in the project's archive, when that is on. */
  role?: ArchiveRole | null;
}

/** What a file is made with: also its name, with its type, and the folder it goes in. */
export interface MakeAt extends MakeContext {
  name: string;
  folder: string;
}

/** Makes a file and puts it where the export goes. */
export const fileOf = (make: () => Promise<MadeFile>) => async ({ name, folder, signal }: MakeAt): Promise<Made> => saveMade(await make(), name.replace(/\.[^.]+$/, ''), folder, signal);

/**
 * Puts one file of an export where it goes: into the project's archive when it
 * is on and has a place for it, else into the folder, never over one that is
 * there. From another computer, which cannot write here, it is downloaded.
 */
export const saveMade = async ({ blob, ext, role }: MadeFile, name: string, folder: string, signal?: AbortSignal): Promise<Made> => {
  const toArchive = async (replace: boolean): Promise<Made | null> => {
    const archived = role ? await saveToArchive(role, blob, { replace, quiet: true }) : null;
    if (archived?.status === 'exists') throw new TakenError('In the archive already: left as it was', async () => (await toArchive(true)) ?? {});
    return archived && { name: archived.saved.name, note: replace ? 'In the archive, over the one before' : 'In the archive', reveal: () => revealInArchive(archived.saved.path) };
  };
  const there = await toArchive(false);
  if (there) return there;
  signal?.throwIfAborted();
  const file = `${name}${ext}`;
  try {
    // As plain bytes, so a JSON-typed file is never read as a request body.
    const saved = await apiPutBlob<{ path: string; bytes: number }>(`/export/file?${new URLSearchParams({ folder: folder.trim(), name: file })}`, new Blob([blob], { type: 'application/octet-stream' }), { signal });
    return { name: saved.path.split(/[\\/]/).pop(), note: megabytes(saved.bytes), reveal: () => revealExportedVideo(saved.path) };
  } catch (err) {
    if (!(err instanceof DhvaniApiError && err.code === 'remote_export_forbidden')) throw err;
    downloadBlob(blob, file);
    return { note: 'In your Downloads folder' };
  }
};

/** What the app makes of the open project for the Export window; the window puts it where the export goes. */
export interface ExportMakers {
  /** The dub as Sync made it. */
  wav: () => Promise<MadeFile>;
  mp3: () => Promise<MadeFile>;
  /** The dub with the tracks of outside audio mixed in. */
  withTracks: (format: 'wav' | 'mp3') => Promise<MadeFile>;
  /** One speaker's track. */
  stem: (speaker: string) => Promise<MadeFile>;
  script: (format: TargetScriptFormat, lines?: AudioSegment[]) => Promise<MadeFile>;
  transcript: (format: TranscriptFormat) => Promise<MadeFile>;
  /** The project as a .dhvani file; `light` without its original media. */
  project: (light: boolean) => Promise<MadeFile>;
}

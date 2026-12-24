/**
 * Saves a file where the user picks, with the system's Save dialog when the
 * page can open one (the desktop app and Chromium can), else as a download.
 * Closing the dialog is a normal answer: it comes back as `cancelled`, and
 * nothing is written.
 */

/** What a file is in a project's archive (services/archive.ts): a voice, the script, the subtitles, the MP4, the project. */
export type ArchiveRole = `voice${number}` | 'script' | 'subtitles' | 'output' | 'project';

/**
 * Writes into the open project's archive when it is on; null when it isn't.
 * Set by services/archive.ts, so this file needs nothing of it.
 */
type ArchiveSaver = (role: ArchiveRole | undefined, data: Blob | (() => Promise<Blob>)) => Promise<{ status: 'saved'; saved: { name: string } } | { status: 'exists' } | null>;
let archiveSaver: ArchiveSaver | null = null;
export const setArchiveSaver = (saver: ArchiveSaver | null) => {
  archiveSaver = saver;
};

/** `archived`: written into the project's archive folder (services/archive.ts), with no dialog. */
export type SaveOutcome = { status: 'saved'; name: string; downloaded: boolean; archived?: boolean } | { status: 'cancelled' };

export interface SaveAs {
  /** "Subtitles", shown in the dialog's type list. */
  description: string;
  mime: string;
  /** ".srt" */
  extension: string;
  /** What the file is in the archive: while the project's archive is on, it goes there instead of asking. */
  archive?: ArchiveRole;
}

type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{
  name: string;
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void>; abort?: () => Promise<void> }>;
  getFile?: () => Promise<Blob>;
}>;

/**
 * Claude's browser pane opens the Save dialog and makes the file, but never
 * writes to it: the file is left empty and Word opens a blank page. There the
 * file is downloaded instead.
 */
const pickerWrites = () => !/\bClaude\//.test((globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? '');

/** Hands a file to the browser's own download. */
export const downloadBlob = (data: Blob, name: string) => {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/**
 * `data` can be made after the dialog opens: the dialog must open while the
 * click still counts, so a file that takes a moment to build is passed as a function.
 */
export const saveFileAs = async (data: Blob | (() => Promise<Blob>), suggestedName: string, as: SaveAs): Promise<SaveOutcome> => {
  const contents = () => (data instanceof Blob ? Promise.resolve(data) : data());
  const archived = as.archive && archiveSaver ? await archiveSaver(as.archive, data) : null;
  if (archived) return archived.status === 'saved' ? { status: 'saved', name: archived.saved.name, downloaded: false, archived: true } : { status: 'cancelled' };
  const picker = (globalThis as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (typeof picker === 'function' && pickerWrites()) {
    let handle: Awaited<ReturnType<SavePicker>>;
    try {
      handle = await picker({ suggestedName, types: [{ description: as.description, accept: { [as.mime]: [as.extension] } }] });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'AbortError') return { status: 'cancelled' };
      // The page may not open the dialog here (no click to answer, or a policy): download instead.
      if (name !== 'SecurityError' && name !== 'NotAllowedError' && name !== 'TypeError') throw err;
      downloadBlob(await contents(), suggestedName);
      return { status: 'saved', name: suggestedName, downloaded: true };
    }
    const blob = await contents();
    let writable: Awaited<ReturnType<Awaited<ReturnType<SavePicker>>['createWritable']>>;
    try {
      writable = await handle.createWritable();
    } catch (err) {
      // Some windows (an embedded browser, a policy) open the dialog but refuse to write
      // to the file picked, leaving it empty: download instead, so the file still arrives whole.
      const name = (err as { name?: string } | null)?.name;
      if (name !== 'SecurityError' && name !== 'NotAllowedError') throw err;
      downloadBlob(blob, suggestedName);
      return { status: 'saved', name: suggestedName, downloaded: true };
    }
    try {
      await writable.write(blob);
      await writable.close();
    } catch (err) {
      await writable.abort?.().catch(() => {});
      throw err;
    }
    // A window that took the write but left the file empty: download it, so a whole copy arrives.
    const size = await handle.getFile?.().then((f) => f.size, () => null);
    if (size === 0 && blob.size > 0) {
      downloadBlob(blob, suggestedName);
      return { status: 'saved', name: suggestedName, downloaded: true };
    }
    return { status: 'saved', name: handle.name, downloaded: false };
  }
  downloadBlob(await contents(), suggestedName);
  return { status: 'saved', name: suggestedName, downloaded: true };
};

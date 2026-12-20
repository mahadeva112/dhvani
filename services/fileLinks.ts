import { readByPathOn } from './readByPath.ts';

/**
 * Big videos kept as links, not copies (with Big files on). A project kept
 * its video as a copy in the app's own storage: 9 GB written again for a
 * 9 GB video. Chromium can keep a link to a file the user picked or dropped
 * (a FileSystemFileHandle) in that storage instead, and open the file from it
 * after a restart, asking first where it must. Anything that stops it (no
 * such link in this browser, Big files off, a smaller file) keeps the copy as
 * before.
 */

/** From this size up a video is kept as a link (the size the Add video window asks about). */
export const LINK_MIN_BYTES = 500 * 1024 * 1024;

/** A project's video, kept as a link to the file the user picked or dropped. */
export interface FileLink {
  handle: FileSystemFileHandle;
  name: string;
  size: number;
  lastModified: number;
  type: string;
}

type ReadPermission = { mode: 'read' };
type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (descriptor: ReadPermission) => Promise<PermissionState>;
  requestPermission?: (descriptor: ReadPermission) => Promise<PermissionState>;
};
type PickerWindow = Window & {
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
};

/** How far a file's modified time may move and it still be the same file. */
const SAME_TIME_MS = 2000;

const handles = new WeakMap<File, Promise<FileSystemFileHandle | null>>();

const pickerWindow = (): PickerWindow | undefined => (typeof window !== 'undefined' ? (window as PickerWindow) : undefined);

/** True when big videos can be kept as links: Big files on, and this browser keeps links to files. */
export const canLink = () => readByPathOn() && typeof pickerWindow()?.showOpenFilePicker === 'function';

/** Remembers the link `file` came from, for its project to keep. */
export const rememberHandle = (file: File, handle: FileSystemFileHandle | null | Promise<FileSystemFileHandle | null>) => {
  handles.set(file, Promise.resolve(handle).catch(() => null));
};

/** A drop's file and its link, asked for at once: a drop gives it only while it is handled. */
export const rememberDropped = (data: DataTransfer) => {
  if (!canLink()) return;
  const item = data.items?.[0] as (DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }) | undefined;
  const file = data.files?.[0];
  if (!item || !file || typeof item.getAsFileSystemHandle !== 'function') return;
  rememberHandle(
    file,
    item.getAsFileSystemHandle().then((handle) => (handle && handle.kind === 'file' ? (handle as FileSystemFileHandle) : null))
  );
};

const AUDIO = ['.wav', '.mp3', '.m4a', '.flac', '.ogg', '.aac', '.opus'];
const VIDEO = ['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi'];

/**
 * The system's file picker in place of the file input, when links can be
 * kept: the file picked, its link remembered. Null when the user cancels;
 * undefined when links cannot be kept, for the caller to open the input.
 * Must be called from the click itself.
 */
export const pickWithLink = async (): Promise<File | null | undefined> => {
  const pick = pickerWindow()?.showOpenFilePicker;
  if (!canLink() || typeof pick !== 'function') return undefined;
  let handle: FileSystemFileHandle | undefined;
  try {
    [handle] = await pick.call(window, {
      multiple: false,
      types: [{ description: 'Audio or video', accept: { 'audio/*': AUDIO, 'video/*': VIDEO } }],
    });
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') return null;
    throw err;
  }
  if (!handle) return null;
  const file = await handle.getFile();
  rememberHandle(file, handle);
  return file;
};

/** True when `file` is the very file `link` points to (its name, size and modified time). */
export const matchesLink = (file: File, link: FileLink) =>
  file.name === link.name && file.size === link.size && Math.abs(file.lastModified - link.lastModified) <= SAME_TIME_MS;

/**
 * What a project saves for its video: the link only, while its file is still
 * that very file (or not open yet); else the file, as before, and no link (a
 * smaller copy or a changed voice put in its place).
 */
export const savedVideo = <F extends File | null>(job: { file: F; fileLink?: FileLink | null }) => {
  const linked = Boolean(job.fileLink) && (!job.file || matchesLink(job.file, job.fileLink!));
  return linked ? { file: null, fileLink: job.fileLink! } : { file: job.file, fileLink: null };
};

/** The link a project keeps for `file`, or null to keep a copy as before. */
export const linkFor = async (file: File): Promise<FileLink | null> => {
  if (!canLink() || file.size < LINK_MIN_BYTES) return null;
  const handle = await handles.get(file);
  if (!handle) return null;
  try {
    // Kept in the app's storage by the same copying: one this browser cannot keep is not offered.
    structuredClone(handle);
  } catch {
    return null;
  }
  return { handle, name: file.name, size: file.size, lastModified: file.lastModified, type: file.type };
};

/**
 * The file a link points to, when it is still the same file. Asks to read it
 * only with `ask` (which must come from a click); 'denied' when not allowed
 * (yet), 'changed' when it moved, went or is another size or time now.
 */
export const openLinked = async (link: FileLink, { ask = false } = {}): Promise<File | 'denied' | 'changed'> => {
  const handle = link.handle as PermissionHandle;
  let state: PermissionState = 'granted';
  try {
    if (handle.queryPermission) state = await handle.queryPermission({ mode: 'read' });
    if (state !== 'granted' && ask && handle.requestPermission) state = await handle.requestPermission({ mode: 'read' });
  } catch {
    return 'denied';
  }
  if (state !== 'granted') return 'denied';
  let file: File;
  try {
    file = await handle.getFile();
  } catch {
    return 'changed';
  }
  if (file.size !== link.size || Math.abs(file.lastModified - link.lastModified) > SAME_TIME_MS) return 'changed';
  return file;
};

const OPEN_LINKED_EVENT = 'dhvani:open-linked';

/** Asks the app to open project `jobId`'s linked video (from a click). */
export const requestOpenLinked = (jobId: string) => window.dispatchEvent(new CustomEvent(OPEN_LINKED_EVENT, { detail: jobId }));

/** Calls back with the project whose linked video is to be opened; returns the unsubscribe. */
export const onOpenLinked = (callback: (jobId: string) => void) => {
  const listener = (event: Event) => callback(String((event as CustomEvent).detail));
  window.addEventListener(OPEN_LINKED_EVENT, listener);
  return () => window.removeEventListener(OPEN_LINKED_EVENT, listener);
};

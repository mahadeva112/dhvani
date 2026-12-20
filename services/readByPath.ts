/**
 * Big files read where they are (beta, off until turned on in Tools and
 * settings → Big files). The desktop app knows where a picked or dropped
 * file is on this computer, so its sound is taken out there by the local
 * server (POST /api/media/originals/from-path) instead of the whole file
 * being uploaded to it first: a 9 GB video is no longer copied to the temp
 * folder each time its project opens. Anything that stops it (a browser, a
 * file made in the page, a file moved or changed) leaves the upload as before.
 */

const STORAGE_KEY = 'dhvani_read_by_path';
const CHANGE_EVENT = 'dhvani:read-by-path';

type DesktopFiles = { pathOf?: (file: File) => string | null };

const desktopFiles = (): DesktopFiles | undefined =>
  typeof window !== 'undefined' ? (window as unknown as { dhvaniFiles?: DesktopFiles }).dhvaniFiles : undefined;

/** True in the desktop app, the only place a file's path is known. */
export const canReadByPath = () => typeof desktopFiles()?.pathOf === 'function';

/** Whether big files are read where they are; off unless turned on. */
export const readByPathOn = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

export const setReadByPath = (on: boolean) => {
  try {
    if (on) localStorage.setItem(STORAGE_KEY, '1');
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage refused (a private window): it stays as it was.
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
};

/** Calls back when it is turned on or off; returns the unsubscribe. */
export const onReadByPath = (callback: () => void) => {
  window.addEventListener(CHANGE_EVENT, callback);
  return () => window.removeEventListener(CHANGE_EVENT, callback);
};

/** Where `file` is on this computer, when it is to be read there; null to upload it as before. */
export const localPathOf = (file: File): string | null => {
  if (!readByPathOn()) return null;
  const pathOf = desktopFiles()?.pathOf;
  if (typeof pathOf !== 'function') return null;
  try {
    return pathOf(file) || null;
  } catch {
    return null;
  }
};

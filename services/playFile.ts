/*
 * Files the page cannot show itself: ProRes and DNxHR from a camera or an
 * editor, MXF, MPEG-2, HEVC where the computer has no decoder for it. Each is
 * edited by its light copy (services/lightCopies.ts), which stands in for it
 * wherever the page opens a video; the project holds the file itself, and the
 * server, which reads them all, makes the MP4 from that.
 *
 * Whatever opens a video in the page asks `playFile` which one to open, and
 * `ownSize` how large the picture really is.
 */

export interface StandIn {
  copy: File;
  /** The file's own picture; 0 when it is not known. */
  width: number;
  height: number;
}

/** What tells one file from another, in this project and the next. */
export const fileKey = (file: { name: string; size: number; lastModified?: number }) => `${file.name}|${file.size}|${file.lastModified ?? 0}`;
const keyOf = (file: Blob) => (file instanceof File ? fileKey(file) : null);

const standIns = new Map<string, StandIn>();
const waiting = new Map<string, Set<() => void>>();

/** The copy that stands in for a file the page cannot show; null when it went. */
export const setStandIn = (key: string, standIn: StandIn | null) => {
  if (!standIn) return void standIns.delete(key);
  standIns.set(key, standIn);
  waiting.get(key)?.forEach((tell) => tell());
  waiting.delete(key);
};

/** What the page opens for `file`: the file, or its copy where the page cannot show it. Never for an export, which reads the file. */
export const playFile = (file: Blob): Blob => standIns.get(keyOf(file) ?? '')?.copy ?? file;

/** The size of `file`'s own picture, where the page saw `seen`. */
export const ownSize = <T extends { width: number; height: number }>(file: Blob, seen: T): T => {
  const own = standIns.get(keyOf(file) ?? '');
  return own?.width && own.height ? { ...seen, width: own.width, height: own.height } : seen;
};

/** Comes when `file` gets a copy to stand in for it; never for a file the page shows itself, so nothing may wait on it in a row. */
export const whenStandIn = (file: File): Promise<void> =>
  new Promise((resolve) => {
    const key = fileKey(file);
    if (standIns.has(key)) return resolve();
    waiting.set(key, (waiting.get(key) ?? new Set()).add(resolve));
  });

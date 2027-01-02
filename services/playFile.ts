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

/**
 * A picture `own` pixels large by its file, in the shape it is `seen` in. A
 * file says how its picture is stored: one filmed upright lies on its side
 * there, and one with wide pixels is narrower than it is shown.
 */
export const shownSize = (own: { width: number; height: number }, seen: { width: number; height: number }): { width: number; height: number } => {
  const shape = seen.width / seen.height;
  const alike = (w: number, h: number) => Math.abs(w / h / shape - 1) < 0.02;
  if (alike(own.width, own.height)) return { width: own.width, height: own.height };
  if (alike(own.height, own.width)) return { width: own.height, height: own.width };
  // Wide or narrow pixels, upright or not: the side that is as it is shown stays, the other goes by the shape.
  const [w, h] = shape > 1 === own.width > own.height ? [own.width, own.height] : [own.height, own.width];
  const even = (v: number) => Math.round(v / 2) * 2;
  return shape > w / h ? { width: even(h * shape), height: h } : { width: w, height: even(w / shape) };
};

/** The size of `file`'s own picture, where the page saw `seen`. */
export const ownSize = <T extends { width: number; height: number }>(file: Blob, seen: T): T => {
  const own = standIns.get(keyOf(file) ?? '');
  return own?.width && own.height && seen.width && seen.height ? { ...seen, ...shownSize(own, seen) } : seen;
};

/** `tell` is called once `file` gets a copy to stand in for it, at once when it has one; never for a file the page shows itself, so let it go with what comes back. */
export const whenStandIn = (file: File, tell: () => void): (() => void) => {
  const key = fileKey(file);
  if (standIns.has(key)) {
    tell();
    return () => undefined;
  }
  const all = waiting.get(key) ?? new Set();
  waiting.set(key, all.add(tell));
  return () => {
    all.delete(tell);
    if (all.size === 0 && waiting.get(key) === all) waiting.delete(key);
  };
};

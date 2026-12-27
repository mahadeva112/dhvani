import type { CaptionCue } from './captionStyle.ts';
import type { Layer } from './comp/model.ts';
import type { TextItem } from './textOverlay.ts';
import { captionIndexAt, videoInsertEnd, visibleInserts, type VideoInsert, type VideoTracks, type VideoTrim } from './videoEdit.ts';

/* What a frame for an AI app is made of, worked out before it is drawn (services/videoStills.ts): its size, its stretch, and what is on screen. */

export type StillSide = 'normal' | 'large';
/** The long side in pixels: enough to judge a layout, and enough to read small letters. */
const SIDES: Record<StillSide, number> = { normal: 1024, large: 1568 };
/** Most frames of one call. */
export const MOST_STILLS = 8;

/** The picture's shape on that long side, in even numbers and never larger than it is. */
export const stillSize = (picture: { width: number; height: number }, side: StillSide) => {
  const k = Math.min(1, SIDES[side] / Math.max(picture.width, picture.height));
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: even(picture.width), height: even(picture.height) };
};

const pieceAt = (trim: VideoTrim | null, at: number) => trim?.removed?.find((r) => at >= r.start && at < r.end);

/** The short stretch drawn for the frame at `at`: enough before it for what blends frames (motion blur). */
export const stillStretch = (at: number, trim: VideoTrim | null): VideoTrim => ({
  start: Math.max(0, at - 0.3),
  end: at + 0.1,
  // Smooth Cut joins the pictures either side of what is cut out. A moment inside it is drawn as it stands on the timeline.
  ...(trim?.removed?.length && !pieceAt(trim, at) && { removed: trim.removed }),
});

/** The times asked for, checked: seconds inside the video, in the order given. */
export const stillTimes = (raw: unknown, length: number): number[] => {
  const times = (Array.isArray(raw) ? raw : [raw]).map(Number);
  if (times.length === 0 || times.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('times is a list of seconds, such as [2, 2.5, 3].');
  if (times.length > MOST_STILLS) throw new Error(`Ask for ${MOST_STILLS} frames at most in one call.`);
  const past = times.find((t) => t > length);
  if (past !== undefined) throw new Error(`${past} s is past the end: the timeline is ${Math.round(length * 100) / 100} s long.`);
  // The very end has no frame of its own: the last one.
  return times.map((t) => Math.round(Math.max(0, Math.min(t, length - 0.05)) * 1000) / 1000);
};

export interface OnScreen {
  /** The caption then. */
  caption?: string;
  /** Texts and motion comps then, by the ids the other tools take. */
  texts?: { id: string; text?: string; comp?: string }[];
  clips?: { id: string; file: string; track: number }[];
  note?: string;
}

/** A comp's layer by its words, else its name or its kind. */
const layerWords = (l: Layer) => (typeof l.text?.text === 'string' && l.text.text.trim() ? l.text.text.slice(0, 40) : l.name || (l.particles ? 'particles' : l.type));

/** What is on the timeline at `at`, so what is seen in the frame can be named and changed. */
export const onScreenAt = (
  { captions, texts = [], inserts, videoTracks, insertLimit, trim }: { captions: CaptionCue[]; texts?: TextItem[]; inserts?: VideoInsert[] | null; videoTracks?: VideoTracks | null; insertLimit: number; trim: VideoTrim | null },
  at: number
): OnScreen => {
  const sorted = captions.filter((c) => c.end > c.start && c.text.trim()).sort((a, b) => a.start - b.start);
  const n = captionIndexAt(sorted, at);
  const shown = texts.filter((t) => t.start <= at && at < t.end);
  const clips = visibleInserts(inserts ?? [], videoTracks).filter((c) => c.start <= at && at < videoInsertEnd(c, insertLimit));
  const outside = trim && (at < trim.start || at >= trim.end);
  return {
    ...(n >= 0 && { caption: sorted[n].text }),
    ...(shown.length > 0 && {
      texts: shown.map((t) => ({
        id: t.id,
        ...(t.text.trim() && { text: t.text.slice(0, 80) }),
        ...(t.comp && { comp: t.comp.name || t.comp.layers.map(layerWords).slice(0, 4).join(', ') }),
      })),
    }),
    ...(clips.length > 0 && { clips: clips.map((c) => ({ id: c.id, file: c.file.name, track: Math.max(2, Math.round(c.track ?? 2)) })) }),
    ...((outside || pieceAt(trim, at)) && { note: outside ? 'Outside the trim: not in the MP4.' : 'In a piece cut out of V1: not in the MP4.' }),
  };
};

/*
 * Video edit: the dubbed video with its audio and captions on one timeline.
 * What the window shows comes from what the project already has (the review
 * video, the synced dub, the subtitles timed to it); nothing here changes them.
 */

/**
 * A clip placed over the source video on the dub's clock, on a video track of
 * its own (V2 and up; a higher track covers a lower one, as in Resolve). It
 * plays its file from `from` for `length` seconds; old clips have neither and
 * play the whole file.
 */
export interface VideoInsert {
  id: string;
  file: File;
  start: number;
  /** The whole file's length. */
  duration: number;
  /** Its video track: 2 for V2 (unset), 3 for V3, … */
  track?: number;
  /** Where in its file it starts playing (its in point), seconds. */
  from?: number;
  /** How long it plays; unset plays to the end of the file. */
  length?: number;
}

/** Video tracks above V1: how many lanes Video edit shows, and which are turned off. */
export interface VideoTracks {
  /** Tracks shown, counting empty ones the user added: 1 is V2 alone. */
  count?: number;
  /** Track numbers (2, 3, …) whose picture is turned off: not shown, not in the MP4, off in Resolve. */
  hidden?: number[];
}

/** The shortest a clip can be trimmed to, seconds. */
export const MIN_INSERT_SECONDS = 0.1;

export const insertTrack = (clip: VideoInsert): number => Math.max(2, Math.round(clip.track ?? 2));
export const insertFrom = (clip: VideoInsert): number => Math.max(0, clip.from ?? 0);
export const insertLength = (clip: VideoInsert): number =>
  Math.max(0, Math.min(clip.length ?? Infinity, clip.duration - insertFrom(clip)));

export const videoInsertEnd = (clip: VideoInsert, limit: number): number =>
  Math.min(limit, ms(clip.start + insertLength(clip)));

/** The highest video track in use or added: 2 when there is only V2. */
export const topVideoTrack = (clips: VideoInsert[], tracks?: VideoTracks | null): number =>
  Math.max(2, 1 + Math.max(1, Math.round(tracks?.count ?? 1)), ...clips.map(insertTrack));

/** The clips drawn in the picture, bottom track first, so each covers the ones under it. */
export const visibleInserts = (clips: VideoInsert[], tracks?: VideoTracks | null): VideoInsert[] => {
  const hidden = new Set(tracks?.hidden ?? []);
  return clips.filter((clip) => !hidden.has(insertTrack(clip))).sort((a, b) => insertTrack(a) - insertTrack(b) || a.start - b.start);
};

/** The clip on top at `time`: the highest track's. */
export const insertAt = (clips: VideoInsert[], time: number, limit: number, tracks?: VideoTracks | null): VideoInsert | undefined => {
  const shown = visibleInserts(clips, tracks);
  for (let i = shown.length - 1; i >= 0; i--) {
    const clip = shown[i];
    if (time >= clip.start && time < videoInsertEnd(clip, limit)) return clip;
  }
  return undefined;
};

const fits = (clip: VideoInsert, clips: VideoInsert[], limit: number) => {
  const end = videoInsertEnd(clip, limit);
  const track = insertTrack(clip);
  return end > clip.start && !clips.some((other) => other.id !== clip.id && insertTrack(other) === track && other.start < end && videoInsertEnd(other, limit) > clip.start);
};

/** Place a clip at `at`, on `track` when given. Moving it can reveal more of the file at the timeline's end. Null where it would cover another clip on that track. */
export const placeVideoInsert = (clip: VideoInsert, at: number, clips: VideoInsert[], limit: number, track?: number): VideoInsert | null => {
  const next = { ...clip, start: Math.max(0, ms(at)), ...(track !== undefined && { track: Math.max(2, Math.round(track)) }) };
  return fits(next, clips, limit) ? next : null;
};

/** The lowest track from `from` up with room for the clip at its time; a new one above the top when none has. */
export const freeVideoTrack = (clip: VideoInsert, clips: VideoInsert[], limit: number, from = 2): number => {
  for (let track = Math.max(2, from); ; track++) {
    if (fits({ ...clip, track }, clips, limit)) return track;
    if (track > 64) return track;
  }
};

/**
 * Trims a clip's head (`edge` 'start') or tail ('end') to `at` on the timeline:
 * the head moves its in point with it, so the picture under the rest stays
 * where it was. Stops at the file's ends, at a neighbour on its track, and at
 * MIN_INSERT_SECONDS.
 */
export const trimVideoInsert = (clip: VideoInsert, edge: 'start' | 'end', at: number, clips: VideoInsert[], limit: number): VideoInsert => {
  const from = insertFrom(clip);
  const end = clip.start + insertLength(clip);
  const track = insertTrack(clip);
  const others = clips.filter((other) => other.id !== clip.id && insertTrack(other) === track);
  if (edge === 'start') {
    const floor = Math.max(0, clip.start - from, ...others.filter((o) => videoInsertEnd(o, limit) <= clip.start + 0.0005).map((o) => videoInsertEnd(o, limit)));
    const start = ms(Math.min(end - MIN_INSERT_SECONDS, Math.max(floor, at)));
    return { ...clip, start, from: ms(from + start - clip.start), length: ms(end - start) };
  }
  const ceiling = Math.min(clip.start + clip.duration - from, limit, ...others.filter((o) => o.start >= clip.start + 0.0005).map((o) => o.start));
  const stop = ms(Math.max(clip.start + MIN_INSERT_SECONDS, Math.min(ceiling, at)));
  return { ...clip, length: ms(stop - clip.start) };
};

/** Cuts a clip in two at `at`; null when `at` isn't inside it. The right half gets `id`. */
export const splitVideoInsert = (clip: VideoInsert, at: number, limit: number, id: string): [VideoInsert, VideoInsert] | null => {
  const end = videoInsertEnd(clip, limit);
  if (!(at > clip.start + MIN_INSERT_SECONDS / 2 && at < end - MIN_INSERT_SECONDS / 2)) return null;
  const from = insertFrom(clip);
  const left = { ...clip, from, length: ms(at - clip.start) };
  const right = { ...clip, id, start: ms(at), from: ms(from + at - clip.start), length: ms(clip.start + insertLength(clip) - at) };
  return [left, right];
};

/** One caption as Video edit shows it: on the dub's clock, its lines joined by newlines. */
export interface VideoEditCaption {
  start: number;
  end: number;
  text: string;
}

/** "00:01:02,500" or "00:01:02.500" -> 62.5; NaN when it isn't one. */
const srtSeconds = (stamp: string): number => {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*$/.exec(stamp);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
};

/** The cues of an .srt, in time order; blocks that don't read as cues are left out. */
export const captionsFromSrt = (srt: string | null | undefined): VideoEditCaption[] =>
  String(srt || '')
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim().split(/\r?\n/))
    .map((lines) => {
      const at = lines.findIndex((line) => line.includes('-->'));
      if (at < 0) return null;
      const [a, b] = lines[at].split('-->');
      const start = srtSeconds(a);
      const end = srtSeconds(b);
      const text = lines.slice(at + 1).join('\n').trim();
      return Number.isFinite(start) && Number.isFinite(end) && end > start && text ? { start, end, text } : null;
    })
    .filter((cue): cue is VideoEditCaption => cue !== null)
    .sort((a, b) => a.start - b.start);

/** The caption on screen at `t`, as its index, or -1 between captions. Captions are in time order. */
export const captionIndexAt = (captions: VideoEditCaption[], t: number): number => {
  let lo = 0;
  let hi = captions.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (captions[mid].end <= t) lo = mid + 1;
    else if (captions[mid].start > t) hi = mid - 1;
    else return mid;
  }
  return -1;
};

/** Where a press on a caption on its lane lands: near an edge it moves that edge, anywhere else the whole caption. */
export type CaptionZone = 'start' | 'end' | 'move';

/** The shortest a caption can be dragged to, in seconds. */
export const MIN_CAPTION_SECONDS = 0.3;

/**
 * The zone under a press `x` px into a caption block `width` px wide: within
 * `edgePx` of an edge, that edge. A block too narrow for three zones only moves.
 */
export const captionZoneAt = (x: number, width: number, edgePx = 6): CaptionZone => {
  if (width < edgePx * 3) return 'move';
  if (x <= edgePx) return 'start';
  if (x >= width - edgePx) return 'end';
  return 'move';
};

const ms = (t: number) => Math.round(t * 1000) / 1000;

/**
 * Caption `index` dragged `dt` seconds by `zone`. It stays between its
 * neighbours (never over them), at least MIN_CAPTION_SECONDS long, and inside
 * 0–`total`. An edge that comes within `snapWithin` seconds of a time in
 * `snaps` (the playhead) lands on it. Returns the list unchanged when nothing
 * moved, so a drag back to where it began is no change.
 */
export const dragCaption = <T extends { start: number; end: number }>(
  cues: T[],
  index: number,
  zone: CaptionZone,
  dt: number,
  { snaps = [], snapWithin = 0, total = Infinity }: { snaps?: number[]; snapWithin?: number; total?: number } = {}
): T[] => {
  const cue = cues[index];
  if (!cue || !Number.isFinite(dt)) return cues;
  const lo = index > 0 ? cues[index - 1].end : 0;
  const hi = index < cues.length - 1 ? cues[index + 1].start : total;
  const snap = (t: number) => {
    let best = t;
    let gap = snapWithin;
    for (const s of snaps) {
      const d = Math.abs(s - t);
      if (d <= gap) {
        best = s;
        gap = d;
      }
    }
    return best;
  };
  const clamp = (t: number, a: number, b: number) => Math.min(Math.max(t, a), Math.max(a, b));
  let start = cue.start;
  let end = cue.end;
  if (zone === 'start') {
    start = clamp(snap(cue.start + dt), lo, cue.end - MIN_CAPTION_SECONDS);
  } else if (zone === 'end') {
    end = clamp(snap(cue.end + dt), cue.start + MIN_CAPTION_SECONDS, hi);
  } else {
    const length = cue.end - cue.start;
    let s = cue.start + dt;
    const byStart = snap(s);
    s = byStart !== s ? byStart : snap(s + length) - length;
    start = clamp(s, lo, hi - length);
    end = start + length;
  }
  start = ms(start);
  end = ms(end);
  if (start === cue.start && end === cue.end) return cues;
  const next = [...cues];
  next[index] = { ...cue, start, end };
  return next;
};

/** A word's place in the dub, in seconds. */
export interface SaidWord {
  start: number;
  end: number;
}

/**
 * When each word of a caption is said. The dub's measured words that fall in
 * the caption are its words when there are as many as the caption has (its
 * text as cut); a caption retyped to other words has them spread over its
 * time by their lengths instead. `words` is in time order.
 */
export const captionWordTimes = (cue: { start: number; end: number; text: string }, words: SaidWord[]): SaidWord[] => {
  const tokens = cue.text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || !(cue.end > cue.start)) return [];
  const inside = words.filter((w) => {
    const mid = (w.start + w.end) / 2;
    return mid >= cue.start - 0.05 && mid <= cue.end + 0.05;
  });
  if (inside.length === tokens.length) return inside.map((w) => ({ start: w.start, end: w.end }));
  const total = tokens.reduce((sum, t) => sum + t.length, 0) || 1;
  let at = cue.start;
  return tokens.map((t) => {
    const length = ((cue.end - cue.start) * t.length) / total;
    const word = { start: at, end: at + length };
    at += length;
    return word;
  });
};

/** The word being said at `t`: the last one begun, kept lit until the next begins; -1 before the first. */
export const sayingWordAt = (times: SaidWord[], t: number): number => {
  let index = -1;
  for (let n = 0; n < times.length; n++) {
    if (times[n].start <= t + 1e-6) index = n;
    else break;
  }
  return index;
};

/** The stretch of the video that is kept, in seconds on the dub's clock: before `start` and after `end` is cut off. */
export interface VideoTrim {
  start: number;
  end: number;
}

/** The shortest a trimmed video can be. */
export const MIN_TRIM_SECONDS = 1;

/** A trim made whole and kept inside a video `length` seconds long, at least MIN_TRIM_SECONDS. */
export const clampTrim = (trim: Partial<VideoTrim> | null | undefined, length: number): VideoTrim => {
  if (!(length > 0)) return { start: 0, end: 0 };
  const room = Math.max(0, length - MIN_TRIM_SECONDS);
  const start = ms(Math.min(Math.max(Number(trim?.start) || 0, 0), room));
  const rawEnd = Number.isFinite(Number(trim?.end)) && trim?.end !== undefined && trim?.end !== null ? Number(trim.end) : length;
  const end = ms(Math.min(Math.max(rawEnd, start + Math.min(MIN_TRIM_SECONDS, length)), length));
  return { start, end };
};

/** Whether anything is cut off at either end. */
export const isTrimmed = (trim: VideoTrim, length: number) => trim.start > 0.001 || trim.end < length - 0.001;

/** Captions the trim cuts: wholly outside it (left out), and cut part way at an edge. */
export const captionsOutsideTrim = (cues: { start: number; end: number }[], trim: VideoTrim) => {
  let out = 0;
  let cut = 0;
  for (const cue of cues) {
    if (cue.end <= trim.start || cue.start >= trim.end) out++;
    else if (cue.start < trim.start || cue.end > trim.end) cut++;
  }
  return { out, cut };
};

/**
 * How Video edit's MP4 mixes its sound: the dub always, the tracks (music,
 * sounds) when `tracks`, the video's own sound under it at `originalDb` when
 * `original`, and both of those dipped by about `duckDb` while the dub
 * speaks when `duck`. The dub itself is never changed.
 */
export interface VideoMix {
  tracks: boolean;
  original: boolean;
  originalDb: number;
  duck: boolean;
  duckDb: number;
}

export const DEFAULT_VIDEO_MIX: VideoMix = { tracks: true, original: false, originalDb: -12, duck: true, duckDb: -9 };

/** A saved mix made whole, its levels kept in range. */
export const normalizeVideoMix = (raw: Partial<VideoMix> | null | undefined): VideoMix => {
  const d = DEFAULT_VIDEO_MIX;
  const r = raw || {};
  const db = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  return {
    tracks: typeof r.tracks === 'boolean' ? r.tracks : d.tracks,
    original: typeof r.original === 'boolean' ? r.original : d.original,
    originalDb: db(r.originalDb, -40, 0, d.originalDb),
    duck: typeof r.duck === 'boolean' ? r.duck : d.duck,
    duckDb: db(r.duckDb, -24, -3, d.duckDb),
  };
};

/** How many captions read faster than `maxCps` characters a second. */
export const fastCaptions = (cues: { start: number; end: number; text: string }[], maxCps: number) =>
  cues.filter((c) => c.end > c.start && c.text.replace(/\s+/g, '').length / (c.end - c.start) > maxCps).length;

/** How many stills the video lane takes along a video: about one every few seconds, at least 8 and at most 120. */
export const thumbCount = (duration: number): number =>
  Number.isFinite(duration) && duration > 0 ? Math.max(8, Math.min(240, Math.round(duration / 2))) : 0;

/**
 * Where those stills are taken: the middle of each equal stretch of the
 * video, so each one stands for the stretch it is drawn over.
 */
export const thumbTimes = (duration: number, count = thumbCount(duration)): number[] => {
  if (!(duration > 0) || count <= 0) return [];
  const step = duration / count;
  return Array.from({ length: count }, (_, n) => (n + 0.5) * step);
};

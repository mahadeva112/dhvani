import type { BatchJob } from '../types';
import { insertVideoInsertRipple, insertTrack, rippleDeleteVideoInsert, splitVideoInsert, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import { updateVideoInserts, type VideoInsertChange } from './videoInsertAudio.ts';
import type { AudioFileRecord } from './syncEditModel.ts';
import { arrangeV1, type ArrangeJob } from './v1Arrange.ts';
import { openMap, rippleMap } from './v1Runs.ts';

/*
 * Other files on V1 (Studio step 2, 2026-12-30). V1's own video is `videoRuns`,
 * stretches of one file; a clip of any other file on V1 is a video clip whose
 * track is 1. It fills an empty stretch of V1 or lies over the video, which is
 * only covered: moved or taken off, the video under it is there again, and its
 * sound, the dub and the captions were never touched. An older Dhvani shows
 * such a clip on V2.
 */

export const V1_TRACK = 1;
export const onV1 = (clip: VideoInsert): boolean => insertTrack(clip) === V1_TRACK;

export interface Span {
  start: number;
  end: number;
}
const EPS = 1e-3;
const ms = (v: number) => Math.round(v * 1000) / 1000;

/** `span` without what `over` covers. */
const without = (span: Span, over: readonly Span[]): Span[] =>
  over.reduce<Span[]>(
    (left, o) =>
      left.flatMap((s) => (o.end <= s.start + EPS || o.start >= s.end - EPS ? [s] : [{ start: s.start, end: o.start }, { start: o.end, end: s.end }].filter((x) => x.end - x.start > EPS))),
    [span]
  );

/** V1's empty stretches that no clip on V1 fills either. */
export const openGaps = <T extends Span>(gaps: readonly T[], clips: readonly VideoInsert[]): Span[] => {
  const own = clips.filter(onV1).map((c) => ({ start: c.start, end: videoInsertEnd(c, Infinity) }));
  return own.length === 0 ? [...gaps] : gaps.flatMap((g) => without({ start: g.start, end: g.end }, own));
};

/** Where V1's clips stand on V1 by themselves, not over the video: a dragged piece goes round these. */
export const ownStretches = (clips: readonly VideoInsert[], pieces: readonly Span[]): Span[] =>
  clips.filter(onV1).flatMap((c) => without({ start: c.start, end: videoInsertEnd(c, Infinity) }, pieces));

/** V1 opened or closed for clips on it, along with a change of the clips. */
export interface V1Change {
  /** Everything on V1 from `at` on goes `by` later, and the new clips go into the room. */
  open?: { at: number; by: number };
  /** Stretches a clip left that close up. */
  close?: Span[];
  /** The video's own length, and the timeline's. */
  source: number;
  length: number;
  /** Link: the dub, the captions and what lies over V1 go along. */
  link: boolean;
}

type Job = ArrangeJob & Pick<BatchJob, 'videoInserts' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes'>;

/**
 * Clips put into V1 with everything after them moved on (Insert), or taken off
 * it with the hole closed (ripple delete), as one change of the project.
 * `clips` is the list after the change, on the timeline as it was before it.
 */
export const changeOnV1 = (job: Job, clips: VideoInsert[], limit: number, records: AudioFileRecord[], change: VideoInsertChange, v1: V1Change, newId: () => string = () => crypto.randomUUID()): Partial<BatchJob> => {
  const how = { source: v1.source, length: v1.length, link: v1.link };
  let now = job;
  const out: Partial<BatchJob> = {};
  const add = (updates: Partial<BatchJob>) => {
    Object.assign(out, updates);
    now = { ...now, ...updates };
  };
  const had = new Set((job.videoInserts ?? []).map((c) => c.id));
  if (v1.open) {
    const { at, by } = v1.open;
    const fresh = clips.filter((c) => !had.has(c.id));
    if (v1.source <= 0) {
      // No video of its own on V1: only the clips on it move on.
      let list = now.videoInserts ?? [];
      const splitFrom: Record<string, string> = {};
      for (const c of fresh) {
        const made = insertVideoInsertRipple(c, list, Infinity, newId);
        list = made.list;
        Object.assign(splitFrom, made.splitFrom);
      }
      add(updateVideoInserts(now, list, limit, records, { ...change, splitFrom: { ...change.splitFrom, ...splitFrom } }));
      return out;
    }
    // A clip on V1 across the point is cut there, as the video is.
    const splitFrom: Record<string, string> = {};
    const cut = (now.videoInserts ?? []).flatMap((c) => {
      const id = newId();
      const halves = onV1(c) ? splitVideoInsert(c, at, Infinity, id) : null;
      if (halves) splitFrom[id] = c.id;
      return halves ?? [c];
    });
    if (Object.keys(splitFrom).length > 0) add(updateVideoInserts(now, cut, limit, [], { linked: true, splitFrom }));
    add(arrangeV1(now, openMap(at, by), how));
    add(updateVideoInserts(now, [...(now.videoInserts ?? []), ...fresh], limit, records, change));
    return out;
  }
  if (v1.source <= 0 && v1.close?.length) {
    let list = now.videoInserts ?? [];
    for (const c of [...list].filter((c) => onV1(c) && !clips.some((k) => k.id === c.id)).sort((a, b) => b.start - a.start)) list = rippleDeleteVideoInsert(c, list, Infinity);
    add(updateVideoInserts(now, list.filter((c) => clips.some((k) => k.id === c.id)), limit, records, change));
    return out;
  }
  add(updateVideoInserts(now, clips, limit, records, change));
  // From the last back, so the earlier ones are still where they were.
  for (const s of [...(v1.close ?? [])].sort((a, b) => b.start - a.start)) if (s.end - s.start > EPS) add(arrangeV1(now, rippleMap(ms(s.start), ms(s.end)), how));
  return out;
};

import type { BatchJob } from '../types';
import { splitLook, splitText } from './clipEdit.ts';
import { DUB_LOCK, isAudioClip, isOriginalClip, measureEdits, MIN_PART_SECONDS, partEnd, partsOf, trackLane, type SyncEditPart, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import { subtitleEditKey } from './subtitleEdits.ts';
import { mapEndSlide } from './endSlide.ts';
import { arrangeV1, mapTrim, SPLIT_SPEECH, type ArrangeJob } from './v1Arrange.ts';
import { movedTime, openMap, piecesOf, rippleMap, runsOf } from './v1Runs.ts';
import { clampTrim, insertTrack, isTrimmed, splitV1, splitVideoInsert, videoInsertEnd, videoTimelineEnd, type VideoInsert } from './videoEdit.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';

/*
 * Edits of the whole timeline at once, as DaVinci Resolve's Edit page has them:
 * every track cut at one time (Ctrl + Shift + B, Shift + click with the Blade),
 * and everything after a time moved together (Y). Each gives one change of the
 * project, so it is one step to undo. Locked tracks stay as they are.
 */

export type WholeJob = ArrangeJob;
/** The video's own length and the timeline's, seconds. */
interface Lengths {
  source: number;
  length: number;
}

const ms = (v: number) => Math.round(v * 1000) / 1000;
const NEAR = 0.02;
let made = 0;
const partId = (key: string) => `${key}#${Date.now().toString(36)}w${(made++).toString(36)}`;

const lockedVideo = (job: WholeJob, clip: VideoInsert) => Boolean(job.videoTracks?.locked?.includes(insertTrack(clip)));
const hiddenVideo = (job: WholeJob, clip: VideoInsert) => Boolean(job.videoTracks?.hidden?.includes(insertTrack(clip)));

/** A part cut in two at `t`, as the Blade cuts one; null when `t` is not inside it. */
const cutPartAt = (key: string, part: SyncEditPart, t: number): SyncEditPart[] | null => {
  if (part.muted || t - part.start < MIN_PART_SECONDS || partEnd(part) - t < MIN_PART_SECONDS) return null;
  const at = part.from + (t - part.start) * part.rate;
  return [{ ...part, to: at, fadeOut: 0 }, { ...part, id: partId(key), start: t, from: at, fadeIn: 0 }];
};

/**
 * Every track cut at `t`: V1, the clips over it with their sound (`linked`),
 * the dub, the original's clips, music, texts and looks. Captions are the
 * caller's to cut (their words are). `cut` counts what was; none, and nothing changes.
 */
export const cutEverything = (job: WholeJob, t: number, { source, length }: Lengths, linked: boolean): { updates: Partial<BatchJob>; cut: number } => {
  const updates: Partial<BatchJob> = {};
  let cut = 0;
  const run = runsOf(job.videoRuns, source).find((r) => t > r.at + 0.04 && t < r.at + r.to - r.from - 0.04);
  const trim = run ? splitV1(clampTrim(job.videoTrim ?? null, length), t, length) : null;
  if (trim) {
    updates.videoTrim = isTrimmed(trim, length) ? trim : null;
    cut++;
  }
  const splitFrom: Record<string, string> = {};
  const clips = (job.videoInserts ?? []).flatMap((clip) => {
    if (lockedVideo(job, clip) || hiddenVideo(job, clip)) return [clip];
    const halves = splitVideoInsert(clip, t, Infinity, crypto.randomUUID());
    if (!halves) return [clip];
    splitFrom[halves[1].id] = clip.id;
    cut++;
    return halves;
  });
  let edits = job.syncEdits ?? null;
  if (Object.keys(splitFrom).length > 0) {
    const change = updateVideoInserts(job, clips, videoTimelineEnd(clips, length), [], { linked, splitFrom: linked ? splitFrom : {} });
    Object.assign(updates, change);
    if ('syncEdits' in change) edits = change.syncEdits ?? null;
  }
  const locks = new Set(job.syncLockedLanes ?? []);
  const next: SyncEdits = { ...edits };
  const cutLine = (key: string, parts: SyncEditPart[], edit?: SyncLineEdit) => {
    const halves = parts.flatMap((p) => cutPartAt(key, p, t) ?? [p]);
    if (halves.length === parts.length) return;
    next[key] = { ...(edit?.audio && { audio: edit.audio }), ...(edit?.standsFor && { standsFor: edit.standsFor }), parts: halves, locked: true };
    cut++;
  };
  if (!locks.has(DUB_LOCK)) for (const line of job.syncBank?.lines ?? []) cutLine(line.key, partsOf(edits, line, job.syncBank!.sampleRate), edits?.[line.key]);
  // A clip's own sound was cut with it (or stays whole, not linked).
  const own = new Set(clips.map((c) => videoInsertClipKey(c.id)));
  for (const [key, edit] of Object.entries(edits ?? {})) {
    if (isAudioClip(key) ? own.has(key) || locks.has(trackLane(edit.audio?.track ?? '')) : !isOriginalClip(key) || locks.has(DUB_LOCK)) continue;
    cutLine(key, edit.parts, edit);
  }
  if (Object.keys(next).some((key) => next[key] !== edits?.[key])) {
    updates.syncEdits = next;
    if (job.syncBaseReport && job.syncBank) updates.syncReport = measureEdits(job.syncBaseReport, job.syncBank, next);
  }
  const halve = <T extends { id: string }>(list: T[] | null | undefined, split: (item: T) => [T, T] | null): T[] | null => {
    let some = false;
    const out = (list ?? []).flatMap((item) => {
      const halves = split(item);
      if (halves) {
        some = true;
        cut++;
      }
      return halves ?? [item];
    });
    return some ? out : null;
  };
  const texts = halve(job.videoTexts, (x) => splitText(x, t, crypto.randomUUID()));
  if (texts) updates.videoTexts = texts;
  const looks = halve(job.videoLooks, (x) => splitLook(x, t, crypto.randomUUID()));
  if (looks) updates.videoLooks = looks;
  return { updates, cut };
};

/** Everything after a time, held together. */
export interface After {
  /** Where it starts: the time asked for, or V1's next cut when V1 runs on through that. */
  at: number;
  /** The first of it that V1's order hangs on: the timeline opens and closes there. */
  from: number;
  /** How far back it can go, seconds (0 or less): until it meets what stays, on any track. */
  lo: number;
  /** How many things it holds. */
  count: number;
}

/** The dub's lines cut in parts with some on each side of `at`: each part goes by its own place, not with the whole sentence. */
const partedLines = (job: WholeJob, at: number): Map<string, SyncEditPart[]> => {
  const out = new Map<string, SyncEditPart[]>();
  if (!job.syncBank || job.syncLockedLanes?.includes(DUB_LOCK)) return out;
  for (const line of job.syncBank.lines) {
    const parts = job.syncEdits?.[line.key]?.parts;
    if (!parts || parts.length < 2 || parts.some((p) => p.start < at - NEAR && partEnd(p) > at + NEAR)) continue;
    if (parts.some((p) => p.start >= at - NEAR) && parts.some((p) => p.start < at - NEAR)) out.set(line.key, parts);
  }
  return out;
};

/** What each track has: whether it is in the held part, and which track a thing cannot go over another on. */
const spansOf = (job: WholeJob, at: number, source: number) => {
  const out: { start: number; end: number; track: string | null; moves: boolean }[] = [];
  const add = (start: number, end: number, track: string | null, moves = start >= at - NEAR) => out.push({ start, end, track, moves });
  for (const p of piecesOf(runsOf(job.videoRuns, source), job.videoTrim)) add(p.start, p.end, 'v1');
  for (const c of job.videoInserts ?? []) if (!lockedVideo(job, c)) add(c.start, videoInsertEnd(c, Infinity), `v${insertTrack(c)}`);
  for (const x of [...(job.videoTexts ?? []), ...(job.videoLooks ?? [])]) add(x.start, x.end, null);
  const locks = new Set(job.syncLockedLanes ?? []);
  const units = new Map((job.syncBaseReport?.units ?? []).map((u) => [u.key, u]));
  const parted = partedLines(job, at);
  if (!locks.has(DUB_LOCK) && job.syncBank)
    for (const line of job.syncBank.lines) {
      const parts = partsOf(job.syncEdits, line, job.syncBank.sampleRate).filter((p) => !p.muted);
      const unit = units.get(line.key);
      for (const p of parts) {
        // A line goes with the sentence it dubs, as arrangeV1 takes it; cut there with it when a good part of that is on each side.
        const near = unit && !unit.cutAway && !parted.has(line.key) && p.start < unit.srcEnd + 1 && partEnd(p) > unit.srcStart - 1;
        const across = near && at - unit.srcStart >= SPLIT_SPEECH && unit.srcEnd - at >= SPLIT_SPEECH;
        if (across && p.start < at - NEAR && partEnd(p) > at + NEAR) {
          add(p.start, at, 'dub', false);
          add(at, partEnd(p), 'dub', true);
        } else add(p.start, partEnd(p), 'dub', near && !across ? (unit.srcStart + unit.srcEnd) / 2 >= at : undefined);
      }
    }
  for (const [key, edit] of Object.entries(job.syncEdits ?? {}))
    if (isAudioClip(key) && edit.audio?.track !== 'background' && !locks.has(trackLane(edit.audio?.track ?? ''))) for (const p of edit.parts) add(p.start, partEnd(p), `a${edit.audio?.track}`);
  for (const c of job.subtitleEdits?.[subtitleEditKey('target', 'synced')]?.cues ?? []) add(c.start, c.end, null);
  return out;
};

/** What Y holds from `t` on; null when nothing starts there, or V1 runs on to its end with no cut after it. */
export const afterTime = (job: WholeJob, t: number, { source }: Pick<Lengths, 'source'>): After | null => {
  const pieces = piecesOf(runsOf(job.videoRuns, source), job.videoTrim);
  const through = pieces.find((p) => p.start < t - NEAR && p.end > t + NEAR);
  const at = through ? pieces.find((p) => p.start >= through.end - 1e-3)?.start : t;
  if (at === undefined) return null;
  const spans = spansOf(job, at, source);
  const moving = spans.filter((s) => s.moves);
  if (moving.length === 0) return null;
  const from = Math.max(at, Math.min(...moving.map((s) => s.start)));
  let lo = -Math.min(...moving.map((s) => s.start));
  for (const track of new Set(moving.flatMap((s) => (s.track ? [s.track] : [])))) {
    const stays = spans.filter((s) => !s.moves && s.track === track).map((s) => s.end);
    if (stays.length > 0) lo = Math.max(lo, Math.max(...stays) - Math.min(...moving.filter((s) => s.track === track).map((s) => s.start)));
  }
  // The stretch that closes has to be empty on V1.
  const v1 = pieces.filter((p) => p.end <= from + NEAR).map((p) => p.end);
  if (v1.length > 0) lo = Math.max(lo, Math.max(...v1) - from);
  return { at: ms(at), from: ms(from), lo: ms(Math.min(0, lo)), count: moving.length };
};

/** The project with everything `after` holds moved `d` seconds, and how far it went. */
export const moveAfter = (job: WholeJob, after: After, d: number, { source, length }: Lengths): { updates: Partial<BatchJob>; by: number } | null => {
  const by = ms(Math.max(after.lo, d));
  if (Math.abs(by) < 1e-3) return null;
  const held = (start: number) => start >= after.at - NEAR;
  const map = by > 0 ? openMap(after.from, by) : rippleMap(after.from + by, after.from);
  // V1 with its effects and cuts, the dub, captions and background by the map; what lies over V1 whole, by where it starts.
  const bare = { ...job, videoInserts: null, videoTexts: null, videoLooks: null, videoGenerations: undefined, syncMarkers: null } as WholeJob;
  const parted = partedLines(job, after.at);
  const pieces = [...parted.values()].flat().filter((p) => !p.muted);
  // A caption over a part of such a line goes with that part.
  const captionKey = subtitleEditKey('target', 'synced');
  const list = job.subtitleEdits?.[captionKey];
  const over = (cue: { start: number; end: number }) => pieces.some((p) => Math.min(cue.end, partEnd(p)) - Math.max(cue.start, p.start) > (cue.end - cue.start) / 2);
  const split = list?.cues.filter(over) ?? [];
  const updates = arrangeV1(split.length ? { ...bare, subtitleEdits: { ...job.subtitleEdits, [captionKey]: { ...list!, cues: list!.cues.filter((c) => !over(c)) } } } : bare, map, { source, length, link: true });
  if (split.length) {
    const rest = updates.subtitleEdits?.[captionKey] ?? { ...list!, cues: list!.cues.filter((c) => !over(c)) };
    const back = split.map((c) => ((c.start + c.end) / 2 >= after.at ? { ...c, start: ms(c.start + by), end: ms(c.end + by) } : c));
    updates.subtitleEdits = { ...(updates.subtitleEdits ?? job.subtitleEdits), [captionKey]: { ...rest, cues: [...rest.cues, ...back].sort((a, b) => a.start - b.start) } };
  }
  const shift = <T extends { start: number; end: number }>(list: T[] | null | undefined) => list?.map((x) => (held(x.start) ? { ...x, start: ms(x.start + by), end: ms(x.end + by) } : x)) ?? null;
  const locks = new Set(job.syncLockedLanes ?? []);
  const own = new Set((job.videoInserts ?? []).map((c) => videoInsertClipKey(c.id)));
  const edits: SyncEdits = { ...('syncEdits' in updates ? updates.syncEdits : job.syncEdits) };
  for (const [key, parts] of parted) edits[key] = { ...job.syncEdits![key], parts: parts.map((p) => (held(p.start) ? { ...p, start: ms(p.start + by) } : p)) };
  if (parted.size > 0 && (updates.syncBaseReport ?? job.syncBaseReport) && (updates.syncBank ?? job.syncBank)) updates.syncReport = measureEdits((updates.syncBaseReport ?? job.syncBaseReport)!, (updates.syncBank ?? job.syncBank)!, edits);
  for (const [key, edit] of Object.entries(edits)) {
    if (!isAudioClip(key) || edit.audio?.track === 'background' || own.has(key) || locks.has(trackLane(edit.audio?.track ?? ''))) continue;
    if (edit.parts.some((p) => held(p.start))) edits[key] = { ...edit, parts: edit.parts.map((p) => (held(p.start) ? { ...p, start: ms(p.start + by) } : p)) };
  }
  updates.syncEdits = Object.keys(edits).length > 0 ? edits : null;
  updates.videoTexts = shift(job.videoTexts);
  updates.videoLooks = shift(job.videoLooks);
  updates.videoInserts = job.videoInserts ?? null;
  if (job.videoInserts?.length) {
    const clips = job.videoInserts.map((c) => (held(c.start) && !lockedVideo(job, c) ? { ...c, start: ms(c.start + by) } : c));
    Object.assign(updates, updateVideoInserts({ ...job, syncEdits: updates.syncEdits }, clips, videoTimelineEnd(clips, length), [], { linked: true }));
  }
  // Its clips went just now, after V1: what is known of it goes with both.
  if (job.endSlide?.on) updates.endSlide = mapEndSlide(job.endSlide, job, updates, { moved: (t) => movedTime(map, t), outNow: (t) => mapTrim({ start: 0, end: t }, map, length)?.end, runs: runsOf(updates.videoRuns, source) });
  if (job.syncMarkers?.length) updates.syncMarkers = job.syncMarkers.map((m) => (held(m.time) ? { ...m, time: ms(m.time + by) } : m));
  if (job.videoGenerations?.boxes?.length) updates.videoGenerations = { ...job.videoGenerations, boxes: shift(job.videoGenerations.boxes)! };
  else delete updates.videoGenerations;
  return { updates, by };
};

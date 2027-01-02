import type { BatchJob } from '../types';
import { planEndSlide, slideKind } from '../server/lib/endSlidePlan.js';
import { placeNewClip } from './agentClips.ts';
import { isAudioClip, type AudioFileRecord, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import { runsEnd, timelineAt, type V1Runs } from './v1Runs.ts';
import { insertLength, insertTrack, stillClip, topVideoTrack, videoInsertEnd, type VideoInsert, type VideoTrim } from './videoEdit.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';

/*
 * The user's own end slide on a video (2027-01-02, docs/end-slide-mock.html):
 * over the one the original closes on, from the same moment and as long, so a
 * reel stays as long as its original. Given once (server/lib/endSlides.js), it
 * goes on by itself after a dub; here is what it does to the project, with no
 * page and no files read (services/endSlideStore.ts does that).
 *
 * It goes with the dub: a last line that gets longer makes it wait, in the
 * same step of Undo. Moved or trimmed by hand it is the user's, and stays.
 *
 * The MP4 ends at V1's Out, so the slide may move that: to where it ends. What
 * the Out was is kept with it (`outWas`) and comes back when it goes.
 */

export type SlideShape = '9:16' | '3:4' | '1:1' | '16:9';
export interface SlideFile {
  /** Its name in the store. */
  file: string;
  name: string;
  kind: 'image' | 'video';
  w: number;
  h: number;
  duration?: number;
  /** A small still of it, as a data URL. */
  data: string;
}
export interface SlideSet {
  id: string;
  name: string;
  /** The dub language it is for. */
  language: string;
  files: Partial<Record<SlideShape, SlideFile>>;
}
export interface EndSlides {
  rev: number;
  /** It goes on by itself after a dub. */
  on: boolean;
  sets: SlideSet[];
  /** The one to use, by language. */
  picked: Record<string, string>;
  /** Seconds every slide on a reel, or on a wide video, has; unset, each is as long as its original's. */
  lengths: Partial<Record<SlideKind, number>>;
}

/** Reels (tall and square) and wide videos: a length of the user's own is kept for each. */
export type SlideKind = 'tall' | 'wide';
/** How the original ends, as found once in its video (`of`: which file that was): server/lib/endSlideFind.js. */
export interface EndingFound {
  kind: 'slide' | 'moving' | 'none';
  start: number | null;
  end: number | null;
  fade: number;
  black: boolean;
  /** How long the picture before it took to go dark. */
  out: number;
  /** `moving` because something is said over it. */
  said?: boolean;
  /** The video's own length. */
  length: number;
  of: string;
}
export interface Ending {
  start: number;
  end: number;
  fade: number;
  black: boolean;
  out?: number;
}
/** What is heard with it: the music under it goes on, the slide's own sound, or nothing. */
export type SlideSound = 'music' | 'own' | 'none';

export interface EndSlideOn {
  setId: string;
  name: string;
  /** The dub language it is for: a project dubbed again in another gets that one's. */
  language: string;
  shape: SlideShape;
  kind: 'image' | 'video';
  /** A video's own length. */
  duration?: number;
  /** It is lying on these clips: itself, its last frame held, black behind one of another shape, and what is under it while it waits or comes up. */
  clips: { slide: string; held?: string; back?: string; under?: string };
  /** Where the slide's own clip was put, to know one changed by hand; `until`, where the slide ends with its last frame held and all. */
  put: { start: number; length: number; until?: number };
  /** The original's own on the timeline; null when it has none and this comes after `after`, the video's end. */
  ending: Ending | null;
  after: number;
  /** The seconds the user gave it; unset, as long as the original's. */
  own?: number;
  /** `own` is what the user set for every reel, or every wide video, when it was put on: a later change of that leaves a finished video as it is. */
  every?: boolean;
  sound: SlideSound;
  /** The picture's shape it was put on, width / height. */
  aspect: number;
  /** How it lies in the picture: a thin edge over, when it is nearly the video's shape. */
  zoom: number;
  /** Not the video's shape: black behind it. */
  backed: boolean;
  /** How the last picture of the talk lies, as V1 does. */
  talkLies?: Pick<VideoInsert, 'transform' | 'keys'>;
  files: { slide: File; talk: File | null; black: File | null };
  /** V1's Out is here because of the slide: one shorter than the original's, or one past the Out there was. */
  trimmed?: number;
  /** That Out before; unset when V1 had no trim. */
  outWas?: number;
}
/** `off`: the user took it away, or wants none here: it does not come back by itself. */
export interface EndSlideState {
  on?: EndSlideOn | null;
  off?: boolean;
}

type Job = Pick<BatchJob, 'endSlide' | 'endingFound' | 'videoInserts' | 'videoTracks' | 'videoTrim' | 'videoRuns' | 'syncReport' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes'>;

const ms = (t: number) => Math.round(t * 1000) / 1000;
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
/** An Out past any video: V1 to its end (as in services/v1Arrange.ts). */
const OPEN_END = 360000;

/** What is on the video now: null when it was never put on, or its clip was deleted. */
export const endSlideOn = (job: Pick<BatchJob, 'endSlide' | 'videoInserts'>): EndSlideOn | null => {
  const on = job.endSlide?.on;
  return on && (job.videoInserts ?? []).some((c) => c.id === on.clips.slide) ? on : null;
};
/** The slide's clip was moved or trimmed by hand since it was put there. */
export const movedByHand = (job: Pick<BatchJob, 'videoInserts'>, on: EndSlideOn) => {
  const clip = job.videoInserts?.find((c) => c.id === on.clips.slide);
  return !clip || !near(clip.start, on.put.start) || !near(insertLength(clip), on.put.length);
};

/** Where the video goes on to from `t` on V1 without a cut. */
const playsTo = (runs: V1Runs, t: number) => {
  let end = t;
  let from: number | null = null;
  for (const run of [...runs].sort((a, b) => a.at - b.at)) {
    const stop = run.at + run.to - run.from;
    if (from === null ? run.at <= t + 1e-6 && stop > t : near(run.at, end) && near(run.from, from)) [end, from] = [stop, run.to];
  }
  return end;
};
/** The original's ending where it is on the timeline, to where V1 ends when its edge was brought in; null when V1 was cut so that it does not begin there, or not go on. */
export const endingOnTimeline = (found: Pick<EndingFound, 'start' | 'end' | 'fade' | 'black'> & { out?: number }, job: Pick<BatchJob, 'videoRuns' | 'videoTrim' | 'endSlide'>): Ending | null => {
  if (found.start === null || found.end === null) return null;
  const long = found.end - found.start;
  const start = job.videoRuns ? timelineAt(job.videoRuns, found.start + 0.05) : found.start + 0.05;
  const last = job.videoRuns ? timelineAt(job.videoRuns, found.end - 0.1) : found.end - 0.1;
  if (start === null || (last !== null && Math.abs(last - start - (long - 0.15)) > 0.05)) return null;
  const at = ms(start - 0.05);
  if (last === null) {
    const end = ms(playsTo(job.videoRuns!, start));
    return end - at < 1 || (job.videoTrim && job.videoTrim.end < end - 0.1) || job.videoTrim?.removed?.some((r) => r.end > at + 0.05 && r.start < end - 0.05) ? null : { start: at, end, fade: found.fade, black: found.black, ...(found.out && { out: found.out }) };
  }
  // Cut off by the user's own trim; the one made for a shorter slide is not theirs.
  const trim = job.videoTrim?.end;
  const ours = job.endSlide?.on?.trimmed;
  if (trim !== undefined && trim < at + long - 0.1 && !(ours !== undefined && near(trim, ours))) return null;
  if (job.videoTrim?.removed?.some((r) => r.end > at + 0.05 && r.start < at + long - 0.05)) return null;
  return { start: at, end: ms(at + long), fade: found.fade, black: found.black, ...(found.out && { out: found.out }) };
};

/** Where the dub's last word before the original's slide ends (with no slide there, its last word of all). What is said over the original's slide is meant to be. */
export const spokenBefore = (report: BatchJob['syncReport'], ending: Ending | null): number =>
  (report?.units ?? []).reduce((end, u) => (u.cutAway || u.placedEnd === null || (ending && u.srcStart >= ending.start - 0.3) ? end : Math.max(end, u.placedEnd)), 0);

/** A clip the user put there by hand already: over most of the original's slide, and not one that runs under the whole video. */
export const slideByHand = (job: Pick<BatchJob, 'videoInserts' | 'endSlide'>, ending: Ending): VideoInsert | null => {
  const ours = new Set(Object.values(job.endSlide?.on?.clips ?? {}));
  const long = ending.end - ending.start;
  return (job.videoInserts ?? []).find((c) => !c.off && !ours.has(c.id) && insertTrack(c) > 1 && c.start > ending.start - 3 && Math.min(videoInsertEnd(c, Infinity), ending.end) - Math.max(c.start, ending.start) > long * 0.5) ?? null;
};

/** V1's trim as it is without the slide. An Out the user set since is theirs and stays. */
export const trimWithout = (job: Pick<BatchJob, 'videoTrim'>, on: Pick<EndSlideOn, 'trimmed' | 'outWas'>): VideoTrim | null => {
  const trim = job.videoTrim ?? null;
  if (!trim || on.trimmed === undefined || !near(trim.end, on.trimmed)) return trim;
  return on.outWas === undefined && trim.start <= 0.001 && !trim.splits?.length && !trim.removed?.length ? null : { ...trim, end: on.outWas ?? OPEN_END };
};
/** Whether the dub speaks between `from` and `to`. */
const spokenBetween = (report: BatchJob['syncReport'], from: number, to: number) => (report?.units ?? []).some((u) => !u.cutAway && u.placedStart !== null && u.placedEnd !== null && u.placedEnd > from + 0.05 && u.placedStart < to - 0.05);

/* ---------- the sounds under it ---------- */

const partEnd = (p: SyncEditPart) => p.start + (p.to - p.from) / (p.rate || 1);
/** Sounds made quiet for a slide are heard again, each in one piece as it was. */
const heardAgain = (edits: SyncEdits): SyncEdits =>
  Object.fromEntries(
    Object.entries(edits).map(([key, edit]) => {
      if (!edit.parts.some((p) => p.quietFor === 'endSlide')) return [key, edit];
      const parts: SyncEditPart[] = [];
      for (const part of edit.parts) {
        const before = parts[parts.length - 1];
        if (part.quietFor !== 'endSlide') parts.push(part);
        else if (before && part.id.startsWith(`${before.id}~end`) && near(partEnd(before), part.start) && near(before.to, part.from)) parts[parts.length - 1] = { ...before, to: part.to, fadeOut: part.fadeOut };
        else {
          const { quietFor: _quiet, ...rest } = part;
          parts.push({ ...rest, muted: false });
        }
      }
      return [key, { ...edit, parts }];
    })
  );
/** The added sounds (music, the original's background) silent from `from`. */
const quietFrom = (edits: SyncEdits, from: number, but: string): SyncEdits =>
  Object.fromEntries(
    Object.entries(edits).map(([key, edit]) => {
      if (!isAudioClip(key) || key === but || !edit.parts.some((p) => !p.muted && partEnd(p) > from + 0.02)) return [key, edit];
      const parts = edit.parts.flatMap((p): SyncEditPart[] => {
        if (p.muted || partEnd(p) <= from + 0.02) return [p];
        if (p.start >= from - 0.02) return [{ ...p, muted: true, quietFor: 'endSlide' }];
        const cut = p.from + (from - p.start) * (p.rate || 1);
        return [
          { ...p, to: cut, fadeOut: Math.min(0.25, from - p.start) },
          { ...p, id: `${p.id}~end`, start: from, from: cut, fadeIn: 0, muted: true, quietFor: 'endSlide' },
        ];
      });
      return [key, { ...edit, parts }];
    })
  );
/** The slide's own sound not heard, unless it is asked for; it stays there, for when it is. */
const quietOwn = (edits: SyncEdits, key: string): SyncEdits =>
  edits[key]?.parts.some((p) => !p.muted) ? { ...edits, [key]: { ...edits[key], parts: edits[key].parts.map((p) => (p.muted ? p : { ...p, muted: true, quietFor: 'endSlide' as const })) } } : edits;
/** Whether any added sound plays from `from` on: only then there is something to silence. */
export const soundsUnder = (job: Pick<BatchJob, 'syncEdits' | 'endSlide'>, from: number) => {
  const but = job.endSlide?.on ? videoInsertClipKey(job.endSlide.on.clips.slide) : '';
  return Object.entries(job.syncEdits ?? {}).some(([key, edit]) => isAudioClip(key) && key !== but && edit.parts.some((p) => (!p.muted || p.quietFor === 'endSlide') && partEnd(p) > from + 0.1));
};

/* ---------- on and off ---------- */

/** Where the last word of all ends, what is said over the slide too: it stays until then. Not for seconds given to this video alone, nor for what the user's own Out (`out`) leaves out. */
const saidUntil = (job: Pick<BatchJob, 'syncReport'>, on: EndSlideOn, out: number | null) => {
  if (on.own !== undefined && !on.every) return 0;
  const units = (job.syncReport?.units ?? []).filter((u) => !u.cutAway && u.placedStart !== null && (out === null || u.placedStart < out));
  const last = units.reduce((end, u) => Math.max(end, u.placedEnd ?? 0), 0);
  return out === null ? last : Math.min(last, out - 0.1);
};

/** The project with `on` lying where it goes now: put there, or moved there from where it was. `sound`: its own, when it was just added. */
const lay = (job: Job, given: EndSlideOn, sound: AudioFileRecord[] = []): Partial<BatchJob> => {
  // V1's edge may have been brought in or out since.
  const found = given.ending && job.endingFound ? endingOnTimeline(job.endingFound, { videoRuns: job.videoRuns }) : null;
  const on = found ? { ...given, ending: found } : given;
  const free = trimWithout(job, on);
  // The user's own Out, before V1's end: the video is over there, and a slide after it begins there.
  const out = free && free.end < on.after - 0.05 ? free.end : null;
  const plan = planEndSlide({ ending: on.ending, length: on.ending ? on.after : out ?? on.after, spoken: spokenBefore(job.syncReport, on.ending), said: saidUntil(job, on, out), aspect: on.aspect, own: on.own ?? null, file: { kind: on.kind, duration: on.duration } });
  const trim = trimFor(job, on, free, out, plan.end);
  // V1 goes on behind a slide that begins at the Out: black, as after its end, while the slide comes up.
  if (!on.ending && out !== null && plan.fade > 0) plan.under = { start: plan.start, length: plan.fade, black: true };
  const ids = on.clips;
  const mine = new Set(Object.values(ids));
  const was = job.videoInserts ?? [];
  const old = was.find((c) => c.id === ids.slide);
  const rest = was.filter((c) => !mine.has(c.id));
  let clips = rest;
  const hidden = new Set(job.videoTracks?.hidden ?? []);
  const under = plan.under && (plan.under.black ? on.files.black : on.files.talk);
  // Laid again it stays on its tracks, under what the user put over it; it goes on top only when it needs a clip more.
  const has = (id: string | undefined) => was.some((c) => c.id === id);
  const stays = Boolean(old) && (!under || has(ids.under)) && (!(on.backed && on.files.black) || has(ids.back));
  const add = (fresh: VideoInsert) => {
    let track = rest.length || (job.videoTracks?.count ?? 1) > 1 ? topVideoTrack(rest, job.videoTracks) : 2;
    while (hidden.has(track)) track++;
    if (stays) track = insertTrack(was.find((c) => c.id === fresh.id) ?? old!);
    const clip = placeNewClip(clips, { ...fresh, track }, Infinity, job.videoTracks);
    clips = [...clips, clip];
    return clip.id;
  };
  const made: EndSlideOn['clips'] = { slide: ids.slide };
  if (plan.under && under) {
    const id = ids.under ?? `${ids.slide}-under`;
    made.under = add(
      plan.under.black
        ? stillClip(id, on.files.black!, plan.under.start, 2, 'solid', plan.under.length, { color: '#000000' })
        : stillClip(id, on.files.talk!, plan.under.start, 2, 'image', plan.under.length, on.talkLies)
    );
  }
  if (on.backed && on.files.black) made.back = add(stillClip(ids.back ?? `${ids.slide}-back`, on.files.black, plan.start, 2, 'solid', plan.length, { color: '#000000' }));
  // What the user did to the clip's look stays with it.
  const { start: _start, length: _length, track: _track, speed: _speed, fadeIn: _fadeIn, ...look } = old ?? ({ ownColor: true, ...(on.zoom !== 1 && { transform: { zoom: on.zoom, x: 0, y: 0, rotation: 0 } }) } as Partial<VideoInsert>);
  const fadeIn = plan.fade > 0 ? { fadeIn: plan.fade } : {};
  const plays = on.kind === 'video' ? ms(Math.min(plan.length, on.duration! / plan.pace)) : plan.length;
  add(
    on.kind === 'video'
      ? { ...look, id: ids.slide, file: on.files.slide, start: plan.start, duration: on.duration!, from: 0, length: plays, ...(plan.pace !== 1 && { speed: plan.pace }), ...fadeIn }
      : stillClip(ids.slide, on.files.slide, plan.start, 2, 'image', plan.length, { ...look, ...fadeIn })
  );
  if (on.kind === 'video' && plan.length - plays > 0.02) {
    made.held = add({ ...look, id: ids.held ?? `${ids.slide}-held`, file: on.files.slide, start: ms(plan.start + plays), duration: on.duration!, from: Math.max(0, on.duration! - 0.08), freeze: true, length: ms(plan.length - plays) });
  }
  const soundJob = {
    ...job,
    syncEdits: heardAgain(job.syncEdits ?? {}),
    // Its own sound put there again: once, whatever is left of it.
    ...(sound.length > 0 && { syncAudioFiles: (job.syncAudioFiles ?? []).filter((f) => !sound.some((s) => s.id === f.id)), syncAudioTracks: (job.syncAudioTracks ?? []).filter((t) => t.videoInsertId !== ids.slide) }),
  };
  const updates: Partial<BatchJob> = { ...updateVideoInserts(soundJob, clips, Infinity, sound) };
  const edits = updates.syncEdits ?? soundJob.syncEdits;
  const key = videoInsertClipKey(ids.slide);
  const heard = on.sound === 'own' ? edits : quietOwn(edits, key);
  const quiet = on.sound === 'music' ? heard : quietFrom(heard, plan.start, key);
  if (JSON.stringify(quiet) !== JSON.stringify(job.syncEdits ?? {})) updates.syncEdits = quiet;
  if (!sameTrim(trim.trim, job.videoTrim)) updates.videoTrim = trim.trim;
  const { trimmed: _trimmed, outWas: _outWas, ...kept } = on;
  updates.endSlide = { on: { ...kept, clips: made, put: { start: plan.start, length: plays, until: plan.end }, ...(trim.ours && { trimmed: trim.trim!.end, ...(free && { outWas: free.end }) }) } };
  return updates;
};
const sameTrim = (a: VideoTrim | null | undefined, b: VideoTrim | null | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** V1's trim with the slide ending at `end`: `free` is the one without it, `out` the user's own Out in it. */
const trimFor = (job: Job, on: EndSlideOn, free: VideoTrim | null, out: number | null, end: number): { trim: VideoTrim | null; ours?: boolean } => {
  // Set over the slide since it was put there: the video is to end in it.
  if (free && on.put.until !== undefined && free.end < on.put.until - 0.05 && !(on.trimmed !== undefined && near(job.videoTrim?.end ?? 0, on.trimmed))) return { trim: free };
  // Shorter than the original's: the video ends with it, and the original's own never shows after it.
  if (on.ending && end < on.ending.end - 0.04 && (!free || free.end > end + 0.02)) return { trim: { ...free, start: free?.start ?? 0, end }, ours: true };
  if (!free || free.end >= end - 0.02) return { trim: free };
  if (out !== null && spokenBetween(job.syncReport, out, end)) throw new Error('The dub still speaks after your Out point, so the slide can’t go there. Leave that part out on V1, or move Out, and put the slide on again.');
  return { trim: { ...free, end }, ours: true };
};

/** The slide taken off: the clips it lay on, the sounds as they were, the video as long as it was. */
export const takeOffEndSlide = (job: Job, off = true): Partial<BatchJob> => {
  const on = job.endSlide?.on;
  const state: EndSlideState | null = off ? { off: true } : null;
  if (!on) return { endSlide: state };
  const mine = new Set(Object.values(on.clips));
  const edits = heardAgain(job.syncEdits ?? {});
  const updates = updateVideoInserts({ ...job, syncEdits: edits }, (job.videoInserts ?? []).filter((c) => !mine.has(c.id)), Infinity, []);
  const trim = trimWithout(job, on);
  return { ...updates, ...(!('syncEdits' in updates) && JSON.stringify(edits) !== JSON.stringify(job.syncEdits ?? {}) && { syncEdits: edits }), ...(!sameTrim(trim, job.videoTrim) && { videoTrim: trim }), endSlide: state };
};

/** Put on the video, in the place of one that is there. */
export const putEndSlide = (job: Job, fresh: Omit<EndSlideOn, 'put'>, sound: AudioFileRecord[] = []): Partial<BatchJob> => {
  const cleared = job.endSlide?.on ? { ...job, ...takeOffEndSlide(job, false) } : job;
  return { ...(cleared !== job && pick(cleared, job)), ...lay(cleared, { ...fresh, put: { start: 0, length: 0 } }, sound) };
};
const pick = (now: Job, was: Job): Partial<BatchJob> => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k as keyof Job]));

/** What was made for the project (services/endSlideStore.ts), for where the original's ending is by now; null when V1 was cut there since. */
export const freshNow = <T extends Omit<EndSlideOn, 'put'>>(fresh: T, found: EndingFound, job: Pick<BatchJob, 'videoRuns' | 'videoTrim' | 'endSlide'>): T | null => {
  const ending = fresh.ending && endingOnTimeline(found, job);
  return fresh.ending && !ending ? null : { ...fresh, ending, after: job.videoRuns ? runsEnd(job.videoRuns) : found.length };
};

/** One slide put on in the place of another: its seconds stay, unless the picture is of the other kind now and they were those for every video of the first. */
export const withLengthOf = <T extends Omit<EndSlideOn, 'put'>>(fresh: T, was: EndSlideOn | null): T => {
  if (!was || (slideKind(was.aspect) !== slideKind(fresh.aspect) && (was.own === undefined || was.every))) return fresh;
  const { own: _own, every: _every, ...rest } = fresh;
  return { ...rest, ...(was.own !== undefined && { own: was.own }), ...(was.every && { every: true }) } as T;
};

/** Where its seconds are from: the original, what every such video has (`all`, as it is set now), or this video only. */
export const lengthFrom = (on: Pick<EndSlideOn, 'own' | 'every'>, all: number | null): 'original' | 'all' | 'own' => (on.own === undefined ? 'original' : on.every && all !== null && Math.abs(on.own - all) < 0.005 ? 'all' : 'own');

/** Changed in its Inspector: its own length (null: as the original's again; `every`: it is the one for all) or its sound. What was moved by hand goes back to its place. */
export const changeEndSlide = (job: Job, change: { own?: number | null; every?: boolean; sound?: SlideSound }, sound: AudioFileRecord[] = []): Partial<BatchJob> => {
  const on = endSlideOn(job);
  if (!on) return {};
  const { own, every, ...rest } = on;
  const next = change.own === undefined ? own : change.own ?? undefined;
  const all = next !== undefined && (change.own === undefined ? every : change.every);
  // A length asked for is to be seen whole: an Out set over the slide gives way to it.
  const put = change.own === undefined ? on.put : { start: on.put.start, length: on.put.length };
  return lay(job, { ...rest, put, ...(next !== undefined && { own: Math.min(60, Math.max(1, ms(next))) }), ...(all && { every: true }), ...(change.sound && { sound: change.sound }) }, sound);
};

/**
 * V1 was rearranged (services/v1Arrange.ts): where the slide and the original's
 * ending are goes along. `moved`: where a time of before is now, null when it
 * is gone; `outNow`: the same for an Out point; `runs`: V1 as it is now.
 */
export const mapEndSlide = (
  state: EndSlideState,
  was: Pick<BatchJob, 'videoInserts' | 'videoTrim'>,
  now: Pick<BatchJob, 'videoInserts' | 'videoTrim'>,
  { moved, outNow, runs }: { moved: (t: number) => number | null; outNow: (t: number) => number | undefined; runs: V1Runs }
): EndSlideState => {
  const on = state.on;
  const clip = on && now.videoInserts?.find((c) => c.id === on.clips.slide);
  if (!on || !clip) return state;
  let ending = on.ending;
  if (ending) {
    // Its end cut off, or a part in it: still the one to cover, as far as it goes now. Only one that does not begin any more is gone.
    const [a, b] = [moved(ending.start + 0.05), moved(ending.end - 0.1)];
    ending = a === null ? null : { ...ending, start: ms(a - 0.05), end: ms(b !== null && b > a ? b + 0.1 : playsTo(runs, a)) };
  }
  const { trimmed, outWas, ...rest } = on;
  const ours = trimmed !== undefined && was.videoTrim && near(was.videoTrim.end, trimmed) && now.videoTrim;
  const out = outWas === undefined ? undefined : outNow(outWas);
  // By hand before, it is so after; cut shorter with V1, it is from now on.
  const put = movedByHand(was, on) ? on.put : { start: clip.start, length: on.put.length, ...(on.put.until !== undefined && { until: ms(clip.start + on.put.until - on.put.start) }) };
  return { ...state, on: { ...rest, ending, after: ms(runsEnd(runs)), put, ...(ours && { trimmed: now.videoTrim!.end, ...(out !== undefined && { outWas: out }) }) } };
};

/**
 * What `updates` does to the slide, in the same step: a dub that changes takes
 * it with its last word, and so does one that changed while another timeline was
 * open; its clip deleted, all that came with it goes. Left alone when it was
 * moved by hand or nothing of it changes.
 */
export const withEndSlideFollowing = (job: BatchJob, updates: Partial<BatchJob>): Partial<BatchJob> => {
  if ('projectHistory' in updates) return updates;
  const now = { ...job, ...updates };
  const switched = Boolean(updates.videoTimelines && (updates.videoTimelines.current !== (job.videoTimelines?.current ?? 'main') || updates.videoTimelines.list.length !== (job.videoTimelines?.list.length ?? 1)));
  const gone = now.endSlide?.on;
  if (!switched && gone && job.videoInserts?.some((c) => c.id === gone.clips.slide) && !now.videoInserts?.some((c) => c.id === gone.clips.slide)) return { ...updates, ...takeOffEndSlide(now) };
  if (!switched && (!('syncReport' in updates) || 'endSlide' in updates || 'videoInserts' in updates)) return updates;
  const on = endSlideOn(now);
  if (!on || !now.syncReport || movedByHand(now, on)) return updates;
  const same = (ending: Ending | null) => near(spokenBefore(job.syncReport, ending), spokenBefore(now.syncReport, ending));
  if (!switched && same(on.ending) && same(null)) return updates;
  let moved: Partial<BatchJob>;
  try {
    moved = lay(now, on);
  } catch (err) {
    // The dub's change goes ahead whatever happens to the slide.
    console.warn('The end slide could not follow the dub:', err);
    return updates;
  }
  return moved.endSlide?.on && near(moved.endSlide.on.put.start, on.put.start) && near(moved.endSlide.on.put.length, on.put.length) && moved.endSlide.on.clips.under === on.clips.under ? updates : { ...updates, ...moved };
};

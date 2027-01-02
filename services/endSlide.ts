import type { BatchJob } from '../types';
import { planEndSlide, slideKind } from '../server/lib/endSlidePlan.js';
import { placeNewClip } from './agentClips.ts';
import { isAudioClip, type AudioFileRecord, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import { timelineAt } from './v1Runs.ts';
import { insertLength, insertTrack, stillClip, topVideoTrack, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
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
  shape: SlideShape;
  kind: 'image' | 'video';
  /** A video's own length. */
  duration?: number;
  /** It is lying on these clips: itself, its last frame held, black behind one of another shape, and what is under it while it waits or comes up. */
  clips: { slide: string; held?: string; back?: string; under?: string };
  /** Where the slide's own clip was put, to know one changed by hand. */
  put: { start: number; length: number };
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
  /** V1 ends here because the slide was made shorter than the original's. */
  trimmed?: number;
}
/** `off`: the user took it away, or wants none here: it does not come back by itself. */
export interface EndSlideState {
  on?: EndSlideOn | null;
  off?: boolean;
}

type Job = Pick<BatchJob, 'endSlide' | 'videoInserts' | 'videoTracks' | 'videoTrim' | 'videoRuns' | 'syncReport' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes'>;

const ms = (t: number) => Math.round(t * 1000) / 1000;
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;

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

/** The original's ending where it is on the timeline; null when V1 was cut so that it is not there whole. */
export const endingOnTimeline = (found: Pick<EndingFound, 'start' | 'end' | 'fade' | 'black'> & { out?: number }, job: Pick<BatchJob, 'videoRuns' | 'videoTrim' | 'endSlide'>): Ending | null => {
  if (found.start === null || found.end === null) return null;
  const long = found.end - found.start;
  const start = job.videoRuns ? timelineAt(job.videoRuns, found.start + 0.05) : found.start + 0.05;
  const last = job.videoRuns ? timelineAt(job.videoRuns, found.end - 0.1) : found.end - 0.1;
  if (start === null || last === null || Math.abs(last - start - (long - 0.15)) > 0.05) return null;
  const at = ms(start - 0.05);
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
/** Whether any added sound plays from `from` on: only then there is something to silence. */
export const soundsUnder = (job: Pick<BatchJob, 'syncEdits' | 'endSlide'>, from: number) => {
  const but = job.endSlide?.on ? videoInsertClipKey(job.endSlide.on.clips.slide) : '';
  return Object.entries(job.syncEdits ?? {}).some(([key, edit]) => isAudioClip(key) && key !== but && edit.parts.some((p) => (!p.muted || p.quietFor === 'endSlide') && partEnd(p) > from + 0.1));
};

/* ---------- on and off ---------- */

/** The project with `on` lying where it goes now: put there, or moved there from where it was. `sound`: its own, when it was just added. */
const lay = (job: Job, on: EndSlideOn, sound: AudioFileRecord[] = []): Partial<BatchJob> => {
  const plan = planEndSlide({ ending: on.ending, length: on.after, spoken: spokenBefore(job.syncReport, on.ending), aspect: on.aspect, own: on.own ?? null, file: { kind: on.kind, duration: on.duration } });
  const ids = on.clips;
  const mine = new Set(Object.values(ids));
  const was = job.videoInserts ?? [];
  const old = was.find((c) => c.id === ids.slide);
  const rest = was.filter((c) => !mine.has(c.id));
  let clips = rest;
  const hidden = new Set(job.videoTracks?.hidden ?? []);
  const add = (fresh: VideoInsert) => {
    let track = rest.length || (job.videoTracks?.count ?? 1) > 1 ? topVideoTrack(rest, job.videoTracks) : 2;
    while (hidden.has(track)) track++;
    const clip = placeNewClip(clips, { ...fresh, track }, Infinity, job.videoTracks);
    clips = [...clips, clip];
    return clip.id;
  };
  const made: EndSlideOn['clips'] = { slide: ids.slide };
  if (plan.under && (plan.under.black ? on.files.black : on.files.talk)) {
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
  const soundJob = { ...job, syncEdits: heardAgain(job.syncEdits ?? {}) };
  const updates: Partial<BatchJob> = { ...updateVideoInserts(soundJob, clips, Infinity, sound) };
  const edits = updates.syncEdits ?? soundJob.syncEdits;
  const quiet = on.sound === 'music' ? edits : quietFrom(edits, plan.start, videoInsertClipKey(ids.slide));
  if (JSON.stringify(quiet) !== JSON.stringify(job.syncEdits ?? {})) updates.syncEdits = quiet;
  // Shorter than the original's: the video ends with it, and the original's own never shows after it.
  const short = on.ending && plan.end < on.ending.end - 0.04 ? plan.end : undefined;
  Object.assign(updates, trimFor(job, on, short));
  const { trimmed: _trimmed, ...kept } = on;
  updates.endSlide = { on: { ...kept, clips: made, put: { start: plan.start, length: plays }, ...(short !== undefined && { trimmed: short }) } };
  return updates;
};
/** V1's trim moved to a slide's end, or back when it was there for one. */
const trimFor = (job: Job, on: EndSlideOn, short: number | undefined): Partial<BatchJob> => {
  const trim = job.videoTrim;
  const ours = on.trimmed !== undefined && trim && near(trim.end, on.trimmed);
  if (short !== undefined) return trim && near(trim.end, short) ? {} : { videoTrim: { ...trim, start: trim?.start ?? 0, end: short } };
  if (!ours) return {};
  const end = Math.max(on.ending?.end ?? 0, on.after);
  return { videoTrim: trim.start > 0.001 || trim.splits?.length || trim.removed?.length ? { ...trim, end } : null };
};

/** The slide taken off: the clips it lay on, the sounds as they were, the video as long as it was. */
export const takeOffEndSlide = (job: Job, off = true): Partial<BatchJob> => {
  const on = job.endSlide?.on;
  const state: EndSlideState | null = off ? { off: true } : null;
  if (!on) return { endSlide: state };
  const mine = new Set(Object.values(on.clips));
  const edits = heardAgain(job.syncEdits ?? {});
  const updates = updateVideoInserts({ ...job, syncEdits: edits }, (job.videoInserts ?? []).filter((c) => !mine.has(c.id)), Infinity, []);
  return { ...updates, ...(!('syncEdits' in updates) && JSON.stringify(edits) !== JSON.stringify(job.syncEdits ?? {}) && { syncEdits: edits }), ...trimFor(job, on, undefined), endSlide: state };
};

/** Put on the video, in the place of one that is there. */
export const putEndSlide = (job: Job, fresh: Omit<EndSlideOn, 'put'>, sound: AudioFileRecord[] = []): Partial<BatchJob> => {
  const cleared = job.endSlide?.on ? { ...job, ...takeOffEndSlide(job, false) } : job;
  return { ...(cleared !== job && pick(cleared, job)), ...lay(cleared, { ...fresh, put: { start: 0, length: 0 } }, sound) };
};
const pick = (now: Job, was: Job): Partial<BatchJob> => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k as keyof Job]));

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
  return lay(job, { ...rest, ...(next !== undefined && { own: Math.min(60, Math.max(1, ms(next))) }), ...(all && { every: true }), ...(change.sound && { sound: change.sound }) }, sound);
};

/**
 * `updates` changes the dub: the slide goes with its last word, in the same
 * step. Left alone when it was moved by hand or nothing of it changes.
 */
export const withEndSlideFollowing = (job: BatchJob, updates: Partial<BatchJob>): Partial<BatchJob> => {
  if (!('syncReport' in updates) || 'projectHistory' in updates || 'endSlide' in updates || 'videoInserts' in updates) return updates;
  const on = endSlideOn(job);
  if (!on || movedByHand(job, on)) return updates;
  const now = { ...job, ...updates };
  if (!now.syncReport || near(spokenBefore(job.syncReport, on.ending), spokenBefore(now.syncReport, on.ending))) return updates;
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

import { grownForGood } from './comp/grow.ts';
import type { BatchJob } from '../types';
import { cleanMasks, stickMask } from './clipMasks.ts';
import { followFrames, type Follow } from './follow.ts';
import { maskJob, v1MaskJob, onClock, pictureSize, pictureUnder, type OnScreen } from './followPicture.ts';
import { runFollow } from './followRun.ts';
import { isSheet } from './plane.ts';
import { stickText, type TextItem } from './textOverlay.ts';
import { cleanV1Fx, maskStretch, setV1Fx, v1SourceTime } from './v1Fx.ts';
import { sourceAt } from './v1Runs.ts';
import { mainKeys, mainTransform, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import { cropSize, normalizeFrame } from './videoFrame.ts';

/*
 * Stick to a thing for AI apps: a text (dhvani_app_edit_text `stick`) or a
 * clip's mask (dhvani_app_clips `stickMask`) goes with what is in a box on the
 * picture, found as the Inspector's own button finds it.
 */

export interface StickAsk {
  /** The box round the thing, shares of the frame: its middle and size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The moment of the timeline the box is drawn at; the middle of its owner's time when left out. */
  at?: number;
  size?: boolean;
  turn?: boolean;
  smooth?: number;
  hide?: boolean;
  /** Lies on it as if printed there (a sign, a screen, a page). */
  flat?: boolean;
  /** Not on a thing but at a place in the scene, worked out from how the camera moves: stand (facing the camera), lie (on the floor or the wall in the box). */
  scene?: 'stand' | 'lie';
  /** With `flat`: the thing's own four corners at `at`, from the top left round by the right, when it is seen at an angle there. */
  corners?: [number, number][];
}

const share = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
export const readStick = (raw: unknown): StickAsk => {
  const r = (raw ?? {}) as StickAsk;
  if (!share(r.x) || !share(r.y) || !share(r.w) || !share(r.h) || r.w < 0.005 || r.h < 0.005)
    throw new Error('stick takes the box round the thing as shares of the picture: x, y (its middle), w, h (0-1), and at (the second it is there). Look at dhvani_app_frames first.');
  if (r.corners !== undefined && !(Array.isArray(r.corners) && r.corners.length === 4 && r.corners.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) && isSheet(r.corners.flat())))
    throw new Error('corners is the four corners of the flat thing, [[x, y] top left, top right, bottom right, bottom left], shares of the picture.');
  if (r.scene !== undefined && r.scene !== 'stand' && r.scene !== 'lie') throw new Error('scene is stand (the text faces the camera at that place) or lie (it lies on the floor or the wall in the box).');
  return r;
};
const asked = (follow: Follow, r: StickAsk): Follow => ({
  ...follow,
  ...((r.flat || r.corners) && follow.quad && { flat: true, ...(r.corners && { corners: r.corners.flat() }) }),
  ...(typeof r.size === 'boolean' && { size: r.size }),
  ...(typeof r.turn === 'boolean' && { turn: r.turn }),
  ...(typeof r.smooth === 'number' && { smooth: Math.min(1, Math.max(0, r.smooth)) }),
  ...(r.hide === true && { hide: true }),
});
/** What was found, in short: the path itself is thousands of numbers. */
export const followSaid = (f: Follow) => {
  const lost = (f.lost ?? []).reduce((n, [a, b]) => n + b - a + 1, 0);
  return { frames: followFrames(f), foundIn: followFrames(f) - lost, size: f.size, turn: f.turn, smooth: f.smooth, ...(f.scene ? { inTheScene: true } : f.flat && { flat: true }), ...(f.hide && { hide: true }) };
};
/** A text as it is told to an AI app. */
export const textSaid = (t: TextItem) => {
  // A motion title's layers by the numbers they are drawn with: its plates may have grown with their words.
  const comp = t.comp && grownForGood(t.comp);
  return { ...t, ...(comp ? { comp } : {}), ...(t.follow ? { follow: followSaid(t.follow) } : {}) };
};

/** A project's frame, for finding which picture a thing is in; `video` is V1's file. */
const screenOf = async (job: BatchJob, video: File, limit: number): Promise<OnScreen> => {
  const size = await pictureSize(video);
  const frame = normalizeFrame(job.videoFrame);
  const move = mainTransform(job.videoTransform);
  const shape = size && (frame.ratio === 'source' ? size : cropSize(size, frame.ratio));
  return {
    clips: job.videoInserts ?? [],
    limit,
    tracks: job.videoTracks,
    v1: { source: { file: video }, size, moment: (t) => sourceAt(job.videoRuns, v1SourceTime(move.fx, t).t), frame, move, keys: mainKeys(job.videoTransform), off: Boolean(job.videoTracks?.v1Off) },
    aspect: shape ? shape.width / shape.height : 16 / 9,
  };
};
const within = (start: number, end: number, at: number | undefined) => Math.min(end - 0.001, Math.max(start, at ?? (start + end) / 2));

/** `item` stuck to what is in the box. */
export const stickTextTo = async (job: BatchJob, video: File, limit: number, item: TextItem, ask: StickAsk): Promise<TextItem> => {
  const on = await screenOf(job, video, limit);
  const t = within(item.start, item.end, ask.at);
  const picture = await pictureUnder(on, ask, t);
  if (!picture) throw new Error(`There is no video there at ${t.toFixed(2)} s to follow.`);
  const made = await runFollow({ ...onClock(picture, item.start), start: 0, end: item.end - item.start, at: t - item.start, box: { x: ask.x, y: ask.y, w: ask.w, h: ask.h }, ...(ask.scene && { scene: ask.scene }) }, { signal: AbortSignal.timeout(100_000) });
  if ('why' in made) throw new Error(made.why);
  // In the scene the box is where the text goes; keyframes of its own have the last word.
  const at = ask.scene && !item.keys?.x && !item.keys?.y ? { ...stickText(item, undefined, t), x: ask.x, y: ask.y } : item;
  return stickText(at, asked(made.follow, ask), t);
};

/** A clip with one of its masks stuck to what is in the box, in the clip's own picture. */
export const stickClipMask = async (job: BatchJob, video: File | null, limit: number, clip: VideoInsert, maskId: string, ask: StickAsk): Promise<VideoInsert> => {
  const masks = cleanMasks(clip.masks) ?? [];
  if (!masks.some((m) => m.id === maskId)) throw new Error(`The clip has no mask ${maskId}; dhvani_app_clips lists them.`);
  const t = within(clip.start, videoInsertEnd(clip, limit), ask.at);
  const aspect = video ? (await screenOf(job, video, limit)).aspect : 16 / 9;
  const work = await maskJob(clip, limit, aspect, ask, t);
  if (!work) throw new Error('This clip’s picture does not move: there is nothing to follow.');
  const made = await runFollow(work, { signal: AbortSignal.timeout(100_000) });
  if ('why' in made) throw new Error(made.why);
  return { ...clip, masks: masks.map((m) => (m.id === maskId ? stickMask(m, asked(made.follow, ask), work.at) : m)) };
};

/** V1's Transform with one of its masks stuck to what is in the box. */
export const stickV1Mask = async (job: BatchJob, video: File, limit: number, maskId: string, ask: StickAsk): Promise<NonNullable<BatchJob['videoTransform']>> => {
  const move = mainTransform(job.videoTransform);
  const holder = (move.fx ?? []).find((e) => e.masks?.some((m) => m.id === maskId));
  if (!holder) throw new Error(`V1 has no mask ${maskId}; dhvani_app_v1_effects without set lists them.`);
  const end = Math.min(holder.end, limit);
  const t = within(holder.start, end, ask.at);
  const at = maskStretch(move.fx, { start: holder.start, end }, t);
  const work = v1MaskJob(await screenOf(job, video, limit), at, ask, t);
  if (!work) throw new Error(`There is no video there at ${t.toFixed(2)} s to follow.`);
  const made = await runFollow(work, { signal: AbortSignal.timeout(100_000) });
  if ('why' in made) throw new Error(made.why);
  const masks = at.masks!.map((m) => (m.id === maskId ? stickMask(m, asked(made.follow, ask), work.at) : m));
  const keys = mainKeys(job.videoTransform);
  return { ...move, fx: setV1Fx(cleanV1Fx(move.fx), holder, { masks, masksFrom: holder.masksFrom ?? 0 }), ...(keys && { keys }) };
};

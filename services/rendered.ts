import { cleanRamp } from '../server/lib/clipFx.js';
import { keepKeysInPlace } from './clipFill.ts';
import { insertFrom, insertLength, insertSpeed, mediaKey, type VideoInsert } from './videoEdit.ts';
import { personPass, personPasses } from './personLook.ts';
import { normalizeLooks, type VideoLook } from './videoLooks.ts';
import { cleanMasks, masksOn } from './clipMasks.ts';
import { cleanEffects, mayClear } from './videoEffects.ts';
import type { CutFx } from './cutFx.ts';
import type { V1Fx } from './v1Fx.ts';

/*
 * Render in place (Resolve's): what makes a clip heavy to play (its speed
 * ramp, steadying, colours, the person cut out of it) made once into a file
 * that plays in its stead in the preview. The clip itself keeps its own file
 * and settings: the MP4 and Resolve are always made from those, and taking
 * the render off changes nothing else.
 */

/** A clip's render: what plays for the stretch of its file it covers. */
export interface ClipRender {
  file: File;
  duration: number;
  /** What it was made of: another setting, and it is out of date. */
  key: string;
  /** The moment of the clip's own file it starts at. */
  from: number;
}
/** A stretch of V1 rendered. */
export interface V1Render {
  start: number;
  end: number;
  file: File;
  key: string;
}
export type RenderState = 'none' | 'ready' | 'old';

const ms = (v: number) => Math.round(v * 1000) / 1000;
const bare = ({ versions: _v, version: _n, showOnly: _s, ...look }: NonNullable<VideoInsert['look']>) => look;

/** Motion's effects that go in its render. A render is a plain video, with nothing clear in it: ones that may take part of the picture away stay live, and its look, which goes over them, with them; so do ones on a masked picture, for its masks come before them. */
const inRender = (clip: VideoInsert) => {
  const effects = cleanEffects(clip.effects);
  return mayClear(effects) || (effects && masksOn(cleanMasks(clip.masks))) ? { effects: undefined, look: undefined } : { effects, look: clip.look ?? undefined };
};
/** Its render is of just this stretch, moved or trimmed no more: its ramp, its effects' clock or its one frame are its start's. */
const wholeOnly = (clip: VideoInsert) => Boolean(clip.freeze || cleanRamp(clip.ramp) || inRender(clip).effects);
/** The clip with only what its render has of it. */
export const renderParts = (clip: VideoInsert): VideoInsert => ({ ...clip, ...inRender(clip) });

/** What of a clip goes into its render. Its size, place, crop, fades, keyframes, masks and green screen stay live: they cost little. */
export const renderKey = (clip: VideoInsert): string => {
  const ramp = cleanRamp(clip.ramp);
  const { effects, look } = inRender(clip);
  return JSON.stringify([mediaKey(clip.file), insertSpeed(clip), clip.slow ?? '', clip.stabilise ?? false, look ? bare(look) : null, clip.freeze ? insertFrom(clip) : null, ramp ? [ramp, insertFrom(clip), insertLength(clip)] : null, ...(effects ? [effects, clip.effectsFrom ?? 0, insertFrom(clip), insertLength(clip)] : [])]);
};

/** How much there is to render: 0 for a clip that plays as easily as its file. */
export const clipWeight = (clip: VideoInsert): number => {
  if (clip.still) return 0;
  const parts = inRender(clip);
  const look = parts.look ? normalizeLooks([{ ...parts.look, id: 'c', start: 0, end: 1 }])[0] : undefined;
  return (look && personPass(look) ? 2 : 0) + (clip.stabilise ? 2 : 0) + (clip.slow === 'smooth' ? 2 : 0) + (look ? 1 : 0) + (parts.effects ? 1 : 0) + (cleanRamp(clip.ramp) || insertSpeed(clip) > 1.5 ? 1 : 0);
};
/** Heavy enough to be marked on the timeline. */
export const isHeavy = (clip: VideoInsert) => clipWeight(clip) >= 2;

export const renderState = (clip: VideoInsert): RenderState => {
  const r = clip.rendered;
  if (!r) return 'none';
  if (r.key !== renderKey(clip)) return 'old';
  const into = wholeOnly(clip) ? 0 : (insertFrom(clip) - r.from) / insertSpeed(clip);
  return into > -0.02 && into + insertLength(clip) <= r.duration + 0.05 ? 'ready' : 'old';
};

/** The clip as the preview plays it: from its render while that is up to date, else as it is. */
export const asRendered = (clip: VideoInsert): VideoInsert => {
  const r = clip.rendered;
  if (!r || renderState(clip) !== 'ready') return clip;
  const { speed: _s, ramp: _r, slow: _sl, stabilise: _st, freeze: _f, rendered: _d, takes: _t, reversed: _rv, ...rest } = clip;
  const from = wholeOnly(clip) ? 0 : Math.max(0, (insertFrom(clip) - r.from) / insertSpeed(clip));
  const live = inRender(clip);
  if (live.look) rest.look = undefined;
  if (live.effects) rest.effects = rest.effectsFrom = undefined;
  return keepKeysInPlace(clip, { ...rest, file: r.file, duration: r.duration, from: ms(from), length: insertLength(clip) });
};

/** The stretch of a clip's file to render: what it plays, and a second more either side so a small trim still has it. */
export const renderSpan = (clip: VideoInsert): { from: number; length: number } => {
  const speed = insertSpeed(clip);
  if (wholeOnly(clip)) return { from: insertFrom(clip), length: insertLength(clip) };
  const from = Math.max(0, insertFrom(clip) - speed);
  const to = Math.min(clip.duration, insertFrom(clip) + (insertLength(clip) + 1) * speed);
  return { from: ms(from), length: ms((to - from) / speed) };
};

export interface V1Parts {
  looks: VideoLook[];
  fx?: V1Fx[];
  cutFx: CutFx[];
  /** The moment of the file V1 shows at a time. */
  source: (t: number) => number | null;
}
/** What of V1 between two times goes into its render: its own effects, the looks on the person, and Smooth Cuts. The other looks lie over the clips too, so they stay live. */
export const v1RenderKey = (start: number, end: number, { looks, fx = [], cutFx, source }: V1Parts): string => {
  const over = (a: number, b: number) => b > start + 1e-3 && a < end - 1e-3;
  const at = [0.001, 0.25, 0.5, 0.75, 0.999].map((k) => source(start + (end - start) * k)?.toFixed(2) ?? '-');
  return JSON.stringify([
    at,
    personPasses(looks).filter((p) => over(p.start, p.end)).map(({ show: _s, ...p }) => p),
    fx.filter((f) => over(f.start, f.end)),
    cutFx.filter((f) => (f.kind === 'smooth' || f.kind === 'made') && over(f.at - f.seconds, f.at + f.seconds)).map((f) => (f.join ? [f.at, f.seconds, f.join] : [f.at, f.seconds])),
  ]);
};
/** Whether V1 is heavy to play between two times. */
export const v1Heavy = (start: number, end: number, { looks, fx = [] }: Pick<V1Parts, 'looks' | 'fx'>): boolean =>
  personPasses(looks).some((p) => p.end > start + 1e-3 && p.start < end - 1e-3) || fx.some((f) => f.end > start + 1e-3 && f.start < end - 1e-3 && (f.stabilise || f.effects || f.slow === 'smooth' || (f.chroma && f.glitch)));
/** V1's renders that are up to date. */
export const v1Ready = (list: V1Render[] | undefined, parts: V1Parts): V1Render[] => (list ?? []).filter((r) => r.key === v1RenderKey(r.start, r.end, parts));

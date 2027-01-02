/*
 * Video edit: the dubbed video with its audio and captions on one timeline.
 * What the window shows comes from what the project already has (the review
 * video, the synced dub, the subtitles timed to it); nothing here changes them.
 */

import { cleanV1Fx, withOldBlur, type V1Fx } from './v1Fx.ts';
import { cleanFades, type V1Fade } from './v1Fades.ts';
import { cleanEffects } from './videoEffects.ts';
import { lookMath, normalizeLooks, type LookMath, type VideoLook } from './videoLooks.ts';
import { personPass, type PersonPass } from './personLook.ts';
import { COMP_START, MAX_OWN_BUSES, cleanSound, isOwnBus } from '../server/lib/soundMix.js';
import type { VolumeKey } from './volumeLine';
import { cleanJoin, JOIN_SECONDS, type Join } from './joins.ts';
import { cleanChroma, cleanGlitch, cleanRamp, glitchBursts, rampSource, rampSteps, TILT_DEPTH } from '../server/lib/clipFx.js';
import { normalizeMask } from './clipMask.ts';
import { cleanMasks, masksOn, shiftMasks } from './clipMasks.ts';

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
  /** Where its picture sits (Clip page): zoom, position, rotation; unset fits the frame. */
  transform?: Partial<ClipTransform> | null;
  /** Its picture's edges cut off (Clip page); unset keeps it all. */
  crop?: Partial<ClipCrop> | null;
  /** 0–1; unset is 1. */
  opacity?: number;
  /** Plays its file this many times as fast (0.25–4); unset is 1. Its sound goes the same speed. */
  speed?: number;
  /** Holds the frame at `from` for the whole clip (a freeze frame); its sound is silent. */
  freeze?: boolean;
  /** Seconds it fades in from nothing and out to nothing, over the tracks under it. */
  fadeIn?: number;
  fadeOut?: number;
  /** A cross dissolve from the clip just before it on its track (when they touch), seconds, centred on the cut. */
  dissolve?: number;
  /** With `dissolve`: a dip instead of a cross dissolve, the clip before going to this colour and this clip coming up from it. */
  dip?: DipColor;
  /** With `dissolve`: a wipe, slide or iris instead of a cross dissolve, this clip coming in over the one before. */
  wipe?: WipeKind;
  /** With `wipe` "made": the transition itself (services/joins.ts), and what is set on it. */
  join?: Join;
  /** Its own sound no longer moves, trims or goes with it (Detach sound); it stays where it is, even when the clip is removed. */
  detached?: boolean;
  /**
   * Keyframes (Clip inspector's diamonds): a setting that has any changes
   * over time, straight from one to the next, held before the first and
   * after the last; its plain value above is then not used. Times are
   * seconds from `keyBase` (where its file's start would be on the
   * timeline), so they stay on the same frames when the clip is moved,
   * trimmed or split.
   */
  keys?: ClipKeys | null;
  /**
   * A picture, not a video (pack 5): an image file (logo, watermark, poster),
   * a solid colour (a made PNG of `color`), or a blur box (blurs what is under
   * it inside `box`; its file is a clear PNG). Always also `freeze`: one
   * picture held as long as the clip is.
   */
  still?: StillKind;
  /** A solid colour clip's colour, #rrggbb. */
  color?: string;
  /** A blur box's size, shares of the frame's width and height (its middle is where `transform` x and y put it). */
  box?: { w: number; h: number };
  /** A blur box's strength, 0–1; unset is 0.5. */
  blur?: number;
  /** How its picture mixes with what is under it; unset is Normal. */
  blend?: BlendMode;
  /** A picture colour (the Look lane) leaves it as it is: a red logo stays red on a black and white video. It is then drawn over the coloured picture. */
  ownColor?: boolean;
  /** Steadied in the MP4 (ffmpeg vidstab, two passes); the preview shows it as it is. */
  stabilise?: boolean;
  /** Only part of its picture shows: an ellipse or rectangle, soft-edged, or all but it (services/clipMask.ts). */
  mask?: import('./clipMask').ClipMask | null;
  /** Drawn masks: any number, each a path that can change over time (services/clipMasks.ts); on the keyframes' clock, as `keys`. */
  masks?: import('./clipMasks').PathMask[];
  /**
   * Part of a compound clip (pack 8): clips made one on the timeline, picked, moved, copied and deleted together,
   * under one name. Each still plays and exports as itself; Break apart makes them single clips again.
   */
  compound?: { id: string; name: string; children?: {id:string;name:string}[] };
  /** A speed ramp: its speed changing over its time, points {t: seconds into the clip, v: speed 0.1–8} (server/lib/clipFx.js); its own sound is silent then. */
  ramp?: { t: number; v: number }[] | null;
  /** Green screen: this colour made see-through, its spill greyed (server/lib/clipFx.js chromaMatrix). */
  chroma?: { color: string; strength: number; spill: number } | null;
  /** Glitch bursts: colours split sideways with grain, about every `every` seconds. */
  glitch?: { amount: number; every: number; seed: number } | null;
  /** Motion blur, 0–1: frames blended in the MP4 (the preview softens keyframed moves along their way). */
  motionBlur?: number;
  /** Slower than its file (speed or ramp): frames blended, or new ones made between ('smooth'), in the MP4; unset repeats frames. */
  slow?: SlowMotion;
  /** Its file is a stretch of another turned round (Play backwards): that file, and the moment of it this one starts from. */
  reversed?: { of: string; end: number };
  /** Turned off (D): it keeps its place on the timeline, but is not in the picture, the MP4 or (enabled) Resolve; its own sound is muted with it. */
  off?: boolean;
  /** Other files for the same place, one of them playing (services/clipTakes.ts). */
  takes?: import('./clipTakes').ClipTakes;
  /** It plays one of the project's timelines, made into its file (services/nested.ts). */
  nest?: import('./nested').NestRef;
  /** A file made of it that plays in the preview in its stead (services/rendered.ts). */
  rendered?: import('./rendered').ClipRender;
  /** Motion's effects on its picture (services/videoEffects.ts), their time counted from its start. */
  effects?: import('./comp/model').Effect[];
  /** Seconds of that gone already at its start: the second half of a clip cut in two goes on where it was. */
  effectsFrom?: number;
  /** Its own look: colours this clip only, wherever it goes (the Look lane colours whatever is under it). */
  look?: ClipLook | null;
}
export type SlowMotion = 'blend' | 'smooth';
export const isSlowMotion = (v: unknown): v is SlowMotion => v === 'blend' || v === 'smooth';
export type ClipLook = Pick<VideoLook, 'look' | 'strength' | 'grade' | 'key' | 'fx' | 'versions' | 'version' | 'only' | 'showOnly'>;

/** The clips of the compound `id`, in time order. */
export const compoundMembers = (clips: VideoInsert[], id: string) => clips.filter((c) => c.compound?.id === id).sort((a, b) => a.start - b.start || insertTrack(a) - insertTrack(b));

/** The clips `ids` made one compound clip named `name` (a clip already in another compound leaves it). */
export const makeCompound = (clips: VideoInsert[], ids: ReadonlySet<string>, compoundId: string, name: string): VideoInsert[] =>
  ids.size < 2 ? clips : clips.map(c=>{
    if(!ids.has(c.id))return c
    const old=c.compound
    const nested=old&&clips.filter(x=>x.compound?.id===old.id).every(x=>ids.has(x.id))
    return {...c,compound:{id:compoundId,name:name.trim()||'Compound clip',...(nested?{children:[{id:old.id,name:old.name},...old.children??[]]}:{})}}
  });

/** The compound `id` broken apart: its clips single again, where they are. */
export const breakCompound = (clips: VideoInsert[], id: string): VideoInsert[] =>
  clips.map((c) => {
    if (c.compound?.id !== id) return c;
    const { compound: _c, ...single } = c;
    const [first,...rest]=_c.children??[]
    return first?{...single,compound:{...first,...(rest.length?{children:rest}:{})}}:single;
  });

/** A compound left with one clip is no compound: that clip goes single. */
export const tidyCompounds = (clips: VideoInsert[]): VideoInsert[] => {
  const count = new Map<string, number>();
  for (const c of clips) if (c.compound) count.set(c.compound.id, (count.get(c.compound.id) ?? 0) + 1);
  return clips.some((c) => c.compound && (count.get(c.compound.id) ?? 0) < 2) ? clips.map((c) => (c.compound && (count.get(c.compound.id) ?? 0) < 2 ? breakCompound([c], c.compound.id)[0] : c)) : clips;
};

/** A clip that is one picture: an image, a solid colour, or a blur box. */
export type StillKind = 'image' | 'solid' | 'blur';
/** How a clip mixes with the picture under it, as Resolve's Composite Mode. */
export type BlendMode = 'normal' | 'screen' | 'multiply' | 'overlay' | 'add';
export const BLEND_MODES: readonly BlendMode[] = ['normal', 'screen', 'multiply', 'overlay', 'add'];
export const isBlendMode = (v: unknown): v is BlendMode => typeof v === 'string' && (BLEND_MODES as readonly string[]).includes(v);
/** The CSS mix-blend-mode the preview draws each with (the MP4 uses ffmpeg's blend modes of the same names). */
export const BLEND_CSS: Record<BlendMode, string> = { normal: 'normal', screen: 'screen', multiply: 'multiply', overlay: 'overlay', add: 'plus-lighter' };
/** How long a new image, solid colour or blur box lasts, seconds. */
export const STILL_SECONDS = 5;
/** A still's file "length": far past any timeline, so its edges trim freely. */
export const STILL_FILE_SECONDS = 24 * 3600;
/** A new blur box: a quarter of the frame across, a third high, in the middle. */
export const DEFAULT_BLUR_BOX = { w: 0.25, h: 0.34 };
const IMAGE_NAME = /\.(png|jpe?g|webp|gif|bmp)$/i;
/** Whether a file is a picture Video edit can place (PNG, JPEG, WebP; a GIF's first frame). */
export const isImageFile = (file: Pick<File, 'name' | 'type'>) => /^image\/(png|jpe?g|webp|gif|bmp)$/i.test(file.type) || ((!file.type || file.type === 'application/octet-stream') && IMAGE_NAME.test(file.name));
/** A still's clip at `start` on `track`, `seconds` long. */
export const stillClip = (id: string, file: File, start: number, track: number, still: StillKind, seconds = STILL_SECONDS, extra: Partial<VideoInsert> = {}): VideoInsert => ({
  id,
  file,
  start: Math.max(0, Math.round(start * 1000) / 1000),
  duration: STILL_FILE_SECONDS,
  track,
  freeze: true,
  length: seconds,
  still,
  ...(still === 'blur' && { box: DEFAULT_BLUR_BOX, blur: 0.5 }),
  ...extra,
});
/** A blur box's strength as a Gaussian blur's sigma in pixels at frame height `height`. */
export const blurSigma = (blur: number | undefined, height: number) => (2 + 28 * within(finite(blur, 0.5), 0, 1)) * (height / 1080);
/** A blur box's size, held in range. */
export const blurBox = (clip: Pick<VideoInsert, 'box'>) => ({ w: within(finite(clip.box?.w, DEFAULT_BLUR_BOX.w), 0.02, 1), h: within(finite(clip.box?.h, DEFAULT_BLUR_BOX.h), 0.02, 1) });
export const clipBlend = (clip: Pick<VideoInsert, 'blend'>): BlendMode => (isBlendMode(clip.blend) ? clip.blend : 'normal');

/** The settings that can change over time. */
export type KeyParam = 'zoom' | 'x' | 'y' | 'rotation' | 'opacity' | 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom' | 'tiltX' | 'tiltY';
export const TRANSFORM_KEYS: KeyParam[] = ['zoom', 'x', 'y', 'rotation', 'tiltX', 'tiltY'];
/** Crop's four sides, as keyframes (shares of the clip's own picture, 0–0.45). */
export const CROP_KEYS: KeyParam[] = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'];
/** Every setting a clip (V2 and up) can key. */
export const ALL_KEYS: KeyParam[] = [...TRANSFORM_KEYS, 'opacity', ...CROP_KEYS];
/**
 * How a setting goes from a keyframe to the next one: straight (linear),
 * starting slow (in), ending slow (out), both (inOut), or staying put until
 * the next keyframe and jumping there (hold). Unset is linear.
 */
export type KeyEase = 'linear' | 'in' | 'out' | 'inOut' | 'hold';
export const KEY_EASES: readonly KeyEase[] = ['linear', 'in', 'out', 'inOut', 'hold'];
export const isKeyEase = (v: unknown): v is KeyEase => typeof v === 'string' && (KEY_EASES as readonly string[]).includes(v);
export interface Keyframe {
  t: number;
  v: number;
  /** How it goes on to the next keyframe; unset is linear. */
  e?: KeyEase;
}
export type ClipKeys = Partial<Record<KeyParam, Keyframe[]>>;
/** Two keyframes closer than this are the same one: about half a frame. */
export const KEY_SNAP = 1 / 60;
/** A share `u` (0–1) of the way between two keyframes, as `e` shapes it: the same curve the MP4 and the preview draw. */
export const easeShare = (e: KeyEase | undefined, u: number): number => {
  const p = Math.min(1, Math.max(0, u));
  switch (e) {
    case 'in':
      return p * p;
    case 'out':
      return 1 - (1 - p) * (1 - p);
    case 'inOut':
      return p * p * (3 - 2 * p);
    case 'hold':
      return 0;
    default:
      return p;
  }
};
const keyOf = (k: Keyframe): Keyframe => (k.e && k.e !== 'linear' ? { t: k.t, v: k.v, e: k.e } : { t: k.t, v: k.v });

/** Keyframes made safe: finite, in time order, one per time, empty settings left out; null with none. */
export const cleanKeys = (raw: unknown): ClipKeys | null => {
  if (!raw || typeof raw !== 'object') return null;
  const out: ClipKeys = {};
  for (const param of ALL_KEYS) {
    const list = (raw as Record<string, unknown>)[param];
    if (!Array.isArray(list)) continue;
    const keys = list
      .filter((k): k is Keyframe => Boolean(k) && Number.isFinite((k as Keyframe).t) && Number.isFinite((k as Keyframe).v))
      .map((k) => keyOf({ t: Math.round(k.t * 1000) / 1000, v: k.v, e: isKeyEase(k.e) ? k.e : undefined }))
      .sort((a, b) => a.t - b.t)
      .filter((k, n, all) => n === 0 || k.t - all[n - 1].t >= KEY_SNAP / 2)
      .slice(0, 200);
    if (keys.length > 0) out[param] = keys;
  }
  return Object.keys(out).length > 0 ? out : null;
};
export const hasKeys = (keys: ClipKeys | null | undefined, params: KeyParam[] = ALL_KEYS) =>
  Boolean(keys) && params.some((p) => (keys?.[p]?.length ?? 0) > 0);
/** The value at `t`: from keyframe to keyframe as each one's ease says, held outside them; `fallback` with none. */
export const keyValue = (list: Keyframe[] | undefined, t: number, fallback: number): number => {
  if (!list || list.length === 0) return fallback;
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (t >= last.t) return last.v;
  for (let n = 1; n < list.length; n++) {
    const b = list[n];
    if (t < b.t) {
      const a = list[n - 1];
      return b.t - a.t > 0 ? a.v + (b.v - a.v) * easeShare(a.e, (t - a.t) / (b.t - a.t)) : b.v;
    }
  }
  return last.v;
};
/** The keyframe of `param` at `t` (within half a frame), or -1. */
export const keyIndexAt = (keys: ClipKeys | null | undefined, param: KeyParam, t: number) =>
  keys?.[param]?.findIndex((k) => Math.abs(k.t - t) < KEY_SNAP) ?? -1;
/** `param` keyed to `v` at `t`: the keyframe there changed (keeping its ease), or a new one. */
export const withKey = (keys: ClipKeys | null | undefined, param: KeyParam, t: number, v: number): ClipKeys => {
  const list = [...(keys?.[param] ?? [])];
  const at = list.findIndex((k) => Math.abs(k.t - t) < KEY_SNAP);
  if (at >= 0) list[at] = keyOf({ ...list[at], v });
  else list.push({ t: Math.round(t * 1000) / 1000, v });
  list.sort((a, b) => a.t - b.t);
  return { ...keys, [param]: list };
};
/** `param`'s keyframe at `t` taken away; null when no keyframes are left. */
export const withoutKey = (keys: ClipKeys | null | undefined, param: KeyParam, t: number): ClipKeys | null => {
  const list = (keys?.[param] ?? []).filter((k) => Math.abs(k.t - t) >= KEY_SNAP);
  return cleanKeys({ ...keys, [param]: list });
};
/** `params`' keyframes all taken away; null when none are left. */
export const withoutParams = (keys: ClipKeys | null | undefined, params: KeyParam[]): ClipKeys | null =>
  cleanKeys(Object.fromEntries(Object.entries(keys ?? {}).filter(([p]) => !params.includes(p as KeyParam))));
/** Keyframes moved `by` seconds (to or from the timeline's clock). */
export const shiftKeys = (keys: ClipKeys | null | undefined, by: number): ClipKeys | null =>
  keys ? cleanKeys(Object.fromEntries(Object.entries(keys).map(([p, list]) => [p, (list ?? []).map((k) => ({ ...k, t: k.t + by }))]))) : null;
/** The ease of the keyframes at `t` (of any of `params`): the one they share, 'mixed' when they differ, null with none there. */
export const easeAt = (keys: ClipKeys | null | undefined, t: number, params: KeyParam[] = ALL_KEYS): KeyEase | 'mixed' | null => {
  const found = new Set<KeyEase>();
  for (const p of params) {
    const k = keys?.[p]?.find((key) => Math.abs(key.t - t) < KEY_SNAP);
    if (k) found.add(k.e ?? 'linear');
  }
  return found.size === 0 ? null : found.size === 1 ? [...found][0] : 'mixed';
};
/** Every keyframe of `params` at `t` set to go on to the next one as `e` says. */
export const withEase = (keys: ClipKeys | null | undefined, t: number, e: KeyEase, params: KeyParam[] = ALL_KEYS): ClipKeys | null =>
  cleanKeys(
    Object.fromEntries(
      Object.entries(keys ?? {}).map(([p, list]) => [
        p,
        params.includes(p as KeyParam) ? (list ?? []).map((k) => (Math.abs(k.t - t) < KEY_SNAP ? keyOf({ ...k, e }) : k)) : list,
      ])
    )
  );
/**
 * Every keyframe of `params` at `from` moved to `to`, no further than just
 * short of the keyframes either side of it (of those settings), so their
 * order never changes. Also gives where they landed.
 */
export const moveKeyTime = (
  keys: ClipKeys | null | undefined,
  from: number,
  to: number,
  params: KeyParam[] = ALL_KEYS
): { keys: ClipKeys | null; at: number } => {
  const others = keyTimes(keys, params).filter((t) => Math.abs(t - from) >= KEY_SNAP);
  const before = others.filter((t) => t < from).pop();
  const after = others.find((t) => t > from);
  const lo = before === undefined ? -Infinity : before + KEY_SNAP * 2;
  const hi = after === undefined ? Infinity : after - KEY_SNAP * 2;
  const at = Math.round(Math.min(hi, Math.max(lo, to)) * 1000) / 1000;
  const moved = cleanKeys(
    Object.fromEntries(
      Object.entries(keys ?? {}).map(([p, list]) => [
        p,
        params.includes(p as KeyParam) ? (list ?? []).map((k) => (Math.abs(k.t - from) < KEY_SNAP ? { ...k, t: at } : k)) : list,
      ])
    )
  );
  return { keys: moved, at };
};
/** A size and place at `t`: each keyed setting from its keyframes, the rest as `base`. */
export const transformAt = (base: ClipTransform, keys: ClipKeys | null | undefined, t: number): ClipTransform =>
  keys
    ? {
        zoom: Math.min(8, Math.max(0.05, keyValue(keys.zoom, t, base.zoom))),
        x: keyValue(keys.x, t, base.x),
        y: keyValue(keys.y, t, base.y),
        rotation: keyValue(keys.rotation, t, base.rotation),
        ...((keys.tiltX?.length || base.tiltX) && { tiltX: within(keyValue(keys.tiltX, t, base.tiltX ?? 0), -80, 80) }),
        ...((keys.tiltY?.length || base.tiltY) && { tiltY: within(keyValue(keys.tiltY, t, base.tiltY ?? 0), -80, 80) }),
      }
    : base;
/** The crop at `t`: each keyed side from its keyframes, the rest as `base`. */
export const cropAt = (base: ClipCrop, keys: ClipKeys | null | undefined, t: number): ClipCrop => {
  if (!hasKeys(keys, CROP_KEYS)) return base;
  const side = (list: Keyframe[] | undefined, v: number) => Math.min(0.45, Math.max(0, keyValue(list, t, v)));
  return {
    left: side(keys?.cropLeft, base.left),
    right: side(keys?.cropRight, base.right),
    top: side(keys?.cropTop, base.top),
    bottom: side(keys?.cropBottom, base.bottom),
  };
};
/** Every keyframe time of any of `params`, in order, once each. */
export const keyTimes = (keys: ClipKeys | null | undefined, params: KeyParam[] = ALL_KEYS): number[] => {
  const all = params.flatMap((p) => keys?.[p]?.map((k) => k.t) ?? []).sort((a, b) => a - b);
  return all.filter((t, n) => n === 0 || t - all[n - 1] >= KEY_SNAP);
};

/** A dynamic zoom: a slow push in, pull out, or a pan across at a little zoom. */
export type DynamicZoom = 'in' | 'out' | 'panLeft' | 'panRight';
/** How much further a dynamic zoom goes in, and how far a pan moves (shares of the frame). */
export const DYNAMIC_ZOOM = 1.15;
/**
 * Keyframes for a dynamic zoom from `from` to `to` (keyframes' clock), going
 * from the setting's present size and place (`base`), easing in and out.
 * Its old zoom and place keyframes are replaced; turn, crop and opacity
 * keyframes stay.
 */
export const dynamicZoomKeys = (keys: ClipKeys | null | undefined, base: ClipTransform, from: number, to: number, kind: DynamicZoom): ClipKeys | null => {
  const a = Math.round(from * 1000) / 1000;
  const b = Math.round(Math.max(from + KEY_SNAP * 4, to) * 1000) / 1000;
  const z = base.zoom;
  const big = Math.min(8, z * DYNAMIC_ZOOM);
  // A pan's room: as far as the picture can go each way at that zoom without showing an edge.
  const room = Math.max(0, (big - 1) / 2) * 0.9;
  const two = (v0: number, v1: number): Keyframe[] => [{ t: a, v: v0, e: 'inOut' }, { t: b, v: v1 }];
  const rest = withoutParams(keys, ['zoom', 'x', 'y']) ?? {};
  switch (kind) {
    case 'in':
      return cleanKeys({ ...rest, zoom: two(z, big), x: two(base.x, base.x), y: two(base.y, base.y) });
    case 'out':
      return cleanKeys({ ...rest, zoom: two(big, z), x: two(base.x, base.x), y: two(base.y, base.y) });
    case 'panLeft':
      return cleanKeys({ ...rest, zoom: two(big, big), x: two(base.x + room, base.x - room), y: two(base.y, base.y) });
    case 'panRight':
      return cleanKeys({ ...rest, zoom: two(big, big), x: two(base.x - room, base.x + room), y: two(base.y, base.y) });
  }
};

/** The colour a dip goes through. */
export type DipColor = 'black' | 'white';
/**
 * A clip coming in over the one before: a wipe from one side (it is revealed
 * from that edge), a slide from one side (it moves in from beyond that edge),
 * or an iris (a circle opening from the middle). Left and Right are those
 * edges, Up the top and Down the bottom.
 *
 * The moving ones: a whip (it flies in from that side, smeared sideways as a
 * fast camera pan smears it), a zoom blur (it rushes in from big and soft to
 * sharp while it fades up), and a light leak (it fades up through a warm
 * burst of light, like film flashing).
 */
export type WipeKind =
  | 'wipeLeft' | 'wipeRight' | 'wipeUp' | 'wipeDown' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown' | 'iris'
  | 'whipLeft' | 'whipRight' | 'zoomBlur' | 'lightLeak'
  /** One drawn from both pictures (services/joins.ts), carried whole in the clip's `join`. */
  | 'made';
export const WIPE_KINDS: readonly WipeKind[] = [
  'wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'iris',
  'whipLeft', 'whipRight', 'zoomBlur', 'lightLeak', 'made',
];
/** The moving transitions: these also blur, brighten or fade the clip as it comes in. */
export const MOTION_WIPES: readonly WipeKind[] = ['whipLeft', 'whipRight', 'zoomBlur', 'lightLeak'];
export const isWipeKind = (v: unknown): v is WipeKind => typeof v === 'string' && (WIPE_KINDS as readonly string[]).includes(v);
/** The transition into a clip from the one before it: what `dissolve`, `dip` and `wipe` say. */
export type TransitionKind = 'dissolve' | DipColor | WipeKind;
export const transitionKind = (clip: Pick<VideoInsert, 'dissolve' | 'dip' | 'wipe' | 'join'>): TransitionKind | null =>
  clip.dissolve && clip.dissolve > 0 ? (clip.dip === 'black' || clip.dip === 'white' ? clip.dip : isWipeKind(clip.wipe) && (clip.wipe !== 'made' || clip.join) ? clip.wipe : 'dissolve') : null;
/** The clip with one drawn from both pictures; a new one is a little longer than a dissolve. */
export const withJoin = <T extends VideoInsert>(clip: T, join: Join, seconds?: number): T => ({ ...withTransition(clip, 'made', seconds ?? JOIN_SECONDS), ...(seconds && { dissolve: seconds }), join });
/** The clip with that transition (`null` takes it off), `seconds` long when it had none. */
export const withTransition = <T extends VideoInsert>(clip: T, kind: TransitionKind | null, seconds = DISSOLVE_SECONDS): T =>
  kind === null
    ? { ...clip, dissolve: undefined, dip: undefined, wipe: undefined }
    : {
        ...clip,
        dissolve: clip.dissolve && clip.dissolve > 0 ? clip.dissolve : seconds,
        dip: kind === 'black' || kind === 'white' ? kind : undefined,
        wipe: isWipeKind(kind) ? kind : undefined,
      };

/**
 * A clip's picture in the frame (the MP4's frame, after Frame): fitted inside
 * it first, then scaled by `zoom` and turned `rotation` degrees (clockwise)
 * about its middle, and moved by `x` and `y` in shares of the frame's width
 * and height (0 = the middle; 0.5 = half the frame right or down).
 */
export interface ClipTransform {
  zoom: number;
  x: number;
  y: number;
  rotation: number;
  /** V1 only, before its effects had stretches of their own: read once into `fx`. */
  motionBlur?: number;
  /** V1 only: its effects over stretches of it (services/v1Fx.ts). */
  fx?: V1Fx[];
  /** V1 only: its pieces fading in from black and out to it (services/v1Fades.ts). */
  fades?: V1Fade[];
  /** V1 only: stretches of it rendered, for the preview (services/rendered.ts). */
  rendered?: import('./rendered').V1Render[];
  /** V1 only: an HDR video's own colours left as they are in the MP4 (brought to normal ones unless set). */
  hdr?: 'keep';
  /** Turned in depth (3D), degrees: forward or back about its across line (tiltX), sideways about its up line (tiltY); unset flat. */
  tiltX?: number;
  tiltY?: number;
}
/** Shares of the clip's own picture cut off each side, 0–0.45. */
export interface ClipCrop {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export const DEFAULT_TRANSFORM: ClipTransform = { zoom: 1, x: 0, y: 0, rotation: 0 };
export const DEFAULT_CROP: ClipCrop = { left: 0, right: 0, top: 0, bottom: 0 };
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
/** How long a new freeze frame lasts, seconds. */
export const FREEZE_SECONDS = 2;
/** A new cross dissolve's length, seconds. */
export const DISSOLVE_SECONDS = 1;

const finite = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clipTransform = (clip: Pick<VideoInsert, 'transform'>): ClipTransform => {
  const tiltX = within(finite(clip.transform?.tiltX, 0), -80, 80);
  const tiltY = within(finite(clip.transform?.tiltY, 0), -80, 80);
  return {
    zoom: within(finite(clip.transform?.zoom, 1), 0.05, 8),
    x: within(finite(clip.transform?.x, 0), -2, 2),
    y: within(finite(clip.transform?.y, 0), -2, 2),
    rotation: within(finite(clip.transform?.rotation, 0), -360, 360),
    ...(tiltX && { tiltX }),
    ...(tiltY && { tiltY }),
  };
};
/** Whether a picture is turned in depth (drawn in 3D, frame by frame). */
export const isTilted = (t: Pick<ClipTransform, 'tiltX' | 'tiltY'>, keys?: ClipKeys | null) => Boolean(t.tiltX || t.tiltY || keys?.tiltX?.length || keys?.tiltY?.length);
/** The CSS that turns a picture in depth, after its move, turn and size: as the MP4's corners (server/lib/clipFx.js tiltPoint). */
export const tiltCss = (t: Pick<ClipTransform, 'tiltX' | 'tiltY'>) => (t.tiltX || t.tiltY ? ` perspective(${TILT_DEPTH * 100}cqh) rotateY(${t.tiltY ?? 0}deg) rotateX(${t.tiltX ?? 0}deg)` : '');
const mainFx = (fx: V1Fx[]) => (fx.length > 0 ? { fx } : {});
const mainFades = (fades: V1Fade[]) => (fades.length > 0 ? { fades } : {});
/** The main video's (V1's) size and place in the frame, and its effects, from a saved value; unset fills the frame as it always has. */
export const mainTransform = (raw: Partial<ClipTransform> | null | undefined): ClipTransform => ({
  ...clipTransform({ transform: raw ?? null }),
  ...mainFx(withOldBlur(cleanV1Fx(raw?.fx), finite(raw?.motionBlur, 0))),
  ...mainFades(cleanFades(raw?.fades)),
  ...(raw?.hdr === 'keep' && { hdr: 'keep' as const }),
  ...(Array.isArray(raw?.rendered) && raw.rendered.length > 0 && { rendered: raw.rendered }),
});
/** Whether a size and place changes anything. */
export const isMoved = ({ zoom, x, y, rotation }: ClipTransform) => Math.abs(zoom - 1) > 0.0005 || Math.abs(x) > 0.0005 || Math.abs(y) > 0.0005 || Math.abs(rotation % 360) > 0.005;
/** The CSS that moves a picture filling its frame box as `t` says: the same as the MP4. */
export const moveCss = ({ zoom, x, y, rotation }: ClipTransform) => `translate(${x * 100}%, ${y * 100}%) rotate(${rotation}deg) scale(${zoom})`;
export const clipCrop = (clip: Pick<VideoInsert, 'crop'>): ClipCrop => {
  const side = (v: unknown) => within(finite(v, 0), 0, 0.45);
  return { left: side(clip.crop?.left), right: side(clip.crop?.right), top: side(clip.crop?.top), bottom: side(clip.crop?.bottom) };
};
export const clipOpacity = (clip: Pick<VideoInsert, 'opacity'>) => within(finite(clip.opacity, 1), 0, 1);
/** Where a clip's keyframe times count from: where its file's first frame would be on the timeline (its start, for a freeze frame). */
export const keyBase = (clip: VideoInsert) => clip.start - (clip.freeze ? 0 : insertFrom(clip) / insertSpeed(clip));
/** The main video's (V1's) keyframes, from a saved V1 Transform; times are the dub's clock. */
export const mainKeys = (raw: { keys?: unknown } | null | undefined): ClipKeys | null => {
  const keys = cleanKeys(raw?.keys);
  return keys ? withoutParams(keys, ['opacity', ...CROP_KEYS]) : null;
};
/** How fast its file plays: a freeze frame doesn't play. */
export const insertSpeed = (clip: Pick<VideoInsert, 'speed' | 'freeze'>) => (clip.freeze ? 1 : within(finite(clip.speed, 1), MIN_SPEED, MAX_SPEED));

/**
 * A file in Video edit's Media bin: brought in once, then dragged onto the
 * timeline (or put at the playhead) as often as wanted. The bin only holds
 * it; what plays is the clip placed from it.
 */
export interface MediaItem {
  bin?:string;
  keywords?:string;
  id: string;
  file: File;
  kind: 'video' | 'audio' | 'image';
  /** The whole file's length, seconds. */
  duration: number;
  /** A small JPEG still for a video, as a data URL. */
  thumb?: string | null;
  width?: number;
  height?: number;
  /** A subclip: only this stretch of the file, under a name of its own. */
  sub?: { from: number; to: number };
  name?: string;
  /** Made here: a sound effect from a description (Audio › Sound effects lists it). */
  made?: 'sound';
}

/** What the bin calls an item, and how long it is: a subclip's own, else its file's. */
export const mediaName = (item: Pick<MediaItem, 'file' | 'name'>) => item.name || item.file.name;
export const mediaLength = (item: Pick<MediaItem, 'duration' | 'sub'>) => (item.sub ? item.sub.to - item.sub.from : item.duration);

/**
 * A clip whose file was turned round (`file`, the stretch `from`–`to` of the
 * old one backwards), or put back (`back`): the same pictures in the other
 * order, in the same place, its keyframes where they were on the timeline.
 */
export const turnedClip = (clip: VideoInsert, made: { file: File; duration: number; from: number; to: number } | { back: File; duration: number }): VideoInsert => {
  const speed = insertSpeed(clip);
  const length = insertLength(clip);
  const last = insertFrom(clip) + length * speed;
  const next: VideoInsert =
    'back' in made
      ? { ...clip, file: made.back, duration: made.duration, from: ms(Math.max(0, (clip.reversed?.end ?? last) - last)), length: ms(length), reversed: undefined }
      : { ...clip, file: made.file, duration: made.duration, from: ms(Math.max(0, made.to - last)), length: ms(length), reversed: { of: mediaKey(clip.file), end: made.to } };
  const keys = cleanKeys(clip.keys);
  const by = keyBase(clip) - keyBase(next);
  return { ...next, ...(keys && { keys: shiftKeys(keys, by) }), ...(clip.masks && { masks: shiftMasks(clip.masks, by) }) };
};

/** The same file whether it came back from the project store or not: name, size and date. */
export const mediaKey = (file: { name: string; size: number; lastModified?: number }) => `${file.name}|${file.size}|${file.lastModified ?? 0}`;

/** Video tracks above V1: how many lanes Video edit shows, and which are turned off. */
export interface VideoTracks {
  /** Tracks shown, counting empty ones the user added: 1 is V2 alone. */
  count?: number;
  /** Track numbers (2, 3, …) whose picture is turned off: not shown, not in the MP4, off in Resolve. */
  hidden?: number[];
  /** Track numbers that are locked: nothing on them moves, trims or cuts. */
  locked?: number[];
  /** V1's picture turned off: black under the clips, here, in the MP4 and in Resolve; its sound and the dub stay. */
  v1Off?: boolean;
  /** Where new video goes, picked on a track's number (1 is V1); unset: the picked clip's track, else V2. */
  dest?: number;
  /** ST1 turned off on its head, as DaVinci's subtitle track: no captions in the preview or the MP4. */
  captionsOff?: boolean;
  /** What a subtitle does where a copied animation lies over it (services/captionUnder.ts); it moves up unless told otherwise. */
  captionsUnder?: 'stay' | 'up' | 'hide';
  /** Names given to tracks, by number (V1 is 1). */
  names?: Record<number, string>;
}

/** The shortest a clip can be trimmed to, seconds. */
export const MIN_INSERT_SECONDS = 0.1;

/** Its track: 2 is V2, and 1 is V1, where a clip of another file stands in an empty stretch or over the video (services/v1Clips.ts). */
export const insertTrack = (clip: VideoInsert): number => Math.max(1, Math.round(clip.track ?? 2));
export const insertFrom = (clip: VideoInsert): number => Math.max(0, clip.from ?? 0);
export const insertLength = (clip: VideoInsert): number =>
  clip.freeze
    ? Math.max(0, clip.length ?? FREEZE_SECONDS)
    : Math.max(0, Math.min(clip.length ?? Infinity, (clip.duration - insertFrom(clip)) / insertSpeed(clip)));
/** The file's time shown at timeline time `t` while the clip plays. */
export const insertFileTime = (clip: VideoInsert, t: number): number =>
  clip.freeze ? insertFrom(clip) : insertFrom(clip) + (t - clip.start) * insertSpeed(clip);

export const videoInsertEnd = (clip: VideoInsert, limit: number): number =>
  Math.min(limit, ms(clip.start + insertLength(clip)));

/** The highest video track in use or added: 2 when there is only V2. */
export const topVideoTrack = (clips: VideoInsert[], tracks?: VideoTracks | null): number =>
  Math.max(2, 1 + Math.max(1, Math.round(tracks?.count ?? 1)), ...clips.map(insertTrack));

/** The clips drawn in the picture, bottom track first, so each covers the ones under it. */
export const visibleInserts = (clips: VideoInsert[], tracks?: VideoTracks | null): VideoInsert[] => {
  const hidden = new Set(tracks?.hidden ?? []);
  return clips.filter((clip) => !clip.off && !hidden.has(insertTrack(clip)) && !(tracks?.v1Off && insertTrack(clip) === 1)).sort((a, b) => insertTrack(a) - insertTrack(b) || a.start - b.start);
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
  const next = { ...clip, start: Math.max(0, ms(at)), ...(track !== undefined && { track: Math.max(1, Math.round(track)) }) };
  return fits(next, clips, limit) ? next : null;
};

/** How much of a clip can play from this point without touching a clip on the same track. */
export const videoInsertRoomAt = (clips: VideoInsert[], at: number, limit: number, track: number) => {
  let end = limit;
  for (const clip of clips) {
    if (insertTrack(clip) !== track) continue;
    if (clip.start <= at && videoInsertEnd(clip, limit) > at) return 0;
    if (clip.start > at) end = Math.min(end, clip.start);
  }
  return Math.max(0, ms(end - at));
};

/** A stretch held on a video track: a Generate box waiting for its clip. */
export interface HeldSpan {
  track: number;
  start: number;
  end: number;
}

/** A Generate box as the project keeps it: never running (one that was is kept with why it stopped). */
export interface SavedGenerateBox extends HeldSpan {
  id: string;
  kind: 'image' | 'video';
  prompt: string;
  useFrame: boolean;
  reference: File | null;
  /** The model it was last sent to. */
  model?: string;
  /** The gateway's own words when it failed; '' for a box not yet sent. */
  error: string;
  retake?: string;
  /** Visual Director: put there by it and not yet accepted or skipped. */
  suggested?: boolean;
  /** Visual Director: why this spot, where the clip sits, the board picture used, accepted for "Generate accepted". */
  reason?: string;
  placement?: string;
  /** A picture's slow move once it lands (Visual Director). */
  motion?: DynamicZoom;
  refId?: string;
  accepted?: boolean;
  /** Regenerate in the dub language: the group and shot it makes (-1: the box that holds a group not made yet). */
  regen?: { group: string; shot: number };
}

/** A generated clip's takes: every file made for that spot, and which one plays. */
export interface SavedTakes {
  prompt: string;
  kind: 'image' | 'video';
  useFrame: boolean;
  reference: File | null;
  files: File[];
  /** The model each take was made with, in the order of `files`. */
  models?: string[];
  shown: number;
}

/** Video edit's Generate boxes and takes, kept with the project. Takes are by clip id. */
export interface VideoGenerations {
  boxes: SavedGenerateBox[];
  takes: Record<string, SavedTakes>;
  /** Regenerate in the dub language: its groups (services/regenerate.ts RegenGroup), made safe by cleanRegens. */
  regens?: unknown[];
}

/** Saved generations made safe on open: only clips still there keep their takes, bad entries go. */
export const cleanGenerations = (raw: unknown, clipIds: ReadonlySet<string>): VideoGenerations => {
  const out: VideoGenerations = { boxes: [], takes: {} };
  if (!raw || typeof raw !== 'object') return out;
  const { boxes, takes, regens } = raw as Partial<VideoGenerations>;
  if (Array.isArray(regens) && regens.length) out.regens = regens;
  const kindOf = (k: unknown): 'image' | 'video' => (k === 'video' ? 'video' : 'image');
  const fileOrNull = (f: unknown) => (f instanceof Blob ? (f as File) : null);
  for (const b of Array.isArray(boxes) ? boxes : []) {
    if (!b || typeof b.id !== 'string' || !Number.isFinite(b.start) || !Number.isFinite(b.end) || !(b.end > b.start) || !(b.track >= 2)) continue;
    if (b.retake && !clipIds.has(b.retake)) continue;
    out.boxes.push({
      id: b.id,
      track: Math.round(b.track),
      start: b.start,
      end: b.end,
      kind: kindOf(b.kind),
      prompt: typeof b.prompt === 'string' ? b.prompt : '',
      useFrame: Boolean(b.useFrame),
      reference: fileOrNull(b.reference),
      ...(typeof b.model === 'string' && b.model && { model: b.model }),
      error: typeof b.error === 'string' ? b.error : '',
      ...(typeof b.retake === 'string' && { retake: b.retake }),
      ...(b.suggested === true && { suggested: true }),
      ...(typeof b.reason === 'string' && b.reason && { reason: b.reason }),
      ...(typeof b.placement === 'string' && b.placement && { placement: b.placement }),
      ...(['in', 'out', 'panLeft', 'panRight'].includes(b.motion as string) && { motion: b.motion as DynamicZoom }),
      ...(typeof b.refId === 'string' && b.refId && { refId: b.refId }),
      ...(b.accepted === true && { accepted: true }),
      ...(b.regen && typeof b.regen.group === 'string' && Number.isInteger(b.regen.shot) && { regen: { group: b.regen.group, shot: b.regen.shot } }),
    });
  }
  for (const [id, t] of Object.entries(takes && typeof takes === 'object' ? takes : {})) {
    if (!clipIds.has(id) || !t || !Array.isArray(t.files)) continue;
    const files = t.files.filter((f): f is File => f instanceof Blob);
    if (files.length === 0) continue;
    out.takes[id] = {
      prompt: typeof t.prompt === 'string' ? t.prompt : '',
      kind: kindOf(t.kind),
      useFrame: Boolean(t.useFrame),
      reference: fileOrNull(t.reference),
      files,
      ...(Array.isArray(t.models) && { models: t.models.map((m) => (typeof m === 'string' ? m : '')) }),
      shown: Number.isInteger(t.shown) && t.shown >= 0 && t.shown < files.length ? t.shown : files.length - 1,
    };
  }
  return out;
};

/** The shortest a Generate box can be, seconds. */
export const MIN_BOX_SECONDS = 0.5;
/** A box at the playhead, or in a long gap, is this long (it can be dragged longer). */
export const BOX_SECONDS = 4;
/** A gap up to this long is filled whole by a double-click; a longer one gets a BOX_SECONDS box. */
export const WHOLE_GAP_SECONDS = 8;

/** The open stretch around `at` on `track`, between its clips and held boxes; null on a clip or box, or under MIN_BOX_SECONDS. */
export const openStretchAt = (clips: VideoInsert[], held: HeldSpan[], at: number, limit: number, track: number): { start: number; end: number } | null => {
  if (at < 0 || at >= limit) return null;
  let start = 0;
  let end = limit;
  const spans = [
    ...clips.filter((clip) => insertTrack(clip) === track).map((clip) => ({ start: clip.start, end: videoInsertEnd(clip, limit) })),
    ...held.filter((span) => span.track === track),
  ];
  for (const span of spans) {
    if (span.end <= span.start) continue;
    if (span.start <= at && span.end > at) return null;
    if (span.end <= at) start = Math.max(start, span.end);
    else end = Math.min(end, span.start);
  }
  return end - start >= MIN_BOX_SECONDS - 1e-6 ? { start: ms(start), end: ms(end) } : null;
};

/** A double-click in a gap: the whole gap when it is short, else BOX_SECONDS from the click, kept inside the gap. */
export const boxInGap = (clips: VideoInsert[], held: HeldSpan[], at: number, limit: number, track: number): HeldSpan | null => {
  const open = openStretchAt(clips, held, at, limit, track);
  if (!open) return null;
  if (open.end - open.start <= WHOLE_GAP_SECONDS + 1e-6) return { track, ...open };
  const start = Math.max(open.start, Math.min(at, open.end - BOX_SECONDS));
  return { track, start: ms(start), end: ms(start + BOX_SECONDS) };
};

/** A box at the playhead: BOX_SECONDS or up to the next thing, on the lowest unlocked track from V2 with room (a new track above the top one if none). */
export const boxAtPlayhead = (clips: VideoInsert[], held: HeldSpan[], at: number, limit: number, top: number, locked: ReadonlySet<number> = new Set()): HeldSpan | null => {
  for (let track = 2; track <= top + 1; track++) {
    if (locked.has(track)) continue;
    const open = openStretchAt(clips, held, at, limit, track);
    if (!open) continue;
    const end = Math.min(open.end, at + BOX_SECONDS);
    if (end - at >= MIN_BOX_SECONDS - 1e-6) return { track, start: ms(at), end: ms(end) };
  }
  return null;
};

/** A box dragged along (`edge` unset) or by one edge, by `dt`, kept inside the gap it sits in and at least MIN_BOX_SECONDS long. */
export const dragBox = <T extends HeldSpan>(box: T, edge: 'start' | 'end' | null, dt: number, clips: VideoInsert[], others: HeldSpan[], limit: number): T => {
  const open = openStretchAt(clips, others, box.start, limit, box.track) ?? { start: box.start, end: box.end };
  if (edge === 'start') return { ...box, start: ms(Math.max(open.start, Math.min(box.end - MIN_BOX_SECONDS, box.start + dt))) };
  if (edge === 'end') return { ...box, end: ms(Math.min(open.end, Math.max(box.start + MIN_BOX_SECONDS, box.end + dt))) };
  const length = box.end - box.start;
  const start = ms(Math.max(open.start, Math.min(open.end - length, box.start + dt)));
  return { ...box, start, end: ms(start + length) };
};

/**
 * The clips `ids` moved together by `by` seconds, each on its own track, the
 * gaps between them kept. Null when one would start before 0, reach no time
 * before `limit`, or cover a clip that is not moving.
 */
export const shiftVideoInserts = (clips: VideoInsert[], ids: ReadonlySet<string>, by: number, limit: number): VideoInsert[] | null => {
  const next = clips.map((clip) => (ids.has(clip.id) ? { ...clip, start: ms(clip.start + by) } : clip));
  for (const clip of next) {
    if (!ids.has(clip.id)) continue;
    if (clip.start < -0.0005 || !fits(clip, next, limit)) return null;
  }
  return next.map((clip) => (ids.has(clip.id) && clip.start < 0 ? { ...clip, start: 0 } : clip));
};

/** Copies of `sources` laid from `at`, their gaps kept: each on its own track when it has room there, else on the first track above with room. `from`: the clip each copies. */
export const pasteVideoInserts = (sources: VideoInsert[], at: number, clips: VideoInsert[], limit: number, makeId: () => string, locked: readonly number[] = []): { clip: VideoInsert; from: string }[] => {
  if (sources.length === 0) return [];
  const first = Math.min(...sources.map((c) => c.start));
  const placed: VideoInsert[] = [];
  const out: { clip: VideoInsert; from: string }[] = [];
  // A compound copied whole is a new compound of its own; a clip copied alone out of one is single.
  const fresh = new Map<string, string>();
  for (const source of sources) if (source.compound && !fresh.has(source.compound.id)) fresh.set(source.compound.id, makeId());
  for (const source of [...sources].sort((a, b) => a.start - b.start)) {
    const own = source.compound && sources.filter((c) => c.compound?.id === source.compound!.id).length > 1 ? { id: fresh.get(source.compound.id)!, name: source.compound.name } : undefined;
    const children=source.compound?.children?.map(group=>{
      if(!fresh.has(group.id))fresh.set(group.id,makeId())
      return {...group,id:fresh.get(group.id)!}
    })
    const copy: VideoInsert = { ...source, id: makeId(), dissolve: undefined, dip: undefined, wipe: undefined, compound: own&&children?{...own,children}:own };
    const start = ms(Math.max(0, at + source.start - first));
    const taken = [...clips, ...placed];
    const track = freeVideoTrack({ ...copy, start }, taken, limit, insertTrack(source), locked);
    const landed = placeVideoInsert(copy, start, taken, limit, track);
    if (landed && videoInsertEnd(landed, limit) > landed.start) {
      placed.push(landed);
      out.push({ clip: landed, from: source.id });
    }
  }
  return out;
};

/** The lowest track from `from` up with room for the clip at its time; a new one above the top when none has. */
export const freeVideoTrack = (clip: VideoInsert, clips: VideoInsert[], limit: number, from = 2, locked: readonly number[] = []): number => {
  const occupied = new Set(locked);
  const end = videoInsertEnd(clip, limit);
  for (const other of clips) {
    if (other.id !== clip.id && other.start < end && videoInsertEnd(other, limit) > clip.start) occupied.add(insertTrack(other));
  }
  let track = Number.isFinite(from) ? Math.max(1, Math.round(from)) : 2;
  while (occupied.has(track)) track++;
  return track;
};

/** Includes silent picture clips, trimmed sources, stills and speed changes. */
export const videoTimelineEnd = (clips: readonly VideoInsert[] = [], base = 0) =>
  clips.reduce((end, clip) => {
    const tail = videoInsertEnd(clip, Infinity);
    return Number.isFinite(tail) && tail > clip.start ? Math.max(end, tail) : end;
  }, base);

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
  const speed = insertSpeed(clip);
  if (edge === 'start') {
    const floor = Math.max(0, clip.freeze ? 0 : clip.start - from / speed, ...others.filter((o) => videoInsertEnd(o, limit) <= clip.start + 0.0005).map((o) => videoInsertEnd(o, limit)));
    const start = ms(Math.min(end - MIN_INSERT_SECONDS, Math.max(floor, at)));
    return { ...clip, start, from: clip.freeze ? from : ms(from + (start - clip.start) * speed), length: ms(end - start) };
  }
  const ceiling = Math.min(clip.freeze ? Infinity : clip.start + (clip.duration - from) / speed, limit, ...others.filter((o) => o.start >= clip.start + 0.0005).map((o) => o.start));
  const stop = ms(Math.max(clip.start + MIN_INSERT_SECONDS, Math.min(ceiling, at)));
  return { ...clip, length: ms(stop - clip.start) };
};

/** Cuts a clip in two at `at`; null when `at` isn't inside it. The right half gets `id`. */
export const splitVideoInsert = (clip: VideoInsert, at: number, limit: number, id: string): [VideoInsert, VideoInsert] | null => {
  const end = videoInsertEnd(clip, limit);
  if (!(at > clip.start + MIN_INSERT_SECONDS / 2 && at < end - MIN_INSERT_SECONDS / 2)) return null;
  const from = insertFrom(clip);
  const left = { ...clip, from, length: ms(at - clip.start) };
  const right = { ...clip, id, start: ms(at), from: clip.freeze ? from : ms(from + (at - clip.start) * insertSpeed(clip)), length: ms(clip.start + insertLength(clip) - at), dissolve: undefined, fadeIn: undefined, ...(clip.effects && { effectsFrom: ms((clip.effectsFrom ?? 0) + at - clip.start) }) };
  return [{ ...left, fadeOut: undefined }, right];
};

/**
 * Joins a clip with the one right after it on its track when that one goes
 * on where it was cut (same file, speed and freeze, its in point following
 * on): a cut taken back, as Resolve's "join through edit". Null otherwise.
 */
export const joinVideoInserts = (left: VideoInsert, right: VideoInsert, limit: number): VideoInsert | null => {
  if (left.id === right.id || insertTrack(left) !== insertTrack(right) || mediaKey(left.file) !== mediaKey(right.file)) return null;
  if (Boolean(left.freeze) !== Boolean(right.freeze) || Math.abs(insertSpeed(left) - insertSpeed(right)) > 1e-6) return null;
  const end = videoInsertEnd(left, limit);
  if (Math.abs(right.start - end) > 0.02) return null;
  const fileEnd = left.freeze ? insertFrom(left) : insertFrom(left) + (end - left.start) * insertSpeed(left);
  if (Math.abs(insertFrom(right) - fileEnd) > 0.02) return null;
  return { ...left, length: ms(videoInsertEnd(right, limit) - left.start), fadeOut: right.fadeOut };
};

/** The clip on `clip`'s track ending where it starts (within a frame or so), if any. */
export const clipBefore = (clip: VideoInsert, clips: VideoInsert[], limit: number): VideoInsert | undefined =>
  clips.find((other) => other.id !== clip.id && insertTrack(other) === insertTrack(clip) && Math.abs(videoInsertEnd(other, limit) - clip.start) < 0.02);
/** The clip on `clip`'s track starting where it ends, if any. */
export const clipAfter = (clip: VideoInsert, clips: VideoInsert[], limit: number): VideoInsert | undefined =>
  clips.find((other) => other.id !== clip.id && insertTrack(other) === insertTrack(clip) && Math.abs(other.start - videoInsertEnd(clip, limit)) < 0.02);

/** Its speed changed, keeping its start and in point: the length follows, up to the next clip on its track. */
export const setInsertSpeed = (clip: VideoInsert, speed: number, clips: VideoInsert[], limit: number): VideoInsert => {
  const next = within(speed, MIN_SPEED, MAX_SPEED);
  const fileSpan = insertLength(clip) * insertSpeed(clip);
  const want = Math.min(fileSpan, clip.duration - insertFrom(clip)) / next;
  const stop = Math.min(limit, ...clips.filter((o) => o.id !== clip.id && insertTrack(o) === insertTrack(clip) && o.start >= clip.start + 0.0005).map((o) => o.start));
  return { ...clip, speed: Math.abs(next - 1) < 0.001 ? undefined : next, length: ms(Math.max(MIN_INSERT_SECONDS, Math.min(want, stop - clip.start))) };
};

/**
 * A freeze frame at `at` inside a clip: the clip is cut there, a still of the
 * frame at `at` goes in for FREEZE_SECONDS, and the rest of the clip and
 * everything after it on that track move later to make room. Null when `at`
 * isn't inside a clip that plays.
 */
export const freezeAt = (clip: VideoInsert, at: number, clips: VideoInsert[], limit: number, ids: [string, string]): VideoInsert[] | null => {
  if (clip.freeze) return null;
  const end = videoInsertEnd(clip, limit);
  if (!(at >= clip.start && at < end)) return null;
  const halves = splitVideoInsert(clip, at, limit, ids[1]);
  const still: VideoInsert = {
    id: ids[0],
    file: clip.file,
    duration: clip.duration,
    start: ms(at),
    track: clip.track,
    from: ms(insertFileTime(clip, at)),
    length: FREEZE_SECONDS,
    freeze: true,
    transform: clip.transform,
    crop: clip.crop,
    opacity: clip.opacity,
  };
  const track = insertTrack(clip);
  const later = (o: VideoInsert) => o.id !== clip.id && insertTrack(o) === track && o.start >= at - 0.0005;
  const rest = halves ? { ...halves[1], start: ms(at + FREEZE_SECONDS) } : { ...clip, start: ms(at + FREEZE_SECONDS), dissolve: undefined, fadeIn: undefined };
  return clips.flatMap((o) => (o.id === clip.id ? (halves ? [halves[0], still, rest] : [still, rest]) : later(o) ? [{ ...o, start: ms(o.start + FREEZE_SECONDS) }] : [o]));
};

/** How far a clip's file reaches past its in point, as timeline seconds at its speed (a freeze frame lasts as long as wanted). */
const fileRoom = (clip: VideoInsert) => (clip.freeze ? Infinity : (clip.duration - insertFrom(clip)) / insertSpeed(clip));
const sameTrackLater = (clip: VideoInsert, clips: VideoInsert[]) =>
  clips.filter((o) => o.id !== clip.id && insertTrack(o) === insertTrack(clip) && o.start >= clip.start + 0.0005);

/**
 * Slip: the clip stays where it is on the timeline; the part of its file it
 * plays moves by `dt` timeline seconds (dragging right shows earlier frames).
 */
export const slipVideoInsert = (clip: VideoInsert, dt: number): VideoInsert => {
  const speed = insertSpeed(clip);
  const playsFor = clip.freeze ? 0.04 : insertLength(clip) * speed;
  const from = within(insertFrom(clip) - dt * speed, 0, Math.max(0, clip.duration - playsFor));
  return { ...clip, from: ms(from) };
};

/**
 * Slide: the clip moves by `dt` with its in point kept; the clip touching it
 * before gets longer or shorter to meet it, and the one touching it after
 * starts later or earlier into its file. Where nothing touches a side, it
 * stops at the next clip on its track there.
 */
export const slideVideoInsert = (clip: VideoInsert, dt: number, clips: VideoInsert[], limit: number): VideoInsert[] => {
  const prev = clipBefore(clip, clips, limit);
  const next = clipAfter(clip, clips, limit);
  const track = insertTrack(clip);
  const length = insertLength(clip);
  let lo = -clip.start;
  let hi = limit - (clip.start + length);
  if (prev) {
    const prevLength = insertLength(prev);
    lo = Math.max(lo, MIN_INSERT_SECONDS - prevLength);
    hi = Math.min(hi, fileRoom(prev) - prevLength);
  } else {
    const earlier = clips.filter((o) => o.id !== clip.id && insertTrack(o) === track && videoInsertEnd(o, limit) <= clip.start + 0.0005);
    lo = Math.max(lo, ...earlier.map((o) => videoInsertEnd(o, limit) - clip.start));
  }
  if (next) {
    const nextLength = insertLength(next);
    hi = Math.min(hi, nextLength - MIN_INSERT_SECONDS);
    if (!next.freeze) lo = Math.max(lo, -insertFrom(next) / insertSpeed(next));
  } else {
    const later = sameTrackLater(clip, clips);
    hi = Math.min(hi, ...later.map((o) => o.start - (clip.start + length)));
  }
  const d = ms(within(dt, Math.min(0, lo), Math.max(0, hi)));
  return clips.map((o) => {
    if (o.id === clip.id) return { ...o, start: ms(o.start + d) };
    if (prev && o.id === prev.id) return { ...o, length: ms(insertLength(o) + d) };
    if (next && o.id === next.id) return { ...o, start: ms(o.start + d), from: o.freeze ? o.from : ms(insertFrom(o) + d * insertSpeed(o)), length: ms(insertLength(o) - d) };
    return o;
  });
};

/** Roll: the cut between `a` and the clip `b` touching its end moves by `dt`; one gets longer as the other gets shorter. */
export const rollVideoInserts = (a: VideoInsert, b: VideoInsert, dt: number, clips: VideoInsert[]): VideoInsert[] => {
  const aLength = insertLength(a);
  const bLength = insertLength(b);
  let lo = MIN_INSERT_SECONDS - aLength;
  let hi = Math.min(bLength - MIN_INSERT_SECONDS, fileRoom(a) - aLength);
  if (!b.freeze) lo = Math.max(lo, -insertFrom(b) / insertSpeed(b));
  const d = ms(within(dt, Math.min(0, lo), Math.max(0, hi)));
  return clips.map((o) => {
    if (o.id === a.id) return { ...o, length: ms(aLength + d) };
    if (o.id === b.id) return { ...o, start: ms(o.start + d), from: o.freeze ? o.from : ms(insertFrom(o) + d * insertSpeed(o)), length: ms(bLength - d) };
    return o;
  });
};

/**
 * Ripple trim: an edge trimmed by `dt`, and every later clip on its track
 * moved by as much, so no gap opens or closes. The head keeps the clip's
 * start and plays later (or earlier) into its file.
 */
export const rippleTrimVideoInsert = (clip: VideoInsert, edge: 'start' | 'end', dt: number, clips: VideoInsert[]): VideoInsert[] => {
  const length = insertLength(clip);
  const speed = insertSpeed(clip);
  let d: number;
  let changed: VideoInsert;
  if (edge === 'end') {
    d = ms(within(dt, MIN_INSERT_SECONDS - length, fileRoom(clip) - length));
    changed = { ...clip, length: ms(length + d) };
  } else {
    const cut = within(dt, clip.freeze ? -Infinity : -insertFrom(clip) / speed, length - MIN_INSERT_SECONDS);
    changed = { ...clip, from: clip.freeze ? clip.from : ms(insertFrom(clip) + cut * speed), length: ms(length - cut) };
    d = ms(-cut);
  }
  const later = new Set(sameTrackLater(clip, clips).map((o) => o.id));
  return clips.map((o) => (o.id === clip.id ? changed : later.has(o.id) ? { ...o, start: ms(Math.max(0, o.start + d)) } : o));
};

/**
 * Overwrite (F10): `fresh` goes on its track at its start, and whatever is
 * there for its length is cut away (a clip across it is cut in two; the right
 * piece gets a new id from `newId`, listed in `splitFrom` for its sound).
 */
export const overwriteVideoInsert = (fresh: VideoInsert, clips: VideoInsert[], limit: number, newId: () => string): { list: VideoInsert[]; splitFrom: Record<string, string> } => {
  const track = insertTrack(fresh);
  const s = fresh.start;
  const e = videoInsertEnd(fresh, limit);
  const splitFrom: Record<string, string> = {};
  const list: VideoInsert[] = [];
  for (const c of clips) {
    const cEnd = videoInsertEnd(c, limit);
    if (insertTrack(c) !== track || cEnd <= s + 0.0005 || c.start >= e - 0.0005) {
      list.push(c);
      continue;
    }
    const speed = insertSpeed(c);
    const tail = (at: number, id: string): VideoInsert => ({
      ...c,
      id,
      start: ms(at),
      from: c.freeze ? c.from : ms(insertFrom(c) + (at - c.start) * speed),
      length: ms(cEnd - at),
      dissolve: undefined,
      fadeIn: undefined,
    });
    if (c.start < s - 0.0005) list.push({ ...c, length: ms(s - c.start), fadeOut: undefined });
    if (cEnd > e + 0.0005) {
      if (c.start < s - 0.0005) {
        const id = newId();
        splitFrom[id] = c.id;
        list.push(tail(e, id));
      } else list.push(tail(e, c.id));
    }
  }
  list.push(fresh);
  return { list, splitFrom };
};

/**
 * Insert (F9): `fresh` goes on its track at its start; a clip across that
 * point is cut there, and everything from it on, on that track, moves later
 * by `fresh`'s length.
 */
export const insertVideoInsertRipple = (fresh: VideoInsert, clips: VideoInsert[], limit: number, newId: () => string): { list: VideoInsert[]; splitFrom: Record<string, string> } => {
  const track = insertTrack(fresh);
  const s = fresh.start;
  const length = insertLength(fresh);
  const splitFrom: Record<string, string> = {};
  const list: VideoInsert[] = [];
  for (const c of clips) {
    if (insertTrack(c) !== track) {
      list.push(c);
      continue;
    }
    const halves = c.start < s - 0.0005 && videoInsertEnd(c, limit) > s + 0.0005 ? splitVideoInsert(c, s, limit, newId()) : null;
    if (halves) {
      splitFrom[halves[1].id] = c.id;
      list.push(halves[0], { ...halves[1], start: ms(halves[1].start + length) });
    } else list.push(c.start >= s - 0.0005 ? { ...c, start: ms(c.start + length) } : c);
  }
  list.push(fresh);
  return { list, splitFrom };
};

/** Ripple delete: the clip goes, and the later clips on its track close the gap. */
export const rippleDeleteVideoInsert = (clip: VideoInsert, clips: VideoInsert[], limit: number): VideoInsert[] => {
  const gap = videoInsertEnd(clip, limit) - clip.start;
  const later = new Set(sameTrackLater(clip, clips).map((o) => o.id));
  return clips.filter((o) => o.id !== clip.id).map((o) => (later.has(o.id) ? { ...o, start: ms(Math.max(0, o.start - gap)) } : o));
};

/**
 * One clip's picture as the preview and both exports draw it: when it shows
 * on the timeline (a cross dissolve starts it early and keeps the clip before
 * it a little longer), the file's time at that start, and how it fades.
 */
export interface InsertLayer {
  id: string;
  file: File;
  track: number;
  start: number;
  end: number;
  /** The file's time at `start`. */
  from: number;
  speed: number;
  freeze: boolean;
  /** Seconds after `start` it fades in over, and before `end` it fades out over. */
  fadeIn: number;
  fadeOut: number;
  opacity: number;
  transform: ClipTransform;
  crop: ClipCrop;
  /** A dip: seconds after `start` it comes up from the colour over, and before `end` it goes to the colour over. */
  dipIn?: { seconds: number; color: DipColor };
  dipOut?: { seconds: number; color: DipColor };
  /** A wipe, slide or iris: seconds after `start` it comes in over, and how. */
  reveal?: { seconds: number; kind: WipeKind };
  /** One drawn from both pictures: seconds after `start` it takes, and the clip before it as it is held under it. */
  join?: Join & { seconds: number; before: string; held?: { file: File; still: boolean; t: number; transform: ClipTransform } };
  /** Its keyframes, on the timeline's clock (seconds); its transform and opacity are then where they start. */
  keys?: ClipKeys;
  /** A picture rather than a video (and for a blur box, its box and strength). */
  still?: StillKind;
  box?: { w: number; h: number };
  blur?: number;
  /** How it mixes with what is under it; unset is Normal. */
  blend?: BlendMode;
  /** Drawn after the looks, which leave it as it is. */
  ownColor?: boolean;
  stabilise?: boolean;
  mask?: import('./clipMask').ClipMask;
  masks?: import('./clipMasks').PathMask[];
  /** The masks' clock at the layer's start. */
  masksFrom?: number;
  /** A speed ramp on the layer's own clock (seconds after `start`): its file's time is `from` + rampSource(…). */
  ramp?: { t: number; v: number }[];
  chroma?: { color: string; strength: number; spill: number };
  /** Glitch bursts, seconds after `start`. */
  glitch?: { a: number; b: number; shift: number }[];
  glitchAmount?: number;
  motionBlur?: number;
  /** Its own look, as the sums that draw it. */
  look?: LookMath;
  /** What of its look goes on the person alone, or on what is behind them. */
  person?: PersonPass;
  slow?: SlowMotion;
  effects?: import('./comp/model').Effect[];
  /** Their clock at the layer's start. */
  effectsFrom?: number;
}

const looksKept = new WeakMap<object, { look: LookMath | null; person: PersonPass | null }>();
const NO_LOOK = { look: null, person: null };
/** A clip's own look as the sums that draw it, on all of it and on the person alone; null for what it has none of. */
const clipLookOf = (clip: Pick<VideoInsert, 'look'>): { look: LookMath | null; person: PersonPass | null } => {
  if (!clip.look) return NO_LOOK;
  let math = looksKept.get(clip.look);
  if (math === undefined) {
    const look = normalizeLooks([{ ...clip.look, id: 'clip', start: 0, end: 1 }])[0];
    math = look && look.strength > 0 ? { look: look.only ? null : lookMath(look), person: personPass(look) } : NO_LOOK;
    looksKept.set(clip.look, math);
  }
  return math;
};

/** The moment of its file a layer shows at `t` of the timeline. */
export const layerMoment = (layer: Pick<InsertLayer, 'start' | 'end' | 'from' | 'freeze' | 'speed' | 'ramp'>, t: number): number => {
  const on = Math.max(0, t - layer.start);
  return layer.from + (layer.freeze ? 0 : layer.ramp ? rampSource(rampSteps(layer.ramp, Math.max(0.01, layer.end - layer.start)), on) : on * layer.speed);
};

/** The shown clips' pictures, bottom track first, then by time: each covers the ones drawn before it. */
export const insertLayers = (clips: VideoInsert[], limit: number, tracks?: VideoTracks | null): InsertLayer[] => {
  const shown = visibleInserts(clips, tracks);
  const tail = new Map<string, number>();
  const dipOuts = new Map<string, { seconds: number; color: DipColor }>();
  const layers = shown.map((clip): InsertLayer => {
    const end = videoInsertEnd(clip, limit);
    const ramp = !clip.freeze && !clip.still ? cleanRamp(clip.ramp) : null;
    const speed = ramp ? ramp[0].v : insertSpeed(clip);
    const keys = shiftKeys(cleanKeys(clip.keys), keyBase(clip));
    const length = Math.max(0, end - clip.start);
    let start = clip.start;
    let from = insertFrom(clip);
    let fadeIn = within(finite(clip.fadeIn, 0), 0, length);
    const before = clipBefore(clip, shown, limit);
    const dissolve = within(finite(clip.dissolve, 0), 0, length);
    const dip = clip.dip === 'black' || clip.dip === 'white' ? clip.dip : null;
    const join = !dip && clip.wipe === 'made' && clip.still !== 'blur' ? cleanJoin(clip.join) : undefined;
    const wipe = !dip && isWipeKind(clip.wipe) && clip.wipe !== 'made' ? clip.wipe : null;
    let joined: InsertLayer['join'];
    let dipIn: InsertLayer['dipIn'];
    let reveal: InsertLayer['reveal'];
    if (before && dissolve > 0 && dip) {
      // A dip: no overlap; the clip before goes to the colour by the cut, this one comes up from it.
      dipIn = { seconds: ms(dissolve / 2), color: dip };
      const room = Math.max(0, videoInsertEnd(before, limit) - before.start);
      dipOuts.set(before.id, { seconds: ms(Math.min(room, dissolve / 2)), color: dip });
    } else if (before && dissolve > 0) {
      // Half before the cut (as far as its file has picture before its in point), half after.
      const lead = Math.min(dissolve / 2, clip.freeze ? dissolve / 2 : from / speed, before.start < clip.start ? clip.start - before.start : 0);
      start = clip.start - lead;
      if (!clip.freeze) from -= lead * speed;
      // A wipe, slide or iris brings it in over the same stretch a cross dissolve would fade it in over.
      if (join) joined = { ...join, seconds: ms(lead + dissolve / 2), before: before.id };
      else if (wipe) reveal = { seconds: ms(lead + dissolve / 2), kind: wipe };
      else fadeIn = Math.max(fadeIn, lead + dissolve / 2);
      tail.set(before.id, Math.max(tail.get(before.id) ?? 0, dissolve / 2));
    }
    return {
      id: clip.id,
      file: clip.file,
      track: insertTrack(clip),
      start: ms(start),
      end,
      from: ms(Math.max(0, from)),
      speed,
      freeze: Boolean(clip.freeze),
      fadeIn: ms(fadeIn),
      fadeOut: ms(within(finite(clip.fadeOut, 0), 0, length)),
      opacity: clipOpacity(clip),
      transform: clipTransform(clip),
      crop: clipCrop(clip),
      ...(dipIn && { dipIn }),
      ...(reveal && { reveal }),
      ...(joined && { join: joined }),
      ...(keys && { keys }),
      ...(clip.still && { still: clip.still }),
      ...(clip.still === 'blur' && { box: blurBox(clip), blur: within(finite(clip.blur, 0.5), 0, 1) }),
      ...(clipBlend(clip) !== 'normal' && clip.still !== 'blur' && { blend: clipBlend(clip) }),
      ...(clip.ownColor && clip.still !== 'blur' && { ownColor: true }),
      ...(clip.stabilise && !clip.still && { stabilise: true }),
      ...(normalizeMask(clip.mask) && clip.still !== 'blur' && { mask: normalizeMask(clip.mask) }),
      ...(clip.still !== 'blur' && masksOn(cleanMasks(clip.masks)) && { masks: cleanMasks(clip.masks)!, masksFrom: ms(start - keyBase(clip)) }),
      // Effects, on the layer's own clock: it may start a little before the clip does (a dissolve's lead).
      ...(ramp && { ramp: ramp.map((p) => ({ t: ms(p.t + (clip.start - start)), v: p.v })) }),
      ...(cleanChroma(clip.chroma) && clip.still !== 'blur' && { chroma: cleanChroma(clip.chroma)! }),
      ...(cleanGlitch(clip.glitch) && clip.still !== 'blur' && {
        glitch: glitchBursts(cleanGlitch(clip.glitch), end - clip.start).map((g) => ({ ...g, a: ms(g.a + (clip.start - start)), b: ms(g.b + (clip.start - start)) })),
        glitchAmount: cleanGlitch(clip.glitch)!.amount,
      }),
      ...(finite(clip.motionBlur, 0) > 0 && clip.still !== 'blur' && { motionBlur: within(finite(clip.motionBlur, 0), 0, 1) }),
      ...(isSlowMotion(clip.slow) && !clip.still && !clip.freeze && { slow: clip.slow }),
      ...(clipLookOf(clip).look && clip.still !== 'blur' && { look: clipLookOf(clip).look! }),
      ...(clipLookOf(clip).person && clip.still !== 'blur' && { person: clipLookOf(clip).person! }),
      ...(clip.still !== 'blur' && cleanEffects(clip.effects)?.some((e) => e.enabled !== false) && { effects: cleanEffects(clip.effects)!, effectsFrom: ms((clip.effectsFrom ?? 0) - (clip.start - start)) }),
    };
  });
  // The clip before a dissolve plays on under the next one until the dissolve ends (holding its last frame past its file's end).
  return layers.map((given) => {
    const under = given.join && layers.find((l) => l.id === given.join!.before);
    // The clip before as it is when the transition begins: that picture is held while this one comes in.
    // It begins on the cut itself when this clip has nothing before its in point: then its last frame, not the one past it.
    const from = under ? Math.max(under.start, Math.min(given.start, under.end - 1 / 60)) : 0;
    const layer = under ? { ...given, join: { ...given.join!, held: { file: under.file, still: Boolean(under.still), t: ms(layerMoment(under, from)), transform: transformAt(under.transform, under.keys, from) } } } : given.join ? { ...given, join: undefined } : given;
    const out = tail.has(layer.id) ? { ...layer, end: ms(Math.min(limit, layer.end + (tail.get(layer.id) ?? 0))) } : layer;
    const dipOut = dipOuts.get(layer.id);
    return dipOut ? { ...out, dipOut } : out;
  });
};

/**
 * For the MP4: a clip that comes in with a transition of both pictures made
 * two layers, so the page draws only the transition's own frames and not the
 * whole clip. One with something on it that runs from its start is left whole.
 */
export const joinsApart = (layers: InsertLayer[]): InsertLayer[] =>
  layers.flatMap((layer) => {
    const cut = layer.join?.held ? ms(layer.start + layer.join.seconds) : 0;
    if (!cut || cut > layer.end - 0.1 || layer.effects || layer.masks || layer.ramp || layer.glitch || layer.motionBlur || layer.stabilise || layer.person || layer.slow || layer.fadeIn > 0 || layer.fadeOut > layer.end - cut || (layer.dipOut?.seconds ?? 0) > layer.end - cut) return [layer];
    return [
      { ...layer, end: cut, fadeOut: 0, dipOut: undefined },
      { ...layer, id: `${layer.id}~`, start: cut, from: layer.freeze ? layer.from : ms(layer.from + (cut - layer.start) * layer.speed), join: undefined },
    ];
  });

/** How far a layer has gone to its dip's colour at `t` (0 none, 1 all), or null with no dip there. */
export const layerDip = (layer: Pick<InsertLayer, 'start' | 'end' | 'dipIn' | 'dipOut'>, t: number): { color: DipColor; amount: number } | null => {
  if (t < layer.start || t >= layer.end) return null;
  if (layer.dipIn && layer.dipIn.seconds > 0 && t < layer.start + layer.dipIn.seconds) return { color: layer.dipIn.color, amount: 1 - (t - layer.start) / layer.dipIn.seconds };
  if (layer.dipOut && layer.dipOut.seconds > 0 && t > layer.end - layer.dipOut.seconds) return { color: layer.dipOut.color, amount: 1 - (layer.end - t) / layer.dipOut.seconds };
  return null;
};

/** Ease out (fast then settling), for the moving transitions. */
const easeOut = (p: number) => 1 - (1 - p) ** 3;

/**
 * A moving transition at share `p` (0 to 1) of its length: how far it is
 * moved (share of the frame's width, + is right), how big (1 as it is), how
 * much blur (share of the frame's width), sideways only or all round, how
 * much warm light is over it (0 to 1), and how much of it shows (0 to 1).
 * The same numbers drive the preview and the MP4.
 */
export const motionWipeAt = (kind: WipeKind, p: number): { shift: number; zoom: number; blur: number; sideways: boolean; light: number; show: number } => {
  const q = Math.min(1, Math.max(0, p));
  const e = easeOut(q);
  switch (kind) {
    case 'whipLeft':
    case 'whipRight': {
      // From beyond its side to its place, smeared most at the start of the flight.
      const side = kind === 'whipLeft' ? -1 : 1;
      return { shift: side * (1 - e), zoom: 1, blur: 0.06 * (1 - q) ** 1.5, sideways: true, light: 0, show: 1 };
    }
    case 'zoomBlur':
      return { shift: 0, zoom: 1 + 0.35 * (1 - e), blur: 0.025 * (1 - e), sideways: false, light: 0, show: Math.min(1, q * 2.5) };
    case 'lightLeak':
      // The light peaks a third of the way in and is gone by the end; the clip shows through it.
      return { shift: 0, zoom: 1, blur: 0, sideways: false, light: q < 0.35 ? q / 0.35 : Math.max(0, (1 - q) / 0.65), show: Math.min(1, q * 1.6) };
    default:
      return { shift: 0, zoom: 1, blur: 0, sideways: false, light: 0, show: 1 };
  }
};

/**
 * A wipe, slide or iris at `t` as CSS on the layer's frame-sized box: what
 * it shows (clip-path) and where it is (transform); a moving transition also
 * gives a filter (blur, warm light) and how much shows (opacity, 1 = as it
 * is). Empty outside it. `frameWidth` (px) sizes the blur; ~1000 when unknown.
 */
export const revealCss = (
  layer: Pick<InsertLayer, 'start' | 'reveal'>,
  t: number,
  frameWidth = 1000
): { clipPath: string; transform: string; filter?: string; opacity?: number } => {
  const r = layer.reveal;
  if (!r || r.seconds <= 0 || t >= layer.start + r.seconds) return { clipPath: '', transform: '' };
  const p = Math.min(1, Math.max(0, (t - layer.start) / r.seconds));
  const rest = ((1 - p) * 100).toFixed(3);
  if (MOTION_WIPES.includes(r.kind)) {
    const m = motionWipeAt(r.kind, p);
    const blurPx = m.blur * frameWidth;
    // CSS blur is all round; a whip's smear is mostly from its flight, so a lighter all-round blur stands in for it.
    const filter = [
      blurPx > 0.3 ? `blur(${(m.sideways ? blurPx * 0.35 : blurPx).toFixed(2)}px)` : '',
      m.light > 0.01 ? `sepia(${(m.light * 0.6).toFixed(3)}) saturate(${(1 + m.light * 1.2).toFixed(3)}) brightness(${(1 + m.light * 0.9).toFixed(3)})` : '',
    ].filter(Boolean).join(' ');
    const transform = [m.shift ? `translateX(${(m.shift * 100).toFixed(3)}%)` : '', m.zoom !== 1 ? `scale(${m.zoom.toFixed(4)})` : ''].filter(Boolean).join(' ');
    return { clipPath: '', transform, filter, opacity: m.show };
  }
  switch (r.kind) {
    // Each comes from the side it is named for: Left, Right, Up (the top) or Down (the bottom).
    case 'wipeLeft':
      return { clipPath: `inset(0 ${rest}% 0 0)`, transform: '' };
    case 'wipeRight':
      return { clipPath: `inset(0 0 0 ${rest}%)`, transform: '' };
    case 'wipeUp':
      return { clipPath: `inset(0 0 ${rest}% 0)`, transform: '' };
    case 'wipeDown':
      return { clipPath: `inset(${rest}% 0 0 0)`, transform: '' };
    case 'iris':
      return { clipPath: `circle(${(p * 70.72).toFixed(3)}% at 50% 50%)`, transform: '' };
    case 'slideLeft':
      return { clipPath: '', transform: `translateX(-${rest}%)` };
    case 'slideRight':
      return { clipPath: '', transform: `translateX(${rest}%)` };
    case 'slideUp':
      return { clipPath: '', transform: `translateY(-${rest}%)` };
    case 'slideDown':
      return { clipPath: '', transform: `translateY(${rest}%)` };
    default:
      return { clipPath: '', transform: '' };
  }
};

/** The CSS filter that takes a picture `amount` of the way to black or white. */
export const dipCss = (dip: { color: DipColor; amount: number } | null) => {
  if (!dip || dip.amount <= 0) return '';
  const keep = Math.max(0, 1 - dip.amount).toFixed(4);
  // White: invert, darken, invert back = p·(1 − a) + a.
  return dip.color === 'black' ? `brightness(${keep})` : `invert(1) brightness(${keep}) invert(1)`;
};

/** How much a layer shows at timeline time `t`: its opacity times its fades; 0 outside it. */
export const layerAlpha = (layer: Pick<InsertLayer, 'start' | 'end' | 'opacity' | 'fadeIn' | 'fadeOut' | 'keys'>, t: number): number => {
  if (t < layer.start || t >= layer.end) return 0;
  let a = within(keyValue(layer.keys?.opacity, t, layer.opacity), 0, 1);
  if (layer.fadeIn > 0) a *= Math.min(1, (t - layer.start) / layer.fadeIn);
  if (layer.fadeOut > 0) a *= Math.min(1, (layer.end - t) / layer.fadeOut);
  return Math.max(0, Math.min(1, a));
};

/**
 * Where a layer's picture lands in a frame of `frame` size: its fitted size
 * before zoom (w, h), the size of what crop keeps after zoom, and that kept
 * part's middle after the turn and move, in frame pixels. The MP4 and Resolve
 * place it from these; the preview does the same with CSS.
 */
export const layerPlacement = (layer: Pick<InsertLayer, 'transform' | 'crop'>, clipSize: { width: number; height: number }, frame: { width: number; height: number }) => {
  const fit = Math.min(frame.width / clipSize.width, frame.height / clipSize.height);
  const w = clipSize.width * fit;
  const h = clipSize.height * fit;
  const { zoom, x, y, rotation } = layer.transform;
  const { left, right, top, bottom } = layer.crop;
  const dx = ((left - right) / 2) * w * zoom;
  const dy = ((top - bottom) / 2) * h * zoom;
  const r = (rotation * Math.PI) / 180;
  return {
    w,
    h,
    keptWidth: w * (1 - left - right) * zoom,
    keptHeight: h * (1 - top - bottom) * zoom,
    centerX: frame.width / 2 + x * frame.width + dx * Math.cos(r) - dy * Math.sin(r),
    centerY: frame.height / 2 + y * frame.height + dx * Math.sin(r) + dy * Math.cos(r),
  };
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

type TimedCue = { start: number; end: number; endHeld?: boolean };

/**
 * Captions put on the voice: each one starts on its first said word and ends
 * on its last, read from the dub's measured `words` (in time order). A caption
 * whose words can't be matched one for one (retyped, or cut by hand mid-word)
 * keeps its own times, and so does one set to the moment (`pinned`). Returns
 * the list unchanged when nothing moved.
 */
export const fitCaptionsToVoice = <T extends TimedCue & { text: string; voice?: unknown; pinned?: boolean }>(cues: T[], words: { start: number; end: number }[]): T[] => {
  if (words.length === 0) return cues;
  let next: T[] | null = null;
  let from = 0;
  let before = -Infinity;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    // Moved apart from its voice with Link off, or ended with its shot: it stays where it was put.
    if (cue.voice || cue.pinned) {
      before = cue.end;
      continue;
    }
    const tokens = cue.text.split(/\s+/).filter(Boolean).length;
    while (from < words.length && (words[from].start + words[from].end) / 2 < cue.start - 0.05) from++;
    let to = from;
    while (to < words.length && (words[to].start + words[to].end) / 2 <= cue.end + 0.05) to++;
    if (tokens > 0 && to - from === tokens) {
      const start = ms(Math.max(words[from].start, before));
      const end = ms(words[to - 1].end);
      if (end > start && (Math.abs(start - cue.start) > 0.0005 || Math.abs(end - cue.end) > 0.0005)) {
        next ??= [...cues];
        next[i] = { ...cue, start, end };
      }
    }
    before = (next ?? cues)[i].end;
    from = to;
  }
  return next ?? cues;
};

/** The nearest of `times` to `t` inside `lo`–`hi`, or `t` when none is there. */
const nearestIn = (t: number, times: number[], lo: number, hi: number) => {
  let best = t;
  let gap = Infinity;
  for (const x of times) {
    if (x < lo - 0.0005 || x > hi + 0.0005) continue;
    const d = Math.abs(x - t);
    if (d < gap) {
      best = x;
      gap = d;
    }
  }
  return best;
};

/** How captions fill the time between them: end with the voice, bridge short gaps only, or hold till the next. */
export type CaptionHold = 'voice' | 'bridge' | 'hold';
export const CAPTION_HOLDS: CaptionHold[] = ['voice', 'bridge', 'hold'];
/** Bridge: gaps up to this many seconds are closed by default; longer ones stay empty. */
export const DEFAULT_BRIDGE_SECONDS = 1;

/**
 * Captions run on over the gaps after them. `hold`: each stays on screen
 * until the next one starts (an overlap is cut there too). `bridge`: only a
 * gap of up to `bridgeSeconds` is closed; a longer pause stays empty.
 * `gapSeconds` is left clear before the next caption (Resolve's gap frames);
 * a caption is never made shorter than it was, except to end an overlap.
 * A caption whose end was trimmed by hand (`endHeld`) keeps it. The last
 * keeps its own end. Times are in order. Returns the list unchanged when
 * there was nothing to close.
 */
export const holdCaptionGaps = <T extends TimedCue>(
  cues: T[],
  { mode, bridgeSeconds = DEFAULT_BRIDGE_SECONDS, gapSeconds = 0 }: { mode: CaptionHold; bridgeSeconds?: number; gapSeconds?: number }
): T[] => {
  if (mode === 'voice') return cues;
  const clear = Math.max(0, gapSeconds);
  let next: T[] | null = null;
  for (let i = 0; i < cues.length - 1; i++) {
    const cue = cues[i];
    const after = cues[i + 1].start;
    if (!(after > cue.start)) continue;
    const gap = after - cue.end;
    if (cue.endHeld && gap > 0) continue;
    if (mode === 'bridge' && gap > bridgeSeconds + 0.0005) continue;
    let end = ms(Math.max(cue.start + 0.04, after - clear));
    // Already closer than the clear gap (and not overlapping): left as it is.
    if (gap >= 0 && end < cue.end) continue;
    if (gap < 0) end = Math.min(end, after);
    if (Math.abs(end - cue.end) <= 0.0005) continue;
    next ??= [...cues];
    next[i] = { ...cue, end };
  }
  return next ?? cues;
};

/** Hold till next with no gap: each caption stays until the next starts. */
export const closeCaptionGaps = <T extends TimedCue>(cues: T[]): T[] => holdCaptionGaps(cues, { mode: 'hold' });

/** Two captions touch when one ends where the next starts. */
const touching = (a: { end: number }, b: { start: number }) => Math.abs(a.end - b.start) < 0.0005;

/** `cue` with its end held (a gap after it, left there by hand) or let go (it runs on to the next again). */
const holdEnd = <T extends TimedCue>(cue: T, held: boolean): T => {
  if (Boolean(cue.endHeld) === held) return cue;
  const next = { ...cue };
  if (held) next.endHeld = true;
  else delete next.endHeld;
  return next;
};

/**
 * Caption `index` dragged `dt` seconds by `zone`, as a clip on an audio
 * track. An edge trims this caption only, up to its neighbour, and with the
 * dub's `words` it lands on a word's edge. An end trimmed shorter keeps its gap
 * (`endHeld`: it no longer holds until the next one). A caption moved whole
 * takes the edges of the neighbours it touches along (a slide), so no gap opens
 * there. Every caption stays at least MIN_CAPTION_SECONDS long, and inside
 * 0–`total`. An edge that comes within `snapWithin` seconds of a time in
 * `snaps` (the playhead) lands on it. Returns the list unchanged when nothing
 * moved, so a drag back to where it began is no change.
 */
export const dragCaption = <T extends TimedCue>(
  cues: T[],
  index: number,
  zone: CaptionZone,
  dt: number,
  {
    snaps = [],
    snapWithin = 0,
    total = Infinity,
    words = [],
  }: { snaps?: number[]; snapWithin?: number; total?: number; words?: { start: number; end: number }[] } = {}
): T[] => {
  const cue = cues[index];
  if (!cue || !Number.isFinite(dt)) return cues;
  const prev = index > 0 ? cues[index - 1] : null;
  const after = index < cues.length - 1 ? cues[index + 1] : null;
  const sliding = zone === 'move';
  const joinedBefore = sliding && Boolean(prev && touching(prev, cue));
  const joinedAfter = sliding && Boolean(after && touching(cue, after));
  // A slid caption can push a touching neighbour's edge as far as leaves it its least; otherwise it stops at the neighbour.
  const lo = prev ? (joinedBefore ? prev.start + MIN_CAPTION_SECONDS : prev.end) : 0;
  const hi = after ? (joinedAfter ? after.end - MIN_CAPTION_SECONDS : after.start) : total;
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
  // With the dub's words, an edge goes from word to word: a start onto a word's start, an end onto a word's end.
  if (zone === 'start') {
    start = clamp(snap(cue.start + dt), lo, cue.end - MIN_CAPTION_SECONDS);
    if (words.length) start = nearestIn(start, words.map((w) => w.start), lo, cue.end - MIN_CAPTION_SECONDS);
  } else if (zone === 'end') {
    end = clamp(snap(cue.end + dt), cue.start + MIN_CAPTION_SECONDS, hi);
    if (words.length) end = nearestIn(end, words.map((w) => w.end), cue.start + MIN_CAPTION_SECONDS, hi);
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
  // An end trimmed shorter by hand stays there; drawn out again, the caption holds until the next one once more.
  if (zone === 'end' && end !== cue.end) next[index] = holdEnd(next[index], end < cue.end);
  if (prev && joinedBefore) next[index - 1] = { ...prev, end: start };
  if (after && joinedAfter) next[index + 1] = { ...after, start: end };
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

/** A stretch of time, in seconds on the dub's clock. */
export interface VideoSpan {
  start: number;
  end: number;
}

/**
 * The stretch of the video that is kept, in seconds on the dub's clock: before `start` and after `end` is cut off.
 * V1 can be cut in between too (pack 1, 2026-12-17): `splits` are the Blade's cut points and `removed` the pieces
 * between them left out of the MP4 and DaVinci. Nothing moves on the timeline: the dub, captions and clips keep
 * their times, playback jumps over a removed piece, and the exports close the gap.
 */
export interface VideoTrim {
  start: number;
  end: number;
  splits?: number[];
  removed?: VideoSpan[];
}

/** The shortest a trimmed video can be. */
export const MIN_TRIM_SECONDS = 1;
/** Closer than this, two cut points are one. */
const SPLIT_GAP = 0.04;

/** Spans sorted, joined where they touch or overlap, kept inside `from`–`to`, none shorter than SPLIT_GAP. */
const tidySpans = (spans: VideoSpan[], from: number, to: number) => {
  const out: VideoSpan[] = [];
  for (const span of [...spans].map((x) => ({ start: ms(Math.max(from, Number(x.start))), end: ms(Math.min(to, Number(x.end))) })).sort((a, b) => a.start - b.start)) {
    if (!(span.end - span.start >= SPLIT_GAP)) continue;
    const last = out[out.length - 1];
    if (last && span.start <= last.end + 1e-6) last.end = Math.max(last.end, span.end);
    else out.push(span);
  }
  return out;
};

/** A trim made whole and kept inside a video `length` seconds long, at least MIN_TRIM_SECONDS. */
export const clampTrim = (trim: Partial<VideoTrim> | null | undefined, length: number): VideoTrim => {
  if (!(length > 0)) return { start: 0, end: 0 };
  const room = Math.max(0, length - MIN_TRIM_SECONDS);
  const start = ms(Math.min(Math.max(Number(trim?.start) || 0, 0), room));
  const rawEnd = Number.isFinite(Number(trim?.end)) && trim?.end !== undefined && trim?.end !== null ? Number(trim.end) : length;
  const end = ms(Math.min(Math.max(rawEnd, start + Math.min(MIN_TRIM_SECONDS, length)), length));
  const splits = [...new Set((trim?.splits ?? []).map(Number).filter((t) => Number.isFinite(t) && t > start + SPLIT_GAP / 2 && t < end - SPLIT_GAP / 2).map(ms))].sort((a, b) => a - b);
  const removed = tidySpans((trim?.removed ?? []).filter((x) => x && Number.isFinite(Number(x.start)) && Number.isFinite(Number(x.end))), start, end);
  return { start, end, ...(splits.length > 0 && { splits }), ...(removed.length > 0 && { removed }) };
};

/** Whether anything is cut off at either end, or V1 is cut in between. */
export const isTrimmed = (trim: VideoTrim, length: number) =>
  trim.start > 0.001 || trim.end < length - 0.001 || Boolean(trim.splits?.length) || Boolean(trim.removed?.length);

/** The stretches the exports keep, in order: the trim less its removed pieces. */
export const keptSpans = (trim: VideoTrim): VideoSpan[] => {
  const out: VideoSpan[] = [];
  let at = trim.start;
  for (const gap of trim.removed ?? []) {
    if (gap.start > at + 1e-6) out.push({ start: at, end: Math.min(gap.start, trim.end) });
    at = Math.max(at, gap.end);
  }
  if (trim.end > at + 1e-6) out.push({ start: at, end: trim.end });
  return out;
};

/** How long the exports run (before the lead-in). */
export const keptLength = (trim: VideoTrim) => ms(keptSpans(trim).reduce((sum, s) => sum + s.end - s.start, 0));

/** V1 as the Blade cut it: its pieces between the trim's ends and its cut points, each kept or removed. */
export const v1Pieces = (trim: VideoTrim): (VideoSpan & { removed: boolean })[] => {
  const edges = [trim.start, ...(trim.splits ?? []), trim.end];
  const out: (VideoSpan & { removed: boolean })[] = [];
  for (let n = 0; n + 1 < edges.length; n++) {
    const mid = (edges[n] + edges[n + 1]) / 2;
    out.push({ start: edges[n], end: edges[n + 1], removed: (trim.removed ?? []).some((r) => mid > r.start && mid < r.end) });
  }
  return out;
};

/** V1 cut at `at` (null when that is at an end or on a cut already). */
export const splitV1 = (trim: VideoTrim, at: number, length: number): VideoTrim | null => {
  if (!(at > trim.start + SPLIT_GAP && at < trim.end - SPLIT_GAP)) return null;
  if ((trim.splits ?? []).some((t) => Math.abs(t - at) < SPLIT_GAP)) return null;
  return clampTrim({ ...trim, splits: [...(trim.splits ?? []), at] }, length);
};

/**
 * The piece `piece` left out, or put back when it was out. Null when leaving it out would leave
 * less than MIN_TRIM_SECONDS of video. Its edges become cut points, so it stays a piece of its own.
 */
export const toggleV1Piece = (trim: VideoTrim, piece: VideoSpan, length: number): VideoTrim | null => {
  const mid = (piece.start + piece.end) / 2;
  const out = (trim.removed ?? []).some((r) => mid > r.start && mid < r.end);
  const splits = [...(trim.splits ?? []), piece.start, piece.end];
  if (out) {
    // Put back: the removed spans less this piece.
    const removed = (trim.removed ?? []).flatMap((r) =>
      r.end <= piece.start || r.start >= piece.end ? [r] : [{ start: r.start, end: piece.start }, { start: piece.end, end: r.end }]
    );
    return clampTrim({ ...trim, splits, removed }, length);
  }
  const next = clampTrim({ ...trim, splits, removed: [...(trim.removed ?? []), { start: piece.start, end: piece.end }] }, length);
  return keptLength(next) >= Math.min(MIN_TRIM_SECONDS, length) - 1e-6 ? next : null;
};

/** The cut at `at` taken away when both sides are kept or both are out (null when there is none, or they differ). */
export const joinV1 = (trim: VideoTrim, at: number, length: number): VideoTrim | null => {
  const hit = (trim.splits ?? []).find((t) => Math.abs(t - at) < SPLIT_GAP);
  if (hit === undefined) return null;
  const pieces = v1Pieces(trim);
  const left = pieces.find((p) => Math.abs(p.end - hit) < 1e-6);
  const right = pieces.find((p) => Math.abs(p.start - hit) < 1e-6);
  if (!left || !right || left.removed !== right.removed) return null;
  return clampTrim({ ...trim, splits: (trim.splits ?? []).filter((t) => t !== hit) }, length);
};

/**
 * V1 cut at every shot change Scene detect found (pack 8): only cut, nothing left out, so the pieces are ready to
 * leave out or keep. Changes outside the trim or on a cut already are skipped. `added` is how many cuts are new.
 */
export const splitV1AtShots = (trim: VideoTrim, shots: number[], length: number): { trim: VideoTrim; added: number } => {
  let next = trim;
  let added = 0;
  for (const at of [...shots].sort((a, b) => a - b)) {
    const cut = splitV1(next, ms(at), length);
    if (!cut) continue;
    next = cut;
    added++;
  }
  return { trim: next, added };
};

/** Where playback goes from `t`: past the removed piece it is in (forwards to its end, backwards to its start), else `t`. */
export const skipRemoved = (t: number, trim: VideoTrim | null, backwards = false) => {
  const gap = trim?.removed?.find((r) => t >= r.start - 1e-6 && t < r.end - 1e-6);
  if (!gap) return t;
  return backwards ? Math.max(0, gap.start - 0.001) : gap.end;
};

/** Captions the trim cuts: wholly outside it (left out), and cut part way at an edge. */
export const captionsOutsideTrim = (cues: { start: number; end: number }[], trim: VideoTrim) => {
  let out = 0;
  let cut = 0;
  for (const cue of cues) {
    if (cue.end <= trim.start || cue.start >= trim.end) out++;
    else if ((trim.removed ?? []).some((r) => cue.start >= r.start && cue.end <= r.end)) out++;
    else if (cue.start < trim.start || cue.end > trim.end || (trim.removed ?? []).some((r) => cue.start < r.end && cue.end > r.start)) cut++;
  }
  return { out, cut };
};

/**
 * How Video edit's MP4 mixes its sound: the dub always, the tracks (music,
 * sounds) when `tracks`, the video's own sound under it at `originalDb` when
 * `original`, and both of those dipped by about `duckDb` while the dub
 * speaks when `duck`. The dub itself is never changed.
 */
export type MasterLevels=Record<'voice'|'bass'|'mid'|'treble'|'threshold'|'startDb'|'endDb'|'bed',number>
export type MasterMix=MasterLevels & {
  layout?: 'stereo' | '5.1' | '7.1.4';
  voicePan?: number;
  bedPan?: number;
  rearDb?: number;
  heightDb?: number;
  highPass?: number;
  gateDb?: number;
  ceilingDb?: number;
  bands?:number[];automation?:{t:number;v:number}[]}
/** One track's sound, only what is not off (server/lib/soundMix.js has the sums, for the preview and the MP4 alike). */
export interface TrackSound {
  /** dB on the track as a whole. */
  gain?: number;
  /** -100 left to 100 right. */
  pan?: number;
  /** AI: only the voice is kept, 0–100 (server/lib/voiceClean.js). */
  voiceClean?: number;
  /** Clean up, 0–100 each; the low cut in Hz, the gate's threshold in dB (below 0). */
  noise?: number;
  hum?: number;
  humHz?: 60;
  echo?: number;
  deEss?: number;
  lowCut?: number;
  gate?: number;
  /** dB at soundMix.js EQ_BANDS. */
  eq?: number[];
  comp?: { threshold: number; ratio: number; attack: number; release: number; makeup: number };
  /** The original and the music: whether they dip under the dub and by how much, when it is not the mix's own. */
  duck?: boolean;
  duckDb?: number;
  /** Made to sound as if said where the original was (server/lib/soundRoom.js). */
  room?: RoomMatch;
  /** Its volume line, at the timeline's own seconds: a bus's (a sound track keeps its own on itself). */
  line?: VolumeKey[];
}
/** What the original has that the dub lacks, and how much of each is put on it (100: as heard). */
export interface RoomMatch {
  /** dB at soundRoom.js ROOM_BANDS. */
  tone?: number[];
  toneBy?: number;
  /** Seconds the place rings, and how loud against the voice (dB), for lows, middle and top. */
  decay?: number[];
  wet?: number[];
  roomBy?: number;
  /** 0: the ring in the middle, 1: all round. */
  wide?: number;
  /** Its hush, dB at ROOM_BANDS. */
  air?: number[];
  airBy?: number;
  /** Kept, but not heard. */
  off?: boolean;
  /** Where in the original it was heard. */
  heard?: string;
}
export type SoundTrack = 'dub' | 'original' | 'music';
/** A bus: one of the three, or one the user made. */
export type BusId = SoundTrack | `bus:${string}`;
/** A bus the user made: sound tracks sent to it go through its own fader and sound. */
export interface SoundBus {
  id: `bus:${string}`;
  name: string;
}
export type SoundSettings = Partial<Record<BusId, TrackSound>> & { master?: Pick<TrackSound, 'eq' | 'comp'> };
export const flatMaster:MasterLevels={voice:0,bass:0,mid:0,treble:0,threshold:0,startDb:0,endDb:0,bed:0}
export interface VideoMix {
  master?:MasterMix;
  /** Each bus's own sound settings, and the master's EQ and compressor. */
  sound?: SoundSettings;
  /** The buses the user made. */
  buses?: SoundBus[];
  tracks: boolean;
  original: boolean;
  originalDb: number;
  duck: boolean;
  duckDb: number;
}

/** Nothing is turned down unless asked: the dip under speech was on by default until 2026-12-24, and pressed the music down 16 dB on a measured project. */
export const DEFAULT_VIDEO_MIX: VideoMix = { tracks: true, original: false, originalDb: -12, duck: false, duckDb: -9 };

/**
 * The dub's level, EQ, compressor, high-pass and gate were kept on the master
 * before each track had its own sound (2026-12-22): the level, high-pass and
 * gate move to the dub, the EQ and compressor (which always worked on the
 * whole mix) to the master's own.
 */
const withTrackSound = (mix: Partial<VideoMix>): Partial<VideoMix> => {
  const m = mix.master;
  if (!m) return mix;
  const moved = { voice: m.voice, bass: m.bass, mid: m.mid, treble: m.treble, threshold: m.threshold, highPass: m.highPass, gateDb: m.gateDb };
  if (!Object.values(moved).some(Boolean)) return mix;
  const dub = { ...mix.sound?.dub, ...(m.voice && { gain: m.voice }), ...(m.highPass && { lowCut: m.highPass }), ...(m.gateDb && { gate: m.gateDb }) };
  const master = {
    ...mix.sound?.master,
    ...((m.bass || m.mid || m.treble) && { eq: [m.bass || 0, 0, m.mid || 0, 0, m.treble || 0] }),
    ...(m.threshold && { comp: { ...COMP_START, threshold: m.threshold } }),
  };
  return { ...mix, sound: { ...mix.sound, dub, master }, master: { ...m, voice: 0, bass: 0, mid: 0, treble: 0, threshold: 0, highPass: 0, gateDb: 0 } };
};

/** The tracks that dip while the dub speaks: only the ones switched on. */
export const duckedTracks = (mix: Pick<VideoMix, 'sound'>) => (['original', 'music'] as const).filter((t) => mix.sound?.[t]?.duck);

/**
 * `duck` on the mix as a whole was on in every project saved before
 * 2026-12-24, so it says nothing about what the user wanted: it is off, and a
 * track dips only by its own switch. A track whose dip was set by hand keeps it.
 */
const withOwnDip = (mix: Partial<VideoMix>): Partial<VideoMix> => {
  if (!mix.duck) return mix;
  const sound = { ...mix.sound };
  for (const t of ['original', 'music'] as const) if (sound[t]?.duckDb !== undefined && sound[t]?.duck === undefined) sound[t] = { ...sound[t], duck: true };
  return { ...mix, sound, duck: false };
};

/** The user's own buses made safe: each with a name, none twice. */
const cleanBuses = (raw: unknown): SoundBus[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const buses = raw.flatMap((b): SoundBus[] => {
    if (!b || !isOwnBus(b.id) || seen.has(b.id)) return [];
    seen.add(b.id);
    return [{ id: b.id, name: String(b.name ?? '').trim().slice(0, 40) || 'Bus' }];
  });
  return buses.length ? buses.slice(0, MAX_OWN_BUSES) : undefined;
};

/** A saved mix made whole, its levels kept in range. */
export const normalizeVideoMix = (raw: Partial<VideoMix> | null | undefined): VideoMix => {
  const d = DEFAULT_VIDEO_MIX;
  const r = withOwnDip(withTrackSound(raw || {}));
  const sound = cleanSound(r.sound) as unknown as SoundSettings | undefined;
  const buses = cleanBuses(r.buses);
  const db = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  return {
    ...(sound && { sound }),
    ...(buses && { buses }),
    ...(r.master?{master:{
      ...(r.master.layout === 'stereo' || r.master.layout === '5.1' || r.master.layout === '7.1.4' ? {layout: r.master.layout} : {}),
      ...(r.master.layout === 'stereo' ? {voicePan: db(r.master.voicePan,-100,100,0), bedPan: db(r.master.bedPan,-100,100,0)} : {}),
      ...(r.master.layout === '5.1' || r.master.layout === '7.1.4' ? {rearDb: db(r.master.rearDb,-60,0,-12), heightDb: db(r.master.heightDb,-60,0,-18)} : {}),
      ...(r.master.ceilingDb ? {ceilingDb: db(r.master.ceilingDb,-18,0,0)} : {}),
      ...(Array.isArray(r.master.bands)?{bands:r.master.bands.slice(0,3).map(v=>db(v,-48,0,0))}:{}),
      ...(Array.isArray(r.master.automation)?{automation:r.master.automation.filter(p=>p&&Number.isFinite(p.t)&&Number.isFinite(p.v)).slice(0,48).map(p=>({t:p.t,v:db(p.v,-60,12,0)}))}:{}),
      ...Object.fromEntries(Object.keys(flatMaster).map(k=>[k,db(r.master![k as keyof MasterMix],k==='threshold'?-48:k==='voice'||k==='bed'||k.endsWith('Db')?-60:-12,k==='threshold'?0:12,0)])) as MasterLevels}}:{}),
    tracks: typeof r.tracks === 'boolean' ? r.tracks : d.tracks,
    original: typeof r.original === 'boolean' ? r.original : d.original,
    originalDb: db(r.originalDb, -40, 0, d.originalDb),
    duck: false,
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

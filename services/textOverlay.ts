/*
 * Video edit's own text over the picture (titles, names, a word that matters):
 * each a block of text with an effect, a place and its own coming in, moving
 * while it shows (a loop) and going. A text can also be a ready-made title
 * (a lower third, a name tag, a big stat): the same text and timing, drawn as
 * that title's shapes. The preview and the MP4 draw it with drawTextItem, so
 * both show the same. Indian scripts are shaped by the browser, and letter by
 * letter motion never breaks a conjunct: it moves whole letters (graphemes).
 */

import { TILT_DEPTH, tiltPoint } from '../server/lib/clipFx.js';
import { flatPlane, followFrameAt, followPoint, followShows, isFlat, laterFollow, normalizeFollow, unfollowPoint, type Follow } from './follow.ts';
import { advancedIns, advancedOuts, advancedLoops, advancedPeriods, advancedPose, cyclePose, entryForExit, isAdvancedIn, type AdvancedIn, type AdvancedOut, type AdvancedLoop } from './advancedText.ts';
import { DEFAULT_MOTION_SETTINGS, frameMs, letterAt, lettersMoveAt, motionStep, playBuild, playFor, presetById, wholeAt, type MotionSettings, type Played } from './motion/play.ts';
import { BUILD_PARTS, buildMoves, buildPose, buildSpans, buildWholeView, matMul, mixColor, normalizeBuild, wholeBuild, type BuildPart, type PieceAt, type TextBuild, type UnitCounts } from './motion/build.ts';
import { normalizeBezier } from './captionStyle.ts';
import { drawLottie, normalizeLottie, type TextLottie } from './lottieLayer.ts';
import { iconBox, normalizeIcon, paintIcon, type TextIcon } from './iconItem.ts';
import { drawCompItem, normalizeComp } from './comp/item.ts';
import { heldTime } from './comp/controls.ts';
import { borrowCanvas, returnCanvas } from './comp/canvas.ts';
import { layOnSheet } from './comp/dynamics.ts';
import { onPlane } from './plane.ts';
import type { Comp } from './comp/model.ts';
import { decoFrameKey, textPartRects, withAlpha, type TextPartRect, paintBackdrop, paintDecoBack, paintLetterbox, paintParticles, paintPicture, paintSweep } from './textDeco.ts';
import { applyCase, gradientFill, normalizeShade, paintBox, paintOver, paintUnder, paintUnderline, runBox, setTextSpacing, wrapLines, type ShadeLayers, type TextShade } from './textShade.ts';

export type TextEffect = 'plain' | 'gold' | 'neon' | 'outline' | 'shadow' | 'box' | 'glow' | 'extrude' | 'gradient' | 'echo' | 'split' | 'deep' | 'fire' | 'water';
/** Effects that move by themselves (flames, running water): drawn afresh every frame. */
export const LIVE_EFFECTS = new Set<TextEffect>(['fire', 'water']);
export type TextIn =
  | AdvancedIn
  | 'none'
  | 'fade'
  | 'pop'
  | 'slide'
  | 'slideleft'
  | 'slideright'
  | 'drop'
  | 'typewriter'
  | 'punch'
  | 'slam'
  | 'blurrise'
  | 'wide'
  | 'zoomthru'
  | 'rack'
  | 'bounce'
  | 'shakein'
  | 'flash'
  | 'stamp'
  | 'swipe'
  | 'cascade'
  | 'lrise'
  | 'lzoom'
  | 'words'
  | 'longfade'
  | 'settle'
  | 'swing'
  | 'drift'
  | 'mask'
  | 'whip'
  | 'whipleft'
  | 'flip'
  | 'flipup'
  | 'turn3d'
  | 'stomp'
  | 'elastic'
  | 'scramble'
  | 'glitchin'
  | 'blurslide'
  | 'neonin'
  | 'strokein'
  | 'slicein'
  | 'shinein';
export type TextOut = AdvancedOut | 'none' | 'fade' | 'dropout' | 'riseout' | 'slideout' | 'slideoutleft' | 'zoomout' | 'blurout' | 'punchout' | 'lettersout' | 'wordsout' | 'untype';
export type TextLoop = AdvancedLoop | 'none' | 'pulse' | 'float' | 'glow' | 'breathe' | 'shake' | 'wave' | 'flicker' | 'wiggle' | 'spin3d' | 'sway3d' | 'wordmark' | 'marker' | 'glitch' | 'shine';
export type TextTitle =
  | 'none'
  | 'lowerThird'
  | 'cleanName'
  | 'nameTag'
  | 'bigTitle'
  | 'chapter'
  | 'quote'
  | 'location'
  | 'breaking'
  | 'subscribe'
  | 'likeShare'
  | 'hook'
  | 'keyword'
  | 'bigStat'
  | 'step'
  | 'tip'
  | 'price'
  | 'dateLine'
  | 'ltGradient'
  | 'ltRibbon'
  | 'ltPill'
  | 'ltGlass'
  | 'ltStripes'
  | 'ltBand'
  | 'ltSocial'
  | 'ltTwoLang'
  | 'ltCorner'
  | 'ltBanner';

export interface TextItem {
  id: string;
  text: string;
  /** A ready-made title's second line: a role, a label, a number. Unused on a plain text. */
  sub: string;
  /** 'none' for a plain text with an effect; else the ready-made title it is drawn as. */
  title: TextTitle;
  /** On the dub's clock, in seconds. */
  start: number;
  end: number;
  /** The block's centre, 0–1 across and down the picture. */
  x: number;
  y: number;
  /** Text height, in % of the picture's height. */
  size: number;
  /**
   * How big its shapes, box padding, backdrop, picture and Lottie are drawn: as
   * for a text this tall (% of the picture's height). Absent: the text's own
   * size, so they grow and shrink with it. Set when the text alone is resized.
   */
  shapeSize?: number;
  font: string;
  bold: boolean;
  color: string;
  /** The effect's second colour (the glow, the box, the shadow, the depth), or a title's own colour. */
  accent: string;
  effect: TextEffect;
  animIn: TextIn;
  animOut: TextOut;
  loop: TextLoop;
  /** How long coming in takes. */
  animSeconds: number;
  /** How long going takes. */
  outSeconds: number;
  /** The loop's speed: 1 as made, 2 twice as fast. */
  loopSpeed: number;
  /** On T2: behind the person (the speaker cut out of each frame and laid over it); else T1, in front of everything. */
  behind: boolean;
  /** How soft the person's outline is in the cut, 0 (sharp) – 1 (soft). */
  edge: number;
  /** The person's outline grown (up to 1) or shrunk (down to −1) before the cut. */
  grow: number;
  /** A MotionCaption animation (services/motion) in place of In, Out and Loop; '' for those. */
  preset?: string;
  /** That animation's speed, way out, letter gap, order and curves, set by hand (the Inspector's Motion); absent: as made. */
  tune?: Partial<MotionSettings>;
  /**
   * Own animations made of layers (services/motion/build.ts): a way in, a
   * movement while it shows, a way out. Each takes the place of animIn, loop
   * or animOut (then 'none'); a way in or out also of the MotionCaption one.
   */
  build?: TextBuild;
  /** How much its way in, way out and loop move, grow, turn and blur, set by hand (1 as made). A MotionCaption animation takes `in`. */
  amounts?: MotionAmounts;
  /** A ready-made title's own numbers (room, bars, corners, icons…) and colours, set by hand; absent: as it comes. */
  titleTune?: TitleTune;
  /** Its words' own looks, by word index across its lines (a ready-made template's name and role). Plain texts only. */
  words?: Record<string, TextWordLook>;
  /** The fine look set in the Inspector (spacing, line breaks, stroke, shadow…); what it leaves out is drawn as before. Plain texts only. */
  shade?: TextShade;
  /** Turned about its centre, in degrees (clockwise); 0 or absent for upright. */
  rotation?: number;
  /** A box of its own (plain texts only): the lines wrap at its width and, with a height, get smaller until they fit. Absent: the box is the text's own size, as before. */
  frame?: TextFrame;
  /** What hides the video's own text under this one (the Screen page's replacements); drawn still, under the captions, while the text shows. */
  cover?: TextCover;
  /** Set on a text that replaces words found in the video (the Screen page): what they said, and the script line its words came from. */
  screen?: { from: string; line?: number };
  /** One of the second subtitle track (ST2, services/secondSubtitles.ts): a lane of its own under the captions. */
  sub2?: boolean;
  /** Set on a text that copies a reference's animation (the Screen page's Copy animation): its own lane, by language. */
  copy?: TextCopy;
  /**
   * Word changes: at `at` seconds after its start its words become `text`
   * (a "NEW" that turns to "OLD" in place), with a quick flash; the look,
   * place and animation stay. In time order.
   */
  swaps?: TextSwap[];
  /** Keyframes: its place, size, turn and opacity over its time (TextKeys). */
  keys?: TextKeys;
  /** Set when its keys follow something in the picture (Track): what, for the Inspector to say. */
  tracked?: 'person' | 'face' | 'thing';
  /** Stuck to a thing in the picture (services/follow.ts), on top of its own place, size and keyframes; its clock is the text's. */
  follow?: Follow;
  /** An icon drawn in place of its letters, as one letter is (services/iconItem.ts); its text is only its name. */
  icon?: TextIcon;
  /** A Lottie animation drawn at its place, `size` × 3 % of the picture tall (services/lottieLayer.ts). */
  lottie?: TextLottie;
  /** A motion comp (After Effects-style layers, services/comp/): drawn fitted to the picture with its middle at the text's place, from the text's start. */
  comp?: Comp;
  /** The font its Indian letters (Bangla, Hindi…) are drawn in when `font` has none: a display font has only Latin letters. */
  scriptFont?: string;
  /** Turned in depth (3D), degrees: tipped forward or back (x), turned sideways (y); its keys tiltX and tiltY move it. */
  tilt?: { x: number; y: number };
  /** Made by Kinetic text from speech: on the K lanes, row `row` (blocks shown together take turns, so none overlap on a lane). */
  kinetic?: { row: number };
}

export interface TextSwap {
  at: number;
  text: string;
}

/**
 * A text's keyframes: where it is (x, y as its own x and y, 0-1), how big
 * (scale, 1 as set), turned (rotation, degrees, added to its own) and how
 * much shows (opacity 0-1), how soft (blur, in font heights) and how lit
 * (glow, 0-3), at `t` seconds after its start. Between two keys
 * it moves as `e` says (linear, in, out, inOut, hold), the same in the
 * preview and the MP4. Its animation in and out plays on top.
 */
export type TextKeyParam = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'blur' | 'glow' | 'tiltX' | 'tiltY';
export const TEXT_KEY_PARAMS: TextKeyParam[] = ['x', 'y', 'scale', 'rotation', 'opacity', 'blur', 'glow', 'tiltX', 'tiltY'];
export type TextKeyEase = 'linear' | 'in' | 'out' | 'inOut' | 'hold';
export interface TextKey {
  t: number;
  v: number;
  e?: TextKeyEase;
}
export type TextKeys = Partial<Record<TextKeyParam, TextKey[]>>;

const KEY_RANGE: Record<TextKeyParam, [number, number]> = { x: [-0.5, 1.5], y: [-0.5, 1.5], scale: [0.05, 10], rotation: [-3600, 3600], opacity: [0, 1], blur: [0, 3], glow: [0, 3], tiltX: [-80, 80], tiltY: [-80, 80] };
const textEase = (e: TextKeyEase | undefined, u: number) => {
  const p = Math.min(1, Math.max(0, u));
  return e === 'in' ? p * p : e === 'out' ? 1 - (1 - p) ** 2 : e === 'inOut' ? p * p * (3 - 2 * p) : e === 'hold' ? 0 : p;
};

/** A key list's value at `t` (seconds after the text's start): the first before it, the last after it. */
export const textKeyAt = (list: TextKey[] | undefined, t: number, fallback: number): number => {
  if (!list?.length) return fallback;
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (t >= last.t) return last.v;
  for (let n = 1; n < list.length; n++) {
    if (t < list[n].t) {
      const a = list[n - 1];
      const b = list[n];
      return a.v + (b.v - a.v) * textEase(a.e, (t - a.t) / Math.max(1e-6, b.t - a.t));
    }
  }
  return last.v;
};

/** The keys with `param` set to `v` at `t` (a key there already is changed); `v` null takes the key there away. */
export const setTextKey = (keys: TextKeys | undefined, param: TextKeyParam, t: number, v: number | null, e?: TextKeyEase): TextKeys | undefined => {
  const list = (keys?.[param] ?? []).filter((k) => Math.abs(k.t - t) > 0.02);
  const was = keys?.[param]?.find((k) => Math.abs(k.t - t) <= 0.02);
  const next = v === null ? list : [...list, { t, v, ...((e ?? was?.e) ? { e: e ?? was?.e } : {}) }];
  return normalizeTextKeys({ ...(keys ?? {}), [param]: next });
};

/** A text as it stands at timeline time `t`: its x and y where its keyframes, and the thing it is stuck to, have it then. */
export const textPlacedAt = <T extends Pick<TextItem, 'x' | 'y' | 'start' | 'keys' | 'follow'>>(item: T, t: number): T => {
  if (!item.keys?.x && !item.keys?.y && !item.follow) return item;
  const own = { x: textKeyAt(item.keys?.x, t - item.start, item.x), y: textKeyAt(item.keys?.y, t - item.start, item.y) };
  if (!item.follow) return { ...item, ...own };
  const { x, y } = followPoint(item.follow, t - item.start, own.x, own.y);
  return { ...item, x, y };
};

/** A text stuck to a thing as a plain one at `t` seconds after its start: moved, sized and turned as the thing has it then. */
const unstuck = (item: TextItem, t: number): TextItem => {
  const { follow, ...rest } = item;
  if (!follow) return item;
  const { x: _x, y: _y, rotation: _r, ...keys } = item.keys ?? {};
  const at = followPoint(follow, t, textKeyAt(item.keys?.x, t, item.x), textKeyAt(item.keys?.y, t, item.y));
  const shows = followShows(follow, t);
  return {
    ...rest,
    x: at.x,
    y: at.y,
    rotation: (item.rotation ?? 0) + textKeyAt(item.keys?.rotation, t, 0) + at.turn,
    keys: { ...keys, scale: [{ t: 0, v: textKeyAt(keys.scale, t, 1) * at.scale }], ...(shows < 1 && { opacity: [{ t: 0, v: textKeyAt(keys.opacity, t, 1) * shows }] }) },
  };
};

/** The place to give a text so that it is seen at x, y at timeline time `t`, whatever it is stuck to. */
export const textPlaceFor = (item: Pick<TextItem, 'start' | 'follow'>, t: number, x: number, y: number) => (item.follow ? unfollowPoint(item.follow, t - item.start, x, y) : { x, y });

/** `item` stuck to a thing by `follow` (or let go, without it), seen at timeline time `t` just as it was. */
export const stickText = (item: TextItem, follow: Follow | undefined, t: number): TextItem => {
  const seen = textPlacedAt(item, t);
  const was = item.follow && !isFlat(item.follow) ? followPoint(item.follow, t - item.start, 0, 0) : { scale: 1, turn: 0 };
  // Keyframes an earlier Track made were its place on the thing.
  const { x: _x, y: _y, ...rest } = item.keys ?? {};
  const keys = item.tracked ? normalizeTextKeys(rest) : item.keys;
  const place = keys?.x || keys?.y ? {} : follow ? unfollowPoint(follow, t - item.start, seen.x, seen.y) : { x: clamp01(seen.x), y: clamp01(seen.y) };
  const turn = Math.round(((item.rotation ?? 0) + was.turn) * 10) / 10;
  return {
    ...item,
    ...place,
    ...(was.scale !== 1 && { size: Math.round(Math.min(30, Math.max(2, item.size * was.scale)) * 10) / 10 }),
    rotation: turn || undefined,
    keys,
    tracked: undefined,
    follow,
  };
};

/** A text whose start is moved to `start` on its own: what it is stuck to stays where it is on the timeline. */
export const textFrom = <T extends Pick<TextItem, 'start' | 'follow'>>(item: T, start: number): T => ({ ...item, start, ...(item.follow && { follow: laterFollow(item.follow, start - item.start) }) });

/** Whether `param` has a key at `t`. */
export const hasTextKey = (keys: TextKeys | undefined, param: TextKeyParam, t: number) => Boolean(keys?.[param]?.some((k) => Math.abs(k.t - t) <= 0.02));

export const normalizeTextKeys = (raw: unknown): TextKeys | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: TextKeys = {};
  for (const param of TEXT_KEY_PARAMS) {
    const list = (raw as Record<string, unknown>)[param];
    if (!Array.isArray(list)) continue;
    const [lo, hi] = KEY_RANGE[param];
    const keys = list
      .filter((k): k is TextKey => Boolean(k) && Number.isFinite((k as TextKey).t) && Number.isFinite((k as TextKey).v))
      .map((k) => ({ t: Math.round(Math.max(0, k.t) * 1000) / 1000, v: Math.min(hi, Math.max(lo, k.v)), ...(k.e && ['in', 'out', 'inOut', 'hold'].includes(k.e) ? { e: k.e } : {}) }))
      .sort((a, b) => a.t - b.t)
      .filter((k, n, all) => n === 0 || k.t - all[n - 1].t > 0.005)
      .slice(0, 2000);
    if (keys.length) out[param] = keys;
  }
  return Object.keys(out).length ? out : undefined;
};

/** How long a word change's flash takes, in seconds. */
export const SWAP_SECONDS = 0.18;

/** The words a text shows `ms` after its start, and how far into its latest change it is (1 when none or done). */
export const textAt = (item: Pick<TextItem, 'text' | 'swaps'>, ms: number): { text: string; index: number; share: number } => {
  let text = item.text;
  let index = -1;
  let share = 1;
  for (const [n, s] of (item.swaps ?? []).entries()) {
    if (ms / 1000 < s.at) break;
    text = s.text;
    index = n;
    share = Math.min(1, (ms / 1000 - s.at) / SWAP_SECONDS);
  }
  return { text, index, share };
};

const normalizeSwaps = (raw: unknown, length: number): TextSwap[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out = raw
    .filter((s): s is TextSwap => Boolean(s) && typeof s === 'object' && typeof (s as TextSwap).text === 'string' && typeof (s as TextSwap).at === 'number' && Number.isFinite((s as TextSwap).at))
    .map((s) => ({ at: Math.round(Math.min(Math.max(0.05, s.at), Math.max(0.05, length - 0.05)) * 1000) / 1000, text: s.text.slice(0, 500) }))
    .sort((a, b) => a.at - b.at)
    .slice(0, 20);
  return out.length ? out : undefined;
};

/** Where a copied text came from and what it copied: its lane is its language. */
export interface TextCopy {
  /** The lane it sits on: the language its words are in. */
  lane: string;
  /** The reference's words. */
  from: string;
  /** The reference find (the Screen page's), and the reference video's name when it is not this video. */
  find?: string;
  ref?: string;
  /** The animation it copies, and how alike it was. */
  match?: string;
  score?: number;
  /** Its words came from Automatic (translated on the user's ask), not typed. */
  auto?: boolean;
  /** The whole graphic it copies (services/graphicCopy.ts), carried as its motion comp; and, when each layer has a track of its own, which part. */
  graphic?: string;
  part?: string;
  partName?: string;
  /** Changed in Motion since: Copy animation leaves it as it is until told to update it. */
  own?: boolean;
}

/** A saved copy marker made safe, or undefined. */
export const normalizeCopy = (raw: unknown): TextCopy | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.lane !== 'string' || !r.lane.trim() || typeof r.from !== 'string') return undefined;
  return {
    lane: r.lane.trim().slice(0, 40),
    from: r.from,
    ...(typeof r.find === 'string' ? { find: r.find } : {}),
    ...(typeof r.ref === 'string' ? { ref: r.ref } : {}),
    ...(typeof r.match === 'string' ? { match: r.match } : {}),
    ...(typeof r.score === 'number' && Number.isFinite(r.score) ? { score: Math.min(100, Math.max(0, Math.round(r.score))) } : {}),
    ...(r.auto === true ? { auto: true } : {}),
    ...(typeof r.graphic === 'string' ? { graphic: r.graphic } : {}),
    ...(typeof r.part === 'string' ? { part: r.part } : {}),
    ...(typeof r.partName === 'string' ? { partName: r.partName.slice(0, 60) } : {}),
    ...(r.own === true ? { own: true } : {}),
  };
};

/**
 * One word's own look in a text: its colour, size against the rest, a box
 * behind it, and a lift (em; up is +); its own font, slant, weight and width
 * (a condensed headline word); its own effect and glow; and, for a text whose
 * words come one at a time (kinetic type), when it comes in (`at`, seconds
 * after the text's start), how (`in`, any In motion) and its own keyframes
 * from then on. A word with no `at` shows with the text, as before.
 */
export interface TextWordLook {
  color?: string;
  scale?: number;
  box?: string;
  raise?: number;
  /** Its own font family (the text's font for the rest). */
  font?: string;
  italic?: boolean;
  /** 100–900. */
  weight?: number;
  /** Its width against as drawn: under 1 narrower (a condensed face), over 1 wider. */
  wide?: number;
  /** Its own effect and the effect's second colour. */
  effect?: TextEffect;
  accent?: string;
  /** A glow of this colour round it, always on; `glowSize` how wide (× its height, 0.6 when unset). */
  glow?: string;
  glowSize?: number;
  /** Still softness (font heights) and opacity (0–1) of its own. */
  blur?: number;
  opacity?: number;
  /** Seconds after the text's start when it comes in; absent: with the text. */
  at?: number;
  /** How it comes in (any In motion; letter by letter ones move its own letters). */
  in?: TextIn;
  /** How long coming in takes (0.25 s when unset). */
  inSeconds?: number;
  /** Its own keyframes, timed from `at` (or the text's start). */
  keys?: WordKeys;
}

/**
 * A word's own keyframes: shifted (dx, dy in its own font heights), grown
 * (scale, 1 as set), turned (rotation, degrees), opacity (0–1), softened
 * (blur, font heights) and lit (glow, 0–3), on top of its coming in.
 */
export type WordKeyParam = 'dx' | 'dy' | 'scale' | 'rotation' | 'opacity' | 'blur' | 'glow';
export const WORD_KEY_PARAMS: WordKeyParam[] = ['dx', 'dy', 'scale', 'rotation', 'opacity', 'blur', 'glow'];
export type WordKeys = Partial<Record<WordKeyParam, TextKey[]>>;
const WORD_KEY_RANGE: Record<WordKeyParam, [number, number]> = { dx: [-40, 40], dy: [-40, 40], scale: [0, 20], rotation: [-3600, 3600], opacity: [0, 1], blur: [0, 3], glow: [0, 3] };

const keyList = (raw: unknown, lo: number, hi: number): TextKey[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const keys = raw
    .filter((k): k is TextKey => Boolean(k) && Number.isFinite((k as TextKey).t) && Number.isFinite((k as TextKey).v))
    .map((k) => ({ t: Math.round(Math.max(0, k.t) * 1000) / 1000, v: Math.min(hi, Math.max(lo, k.v)), ...(k.e && ['in', 'out', 'inOut', 'hold'].includes(k.e) ? { e: k.e } : {}) }))
    .sort((a, b) => a.t - b.t)
    .filter((k, n, all) => n === 0 || k.t - all[n - 1].t > 0.005)
    .slice(0, 2000);
  return keys.length ? keys : undefined;
};

const normalizeWordKeys = (raw: unknown): WordKeys | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: WordKeys = {};
  for (const p of WORD_KEY_PARAMS) {
    const list = keyList((raw as Record<string, unknown>)[p], ...WORD_KEY_RANGE[p]);
    if (list) out[p] = list;
  }
  return Object.keys(out).length ? out : undefined;
};

const normalizeWordLooks = (raw: unknown): Record<string, TextWordLook> | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, TextWordLook> = {};
  const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || !v || typeof v !== 'object') continue;
    const w = v as Record<string, unknown>;
    const look: TextWordLook = {};
    if (typeof w.color === 'string' && HEX.test(w.color)) look.color = w.color.toLowerCase();
    if (fin(w.scale) && w.scale !== 1) look.scale = Math.min(3, Math.max(0.3, w.scale));
    if (typeof w.box === 'string' && HEX.test(w.box)) look.box = w.box.toLowerCase();
    if (fin(w.raise) && w.raise !== 0) look.raise = Math.min(3, Math.max(-3, w.raise));
    if (typeof w.font === 'string' && w.font.trim() && w.font.length <= 120) look.font = w.font.trim();
    if (typeof w.italic === 'boolean') look.italic = w.italic;
    if (fin(w.weight)) look.weight = Math.round(Math.min(900, Math.max(100, w.weight)) / 100) * 100;
    if (fin(w.wide) && w.wide !== 1) look.wide = Math.min(2, Math.max(0.4, w.wide));
    if (TEXT_EFFECTS.some((e) => e.id === w.effect)) look.effect = w.effect as TextEffect;
    if (typeof w.accent === 'string' && HEX.test(w.accent)) look.accent = w.accent.toLowerCase();
    if (typeof w.glow === 'string' && HEX.test(w.glow)) look.glow = w.glow.toLowerCase();
    if (fin(w.glowSize)) look.glowSize = Math.min(3, Math.max(0.05, w.glowSize));
    if (fin(w.blur) && w.blur > 0) look.blur = Math.min(3, w.blur);
    if (fin(w.opacity) && w.opacity < 1) look.opacity = Math.max(0, w.opacity);
    if (fin(w.at) && w.at >= 0) look.at = Math.round(Math.min(1e4, w.at) * 1000) / 1000;
    if (TEXT_INS.some((m) => m.id === w.in)) look.in = w.in as TextIn;
    if (fin(w.inSeconds)) look.inSeconds = Math.min(3, Math.max(0.02, w.inSeconds));
    const keys = normalizeWordKeys(w.keys);
    if (keys) look.keys = keys;
    if (Object.keys(look).length) out[k] = look;
  }
  return Object.keys(out).length ? out : undefined;
};

/** Whether a text's words come in one at a time or move on their own, or it burns or ripples (drawn afresh every frame while it shows). */
export const textKinetic = (item: Pick<TextItem, 'words'> & { effect?: TextEffect }) =>
  Boolean(item.effect && LIVE_EFFECTS.has(item.effect)) ||
  Boolean(item.words && Object.values(item.words).some((w) => w.at !== undefined || w.keys || (w.effect && LIVE_EFFECTS.has(w.effect)) || (w.in && w.in !== 'none')));

/** The moment being drawn, ms after the text's start: what fire and water move by (set by drawFlat). */
let paintMs = 0;

/**
 * Fire: the letters lit from below (white-yellow to orange to red at their
 * tops), a flickering orange glow, and soft flame tongues rising off them;
 * water: deep blue to light, a bright band running across and ripples of
 * light. Both drawn on a small layer of their own so the light stays on the
 * letters. `t` is seconds.
 */
const paintElement = (ctx: CanvasRenderingContext2D, item: TextItem, text: string, x: number, y: number, fontPx: number) => {
  const t = paintMs / 1000;
  const align = ctx.textAlign;
  const w = ctx.measureText(text).width;
  const left = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w : x;
  const pad = Math.ceil(fontPx * 0.9);
  const lw = Math.max(1, Math.ceil(w + pad * 2));
  const lh = Math.max(1, Math.ceil(fontPx * 2.6));
  const layer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(lw, lh) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: lw, height: lh }) : null;
  const l = layer?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  const fire = item.effect === 'fire';
  if (!layer || !l) {
    ctx.fillStyle = fire ? '#ff9a1a' : '#4fc3f7';
    ctx.fillText(text, x, y);
    return;
  }
  l.font = ctx.font;
  l.textBaseline = 'middle';
  l.textAlign = 'left';
  const bx = pad;
  const by = lh * 0.62;
  const top = by - fontPx * 0.55;
  const bottom = by + fontPx * 0.45;
  if (fire) {
    // Flame tongues behind the letters: soft, rising, each with its own flicker.
    l.globalCompositeOperation = 'lighter';
    const tongues = Math.max(3, Math.round(w / (fontPx * 0.35)));
    for (let k = 0; k < tongues; k++) {
      const fx = bx + ((k + 0.5) / tongues) * w;
      const phase = k * 1.7;
      const rise = (t * 1.6 + k * 0.37) % 1;
      const hgt = fontPx * (0.55 + 0.35 * Math.abs(Math.sin(t * 7 + phase)));
      const cy = top - hgt * rise * 0.6;
      const g = l.createRadialGradient(fx, cy, 0, fx, cy, hgt * 0.6);
      g.addColorStop(0, `rgba(255,170,40,${0.55 * (1 - rise)})`);
      g.addColorStop(1, 'rgba(255,60,0,0)');
      l.fillStyle = g;
      l.beginPath();
      l.ellipse(fx, cy, hgt * 0.28, hgt * 0.6, Math.sin(t * 3 + phase) * 0.2, 0, Math.PI * 2);
      l.fill();
    }
    l.globalCompositeOperation = 'source-over';
    const flick = 0.75 + 0.25 * Math.sin(t * 11) * Math.sin(t * 7.3);
    l.shadowColor = item.accent;
    for (const blur of [0.7, 0.35]) {
      l.shadowBlur = fontPx * blur * flick;
      l.fillStyle = item.accent;
      l.fillText(text, bx, by);
    }
    l.shadowColor = 'transparent';
    const g = l.createLinearGradient(0, bottom, 0, top - fontPx * 0.05 * Math.sin(t * 9));
    g.addColorStop(0, item.color);
    g.addColorStop(0.45, '#ffb020');
    g.addColorStop(1, '#e8240c');
    l.fillStyle = g;
    l.fillText(text, bx, by);
  } else {
    l.shadowColor = 'rgba(0,30,60,0.6)';
    l.shadowBlur = fontPx * 0.15;
    const g = l.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, item.color);
    g.addColorStop(1, item.accent);
    l.fillStyle = g;
    l.fillText(text, bx, by);
    l.shadowColor = 'transparent';
    // Light on the water, only on the letters: a band running across and thin ripples.
    l.globalCompositeOperation = 'source-atop';
    const band = bx - fontPx + ((t * 0.6) % 1) * (w + fontPx * 2);
    const bg = l.createLinearGradient(band - fontPx * 0.6, 0, band + fontPx * 0.6, 0);
    bg.addColorStop(0, 'rgba(255,255,255,0)');
    bg.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    bg.addColorStop(1, 'rgba(255,255,255,0)');
    l.fillStyle = bg;
    l.fillRect(0, 0, lw, lh);
    l.strokeStyle = 'rgba(255,255,255,0.35)';
    l.lineWidth = Math.max(1, fontPx * 0.03);
    for (let r = 0; r < 3; r++) {
      l.beginPath();
      const ry = top + ((r + 1) / 4) * (bottom - top);
      for (let px = 0; px <= lw; px += 4) {
        const yy = ry + Math.sin(px / (fontPx * 0.35) + t * 4 + r) * fontPx * 0.04;
        if (px === 0) l.moveTo(px, yy);
        else l.lineTo(px, yy);
      }
      l.stroke();
    }
    l.globalCompositeOperation = 'source-over';
  }
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.drawImage(layer as CanvasImageSource, left - bx, y - by);
  ctx.restore();
};

/** How the video's own text is hidden: a band of the colour behind it, or the picture from just before it showed (a clean plate). */
export interface TextCover {
  kind: 'band' | 'plate';
  /** The hidden spot, in shares of the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The band's colour (also under a plate still loading). */
  color: string;
  /** The clean plate: a JPEG of that spot, as a data URL. */
  plate?: string;
}

/** A saved cover made safe; undefined when there is none. */
export const normalizeCover = (raw: unknown): TextCover | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : NaN);
  const [x, y, w, h] = [n(r.x), n(r.y), n(r.w), n(r.h)];
  if ([x, y, w, h].some(Number.isNaN) || w <= 0 || h <= 0) return undefined;
  const plate = typeof r.plate === 'string' && r.plate.startsWith('data:image/') ? r.plate : undefined;
  return {
    kind: r.kind === 'plate' && plate ? 'plate' : 'band',
    x,
    y,
    w,
    h,
    color: typeof r.color === 'string' && HEX.test(r.color) ? r.color : '#000000',
    ...(plate ? { plate } : {}),
  };
};

/** Clean plates as pictures, by their data URL: drawing must not wait for one. */
const plates = new Map<string, HTMLImageElement>();
/** Sent on the window when a clean plate has loaded, so a paused preview draws it. */
export const PLATE_LOADED = 'dhvani:plate-loaded';
const plateOf = (src: string): HTMLImageElement | null => {
  if (typeof Image === 'undefined') return null;
  let img = plates.get(src);
  if (!img) {
    img = new Image();
    img.onload = () => window.dispatchEvent(new Event(PLATE_LOADED));
    img.src = src;
    plates.set(src, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
};
/** Whether every clean plate these texts draw can be drawn now (the preview draws again once they can). */
export const coversReady = (items: Pick<TextItem, 'cover'>[]) => items.every((t) => t.cover?.kind !== 'plate' || !t.cover.plate || plateOf(t.cover.plate) !== null);
/** Waits until the clean plates these texts draw are loaded (before an MP4 is drawn). */
export const loadCovers = (items: Pick<TextItem, 'cover'>[]) =>
  Promise.all(
    items.map((t) => {
      const src = t.cover?.kind === 'plate' ? t.cover.plate : undefined;
      if (!src || plateOf(src)) return Promise.resolve();
      const img = plates.get(src)!;
      return img.decode().catch(() => undefined);
    })
  ).then(() => undefined);

/** Hides the video's own text under `item`: its band, or its clean plate (the band while the plate loads). Drawn still, whatever the text's motion. */
export const drawTextCover = (ctx: CanvasRenderingContext2D, item: Pick<TextItem, 'cover'>, width: number, height: number) => {
  const c = item.cover;
  if (!c) return;
  const box = { x: c.x * width, y: c.y * height, w: c.w * width, h: c.h * height };
  const img = c.kind === 'plate' && c.plate ? plateOf(c.plate) : null;
  ctx.save();
  if (img) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, box.x, box.y, box.w, box.h);
  } else {
    ctx.fillStyle = c.color;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  ctx.restore();
};

/** A text's own box, as Resolve's Text+ layout or a paragraph text in After Effects. */
export interface TextFrame {
  /** Width, as a share of the picture's width. */
  w: number;
  /** Height, as a share of the picture's height; absent, the box is as tall as its lines. */
  h?: number;
  /** Where the lines sit up and down in a box taller than them. */
  valign?: 'top' | 'middle' | 'bottom';
  /** Room inside the box's edges, in letter heights (em). */
  pad?: number;
}

/** A saved box made safe; undefined when there is none. */
export const normalizeFrame = (raw: unknown): TextFrame | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.w !== 'number' || !Number.isFinite(r.w)) return undefined;
  const f: TextFrame = { w: Math.min(2, Math.max(0.02, r.w)) };
  if (typeof r.h === 'number' && Number.isFinite(r.h)) f.h = Math.min(2, Math.max(0.02, r.h));
  if (r.valign === 'top' || r.valign === 'bottom' || r.valign === 'middle') f.valign = r.valign;
  if (typeof r.pad === 'number' && Number.isFinite(r.pad) && r.pad > 0) f.pad = Math.min(3, r.pad);
  return f;
};

/** What a text is doing at a moment: how far in (0 → 1), how far gone (0 → 1), where in its loop (0 → 1), and how long it has shown (ms, for a MotionCaption animation). */
export interface TextMotion {
  inShare: number;
  outShare: number;
  loopPhase?: number;
  ms?: number;
  /** Where it is with the thing it is stuck to, ms after its start, when that is not `ms`: shown still, or a video a frame off the clock. */
  at?: number;
}

export const TEXT_EFFECTS: { id: TextEffect; label: string; color: string; accent: string }[] = [
  { id: 'plain', label: 'Plain', color: '#ffffff', accent: '#000000' },
  { id: 'gold', label: 'Gold', color: '#ffffff', accent: '#3c1e00' },
  { id: 'neon', label: 'Neon', color: '#ffffff', accent: '#ec4899' },
  { id: 'outline', label: 'Outline', color: '#ffffff', accent: '#ffffff' },
  { id: 'shadow', label: 'Shadow', color: '#ffffff', accent: '#7c3aed' },
  { id: 'box', label: 'Box', color: '#111111', accent: '#fde047' },
  { id: 'glow', label: 'Glow', color: '#ffffff', accent: '#ffffff' },
  { id: 'extrude', label: '3D', color: '#fef3c7', accent: '#92400e' },
  { id: 'gradient', label: 'Gradient', color: '#fde047', accent: '#f97316' },
  { id: 'echo', label: 'Echo', color: '#ffffff', accent: '#f472b6' },
  { id: 'split', label: 'Split', color: '#ffffff', accent: '#facc15' },
  { id: 'deep', label: 'Deep 3D', color: '#ffffff', accent: '#7c3aed' },
  { id: 'fire', label: 'Fire', color: '#fff3b0', accent: '#ff5a00' },
  { id: 'water', label: 'Water', color: '#bff4ff', accent: '#0b5fa5' },
];

/** One motion on offer: its family (how the lists group it) and whether it moves letters or words one by one. */
export interface TextMotionDef<T extends string> {
  id: T;
  label: string;
  family: string;
  by?: 'letters' | 'words';
}

export const TEXT_INS: TextMotionDef<TextIn>[] = [
  { id: 'none', label: 'None', family: 'Basic' },
  { id: 'fade', label: 'Fade', family: 'Basic' },
  { id: 'pop', label: 'Pop', family: 'Basic' },
  { id: 'slide', label: 'Rise', family: 'Basic' },
  { id: 'slideleft', label: 'Slide in', family: 'Basic' },
  { id: 'slideright', label: 'Slide from right', family: 'Basic' },
  { id: 'drop', label: 'Drop in', family: 'Basic' },
  { id: 'punch', label: 'Punch in', family: 'Cinematic' },
  { id: 'slam', label: 'Trailer slam', family: 'Cinematic' },
  { id: 'blurrise', label: 'Blur rise', family: 'Cinematic' },
  { id: 'wide', label: 'Wide reveal', family: 'Cinematic' },
  { id: 'zoomthru', label: 'Zoom through', family: 'Cinematic' },
  { id: 'rack', label: 'Rack focus', family: 'Cinematic' },
  { id: 'bounce', label: 'Bounce', family: 'Social' },
  { id: 'shakein', label: 'Shake in', family: 'Social' },
  { id: 'flash', label: 'Flash', family: 'Social' },
  { id: 'stamp', label: 'Stamp', family: 'Social' },
  { id: 'swipe', label: 'Swipe', family: 'Social' },
  { id: 'whip', label: 'Whip in', family: 'Social' },
  { id: 'whipleft', label: 'Whip from left', family: 'Social' },
  { id: 'flip', label: '3D flip', family: '3D' },
  { id: 'flipup', label: '3D flip up', family: '3D' },
  { id: 'turn3d', label: '3D turn in', family: '3D' },
  { id: 'typewriter', label: 'Typewriter', family: 'Letters', by: 'letters' },
  { id: 'cascade', label: 'Letter cascade', family: 'Letters', by: 'letters' },
  { id: 'lrise', label: 'Letter rise', family: 'Letters', by: 'letters' },
  { id: 'lzoom', label: 'Letter zoom', family: 'Letters', by: 'letters' },
  { id: 'words', label: 'Word by word', family: 'Letters', by: 'words' },
  { id: 'longfade', label: 'Long fade', family: 'Elegant' },
  { id: 'settle', label: 'Settle', family: 'Elegant', by: 'words' },
  { id: 'swing', label: 'Soft swing', family: 'Elegant' },
  { id: 'drift', label: 'Title drift', family: 'Elegant' },
  { id: 'mask', label: 'Mask rise', family: 'Elegant' },
  { id: 'stomp', label: 'Stomp', family: 'Trending', by: 'words' },
  { id: 'elastic', label: 'Elastic bounce', family: 'Trending', by: 'letters' },
  { id: 'scramble', label: 'Scramble', family: 'Trending', by: 'letters' },
  { id: 'glitchin', label: 'Glitch', family: 'Trending' },
  { id: 'blurslide', label: 'Motion-blur slide', family: 'Trending' },
  { id: 'neonin', label: 'Neon flicker', family: 'Trending' },
  { id: 'strokein', label: 'Stroke write-on', family: 'Trending' },
  { id: 'slicein', label: 'Slice reveal', family: 'Trending' },
  { id: 'shinein', label: 'Shine', family: 'Trending' },
  ...advancedIns,
];

export const TEXT_OUTS: TextMotionDef<TextOut>[] = [
  { id: 'none', label: 'At once', family: 'Basic' },
  { id: 'fade', label: 'Fade', family: 'Basic' },
  { id: 'dropout', label: 'Drop away', family: 'Basic' },
  { id: 'riseout', label: 'Rise away', family: 'Basic' },
  { id: 'slideout', label: 'Slide out', family: 'Basic' },
  { id: 'slideoutleft', label: 'Slide out left', family: 'Basic' },
  { id: 'zoomout', label: 'Zoom out', family: 'Basic' },
  { id: 'blurout', label: 'Blur out', family: 'Cinematic' },
  { id: 'punchout', label: 'Punch out', family: 'Cinematic' },
  { id: 'lettersout', label: 'Letters away', family: 'Letters', by: 'letters' },
  { id: 'wordsout', label: 'Word by word', family: 'Letters', by: 'words' },
  { id: 'untype', label: 'Typewriter back', family: 'Letters', by: 'letters' },
  ...advancedOuts,
];

export const TEXT_LOOPS: TextMotionDef<TextLoop>[] = [
  { id: 'none', label: 'None', family: 'Gentle' },
  { id: 'pulse', label: 'Pulse', family: 'Gentle' },
  { id: 'float', label: 'Float', family: 'Gentle' },
  { id: 'glow', label: 'Glow', family: 'Gentle' },
  { id: 'breathe', label: 'Breathe', family: 'Gentle' },
  { id: 'shake', label: 'Shake', family: 'Lively' },
  { id: 'wave', label: 'Wave', family: 'Lively', by: 'letters' },
  { id: 'flicker', label: 'Flicker', family: 'Lively' },
  { id: 'wiggle', label: 'Wiggle', family: 'Lively' },
  { id: 'spin3d', label: '3D spin', family: '3D' },
  { id: 'sway3d', label: '3D sway', family: '3D' },
  { id: 'wordmark', label: 'Word highlight', family: 'Trending', by: 'words' },
  { id: 'marker', label: 'Highlighter', family: 'Trending', by: 'words' },
  { id: 'glitch', label: 'Glitch', family: 'Trending' },
  { id: 'shine', label: 'Shine', family: 'Trending' },
  ...advancedLoops,
];

/** One turn of each loop, in seconds at speed 1. */
export const LOOP_PERIOD: Record<TextLoop, number> = { ...advancedPeriods, none: 1, pulse: 1.3, float: 2, glow: 1.6, breathe: 2.6, shake: 0.5, wave: 1.2, flicker: 1.8, wiggle: 0.9, spin3d: 2.4, sway3d: 3, wordmark: 1, marker: 1, glitch: 2.2, shine: 2.6 };

export type TitleGroup = 'Titles' | 'Names' | 'Lower thirds' | 'Social' | 'Info' | 'Quotes' | 'News';

/** A ready-made title and what a new one starts with. */
export interface TextTitleDef {
  id: Exclude<TextTitle, 'none'>;
  label: string;
  group: TitleGroup;
  text: string;
  sub: string;
  /** What the second line is, for its box; '' when the title has none. */
  subLabel: string;
  color: string;
  accent: string;
  size: number;
  x: number;
  y: number;
  animIn: TextIn;
  animOut: TextOut;
  loop?: TextLoop;
}

export const TITLE_GROUPS: TitleGroup[] = ['Titles', 'Names', 'Lower thirds', 'Social', 'Info', 'Quotes', 'News'];

export const TEXT_TITLES: TextTitleDef[] = [
  { id: 'bigTitle', label: 'Big title', group: 'Titles', text: 'A New Start', sub: '', subLabel: '', color: '#ffffff', accent: '#facc15', size: 11, x: 0.5, y: 0.42, animIn: 'punch', animOut: 'fade' },
  { id: 'chapter', label: 'Chapter', group: 'Titles', text: 'The First Step', sub: 'CHAPTER 2', subLabel: 'Above it', color: '#ffffff', accent: '#a5b4fc', size: 8, x: 0.32, y: 0.4, animIn: 'drift', animOut: 'fade' },
  { id: 'lowerThird', label: 'Lower third', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#f97316', size: 5.5, x: 0.26, y: 0.82, animIn: 'swipe', animOut: 'fade' },
  { id: 'ltGradient', label: 'Gradient bar', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#7c3aed', size: 5.5, x: 0.26, y: 0.82, animIn: 'swipe', animOut: 'fade' },
  { id: 'ltRibbon', label: 'Two-tone ribbon', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#0ea5e9', size: 5.5, x: 0.26, y: 0.82, animIn: 'slideleft', animOut: 'fade' },
  { id: 'ltPill', label: 'Colour pill', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#f43f5e', size: 5, x: 0.26, y: 0.83, animIn: 'pop', animOut: 'fade' },
  { id: 'ltGlass', label: 'Glass card', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#22d3ee', size: 5.5, x: 0.25, y: 0.81, animIn: 'blurrise', animOut: 'fade' },
  { id: 'ltStripes', label: 'Colour stripes', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#facc15', size: 6, x: 0.24, y: 0.81, animIn: 'drift', animOut: 'fade' },
  { id: 'ltBand', label: 'News band', group: 'Lower thirds', text: 'Your Name', sub: 'WHAT YOU DO', subLabel: 'Second line', color: '#ffffff', accent: '#2563eb', size: 5.5, x: 0.27, y: 0.82, animIn: 'swipe', animOut: 'fade' },
  { id: 'ltSocial', label: 'Social handle', group: 'Lower thirds', text: '@yourname', sub: 'Follow for more', subLabel: 'Second line', color: '#111111', accent: '#d946ef', size: 4.8, x: 0.24, y: 0.84, animIn: 'bounce', animOut: 'fade' },
  { id: 'ltTwoLang', label: 'Two languages', group: 'Lower thirds', text: 'Your Name', sub: 'आपका नाम', subLabel: 'Second language', color: '#ffffff', accent: '#f97316', size: 5, x: 0.3, y: 0.84, animIn: 'swipe', animOut: 'fade' },
  { id: 'ltCorner', label: 'Corner badge', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#0f172a', accent: '#10b981', size: 5.5, x: 0.25, y: 0.81, animIn: 'pop', animOut: 'fade' },
  { id: 'ltBanner', label: 'Ribbon banner', group: 'Lower thirds', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#ef4444', size: 5.5, x: 0.3, y: 0.8, animIn: 'wide', animOut: 'fade' },
  { id: 'cleanName', label: 'Clean name', group: 'Names', text: 'Your Name', sub: 'What you do', subLabel: 'Second line', color: '#ffffff', accent: '#38bdf8', size: 5.5, x: 0.24, y: 0.8, animIn: 'blurrise', animOut: 'fade' },
  { id: 'nameTag', label: 'Name tag', group: 'Names', text: 'Your Name', sub: '', subLabel: '', color: '#111111', accent: '#ffffff', size: 4.5, x: 0.2, y: 0.85, animIn: 'pop', animOut: 'fade' },
  { id: 'quote', label: 'Quote', group: 'Quotes', text: 'Hard work is never wasted', sub: 'Your Name', subLabel: 'Who said it', color: '#ffffff', accent: '#f472b6', size: 6, x: 0.5, y: 0.42, animIn: 'longfade', animOut: 'fade' },
  { id: 'location', label: 'Location', group: 'Info', text: 'Jaipur, Rajasthan', sub: '', subLabel: '', color: '#ffffff', accent: '#f87171', size: 4.5, x: 0.2, y: 0.12, animIn: 'slideleft', animOut: 'fade' },
  { id: 'breaking', label: 'Breaking', group: 'News', text: 'Today’s big story', sub: 'BREAKING', subLabel: 'Label', color: '#111111', accent: '#dc2626', size: 5, x: 0.5, y: 0.87, animIn: 'swipe', animOut: 'fade' },
  { id: 'subscribe', label: 'Subscribe', group: 'Social', text: 'SUBSCRIBE', sub: '', subLabel: '', color: '#ffffff', accent: '#ef4444', size: 5, x: 0.8, y: 0.84, animIn: 'pop', animOut: 'zoomout', loop: 'pulse' },
  { id: 'likeShare', label: 'Like & share', group: 'Social', text: 'Like & share', sub: '', subLabel: '', color: '#ffffff', accent: '#2563eb', size: 4.5, x: 0.8, y: 0.84, animIn: 'bounce', animOut: 'fade' },
  { id: 'hook', label: 'Hook', group: 'Social', text: 'Don’t make this mistake!', sub: '', subLabel: '', color: '#111111', accent: '#facc15', size: 7, x: 0.5, y: 0.2, animIn: 'slam', animOut: 'fade' },
  { id: 'keyword', label: 'Keyword', group: 'Info', text: 'The key is', sub: 'patience', subLabel: 'The word in colour', color: '#ffffff', accent: '#4ade80', size: 7, x: 0.5, y: 0.78, animIn: 'pop', animOut: 'fade' },
  { id: 'bigStat', label: 'Big stat', group: 'Info', text: '87%', sub: 'of people don’t know this', subLabel: 'Under it', color: '#cbd5e1', accent: '#38bdf8', size: 6, x: 0.26, y: 0.36, animIn: 'zoomthru', animOut: 'fade' },
  { id: 'step', label: 'Step', group: 'Info', text: 'Start the right way', sub: '1', subLabel: 'Number', color: '#ffffff', accent: '#8b5cf6', size: 6, x: 0.3, y: 0.4, animIn: 'slideleft', animOut: 'fade' },
  { id: 'tip', label: 'Tip', group: 'Info', text: 'A small tip', sub: '', subLabel: '', color: '#78350f', accent: '#fef3c7', size: 4.5, x: 0.22, y: 0.84, animIn: 'slide', animOut: 'fade' },
  { id: 'price', label: 'Price', group: 'Info', text: '₹499', sub: 'Today only', subLabel: 'Under it', color: '#ffffff', accent: '#16a34a', size: 8, x: 0.8, y: 0.25, animIn: 'stamp', animOut: 'fade' },
  { id: 'dateLine', label: 'Date line', group: 'Info', text: '12 MARCH 2026', sub: '', subLabel: '', color: '#e5e7eb', accent: '#22d3ee', size: 4, x: 0.18, y: 0.1, animIn: 'fade', animOut: 'fade' },
];

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const makeId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A new text at `at`, three seconds long (shorter near the end), a title near the top. */
export const newTextItem = (at: number, total: number, id = makeId()): TextItem => {
  const start = Math.max(0, Math.min(at, Math.max(0, total - 0.5)));
  return {
    id,
    text: 'Your title',
    sub: '',
    title: 'none',
    start,
    end: Math.min(total > start ? total : start + 3, start + 3),
    x: 0.5,
    y: 0.2,
    size: 8,
    font: 'Nirmala UI',
    bold: true,
    color: '#ffffff',
    accent: '#3c1e00',
    effect: 'gold',
    animIn: 'pop',
    animOut: 'fade',
    loop: 'none',
    animSeconds: 0.4,
    outSeconds: 0.4,
    loopSpeed: 1,
    behind: false,
    edge: 0.3,
    grow: 0,
  };
};

/** Heights a new text may take, from the top: the first one no text shown with it is near. */
const NEW_TEXT_ROWS = [0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.08];

/**
 * Where a new text shown from `start` to `end` goes, so it doesn't sit on a
 * text already shown then (which hid it: every new text came at the same
 * place). The first free row from the top; all taken, the top one.
 */
export const freeTextRow = (texts: Pick<TextItem, 'start' | 'end' | 'y' | 'behind'>[], start: number, end: number): number => {
  const shownWith = texts.filter((t) => !t.behind && t.start < end && start < t.end);
  return NEW_TEXT_ROWS.find((y) => shownWith.every((t) => Math.abs(t.y - y) >= 0.1)) ?? NEW_TEXT_ROWS[0];
};

/** A new icon at `at`: in the middle, or below what already shows there; it pops in and fades away. */
export const newIconItem = (icon: TextIcon, at: number, total: number, texts: TextItem[] = [], id = makeId()): TextItem => {
  const fresh = newTextItem(at, total, id);
  const busy = texts.some((t) => !t.behind && t.start < fresh.end && fresh.start < t.end && Math.abs(t.y - 0.5) < 0.2);
  return { ...fresh, icon, text: icon.name, size: 12, x: 0.5, y: busy ? freeTextRow(texts, fresh.start, fresh.end) : 0.5, effect: 'plain', color: '#ffffff', accent: '#7c3aed', animIn: 'pop', animOut: 'fade', loop: 'none' };
};

/** A ready-made title at `at`, four seconds long, as the title starts. */
export const newTitleItem = (def: TextTitleDef, at: number, total: number, id = makeId()): TextItem => {
  const base = newTextItem(at, total, id);
  return {
    ...base,
    end: Math.min(total > base.start ? total : base.start + 4, base.start + 4),
    text: def.text,
    sub: def.sub,
    title: def.id,
    x: def.x,
    y: def.y,
    size: def.size,
    color: def.color,
    accent: def.accent,
    effect: 'plain',
    animIn: def.animIn,
    animOut: def.animOut,
    loop: def.loop ?? 'none',
    animSeconds: 0.6,
    outSeconds: 0.4,
  };
};

/** A ready text for T2, behind the person: big and bold, with an effect that reads round a head. */
export interface BehindPresetDef {
  id: string;
  label: string;
  text: string;
  effect: TextEffect;
  color: string;
  accent: string;
  size: number;
  y: number;
  animIn: TextIn;
  animOut: TextOut;
  loop?: TextLoop;
  animSeconds?: number;
}

export const BEHIND_PRESETS: BehindPresetDef[] = [
  // Still: no motion in or out, the word simply stands behind the person.
  { id: 'still', label: 'Still word', text: 'CALM', effect: 'plain', color: '#ffffff', accent: '#000000', size: 24, y: 0.34, animIn: 'none', animOut: 'none' },
  { id: 'stillOutline', label: 'Still outline', text: 'PEACE', effect: 'outline', color: '#ffffff', accent: '#ffffff', size: 22, y: 0.34, animIn: 'none', animOut: 'none' },
  { id: 'stillShadow', label: 'Still shadow', text: 'GRACE', effect: 'shadow', color: '#ffffff', accent: '#000000', size: 22, y: 0.34, animIn: 'none', animOut: 'none' },
  { id: 'stillBlend', label: 'Still colour', text: 'SHINE', effect: 'gradient', color: '#fde047', accent: '#f97316', size: 24, y: 0.34, animIn: 'none', animOut: 'none' },
  { id: 'giant', label: 'Giant word', text: 'DREAM', effect: 'plain', color: '#ffffff', accent: '#000000', size: 26, y: 0.34, animIn: 'zoomthru', animOut: 'fade' },
  { id: 'outline', label: 'Outline', text: 'BELIEVE', effect: 'outline', color: '#ffffff', accent: '#ffffff', size: 22, y: 0.34, animIn: 'longfade', animOut: 'fade' },
  { id: 'blend', label: 'Colour blend', text: 'SHINE', effect: 'gradient', color: '#fde047', accent: '#f97316', size: 24, y: 0.34, animIn: 'blurrise', animOut: 'fade' },
  { id: 'neon', label: 'Neon glow', text: 'ध्यान', effect: 'neon', color: '#ffffff', accent: '#22d3ee', size: 22, y: 0.34, animIn: 'flash', animOut: 'fade', loop: 'glow' },
  { id: 'echo', label: 'Echo stack', text: 'FOCUS', effect: 'echo', color: '#ffffff', accent: '#f472b6', size: 20, y: 0.4, animIn: 'slide', animOut: 'fade' },
  { id: 'rise', label: 'Rise from behind', text: 'RISE', effect: 'plain', color: '#ffffff', accent: '#000000', size: 24, y: 0.36, animIn: 'mask', animOut: 'fade', animSeconds: 0.9 },
  { id: 'push', label: 'Slow push', text: 'JOURNEY', effect: 'gradient', color: '#ffffff', accent: '#38bdf8', size: 20, y: 0.34, animIn: 'longfade', animOut: 'fade', loop: 'breathe' },
  { id: 'wide', label: 'Wide cinematic', text: 'SILENCE', effect: 'plain', color: '#f8fafc', accent: '#000000', size: 16, y: 0.34, animIn: 'wide', animOut: 'blurout', animSeconds: 1.2 },
  { id: 'split', label: 'Split colour', text: 'POWER', effect: 'split', color: '#ffffff', accent: '#facc15', size: 24, y: 0.34, animIn: 'punch', animOut: 'fade' },
  { id: 'deep', label: 'Deep 3D', text: 'BOLD', effect: 'deep', color: '#ffffff', accent: '#7c3aed', size: 24, y: 0.34, animIn: 'slam', animOut: 'fade' },
];

/** A ready behind-the-person text at `at`, four seconds long, on T2. */
export const newBehindItem = (def: BehindPresetDef, at: number, total: number, id = makeId()): TextItem => {
  const base = newTextItem(at, total, id);
  return {
    ...base,
    end: Math.min(total > base.start ? total : base.start + 4, base.start + 4),
    text: def.text,
    x: 0.5,
    y: def.y,
    size: def.size,
    bold: true,
    color: def.color,
    accent: def.accent,
    effect: def.effect,
    animIn: def.animIn,
    animOut: def.animOut,
    loop: def.loop ?? 'none',
    animSeconds: def.animSeconds ?? 0.6,
    outSeconds: 0.5,
    behind: true,
  };
};

/** Saved texts made whole: broken ones left out, every field in range. Texts saved before loops and titles keep how they moved. */
export const normalizeTextItems = (raw: unknown): TextItem[] => {
  if (!Array.isArray(raw)) return [];
  const effects = new Set(TEXT_EFFECTS.map((e) => e.id));
  const ins = new Set(TEXT_INS.map((e) => e.id));
  const outs = new Set(TEXT_OUTS.map((e) => e.id));
  const loops = new Set(TEXT_LOOPS.map((e) => e.id));
  const titles = new Set<string>(TEXT_TITLES.map((e) => e.id));
  return raw
    .filter((r): r is Partial<TextItem> => Boolean(r) && typeof r === 'object' && typeof (r as TextItem).id === 'string')
    .map((r) => {
      const start = num(r.start, 0, 1e6, 0);
      const animSeconds = num(r.animSeconds, 0.1, 1.5, 0.4);
      // Its own animations; a ready one made of layers named as its preset (an AI app does) is opened into them.
      const build = normalizeBuild({ ...(typeof r.preset === 'string' ? presetById(r.preset)?.build : undefined), ...(r.build && typeof r.build === 'object' ? r.build : {}) });
      return {
        id: String(r.id),
        text: typeof r.text === 'string' ? r.text : '',
        sub: typeof r.sub === 'string' ? r.sub : '',
        title: titles.has(r.title as string) ? (r.title as TextTitle) : 'none',
        start,
        end: Math.max(start + 0.2, num(r.end, 0, 1e6, start + 3)),
        // Stuck to a thing, where it was put is counted from there: it may be off the picture while the text is on it.
        x: num(r.x, r.follow ? -4 : 0, r.follow ? 5 : 1, 0.5),
        y: num(r.y, r.follow ? -4 : 0, r.follow ? 5 : 1, 0.2),
        size: num(r.size, 2, 30, 8),
        ...(typeof r.shapeSize === 'number' && Number.isFinite(r.shapeSize) ? { shapeSize: num(r.shapeSize, 1, 60, 8) } : {}),
        font: typeof r.font === 'string' && r.font.trim() ? r.font : 'Nirmala UI',
        bold: typeof r.bold === 'boolean' ? r.bold : true,
        color: typeof r.color === 'string' && HEX.test(r.color) ? r.color : '#ffffff',
        accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent : '#000000',
        effect: effects.has(r.effect as TextEffect) ? (r.effect as TextEffect) : 'plain',
        animIn: !build?.in && ins.has(r.animIn as TextIn) ? (r.animIn as TextIn) : 'none',
        animOut: !build?.out && outs.has(r.animOut as TextOut) ? (r.animOut as TextOut) : 'none',
        loop: !build?.loop && loops.has(r.loop as TextLoop) ? (r.loop as TextLoop) : 'none',
        animSeconds,
        outSeconds: num(r.outSeconds, 0.1, 1.5, animSeconds),
        loopSpeed: num(r.loopSpeed, 0.25, 3, 1),
        behind: r.behind === true,
        edge: num(r.edge, 0, 1, 0.3),
        grow: num(r.grow, -1, 1, 0),
        ...(typeof r.preset === 'string' && presetById(r.preset) && !presetById(r.preset)!.build && !build?.in && !build?.out ? { preset: presetById(r.preset)!.id } : {}),
        ...(build ? { build } : {}),
        ...(normalizeTune(r.tune) ? { tune: normalizeTune(r.tune) } : {}),
        ...(normalizeAmounts(r.amounts) ? { amounts: normalizeAmounts(r.amounts) } : {}),
        ...(normalizeTitleTune(r.titleTune) ? { titleTune: normalizeTitleTune(r.titleTune) } : {}),
        ...(normalizeWordLooks(r.words) ? { words: normalizeWordLooks(r.words) } : {}),
        ...(normalizeShade(r.shade) ? { shade: normalizeShade(r.shade) } : {}),
        ...(typeof r.rotation === 'number' && Number.isFinite(r.rotation) && r.rotation !== 0 ? { rotation: Math.max(-180, Math.min(180, r.rotation)) } : {}),
        ...(normalizeFrame(r.frame) ? { frame: normalizeFrame(r.frame) } : {}),
        ...(normalizeCover(r.cover) ? { cover: normalizeCover(r.cover) } : {}),
        ...(r.screen && typeof r.screen === 'object' && typeof (r.screen as { from?: unknown }).from === 'string'
          ? {
              screen: {
                from: (r.screen as { from: string }).from,
                ...(Number.isInteger((r.screen as { line?: unknown }).line) ? { line: (r.screen as { line: number }).line } : {}),
              },
            }
          : {}),
        ...(r.sub2 === true ? { sub2: true } : {}),
        ...(normalizeCopy(r.copy) ? { copy: normalizeCopy(r.copy) } : {}),
        ...(normalizeTextKeys(r.keys) ? { keys: normalizeTextKeys(r.keys) } : {}),
        ...(normalizeFollow(r.follow) ? { follow: normalizeFollow(r.follow) } : {}),
        ...(normalizeIcon(r.icon) ? { icon: normalizeIcon(r.icon) } : {}),
        ...(normalizeLottie(r.lottie) ? { lottie: normalizeLottie(r.lottie) } : {}),
        ...(normalizeComp(r.comp) ? { comp: normalizeComp(r.comp) } : {}),
        ...(typeof r.scriptFont === 'string' && r.scriptFont.trim() && r.scriptFont.length <= 120 ? { scriptFont: r.scriptFont.trim() } : {}),
        ...(r.tilt && typeof r.tilt === 'object' && (Number((r.tilt as { x?: unknown }).x) || Number((r.tilt as { y?: unknown }).y))
          ? { tilt: { x: num((r.tilt as { x?: unknown }).x, -80, 80, 0), y: num((r.tilt as { y?: unknown }).y, -80, 80, 0) } }
          : {}),
        ...(r.kinetic && typeof r.kinetic === 'object' && Number.isInteger((r.kinetic as { row?: unknown }).row) ? { kinetic: { row: Math.min(7, Math.max(0, (r.kinetic as { row: number }).row)) } } : {}),
        ...(normalizeSwaps(r.swaps, Math.max(start + 0.2, num(r.end, 0, 1e6, start + 3)) - start) ? { swaps: normalizeSwaps(r.swaps, Math.max(start + 0.2, num(r.end, 0, 1e6, start + 3)) - start) } : {}),
      };
    })
    .sort((a, b) => a.start - b.start);
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** A colour turned round the colour wheel by `deg`, and made lighter (+) or darker (−) by `light` (0–1): a title's second and third colours come from its one colour. */
export const shiftColor = (hex: string, deg: number, light = 0): string => {
  if (!HEX.test(hex)) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  let h = 0;
  let s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = 60 * (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
  }
  const H = (((h + deg) % 360) + 360) % 360;
  const L = clamp01(l + light);
  const a = s * Math.min(L, 1 - L);
  const ch = (n: number) => {
    const k = (n + H / 30) % 12;
    return L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${[ch(0), ch(8), ch(4)].map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('')}`;
};

type Timing = Pick<TextItem, 'start' | 'end' | 'animIn' | 'animOut' | 'animSeconds'> & Partial<Pick<TextItem, 'outSeconds' | 'loop' | 'loopSpeed'>>;

/** Where in its loop a text is at `t` (0 → 1), counted from when it starts showing; 0 with no loop. */
export const loopPhaseAt = (item: Timing, t: number) => {
  if (!item.loop || item.loop === 'none') return 0;
  const turns = ((t - item.start) * (item.loopSpeed || 1)) / LOOP_PERIOD[item.loop];
  return turns - Math.floor(turns);
};

/** Where a text is at `t`: coming in over animSeconds, going over outSeconds (each at most half its length), and in its loop. */
export const textMotion = (item: Timing, t: number): Required<Omit<TextMotion, 'at'>> => {
  const half = (item.end - item.start) / 2;
  const din = Math.max(0.01, Math.min(item.animSeconds, half));
  const dout = Math.max(0.01, Math.min(item.outSeconds ?? item.animSeconds, half));
  return {
    inShare: item.animIn === 'none' ? 1 : clamp01((t - item.start) / din),
    outShare: item.animOut === 'none' ? 0 : clamp01((t - (item.end - dout)) / dout),
    loopPhase: loopPhaseAt(item, t),
    ms: (t - item.start) * 1000,
  };
};

/**
 * How a picked text shows while paused: whole, so it can be seen as it is
 * edited. A motion title or Lottie has its way in inside it (its first frame
 * is often empty), so it shows from the moment it is in, then follows the
 * playhead; one with keys of its own shows at the playhead, where they are set.
 */
export const pickedMotion = (item: TextItem, t: number): TextMotion & { loopPhase: number } => {
  const whole = { inShare: 1, outShare: 0, loopPhase: 0 };
  const { ms } = textMotion(item, t);
  if (!item.comp && !item.lottie) return item.follow ? { ...whole, at: ms } : whole;
  const shown = item.end - item.start;
  if (item.comp?.fixedEnds && !item.keys) return { ...whole, ms: Math.max(ms, Math.min(item.comp.fixedEnds.in, shown / 2) * 1000) };
  const inBy = item.keys ? 0 : Math.min(Math.min(item.comp?.duration ?? shown, shown) * 0.6, 1.6) * 1000;
  return { ...whole, ms: Math.max(ms, inBy) };
};

/**
 * What a text with a MotionCaption animation looks like at `ms`, as a key: the
 * same key, the same picture. In a still stretch it is that stretch's start.
 */
export const textFrameKey = (item: TextItem, ms: number): string => {
  const played = textPlay(item);
  const decos = textDecos(item);
  return (
    (played ? `m${Math.round(frameMs(played, ms, Math.max(1, graphemes(saidBy(item)).length)))}` : '') +
    buildFrameKey(item, ms) +
    (decos ? decoFrameKey(decos, ms, (item.end - item.start) * 1000) : '') +
    // Words coming one at a time, or keyframes: a new picture every frame (30 a second).
    (textKinetic(item) || item.keys ? `k${motionStep(ms)}` : '') +
    // Stuck to a thing: a new picture for each frame of the video.
    (item.follow ? `f${followFrameAt(item.follow, ms / 1000)}` : '') +
    // A motion comp (or a Lottie) moves by itself: a new picture for each of its frames.
    (item.comp || item.lottie ? `c${Math.floor(((item.comp ? heldTime(item.comp, ms, (item.end - item.start) * 1000) : ms) * (item.comp?.fps ?? 30)) / 1000 + 1e-6)}` : '')
  );
};

/** A plain text with a plate or shapes of its own: drawn even with no words (a shade band, a bar). */
export const hasShape = (item: Pick<TextItem, 'title' | 'shade'> & { lottie?: TextLottie; comp?: Comp; icon?: TextIcon }) =>
  Boolean(item.lottie || item.comp || item.icon) || ((!item.title || item.title === 'none') && Boolean(item.shade?.backdrop?.on || item.shade?.deco?.length || item.shade?.picture?.on));

/** A plain text's shapes (a ready-made title draws its own). */
/** Where each text's parts were last drawn (px on the canvas it was drawn on), and its shapes' unit. */
const DRAWN_PARTS = new Map<string, { em: number; parts: TextPartRect[] }>();
/** A text's parts as last drawn: its box, backdrop, picture and each shape, to pick on the Viewer. */
export const textPartsOf = (id: string) => DRAWN_PARTS.get(id);

/** The unit its shapes and box padding are drawn in, for a text drawn `fontPx` tall: the text's own unless its shapes have a size of their own. */
export const shapeEm = (item: Pick<TextItem, 'size' | 'shapeSize'>, fontPx: number) =>
  item.shapeSize && item.size > 0 ? (fontPx * item.shapeSize) / item.size : fontPx;

/** Whether a text's letters have an effect of their own (outline, shadow, glow, depth) that its shape size sizes. */
export const textHasEffect = (item: Pick<TextItem, 'effect' | 'shade'>) =>
  (Boolean(item.effect) && item.effect !== 'plain') || Boolean(item.shade?.stroke?.on || item.shade?.shadow?.on || item.shade?.glow?.on);

/** Whether a text has anything drawn around it that its shape size sizes: shapes, a box, or its letters' effect. */
export const textHasShapes = (item: TextItem) =>
  (Boolean(item.title) && item.title !== 'none') ||
  textHasEffect(item) ||
  Boolean(item.lottie || item.comp || item.frame?.pad || item.shade?.box?.on || item.shade?.deco?.length || item.shade?.backdrop?.on || item.shade?.picture?.on);

export const textDecos = (item: TextItem) => (item.title && item.title !== 'none' ? undefined : item.shade?.deco?.length ? item.shade.deco : undefined);

/** The letters an item's animations move: its words, or an icon as one letter. */
const saidBy = (item: Pick<TextItem, 'text' | 'icon'>) => (item.icon ? 'x' : item.text);

/** A text's MotionCaption animation timed to it, with its own tune; null on a ready-made title or with none. */
export const textPlay = (item: TextItem): Played | null =>
  item.preset && !item.build?.in && !item.build?.out && !presetById(item.preset)?.build && (!item.title || item.title === 'none') ? playFor(item.preset, saidBy(item), (item.end - item.start) * 1000, { ...DEFAULT_MOTION_SETTINGS, ...item.tune }) : null;

/**
 * A text's own animations timed to it (a ready-made title's move it whole);
 * null with none. A ready one made of layers may also be named by `preset`,
 * with its quick settings (the Library's cards do).
 */
export const textBuilt = (item: TextItem): { build: TextBuild; durMs: number; counts: UnitCounts } | null => {
  const durMs = (item.end - item.start) * 1000;
  const played = item.build
    ? playBuild(item.build, saidBy(item), durMs)
    : item.preset && presetById(item.preset)?.build
      ? playFor(item.preset, saidBy(item), durMs, { ...DEFAULT_MOTION_SETTINGS, ...item.tune })
      : null;
  if (!played?.build || !played.counts) return null;
  return { build: item.title && item.title !== 'none' ? wholeBuild(played.build) : played.build, durMs, counts: played.counts };
};
/** The stretches (ms) in which a text's own animations move it. */
export const textBuildSpans = (item: TextItem): [number, number][] => {
  const b = textBuilt(item);
  return b ? buildSpans(b.build, b.durMs, b.counts) : [];
};
const buildFrameKey = (item: TextItem, ms: number): string => {
  const spans = textBuildSpans(item);
  if (!spans.length) return '';
  const n = spans.findIndex(([, end]) => ms <= end);
  if (n < 0) return 'b+';
  return ms >= spans[n][0] ? `b${motionStep(ms)}` : `b-${n}`;
};

/** Which of In, Loop and Out an own animation takes the place of. */
const PART_FIELD = { in: 'animIn', loop: 'loop', out: 'animOut' } as const;
/** A text with `part` animated by `anim` (null: not at all), in place of what it had there. */
export const withBuild = (item: TextItem, part: BuildPart, anim: TextBuild[BuildPart] | null): TextItem => {
  const build: TextBuild = { ...item.build };
  if (anim) build[part] = anim;
  else delete build[part];
  const next: TextItem = { ...item, build: Object.keys(build).length ? build : undefined, ...(anim ? { [PART_FIELD[part]]: 'none' } : {}) };
  if (anim && part !== 'loop') {
    next.preset = undefined;
    next.tune = undefined;
  }
  if (anim && next.amounts?.[part]) {
    const { [part]: _was, ...rest } = next.amounts;
    next.amounts = Object.keys(rest).length ? rest : undefined;
  }
  return next;
};
/**
 * A text with the Library's animation `id`: one made of layers goes in its own
 * place (a way out leaves the way in), any other takes over the way in and
 * out; '' takes the Library's animations off.
 */
export const withMotion = (item: TextItem, id: string): TextItem => {
  const made = id ? presetById(id)?.build : undefined;
  if (made) return BUILD_PARTS.reduce((t, p) => (made[p] ? withBuild(t, p, made[p]!) : t), item);
  if (!id) return { ...item, preset: undefined, tune: undefined, build: undefined };
  const loop = item.build?.loop;
  return { ...item, preset: id, build: loop ? { loop } : undefined };
};
/** The Library's animations a text has now, by id. */
export const motionIdsOf = (item: TextItem): string[] => [item.preset, ...BUILD_PARTS.map((p) => item.build?.[p]?.preset)].filter((id): id is string => Boolean(id));

/** A saved tune made safe; undefined when it changes nothing. */
const normalizeTune = (raw: unknown): Partial<MotionSettings> | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
  const out: Partial<MotionSettings> = {};
  const speed = n(r.speed, 0.25, 3);
  if (speed !== undefined && speed !== 1) out.speed = speed;
  if (r.out === 'none' || r.out === 'fade' || r.out === 'slide' || r.out === 'zoom') out.out = r.out;
  const outMs = n(r.outMs, 80, 1500);
  if (outMs !== undefined) out.outMs = outMs;
  const stepMs = n(r.stepMs, 0, 400);
  if (stepMs !== undefined) out.stepMs = stepMs;
  if (r.order === 'ltr' || r.order === 'rtl' || r.order === 'center' || r.order === 'random') out.order = r.order;
  const easeIn = normalizeBezier(r.easeIn);
  if (easeIn) out.easeIn = easeIn;
  const easeOut = normalizeBezier(r.easeOut);
  if (easeOut) out.easeOut = easeOut;
  return Object.keys(out).length ? out : undefined;
};

/** Whole letters, so motion never splits a conjunct or a vowel sign from its letter. */
export const graphemes = (text: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  const parts = Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment) : Array.from(text);
  // Older text engines split a conjunct at its virama (ক্ + ষ): it is one letter on screen, so it moves as one.
  const out: string[] = [];
  for (const g of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && g.trim() && /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u200D]$/.test(last)) out[out.length - 1] = last + g;
    else out.push(g);
  }
  return out;
};

/** The text a typewriter shows at `share` of its coming in: whole letters, the rest still to come. */
export const typedText = (text: string, share: number) => {
  const letters = graphemes(text);
  return letters.slice(0, Math.round(clamp01(share) * letters.length)).join('');
};

/* ---------- motion: each motion is a pose at a share of its time ---------- */

/**
 * How much of each kind of movement a motion makes, against how it is made
 * (1). Every motion (In, Out, Loop and MotionCaption's) is shaped by the same
 * numbers, so each one can be set by hand in the Inspector.
 */
export interface MotionAmount {
  /** How far it travels. */
  move?: number;
  /** The way it travels, turned by this many degrees (clockwise). */
  angle?: number;
  /** How much it grows or shrinks. */
  size?: number;
  /** How much it turns. */
  turn?: number;
  /** How far it turns in depth (a 3D flip). */
  depth?: number;
  /** How soft it gets. */
  blur?: number;
  /** How far its letters spread. */
  spread?: number;
  /** How much it glows. */
  glow?: number;
  /** How far a glitch pulls its red and cyan apart. */
  split?: number;
  /** The gap between one letter (or word) starting and the next. */
  step?: number;
}
export interface MotionAmounts {
  in?: MotionAmount;
  out?: MotionAmount;
  loop?: MotionAmount;
}
export const MOTION_AMOUNT_KEYS = ['move', 'angle', 'size', 'turn', 'depth', 'blur', 'spread', 'glow', 'split', 'step'] as const;
export type MotionAmountKey = (typeof MOTION_AMOUNT_KEYS)[number];
/** How each amount starts, and the range it may be set in. */
export const MOTION_AMOUNT_RANGE: Record<MotionAmountKey, { def: number; min: number; max: number }> = {
  move: { def: 1, min: 0, max: 5 },
  angle: { def: 0, min: -180, max: 180 },
  size: { def: 1, min: 0, max: 5 },
  turn: { def: 1, min: -5, max: 5 },
  depth: { def: 1, min: 0, max: 1 },
  blur: { def: 1, min: 0, max: 5 },
  spread: { def: 1, min: 0, max: 5 },
  glow: { def: 1, min: 0, max: 5 },
  split: { def: 1, min: 0, max: 5 },
  step: { def: 1, min: 0, max: 3 },
};

/** A pose with its movement scaled by `a`: how far, which way, how much it grows, turns and blurs. */
export const shapePose = (p: Partial<Pose>, a: MotionAmount | undefined): Partial<Pose> => {
  if (!a) return p;
  const out: Partial<Pose> = { ...p };
  const move = a.move ?? 1;
  if (p.dx !== undefined || p.dy !== undefined) {
    const ang = ((a.angle ?? 0) * Math.PI) / 180;
    const dx = (p.dx ?? 0) * move;
    const dy = (p.dy ?? 0) * move;
    out.dx = dx * Math.cos(ang) - dy * Math.sin(ang);
    out.dy = dx * Math.sin(ang) + dy * Math.cos(ang);
  }
  if (p.smear !== undefined) out.smear = p.smear * move;
  if (p.scale !== undefined) out.scale = Math.max(0.001, 1 + (p.scale - 1) * (a.size ?? 1));
  if (p.squash !== undefined) out.squash = Math.max(0.001, 1 + (p.squash - 1) * (a.size ?? 1));
  if (p.rot !== undefined) out.rot = p.rot * (a.turn ?? 1);
  if (p.sx !== undefined) out.sx = Math.max(0.02, 1 - (1 - p.sx) * (a.depth ?? 1));
  if (p.sy !== undefined) out.sy = Math.max(0.02, 1 - (1 - p.sy) * (a.depth ?? 1));
  if (p.blur !== undefined) out.blur = p.blur * (a.blur ?? 1);
  if (p.spacing !== undefined) out.spacing = p.spacing * (a.spread ?? 1);
  if (p.glow !== undefined) out.glow = p.glow * (a.glow ?? 1);
  if (p.rgb !== undefined) out.rgb = p.rgb * (a.split ?? 1);
  return out;
};

/** Amounts made safe; undefined when they change nothing. */
export const normalizeAmounts = (raw: unknown): MotionAmounts | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: MotionAmounts = {};
  for (const part of ['in', 'out', 'loop'] as const) {
    const r = (raw as Record<string, unknown>)[part];
    if (!r || typeof r !== 'object') continue;
    const a: MotionAmount = {};
    for (const k of MOTION_AMOUNT_KEYS) {
      const v = (r as Record<string, unknown>)[k];
      const { def, min, max } = MOTION_AMOUNT_RANGE[k];
      if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v - def) > 1e-4) a[k] = Math.min(max, Math.max(min, v));
    }
    if (Object.keys(a).length) out[part] = a;
  }
  return Object.keys(out).length ? out : undefined;
};

/** How a block (or one letter) is moved: alpha, shift and blur in font heights, scale, turn in radians, letter spacing in ems, how much shows (from the left, from the bottom), and glow. */
export interface Pose {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  rot: number;
  blur: number;
  spacing: number;
  revealX: number;
  revealY: number;
  glow: number;
  /** Height against width, for a letter squashed or stretched (1 as made). */
  squash: number;
  /** A sideways smear, as a fast move leaves (font heights; + trails to the right). */
  smear?: number;
  /** A turn in depth, as a squash of its width (sx) or height (sy): cos of the turn, so a flip reads as 3D. */
  sx?: number;
  sy?: number;
  /** A red and a cyan copy pulled apart (font heights), as a glitch. */
  rgb?: number;
  /** A light band running across it: where it is (0 left – 1 right); absent: none. */
  shine?: number;
  /** How much of its outline is drawn (0 none – 1 all, then filled); absent: drawn as usual. */
  draw?: number;
  /** In from three strips sliding in from both sides: how far in (1 together); absent: whole. */
  slice?: number;
  /** A letter's colour box behind it: how much of it shows, from the left (0–1). */
  mark?: number;
  /** A letter shown as another of its script for now (a scramble): which one (0–1). */
  swap?: number;
  /** Grown and moved about its word's middle, not its own (a word that lands whole). */
  byWord?: boolean;
  /** Its shape changed (slanted, turned in depth) about its own middle: a canvas transform's a, b, c, d. */
  m?: [number, number, number, number];
  /** Coloured for now: how much of its own colour is this one. */
  tint?: { color: string; share: number };
}

const still = (): Pose => ({ alpha: 1, dx: 0, dy: 0, scale: 1, rot: 0, blur: 0, spacing: 0, revealX: 1, revealY: 1, glow: 0, squash: 1 });
const merge = (a: Pose, b: Partial<Pose>): Pose => ({
  alpha: a.alpha * (b.alpha ?? 1),
  dx: a.dx + (b.dx ?? 0),
  dy: a.dy + (b.dy ?? 0),
  scale: a.scale * (b.scale ?? 1),
  rot: a.rot + (b.rot ?? 0),
  blur: a.blur + (b.blur ?? 0),
  spacing: a.spacing + (b.spacing ?? 0),
  revealX: Math.min(a.revealX, b.revealX ?? 1),
  revealY: Math.min(a.revealY, b.revealY ?? 1),
  glow: a.glow + (b.glow ?? 0),
  squash: a.squash * (b.squash ?? 1),
  smear: (a.smear ?? 0) + (b.smear ?? 0),
  sx: (a.sx ?? 1) * (b.sx ?? 1),
  sy: (a.sy ?? 1) * (b.sy ?? 1),
  ...(a.rgb || b.rgb ? { rgb: (a.rgb ?? 0) + (b.rgb ?? 0) } : {}),
  ...(b.shine !== undefined || a.shine !== undefined ? { shine: b.shine ?? a.shine } : {}),
  ...(a.draw !== undefined || b.draw !== undefined ? { draw: Math.min(a.draw ?? 1, b.draw ?? 1) } : {}),
  ...(a.slice !== undefined || b.slice !== undefined ? { slice: Math.min(a.slice ?? 1, b.slice ?? 1) } : {}),
  ...(a.mark || b.mark ? { mark: Math.max(a.mark ?? 0, b.mark ?? 0) } : {}),
  ...(b.swap !== undefined || a.swap !== undefined ? { swap: b.swap ?? a.swap } : {}),
  ...(a.byWord || b.byWord ? { byWord: true } : {}),
  ...(a.m || b.m ? { m: matMul(b.m, a.m) } : {}),
  ...(a.tint || b.tint ? { tint: b.tint ?? a.tint } : {}),
});
/** A text in the colour its letter has for now. */
const tinted = (item: TextItem, tint: Pose['tint']): TextItem =>
  tint && tint.share > 0.002 ? { ...item, color: mixColor(item.color, tint.color, tint.share), ...(item.effect === 'gradient' || item.effect === 'split' ? { accent: mixColor(item.accent, tint.color, tint.share) } : {}) } : item;

/** Another letter of the same script as `g` (Bangla, Devanagari… or Latin), picked by `r` (0–1). */
const SCRAMBLE_POOLS = new Map<number, string[]>();
const scrambleLetter = (g: string, r: number) => {
  const c = g.codePointAt(0) ?? 65;
  // Indian scripts sit in blocks of 128 from U+0900; their consonants run from +0x15 to +0x39 (with gaps no font draws: left out).
  if (c >= 0x0900 && c < 0x0d80) {
    const base = c - ((c - 0x0900) % 128);
    let pool = SCRAMBLE_POOLS.get(base);
    if (!pool) {
      pool = [];
      for (let cp = base + 0x15; cp <= base + 0x39; cp++) if (/^\p{L}$/u.test(String.fromCodePoint(cp))) pool.push(String.fromCodePoint(cp));
      SCRAMBLE_POOLS.set(base, pool);
    }
    if (pool.length) return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))];
  }
  return String.fromCharCode(65 + Math.floor(r * 26));
};

/** A steady random number for a seed (the same every frame for the same seed). */
const noise = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** Elastic: past its place and back, settling (0–1). */
const elasticOut = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-9 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);

const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeIn = (x: number) => x * x;
const easeOutBack = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
const smooth = (x: number) => x * x * (3 - 2 * x);
const bounceOut = (x: number) => {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x - 1.5 / d) ** 2 + 0.75;
  if (x < 2.5 / d) return n * (x - 2.25 / d) ** 2 + 0.9375;
  return n * (x - 2.625 / d) ** 2 + 0.984375;
};

const LETTER_INS = new Set<TextIn>(TEXT_INS.filter((m) => m.by).map((m) => m.id));
const LETTER_OUTS = new Set<TextOut>(TEXT_OUTS.filter((m) => m.by).map((m) => m.id));
/** Ways in that move whole words, one after another (not letters). */
const WORD_INS = new Set<TextIn>(TEXT_INS.filter((m) => m.by === 'words').map((m) => m.id));
const WORD_OUTS = new Set<TextOut>(TEXT_OUTS.filter((m) => m.by === 'words').map((m) => m.id));
const WORD_LOOPS = new Set<TextLoop>(TEXT_LOOPS.filter((m) => m.by === 'words').map((m) => m.id));
/** Loops that move letters or words on their own. */
const UNIT_LOOPS = new Set<TextLoop>(TEXT_LOOPS.filter((m) => m.by).map((m) => m.id));

/** The whole block coming in, at `p` of its time (letter by letter ones move letters instead: see unitIn). */
export const inPose = (id: TextIn, p: number): Partial<Pose> => {
  if (isAdvancedIn(id) && !LETTER_INS.has(id)) return advancedPose(id, p);
  const e = easeOut(p);
  switch (id) {
    case 'fade':
      return { alpha: e };
    case 'pop':
      return { scale: 0.6 + 0.4 * easeOutBack(p), alpha: Math.min(1, p * 2.5) };
    case 'slide':
      return { dy: (1 - e) * 0.9, alpha: e };
    case 'slideleft':
      return { dx: -(1 - e) * 1.6, alpha: e };
    case 'slideright':
      return { dx: (1 - e) * 1.6, alpha: e };
    case 'drop':
      return { dy: -(1 - easeOutBack(p)) * 1.4, alpha: Math.min(1, p * 3) };
    case 'punch':
      return { scale: 1 + (1 - e) * 1.4, alpha: Math.min(1, p * 2) };
    case 'slam': {
      const hit = clamp01(p / 0.6);
      const after = clamp01((p - 0.6) / 0.4);
      return { scale: 1 + (1 - hit) ** 2 * 2.2, blur: (1 - hit) * 0.25, alpha: Math.min(1, p * 3), dx: hit >= 1 ? Math.sin(after * 30) * (1 - after) * 0.06 : 0 };
    }
    case 'blurrise':
      return { blur: (1 - e) * 0.35, dy: (1 - e) * 0.5, alpha: e };
    case 'wide':
      return { spacing: (1 - e) * 0.8, alpha: e };
    case 'zoomthru':
      return { scale: 0.15 + 0.85 * e, alpha: e };
    case 'rack':
      return { blur: (1 - e) * 0.3, scale: 1 + (1 - e) * 0.06, alpha: 0.4 + 0.6 * e };
    case 'bounce':
      return { dy: -(1 - bounceOut(p)) * 1.6, alpha: Math.min(1, p * 4) };
    case 'shakein':
      return { dx: Math.sin(p * 40) * (1 - p) * 0.25, alpha: Math.min(1, p * 4) };
    case 'flash':
      return { alpha: p < 0.1 ? 0 : p < 0.25 ? 1 : p < 0.4 ? 0 : p < 0.55 ? 1 : p < 0.65 ? 0.25 : 1 };
    case 'stamp':
      return { scale: 1 + (1 - easeOutBack(p)) * 1, rot: -0.12 * (1 - e), alpha: Math.min(1, p * 3) };
    case 'swipe':
      return { revealX: e };
    case 'longfade':
      return { alpha: smooth(p) };
    // Its words come one by one (unitIn); what is behind them (a bar, a plate) comes softly with the first.
    case 'settle':
      return { alpha: smooth(Math.min(1, p / 0.4)) };
    case 'swing':
      return { rot: -0.28 * (1 - e), alpha: e };
    case 'drift':
      return { dx: -(1 - e) * 0.6, alpha: e };
    case 'mask':
      return { revealY: e, dy: (1 - e) * 0.4 };
    // A whip: flies in fast from beyond its side and lands, smeared sideways the most at the start.
    case 'whip':
      return { dx: (1 - e) * 3, smear: (1 - p) ** 1.5 * 2.2, alpha: Math.min(1, p * 4) };
    case 'whipleft':
      return { dx: -(1 - e) * 3, smear: -((1 - p) ** 1.5) * 2.2, alpha: Math.min(1, p * 4) };
    // 3D: turned edge-on at the start, turning to face front (a squash of its width or height as the cosine of the turn).
    case 'flip':
      return { sx: Math.max(0.02, Math.abs(Math.cos(((1 - easeOutBack(p)) * Math.PI) / 2))), alpha: Math.min(1, p * 3) };
    case 'flipup':
      return { sy: Math.max(0.02, Math.abs(Math.cos(((1 - easeOutBack(p)) * Math.PI) / 2))), alpha: Math.min(1, p * 3) };
    case 'turn3d':
      return { sx: Math.max(0.02, Math.cos(((1 - e) * Math.PI) / 2.2)), rot: -0.18 * (1 - e), scale: 0.8 + 0.2 * e, alpha: e };
    // Trending: pulled apart in red and cyan and jolted, in bursts, then still.
    case 'glitchin': {
      const slot = Math.floor(p * 24);
      const burst = p < 0.75 && noise(slot) > 0.35;
      return { alpha: p < 0.06 ? 0 : burst && noise(slot + 9) > 0.7 ? 0.35 : 1, rgb: burst ? 0.12 * (1 - p) + 0.03 : 0, dx: burst ? (noise(slot + 3) - 0.5) * 0.18 * (1 - p) : 0 };
    }
    case 'blurslide':
      return { dx: -(1 - e) * 2.2, blur: (1 - e) * 0.35, smear: (1 - p) ** 1.5 * 1.2, alpha: Math.min(1, p * 3) };
    case 'neonin': {
      const pattern = [0, 1, 0, 0, 1, 0.15, 1, 0, 1, 1, 0.3, 1];
      const i = Math.floor(p * 14);
      return { alpha: i < pattern.length ? pattern[i] : 1, glow: (1 - p) * 0.8 + 0.4 };
    }
    case 'strokein':
      return { draw: p, alpha: Math.min(1, p * 6) };
    case 'slicein':
      return { slice: easeOut(p) ** 0.7, alpha: Math.min(1, p * 4) };
    case 'shinein':
      return { alpha: e, scale: 0.94 + 0.06 * e, shine: p < 0.35 ? undefined : (p - 0.35) / 0.65 };
    default:
      return {};
  }
};

/** The whole block going, at `q` of its time. */
export const outPose = (id: TextOut, q: number): Partial<Pose> => {
  const entry = entryForExit(id);
  if (entry && !LETTER_OUTS.has(id)) return advancedPose(entry, 1 - q);
  const e = easeIn(q);
  switch (id) {
    case 'fade':
      return { alpha: 1 - q };
    case 'dropout':
      return { dy: e * 0.9, alpha: 1 - q };
    case 'riseout':
      return { dy: -e * 0.9, alpha: 1 - q };
    case 'slideout':
      return { dx: e * 1.6, alpha: 1 - q };
    case 'slideoutleft':
      return { dx: -e * 1.6, alpha: 1 - q };
    case 'zoomout':
      return { scale: 1 - 0.8 * e, alpha: 1 - q };
    case 'blurout':
      return { blur: e * 0.35, alpha: 1 - q };
    case 'punchout':
      return { scale: 1 + 1.6 * e, alpha: 1 - q };
    default:
      return {};
  }
};

/** The whole block at `phase` of one turn of its loop. */
export const loopPose = (id: TextLoop, phase: number): Partial<Pose> => {
  const turn = 2 * Math.PI * phase;
  const s = Math.sin(turn);
  const swell = (1 - Math.cos(turn)) / 2;
  switch (id) {
    case 'pulse':
      return { scale: 1 + 0.08 * swell };
    case 'float':
      return { dy: 0.08 * s };
    case 'glow':
      return { glow: swell };
    case 'breathe':
      return { alpha: 0.6 + 0.4 * swell, scale: 0.97 + 0.03 * swell };
    case 'shake':
      return { dx: 0.03 * s, rot: 0.015 * Math.cos(turn * 2) };
    case 'flicker':
      return { alpha: phase >= 0.08 && phase < 0.11 ? 0.2 : phase >= 0.43 && phase < 0.46 ? 0.35 : 1 };
    case 'wiggle':
      return { rot: 0.1 * s };
    // Pulled apart in red and cyan in short bursts, still in between.
    case 'glitch': {
      const slot = Math.floor(phase * 30);
      const burst = phase < 0.12 || (phase > 0.55 && phase < 0.6);
      return burst ? { rgb: 0.06 + 0.05 * noise(slot), dx: (noise(slot + 5) - 0.5) * 0.08 } : {};
    }
    // A light band across it now and then.
    case 'shine':
      return phase < 0.45 ? { shine: phase / 0.45 } : {};
    // A full turn round its upright middle: it shows its back as a mirror, as a sign spinning on a pole does.
    case 'spin3d':
      return { sx: Math.cos(turn) || 0.0001 };
    case 'sway3d':
      return { sx: 0.82 + 0.18 * Math.cos(turn), rot: 0.03 * s };
    default:
      return UNIT_LOOPS.has(id) ? {} : cyclePose(id, phase);
  }
};

/** Letter (or word) `k` of `n` coming in, at `p` of the whole coming in: each starts in turn. */
const unitIn = (id: TextIn, p: number, k: number, n: number, step = 1): Partial<Pose> => {
  if (isAdvancedIn(id)) return advancedPose(id, p, k, n, step);
  if (id === 'typewriter' || id === 'words') return { alpha: k < Math.round(clamp01(p) * n) ? 1 : 0 };
  // How much of the time goes on the letters starting one after another (the rest is each one's own move).
  const spread = Math.min(0.92, 0.6 * step);
  const local = n <= 1 ? p : clamp01((p - (k / n) * spread) / (1 - spread));
  const e = easeOut(local);
  // Each word out of a soft blur into its place, the next already on its way: quiet, never a jump.
  if (id === 'settle') return { blur: (1 - e) * 0.28, dy: (1 - e) * 0.2, alpha: smooth(Math.min(1, local * 1.25)), byWord: true };
  if (id === 'cascade') return { dy: -(1 - e), alpha: e };
  if (id === 'lrise') return { dy: (1 - e) * 0.9, alpha: e };
  if (id === 'lzoom') return { scale: Math.max(0.001, easeOutBack(local)), alpha: Math.min(1, local * 3) };
  // Trending: each word lands big and bounces down to its size; letters drop and spring; letters spin through others first.
  if (id === 'stomp') return { scale: local <= 0 ? 0.001 : 1 + 1.6 * (1 - easeOutBack(local)), alpha: Math.min(1, local * 4), byWord: true };
  if (id === 'elastic') return { dy: -(1 - elasticOut(local)) * 1.4, alpha: Math.min(1, local * 5) };
  if (id === 'scramble') {
    const reveal = n <= 1 ? 0.5 : 0.1 + (k / n) * 0.75 * step;
    if (p >= reveal) return {};
    return { alpha: p < (k / Math.max(1, n)) * 0.15 ? 0 : 0.75, swap: noise(k * 31 + Math.floor(p * 20)) };
  }
  return {};
};

/** Letter (or word) `k` of `n` going, at `q` of the whole going. */
const unitOut = (id: TextOut, q: number, k: number, n: number, step = 1): Partial<Pose> => {
  const entry = entryForExit(id);
  if (entry) return advancedPose(entry, 1 - q, k, n, step);
  if (id === 'wordsout') return { alpha: k < Math.round(clamp01(q) * n) ? 0 : 1 };
  // Typed away from the end: the last letters go first.
  if (id === 'untype') return { alpha: k < n - Math.round(clamp01(q) * n) ? 1 : 0 };
  if (id === 'lettersout') {
    const spread = Math.min(0.92, 0.5 * step);
    const local = n <= 1 ? q : clamp01((q - (k / n) * spread) / (1 - spread));
    return { dy: -easeIn(local), alpha: 1 - local };
  }
  return {};
};

/** Letter `k` in a wave at `phase`. */
const unitLoop = (id: TextLoop, phase: number, k: number, step = 1, word = 0, words = 1, share = 0, wordK = 0, wordN = 1): Partial<Pose> => {
  if (id === 'wave') return { dy: -0.22 * Math.max(0, Math.sin(2 * Math.PI * (phase - k * 0.08 * step))) };
  // Word highlight: over its time, one word after another in a colour box; the ones to come still faint.
  if (id === 'wordmark') {
    const on = Math.min(words - 1, Math.floor(clamp01(share) * words));
    return word === on ? { mark: 1 } : word > on ? { alpha: 0.55 } : {};
  }
  // Highlighter: a marker drawn across its last word, letter by letter, early in its time.
  if (id === 'marker') {
    if (word !== words - 1) return {};
    const run = clamp01((share - 0.12) / 0.3);
    return { mark: clamp01(run * wordN - wordK) };
  }
  return cyclePose(id, phase, WORD_LOOPS.has(id) ? word : k, step);
};

/* ---------- drawing ---------- */

/** Its font, then its Indian-letter font (scriptFont: Bangla words in a Bangla face while Latin keeps the main one), then the usual fallbacks. */
const familyOf = (item: TextItem) =>
  `"${item.font.replace(/"/g, '')}", ${item.scriptFont ? `"${item.scriptFont.replace(/"/g, '')}", ` : ''}"Nirmala UI", "Noto Sans Devanagari", "Noto Sans Bengali", "Noto Sans", sans-serif`;
/** How heavy a text's letters are: its own weight, else bold or not as before. */
export const textWeight = (item: TextItem) => item.shade?.weight ?? (item.bold ? 800 : 500);
const fontOf = (item: TextItem, px: number, weight = textWeight(item), italic = Boolean(item.shade?.italic)) => `${italic ? 'italic ' : ''}${weight} ${Math.max(1, Math.round(px))}px ${familyOf(item)}`;

const roundPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
  else ctx.rect(x, y, w, h);
};
const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  roundPath(ctx, x, y, w, h, r);
  ctx.fill();
};
/** A filled shape through the points. */
const poly = (ctx: CanvasRenderingContext2D, pts: [number, number][], fill: string | CanvasGradient) => {
  ctx.beginPath();
  pts.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
};
/** A straight colour blend from (x0, y0) to (x1, y1) through the colours, evenly spaced. */
const blend = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, colors: string[]) => {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((c, n) => g.addColorStop(colors.length > 1 ? n / (colors.length - 1) : 0, c));
  return g;
};

/** A ready-made title's letter spacing for `text` (its label or name): kept whole in Hindi, Bangla… (spacingFor). */
const setSpacing = (ctx: CanvasRenderingContext2D, px: number, text?: string) => setTextSpacing(ctx, px, 0, text ?? null);

/** A 24 × 24 line icon drawn at `size`, its top left at x, y. */
const ICON_PATHS = {
  pin: 'M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  thumb: 'M7 10v11M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.4 22H7V10l4-8a3 3 0 0 1 4 3.9z',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  bulb: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z',
};
const drawIcon = (ctx: CanvasRenderingContext2D, name: keyof typeof ICON_PATHS, x: number, y: number, size: number, color: string) => {
  if (typeof Path2D === 'undefined') return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(ICON_PATHS[name]));
  ctx.restore();
};

/** A plain text's layers: its own, else what its effect draws (a plain text's soft shadow, a box effect's box). */
export const textLayers = (item: TextItem): ShadeLayers => {
  const s = item.shade ?? {};
  // Behind an icon, the same room on every side.
  const plate = item.icon ? { round: 0.35, padX: 0.32, padY: 0.32 } : {};
  return {
    gradient: s.gradient ?? { on: false, color: item.accent, angle: 180 },
    stroke: s.stroke ?? { on: false, width: 0.06, color: '#000000', outside: true, opacity: 1, soft: 0, second: false, width2: 0.05, color2: '#ffffff' },
    shadow:
      s.shadow ??
      (item.effect === 'plain'
        ? { on: true, blur: 0.12, distance: 0, angle: 90, opacity: 0.55, color: '#000000' }
        : { on: false, blur: 0.15, distance: 0.06, angle: 90, opacity: 0.6, color: '#000000' }),
    glow: s.glow ?? { on: false, size: 0.4, strength: 1, color: glowColor(item) },
    box:
      s.box ??
      (item.effect === 'box'
        ? { on: true, color: item.accent, opacity: 1, round: 0.15, padX: 0.35, padY: 0.12, cover: 'block', border: 0, borderColor: '#ffffff', ...plate }
        : { on: false, color: '#000000', opacity: 0.6, round: 0.15, padX: 0.35, padY: 0.12, cover: 'block', border: 0, borderColor: '#ffffff', ...plate }),
  };
};

/** The look's own layers to draw, or null when the text keeps only its effect's. */
const ownLayers = (item: TextItem): ShadeLayers | null => {
  const s = item.shade;
  if (!s || !(s.stroke || s.shadow || s.glow || s.gradient)) return null;
  const l = textLayers(item);
  // The effect's own soft shadow stays a plain text's until a shadow of its own is set.
  return { ...l, shadow: s.shadow ?? { ...l.shadow, on: false } };
};

/** One run of text with the item's effect, at x, y with the alignment already set. */
/** How much of the letters' outline is drawn (a stroke write-on); 1: drawn as usual. Set by drawTextItem while it paints. */
let DRAW_SHARE = 1;

const paintRun = (ctx: CanvasRenderingContext2D, item: TextItem, text: string, x: number, y: number, fontPx: number) => {
  if (DRAW_SHARE < 1) {
    // The outline drawn on as a pen would, then the letters filled in over the last part.
    const len = Math.max(fontPx * 4, ctx.measureText(text).width * 6);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, fontPx * 0.035);
    ctx.strokeStyle = item.color;
    ctx.setLineDash([len * Math.min(1, DRAW_SHARE / 0.75), len]);
    ctx.strokeText(text, x, y);
    ctx.restore();
    const drawn = DRAW_SHARE;
    if (drawn < 0.6) return;
    ctx.save();
    ctx.globalAlpha *= (drawn - 0.6) / 0.4;
    DRAW_SHARE = 1;
    paintRun(ctx, item, text, x, y, fontPx);
    DRAW_SHARE = drawn;
    ctx.restore();
    return;
  }
  /** The effect's own unit (outline, shadow, glow, depth): the letters' size unless the text alone was resized. */
  const e = shapeEm(item, fontPx);
  ctx.save();
  const own = ownLayers(item);
  if (own) paintUnder(ctx, text, x, y, e, own);
  // A fill running to a second colour, in place of the text colour.
  const face: string | CanvasGradient =
    own && own.gradient.on ? gradientFill(ctx, runBox(ctx, text, x, y, fontPx, 'middle'), item.color, own.gradient.color, own.gradient.angle) : item.color;
  const keepShadow = !item.shade?.shadow;
  switch (item.effect) {
    case 'gold': {
      const g = ctx.createLinearGradient(0, y - fontPx / 2, 0, y + fontPx / 2);
      g.addColorStop(0, '#fff7c2');
      g.addColorStop(0.55, '#f5b83d');
      g.addColorStop(1, '#b7741a');
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = e * 0.15;
      ctx.shadowOffsetY = e * 0.05;
      ctx.lineJoin = 'round';
      ctx.lineWidth = e * 0.05;
      ctx.strokeStyle = item.accent;
      ctx.strokeText(text, x, y);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = g;
      ctx.fillText(text, x, y);
      break;
    }
    case 'neon': {
      ctx.fillStyle = face;
      ctx.shadowColor = item.accent;
      for (const blur of [0.9, 0.5, 0.2]) {
        ctx.shadowBlur = e * blur;
        ctx.fillText(text, x, y);
      }
      break;
    }
    case 'outline': {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.5, e * 0.06);
      ctx.strokeStyle = item.accent;
      ctx.strokeText(text, x, y);
      break;
    }
    case 'shadow': {
      ctx.fillStyle = item.accent;
      ctx.fillText(text, x + e * 0.07, y + e * 0.07);
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'glow': {
      ctx.shadowColor = item.accent;
      ctx.shadowBlur = e * 0.4;
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'extrude': {
      ctx.fillStyle = item.accent;
      const depth = Math.max(2, Math.round(e * 0.07));
      for (let k = depth; k > 0; k--) ctx.fillText(text, x + k, y + k);
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'gradient': {
      // The text colour at the top running into the effect colour at the bottom.
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = e * 0.12;
      ctx.shadowOffsetY = e * 0.03;
      ctx.fillStyle = blend(ctx, 0, y - fontPx * 0.5, 0, y + fontPx * 0.5, [item.color, item.accent]);
      ctx.fillText(text, x, y);
      break;
    }
    case 'echo': {
      // Outlines of the word stacked above it, fainter each step, then the word itself.
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.2, e * 0.025);
      ctx.strokeStyle = item.accent;
      for (let k = 4; k >= 1; k--) {
        ctx.globalAlpha = 0.85 - k * 0.17;
        ctx.strokeText(text, x, y - k * e * 0.22);
      }
      ctx.globalAlpha = 1;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = e * 0.1;
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'split': {
      // One colour is one fill: two halves of it would show a hair line where they meet.
      if (item.accent === item.color) {
        ctx.fillStyle = item.color;
        ctx.fillText(text, x, y);
        break;
      }
      // Top half in the text colour, bottom half in the effect colour, a hard line between.
      const wide = Math.max(fontPx, ctx.measureText(text).width) * 2 + fontPx * 4;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - wide, y - fontPx * 2, wide * 2, fontPx * 2 + fontPx * 0.04);
      ctx.clip();
      ctx.fillStyle = item.color;
      ctx.fillText(text, x, y);
      ctx.restore();
      ctx.beginPath();
      ctx.rect(x - wide, y + fontPx * 0.04, wide * 2, fontPx * 2);
      ctx.clip();
      ctx.fillStyle = item.accent;
      ctx.fillText(text, x, y);
      break;
    }
    case 'fire':
    case 'water':
      paintElement(ctx, item, text, x, y, fontPx);
      break;
    case 'deep': {
      // A long block going down and right, darker the deeper it goes, under the face.
      const depth = Math.max(4, Math.round(e * 0.16));
      const far = shiftColor(item.accent, 0, -0.25);
      for (let k = depth; k > 0; k--) {
        ctx.fillStyle = k > depth * 0.5 ? far : item.accent;
        ctx.fillText(text, x + k * 0.8, y + k);
      }
      ctx.fillStyle = blend(ctx, 0, y - fontPx * 0.5, 0, y + fontPx * 0.5, [item.color, shiftColor(item.color, 0, -0.12)]);
      ctx.fillText(text, x, y);
      break;
    }
    default: {
      if (keepShadow) {
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = e * 0.12;
      }
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
    }
  }
  ctx.shadowColor = 'transparent';
  if (own) paintOver(ctx, text, x, y, e, own);
  if (item.shade?.underline && text.trim()) {
    const b = runBox(ctx, text, x, y, fontPx, 'middle');
    paintUnderline(ctx, b.left, b.w, y + fontPx * 0.32, fontPx, face);
  }
  ctx.restore();
};

/** A colour light enough to glow on dark video: the accent, unless it is near black. */
const glowColor = (item: TextItem) => {
  const hex = item.accent.replace('#', '');
  const lum = (parseInt(hex.slice(0, 2), 16) * 299 + parseInt(hex.slice(2, 4), 16) * 587 + parseInt(hex.slice(4, 6), 16) * 114) / 1000;
  return lum > 60 ? item.accent : '#ffffff';
};

interface Layout {
  w: number;
  h: number;
  fontPx: number;
  /** How many lines it has. */
  lines?: number;
  /** Draws the block with its centre at cx, cy; units (letters) each get their own pose from `unit`, told where the piece sits. */
  paint: (cx: number, cy: number, glow: number, unit: ((k: number, n: number, word: number, words: number, wordK: number, wordN: number, piece?: PieceAt) => Pose) | null, wholeWords?: boolean) => void;
}

/** A plain text: its lines centred (or as its look aligns them), with the item's effect; in its own box when it has one. */
const textLayout = (ctx: CanvasRenderingContext2D, item: TextItem, width: number, height: number): Layout => {
  const sh = item.shade ?? {};
  const words = applyCase(item.text, sh.textCase);
  const frame = item.frame;
  const spacing = (px: number) => setTextSpacing(ctx, (sh.tracking ?? 0) * px, (sh.wordSpacing ?? 0) * px, words);
  const basePx = (item.size / 100) * height;
  const lineShare = sh.lineHeight ?? 1.2;
  /** The lines at a font height, wrapped at `wrapPx`, and how wide each is. */
  const linesAt = (px: number, wrapPx: number, mode = sh.lines) => {
    ctx.save();
    ctx.font = fontOf(item, px);
    spacing(px);
    const lines = wrapLines(words, mode, wrapPx, (t) => ctx.measureText(t).width);
    const widths = lines.map((l) => ctx.measureText(l).width);
    ctx.restore();
    return { lines, widths };
  };
  let fontPx: number;
  let lines: string[];
  let widths: number[];
  /** The box (w × h) and the room inside its edges. */
  let boxW: number;
  let boxH: number;
  let pad = 0;
  if (frame) {
    // Its own box: the lines wrap at the box's width (unless Line breaks says otherwise) and get smaller until they fit.
    boxW = frame.w * width;
    pad = (frame.pad ?? 0) * shapeEm(item, basePx);
    const innerW = Math.max(1, boxW - pad * 2);
    const innerH = frame.h ? Math.max(1, frame.h * height - pad * 2) : Infinity;
    const mode = sh.lines ?? 'auto';
    fontPx = basePx;
    ({ lines, widths } = linesAt(fontPx, innerW, mode));
    for (let n = 0; n < 40; n++) {
      const wide = Math.max(1, ...widths);
      const tall = lines.length * fontPx * lineShare;
      if (wide <= innerW + 0.5 && tall <= innerH + 0.5) break;
      const by = Math.min(0.96, Math.max(0.5, Math.min(innerW / wide, innerH / tall)));
      fontPx *= by;
      if (fontPx < 2) break;
      ({ lines, widths } = linesAt(fontPx, innerW, mode));
    }
    boxH = frame.h ? frame.h * height : lines.length * fontPx * lineShare + pad * 2;
  } else {
    // Lines as its Line breaks say; a text wider than it may be (a narrow 9:16 frame) is drawn smaller until it fits.
    const maxShare = sh.maxWidth ?? 0.92;
    const first = linesAt(basePx, width * maxShare);
    const natural = Math.max(1, ...first.widths);
    fontPx = basePx * Math.max(0.4, Math.min(1, (width * maxShare) / natural));
    lines = first.lines;
    ctx.save();
    ctx.font = fontOf(item, fontPx);
    spacing(fontPx);
    widths = lines.map((l) => ctx.measureText(l).width);
    ctx.restore();
    boxW = Math.max(1, ...widths);
    boxH = lines.length * fontPx * lineShare;
  }
  const lineHeight = fontPx * lineShare;
  /** The lines' own block: as wide as the widest, as tall as all of them. */
  const w = Math.max(1, ...widths);
  const textH = lines.length * lineHeight;
  const align = sh.align ?? 'center';
  const valign = frame?.valign ?? 'middle';
  /** Where the lines' block starts, in a box centred at cx, cy. */
  const textTop = (cy: number) => (valign === 'top' && frame?.h ? cy - boxH / 2 + pad : valign === 'bottom' && frame?.h ? cy + boxH / 2 - pad - textH : cy - textH / 2);
  /** The left and right of where the lines go, in a box centred at cx. */
  const leftEdge = (cx: number) => (frame ? cx - boxW / 2 + pad : cx - w / 2);
  const rightEdge = (cx: number) => (frame ? cx + boxW / 2 - pad : cx + w / 2);
  /** Where a line of `lw` starts in a box centred at cx. */
  const lineLeft = (cx: number, lw: number) => (align === 'left' ? leftEdge(cx) : align === 'right' ? rightEdge(cx) - lw : cx - lw / 2);
  const h = textH;
  return {
    w: boxW,
    h: boxH,
    fontPx,
    lines: lines.length,
    paint: (cx, cy, glow, unit, wholeWords) => {
      ctx.font = fontOf(item, fontPx);
      ctx.textBaseline = 'middle';
      const top = textTop(cy);
      const box = sh.box;
      if (box) {
        if (box.on) {
          const em = shapeEm(item, fontPx);
          const px = box.padX * em;
          const py = box.padY * em;
          if (box.cover === 'line') {
            // Every line's box alike: from the highest letter of them all to the lowest.
            const drawn = box.ink ? lines.map((l) => ctx.measureText(l)) : [];
            const up = box.ink ? Math.max(...drawn.map((m) => m.actualBoundingBoxAscent)) : fontPx / 2;
            const down = box.ink ? Math.max(...drawn.map((m) => m.actualBoundingBoxDescent)) : fontPx / 2;
            widths.forEach((lw, n) => {
              if (!lines[n].trim()) return;
              const y = top + lineHeight * (n + 0.5);
              paintBox(ctx, lineLeft(cx, lw) - px, y - up - py, lw + px * 2, up + down + py * 2, em, box);
            });
          }
          else if (box.cover === 'strip') paintBox(ctx, 0, (frame?.h ? cy - boxH / 2 : top) - py, width, (frame?.h ? boxH : h) + py * 2, em, { ...box, round: 0 });
          else if (frame) paintBox(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, em, box);
          else paintBox(ctx, cx - w / 2 - px, top - py, w + px * 2, h + py * 2, em, box);
        }
      } else if (item.effect === 'box') {
        ctx.save();
        ctx.fillStyle = item.accent;
        const padX = fontPx * 0.35;
        const padY = fontPx * 0.12;
        roundRect(ctx, lineLeft(cx, w) - padX, top - padY, w + padX * 2, h + padY * 2, fontPx * 0.15);
        ctx.restore();
      }
      if (!unit) {
        ctx.textAlign = align;
        lines.forEach((line, n) => {
          const y = top + lineHeight * (n + 0.5);
          const x = align === 'left' ? leftEdge(cx) : align === 'right' ? rightEdge(cx) : cx;
          if (glow > 0.01) {
            ctx.save();
            ctx.shadowColor = glowColor(item);
            ctx.shadowBlur = fontPx * 0.9 * glow;
            ctx.fillStyle = item.color;
            ctx.fillText(line, x, y);
            ctx.restore();
          }
          paintRun(ctx, item, line, x, y, fontPx);
        });
        return;
      }
      // Letter by letter: each whole letter at its own place in the line, moved on its own.
      ctx.textAlign = 'left';
      // Keep contextual shaping and kerning when the word moves as one.
      const all = lines.map((line) => wholeWords ? line.match(/\S+|\s+/gu) ?? [] : graphemes(line));
      const letters = all.reduce((n, l) => n + l.filter((g) => g.trim()).length, 0);
      const words = lines.reduce((n, l) => n + l.split(/\s+/).filter(Boolean).length, 0);
      let k = 0;
      let word = -1;
      all.forEach((units, n) => {
        const y = top + lineHeight * (n + 0.5);
        const x = lineLeft(cx, widths[n]);
        let prefix = '';
        let wasSpace = true;
        // How many letters each word on this line has, and where in its word each letter is.
        let wordK = 0;
        let wordN = 0;
        let wordMid = 0;
        let wordWide = 0;
        units.forEach((g, i) => {
          const at = x + ctx.measureText(prefix).width;
          prefix += g;
          if (!g.trim()) {
            wasSpace = true;
            return;
          }
          if (wasSpace) {
            word++;
            wordK = 0;
            wordN = 0;
            for (let j = i; j < units.length && units[j].trim(); j++) wordN++;
            wordWide = ctx.measureText(units.slice(i, i + wordN).join('')).width;
            wordMid = at + wordWide / 2;
          }
          wasSpace = false;
          const gw = ctx.measureText(g).width;
          const pose = unit(k, letters, word, words, wordK++, wordN, {
            letter: k++,
            word,
            line: n,
            x: (at + gw / 2 - cx) / fontPx,
            y: (y - cy) / fontPx,
            w: gw / fontPx,
            wordX: (wordMid - cx) / fontPx,
            wordW: wordWide / fontPx,
            lineX: (x + widths[n] / 2 - cx) / fontPx,
            lineW: widths[n] / fontPx,
            blockW: boxW / fontPx,
            blockH: boxH / fontPx,
          });
          if (pose.alpha <= 0.001) return;
          ctx.save();
          ctx.globalAlpha *= pose.alpha;
          // A colour box behind the letter (a word highlight, a marker): from its left, as far as `mark`, joined to its neighbours.
          if (pose.mark && pose.mark > 0.001) {
            const left = at - (wordK === 1 ? fontPx * 0.12 : 0);
            const full = gw + (wordK === 1 ? fontPx * 0.12 : 0) + (wordK === wordN ? fontPx * 0.12 : 0);
            ctx.save();
            ctx.fillStyle = item.accent;
            // Spotlight fades a full-width band, even when the letters move individually.
            if (item.loop === 'spotlight') ctx.globalAlpha *= pose.mark;
            ctx.fillRect(left, y - fontPx * 0.58, full * (item.loop === 'spotlight' ? 1 : Math.min(1, pose.mark)) + 0.5, fontPx * 1.16);
            ctx.restore();
          }
          // A word moving whole turns and grows about its middle; a letter about its own.
          const pivot = pose.byWord ? wordMid : at + gw / 2;
          ctx.translate(pivot + pose.dx * fontPx, y + pose.dy * fontPx);
          if (pose.rot) ctx.rotate(pose.rot);
          ctx.scale(pose.scale * (pose.sx ?? 1), pose.scale * pose.squash * (pose.sy ?? 1));
          ctx.translate(at + gw / 2 - pivot, 0);
          if (pose.m) ctx.transform(pose.m[0], pose.m[1], pose.m[2], pose.m[3], 0, 0);
          if (pose.blur > 0.005) {
            const base = ctx.filter === 'none' ? '' : ctx.filter;
            ctx.filter = `${base} blur(${(pose.blur * fontPx).toFixed(1)}px)`.trim();
          }
          // A scramble: for now another letter of the same script, in the text's effect colour.
          const shown = pose.swap !== undefined ? scrambleLetter(g, pose.swap) : g;
          const own = tinted(item, pose.tint);
          if (pose.glow > 0.01) {
            ctx.save();
            ctx.shadowColor = pose.tint ? pose.tint.color : glowColor(item);
            ctx.shadowBlur = fontPx * 0.9 * Math.min(3, pose.glow);
            ctx.fillStyle = own.color;
            ctx.fillText(shown, -ctx.measureText(shown).width / 2, 0);
            ctx.restore();
          }
          const pen = DRAW_SHARE;
          DRAW_SHARE = Math.min(pen, pose.draw ?? 1);
          paintRun(ctx, own, shown, -ctx.measureText(shown).width / 2, 0, fontPx);
          DRAW_SHARE = pen;
          ctx.restore();
        });
      });
    },
  };
};

/** A word's own font: its family, weight and slant over the text's. */
const wordFont = (item: TextItem, look: TextWordLook, px: number) =>
  fontOf(look.font ? { ...item, font: look.font } : item, px, look.weight ?? textWeight(item), look.italic ?? Boolean(item.shade?.italic));

/**
 * Where a word is `ms` after its text's start: hidden before its `at`, then
 * coming in by its In motion, then moved by its own keyframes; its still blur
 * and opacity on top. Null for a word with none of these (drawn as it is).
 */
export const wordPoseAt = (look: TextWordLook | undefined, ms: number | undefined): Pose | null => {
  if (!look || (look.at === undefined && !look.keys && (!look.in || look.in === 'none') && !look.blur && look.opacity === undefined)) return null;
  // Shown still (a card, a paused list): every word as it sits once all are in.
  const t = ms === undefined ? Infinity : ms / 1000 - (look.at ?? 0);
  if (t < 0) return { ...still(), alpha: 0 };
  let pose = still();
  if (look.in && look.in !== 'none' && !LETTER_INS.has(look.in)) pose = merge(pose, inPose(look.in, clamp01(t / (look.inSeconds ?? 0.25))));
  const k = look.keys;
  if (k && Number.isFinite(t)) {
    pose = merge(pose, {
      dx: textKeyAt(k.dx, t, 0),
      dy: textKeyAt(k.dy, t, 0),
      scale: textKeyAt(k.scale, t, 1),
      rot: (textKeyAt(k.rotation, t, 0) * Math.PI) / 180,
      alpha: textKeyAt(k.opacity, t, 1),
      blur: textKeyAt(k.blur, t, 0),
      glow: textKeyAt(k.glow, t, 0),
    });
  } else if (k) {
    // Shown still: where its last keys leave it.
    const last = (list?: TextKey[], v = 0) => (list?.length ? list[list.length - 1].v : v);
    pose = merge(pose, { dx: last(k.dx), dy: last(k.dy), scale: last(k.scale, 1), rot: (last(k.rotation) * Math.PI) / 180, alpha: last(k.opacity, 1), blur: last(k.blur), glow: last(k.glow) });
  }
  if (look.blur) pose = merge(pose, { blur: look.blur });
  if (look.opacity !== undefined) pose = merge(pose, { alpha: look.opacity });
  return pose;
};

/**
 * A plain text whose words have looks of their own (a template's name and its
 * smaller role under it, a headline word in another face): each word at its
 * own size, font and colour, with a box behind it when it has one; each line
 * as tall as its largest word. Words that come one at a time keep their place
 * from the start, so the block never jumps as they arrive.
 */
const richTextLayout = (ctx: CanvasRenderingContext2D, item: TextItem, width: number, height: number, ms?: number): Layout => {
  const sh = item.shade ?? {};
  const looks = item.words ?? {};
  const text = applyCase(item.text, sh.textCase);
  const lineShare = sh.lineHeight ?? 1.2;
  const maxShare = sh.maxWidth ?? 0.92;
  const scaleOf = (i: number) => looks[i]?.scale ?? 1;
  const wideOf = (i: number) => looks[i]?.wide ?? 1;
  const setFont = (px: number, look: TextWordLook = {}) => {
    ctx.font = wordFont(item, look, px);
    setTextSpacing(ctx, (sh.tracking ?? 0) * px, 0, text);
  };
  const measureAt = (t: string, px: number, look?: TextWordLook) => {
    setFont(px, look);
    return ctx.measureText(t).width;
  };
  const basePx = (item.size / 100) * height;
  ctx.save();
  const wrapped = wrapLines(text, sh.lines, width * maxShare, (t) => measureAt(t, basePx));
  let index = 0;
  const lines = wrapped.map((line) => line.split(/\s+/).filter(Boolean).map((word) => ({ word, index: index++ })));
  const lay = (px: number) =>
    lines.map((ws) => {
      const space = measureAt(' ', px) + (sh.wordSpacing ?? 0) * px;
      const items = ws.map((w) => {
        const wpx = px * scaleOf(w.index);
        const raw = measureAt(w.word, wpx, looks[w.index]);
        return { ...w, px: wpx, raw, width: raw * wideOf(w.index) };
      });
      const lw = items.reduce((sum, w) => sum + w.width, 0) + space * Math.max(0, items.length - 1);
      const top = Math.max(0.3, ...items.map((w) => scaleOf(w.index)));
      return { items, lw, lh: px * lineShare * (items.length ? top : 1), space };
    });
  const natural = Math.max(1, ...lay(basePx).map((l) => l.lw));
  const fontPx = basePx * Math.max(0.4, Math.min(1, (width * maxShare) / natural));
  const laid = lay(fontPx);
  ctx.restore();
  const w = Math.max(1, ...laid.map((l) => l.lw));
  const h = laid.reduce((sum, l) => sum + l.lh, 0);
  const align = sh.align ?? 'center';
  const lineLeft = (cx: number, lw: number) => (align === 'left' ? cx - w / 2 : align === 'right' ? cx + w / 2 - lw : cx - lw / 2);
  const total = lines.reduce((n, l) => n + l.length, 0);
  return {
    w,
    h,
    fontPx,
    lines: laid.length,
    paint: (cx, cy, glow, unit, wholeWords) => {
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      let y0 = cy - h / 2;
      const box = sh.box;
      if (box?.on) {
        const em = shapeEm(item, fontPx);
        const px = box.padX * em;
        const py = box.padY * em;
        if (box.cover === 'line') {
          let yy = y0;
          for (const l of laid) {
            if (l.items.length) paintBox(ctx, lineLeft(cx, l.lw) - px, yy + (l.lh - l.lh / lineShare) / 2 - py, l.lw + px * 2, l.lh / lineShare + py * 2, em, box);
            yy += l.lh;
          }
        } else if (box.cover === 'strip') paintBox(ctx, 0, y0 - py, width, h + py * 2, em, { ...box, round: 0 });
        else paintBox(ctx, cx - w / 2 - px, y0 - py, w + px * 2, h + py * 2, em, box);
      } else if (!box && item.effect === 'box') {
        ctx.save();
        ctx.fillStyle = item.accent;
        roundRect(ctx, cx - w / 2 - fontPx * 0.35, y0 - fontPx * 0.12, w + fontPx * 0.7, h + fontPx * 0.24, fontPx * 0.15);
        ctx.restore();
      }
      let k = 0;
      const letters = lines.reduce((n, l) => n + l.reduce((m, w) => m + graphemes(w.word).length, 0), 0);
      const outerFilter = ctx.filter && ctx.filter !== 'none' ? ctx.filter : '';
      for (const [lineAt, l] of laid.entries()) {
        const y = y0 + l.lh / 2;
        let x = lineLeft(cx, l.lw);
        for (const [nth, it] of l.items.entries()) {
          const look = looks[it.index] ?? {};
          const own: TextItem = {
            ...item,
            color: look.color ?? item.color,
            accent: look.accent ?? item.accent,
            effect: look.effect ?? item.effect,
            ...(look.font ? { font: look.font } : {}),
          };
          const splitWord = look.in && LETTER_INS.has(look.in) && !WORD_INS.has(look.in);
          const units = wholeWords && !splitWord ? [it.word] : graphemes(it.word);
          const wp = wordPoseAt(look, ms);
          if (wp && wp.alpha <= 0.001) {
            k += units.length;
            x += it.width + l.space;
            continue;
          }
          const wy = y - (look.raise ?? 0) * fontPx;
          // Each word drawn about its own middle: its own width (condensed), and its own move, size, turn, softness.
          ctx.save();
          ctx.translate(x + it.width / 2 + (wp ? wp.dx * it.px : 0), wy + (wp ? wp.dy * it.px : 0));
          if (wp?.rot) ctx.rotate(wp.rot);
          const s = wp ? wp.scale : 1;
          ctx.scale(s * (wp?.sx ?? 1) * wideOf(it.index), s * (wp?.sy ?? 1));
          if (wp) ctx.globalAlpha *= Math.min(1, wp.alpha);
          if (wp && wp.blur > 0.005) ctx.filter = `${outerFilter} blur(${(wp.blur * it.px).toFixed(1)}px)`.trim();
          if (wp?.revealX !== undefined && (wp.revealX < 1 || wp.revealY < 1)) {
            ctx.beginPath();
            ctx.rect(-it.raw / 2 - it.px * 0.3, -it.px * 0.8 + it.px * 1.6 * (1 - wp.revealY), (it.raw + it.px * 0.6) * wp.revealX, it.px * 1.6 * wp.revealY);
            ctx.clip();
          }
          setFont(it.px, look);
          const left = -it.raw / 2;
          if (look.box) {
            ctx.save();
            // A plate settles in with its own word.
            if (item.animIn === 'settle' && unit && units.length === 1) ctx.globalAlpha *= Math.min(1, unit(k, letters, it.index, total, 0, 1).alpha);
            ctx.fillStyle = look.box;
            // The signs over and under an Indian letter are on the plate too; one height for the script, so words side by side match.
            const [up, down] = /[\u0900-\u0dff]/.test(it.word) ? [0.92, 0.72] : [0.62, 0.62];
            // Plates that meet are one: each ends half way to the next, so that no seam shows while they fade.
            const meets = (n: typeof it | undefined) => Boolean(n && !wp && looks[n.index]?.box === look.box && n.px === it.px && l.space < it.px * 0.5 && !wordPoseAt(looks[n.index] ?? {}, ms));
            const [before, after] = [meets(l.items[nth - 1]), meets(l.items[nth + 1])];
            if (before || after) {
              const edge = (it.width / wideOf(it.index) + l.space / wideOf(it.index)) / 2;
              ctx.beginPath();
              ctx.rect(before ? -edge : -it.raw - it.px, -it.px * 2, (before ? edge : it.raw + it.px) + (after ? edge + 0.5 : it.raw + it.px), it.px * 4);
              ctx.clip();
            }
            const [out, end] = [before ? 0.6 : 0.25, after ? 0.6 : 0.25];
            roundRect(ctx, left - it.px * out, -it.px * up, it.raw + it.px * (out + end), it.px * (up + down), it.px * 0.12);
            ctx.restore();
          }
          // Its own glow (always on), the text's glow, and a glow its keys light.
          const lit = glow + (wp?.glow ?? 0);
          const glowOf = look.glow ?? (lit > 0.01 ? glowColor(own) : null);
          const glowAmount = (look.glow ? 1 : 0) + lit;
          const glowPass = (t: string, gx: number) => {
            if (!glowOf || glowAmount <= 0.01) return;
            ctx.save();
            ctx.shadowColor = glowOf;
            ctx.fillStyle = own.color;
            const size = look.glowSize ?? 0.6;
            for (const part of [1, 0.45]) {
              ctx.shadowBlur = it.px * size * part * Math.min(3, glowAmount) * 1.5;
              ctx.fillText(t, gx, 0);
            }
            ctx.restore();
          };
          const letterIn = look.in && LETTER_INS.has(look.in) && ms !== undefined ? look.in : null;
          if (!unit && !letterIn) {
            glowPass(it.word, left);
            paintRun(ctx, own, it.word, left, 0, it.px);
            k += units.length;
          } else {
            const p = letterIn ? clamp01((ms! / 1000 - (look.at ?? 0)) / (look.inSeconds ?? 0.25 * Math.max(1, units.length / 3))) : 1;
            let prefix = '';
            units.forEach((g, gi) => {
              const at = left + ctx.measureText(prefix).width;
              prefix += g;
              const pieceW = ctx.measureText(g).width;
              const wide = wideOf(it.index);
              let pose = unit
                ? unit(k, letters, it.index, total, gi, units.length, {
                    letter: k,
                    word: it.index,
                    line: lineAt,
                    x: (x + it.width / 2 + (at + pieceW / 2) * wide - cx) / fontPx,
                    y: (wy - cy) / fontPx,
                    w: (pieceW * wide) / fontPx,
                    wordX: (x + it.width / 2 - cx) / fontPx,
                    wordW: it.width / fontPx,
                    lineX: (lineLeft(cx, l.lw) + l.lw / 2 - cx) / fontPx,
                    lineW: l.lw / fontPx,
                    blockW: w / fontPx,
                    blockH: h / fontPx,
                  })
                : still();
              k++;
              if (letterIn) pose = merge(pose, WORD_INS.has(letterIn) ? unitIn(letterIn, p, 0, 1) : unitIn(letterIn, p, gi, units.length));
              if (pose.alpha <= 0.001) return;
              const gw = ctx.measureText(g).width;
              ctx.save();
              ctx.globalAlpha *= pose.alpha;
              if (pose.mark && pose.mark > 0.001) {
                const pad = it.px * 0.12;
                const left = at - (gi === 0 ? pad : 0);
                const full = gw + (gi === 0 ? pad : 0) + (gi === units.length - 1 ? pad : 0);
                ctx.save();
                ctx.fillStyle = item.accent;
                if (item.loop === 'spotlight') ctx.globalAlpha *= pose.mark;
                ctx.fillRect(left, -it.px * 0.58, full * (item.loop === 'spotlight' ? 1 : Math.min(1, pose.mark)) + 0.5, it.px * 1.16);
                ctx.restore();
              }
              const pivot = pose.byWord ? left + it.raw / 2 : at + gw / 2;
              ctx.translate(pivot + pose.dx * fontPx, pose.dy * fontPx);
              if (pose.rot) ctx.rotate(pose.rot);
              ctx.scale(pose.scale * (pose.sx ?? 1), pose.scale * pose.squash * (pose.sy ?? 1));
              if (pose.blur > 0.005) {
                const base = ctx.filter === 'none' ? '' : ctx.filter;
                ctx.filter = `${base} blur(${(pose.blur * it.px).toFixed(1)}px)`.trim();
              }
              ctx.translate(at + gw / 2 - pivot, 0);
              if (pose.m) ctx.transform(pose.m[0], pose.m[1], pose.m[2], pose.m[3], 0, 0);
              const shown = pose.swap !== undefined ? scrambleLetter(g, pose.swap) : g;
              const sw = shown === g ? gw : ctx.measureText(shown).width;
              glowPass(shown, -sw / 2);
              if (pose.glow > 0.01) {
                ctx.save();
                ctx.shadowColor = pose.tint ? pose.tint.color : glowColor(own);
                ctx.shadowBlur = it.px * 0.9 * Math.min(3, pose.glow);
                ctx.fillStyle = tinted(own, pose.tint).color;
                ctx.fillText(shown, -sw / 2, 0);
                ctx.restore();
              }
              const pen = DRAW_SHARE;
              DRAW_SHARE = Math.min(pen, pose.draw ?? 1);
              paintRun(ctx, tinted(own, pose.tint), shown, -sw / 2, 0, it.px);
              DRAW_SHARE = pen;
              ctx.restore();
            });
          }
          ctx.restore();
          x += it.width + l.space;
        }
        y0 += l.lh;
      }
    },
  };
};

/** An icon in place of the letters: drawn as one letter whose line is as tall as it is. */
const iconLayout = (ctx: CanvasRenderingContext2D, item: TextItem, height: number): Layout => {
  const box = iconBox(item.icon!, item.size, height);
  return {
    w: box.w,
    h: box.h,
    fontPx: box.em,
    lines: 1,
    paint: (cx, cy, glow) => paintIcon(ctx, item.icon!, { color: item.color, accent: item.accent, effect: item.effect, layers: textLayers(item), glow, glowColor: glowColor(item) }, cx, cy, box, DRAW_SHARE),
  };
};

/** A ready-made title's shapes and text at a font height of `f`. */
const titleShape = (ctx: CanvasRenderingContext2D, item: TextItem, f: number): Omit<Layout, 'fontPx'> => {
  /** Letters' size (px); `u`, the size its boxes, bars, icons and room are drawn in: the same unless the text alone was resized. */
  const t = f;
  const u = shapeEm(item, f);
  const tune = item.titleTune ?? {};
  /** A number as made, times what the Inspector has for it (1 as made). */
  const T = (key: TitleKnob, v: number) => {
    if (TITLE_SEEN && !TITLE_SEEN.has(key)) TITLE_SEEN.set(key, 1);
    const m = tune[key];
    return v * (typeof m === 'number' ? m : 1);
  };
  /** A colour as made (#rrggbb at `alpha`), or the one the Inspector has; the box's see-through is set too. */
  const P = (key: TitleColour, hex: string, alpha = 1) => {
    if (TITLE_SEEN && !TITLE_SEEN.has(key)) TITLE_SEEN.set(key, hex);
    const own = tune[key];
    const a = key === 'plate' ? Math.min(1, T('plateOpacity', alpha)) : alpha;
    const c = typeof own === 'string' && HEX.test(own) ? own : hex;
    return a >= 1 || !HEX.test(c) ? c : withAlpha(c, a);
  };
  const mw = (s: string, px: number, weight?: number, italic = false) => {
    ctx.font = fontOf(item, px, weight, italic);
    return ctx.measureText(s).width;
  };
  const text = item.text.replace(/\n/g, ' ');
  const sub = item.sub.replace(/\n/g, ' ');
  const write = (s: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = 'left', weight?: number, italic = false) => {
    ctx.font = fontOf(item, px, weight, italic);
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const shadowed = (draw: () => void, blur = 0.15) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = u * T('shadow', blur);
    ctx.shadowOffsetY = T('shadow', 1) > 0 ? u * 0.04 : 0;
    draw();
    ctx.restore();
  };
  /** A box's soft shadow under it. */
  const plateShadow = (alpha: number, blur: number) => {
    ctx.shadowColor = `rgba(0,0,0,${alpha})`;
    ctx.shadowBlur = u * T('shadow', blur);
  };
  /** Corners, never rounder than half the side. */
  const R = (v: number, h: number) => Math.min(h / 2, u * T('round', v));
  switch (item.title) {
    case 'lowerThird': {
      const b = t * T('sub', 0.58);
      const bar = u * T('bar', 0.32);
      const padL = u * T('padX', 0.55);
      const padR = u * T('padX', 0.7);
      const padT = u * T('padY', 0.35);
      const gap = u * T('gap', 0.15);
      const tw = Math.max(mw(text, t), sub ? mw(sub, b, 600) : 0);
      const h = padT + t * 1.05 + (sub ? gap + b * 1.1 : 0) + u * T('padY', 0.4);
      const w = bar + padL + tw + padR;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, y0, bar, h);
          ctx.fillStyle = P('plate', '#0a0c14', 0.88);
          ctx.fillRect(x0 + bar, y0, w - bar, h);
          write(text, x0 + bar + padL, y0 + padT + t * 0.52, t, item.color);
          if (sub) write(sub, x0 + bar + padL, y0 + padT + t * 1.05 + gap + b * 0.55, b, P('subColor', item.accent), 'left', 600);
        },
      };
    }
    case 'cleanName': {
      const b = t * T('sub', 0.55);
      const tw = mw(text, t);
      const gap = u * T('gap', 0.28);
      const w = Math.max(tw, sub ? mw(sub, b, 500) : 0);
      const h = t * 1.12 + gap + (sub ? b * 1.3 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          shadowed(() => write(text, x0, y0 + t * 0.55, t, item.color));
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, y0 + t * 1.12, Math.max(u * 1.5, tw * 0.45) * T('length', 1), u * T('bar', 0.08));
          if (sub) shadowed(() => write(sub, x0, y0 + t * 1.12 + gap + b * 0.65, b, P('subColor', '#e2e8f0'), 'left', 500));
        },
      };
    }
    case 'nameTag': {
      const dot = u * T('icon', 0.2);
      const padX = u * T('padX', 0.65);
      const gap = u * T('gap', 0.4);
      const tw = mw(text, t);
      const h = t + u * T('padY', 0.6);
      const w = padX + dot * 2 + gap + tw + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          plateShadow(0.35, 0.3);
          ctx.fillStyle = P('plate', item.accent);
          roundRect(ctx, x0, cy - h / 2, w, h, Math.min(h / 2, (h / 2) * T('round', 1)));
          ctx.restore();
          ctx.fillStyle = P('color2', '#7c3aed');
          ctx.beginPath();
          ctx.arc(x0 + padX + dot, cy, dot, 0, Math.PI * 2);
          ctx.fill();
          write(text, x0 + padX + dot * 2 + gap, cy, t, item.color);
        },
      };
    }
    case 'bigTitle': {
      const lines = item.text.split('\n');
      const w = Math.max(1, ...lines.map((l) => mw(l, t, 900)));
      const gap = u * T('gap', 0.12);
      const bar = u * T('bar', 0.1);
      const h = lines.length * t * 1.15 + gap + bar + u * 0.08;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          lines.forEach((line, n) => shadowed(() => write(line, cx, y0 + t * 1.15 * (n + 0.5), t, item.color, 'center', 900), 0.25));
          ctx.fillStyle = item.accent;
          const uw = Math.min(w, u * 2.4 * T('length', 1));
          ctx.fillRect(cx - uw / 2, y0 + lines.length * t * 1.15 + gap, uw, bar);
        },
      };
    }
    case 'chapter': {
      const b = t * T('sub', 0.45);
      ctx.save();
      setSpacing(ctx, b * 0.3, sub);
      const sw = sub ? mw(sub, b, 700) : 0;
      ctx.restore();
      const w = Math.max(mw(text, t), sw);
      const top = sub ? b * 1.2 + u * T('gap', 0.18) : 0;
      const h = top + t * 1.15;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          if (sub) {
            ctx.save();
            setSpacing(ctx, b * 0.3, sub);
            shadowed(() => write(sub, x0, y0 + b * 0.6, b, P('subColor', item.accent), 'left', 700));
            ctx.restore();
          }
          shadowed(() => write(text, x0, y0 + top + t * 0.58, t, item.color), 0.2);
        },
      };
    }
    case 'quote': {
      const b = t * T('sub', 0.55);
      const mark = t * T('icon', 2.2);
      const w = Math.max(mw(text, t, 600, true), sub ? mw(`— ${sub}`, b, 500) : 0, t);
      const h = mark * 0.55 + t * 1.2 + (sub ? b * 1.6 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          write('“', cx, y0 + mark * 0.42, mark, P('color2', item.accent), 'center', 900);
          shadowed(() => write(text, cx, y0 + mark * 0.55 + t * 0.6, t, item.color, 'center', 600, true));
          if (sub) shadowed(() => write(`— ${sub}`, cx, y0 + mark * 0.55 + t * 1.2 + b * 0.8, b, P('subColor', '#e2e8f0'), 'center', 500));
        },
      };
    }
    case 'location': {
      const icon = u * T('icon', 1.1);
      const padX = u * T('padX', 0.6);
      const gap = u * T('gap', 0.35);
      const h = t + u * T('padY', 0.65);
      const w = padX + icon + gap + mw(text, t, 700) + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = P('plate', '#000000', 0.55);
          roundRect(ctx, x0, cy - h / 2, w, h, R(0.35, h));
          drawIcon(ctx, 'pin', x0 + padX, cy - icon / 2, icon, P('iconColor', item.accent));
          write(text, x0 + padX + icon + gap, cy, t, item.color, 'left', 700);
        },
      };
    }
    case 'breaking': {
      const lb = t * T('sub', 0.85);
      ctx.save();
      setSpacing(ctx, lb * 0.08, sub);
      const lw = sub ? mw(sub, lb, 800) : 0;
      ctx.restore();
      const pad = u * T('padX', 0.7);
      const h = t + u * T('padY', 0.8);
      const left = sub ? lw + pad * 2 : 0;
      const w = left + pad + mw(text, t, 600) + pad;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          if (sub) {
            ctx.fillStyle = item.accent;
            ctx.fillRect(x0, y0, left, h);
            ctx.save();
            setSpacing(ctx, lb * 0.08, sub);
            write(sub, x0 + pad, cy, lb, P('subColor', '#ffffff'), 'left', 800);
            ctx.restore();
          }
          ctx.fillStyle = P('plate', '#ffffff', 0.94);
          ctx.fillRect(x0 + left, y0, w - left, h);
          write(text, x0 + left + pad, cy, t, item.color, 'left', 600);
        },
      };
    }
    case 'subscribe': {
      const padX = u * T('padX', 0.85);
      const bh = t + u * T('padY', 0.75);
      const bw = padX + mw(text, t, 800) + padX;
      const icon = u * T('icon', 1.35);
      const gap = u * T('gap', 0.4);
      const w = bw + gap + icon;
      return {
        w,
        h: Math.max(bh, icon),
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          plateShadow(0.4, 0.3);
          ctx.fillStyle = P('plate', item.accent);
          roundRect(ctx, x0, cy - bh / 2, bw, bh, R(0.35, bh));
          ctx.restore();
          write(text, x0 + bw / 2, cy, t, item.color, 'center', 800);
          shadowed(() => drawIcon(ctx, 'bell', x0 + bw + gap, cy - icon / 2, icon, P('iconColor', '#ffffff')));
        },
      };
    }
    case 'likeShare': {
      const d = u * T('icon', 1.9);
      const gap = u * T('gap', 0.35);
      const tw = text.trim() ? mw(text, t, 700) : 0;
      const w = d * 2 + gap + (tw ? gap * 1.5 + tw : 0);
      return {
        w,
        h: Math.max(d, t * 1.2),
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          [item.accent, P('color2', '#16a34a')].forEach((color, n) => {
            const ox = x0 + n * (d + gap);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(ox + d / 2, cy, d / 2, 0, Math.PI * 2);
            ctx.fill();
            drawIcon(ctx, n ? 'share' : 'thumb', ox + d * 0.24, cy - d * 0.26, d * 0.52, P('iconColor', '#ffffff'));
          });
          if (tw) shadowed(() => write(text, x0 + d * 2 + gap * 2.5, cy, t, item.color, 'left', 700));
        },
      };
    }
    case 'hook': {
      const lines = item.text.split('\n');
      const padX = u * T('padX', 0.4);
      const lh = t + u * T('padY', 0.35);
      const w = Math.max(1, ...lines.map((l) => mw(l, t, 900))) + padX * 2;
      const h = lines.length * lh;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          lines.forEach((line, n) => {
            const lw = mw(line, t, 900) + padX * 2;
            ctx.fillStyle = P('plate', item.accent);
            roundRect(ctx, cx - lw / 2, y0 + n * lh + u * 0.05, lw, lh - u * 0.1, R(0.15, lh));
            write(line, cx, y0 + lh * (n + 0.5), t, item.color, 'center', 900);
          });
        },
      };
    }
    case 'keyword': {
      const tw = mw(`${text} `, t, 800);
      const w = tw + (sub ? mw(sub, t * T('sub', 1), 900) : 0);
      const h = t * 1.25;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          shadowed(() => {
            write(`${text} `, x0, cy, t, item.color, 'left', 800);
            if (sub) write(sub, x0 + tw, cy, t * T('sub', 1), P('subColor', item.accent), 'left', 900);
          }, 0.25);
        },
      };
    }
    case 'bigStat': {
      const big = t * 2.3;
      const b = t * T('sub', 0.7);
      const w = Math.max(mw(text, big, 900), sub ? mw(sub, b, 500) : 0);
      const h = big * 1.05 + (sub ? b * 1.4 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          shadowed(() => write(text, x0, y0 + big * 0.52, big, item.accent, 'left', 900), 0.2);
          if (sub) shadowed(() => write(sub, x0, y0 + big * 1.05 + b * 0.6, b, P('subColor', item.color), 'left', 500));
        },
      };
    }
    case 'step': {
      const d = u * T('icon', 1.7);
      const gap = u * T('gap', 0.5);
      const w = d + gap + mw(text, t, 700);
      return {
        w,
        h: Math.max(d, t * 1.2),
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = item.accent;
          ctx.beginPath();
          ctx.arc(x0 + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          write(sub || '1', x0 + d / 2, cy, d * 0.5, P('iconColor', '#ffffff'), 'center', 800);
          shadowed(() => write(text, x0 + d + gap, cy, t, item.color, 'left', 700));
        },
      };
    }
    case 'tip': {
      const icon = u * T('icon', 1.15);
      const padX = u * T('padX', 0.7);
      const gap = u * T('gap', 0.4);
      const h = t + u * T('padY', 0.75);
      const w = padX + icon + gap + mw(text, t, 700) + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = P('plate', item.accent);
          roundRect(ctx, x0, cy - h / 2, w, h, R(0.4, h));
          drawIcon(ctx, 'bulb', x0 + padX, cy - icon / 2, icon, P('iconColor', '#b45309'));
          write(text, x0 + padX + icon + gap, cy, t, item.color, 'left', 700);
        },
      };
    }
    case 'price': {
      const big = t * 1.2;
      const b = t * T('sub', 0.5);
      const padX = u * T('padX', 0.7);
      const top = u * T('padY', 0.4);
      const iw = Math.max(mw(text, big, 900), sub ? mw(sub, b, 600) : 0);
      const w = iw + padX * 2;
      const h = top + big * 1.05 + (sub ? b * 1.3 : 0) + u * T('padY', 0.3);
      return {
        w,
        h,
        paint: (cx, cy) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-T('tilt', 0.07));
          plateShadow(0.4, 0.35);
          ctx.fillStyle = P('plate', item.accent);
          roundRect(ctx, -w / 2, -h / 2, w, h, R(0.3, h));
          ctx.shadowColor = 'transparent';
          write(text, 0, -h / 2 + top + big * 0.52, big, item.color, 'center', 900);
          if (sub) write(sub, 0, -h / 2 + top + big * 1.05 + b * 0.6, b, P('subColor', item.color), 'center', 600);
          ctx.restore();
        },
      };
    }
    case 'dateLine': {
      const bar = u * T('bar', 0.22);
      const gap = u * T('gap', 0.55);
      ctx.save();
      setSpacing(ctx, t * 0.12, text);
      const tw = mw(text, t, 600);
      ctx.restore();
      const w = bar + gap + tw;
      const h = t * 1.3;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, cy - h / 2, bar, h);
          ctx.save();
          setSpacing(ctx, t * 0.12, text);
          shadowed(() => write(text, x0 + bar + gap, cy, t, item.color, 'left', 600));
          ctx.restore();
        },
      };
    }
    case 'ltGradient': {
      // A bar running from the title colour into its neighbour on the wheel; the second line on a dark strip under it.
      const b = t * T('sub', 0.55);
      const padX = u * T('padX', 0.6);
      const nh = t + u * T('padY', 0.5);
      const sh = sub ? b + u * T('padY', 0.4125) : 0;
      const nw = mw(text, t, 800) + padX * 2;
      const sw = sub ? mw(sub, b, 600) + padX * 2 : 0;
      const w = Math.max(nw, sw);
      const h = nh + sh;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          plateShadow(0.4, 0.3);
          ctx.fillStyle = blend(ctx, x0, 0, x0 + nw, 0, [item.accent, P('color2', shiftColor(item.accent, 55))]);
          roundRect(ctx, x0, y0, nw, nh, R(0.16, nh));
          ctx.restore();
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x0 + u * 0.16, y0 + u * 0.08, nw - u * 0.32, u * 0.05);
          write(text, x0 + padX, y0 + nh / 2, t, item.color, 'left', 800);
          if (sub) {
            ctx.fillStyle = P('plate', '#0c0c14', 0.88);
            roundRect(ctx, x0, y0 + nh, sw, sh, R(0.1, sh));
            write(sub, x0 + padX, y0 + nh + sh / 2, b, P('subColor', '#f1f5f9'), 'left', 600);
          }
        },
      };
    }
    case 'ltRibbon': {
      // Two slanted blocks: the name on the title colour, the second line on a darker turn of it, set in.
      const b = t * T('sub', 0.55);
      const k = u * T('slant', 0.4);
      const padX = u * T('padX', 0.55);
      const nw = mw(text, t, 800) + padX * 2 + k;
      const nh = t + u * T('padY', 0.45);
      const sw = sub ? mw(sub, b, 600) + padX * 2 + k : 0;
      const sh = sub ? b + u * T('padY', 0.44) : 0;
      const off = u * T('gap', 0.7);
      const w = Math.max(nw, sub ? off + sw : 0);
      const h = nh + sh;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          if (sub) {
            const sx = x0 + off;
            const sy = y0 + nh - u * 0.02;
            const kk = k * (sh / nh);
            poly(ctx, [[sx + kk, sy], [sx + sw, sy], [sx + sw - kk, sy + sh], [sx, sy + sh]], P('color2', shiftColor(item.accent, -40, -0.14)));
            write(sub, sx + sw / 2, sy + sh / 2, b, P('subColor', '#ffffff'), 'center', 600);
          }
          ctx.save();
          plateShadow(0.35, 0.25);
          poly(ctx, [[x0 + k, y0], [x0 + nw, y0], [x0 + nw - k, y0 + nh], [x0, y0 + nh]], blend(ctx, x0, 0, x0 + nw, 0, [item.accent, shiftColor(item.accent, 25, 0.06)]));
          ctx.restore();
          write(text, x0 + nw / 2, y0 + nh / 2, t, item.color, 'center', 800);
        },
      };
    }
    case 'ltPill': {
      // A round pill in a colour blend, the name's first letter in a white circle at its start.
      const b = t * T('sub', 0.5);
      const h = t + (sub ? b : 0) + u * T('padY', 0.8);
      const pad = u * 0.2;
      const d = Math.max(u * 0.2, h - pad * 2);
      const gap = u * T('gap', 0.45);
      const tw = Math.max(mw(text, t, 800), sub ? mw(sub, b, 500) : 0);
      const w = pad + d + gap + tw + u * T('padX', 0.85);
      const first = graphemes(text.trim())[0] ?? '';
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          plateShadow(0.35, 0.3);
          ctx.fillStyle = blend(ctx, x0, 0, x0 + w, 0, [item.accent, P('color2', shiftColor(item.accent, 40, 0.05))]);
          roundRect(ctx, x0, cy - h / 2, w, h, Math.min(h / 2, (h / 2) * T('round', 1)));
          ctx.restore();
          ctx.fillStyle = P('iconColor', '#ffffff', 0.96);
          ctx.beginPath();
          ctx.arc(x0 + pad + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          if (first) write(first, x0 + pad + d / 2, cy, d * 0.5, item.accent, 'center', 900);
          const tx = x0 + pad + d + gap;
          write(text, tx, sub ? cy - t * 0.32 : cy, t, item.color, 'left', 800);
          if (sub) write(sub, tx, cy + t * 0.55, b, P('subColor', '#ffffff', 0.88), 'left', 500);
        },
      };
    }
    case 'ltGlass': {
      // A see-through dark card with a thin light edge and a glowing colour stripe.
      const b = t * T('sub', 0.55);
      const padX = u * T('padX', 0.65);
      const stripe = u * T('bar', 0.16);
      const edge = u * 0.3;
      const top = u * T('padY', 0.4);
      const tw = Math.max(mw(text, t, 700), sub ? mw(sub, b, 600) : 0);
      const w = edge + stripe + padX + tw + padX;
      const h = top + t * 1.15 + (sub ? b * 1.5 : 0) + u * T('padY', 0.35);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          plateShadow(0.45, 0.4);
          ctx.fillStyle = P('plate', '#0f172a', 0.6);
          roundRect(ctx, x0, y0, w, h, R(0.3, h));
          ctx.restore();
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = Math.max(1, u * 0.03);
          roundPath(ctx, x0, y0, w, h, R(0.3, h));
          ctx.stroke();
          ctx.save();
          ctx.shadowColor = item.accent;
          ctx.shadowBlur = u * 0.35;
          ctx.fillStyle = blend(ctx, 0, y0, 0, y0 + h, [item.accent, P('color2', shiftColor(item.accent, 60))]);
          roundRect(ctx, x0 + edge, y0 + u * 0.32, stripe, Math.max(stripe, h - u * 0.64), stripe / 2);
          ctx.restore();
          const tx = x0 + edge + stripe + padX;
          write(text, tx, y0 + top + t * 0.57, t, item.color, 'left', 700);
          if (sub) write(sub, tx, y0 + top + t * 1.15 + b * 0.7, b, P('subColor', shiftColor(item.accent, 0, 0.12)), 'left', 600);
        },
      };
    }
    case 'ltStripes': {
      // Three colour stripes (the colour and two turns of it), then the name with no box.
      const b = t * T('sub', 0.55);
      const s = u * T('bar', 0.14);
      const gap = u * T('gap', 0.09);
      const lead = s * 3 + gap * 2 + u * 0.45;
      const tw = Math.max(mw(text, t, 900), sub ? mw(sub, b, 600) : 0);
      const h = t * 1.15 + (sub ? b * 1.5 : 0);
      const w = lead + tw;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          [0, 35, 70].forEach((deg, n) => {
            ctx.fillStyle = shiftColor(item.accent, deg);
            roundRect(ctx, x0 + n * (s + gap), y0 + u * 0.08 * n, s, h - u * 0.08 * n, s / 2);
          });
          shadowed(() => write(text, x0 + lead, y0 + t * 0.58, t, item.color, 'left', 900), 0.25);
          if (sub) shadowed(() => write(sub, x0 + lead, y0 + t * 1.15 + b * 0.7, b, P('subColor', item.accent), 'left', 600), 0.25);
        },
      };
    }
    case 'ltBand': {
      // A wide colour band with the name, a dark band under it with the second line spaced out, a colour square to end it.
      const b = t * T('sub', 0.5);
      const padX = u * T('padX', 0.7);
      const nh = t + u * T('padY', 0.5);
      const sh = sub ? b + u * T('padY', 0.45) : 0;
      const nw = mw(text, t, 800) + padX * 2;
      ctx.save();
      setSpacing(ctx, b * 0.16, sub);
      const sw = sub ? mw(sub, b, 700) + padX * 2 : 0;
      ctx.restore();
      const cap = sh * 0.4;
      const w = Math.max(nw, sub ? sw + cap : 0);
      const h = nh + sh;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.fillStyle = blend(ctx, x0, 0, x0 + w, 0, [shiftColor(item.accent, -20, -0.08), item.accent, shiftColor(item.accent, 30, 0.08)]);
          ctx.fillRect(x0, y0, w, nh);
          ctx.fillStyle = 'rgba(255,255,255,0.3)';
          ctx.fillRect(x0, y0, w, Math.max(1, u * 0.05));
          write(text, x0 + padX, y0 + nh / 2, t, item.color, 'left', 800);
          if (sub) {
            ctx.fillStyle = P('plate', '#0b0f19');
            ctx.fillRect(x0, y0 + nh, sw, sh);
            ctx.fillStyle = P('color2', shiftColor(item.accent, 30, 0.1));
            ctx.fillRect(x0 + sw, y0 + nh, cap, sh);
            ctx.save();
            setSpacing(ctx, b * 0.16, sub);
            write(sub, x0 + padX, y0 + nh + sh / 2, b, P('subColor', '#ffffff'), 'left', 700);
            ctx.restore();
          }
        },
      };
    }
    case 'ltSocial': {
      // A white pill with a round colour-blend badge and an @, the handle and a line under it.
      const b = t * T('sub', 0.5);
      const h = t + (sub ? b : 0) + u * T('padY', 0.7);
      const pad = u * 0.2;
      const d = Math.max(u * 0.2, h - pad * 2);
      const gap = u * T('gap', 0.4);
      const tw = Math.max(mw(text, t, 800), sub ? mw(sub, b, 500) : 0);
      const w = pad + d + gap + tw + u * T('padX', 0.8);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          plateShadow(0.35, 0.3);
          ctx.fillStyle = P('plate', '#ffffff');
          roundRect(ctx, x0, cy - h / 2, w, h, Math.min(h / 2, (h / 2) * T('round', 1)));
          ctx.restore();
          const bx = x0 + pad;
          ctx.fillStyle = blend(ctx, bx, cy + d / 2, bx + d, cy - d / 2, [shiftColor(item.accent, -50, 0.08), item.accent, shiftColor(item.accent, 50)]);
          ctx.beginPath();
          ctx.arc(bx + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          write('@', bx + d / 2, cy - d * 0.03, d * 0.55, P('iconColor', '#ffffff'), 'center', 800);
          const tx = bx + d + gap;
          write(text, tx, sub ? cy - t * 0.3 : cy, t, item.color, 'left', 800);
          if (sub) write(sub, tx, cy + t * 0.52, b, P('subColor', '#64748b'), 'left', 500);
        },
      };
    }
    case 'ltTwoLang': {
      // The name in two languages side by side on a dark box, a colour bar between, a colour line under.
      const b = t * T('sub', 0.9);
      const padX = u * T('padX', 0.6);
      const bar = u * T('bar', 0.12);
      const gap = u * T('gap', 0.5);
      const nw = mw(text, t, 800);
      const sw = sub ? mw(sub, b, 700) : 0;
      const w = padX + nw + (sub ? gap + bar + gap + sw : 0) + padX;
      const h = Math.max(t, b) + u * T('padY', 0.75);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          plateShadow(0.4, 0.3);
          ctx.fillStyle = P('plate', '#0e0c1a', 0.88);
          roundRect(ctx, x0, y0, w, h, R(0.18, h));
          ctx.restore();
          ctx.fillStyle = blend(ctx, x0, 0, x0 + w, 0, [item.accent, shiftColor(item.accent, 45), shiftColor(item.accent, 90)]);
          ctx.fillRect(x0 + u * 0.18, y0 + h - u * 0.1, w - u * 0.36, u * 0.1);
          write(text, x0 + padX, cy - t * 0.03, t, item.color, 'left', 800);
          if (sub) {
            const bx = x0 + padX + nw + gap;
            ctx.fillStyle = blend(ctx, 0, y0 + u * 0.35, 0, y0 + h - u * 0.35, [item.accent, P('color2', shiftColor(item.accent, 45))]);
            ctx.fillRect(bx, y0 + u * 0.35, bar, Math.max(1, h - u * 0.7));
            write(sub, bx + bar + gap, cy - t * 0.03, b, P('subColor', shiftColor(item.accent, 0, 0.18)), 'left', 700);
          }
        },
      };
    }
    case 'ltCorner': {
      // A white card with colour corners cut in at top left and bottom right.
      const b = t * T('sub', 0.55);
      const padX = u * T('padX', 0.75);
      const tri = u * T('cut', 1.05);
      const top = u * T('padY', 0.4);
      const tw = Math.max(mw(text, t, 800), sub ? mw(sub, b, 600) : 0);
      const w = tw + padX * 2;
      const h = top + t * 1.1 + (sub ? b * 1.45 : 0) + u * T('padY', 0.4);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          plateShadow(0.35, 0.3);
          ctx.fillStyle = P('plate', '#ffffff', 0.97);
          ctx.fillRect(x0, y0, w, h);
          ctx.restore();
          poly(ctx, [[x0, y0], [x0 + tri, y0], [x0, y0 + tri]], item.accent);
          poly(ctx, [[x0 + w, y0 + h], [x0 + w - tri, y0 + h], [x0 + w, y0 + h - tri]], P('color2', shiftColor(item.accent, 45)));
          write(text, x0 + padX, y0 + top + t * 0.55, t, item.color, 'left', 800);
          if (sub) write(sub, x0 + padX, y0 + top + t * 1.1 + b * 0.7, b, P('subColor', shiftColor(item.accent, 0, -0.1)), 'left', 600);
        },
      };
    }
    case 'ltBanner': {
      // A ribbon banner: the name on a colour band with folded tails behind both ends, the second line on a dark tab under it.
      const b = t * T('sub', 0.52);
      const padX = u * T('padX', 0.8);
      const nh = t + u * T('padY', 0.5);
      const drop = u * T('drop', 0.3);
      const tail = u * T('tail', 0.85);
      const nw = mw(text, t, 800) + padX * 2;
      const sw = sub ? mw(sub, b, 600) + padX * 1.4 : 0;
      const sh = sub ? b + u * T('padY', 0.364) : 0;
      const w = Math.max(nw + tail * 2, sw);
      const h = nh + drop + (sub ? u * 0.15 + sh : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          const mx = cx - nw / 2;
          const ex = cx + nw / 2;
          const back = P('color2', shiftColor(item.accent, 0, -0.2));
          const fold = shiftColor(item.accent, 0, -0.35);
          const ty = y0 + drop;
          poly(ctx, [[mx - tail, ty], [mx + u * 0.2, ty], [mx + u * 0.2, ty + nh], [mx - tail, ty + nh], [mx - tail + u * 0.35, ty + nh / 2]], back);
          poly(ctx, [[ex + tail, ty], [ex - u * 0.2, ty], [ex - u * 0.2, ty + nh], [ex + tail, ty + nh], [ex + tail - u * 0.35, ty + nh / 2]], back);
          poly(ctx, [[mx, y0 + nh], [mx + u * 0.2, y0 + nh], [mx + u * 0.2, ty + nh]], fold);
          poly(ctx, [[ex, y0 + nh], [ex - u * 0.2, y0 + nh], [ex - u * 0.2, ty + nh]], fold);
          ctx.save();
          plateShadow(0.35, 0.25);
          ctx.fillStyle = blend(ctx, 0, y0, 0, y0 + nh, [shiftColor(item.accent, 15, 0.08), item.accent]);
          ctx.fillRect(mx, y0, nw, nh);
          ctx.restore();
          write(text, cx, y0 + nh / 2, t, item.color, 'center', 800);
          if (sub) {
            ctx.fillStyle = P('plate', '#0c0c14', 0.88);
            roundRect(ctx, cx - sw / 2, y0 + nh + drop + u * 0.15, sw, sh, R(0.12, sh));
            write(sub, cx, y0 + nh + drop + u * 0.15 + sh / 2, b, P('subColor', '#ffffff'), 'center', 600);
          }
        },
      };
    }
    default:
      return { w: 1, h: 1, paint: () => undefined };
  }
};

/** Every number a ready-made title has to set by hand, in the order the Inspector shows them, with its name there and its range (1 as made). */
export const TITLE_KNOBS = [
  { id: 'sub', label: 'Line 2 size', min: 0.3, max: 3 },
  { id: 'padX', label: 'Side room', min: 0, max: 4 },
  { id: 'padY', label: 'Height room', min: 0, max: 4 },
  { id: 'gap', label: 'Gap', min: 0, max: 5 },
  { id: 'bar', label: 'Bar thickness', min: 0, max: 5 },
  { id: 'length', label: 'Line length', min: 0, max: 5 },
  { id: 'round', label: 'Corners', min: 0, max: 4 },
  { id: 'icon', label: 'Icon size', min: 0.2, max: 4 },
  { id: 'slant', label: 'Slant', min: 0, max: 4 },
  { id: 'cut', label: 'Corner cut', min: 0, max: 4 },
  { id: 'tail', label: 'Tail length', min: 0, max: 4 },
  { id: 'drop', label: 'Fold depth', min: 0, max: 4 },
  { id: 'tilt', label: 'Tilt', min: -4, max: 4 },
  { id: 'shadow', label: 'Shadow', min: 0, max: 4 },
  { id: 'plateOpacity', label: 'Box opacity', min: 0, max: 2 },
] as const;
export type TitleKnob = (typeof TITLE_KNOBS)[number]['id'];
/** Every colour a ready-made title has to set by hand. */
export const TITLE_COLOURS = [
  { id: 'plate', label: 'Box colour' },
  { id: 'subColor', label: 'Line 2 colour' },
  { id: 'color2', label: 'Second colour' },
  { id: 'iconColor', label: 'Icon colour' },
] as const;
export type TitleColour = (typeof TITLE_COLOURS)[number]['id'];
/** A title's numbers (× as made) and colours (#rrggbb) set by hand. */
export type TitleTune = Partial<Record<TitleKnob, number> & Record<TitleColour, string>>;

/** While asking which knobs a title has: the ones it reads. */
let TITLE_SEEN: Map<string, number | string> | null = null;

/** The numbers and colours a ready-made title has to set by hand (found by drawing it once off screen), in the Inspector's order. */
export const titleTuneKeys = (item: TextItem): { knobs: TitleKnob[]; colours: { id: TitleColour; made: string }[] } => {
  if (!item.title || item.title === 'none' || typeof document === 'undefined') return { knobs: [], colours: [] };
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { knobs: [], colours: [] };
  TITLE_SEEN = new Map();
  try {
    // Drawn as it comes (its own colours, so each colour's "as made" is found), with a second line so its rows show too.
    titleShape(ctx, { ...item, titleTune: undefined, sub: item.sub || 'Second line' }, 30).paint(200, 100, 0, null);
    const seen = TITLE_SEEN;
    return {
      knobs: TITLE_KNOBS.filter((k) => seen.has(k.id)).map((k) => k.id),
      colours: TITLE_COLOURS.filter((c) => seen.has(c.id)).map((c) => ({ id: c.id, made: String(seen.get(c.id)) })),
    };
  } finally {
    TITLE_SEEN = null;
  }
};

/** A title's tune made safe; undefined when it changes nothing. */
export const normalizeTitleTune = (raw: unknown): TitleTune | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: Record<string, number | string> = {};
  for (const k of TITLE_KNOBS) {
    const v = r[k.id];
    if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v - 1) > 1e-4) out[k.id] = Math.min(k.max, Math.max(k.min, v));
  }
  for (const c of TITLE_COLOURS) {
    const v = r[c.id];
    if (typeof v === 'string' && HEX.test(v)) out[c.id] = v.toLowerCase();
  }
  return Object.keys(out).length ? (out as TitleTune) : undefined;
};

/** A ready-made title, made smaller when it would not fit across the picture. */
const titleLayout = (ctx: CanvasRenderingContext2D, item: TextItem, width: number, height: number): Layout => {
  ctx.save();
  let fontPx = (item.size / 100) * height;
  let shape = titleShape(ctx, item, fontPx);
  if (shape.w > width * 0.94) {
    fontPx *= Math.max(0.35, (width * 0.94) / shape.w);
    shape = titleShape(ctx, item, fontPx);
  }
  ctx.restore();
  return {
    ...shape,
    fontPx,
    paint: (cx, cy, glow) => {
      if (glow > 0.01) {
        ctx.shadowColor = glowColor(item);
        ctx.shadowBlur = fontPx * 0.9 * glow;
      }
      shape.paint(cx, cy, glow, null);
    },
  };
};

/**
 * Draws a text item on `ctx` over a `width` × `height` picture, at its motion.
 * Returns the block's box (for picking it on the preview), or null when
 * nothing shows.
 */
let sheetKept: CanvasRenderingContext2D | null = null;
/** An empty sheet of `ctx`'s size, laid as it is; null where there is none to draw on (tests). One is kept: a fade asks for it every frame. */
const sheetLike = (ctx: CanvasRenderingContext2D): CanvasRenderingContext2D | null => {
  if (typeof ctx.getTransform !== 'function' || !ctx.canvas) return null;
  const { width, height } = ctx.canvas;
  if (sheetKept?.canvas.width !== width || sheetKept.canvas.height !== height) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : null;
    sheetKept = (canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined) ?? null;
  }
  if (!sheetKept) return null;
  sheetKept.reset?.();
  sheetKept.setTransform(1, 0, 0, 1, 0, 0);
  sheetKept.clearRect(0, 0, width, height);
  sheetKept.setTransform(ctx.getTransform());
  return sheetKept;
};

/** A text laid flat on a thing (a sign, a screen): drawn where it was put, then leant and moved as the thing is seen now. */
const drawOnSheet = (ctx: CanvasRenderingContext2D, item: TextItem, width: number, height: number, motion: TextMotion) => {
  const follow = item.follow as Follow & { quad: number[] };
  const { follow: _f, ...plain } = item;
  const t = (motion.at ?? motion.ms ?? 0) / 1000;
  const { plane, back } = flatPlane(follow, t);
  // From picture heights to this canvas's pixels, both ways.
  const px = (m: readonly number[], k: number) => [m[0], m[1], m[2] * k, m[3], m[4], m[5] * k, m[6] / k, m[7] / k, m[8]];
  // The same side of the horizon as the text is on counts as in front.
  const [cx, cy] = onPlane(plane, textKeyAt(item.keys?.x, t, item.x) * follow.aspect, textKeyAt(item.keys?.y, t, item.y));
  const side = Math.sign(back[6] * cx + back[7] * cy + back[8]) || 1;
  const pic = borrowCanvas(width, height);
  if (!pic) return drawTextItem(ctx, plain, width, height, motion);
  const box = drawTextItem(pic.ctx as unknown as CanvasRenderingContext2D, plain, width, height, motion);
  layOnSheet(pic, px(back, height).map((v) => v * side));
  ctx.save();
  ctx.globalAlpha *= followShows(follow, t);
  ctx.drawImage(pic.canvas as CanvasImageSource, 0, 0);
  ctx.restore();
  returnCanvas(pic);
  if (!box) return box;
  const ends = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]].map(([x, y]) => onPlane(px(plane, height), x, y));
  const [xs, ys] = [ends.map((p) => p[0]), ends.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

/**
 * A text turned in depth (3D): drawn flat on a frame-sized layer, then laid
 * on the picture in thin strips, each where perspective puts it (the same
 * camera distance and turn order as a clip's tilt, server/lib/clipFx.js).
 * With no layer to draw on (no canvas, as in tests) it is drawn flat.
 */
export const drawTextItem = (
  ctx: CanvasRenderingContext2D,
  item: TextItem,
  width: number,
  height: number,
  motion: TextMotion = { inShare: 1, outShare: 0 }
): { x: number; y: number; w: number; h: number } | null => {
  const kt = (motion.ms ?? 0) / 1000;
  if (isFlat(item.follow)) return drawOnSheet(ctx, item, width, height, motion);
  item = unstuck(item, (motion.at ?? motion.ms ?? 0) / 1000);
  // A motion comp draws itself whole: its own layers carry every look and move.
  if (item.comp) {
    const at = textPlacedAt(item, item.start + kt);
    // Drawn still (a Library card): one that comes in and goes shows itself whole, not its empty first frame.
    const length = (item.end - item.start) * 1000;
    const ms = motion.ms ?? (item.comp.fixedEnds ? length / 2 : 0);
    return drawCompItem(ctx, item.comp, width, height, ms, at.x, at.y, textKeyAt(item.keys?.scale, kt, 1), undefined, length);
  }
  const tx = textKeyAt(item.keys?.tiltX, kt, item.tilt?.x ?? 0);
  const ty = textKeyAt(item.keys?.tiltY, kt, item.tilt?.y ?? 0);
  // An own animation that turns the whole text in depth is laid down in perspective the same way.
  const built = textBuilt(item);
  const deep = built && buildWholeView(built.build, motion.ms, built.durMs, built.counts, 1, 1) !== null;
  if (!deep && Math.abs(tx) < 0.05 && Math.abs(ty) < 0.05) return drawFlat(ctx, item, width, height, motion);
  const layer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : null;
  const lctx = layer?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!layer || !lctx) return drawFlat(ctx, item, width, height, motion);
  const box = drawFlat(lctx, item, width, height, motion, Boolean(deep));
  if (!box) return box;
  const em = DRAWN.em;
  const view = deep ? buildWholeView(built!.build, motion.ms, built!.durMs, { ...built!.counts, lines: DRAWN.lines }, box.w / em, box.h / em) : null;
  const at = textPlacedAt(item, item.start + kt);
  const cx = at.x * width;
  const cy = at.y * height;
  // Letters of an own animation may be far from the block: then the whole frame is laid down.
  const pad = built && BUILD_PARTS.some((p) => built.build[p] && built.build[p]!.by !== 'whole') ? Math.max(width, height) : Math.max(box.w, box.h) * 0.25 + height * 0.02;
  const x0 = Math.max(0, box.x - pad);
  const y0 = Math.max(0, box.y - pad);
  const x1 = Math.min(width, box.x + box.w + pad);
  const y1 = Math.min(height, box.y + box.h + pad);
  const depth = TILT_DEPTH * height;
  const P = (x: number, y: number) => {
    const [vx, vy] = view ? view((x - cx) / em, (y - cy) / em) : [0, 0];
    const p = view ? tiltPoint(vx * em, vy * em, tx, ty, depth) : tiltPoint(x - cx, y - cy, tx, ty, depth);
    return { x: cx + p.x, y: cy + p.y };
  };
  // Thin strips across the way it turns most (where one end comes out bigger than the other).
  const long = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const [tl, tr, bl, br] = [P(x0, y0), P(x1, y0), P(x0, y1), P(x1, y1)];
  const across = Math.abs(long(tl, bl) - long(tr, br)) / Math.max(1, y1 - y0) >= Math.abs(long(tl, tr) - long(bl, br)) / Math.max(1, x1 - x0);
  const span = across ? x1 - x0 : y1 - y0;
  const n = Math.max(64, Math.min(360, Math.ceil(span / 3)));
  // Each strip lies as it does at the text's own middle: taken at the frame's edge its slope was wrong there, and letters came out saw-toothed.
  const mx = Math.min(x1, Math.max(x0, cx));
  const my = Math.min(y1, Math.max(y0, cy));
  ctx.save();
  const base = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  for (let k = 0; k < n; k++) {
    const a = (span * k) / n;
    const b = (span * (k + 1)) / n;
    const sx = across ? x0 + a : x0;
    const sy = across ? y0 : y0 + a;
    const sw = across ? b - a : x1 - x0;
    const sh = across ? y1 - y0 : b - a;
    if (sw <= 0 || sh <= 0) continue;
    // Along the strip from end to end; across it at the middle of the text.
    const o = across ? P(sx, my) : P(mx, sy);
    const p1 = across ? P(sx + sw, my) : P(sx + sw, sy);
    const p0 = across ? o : P(sx, sy);
    const q1 = across ? P(sx, sy + sh) : P(mx, sy + sh);
    const q0 = across ? P(sx, sy) : o;
    const m = [(p1.x - p0.x) / sw, (p1.y - p0.y) / sw, (q1.x - q0.x) / sh, (q1.y - q0.y) / sh];
    const [ox, oy] = across ? [sx, my] : [mx, sy];
    // On top of whatever the picture's own transform is (a scaled preview canvas).
    if (base) ctx.setTransform(base);
    ctx.transform(m[0], m[1], m[2], m[3], o.x - m[0] * ox - m[2] * oy, o.y - m[1] * ox - m[3] * oy);
    // A hair of overlap so no seam shows between strips.
    const ow = across ? Math.min(0.6, width - sx - sw) : 0;
    const oh = across ? 0 : Math.min(0.6, height - sy - sh);
    ctx.drawImage(layer as CanvasImageSource, sx, sy, sw + ow, sh + oh, sx, sy, sw + ow, sh + oh);
  }
  ctx.restore();
  return box;
};

/** The font height and lines of the text drawn last (for laying it down in perspective). */
const DRAWN = { em: 1, lines: 1 };

const drawFlat = (
  ctx: CanvasRenderingContext2D,
  item: TextItem,
  width: number,
  height: number,
  motion: TextMotion = { inShare: 1, outShare: 0 },
  /** The whole block's own move is left out: the caller lays the picture down by it. */
  layFlat = false
): { x: number; y: number; w: number; h: number } | null => {
  // Keyframes: its place and turn at this moment; its size and opacity go on the pose below.
  const keyT = (motion.ms ?? 0) / 1000;
  paintMs = motion.ms ?? 0;
  const keyed = item.keys;
  if (keyed && (keyed.x || keyed.y || keyed.rotation)) {
    item = { ...item, x: textKeyAt(keyed.x, keyT, item.x), y: textKeyAt(keyed.y, keyT, item.y), rotation: (item.rotation ?? 0) + textKeyAt(keyed.rotation, keyT, 0) };
  }
  // A word change: its words at this moment, with a quick flash as they change.
  const swapped = item.swaps?.length && !item.icon ? textAt(item, motion.ms ?? 0) : null;
  if (swapped && swapped.index >= 0) item = { ...item, text: swapped.text, words: undefined };
  const titled = Boolean(item.title) && item.title !== 'none';
  // A title is drawn whole: letter by letter motion becomes a wipe in, a fade out, a float.
  const built = textBuilt(item);
  const animIn: TextIn = built?.build.in ? 'none' : titled && LETTER_INS.has(item.animIn) ? 'swipe' : item.animIn;
  const animOut: TextOut = built?.build.out ? 'none' : titled && LETTER_OUTS.has(item.animOut) ? 'fade' : item.animOut;
  const loop: TextLoop = built?.build.loop ? 'none' : titled && item.loop === 'wave' ? 'float' : item.loop ?? 'none';
  const phase = motion.loopPhase ?? 0;
  // A MotionCaption animation takes the place of In, Out and Loop (not on a ready-made title, which is drawn whole).
  const played = textPlay(item);
  const am = item.amounts;
  let pose = merge(still(), shapePose(inPose(animIn, motion.inShare), am?.in));
  if (animOut !== 'none') pose = merge(pose, shapePose(outPose(animOut, motion.outShare), am?.out));
  if (loop !== 'none') pose = merge(pose, shapePose(loopPose(loop, phase), am?.loop));
  if (keyed?.scale || keyed?.opacity) pose = merge(pose, { scale: textKeyAt(keyed.scale, keyT, 1), alpha: textKeyAt(keyed.opacity, keyT, 1) });
  // Softened and lit over its time (a block pushed back out of focus as the next comes in).
  if (keyed?.blur || keyed?.glow) pose = merge(pose, { blur: textKeyAt(keyed.blur, keyT, 0), glow: textKeyAt(keyed.glow, keyT, 0) });
  if (swapped && swapped.index >= 0 && swapped.share < 1) pose = merge(pose, { scale: 1.12 - 0.12 * easeOut(swapped.share), alpha: 0.35 + 0.65 * swapped.share, glow: (1 - swapped.share) * 0.6 });
  const byUnit = LETTER_INS.has(animIn) || LETTER_OUTS.has(animOut) || UNIT_LOOPS.has(loop);
  const wordsIn = WORD_INS.has(animIn);
  const wordsOut = WORD_OUTS.has(animOut);
  const wholeWords = !played && (wordsIn || wordsOut || WORD_LOOPS.has(loop))
    && (!LETTER_INS.has(animIn) || wordsIn || motion.inShare === 1) && (!LETTER_OUTS.has(animOut) || wordsOut || motion.outShare === 0)
    && (!UNIT_LOOPS.has(loop) || (WORD_LOOPS.has(loop) && loop !== 'marker'));
  /** How far through its time it is (0–1): word highlights run over the whole of it, not in turns. */
  const share = motion.ms !== undefined ? clamp01(motion.ms / Math.max(1, (item.end - item.start) * 1000)) : 0.35;
  let unit = byUnit
    ? (k: number, n: number, word: number, words: number, wordK = 0, wordN = 1, _piece?: PieceAt) => {
        let p = still();
        if (LETTER_INS.has(animIn)) p = merge(p, shapePose(wordsIn ? unitIn(animIn, motion.inShare, word, words, am?.in?.step) : unitIn(animIn, motion.inShare, k, n, am?.in?.step), am?.in));
        if (LETTER_OUTS.has(animOut)) p = merge(p, shapePose(wordsOut ? unitOut(animOut, motion.outShare, word, words, am?.out?.step) : unitOut(animOut, motion.outShare, k, n, am?.out?.step), am?.out));
        if (UNIT_LOOPS.has(loop)) p = merge(p, shapePose(unitLoop(loop, phase, k, am?.loop?.step, word, words, share, wordK, wordN), am?.loop));
        return p;
      }
    : null;

  ctx.save();
  const layoutOf = (it: TextItem, on = ctx): Layout =>
    titled ? titleLayout(on, it, width, height) : it.icon ? iconLayout(on, it, height) : it.words && Object.keys(it.words).length && !it.frame ? richTextLayout(on, it, width, height, motion.ms) : textLayout(on, it, width, height);
  let layout = layoutOf(item);
  ctx.restore();
  const cx = item.x * width;
  const cy = item.y * height;
  const box = { x: cx - layout.w / 2, y: cy - layout.h / 2, w: layout.w, h: layout.h };
  const f = layout.fontPx;
  if (played) {
    // Shown still (a card, a paused frame before it plays): as it is once it has come in.
    const ms = motion.ms ?? Math.min(played.durMs * 0.5, 2000);
    const whole = wholeAt(played, ms);
    pose = merge(still(), shapePose({ alpha: whole.opacity, dx: (whole.dx * width) / f, dy: (whole.dy * height) / f, scale: whole.scale, rot: (whole.angle * Math.PI) / 180, blur: (whole.blur * width) / f, spacing: whole.spread }, am?.in));
    const n = Math.max(1, graphemes(saidBy(item)).length);
    unit = lettersMoveAt(played, ms, n)
      ? (k: number) => {
          const l = letterAt(played, ms, k, n);
          return merge(still(), shapePose({ alpha: l.opacity, dx: (l.ox * width) / f, dy: (l.oy * width) / f, scale: l.sx, squash: l.sx ? l.sy / l.sx : 1 }, am?.in));
        }
      : null;
  }
  DRAWN.em = f;
  DRAWN.lines = layout.lines ?? 1;
  /** Words drawn whole, not letter by letter: only when nothing moves letters. */
  let inWords = wholeWords;
  if (built) {
    const { build, durMs } = built;
    const counts = { ...built.counts, lines: DRAWN.lines };
    const block: PieceAt = { letter: 0, word: 0, line: 0, x: 0, y: 0, w: layout.w / f, wordX: 0, wordW: layout.w / f, lineX: 0, lineW: layout.w / f, blockW: layout.w / f, blockH: layout.h / f };
    pose = merge(pose, buildPose(build, motion.ms, durMs, counts, block, true, !layFlat));
    const byLetter = BUILD_PARTS.map((p) => build[p]?.by).filter((by) => by && by !== 'whole');
    if (byLetter.length && buildMoves(build, motion.ms, durMs, counts)) {
      const under = unit;
      inWords = (under ? wholeWords : true) && !byLetter.includes('letters');
      unit = (k, n, word, words, wordK = 0, wordN = 1, piece) => merge(under ? under(k, n, word, words, wordK, wordN) : still(), piece ? buildPose(build, motion.ms, durMs, counts, piece, false) : {});
    }
  }
  // An icon is one letter: what would move that letter moves it.
  if (item.icon && !titled && unit) {
    const whole: PieceAt = { letter: 0, word: 0, line: 0, x: 0, y: 0, w: layout.w / f, wordX: 0, wordW: layout.w / f, lineX: 0, lineW: layout.w / f, blockW: layout.w / f, blockH: layout.h / f };
    pose = merge(pose, unit(0, 1, 0, 1, 0, 1, whole));
  }
  if (pose.alpha <= 0.001 || (!item.text.trim() && !titled && !hasShape(item))) return box;
  // The whole text coloured for now (a layer that colours it whole).
  if (pose.tint && !titled) layout = layoutOf(tinted(item, pose.tint));
  // Shapes, a backdrop and a picture (plain texts): timed from its start; as they sit once in when shown still.
  const look = titled ? undefined : item.shade;
  const decoDur = (item.end - item.start) * 1000;
  const decoMs = motion.ms ?? decoDur / 2;
  paintLetterbox(ctx, look?.deco, decoMs, decoDur, width, height);
  paintParticles(ctx, look?.deco, decoMs, decoDur, width, height);
  ctx.save();
  ctx.globalAlpha = Math.min(1, pose.alpha) * (titled ? 1 : item.shade?.opacity ?? 1);
  ctx.translate(cx + pose.dx * f, cy + pose.dy * f);
  if (item.rotation) ctx.rotate((item.rotation * Math.PI) / 180);
  if (pose.rot) ctx.rotate(pose.rot);
  if (pose.scale !== 1 || (pose.sx ?? 1) !== 1 || (pose.sy ?? 1) !== 1) ctx.scale(pose.scale * (pose.sx ?? 1), pose.scale * (pose.sy ?? 1));
  if (pose.m) ctx.transform(pose.m[0], pose.m[1], pose.m[2], pose.m[3], 0, 0);
  ctx.translate(-cx, -cy);
  // A glitch: a red and a cyan copy pulled apart (as shadows of the letters, so any look keeps its own colours).
  const split = (pose.rgb ?? 0) * f;
  const filters = [
    ...(pose.blur > 0.005 ? [`blur(${(pose.blur * f).toFixed(1)}px)`] : []),
    ...(Math.abs(split) > 0.3 ? [`drop-shadow(${split.toFixed(1)}px 0 0 rgba(255,40,90,0.85))`, `drop-shadow(${(-split).toFixed(1)}px 0 0 rgba(30,220,255,0.85))`] : []),
  ];
  if (filters.length) ctx.filter = filters.join(' ');
  if (pose.revealX < 1 || pose.revealY < 1) {
    const pad = f * 0.6;
    const fullH = layout.h + pad * 2;
    ctx.beginPath();
    ctx.rect(box.x - pad, box.y - pad + fullH * (1 - pose.revealY), (layout.w + pad * 2) * pose.revealX, fullH * pose.revealY);
    ctx.clip();
  }
  const tracking = titled ? 0 : item.shade?.tracking ?? 0;
  const wordGap = titled ? 0 : item.shade?.wordSpacing ?? 0;
  // The block's own size, from its middle (a text with a box of its own: where its lines are).
  const block = look && (look.deco?.length || look.backdrop?.on || look.picture?.on) ? { x: box.x, y: box.y, w: box.w, h: box.h } : null;
  /** Its shapes' unit: the text's own, or their own size when the text alone was resized. */
  const sf = titled ? f : shapeEm(item, f);
  // Where its parts are, for the Viewer to pick one on its own.
  if (titled) DRAWN_PARTS.delete(item.id);
  else DRAWN_PARTS.set(item.id, { em: sf, parts: textPartRects(item.shade, box, sf, width, Boolean(item.frame), item.shade?.align ?? 'center') });
  if (block) {
    paintBackdrop(ctx, look!.backdrop, block, sf);
    paintDecoBack(ctx, look!.deco, block, sf, decoMs, decoDur, look!.align ?? 'center');
    paintPicture(ctx, look!.picture, block, sf);
  }
  // A Lottie: drawn at its place and size, moved, grown and turned with the text's own animation and keyframes.
  if (item.lottie) drawLottie(ctx, item.id, item.lottie, cx, cy, ((item.shapeSize ?? item.size) / 100) * height * 3, motion.ms ?? 0);
  if (Math.abs(pose.spacing + tracking) > 0.001 || wordGap) setTextSpacing(ctx, (pose.spacing + tracking) * f, wordGap * f, item.text);
  // A smear: fainter copies trailing behind it, as a fast move blurs one way only.
  const smear = (pose.smear ?? 0) * f;
  if (Math.abs(smear) > 0.5) {
    const copies = 7;
    const base = ctx.globalAlpha;
    for (let k = copies; k >= 1; k--) {
      ctx.save();
      ctx.globalAlpha = base * 0.32 * (1 - k / (copies + 1));
      ctx.translate((smear * k) / copies, 0);
      layout.paint(cx, cy, pose.glow, unit, inWords);
      ctx.restore();
    }
  }
  // A stroke write-on: the outline drawn on first, then filled (read by paintRun while it paints).
  DRAW_SHARE = pose.draw !== undefined && pose.draw < 1 ? pose.draw : 1;
  if (pose.slice !== undefined && pose.slice < 0.999) {
    // A slice reveal: three strips slide in from alternate sides and meet.
    const strips = 3;
    const pad = f * 0.8;
    for (let i = 0; i < strips; i++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x - width, box.y - pad + ((layout.h + pad * 2) * i) / strips, width * 3, (layout.h + pad * 2) / strips + 0.5);
      ctx.clip();
      ctx.translate((i % 2 ? 1 : -1) * (1 - pose.slice) * (layout.w + f * 2), 0);
      layout.paint(cx, cy, pose.glow, unit, inWords);
      ctx.restore();
    }
  } else {
    // Half seen, letters that join show every joint (Hindi's head line most of all): such a text is drawn whole on a sheet of its own, and the sheet faded.
    const sheet = item.animIn === 'settle' && inWords && ctx.globalAlpha < 0.995 ? sheetLike(ctx) : null;
    if (sheet) {
      sheet.save();
      const drawn = layoutOf(item, sheet);
      sheet.restore();
      if (Math.abs(pose.spacing + tracking) > 0.001 || wordGap) setTextSpacing(sheet, (pose.spacing + tracking) * f, wordGap * f, item.text);
      drawn.paint(cx, cy, pose.glow, unit, inWords);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sheet.canvas, 0, 0);
      ctx.restore();
    } else layout.paint(cx, cy, pose.glow, unit, inWords);
  }
  DRAW_SHARE = 1;
  // A shine: a slanted light band across the letters (drawn again in white inside the band).
  if (pose.shine !== undefined && pose.shine > 0 && pose.shine < 1 && !titled) {
    const bandW = f * 0.9;
    const run = layout.w + bandW * 4;
    const bx = box.x - bandW * 2 + run * pose.shine;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bx, box.y - f);
    ctx.lineTo(bx + bandW, box.y - f);
    ctx.lineTo(bx + bandW - f * 0.6, box.y + layout.h + f);
    ctx.lineTo(bx - f * 0.6, box.y + layout.h + f);
    ctx.closePath();
    ctx.clip();
    ctx.globalAlpha *= 0.85;
    const lit = { ...item, color: '#ffffff', effect: 'plain' as TextEffect, shade: item.shade ? { ...item.shade, box: undefined, gradient: undefined, stroke: undefined, shadow: undefined, glow: undefined } : undefined };
    const shineLayout = layoutOf(lit);
    shineLayout.paint(cx, cy, 0, unit, inWords);
    ctx.restore();
  }
  if (block) paintSweep(ctx, look!.deco, block, sf, decoMs);
  ctx.restore();
  return box;
};

/** Which amounts a motion has anything to set for (a fade has none; a slide has Move and its way), found by trying it. */
export const motionAmountKeys = (kind: 'in' | 'out' | 'loop', id: string): MotionAmountKey[] => {
  if (id === 'none') return [];
  const poses: Partial<Pose>[] = [];
  const shares = [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85];
  for (const p of shares) {
    if (kind === 'in') poses.push(inPose(id as TextIn, p), ...[0, 1, 2, 3].map((k) => unitIn(id as TextIn, p, k, 4)));
    else if (kind === 'out') poses.push(outPose(id as TextOut, p), ...[0, 1, 2, 3].map((k) => unitOut(id as TextOut, p, k, 4)));
    else poses.push(loopPose(id as TextLoop, p), ...[0, 1, 2, 3].map((k) => unitLoop(id as TextLoop, p, k)));
  }
  const has = (f: (p: Partial<Pose>) => boolean) => poses.some(f);
  const keys: MotionAmountKey[] = [];
  if (has((p) => Math.abs(p.dx ?? 0) > 1e-3 || Math.abs(p.dy ?? 0) > 1e-3 || Math.abs(p.smear ?? 0) > 1e-3)) keys.push('move', 'angle');
  if (has((p) => Math.abs((p.scale ?? 1) - 1) > 1e-3 || Math.abs((p.squash ?? 1) - 1) > 1e-3)) keys.push('size');
  if (has((p) => Math.abs(p.rot ?? 0) > 1e-4)) keys.push('turn');
  if (has((p) => Math.abs((p.sx ?? 1) - 1) > 1e-3 || Math.abs((p.sy ?? 1) - 1) > 1e-3)) keys.push('depth');
  if (has((p) => (p.blur ?? 0) > 1e-3)) keys.push('blur');
  if (has((p) => Math.abs(p.spacing ?? 0) > 1e-3)) keys.push('spread');
  if (has((p) => (p.glow ?? 0) > 1e-3)) keys.push('glow');
  if (has((p) => (p.rgb ?? 0) > 1e-3)) keys.push('split');
  const stepped = kind === 'in' ? LETTER_INS.has(id as TextIn) && id !== 'typewriter' && id !== 'words'
    : kind === 'out' ? LETTER_OUTS.has(id as TextOut) && id !== 'wordsout' && id !== 'untype'
    : UNIT_LOOPS.has(id as TextLoop) && id !== 'wordmark' && id !== 'marker';
  if (stepped) keys.push('step');
  return keys;
};

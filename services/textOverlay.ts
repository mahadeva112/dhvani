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
import { DEFAULT_MOTION_SETTINGS, frameMs, letterAt, lettersMoveAt, playFor, presetById, wholeAt, type MotionSettings, type Played } from './motion/play.ts';
import { normalizeBezier } from './captionStyle.ts';
import { drawLottie, normalizeLottie, type TextLottie } from './lottieLayer.ts';
import { decoFrameKey, paintBackdrop, paintDecoBack, paintLetterbox, paintParticles, paintPicture, paintSweep } from './textDeco.ts';
import { applyCase, gradientFill, normalizeShade, paintBox, paintOver, paintUnder, paintUnderline, runBox, setTextSpacing, wrapLines, type ShadeLayers, type TextShade } from './textShade.ts';

export type TextEffect = 'plain' | 'gold' | 'neon' | 'outline' | 'shadow' | 'box' | 'glow' | 'extrude' | 'gradient' | 'echo' | 'split' | 'deep' | 'fire' | 'water';
/** Effects that move by themselves (flames, running water): drawn afresh every frame. */
export const LIVE_EFFECTS = new Set<TextEffect>(['fire', 'water']);
export type TextIn =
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
  | 'swing'
  | 'drift'
  | 'mask'
  | 'whip'
  | 'whipleft'
  | 'flip'
  | 'flipup'
  | 'turn3d';
export type TextOut = 'none' | 'fade' | 'dropout' | 'riseout' | 'slideout' | 'slideoutleft' | 'zoomout' | 'blurout' | 'punchout' | 'lettersout' | 'wordsout' | 'untype';
export type TextLoop = 'none' | 'pulse' | 'float' | 'glow' | 'breathe' | 'shake' | 'wave' | 'flicker' | 'wiggle' | 'spin3d' | 'sway3d';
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
  /** A Lottie animation drawn at its place, `size` × 3 % of the picture tall (services/lottieLayer.ts). */
  lottie?: TextLottie;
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

/** A text as it stands at timeline time `t`: its x and y where its keyframes have it then. */
export const textPlacedAt = <T extends Pick<TextItem, 'x' | 'y' | 'start' | 'keys'>>(item: T, t: number): T =>
  item.keys?.x || item.keys?.y ? { ...item, x: textKeyAt(item.keys.x, t - item.start, item.x), y: textKeyAt(item.keys.y, t - item.start, item.y) } : item;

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
  { id: 'swing', label: 'Soft swing', family: 'Elegant' },
  { id: 'drift', label: 'Title drift', family: 'Elegant' },
  { id: 'mask', label: 'Mask rise', family: 'Elegant' },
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
];

/** One turn of each loop, in seconds at speed 1. */
export const LOOP_PERIOD: Record<TextLoop, number> = { none: 1, pulse: 1.3, float: 2, glow: 1.6, breathe: 2.6, shake: 0.5, wave: 1.2, flicker: 1.8, wiggle: 0.9, spin3d: 2.4, sway3d: 3 };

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
      return {
        id: String(r.id),
        text: typeof r.text === 'string' ? r.text : '',
        sub: typeof r.sub === 'string' ? r.sub : '',
        title: titles.has(r.title as string) ? (r.title as TextTitle) : 'none',
        start,
        end: Math.max(start + 0.2, num(r.end, 0, 1e6, start + 3)),
        x: num(r.x, 0, 1, 0.5),
        y: num(r.y, 0, 1, 0.2),
        size: num(r.size, 2, 30, 8),
        font: typeof r.font === 'string' && r.font.trim() ? r.font : 'Nirmala UI',
        bold: typeof r.bold === 'boolean' ? r.bold : true,
        color: typeof r.color === 'string' && HEX.test(r.color) ? r.color : '#ffffff',
        accent: typeof r.accent === 'string' && HEX.test(r.accent) ? r.accent : '#000000',
        effect: effects.has(r.effect as TextEffect) ? (r.effect as TextEffect) : 'plain',
        animIn: ins.has(r.animIn as TextIn) ? (r.animIn as TextIn) : 'none',
        animOut: outs.has(r.animOut as TextOut) ? (r.animOut as TextOut) : 'none',
        loop: loops.has(r.loop as TextLoop) ? (r.loop as TextLoop) : 'none',
        animSeconds,
        outSeconds: num(r.outSeconds, 0.1, 1.5, animSeconds),
        loopSpeed: num(r.loopSpeed, 0.25, 3, 1),
        behind: r.behind === true,
        edge: num(r.edge, 0, 1, 0.3),
        grow: num(r.grow, -1, 1, 0),
        ...(typeof r.preset === 'string' && presetById(r.preset) ? { preset: presetById(r.preset)!.id } : {}),
        ...(normalizeTune(r.tune) ? { tune: normalizeTune(r.tune) } : {}),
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
        ...(normalizeCopy(r.copy) ? { copy: normalizeCopy(r.copy) } : {}),
        ...(normalizeTextKeys(r.keys) ? { keys: normalizeTextKeys(r.keys) } : {}),
        ...(normalizeLottie(r.lottie) ? { lottie: normalizeLottie(r.lottie) } : {}),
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
export const textMotion = (item: Timing, t: number): Required<TextMotion> => {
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
 * What a text with a MotionCaption animation looks like at `ms`, as a key: the
 * same key, the same picture. In a still stretch it is that stretch's start.
 */
export const textFrameKey = (item: TextItem, ms: number): string => {
  const played = textPlay(item);
  const decos = textDecos(item);
  return (
    (played ? `m${Math.round(frameMs(played, ms, Math.max(1, graphemes(item.text).length)))}` : '') +
    (decos ? decoFrameKey(decos, ms, (item.end - item.start) * 1000) : '') +
    // Words coming one at a time, or keyframes: a new picture every frame (30 a second).
    (textKinetic(item) || item.keys ? `k${Math.round(ms / (1000 / 30))}` : '')
  );
};

/** A plain text with a plate or shapes of its own: drawn even with no words (a shade band, a bar). */
export const hasShape = (item: Pick<TextItem, 'title' | 'shade'> & { lottie?: TextLottie }) =>
  Boolean(item.lottie) || ((!item.title || item.title === 'none') && Boolean(item.shade?.backdrop?.on || item.shade?.deco?.length || item.shade?.picture?.on));

/** A plain text's shapes (a ready-made title draws its own). */
export const textDecos = (item: TextItem) => (item.title && item.title !== 'none' ? undefined : item.shade?.deco?.length ? item.shade.deco : undefined);

/** A text's MotionCaption animation timed to it, with its own tune; null on a ready-made title or with none. */
export const textPlay = (item: TextItem): Played | null =>
  item.preset && (!item.title || item.title === 'none') ? playFor(item.preset, item.text, (item.end - item.start) * 1000, { ...DEFAULT_MOTION_SETTINGS, ...item.tune }) : null;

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
  if (Seg) return [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  return Array.from(text);
};

/** The text a typewriter shows at `share` of its coming in: whole letters, the rest still to come. */
export const typedText = (text: string, share: number) => {
  const letters = graphemes(text);
  return letters.slice(0, Math.round(clamp01(share) * letters.length)).join('');
};

/* ---------- motion: each motion is a pose at a share of its time ---------- */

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
});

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

/** The whole block coming in, at `p` of its time (letter by letter ones move letters instead: see unitIn). */
export const inPose = (id: TextIn, p: number): Partial<Pose> => {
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
    default:
      return {};
  }
};

/** The whole block going, at `q` of its time. */
export const outPose = (id: TextOut, q: number): Partial<Pose> => {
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
    // A full turn round its upright middle: it shows its back as a mirror, as a sign spinning on a pole does.
    case 'spin3d':
      return { sx: Math.cos(turn) || 0.0001 };
    case 'sway3d':
      return { sx: 0.82 + 0.18 * Math.cos(turn), rot: 0.03 * s };
    default:
      return {};
  }
};

/** Letter (or word) `k` of `n` coming in, at `p` of the whole coming in: each starts in turn. */
const unitIn = (id: TextIn, p: number, k: number, n: number): Partial<Pose> => {
  if (id === 'typewriter' || id === 'words') return { alpha: k < Math.round(clamp01(p) * n) ? 1 : 0 };
  const local = n <= 1 ? p : clamp01((p - (k / n) * 0.6) / 0.4);
  const e = easeOut(local);
  if (id === 'cascade') return { dy: -(1 - e), alpha: e };
  if (id === 'lrise') return { dy: (1 - e) * 0.9, alpha: e };
  if (id === 'lzoom') return { scale: Math.max(0.001, easeOutBack(local)), alpha: Math.min(1, local * 3) };
  return {};
};

/** Letter (or word) `k` of `n` going, at `q` of the whole going. */
const unitOut = (id: TextOut, q: number, k: number, n: number): Partial<Pose> => {
  if (id === 'wordsout') return { alpha: k < Math.round(clamp01(q) * n) ? 0 : 1 };
  // Typed away from the end: the last letters go first.
  if (id === 'untype') return { alpha: k < n - Math.round(clamp01(q) * n) ? 1 : 0 };
  if (id === 'lettersout') {
    const local = n <= 1 ? q : clamp01((q - (k / n) * 0.5) / 0.5);
    return { dy: -easeIn(local), alpha: 1 - local };
  }
  return {};
};

/** Letter `k` in a wave at `phase`. */
const unitLoop = (id: TextLoop, phase: number, k: number): Partial<Pose> =>
  id === 'wave' ? { dy: -0.22 * Math.max(0, Math.sin(2 * Math.PI * (phase - k * 0.08))) } : {};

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
        ? { on: true, color: item.accent, opacity: 1, round: 0.15, padX: 0.35, padY: 0.12, cover: 'block', border: 0, borderColor: '#ffffff' }
        : { on: false, color: '#000000', opacity: 0.6, round: 0.15, padX: 0.35, padY: 0.12, cover: 'block', border: 0, borderColor: '#ffffff' }),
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
const paintRun = (ctx: CanvasRenderingContext2D, item: TextItem, text: string, x: number, y: number, fontPx: number) => {
  ctx.save();
  const own = ownLayers(item);
  if (own) paintUnder(ctx, text, x, y, fontPx, own);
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
      ctx.shadowBlur = fontPx * 0.15;
      ctx.shadowOffsetY = fontPx * 0.05;
      ctx.lineJoin = 'round';
      ctx.lineWidth = fontPx * 0.05;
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
        ctx.shadowBlur = fontPx * blur;
        ctx.fillText(text, x, y);
      }
      break;
    }
    case 'outline': {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.5, fontPx * 0.06);
      ctx.strokeStyle = item.accent;
      ctx.strokeText(text, x, y);
      break;
    }
    case 'shadow': {
      ctx.fillStyle = item.accent;
      ctx.fillText(text, x + fontPx * 0.07, y + fontPx * 0.07);
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'glow': {
      ctx.shadowColor = item.accent;
      ctx.shadowBlur = fontPx * 0.4;
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'extrude': {
      ctx.fillStyle = item.accent;
      const depth = Math.max(2, Math.round(fontPx * 0.07));
      for (let k = depth; k > 0; k--) ctx.fillText(text, x + k, y + k);
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'gradient': {
      // The text colour at the top running into the effect colour at the bottom.
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = fontPx * 0.12;
      ctx.shadowOffsetY = fontPx * 0.03;
      ctx.fillStyle = blend(ctx, 0, y - fontPx * 0.5, 0, y + fontPx * 0.5, [item.color, item.accent]);
      ctx.fillText(text, x, y);
      break;
    }
    case 'echo': {
      // Outlines of the word stacked above it, fainter each step, then the word itself.
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.2, fontPx * 0.025);
      ctx.strokeStyle = item.accent;
      for (let k = 4; k >= 1; k--) {
        ctx.globalAlpha = 0.85 - k * 0.17;
        ctx.strokeText(text, x, y - k * fontPx * 0.22);
      }
      ctx.globalAlpha = 1;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = fontPx * 0.1;
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
      break;
    }
    case 'split': {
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
      const depth = Math.max(4, Math.round(fontPx * 0.16));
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
        ctx.shadowBlur = fontPx * 0.12;
      }
      ctx.fillStyle = face;
      ctx.fillText(text, x, y);
    }
  }
  ctx.shadowColor = 'transparent';
  if (own) paintOver(ctx, text, x, y, fontPx, own);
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
  /** Draws the block with its centre at cx, cy; units (letters) each get their own pose from `unit`. */
  paint: (cx: number, cy: number, glow: number, unit: ((k: number, n: number, word: number, words: number) => Pose) | null) => void;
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
    pad = (frame.pad ?? 0) * basePx;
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
    paint: (cx, cy, glow, unit) => {
      ctx.font = fontOf(item, fontPx);
      ctx.textBaseline = 'middle';
      const top = textTop(cy);
      const box = sh.box;
      if (box) {
        if (box.on) {
          const px = box.padX * fontPx;
          const py = box.padY * fontPx;
          if (box.cover === 'line')
            widths.forEach((lw, n) => {
              if (!lines[n].trim()) return;
              const y = top + lineHeight * (n + 0.5);
              paintBox(ctx, lineLeft(cx, lw) - px, y - fontPx / 2 - py, lw + px * 2, fontPx + py * 2, fontPx, box);
            });
          else if (box.cover === 'strip') paintBox(ctx, 0, (frame?.h ? cy - boxH / 2 : top) - py, width, (frame?.h ? boxH : h) + py * 2, fontPx, { ...box, round: 0 });
          else if (frame) paintBox(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, fontPx, box);
          else paintBox(ctx, cx - w / 2 - px, top - py, w + px * 2, h + py * 2, fontPx, box);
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
      const all = lines.map((line) => graphemes(line));
      const letters = all.reduce((n, l) => n + l.filter((g) => g.trim()).length, 0);
      const words = lines.reduce((n, l) => n + l.split(/\s+/).filter(Boolean).length, 0);
      let k = 0;
      let word = -1;
      all.forEach((units, n) => {
        const y = top + lineHeight * (n + 0.5);
        const x = lineLeft(cx, widths[n]);
        let prefix = '';
        let wasSpace = true;
        units.forEach((g) => {
          const at = x + ctx.measureText(prefix).width;
          prefix += g;
          if (!g.trim()) {
            wasSpace = true;
            return;
          }
          if (wasSpace) word++;
          wasSpace = false;
          const pose = unit(k++, letters, word, words);
          if (pose.alpha <= 0.001) return;
          const gw = ctx.measureText(g).width;
          ctx.save();
          ctx.globalAlpha *= pose.alpha;
          ctx.translate(at + gw / 2 + pose.dx * fontPx, y + pose.dy * fontPx);
          ctx.scale(pose.scale, pose.scale * pose.squash);
          paintRun(ctx, item, g, -gw / 2, 0, fontPx);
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
    paint: (cx, cy, glow, unit) => {
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      let y0 = cy - h / 2;
      const box = sh.box;
      if (box?.on) {
        const px = box.padX * fontPx;
        const py = box.padY * fontPx;
        if (box.cover === 'line') {
          let yy = y0;
          for (const l of laid) {
            if (l.items.length) paintBox(ctx, lineLeft(cx, l.lw) - px, yy + (l.lh - l.lh / lineShare) / 2 - py, l.lw + px * 2, l.lh / lineShare + py * 2, fontPx, box);
            yy += l.lh;
          }
        } else if (box.cover === 'strip') paintBox(ctx, 0, y0 - py, width, h + py * 2, fontPx, { ...box, round: 0 });
        else paintBox(ctx, cx - w / 2 - px, y0 - py, w + px * 2, h + py * 2, fontPx, box);
      } else if (!box && item.effect === 'box') {
        ctx.save();
        ctx.fillStyle = item.accent;
        roundRect(ctx, cx - w / 2 - fontPx * 0.35, y0 - fontPx * 0.12, w + fontPx * 0.7, h + fontPx * 0.24, fontPx * 0.15);
        ctx.restore();
      }
      let k = 0;
      const letters = lines.reduce((n, l) => n + l.reduce((m, w) => m + graphemes(w.word).length, 0), 0);
      const outerFilter = ctx.filter && ctx.filter !== 'none' ? ctx.filter : '';
      for (const l of laid) {
        const y = y0 + l.lh / 2;
        let x = lineLeft(cx, l.lw);
        for (const it of l.items) {
          const look = looks[it.index] ?? {};
          const own: TextItem = {
            ...item,
            color: look.color ?? item.color,
            accent: look.accent ?? item.accent,
            effect: look.effect ?? item.effect,
            ...(look.font ? { font: look.font } : {}),
          };
          const units = graphemes(it.word);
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
            ctx.fillStyle = look.box;
            roundRect(ctx, left - it.px * 0.25, -it.px * 0.62, it.raw + it.px * 0.5, it.px * 1.24, it.px * 0.12);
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
              let pose = unit ? unit(k, letters, it.index, total) : still();
              k++;
              if (letterIn) pose = merge(pose, unitIn(letterIn, p, gi, units.length));
              if (pose.alpha <= 0.001) return;
              const gw = ctx.measureText(g).width;
              ctx.save();
              ctx.globalAlpha *= pose.alpha;
              ctx.translate(at + gw / 2 + pose.dx * fontPx, pose.dy * fontPx);
              ctx.scale(pose.scale, pose.scale * pose.squash);
              glowPass(g, -gw / 2);
              paintRun(ctx, own, g, -gw / 2, 0, it.px);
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

/** A ready-made title's shapes and text at a font height of `f`. */
const titleShape = (ctx: CanvasRenderingContext2D, item: TextItem, f: number): Omit<Layout, 'fontPx'> => {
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
    ctx.shadowBlur = f * blur;
    ctx.shadowOffsetY = f * 0.04;
    draw();
    ctx.restore();
  };
  switch (item.title) {
    case 'lowerThird': {
      const b = f * 0.58;
      const bar = f * 0.32;
      const padL = f * 0.55;
      const padR = f * 0.7;
      const padT = f * 0.35;
      const gap = f * 0.15;
      const tw = Math.max(mw(text, f), sub ? mw(sub, b, 600) : 0);
      const h = padT + f * 1.05 + (sub ? gap + b * 1.1 : 0) + f * 0.4;
      const w = bar + padL + tw + padR;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, y0, bar, h);
          ctx.fillStyle = 'rgba(10,12,20,0.88)';
          ctx.fillRect(x0 + bar, y0, w - bar, h);
          write(text, x0 + bar + padL, y0 + padT + f * 0.52, f, item.color);
          if (sub) write(sub, x0 + bar + padL, y0 + padT + f * 1.05 + gap + b * 0.55, b, item.accent, 'left', 600);
        },
      };
    }
    case 'cleanName': {
      const b = f * 0.55;
      const tw = mw(text, f);
      const w = Math.max(tw, sub ? mw(sub, b, 500) : 0);
      const h = f * 1.1 + f * 0.3 + (sub ? b * 1.3 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          shadowed(() => write(text, x0, y0 + f * 0.55, f, item.color));
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, y0 + f * 1.12, Math.max(f * 1.5, tw * 0.45), f * 0.08);
          if (sub) shadowed(() => write(sub, x0, y0 + f * 1.4 + b * 0.65, b, '#e2e8f0', 'left', 500));
        },
      };
    }
    case 'nameTag': {
      const dot = f * 0.2;
      const padX = f * 0.65;
      const tw = mw(text, f);
      const h = f * 1.6;
      const w = padX + dot * 2 + f * 0.4 + tw + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = item.accent;
          roundRect(ctx, x0, cy - h / 2, w, h, h / 2);
          ctx.restore();
          ctx.fillStyle = '#7c3aed';
          ctx.beginPath();
          ctx.arc(x0 + padX + dot, cy, dot, 0, Math.PI * 2);
          ctx.fill();
          write(text, x0 + padX + dot * 2 + f * 0.4, cy, f, item.color);
        },
      };
    }
    case 'bigTitle': {
      const lines = item.text.split('\n');
      const w = Math.max(1, ...lines.map((l) => mw(l, f, 900)));
      const h = lines.length * f * 1.15 + f * 0.3;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          lines.forEach((line, n) => shadowed(() => write(line, cx, y0 + f * 1.15 * (n + 0.5), f, item.color, 'center', 900), 0.25));
          ctx.fillStyle = item.accent;
          const uw = Math.min(w, f * 2.4);
          ctx.fillRect(cx - uw / 2, y0 + lines.length * f * 1.15 + f * 0.12, uw, f * 0.1);
        },
      };
    }
    case 'chapter': {
      const b = f * 0.45;
      ctx.save();
      setSpacing(ctx, b * 0.3, sub);
      const sw = sub ? mw(sub, b, 700) : 0;
      ctx.restore();
      const w = Math.max(mw(text, f), sw);
      const h = (sub ? b * 1.6 : 0) + f * 1.15;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          if (sub) {
            ctx.save();
            setSpacing(ctx, b * 0.3, sub);
            shadowed(() => write(sub, x0, y0 + b * 0.6, b, item.accent, 'left', 700));
            ctx.restore();
          }
          shadowed(() => write(text, x0, y0 + (sub ? b * 1.6 : 0) + f * 0.58, f, item.color), 0.2);
        },
      };
    }
    case 'quote': {
      const b = f * 0.55;
      const mark = f * 2.2;
      const w = Math.max(mw(text, f, 600, true), sub ? mw(`— ${sub}`, b, 500) : 0, f);
      const h = mark * 0.55 + f * 1.2 + (sub ? b * 1.6 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          write('“', cx, y0 + mark * 0.42, mark, item.accent, 'center', 900);
          shadowed(() => write(text, cx, y0 + mark * 0.55 + f * 0.6, f, item.color, 'center', 600, true));
          if (sub) shadowed(() => write(`— ${sub}`, cx, y0 + mark * 0.55 + f * 1.2 + b * 0.8, b, '#e2e8f0', 'center', 500));
        },
      };
    }
    case 'location': {
      const icon = f * 1.1;
      const padX = f * 0.6;
      const h = f * 1.65;
      const w = padX + icon + f * 0.35 + mw(text, f, 700) + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          roundRect(ctx, x0, cy - h / 2, w, h, f * 0.35);
          drawIcon(ctx, 'pin', x0 + padX, cy - icon / 2, icon, item.accent);
          write(text, x0 + padX + icon + f * 0.35, cy, f, item.color, 'left', 700);
        },
      };
    }
    case 'breaking': {
      const lb = f * 0.85;
      ctx.save();
      setSpacing(ctx, lb * 0.08, sub);
      const lw = sub ? mw(sub, lb, 800) : 0;
      ctx.restore();
      const pad = f * 0.7;
      const h = f * 1.8;
      const left = sub ? lw + pad * 2 : 0;
      const w = left + pad + mw(text, f, 600) + pad;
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
            write(sub, x0 + pad, cy, lb, '#ffffff', 'left', 800);
            ctx.restore();
          }
          ctx.fillStyle = 'rgba(255,255,255,0.94)';
          ctx.fillRect(x0 + left, y0, w - left, h);
          write(text, x0 + left + pad, cy, f, item.color, 'left', 600);
        },
      };
    }
    case 'subscribe': {
      const padX = f * 0.85;
      const bh = f * 1.75;
      const bw = padX + mw(text, f, 800) + padX;
      const icon = f * 1.35;
      const w = bw + f * 0.4 + icon;
      return {
        w,
        h: bh,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = item.accent;
          roundRect(ctx, x0, cy - bh / 2, bw, bh, f * 0.35);
          ctx.restore();
          write(text, x0 + bw / 2, cy, f, item.color, 'center', 800);
          shadowed(() => drawIcon(ctx, 'bell', x0 + bw + f * 0.4, cy - icon / 2, icon, '#ffffff'));
        },
      };
    }
    case 'likeShare': {
      const d = f * 1.9;
      const gap = f * 0.35;
      const tw = text.trim() ? mw(text, f, 700) : 0;
      const w = d * 2 + gap + (tw ? gap * 1.5 + tw : 0);
      return {
        w,
        h: d,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          [item.accent, '#16a34a'].forEach((color, n) => {
            const ox = x0 + n * (d + gap);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(ox + d / 2, cy, d / 2, 0, Math.PI * 2);
            ctx.fill();
            drawIcon(ctx, n ? 'share' : 'thumb', ox + d * 0.24, cy - d * 0.26, d * 0.52, '#ffffff');
          });
          if (tw) shadowed(() => write(text, x0 + d * 2 + gap * 2.5, cy, f, item.color, 'left', 700));
        },
      };
    }
    case 'hook': {
      const lines = item.text.split('\n');
      const padX = f * 0.4;
      const lh = f * 1.35;
      const w = Math.max(1, ...lines.map((l) => mw(l, f, 900))) + padX * 2;
      const h = lines.length * lh;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          lines.forEach((line, n) => {
            const lw = mw(line, f, 900) + padX * 2;
            ctx.fillStyle = item.accent;
            roundRect(ctx, cx - lw / 2, y0 + n * lh + f * 0.05, lw, lh - f * 0.1, f * 0.15);
            write(line, cx, y0 + lh * (n + 0.5), f, item.color, 'center', 900);
          });
        },
      };
    }
    case 'keyword': {
      const tw = mw(`${text} `, f, 800);
      const w = tw + (sub ? mw(sub, f, 900) : 0);
      const h = f * 1.25;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          shadowed(() => {
            write(`${text} `, x0, cy, f, item.color, 'left', 800);
            if (sub) write(sub, x0 + tw, cy, f, item.accent, 'left', 900);
          }, 0.25);
        },
      };
    }
    case 'bigStat': {
      const big = f * 2.3;
      const b = f * 0.7;
      const w = Math.max(mw(text, big, 900), sub ? mw(sub, b, 500) : 0);
      const h = big * 1.05 + (sub ? b * 1.4 : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          shadowed(() => write(text, x0, y0 + big * 0.52, big, item.accent, 'left', 900), 0.2);
          if (sub) shadowed(() => write(sub, x0, y0 + big * 1.05 + b * 0.6, b, item.color, 'left', 500));
        },
      };
    }
    case 'step': {
      const d = f * 1.7;
      const gap = f * 0.5;
      const w = d + gap + mw(text, f, 700);
      return {
        w,
        h: d,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = item.accent;
          ctx.beginPath();
          ctx.arc(x0 + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          write(sub || '1', x0 + d / 2, cy, f * 0.85, '#ffffff', 'center', 800);
          shadowed(() => write(text, x0 + d + gap, cy, f, item.color, 'left', 700));
        },
      };
    }
    case 'tip': {
      const icon = f * 1.15;
      const padX = f * 0.7;
      const h = f * 1.75;
      const w = padX + icon + f * 0.4 + mw(text, f, 700) + padX;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = item.accent;
          roundRect(ctx, x0, cy - h / 2, w, h, f * 0.4);
          drawIcon(ctx, 'bulb', x0 + padX, cy - icon / 2, icon, '#b45309');
          write(text, x0 + padX + icon + f * 0.4, cy, f, item.color, 'left', 700);
        },
      };
    }
    case 'price': {
      const big = f * 1.2;
      const b = f * 0.5;
      const padX = f * 0.7;
      const iw = Math.max(mw(text, big, 900), sub ? mw(sub, b, 600) : 0);
      const w = iw + padX * 2;
      const h = f * 0.4 + big * 1.05 + (sub ? b * 1.3 : 0) + f * 0.3;
      return {
        w,
        h,
        paint: (cx, cy) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-0.07);
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = f * 0.35;
          ctx.fillStyle = item.accent;
          roundRect(ctx, -w / 2, -h / 2, w, h, f * 0.3);
          ctx.shadowColor = 'transparent';
          write(text, 0, -h / 2 + f * 0.4 + big * 0.52, big, item.color, 'center', 900);
          if (sub) write(sub, 0, -h / 2 + f * 0.4 + big * 1.05 + b * 0.6, b, item.color, 'center', 600);
          ctx.restore();
        },
      };
    }
    case 'dateLine': {
      const bar = f * 0.22;
      ctx.save();
      setSpacing(ctx, f * 0.12, text);
      const tw = mw(text, f, 600);
      ctx.restore();
      const w = bar + f * 0.55 + tw;
      const h = f * 1.3;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.fillStyle = item.accent;
          ctx.fillRect(x0, cy - h / 2, bar, h);
          ctx.save();
          setSpacing(ctx, f * 0.12, text);
          shadowed(() => write(text, x0 + bar + f * 0.55, cy, f, item.color, 'left', 600));
          ctx.restore();
        },
      };
    }
    case 'ltGradient': {
      // A bar running from the title colour into its neighbour on the wheel; the second line on a dark strip under it.
      const b = f * 0.55;
      const padX = f * 0.6;
      const nh = f * 1.5;
      const sh = sub ? b * 1.75 : 0;
      const nw = mw(text, f, 800) + padX * 2;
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
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = blend(ctx, x0, 0, x0 + nw, 0, [item.accent, shiftColor(item.accent, 55)]);
          roundRect(ctx, x0, y0, nw, nh, f * 0.16);
          ctx.restore();
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(x0 + f * 0.16, y0 + f * 0.08, nw - f * 0.32, f * 0.05);
          write(text, x0 + padX, y0 + nh / 2, f, item.color, 'left', 800);
          if (sub) {
            ctx.fillStyle = 'rgba(12,12,20,0.88)';
            roundRect(ctx, x0, y0 + nh, sw, sh, f * 0.1);
            write(sub, x0 + padX, y0 + nh + sh / 2, b, '#f1f5f9', 'left', 600);
          }
        },
      };
    }
    case 'ltRibbon': {
      // Two slanted blocks: the name on the title colour, the second line on a darker turn of it, set in.
      const b = f * 0.55;
      const k = f * 0.4;
      const padX = f * 0.55;
      const nw = mw(text, f, 800) + padX * 2 + k;
      const nh = f * 1.45;
      const sw = sub ? mw(sub, b, 600) + padX * 2 + k : 0;
      const sh = sub ? b * 1.8 : 0;
      const off = f * 0.7;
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
            const sy = y0 + nh - f * 0.02;
            const kk = k * (sh / nh);
            poly(ctx, [[sx + kk, sy], [sx + sw, sy], [sx + sw - kk, sy + sh], [sx, sy + sh]], shiftColor(item.accent, -40, -0.14));
            write(sub, sx + sw / 2, sy + sh / 2, b, '#ffffff', 'center', 600);
          }
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.25;
          poly(ctx, [[x0 + k, y0], [x0 + nw, y0], [x0 + nw - k, y0 + nh], [x0, y0 + nh]], blend(ctx, x0, 0, x0 + nw, 0, [item.accent, shiftColor(item.accent, 25, 0.06)]));
          ctx.restore();
          write(text, x0 + nw / 2, y0 + nh / 2, f, item.color, 'center', 800);
        },
      };
    }
    case 'ltPill': {
      // A round pill in a colour blend, the name's first letter in a white circle at its start.
      const b = f * 0.5;
      const h = f * (sub ? 2.3 : 1.8);
      const pad = f * 0.2;
      const d = h - pad * 2;
      const tw = Math.max(mw(text, f, 800), sub ? mw(sub, b, 500) : 0);
      const w = pad + d + f * 0.45 + tw + f * 0.85;
      const first = graphemes(text.trim())[0] ?? '';
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = blend(ctx, x0, 0, x0 + w, 0, [item.accent, shiftColor(item.accent, 40, 0.05)]);
          roundRect(ctx, x0, cy - h / 2, w, h, h / 2);
          ctx.restore();
          ctx.fillStyle = 'rgba(255,255,255,0.96)';
          ctx.beginPath();
          ctx.arc(x0 + pad + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          if (first) write(first, x0 + pad + d / 2, cy, d * 0.5, item.accent, 'center', 900);
          const tx = x0 + pad + d + f * 0.45;
          write(text, tx, sub ? cy - f * 0.32 : cy, f, item.color, 'left', 800);
          if (sub) write(sub, tx, cy + f * 0.55, b, 'rgba(255,255,255,0.88)', 'left', 500);
        },
      };
    }
    case 'ltGlass': {
      // A see-through dark card with a thin light edge and a glowing colour stripe.
      const b = f * 0.55;
      const padX = f * 0.65;
      const stripe = f * 0.16;
      const tw = Math.max(mw(text, f, 700), sub ? mw(sub, b, 600) : 0);
      const w = f * 0.3 + stripe + padX + tw + padX;
      const h = f * 0.4 + f * 1.15 + (sub ? b * 1.5 : 0) + f * 0.35;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = f * 0.4;
          ctx.fillStyle = 'rgba(15,23,42,0.6)';
          roundRect(ctx, x0, y0, w, h, f * 0.3);
          ctx.restore();
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = Math.max(1, f * 0.03);
          roundPath(ctx, x0, y0, w, h, f * 0.3);
          ctx.stroke();
          ctx.save();
          ctx.shadowColor = item.accent;
          ctx.shadowBlur = f * 0.35;
          ctx.fillStyle = blend(ctx, 0, y0, 0, y0 + h, [item.accent, shiftColor(item.accent, 60)]);
          roundRect(ctx, x0 + f * 0.3, y0 + f * 0.32, stripe, h - f * 0.64, stripe / 2);
          ctx.restore();
          const tx = x0 + f * 0.3 + stripe + padX;
          write(text, tx, y0 + f * 0.4 + f * 0.57, f, item.color, 'left', 700);
          if (sub) write(sub, tx, y0 + f * 0.4 + f * 1.15 + b * 0.7, b, shiftColor(item.accent, 0, 0.12), 'left', 600);
        },
      };
    }
    case 'ltStripes': {
      // Three colour stripes (the colour and two turns of it), then the name with no box.
      const b = f * 0.55;
      const s = f * 0.14;
      const gap = f * 0.09;
      const lead = s * 3 + gap * 2 + f * 0.45;
      const tw = Math.max(mw(text, f, 900), sub ? mw(sub, b, 600) : 0);
      const h = f * 1.15 + (sub ? b * 1.5 : 0);
      const w = lead + tw;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          [0, 35, 70].forEach((deg, n) => {
            ctx.fillStyle = shiftColor(item.accent, deg);
            roundRect(ctx, x0 + n * (s + gap), y0 + f * 0.08 * n, s, h - f * 0.08 * n, s / 2);
          });
          shadowed(() => write(text, x0 + lead, y0 + f * 0.58, f, item.color, 'left', 900), 0.25);
          if (sub) shadowed(() => write(sub, x0 + lead, y0 + f * 1.15 + b * 0.7, b, item.accent, 'left', 600), 0.25);
        },
      };
    }
    case 'ltBand': {
      // A wide colour band with the name, a dark band under it with the second line spaced out, a colour square to end it.
      const b = f * 0.5;
      const padX = f * 0.7;
      const nh = f * 1.5;
      const sh = sub ? b * 1.9 : 0;
      const nw = mw(text, f, 800) + padX * 2;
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
          ctx.fillRect(x0, y0, w, Math.max(1, f * 0.05));
          write(text, x0 + padX, y0 + nh / 2, f, item.color, 'left', 800);
          if (sub) {
            ctx.fillStyle = '#0b0f19';
            ctx.fillRect(x0, y0 + nh, sw, sh);
            ctx.fillStyle = shiftColor(item.accent, 30, 0.1);
            ctx.fillRect(x0 + sw, y0 + nh, cap, sh);
            ctx.save();
            setSpacing(ctx, b * 0.16, sub);
            write(sub, x0 + padX, y0 + nh + sh / 2, b, '#ffffff', 'left', 700);
            ctx.restore();
          }
        },
      };
    }
    case 'ltSocial': {
      // A white pill with a round colour-blend badge and an @, the handle and a line under it.
      const b = f * 0.5;
      const h = f * (sub ? 2.2 : 1.7);
      const pad = f * 0.2;
      const d = h - pad * 2;
      const tw = Math.max(mw(text, f, 800), sub ? mw(sub, b, 500) : 0);
      const w = pad + d + f * 0.4 + tw + f * 0.8;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = '#ffffff';
          roundRect(ctx, x0, cy - h / 2, w, h, h / 2);
          ctx.restore();
          const bx = x0 + pad;
          ctx.fillStyle = blend(ctx, bx, cy + d / 2, bx + d, cy - d / 2, [shiftColor(item.accent, -50, 0.08), item.accent, shiftColor(item.accent, 50)]);
          ctx.beginPath();
          ctx.arc(bx + d / 2, cy, d / 2, 0, Math.PI * 2);
          ctx.fill();
          write('@', bx + d / 2, cy - d * 0.03, d * 0.55, '#ffffff', 'center', 800);
          const tx = bx + d + f * 0.4;
          write(text, tx, sub ? cy - f * 0.3 : cy, f, item.color, 'left', 800);
          if (sub) write(sub, tx, cy + f * 0.52, b, '#64748b', 'left', 500);
        },
      };
    }
    case 'ltTwoLang': {
      // The name in two languages side by side on a dark box, a colour bar between, a colour line under.
      const b = f * 0.9;
      const padX = f * 0.6;
      const bar = f * 0.12;
      const gap = f * 0.5;
      const nw = mw(text, f, 800);
      const sw = sub ? mw(sub, b, 700) : 0;
      const w = padX + nw + (sub ? gap + bar + gap + sw : 0) + padX;
      const h = f * 1.75;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.4)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = 'rgba(14,12,26,0.88)';
          roundRect(ctx, x0, y0, w, h, f * 0.18);
          ctx.restore();
          ctx.fillStyle = blend(ctx, x0, 0, x0 + w, 0, [item.accent, shiftColor(item.accent, 45), shiftColor(item.accent, 90)]);
          ctx.fillRect(x0 + f * 0.18, y0 + h - f * 0.1, w - f * 0.36, f * 0.1);
          write(text, x0 + padX, cy - f * 0.03, f, item.color, 'left', 800);
          if (sub) {
            const bx = x0 + padX + nw + gap;
            ctx.fillStyle = blend(ctx, 0, y0 + f * 0.35, 0, y0 + h - f * 0.35, [item.accent, shiftColor(item.accent, 45)]);
            ctx.fillRect(bx, y0 + f * 0.35, bar, h - f * 0.7);
            write(sub, bx + bar + gap, cy - f * 0.03, b, shiftColor(item.accent, 0, 0.18), 'left', 700);
          }
        },
      };
    }
    case 'ltCorner': {
      // A white card with colour corners cut in at top left and bottom right.
      const b = f * 0.55;
      const padX = f * 0.75;
      const tri = f * 1.05;
      const tw = Math.max(mw(text, f, 800), sub ? mw(sub, b, 600) : 0);
      const w = tw + padX * 2;
      const h = f * 0.4 + f * 1.1 + (sub ? b * 1.45 : 0) + f * 0.4;
      return {
        w,
        h,
        paint: (cx, cy) => {
          const x0 = cx - w / 2;
          const y0 = cy - h / 2;
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.3;
          ctx.fillStyle = 'rgba(255,255,255,0.97)';
          ctx.fillRect(x0, y0, w, h);
          ctx.restore();
          poly(ctx, [[x0, y0], [x0 + tri, y0], [x0, y0 + tri]], item.accent);
          poly(ctx, [[x0 + w, y0 + h], [x0 + w - tri, y0 + h], [x0 + w, y0 + h - tri]], shiftColor(item.accent, 45));
          write(text, x0 + padX, y0 + f * 0.4 + f * 0.55, f, item.color, 'left', 800);
          if (sub) write(sub, x0 + padX, y0 + f * 0.4 + f * 1.1 + b * 0.7, b, shiftColor(item.accent, 0, -0.1), 'left', 600);
        },
      };
    }
    case 'ltBanner': {
      // A ribbon banner: the name on a colour band with folded tails behind both ends, the second line on a dark tab under it.
      const b = f * 0.52;
      const padX = f * 0.8;
      const nh = f * 1.5;
      const drop = f * 0.3;
      const tail = f * 0.85;
      const nw = mw(text, f, 800) + padX * 2;
      const sw = sub ? mw(sub, b, 600) + padX * 1.4 : 0;
      const sh = sub ? b * 1.7 : 0;
      const w = Math.max(nw + tail * 2, sw);
      const h = nh + drop + (sub ? f * 0.15 + sh : 0);
      return {
        w,
        h,
        paint: (cx, cy) => {
          const y0 = cy - h / 2;
          const mx = cx - nw / 2;
          const ex = cx + nw / 2;
          const back = shiftColor(item.accent, 0, -0.2);
          const fold = shiftColor(item.accent, 0, -0.35);
          const ty = y0 + drop;
          poly(ctx, [[mx - tail, ty], [mx + f * 0.2, ty], [mx + f * 0.2, ty + nh], [mx - tail, ty + nh], [mx - tail + f * 0.35, ty + nh / 2]], back);
          poly(ctx, [[ex + tail, ty], [ex - f * 0.2, ty], [ex - f * 0.2, ty + nh], [ex + tail, ty + nh], [ex + tail - f * 0.35, ty + nh / 2]], back);
          poly(ctx, [[mx, y0 + nh], [mx + f * 0.2, y0 + nh], [mx + f * 0.2, ty + nh]], fold);
          poly(ctx, [[ex, y0 + nh], [ex - f * 0.2, y0 + nh], [ex - f * 0.2, ty + nh]], fold);
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.35)';
          ctx.shadowBlur = f * 0.25;
          ctx.fillStyle = blend(ctx, 0, y0, 0, y0 + nh, [shiftColor(item.accent, 15, 0.08), item.accent]);
          ctx.fillRect(mx, y0, nw, nh);
          ctx.restore();
          write(text, cx, y0 + nh / 2, f, item.color, 'center', 800);
          if (sub) {
            ctx.fillStyle = 'rgba(12,12,20,0.88)';
            roundRect(ctx, cx - sw / 2, y0 + nh + drop + f * 0.15, sw, sh, f * 0.12);
            write(sub, cx, y0 + nh + drop + f * 0.15 + sh / 2, b, '#ffffff', 'center', 600);
          }
        },
      };
    }
    default:
      return { w: 1, h: 1, paint: () => undefined };
  }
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
  const tx = textKeyAt(item.keys?.tiltX, kt, item.tilt?.x ?? 0);
  const ty = textKeyAt(item.keys?.tiltY, kt, item.tilt?.y ?? 0);
  if (Math.abs(tx) < 0.05 && Math.abs(ty) < 0.05) return drawFlat(ctx, item, width, height, motion);
  const layer = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width, height }) : null;
  const lctx = layer?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!layer || !lctx) return drawFlat(ctx, item, width, height, motion);
  const box = drawFlat(lctx, item, width, height, motion);
  if (!box) return box;
  const at = textPlacedAt(item, item.start + kt);
  const cx = at.x * width;
  const cy = at.y * height;
  const pad = Math.max(box.w, box.h) * 0.25 + height * 0.02;
  const x0 = Math.max(0, box.x - pad);
  const y0 = Math.max(0, box.y - pad);
  const x1 = Math.min(width, box.x + box.w + pad);
  const y1 = Math.min(height, box.y + box.h + pad);
  const depth = TILT_DEPTH * height;
  const P = (x: number, y: number) => {
    const p = tiltPoint(x - cx, y - cy, tx, ty, depth);
    return { x: cx + p.x, y: cy + p.y };
  };
  // Thin strips across the way it turns most: each mapped by its own three corners.
  const across = Math.abs(ty) >= Math.abs(tx);
  const n = 64;
  const span = across ? x1 - x0 : y1 - y0;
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
    const p0 = P(sx, sy);
    const p1 = P(sx + sw, sy);
    const p2 = P(sx, sy + sh);
    const m = [(p1.x - p0.x) / sw, (p1.y - p0.y) / sw, (p2.x - p0.x) / sh, (p2.y - p0.y) / sh];
    // On top of whatever the picture's own transform is (a scaled preview canvas).
    if (base) ctx.setTransform(base);
    ctx.transform(m[0], m[1], m[2], m[3], p0.x - m[0] * sx - m[2] * sy, p0.y - m[1] * sx - m[3] * sy);
    // A hair of overlap so no seam shows between strips.
    const ow = across ? Math.min(0.6, width - sx - sw) : 0;
    const oh = across ? 0 : Math.min(0.6, height - sy - sh);
    ctx.drawImage(layer as CanvasImageSource, sx, sy, sw + ow, sh + oh, sx, sy, sw + ow, sh + oh);
  }
  ctx.restore();
  return box;
};

const drawFlat = (
  ctx: CanvasRenderingContext2D,
  item: TextItem,
  width: number,
  height: number,
  motion: TextMotion = { inShare: 1, outShare: 0 }
): { x: number; y: number; w: number; h: number } | null => {
  // Keyframes: its place and turn at this moment; its size and opacity go on the pose below.
  const keyT = (motion.ms ?? 0) / 1000;
  paintMs = motion.ms ?? 0;
  const keyed = item.keys;
  if (keyed && (keyed.x || keyed.y || keyed.rotation)) {
    item = { ...item, x: textKeyAt(keyed.x, keyT, item.x), y: textKeyAt(keyed.y, keyT, item.y), rotation: (item.rotation ?? 0) + textKeyAt(keyed.rotation, keyT, 0) };
  }
  // A word change: its words at this moment, with a quick flash as they change.
  const swapped = item.swaps?.length ? textAt(item, motion.ms ?? 0) : null;
  if (swapped && swapped.index >= 0) item = { ...item, text: swapped.text, words: undefined };
  const titled = Boolean(item.title) && item.title !== 'none';
  // A title is drawn whole: letter by letter motion becomes a wipe in, a fade out, a float.
  const animIn: TextIn = titled && LETTER_INS.has(item.animIn) ? 'swipe' : item.animIn;
  const animOut: TextOut = titled && LETTER_OUTS.has(item.animOut) ? 'fade' : item.animOut;
  const loop: TextLoop = titled && item.loop === 'wave' ? 'float' : item.loop ?? 'none';
  const phase = motion.loopPhase ?? 0;
  // A MotionCaption animation takes the place of In, Out and Loop (not on a ready-made title, which is drawn whole).
  const played = textPlay(item);
  let pose = merge(still(), inPose(animIn, motion.inShare));
  if (animOut !== 'none') pose = merge(pose, outPose(animOut, motion.outShare));
  if (loop !== 'none') pose = merge(pose, loopPose(loop, phase));
  if (keyed?.scale || keyed?.opacity) pose = merge(pose, { scale: textKeyAt(keyed.scale, keyT, 1), alpha: textKeyAt(keyed.opacity, keyT, 1) });
  // Softened and lit over its time (a block pushed back out of focus as the next comes in).
  if (keyed?.blur || keyed?.glow) pose = merge(pose, { blur: textKeyAt(keyed.blur, keyT, 0), glow: textKeyAt(keyed.glow, keyT, 0) });
  if (swapped && swapped.index >= 0 && swapped.share < 1) pose = merge(pose, { scale: 1.12 - 0.12 * easeOut(swapped.share), alpha: 0.35 + 0.65 * swapped.share, glow: (1 - swapped.share) * 0.6 });
  const byUnit = LETTER_INS.has(animIn) || LETTER_OUTS.has(animOut) || loop === 'wave';
  const wordsIn = animIn === 'words';
  const wordsOut = animOut === 'wordsout';
  let unit = byUnit
    ? (k: number, n: number, word: number, words: number) => {
        let p = still();
        if (LETTER_INS.has(animIn)) p = merge(p, wordsIn ? unitIn(animIn, motion.inShare, word, words) : unitIn(animIn, motion.inShare, k, n));
        if (LETTER_OUTS.has(animOut)) p = merge(p, wordsOut ? unitOut(animOut, motion.outShare, word, words) : unitOut(animOut, motion.outShare, k, n));
        if (loop === 'wave') p = merge(p, unitLoop(loop, phase, k));
        return p;
      }
    : null;

  ctx.save();
  const layout = titled ? titleLayout(ctx, item, width, height) : item.words && Object.keys(item.words).length && !item.frame ? richTextLayout(ctx, item, width, height, motion.ms) : textLayout(ctx, item, width, height);
  ctx.restore();
  const cx = item.x * width;
  const cy = item.y * height;
  const box = { x: cx - layout.w / 2, y: cy - layout.h / 2, w: layout.w, h: layout.h };
  const f = layout.fontPx;
  if (played) {
    // Shown still (a card, a paused frame before it plays): as it is once it has come in.
    const ms = motion.ms ?? Math.min(played.durMs * 0.5, 2000);
    const whole = wholeAt(played, ms);
    pose = { ...still(), alpha: whole.opacity, dx: (whole.dx * width) / f, dy: (whole.dy * height) / f, scale: whole.scale, rot: (whole.angle * Math.PI) / 180, blur: (whole.blur * width) / f, spacing: whole.spread };
    const n = Math.max(1, graphemes(item.text).length);
    unit = lettersMoveAt(played, ms, n)
      ? (k: number) => {
          const l = letterAt(played, ms, k, n);
          return { ...still(), alpha: l.opacity, dx: (l.ox * width) / f, dy: (l.oy * width) / f, scale: l.sx, squash: l.sx ? l.sy / l.sx : 1 };
        }
      : null;
  }
  if (pose.alpha <= 0.001 || (!item.text.trim() && !titled && !hasShape(item))) return box;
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
  ctx.translate(-cx, -cy);
  if (pose.blur > 0.005) ctx.filter = `blur(${(pose.blur * f).toFixed(1)}px)`;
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
  if (block) {
    paintBackdrop(ctx, look!.backdrop, block, f);
    paintDecoBack(ctx, look!.deco, block, f, decoMs, decoDur, look!.align ?? 'center');
    paintPicture(ctx, look!.picture, block, f);
  }
  // A Lottie: drawn at its place and size, moved, grown and turned with the text's own animation and keyframes.
  if (item.lottie) drawLottie(ctx, item.id, item.lottie, cx, cy, (item.size / 100) * height * 3, motion.ms ?? 0);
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
      layout.paint(cx, cy, pose.glow, unit);
      ctx.restore();
    }
  }
  layout.paint(cx, cy, pose.glow, unit);
  if (block) paintSweep(ctx, look!.deco, block, f, decoMs);
  ctx.restore();
  return box;
};

/*
 * How Video edit's captions look over the picture, and the one function that
 * draws them. The preview draws with it on a canvas over the video, and the
 * MP4 export draws every caption with it too, so what is seen is what is made.
 * Indian scripts are shaped by the browser's own text drawing. A caption can
 * also move with one of MotionCaption's animations (services/motion), picked
 * for all, by Smart Auto, in turns, or by hand for one caption; and a word can
 * have its own colour, size and effect.
 */

import { DEFAULT_MOTION_SETTINGS, frameMs, graphemeCount, letterAt, lettersMoveAt, MOTION_STEP_MS, playFor, presetById, wholeAt, WORD_FX_SPAN, wordFxAt, type MotionOut, type MotionSettings, type Played, type WordEffect } from './motion/play.ts';
import { smartList, type Mood } from './motion/smart.ts';
import { EMPTY_PATTERN, patternList, type Pattern } from './motion/pattern.ts';
import { applyCase, gradientFill, normalizeShade, ownsLetterLayers, paintBox, paintOver, paintUnder, paintUnderline, setTextSpacing, wrapLines, type ShadeLayers, type TextShade } from './textShade.ts';

export type CaptionPlace = 'bottom' | 'middle' | 'top';
/** How a caption comes in: all at once, fading, popping up from smaller, sliding up, or a word at a time as the dub says them. */
export type CaptionIn = 'none' | 'fade' | 'pop' | 'slide' | 'words';
/** How a caption goes: at once, or fading. */
export type CaptionOut = 'none' | 'fade';
/** How heavy the letters are. */
export type CaptionWeight = 'regular' | 'bold' | 'black';
/** A shadow under the letters: soft, a hard offset copy, or a glow around them. */
export type CaptionShadow = 'none' | 'soft' | 'hard' | 'glow';
/** What is behind the text: nothing, a box round each line, or a strip across the whole picture. */
export type CaptionBackground = 'none' | 'box' | 'strip';

export interface CaptionStyle {
  /** The font's family; scripts it lacks fall back to the system's Indian fonts. */
  font: string;
  /** Text height, in % of the picture's height. */
  size: number;
  /** Kept with `weight`: bold is anything but regular. */
  bold: boolean;
  weight: CaptionWeight;
  color: string;
  /** Outline width, in px of a 1080-line picture (scaled with the picture); 0 for none. */
  outline: number;
  outlineColor: string;
  shadow: CaptionShadow;
  /** What is behind the text; `box` is kept with it (true for a box). */
  background: CaptionBackground;
  /** A box behind each line. */
  box: boolean;
  boxColor: string;
  /** The box's opacity, 0–1. */
  boxOpacity: number;
  place: CaptionPlace;
  /** Distance from the top or bottom edge, in % of the picture's height. */
  margin: number;
  /** The word being said is drawn in `highlightColor` (on the dub's word times). */
  highlight: boolean;
  highlightColor: string;
  /** The word being said is drawn a little larger too. */
  highlightPop: boolean;
  animIn: CaptionIn;
  animOut: CaptionOut;
  /** How long coming in and going take, in seconds (never more than half the caption). */
  animSeconds: number;
  /** A MotionCaption animation for every caption ('' for the In and Out above). */
  motion: string;
  /** The animations' speed: 1 as made, 2 twice as fast. */
  motionSpeed: number;
  /** How the animations leave: as made, or a chosen way. */
  motionOut: MotionOut;
  motionOutMs: number;
  /** Smart Auto: each caption gets an animation that suits it, from the mood's list. */
  smart: { on: boolean; mood: Mood; seed: number };
  /** A few animations taking turns over the captions. */
  pattern: Pattern;
  /** Words lit on every caption by a rule, in the highlight colour. */
  autoWord: AutoWord;
  /** The fine look set in the Inspector (spacing, line breaks, stroke, shadow, box…); what it leaves out is drawn as before. */
  shade?: TextShade;
  /** Moved right (+) or left (−) from the middle, as a share of the picture's width. */
  offsetX?: number;
}

/** The look settings one caption can have of its own, over the style for all (Apply to: This caption). */
export const CAPTION_LOOK_KEYS = ['font', 'size', 'weight', 'bold', 'color', 'outline', 'outlineColor', 'shadow', 'background', 'box', 'boxColor', 'boxOpacity', 'place', 'margin', 'offsetX', 'shade'] as const;
export type CaptionLookPatch = Partial<Pick<CaptionStyle, (typeof CAPTION_LOOK_KEYS)[number]>>;

/** The style one caption is drawn with: the style for all, with the caption's own look over it. */
export const styleForCue = (style: CaptionStyle, look: CaptionLookPatch | undefined): CaptionStyle => {
  if (!look || !Object.keys(look).length) return style;
  const shade = look.shade || style.shade ? { ...style.shade, ...look.shade } : undefined;
  return { ...style, ...look, ...(shade ? { shade } : {}) };
};

/** What `next` changes from `style` in the look settings, as one caption's own look (undefined when nothing). */
export const lookPatch = (style: CaptionStyle, next: CaptionStyle): CaptionLookPatch | undefined => {
  const out: Record<string, unknown> = {};
  for (const k of CAPTION_LOOK_KEYS) {
    if (k === 'shade') continue;
    if (JSON.stringify(next[k]) !== JSON.stringify(style[k])) out[k] = next[k];
  }
  const shade: Record<string, unknown> = {};
  const a = (style.shade ?? {}) as Record<string, unknown>;
  const b = (next.shade ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(b)) if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) shade[k] = b[k];
  if (Object.keys(shade).length) out.shade = shade;
  return Object.keys(out).length ? (out as CaptionLookPatch) : undefined;
};

/** One caption's own look made safe on load. */
export const normalizeLookPatch = (raw: unknown): CaptionLookPatch | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<CaptionStyle>;
  const whole = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, ...r });
  const out: Record<string, unknown> = {};
  for (const k of CAPTION_LOOK_KEYS) if (r[k] !== undefined && whole[k] !== undefined) out[k] = whole[k];
  return Object.keys(out).length ? (out as CaptionLookPatch) : undefined;
};

/** Which words light up on their own: none, the last, the longest, or those with a number. */
export type AutoWord = 'off' | 'last' | 'longest' | 'numbers';

/** One word's own look in one caption. */
export interface CaptionWordLook {
  color?: string;
  /** Size against the caption's, 0.6–2. */
  scale?: number;
  effect?: WordEffect;
}

/** A caption as the drawing needs it: its time and words, its own animation, its words' own looks (by word index). */
export interface CaptionCue {
  start: number;
  end: number;
  text: string;
  motion?: string;
  words?: Record<string, CaptionWordLook>;
  /** Its own look, over the style for all. */
  look?: CaptionLookPatch;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  font: 'Nirmala UI',
  size: 5.2,
  bold: true,
  weight: 'bold',
  color: '#ffffff',
  outline: 0,
  outlineColor: '#000000',
  shadow: 'none',
  background: 'box',
  box: true,
  boxColor: '#000000',
  boxOpacity: 0.6,
  place: 'bottom',
  margin: 7,
  highlight: false,
  highlightColor: '#fcd34d',
  highlightPop: false,
  animIn: 'none',
  animOut: 'none',
  animSeconds: 0.3,
  motion: '',
  motionSpeed: 1,
  motionOut: 'preset',
  motionOutMs: 250,
  smart: { on: false, mood: 'cinematic', seed: 1 },
  pattern: EMPTY_PATTERN,
  autoWord: 'off',
};

/** Fonts offered for captions: ones found on most computers, each falling back to the system's Indian fonts. */
export const CAPTION_FONTS = ['Nirmala UI', 'Noto Sans', 'Segoe UI', 'Arial', 'Inter', 'Georgia'] as const;

/** Ready looks to start from; everything stays editable after. */
export const CAPTION_PRESETS: { id: string; label: string; style: Partial<CaptionStyle> }[] = [
  { id: 'box', label: 'Box', style: { background: 'box', box: true, boxColor: '#000000', boxOpacity: 0.6, outline: 0, shadow: 'none', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'clean', label: 'Clean', style: { background: 'none', box: false, outline: 3, outlineColor: '#000000', shadow: 'soft', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'yellow', label: 'Yellow', style: { background: 'none', box: false, outline: 4, outlineColor: '#000000', shadow: 'soft', color: '#fde047', weight: 'bold', bold: true, highlight: false } },
  { id: 'pop', label: 'Word pop', style: { background: 'none', box: false, outline: 4, outlineColor: '#000000', shadow: 'soft', color: '#ffffff', weight: 'black', bold: true, highlight: true, highlightColor: '#fcd34d', highlightPop: true } },
  { id: 'karaoke', label: 'Karaoke', style: { background: 'box', box: true, boxColor: '#000000', boxOpacity: 0.55, outline: 0, shadow: 'none', color: '#e5e7eb', weight: 'bold', bold: true, highlight: true, highlightColor: '#38bdf8', highlightPop: false } },
  { id: 'outline', label: 'Bold outline', style: { background: 'none', box: false, outline: 7, outlineColor: '#000000', shadow: 'hard', color: '#ffffff', weight: 'black', bold: true, highlight: false } },
  { id: 'news', label: 'News strip', style: { background: 'strip', box: false, boxColor: '#b91c1c', boxOpacity: 0.92, outline: 0, shadow: 'none', color: '#ffffff', weight: 'bold', bold: true, highlight: false } },
  { id: 'soft', label: 'Soft card', style: { background: 'box', box: true, boxColor: '#ffffff', boxOpacity: 0.88, outline: 0, shadow: 'none', color: '#111111', weight: 'bold', bold: true, highlight: false } },
  { id: 'cinema', label: 'Cinema', style: { background: 'none', box: false, outline: 0, shadow: 'soft', color: '#f5f5f4', weight: 'regular', bold: false, highlight: false } },
  { id: 'glow', label: 'Glow', style: { background: 'none', box: false, outline: 0, shadow: 'glow', color: '#a5f3fc', weight: 'bold', bold: true, highlight: false } },
  { id: 'reel', label: 'Reel', style: { background: 'none', box: false, outline: 6, outlineColor: '#000000', shadow: 'hard', color: '#ffffff', weight: 'black', bold: true, highlight: true, highlightColor: '#a3e635', highlightPop: true } },
  { id: 'card', label: 'Yellow card', style: { background: 'box', box: true, boxColor: '#fde047', boxOpacity: 1, outline: 0, shadow: 'none', color: '#111111', weight: 'black', bold: true, highlight: false } },
];

const HEX = /^#[0-9a-f]{6}$/i;
const clampNum = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** A saved style made whole: missing or broken fields take the default, numbers stay in range. */
export const normalizeCaptionStyle = (raw: Partial<CaptionStyle> | null | undefined): CaptionStyle => {
  const d = DEFAULT_CAPTION_STYLE;
  const r = raw || {};
  const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v : fallback);
  // Styles saved before weight and background: bold and box say what they were.
  const weight: CaptionWeight =
    r.weight === 'regular' || r.weight === 'bold' || r.weight === 'black' ? r.weight : typeof r.bold === 'boolean' ? (r.bold ? 'bold' : 'regular') : d.weight;
  const background: CaptionBackground =
    r.background === 'none' || r.background === 'box' || r.background === 'strip' ? r.background : typeof r.box === 'boolean' ? (r.box ? 'box' : 'none') : d.background;
  return {
    font: typeof r.font === 'string' && r.font.trim() ? r.font.trim() : d.font,
    size: clampNum(r.size, 2, 15, d.size),
    bold: weight !== 'regular',
    weight,
    color: color(r.color, d.color),
    outline: clampNum(r.outline, 0, 12, d.outline),
    outlineColor: color(r.outlineColor, d.outlineColor),
    shadow: r.shadow === 'soft' || r.shadow === 'hard' || r.shadow === 'glow' || r.shadow === 'none' ? r.shadow : d.shadow,
    background,
    box: background === 'box',
    boxColor: color(r.boxColor, d.boxColor),
    boxOpacity: clampNum(r.boxOpacity, 0, 1, d.boxOpacity),
    place: r.place === 'top' || r.place === 'middle' || r.place === 'bottom' ? r.place : d.place,
    margin: clampNum(r.margin, 0, 40, d.margin),
    highlight: typeof r.highlight === 'boolean' ? r.highlight : d.highlight,
    highlightColor: color(r.highlightColor, d.highlightColor),
    highlightPop: typeof r.highlightPop === 'boolean' ? r.highlightPop : d.highlightPop,
    animIn: (['none', 'fade', 'pop', 'slide', 'words'] as const).includes(r.animIn as CaptionIn) ? (r.animIn as CaptionIn) : d.animIn,
    animOut: r.animOut === 'fade' || r.animOut === 'none' ? r.animOut : d.animOut,
    animSeconds: clampNum(r.animSeconds, 0.1, 1, d.animSeconds),
    motion: typeof r.motion === 'string' && presetById(r.motion) ? presetById(r.motion)!.id : '',
    motionSpeed: clampNum(r.motionSpeed, 0.25, 3, d.motionSpeed),
    motionOut: (['preset', 'none', 'fade', 'slide', 'zoom'] as const).includes(r.motionOut as MotionOut) ? (r.motionOut as MotionOut) : d.motionOut,
    motionOutMs: clampNum(r.motionOutMs, 80, 1500, d.motionOutMs),
    smart: {
      on: r.smart?.on === true,
      mood: r.smart?.mood === 'calm' || r.smart?.mood === 'energetic' || r.smart?.mood === 'cinematic' ? r.smart.mood : d.smart.mood,
      seed: clampNum(r.smart?.seed, 1, 1e9, 1),
    },
    pattern: {
      ids: Array.isArray(r.pattern?.ids) ? r.pattern.ids.filter((id): id is string => typeof id === 'string' && Boolean(presetById(id))).slice(0, 12) : [],
      every: Math.round(clampNum(r.pattern?.every, 1, 20, 1)),
      order: r.pattern?.order === 'random' ? 'random' : 'seq',
      seed: clampNum(r.pattern?.seed, 1, 1e9, 1),
    },
    autoWord: r.autoWord === 'last' || r.autoWord === 'longest' || r.autoWord === 'numbers' ? r.autoWord : 'off',
    ...(normalizeShade(r.shade) ? { shade: normalizeShade(r.shade) } : {}),
    ...(typeof r.offsetX === 'number' && Number.isFinite(r.offsetX) && r.offsetX !== 0 ? { offsetX: clampNum(r.offsetX, -0.5, 0.5, 0) } : {}),
  };
};

/** How heavy a caption's letters are: its own weight, else its Regular / Bold / Black. */
export const captionWeight = (style: CaptionStyle) =>
  style.shade?.weight ?? (style.weight === 'black' ? 900 : style.weight === 'regular' ? 400 : style.bold ? 700 : 400);

/** A caption's layers: its own, else what its outline, shadow and background drew before. */
export const captionLayers = (style: CaptionStyle): ShadeLayers => {
  const s = style.shade ?? {};
  const em = Math.max(0.01, style.size * 10.8);
  return {
    gradient: s.gradient ?? { on: false, color: '#f97316', angle: 180 },
    stroke: s.stroke ?? { on: style.outline > 0, width: style.outline > 0 ? style.outline / em : 0.05, color: style.outlineColor, outside: true, opacity: 1, soft: 0, second: false, width2: 0.04, color2: '#ffffff' },
    shadow:
      s.shadow ??
      (style.shadow === 'hard'
        ? { on: true, blur: 0, distance: 0.099, angle: 45, opacity: style.outline > 0 ? 1 : 0.85, color: style.outline > 0 ? style.outlineColor : '#000000' }
        : { on: style.shadow === 'soft', blur: 0.25, distance: 0.05, angle: 90, opacity: 0.8, color: '#000000' }),
    glow: s.glow ?? { on: style.shadow === 'glow', size: 0.45, strength: 1, color: style.color },
    box: s.box ?? {
      on: style.background !== 'none',
      color: style.boxColor,
      opacity: style.boxOpacity,
      round: style.background === 'strip' ? 0 : 0.18,
      padX: 0.35,
      padY: 0.09,
      cover: style.background === 'strip' ? 'strip' : 'line',
      border: 0,
      borderColor: '#ffffff',
    },
  };
};

/** The Motion page's speed and way out, for playing an animation. */
export const motionSettings = (style: CaptionStyle): MotionSettings => ({
  ...DEFAULT_MOTION_SETTINGS,
  speed: style.motionSpeed || 1,
  out: style.motionOut || 'preset',
  outMs: style.motionOutMs || 250,
});

const usable = <T extends CaptionCue>(cues: T[]) => cues.filter((c) => c.end > c.start && c.text.trim()).sort((a, b) => a.start - b.start);
const picksCache = new WeakMap<object, { key: string; ids: Map<CaptionCue, string> }>();

/**
 * Each caption's animation: its own hand pick, else Smart Auto's, else the
 * turn it has in the pattern, else the one for all. Worked out over the shown
 * captions in time order, so the preview and the MP4 pick the same.
 */
export const captionPresets = (style: CaptionStyle, cues: CaptionCue[]): Map<CaptionCue, string> => {
  const key = `${style.motion}|${style.smart?.on}|${style.smart?.mood}|${style.smart?.seed}|${JSON.stringify(style.pattern ?? null)}`;
  const known = picksCache.get(cues);
  if (known && known.key === key) return known.ids;
  const list = usable(cues);
  const smart = style.smart?.on ? smartList(list.map((c) => ({ text: c.text, startMs: c.start * 1000, endMs: c.end * 1000 })), style.smart.mood, style.smart.seed) : null;
  const turns = !smart && style.pattern?.ids.length ? patternList(style.pattern, list.length) : null;
  const ids = new Map<CaptionCue, string>();
  list.forEach((c, n) => {
    const own = c.motion && presetById(c.motion) ? c.motion : '';
    ids.set(c, own || smart?.[n]?.preset || turns?.[n] || style.motion || '');
  });
  picksCache.set(cues, { key, ids });
  return ids;
};

/** What moves a caption at a moment: its animation timed to it, how far in it is (ms), and its words' own looks. */
export interface CaptionAnim {
  play: Played | null;
  ms: number;
  words?: Record<string, CaptionWordLook>;
}

export const captionAnimAt = (style: CaptionStyle, cues: CaptionCue[], cue: CaptionCue, t: number): CaptionAnim => {
  const id = captionPresets(style, cues).get(cue) ?? '';
  return { play: playFor(id, cue.text, (cue.end - cue.start) * 1000, motionSettings(style)), ms: (t - cue.start) * 1000, words: cue.words };
};

/**
 * What a caption looks like at its moment, as a key: the same key, the same
 * picture. Still stretches share one key; moving ones step 30 times a second.
 */
export const captionFrameKey = (anim: CaptionAnim | null, text: string): string => {
  if (!anim) return '';
  const n = Math.max(1, graphemeCount(text));
  const step = (ms: number) => Math.round(ms / MOTION_STEP_MS);
  let key = anim.play ? `m${Math.round(frameMs(anim.play, anim.ms, n))}` : '';
  // A word's own effect moves for a moment after its letters are in.
  const moving = Object.values(anim.words ?? {}).some((w) => w.effect && w.effect !== 'none' && w.effect !== 'glow');
  if (moving) {
    const lastShift = anim.play?.letters ? n * anim.play.letters.stepMs : 0;
    if (anim.ms >= WORD_FX_SPAN[0] && anim.ms <= WORD_FX_SPAN[1] + lastShift) key += `w${step(anim.ms)}`;
    else key += anim.ms < WORD_FX_SPAN[0] ? 'w-' : 'w+';
  }
  return key;
};

const DIGIT = /[0-9०-९০-৯]/;
/** The words a rule lights in a caption, by index. */
export const autoLitWords = (rule: AutoWord, words: string[]): Set<number> => {
  const lit = new Set<number>();
  if (rule === 'off' || words.length === 0) return lit;
  if (rule === 'last') lit.add(words.length - 1);
  else if (rule === 'longest') {
    let best = 0;
    words.forEach((w, n) => {
      if (graphemeCount(w.replace(/[^\p{L}\p{M}\p{N}]/gu, '')) > graphemeCount(words[best].replace(/[^\p{L}\p{M}\p{N}]/gu, ''))) best = n;
    });
    lit.add(best);
  } else words.forEach((w, n) => DIGIT.test(w) && lit.add(n));
  return lit;
};

/** Where a caption is in coming in and going: `inShare` 0 → 1 as it arrives, `outShare` 0 → 1 as it leaves. */
export interface CaptionMotion {
  inShare: number;
  outShare: number;
}

export const STILL: CaptionMotion = { inShare: 1, outShare: 0 };

/** The caption's motion at `t`: its coming in and going last animSeconds, at most half its length each. */
export const captionMotion = (style: CaptionStyle, cue: { start: number; end: number }, t: number): CaptionMotion => {
  const d = Math.max(0.01, Math.min(style.animSeconds, (cue.end - cue.start) / 2));
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const moves = style.animIn === 'fade' || style.animIn === 'pop' || style.animIn === 'slide';
  return {
    inShare: moves ? clamp01((t - cue.start) / d) : 1,
    outShare: style.animOut === 'fade' ? clamp01((t - (cue.end - d)) / d) : 0,
  };
};

/** The word being said is needed: to light it, or to bring the words in one by one. */
export const needsSaying = (style: CaptionStyle) => style.highlight || style.animIn === 'words';

const easeOut = (x: number) => 1 - (1 - x) ** 3;
/** Overshoots a little before it settles, as a pop does. */
const easeOutBack = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

/** The CSS font for a caption `px` tall: the chosen family, then fonts that carry Indian scripts. */
export const captionFont = (style: CaptionStyle, px: number) =>
  `${style.shade?.italic ? 'italic ' : ''}${captionWeight(style)} ${Math.max(1, Math.round(px))}px "${style.font.replace(/"/g, '')}", "Nirmala UI", "Noto Sans Devanagari", "Noto Sans Bengali", "Kohinoor Devanagari", "Noto Sans", sans-serif`;

/** One word placed on the picture, in px from its top left. */
export interface PlacedWord {
  text: string;
  x: number;
  /** The line's baseline. */
  y: number;
  width: number;
  /** Its place among all the caption's words, across its lines. */
  index: number;
}

export interface CaptionLayout {
  fontPx: number;
  lineHeight: number;
  words: PlacedWord[];
  /** Each line's box, behind its words. */
  boxes: { x: number; y: number; width: number; height: number }[];
}

/**
 * Where a caption's words go on a `width` × `height` picture: each line
 * centred, the block at the top, middle or bottom with the style's margin.
 * `measure` gives a text's drawn width at the layout's font size.
 */
export const layoutCaption = (
  text: string,
  style: CaptionStyle,
  width: number,
  height: number,
  measure: (text: string) => number,
  /** A word drawn larger or smaller than the rest (by index) takes that much more or less room. */
  scaleOf?: (index: number) => number
): CaptionLayout => {
  const fontPx = (style.size / 100) * height;
  const sh = style.shade ?? {};
  const lineHeight = fontPx * (sh.lineHeight ?? 1.3);
  const ownBox = sh.box;
  const padX = fontPx * (ownBox ? ownBox.padX : 0.35);
  const padY = fontPx * 0.12;
  const align = sh.align ?? 'center';
  const lines = text
    .split('\n')
    .map((line) => line.split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
  const space = measure(' ') + (sh.wordSpacing ?? 0) * fontPx;
  const blockHeight = lines.length * lineHeight;
  const margin = (style.margin / 100) * height;
  const top = style.place === 'top' ? margin : style.place === 'middle' ? (height - blockHeight) / 2 : height - margin - blockHeight;
  const words: PlacedWord[] = [];
  const boxes: CaptionLayout['boxes'] = [];
  let index = 0;
  let counted = 0;
  const allWidths = lines.map((line) => {
    const widths = line.map((w, k) => measure(w) * (scaleOf ? scaleOf(counted + k) : 1));
    counted += line.length;
    return widths;
  });
  const lineWidths = allWidths.map((widths, n) => widths.reduce((sum, w) => sum + w, 0) + space * (lines[n].length - 1));
  const blockWidth = Math.max(0, ...lineWidths);
  const middle = width / 2 + (style.offsetX ?? 0) * width;
  lines.forEach((line, n) => {
    const widths = allWidths[n];
    const lineWidth = lineWidths[n];
    let x = align === 'left' ? middle - blockWidth / 2 : align === 'right' ? middle + blockWidth / 2 - lineWidth : middle - lineWidth / 2;
    const lineTop = top + n * lineHeight;
    // The baseline sits about four fifths down the line, as most scripts draw.
    const y = lineTop + (lineHeight + fontPx * 0.7) / 2;
    if (ownBox) {
      // A box of its own: round the letters (their middle is about a third of a letter above the baseline), as tall as it says.
      const h = fontPx * (1 + ownBox.padY * 2);
      boxes.push({ x: x - padX, y: y - fontPx * 0.35 - h / 2, width: lineWidth + padX * 2, height: h });
    } else boxes.push({ x: x - padX, y: lineTop + padY / 2, width: lineWidth + padX * 2, height: lineHeight - padY });
    line.forEach((word, k) => {
      words.push({ text: word, x, y, width: widths[k], index: index++ });
      x += widths[k] + space;
    });
  });
  return { fontPx, lineHeight, words, boxes };
};

const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

/**
 * Draws a caption on `ctx` over a `width` × `height` picture, the word at
 * `sayingIndex` lit when the style highlights (-1 for none). With `anim`, the
 * caption moves with its animation and its words keep their own looks. The
 * canvas is not cleared first.
 */
export const drawCaption = (
  ctx: CanvasRenderingContext2D,
  text: string,
  style: CaptionStyle,
  width: number,
  height: number,
  sayingIndex = -1,
  motion: CaptionMotion = STILL,
  anim: CaptionAnim | null = null
) => {
  const sh = style.shade ?? {};
  const maxShare = sh.maxWidth ?? 0.9;
  const spacing = (px: number) => setTextSpacing(ctx, (sh.tracking ?? 0) * px);
  // Its lines as its Line breaks say; a caption wider than it may be (a narrow 9:16 frame) is drawn smaller until its longest line fits.
  ctx.save();
  const basePx = (style.size / 100) * height;
  ctx.font = captionFont(style, basePx);
  spacing(basePx);
  const gap = (sh.wordSpacing ?? 0) * basePx;
  const measureLine = (line: string) => ctx.measureText(line).width + gap * Math.max(0, line.split(/\s+/).filter(Boolean).length - 1);
  text = wrapLines(applyCase(text, sh.textCase), sh.lines, width * maxShare, measureLine).join('\n');
  const widest = Math.max(1, ...text.split('\n').map(measureLine));
  ctx.restore();
  const fit = Math.max(0.55, Math.min(1, (width * maxShare) / widest));
  if (fit < 1) style = { ...style, size: style.size * fit };
  const fontPx = (style.size / 100) * height;
  const play = anim?.play ?? null;
  const ms = anim?.ms ?? 0;
  const looks = anim?.words ?? {};
  ctx.save();
  // Coming in and going: how see-through, how large and how far down the whole caption is now.
  let alpha = 1;
  let scale = 1;
  let drop = 0;
  if (!play) {
    if (style.animIn === 'fade') alpha *= easeOut(motion.inShare);
    else if (style.animIn === 'pop') {
      scale = 0.7 + 0.3 * easeOutBack(motion.inShare);
      alpha *= Math.min(1, motion.inShare * 2.5);
    } else if (style.animIn === 'slide') {
      drop = (1 - easeOut(motion.inShare)) * fontPx * 0.9;
      alpha *= easeOut(motion.inShare);
    }
    if (style.animOut === 'fade') alpha *= 1 - motion.outShare;
  }
  const whole = play ? wholeAt(play, ms) : null;
  if (whole) alpha *= whole.opacity;
  if (alpha <= 0.001) {
    ctx.restore();
    return null;
  }
  ctx.globalAlpha = alpha * (sh.opacity ?? 1);
  ctx.font = captionFont(style, fontPx);
  spacing(fontPx);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const allWords = text.split(/\s+/).filter(Boolean);
  const autoLit = autoLitWords(style.autoWord ?? 'off', allWords);
  const lit = (index: number) => (style.highlight && index === sayingIndex) || autoLit.has(index);
  // A word lit by a rule or given its own size is laid out wider or narrower; one lit as it is said keeps its room.
  const roomOf = (index: number) => (looks[index]?.scale ?? 1) * (autoLit.has(index) && style.highlightPop ? 1.14 : 1);
  const grownOf = (index: number) => (looks[index]?.scale ?? 1) * (lit(index) && style.highlightPop ? 1.14 : 1);
  // A word drawn larger when said needs more room around it, or it runs into its neighbours.
  const grow = style.highlight && style.highlightPop;
  const layout = layoutCaption(text, style, width, height, (t) => ctx.measureText(t).width * (grow && t === ' ' ? 2.2 : 1), roomOf);
  const top = layout.boxes[0]?.y ?? 0;
  const last = layout.boxes[layout.boxes.length - 1];
  const blockCy = last ? (top + last.y + last.height) / 2 : height / 2;
  const blockCx = width / 2 + (style.offsetX ?? 0) * width;
  if (scale !== 1 || drop !== 0) {
    // About the block's own centre, so it grows in place.
    ctx.translate(blockCx, blockCy + drop);
    ctx.scale(scale, scale);
    ctx.translate(-blockCx, -blockCy);
  }
  if (whole) {
    ctx.translate(blockCx + whole.dx * width, blockCy + whole.dy * height);
    if (whole.angle) ctx.rotate((whole.angle * Math.PI) / 180);
    if (whole.scale !== 1) ctx.scale(whole.scale, whole.scale);
    ctx.translate(-blockCx, -blockCy);
    if (whole.blur * width > 0.3) ctx.filter = `blur(${(whole.blur * width).toFixed(2)}px)`;
  }
  // A word at a time: only those the dub has begun to say.
  const shownUpTo = style.animIn === 'words' ? sayingIndex : Infinity;
  const ownBox = sh.box;
  if (ownBox) {
    if (ownBox.on && shownUpTo >= 0 && last) {
      if (ownBox.cover === 'strip') paintBox(ctx, 0, top, width, last.y + last.height - top, fontPx, { ...ownBox, round: 0 });
      else if (ownBox.cover === 'block') {
        const x0 = Math.min(...layout.boxes.map((b) => b.x));
        const x1 = Math.max(...layout.boxes.map((b) => b.x + b.width));
        paintBox(ctx, x0, top, x1 - x0, last.y + last.height - top, fontPx, ownBox);
      } else for (const b of layout.boxes) paintBox(ctx, b.x, b.y, b.width, b.height, fontPx, ownBox);
    }
  } else if (style.background === 'strip' && style.boxOpacity > 0 && shownUpTo >= 0 && last) {
    // One band across the whole picture behind every line.
    ctx.fillStyle = rgba(style.boxColor, style.boxOpacity);
    ctx.fillRect(0, top - fontPx * 0.15, width, last.y + last.height - top + fontPx * 0.3);
  }
  if (style.background === 'box' && style.boxOpacity > 0 && shownUpTo >= 0) {
    ctx.fillStyle = rgba(style.boxColor, style.boxOpacity);
    const r = fontPx * 0.18;
    for (const b of layout.boxes) {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(b.x, b.y, b.width, b.height, r);
      else ctx.rect(b.x, b.y, b.width, b.height);
      ctx.fill();
    }
  }
  const outline = (style.outline / 1080) * height;
  // A look of its own draws the stroke, shadow and glow (and a gradient) with the shared layers.
  const own: ShadeLayers | null = ownsLetterLayers(sh) || sh.gradient?.on ? captionLayers(style) : null;
  /** One run of letters with the caption's shadow, outline and colour, at x, y (its baseline). */
  const paint = (s: string, x: number, y: number, fill: string, glow: string | null) => {
    if (own) {
      ctx.save();
      paintUnder(ctx, s, x, y, fontPx, glow ? { ...own, glow: { on: true, size: 1, strength: 1, color: glow } } : own);
      const w = ctx.measureText(s).width;
      const face = own.gradient.on && fill === style.color ? gradientFill(ctx, { left: x, top: y - fontPx * 0.85, w, h: fontPx }, fill, own.gradient.color, own.gradient.angle) : fill;
      ctx.fillStyle = face;
      ctx.fillText(s, x, y);
      paintOver(ctx, s, x, y, fontPx, own);
      if (sh.underline && s.trim()) paintUnderline(ctx, x, w, y, fontPx, face);
      ctx.restore();
      return;
    }
    ctx.save();
    if (style.shadow === 'hard') {
      // A solid copy down and to the right, under the outline and the letters.
      ctx.fillStyle = style.outline > 0 ? style.outlineColor : 'rgba(0,0,0,0.85)';
      ctx.fillText(s, x + fontPx * 0.07, y + fontPx * 0.07);
    }
    if (glow) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = fontPx * 0.5;
    } else if (style.shadow === 'soft') {
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = fontPx * 0.25;
      ctx.shadowOffsetY = fontPx * 0.05;
    } else if (style.shadow === 'glow') {
      ctx.shadowColor = fill;
      ctx.shadowBlur = fontPx * 0.45;
    }
    if (outline > 0) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = outline * 2;
      ctx.strokeStyle = style.outlineColor;
      ctx.strokeText(s, x, y);
      // The letters themselves cast no second shadow over the outline.
      if (style.shadow === 'soft' && !glow) ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = fill;
    ctx.fillText(s, x, y);
    if (sh.underline && s.trim()) paintUnderline(ctx, x, ctx.measureText(s).width, y, fontPx, fill);
    ctx.restore();
  };
  // Letters are counted across the caption with one space between words, as MotionCaption counts them.
  const firsts: number[] = [];
  let count = 0;
  for (const word of layout.words) {
    firsts[word.index] = count;
    count += graphemeCount(word.text) + 1;
  }
  const n = Math.max(1, count - 1);
  const oneByOne = play ? lettersMoveAt(play, ms, n) : false;
  // Each line's letters, for spreading them about the line's middle as the space between them changes.
  const lineOf = new Map<number, { from: number; len: number }>();
  if (whole && whole.spread) {
    const byLine = new Map<number, PlacedWord[]>();
    for (const w of layout.words) byLine.set(w.y, [...(byLine.get(w.y) ?? []), w]);
    for (const ws of byLine.values()) {
      const from = firsts[ws[0].index];
      const end = firsts[ws[ws.length - 1].index] + graphemeCount(ws[ws.length - 1].text);
      for (const w of ws) lineOf.set(w.index, { from, len: end - from });
    }
  }
  const spreadPx = whole ? whole.spread * fontPx : 0;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  for (const word of layout.words) {
    if (word.index > shownUpTo) continue;
    const look = looks[word.index];
    const fill = look?.color && HEX.test(look.color) ? look.color : lit(word.index) ? style.highlightColor : style.color;
    const room = roomOf(word.index);
    const grown = grownOf(word.index);
    const shift = play?.letters ? firsts[word.index] * play.letters.stepMs : 0;
    const fx = look?.effect ? wordFxAt(look.effect, ms - shift) : null;
    const glow = look?.effect === 'glow' ? fill : null;
    ctx.save();
    // Grown about its own centre, so its neighbours stay where they are.
    const cx = word.x + word.width / 2;
    const cy = word.y - fontPx * 0.35;
    const sx = grown * (fx?.sx ?? 1);
    const sy = grown * (fx?.sy ?? 1);
    ctx.translate(cx + (fx?.ox ?? 0) * width, cy + (fx?.oy ?? 0) * width);
    if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
    ctx.translate(-cx, -cy);
    // The letters start where the word's own (unscaled) width starts, about its middle.
    const x0 = cx - word.width / room / 2;
    if (!oneByOne || !play) paint(word.text, x0, word.y, fill, glow);
    else {
      const line = lineOf.get(word.index);
      let prefix = '';
      let k = firsts[word.index];
      for (const { segment: g } of segmenter.segment(word.text)) {
        const gx = x0 + ctx.measureText(prefix).width;
        const gw = ctx.measureText(g).width;
        prefix += g;
        const pose = letterAt(play, ms, k, n);
        const spread = line && line.len > 1 ? (spreadPx * (k - line.from - (line.len - 1) / 2)) / (sx || 1) : 0;
        k++;
        if (pose.opacity <= 0.001) continue;
        ctx.save();
        ctx.globalAlpha *= pose.opacity;
        ctx.translate(gx + gw / 2 + pose.ox * width + spread, word.y + pose.oy * width);
        if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
        paint(g, -gw / 2, 0, fill, glow);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  ctx.restore();
  return layout;
};

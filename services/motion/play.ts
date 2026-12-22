/*
 * Plays a MotionCaption animation on Dhvani's canvas. MotionCaption's presets
 * are keys on a few inputs (the whole block's opacity, letter space and blur;
 * its place, size and turn; each letter's opacity, offset and size, one
 * letter after another). Here they are timed to a caption or text, sampled at
 * a moment, and handed back as numbers the canvas drawing uses: the preview
 * and the MP4 both draw from them, so both move the same.
 *
 * Units, as MotionCaption's preview reads them: a place is a share of the
 * picture (0.5, 0.5 is where it sits; y up); a letter's offset is a share of
 * the picture's width (y up); blur is a share of the width (×0.0003); letter
 * space 1 is as laid out, each 0.1 more is about 0.17 em between letters.
 */

import { EASE, type Bezier, type Key, type Target, type Track, type Value } from './anim.ts';
import { PRESETS, presetById, type Family, type Preset } from './presets.ts';
import { buildSpans, buildUnitMs, tuneBuild, type TextBuild, type UnitCounts } from './build.ts';

export { PRESETS, presetById, type Family, type Preset };
export { FAMILIES } from './presets.ts';

export interface TimedKey {
  ms: number;
  v: Value;
  ease: Bezier;
}
export interface TimedTrack {
  target: Target;
  input: string;
  keys: TimedKey[];
}

/** How the Motion page changes every animation: its speed, and how it leaves. */
export type MotionOut = 'preset' | 'none' | 'fade' | 'slide' | 'zoom';
/** Which letter goes first: from the start, from the end, from the middle out, or in a shuffled order. */
export type MotionOrder = 'ltr' | 'rtl' | 'center' | 'random';
export interface MotionSettings {
  speed: number;
  out: MotionOut;
  /** How long a chosen way out takes. */
  outMs: number;
  /** ms between one letter (or word) starting and the next, as set by hand; unset keeps the animation's own (at its speed). */
  stepMs?: number;
  /** Which letter goes first; unset keeps the animation's own. */
  order?: MotionOrder;
  /** Speed curves for every step of the way in and of the way out; unset keeps each animation's own. */
  easeIn?: Bezier;
  easeOut?: Bezier;
}
export const DEFAULT_MOTION_SETTINGS: MotionSettings = { speed: 1, out: 'preset', outMs: 250 };

/** An animation timed to one caption or text. */
export interface Played {
  id: string;
  tracks: TimedTrack[];
  letters?: { order: MotionOrder; stepMs: number };
  durMs: number;
  /** Made of layers (build.ts): drawn by those, with no tracks of its own. */
  build?: TextBuild;
  /** How many letters, words and lines its text has, at most (a wrapped line is only known once drawn). */
  counts?: UnitCounts;
}

/** How long an animation takes to come in, as made (ms); 0 when it has no way in. */
export const presetInMs = (id: string): number => {
  const preset = presetById(id);
  if (!preset) return 0;
  if (preset.build) return Math.round(buildUnitMs(preset.build.in ?? preset.build.loop));
  let most = 0;
  for (const t of preset.tracks) for (const k of t.keys) if ((k.from ?? 'start') === 'start') most = Math.max(most, k.at);
  return most;
};

/** How long an animation takes to go, as made (ms); 0 when it just ends. */
export const presetOutMs = (id: string): number => {
  const preset = presetById(id);
  if (!preset) return 0;
  if (preset.build) return Math.round(buildUnitMs(preset.build.out));
  let most = 0;
  for (const t of preset.tracks) for (const k of t.keys) if ((k.from ?? 'start') === 'end') most = Math.max(most, -k.at);
  return most;
};

/** The animation's own gap between letters (ms, as made), or 0 when it moves no letters one by one. */
export const presetStepMs = (id: string): number => {
  const p = presetById(id);
  return p?.letters?.stepMs ?? (p?.build?.in ?? p?.build?.loop ?? p?.build?.out)?.gap ?? 0;
};

/** Longest part of a caption that coming in and going may take together. */
const MAX_ANIM_SHARE = 0.9;
/** Letters have all arrived by this share of the caption. */
const LETTERS_DONE_BY = 0.75;
/** Devanagari, Bengali, Gurmukhi: letters joined along a top line, which a wider letter space would break. */
const JOINED = /[ऀ-੿]/;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const graphemeCount = (s: string) => Array.from(graphemes.segment(s)).length;

/** y of a CSS cubic-bezier at progress x (0–1). */
export const bezierAt = (e: Bezier, x: number): number => {
  const [x1, y1, x2, y2] = e;
  const coord = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (coord(mid, x1, x2) < x) lo = mid;
    else hi = mid;
  }
  return coord((lo + hi) / 2, y1, y2);
};

const mix = (a: Value, b: Value, p: number): Value => {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
  const [ax, ay] = a as readonly [number, number];
  const [bx, by] = b as readonly [number, number];
  return [ax + (bx - ax) * p, ay + (by - ay) * p];
};

/** A track's value at ms; the first value before its first key, the last after its last. */
export const valueAt = (keys: TimedKey[], ms: number): Value | undefined => {
  if (keys.length === 0) return undefined;
  if (ms <= keys[0].ms) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (ms <= b.ms) {
      const span = b.ms - a.ms;
      return span <= 0 ? b.v : mix(a.v, b.v, bezierAt(a.ease, (ms - a.ms) / span));
    }
  }
  return keys[keys.length - 1].v;
};

const num = (v: Value | undefined, fallback: number) => (typeof v === 'number' ? v : fallback);
const pt = (v: Value | undefined, fallback: readonly [number, number]) => (Array.isArray(v) ? (v as readonly [number, number]) : fallback);

/** Every key timed from the start; when coming in and going do not fit, both are squeezed alike. */
export const timeTracks = (tracks: Track[], durMs: number): TimedTrack[] => {
  let inMs = 0;
  let outMs = 0;
  for (const t of tracks)
    for (const k of t.keys) {
      if ((k.from ?? 'start') === 'start') inMs = Math.max(inMs, k.at);
      else if (k.at !== 0) outMs = Math.max(outMs, -k.at);
    }
  const room = durMs * MAX_ANIM_SHARE;
  const f = inMs + outMs > room ? room / (inMs + outMs) : 1;
  return tracks.map((t) => ({
    target: t.target,
    input: t.input,
    keys: t.keys
      .map((k) => ({ ms: Math.round((k.from ?? 'start') === 'start' ? k.at * f : durMs + k.at * f), v: k.v, ease: k.ease ?? EASE.linear }))
      .sort((a, b) => a.ms - b.ms),
  }));
};

const isOut = (k: Key) => (k.from ?? 'start') === 'end';

/** The preset's tracks at the chosen speed, with the chosen way out. */
export const withSettings = (tracks: Track[], s: MotionSettings): Track[] => {
  const speed = s.speed > 0 ? s.speed : 1;
  let out = tracks.map((t) => ({ ...t, keys: t.keys.map((k) => ({ ...k, at: k.at / speed })) }));
  if (s.out !== 'preset') {
    out = out.map((t) => ({ ...t, keys: t.keys.filter((k) => !isOut(k)) })).filter((t) => t.keys.length);
    const append = (target: Target, input: string, from: Value, to: Value) => {
      let t = out.find((x) => x.target === target && x.input === input);
      if (!t) {
        t = { target, input, keys: [{ at: 0, v: from }] };
        out.push(t);
      }
      t.keys = [...t.keys, { at: -s.outMs, from: 'end', v: from, ease: EASE.in }, { at: 0, from: 'end', v: to }];
    };
    if (s.out !== 'none') {
      append('text', 'Opacity1', 1, 0);
      if (s.out === 'slide') append('move', 'Center', [0.5, 0.5], [0.5, 0.44]);
      if (s.out === 'zoom') append('move', 'Size', 1, 1.3);
    }
  }
  // Own speed curves: every step of the way in, every step of the way out.
  const { easeIn, easeOut } = s;
  if (easeIn || easeOut)
    out = out.map((t) => ({
      ...t,
      keys: t.keys.map((k) => (isOut(k) ? (easeOut ? { ...k, ease: easeOut } : k) : easeIn ? { ...k, ease: easeIn } : k)),
    }));
  return out;
};

const cache = new Map<string, Played>();

/** The animation `id` timed to a caption or text `durMs` long showing `text`; null when there is no such animation. */
export const playFor = (id: string, text: string, durMs: number, s: MotionSettings = DEFAULT_MOTION_SETTINGS): Played | null => {
  if (!id) return null;
  const preset = presetById(id);
  if (!preset) return null;
  const dur = Math.max(1, Math.round(durMs));
  const key = `${preset.id}|${dur}|${s.speed}|${s.out}|${s.outMs}|${s.stepMs ?? ''}|${s.order ?? ''}|${s.easeIn ?? ''}|${s.easeOut ?? ''}|${text}`;
  const known = cache.get(key);
  if (known) return known;
  if (preset.build) {
    const made = playBuild(tuneBuild(preset.build, s), text, dur, preset.id);
    if (cache.size > 2000) cache.clear();
    cache.set(key, made);
    return made;
  }
  const tracks = timeTracks(withSettings(preset.tracks, s), dur);
  // A joined script's top line stays whole: its letters never spread.
  if (JOINED.test(text))
    for (const t of tracks) if (t.input === 'CharacterSpacing') t.keys = t.keys.map((k) => ({ ...k, v: Math.min(1, k.v as number) }));
  let letters: Played['letters'] = preset.letters
    ? { order: s.order ?? preset.letters.order, stepMs: s.stepMs !== undefined && s.stepMs >= 0 ? s.stepMs : preset.letters.stepMs / (s.speed > 0 ? s.speed : 1) }
    : undefined;
  if (letters) {
    // On a long line in a short caption the last letters would still be coming when it ends: the step shrinks to fit.
    const count = graphemeCount(text);
    if (count >= 2) {
      const anim = Math.max(0, ...tracks.filter((t) => t.target === 'letters').flatMap((t) => t.keys.map((k) => k.ms)));
      const most = (dur * LETTERS_DONE_BY - anim) / (count - 1);
      if (letters.stepMs > most) letters = { ...letters, stepMs: Math.max(2, Math.floor(most)) };
    }
  }
  const played: Played = { id: preset.id, tracks, letters, durMs: dur };
  if (cache.size > 2000) cache.clear();
  cache.set(key, played);
  return played;
};

/** An own animation (its layers) timed to a caption or text. */
export const playBuild = (build: TextBuild, text: string, durMs: number, id = 'own'): Played => {
  const words = text.split(/\s+/).filter(Boolean);
  return { id, tracks: [], durMs: Math.max(1, Math.round(durMs)), build, counts: { letters: Math.max(1, words.reduce((n, w) => n + graphemeCount(w), 0)), words: Math.max(1, words.length), lines: Math.max(1, Math.min(6, words.length)) } };
};

/** The whole block at a moment. */
export interface WholePose {
  opacity: number;
  /** How far it has moved, as shares of the picture's width and height (y down). */
  dx: number;
  dy: number;
  scale: number;
  /** Turned, in degrees clockwise (as a canvas turns). */
  angle: number;
  /** Blur, as a share of the picture's width. */
  blur: number;
  /** Extra space between letters now, in em, over the space it ends with. */
  spread: number;
}

const at = (p: Played, target: Target, input: string, ms: number) => {
  const t = p.tracks.find((x) => x.target === target && x.input === input);
  return t ? valueAt(t.keys, ms) : undefined;
};

/** Letter space as MotionCaption's preview turns it into em: (space − 1) × font height ÷ line share. */
const SPACE_EM = 1.36 / 0.8;

export const wholeAt = (p: Played, ms: number): WholePose => {
  const [cx, cy] = pt(at(p, 'move', 'Center', ms), [0.5, 0.5]);
  const space = p.tracks.find((t) => t.input === 'CharacterSpacing');
  const final = space ? num(space.keys[space.keys.length - 1]?.v, 1) : 1;
  return {
    opacity: Math.min(1, Math.max(0, num(at(p, 'text', 'Opacity1', ms), 1))),
    dx: cx - 0.5,
    dy: -(cy - 0.5),
    scale: Math.max(0, num(at(p, 'move', 'Size', ms), 1)),
    angle: -num(at(p, 'move', 'Angle', ms), 0),
    blur: Math.max(0, num(at(p, 'text', 'SoftnessX1', ms), 0)) * 0.0003,
    spread: space ? (num(valueAt(space.keys, ms), final) - final) * SPACE_EM : 0,
  };
};

/** One letter at a moment. */
export interface LetterPose {
  opacity: number;
  /** Offset as shares of the picture's width (y down). */
  ox: number;
  oy: number;
  sx: number;
  sy: number;
}

const STILL_LETTER: LetterPose = { opacity: 1, ox: 0, oy: 0, sx: 1, sy: 1 };

const letterTracksAt = (tracks: TimedTrack[], ms: number): LetterPose => {
  const get = (input: string) => {
    const t = tracks.find((x) => x.input === input);
    return t ? valueAt(t.keys, ms) : undefined;
  };
  const [ox, oy] = pt(get('CharacterOffset'), [0, 0]);
  return { opacity: Math.min(1, Math.max(0, num(get('Opacity1'), 1))), ox, oy: -oy, sx: num(get('CharacterSizeX'), 1), sy: num(get('CharacterSizeY'), 1) };
};

/** A shuffled order of n letters that is the same every time (so the preview and the MP4 agree). */
const shuffles = new Map<number, number[]>();
const shuffledTurns = (n: number): number[] => {
  const known = shuffles.get(n);
  if (known) return known;
  const turns = Array.from({ length: n }, (_, i) => i);
  let seed = 2654435761 ^ n;
  for (let i = n - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [turns[i], turns[j]] = [turns[j], turns[i]];
  }
  if (shuffles.size > 200) shuffles.clear();
  shuffles.set(n, turns);
  return turns;
};

/** When letter `k` of `n` takes its turn, by the order. */
export const letterTurn = (order: MotionOrder, k: number, n: number): number =>
  order === 'rtl' ? n - 1 - k : order === 'center' ? Math.round(Math.abs(k - (n - 1) / 2)) : order === 'random' ? (shuffledTurns(n)[k] ?? k) : k;

/** Letter `k` of `n` (counting spaces and line breaks, as MotionCaption does) at a moment; still when the animation moves no letters. */
export const letterAt = (p: Played, ms: number, k: number, n: number): LetterPose => {
  if (!p.letters) return STILL_LETTER;
  const turn = letterTurn(p.letters.order, k, n);
  return letterTracksAt(
    p.tracks.filter((t) => t.target === 'letters'),
    ms - turn * p.letters.stepMs
  );
};

/** When the letters (of `n`) have all landed. */
const lettersDoneMs = (p: Played, n: number) => {
  if (!p.letters) return 0;
  const last = Math.max(0, ...p.tracks.filter((t) => t.target === 'letters').flatMap((t) => t.keys.map((k) => k.ms)));
  return last + Math.max(0, n - 1) * p.letters.stepMs;
};

/** Must the letters be drawn one by one now (they move, or the space between them changes)? */
export const lettersMoveAt = (p: Played, ms: number, n: number): boolean => {
  if (p.letters && ms < lettersDoneMs(p, n)) return true;
  const space = p.tracks.find((t) => t.input === 'CharacterSpacing');
  return Boolean(space && Math.abs(wholeAt(p, ms).spread) > 1e-3);
};

/**
 * The stretches (ms from the start) in which anything moves, for drawing an
 * MP4 a frame at a time there and once for each still stretch between.
 */
export const movingSpans = (p: Played, n: number): [number, number][] => {
  if (p.build && p.counts) return buildSpans(p.build, p.durMs, p.counts);
  const spans: [number, number][] = [];
  for (const t of p.tracks) {
    for (let i = 0; i + 1 < t.keys.length; i++) {
      const a = t.keys[i];
      const b = t.keys[i + 1];
      if (b.ms > a.ms && JSON.stringify(a.v) !== JSON.stringify(b.v)) spans.push([a.ms, b.ms]);
    }
  }
  if (p.letters && n > 1) {
    const first = Math.min(...p.tracks.filter((t) => t.target === 'letters').flatMap((t) => t.keys.map((k) => k.ms)), 0);
    spans.push([first, lettersDoneMs(p, n)]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([s[0], s[1]]);
  }
  return merged.map(([a, b]) => [Math.max(0, a), Math.min(p.durMs, b)]);
};

/** How often an MP4 draws a moving animation. */
export const MOTION_STEP_MS = 1000 / 30;
/**
 * Which step `ms` falls in. Pictures are taken in the middle of their step, so
 * it is counted down, never to the nearest: rounding put some neighbours in
 * one step, and an MP4 then held a picture twice as long (a judder).
 */
export const motionStep = (ms: number) => Math.floor(ms / MOTION_STEP_MS + 1e-3);

/**
 * The moment an MP4 draws for `ms`: inside a moving stretch, the nearest step;
 * in a still stretch, its start (the look is the same all through it).
 */
export const frameMs = (p: Played, ms: number, n: number): number => {
  const spans = movingSpans(p, n);
  let still = 0;
  for (const [a, b] of spans) {
    if (ms < a) break;
    if (ms <= b) return motionStep(ms) * MOTION_STEP_MS;
    still = b;
  }
  return still;
};

/* ---------- words ---------- */

/** What one word of a caption can be given on its own. */
export type WordEffect = 'none' | 'pop' | 'shake' | 'glow' | 'bounce';
export const WORD_EFFECTS: { id: WordEffect; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'pop', label: 'Pop' },
  { id: 'shake', label: 'Shake' },
  { id: 'glow', label: 'Glow' },
  { id: 'bounce', label: 'Bounce' },
];

const WORD_FX: Record<'pop' | 'shake' | 'bounce', TimedTrack[]> = {
  pop: [
    { target: 'word', input: 'CharacterSizeX', keys: [{ ms: 150, v: 1, ease: EASE.out }, { ms: 330, v: 1.12, ease: EASE.inOut }, { ms: 520, v: 1, ease: EASE.linear }] },
    { target: 'word', input: 'CharacterSizeY', keys: [{ ms: 150, v: 1, ease: EASE.out }, { ms: 330, v: 1.12, ease: EASE.inOut }, { ms: 520, v: 1, ease: EASE.linear }] },
    { target: 'word', input: 'CharacterOffset', keys: [{ ms: 150, v: [0, 0], ease: EASE.out }, { ms: 330, v: [0, 0.003], ease: EASE.inOut }, { ms: 520, v: [0, 0], ease: EASE.linear }] },
  ],
  shake: [
    {
      target: 'word',
      input: 'CharacterOffset',
      keys: [
        [150, 0],
        [200, 0.004],
        [250, -0.004],
        [300, 0.003],
        [350, -0.002],
        [400, 0.001],
        [450, 0],
      ].map(([ms, x]) => ({ ms, v: [x, 0] as const, ease: EASE.linear })),
    },
  ],
  bounce: [
    {
      target: 'word',
      input: 'CharacterOffset',
      keys: [
        { ms: 150, v: [0, 0], ease: EASE.out },
        { ms: 300, v: [0, 0.012], ease: EASE.in },
        { ms: 450, v: [0, 0], ease: EASE.out },
        { ms: 540, v: [0, 0.004], ease: EASE.in },
        { ms: 620, v: [0, 0], ease: EASE.linear },
      ],
    },
  ],
};

/** A word's own effect at `ms` from when its letters have come in. */
export const wordFxAt = (effect: WordEffect, ms: number): LetterPose => {
  if (effect === 'none' || effect === 'glow') return STILL_LETTER;
  return letterTracksAt(WORD_FX[effect], ms);
};
/** A word effect moves between these ms. */
export const WORD_FX_SPAN: [number, number] = [150, 620];

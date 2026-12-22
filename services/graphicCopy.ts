/*
 * Copy animation, the whole graphic: a reference's lower third or title card
 * as parts (texts, bars, lines, discs, rings, a logo, sparks), each with its
 * own measured way in and out, remade as a motion comp with a clear
 * background in the user's words. The comp is an ordinary one: it opens in
 * Motion, and the preview, the MP4 and a see-through .mov draw it the same.
 * Nothing here reads a video (services/graphicScan.ts does) or translates.
 */
import type { Ease, Keyed, Layer, Comp, Prop, ShapeItem, TextAnimator, Vec } from './comp/model.ts';
import { measureText } from './comp/presets.ts';
import { bezierEase } from './comp/value.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';
import { faceFor, type FontKind } from './fontKinds.ts';
import type { ShareBox } from './screenText.ts';
import type { Order } from './graphicParts.ts';

export type Curve = [number, number, number, number];
/** Where a part is at a moment, against its settled place: its middle's offset (shares of the picture), its size, how much shows, its turn, and how much of its line is drawn. */
export interface PartKey {
  /** Seconds from the graphic's start. */
  t: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
  r?: number;
  d?: number;
}
/** A way in (ending settled) or out (starting settled). With a curve it is two keys eased by it; else its keys are joined straight. */
export interface Move {
  keys: PartKey[];
  curve?: Curve;
}
export type PartKind = 'text' | 'shape' | 'picture' | 'effect';
export type CopyForm = 'text' | 'rect' | 'ellipse' | 'ring' | 'frame' | 'picture' | 'sparks';
export type ReadyMotion = 'exact' | 'rise' | 'slide' | 'pop' | 'fade' | 'wipe' | 'slam' | 'none';
export const READY_MOTIONS: [ReadyMotion, string][] = [
  ['exact', 'Exact, as measured'],
  ['rise', 'Rise'],
  ['slide', 'Slide in'],
  ['pop', 'Pop'],
  ['fade', 'Fade'],
  ['wipe', 'Wipe'],
  ['slam', 'Slam'],
  ['none', 'No motion'],
];

/** What the user changed on a part; what is not here is as the reference. */
export interface PartEdit {
  /** Left out of the copy. */
  off?: boolean;
  /** In the copy, not shown. */
  hidden?: boolean;
  motion?: ReadyMotion;
  noIn?: boolean;
  noOut?: boolean;
  speed?: number;
  /** Seconds later (or earlier) than in the reference. */
  shift?: number;
  dx?: number;
  dy?: number;
  size?: number;
  curve?: Curve;
  color?: string;
  by?: Order['by'];
  step?: number;
  /** A bar or a line as wide as the words. */
  follow?: boolean;
  /** The user's own picture instead of the cut-out. */
  image?: PartImage;
  font?: string;
}
export interface PartImage {
  src: string;
  w: number;
  h: number;
}
export interface CopyPart {
  id: string;
  name: string;
  kind: PartKind;
  form: CopyForm;
  /** Its settled box, shares of the picture. */
  box: ShareBox;
  color: string;
  /** Corner radius and line width, shares of the picture's height. */
  round?: number;
  stroke?: number;
  image?: PartImage;
  /** A text's words in the reference, the find they came from, and how they are set. */
  text?: string;
  find?: string;
  face?: { kind: FontKind; font: string; weight: number; italic?: boolean };
  /** Letter size and baseline (its first line's), shares of the picture's height. */
  letter?: number;
  base?: number;
  align?: 'left' | 'center' | 'right';
  order?: Order;
  sparks?: { rate: number; size: number; rise: number; life: number };
  in: Move | null;
  out: Move | null;
  /** When it is there, seconds from the graphic's start: from its first key to its last. */
  from: number;
  to: number;
  /** Where along its line a self-drawing ring or frame starts, 0–1. */
  drawFrom?: number;
  /** 0 the lowest. */
  z: number;
  /** How alike the remade part is to what was seen, 0–100, measured. */
  fit: number;
  edit: PartEdit;
}
export interface Graphic {
  id: string;
  name: string;
  /** Its stretch of the reference, seconds. */
  start: number;
  end: number;
  /** The reference's picture, width over height. */
  aspect: number;
  parts: CopyPart[];
  /** The words by language, then by part. */
  words: Record<string, Record<string, string>>;
  /** Which of them came from Automatic. */
  auto?: Record<string, Record<string, boolean>>;
  /** Colours changed everywhere they are used: the reference's to the user's. */
  colors?: Record<string, string>;
  fonts?: Record<string, string>;
  /** Which find of the reference it was made from (its first text), to know it again. */
  spot?: string;
  /** On the timeline as a clip for each layer. */
  split?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, k = 1000) => Math.round(v * k) / k;
export const SETTLED: Omit<PartKey, 't'> = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
export const seconds = (g: Pick<Graphic, 'start' | 'end'>) => Math.max(0.2, g.end - g.start);

/* ---------- tidy keys ---------- */

const CHANNELS = ['x', 'y', 'sx', 'sy', 'o', 'r', 'd'] as const;
type Channel = (typeof CHANNELS)[number];
/** What is too little to see, by channel. */
const FINE: Record<Channel, number> = { x: 0.003, y: 0.004, sx: 0.015, sy: 0.015, o: 0.05, r: 2, d: 0.02 };
const rest = (c: Channel) => (c === 'sx' || c === 'sy' || c === 'o' || c === 'd' ? 1 : 0);
const get = (k: PartKey, c: Channel) => k[c] ?? rest(c);

/** Keys a straight line through their neighbours already gives, left out (within what the eye can tell). */
export const thinKeys = (keys: PartKey[], slack = 1): PartKey[] => {
  if (keys.length <= 2) return keys;
  const a = keys[0];
  const b = keys[keys.length - 1];
  let worst = 0;
  let at = 0;
  for (let i = 1; i < keys.length - 1; i++) {
    const p = (keys[i].t - a.t) / Math.max(1e-6, b.t - a.t);
    for (const c of CHANNELS) {
      const miss = Math.abs(get(keys[i], c) - (get(a, c) + (get(b, c) - get(a, c)) * p)) / FINE[c];
      if (miss > worst) {
        worst = miss;
        at = i;
      }
    }
  }
  if (worst <= slack) return [a, b];
  return [...thinKeys(keys.slice(0, at + 1), slack).slice(0, -1), ...thinKeys(keys.slice(at), slack)];
};

const CURVES: Curve[] = [
  [0, 0, 1, 1], [0.25, 0.1, 0.25, 1], [0.42, 0, 1, 1], [0, 0, 0.58, 1], [0.42, 0, 0.58, 1], [0.215, 0.61, 0.355, 1], [0.55, 0.055, 0.675, 0.19], [0.645, 0.045, 0.355, 1],
  [0.165, 0.84, 0.44, 1], [0.895, 0.03, 0.685, 0.22], [0.19, 1, 0.22, 1], [0.95, 0.05, 0.795, 0.035], [0.175, 0.885, 0.32, 1.275], [0.34, 1.56, 0.64, 1], [0.77, 0, 0.175, 1],
];
/**
 * Keys as one eased move from the first to the last, when a single curve
 * tells it as well as they do: then the user gets two keys and a curve to
 * bend, not thirty keys.
 */
export const easedMove = (keys: PartKey[]): Move => {
  const thin = thinKeys(keys);
  if (keys.length < 4 || thin.length <= 2) return { keys: thin };
  const a = keys[0];
  const b = keys[keys.length - 1];
  const moving = CHANNELS.filter((c) => Math.abs(get(a, c) - get(b, c)) > FINE[c] * 2);
  if (!moving.length) return { keys: thin };
  const span = Math.max(1e-6, b.t - a.t);
  const cost = (e: Curve) => {
    let worst = 0;
    let sum = 0;
    for (const k of keys) {
      const p = bezierEase(e, (k.t - a.t) / span);
      for (const c of CHANNELS) {
        const miss = Math.abs(get(k, c) - (get(a, c) + (get(b, c) - get(a, c)) * p)) / Math.max(FINE[c] * 4, Math.abs(get(b, c) - get(a, c)));
        worst = Math.max(worst, miss);
        sum += miss * miss;
      }
    }
    return { worst, rms: Math.sqrt(sum / (keys.length * moving.length)) };
  };
  let best = CURVES[0];
  let err = cost(best).rms;
  for (const e of CURVES) {
    const c = cost(e).rms;
    if (c < err) [best, err] = [e, c];
  }
  for (let step = 0.16; step > 0.015; step /= 2)
    for (let i = 0; i < 4; i++)
      for (const d of [step, -step]) {
        const e = [...best] as Curve;
        e[i] = i % 2 ? clamp(e[i] + d, -0.6, 1.8) : clamp(e[i] + d, 0, 1);
        const c = cost(e).rms;
        if (c < err) [best, err] = [e, c];
      }
  return err < 0.055 && cost(best).worst < 0.16 ? { keys: [a, b], curve: best.map((v) => round(v, 100)) as Curve } : { keys: thin };
};

/* ---------- a part's move, as the user has it ---------- */

const readyFrom = (motion: ReadyMotion, part: CopyPart): Omit<PartKey, 't'> => {
  switch (motion) {
    case 'slide':
      return { ...SETTLED, x: -(part.box.x + part.box.w) - 0.02 };
    case 'rise':
      return { ...SETTLED, y: Math.max(0.03, part.box.h * 0.7), o: 0 };
    case 'pop':
      return { ...SETTLED, sx: 0, sy: 0 };
    case 'fade':
      return { ...SETTLED, o: 0 };
    case 'wipe':
      return part.form === 'ring' || part.form === 'frame' ? { ...SETTLED, d: 0 } : { ...SETTLED, x: -part.box.w / 2, sx: 0 };
    case 'slam':
      return { ...SETTLED, sx: 2.1, sy: 2.1, o: 0 };
    default:
      return SETTLED;
  }
};
const READY_CURVE: Partial<Record<ReadyMotion, Curve>> = { pop: [0.34, 1.56, 0.64, 1], slam: [0.55, 0.055, 0.675, 0.19] };

/** When a part starts and ends in the copy, with its shift. */
export const spanOf = (p: CopyPart, more = 0) => ({ from: p.from + (p.edit.shift ?? 0), to: p.to + (p.edit.shift ?? 0) + more });

/** A part's way in, as the user has it: measured or ready-made, at its speed, along its curve. */
export const moveIn = (p: CopyPart): Move | null => {
  const e = p.edit;
  if (e.noIn || e.motion === 'none') return null;
  let m = p.in;
  if (e.motion && e.motion !== 'exact') {
    const long = m ? clamp(m.keys[m.keys.length - 1].t - m.keys[0].t, 0.25, 1.2) : 0.45;
    m = { keys: [{ t: p.from, ...readyFrom(e.motion, p) }, { t: p.from + long, ...SETTLED }], curve: READY_CURVE[e.motion] ?? [0.16, 1, 0.3, 1] };
  }
  if (!m || m.keys.length < 2) return null;
  const t0 = m.keys[0].t;
  const speed = e.speed ?? 1;
  const at = (k: PartKey) => ({ ...k, t: round(t0 + (k.t - t0) / speed + (e.shift ?? 0)) });
  if (e.curve) return { keys: [at(m.keys[0]), at(m.keys[m.keys.length - 1])], curve: e.curve };
  return { keys: m.keys.map(at), ...(m.curve ? { curve: m.curve } : {}) };
};
/** Its way out, `more` seconds later than in the reference (a longer copy holds longer). */
export const moveOut = (p: CopyPart, more = 0): Move | null => {
  if (p.edit.noOut || !p.out || p.out.keys.length < 2) return null;
  return { ...p.out, keys: p.out.keys.map((k) => ({ ...k, t: round(k.t + (p.edit.shift ?? 0) + more) })) };
};

const within = (m: Move, t: number): Omit<PartKey, 't'> => {
  const { keys, curve } = m;
  if (t <= keys[0].t) return keys[0];
  const i = keys.findIndex((k) => k.t >= t);
  if (i < 0) return keys[keys.length - 1];
  const a = keys[i - 1];
  const b = keys[i];
  let p = (t - a.t) / Math.max(1e-6, b.t - a.t);
  if (curve && keys.length === 2) p = bezierEase(curve, p);
  const mix = (c: Channel) => get(a, c) + (get(b, c) - get(a, c)) * p;
  return { x: mix('x'), y: mix('y'), sx: mix('sx'), sy: mix('sy'), o: clamp(mix('o'), 0, 1), r: mix('r'), d: clamp(mix('d'), 0, 1) };
};
/** Where a part is `t` seconds into the copy (its first letter, for a text that comes in letter by letter); null when it is not there. */
export const poseOf = (p: CopyPart, t: number, more = 0): Omit<PartKey, 't'> | null => {
  const { from, to } = spanOf(p, more);
  if (t < from - 1e-6 || t > to + 1e-6) return null;
  const a = moveIn(p);
  const b = moveOut(p, more);
  if (b && t >= b.keys[0].t) return within(b, t);
  return a ? within(a, t) : SETTLED;
};

/** How alike a part moves to the reference with the user's changes, 0–100: its measured likeness, less what they moved it. */
export const likenessOf = (p: CopyPart): number => {
  const e = p.edit;
  const plain: CopyPart = { ...p, edit: {} };
  let sum = 0;
  let n = 0;
  const near = (t: number) => [plain, p].some((q) => [moveIn(q), moveOut(q)].some((m) => m && t >= m.keys[0].t - 0.05 && t <= m.keys[m.keys.length - 1].t + 0.05));
  const a0 = spanOf(plain);
  const b0 = spanOf(p);
  for (let t = Math.min(a0.from, b0.from) - 0.04; t <= Math.max(a0.to, b0.to) + 0.04; t += 0.02) {
    const a = poseOf(plain, t);
    const b = poseOf(p, t);
    if (!a !== !b) {
      sum += 1;
      n++;
      continue;
    }
    if (!a || !b || !near(t)) continue;
    n++;
    sum += Math.min(1, Math.abs(a.x - b.x) * 4 + Math.abs(a.y - b.y) * 6 + (Math.abs(a.sx - b.sx) + Math.abs(a.sy - b.sy)) * 0.4 + Math.abs(a.o - b.o) * 0.8 + Math.abs((a.d ?? 1) - (b.d ?? 1)) * 0.8);
  }
  const placed = Math.min(20, Math.hypot((e.dx ?? 0) * 60, (e.dy ?? 0) * 60)) + Math.abs((e.size ?? 1) - 1) * 25;
  const letters = p.kind === 'text' && ((e.by && e.by !== (p.order?.by ?? 'whole')) || (e.step !== undefined && Math.abs(e.step - (p.order?.step ?? 0)) > 0.01)) ? 8 : 0;
  return Math.round(clamp(p.fit - (n ? (100 * sum) / n : 0) - placed - letters, 0, 100));
};

/* ---------- the words ---------- */

export const colourOf = (g: Graphic, p: CopyPart) => p.edit.color ?? g.colors?.[p.color] ?? p.color;
/** The words a text part says in `lang` ('' when none are given); `null` asks for the reference's own. */
export const wordsOf = (g: Graphic, p: CopyPart, lang: string | null) => (lang === null ? (p.text ?? '') : (g.words[lang]?.[p.id] ?? ''));

interface SetText {
  font: string;
  weight: number;
  italic?: boolean;
  /** Letter size and widest line, comp pixels. */
  size: number;
  width: number;
}
/** How a text part's words are set in a language: the face that draws them, and a size that keeps them in their room. */
export const setText = (g: Graphic, p: CopyPart, lang: string | null, W: number, H: number): SetText => {
  const words = wordsOf(g, p, lang) || p.text || '';
  const own = p.edit.font ?? (lang === null ? undefined : g.fonts?.[lang]);
  const indic = /[\u0900-\u0dff]/.test(words);
  const face = lang === null || (!indic && !own) ? { font: p.face?.font ?? 'Segoe UI', weight: p.face?.weight ?? 700, italic: p.face?.italic } : own ? { font: own, weight: p.face?.weight ?? 700 } : { ...faceFor(p.face?.kind ?? 'sans', words), weight: p.face?.weight ?? 700 };
  let size = (p.letter ?? p.box.h) * H * (p.edit.size ?? 1) * (indic ? 0.94 : 1);
  const lines = words.split('\n');
  const wide = () => Math.max(1, ...lines.map((l) => measureText(l, face.font, face.weight, size)));
  let width = wide();
  const room = roomOf(g, p) * W * (p.edit.size ?? 1);
  if (width > room) {
    size *= room / width;
    width = wide();
  }
  return { font: face.font, weight: face.weight, ...('italic' in face && face.italic ? { italic: true } : {}), size, width };
};
/** The bar a text sits on, if any. */
const plateOf = (g: Graphic, p: CopyPart) =>
  g.parts
    .filter((b) => b.form === 'rect' && !b.edit.off && b.box.x <= p.box.x + 0.01 && b.box.x + b.box.w >= p.box.x + p.box.w - 0.01 && b.box.y <= p.box.y + 0.01 && b.box.y + b.box.h >= p.box.y + p.box.h - 0.01)
    .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
/** How wide its words may run, a share of the picture: to the end of its bar (as far from it as on the other side), else a little past the reference's. */
const roomOf = (g: Graphic, p: CopyPart) => {
  const bar = plateOf(g, p);
  if (bar?.edit.follow) return 0.96 - p.box.x;
  if (bar) {
    const right = bar.box.x + bar.box.w - (p.box.x + p.box.w);
    const spare = p.align === 'center' ? Math.min(p.box.x - bar.box.x, right) * 2 : right;
    return p.box.w + Math.max(0, spare * 0.75);
  }
  return Math.min(0.96, Math.max(p.box.w * 1.2, p.align === 'center' ? 0.8 : Math.min(0.94 - p.box.x, p.box.w * 1.6)));
};

/** Where a part rests in the copy, before it is moved by hand: a text as wide as its own words, a bar as `boxIn`. */
export const restOf = (g: Graphic, p: CopyPart, lang: string): ShareBox => {
  const { w, h } = compSize(g.aspect);
  if (p.kind !== 'text' || !wordsOf(g, p, lang).trim()) return boxIn(g, p, lang, w, h);
  const wide = setText(g, p, lang, w, h).width / w / (p.edit.size ?? 1);
  const x = p.align === 'center' ? p.box.x + p.box.w / 2 - wide / 2 : p.align === 'right' ? p.box.x + p.box.w - wide : p.box.x;
  return { ...p.box, x, w: wide };
};

/** A bar's or line's box in the copy: as the reference's, or as wide as the words over or beside it. */
export const boxIn = (g: Graphic, p: CopyPart, lang: string | null, W: number, H: number): ShareBox => {
  if (!p.edit.follow || p.form !== 'rect') return p.box;
  const texts = g.parts.filter((t) => t.kind === 'text' && !t.edit.off && t.box.x < p.box.x + p.box.w && t.box.x + t.box.w > p.box.x);
  if (!texts.length) return p.box;
  const right = (t: CopyPart, w: number) => (t.align === 'center' ? t.box.x + t.box.w / 2 + w / 2 : t.box.x + w);
  const was = Math.max(...texts.map((t) => t.box.x + t.box.w));
  const now = Math.max(...texts.map((t) => right(t, setText(g, t, lang, W, H).width / W)));
  if (texts.every((t) => t.align === 'center')) {
    const w = clamp(p.box.w + (now - was) * 2, 0.02, 1);
    return { ...p.box, x: p.box.x + p.box.w / 2 - w / 2, w };
  }
  return { ...p.box, w: clamp(p.box.w + now - was, 0.02, 1.2) };
};

/* ---------- the comp ---------- */

/** The comp's size for a picture's shape: 1920 on its long side. */
export const compSize = (aspect: number) => (aspect >= 1 ? { w: 1920, h: Math.round(1920 / aspect / 2) * 2 } : { w: Math.round((1920 * aspect) / 2) * 2, h: 1920 });

/** A curve as an expression over `p`, 0–1: twelve straight pieces, near enough to the eye. */
const curveText = (e: Curve | undefined) => {
  if (!e) return 'p';
  const n = 12;
  const v = Array.from({ length: n + 1 }, (_, i) => round(bezierEase(e, i / n)));
  let out = `${v[n]}`;
  for (let i = n - 1; i >= 0; i--) out = `(p < ${round((i + 1) / n)} ? ${v[i]} + (p - ${round(i / n)}) * ${round((v[i + 1] - v[i]) * n)} : ${out})`;
  return out;
};

/** One channel of the moves in and out as a property: still when nothing moves it. */
const prop = <T extends number | Vec>(a: Move | null, b: Move | null, of: (k: Omit<PartKey, 't'>) => T): Prop<T> => {
  const keys: Keyed<T>['k'] = [];
  const same = (u: T, v: T) => JSON.stringify(u) === JSON.stringify(v);
  for (const m of [a, b]) {
    if (!m) continue;
    const eased: Ease = m.curve && m.keys.length === 2 ? m.curve : 'linear';
    m.keys.forEach((k, i) => keys.push({ t: k.t, v: of(k), ...(i < m.keys.length - 1 ? { e: eased } : { e: 'hold' as const }) }));
  }
  const still = of(SETTLED);
  if (!keys.length || keys.every((k) => same(k.v, still))) return still;
  return { k: keys.sort((x, y) => x.t - y.t) };
};

/** One part as a layer of a comp W×H, `more` seconds longer than the reference. */
export const partLayer = (g: Graphic, p: CopyPart, lang: string | null, W: number, H: number, more = 0): Layer | null => {
  const e = p.edit;
  const color = lang === null ? p.color : colourOf(g, p);
  const span = spanOf(p, more);
  const inMove = moveIn(p);
  const outMove = moveOut(p, more);
  const size = e.size ?? 1;
  const base: Omit<Layer, 'type'> = { id: p.id, name: p.name, in: Math.max(0, round(span.from)), out: round(span.to), ...(e.hidden ? { hidden: true } : {}) };
  const dx = (e.dx ?? 0) * W;
  const dy = (e.dy ?? 0) * H;
  if (p.kind === 'text') {
    const words = wordsOf(g, p, lang);
    if (!words.trim()) return null;
    const set = setText(g, p, lang, W, H);
    const lines = words.split('\n').length;
    const justify = p.align ?? 'left';
    const left = p.box.x * W;
    const mid = (p.box.x + p.box.w / 2) * W;
    // It grows and turns about its own middle, wherever its words end.
    const ax = justify === 'left' ? set.width / 2 : justify === 'right' ? -set.width / 2 : 0;
    const ay = -set.size * 0.35 + ((lines - 1) * set.size * 1.2) / 2;
    const cx = (justify === 'left' ? left + set.width / 2 : justify === 'right' ? left + p.box.w * W - set.width / 2 : mid) + dx;
    const cy = (p.base ?? p.box.y + p.box.h) * H + ay + dy;
    const by = e.by ?? p.order?.by ?? 'whole';
    const units = by === 'word' ? words.trim().split(/\s+/).length : Array.from(words.replace(/\s+/g, '')).length;
    const refUnits = by === 'word' ? (p.text ?? '').trim().split(/\s+/).length : Array.from((p.text ?? '').replace(/\s+/g, '')).length;
    // As long from the first to the last as in the reference, however many letters these words have.
    const step = by === 'whole' ? 0 : e.step !== undefined ? e.step : p.order && p.order.by === by ? (p.order.step * Math.max(1, refUnits - 1)) / Math.max(1, units - 1) : by === 'word' ? 0.09 : 0.025;
    const text = { text: words, font: set.font, weight: set.weight, ...(set.italic ? { italic: true } : {}), size: round(set.size, 10), fill: color, justify, leading: round(set.size * 1.2, 10) };
    const place = (k: Omit<PartKey, 't'>): Vec => [round(cx + k.x * W, 10), round(cy + k.y * H, 10)];
    if (by === 'whole' || !inMove) {
      return {
        ...base,
        type: 'text',
        text,
        transform: {
          anchor: [round(ax, 10), round(ay, 10)],
          position: prop(inMove, outMove, place),
          scale: prop(inMove, outMove, (k) => [round(k.sx * 100, 10), round(k.sy * 100, 10)]),
          opacity: prop(inMove, outMove, (k) => round(k.o * 100, 10)),
          rotation: prop(inMove, outMove, (k) => round(k.r ?? 0, 10)),
        },
      };
    }
    // One unit after another, each on the measured way in.
    const first = inMove.keys[0];
    const last = inMove.keys[inMove.keys.length - 1];
    const dur = Math.max(0.02, last.t - first.t);
    const pre = `var p = clamp((time - ${round(first.t)} - (textIndex - 1) * ${round(step, 10000)}) / ${round(dur)}, 0, 1);`;
    const basedOn = by === 'word' ? ('words' as const) : ('charsNoSpaces' as const);
    const along = (amount: string): TextAnimator['selectors'] => [{ type: 'expression', basedOn, amount: `${pre} 100 * (1 - (${amount}))` }];
    const eased = curveText(inMove.curve ?? (inMove.keys.length > 2 ? [0.215, 0.61, 0.355, 1] : undefined));
    const animators: TextAnimator[] = [];
    if (Math.abs(first.x) > 0.001 || Math.abs(first.y) > 0.001) animators.push({ name: 'Moves in', props: { position: [round(first.x * W, 10), round(first.y * H, 10)] }, selectors: along(eased) });
    if (Math.abs(first.sx - 1) > 0.01 || Math.abs(first.sy - 1) > 0.01) animators.push({ name: 'Grows in', props: { scale: [round(first.sx * 100, 10), round(first.sy * 100, 10)] }, selectors: along(eased) });
    // Not to be seen before its turn; a part that does not fade shows at once.
    animators.push({ name: 'Shows', props: { opacity: 0 }, selectors: first.o < 0.9 && dur > 0.05 ? along(`Math.min(1, ${eased})`) : along('p > 0 ? 1 : 0') });
    return {
      ...base,
      type: 'text',
      text: { ...text, animators, groupAlign: [0, -35] },
      transform: {
        anchor: [round(ax, 10), round(ay, 10)],
        position: prop(null, outMove, place),
        scale: prop(null, outMove, (k) => [round(k.sx * 100, 10), round(k.sy * 100, 10)]),
        opacity: prop(null, outMove, (k) => round(k.o * 100, 10)),
      },
    };
  }
  const box = boxIn(g, p, lang, W, H);
  const bw = box.w * W;
  const bh = box.h * H;
  // A share of the reference's own width moved is a share of this one's: a wipe still starts at the bar's left.
  const wider = box.w / Math.max(1e-6, p.box.w);
  const cx = (box.x + box.w / 2) * W + dx;
  const cy = (box.y + box.h / 2) * H + dy;
  const position = prop(inMove, outMove, (k): Vec => [round(cx + k.x * W * (k.sx < 0.999 ? wider : 1), 10), round(cy + k.y * H, 10)]);
  const scale = prop(inMove, outMove, (k): Vec => [round(k.sx * 100 * size, 10), round(k.sy * 100 * size, 10)]);
  const opacity = prop(inMove, outMove, (k) => round(k.o * 100, 10));
  const rotation = prop(inMove, outMove, (k) => round(k.r ?? 0, 10));
  if (p.form === 'picture') {
    const image = e.image ?? p.image;
    if (!image) return null;
    // Fitted in the reference's room, its own shape kept.
    const fit = Math.min(bw / image.w, bh / image.h);
    return {
      ...base,
      type: 'image',
      image,
      transform: { anchor: [image.w / 2, image.h / 2], position, scale: prop(inMove, outMove, (k): Vec => [round(k.sx * 100 * size * fit, 100), round(k.sy * 100 * size * fit, 100)]), opacity, rotation },
    };
  }
  if (p.form === 'sparks') {
    const s = p.sparks ?? { rate: 12, size: 0.008, rise: 0.12, life: 1.6 };
    return {
      ...base,
      type: 'shape',
      particles: { shape: 'circle', colors: [color], rate: s.rate, life: s.life, size: round(s.size * H * size, 10), speed: round((s.rise * H) / 0.65, 10), gravity: 0, spread: round(clamp((bw / Math.max(1, s.rise * H)) * 0.45, 0.1, 3) * 100, 10), floor: 4000 },
      transform: { position: [round(cx, 10), round(cy + bh / 2, 10)], opacity },
    };
  }
  const shape: ShapeItem[] =
    p.form === 'rect'
      ? [{ ty: 'rect', size: [round(bw, 10), round(bh, 10)], roundness: round((p.round ?? 0) * H, 10) }, { ty: 'fill', color }]
      : p.form === 'ellipse'
        ? [{ ty: 'ellipse', size: [round(bw, 10), round(bh, 10)] }, { ty: 'fill', color }]
        : (() => {
            const w = Math.max(1, (p.stroke ?? 0.005) * H);
            const drawn = [...(inMove?.keys ?? []), ...(outMove?.keys ?? [])].some((k) => k.d !== undefined && k.d < 0.999);
            const items: ShapeItem[] = [p.form === 'ring' ? { ty: 'ellipse', size: [round(bw - w, 10), round(bh - w, 10)] } : { ty: 'rect', size: [round(bw - w, 10), round(bh - w, 10)], roundness: 0 }];
            if (drawn) items.push({ ty: 'trim', start: 0, end: prop(inMove, outMove, (k) => round((k.d ?? 1) * 100, 10)), offset: round((p.drawFrom ?? 0) * 360, 10) });
            items.push({ ty: 'stroke', color, width: round(w, 10), cap: 'butt' });
            return items;
          })();
  return { ...base, type: 'shape', shapes: [{ ty: 'group', name: p.name, items: shape }], transform: { position, scale, opacity, rotation } };
};

/** The copy's length: the reference's, or as long as its clip was made. */
export const graphicComp = (g: Graphic, lang: string | null, opts: { length?: number; only?: string } = {}): Comp => {
  const { w, h } = compSize(g.aspect);
  const own = seconds(g);
  const length = Math.max(0.2, opts.length ?? own);
  const parts = [...g.parts].filter((p) => (lang === null || !p.edit.off) && (!opts.only || p.id === opts.only)).sort((a, b) => b.z - a.z);
  const layers = parts.map((p) => partLayer(g, lang === null ? { ...p, edit: {} } : p, lang, w, h, length - own)).filter((l): l is Layer => Boolean(l));
  return { w, h, fps: 30, duration: round(length), layers, name: g.name };
};

/* ---------- on the timeline ---------- */

/** The languages with any words given for the graphic's texts (every language, when it has no text). */
export const readyLangs = (g: Graphic, langs: string[]) => {
  const texts = g.parts.filter((p) => p.kind === 'text' && !p.edit.off);
  return texts.length ? langs.filter((l) => texts.some((p) => g.words[l]?.[p.id]?.trim())) : langs.slice(0, 1);
};

/** The items of a graphic already on the timeline. */
export const placedOf = (texts: TextItem[], g: Pick<Graphic, 'id'>) => texts.filter((t) => t.copy?.graphic === g.id);

const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * The graphic on the timeline in each language: one clip of all its layers, or
 * (`split`) a clip for each layer on a track of its own. What is there already
 * keeps its place and length; what no longer belongs goes.
 */
export const placeGraphic = (texts: TextItem[], g: Graphic, langs: string[], opts: { at: number; limit: number; split: boolean; ref?: string }): { texts: TextItem[]; made: TextItem[] } => {
  const own = seconds(g);
  const made: TextItem[] = [];
  const title = g.parts.filter((q) => q.kind === 'text').sort((x, y) => y.box.h - x.box.h)[0];
  const whole = [...g.parts].filter((p) => !p.edit.off).sort((x, y) => x.z - y.z);
  const item = (lang: string, part: CopyPart | null, at: { start: number; end: number }, old?: TextItem): TextItem | null => {
    const comp = graphicComp(g, lang, { length: at.end - at.start, ...(part ? { only: part.id } : {}) });
    if (!comp.layers.length) return null;
    const words = (part ? (part.kind === 'text' ? wordsOf(g, part, lang) : part.name) : title ? wordsOf(g, title, lang) : g.name) || g.name;
    return {
      ...(old ?? { ...newTextItem(at.start, opts.limit), id: newId(), x: 0.5, y: 0.5, animIn: 'none', animOut: 'none' }),
      text: words,
      sub: words,
      comp,
      start: at.start,
      end: at.end,
      copy: { lane: lang, from: g.name, graphic: g.id, ...(opts.ref ? { ref: opts.ref } : {}), ...(part ? { part: part.id, partName: part.name } : {}) },
    } as TextItem;
  };
  const add = (t: TextItem | null) => {
    if (t) made.push(t);
  };
  for (const lang of langs) {
    const here = placedOf(texts, g).filter((t) => t.copy?.lane === lang);
    const clips = here.filter((t) => !t.copy?.part);
    const pieces = here.filter((t) => t.copy?.part);
    const fresh = { start: opts.at, end: opts.at + Math.max(0.2, Math.min(own, opts.limit - opts.at)) };
    if (!opts.split) {
      for (const t of clips) add(item(lang, null, t, t));
      // Layers brought back into one clip, once for each place they were put.
      const starts = [...new Map(pieces.map((t) => [Math.round(t.start * 100), t])).values()];
      if (!clips.length) for (const t of starts.length ? starts.slice(0, 1) : []) add(item(lang, null, t, t));
      if (!here.length) add(item(lang, null, fresh));
      continue;
    }
    for (const t of clips) whole.forEach((p, i) => add(item(lang, p, t, i === 0 ? t : undefined)));
    for (const t of pieces) {
      const p = whole.find((q) => q.id === t.copy!.part);
      if (p) add(item(lang, p, t, t));
    }
    if (!clips.length) for (const p of whole) if (!pieces.some((t) => t.copy!.part === p.id)) add(item(lang, p, pieces[0] ?? fresh));
  }
  const byId = new Map(made.map((t) => [t.id, t]));
  const kept = texts.filter((t) => t.copy?.graphic !== g.id || byId.has(t.id) || !langs.includes(t.copy.lane)).map((t) => byId.get(t.id) ?? t);
  // Lowest first among those that start together: later ones are drawn over.
  const added = made.filter((t) => !texts.some((x) => x.id === t.id));
  return { texts: [...kept, ...added].sort((x, y) => x.start - y.start), made };
};

/** The copies whose clip was made longer or shorter, made again to hold that long: their way out stays at the end. */
export const refitCopies = (texts: TextItem[], graphics: Graphic[]): TextItem[] =>
  texts.map((t) => {
    if (!t.copy?.graphic || !t.comp || t.copy.own || Math.abs(t.comp.duration - (t.end - t.start)) < 0.02) return t;
    const g = graphics.find((x) => x.id === t.copy!.graphic);
    return g ? { ...t, comp: graphicComp(g, t.copy.lane, { length: t.end - t.start, ...(t.copy.part ? { only: t.copy.part } : {}) }) } : t;
  });

/** Where a graphic is on the picture (shares), for keeping the subtitles off it; null when nothing of it shows. */
export const coveredBox = (g: Graphic, lang: string): ShareBox | null => {
  const { w, h } = compSize(g.aspect);
  const boxes = g.parts.filter((p) => !p.edit.off && !p.edit.hidden && p.form !== 'sparks').map((p) => {
    const b = p.kind === 'text' ? { ...p.box, w: setText(g, p, lang, w, h).width / w } : boxIn(g, p, lang, w, h);
    return { x: b.x + (p.edit.dx ?? 0), y: b.y + (p.edit.dy ?? 0), w: b.w, h: b.h };
  });
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};

/* ---------- kept with the project ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const FORMS: CopyForm[] = ['text', 'rect', 'ellipse', 'ring', 'frame', 'picture', 'sparks'];
/** Saved graphics made safe: what is not whole is left out. */
export const normalizeGraphics = (raw: unknown): Graphic[] => {
  if (!Array.isArray(raw)) return [];
  const out: Graphic[] = [];
  for (const g of raw.slice(0, 60)) {
    if (!isObj(g) || typeof g.id !== 'string' || !Number.isFinite(g.start) || !Number.isFinite(g.end) || !(Number(g.aspect) > 0) || !Array.isArray(g.parts)) continue;
    const parts = (g.parts as unknown[]).filter((p): p is CopyPart => {
      if (!isObj(p) || typeof p.id !== 'string' || !FORMS.includes(p.form as CopyForm) || !isObj(p.box)) return false;
      const b = p.box as unknown as ShareBox;
      return [b.x, b.y, b.w, b.h, p.from, p.to].every((v) => Number.isFinite(v));
    });
    out.push({
      ...(g as unknown as Graphic),
      name: typeof g.name === 'string' ? g.name : 'Animation',
      parts: parts.map((p) => ({ ...p, edit: isObj(p.edit) ? p.edit : {}, z: Number.isFinite(p.z) ? p.z : 0, fit: Number.isFinite(p.fit) ? p.fit : 0, in: p.in ?? null, out: p.out ?? null })),
      words: isObj(g.words) ? (g.words as Graphic['words']) : {},
    });
  }
  return out;
};

/** One animation in a reference: the texts that come up together, and when. */
export interface AnimationSpot<F> {
  finds: F[];
  start: number;
  end: number;
  name: string;
}
/**
 * The reference's texts gathered into animations: ones on the picture at the
 * same time, begun within a couple of seconds of each other, are one (a
 * lower third's name and line). Named by where they sit.
 */
export const animationsIn = <F extends { text: string; start: number; end: number; box: ShareBox; look?: { box: ShareBox } }>(finds: F[]): AnimationSpot<F>[] => {
  const spots: AnimationSpot<F>[] = [];
  for (const f of [...finds].filter((x) => x.text.trim()).sort((a, b) => a.start - b.start)) {
    const box = f.look?.box ?? f.box;
    const near = spots.find((s) => {
      const both = Math.min(s.end, f.end) - Math.max(s.start, f.start);
      if (both < Math.min(s.end - s.start, f.end - f.start) * 0.5 || f.start - s.start > 2.5) return false;
      // Words at the two ends of the picture are two graphics.
      return s.finds.some((x) => {
        const b = x.look?.box ?? x.box;
        const gap = Math.max(b.y - (box.y + box.h), box.y - (b.y + b.h), 0);
        return gap < 0.14;
      });
    });
    if (near) {
      near.finds.push(f);
      near.start = Math.min(near.start, f.start);
      near.end = Math.max(near.end, f.end);
    } else spots.push({ finds: [f], start: f.start, end: f.end, name: '' });
  }
  for (const s of spots) {
    const boxes = s.finds.map((f) => f.look?.box ?? f.box);
    const top = Math.min(...boxes.map((b) => b.y));
    const tall = Math.max(...boxes.map((b) => b.h));
    s.name = top > 0.6 ? 'Lower third' : tall > 0.11 ? 'Big words' : top < 0.2 ? 'Top title' : 'Title';
  }
  return spots;
};

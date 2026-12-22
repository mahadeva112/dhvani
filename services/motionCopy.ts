import { DEFAULT_MOTION_SETTINGS, PRESETS, letterAt, playFor, wholeAt, type MotionOut, type MotionSettings } from './motion/play.ts';
import { graphemes, inPose, normalizeTextKeys, TEXT_INS, type TextIn, type TextItem, type TextKey, type TextKeys } from './textOverlay.ts';
export { normalizeCopy, type TextCopy } from './textOverlay.ts';
import type { TextCopy } from './textOverlay.ts';
import { textOutFor, type FoundLook, type FoundMotion, type Presence, type ShareBox } from './screenText.ts';
import { faceFor, type FontKind } from './fontKinds.ts';

/**
 * The kind of face a reference text is in, from how wide its letters are
 * against how tall its lines are: narrow letters are a condensed headline
 * face, wide ones a round display face, the rest a plain sans. (Serif and
 * slant can't be told from its box: pick those by hand.)
 */
export const guessFontKind = (box: ShareBox, text: string, aspect: number): FontKind => {
  const lines = Math.max(1, text.split('\n').length);
  const longest = Math.max(1, ...text.split('\n').map((l) => graphemes(l).length));
  const perLetter = (box.w * aspect) / longest / Math.max(1e-4, box.h / lines);
  // Devanagari and Bengali letters run wider than Latin ones for the same height.
  const indic = /[\u0900-\u0dff]/.test(text) ? 1.25 : 1;
  const r = perLetter / indic;
  return r < 0.42 ? 'condensed' : r > 0.72 ? 'display' : 'sans';
};

/*
 * Copy an animation from a reference: a text on a video (the project's own,
 * or another video brought in only to learn from) is watched frame by frame
 * as it comes in, and every animation Video edit can draw — its own In
 * motions and MotionCaption's presets — is played on a stand-in of the same
 * size and compared with it. The best few are offered with how alike each
 * is; the one picked is put on a text of the user's in their language, on a
 * lane of its own. Nothing here translates.
 */

/** One frame of a text coming in, against the text all there: how much of it shows and where. */
export interface TraceFrame {
  /** Its ink against all of it (0 none, 1 all; a bigger text more). */
  ink: number;
  /** Its middle off its place, in text heights (x right, y down). */
  dx: number;
  dy: number;
  /** Its width against its width all there. */
  scale: number;
  /** How far in from its own left and right edges it starts and ends, in shares of its width (a text typed in has a big right gap). */
  left: number;
  right: number;
  /** Its height against its height all there (not in traces kept before it was measured). */
  tall?: number;
}

/** A reference text's coming in, watched frame by frame (`step` seconds apart), with its size on the picture. */
export interface MotionTrace {
  step: number;
  frames: TraceFrame[];
  /** The text's height and width as shares of the picture's height and width, and the picture's width over its height. */
  boxH: number;
  boxW: number;
  aspect: number;
  /** Whole letters in it (a letter-by-letter animation's step is over these). */
  letters: number;
}

const SETTLED: TraceFrame = { ink: 1, dx: 0, dy: 0, scale: 1, left: 0, right: 0 };
const EMPTY: TraceFrame = { ink: 0, dx: 0, dy: 0, scale: 0, left: 1, right: 1 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One measured frame (`f`, pixels of the watched spot) against the text all there (`full`). */
export const traceFrameOf = (f: Presence, full: Presence, ink?: number): TraceFrame => {
  if (f.n <= 0 || full.n <= 0) return ink !== undefined && ink > 0.04 ? { ...EMPTY, ink: clamp(ink, 0, 1.5) } : EMPTY;
  const fw = Math.max(1, full.x1 - full.x0 + 1);
  const fh = Math.max(1, full.y1 - full.y0 + 1);
  return {
    // How much it shows: as given (how far the frame has changed from the shot towards the text all there), else by its pixels.
    ink: clamp(ink ?? f.n / full.n, 0, 1.5),
    dx: (f.cx - full.cx) / fh,
    dy: (f.cy - full.cy) / fh,
    scale: clamp((f.x1 - f.x0 + 1) / fw, 0, 4),
    left: clamp((f.x0 - full.x0) / fw, -2, 1),
    right: clamp((full.x1 - f.x1) / fw, -2, 1),
    tall: clamp((f.y1 - f.y0 + 1) / fh, 0, 4),
  };
};

/**
 * The frames from just before the text first shows to when it has settled:
 * leading empty frames dropped (one kept), and the tail cut once it has
 * stayed in place for a few frames running.
 */
export const trimTrace = (frames: TraceFrame[]): TraceFrame[] => {
  const first = frames.findIndex((f) => f.ink > 0.04);
  if (first < 0) return [];
  const from = Math.max(0, first - 1);
  const still = (f: TraceFrame) => Math.abs(f.ink - 1) < 0.12 && Math.abs(f.dx) < 0.08 && Math.abs(f.dy) < 0.08 && Math.abs(f.scale - 1) < 0.06 && f.right < 0.06 && f.left < 0.06;
  let run = 0;
  for (let i = first; i < frames.length; i++) {
    run = still(frames[i]) ? run + 1 : 0;
    if (run >= 4) return frames.slice(from, i - 2);
  }
  return frames.slice(from);
};

/* ---------- the animations to try, played on a stand-in ---------- */

/** One animation Video edit can draw, and how it was fitted: speed (a preset), length (an In), letter gap. */
export interface MotionMatch {
  /** 'preset:<id>', 'in:<id>' or 'exact'. */
  key: string;
  /** 'exact': the reference's own measured motion, as keyframes (any motion, even one no animation here makes). */
  kind: 'preset' | 'in' | 'exact';
  id: string;
  name: string;
  family: string;
  /** How alike, 0–100. */
  score: number;
  /** A preset's speed (1 as made). */
  speed?: number;
  /** A letter-by-letter preset's gap between letters, ms, over the reference's letters. */
  stepMs?: number;
  /** An In motion's length, seconds. */
  seconds?: number;
}

/** A letter's ink: as see-through as it is (the measuring compares how far a frame has changed from the shot towards the text all there). */
const inkOf = (alpha: number) => clamp(alpha, 0, 1);

/** What a MotionCaption preset looks like at `ms`, on a stand-in of `n` letters in a box `w` text heights wide. */
const presetFrame = (played: NonNullable<ReturnType<typeof playFor>>, ms: number, n: number, w: number, trace: Pick<MotionTrace, 'aspect' | 'boxH'>): TraceFrame => {
  const whole = wholeAt(played, ms);
  // Picture shares to text heights.
  const xs = trace.aspect / Math.max(0.01, trace.boxH);
  const ys = 1 / Math.max(0.01, trace.boxH);
  let weight = 0;
  let sx = 0;
  let sy = 0;
  let x0 = Infinity;
  let x1 = -Infinity;
  const spread = Math.max(0, 1 + (whole.spread * n) / Math.max(1, w * 2));
  for (let k = 0; k < n; k++) {
    const l = letterAt(played, ms, k, n);
    const size = whole.scale * Math.sqrt(Math.max(0, l.sx * l.sy));
    const a = inkOf(whole.opacity * l.opacity);
    const lx = ((k + 0.5) / n - 0.5) * w * spread * whole.scale + whole.dx * xs + l.ox * xs;
    const ly = whole.dy * ys + l.oy * xs;
    const area = a * size * size;
    if (area <= 0.001) continue;
    weight += area;
    sx += lx * area;
    sy += ly * area;
    const half = (w / n / 2) * size * spread;
    x0 = Math.min(x0, lx - half);
    x1 = Math.max(x1, lx + half);
  }
  if (weight <= 0.001) return EMPTY;
  return {
    ink: clamp(weight / n, 0, 1.5),
    dx: sx / weight,
    dy: sy / weight,
    scale: clamp((x1 - x0) / w, 0, 4),
    left: clamp((x0 + w / 2) / w, -2, 1),
    right: clamp((w / 2 - x1) / w, -2, 1),
  };
};

/** What one of Video edit's own In motions looks like at `p` of its time, in a box `w` text heights wide with `n` letters. */
const inFrame = (id: TextIn, p: number, n: number, w: number): TraceFrame => {
  if (id === 'typewriter') {
    const shown = Math.round(clamp(p, 0, 1) * n);
    if (!shown) return EMPTY;
    const share = shown / n;
    return { ink: share, dx: ((share - 1) * w) / 2, dy: 0, scale: share, left: 0, right: 1 - share };
  }
  const pose = inPose(id, clamp(p, 0, 1));
  const alpha = pose.alpha ?? 1;
  const scale = pose.scale ?? 1;
  const reveal = clamp(pose.revealX ?? 1, 0, 1) * clamp(pose.revealY ?? 1, 0, 1);
  const shownW = clamp(pose.revealX ?? 1, 0, 1);
  const a = inkOf(alpha) * reveal;
  if (a <= 0.001) return EMPTY;
  const wide = scale * (1 + (pose.spacing ?? 0) * 0.6);
  const x0 = (pose.dx ?? 0) - (wide * w) / 2;
  const x1 = x0 + wide * w * shownW;
  return {
    ink: clamp(a * scale * scale, 0, 1.5),
    dx: (x0 + x1) / 2,
    dy: pose.dy ?? 0,
    scale: clamp((x1 - x0) / w, 0, 4),
    left: clamp((x0 + w / 2) / w, -2, 1),
    right: clamp((w / 2 - x1) / w, -2, 1),
  };
};

/** How unlike two frames are (0 the same). */
const frameError = (a: TraceFrame, b: TraceFrame) =>
  1.2 * Math.abs(Math.min(1.2, a.ink) - Math.min(1.2, b.ink)) +
  0.5 * Math.min(1.5, Math.abs(a.dx - b.dx)) +
  0.5 * Math.min(1.5, Math.abs(a.dy - b.dy)) +
  0.6 * Math.min(1, Math.abs(a.scale - b.scale)) +
  0.5 * Math.min(1, Math.abs(a.left - b.left)) +
  0.5 * Math.min(1, Math.abs(a.right - b.right));

/** How unlike a played animation (frames `step` apart, from before it shows) is to the reference's frames: both start where they first show. */
export const traceError = (ref: TraceFrame[], got: TraceFrame[]): number => {
  const a = trimTrace(ref);
  const b = trimTrace(got);
  if (!a.length && !b.length) return 0;
  const n = Math.max(a.length, b.length, 2);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += frameError(a[i] ?? SETTLED, b[i] ?? SETTLED);
  return sum / n;
};

/** Alike-ness 0–100 from an error. */
export const scoreOf = (err: number) => Math.round(100 * Math.exp(-err * 2.2));

const SPEEDS = [0.5, 0.65, 0.8, 1, 1.25, 1.6, 2];
const SECONDS = [0.15, 0.25, 0.4, 0.6, 0.8, 1.1, 1.5];
const SPAN_MS = 6000;

/** The stand-in's letters: as many as the reference has, at most 16 (enough to tell a letter-by-letter animation's order and pace). */
const standIn = (letters: number) => Math.max(1, Math.min(16, letters));

/** A preset played at `s` on the trace's stand-in, a frame every `step` seconds from its start for `count` frames. */
export const presetTrace = (id: string, s: MotionSettings, trace: Pick<MotionTrace, 'aspect' | 'boxH' | 'boxW' | 'letters'>, step: number, count: number): TraceFrame[] => {
  const n = standIn(trace.letters);
  const played = playFor(id, 'x'.repeat(n), SPAN_MS, s);
  if (!played) return [];
  const w = (trace.boxW * trace.aspect) / Math.max(0.01, trace.boxH);
  return Array.from({ length: count }, (_, i) => presetFrame(played, i * step * 1000, n, w, trace));
};

/** One of Video edit's own In motions `seconds` long on the trace's stand-in. */
export const inTrace = (id: TextIn, seconds: number, trace: Pick<MotionTrace, 'aspect' | 'boxH' | 'boxW' | 'letters'>, step: number, count: number): TraceFrame[] => {
  const n = standIn(trace.letters);
  const w = (trace.boxW * trace.aspect) / Math.max(0.01, trace.boxH);
  return [EMPTY, ...Array.from({ length: count - 1 }, (_, i) => inFrame(id, (i * step) / seconds, n, w))];
};

/** The In motions worth trying (letter and word ones, other than the typewriter, are drawn in ways a stand-in cannot show). */
const INS_TRIED = TEXT_INS.filter((m) => m.id !== 'none' && (!m.by || m.id === 'typewriter'));

/**
 * Every animation tried against the reference and fitted (a preset's speed
 * and letter gap, an In motion's length), best first. `top` of them.
 */
export const matchMotion = (trace: MotionTrace, top = 4): MotionMatch[] => {
  if (trace.frames.length < 2) return [];
  // Matched at 15 frames a second at most: enough to tell them apart, a quarter of the work.
  const every = Math.max(1, Math.round(1 / 15 / trace.step));
  const step = trace.step * every;
  const ref = trace.frames.filter((_, i) => i % every === 0);
  const count = Math.max(ref.length + 6, Math.round(2.5 / step));
  const found: MotionMatch[] = [];
  for (const p of PRESETS) {
    // One made of layers scatters by chance, in ways a stand-in of plain letters cannot tell apart.
    if (p.family === 'Continuous' || p.build) continue;
    let best: { err: number; speed: number; stepMs?: number } | null = null;
    for (const speed of SPEEDS) {
      const err = traceError(ref, presetTrace(p.id, { ...DEFAULT_MOTION_SETTINGS, speed }, trace, step, count));
      if (!best || err < best.err) best = { err, speed };
    }
    // A letter-by-letter one: its letter gap fitted too, at the speed found.
    if (best && p.letters) {
      for (const f of [0.4, 0.6, 0.8, 1.25, 1.6, 2.2]) {
        const stepMs = Math.round((p.letters.stepMs / best.speed) * f);
        const err = traceError(ref, presetTrace(p.id, { ...DEFAULT_MOTION_SETTINGS, speed: best.speed, stepMs }, trace, step, count));
        if (err < best.err) best = { ...best, err, stepMs };
      }
    }
    if (best) found.push({ key: `preset:${p.id}`, kind: 'preset', id: p.id, name: p.name, family: p.family, score: scoreOf(best.err), speed: best.speed, ...(best.stepMs !== undefined ? { stepMs: best.stepMs } : {}) });
  }
  for (const m of INS_TRIED) {
    let best: { err: number; seconds: number } | null = null;
    for (const seconds of SECONDS) {
      const err = traceError(ref, inTrace(m.id, seconds, trace, step, count));
      if (!best || err < best.err) best = { err, seconds };
    }
    if (best) found.push({ key: `in:${m.id}`, kind: 'in', id: m.id, name: m.label, family: m.family, score: scoreOf(best.err), seconds: best.seconds });
  }
  // One per look: a preset and an In motion that move alike are both shown only when nothing else is near.
  return found.sort((a, b) => b.score - a.score).slice(0, top);
};

/* ---------- the exact motion, as keyframes ---------- */

/** A list of keys with the ones a straight line through their neighbours already gives left out (within `tol`). */
const thin = (keys: TextKey[], tol: number): TextKey[] => {
  if (keys.length <= 2) return keys;
  const out: TextKey[] = [keys[0]];
  for (let i = 1; i < keys.length - 1; i++) {
    const a = out[out.length - 1];
    const c = keys[i + 1];
    const b = keys[i];
    const along = a.v + ((c.v - a.v) * (b.t - a.t)) / Math.max(1e-6, c.t - a.t);
    if (Math.abs(along - b.v) > tol) out.push(b);
  }
  out.push(keys[keys.length - 1]);
  // A list that never moves is no keys at all.
  return out.every((k) => Math.abs(k.v - out[0].v) <= tol) ? [] : out;
};

/**
 * The reference's coming in as the text's own keyframes, frame by frame from
 * when it first shows: where its middle is (x, y, from where it settles at
 * `at`), how big (its width against all there) and how much shows (its ink).
 * Whatever moved it (a path, a bounce, a wobble no animation here makes), the
 * copy moves the same. A frame's keys a straight line already gives are left
 * out. Times are seconds from the copy's start.
 */
export const traceKeys = (trace: MotionTrace, at: { x: number; y: number }): TextKeys | undefined => {
  const frames = trimTrace(trace.frames);
  if (!frames.length) return undefined;
  const t = (i: number) => Math.round(i * trace.step * 1000) / 1000;
  const xs = Math.max(0.01, trace.boxH) / Math.max(0.1, trace.aspect);
  const ys = Math.max(0.01, trace.boxH);
  const list = (v: (f: TraceFrame) => number) => [...frames.map((f, i) => ({ t: t(i), v: v(f) })), { t: t(frames.length), v: v(SETTLED) }];
  return normalizeTextKeys({
    x: thin(list((f) => at.x + f.dx * xs), 0.002),
    y: thin(list((f) => at.y + f.dy * ys), 0.002),
    scale: thin(list((f) => (f.ink <= 0.04 ? 0.05 : clamp(f.scale, 0.05, 10))), 0.02),
    opacity: thin(list((f) => clamp(f.ink, 0, 1)), 0.03),
  });
};

/**
 * How alike the keyframes play to what was seen, 0–100: played back frame by
 * frame and measured as the reference was. Keyframes move, grow and fade the
 * text whole, so a text that wipes on or comes letter by letter scores low.
 */
export const exactScore = (trace: MotionTrace): number => {
  const seen = trimTrace(trace.frames);
  const keys = traceKeys(trace, { x: 0, y: 0 });
  if (!seen.length) return 0;
  const xs = Math.max(0.01, trace.boxH) / Math.max(0.1, trace.aspect);
  const ys = Math.max(0.01, trace.boxH);
  const wide = (trace.boxW * trace.aspect) / Math.max(0.01, trace.boxH);
  const at = (list: TextKey[] | undefined, t: number, still: number) => {
    if (!list?.length) return still;
    const k = list.findIndex((key) => key.t >= t);
    if (k < 0) return list[list.length - 1].v;
    if (k === 0) return list[0].v;
    const a = list[k - 1];
    const b = list[k];
    return a.v + ((b.v - a.v) * (t - a.t)) / Math.max(1e-6, b.t - a.t);
  };
  let sum = 0;
  let n = 0;
  seen.forEach((f, i) => {
    if (f.ink <= 0.04) return;
    const t = i * trace.step;
    const scale = at(keys?.scale, t, 1);
    const dx = at(keys?.x, t, 0) / xs;
    const dy = at(keys?.y, t, 0) / ys;
    const got: TraceFrame = { ink: at(keys?.opacity, t, 1), dx, dy, scale, left: dx / wide + (1 - scale) / 2, right: -dx / wide + (1 - scale) / 2 };
    sum += frameError(f, got) + (f.tall === undefined ? 0 : 0.6 * Math.min(1, Math.abs(f.tall - scale)));
    n++;
  });
  return n ? Math.min(99, scoreOf(sum / n)) : 0;
};

/** The exact motion as a choice beside the animations, with how alike it plays (measured, as theirs is). */
export const exactMatch = (trace: MotionTrace): MotionMatch | null => {
  if (trimTrace(trace.frames).length < 2) return null;
  return { key: 'exact', kind: 'exact', id: 'exact', name: 'Exact (as measured)', family: 'Measured', score: exactScore(trace), seconds: trimTrace(trace.frames).length * trace.step };
};

/** The match that plays most like the reference; its own keyframes when they do as well as any. */
export const bestMatch = (matches: MotionMatch[]): MotionMatch | null => matches.reduce<MotionMatch | null>((a, m) => (!a || m.score > a.score || (m.score === a.score && m.kind === 'exact') ? m : a), null);

/* ---------- the copy put on a text ---------- */

/** How a copied text goes, from how the reference went: MotionCaption's way out and its length. */
export const outFor = (m: FoundMotion | undefined): { out: MotionOut; outMs: number } => {
  const outMs = Math.round(clamp((m?.seconds ?? 0.25) * 1000, 80, 1500));
  switch (m?.kind) {
    case 'slide':
      return { out: 'slide', outMs };
    case 'pop':
    case 'punch':
      return { out: 'zoom', outMs };
    case 'cut':
    case undefined:
      return { out: 'none', outMs };
    default:
      return { out: 'fade', outMs };
  }
};

/**
 * The user's text in `lane`'s language moving as `match`: in the reference's
 * box (wrapping at its width, its line height), its colour, for `start`–`end`.
 * A letter gap fitted on the reference's letters is spread over this text's
 * letters so the whole line takes as long to come in. `hide`: a band of the
 * colour round the old words covers them (only on this video).
 */
export const copiedText = (opts: {
  id: string;
  text: string;
  lane: string;
  match: MotionMatch;
  look: Pick<FoundLook, 'box' | 'textColor' | 'bandColor' | 'out'>;
  from: string;
  refLetters: number;
  refLines: number;
  start: number;
  end: number;
  font?: string;
  find?: string;
  ref?: string;
  auto?: boolean;
  hide?: boolean;
  aspect?: number;
  /** The reference's measured coming in, for the exact motion. */
  trace?: MotionTrace;
}): TextItem => {
  const { match, look } = opts;
  const box: ShareBox = look.box;
  const lineH = box.h / Math.max(1, opts.refLines);
  const words = opts.text.trim();
  const letters = Math.max(1, graphemes(words.replace(/\n/g, '')).length);
  const out = outFor(look.out);
  const exactKeys = match.kind === 'exact' && opts.trace ? traceKeys(opts.trace, { x: box.x + box.w / 2, y: box.y + box.h / 2 }) : undefined;
  const motion: Partial<TextItem> =
    match.kind === 'exact'
      ? {
          ...(exactKeys ? { keys: exactKeys } : {}),
          animIn: 'none',
          animOut: look.out && look.out.kind !== 'cut' ? textOutFor(look.out) : 'none',
          outSeconds: clamp(look.out?.seconds ?? 0.3, 0.1, 1.5),
        }
      : match.kind === 'preset'
      ? {
          preset: match.id,
          tune: {
            ...(match.speed && match.speed !== 1 ? { speed: match.speed } : {}),
            ...(match.stepMs !== undefined ? { stepMs: Math.round(clamp((match.stepMs * Math.max(1, opts.refLetters - 1)) / Math.max(1, letters - 1), 2, 400)) } : {}),
            out: out.out,
            outMs: out.outMs,
          },
          animIn: 'none',
          animOut: 'none',
          animSeconds: 0.4,
          outSeconds: 0.4,
        }
      : {
          animIn: match.id as TextIn,
          animSeconds: clamp(match.seconds ?? 0.4, 0.1, 1.5),
          animOut: look.out && look.out.kind !== 'cut' ? textOutFor(look.out) : 'none',
          outSeconds: clamp(look.out?.seconds ?? 0.3, 0.1, 1.5),
        };
  const aspect = opts.aspect ?? 16 / 9;
  const pad = Math.max(0.006, lineH * 0.3);
  const cover = opts.hide
    ? (() => {
        const px = pad / aspect;
        const x = Math.max(0, box.x - px);
        const y = Math.max(0, box.y - pad);
        return { kind: 'band' as const, x, y, w: Math.min(1, box.x + box.w + px) - x, h: Math.min(1, box.y + box.h + pad) - y, color: look.bandColor || '#000000' };
      })()
    : undefined;
  return {
    id: opts.id,
    text: words,
    sub: '',
    title: 'none',
    start: opts.start,
    end: Math.max(opts.start + 0.2, opts.end),
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    size: clamp(lineH * 100 * 0.85, 2, 30),
    // The reference's kind of face, in one that draws these words (Hindi, Bangla…).
    ...(() => {
      const face = opts.font ? { font: opts.font } : faceFor(guessFontKind(box, opts.from, opts.aspect ?? 16 / 9), words);
      return { font: face.font, ...('weight' in face && face.weight ? { shade: { weight: face.weight } } : {}), ...('wide' in face && face.wide ? { words: Object.fromEntries(words.split(/\s+/).filter(Boolean).map((_, i) => [String(i), { wide: face.wide }])) } : {}) };
    })(),
    bold: true,
    color: look.textColor || '#ffffff',
    accent: '#000000',
    effect: 'plain',
    loop: 'none',
    loopSpeed: 1,
    behind: false,
    edge: 0.3,
    grow: 0,
    animIn: 'none',
    animOut: 'none',
    animSeconds: 0.4,
    outSeconds: 0.4,
    ...motion,
    // Wraps at a little over the reference's width: a longer translation takes another line, never runs off.
    frame: { w: clamp(box.w * 1.15, 0.08, 1) },
    ...(cover ? { cover } : {}),
    copy: {
      lane: opts.lane,
      from: opts.from,
      ...(opts.find ? { find: opts.find } : {}),
      ...(opts.ref ? { ref: opts.ref } : {}),
      match: match.name,
      score: match.score,
      ...(opts.auto ? { auto: true } : {}),
    },
  } as TextItem;
};

/** The lanes copied texts sit on, in a fixed order (by language name), each with its lane number after T1 and T2. */
export const copyLanes = (texts: Pick<TextItem, 'copy'>[]): { lane: string; label: string; part?: string }[] => {
  // A layer of a copied graphic on a track of its own: beside its language's lane, by the layer's name.
  const lanes = new Map<string, { lang: string; part: string }>();
  for (const t of texts) if (t.copy) lanes.set(copyLaneOf(t.copy), { lang: t.copy.lane, part: t.copy.part ? (t.copy.partName ?? t.copy.part) : '' });
  return [...lanes]
    .sort(([, a], [, b]) => a.lang.localeCompare(b.lang) || Number(Boolean(a.part)) - Number(Boolean(b.part)))
    .map(([lane, { part }], i) => ({ lane, label: `T${i + 3}`, ...(part ? { part } : {}) }));
};
/** The lane a copy sits on: its language's, or its own layer's. */
export const copyLaneOf = (copy: Pick<TextCopy, 'lane' | 'part'>) => (copy.part ? `${copy.lane}#${copy.part}` : copy.lane);

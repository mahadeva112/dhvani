import type { TextIn, TextItem, TextOut } from './textOverlay';
import { normalizeGraphics, type Graphic } from './graphicCopy.ts';

/*
 * Video edit's Screen page, the sums: words burned into the video (titles,
 * lower thirds, subtitles) read from frames sampled across it, gathered into
 * one find per text for as long as it shows, paired with the user's own
 * script line, and turned into a text of Video edit's that covers the old
 * words and says the translation. Nothing here translates: a find whose words
 * are not in the script stays empty until the user types or asks.
 */

/** A box in shares (0–1) of the picture. */
export interface ShareBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One text the model read in one sampled frame. */
export interface ReadText {
  text: string;
  kind: 'title' | 'caption' | 'logo' | 'scene';
  box: ShareBox;
  /** Read as line `k` of `n` stacked lines, all in `box`. */
  stack?: Stack;
}

/** A line's place among lines read together: line `k` (from 0) of `n`, the lines' box. */
export interface Stack {
  k: number;
  n: number;
  box: ShareBox;
}

/** One sampled moment and what was read there. */
export interface ScreenSample {
  t: number;
  items: ReadText[];
}

/** How a found text comes in or goes, measured from the video. */
export interface FoundMotion {
  kind: MotionKind;
  seconds: number;
  /** A slide's side: where it came from (coming in) or went to (going). */
  side?: MotionSide;
}

/** How a text comes in or goes: at once, fading, sliding, growing from small (pop) or shrinking from big (punch), letter by letter. */
export type MotionKind = 'cut' | 'fade' | 'slide' | 'pop' | 'punch' | 'typewriter';
export type MotionSide = 'left' | 'right' | 'up' | 'down';

/** Where the text's pixels are in one frame: how many, their box and middle (pixels of the measured spot). */
export interface Presence {
  n: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cx: number;
  cy: number;
}

/** The pixels of `pix` unlike `away` (the frame without the text): where the text is in it. */
export const presenceOf = (pix: Uint8ClampedArray, away: Uint8ClampedArray, width: number, height: number, limit = 60): Presence => {
  let n = 0;
  let sx = 0;
  let sy = 0;
  const cols = new Array(width).fill(0);
  const rows = new Array(height).fill(0);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (Math.abs(pix[i] - away[i]) + Math.abs(pix[i + 1] - away[i + 1]) + Math.abs(pix[i + 2] - away[i + 2]) <= limit) continue;
      n++;
      sx += x;
      sy += y;
      cols[x]++;
      rows[y]++;
    }
  if (n === 0) return { n, x0: width, x1: -1, y0: height, y1: -1, cx: 0, cy: 0 };
  // Its box without the odd pixel that moved elsewhere in the shot (a hand, a head): the middle 96% of its pixels each way.
  const edge = (counts: number[], share: number) => {
    let sum = 0;
    for (let k = 0; k < counts.length; k++) if ((sum += counts[k]) > n * share) return k;
    return counts.length - 1;
  };
  return { n, x0: edge(cols, 0.02), x1: edge(cols, 0.98), y0: edge(rows, 0.02), y1: edge(rows, 0.98), cx: sx / n, cy: sy / n };
};

/**
 * How a text came in (or went), from frames `stepSeconds` apart: `shares`
 * says how like the frame with the text each one is (0 without it, 1 with
 * it), `frames` where its pixels are in each, `full` where they are with it
 * all there. Frames run from without it to with it (for going, read back
 * from the end). In between: moved off its place = a slide, smaller and
 * growing = pop, bigger and shrinking = punch, its left edge in place and
 * its right one growing = typewriter, else a fade. None in between = a cut.
 */
export const motionOf = (shares: number[], frames: Presence[], full: Presence, stepSeconds: number): FoundMotion => motionSpan(shares, frames, full, stepSeconds).motion;

/** As motionOf, and which frames were in between (`first`, `last`: indexes; -1 for a cut). */
export const motionSpan = (shares: number[], frames: Presence[], full: Presence, stepSeconds: number): { motion: FoundMotion; first: number; last: number } => {
  const found = (motion: FoundMotion) => ({ motion, first: firstIn, last: lastIn });
  const fw = Math.max(1, full.x1 - full.x0 + 1);
  const fh = Math.max(1, full.y1 - full.y0 + 1);
  // Alike-ness against the frames with it all there (never quite 1: the shot moves on).
  const top = Math.max(0.05, ...shares);
  // In between: some of it there, and either not yet in its place and size, or still faint.
  const settled = (f: Presence) =>
    f.n >= full.n * 0.8 && Math.abs(f.x0 - full.x0) < fw * 0.06 && Math.abs(f.x1 - full.x1) < fw * 0.06 && Math.abs(f.y0 - full.y0) < fh * 0.25 && Math.abs(f.y1 - full.y1) < fh * 0.25;
  const marked = shares.map((sh, k) => ({ k, rel: sh / top, f: frames[k] })).filter(({ rel, f }) => f && f.n >= Math.max(3, full.n * 0.15) && (!settled(f) || rel < 0.8));
  // One run of them, the one that ends nearest where it is all there (a stray frame further off is the shot moving).
  let firstIn = -1;
  let lastIn = -1;
  for (let i = marked.length - 1; i >= 0; i--) {
    if (lastIn < 0) firstIn = lastIn = marked[i].k;
    else if (marked[i].k >= firstIn - 2) firstIn = marked[i].k;
    else break;
  }
  const between = marked.filter(({ k }) => k >= firstIn && k <= lastIn);
  const seconds = Math.min(1.5, Math.max(0.1, (lastIn - firstIn + 2) * stepSeconds));
  if (between.length === 0) return { motion: { kind: 'cut', seconds: 0.1 }, first: -1, last: -1 };
  const seen = between.map(({ f }) => ({
    dx: (f.cx - full.cx) / fw,
    dy: (f.cy - full.cy) / fh,
    wr: (f.x1 - f.x0 + 1) / fw,
    hr: (f.y1 - f.y0 + 1) / fh,
    left: (f.x0 - full.x0) / fw,
    right: (full.x1 - f.x1) / fw,
    top: (f.y0 - full.y0) / fh,
    bottom: (full.y1 - f.y1) / fh,
  }));
  const most = (pick: (v: (typeof seen)[number]) => number) => seen.reduce((a, v) => (Math.abs(pick(v)) > Math.abs(a) ? pick(v) : a), 0);
  const dx = most((v) => v.dx);
  const dy = most((v) => v.dy);
  // Letter by letter: its left edge where it ends up, its right edge short of it.
  if (seen.every((v) => Math.abs(v.left) < 0.06) && seen.some((v) => v.right > 0.15) && seen.every((v) => v.hr > 0.6) && Math.abs(dy) < 0.2) return found({ kind: 'typewriter', seconds });
  // Moved: up or down by a quarter of its height, or across by a tenth of its width, with its size kept.
  const vertical = Math.abs(dy) > 0.25 && seen.some((v) => (dy > 0 ? v.top > 0.15 : v.bottom > 0.15));
  const across = Math.abs(dx) > 0.1 && seen.some((v) => (dx > 0 ? v.left > 0.08 : v.right > 0.08));
  if (vertical && (!across || Math.abs(dy) * fh >= Math.abs(dx) * fw)) return found({ kind: 'slide', seconds, side: dy > 0 ? 'down' : 'up' });
  if (across) return found({ kind: 'slide', seconds, side: dx > 0 ? 'right' : 'left' });
  // Smaller, or bigger, round the same middle.
  const wr = most((v) => v.wr - 1) + 1;
  const hr = most((v) => v.hr - 1) + 1;
  if (wr < 0.85 && hr < 0.9) return found({ kind: 'pop', seconds });
  if (wr > 1.15 && hr > 1.1) return found({ kind: 'punch', seconds });
  return found({ kind: 'fade', seconds });
};

/** What the video's pixels said about a find (measured after it is found). */
export interface FoundLook {
  /** The letters' own tight box. */
  box: ShareBox;
  textColor: string;
  /** The colour around the letters: a band of it covers them. */
  bandColor: string;
  in: FoundMotion;
  out: FoundMotion;
  /** How to hide it, as measured: a band where the text sits on a flat colour (its own plate, a plain wall), a clean plate where it sits on a textured shot. */
  cover?: CoverKind;
}

/** One text found in the video, for as long as it shows. */
export interface ScreenFind {
  id: string;
  /** As read, lines split by "\n". */
  text: string;
  kind: ReadText['kind'];
  start: number;
  end: number;
  /** Where the model put it (coarse); `look.box` once measured. */
  box: ShareBox;
  look?: FoundLook;
  /** What replaces it: the script line's translation, typed, or translated on the user's ask. */
  replace: string;
  /** The script line (1-based) the replacement came from, while it is that line's words. */
  line?: number;
  /** The text of Video edit's that replaces it, once applied. */
  textId?: string;
  /** Left as it is (not replaced, not listed as to do). */
  skipped?: boolean;
  /** A small picture of it (JPEG data URL), once measured. */
  thumb?: string;
  /** Read with lines above or below it: which line it is (measuring picks that line). */
  stack?: Stack;
  /** Times and box measured from the video's pixels. */
  measured?: boolean;
  /** How it is hidden, picked by hand (else as the page's setting says). */
  cover?: CoverKind;
  /** Its coming in (or going) picked by hand, not as found. */
  motionSet?: { in?: boolean; out?: boolean };
  /** Found from a box the user drew on the picture (never listed as unsure). */
  drawn?: boolean;
  /** Its box set by hand on the picture: kept as it is. */
  placed?: boolean;
  /** Put in a group by hand: 'srt' (burned-in subtitles) or 'motion' (a text animation). Else the app decides ({@link groupFinds}). */
  group?: FindGroup;
  /** Its coming in watched frame by frame (Copy animation), once watched. */
  trace?: import('./motionCopy').MotionTrace;
  /** Copy animation's setup for it: the animation picked, and the words in each language (typed, or from Automatic). */
  copy?: FindCopy;
}

/** What Copy animation keeps for a find: the animation picked (a match's key) and each language's words. */
export interface FindCopy {
  picked?: string;
  langs: { lang: string; text: string; auto?: boolean }[];
}

/** The Screen page's two groups: burned-in subtitles (SRT) and real text animations (titles, lower thirds, call-outs). */
export type FindGroup = 'srt' | 'motion';

const middleOf = (box: ShareBox) => ({ cx: box.x + box.w / 2, cy: box.y + box.h / 2 });
/** Centred across the picture, in its lower part: where subtitles sit. */
const subtitlePlace = (box: ShareBox) => {
  const { cx, cy } = middleOf(box);
  return Math.abs(cx - 0.5) < 0.1 && cy > 0.58;
};

/**
 * Which group each find is in, by id. Put by hand wins. Else a find is SRT
 * when the model read it as a subtitle, or when it sits where subtitles sit
 * (centred, low down) as one of a run of at least three such texts at about
 * the same height — subtitles follow one another in one place, a title does
 * not. Everything else is a text animation.
 */
export const groupFinds = (finds: ScreenFind[]): Map<string, FindGroup> => {
  const out = new Map<string, FindGroup>();
  const low = finds.filter((f) => !f.group && subtitlePlace(boxOf(f)) && words(f.text).length >= 2);
  for (const f of finds) {
    if (f.group) {
      out.set(f.id, f.group);
      continue;
    }
    if (f.kind === 'caption') {
      out.set(f.id, 'srt');
      continue;
    }
    const cy = middleOf(boxOf(f)).cy;
    const run = low.includes(f) ? low.filter((o) => o.id !== f.id && Math.abs(middleOf(boxOf(o)).cy - cy) < 0.07 && textKey(o.text) !== textKey(f.text)).length : 0;
    out.set(f.id, run >= 2 ? 'srt' : 'motion');
  }
  return out;
};

/** Where a find sits on the picture, in words: "Top left", "Bottom", "Centre". */
export const placeOf = (box: ShareBox): string => {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const v = cy < 0.34 ? 'Top' : cy > 0.66 ? 'Bottom' : 'Middle';
  const h = box.w > 0.6 ? '' : cx < 0.34 ? 'left' : cx > 0.66 ? 'right' : '';
  if (v === 'Middle' && !h) return 'Centre';
  return h ? `${v} ${h}` : v;
};

/** The box a find is placed in now: as measured (or set by hand), else where the model put it. */
export const boxOf = (find: ScreenFind): ShareBox => find.look?.box ?? find.box;

/**
 * A find that is likely not words put on the video: one short word (2–4
 * letters, like "no" or "such" read off a shawl or a sign), or one that
 * shows for less than half a second. Listed faded, for the user to drop.
 */
export const unsureFind = (find: ScreenFind): boolean => {
  if (find.drawn || find.placed) return false;
  const w = words(find.text);
  const letters = w.join('').replace(/\p{N}/gu, '');
  if (w.length === 1 && letters.length > 0 && letters.length <= 4 && !/\d/.test(find.text)) return true;
  return find.measured === true && find.end - find.start < 0.5;
};

/** The Screen page's state, saved with the project. */
export interface ScreenTextState {
  /** Seconds between the frames looked at. */
  step: number;
  /** How far the looking got (the whole video once it ends). */
  scannedTo: number;
  /** Looked at all of it. */
  done: boolean;
  finds: ScreenFind[];
  /** How the old words are hidden on Apply: as measured for each (auto), or one way for all. */
  cover: CoverKind | 'auto';
  /** The same, for each video brought in only as a reference (Media bin), by its file's key. */
  refs?: Record<string, ScreenTextState>;
  /** Whole graphics taken apart to copy (Copy animation). */
  graphics?: Graphic[];
}

/** How one find's old words are hidden: its own pick, else the page's, else what was measured (a band until it is). */
export const coverFor = (find: ScreenFind, state: Pick<ScreenTextState, 'cover'>): CoverKind =>
  find.cover ?? (state.cover === 'auto' ? (find.look?.cover ?? 'band') : state.cover);

/** A saved state made safe, or null. */
export const normalizeScreenText = (raw: unknown): ScreenTextState | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ScreenTextState>;
  const finds = Array.isArray(r.finds) ? r.finds.filter((f): f is ScreenFind => Boolean(f) && typeof f.id === 'string' && typeof f.text === 'string' && Number.isFinite(f.start) && Number.isFinite(f.end) && Boolean(f.box)) : [];
  return {
    step: r.step === 0.5 ? 0.5 : 1,
    scannedTo: Number.isFinite(r.scannedTo) ? Math.max(0, r.scannedTo as number) : 0,
    done: r.done === true,
    finds: finds.map((f) => {
      const { group, ...rest } = f;
      return { ...rest, replace: typeof f.replace === 'string' ? f.replace : '', ...(group === 'srt' || group === 'motion' ? { group } : {}) };
    }),
    cover: r.cover === 'plate' || r.cover === 'band' ? r.cover : 'auto',
    ...(Array.isArray(r.graphics) && r.graphics.length ? { graphics: normalizeGraphics(r.graphics) } : {}),
    ...(() => {
      if (!r.refs || typeof r.refs !== 'object') return {};
      const refs: Record<string, ScreenTextState> = {};
      for (const [k, v] of Object.entries(r.refs)) {
        const one = normalizeScreenText(v);
        if (one && (one.finds.length || one.scannedTo || one.graphics?.length)) refs[k] = { ...one, refs: undefined };
      }
      return Object.keys(refs).length ? { refs } : {};
    })(),
  };
};

/** A line of the user's script: what was said and its translation. */
export interface ScriptPair {
  line: number;
  source: string;
  target: string;
  start: number;
  end: number;
}

/** Text with case, marks and spacing gone: the same words read twice compare equal. */
export const textKey = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const words = (text: string) => textKey(text).split(' ').filter(Boolean);

/** How alike two readings are, 0–1, by letters (a misread letter or two still counts as the same text). */
export const likeness = (a: string, b: string): number => {
  const x = textKey(a).replace(/ /g, '');
  const y = textKey(b).replace(/ /g, '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  // Pairs of letters shared (Dice): cheap and forgiving of one misread letter.
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  if (x.length < 2 || y.length < 2) return 0;
  const px = pairs(x);
  const py = pairs(y);
  let shared = 0;
  for (const [k, n] of px) shared += Math.min(n, py.get(k) ?? 0);
  return (2 * shared) / (x.length - 1 + (y.length - 1));
};

const overlap = (a: ShareBox, b: ShareBox) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h);
};

const digits = (text: string) => text.replace(/\D+/g, '');
/** The same text in the same place: one find goes on. A different number is a different text (Chapter 2, Chapter 3). */
const sameText = (a: ReadText, b: ReadText) => digits(a.text) === digits(b.text) && likeness(a.text, b.text) >= 0.8 && (overlap(a.box, b.box) > 0.3 || Math.abs(a.box.y + a.box.h / 2 - (b.box.y + b.box.h / 2)) < 0.06);

/**
 * A reading of stacked lines as one reading per line, the box shared out
 * down them: each line is its own find (read together in one frame and
 * apart in the next, they still go on as the same finds), with its own size
 * and colour, and each says its own script line.
 */
export const byLine = (item: ReadText): ReadText[] => {
  const lines = item.text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [item];
  const h = item.box.h / lines.length;
  return lines.map((text, k) => ({ ...item, text, box: { ...item.box, y: item.box.y + k * h, h }, stack: { k, n: lines.length, box: item.box } }));
};

/**
 * Samples (in time order, `step` s apart) gathered into finds: a text read in
 * one sample and again in the next is one find; a sample without it ends it.
 * Its times are half a step either side until measured. Logos and text on
 * filmed things are left out, as is anything that shows for most of the video
 * (a watermark the model did not call a logo).
 */
export const gatherFinds = (samples: ScreenSample[], step: number, duration: number, makeId: (n: number) => string = (n) => `s${n}`): ScreenFind[] => {
  type Open = { item: ReadText; first: number; last: number; reads: ReadText[] };
  const done: Open[] = [];
  let open: Open[] = [];
  for (const sample of samples) {
    const next: Open[] = [];
    const used = new Set<Open>();
    for (const item of sample.items.flatMap(byLine)) {
      if (item.kind === 'logo' || item.kind === 'scene') continue;
      const goes = open.find((o) => !used.has(o) && sameText(o.item, item));
      if (goes) {
        used.add(goes);
        goes.last = sample.t;
        goes.reads.push(item);
        next.push(goes);
      } else next.push({ item, first: sample.t, last: sample.t, reads: [item] });
    }
    for (const o of open) if (!used.has(o)) done.push(o);
    open = next;
  }
  done.push(...open);
  // Typed in: the first letters read on their own ("T", "Typ") are the start of the text they grow into, in the same place.
  const typed = new Set<Open>();
  for (const a of done) {
    const keys = a.reads.map((r) => textKey(r.text));
    const into = done.find(
      (b) =>
        b !== a &&
        !typed.has(b) &&
        b.first >= a.first &&
        b.first - a.last <= step * 1.5 + 0.01 &&
        Math.abs(b.item.box.x - a.item.box.x) < 0.03 &&
        b.item.box.y < a.item.box.y + a.item.box.h &&
        a.item.box.y < b.item.box.y + b.item.box.h &&
        keys.every((k) => k.length > 0 && textKey(b.item.text).startsWith(k) && k.length < textKey(b.item.text).length)
    );
    if (into) {
      into.first = Math.min(into.first, a.first);
      typed.add(a);
    }
  }
  const half = step / 2;
  return done
    .filter((o) => !typed.has(o))
    .filter((o) => o.last - o.first + step < Math.max(60, duration * 0.5))
    .sort((a, b) => a.first - b.first)
    .map((o, n) => {
      // The reading seen most often, and the box around all of its readings.
      const counts = new Map<string, { text: string; n: number }>();
      for (const r of o.reads) {
        const k = textKey(r.text);
        counts.set(k, { text: r.text, n: (counts.get(k)?.n ?? 0) + 1 });
      }
      const text = [...counts.values()].sort((a, b) => b.n - a.n)[0].text;
      // Its place among lines read together, as read most often.
      const stacks = o.reads.flatMap((r) => (r.stack ? [r.stack] : []));
      const stackKey = (st: Stack) => `${st.k}/${st.n}`;
      const usual = stacks.length ? [...new Set(stacks.map(stackKey))].sort((a, b) => stacks.filter((x) => stackKey(x) === b).length - stacks.filter((x) => stackKey(x) === a).length)[0] : null;
      const same = stacks.filter((x) => stackKey(x) === usual);
      const stack: Stack | undefined = same.length
        ? (() => {
            const sx0 = Math.min(...same.map((x) => x.box.x));
            const sy0 = Math.min(...same.map((x) => x.box.y));
            return { k: same[0].k, n: same[0].n, box: { x: sx0, y: sy0, w: Math.max(...same.map((x) => x.box.x + x.box.w)) - sx0, h: Math.max(...same.map((x) => x.box.y + x.box.h)) - sy0 } };
          })()
        : undefined;
      // Where it sits most of the time: each edge the middle of its readings (a text read while sliding in or out is somewhere else for a frame or two).
      const mid = (values: number[]) => [...values].sort((p, q) => p - q)[Math.floor((values.length - 1) / 2)];
      const x0 = mid(o.reads.map((r) => r.box.x));
      const y0 = mid(o.reads.map((r) => r.box.y));
      const x1 = mid(o.reads.map((r) => r.box.x + r.box.w));
      const y1 = mid(o.reads.map((r) => r.box.y + r.box.h));
      return {
        id: makeId(n),
        text,
        // As read most often: one frame read as a title among subtitle readings is still a subtitle.
        kind: o.reads.filter((r) => r.kind === 'caption').length * 2 >= o.reads.length ? 'caption' : o.item.kind === 'caption' ? 'title' : o.item.kind,
        start: Math.max(0, o.first - half),
        end: Math.min(duration, o.last + half),
        box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
        replace: '',
        ...(stack ? { stack } : {}),
      };
    });
};

/**
 * The script line whose words the found text says, or null. The words must
 * be most of both (a short title inside a long sentence is not that line);
 * the line said nearest the text wins a tie.
 */
export const matchScript = (text: string, at: number, pairs: ScriptPair[]): ScriptPair | null => {
  const mine = words(text);
  if (mine.length === 0) return null;
  const have = new Map<string, number>();
  for (const w of mine) have.set(w, (have.get(w) ?? 0) + 1);
  let best: { pair: ScriptPair; score: number; far: number } | null = null;
  for (const pair of pairs) {
    if (!pair.target.trim()) continue;
    const theirs = words(pair.source);
    if (theirs.length === 0) continue;
    const left = new Map(have);
    let shared = 0;
    for (const w of theirs) {
      const n = left.get(w) ?? 0;
      if (n > 0) {
        shared++;
        left.set(w, n - 1);
      }
    }
    const score = (2 * shared) / (mine.length + theirs.length);
    const far = at < pair.start ? pair.start - at : at > pair.end ? at - pair.end : 0;
    if (score >= 0.75 && (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) < 1e-9 && far < best.far))) best = { pair, score, far };
  }
  return best?.pair ?? null;
};

/** The finds with the same words as `find` (Apply to all same). */
export const sameAs = (find: ScreenFind, finds: ScreenFind[]) => finds.filter((f) => textKey(f.text) === textKey(find.text));

/** Each find's replacement from the script, where it has none of its own yet. */
export const fillFromScript = (finds: ScreenFind[], pairs: ScriptPair[]): ScreenFind[] =>
  finds.map((f) => {
    if (f.replace.trim()) return f;
    const pair = matchScript(f.text, (f.start + f.end) / 2, pairs);
    return pair ? { ...f, replace: pair.target.trim(), line: pair.line } : f;
  });

/** Ready: has words to say and is not applied yet. Empty: nothing to say it with. */
export const findState = (f: ScreenFind): 'applied' | 'ready' | 'empty' | 'skipped' =>
  f.skipped ? 'skipped' : f.textId ? 'applied' : f.replace.trim() ? 'ready' : 'empty';

const hex2 = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
export const rgbHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const median = (list: number[]) => {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Otsu's threshold of a 256-bin histogram of `n` values: where light and dark split best. */
const otsu = (hist: number[], n: number) => {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let cut = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sum - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      cut = i;
    }
  }
  return cut;
};

/**
 * The letters' colour and the colour around them, from RGBA pixels of the
 * text's box: the pixels split into light and dark (Otsu), and the side that
 * fills more of the box's edge is the background.
 */
export const textColours = (data: Uint8ClampedArray, width: number, height: number): { text: string; band: string } => {
  const n = width * height;
  const lum = new Float32Array(n);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) {
    const l = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    lum[i] = l;
    hist[Math.min(255, Math.round(l))]++;
  }
  const cut = otsu(hist, n);
  let edgeLight = 0;
  let edge = 0;
  for (let x = 0; x < width; x++)
    for (const y of [0, height - 1]) {
      edge++;
      if (lum[y * width + x] > cut) edgeLight++;
    }
  for (let y = 0; y < height; y++)
    for (const x of [0, width - 1]) {
      edge++;
      if (lum[y * width + x] > cut) edgeLight++;
    }
  const lightBack = edgeLight * 2 > edge;
  const pick = (light: boolean) => {
    const r: number[] = [];
    const g: number[] = [];
    const b: number[] = [];
    for (let i = 0; i < n; i++)
      if (lum[i] > cut === light) {
        r.push(data[i * 4]);
        g.push(data[i * 4 + 1]);
        b.push(data[i * 4 + 2]);
      }
    return r.length ? rgbHex(median(r), median(g), median(b)) : light ? '#ffffff' : '#000000';
  };
  return { text: pick(!lightBack), band: pick(lightBack) };
};

/**
 * The letters of one line inside a box of their own (a lower third's plate,
 * a coloured label): its pixels split into light and dark, the side that
 * fills the box's edge is the plate, and the line is the run of rows with
 * letters that shares the most rows with `rowTop`–`rowBottom` (where the
 * model put it; the line above or below is another find), or line `pick.k`
 * when there are `pick.n` lines. Pixel box,
 * colours and how flat the plate is; null when there are no letters there.
 */
export const lettersIn = (data: Uint8ClampedArray, width: number, height: number, rowTop: number, rowBottom: number, pick?: { k: number; n: number }) => {
  const n = width * height;
  const lum = new Float32Array(n);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) {
    lum[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    hist[Math.min(255, Math.round(lum[i]))]++;
  }
  const cut = otsu(hist, n);
  let edgeLight = 0;
  let edge = 0;
  const count = (x: number, y: number) => {
    edge++;
    if (lum[y * width + x] > cut) edgeLight++;
  };
  for (let x = 0; x < width; x++) {
    count(x, 0);
    count(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    count(0, y);
    count(width - 1, y);
  }
  const lightBack = edgeLight * 2 > edge;
  const letter = (i: number) => lum[i] > cut !== lightBack;
  const rows = new Array(height).fill(0);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (letter(y * width + x)) rows[y]++;
  const min = Math.max(1, Math.round(width * 0.004));
  // The lines: runs of rows with letters, a gap of a few rows ending one (a dot, a gap inside a letter, does not).
  const gap = Math.max(1, Math.round((rowBottom - rowTop) * 0.1));
  const runs: [number, number][] = [];
  for (let y = 0, empty = 0; y < height; y++) {
    if (rows[y] >= min) {
      const last = runs[runs.length - 1];
      if (last && empty <= gap && y - last[1] <= gap + 1) last[1] = y;
      else runs.push([y, y]);
      empty = 0;
    } else empty++;
  }
  // The line asked for: the one that shares the most rows with where the model put it, the nearest on a tie.
  const mid = (rowTop + rowBottom) / 2;
  const shared = (r: [number, number]) => Math.max(0, Math.min(r[1], rowBottom) - Math.max(r[0], rowTop) + 1);
  // Read as line k of n and there are n lines: that one, whatever the model's box says.
  const best = pick && runs.length === pick.n ? runs[pick.k] : [...runs].sort((a, b) => shared(b) - shared(a) || Math.abs((a[0] + a[1]) / 2 - mid) - Math.abs((b[0] + b[1]) / 2 - mid))[0];
  if (!best || (shared(best) === 0 && Math.abs((best[0] + best[1]) / 2 - mid) > rowBottom - rowTop)) return null;
  const [y0, y1] = best;
  let x0 = width;
  let x1 = -1;
  const tr: number[] = [];
  const tg: number[] = [];
  const tb: number[] = [];
  const br: number[] = [];
  const bg: number[] = [];
  const bb: number[] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = 0; x < width; x++)
      if (letter(y * width + x)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
  if (x1 < x0) return null;
  // Colours from the line's own box (a little round it): the plate's colour is the one right by the letters, not the shot beyond it.
  const pad = Math.max(1, Math.round((y1 - y0 + 1) * 0.25));
  for (let y = y0; y <= y1; y++)
    for (let x = Math.max(0, x0 - pad); x <= Math.min(width - 1, x1 + pad); x++) {
      const i = y * width + x;
      const out = letter(i) ? [tr, tg, tb] : [br, bg, bb];
      out[0].push(data[i * 4]);
      out[1].push(data[i * 4 + 1]);
      out[2].push(data[i * 4 + 2]);
    }
  // How even the plate is: the mean distance of its pixels from their middle colour (a plate is flat, a shot is not).
  const mr = median(br);
  const mg = median(bg);
  const mb = median(bb);
  let spread = 0;
  for (let k = 0; k < br.length; k++) spread += (Math.abs(br[k] - mr) + Math.abs(bg[k] - mg) + Math.abs(bb[k] - mb)) / 3;
  return {
    x0,
    y0,
    x1,
    y1,
    text: rgbHex(median(tr), median(tg), median(tb)),
    band: br.length ? rgbHex(mr, mg, mb) : lightBack ? '#ffffff' : '#000000',
    spread: br.length ? spread / br.length : 0,
  };
};

/** The box `box` grown by `pad` (shares of the picture's height) all round, inside the picture. */
export const grow = (box: ShareBox, pad: number, aspect: number): ShareBox => {
  const px = pad / aspect;
  const x = Math.max(0, box.x - px);
  const y = Math.max(0, box.y - pad);
  return { x, y, w: Math.min(1, box.x + box.w + px) - x, h: Math.min(1, box.y + box.h + pad) - y };
};

/** Video edit's animation for a text coming in as `m` found. */
export const textInFor = (m: FoundMotion | undefined): TextIn => {
  switch (m?.kind) {
    case 'fade':
      return 'fade';
    case 'slide':
      return m.side === 'right' ? 'slideright' : m.side === 'down' ? 'slide' : m.side === 'up' ? 'drop' : 'slideleft';
    case 'pop':
      return 'pop';
    case 'punch':
      return 'punch';
    case 'typewriter':
      return 'typewriter';
    default:
      return 'none';
  }
};

/** Video edit's animation for a text going as `m` found. */
export const textOutFor = (m: FoundMotion | undefined): TextOut => {
  switch (m?.kind) {
    case 'fade':
      return 'fade';
    case 'slide':
      return m.side === 'left' ? 'slideoutleft' : m.side === 'down' ? 'dropout' : m.side === 'up' ? 'riseout' : 'slideout';
    case 'pop':
      return 'zoomout';
    case 'punch':
      return 'punchout';
    case 'typewriter':
      return 'untype';
    default:
      return 'none';
  }
};

/** What the replacement comes in and goes as, from what the old text did. */
const motionIn = (m: FoundMotion | undefined): { animIn: TextIn; animSeconds: number } =>
  m && m.kind !== 'cut' ? { animIn: textInFor(m), animSeconds: Math.min(1.5, Math.max(0.1, m.seconds)) } : { animIn: 'none', animSeconds: 0.1 };
const motionOut = (m: FoundMotion | undefined): { animOut: TextOut; outSeconds: number } =>
  m && m.kind !== 'cut' ? { animOut: textOutFor(m), outSeconds: Math.min(1.5, Math.max(0.1, m.seconds)) } : { animOut: 'none', outSeconds: 0.1 };

/** How the old words are hidden. */
export type CoverKind = 'band' | 'plate';

/**
 * Video edit's text that replaces a find: in the old text's box (the lines
 * wrap at its width and get smaller until they fit its height), its colour,
 * coming in and going as the old one did, over a cover that hides the old
 * words. `aspect` is the picture's width over its height.
 */
export const replacementText = (
  find: ScreenFind,
  opts: { id: string; aspect: number; cover: CoverKind; plate?: string; font?: string; was?: TextItem | null }
): TextItem => {
  const box = find.look?.box ?? find.box;
  const lines = Math.max(1, find.replace.split('\n').length, find.text.split('\n').length);
  const lineH = box.h / lines;
  const coverBox = grow(box, Math.max(0.006, lineH * 0.3), opts.aspect);
  const was = opts.was;
  return {
    id: opts.id,
    text: find.replace.trim(),
    sub: '',
    title: 'none',
    start: find.start,
    end: Math.max(find.start + 0.2, find.end),
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    size: Math.min(30, Math.max(2, lineH * 100 * 0.85)),
    font: was?.font ?? opts.font ?? 'Nirmala UI',
    bold: was?.bold ?? true,
    color: find.look?.textColor ?? '#ffffff',
    accent: '#000000',
    effect: 'plain',
    ...motionIn(find.look?.in),
    ...motionOut(find.look?.out),
    loop: 'none',
    loopSpeed: 1,
    behind: false,
    edge: 0.3,
    grow: 0,
    frame: { w: Math.min(1, Math.max(0.08, coverBox.w)), h: Math.min(1, Math.max(0.03, coverBox.h)), valign: 'middle' },
    cover: {
      kind: opts.cover === 'plate' && opts.plate ? 'plate' : 'band',
      ...coverBox,
      color: find.look?.bandColor ?? '#000000',
      ...(opts.cover === 'plate' && opts.plate ? { plate: opts.plate } : {}),
    },
    screen: { from: find.text, ...(find.line ? { line: find.line } : {}) },
  };
};

/** Seconds as 00:01:12. */
export const clockText = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

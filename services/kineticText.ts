/*
 * Kinetic type from speech: the words said, a few at a time, as blocks of
 * text that build word by word as each is spoken. A word that matters is
 * drawn bigger, in a narrow headline face; a word said with feeling in a
 * slanted serif with a warm glow; the block before is pushed back (smaller,
 * softer, fainter) as the next comes in, and goes once another follows it.
 * Every choice is a plain word look and keyframe (textOverlay's TextWordLook
 * and TextKeys), so anything made here can be changed by hand afterwards.
 *
 * Marking words by hand: *word* is a big word, _word_ a soft (slanted) one.
 * Unmarked, the longest word of each block that is not a small word (a, the,
 * का, है, এবং…) is its big word. Nothing here changes the words: only how
 * they look and when they show.
 */

import { faceFor, type FontKind } from './fontKinds.ts';
import { normalizeTextItems, type TextIn, type TextItem, type TextKeys, type TextWordLook } from './textOverlay.ts';

/** A word as said: its own text and when it is said, in seconds on the dub's clock. */
export interface KineticWord {
  text: string;
  start: number;
  end: number;
}

/** A line of speech: its words, and when each is said when known (else spread over the line by length). */
export interface KineticLine {
  text: string;
  start: number;
  end: number;
  words?: KineticWord[];
}

export interface KineticStyle {
  id: string;
  label: string;
  hint: string;
  /** Most words in one block; a pause or a sentence's end closes it sooner. */
  maxWords: number;
  /** Most words on one line of a block. */
  lineWords: number;
  /** A pause this long (seconds) between two words starts a new block. */
  pause: number;
  /** How each word comes in, and how long it takes. */
  wordIn: TextIn;
  inSeconds: number;
  /** The block before is pushed back as the next comes in (null: it simply goes). */
  recede: { scale: number; blur: number; opacity: number; rise: number; seconds: number } | null;
  /** Blocks kept, pushed back, behind the one being said (0: each goes when the next comes). */
  keep: number;
  /** Where blocks sit (0–1 down the picture) and how tall their words are (% of the picture). */
  y: number;
  size: number;
  /** The plain words: face, colour and glow. */
  base: { kind: FontKind; color: string; glow?: string };
  /** The big word: face, size against the rest, colour, glow, own line or not. */
  big: { kind: FontKind; scale: number; color: string; glow?: string; box?: string; ownLine: boolean; upper: boolean; in?: TextIn } | null;
  /** The soft word: face, size, colour, glow. */
  soft: { kind: FontKind; scale: number; color: string; glow?: string } | null;
  /** The block's going (when it is not kept behind). */
  out: 'fade' | 'blurout' | 'none';
}

export const KINETIC_STYLES: KineticStyle[] = [
  {
    id: 'reelStack',
    label: 'Reel stack',
    hint: 'Words build up as said; the big word in a narrow face, a soft word in a slanted serif with a warm glow; the last block pushed back, out of focus.',
    maxWords: 6,
    lineWords: 3,
    pause: 0.55,
    wordIn: 'blurrise',
    inSeconds: 0.22,
    recede: { scale: 0.82, blur: 0.12, opacity: 0.55, rise: 0.09, seconds: 0.35 },
    keep: 1,
    y: 0.3,
    size: 6,
    base: { kind: 'sans', color: '#ffffff', glow: '#ffffff' },
    big: { kind: 'condensed', scale: 1.8, color: '#ffffff', glow: '#ffffff', ownLine: false, upper: true },
    soft: { kind: 'serifItalic', scale: 1.5, color: '#ff9a3c', glow: '#ff7a1a' },
    out: 'blurout',
  },
  {
    id: 'popWords',
    label: 'Pop word by word',
    hint: 'A short line in the middle, each word popping in as said; the big word in yellow.',
    maxWords: 4,
    lineWords: 4,
    pause: 0.45,
    wordIn: 'pop',
    inSeconds: 0.18,
    recede: null,
    keep: 0,
    y: 0.62,
    size: 6.5,
    base: { kind: 'sans', color: '#ffffff' },
    big: { kind: 'sans', scale: 1.25, color: '#ffd60a', ownLine: false, upper: false },
    soft: null,
    out: 'none',
  },
  {
    id: 'slamWord',
    label: 'One big word',
    hint: 'One or two words at a time, huge, slammed in as said.',
    maxWords: 2,
    lineWords: 2,
    pause: 0.35,
    wordIn: 'slam',
    inSeconds: 0.28,
    recede: null,
    keep: 0,
    y: 0.45,
    size: 11,
    base: { kind: 'condensed', color: '#ffffff', glow: '#ffffff' },
    big: { kind: 'condensed', scale: 1.15, color: '#ffffff', glow: '#ffffff', ownLine: false, upper: true },
    soft: null,
    out: 'none',
  },
  {
    id: 'softRise',
    label: 'Soft rise',
    hint: 'Calm: words rise softly into place in a serif, the block fades away.',
    maxWords: 7,
    lineWords: 4,
    pause: 0.7,
    wordIn: 'blurrise',
    inSeconds: 0.4,
    recede: null,
    keep: 0,
    y: 0.72,
    size: 5,
    base: { kind: 'serif', color: '#ffffff' },
    big: { kind: 'serifItalic', scale: 1.3, color: '#ffe2a8', glow: '#ffb54a', ownLine: false, upper: false },
    soft: null,
    out: 'fade',
  },
  {
    id: 'typeOn',
    label: 'Typed on',
    hint: 'Each word typed letter by letter as said, with a marker-yellow big word.',
    maxWords: 6,
    lineWords: 3,
    pause: 0.55,
    wordIn: 'typewriter',
    inSeconds: 0.2,
    recede: null,
    keep: 0,
    y: 0.68,
    size: 5.5,
    base: { kind: 'sans', color: '#ffffff' },
    big: { kind: 'sans', scale: 1.1, color: '#111111', box: '#ffd60a', ownLine: false, upper: false },
    soft: null,
    out: 'fade',
  },
];

/** Small words never made the big word: English, Hindi, Bangla. */
const SMALL = new Set(
  (
    'a an the and or but so to of in on at by for with from as is are was were be been it its this that these those i you he she we they me my your our their ' +
    'do does did not no yes if then than just very can will would should could have has had what why how when who which where there here about into out up down ' +
    'है हैं था थे थी का की के को में से ने और पर भी तो यह वह ये वो एक कि जो हम तुम आप मैं इस उस इन उन ' +
    'এবং ও কি না যে এই সেই এটা ওটা আর তো ই একটা এক আমি তুমি আপনি আমরা তারা কে কেন হয় হল ছিল থেকে দিয়ে জন্য'
  ).split(/\s+/)
);

const bare = (word: string) => word.replace(/[\p{P}\p{S}]/gu, '').toLowerCase();
const letters = (word: string) => [...bare(word)].length;
const sentenceEnd = (word: string) => /[.!?।॥?]["'”’)]*$/.test(word);
const LATIN = /^[\p{Script=Latin}\d\p{P}\p{S}]+$/u;

/** A word as marked by hand: *big* or _soft_, and the word without its marks. */
export const markOf = (raw: string): { word: string; mark: 'big' | 'soft' | null } => {
  const big = /^\*(.+)\*([\p{P}]*)$/u.exec(raw);
  if (big) return { word: big[1] + big[2], mark: 'big' };
  const soft = /^_(.+)_([\p{P}]*)$/u.exec(raw);
  if (soft) return { word: soft[1] + soft[2], mark: 'soft' };
  return { word: raw, mark: null };
};

/** Every word said, in time order, with its hand mark: from each line's words, or spread over the line by length. */
export const saidWords = (lines: KineticLine[]): (KineticWord & { mark: 'big' | 'soft' | null; lineStart?: number })[] => {
  const out: (KineticWord & { mark: 'big' | 'soft' | null; lineStart?: number })[] = [];
  for (const line of [...lines].sort((a, b) => a.start - b.start)) {
    const tokens = line.text.split(/\s+/).filter(Boolean);
    if (!tokens.length || !(line.end > line.start)) continue;
    const timed = line.words && line.words.length === tokens.length ? line.words : null;
    const total = tokens.reduce((n, t) => n + Math.max(1, letters(markOf(t).word)), 0);
    let at = line.start;
    tokens.forEach((t, n) => {
      const { word, mark } = markOf(t);
      const share = ((line.end - line.start) * Math.max(1, letters(word))) / total;
      const start = timed ? timed[n].start : at;
      const end = timed ? timed[n].end : at + share;
      at += share;
      // A line's first word knows how many words its line has: a block takes whole lines where it can.
      out.push({ text: word, start, end, mark, ...(n === 0 ? { lineStart: tokens.length } : {}) });
    });
  }
  return out;
};

/** The words cut into blocks: by most words, a pause, or a sentence's end. */
export const kineticBlocks = <W extends KineticWord & { lineStart?: number }>(words: W[], style: Pick<KineticStyle, 'maxWords' | 'pause'>): W[][] => {
  const blocks: W[][] = [];
  let now: W[] = [];
  words.forEach((w, n) => {
    const prev = words[n - 1];
    // A new line that won't fit whole starts a block of its own (a phrase is never cut from its start).
    const lineWontFit = w.lineStart !== undefined && now.length > 0 && now.length + Math.min(w.lineStart, style.maxWords) > style.maxWords;
    if (now.length && (now.length >= style.maxWords || lineWontFit || (prev && w.start - prev.end > style.pause) || (prev && sentenceEnd(prev.text)))) {
      blocks.push(now);
      now = [];
    }
    now.push(w);
  });
  if (now.length) blocks.push(now);
  return blocks;
};

/** Which word of a block is its big one: one marked so, else the longest that is not a small word (none in a block of small words). */
const bigWordOf = (block: { text: string; mark: 'big' | 'soft' | null }[]) => {
  if (block.some((w) => w.mark)) return block.findIndex((w) => w.mark === 'big');
  let best = -1;
  block.forEach((w, n) => {
    if (SMALL.has(bare(w.text)) || letters(w.text) < 3) return;
    if (best < 0 || letters(w.text) > letters(block[best].text)) best = n;
  });
  return best;
};

export interface KineticOptions {
  style?: string | KineticStyle;
  /** Overrides of the style's place and size. */
  y?: number;
  size?: number;
  /** Behind the person (the speaker cut out over it). */
  behind?: boolean;
  /** Where the last block stops when nothing follows it (default: its last word + 0.8 s). */
  end?: number;
  idPrefix?: string;
  /** Whether a font is on this computer (tests give their own). */
  installed?: (font: string) => boolean;
}

/**
 * Texts that show `lines` as kinetic type in `style`: one text per block,
 * each word coming in as it is said. Returns the texts, ready to add.
 */
export const kineticTexts = (lines: KineticLine[], opts: KineticOptions = {}): TextItem[] => {
  const style = typeof opts.style === 'object' ? opts.style : KINETIC_STYLES.find((s) => s.id === opts.style) ?? KINETIC_STYLES[0];
  const words = saidWords(lines);
  const blocks = kineticBlocks(words, style);
  const y = opts.y ?? style.y;
  const size = opts.size ?? style.size;
  const prefix = opts.idPrefix ?? `k${Date.now().toString(36)}`;
  const items: TextItem[] = [];
  // Each block's big word and lines (lineWords each; the big word on a line of its own when the style says so), and how tall it stands.
  const shapes = blocks.map((block) => {
    const big = style.big ? bigWordOf(block) : -1;
    const rows: string[][] = [];
    const tall: number[] = [];
    let row: string[] = [];
    let top = 1;
    const close = () => {
      rows.push(row);
      tall.push(top);
      row = [];
      top = 1;
    };
    block.forEach((w, n) => {
      const ownLine = n === big && style.big?.ownLine;
      if (row.length && (row.length >= style.lineWords || ownLine)) close();
      row.push(n === big && style.big?.upper && LATIN.test(w.text) ? w.text.toUpperCase() : w.text);
      const scale = n === big ? style.big!.scale : w.mark === 'soft' && style.soft ? style.soft.scale : 1;
      top = Math.max(top, scale);
      if (ownLine) close();
    });
    if (row.length) close();
    // Its height as a share of the picture's: each line as tall as its biggest word.
    const height = tall.reduce((sum, k) => sum + ((opts.size ?? style.size) / 100) * 1.2 * k, 0);
    return { big, rows, height };
  });
  // When each block shows: from just before its first word until the block `keep` after the next comes in (the last holds a little after its last word).
  const times = blocks.map((block, b) => {
    const start = Math.max(0, block[0].start - 0.04);
    const lastSaid = block[block.length - 1].end;
    const later = blocks[b + 1 + style.keep];
    const goneAt = later ? Math.max(0, later[0].start - 0.04) : opts.end ?? Math.max(lastSaid + 0.8, (blocks[b + 1]?.[0].start ?? lastSaid) + 0.8);
    const nextAt = blocks[b + 1] ? Math.max(0, blocks[b + 1][0].start - 0.04) : undefined;
    return { start, end: Math.max(start + 0.3, goneAt), nextAt };
  });
  // Where each sits (y) and where it is pushed back to (to): up as far as the top allows, the new block below it taking the rest, as a reel stacks them.
  const place = shapes.map(() => ({ y, to: y }));
  if (style.recede)
    for (let b = 0; b + 1 < blocks.length; b++) {
      const { end, nextAt } = times[b];
      if (nextAt === undefined || nextAt >= end) continue;
      const r = style.recede;
      const was = shapes[b].height * r.scale;
      const clear = (was + shapes[b + 1].height) / 2 + 0.015;
      const room = Math.max(0, place[b].y - was / 2 - 0.03);
      place[b].to = place[b].y - Math.min(Math.max(r.rise, clear), room);
      place[b + 1].y = Math.min(0.82 - shapes[b + 1].height / 2, Math.max(y, place[b].to + clear));
    }
  blocks.forEach((block, b) => {
    const { start, end, nextAt } = times[b];
    const { big, rows } = shapes[b];
    const sample = block.map((w) => w.text).join(' ');
    const baseFace = faceFor(style.base.kind, sample, opts.installed);
    const looks: Record<string, TextWordLook> = {};
    block.forEach((w, n) => {
      const role = n === big ? 'big' : w.mark === 'soft' && style.soft ? 'soft' : 'base';
      const def = role === 'big' ? style.big! : role === 'soft' ? style.soft! : null;
      const face = def ? faceFor(def.kind, w.text, opts.installed) : null;
      const look: TextWordLook = {
        at: Math.round(Math.max(0, w.start - start) * 1000) / 1000,
        in: role === 'big' && style.big?.in ? style.big.in : style.wordIn,
        inSeconds: style.inSeconds,
      };
      if (def && face) {
        look.scale = def.scale;
        look.font = face.font;
        if (face.weight) look.weight = face.weight;
        if (face.italic) look.italic = true;
        if (face.wide) look.wide = face.wide;
        if (def.color !== style.base.color) look.color = def.color;
        if (def.glow) look.glow = def.glow;
        if (role === 'big' && style.big?.box) look.box = style.big.box;
      } else if (style.base.glow) look.glow = style.base.glow;
      looks[String(n)] = look;
    });
    // Pushed back as the next block comes in, then gone when another follows it.
    const keys: TextKeys = {};
    if (style.recede && nextAt !== undefined && nextAt < end) {
      const r = style.recede;
      const t0 = Math.max(0, nextAt - start);
      const t1 = t0 + r.seconds;
      keys.scale = [{ t: t0, v: 1, e: 'out' }, { t: t1, v: r.scale }];
      keys.blur = [{ t: t0, v: 0, e: 'out' }, { t: t1, v: r.blur }];
      keys.opacity = [{ t: t0, v: 1, e: 'out' }, { t: t1, v: r.opacity }];
      // Up out of the new block's way.
      if (Math.abs(place[b].to - place[b].y) > 0.001) keys.y = [{ t: t0, v: place[b].y, e: 'out' }, { t: t1, v: place[b].to }];
    }
    items.push({
      id: `${prefix}b${b}`,
      text: rows.map((r) => r.join(' ')).join('\n'),
      sub: '',
      title: 'none',
      start,
      end,
      x: 0.5,
      y: place[b].y,
      size,
      font: baseFace.font,
      bold: true,
      color: style.base.color,
      accent: '#000000',
      effect: 'plain',
      animIn: 'none',
      animOut: style.out === 'none' || (style.keep > 0 && nextAt !== undefined) ? (style.keep > 0 ? 'fade' : 'none') : style.out,
      loop: 'none',
      animSeconds: 0.3,
      outSeconds: 0.25,
      loopSpeed: 1,
      behind: Boolean(opts.behind),
      edge: 0.3,
      grow: 0,
      words: looks,
      // Its own K lane: a block shown with the one before it takes the next row.
      kinetic: { row: b % (style.keep + 1) },
      shade: { lines: 'keep', ...(baseFace.weight ? { weight: baseFace.weight } : {}), shadow: { on: true, blur: 0.18, distance: 0, angle: 90, opacity: 0.45, color: '#000000' } },
      ...(Object.keys(keys).length ? { keys } : {}),
    } as TextItem);
  });
  return normalizeTextItems(items);
};

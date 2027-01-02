/*
 * Captions cut and placed by an AI app (MCP tool dhvani_app_captions): the
 * same words cut into other pieces, each timed on the dub's own words; two
 * joined, one split; and captions given a place and look of their own, by
 * number or by stretches of the timeline. The words never change here.
 */

import type { EditedSubtitle } from '../types.ts';
import { normalizeLookPatch, type CaptionLookPatch } from './captionStyle.ts';
import { subtitleStats, wordTimesOf, wrapSubtitle, type SubtitleLimits, type WordTime } from './subtitleEdits.ts';

const tokens = (text: string) => text.split(/\s+/).filter(Boolean);
/** A word's letters alone: captions may have been cut with the punctuation left out, which makes two words of a hyphened one. */
const bare = (word: string) => [...word.normalize('NFC').replace(/[\p{P}\u200b-\u200d]/gu, '')];
const ms = (t: number) => Math.round(t * 1000) / 1000;
/** A silence this short between two new captions is closed, so they do not flicker. */
const CLOSE = 0.12;

/** The captions `from`..`to` (from 1), checked. */
const range = (cues: EditedSubtitle[], from: unknown, to: unknown): [number, number] => {
  const a = from === undefined ? 1 : Number(from);
  const b = to === undefined ? cues.length : Number(to);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > cues.length || b < a) throw new Error(`There are ${cues.length} captions: give from and to between 1 and ${cues.length}.`);
  return [a - 1, b - 1];
};

/** What a caption has of its own besides its words and time. */
const ownOf = ({ look, motion, chunk, off }: EditedSubtitle) => ({ ...(look && { look }), ...(motion && { motion }), ...(chunk && { chunk }), ...(off && { off }) });

/**
 * Captions `from`..`to` cut again into `texts`, one caption each: word for
 * word what they say now (their punctuation may differ), each from its first word to its last in the dub. A
 * caption left as it was keeps everything; a new one has the place, look and
 * animation of the one its first word was in.
 */
export const recutCaptions = (cues: EditedSubtitle[], texts: string[], words: WordTime[], limits: SubtitleLimits, from?: unknown, to?: unknown): EditedSubtitle[] => {
  const [a, b] = range(cues, from, to);
  const pieces = texts.map((t) => String(t ?? '').trim()).filter(Boolean);
  if (!pieces.length) throw new Error('Give texts: the captions\' words, one entry for each caption.');
  const said = cues.slice(a, b + 1).flatMap((cue) => {
    const times = wordTimesOf(cue, words);
    const list = tokens(cue.text);
    return list.map((word, i) => ({
      word,
      cue,
      index: i,
      ends: i === list.length - 1,
      // The outer edges stay where they are: they may have been trimmed by hand.
      start: i === 0 ? cue.start : times.words[i].start,
      end: i === list.length - 1 ? cue.end : times.words[i].end,
      estimated: times.estimated,
    }));
  });
  // Letter by letter: which word said each of them, and how far into it.
  const letters = said.flatMap((w, n) => bare(w.word).map((c, k, all) => ({ c, n, k: k / all.length, end: (k + 1) / all.length })));
  const given = pieces.flatMap((piece) => tokens(piece).flatMap((word) => bare(word).map((c) => ({ c, word }))));
  const bad = given.findIndex(({ c }, i) => letters[i]?.c !== c);
  if (bad >= 0 || given.length !== letters.length) {
    const at = letters[bad >= 0 ? bad : given.length]?.n ?? said.length;
    const near = said.slice(Math.max(0, at - 3), at + 4).map((w) => w.word).join(' ');
    throw new Error(`The words must stay as they are (action text changes them). They differ at word ${at + 1}${bad >= 0 ? ` ("${given[bad].word}")` : ', where yours end'}; the captions say "… ${near} …" there.`);
  }
  const numberOf = (cue: EditedSubtitle) => cues.indexOf(cue) + 1;
  let at = 0;
  const made = pieces.map((piece, nth): EditedSubtitle => {
    const own = letters.slice(at, (at += bare(piece.replace(/\s+/g, '')).length));
    if (!own.length) throw new Error(`"${piece}" has no words in it.`);
    const [a0, b0] = [own[0], own[own.length - 1]];
    // Marks standing alone after its last word ("है ।") are its own, and their time with them.
    let end = b0.n;
    while (b0.end === 1 && said[end + 1] && !bare(said[end + 1].word).length && (said[end + 1].cue === said[b0.n].cue || nth === pieces.length - 1)) end++;
    const from = said.slice(a0.n, end + 1);
    const [first, last] = [from[0], from[from.length - 1]];
    // The very same words as one caption had: that caption, untouched.
    if (first.cue === last.cue && tokens(first.cue.text).join(' ') === tokens(piece).join(' ')) return first.cue;
    const apart = from.find((w) => w.cue.voice || w.cue.awaits);
    if (apart) throw new Error(`Caption ${numberOf(apart.cue)} ("${apart.cue.text}") ${apart.cue.awaits ? 'is still being timed after a retake: try again in a moment' : 'was moved away from its words by hand: leave it as a caption of its own'}.`);
    const mixed = from.find((w) => Boolean(w.cue.off) !== Boolean(first.cue.off));
    if (mixed) throw new Error(`"${piece}" joins a caption that is turned off with one that shows (captions ${numberOf(first.cue)} and ${numberOf(mixed.cue)}). Cut it where that changes.`);
    // Words with a look of their own keep it, wherever they come to stand.
    let k = 0;
    const looks = tokens(piece).flatMap((word, i) => {
      const w = own[k] && said[own[k].n];
      k += bare(word).length;
      const look = w?.cue.words?.[String(w.index)];
      return look ? [[String(i), look] as const] : [];
    });
    // A piece that ends inside a word said as one ("-सी" on its own) takes its share of it.
    const within = (w: (typeof said)[number], share: number) => w.start + (w.end - w.start) * share;
    const pinned = (first.cue.pinned && first.index === 0) || (last.cue.pinned && last.ends);
    return wrapped(
      {
        start: ms(within(first, a0.k)),
        end: ms(end > b0.n ? last.end : within(last, b0.end)),
        text: piece,
        ...ownOf(first.cue),
        ...(looks.length && { words: Object.fromEntries(looks) }),
        ...(last.cue.endHeld && last.ends && { endHeld: true }),
        ...(pinned && { pinned: true }),
        ...(from.some((w) => w.estimated) && { estimated: true }),
      },
      piece,
      limits
    );
  });
  const old = new Set(cues);
  for (let i = 0; i < made.length - 1; i++) {
    const gap = made[i + 1].start - made[i].end;
    if (!old.has(made[i]) && gap < CLOSE) made[i] = { ...made[i], end: ms(Math.max(made[i].start + 0.001, made[i + 1].start - 0.001)) };
  }
  return [...cues.slice(0, a), ...made, ...cues.slice(b + 1)];
};
/** Lines as given when `text` has line breaks of its own; else set again to the limits. */
const wrapped = (cue: EditedSubtitle, text: string, limits: SubtitleLimits) => (text.includes('\n') ? { ...cue, text } : wrapSubtitle(cue, limits));

/** Captions `index`..`to` (the next one when left out) as one. */
export const joinCaptions = (cues: EditedSubtitle[], words: WordTime[], limits: SubtitleLimits, index: unknown, to?: unknown) => {
  const [a, b] = range(cues, index ?? NaN, to ?? Number(index) + 1);
  if (a === b) throw new Error('Give index and to: the first and last caption to join.');
  return recutCaptions(cues, [cues.slice(a, b + 1).flatMap((c) => tokens(c.text)).join(' ')], words, limits, a + 1, b + 1);
};

/** Caption `index` as two, the first with `count` of its words. */
export const splitCaptionAfter = (cues: EditedSubtitle[], words: WordTime[], limits: SubtitleLimits, index: unknown, count: unknown) => {
  const [a] = range(cues, index ?? NaN, index ?? NaN);
  const list = tokens(cues[a].text);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n >= list.length) throw new Error(`Caption ${a + 1} has ${list.length} word${list.length === 1 ? '' : 's'}: give words, how many of them stay in the first part.`);
  return recutCaptions(cues, [list.slice(0, n).join(' '), list.slice(n).join(' ')], words, limits, a + 1, a + 1);
};

export interface Stretch {
  from: number;
  to: number;
}
/** How much of a caption may hang out of its stretch before it is named. */
const HANGS = 0.05;

/**
 * Which captions `ask` means: by number (indexes), or every one that is
 * mostly inside one of the stretches (spans). `over`: the ones of them that
 * run past the end or start of their stretch, by how much.
 */
export const captionsMeant = (cues: EditedSubtitle[], ask: { indexes?: unknown; spans?: unknown }): { which: number[]; over: { index: number; seconds: number }[] } => {
  if (Array.isArray(ask.indexes) && ask.indexes.length) {
    const which = [...new Set(ask.indexes.map(Number))].sort((x, y) => x - y);
    const wrong = which.find((n) => !Number.isInteger(n) || !cues[n - 1]);
    if (wrong !== undefined) throw new Error(`No caption ${wrong}; there are ${cues.length}.`);
    return { which: which.map((n) => n - 1), over: [] };
  }
  if (!Array.isArray(ask.spans) || !ask.spans.length) throw new Error('Give indexes (caption numbers) or spans [{from, to}] in seconds of the timeline.');
  const spans = (ask.spans as Stretch[]).map(({ from, to }) => ({ from: Number(from), to: Number(to) }));
  if (spans.some((s) => !(s.to > s.from))) throw new Error('Each of spans needs from and to, to after from.');
  const which: number[] = [];
  const over: { index: number; seconds: number }[] = [];
  cues.forEach((cue, i) => {
    const inside = spans.reduce((sum, s) => sum + Math.max(0, Math.min(cue.end, s.to) - Math.max(cue.start, s.from)), 0);
    const length = cue.end - cue.start;
    if (inside < length / 2 || inside <= 0) return;
    which.push(i);
    if (length - inside > HANGS) over.push({ index: i + 1, seconds: Math.round((length - inside) * 100) / 100 });
  });
  return { which, over };
};

/** A caption may lose this much to end or begin with its shot, and keeps at least that long: short is better than over a face. */
const GIVES = 0.5;
const KEEPS = 0.35;
/**
 * Captions ended (or begun) at the shot change they hang over: a hair before
 * it, so they never flash on the next picture, and none of them runs on over
 * the silence into it. One that would become too short to read stays as it was.
 */
export const trimmedToSpans = (cues: EditedSubtitle[], which: number[], spans: unknown): EditedSubtitle[] => {
  const list = (Array.isArray(spans) ? (spans as Stretch[]) : []).map(({ from, to }) => ({ from: Number(from), to: Number(to) }));
  const set = new Set(which);
  const share = (c: EditedSubtitle, s: Stretch) => Math.min(c.end, s.to) - Math.max(c.start, s.from);
  return cues.map((cue, i) => {
    if (!set.has(i) || !list.length) return cue;
    const home = list.reduce((best, s) => (share(cue, s) > share(cue, best) ? s : best), list[0]);
    let { start, end } = cue;
    if (end > home.to - 0.02 && end - home.to <= GIVES) end = ms(home.to - 0.04);
    if (start < home.from && home.from - start <= GIVES) start = ms(home.from);
    const cut = (start !== cue.start || end !== cue.end) && end - start >= KEEPS;
    const next = cut ? { ...cue, start, end, pinned: true } : cue;
    // The next one is in another shot: this one does not wait on the screen for it.
    const leaves = next.end <= home.to && (!cues[i + 1] || cues[i + 1].start > home.to - 0.02);
    return leaves && !next.endHeld ? { ...next, endHeld: true } : next;
  });
};

/** `which` captions with `look` over the style for all, beside what they have of their own; null takes their own look off. */
export const withOwnLook = (cues: EditedSubtitle[], which: number[], look: unknown): EditedSubtitle[] => {
  const patch = look === null ? null : normalizeLookPatch(look);
  if (patch === undefined) throw new Error('look needs one of: place (bottom, middle, top), margin (% from that edge, 0-40), offsetX, size, font, weight, bold, color, outline, outlineColor, shadow, background, shade; or null to take a look off.');
  const set = new Set(which);
  return cues.map((cue, i) => {
    if (!set.has(i)) return cue;
    const { look: had, ...rest } = cue;
    return patch ? { ...rest, look: { ...had, ...patch } as CaptionLookPatch } : rest;
  });
};

/** What to look at again in a list of captions: lines over the limits, captions too short to read, and single words. */
export const captionFaults = (cues: EditedSubtitle[], limits: SubtitleLimits) => {
  const long: number[] = [];
  const quick: number[] = [];
  cues.forEach((cue, i) => {
    const s = subtitleStats(cue, limits);
    if (s.longLine || s.overLines) long.push(i + 1);
    if (cue.end - cue.start < 0.35) quick.push(i + 1);
  });
  return { ...(long.length && { overTheSize: long }), ...(quick.length && { underAThirdOfASecond: quick }) };
};

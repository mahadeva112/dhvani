import type { EditedSubtitle } from '../types.ts';
import { cutGrip } from './cutMove.ts';
import { wrapBalanced } from './subtitleCues.ts';
import { measuredWordsFor, mergeSubtitles, type SubtitleLimits, type WordTime } from './subtitleEdits.ts';

/*
 * Captions trimmed, moved and cut on their track as DaVinci Resolve does it
 * (user, 2027-01-02): an edge goes by frames and stays where it is put, a cut
 * between two goes as one, a caption moved leaves its place empty and covers
 * what it is put over, and the Blade cuts where its line is. Times are in
 * order in every list; each change gives a new list, or the same one when
 * nothing moved.
 */

/** The shortest a caption can be trimmed or cut to (s), as the clips over V1. */
export const MIN_CAPTION = 0.1;
/** Two captions closer than this (s) meet at a cut: under half a frame. */
const MEET = 0.02;
/** Times this close (s) are one. */
const SAME = 0.0005;
/** An edge with nothing beside it: this many px of it are its grip, never more than a third of the caption. */
const EDGE_PX = 10;
/** A caption narrower than this (px) is only moved. */
const THIN_PX = 9;

const ms = (t: number) => Math.round(t * 1000) / 1000;
const within = (t: number, lo: number, hi: number) => Math.min(Math.max(t, lo), Math.max(lo, hi));

export type CaptionGrip = 'move' | 'start' | 'end' | 'rollStart' | 'rollEnd';

/** True when the caption at `n` ends where the next one starts. */
export const captionsMeet = (cues: { start: number; end: number }[], n: number) => Boolean(cues[n] && cues[n + 1] && Math.abs(cues[n + 1].start - cues[n].end) < MEET);

/** What a press `x` px into a caption `width` px wide takes hold of; `before` and `after`: another caption meets it there. */
export const captionGripAt = (x: number, width: number, meets: { before: boolean; after: boolean }): CaptionGrip => {
  if (width < THIN_PX) return 'move';
  const left = x <= width / 2;
  const from = Math.max(0, left ? x : width - x);
  if (left ? meets.before : meets.after) {
    const grip = cutGrip(from, width);
    return grip === 'cut' ? (left ? 'rollStart' : 'rollEnd') : grip === 'trim' ? (left ? 'start' : 'end') : 'move';
  }
  return from <= Math.min(EDGE_PX, width / 3) ? (left ? 'start' : 'end') : 'move';
};

/** `cue` at other times, put there by hand: no longer set by its words (fitCaptionsToVoice). An end put somewhere stays there, with Hold on too. */
const put = (cue: EditedSubtitle, at: { start?: number; end?: number }): EditedSubtitle => ({
  ...cue,
  start: at.start === undefined ? cue.start : ms(at.start),
  end: at.end === undefined ? cue.end : ms(at.end),
  placed: true,
  ...(at.end !== undefined && { endHeld: true }),
});

export interface CaptionTrim {
  cues: EditedSubtitle[];
  /** Where the edge, or the cut, is now. */
  at: number;
}

/** The cut between the caption at `n` and the next moved to `to`: one grows as the other shrinks. Null when they do not meet. */
export const rollCaptions = (cues: EditedSubtitle[], n: number, to: number): CaptionTrim | null => {
  if (!captionsMeet(cues, n)) return null;
  const left = cues[n];
  const right = cues[n + 1];
  const was = right.start;
  const at = ms(within(to, Math.min(was, left.start + MIN_CAPTION), Math.max(was, right.end - MIN_CAPTION)));
  if (Math.abs(at - was) < SAME) return { cues, at: was };
  return { cues: cues.map((cue, k) => (k === n ? put(cue, { end: at }) : k === n + 1 ? put(cue, { start: at }) : cue)), at };
};

/**
 * One edge of the caption at `n` moved to `to`: that caption alone. It stops
 * at the next one over; one that meets it there gives way instead, so the cut
 * goes along. `total`: where the timeline ends.
 */
export const trimCaption = (cues: EditedSubtitle[], n: number, edge: 'start' | 'end', to: number, total = Infinity): CaptionTrim => {
  const cue = cues[n];
  if (!cue) return { cues, at: to };
  const was = cue[edge];
  if (edge === 'end' ? to > was && captionsMeet(cues, n) : to < was && captionsMeet(cues, n - 1)) return rollCaptions(cues, edge === 'end' ? n : n - 1, to)!;
  const at = ms(
    edge === 'end'
      ? within(to, Math.min(was, cue.start + MIN_CAPTION), Math.max(was, cues[n + 1]?.start ?? total))
      : within(to, Math.min(was, cues[n - 1]?.end ?? 0), Math.max(was, cue.end - MIN_CAPTION))
  );
  if (Math.abs(at - was) < SAME) return { cues, at: was };
  return { cues: cues.map((c, k) => (k === n ? put(c, { [edge]: at }) : c)), at };
};

export interface CaptionMove {
  cues: EditedSubtitle[];
  /** Where the captions moved are in the list now, in the order they were given. */
  moved: number[];
  /** How many others they cover whole: those are gone. */
  covered: number;
}

/**
 * The captions `which` moved by `by` seconds. What they leave stays empty;
 * what they are put over is trimmed back, cut in two around them, or gone
 * when they cover it whole, as Resolve overwrites. `copy`: they stay, and
 * copies are put there. `placed`: their dub does not go along, so they no longer go by their words.
 */
export const moveCaptions = (cues: EditedSubtitle[], which: number[], by: number, { copy = false, placed = false, words = [] }: { copy?: boolean; placed?: boolean; words?: WordTime[] } = {}): CaptionMove => {
  const ids = new Set(which.filter((n) => cues[n]));
  const d = Math.max(by, -Math.min(...[...ids].map((n) => cues[n].start)));
  if (ids.size === 0 || Math.abs(d) < SAME) return { cues, moved: which, covered: 0 };
  const movers = [...ids].map((n) => {
    const cue: EditedSubtitle = { ...cues[n], start: ms(cues[n].start + d), end: ms(cues[n].end + d), ...((copy || (placed && !cues[n].voice)) && { placed: true }) };
    // A copy is not the one that is off its voice, or that waits for its line's words.
    if (copy) {
      delete cue.voice;
      delete cue.awaits;
    }
    return cue;
  });
  let covered = 0;
  const over = (cue: EditedSubtitle, m: EditedSubtitle): EditedSubtitle[] => {
    if (cue.end <= m.start + SAME || cue.start >= m.end - SAME) return [cue];
    const before = m.start - cue.start;
    const after = cue.end - m.end;
    if (before >= MIN_CAPTION && after >= MIN_CAPTION) {
      const halves = splitCaptionAt(cue, (m.start + m.end) / 2, null, words);
      if (halves) return [put(halves[0], { end: m.start }), put(halves[1], { start: m.end })];
    }
    if (before >= MIN_CAPTION && before >= after) return [put(cue, { end: m.start })];
    if (after >= MIN_CAPTION) return [put(cue, { start: m.end })];
    covered++;
    return [];
  };
  let rest = cues.filter((_, n) => copy || !ids.has(n));
  for (const m of movers) rest = rest.flatMap((cue) => over(cue, m));
  const next = [...rest, ...movers].sort((a, b) => a.start - b.start);
  return { cues: next, moved: movers.map((m) => next.indexOf(m)), covered };
};

const tokens = (text: string) => text.split(/\s+/).filter(Boolean);

/**
 * The caption cut at `at`, exactly there: each word goes to the side it is
 * said on, and both halves keep the caption's own look. One word cannot be
 * shared out, so both say it, as both halves of a cut caption do in Resolve.
 * `limits` null: the lines are left as they are. Null too close to an edge.
 */
export const splitCaptionAt = (cue: EditedSubtitle, at: number, limits: Pick<SubtitleLimits, 'maxChars' | 'maxLines' | 'fill'> | null, words: WordTime[]): [EditedSubtitle, EditedSubtitle] | null => {
  const t = ms(at);
  if (t < cue.start + MIN_CAPTION - SAME || t > cue.end - MIN_CAPTION + SAME) return null;
  const found = [...cue.text.matchAll(/\S+/g)];
  const said = found.map((m) => m[0]);
  const measured = measuredWordsFor(cue, words);
  let left = measured ? measured.filter((w) => (w.start + w.end) / 2 < t).length : Math.round((said.length * (t - cue.start)) / (cue.end - cue.start));
  left = Math.min(said.length - 1, Math.max(1, left));
  const { auto: _auto, words: looks, awaits: _awaits, twin: _twin, endHeld, voice, ...own } = cue;
  const half = (from: number, to: number, times: { start: number; end: number }): EditedSubtitle => {
    const text = limits ? said.slice(from, to).join(' ') : cue.text.slice(found[from]?.index ?? 0, to > 0 ? found[to - 1].index + found[to - 1][0].length : 0);
    // A word's own look goes with it: words are counted from each half's first.
    const mine = Object.entries(looks ?? {}).filter(([k]) => Number(k) >= from && Number(k) < to).map(([k, look]) => [String(Number(k) - from), look] as const);
    return { ...own, ...times, text: limits ? wrapBalanced(text, limits.maxChars, limits.maxLines, { fill: limits.fill !== false }) : text, placed: true, ...(mine.length > 0 && { words: Object.fromEntries(mine) }) };
  };
  const one = said.length < 2;
  const first = half(0, one ? said.length : left, { start: cue.start, end: t });
  const second = half(one ? 0 : left, said.length, { start: t, end: cue.end });
  if (one) first.twin = second.twin = true;
  if (endHeld) second.endHeld = true;
  if (voice) {
    first.voice = voice;
    second.voice = { ...voice, at: ms(voice.at + t - cue.start) };
  }
  return [first, second];
};

/** The captions `a` and `b`, one after the other, as one: its words in the lines they fit, and every look kept. */
export const joinCaptions = (a: EditedSubtitle, b: EditedSubtitle, limits: SubtitleLimits): EditedSubtitle => {
  const { auto: _auto, words: looks, awaits: _awaits, endHeld: _held, off: _off, twin: _twin, ...own } = a;
  const merged = mergeSubtitles(a, b, limits);
  // One word cut in two is on both sides: joined, it is that word again.
  const same = Boolean(a.twin && b.twin && a.text === b.text && Math.abs(b.start - a.end) < MEET);
  const count = tokens(a.text).length;
  const all = { ...looks, ...(!same && Object.fromEntries(Object.entries(b.words ?? {}).map(([k, look]) => [String(Number(k) + count), look]))) };
  return { ...own, ...merged, ...(same && { text: a.text, twin: true }), ...(a.off && b.off && { off: true }), ...((a.placed || b.placed) && { placed: true }), ...(b.endHeld && { endHeld: true }), ...(Object.keys(all).length > 0 && { words: all }) };
};

/**
 * Where the caption picked (`was`, at place `at`) is in a list changed from elsewhere: Undo, a cut of every track, the
 * dub moved. Itself where it was; else the one with its words nearest it; else what is there now. -1: gone.
 */
export const pickedAgain = (list: EditedSubtitle[], was: EditedSubtitle, at: number): number => {
  const same = list.findIndex((c) => c.text === was.text && Math.abs(c.start - was.start) < SAME);
  if (same >= 0) return same;
  const here = list[at];
  if (here && (here.text === was.text || (Math.abs(here.start - was.start) < SAME && Math.abs(here.end - was.end) < SAME))) return at;
  let best = -1;
  list.forEach((c, n) => {
    if (c.text === was.text && (best < 0 || Math.abs(c.start - was.start) < Math.abs(list[best].start - was.start))) best = n;
  });
  return best >= 0 ? best : list.findIndex((c) => c.start <= was.start + SAME && was.start < c.end - SAME);
};

/**
 * The caption at `n`, trimmed or cut by hand, put back on its words: its own among the dub's `words` when the captions
 * say all of them, one for one. It never goes over the captions beside it. Null when it is there, or that is not known.
 */
export const onItsWords = (cues: EditedSubtitle[], n: number, words: WordTime[]): EditedSubtitle | null => {
  const cue = cues[n];
  if (!cue?.placed || cue.voice) return null;
  const counts = cues.map((c) => tokens(c.text).length);
  const measured = measuredWordsFor(cue, words);
  const from = counts.slice(0, n).reduce((a, b) => a + b, 0);
  const counted = counts.reduce((a, b) => a + b, 0) === words.length ? words.slice(from, from + counts[n]) : [];
  // By count only while it is still over them: one put past another is not in the order the words are said.
  const over = counted.length > 0 && counted[0].start < cue.end && counted[counted.length - 1].end > cue.start;
  const own = over ? counted : measured;
  if (!own?.length) return null;
  const start = ms(Math.max(own[0].start, cues[n - 1]?.end ?? 0));
  const end = ms(Math.min(own[own.length - 1].end, cues[n + 1]?.start ?? Infinity));
  if (end - start < MIN_CAPTION || (Math.abs(start - cue.start) < SAME && Math.abs(end - cue.end) < SAME)) return null;
  const { placed: _placed, endHeld: _held, ...free } = cue;
  return { ...free, start, end };
};

import type { TextItem } from './textOverlay.ts';
import { textFrom } from './textOverlay.ts';
import { splitCaptionAt } from './captionEdit.ts';
import { vlen, wrapBalanced } from './subtitleCues.ts';

/*
 * Texts trimmed, moved and joined on their tracks as the captions are
 * (services/captionEdit.ts; user, 2027-01-02). Texts of T1 and T2 may show at
 * the same time on one track, so there an edge has nothing to stop at and a
 * text moved covers nothing. The second subtitles (ST2) are one at a time, as
 * the captions. Each change gives a new list, or the same one when nothing moved.
 */

/** The shortest a text can be trimmed or cut to (s). */
export const MIN_TEXT = 0.2;
/** Two texts closer than this (s) meet at a cut: under half a frame. */
const MEET = 0.02;
const SAME = 0.0005;

const ms = (t: number) => Math.round(t * 1000) / 1000;
const within = (t: number, lo: number, hi: number) => Math.min(Math.max(t, lo), Math.max(lo, hi));
const tokens = (text: string) => text.split(/\s+/).filter(Boolean);

/** Which track a text is on. */
export const textRow = (t: TextItem): string =>
  t.screen ? 'screen' : t.sub2 ? 'sub2' : t.copy ? `copy:${t.copy.lane}#${t.copy.part ?? ''}` : t.kinetic ? `kinetic:${t.kinetic.row}` : t.behind ? 'behind' : 'front';

/** Whether a text can be cut in two: no animation, keyframe or word change is timed from its start. */
export const textCuts = (item: TextItem): boolean => !(item.preset || item.build || item.keys || item.swaps?.length || item.comp || item.lottie || item.copy || item.kinetic);

/** Letters a line of the second subtitles runs to (services/secondSubtitles.ts). */
const SECOND_CHARS = 42;

/** What two halves of a cut have alike: all but their own times and ways in and out. */
const likeness = ({ id: _id, start: _start, end: _end, animIn: _in, animOut: _out, follow: _follow, ...rest }: TextItem) => JSON.stringify(rest);
/** `b` is the other half of `a`: the same text, stuck to the same thing where `a` left it. */
const isOtherHalf = (a: TextItem, b: TextItem) => {
  if (Math.abs(b.start - a.end) >= MEET || textRow(a) !== textRow(b) || likeness(a) !== likeness(b)) return false;
  if (!a.follow || !b.follow) return !a.follow && !b.follow;
  return JSON.stringify({ ...a.follow, from: 0 }) === JSON.stringify({ ...b.follow, from: 0 }) && Math.abs(b.follow.from - (a.follow.from - (b.start - a.start))) < MEET;
};

/**
 * The text that meets `item` at a cut on its `side`, on the same track. Where
 * several start or end there, only the other half of a cut is taken.
 */
export const textMeeting = (texts: TextItem[], item: TextItem, side: 'start' | 'end'): TextItem | null => {
  const row = textRow(item);
  const at = item[side];
  const mates = texts.filter((t) => t.id !== item.id && textRow(t) === row);
  const there = mates.filter((t) => Math.abs((side === 'end' ? t.start : t.end) - at) < MEET);
  const beside = mates.some((t) => Math.abs(t[side] - at) < MEET);
  return there.length === 1 && !beside ? there[0] : there.find((t) => t.text === item.text) ?? null;
};

export interface TextTrim {
  texts: TextItem[];
  /** Where the edge, or the cut, is now. */
  at: number;
}

const change = (texts: TextItem[], by: Map<string, TextItem>) => texts.map((t) => by.get(t.id) ?? t);

/** The cut between two texts that meet, moved to `to`: one grows as the other shrinks. */
export const rollTexts = (texts: TextItem[], left: TextItem, right: TextItem, to: number): TextTrim => {
  const was = right.start;
  const at = ms(within(to, Math.min(was, left.start + MIN_TEXT), Math.max(was, right.end - MIN_TEXT)));
  return Math.abs(at - was) < SAME ? { texts, at: was } : { texts: change(texts, new Map([[left.id, { ...left, end: at }], [right.id, textFrom(right, at)]])), at };
};

/** One edge of a text moved to `to`: that text alone. At a cut its other half gives way, so the cut goes along, as does a second subtitle; those stop at each other. */
export const trimText = (texts: TextItem[], id: string, edge: 'start' | 'end', to: number): TextTrim => {
  const item = texts.find((t) => t.id === id);
  if (!item) return { texts, at: to };
  const was = item[edge];
  const out = edge === 'end' ? to > was : to < was;
  const beside = out ? textMeeting(texts, item, edge) : null;
  const meets = beside && (item.sub2 || (edge === 'end' ? isOtherHalf(item, beside) : isOtherHalf(beside, item))) ? beside : null;
  if (meets) return edge === 'end' ? rollTexts(texts, item, meets, to) : rollTexts(texts, meets, item, to);
  const row = item.sub2 ? texts.filter((t) => t.sub2 && t.id !== id) : [];
  const at = ms(
    edge === 'end'
      ? within(to, Math.min(was, item.start + MIN_TEXT), Math.max(was, Math.min(Infinity, ...row.filter((t) => t.start >= item.start).map((t) => t.start))))
      : within(to, Math.min(was, Math.max(0, ...row.filter((t) => t.end <= item.end).map((t) => t.end))), Math.max(was, item.end - MIN_TEXT))
  );
  if (Math.abs(at - was) < SAME) return { texts, at: was };
  return { texts: change(texts, new Map([[id, edge === 'end' ? { ...item, end: at } : textFrom(item, at)]])), at };
};

export interface TextMove {
  texts: TextItem[];
  /** How many second subtitles it covers whole: those are gone. */
  covered: number;
}

/** `texts` with `put` in it: a second subtitle trims those it is put over, cuts one in two around it, or takes the place of one it covers. */
export const putText = (texts: TextItem[], put: TextItem, newId: () => string = () => crypto.randomUUID()): TextMove => {
  let covered = 0;
  const over = (t: TextItem): TextItem[] => {
    if (!put.sub2 || !t.sub2 || t.end <= put.start + SAME || t.start >= put.end - SAME) return [t];
    const before = put.start - t.start;
    const after = t.end - put.end;
    // One whose animation runs from its start would start it again after the cut: it keeps its longer side.
    if (before >= MIN_TEXT && after >= MIN_TEXT && textCuts(t)) {
      const halves = halvesOfSecond(t, (put.start + put.end) / 2, newId());
      if (halves) return [{ ...halves[0], end: put.start }, textFrom(halves[1], put.end)];
    }
    if (before >= MIN_TEXT && before >= after) return [{ ...t, end: put.start }];
    if (after >= MIN_TEXT) return [textFrom(t, put.end)];
    covered++;
    return [];
  };
  return { texts: [...texts.filter((t) => t.id !== put.id).flatMap(over), put].sort((a, b) => a.start - b.start), covered };
};
/** Several put in, one after another: copies, and what is pasted. */
export const putTexts = (texts: TextItem[], list: TextItem[]): TextItem[] => list.reduce((all, t) => putText(all, t).texts, texts);

/** The text `id` moved by `by` seconds, or a copy of it named `copy` put there (putText). `behind`: on T2 (or T1) from now on. */
export const moveText = (texts: TextItem[], id: string, by: number, { copy, behind, newId }: { copy?: string; behind?: boolean; newId?: () => string } = {}): TextMove => {
  const item = texts.find((t) => t.id === id);
  if (!item) return { texts, covered: 0 };
  const d = Math.max(by, -item.start);
  const lane = behind !== undefined && behind !== item.behind;
  if (Math.abs(d) < SAME && !lane) return { texts, covered: 0 };
  return putText(texts, { ...textFrom(item, ms(item.start + d)), end: ms(item.end + d), ...(lane && { behind }), ...(copy && { id: copy }) }, newId);
};

/** How far the second subtitles `ids` can go together before one of them meets another: seconds back (0 or less) and on. */
export const secondRoom = (texts: TextItem[], ids: ReadonlySet<string>): { lo: number; hi: number } => {
  let [lo, hi] = [-Infinity, Infinity];
  const rest = texts.filter((t) => t.sub2 && !ids.has(t.id));
  for (const t of texts) {
    if (!t.sub2 || !ids.has(t.id)) continue;
    for (const o of rest) {
      if (o.start >= t.start) hi = Math.min(hi, Math.max(0, o.start - t.end));
      else lo = Math.max(lo, Math.min(0, o.end - t.start));
    }
  }
  return { lo, hi };
};

/** A second subtitle cut at `at`: its words go to the side they are on by time, as a caption's do. Null too near an end. */
export const halvesOfSecond = (item: TextItem, at: number, id: string): [TextItem, TextItem] | null => {
  const t = ms(at);
  if (t < item.start + MIN_TEXT - SAME || t > item.end - MIN_TEXT + SAME) return null;
  const halves = splitCaptionAt({ start: item.start, end: item.end, text: item.text, ...(item.words && { words: item.words as never }) }, t, null, []);
  if (!halves) return null;
  const of = (half: (typeof halves)[0]) => ({ text: half.text, words: half.words as TextItem['words'], twin: half.twin });
  return [
    { ...item, ...of(halves[0]), end: t, animOut: 'none' },
    { ...textFrom(item, t), ...of(halves[1]), id, animIn: 'none' },
  ];
};

/**
 * A text and the one after it on its track as one. Second subtitles join with
 * all their words; on the other tracks only the two halves of a cut do. Null
 * when there is none to join.
 */
export const joinTexts = (texts: TextItem[], id: string): TextItem[] | null => {
  const a = texts.find((t) => t.id === id);
  if (!a) return null;
  if (!a.sub2) {
    const b = texts.find((t) => t.id !== id && isOtherHalf(a, t));
    return b ? texts.filter((t) => t.id !== b.id).map((t) => (t.id === id ? { ...a, end: b.end, animOut: b.animOut } : t)) : null;
  }
  const b = texts.filter((t) => t.sub2 && t.id !== id && t.start >= a.start).sort((x, y) => x.start - y.start)[0];
  if (!b) return null;
  // One word cut in two is on both sides: joined, it is that word again.
  const same = Boolean(a.twin && b.twin && a.text === b.text && Math.abs(b.start - a.end) < MEET);
  const count = tokens(a.text).length;
  const looks = { ...a.words, ...(!same && Object.fromEntries(Object.entries(b.words ?? {}).map(([k, look]) => [String(Number(k) + count), look]))) };
  const plain = `${a.text} ${b.text}`.replace(/\s+/g, ' ');
  const lines = Math.max(a.text.split('\n').length, b.text.split('\n').length);
  // As long as one line holds, one line; else in two or more of about the same length.
  const words = lines === 1 && vlen(plain) <= SECOND_CHARS ? plain : wrapBalanced(plain, SECOND_CHARS, Math.max(2, lines));
  const joined: TextItem = { ...a, end: Math.max(a.end, b.end), animOut: b.animOut, text: same ? a.text : words, words: Object.keys(looks).length > 0 ? looks : undefined, twin: same || undefined };
  return texts.filter((t) => t.id !== b.id).map((t) => (t.id === id ? joined : t));
};

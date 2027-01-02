import type { TextItem } from './textOverlay.ts';
import { textFrom } from './textOverlay.ts';
import { splitCaptionAt } from './captionEdit.ts';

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

/** What two halves of a cut have alike: all but their own times and ways in and out. */
const likeness = ({ id: _id, start: _start, end: _end, animIn: _in, animOut: _out, follow: _follow, ...rest }: TextItem) => JSON.stringify(rest);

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

/** One edge of a text moved to `to`: that text alone. One that meets it there gives way, so the cut goes along; the second subtitles stop at each other. */
export const trimText = (texts: TextItem[], id: string, edge: 'start' | 'end', to: number): TextTrim => {
  const item = texts.find((t) => t.id === id);
  if (!item) return { texts, at: to };
  const was = item[edge];
  const out = edge === 'end' ? to > was : to < was;
  const meets = out ? textMeeting(texts, item, edge) : null;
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

/**
 * The text `id` moved by `by` seconds, or a copy of it named `copy` put there.
 * `behind`: on T2 (or T1) from now on. A second subtitle put over others trims
 * them back, cuts one in two around it, or takes the place of one it covers.
 */
export const moveText = (texts: TextItem[], id: string, by: number, { copy, behind, newId = () => crypto.randomUUID() }: { copy?: string; behind?: boolean; newId?: () => string } = {}): TextMove => {
  const item = texts.find((t) => t.id === id);
  if (!item) return { texts, covered: 0 };
  const d = Math.max(by, -item.start);
  const lane = behind !== undefined && behind !== item.behind;
  if (Math.abs(d) < SAME && !lane) return { texts, covered: 0 };
  const moved: TextItem = { ...textFrom(item, ms(item.start + d)), end: ms(item.end + d), ...(lane && { behind }), ...(copy && { id: copy }) };
  let covered = 0;
  const over = (t: TextItem): TextItem[] => {
    if (!moved.sub2 || !t.sub2 || t.end <= moved.start + SAME || t.start >= moved.end - SAME) return [t];
    const before = moved.start - t.start;
    const after = t.end - moved.end;
    if (before >= MIN_TEXT && after >= MIN_TEXT) {
      const halves = halvesOfSecond(t, (moved.start + moved.end) / 2, newId());
      if (halves) return [{ ...halves[0], end: moved.start }, textFrom(halves[1], moved.end)];
    }
    if (before >= MIN_TEXT && before >= after) return [{ ...t, end: moved.start }];
    if (after >= MIN_TEXT) return [textFrom(t, moved.end)];
    covered++;
    return [];
  };
  const next = texts.flatMap((t) => (t.id === id ? (copy ? over(t) : [moved]) : over(t)));
  return { texts: (copy ? [...next, moved] : next).sort((a, b) => a.start - b.start), covered };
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
    const b = texts.find((t) => t.id !== id && textRow(t) === textRow(a) && Math.abs(t.start - a.end) < MEET && likeness(t) === likeness(a));
    return b ? texts.filter((t) => t.id !== b.id).map((t) => (t.id === id ? { ...a, end: b.end, animOut: b.animOut } : t)) : null;
  }
  const b = texts.filter((t) => t.sub2 && t.id !== id && t.start >= a.start).sort((x, y) => x.start - y.start)[0];
  if (!b) return null;
  // One word cut in two is on both sides: joined, it is that word again.
  const same = Boolean(a.twin && b.twin && a.text === b.text && Math.abs(b.start - a.end) < MEET);
  const count = tokens(a.text).length;
  const looks = { ...a.words, ...(!same && Object.fromEntries(Object.entries(b.words ?? {}).map(([k, look]) => [String(Number(k) + count), look]))) };
  const joined: TextItem = { ...a, end: Math.max(a.end, b.end), animOut: b.animOut, text: same ? a.text : `${a.text} ${b.text}`, words: Object.keys(looks).length > 0 ? looks : undefined, twin: same || undefined };
  return texts.filter((t) => t.id !== b.id).map((t) => (t.id === id ? joined : t));
};

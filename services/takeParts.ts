import type { SyncEditPart } from './syncEditModel.ts';
import { partTime } from './syncEditModel.ts';
import { fitTakeToParts, PART_GAP_SECONDS, wordsOf, type SpokenWord, type SyncTake, type TakeSplice } from './syncTakes.ts';

/**
 * A line cut in parts, retaken one part at a time: which words each part
 * says, and a take of only some words put in the dub with every other part
 * left as it is: the same samples, place, speed, fades and level.
 */

/* ---------- The parts of a line, as the retake window shows them ---------- */

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/** One of a line's own parts: its letter as the timeline has it, and what it plays of the take (seconds). */
export interface LinePart {
  id: string;
  letter: string;
  from: number;
  to: number;
}

/** A line's own parts (copies left out) in the order they are said; none for a line in one part. */
export const linePartsOf = (parts: SyncEditPart[]): LinePart[] => {
  const named = [...parts]
    .sort((a, b) => a.start - b.start)
    .map((part, k) => ({ part, letter: LETTERS[k] ?? `.${k + 1}` }))
    .filter(({ part }) => !part.copy);
  if (named.length < 2) return [];
  return named.map(({ part, letter }) => ({ id: part.id, letter, from: part.from, to: part.to })).sort((a, b) => a.from - b.from);
};

const spokenToken = (token: string) => /[\p{L}\p{N}]/u.test(token);

/** Each token of a line's text (wordsOf) with its time in the take; a lone mark goes with the word before it. Null when the times are not of these words. */
export const tokenTimes = (text: string, words: SpokenWord[] | null | undefined): { index: number; text: string; start: number; end: number }[] | null => {
  const tokens = wordsOf(text);
  if (!words?.length || tokens.filter(spokenToken).length !== words.length) return null;
  let n = 0;
  return tokens.flatMap((token, index) => (spokenToken(token) ? [{ index, text: token, start: words[n].start, end: words[n++].end }] : []));
};

/** The words (indexes into wordsOf, inclusive) a part says: those whose middle it plays, with the lone marks after them. Null when it says none. */
export const wordsOfPart = (part: Pick<LinePart, 'from' | 'to'>, times: { index: number; start: number; end: number }[], count: number): { from: number; to: number } | null => {
  const said = times.filter((w) => (w.start + w.end) / 2 >= part.from && (w.start + w.end) / 2 <= part.to);
  if (said.length === 0) return null;
  const next = times.find((w) => w.index > said[said.length - 1].index);
  return { from: said[0].index, to: (next?.index ?? count) - 1 };
};

/* ---------- What changed between two takes ---------- */

/** The stretch of one take (`from` to `to`) another reads anew (`newFrom` to `newTo`), seconds; all the rest is the same samples. */
export type TakeChange = Omit<TakeSplice, 'on'>;

/** Where a time outside the stretch is in the other take. */
const across = (c: TakeChange, t: number) => (t <= c.from ? t - c.from + c.newFrom : t - c.to + c.newTo);
const flip = (c: TakeChange): TakeChange => ({ from: c.newFrom, to: c.newTo, newFrom: c.from, newTo: c.to });
/** One change after another, as one. */
const then = (a: TakeChange, b: TakeChange): TakeChange => {
  const lo = Math.min(a.newFrom, b.from);
  const hi = Math.max(a.newTo, b.to);
  return {
    from: lo >= a.newFrom ? a.from : across(flip(a), lo),
    to: hi <= a.newTo ? a.to : across(flip(a), hi),
    newFrom: lo >= b.from ? b.newFrom : across(b, lo),
    newTo: hi <= b.to ? b.newTo : across(b, hi),
  };
};

/** A take and the takes it was made from, each with what changed since it (null for the take itself). */
const madeFrom = (takes: SyncTake[], take: SyncTake) => {
  const out: { hash: string; change: TakeChange | null }[] = [{ hash: take.hash, change: null }];
  const seen = new Set([take.id]);
  let at: SyncTake | undefined = take;
  let since: TakeChange | null = null;
  while (at?.splice) {
    const { on, ...step }: TakeSplice = at.splice;
    since = since ? then(step, since) : step;
    out.push({ hash: on, change: since });
    at = takes.find((t) => t.hash === on && !seen.has(t.id));
    if (at) seen.add(at.id);
  }
  return out;
};

/** What `next` reads anew of `old`, when one was made from the other, or both from the same take; null when they are readings of their own. */
export const changeBetween = (takes: SyncTake[], old: SyncTake, next: SyncTake): TakeChange | null => {
  const before = madeFrom(takes, old);
  for (const mine of madeFrom(takes, next)) {
    const shared = before.find((b) => b.hash === mine.hash);
    if (!shared) continue;
    if (shared.change && mine.change) return then(flip(shared.change), mine.change);
    return mine.change ?? (shared.change ? flip(shared.change) : null);
  }
  return null;
};

/* ---------- The take in the dub, the other parts left alone ---------- */

const middle = (w: SpokenWord) => (w.start + w.end) / 2;

/** The old take's words as many as the new one's: where other words are said in the stretch that changed, the old ones shared between them, in order. Null when the rest isn't the same words. */
export const pairedWords = (change: TakeChange, oldWords: SpokenWord[], newWords: SpokenWord[]): { words: SpokenWord[]; first: number; last: number } | null => {
  const before = oldWords.filter((w) => middle(w) < change.from).length;
  const after = oldWords.filter((w) => middle(w) > change.to).length;
  if (before !== newWords.filter((w) => middle(w) < change.newFrom).length || after !== newWords.filter((w) => middle(w) > change.newTo).length) return null;
  const was = oldWords.slice(before, oldWords.length - after);
  const now = newWords.length - before - after;
  if (was.length === 0 || now <= 0) return null;
  const shared = Array.from({ length: now }, (_, j): SpokenWord => {
    if (now === was.length) return was[j];
    if (now < was.length) return { start: was[Math.floor((j * was.length) / now)].start, end: was[Math.floor(((j + 1) * was.length) / now) - 1].end };
    // More words than before: each old one's time is shared by those said in its place.
    const i = Math.floor((j * was.length) / now);
    const mates = Array.from({ length: now }, (_, k) => k).filter((k) => Math.floor((k * was.length) / now) === i);
    const each = (was[i].end - was[i].start) / mates.length;
    return { start: was[i].start + each * (j - mates[0]), end: was[i].start + each * (j - mates[0] + 1) };
  });
  return { words: [...oldWords.slice(0, before), ...shared, ...oldWords.slice(oldWords.length - after)], first: before, last: before + now - 1 };
};

/** Two parts cut from one another: the second goes on where the first stops. */
const joined = (a: SyncEditPart | undefined, b: SyncEditPart | undefined) => Boolean(a && b && Math.abs(a.to - b.from) < 2e-3);

/**
 * A take of only some of a line's words, put where the old take's parts are.
 * The parts that say none of them keep their samples, place, speed, fades and
 * level. A part that says some is cut at the same words, its first word where
 * it was, at the speed it was voiced; one now too long starts a little earlier,
 * into the room before it, and where that isn't enough what is after it goes
 * later. Parts closer together than PART_GAP_SECONDS, or over each other, stay
 * as close as the user put them.
 *
 * The takes' words may be unknown (null) when only one part changed. Null
 * when the new words can't be told apart by part, for the caller's own way.
 */
export const putInParts = ({
  key,
  change,
  oldParts,
  oldWords,
  newWords,
  takeSeconds,
  prevEnd = null,
  nextStart = null,
  cuts,
}: {
  key: string;
  change: TakeChange;
  /** The old take's own parts (no copies). */
  oldParts: SyncEditPart[];
  oldWords: SpokenWord[] | null;
  newWords: SpokenWord[] | null;
  takeSeconds: number;
  prevEnd?: number | null;
  nextStart?: number | null;
  /** SyncTake.gaps of the new take. */
  cuts?: number[];
}): { parts: SyncEditPart[]; retaken: string[] } | null => {
  if (!(takeSeconds > 0) || oldParts.length === 0) return null;
  const sorted = [...oldParts].sort((a, b) => a.start - b.start);
  const inOrder = [...oldParts].sort((a, b) => a.from - b.from);
  const paired = oldWords?.length && newWords?.length ? pairedWords(change, oldWords, newWords) : null;
  if (oldWords?.length && newWords?.length && !paired) return null;
  const says = (part: SyncEditPart) => (paired ? paired.words.flatMap((w, i) => (middle(w) >= part.from && middle(w) <= part.to ? [i] : [])) : []);
  const changes = (part: SyncEditPart) => {
    if (paired) return says(part).some((i) => i >= paired.first && i <= paired.last);
    const shared = Math.min(part.to, change.to) - Math.max(part.from, change.from);
    return shared > 0.5 * Math.min(part.to - part.from, change.to - change.from);
  };
  const retaken = new Set(sorted.filter(changes).map((part) => part.id));
  if (retaken.size === 0 || (!paired && retaken.size > 1)) return null;
  if (paired) {
    // Every word voiced anew is heard, or this isn't the way to put it in.
    const heard = new Set(sorted.filter((part) => retaken.has(part.id)).flatMap(says));
    for (let i = paired.first; i <= paired.last; i++) if (!heard.has(i)) return null;
  }

  /** A part the take left alone: the same samples at the same place, but none of the stretch voiced anew. */
  const kept = (part: SyncEditPart): SyncEditPart | null => {
    const early = (part.from + part.to) / 2 <= (change.from + change.to) / 2;
    const at = inOrder.indexOf(part);
    const mine = says(part);
    let { from, to } = part;
    if (early) {
      const next = inOrder[at + 1];
      const last = mine.length > 0 ? paired!.words[mine[mine.length - 1]] : null;
      // Cut through a word: its end was in the part retaken, so it comes back to this one.
      if (last && last.end > to && joined(part, next) && retaken.has(next.id)) to = Math.max(last.end, change.from);
      to = Math.min(to, change.from);
    } else {
      const before = inOrder[at - 1];
      const first = mine.length > 0 ? paired!.words[mine[0]] : null;
      if (first && first.start < from && joined(before, part) && retaken.has(before.id)) from = Math.min(first.start, change.to);
      from = Math.max(from, change.to);
    }
    if (!(to > from)) return null;
    const shift = early ? change.newFrom - change.from : change.newTo - change.to;
    const start = partTime(part, from);
    const newFrom = Math.max(0, from + shift);
    const newTo = Math.min(takeSeconds, to + shift);
    if (!(newTo > newFrom)) return null;
    return {
      ...part,
      start: start + (newFrom - from - shift) / part.rate,
      from: newFrom,
      to: newTo,
      ...(part.vol?.length && { vol: part.vol.map((k) => ({ ...k, t: k.t + shift })) }),
    };
  };

  /** The part retaken: cut at its words, or, when they aren't timed, at the stretch voiced anew. */
  const anew = (part: SyncEditPart): SyncEditPart | null => {
    if (paired) {
      const [fit] = fitTakeToParts({ key, oldParts: [part], oldWords: paired.words, newWords: newWords!, takeSeconds, cuts, only: true })?.parts ?? [];
      return fit ? { ...fit, id: part.id } : null;
    }
    const from = part.from <= change.from ? change.newFrom - (change.from - part.from) : change.newFrom;
    const to = part.to >= change.to ? change.newTo + (part.to - change.to) : change.newTo;
    const a = Math.max(0, from);
    const b = Math.min(takeSeconds, to);
    if (!(b > a)) return null;
    const half = (b - a) / 2;
    const { vol: _drawnOnTheOldTake, ...rest } = part;
    return { ...rest, start: part.start + (a - from), from: a, to: b, rate: 1, fadeIn: Math.min(part.fadeIn, half), fadeOut: Math.min(part.fadeOut, half) };
  };

  const planned = sorted.flatMap((old) => {
    const part = retaken.has(old.id) ? anew(old) : kept(old);
    return part ? [{ old, part }] : [];
  });
  if (!planned.some(({ old }) => retaken.has(old.id))) return null;

  const oldEnd = (part: SyncEditPart) => partTime(part, part.to);
  /** The least room before part `k`: what it had, up to the usual gap. */
  const gapBefore = (k: number) =>
    Math.min(PART_GAP_SECONDS, k === 0 ? (prevEnd === null ? Infinity : planned[0].old.start - prevEnd) : k < planned.length ? planned[k].old.start - oldEnd(planned[k - 1].old) : nextStart === null ? Infinity : nextStart - oldEnd(planned[k - 1].old));
  planned.forEach(({ part, old }, k) => {
    const next = planned[k + 1]?.part;
    const limit = (next?.start ?? nextStart ?? Infinity) - gapBefore(k + 1);
    const runs = partTime(part, part.to) - limit;
    if (runs > 1e-6 && retaken.has(old.id)) {
      const wall = k > 0 ? partTime(planned[k - 1].part, planned[k - 1].part.to) + gapBefore(k) : prevEnd === null ? 0 : prevEnd + gapBefore(0);
      part.start -= Math.min(runs, Math.max(0, part.start - Math.max(0, wall)));
    }
    if (next) next.start = Math.max(next.start, partTime(part, part.to) + gapBefore(k + 1));
  });
  return { parts: planned.map(({ part }) => part), retaken: [...retaken] };
};

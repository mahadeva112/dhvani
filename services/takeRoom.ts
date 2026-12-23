import { autoMark, isAutoEdit, partEnd, partsOf, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';
import { closeUpParts, pauseRoom, shiftParts } from './autoDirector.ts';
import { PART_GAP_SECONDS, QUICK_RATE } from './linePlaces.ts';

/**
 * Room for a take just put in the dub, when it is longer than the old one
 * and would be heard over the line after it (or run past the video's end).
 * What an editor does by hand, the least noticeable first, and only as much
 * of each as is needed:
 *
 * 1. the pauses between the line's own parts are closed up, never below the
 *    pause a sentence end keeps;
 * 2. the line moves earlier, into the silence after the line before it;
 * 3. the lines before it that play late move back towards the original's own
 *    time, never earlier than it, and the line follows them;
 * 4. it plays a little faster, pitch kept, within Auto-fix's stretch limit
 *    (`maxStretch` 0: never);
 * 5. the lines after it move later, each only as far as the one before it
 *    needs, so the delay is used up by the first silences it meets.
 *
 * No word is cut or changed. Lines the user placed or locked by hand stay
 * put, and nothing goes past the video's end, for as long as that is enough.
 * When it isn't, they move later too (keeping their lock and their shape):
 * two lines are heard at once only where two speakers talk at once in the
 * original, and only for as long as they do there. How far the dub then ends
 * past the video's end is returned (`pastEnd`), to be told.
 */
export interface TakeRoom {
  /** The edits with the room made; null when nothing had to change. */
  edits: SyncEdits | null;
  closed: number;
  /** Seconds the line moved earlier. */
  earlier: number;
  /** How much faster it plays (1: as voiced). */
  rate: number;
  /** Indexes of the lines before it that moved earlier, back towards the original's time. */
  pulled: number[];
  /** Indexes (report.units) of the lines after it that moved later, and how far the first of them did. */
  pushed: number[];
  later: number;
  /** Lines placed by hand among those: moved because nothing else was left to give. */
  pushedByHand: number;
  /** Seconds the line moved later, off the end of the line before it. */
  delayed: number;
  /** Seconds the dub ends past `endLimit` because of this take; 0 when it doesn't. */
  pastEnd: number;
}

const EPS = 1e-3;

export const roomForTake = ({
  bank,
  report,
  edits,
  key,
  maxStretch,
  endLimit = Infinity,
}: {
  bank: SyncBank;
  report: SyncReport;
  edits: SyncEdits | null | undefined;
  key: string;
  maxStretch: number;
  /** The latest a line may end, seconds. */
  endLimit?: number;
}): TakeRoom => {
  const none: TakeRoom = { edits: null, closed: 0, earlier: 0, rate: 1, pulled: [], pushed: [], later: 0, pushedByHand: 0, delayed: 0, pastEnd: 0 };
  const { units } = report;
  const sampleRate = bank.sampleRate;
  const all = units.flatMap((unit, n) => {
    const line = bank.lines.find((l) => l.key === unit.key);
    const parts = line ? partsOf(edits, line, sampleRate) : [];
    const heard = parts.filter((part) => !part.copy && !part.muted);
    if (heard.length === 0) {
      // The original's own voice in the line's place (Use original) is heard there instead.
      const [clipKey, clip] = Object.entries(edits ?? {}).find(([, edit]) => edit.standsFor?.line === unit.key) ?? [];
      const plays = clip?.parts.filter((part) => !part.muted) ?? [];
      if (!clipKey || !clip || plays.length === 0) return [];
      return [{ n, unit, key: clipKey, parts: clip.parts, start: Math.min(...plays.map((p) => p.start)), end: Math.max(...plays.map(partEnd)), held: true }];
    }
    const edit = edits?.[unit.key];
    return [{ n, unit, key: unit.key, parts, start: Math.min(...heard.map((p) => p.start)), end: Math.max(...heard.map(partEnd)), held: Boolean(edit && !isAutoEdit(edit)) }];
  });
  const at = all.findIndex((line) => line.key === key);
  if (at === -1) return none;
  const line = all[at];
  const prev = all[at - 1];
  const next = all[at + 1];
  /** The least pause between two lines. Two speakers who talk over each other in the original may go on doing so. */
  const gapBetween = (a: (typeof all)[number], b: (typeof all)[number], want: number) =>
    (a.unit.speaker || '') !== (b.unit.speaker || '') && b.unit.srcStart < a.unit.srcEnd ? Math.min(want, b.unit.srcStart - a.unit.srcEnd) : want;
  const pause = report.join?.flagJoin ?? 0.15;
  const mustEnd = next ? next.start - gapBetween(line, next, PART_GAP_SECONDS) : endLimit;

  // The line's own copies stay where the user put them.
  const copies = line.parts.filter((part) => part.copy);
  let own: SyncEditPart[] = line.parts.filter((part) => !part.copy);
  const endOf = (parts: SyncEditPart[]) => Math.max(...parts.filter((p) => !p.muted).map(partEnd));
  const startOf = (parts: SyncEditPart[]) => Math.min(...parts.filter((p) => !p.muted).map((p) => p.start));

  // Never over the line before it either.
  const mustStart = prev ? prev.end + gapBetween(prev, line, PART_GAP_SECONDS) : 0;
  const delayed = prev && line.start < prev.end + Math.min(0, gapBetween(prev, line, 0)) - EPS ? mustStart - line.start : 0;
  if (delayed > 0) own = shiftParts(own, line.start, delayed, 1);
  const tight = endOf(own) > mustEnd + EPS;
  if (!tight && delayed === 0) return none;
  /** Where the line should end: with a pause before the next one. */
  const latest = !tight ? Infinity : next ? next.start - gapBetween(line, next, pause) : endLimit;

  const spare = pauseRoom(own, [], report.join);
  const closed = Math.min(spare.reduce((a, b) => a + b, 0), endOf(own) - latest);
  if (closed > EPS) own = closeUpParts(own, spare, closed);

  const earliest = Math.max(0, prev ? prev.end + gapBetween(prev, line, pause) : 0);
  let earlier = Math.max(0, Math.min(endOf(own) - latest, startOf(own) - earliest));
  if (earlier > EPS) own = shiftParts(own, startOf(own), -earlier, 1);

  // Lines before it, late against the original: each gives up what it can, the furthest one first in the silence it finds.
  const back = new Map<number, number>();
  const short = endOf(own) - latest;
  if (prev && short > EPS) {
    /** What line `i` could move earlier, the ones before it moving too. */
    const roomBefore = (i: number): number => {
      if (all[i].held) return 0;
      const late = Math.max(0, all[i].start - all[i].unit.srcStart);
      const silence = i === 0 ? all[i].start : Math.max(0, all[i].start - all[i - 1].end - gapBetween(all[i - 1], all[i], pause));
      return late <= silence || i === 0 ? Math.min(late, silence) : Math.min(late, silence + roomBefore(i - 1));
    };
    // A line that sat closer than the pause to the one before keeps that: only what moves it counts.
    let by = Math.min(short, roomBefore(at - 1), startOf(own));
    if (by > EPS) {
      own = shiftParts(own, startOf(own), -by, 1);
      earlier += by;
    }
    for (let i = at - 1; i >= 0 && by > EPS; i--) {
      back.set(i, by);
      if (i > 0) by -= Math.max(0, all[i].start - all[i - 1].end - gapBetween(all[i - 1], all[i], pause));
    }
  }

  let rate = 1;
  if (endOf(own) > latest + EPS) {
    const from = startOf(own);
    const most = Math.max(1, Math.min(1 + maxStretch, QUICK_RATE / Math.max(1, line.unit.stretched ?? 1)));
    const needs = latest > from ? (endOf(own) - from) / (latest - from) : Infinity;
    // In whole hundredths, as Audio edit shows a speed.
    rate = Math.min(Math.floor(most * 100 + 1e-6), Math.ceil(needs * 100 - 1e-6)) / 100;
    if (rate > 1) own = shiftParts(own, from, 0, rate);
    else rate = 1;
  }

  const out: SyncEdits = { ...(edits ?? {}) };
  /** A line in its new place. One not the user's own stays free for Auto-fix and the next Sync. */
  const put = (lineKey: string, parts: SyncEditPart[], held: boolean) => {
    const { auto: _auto, ...was } = edits?.[lineKey] ?? { locked: false };
    out[lineKey] = { ...was, parts, ...(!held && { auto: autoMark(parts) }) };
  };
  if (delayed > 0 || closed > EPS || earlier > EPS || rate > 1) put(key, [...own, ...copies], line.held);

  for (const [i, by] of back) put(all[i].key, all[i].parts.map((part) => (part.copy ? part : { ...part, start: part.start - by })), false);

  // The lines after it, later: as far as the silences ahead take, up to the first line held by hand or the end.
  const pushed: number[] = [];
  let pushedByHand = 0;
  let later = 0;
  const end = endOf(own);
  let dubEnd = next ? all[all.length - 1].end : end;
  if (next && end > mustEnd + EPS) {
    const gapAfter = (i: number) => Math.min(all[i + 1].start - all[i].end, gapBetween(all[i], all[i + 1], pause));
    let room = 0;
    for (let i = at + 1; i < all.length; i++) {
      if (all[i].held) break;
      if (i === all.length - 1) room += Math.max(0, endLimit - all[i].end);
      else room += Math.max(0, all[i + 1].start - all[i].end - gapAfter(i));
    }
    // Not enough for the pause, or for the line at all: then only as much as keeps the two apart, whoever placed what follows.
    let by = Math.max(Math.min(end - latest, room), end - mustEnd);
    later = by;
    for (let i = at + 1; i < all.length && by > EPS; i++) {
      put(all[i].key, all[i].parts.map((part) => (part.copy ? part : { ...part, start: part.start + by })), all[i].held);
      pushed.push(all[i].n);
      if (all[i].held) pushedByHand++;
      if (i === all.length - 1) dubEnd = all[i].end + by;
      else by -= Math.max(0, all[i + 1].start - all[i].end - gapAfter(i));
    }
  }
  const was = next ? all[all.length - 1].end : -Infinity;
  const pastEnd = dubEnd > endLimit + EPS && dubEnd > was + EPS ? dubEnd - endLimit : 0;
  const changed = out[key] !== edits?.[key] || pushed.length > 0;
  return {
    edits: changed ? out : null,
    closed: closed > EPS ? closed : 0,
    earlier: earlier > EPS ? earlier : 0,
    rate,
    pulled: [...back.keys()].map((i) => all[i].n).sort((a, b) => a - b),
    pushed,
    later,
    pushedByHand,
    delayed,
    pastEnd,
  };
};

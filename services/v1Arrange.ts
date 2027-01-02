import type { AwayCaption, BatchJob, EditedSubtitle } from '../types';
import type { SyncReport, SyncUnitReport } from './syncService';
import { autoMark, DUB_LOCK, isAudioClip, isClip, isOriginalClip, measureEdits, partEnd, partsOf, spokenSpan, type SyncBank, type SyncBankLine, type SyncEditPart, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import { subtitleEditKey } from './subtitleEdits.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';
import { freeVideoTrack, insertFrom, insertSpeed, insertTrack, keyValue, videoInsertEnd, type ClipKeys, type KeyParam, type VideoInsert, type VideoTrim } from './videoEdit.ts';
import { centreAt, type FrameKey, type VideoFrame } from './videoFrame.ts';
import { cleanV1Fx, later, type V1Fx } from './v1Fx.ts';
import { cleanFades, moveFades } from './v1Fades.ts';
import type { TimelineFields } from './timelines.ts';
import { mapEndSlide } from './endSlide.ts';
import { cutByMap, mapRuns, mostlyIn, movedTime, piecesOf, placesOf, regionAt, runEnd, runsEnd, runsOf, savedRuns, sourceAt, type EdgeResult, type Grown, type Region, type TimeMap, type V1Run, type V1Runs } from './v1Runs.ts';

/*
 * What goes along when V1's pieces are moved, taken off or closed up
 * (services/v1Runs.ts): one change of the project, from the map of where each
 * stretch of the old timeline went.
 *
 * Always, as it is V1 itself: its cuts, effects, keyframes and the Frame's
 * window, the original's sound, and the background kept under the dub. With
 * Link on, what belongs to the piece: its dub lines and captions, the clips,
 * texts and looks over it, its markers. A dub line goes with the sentence it
 * dubs, even where it runs a little past the cut. Music and sounds the user
 * added stay where they are, and so does anything on a locked track.
 *
 * Sync's own report and bank are moved too, not only the edits, so a line in
 * sync with the picture still reads as in sync, Auto-fix keeps it with its
 * original, and a retake lands there.
 */

/** Less of a sentence than this on the other side of a cut goes with the rest of it; more, and the sentence is cut there. */
export const SPLIT_SPEECH = 0.6;
const FRAME = 1 / 60;
/** An end for a trim that cuts nothing off: every reader stops at the timeline's own. */
const OPEN_END = 360000;
const ms = (v: number) => Math.round(v * 1000) / 1000;
let made = 0;
const newId = (stem: string) => `${stem}~${Date.now().toString(36)}${(++made).toString(36)}`;

/**
 * A dub line as it was before V1 was trimmed or a piece deleted under it, on
 * the video's own clock (as if V1 were whole), kept on its line of the report.
 * The stretch back on the timeline puts it back.
 */
export interface AwayLine {
  /** Its sentence. */
  start: number;
  end: number;
  /** Where Sync had put the line. */
  bank: number;
  edit: SyncLineEdit | null;
  own: SyncEditPart[];
  /** What was left of it then: anything else now is the user's own, and stays. */
  mark: string;
  /** Link was off: the voice was never taken off. */
  stays?: boolean;
  /** An edge dragged over it took it, not a piece deleted: back with most of its sentence, it is whole again. */
  trimmed?: boolean;
  /** How much of its sentence V1 played until then, when a piece deleted had taken a part before: back with that much it is as it was, `before` its record until then. */
  had?: number;
  before?: AwayLine;
  /** The clip of the original that stood in for it. */
  clip?: { key: string; edit: SyncLineEdit };
}

/** A line's parts told from others, wherever its piece was moved since. */
const partsMark = (parts: SyncEditPart[], origin: number) => parts.map((p) => [p.start - origin, p.from, p.to, p.rate, p.gainDb].map((v) => v.toFixed(2)).join(',') + (p.muted ? 'm' : '')).join(';');
const moveParts = (parts: SyncEditPart[], by: number) => (by === 0 ? parts : parts.map((p) => ({ ...p, start: ms(p.start + by) })));
const moveEdit = (edit: SyncLineEdit, by: number): SyncLineEdit => {
  if (by === 0) return edit;
  const parts = moveParts(edit.parts, by);
  return { ...edit, parts, ...(edit.trim && { trim: { start: edit.trim.start + by, end: edit.trim.end + by } }), ...markAuto(edit, parts) };
};
const moveTakes = (takes: Dub['takes'], key: string, by: number, rate: number): Dub['takes'] =>
  takes?.[key] && by !== 0
    ? { ...takes, [key]: { ...takes[key], takes: takes[key].takes.map((t) => (t.chunks ? { ...t, chunks: t.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + Math.round(by * rate)) })) } : t)) } }
    : takes;

type Dub = { bank: SyncBank; base: SyncReport; edits: SyncEdits | null | undefined; takes: BatchJob['syncTakes'] };
/** Where stretches of the dub as it was went, for the captions over them. */
type Went = (Region & { line?: string })[];

const markAuto = (before: SyncLineEdit, parts: SyncEditPart[]): Pick<SyncLineEdit, 'auto'> => (before.auto && before.auto === autoMark(before.parts) ? { auto: autoMark(parts) } : {});

/** A part cut wherever the map takes its stretches different ways, each moved; stretches taken off are left out. */
export const cutPart = (part: SyncEditPart, map: TimeMap): SyncEditPart[] => {
  const pieces = cutByMap(map, part.start, partEnd(part));
  return pieces.map((p, n) => ({
    ...part,
    ...(n > 0 && { id: newId(part.id) }),
    start: ms(p.start + p.by),
    from: part.from + (p.start - part.start) * part.rate,
    to: part.from + (p.end - part.start) * part.rate,
    fadeIn: n === 0 && p.start <= part.start + 1e-6 ? part.fadeIn : 0,
    fadeOut: n === pieces.length - 1 && p.end >= partEnd(part) - 1e-6 ? part.fadeOut : 0,
  }));
};

/** The regions a stretch of speech is really in: one, unless a good part of it is on each side of a cut. */
const speechIn = (map: TimeMap, start: number, end: number): Region[] => {
  const inside = map.filter((r) => Math.min(end, r.end) - Math.max(start, r.start) >= SPLIT_SPEECH);
  const ways = new Set(inside.map((r) => r.by));
  return ways.size > 1 ? inside : [mostlyIn(map, start, end)];
};

const shiftLine = (line: SyncBankLine, by: number, rate: number): SyncBankLine => {
  if (by === 0) return line;
  const d = Math.round(by * rate);
  return { ...line, startSample: Math.max(0, line.startSample + d), ...(line.chunks && { chunks: line.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + d) })) }) };
};

/**
 * Where V1 says what is left of a sentence, `start`–`end` of the video's file:
 * its stretch that plays `by` later, and what of it follows on there, in order
 * (a word cut out of its middle leaves one sentence). Null when that stretch
 * is not on V1.
 */
const saidOn = (runs: V1Runs, start: number, end: number, by: number): { start: number; end: number; by: number } | null => {
  const places = placesOf(runs, start, end);
  const later = (n: number) => places[n].start - start - places[n].from;
  let first = -1;
  places.forEach((p, n) => {
    if (Math.abs(later(n) - by) < 0.002 && (first < 0 || p.length > places[first].length)) first = n;
  });
  if (first < 0) return null;
  let last = first;
  /** One after the other as they were said, with no more between them than was taken off there. */
  const follows = (n: number) => {
    const taken = places[n + 1].from - places[n].from - places[n].length;
    return taken > -1e-3 && places[n + 1].start - places[n].start - places[n].length <= taken + 1e-3;
  };
  while (first > 0 && follows(first - 1)) first--;
  while (last < places.length - 1 && follows(last)) last++;
  return { start: places[first].start, end: ms(places[last].start + places[last].length), by: ms(later(first)) };
};

/**
 * The report's lines in the timeline's order, each measured again where it is
 * now. Those taken off with their original come last; one whose dub is still
 * said without it (Link off) stays behind the line it was behind.
 */
const inOrder = (base: SyncReport, bank: SyncBank, edits: SyncEdits, runs: V1Runs): SyncReport => {
  const end = runsEnd(runs);
  /** By the first moment of it V1 still says: a head trimmed off would lie over the line before, and the two change numbers. */
  const from = new Map(
    base.units.map((u) => {
      const moved = u.moved ?? 0;
      return [u.key, Math.max(u.srcStart, (u.cutAway ? null : saidOn(runs, u.srcStart - moved, u.srcEnd - moved, moved))?.start ?? u.srcStart)];
    })
  );
  const now = base.units.map((u) => (u.cutAway ? { ...u, srcStart: end, srcEnd: end } : u));
  const units = now.filter((u) => !u.cutAway).sort((a, b) => from.get(a.key)! - from.get(b.key)!);
  const lines = new Map(bank.lines.map((line) => [line.key, line]));
  const gone: SyncUnitReport[] = [];
  let behind: string | null = null;
  for (const unit of now) {
    const line = unit.cutAway ? lines.get(unit.key) : undefined;
    if (line && spokenSpan(line, partsOf(edits, line, bank.sampleRate))) units.splice(units.findIndex((u) => u.key === behind) + 1, 0, unit);
    else if (unit.cutAway) {
      gone.push(unit);
      continue;
    }
    behind = unit.key;
  }
  // With nothing of its own on V1 it is where the next line starts, so the one before it has as much room as it really has.
  for (let n = units.length - 2; n >= 0; n--) if (units[n].cutAway) units[n] = { ...units[n], srcStart: units[n + 1].srcStart, srcEnd: units[n + 1].srcStart };
  units.push(...gone);
  return measureEdits({ ...base, units }, bank, null, units.map((u) => u.key));
};

/** The dub after a map, `runs` being V1 after it, and `trimmedFrom` V1 before an edge of it was dragged. `link` off: it stays, and only where its original is changes. */
const mapDub = ({ bank, base, edits, takes }: Dub, map: TimeMap, link: boolean, runs: V1Runs, trimmedFrom: V1Runs | null = null): Dub & { went: Went } => {
  const whole = trimmedFrom !== null;
  /** With an edge trimmed a line goes or stays whole, by where most of its sentence is; a piece cut or moved away can take a part of it. */
  const speech = (a: number, b: number) => (whole ? [mostlyIn(map, a, b)] : speechIn(map, a, b));
  const rate = bank.sampleRate;
  const went: Went = [];
  const byKey = new Map(bank.lines.map((line) => [line.key, line]));
  const lines = new Map(byKey);
  const next: SyncEdits = { ...edits };
  const nextTakes = { ...takes };
  /** Where a line's own speech goes: with the sentence it dubs, or by its own place when it was moved far from it. */
  const regionsFor = (unit: SyncUnitReport | undefined, start: number, finish: number) => {
    const near = unit && !unit.cutAway && start < unit.srcEnd + 1 && finish > unit.srcStart - 1;
    return near ? speech(unit.srcStart, unit.srcEnd) : speech(start, finish);
  };
  const units = base.units.map((unit) => {
    const line = byKey.get(unit.key);
    const was = unit.moved ?? 0;
    let aside: Omit<AwayLine, 'start' | 'end' | 'mark'> | null = line ? { bank: line.startSample / rate - was, edit: null, own: [], stays: true } : null;
    let left: SyncEditPart[] | null = null;
    /** Cut with its sentence before: what is left of it may be with more than one piece, so each part goes by its own place. */
    const cut = Boolean(unit.away && !unit.away.stays && !unit.cutAway);
    if (link && line) {
      const parts = partsOf(edits, line, rate);
      const own = parts.filter((p) => !p.copy);
      const copies = parts.filter((p) => p.copy).flatMap((p) => {
        const { by } = mostlyIn(map, p.start, partEnd(p));
        return by === null ? [] : [by === 0 ? p : { ...p, start: ms(p.start + by) }];
      });
      const edit = edits?.[unit.key];
      if (own.length > 0) {
        const start = Math.min(...own.map((p) => p.start));
        const finish = Math.max(...own.map(partEnd));
        const together = cut ? null : regionsFor(unit, start, finish);
        const ways = own.map((p) => together ?? speech(p.start, partEnd(p)));
        const by = ways[0][0].by;
        const parted = ways.some((regions) => regions.length > 1 || regions[0].by !== by);
        own.forEach((p, n) => {
          if (!p.muted) went.push(...(ways[n].length > 1 ? map.map((r) => ({ start: Math.max(p.start, r.start), end: Math.min(partEnd(p), r.end), by: r.by, line: unit.key })).filter((r) => r.end > r.start) : [{ start: p.start, end: partEnd(p), by: ways[n][0].by, line: unit.key }]));
        });
        if (parted || by === null) {
          const kept = own.flatMap((p, n) => (ways[n].length > 1 ? cutPart(p, map) : ways[n][0].by === null ? [] : moveParts([p], ways[n][0].by!)));
          left = kept;
          aside = { bank: line.startSample / rate - was, edit: edit ? moveEdit({ ...edit, parts: own }, -was) : null, own: moveParts(own, -was) };
          next[unit.key] = { ...(edit ?? { locked: false }), parts: [...kept, ...copies], trim: undefined };
        } else if (start + by < -1e-3) {
          // Its head would be before the timeline's start: what can be heard from there is kept, the rest waits.
          left = own.flatMap((p) => cutPart(p, [{ start: 0, end: -by, by: null }, { start: -by, end: Infinity, by }]));
          aside = { bank: line.startSample / rate - was, edit: edit ? moveEdit({ ...edit, parts: own }, -was) : null, own: moveParts(own, -was) };
          next[unit.key] = { ...(edit ?? { locked: false }), parts: [...left, ...copies], trim: undefined };
        } else if (by !== 0) {
          lines.set(unit.key, shiftLine(line, by, rate));
          if (nextTakes[unit.key])
            nextTakes[unit.key] = {
              ...nextTakes[unit.key],
              takes: nextTakes[unit.key].takes.map((t) => (t.chunks ? { ...t, chunks: t.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + Math.round(by * rate)) })) } : t)),
            };
          if (edit) {
            const moved = [...own.map((p) => ({ ...p, start: ms(p.start + by) })), ...copies];
            next[unit.key] = { ...edit, parts: moved, ...(edit.trim && { trim: { start: edit.trim.start + by, end: edit.trim.end + by } }), ...markAuto(edit, moved) };
          }
        } else if (edit && copies.some((c, n) => c !== parts.filter((p) => p.copy)[n])) next[unit.key] = { ...edit, parts: [...own, ...copies] };
      } else if (edit && copies.length !== parts.length) next[unit.key] = { ...edit, parts: copies };
    }
    if (unit.cutAway) return unit;
    const own = line ? partsOf(edits, line, rate).filter((p) => !p.copy) : [];
    const regions = speech(unit.srcStart, unit.srcEnd);
    /** Where most of what stays of its sentence goes. */
    const stays = cutByMap(map, unit.srcStart, unit.srcEnd).reduce<Region | null>((most, r) => (most && most.end - most.start >= r.end - r.start ? most : r), null);
    let by = regions.length > 1 ? stays!.by : regions[0].by;
    // Its sentence, all of it, on the video's own clock.
    const all = { start: unit.away?.start ?? ms(unit.srcStart - was), end: unit.away?.end ?? ms(unit.srcEnd - was) };
    // The line is there as long as a part of it is said, and gone with its last word: never one without the other.
    let elsewhere = false;
    if (left && line) {
      if (by === null && spokenSpan(line, left)) {
        // What of it was apart from the rest (a gap opened in it, a piece moved) is all there is now.
        const other = placesOf(runs, all.start, all.end).reduce<{ start: number; from: number; length: number } | null>((most, p) => (most && most.length >= p.length ? most : p), null);
        by = other && ms(other.start - all.start - other.from - was);
        elsewhere = other !== null;
      } else if (!spokenSpan(line, left) && spokenSpan(line, own)) by = null;
    }
    /** Link off, and the map took a part of its sentence out, or had before. */
    const parted = !link && (unit.away !== undefined || cutByMap(map, unit.srcStart, unit.srcEnd).reduce((sum, r) => (r.by === stays?.by ? sum + r.end - r.start : sum), 0) < unit.srcEnd - unit.srcStart - FRAME);
    /** Cut with it, the sentence is what of it is still said. With an edge trimmed it stays as it was: settleLines cuts there, where it has to. */
    const said = (!whole || elsewhere) && by !== null && (left || cut || parted) ? saidOn(runs, all.start, all.end, was + by) : null;
    const now = said ?? { start: ms(unit.srcStart + (by ?? 0)), end: ms(unit.srcEnd + (by ?? 0)), by: ms(was + (by ?? 0)) };
    // Cut short before and not touched since: what it was before that is what comes back.
    const kept = unit.away && !unit.away.stays && unit.away.mark === partsMark(own, unit.srcStart) ? unit.away : null;
    const away =
      (by === null || left) && aside
        ? { ...(kept ?? { ...aside, ...all, ...(whole && { trimmed: true }), ...(trimmedFrom && unit.away && { had: onV1(trimmedFrom, all.start, all.end), before: { ...unit.away, before: undefined } }) }), mark: partsMark(left ?? [], by === null ? 0 : now.start) }
        : said && kept && link
          ? { ...kept, mark: partsMark(moveParts(own, by!), now.start) }
          : said && parted && aside && !unit.away
            ? { ...aside, ...all, mark: '' }
            : unit.away;
    if (by === null) return { ...unit, cutAway: true, ...(away && { away }) };
    return by === 0 && away === unit.away && now.start === unit.srcStart && now.end === unit.srcEnd ? unit : { ...unit, srcStart: now.start, srcEnd: now.end, ...((now.by !== 0 || unit.moved !== undefined) && { moved: now.by }), ...(away && { away }) };
  });
  // Clips of the original on the dub: one standing in for a line goes with that line's sentence.
  const clips = new Map<string, AwayLine['clip']>();
  if (link)
    for (const [key, edit] of Object.entries(next)) {
      if (!isOriginalClip(key)) continue;
      const unit = edit.standsFor && base.units.find((u) => u.key === edit.standsFor!.line);
      const parts = edit.parts.flatMap((p) => {
        const regions = regionsFor(unit || undefined, p.start, partEnd(p));
        if (regions.length > 1) return cutPart(p, map);
        const { by } = regions[0];
        return by === null ? [] : by === 0 ? [p] : [{ ...p, start: ms(p.start + by) }];
      });
      if (parts.length === 0) {
        delete next[key];
        if (unit) clips.set(unit.key, { key, edit: moveEdit(edit, -(unit.moved ?? 0)) });
      }
      else if (parts.some((p, n) => p !== edit.parts[n]) || parts.length !== edit.parts.length) next[key] = { ...edit, parts };
    }
  const newBank = { ...bank, lines: bank.lines.map((line) => lines.get(line.key)!) };
  return { bank: newBank, base: inOrder({ ...base, units: clips.size ? units.map((u) => (u.away && clips.has(u.key) ? { ...u, away: { ...u.away, clip: clips.get(u.key) } } : u)) : units }, newBank, next, runs), edits: Object.keys(next).length > 0 ? next : null, takes: takes ? nextTakes : takes, went };
};

/** How much of `start`–`end` of the video's file V1 plays. */
const onV1 = (runs: V1Runs, start: number, end: number) => placesOf(runs, start, end).reduce((sum, p) => sum + p.length, 0);

/** The video's own clock cut as the runs are, each stretch with where it went. */
const mapOfRuns = (runs: V1Runs): TimeMap => {
  const map: TimeMap = [];
  let at = 0;
  for (const run of [...runs].sort((a, b) => a.from - b.from)) {
    if (run.from > at + 1e-6) map.push({ start: at, end: run.from, by: null });
    if (run.to > Math.max(at, run.from)) map.push({ start: Math.max(at, run.from), end: run.to, by: ms(run.at - run.from) });
    at = Math.max(at, run.to);
  }
  map.push({ start: at, end: Infinity, by: null });
  return map;
};

/** The run that plays most of `start`–`end` of the video's file, at least `share` of it. */
const runOver = (runs: V1Runs, start: number, end: number, share = 0.5): V1Run | null => {
  let best: V1Run | null = null;
  let most = (end - start) * share - 1e-6;
  for (const run of runs) {
    const over = Math.min(end, run.to) - Math.max(start, run.from);
    if (over > most) {
      most = over;
      best = run;
    }
  }
  return best;
};

/**
 * After an edge of V1 was dragged (`before`: V1 until then): the lines whose
 * sentence is back on V1 are put back as they were, of one still cut what came
 * back of it, and a line whose sentence the edge now cuts into is cut there
 * with it, but only where it would talk over a line of the next piece (two
 * voices at once only where the original has them).
 */
const settleLines = ({ bank, base, edits, takes }: Dub, runs: V1Runs, before: V1Runs, link: boolean): Dub => {
  const rate = bank.sampleRate;
  const lines = new Map(bank.lines.map((line) => [line.key, line]));
  const next: SyncEdits = { ...edits };
  let nextTakes = takes;
  /** The lines put back just now, as they were kept. */
  const whole = new Map<string, AwayLine>();
  const ownOf = (key: string) => partsOf(next, lines.get(key)!, rate).filter((p) => !p.copy);
  /** The line as it was before V1 was cut, cut as V1 is now. */
  const again = (unit: SyncUnitReport, away: AwayLine, line: SyncBankLine): SyncUnitReport => {
    const { key } = unit;
    const d = away.bank - line.startSample / rate;
    const copies = (next[key]?.parts ?? []).filter((p) => p.copy);
    const { away: _away, cutAway: _cut, moved: _moved, ...rest } = unit;
    const one = mapDub(
      {
        bank: { ...bank, lines: [shiftLine(line, d, rate)] },
        base: { ...base, units: [{ ...rest, srcStart: away.start, srcEnd: away.end }] },
        edits: { [key]: { ...(away.edit ?? { locked: false }), parts: away.own }, ...(away.clip && { [away.clip.key]: away.clip.edit }) },
        takes: takes?.[key] ? moveTakes({ [key]: takes[key] }, key, d, rate) : null,
      },
      mapOfRuns(runs), true, runs
    );
    const now = one.base.units[0];
    if (now.cutAway) return unit;
    lines.set(key, one.bank.lines[0]);
    if (one.takes?.[key]) nextTakes = { ...nextTakes, [key]: one.takes[key] };
    const { [key]: edit, ...clip } = one.edits ?? {};
    next[key] = { ...(edit ?? { locked: false }), parts: [...(edit?.parts ?? []), ...copies] };
    Object.assign(next, clip);
    // All it was comes back with the rest of its sentence.
    whole.set(key, away);
    return { ...now, moved: now.moved ?? 0, away: { ...away, mark: partsMark(ownOf(key), now.srcStart) } };
  };
  const units = base.units.map((unit): SyncUnitReport => {
    const { away } = unit;
    if (!away) return unit;
    const line = lines.get(unit.key);
    const { away: _away, cutAway: _cut, ...rest } = unit;
    const now = onV1(runs, away.start, away.end);
    const run = runOver(runs, away.start, away.end) ?? (away.had && now > away.had - 0.02 ? runOver(runs, away.start, away.end, 0) : null);
    if (!away.trimmed) {
      // A piece deleted took a part of it. Only what comes back to V1 brings it back, and no more of it than that.
      if (now < onV1(before, away.start, away.end) + 1e-3) return unit;
      if (!run || onV1([run], away.start, away.end) < away.end - away.start - FRAME) {
        if (link && line && !away.stays) return partsMark(ownOf(unit.key), unit.cutAway || unit.silent ? 0 : unit.srcStart) === away.mark ? again(unit, away, line) : unit;
        const most = placesOf(runs, away.start, away.end).reduce((a, b) => (b.length > a.length ? b : a));
        const said = saidOn(runs, away.start, away.end, ms(most.start - away.start - most.from));
        return said ? { ...rest, srcStart: said.start, srcEnd: said.end, moved: said.by, away, ...(!away.stays && unit.cutAway && { silent: true }) } : unit;
      }
    }
    if (!run) return unit;
    const by = ms(run.at - run.from);
    const said = away.before && saidOn(runs, away.start, away.end, by);
    const back: SyncUnitReport = said
      ? { ...rest, srcStart: said.start, srcEnd: said.end, moved: said.by, away: away.before }
      : { ...rest, srcStart: ms(away.start + by), srcEnd: ms(away.end + by), moved: by };
    if (away.stays || !line) return back;
    // Without Link the dub stays as it is, and what was kept waits for an edit with it.
    if (!link) return unit.cutAway ? { ...back, away, silent: true } : unit;
    if (partsMark(ownOf(unit.key), unit.cutAway || unit.silent ? 0 : unit.srcStart) !== away.mark) return back;
    const copies = (next[unit.key]?.parts ?? []).filter((p) => p.copy);
    const d = away.bank + by - line.startSample / rate;
    lines.set(unit.key, shiftLine(line, d, rate));
    nextTakes = moveTakes(nextTakes, unit.key, d, rate);
    if (away.edit) next[unit.key] = { ...moveEdit(away.edit, by), parts: [...moveParts(away.edit.parts, by), ...copies] };
    else if (copies.length > 0 || away.bank + by < 0) next[unit.key] = { locked: false, parts: [...moveParts(away.own, by), ...copies] };
    else delete next[unit.key];
    whole.set(unit.key, away);
    if (away.clip) next[away.clip.key] = moveEdit(away.clip.edit, by);
    return back;
  });
  if (link) {
    const runAtMiddle = (u: SyncUnitReport) => runs.find((r) => (u.srcStart + u.srcEnd) / 2 >= r.at && (u.srcStart + u.srcEnd) / 2 < runEnd(r));
    const heard = units.map((u, n) => ({ n, run: u.cutAway || !lines.has(u.key) ? undefined : runAtMiddle(u) }));
    for (const { n, run } of heard) {
      const unit = units[n];
      if (!run) continue;
      const own = ownOf(unit.key);
      let left = own;
      for (const side of ['end', 'start'] as const) {
        const edge = side === 'end' ? runEnd(run) : run.at;
        if (side === 'end' ? unit.srcEnd <= edge + 0.05 : unit.srcStart >= edge - 0.05) continue;
        const past = left.filter((p) => !p.muted).map((p) => (side === 'end' ? [Math.max(edge, p.start), partEnd(p)] : [p.start, Math.min(edge, partEnd(p))])).filter(([a, b]) => b - a > 0.02);
        const over = past.some(([a, b]) => heard.some((o) => o.run && o.run !== run && ownOf(units[o.n].key).some((q) => !q.muted && q.start < b - 0.02 && partEnd(q) > a + 0.02)));
        // Nor can anything be said before the timeline's start.
        if (over || (side === 'start' && own.some((p) => p.start < -1e-3))) left = left.flatMap((p) => cutPart(p, side === 'end' ? [{ start: 0, end: edge, by: 0 }, { start: edge, end: Infinity, by: null }] : [{ start: 0, end: edge, by: null }, { start: edge, end: Infinity, by: 0 }]));
      }
      if (left === own) continue;
      const moved = unit.moved ?? 0;
      const edit = next[unit.key];
      const line = lines.get(unit.key)!;
      next[unit.key] = { ...(edit ?? { locked: false }), parts: [...left, ...(edit?.parts ?? []).filter((p) => p.copy)], trim: undefined };
      const was = whole.get(unit.key) ?? (unit.away && !unit.away.stays && unit.away.mark === partsMark(own, unit.srcStart) ? unit.away : null);
      units[n] = {
        ...unit,
        away: was ? { ...was, mark: partsMark(left, unit.srcStart) } : { trimmed: true, start: ms(unit.srcStart - moved), end: ms(unit.srcEnd - moved), bank: line.startSample / rate - moved, edit: edit ? moveEdit({ ...edit, parts: own }, -moved) : null, own: moveParts(own, -moved), mark: partsMark(left, unit.srcStart) },
      };
    }
  }
  const newBank = { ...bank, lines: bank.lines.map((line) => lines.get(line.key)!) };
  return { bank: newBank, base: inOrder({ ...base, units }, newBank, next, runs), edits: Object.keys(next).length > 0 ? next : null, takes: nextTakes };
};

/** The background follows an edge that went out: the part that ended (or started) there plays on with it. */
const growBackground = (edits: SyncEdits | null | undefined, grew: Grown | null): SyncEdits | null => {
  if (!edits || !grew) return edits ?? null;
  const at = (t: number) => Math.abs(t - grew.at) < 0.01;
  return Object.fromEntries(
    Object.entries(edits).map(([key, edit]) => {
      if (!isAudioClip(key) || edit.audio?.track !== 'background') return [key, edit];
      const parts = edit.parts.map((p) => {
        if (grew.side === 'end') return at(partEnd(p)) ? { ...p, to: p.to + grew.by * p.rate } : p;
        const by = Math.min(grew.by, p.from / p.rate);
        return at(p.start) ? { ...p, start: ms(p.start - by), from: p.from - by * p.rate } : p;
      });
      return [key, { ...edit, parts }];
    })
  );
};

/** The background kept under the dub is the original's own: cut and moved exactly as V1 is. */
const mapBackground = (edits: SyncEdits | null | undefined, map: TimeMap): SyncEdits | null => {
  if (!edits) return null;
  const out: SyncEdits = {};
  for (const [key, edit] of Object.entries(edits)) out[key] = isAudioClip(key) && edit.audio?.track === 'background' ? { ...edit, parts: edit.parts.flatMap((p) => cutPart(p, map)) } : edit;
  return out;
};

/* ---------- The picture's things ---------- */

/** Where something `start`–`end` over V1 goes: whole, shortened where a stretch under it was closed up, or null when it went with its piece. */
const placeOver = (map: TimeMap, start: number, end: number): { start: number; end: number; cut: number } | null => {
  const main = mostlyIn(map, start, end);
  const parts = cutByMap(map, start, end);
  const left = parts.reduce((sum, p) => sum + p.end - p.start, 0);
  // It goes with a piece taken off unless it runs on past it: over both its sides (a logo), or well over one.
  if (main.by === null && parts.length < 2 && left < Math.max(0.5, (end - start) / 4)) return null;
  const closes = map.some((r, n) => r.by === null && map[n + 1] && map[n + 1].by !== (map[n - 1]?.by ?? 0));
  if (!closes) return { start: ms(start + (main.by ?? 0)), end: ms(end + (main.by ?? 0)), cut: 0 };
  // A stretch closed up: what of it was under this goes, from its head, its tail or its middle.
  const from = parts[0].start + parts[0].by;
  return { start: ms(from), end: ms(from + left), cut: ms(parts[0].start - start) };
};

/** Keyframes on V1's clock: each stretch keeps its own, held at its edges by what they were there. */
const mapKeys = <K extends { t: number }>(keys: K[], map: TimeMap, at: (t: number) => K): K[] => {
  if (keys.length === 0 || (map.length === 1 && map[0].by === 0)) return keys;
  const out: K[] = [];
  const last = keys[keys.length - 1].t;
  for (const r of map) {
    if (r.by === null) continue;
    const by = r.by;
    const inside = keys.filter((k) => k.t >= r.start - 1e-6 && k.t < r.end - 1e-6);
    const first = r.start > 0 && !inside.some((k) => k.t - r.start < FRAME) ? [at(r.start)] : [];
    const edge = r.end - FRAME;
    const closing = Number.isFinite(r.end) && edge > r.start && !inside.some((k) => r.end - k.t < 2 * FRAME) ? [at(edge)] : [];
    if (r.start > last && !first.length && !inside.length) continue;
    out.push(...[...first, ...inside, ...closing].map((k) => ({ ...k, t: ms(k.t + by) })));
  }
  return out.sort((a, b) => a.t - b.t);
};
const mapClipKeys = (keys: ClipKeys | null | undefined, map: TimeMap): ClipKeys | null | undefined =>
  keys ? (Object.fromEntries(Object.entries(keys).map(([p, list]) => [p, mapKeys(list ?? [], map, (t) => ({ t, v: keyValue(keys[p as KeyParam], t, 0) }))])) as ClipKeys) : keys;

/** V1's cuts, what is left out, and the part the MP4 takes, after a map. */
export const mapTrim = (trim: VideoTrim | null | undefined, map: TimeMap, length: number): VideoTrim | null => {
  if (!trim) return null;
  const splits = [
    ...new Set(
      (trim.splits ?? []).flatMap((t) => {
        // A cut has two sides, and they can go different ways.
        const left = regionAt(map, t - 1e-3).by;
        const right = regionAt(map, t).by;
        return [left, right].filter((by): by is number => by !== null).map((by) => ms(t + by));
      })
    ),
  ].sort((a, b) => a - b);
  const removed = (trim.removed ?? []).flatMap((r) => cutByMap(map, r.start, r.end).map((p) => ({ start: ms(p.start + p.by), end: ms(p.end + p.by) }))).sort((a, b) => a.start - b.start);
  // In and Out are the timeline's own: they only follow a stretch closed up before them.
  const whole = trim.end >= length - 0.002;
  const edge = (t: number) => {
    let out = t;
    for (const [n, r] of map.entries()) if (r.by === null && map[n + 1]?.by !== (map[n - 1]?.by ?? 0)) out -= Math.max(0, Math.min(t, r.end) - r.start);
    return ms(Math.max(0, out));
  };
  const start = edge(trim.start);
  if (start <= 0.001 && whole && splits.length === 0 && removed.length === 0) return null;
  return { start, end: whole ? OPEN_END : edge(trim.end), ...(splits.length > 0 && { splits }), ...(removed.length > 0 && { removed }) };
};

/** An effect that ran up to the edge that went out runs on to where it is now. */
const growFx = (fx: V1Fx[] | undefined, grew: Grown | null) =>
  fx?.length && grew
    ? cleanV1Fx(fx.map((e) => (e.ramp ? e : grew.side === 'end' && Math.abs(e.end - grew.at) < 0.01 ? { ...e, end: e.end + grew.by } : grew.side === 'start' && Math.abs(e.start - grew.at) < 0.01 ? { ...e, start: e.start - grew.by } : e)))
    : fx;
const mapFx = (fx: V1Fx[] | undefined, map: TimeMap) =>
  fx?.length
    ? cleanV1Fx(
        fx.flatMap((e) => {
          const parts = cutByMap(map, e.start, e.end);
          // A ramp cut short is no longer that ramp.
          return parts.map((p, n) => ({ ...e, id: n === 0 ? e.id : newId(e.id), start: p.start + p.by, end: p.end + p.by, ...(p.end - p.start < e.end - e.start - 1e-3 && { ramp: undefined }), ...later(e, p.start - e.start) }));
        })
      )
    : fx;

const mapLooks = (looks: NonNullable<BatchJob['videoLooks']>, map: TimeMap) => {
  const cut = looks.flatMap((look) =>
    cutByMap(map, look.start, look.end).map((p, n) => {
      const into = p.start - look.start;
      const points = look.window?.points;
      return {
        ...look,
        id: n === 0 ? look.id : newId(look.id),
        start: ms(p.start + p.by),
        end: ms(p.end + p.by),
        ...(into > 0 && points?.length && { window: { ...look.window!, points: points.map((q) => ({ ...q, t: q.t - into })) } }),
        of: look.id,
      };
    })
  );
  cut.sort((a, b) => a.start - b.start);
  const out: typeof cut = [];
  for (const look of cut) {
    const last = out.find((l) => l.of === look.of && Math.abs(l.end - look.start) < 1e-3 && !l.window?.points?.length);
    if (last) last.end = look.end;
    else out.push(look);
  }
  return out.map(({ of: _of, ...look }) => look);
};

/** Clips over V1 after a map, none over another on its track (one with no room goes a track up). */
/**
 * A clip of another file on V1 is a piece of V1 by itself: it goes whole, and
 * stays when the video under it is taken off, there or where that closes up.
 */
const placeOnV1 = (map: TimeMap, start: number, end: number) => {
  const { by, end: past } = mostlyIn(map, start, end);
  const next = by === null ? map.find((r) => r.by !== null && r.start >= past - 1e-6) : undefined;
  const closed = next && next.by! < 0 ? next.start + next.by! : null;
  const to = by !== null ? start + by : closed ?? start;
  return { start: ms(Math.max(0, to)), end: ms(Math.max(0, to) + end - start), cut: 0 };
};
/** `all` off (Link off): only the clips on V1 itself, which go where V1 goes. */
const mapClips = (clips: VideoInsert[], map: TimeMap, limit: number, locked: number[], all: boolean): VideoInsert[] => {
  const moved = clips.flatMap((clip) => {
    if (locked.includes(insertTrack(clip)) || (!all && insertTrack(clip) !== 1)) return [clip];
    const end = videoInsertEnd(clip, insertTrack(clip) === 1 ? Infinity : limit);
    const to = insertTrack(clip) === 1 ? placeOnV1(map, clip.start, end) : placeOver(map, clip.start, end);
    if (!to || to.end - to.start < 0.1) return [];
    const same = Math.abs(to.end - to.start - (end - clip.start)) < 1e-3;
    if (same) return [to.start === clip.start ? clip : { ...clip, start: to.start }];
    return [{ ...clip, start: to.start, length: ms(to.end - to.start), ...(to.cut > 0 && !clip.freeze && { from: ms(insertFrom(clip) + to.cut * insertSpeed(clip)) }) }];
  });
  const out: VideoInsert[] = [];
  const open = Math.max(limit, ...moved.map((c) => c.start + (c.length ?? c.duration) + 1));
  for (const clip of [...moved].sort((a, b) => a.start - b.start)) out.push({ ...clip });
  for (const [n, clip] of out.entries()) {
    const track = freeVideoTrack(clip, out.slice(0, n), open, insertTrack(clip), locked.filter((t) => t !== insertTrack(clip)));
    if (track !== insertTrack(clip)) clip.track = track;
  }
  // The clips' own order and objects where nothing changed, so nothing is drawn or saved again for them.
  const byId = new Map(out.map((c) => [c.id, c]));
  return moved.flatMap((c) => {
    const now = byId.get(c.id);
    return now ? [insertTrack(now) === insertTrack(c) ? c : now] : [];
  });
};

/** One timeline's own fields after a map: the open one's, or one that waits (services/timelines.ts). */
const mapFields = (fields: TimelineFields, map: TimeMap, link: boolean, length: number, files: BatchJob['syncAudioFiles'], lockedLanes: string[], grew: Grown | null = null, v1?: { before: V1Runs; after: V1Runs; edge?: EdgeResult; follow?: boolean }): TimelineFields => {
  const out: TimelineFields = { ...fields };
  if (fields.videoTrim) out.videoTrim = mapTrim(fields.videoTrim, map, length);
  if (fields.videoTransform) out.videoTransform = { ...fields.videoTransform, ...(fields.videoTransform.keys && { keys: mapClipKeys(fields.videoTransform.keys, map) }), ...(fields.videoTransform.fx && { fx: mapFx(fields.videoTransform.fx, map) }) };
  const fades = cleanFades(fields.videoTransform?.fades);
  if (v1 && fades.length > 0 && out.videoTransform) {
    const { before, after, edge } = v1;
    // An edge dragged on the open timeline says where its cuts are now.
    const splits = edge ? edge.splits : out.videoTrim?.splits;
    out.videoTransform = { ...out.videoTransform, fades: moveFades(fades, piecesOf(before, fields.videoTrim), piecesOf(after, { splits }), Boolean(edge)) };
  }
  if (fields.videoFrame?.keys?.length) {
    const frame = fields.videoFrame as VideoFrame;
    out.videoFrame = { ...frame, keys: mapKeys<FrameKey>(frame.keys, map, (t) => ({ t, ...centreAt(frame, t) })) };
  }
  if (fields.videoCutFx?.length)
    out.videoCutFx = fields.videoCutFx.flatMap((fx) => {
      // With the piece it opens; at the end of the last one, with that.
      const at = movedTime(map, fx.at) ?? movedTime(map, fx.at - 1e-3);
      return at === null ? [] : [{ ...fx, at }];
    });
  if (grew && out.videoTransform?.fx) out.videoTransform = { ...out.videoTransform, fx: growFx(out.videoTransform.fx, grew) };
  // A clip on V1 is V1: it goes along with Link off too.
  const goes = link || (v1?.follow && (fields.videoInserts ?? []).some((c) => insertTrack(c) === 1));
  if (link && fields.videoTexts?.length)
    out.videoTexts = fields.videoTexts.flatMap((text) => {
      const to = placeOver(map, text.start, text.end);
      return to && to.end - to.start > 0.05 ? [to.start === text.start && to.end === text.end ? text : { ...text, start: to.start, end: to.end }] : [];
    });
  if (link && fields.videoLooks?.length) out.videoLooks = mapLooks(fields.videoLooks, map);
  if (goes && fields.videoInserts?.length) {
    const clips = mapClips(fields.videoInserts, map, length, fields.videoTracks?.locked ?? [], link);
    const change = updateVideoInserts({ videoInserts: fields.videoInserts, syncEdits: fields.sounds, syncAudioTracks: fields.tracks, syncAudioFiles: files, syncLockedLanes: lockedLanes }, clips, Math.max(length, ...clips.map((c) => c.start + (c.length ?? c.duration))), [], { linked: true });
    out.videoInserts = clips;
    if ('syncEdits' in change) out.sounds = change.syncEdits;
    if ('syncAudioTracks' in change) out.tracks = change.syncAudioTracks;
  }
  if (fields.endSlide?.on && v1)
    out.endSlide = mapEndSlide(fields.endSlide, fields, out, { moved: (t) => movedTime(map, t), outNow: (t) => mapTrim({ start: 0, end: t }, map, length)?.end, runs: v1.after });
  return out;
};

/** The captions after a map, and with `away` a list those that went are added to, on the video's clock. */
const mapCaptions = (cues: EditedSubtitle[], map: TimeMap, went: Went, away?: { list: AwayCaption[]; source: (t: number) => number | null; moved: Map<string, { by: number; cut?: { start: number; end: number } }> }): EditedSubtitle[] =>
  cues
    .flatMap((cue) => {
      // With the voice under it; a caption over silence goes by its own place.
      let best: Went[number] | null = null;
      let most = (cue.end - cue.start) * 0.3;
      for (const w of went) {
        const over = Math.min(cue.end, w.end) - Math.max(cue.start, w.start);
        if (over > most) {
          most = over;
          best = w;
        }
      }
      const { by } = best ?? mostlyIn(map, cue.start, cue.end);
      if (by === null && away) {
        const line = best?.line;
        const mid = (cue.start + cue.end) / 2;
        const src = away.source(mid);
        const was = line === undefined ? undefined : away.moved.get(line);
        // Of a line cut with V1 each part is moved by its own: it goes by the video under it.
        const back = src !== null && (!was || (was.cut && src >= was.cut.start && src <= was.cut.end)) ? src - mid : was ? -was.by : null;
        if (back !== null) away.list.push({ cue: { ...cue, start: ms(cue.start + back), end: ms(cue.end + back) }, ...(line !== undefined && { line }) });
      }
      return by === null ? [] : [by === 0 ? cue : { ...cue, start: ms(cue.start + by), end: ms(cue.end + by) }];
    })
    .sort((a, b) => a.start - b.start);

/** The captions of a list that waited for their stretch of the video, put back where it plays now. */
const backCaptions = (cues: EditedSubtitle[], away: AwayCaption[], runs: V1Runs, units: SyncUnitReport[]): { cues: EditedSubtitle[]; away: AwayCaption[] } => {
  const byKey = new Map(units.map((u) => [u.key, u]));
  const waits: AwayCaption[] = [];
  const back = away.flatMap((a) => {
    const unit = a.line === undefined ? undefined : byKey.get(a.line);
    // Of a line still cut, only what of it is said again comes back.
    // As it went: with the largest part of it, when no more than that is off V1.
    const whole = unit && (!unit.away || unit.away.stays);
    const run = whole ? null : runOver(runs, a.cue.start, a.cue.end, Math.max(0.3, 1 - onV1(runs, a.cue.start, a.cue.end) / (a.cue.end - a.cue.start)));
    const by = unit?.cutAway ? null : whole ? unit.moved ?? 0 : run ? run.at - run.from : null;
    if (by !== null) return [{ ...a.cue, start: ms(Math.max(0, a.cue.start + by)), end: ms(a.cue.end + by) }];
    waits.push(a);
    return [];
  });
  return { cues: back.length ? [...cues, ...back].sort((a, b) => a.start - b.start) : cues, away: waits };
};

export type ArrangeJob = Pick<
  BatchJob,
  | 'syncBank' | 'syncBaseReport' | 'syncReport' | 'syncEdits' | 'syncTakes' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes' | 'syncMarkers' | 'subtitleEdits' | 'videoGenerations'
  | 'videoRuns' | 'videoTimelines' | 'videoTrim' | 'leadIn' | 'videoInserts' | 'videoTracks' | 'videoMix' | 'videoTexts' | 'videoFrame' | 'videoLooks' | 'videoCutFx' | 'videoTransform' | 'captionStyle' | 'endSlide'
>;

/** How V1 changed besides the map, and the clocks it is on. */
export interface ArrangeHow {
  source: number;
  length: number;
  link: boolean;
  edge?: EdgeResult;
  ripple?: boolean;
}

/**
 * The project with V1's pieces rearranged by `map`, everything that belongs
 * to them along (`link`), in one change. `source` is the video's own length,
 * `length` the timeline's before it. `edge`: an edge of V1 was dragged
 * (v1Runs.ts editEdge), which can also bring video back that no map knows of.
 * Then what lies over V1 (clips, texts, looks, markers) moves only with
 * `ripple`; the dub and captions go with their sentence, and come back with it.
 */
export const arrangeV1 = (job: ArrangeJob, map: TimeMap, { source, length, link, edge, ripple = false }: ArrangeHow): Partial<BatchJob> => {
  const before = runsOf(job.videoRuns, source);
  const runs = edge ? edge.runs : mapRuns(before, map);
  const grew = edge?.grew ?? null;
  const over = link && (!edge || ripple);
  if (runs.length === 0) return {};
  const lanes = job.syncLockedLanes ?? [];
  const isOwn = (key: string, edits: SyncEdits) => isAudioClip(key) && edits[key]?.audio?.track !== 'background';
  const edits = job.syncEdits ?? {};
  // The open timeline's added sounds go through its own clips; the dub and the background are the project's.
  const sounds = Object.fromEntries(Object.entries(edits).filter(([key]) => isOwn(key, edits)));
  const dubEdits = Object.fromEntries(Object.entries(edits).filter(([key]) => !isOwn(key, edits)));
  const { sounds: soundsNow, tracks: tracksNow, ...fields } = mapFields(
    {
      videoTrim: job.videoTrim, videoInserts: job.videoInserts, videoTracks: job.videoTracks, videoTexts: job.videoTexts, videoFrame: job.videoFrame,
      videoLooks: job.videoLooks, videoCutFx: job.videoCutFx, videoTransform: job.videoTransform, sounds, tracks: job.syncAudioTracks,
      ...(job.endSlide && { endSlide: job.endSlide }),
    },
    map, over, length, job.syncAudioFiles, lanes, grew, { before, after: runs, edge, follow: !edge || ripple }
  );
  if (edge) {
    const { splits: _splits, ...trim } = (fields.videoTrim as VideoTrim | null | undefined) ?? { start: 0, end: OPEN_END };
    fields.videoTrim = edge.splits.length > 0 || fields.videoTrim ? { ...trim, ...(edge.splits.length > 0 && { splits: edge.splits }) } : null;
  }
  const out: Partial<BatchJob> = { ...(fields as Partial<BatchJob>), videoRuns: savedRuns(runs, source), syncAudioTracks: tracksNow };
  const moved = growBackground(mapBackground(dubEdits, map), grew);
  let went: Went = [];
  let dub: SyncEdits | null | undefined = moved;
  const withDub = link && !lanes.includes(DUB_LOCK);
  const movedWas = new Map((job.syncBaseReport?.units ?? []).map((u) => [u.key, { by: u.moved ?? 0, ...(u.away && !u.away.stays && { cut: u.away }) }]));
  if (job.syncBank && job.syncBaseReport) {
    const mapped = mapDub({ bank: job.syncBank, base: job.syncBaseReport, edits: moved, takes: job.syncTakes }, map, withDub, runs, edge ? before : null);
    const done = { ...mapped, ...(edge && settleLines(mapped, runs, before, withDub)) };
    ({ went, edits: dub } = done);
    Object.assign(out, { syncBank: done.bank, syncBaseReport: done.base, syncTakes: done.takes });
  }
  const all = { ...dub, ...soundsNow };
  out.syncEdits = Object.keys(all).length > 0 ? all : null;
  if (out.syncBank && out.syncBaseReport) out.syncReport = measureEdits(out.syncBaseReport, out.syncBank, out.syncEdits);
  const captions = subtitleEditKey('target', 'synced');
  const list = job.subtitleEdits?.[captions];
  if (link && list) {
    const waits = { list: [...(list.away ?? [])], source: (t: number) => sourceAt(before, t), moved: movedWas };
    const cues = mapCaptions(list.cues, map, went, waits);
    const { away: _away, ...rest } = list;
    const now = edge ? backCaptions(cues, waits.list, runs, out.syncBaseReport?.units ?? []) : { cues, away: waits.list };
    out.subtitleEdits = { ...job.subtitleEdits, [captions]: { ...rest, cues: now.cues, ...(now.away.length > 0 && { away: now.away }) } };
  }
  if (over && job.syncMarkers?.length) {
    const closes = map.some((r, n) => r.by === null && map[n + 1] && map[n + 1].by !== (map[n - 1]?.by ?? 0));
    out.syncMarkers = job.syncMarkers.flatMap((marker) => {
      const time = movedTime(map, marker.time);
      return time === null ? (closes ? [] : [marker]) : [time === marker.time ? marker : { ...marker, time }];
    });
  }
  if (over && job.videoGenerations?.boxes?.length)
    out.videoGenerations = {
      ...job.videoGenerations,
      boxes: job.videoGenerations.boxes.flatMap((box) => {
        const to = placeOver(map, box.start, box.end);
        return to && to.end - to.start >= 0.5 ? [{ ...box, start: to.start, end: to.end }] : [];
      }),
    };
  if (job.videoTimelines)
    out.videoTimelines = { ...job.videoTimelines, list: job.videoTimelines.list.map((t) => (t.held && !t.nest ? { ...t, held: mapFields(t.held, map, over, length, job.syncAudioFiles, lanes, grew, { before, after: runs, follow: !edge || ripple }) } : t)) };
  return out;
};

/**
 * A dub fresh from Sync, which places every line on the video's own clock,
 * put where V1's pieces are: the lines of a piece taken off are not said.
 * Clips of the original and on tracks were never moved by Sync, and stay.
 */
export const placeOnRuns = (dub: Dub, runs: V1Runs): Dub => {
  const clips = Object.fromEntries(Object.entries(dub.edits ?? {}).filter(([key]) => isClip(key)));
  const lines = Object.fromEntries(Object.entries(dub.edits ?? {}).filter(([key]) => !isClip(key)));
  const { bank, base, edits, takes } = mapDub({ ...dub, edits: lines }, mapOfRuns(runs), true, runs);
  const all = { ...edits, ...clips };
  return { bank, base, edits: Object.keys(all).length > 0 ? all : null, takes };
};

/**
 * A line's sentence as the video's file (`seconds` long) says it, for a clip of
 * the original in its place: one stretch, or, of a sentence V1 was cut in, each
 * one still on V1, where it is.
 */
export const sentenceParts = (unit: Pick<SyncUnitReport, 'srcStart' | 'srcEnd' | 'moved' | 'away'>, runs: V1Runs | null | undefined, seconds: number): { start: number; from: number; to: number }[] => {
  const { away, srcStart, srcEnd, moved = 0 } = unit;
  const inFile = (t: number) => Math.min(seconds, Math.max(0, t));
  const sentence = away ?? { start: ms(srcStart - moved), end: ms(srcEnd - moved) };
  const cut = placesOf(runs, sentence.start, sentence.end).flatMap((p) => {
    const [a, b] = [Math.max(p.start, srcStart), Math.min(p.start + p.length, srcEnd)];
    const from = sentence.start + p.from - p.start;
    return b - a > FRAME ? [{ start: a, from: inFile(from + a), to: inFile(from + b) }] : [];
  });
  return cut.length > 0 ? cut : [{ start: inFile(srcStart - moved) + moved, from: inFile(srcStart - moved), to: Math.max(inFile(srcStart - moved), inFile(srcEnd - moved)) }];
};

/** Seconds a line of the report was moved with its piece: its place on the video's clock is that much earlier. */
export const movedBy = (unit: Pick<SyncUnitReport, 'moved'> | undefined | null) => unit?.moved ?? 0;

/** The places held for Sync (syncEditModel's lockedLines), on the video's clock as Sync works. */
export const heldOnSource = <T extends { start: number; end: number }>(locked: Record<string, T>, report: SyncReport | null | undefined): Record<string, T> => {
  const by = new Map((report?.units ?? []).map((u) => [u.key, movedBy(u)]));
  return Object.fromEntries(Object.entries(locked).map(([key, l]) => [key, by.get(key) ? { ...l, start: Math.max(0, l.start - by.get(key)!), end: l.end - by.get(key)! } : l]));
};

export { runEnd, videoInsertClipKey };

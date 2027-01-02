/*
 * Dub lines in Edit timing for AI apps (MCP tool dhvani_app_dub_lines): move,
 * split, trim, gain, fades, speed, mute, remove, reset, and Use original /
 * Use dub; track levels; timeline markers. Each mirrors what Edit timing's
 * own actions write (components/SyncEditTimeline.tsx withParts, splitAt,
 * setField, swapOriginal, backToDub, setTrackLevel), so the caller commits
 * the result through handleSyncEditsChange, as the timeline does.
 */

import {
  MAX_EDIT_RATE,
  MIN_EDIT_RATE,
  MIN_PART_SECONDS,
  ORIGINAL_CLIP_PREFIX,
  isClip,
  partEnd,
  partLength,
  partsOf,
  type AudioTrack,
  type SyncBank,
  type SyncEditPart,
  type SyncEdits,
  type SyncLineEdit,
} from './syncEditModel.ts';
import type { SyncReport } from './syncService.ts';
import type { TimelineNote } from '../types.ts';

const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ms = (t: number) => Math.round(t * 1000) / 1000;
let counter = 0;
const newId = (key: string) => `${key}#${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A line's edits replaced by `parts`: edited lines are locked; a clip with no parts left is gone (Edit timing's withParts). */
const withParts = (edits: SyncEdits, key: string, parts: SyncEditPart[]): SyncEdits => {
  if (parts.length === 0 && isClip(key)) {
    const { [key]: _gone, ...rest } = edits;
    return rest;
  }
  const was = edits[key];
  return { ...edits, [key]: { ...(was?.audio && { audio: was.audio }), ...(was?.standsFor && { standsFor: was.standsFor }), parts, locked: true } };
};

interface Ctx {
  bank: SyncBank;
  report: SyncReport;
  edits: SyncEdits;
  /** The original's length, seconds. */
  sourceSeconds: number;
}

/** Line N (as the app numbers them, from 1) to its key. */
const keyOf = (ctx: Ctx, line: number) => {
  const unit = ctx.report.units[line - 1];
  if (!unit) throw new Error(`No line ${line}; the dub has ${ctx.report.units.length} lines.`);
  return unit.key;
};
const bankLine = (ctx: Ctx, key: string) => {
  const l = ctx.bank.lines.find((b) => b.key === key);
  if (!l) throw new Error('That line has no take in the dub; Dub & sync it first.');
  return l;
};

/** Every line as Edit timing draws it: where each piece plays, its speed, level and fades, and whether the original stands in. */
export const linesState = (ctx: Ctx) => {
  const stands = new Map<string, string>();
  for (const [k, e] of Object.entries(ctx.edits)) if (e.standsFor) stands.set(e.standsFor.line, k);
  return ctx.report.units.map((unit, i) => {
    const line = ctx.bank.lines.find((b) => b.key === unit.key);
    const parts = line ? partsOf(ctx.edits, line, ctx.bank.sampleRate) : [];
    return {
      line: i + 1,
      speaker: line?.speaker,
      edited: Boolean(ctx.edits[unit.key]),
      ...(stands.has(unit.key) ? { usesOriginal: true } : {}),
      parts: parts.map((p) => ({ start: ms(p.start), end: ms(partEnd(p)), rate: p.rate, gainDb: p.gainDb, fadeIn: p.fadeIn, fadeOut: p.fadeOut, ...(p.muted ? { muted: true } : {}) })),
    };
  });
};

export type LineOp =
  | { op: 'move'; line: number; to?: number; by?: number }
  | { op: 'split'; line: number; at: number }
  | { op: 'trim'; line: number; edge: 'start' | 'end'; at: number }
  | { op: 'set'; line: number; gainDb?: number; fadeIn?: number; fadeOut?: number; rate?: number; muted?: boolean }
  | { op: 'remove'; line: number }
  | { op: 'reset'; line: number }
  | { op: 'useOriginal'; line: number }
  | { op: 'useDub'; line: number };

/** The edits after `op`, and the label Edit timing gives that step. */
export const changeLine = (ctx: Ctx, op: LineOp): { edits: SyncEdits; label: string } => {
  const key = keyOf(ctx, op.line);
  const line = bankLine(ctx, key);
  const rate = ctx.bank.sampleRate;
  const parts = partsOf(ctx.edits, line, rate);
  const n = op.line;
  switch (op.op) {
    case 'move': {
      if (!parts.length) throw new Error(`Line ${n} has been taken out; reset it first.`);
      const by = op.by ?? (op.to !== undefined ? op.to - parts[0].start : 0);
      if (!Number.isFinite(by) || by === 0) throw new Error('Give to (a time) or by (seconds, + later).');
      const d = Math.max(by, -parts[0].start);
      return { edits: withParts(ctx.edits, key, parts.map((p) => ({ ...p, start: ms(p.start + d) }))), label: `Move line ${n}` };
    }
    case 'split': {
      const i = parts.findIndex((p) => op.at > p.start + MIN_PART_SECONDS && op.at < partEnd(p) - MIN_PART_SECONDS);
      if (i < 0) throw new Error(`${op.at} s is not inside line ${n} (away from its edges).`);
      const p = parts[i];
      const at = p.from + (op.at - p.start) * p.rate;
      const left = { ...p, to: at, fadeOut: 0 };
      const right = { ...p, id: newId(key), start: ms(op.at), from: at, fadeIn: 0 };
      return { edits: withParts(ctx.edits, key, [...parts.slice(0, i), left, right, ...parts.slice(i + 1)]), label: `Split line ${n}` };
    }
    case 'trim': {
      if (!parts.length) throw new Error(`Line ${n} has been taken out.`);
      const i = op.edge === 'start' ? 0 : parts.length - 1;
      const p = parts[i];
      let next: SyncEditPart;
      if (op.edge === 'start') {
        // Not before the take's own start, and not past the part's end.
        const earliest = p.start - p.from / p.rate;
        const start = clamp(op.at, Math.max(0, earliest), partEnd(p) - MIN_PART_SECONDS);
        const from = p.from + (start - p.start) * p.rate;
        const len = (p.to - from) / p.rate;
        next = { ...p, start: ms(start), from, fadeIn: Math.min(p.fadeIn, len / 2) };
      } else {
        const takeSeconds = line.length / rate;
        const end = clamp(op.at, p.start + MIN_PART_SECONDS, p.start + (takeSeconds - p.from) / p.rate);
        const to = p.from + (end - p.start) * p.rate;
        const len = (to - p.from) / p.rate;
        next = { ...p, to, fadeOut: Math.min(p.fadeOut, len / 2) };
      }
      return { edits: withParts(ctx.edits, key, parts.map((q, j) => (j === i ? next : q))), label: `Trim line ${n}` };
    }
    case 'set': {
      const nextKey = ctx.report.units[n]?.key;
      const nextLine = nextKey ? ctx.bank.lines.find((b) => b.key === nextKey) : undefined;
      const nextStart = nextLine ? Math.min(...partsOf(ctx.edits, nextLine, rate).map((p) => p.start)) : Infinity;
      const changed = parts.map((p) => {
        const q = { ...p };
        if (op.gainDb !== undefined) q.gainDb = Math.round(clamp(op.gainDb, MIN_GAIN_DB, MAX_GAIN_DB) * 2) / 2;
        if (op.muted !== undefined) q.muted = op.muted;
        if (op.rate !== undefined) {
          const r = clamp(op.rate, MIN_EDIT_RATE, MAX_EDIT_RATE);
          if (q.start + (q.to - q.from) / r > nextStart + 1e-3 && r < p.rate) throw new Error(`Slowed to ${r}, line ${n} would run into line ${n + 1}. Move it or slow it less.`);
          q.rate = r;
        }
        const len = partLength(q);
        if (op.fadeIn !== undefined) q.fadeIn = ms(clamp(op.fadeIn, 0, len / 2));
        if (op.fadeOut !== undefined) q.fadeOut = ms(clamp(op.fadeOut, 0, len / 2));
        return q;
      });
      return { edits: withParts(ctx.edits, key, changed), label: `Set line ${n}` };
    }
    case 'remove':
      return { edits: withParts(ctx.edits, key, []), label: `Remove line ${n}` };
    case 'reset': {
      const { [key]: _gone, ...rest } = ctx.edits;
      return { edits: rest, label: `Reset line ${n}` };
    }
    case 'useOriginal': {
      if (Object.values(ctx.edits).some((e) => e.standsFor?.line === key)) throw new Error(`Line ${n} already plays the original.`);
      const unit = ctx.report.units[n - 1];
      const from = clamp(unit.srcStart, 0, ctx.sourceSeconds);
      const to = clamp(unit.srcEnd, from, ctx.sourceSeconds);
      if (to - from < MIN_PART_SECONDS) throw new Error(`Line ${n} has no stretch of the original to use.`);
      const stand = { line: key, muted: parts.filter((p) => !p.muted).map((p) => p.id), hadEdit: Boolean(ctx.edits[key]), locked: ctx.edits[key]?.locked ?? false };
      const muted = withParts(ctx.edits, key, parts.map((p) => ({ ...p, muted: true })));
      const clipKey = `${ORIGINAL_CLIP_PREFIX}${Date.now().toString(36)}${(counter++).toString(36)}`;
      const part: SyncEditPart = { id: newId(clipKey), start: from, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
      return { edits: { ...muted, [clipKey]: { parts: [part], locked: true, standsFor: stand } }, label: `Use the original for line ${n}` };
    }
    case 'useDub': {
      const clipKey = Object.keys(ctx.edits).find((k) => ctx.edits[k].standsFor?.line === key);
      if (!clipKey) throw new Error(`Line ${n} plays the dub already.`);
      const stand = ctx.edits[clipKey].standsFor!;
      const { [clipKey]: _gone, ...next } = ctx.edits;
      if (!stand.hadEdit) {
        const { [key]: _line, ...rest } = next;
        return { edits: rest, label: `Use the dub for line ${n}` };
      }
      const wasMuted = new Set(stand.muted);
      return {
        edits: { ...next, [key]: { ...next[key], parts: partsOf(next, line, rate).map((p) => (wasMuted.has(p.id) ? { ...p, muted: false } : p)), locked: stand.locked } },
        label: `Use the dub for line ${n}`,
      };
    }
  }
};

/** Two voices over each other by less than this are not heard as such. */
const TOUCH = 0.02;
const placeOf = (edits: SyncEdits, line: SyncBank['lines'][number], rate: number) => partsOf(edits, line, rate).filter((p) => !p.copy);

/** The lines other than `retaken` that do not start where they did: their number, and from when to when. */
export const movedLines = (was: Ctx, now: Ctx, retaken: Set<string>): { line: number; from: number; to: number }[] => {
  const [a, b] = [was, now].map((ctx) => new Map(ctx.bank.lines.map((l) => [l.key, l])));
  return now.report.units.flatMap(({ key }, i) => {
    const [x, y] = [a.get(key), b.get(key)];
    if (retaken.has(key) || !x || !y) return [];
    const [from, to] = [placeOf(was.edits, x, was.bank.sampleRate)[0]?.start, placeOf(now.edits, y, now.bank.sampleRate)[0]?.start];
    return from !== undefined && to !== undefined && Math.abs(from - to) > 0.01 ? [{ line: i + 1, from: ms(from), to: ms(to) }] : [];
  });
};

/** Lines a take pushed while it was being placed: their edit before the first push, and after the last. */
export type Pushed = Map<string, { edit: SyncLineEdit | undefined; left: string }>;

/** Adds to `pushed` the lines that moved between `before` and `after` a take was placed. What the user does outside that is not in it. */
export const notePushed = (pushed: Pushed, before: Ctx, after: Ctx, retaken: Set<string>) => {
  for (const { line } of movedLines(before, after, retaken)) {
    const { key } = after.report.units[line - 1];
    const had = pushed.get(key);
    // Changed by the user between two takes: where they put it is where it belongs.
    const edit = had && had.left === JSON.stringify(before.edits[key] ?? null) ? had.edit : before.edits[key];
    pushed.set(key, { edit, left: JSON.stringify(after.edits[key] ?? null) });
  }
};

/**
 * After a retake, the lines it pushed back where they were, pieces, speeds
 * and all. One the user has changed since keeps that; one whose old place a
 * new take now fills stays where it was pushed to, so no two lines talk over
 * each other that did not before (`was`).
 */
export const putOthersBack = (was: Ctx, now: Ctx, retaken: Set<string>, pushed: Pushed): { edits: SyncEdits; back: number[]; moved: { line: number; from: number; to: number }[] } => {
  const rate = now.bank.sampleRate;
  const lines = new Map(now.bank.lines.map((l) => [l.key, l]));
  const keys = now.report.units.map((u) => u.key).filter((key) => lines.has(key));
  const edits: SyncEdits = { ...now.edits };
  const back = new Set<string>();
  for (const [key, { edit, left }] of pushed) {
    if (retaken.has(key) || !lines.has(key) || JSON.stringify(now.edits[key] ?? null) !== left) continue;
    back.add(key);
    // As Sync placed it, it has no edit of its own, so it does not count as placed by hand.
    if (edit) edits[key] = edit;
    else delete edits[key];
  }
  type Span = { parts: SyncEditPart[]; start: number; end: number };
  const spanOf = (from: SyncEdits, line: SyncBank['lines'][number], per: number): Span => {
    const parts = placeOf(from, line, per).filter((p) => !p.muted);
    return { parts, start: Math.min(...parts.map((p) => p.start)), end: Math.max(...parts.map(partEnd)) };
  };
  const over = (x: Span, y: Span) =>
    x.end <= y.start || y.end <= x.start ? 0 : x.parts.reduce((sum, p) => sum + y.parts.reduce((s, q) => s + Math.max(0, Math.min(partEnd(p), partEnd(q)) - Math.max(p.start, q.start)), 0), 0);
  const spans = new Map(keys.map((key) => [key, spanOf(edits, lines.get(key)!, rate)]));
  const before = new Map(was.bank.lines.map((l) => [l.key, spanOf(was.edits, l, was.bank.sampleRate)]));
  const clashes = (key: string) =>
    keys.filter((other) => {
      const talk = other === key ? 0 : over(spans.get(key)!, spans.get(other)!);
      if (talk <= TOUCH) return false;
      const [a, b] = [before.get(key), before.get(other)];
      return talk > TOUCH + (a && b ? over(a, b) : 0);
    });
  // One that stays pushed may be in the way of the next: those are looked at again.
  const look = [...back];
  for (let key = look.shift(); key !== undefined; key = look.shift()) {
    if (!back.has(key) || !clashes(key).length) continue;
    back.delete(key);
    if (now.edits[key]) edits[key] = now.edits[key];
    else delete edits[key];
    spans.set(key, spanOf(edits, lines.get(key)!, rate));
    look.push(...clashes(key).filter((other) => back.has(other)));
  }
  const notPushed = keys.filter((key) => !pushed.has(key) || JSON.stringify(now.edits[key] ?? null) !== pushed.get(key)!.left);
  return {
    edits,
    back: now.report.units.flatMap((u, i) => (back.has(u.key) ? [i + 1] : [])),
    moved: movedLines(was, { ...now, edits }, new Set([...retaken, ...notPushed])),
  };
};

/** Audio tracks with their levels (dB, −24…12) and, for a video clip's own sound, mute. */
export const changeTrackLevel = (tracks: AudioTrack[], trackId: string, change: { gainDb?: number; muted?: boolean }): AudioTrack[] => {
  const track = tracks.find((t) => t.id === trackId || t.name.toLowerCase() === trackId.toLowerCase());
  if (!track) throw new Error(`No track ${trackId}. Tracks: ${tracks.map((t) => `${t.id} (${t.name})`).join(', ') || 'none'}.`);
  if (change.muted !== undefined && !track.videoInsertId) throw new Error('Only a video clip\'s own sound can be muted in the project; turn other tracks down instead.');
  return tracks.map((t) =>
    t.id !== track.id
      ? t
      : {
          ...t,
          ...(change.gainDb !== undefined ? { gainDb: Math.round(clamp(change.gainDb, MIN_GAIN_DB, MAX_GAIN_DB) * 2) / 2 } : {}),
          ...(change.muted !== undefined ? { muted: change.muted } : {}),
        }
  );
};

/** Timeline markers: added at a time (with a note), a note changed, or removed. */
export const changeMarkers = (markers: TimelineNote[], change: { add?: { time: number; note?: string }; id?: string; note?: string; remove?: boolean }): TimelineNote[] => {
  if (change.add) {
    const time = Math.max(0, ms(change.add.time));
    if (markers.some((m) => Math.abs(m.time - time) < 0.05)) throw new Error(`There is a marker at ${time} s already.`);
    const made = { id: `marker-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, time, note: String(change.add.note ?? '').slice(0, 500) };
    return [...markers, made].sort((a, b) => a.time - b.time);
  }
  const hit = markers.find((m) => m.id === change.id);
  if (!hit) throw new Error(`No marker ${change.id}.`);
  if (change.remove) return markers.filter((m) => m.id !== hit.id);
  return markers.map((m) => (m.id === hit.id ? { ...m, note: String(change.note ?? '').slice(0, 500) } : m));
};

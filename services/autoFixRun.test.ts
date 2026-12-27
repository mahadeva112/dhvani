import test from 'node:test';
import assert from 'node:assert/strict';
import { autoDirect, DEFAULT_AUTO_FIX_LIMITS, type AutoFixState } from './autoDirector.ts';
import { packAutoFix, unpackAutoFix } from './autoFixRun.ts';
import { measureDub, measureEdits, remeasureDub, type SyncBank, type SyncBankLine, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';
import type { SyncReport, SyncUnitReport } from './syncService.ts';
import type { SyncTake } from './syncTakes.ts';

const RATE = 1000;

/** The same numbers every run. */
const numbers = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** A made-up dub: some lines too long, some late, some run together, some in two chunks, with a better take here and there. */
const dub = (count: number, seed: number): AutoFixState => {
  const next = numbers(seed);
  const lines: SyncBankLine[] = [];
  const units: SyncUnitReport[] = [];
  const takes: NonNullable<AutoFixState['syncTakes']> = {};
  let source = 1;
  let free = 0.5;
  for (let i = 0; i < count; i++) {
    const key = String(i + 1);
    const said = 1 + next() * 3;
    const speech = said * (0.8 + next() * 0.4);
    const pause = next() < 0.4 ? next() * 0.6 : 0;
    const first = Math.max(source + (next() < 0.2 ? next() * 0.4 : 0), free + 0.12);
    const startSample = Math.round((first - 0.1) * RATE);
    const length = Math.round((speech + 0.2) * RATE);
    const cut = Math.round(length / 2);
    const text = 'सूरज ढलने से पहले हमें निकलना होगा।';
    lines.push({
      key, speaker: 'A', bankStart: 0, length, startSample, lead: 0.1, speech, gain: 1, hash: `h${key}`, cuts: [], crossfade: 0, dropped: 0, locked: false,
      ...(pause > 0 && { chunks: [{ from: 0, to: cut, startSample }, { from: cut, to: length, startSample: startSample + cut + Math.round(pause * RATE) }] }),
    });
    units.push({
      index: i, key, cueIds: [key], speaker: null, text, sourceText: '', srcStart: source, srcEnd: source + said, placedStart: null, placedEnd: null, offset: null, overrun: null, inSync: false, silent: false,
      exceeded: false, exceededBy: 0, short: false, shortBy: 0, speech, targetChars: null, suggestion: null, pauseTrimmed: 0, joinAfter: -999, tightJoin: false,
      ...(next() < 0.03 && { cutAway: true }),
    } as unknown as SyncUnitReport);
    if (next() < 0.15) {
      const take = (id: string, seconds: number): SyncTake => ({ id, kind: 'line', bankStart: 90_000, length: Math.round((seconds + 0.2) * RATE), lead: 0.1, speech: seconds, gain: 1, hash: `t${id}${key}`, cutOff: false, cuts: [], crossfade: 0, dropped: 0, text });
      takes[key] = { takes: [{ ...take('sync', speech), kind: 'sync', bankStart: 0, hash: `h${key}` }, take('b', said * 0.9)], active: 'sync' };
    }
    free = first + speech + pause;
    source += said + next() * 0.6;
  }
  const syncBank: SyncBank = { bankId: 'b', sampleRate: RATE, float: false, lines, speakerGains: {} };
  const raw = {
    precision: 'phrase', join: { flagJoin: 0.15, maxLateStart: 0.25 }, tolerance: 0.15, duration: source,
    summary: { lines: count, inSync: 0, overlaps: 0, exceeded: 0, short: 0, late: 0, silent: 0, tightJoins: 0, medianError: 0, p90Error: 0, maxError: 0 },
    units,
  } as unknown as SyncReport;
  return { syncBank, syncBaseReport: measureEdits(raw, syncBank, null, units.map((u) => u.key)), syncEdits: null, syncTakes: takes };
};

test('measuring only the lines a change touched gives what measuring the whole dub gives', () => {
  for (const seed of [1, 2, 3, 4]) {
    const { syncBank: bank, syncBaseReport: base } = dub(40, seed);
    const next = numbers(seed + 50);
    let edits: SyncEdits | null = null;
    let measure = measureDub(base, bank, edits);
    for (let step = 0; step < 120; step++) {
      const keys = Array.from({ length: 1 + Math.floor(next() * 3) }, () => bank.lines[Math.floor(next() * bank.lines.length)].key);
      const tried: SyncEdits = { ...(edits ?? {}) };
      for (const key of keys) {
        const line = bank.lines.find((l) => l.key === key)!;
        const part = (id: string, extra: Partial<SyncEditPart> = {}): SyncEditPart => ({ id, start: Math.max(0, line.startSample / RATE + (next() - 0.5) * 3), from: 0, to: line.length / RATE, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, ...extra });
        const how = next();
        if (how < 0.25) delete tried[key];
        else if (how < 0.35) tried[key] = { locked: false, parts: [] };
        else if (how < 0.45) tried[key] = { locked: false, parts: [part('m', { muted: true })] };
        else if (how < 0.6) tried[key] = { locked: false, parts: [part('a'), part('b', { copy: true })] };
        else tried[key] = { locked: false, parts: [part('a', { rate: 1 + next() * 0.1 })] };
      }
      const whole = measureEdits(base, bank, tried);
      const again = remeasureDub(measure, tried, keys);
      assert.deepEqual(again.report.units, whole.units);
      assert.equal(again.report.summary.inSync, whole.summary.inSync);
      assert.equal(again.report.summary.overlaps, whole.summary.overlaps);
      // Some tries are kept, some let go, as Auto-fix does.
      if (next() < 0.6) {
        edits = tried;
        measure = again;
      }
    }
  }
});

test('an answer from the Worker is the one the page would have worked out, with the project\'s own lines in it', () => {
  let withTakes = 0;
  for (const seed of [5, 6, 7]) {
    const state = dub(60, seed);
    const here = autoDirect(state, DEFAULT_AUTO_FIX_LIMITS);
    // As it goes: the project is copied to the Worker, the answer copied back.
    const there = structuredClone(state);
    const back = unpackAutoFix(state, structuredClone(packAutoFix(there, autoDirect(there, DEFAULT_AUTO_FIX_LIMITS))));
    back.outcome.at = here.outcome.at;
    assert.deepEqual(back, here);
    assert.ok(here.updates && here.outcome.changes.length > 0);
    const played = new Set(here.outcome.changes.filter((c) => c.takeId).map((c) => c.key));
    withTakes += played.size;
    back.updates!.syncBank.lines.forEach((line, i) => assert.equal(line === state.syncBank.lines[i], !played.has(line.key)));
    if (played.size === 0) assert.equal(back.updates!.syncBank, state.syncBank);
  }
  assert.ok(withTakes > 0);
});

test('a dub Auto-fix changes nothing in comes back as nothing to put in', () => {
  const state = dub(1, 1);
  const back = unpackAutoFix(state, structuredClone(packAutoFix(state, autoDirect(state))));
  assert.equal(back.updates, null);
});

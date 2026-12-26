import test from 'node:test';
import assert from 'node:assert/strict';
import { autoDirect, autoFixLimitsOf, closeUpParts, DEFAULT_AUTO_FIX_LIMITS, lineBadness, partJoinKinds, pauseRoom, sameWords, shiftParts } from './autoDirector.ts';
import { isAutoEdit, measureEdits, partEnd, partsOf, rebaseEdits, spokenSpan, type SyncBank, type SyncBankLine } from './syncEditModel.ts';
import type { SyncTake, SyncTakes } from './syncTakes.ts';
import type { SyncReport, SyncUnitReport } from './syncService.ts';

const RATE = 1000;
const WORDS = 'सूरज ढलने से पहले हमें निकलना होगा।';

/** A placed line whose first word is at `first` and whose words take `speech` seconds, with 0.1 s of silence either side. */
const line = (key: string, first: number, speech: number, extra: Partial<SyncBankLine> = {}): SyncBankLine => ({
  key,
  speaker: 'A',
  bankStart: 0,
  length: Math.round((speech + 0.2) * RATE),
  startSample: Math.round((first - 0.1) * RATE),
  lead: 0.1,
  speech,
  gain: 1,
  hash: `h${key}`,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: false,
  ...extra,
});

const unit = (key: string, srcStart: number, srcEnd: number, extra: Partial<SyncUnitReport> = {}): SyncUnitReport =>
  ({
    index: 0,
    key,
    cueIds: [key],
    speaker: null,
    text: WORDS,
    sourceText: '',
    srcStart,
    srcEnd,
    placedStart: null,
    placedEnd: null,
    offset: null,
    overrun: null,
    inSync: false,
    silent: false,
    exceeded: false,
    exceededBy: 0,
    short: false,
    shortBy: 0,
    speech: srcEnd - srcStart,
    targetChars: null,
    suggestion: null,
    pauseTrimmed: 0,
    joinAfter: -999,
    tightJoin: false,
    ...extra,
  }) as SyncUnitReport;

/** The project as Sync left it: each line measured where its words are, as Sync measures it. */
const project = (lines: SyncBankLine[], units: SyncUnitReport[]) => {
  const bank: SyncBank = { bankId: 'b', sampleRate: RATE, float: false, lines, speakerGains: {} };
  const raw = {
    precision: 'phrase',
    join: { flagJoin: 0.15, maxLateStart: 0.25 },
    tolerance: 0.15,
    duration: 30,
    summary: { lines: units.length, inSync: 0, overlaps: 0, exceeded: 0, short: 0, late: 0, silent: 0, tightJoins: 0, medianError: 0, p90Error: 0, maxError: 0 },
    units: units.map((u, index) => ({ ...u, index })),
  } as unknown as SyncReport;
  const report = measureEdits(raw, bank, null, units.map((u) => u.key));
  return { syncBank: bank, syncBaseReport: report, syncEdits: null, syncTakes: null };
};

const take = (id: string, speech: number, text = WORDS, extra: Partial<SyncTake> = {}): SyncTake => ({
  id,
  kind: 'line',
  bankStart: 50_000,
  length: Math.round((speech + 0.2) * RATE),
  lead: 0.1,
  speech,
  gain: 1,
  hash: `t${id}`,
  cutOff: false,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  text,
  ...extra,
});

const unitOf = (report: SyncReport, key: string) => report.units.find((u) => u.key === key)!;

test('the words lock looks past tags, pause marks and punctuation, and nothing else', () => {
  assert.equal(sameWords('[calm] सूरज ढलने से पहले [pause 0.4s] हमें निकलना होगा', WORDS), true);
  assert.equal(sameWords('सूरज ढलने से पहले, हमें निकलना होगा!', WORDS), true);
  assert.equal(sameWords('सूरज डूबने से पहले हमें निकलना होगा।', WORDS), false);
  assert.equal(sameWords('सूरज ढलने से पहले हमें निकलना', WORDS), false);
  assert.equal(sameWords('', ''), false);
});

test('the limits are taken only from the choices offered', () => {
  assert.deepEqual(autoFixLimitsOf(null), DEFAULT_AUTO_FIX_LIMITS);
  assert.deepEqual(autoFixLimitsOf({ autoFixMove: 0.35, autoFixStretch: 0.03 }), { maxMove: 0.35, maxStretch: 0.03 });
  assert.deepEqual(autoFixLimitsOf({ autoFixMove: 9, autoFixStretch: 0.5 }), DEFAULT_AUTO_FIX_LIMITS);
});

test('a stretch keeps the first word where it is and scales the rest about it', () => {
  const l = line('1', 2, 1);
  const parts = partsOf(null, l, RATE);
  const span = spokenSpan(l, shiftParts(parts, 2, 0, 1.25))!;
  assert.ok(Math.abs(span.start - 2) < 1e-9);
  assert.ok(Math.abs(span.end - 2.8) < 1e-9);
  const moved = spokenSpan(l, shiftParts(parts, 2, -0.2, 1))!;
  assert.ok(Math.abs(moved.start - 1.8) < 1e-9);
});

test('a late line moves into the silence before it, and only as far as it needs', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.9, 1.3), line('3', 6, 1.8)],
    [unit('1', 1, 3), unit('2', 3.6, 5), unit('3', 6, 8)]
  );
  assert.equal(unitOf(state.syncBaseReport, '2').inSync, false);
  const { outcome, updates } = autoDirect(state);
  assert.ok(updates);
  const fixed = unitOf(updates.syncReport, '2');
  assert.equal(fixed.inSync, true);
  assert.ok(Math.abs(fixed.offset!) < 0.15);
  const [change] = outcome.changes;
  assert.equal(change.key, '2');
  assert.equal(change.kind, 'move');
  assert.ok(change.move! < 0 && change.move! >= -0.25, `moved ${change.move}`);
  // The smallest move that does it: in sync with a little room, not the whole way back.
  assert.ok(change.move! > -0.25);
  assert.equal(outcome.inSyncAfter, 3);
  assert.equal(outcome.left.length, 0);
  assert.equal(updates.syncReport.summary.overlaps, 0);
});

test('Fit to the voice\'s speed lets a long line play up to 1.15× faster, never slower than before', () => {
  assert.deepEqual(autoFixLimitsOf(null, true), { ...DEFAULT_AUTO_FIX_LIMITS, maxFaster: 0.15 });
  assert.deepEqual(autoFixLimitsOf({ autoFixStretch: 0.03 }, true), { maxMove: 0.25, maxStretch: 0.03 }, 'a limit the user picked stays');
  assert.deepEqual(autoFixLimitsOf({ autoFixStretch: 0 }, true), { maxMove: 0.25, maxStretch: 0 });
  // Line 2 says 2.1 s in the 1.7 s before line 3, and may not move.
  const state = () =>
    project([line('1', 1, 1.9), line('2', 3.6, 2.1), line('3', 5.8, 1.5)], [unit('1', 1, 3), unit('2', 3.6, 5.2), unit('3', 5.3, 7)]);
  const over = (limits: Parameters<typeof autoDirect>[1]) => {
    const { outcome, updates } = autoDirect(state(), limits);
    return { rate: outcome.changes.find((c) => c.key === '2')?.rate ?? 1, over: updates ? (unitOf(updates.syncReport, '2').overrun ?? 0) : Infinity };
  };
  const usual = over({ maxMove: 0, maxStretch: 0.08 });
  const fitted = over({ maxMove: 0, maxStretch: 0.08, maxFaster: 0.15 });
  assert.ok(usual.rate <= 1.08 + 1e-9, `rate ${usual.rate}`);
  assert.ok(fitted.rate > 1.08 && fitted.rate <= 1.15 + 1e-9, `rate ${fitted.rate}`);
  assert.ok(fitted.over < usual.over, `${fitted.over} < ${usual.over}`);
});

test('a line too long for its slot is stretched a little, pitch kept, when it may not move', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.6, 1.9), line('3', 5.8, 1.5)],
    [unit('1', 1, 3), unit('2', 3.6, 5.2), unit('3', 5.3, 7)]
  );
  const { outcome, updates } = autoDirect(state, { maxMove: 0, maxStretch: 0.05 });
  assert.ok(updates);
  const change = outcome.changes.find((c) => c.key === '2')!;
  assert.equal(change.kind, 'stretch');
  assert.ok(change.rate! > 1 && change.rate! <= 1.05, `rate ${change.rate}`);
  assert.ok((unitOf(updates.syncReport, '2').overrun ?? 0) <= 0.15);
  // Line 3 starts 0.5 s late and may not move: it is left for the user, with why.
  const left = outcome.left.find((l) => l.key === '3')!;
  assert.equal(left.reason, 'off_sync');
});

test('a fix never crowds the line before it or plays over it', () => {
  const state = project(
    [line('1', 1, 2.6), line('2', 3.9, 1.3), line('3', 6.5, 1.5)],
    [unit('1', 1, 3.6), unit('2', 3.4, 5), unit('3', 6.5, 8)]
  );
  const { outcome, updates } = autoDirect(state);
  const after = updates?.syncReport ?? state.syncBaseReport;
  const first = unitOf(after, '1');
  assert.ok(first.joinAfter === null || first.joinAfter >= 0.15, `join ${first.joinAfter}`);
  assert.equal(after.summary.overlaps, 0);
  const l1 = after === state.syncBaseReport ? state.syncBank.lines[0] : updates!.syncBank.lines[0];
  const p1 = partsOf(updates?.syncEdits ?? null, l1, RATE);
  const p2 = partsOf(updates?.syncEdits ?? null, (updates?.syncBank ?? state.syncBank).lines[1], RATE);
  assert.ok(p2[0].start >= partEnd(p1[p1.length - 1]) - 1e-9);
  // Line 1 gives up a little so line 2 can start near its own time: both fit now.
  assert.ok(unitOf(after, '1').inSync && unitOf(after, '2').inSync);
  assert.deepEqual(outcome.left, []);
});

test('a line the user placed by hand is theirs: left alone, said why', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.9, 1.3), line('3', 6, 1.8)],
    [unit('1', 1, 3), unit('2', 3.6, 5), unit('3', 6, 8)]
  );
  const edits = { '2': { locked: false, parts: partsOf(null, state.syncBank.lines[1], RATE) } };
  const { outcome, updates } = autoDirect({ ...state, syncEdits: edits });
  assert.equal(updates, null);
  assert.equal(outcome.left[0].reason, 'by_hand');
});

test('a line changed since Sync is left for Dub & sync', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.9, 1.3), line('3', 6, 1.8)],
    [unit('1', 1, 3), unit('2', 3.6, 5), unit('3', 6, 8)]
  );
  const { outcome, updates } = autoDirect({ ...state, syncPendingLines: ['2'] });
  assert.equal(updates, null);
  assert.equal(outcome.left[0].reason, 'changed');
});

test('a take that fits is played only when its words are the line’s own', () => {
  const lines = [line('1', 1, 1.9), line('2', 3.6, 2.4), line('3', 6.3, 1.5)];
  const state = project(lines, [unit('1', 1, 3), unit('2', 3.6, 5.3), unit('3', 5.4, 8)]);
  const sync = { ...take('sync', 2.4), kind: 'sync' as const, bankStart: 0 };
  const other = take('t2', 1.4, 'सूरज डूबने से पहले चलो।');
  const same = take('t3', 1.6, WORDS, { spoken: `${WORDS.replace('हमें', '[pause 0.2s] हमें')}`, direction: 'faster' });
  const takes: SyncTakes = { '2': { takes: [sync, other, same], active: 'sync' } };
  const { outcome, updates } = autoDirect({ ...state, syncTakes: takes, syncEdits: null }, { maxMove: 0, maxStretch: 0 });
  assert.ok(updates);
  assert.equal(updates.syncTakes?.['2'].active, 't3');
  const change = outcome.changes.find((c) => c.key === '2')!;
  assert.equal(change.kind, 'take');
  assert.equal(change.takeNumber, 3);
  assert.ok(outcome.log.some((entry) => entry.key === '2' && /Take 2 says other words/.test(entry.text)));
  assert.equal(updates.syncReport.units[1].text, WORDS);
});

test('a take the user picked stays, even when another fits better', () => {
  const lines = [line('1', 1, 1.9), line('2', 3.6, 2.4), line('3', 6.3, 1.5)];
  const state = project(lines, [unit('1', 1, 3), unit('2', 3.6, 5.3), unit('3', 5.4, 8)]);
  const sync = { ...take('sync', 1.6), kind: 'sync' as const, bankStart: 0 };
  const picked = take('t2', 2.4);
  const takes: SyncTakes = { '2': { takes: [sync, picked], active: 't2' } };
  const { updates } = autoDirect({ ...state, syncTakes: takes }, { maxMove: 0, maxStretch: 0 });
  assert.equal(updates, null);
});

test('a line still too long is left for the user with Sync’s suggestion shown, never used', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.6, 3), line('3', 5.6, 1.5)],
    [unit('1', 1, 3), unit('2', 3.6, 5.2, { suggestion: 'छोटा वाक्य' }), unit('3', 5.6, 7.5)]
  );
  const { outcome } = autoDirect(state);
  const left = outcome.left.find((l) => l.key === '2')!;
  assert.equal(left.reason, 'too_long');
  assert.equal(left.suggestion, 'छोटा वाक्य');
  assert.match(left.why, /never changes words/);
});

test('a line in sync has no error; one late or over has some', () => {
  const report = { tolerance: 0.15, join: { flagJoin: 0.15 } } as SyncReport;
  assert.equal(lineBadness(unit('1', 1, 2, { offset: 0.1, overrun: 0, joinAfter: 0.5 }), report), 0);
  assert.ok(lineBadness(unit('1', 1, 2, { offset: 0.4, overrun: 0, joinAfter: 0.5 }), report) > 0.2);
  assert.ok(lineBadness(unit('1', 1, 2, { offset: 0, overrun: 0.5, joinAfter: 0.5 }), report) > 0.3);
  assert.equal(lineBadness(unit('1', 1, 2, { silent: true }), report), 10);
});

/**
 * A line Chunk sync placed in two chunks, `gap` seconds of silence between
 * them on the timeline (Sync's, to meet the original's pause), after the word
 * `joinWord`: its first word at 3.6, its last word ending at 5.3 + 1.2 + (gap - 0.6).
 */
const chunked = (gap: number, joinWord = 'दो,', nextSrc = 6.2) => {
  const text = `एक ${joinWord} तीन चार`;
  const l = line('2', 3.6, 2.6, {
    length: 3000,
    startSample: 3500,
    chunks: [
      { from: 0, to: 1200, startSample: 3500 },
      { from: 1500, to: 3000, startSample: 3500 + 1200 + Math.round(gap * RATE) },
    ],
  });
  const readWords: [string, number, number][] = [
    ['एक', 0.1, 0.5],
    [joinWord.replace(/[,।]/g, ''), 0.6, 1.1],
    ['तीन', 1.6, 2.0],
    ['चार', 2.1, 2.7],
  ];
  const state = project(
    [line('1', 1, 1.9), l, line('3', 6.9, 1)],
    [unit('1', 1, 3), unit('2', 3.6, 6.2, { text, readWords } as Partial<SyncUnitReport>), unit('3', nextSrc, 7.2)]
  );
  return { state, l, text };
};

const gapOf = (parts: { start: number; from: number; to: number; rate: number }[]) => {
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  return sorted[1].start - partEnd(sorted[0] as never);
};

test('each join between a line’s chunks is read from its words: a comma, a sentence end, or a stop when unknown', () => {
  const { state, l } = chunked(0.6);
  const parts = partsOf(null, l, RATE);
  assert.deepEqual(partJoinKinds(l, unitOf(state.syncBaseReport, '2'), parts, RATE), ['comma']);
  const stop = chunked(0.6, 'दो।');
  assert.deepEqual(partJoinKinds(stop.l, unitOf(stop.state.syncBaseReport, '2'), partsOf(null, stop.l, RATE), RATE), ['stop']);
  // Words that don't pair with the text: the longest pause is kept.
  assert.deepEqual(partJoinKinds(l, { ...unitOf(state.syncBaseReport, '2'), readWords: [] }, parts, RATE), ['stop']);
});

test('closing up a pause never goes under what the script wants there, and the first chunk stays', () => {
  const { l } = chunked(0.6);
  const parts = partsOf(null, l, RATE);
  const join = { wordGap: 0.12, commaGap: 0.18, stopGap: 0.25, leadPad: 0.01, trailPad: 0.02 } as unknown as SyncReport['join'];
  const [comma] = pauseRoom(parts, ['comma'], join);
  assert.ok(Math.abs(comma - (0.6 - 0.15)) < 1e-9);
  const [stop] = pauseRoom(parts, ['stop'], join);
  assert.ok(Math.abs(stop - (0.6 - 0.22)) < 1e-9);
  const all = closeUpParts(parts, [comma], 10);
  assert.equal(all[0].start, parts[0].start);
  assert.ok(Math.abs(gapOf(all) - 0.15) < 1e-9);
  // A join already at its floor has nothing to give.
  assert.deepEqual(pauseRoom(closeUpParts(parts, [comma], comma), ['comma'], join).map((r) => Math.round(r * 1e6)), [0]);
});

test('a line too long because of the silence Sync added inside it gets that silence back, before any move or stretch', () => {
  const { state } = chunked(0.6);
  assert.ok((unitOf(state.syncBaseReport, '2').overrun ?? 0) > 0.15);
  const { outcome, updates } = autoDirect(state, { maxMove: 0, maxStretch: 0 });
  assert.ok(updates);
  const change = outcome.changes.find((c) => c.key === '2')!;
  assert.equal(change.kind, 'pauses');
  assert.ok(change.closed! > 0 && change.closed! <= 0.45, `closed ${change.closed}`);
  assert.ok((unitOf(updates.syncReport, '2').overrun ?? 0) <= 0.15);
  const gap = gapOf(updates.syncEdits!['2'].parts);
  assert.ok(gap >= 0.15 - 1e-9, `pause left ${gap}`);
  // Its first word stays where it was.
  assert.ok(Math.abs(unitOf(updates.syncReport, '2').placedStart! - 3.6) < 1e-6);
  // The words are what they were: only silence went.
  assert.equal(unitOf(updates.syncReport, '2').text, unitOf(state.syncBaseReport, '2').text);
});

test('a sentence end keeps its pause: when that is all the room there is, the line is left for the user', () => {
  // Its last word ends at 6.16, 0.26 s into the next line; the sentence end has only 0.04 s over its pause to give.
  const { state } = chunked(0.26, 'दो।', 5.9);
  const { outcome, updates } = autoDirect(state, { maxMove: 0, maxStretch: 0 });
  const after = updates?.syncEdits?.['2']?.parts ?? partsOf(null, state.syncBank.lines[1], RATE);
  assert.ok(gapOf(after) >= 0.22 - 1e-9);
  assert.equal(outcome.left.find((l) => l.key === '2')?.reason, 'too_long');
});

test('a later pass uses the room a fix after it made', () => {
  // Both lines start 0.3 s early, right after each other: line 1 can only move later once line 2 has.
  const state = project(
    [line('1', 0.7, 1), line('2', 1.9, 1), line('3', 4, 1)],
    [unit('1', 1, 2), unit('2', 2.2, 3.2), unit('3', 4, 5)]
  );
  const { outcome, updates } = autoDirect(state);
  assert.ok(updates);
  assert.equal(unitOf(updates.syncReport, '1').inSync, true);
  assert.equal(unitOf(updates.syncReport, '2').inSync, true);
  assert.equal(outcome.left.length, 0);
  // Each line's change is said once, measured from where Sync put it.
  assert.equal(outcome.changes.filter((c) => c.key === '1').length, 1);
  assert.ok(outcome.changes.find((c) => c.key === '1')!.move! > 0.15);
});

test('a late line with no room before it gets room from the line before, which still fits after', () => {
  // Line 2 starts 0.35 s late, and line 1's tail touches it: line 2 can't move at all on its own.
  const state = project(
    [line('1', 1, 2.15), line('2', 3.35, 1), line('3', 6, 1)],
    [unit('1', 1, 3.2), unit('2', 3, 4.2), unit('3', 6, 7)]
  );
  assert.equal(unitOf(state.syncBaseReport, '1').inSync, true);
  const { outcome, updates } = autoDirect(state);
  assert.ok(updates);
  assert.equal(unitOf(updates.syncReport, '1').inSync, true);
  assert.equal(unitOf(updates.syncReport, '2').inSync, true);
  assert.equal(updates.syncReport.summary.overlaps, 0);
  assert.ok(outcome.log.some((entry) => entry.key === '1' && /to make room for line 2/.test(entry.text)));
  assert.ok(outcome.changes.some((c) => c.key === '1'));
});

test('after retakes: a take that sounds unlike the line is never played, a fitting one is, and an earlier run’s move is not the user’s', () => {
  const lines = [line('1', 1, 1.9), line('2', 3.6, 2.4), line('3', 6.3, 1.5)];
  const state = project(lines, [unit('1', 1, 3), unit('2', 3.6, 5.3), unit('3', 5.4, 8)]);
  const sync = { ...take('sync', 2.4), kind: 'sync' as const, bankStart: 0 };
  const loud = take('r1', 1.5, WORDS, { direction: 'faster' });
  const fits = take('r2', 1.6, WORDS, { direction: 'faster' });
  const takes: SyncTakes = { '2': { takes: [sync, loud, fits], active: 'sync' } };
  // An earlier Auto-fix run moved line 2 a little; that edit is Auto-fix's own.
  const moved = { '2': { locked: false, parts: shiftParts(partsOf(null, lines[1], RATE), 3.6, -0.05, 1) } };
  const { outcome, updates } = autoDirect(
    { ...state, syncEdits: moved, syncTakes: takes, ownEdits: ['2'], origin: { '2': partsOf(null, lines[1], RATE) }, rejectedTakes: ['r1'], retaken: { '2': 2 } },
    { maxMove: 0, maxStretch: 0 }
  );
  assert.ok(updates);
  assert.equal(updates.syncTakes?.['2'].active, 'r2');
  assert.equal(outcome.left.find((l) => l.key === '2'), undefined);
});

test('a line read again that still doesn’t fit says so, and one held back by the ceiling says that', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.6, 3), line('3', 5.6, 1.5), line('4', 8.6, 1)],
    [unit('1', 1, 3), unit('2', 3.6, 5.2), unit('3', 5.6, 7.5), unit('4', 7.6, 10.6)]
  );
  const { outcome } = autoDirect({ ...state, retaken: { '2': 2 }, held: ['4'] });
  assert.match(outcome.left.find((l) => l.key === '2')!.why, /^Read again 2 times in the same words, and no take fits yet\. It needs fewer words/);
  assert.match(outcome.left.find((l) => l.key === '4')!.why, /credit ceiling/);
});

test('a second run counts its limits from where Sync put the line, so moves never add up past them', () => {
  const lines = [line('1', 1, 1.9), line('2', 4.1, 1), line('3', 7, 1)];
  // Late at its start and early at its end: Sync set it between the two, so it may only move by the limit.
  const state = project(lines, [unit('1', 1, 3), unit('2', 3.6, 5.6), unit('3', 7, 8)]);
  const first = autoDirect(state);
  assert.ok(first.updates);
  const moved = first.outcome.changes.find((c) => c.key === '2')!;
  assert.ok(Math.abs(moved.move! + 0.25) < 1e-9, `moved ${moved.move}`);
  const again = autoDirect({ ...first.updates, ownEdits: ['2'], origin: { '2': partsOf(null, lines[1], RATE) } });
  const span = spokenSpan(lines[1], partsOf(again.updates?.syncEdits ?? first.updates.syncEdits, lines[1], RATE))!;
  assert.ok(span.start >= 4.1 - 0.25 - 1e-9, `first word at ${span.start}`);
  assert.equal(again.outcome.left.find((l) => l.key === '2')?.reason, 'off_sync');
});

test('the strip has every line where the original says it, as it sat before and after', () => {
  const state = project(
    [line('1', 1, 1.9), line('2', 3.9, 1.3), line('3', 6, 1.8)],
    [unit('1', 1, 3), unit('2', 3.6, 5), unit('3', 6, 8)]
  );
  const { outcome } = autoDirect(state);
  assert.deepEqual(
    outcome.strip?.map((l) => [l.key, l.start, l.end, l.before, l.after]),
    [
      ['1', 1, 3, 'ok', 'ok'],
      ['2', 3.6, 5, 'off', 'ok'],
      ['3', 6, 8, 'ok', 'ok'],
    ]
  );
});

test('one long line no longer makes the lines after it late: each goes back to its own time, past the move limit', () => {
  const jam = (speech: number) =>
    project(
      [line('1', 1, speech), line('2', 4.6, 2.2), line('3', 7.1, 2.2), line('4', 9.6, 2.2), line('5', 13, 1)],
      [unit('1', 1, 3.8), unit('2', 4, 6.3), unit('3', 6.5, 8.8), unit('4', 9, 11.3), unit('5', 13, 14)]
    );
  // Line 1 ran long, so Sync put 2, 3 and 4 over half a second late, one against the next.
  const state = jam(3.1);
  assert.equal(state.syncBaseReport.units.filter((u) => (u.offset ?? 0) > 0.25).length, 3);
  const { outcome, updates } = autoDirect(state);
  const after = updates!.syncReport;
  for (const key of ['2', '3', '4']) assert.ok(Math.abs(unitOf(after, key).offset!) <= 0.15, `line ${key} off ${unitOf(after, key).offset}`);
  assert.equal(after.summary.overlaps, 0);
  assert.ok(outcome.changes.find((c) => c.key === '4')!.move! < -0.25);
  // Line 5 was in its place: nothing touched it.
  assert.equal(updates!.syncEdits!['5'], undefined);
  // Too long to fit within the limits: the line after it stays a little late, and the lateness stops there.
  const far = autoDirect(jam(3.35)).updates!.syncReport;
  assert.ok(unitOf(far, '2').offset! < 0.6);
  for (const key of ['3', '4']) assert.ok(Math.abs(unitOf(far, key).offset!) <= 0.15, `line ${key} off ${unitOf(far, key).offset}`);
});

test('a whole line that sits late goes back, even alone; one Sync set between a late start and an early end stays near', () => {
  const alone = (srcEnd: number) => autoDirect(project([line('1', 1, 1.9), line('2', 5, 1), line('3', 9, 1)], [unit('1', 1, 3), unit('2', 4, srcEnd), unit('3', 9, 10)]));
  assert.ok(Math.abs(unitOf(alone(5).updates!.syncReport, '2').offset!) <= 0.15);
  assert.ok(Math.abs(unitOf(alone(7).updates!.syncReport, '2').placedStart! - 4.75) < 1e-6);
});

test('a line held by the user is a wall: the lines around it never move into it', () => {
  const lines = [line('1', 1, 3.35), line('2', 4.6, 2.2), line('3', 7.1, 2.2)];
  const state = project(lines, [unit('1', 1, 3.8), unit('2', 4, 6.3), unit('3', 6.5, 8.8)]);
  const { updates } = autoDirect({ ...state, syncEdits: { '2': { locked: true, parts: partsOf(null, lines[1], RATE) } } });
  const edits = updates?.syncEdits ?? null;
  assert.ok(partEnd(partsOf(edits, lines[0], RATE)[0]) <= 4.5 + 1e-9);
  assert.ok(partsOf(edits, lines[2], RATE)[0].start >= 6.9 - 1e-9);
});

test('a line already read faster before the dub is stretched no further than still sounds natural', () => {
  const at = (stretched?: number) => autoDirect(project([line('1', 1, 3.05), line('2', 4.3, 2)], [unit('1', 1, 3.9, stretched ? { stretched } : {}), unit('2', 4, 6)]), { maxMove: 0.1, maxStretch: 0.08 });
  const rateOf = (r: ReturnType<typeof autoDirect>) => r.updates?.syncEdits?.['1']?.parts[0].rate ?? 1;
  assert.ok(rateOf(at(1.15)) <= 1);
  assert.ok(rateOf(at(1.1)) <= 1.041);
});

test('what Auto-fix placed is not the user’s until they change it, and a run after a restart starts from Sync’s place', () => {
  const state = project([line('1', 1, 1.9), line('2', 5, 1), line('3', 9, 1)], [unit('1', 1, 3), unit('2', 4, 5), unit('3', 9, 10)]);
  const { updates } = autoDirect(state);
  const edit = updates!.syncEdits!['2'];
  assert.ok(isAutoEdit(edit));
  assert.ok(!isAutoEdit({ ...edit, locked: true }));
  assert.ok(!isAutoEdit({ ...edit, parts: edit.parts.map((p) => ({ ...p, start: p.start + 0.05 })) }));
  // Held for Sync changed lines only, then let go: still Auto-fix's.
  const held = rebaseEdits({ '2': { ...edit, locked: true } }, state.syncBank, { ...state.syncBank, lines: state.syncBank.lines.map((l) => ({ ...l, locked: true })) });
  assert.ok(isAutoEdit({ ...held.edits['2'], locked: false }));
  const again = autoDirect({ ...updates!, syncEdits: updates!.syncEdits });
  assert.equal(again.outcome.left.length, 0);
  assert.equal(again.updates, null);
});

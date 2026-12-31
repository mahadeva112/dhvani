import test from 'node:test';
import assert from 'node:assert/strict';
import { cameOutWorse, changeSyncSettings, measureSettled, needsPlacing, syncSettingsForAi, voicesAnew } from './agentSync.ts';
import { accessRefusal } from './appBridge.ts';
import { syncJoinPreset } from './syncPresets.ts';
import type { SyncDrift, SyncOptions } from './syncService';
import type { AudioSegment } from '../types';

const options = (extra: Partial<SyncOptions> = {}) => ({ voicing: 'lines', precision: 'phrase', preset: 'natural', screen: 'any', join: syncJoinPreset('natural'), suggest: false, suggestLonger: false, matchLoudness: false, ...extra }) as SyncOptions;

test('a preset goes in first and single settings on top of it, as Custom, so Sync leaves them alone', () => {
  const made = changeSyncSettings(options(), { preset: 'short', join: { preserveLongPauses: true, protectedPause: 0.6, sourceCutMaxInsert: 4 } });
  assert.equal(made.options.preset, 'custom');
  assert.equal(made.options.join.minGap, syncJoinPreset('short').minGap);
  assert.deepEqual([made.options.join.preserveLongPauses, made.options.join.protectedPause, made.options.join.sourceCutMaxInsert], [true, 0.6, 1]);
  assert.deepEqual(made.clamped, ['sourceCutMaxInsert']);
  // What it returns is enough to put everything back.
  const back = changeSyncSettings(made.options, { join: Object.fromEntries(made.changes.filter((c) => c.key in made.options.join).map((c) => [c.key, c.from])) as Record<string, unknown> });
  assert.deepEqual(back.options.join, options().join);
});

test('a preset alone is that preset, picked by hand, and never turns on paid reads or off the user\'s', () => {
  const join = { ...syncJoinPreset('natural'), bestTakes: 'ask' as const };
  const made = changeSyncSettings(options({ join }), { preset: 'vlong' });
  assert.deepEqual([made.options.preset, made.options.lengthAuto, made.options.join.bestTakes], ['vlong', false, 'ask']);
});

test('what is not a setting, or would cost credits by itself, is an error', () => {
  const put = (join: Record<string, unknown>) => () => changeSyncSettings(options(), { join });
  assert.throws(put({ speedFit: 'auto' }), /credits/);
  assert.throws(put({ bestTakes: true }), /credits/);
  assert.throws(put({ minGapp: 0.2 }), /Not a sync setting: minGapp/);
  assert.throws(put({ minGap: 'wide' }), /number from/);
  assert.throws(put({ chunkSync: 1 }), /true or false/);
  assert.throws(() => changeSyncSettings(options(), { preset: 'tight' }), /preset is one of/);
  assert.throws(() => changeSyncSettings(options(), { autofix: true }), /Not a sync setting: autofix/);
  assert.deepEqual(changeSyncSettings(options(), {}).changes, []);
  assert.ok(!('speedFit' in syncSettingsForAi(options()).ranges));
});

test('lines joined differently are voiced again on a line by line dub, and cut again from one continuous read', () => {
  const seg = (id: number, startTime: number, endTime: number, textTarget: string) => ({ id: String(id), startTime, endTime, textTarget, speaker: 'A' }) as unknown as AudioSegment;
  const segments = [seg(1, 0, 2, 'एक दो,'), seg(2, 2.8, 4, 'तीन चार।')];
  const guarded = (extra: Partial<SyncOptions>) => changeSyncSettings(options(extra), { join: { preserveLongPauses: true, protectedPause: 0.6 } }).options;
  assert.equal(voicesAnew(segments, options(), guarded({}))?.lines, 2);
  assert.equal(voicesAnew(segments, options({ voicing: 'continuous' }), guarded({ voicing: 'continuous' })), null);
  assert.equal(voicesAnew(segments, options(), options({ voicing: 'continuous' }))?.lines, 2);
});

test('a dub placed for real that is clearly worse than before is known as such', () => {
  const drift = (extra: Partial<SyncDrift> = {}) => ({ cues: 400, timed: 400, untimed: 0, onTime: 300, median: 0.1, p90: 1, max: 3, overHalf: 60, overOne: 40, overTwo: 20, cost: 0.4, ...extra }) as SyncDrift;
  assert.equal(cameOutWorse(drift(), drift({ cost: 0.2, overTwo: 5 })), false);
  assert.equal(cameOutWorse(drift(), drift({ cost: 0.5 })), true);
  assert.equal(cameOutWorse(drift(), drift({ cost: 0.3, overTwo: 30 })), true);
  assert.equal(cameOutWorse(drift(), undefined), true);
});

test('with Look only, an AI app may measure but not set, divide or place', () => {
  for (const [tool, args] of [['sync_settings', { set: {} }], ['tune_sync', { apply: true }], ['tune_sync', { refresh: true }], ['balance_lines', { apply: true }]] as const) assert.ok(accessRefusal('read', tool, args), tool);
  for (const tool of ['sync_settings', 'tune_sync', 'balance_lines']) assert.equal(accessRefusal('read', tool, {}), null);
});

test('Best sync measures again when a line is held elsewhere meanwhile, and gives up rather than place what it did not measure', async () => {
  let held = { a: 1 };
  const measured: number[] = [];
  const run = (moves: number[], extra: { done?: () => boolean; stillFree?: () => void } = {}) => {
    measured.length = 0;
    held = { a: 1 };
    return measureSettled({
      held: () => ({ ...held }),
      look: async (at: { a: number }) => {
        measured.push(at.a);
        // The user moves the line while it is measured.
        const next = moves.shift();
        if (next !== undefined) held = { a: next };
        return at.a;
      },
      stillFree: extra.stillFree ?? (() => {}),
      done: extra.done ?? (() => false),
    });
  };
  assert.equal(await run([]), 1);
  assert.deepEqual(measured, [1]);
  assert.equal(await run([2]), 2, 'what comes back was measured with the line where it is now');
  assert.deepEqual(measured, [1, 2]);
  await assert.rejects(run([2, 3, 4, 5]), /moved or locked each time/);
  assert.equal(measured.length, 3);
  await assert.rejects(run([], { stillFree: () => { throw new Error('placed by hand'); } }), /placed by hand/);
  // Only looking: nothing is placed, so once is enough.
  assert.equal(await run([2], { done: () => true }), 1);
});

test('a dub the server can not measure as it is has to be placed again first', () => {
  assert.equal(needsPlacing({ code: 'sync_run_missing' }), true);
  assert.equal(needsPlacing({ code: 'sync_run_old' }), true);
  assert.equal(needsPlacing(new Error('no')), false);
  assert.equal(needsPlacing(null), false);
});

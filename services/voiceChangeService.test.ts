import test from 'node:test';
import assert from 'node:assert/strict';
import { effectOnLines, keepCheckedLines, linesOutOfVoice, onlySomeIn, putChangedLines, putLinesBack, samplesToWav, speakersOf, takeBefore, takeToChange, voiceChangeCredits, voiceLines, type ChangedLine, type ChangedVoices } from './voiceChangeService.ts';
import { takeSamples } from './autoRetake.ts';
import { syncTakeOf, type SyncTake, type SyncTakes } from './syncTakes.ts';
import type { SyncBank, SyncBankLine, SyncEdits } from './syncEditModel.ts';
import type { SyncReport, SyncUnitReport } from './syncService.ts';

const RATE = 8000;
const LONG = 4000;
const said = (n: number) => Float32Array.from({ length: LONG }, (_, i) => Math.round(3000 * Math.sin(i * (0.05 + n * 0.02))) / 32768);
const line = (n: number, speaker = 'A'): SyncBankLine => ({ key: `k${n}`, speaker, bankStart: n * LONG, length: LONG, startSample: n * 8000, lead: 0.05, speech: 0.4, gain: 1, hash: `h${n}`, cuts: [], crossfade: 0, dropped: 0, locked: false });
const lines = [line(0), line(1), line(2, 'B')];
const bank: SyncBank = { bankId: 'first', sampleRate: RATE, float: false, lines, speakerGains: {} };
const bankBlob = samplesToWav(Float32Array.from([0, 1, 2].flatMap((n) => [...said(n)])), RATE, false);
const unit = (n: number, extra: Partial<SyncUnitReport> = {}) => ({ key: `k${n}`, index: n, text: `one two${n}`, silent: false, ...extra }) as SyncUnitReport;
const report = { units: [unit(0), unit(1), unit(2)] } as unknown as SyncReport;
const send = async () => null;

const change = async (keys: string[], effect: 'studio' | 'robot', state: { bank: SyncBank; bankBlob: Blob; takes: SyncTakes | null }) => {
  let now = state;
  const states: string[] = [];
  const result = await effectOnLines(
    { ...state, report, lines: state.bank.lines.filter((l) => keys.includes(l.key)), effect },
    {
      onLine: (key, p) => states.push(`${key} ${p.state}`),
      commit: async (changed) => {
        const put = await putChangedLines({ ...now, report, changed }, { send });
        now = put;
      },
    }
  );
  return { result, states, now };
};

test('an effect goes on the lines asked for, each as long as before and where it was, and the old voice comes back', async () => {
  const { result, states, now } = await change(['k0', 'k2'], 'robot', { bank, bankBlob, takes: null });
  assert.deepEqual(result, { changed: 2, failed: 0, error: null });
  assert.deepEqual(states, ['k0 changing', 'k0 done', 'k2 changing', 'k2 done']);
  assert.notEqual(now.bank.bankId, 'first');
  now.bank.lines.forEach((l, n) => assert.deepEqual([l.length, l.startSample, l.key], [LONG, n * 8000, `k${n}`]));
  assert.equal(now.bank.lines[1], lines[1], 'a line not asked for is untouched');
  assert.equal(now.bank.lines[0].bankStart, 3 * LONG);
  const list = voiceLines(now.bank, null, now.takes, report);
  assert.deepEqual(list.map((l) => [l.number, l.effect, l.after?.was]), [[1, 'robot', 'h0'], [2, undefined, undefined], [3, 'robot', 'h2']]);
  assert.deepEqual([...(await takeSamples(now.bankBlob, list[0].before, false))], [...said(0)]);

  const back = putLinesBack(now.bank, now.takes, ['k0', 'k1']);
  assert.deepEqual([back.bank.lines[0].bankStart, back.bank.lines[0].hash], [0, 'h0']);
  assert.equal(back.bank.lines[2].bankStart, 4 * LONG, 'the other changed line stays');
  assert.equal(back.takes!.k0.takes.length, 2, 'the changed take is kept');
});

test('another effect goes on the voice, not on the first effect', async () => {
  const first = (await change(['k0'], 'robot', { bank, bankBlob, takes: null })).now;
  const { now } = await change(['k0'], 'studio', first);
  const direct = (await change(['k0'], 'studio', { bank, bankBlob, takes: null })).now;
  const samples = async (s: typeof now) => [...(await takeSamples(s.bankBlob, s.bank.lines[0], false))];
  assert.deepEqual(await samples(now), await samples(direct));
  assert.equal(now.takes!.k0.takes.at(-1)!.was, 'h0');
});

const made = (c: Partial<ChangedLine> & { key: string }): ChangedLine => ({
  wav: samplesToWav(said(9), RATE, false), length: LONG, gain: 1.5, hash: `new-${c.key}`, from: syncTakeOf(lines[Number(c.key[1])], `one two${c.key[1]}`), playedAt: Number(c.key[1]) * LONG, voice: 'Asha', voiceId: 'asha', ...c,
});

test('lines changed while the dub changed are never lost, and never put over something else', async () => {
  const now: SyncBank = { ...bank, lines: [lines[0], { ...lines[1], bankStart: 7 }, { ...lines[2], length: 5 }] };
  const put = await putChangedLines({ bank: now, bankBlob, takes: null, report, changed: [made({ key: 'k0' }), made({ key: 'k1' }), made({ key: 'k2' })] }, { send });
  assert.deepEqual(put.lost, ['k2']);
  assert.equal(put.bank.lines[0].gain, 1.5);
  assert.equal(put.bank.lines[1].bankStart, 7, 'plays what was picked since');
  assert.equal(put.takes!.k1.active, 'sync');
  assert.equal(put.takes!.k1.takes.length, 2, 'its changed take is there to pick');
});

test('a line to check says why, with the word that went missing, until it is kept', async () => {
  const timed = { units: [unit(0, { readWords: [['one', 0.05, 0.2], ['two0', 0.25, 0.45]] } as Partial<SyncUnitReport>), unit(1), unit(2)] } as unknown as SyncReport;
  const put = await putChangedLines({ bank, bankBlob, takes: null, report: timed, changed: [made({ key: 'k0', check: { change: 0.07, missing: [0.24, 0.44] } })] }, { send });
  assert.deepEqual(voiceLines(put.bank, null, put.takes, timed)[0].check, { change: 0.07, missing: [0.24, 0.44], word: 'two0' });
  assert.equal(voiceLines(put.bank, null, keepCheckedLines(put.takes, ['k0']), timed)[0].check, undefined);
});

test('a line is changed again from the voice it was read in, old projects too', () => {
  const sync = syncTakeOf(lines[0], 'x');
  const old: SyncTake = { ...sync, id: 'v1', kind: 'line', bankStart: 9, hash: 'v1', voice: 'Asha', voiceId: 'asha' };
  const next: SyncTake = { ...old, id: 'v2', hash: 'v2', voiceId: 'ravi', was: 'h0' };
  const loud: SyncTake = { ...next, id: 'e1', hash: 'e1', effect: 'studio', was: 'v2' };
  const all = [sync, old, next, loud];
  assert.equal(takeBefore(all, old), sync);
  assert.equal(takeToChange(all, loud), sync);
  assert.equal(takeToChange(all, loud, true), next);
  assert.equal(takeToChange(all, sync), sync);
});

test('a line put back in its old voice stays there after a Sync, and lines never changed are not', async () => {
  const put = await putChangedLines({ bank, bankBlob, takes: null, report, changed: [made({ key: 'k0' })] }, { send });
  const voices: ChangedVoices = { A: { voiceId: 'asha', name: 'Asha', settings: {} as any, over: 'x' } };
  assert.equal(onlySomeIn(put.bank, report, put.takes, 'A', voices.A), true);
  assert.deepEqual(linesOutOfVoice(put.bank, report, put.takes, voices).map((l) => l.key), ['k1']);
  assert.deepEqual(linesOutOfVoice(put.bank, report, put.takes, { A: { ...voices.A, some: true } }), []);
  const back = putLinesBack(put.bank, put.takes, ['k0']);
  assert.deepEqual(linesOutOfVoice(back.bank, report, back.takes, voices).map((l) => l.key), ['k1']);
});

test('one line that fails does not stop the others; several in a row do', async () => {
  const broken = { ...bank, lines: [line(0), line(1), line(2), line(3), line(4), line(5)].map((l) => ({ ...l, speaker: 'A' })) };
  const some = await effectOnLines({ bank: broken, bankBlob, lines: [{ ...line(0), key: 'gone' }, broken.lines[1]], takes: null, report, effect: 'studio' }, { commit: async () => {} });
  assert.deepEqual([some.changed, some.failed], [1, 1]);
  const seen: string[] = [];
  const all = await effectOnLines({ bank: broken, bankBlob, lines: ['a', 'b', 'c', 'd', 'e'].map((key) => ({ ...line(0), key })), takes: null, report, effect: 'studio' }, { commit: async () => {}, onLine: (key, p) => p.state === 'error' && seen.push(key) });
  assert.deepEqual([all.failed, seen], [3, ['a', 'b', 'c']]);
});

test('muted lines are not listed, moved ones where they are now; speakers in order', () => {
  const part = { id: '1', start: 4, from: 0, to: 0.5, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
  const edits = { k0: { locked: false, parts: [{ ...part, muted: true }] }, k1: { locked: false, parts: [part] } } as SyncEdits;
  const list = voiceLines(bank, edits, null, report);
  assert.deepEqual(list.map((l) => [l.key, l.number, l.start]), [['k1', 2, 4], ['k2', 3, 2]]);
  assert.deepEqual(speakersOf(list), [{ name: 'A', lines: 1 }, { name: 'B', lines: 1 }]);
  assert.equal(voiceChangeCredits(90), 1500);
});

test('a short line costs the speech sent around it too; a long one only itself', () => {
  const long = { ...line(1), length: 2 * RATE };
  const list = voiceLines({ ...bank, lines: [line(0), long, line(2, 'B')] }, null, null, report);
  // The short first line goes with 2 s of the next and the silence between; the other speaker has no one beside them.
  assert.deepEqual(list.map((l) => [l.seconds, l.sent]), [[0.5, 0.5 + 0.35 + 2], [2, 2], [0.5, 0.5]]);
});

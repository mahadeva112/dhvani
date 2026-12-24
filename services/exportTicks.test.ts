import assert from 'node:assert/strict';
import test from 'node:test';
import { flipKind, flipPick, forNextTime, keepTicks, picksOf, readTicks, type Ticks } from './exportTicks.ts';

const AUDIO = ['wav', 'mp3', 'stem:Priya', 'stem:Arjun', 'lines'];
const none: Ticks = { on: [], picks: {} };

test('a kind ticked for the first time saves the file most people want', () => {
  assert.deepEqual(picksOf(none, 'audio', AUDIO), ['wav']);
  assert.deepEqual(picksOf(none, 'edl', ['V1', 'V2']), ['V1']);
  // With no WAV in this project, the first there is.
  assert.deepEqual(picksOf(none, 'audio', ['mp3', 'lines']), ['mp3']);
});

test('files are ticked and unticked, and the kind follows', () => {
  let ticks = flipPick(none, 'audio', 'mp3', AUDIO);
  assert.deepEqual(ticks, { on: ['audio'], picks: { audio: ['mp3'] } });
  ticks = flipPick(ticks, 'audio', 'wav', AUDIO);
  assert.deepEqual(ticks.picks.audio, ['wav', 'mp3']);
  ticks = flipPick(flipPick(ticks, 'audio', 'wav', AUDIO), 'audio', 'mp3', AUDIO);
  assert.deepEqual(ticks.on, []);
});

test('ticking a file of a kind that is off saves that file alone', () => {
  const ticks: Ticks = { on: ['video'], picks: { audio: ['wav', 'mp3'] } };
  const next = flipPick(ticks, 'audio', 'lines', AUDIO);
  assert.deepEqual(next, { on: ['video', 'audio'], picks: { audio: ['lines'] } });
});

test("a kind's files stay picked while it is off, and the list keeps its order", () => {
  let ticks: Ticks = { on: ['audio'], picks: { audio: ['mp3'] } };
  ticks = flipKind(flipKind(ticks, 'audio'), 'video');
  assert.deepEqual(ticks.on, ['video']);
  ticks = flipKind(flipKind(ticks, 'edl'), 'audio');
  assert.deepEqual(ticks.on, ['video', 'audio', 'edl']);
  assert.deepEqual(picksOf(ticks, 'audio', AUDIO), ['mp3']);
});

test('every speaker ticked means every speaker of the next project', () => {
  const ticks: Ticks = { on: ['audio'], picks: { audio: ['wav', 'stem:Priya', 'stem:Arjun'] } };
  const kept = forNextTime(ticks, { audio: AUDIO });
  assert.deepEqual(kept.picks.audio, ['wav', 'stem:*']);
  assert.deepEqual(picksOf(kept, 'audio', ['wav', 'stem:Host', 'stem:Guest']), ['wav', 'stem:Host', 'stem:Guest']);
  // One of two is that one only: there is no such name next time, so the WAV is.
  const one = forNextTime({ on: ['audio'], picks: { audio: ['stem:Priya'] } }, { audio: AUDIO });
  assert.deepEqual(picksOf(one, 'audio', ['wav', 'stem:Host']), ['wav']);
});

test('last time is read back, and nothing odd with it', () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  assert.equal(readTicks(), null);
  keepTicks({ on: ['video', 'srt'], picks: { srt: ['srt', 'vtt'] } });
  assert.deepEqual(readTicks(), { on: ['video', 'srt'], picks: { srt: ['srt', 'vtt'] } });
  store.set('dhvani.exportTicks', '{"on":["queue","srt",4],"picks":{"srt":[1,"vtt"],"nope":["x"]}}');
  assert.deepEqual(readTicks(), { on: ['srt'], picks: { srt: ['vtt'] } });
  store.set('dhvani.exportTicks', 'not json');
  assert.equal(readTicks(), null);
});

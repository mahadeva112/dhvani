import test from 'node:test';
import assert from 'node:assert/strict';
import { projectSound, wordsHeard } from './compSound.ts';
import type { ScriptLine } from './scriptCuts.ts';

const w = (text: string, start: number) => ({ text, start, end: start + 0.3 });
const line = (id: string, original: string[], dub: string[], at: number): ScriptLine => ({ id, who: '', start: at, end: at + 2, original: original.map((t, n) => w(t, at + n * 0.5)), dub: dub.map((t, n) => w(t, at + 0.2 + n * 0.5)), guessed: { original: false, dub: false } });
const wave = (duration: number) => ({ kind: 'streamed', duration }) as never;
const file = (id: string) => ({ id, name: id, duration: 60, sampleRate: 48000, channels: 2 });
const clip = (track: string, more = {}) => ({ audio: { file: `f-${track}`, track }, parts: [{ id: 'p', start: 5, from: 2, to: 12, rate: 1, gainDb: -6, fadeIn: 0, fadeOut: 0, muted: false, ...more }] });
const track = (id: string, more = {}) => ({ id, name: id, color: '#fff', gainDb: 0, ...more });

test('the words are those of the voice that is heard, in time order, by line and place', () => {
  const lines = [line('2', ['c'], ['গ'], 4), line('1', ['a', 'b'], ['ক', ' '], 0)];
  assert.deepEqual(wordsHeard(lines, 'dub').map((x) => [x.line, x.word, x.text, x.start]), [['1', 0, 'ক', 0.2], ['2', 0, 'গ', 4.2]]);
  assert.deepEqual(wordsHeard(lines, 'original').map((x) => x.text), ['a', 'b', 'c']);
});

test('a dubbed project: the dub is the voice, the audio tracks the music, a clip\'s own sound only when there is no other', () => {
  const files = { 'f-m': file('f-m'), 'f-v': file('f-v') };
  const buffers = { 'f-m': wave(60), 'f-v': wave(60) };
  const job = { syncEdits: { 'audio:1': clip('m', { rate: 2 }), 'audio:2': clip('v') }, syncAudioTracks: [track('m', { gainDb: 6 }), track('v', { videoInsertId: 'x' })], syncedAudioBuffer: wave(30), audioBuffer: wave(31), videoRuns: null } as never;
  const s = projectSound(job, { lines: [], dubbed: true, files, buffers });
  assert.equal(s.music.length, 1);
  assert.deepEqual([s.music[0].start, s.music[0].offset, s.music[0].length, s.music[0].rate], [5, 2, 5, 2]);
  assert.ok(Math.abs(s.music[0].gain! - 1) < 0.001);
  assert.equal(s.voice[0].length, 30);
  const muted = { ...(job as object), syncAudioTracks: [track('m', { muted: true }), track('v', { videoInsertId: 'x' })] } as never;
  assert.equal(projectSound(muted, { lines: [], dubbed: true, files, buffers }).music.length, 1);
  assert.equal(projectSound(job, { lines: [], dubbed: true, files, buffers: {} }).music.length, 0, 'still loading');
});

test('with no dub the original is the voice, where V1 plays it, and the music when there is no other', () => {
  const job = { syncEdits: null, syncAudioTracks: null, syncedAudioBuffer: null, audioBuffer: wave(20), videoRuns: [{ at: 0, from: 5, to: 8 }, { at: 3, from: 0, to: 2 }] } as never;
  const s = projectSound(job, { lines: [], dubbed: false });
  assert.deepEqual(s.voice.map((p) => [p.start, p.offset, p.length]), [[0, 5, 3], [3, 0, 2]]);
  assert.equal(s.music, s.voice);
});

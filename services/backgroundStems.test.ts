import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKGROUND_KEY, backgroundOf, changeBackground, dropBackground, floatWav, isVoiceStem, keepBackground, splitStems, stemFiles, sumChannels } from './backgroundStems.ts';

test('the voice stem is told by its name', () => {
  assert.equal(isVoiceStem('stems/vocals.wav'), true);
  assert.equal(isVoiceStem('Voice.mp3'), true);
  assert.equal(isVoiceStem('speech.wav'), true);
  assert.equal(isVoiceStem('drums.wav'), false);
  assert.equal(isVoiceStem('vocal_free/other.wav'), false);
});

test('folders, hidden files and non-audio are not stems', () => {
  assert.deepEqual(stemFiles(['stems/', 'stems/vocals.wav', '__MACOSX/._vocals.wav', '.DS_Store', 'readme.txt', 'stems/drums.mp3']), ['stems/vocals.wav', 'stems/drums.mp3']);
});

test('stems split into the voice and the background; without a voice nothing is kept', () => {
  assert.deepEqual(splitStems(['vocals.wav', 'drums.wav', 'bass.wav', 'other.wav']), { voice: ['vocals.wav'], background: ['drums.wav', 'bass.wav', 'other.wav'] });
  assert.throws(() => splitStems(['drums.wav', 'other.wav']), /none is named as the voice/);
  assert.throws(() => splitStems(['vocals.wav']), /only the voice/);
});

test('stems are summed sample by sample, a mono one into both channels, as long as the longest', () => {
  const stereo = [Float32Array.from([0.1, 0.2]), Float32Array.from([0.3, 0.4])];
  const mono = [Float32Array.from([0.5, 0.5, 0.5])];
  const [l, r] = sumChannels([stereo, mono], 2);
  assert.deepEqual(Array.from(l).map((x) => Math.round(x * 10) / 10), [0.6, 0.7, 0.5]);
  assert.deepEqual(Array.from(r).map((x) => Math.round(x * 10) / 10), [0.8, 0.9, 0.5]);
});

test('kept, the background is a track with one clip of the whole file; level, mute and removal follow it', () => {
  const kept = keepBackground({ '1': { parts: [], locked: true } }, [{ id: 't', name: 'Music', color: '#fff', gainDb: -3 }], { id: 'f', duration: 12.5 });
  assert.deepEqual(kept.edits[BACKGROUND_KEY].audio, { file: 'f', track: 'background' });
  assert.equal(kept.edits[BACKGROUND_KEY].parts[0].to, 12.5);
  assert.ok(kept.edits['1']);
  assert.deepEqual(kept.tracks.map((t) => t.id), ['t', 'background']);
  const job = { syncEdits: kept.edits, syncAudioTracks: kept.tracks, syncAudioFiles: [{ id: 'f', name: 'Background.wav', duration: 12.5, sampleRate: 44100, channels: 2, blob: new Blob([]) }] };
  assert.equal(backgroundOf(job)?.gainDb, 0);
  assert.equal(backgroundOf(job)?.muted, false);
  const louder = changeBackground(kept.edits, kept.tracks, { gainDb: -6 })!;
  assert.equal(louder.tracks.find((t) => t.id === 'background')!.gainDb, -6);
  const silent = changeBackground(louder.edits, louder.tracks, { muted: true })!;
  assert.equal(backgroundOf({ ...job, syncEdits: silent.edits, syncAudioTracks: silent.tracks })?.muted, true);
  assert.equal(changeBackground(silent.edits, silent.tracks, { muted: true }), null);
  const gone = dropBackground(silent.edits, silent.tracks);
  assert.equal(gone.edits[BACKGROUND_KEY], undefined);
  assert.deepEqual(gone.tracks.map((t) => t.id), ['t']);
  assert.equal(backgroundOf({ ...job, syncEdits: gone.edits, syncAudioTracks: gone.tracks }), null);
});

test('a float WAV keeps samples past 1 and interleaves the channels', async () => {
  const wav = floatWav([Float32Array.from([1.5, -0.25]), Float32Array.from([0.5, 2])], 48000);
  const view = new DataView(await wav.arrayBuffer());
  assert.equal(view.getUint16(20, true), 3);
  assert.equal(view.getUint32(24, true), 48000);
  assert.deepEqual([0, 1, 2, 3].map((i) => view.getFloat32(44 + i * 4, true)), [1.5, 0.5, -0.25, 2]);
});

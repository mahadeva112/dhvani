import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BatchJob } from '../types.ts';
import { changeStrip, fadePiece, openFillers, openPauses, pieceEdit, scriptCut, v1EffectsState, v1State, withSound, withV1Effects, type CutCtx, type PieceOp } from './agentPieces.ts';
import { normalizeVideoMix } from './videoEdit.ts';
import type { ScriptLine } from './scriptCuts.ts';

/** A 30 s video cut at 10 and 20. */
const job = { id: 'a', videoTrim: { start: 0, end: 30, splits: [10, 20] } } as unknown as BatchJob;
const op = (given: PieceOp, on = job) => pieceEdit(on, 30, given);

test('V1 reads as its pieces, numbered in order', () => {
  const v1 = v1State(job, 30);
  assert.deepEqual(v1.pieces.map((p) => [p.piece, p.start, p.end, p.videoFrom]), [[1, 0, 10, 0], [2, 10, 20, 10], [3, 20, 30, 20]]);
  assert.deepEqual(v1.gaps, []);
  assert.equal(v1.end, 30);
});

test('Each piece edit names what it does, and changes nothing itself', () => {
  const before = JSON.stringify(job);
  for (const given of [{ op: 'move', piece: 2, to: 40 }, { op: 'swap', piece: 1, other: 2 }, { op: 'delete', piece: 2, ripple: true }, { op: 'trim', piece: 2, side: 'end', by: -2 }] as PieceOp[]) {
    const done = op(given);
    assert.ok(done.label, given.op);
    assert.ok('map' in done && done.map, given.op);
  }
  assert.equal(JSON.stringify(job), before);
});

test('A piece that is not there, or an op nobody knows, is refused in words', () => {
  assert.throws(() => op({ op: 'delete', piece: 9 }), /piece/i);
  assert.throws(() => op({ op: 'fly', piece: 1 }), /action|op/i);
  assert.throws(() => op({ op: 'trim', piece: 1, side: 'end' }), /by/);
});

test('V1 effects go on a stretch, are read back, and come off', () => {
  const on = withV1Effects(null, { start: 2, end: 8 }, { motionBlur: 0.5 });
  const [fx] = v1EffectsState(on);
  assert.equal(fx.motionBlur, 0.5);
  assert.deepEqual([fx.start, fx.end], [2, 8]);
  assert.deepEqual(v1EffectsState(withV1Effects(on, { start: 2, end: 8 }, {}, true)), []);
});

test('Sound settings are kept beside what was there, and null takes one off', () => {
  const on = withSound({ original: true, originalDb: -9 }, 'dub', { eq: [0, 1, 2, 0, -1] });
  assert.deepEqual(normalizeVideoMix(on).sound?.dub?.eq, [0, 1, 2, 0, -1]);
  assert.equal(normalizeVideoMix(on).originalDb, -9);
  assert.equal(normalizeVideoMix(withSound(on, 'dub', { eq: null })).sound?.dub?.eq, undefined);
  assert.throws(() => withSound(null, 'dub', { eq: [1, 2] }), /eq/);
  assert.throws(() => withSound(null, 'dub', { duck: true }), /dip under/);
  assert.throws(() => withSound(null, 'nobody', { eq: null }), /track/);
});

const word = (text: string, start: number, end: number) => ({ text, start, end });
const lines = [
  { id: '1', who: '', start: 0, end: 3, original: [word('So', 0, 0.4), word('um', 0.6, 0.9), word('listen', 1, 1.5)], dub: [], guessed: { original: false, dub: false } },
  { id: '2', who: '', start: 6, end: 8, original: [word('Life', 6, 6.5), word('is', 6.6, 6.8), word('good', 7, 7.6)], dub: [], guessed: { original: false, dub: false } },
] as unknown as ScriptLine[];
const ctx: CutCtx = { lines, trim: null, length: 10, dubbed: false, language: 'en', fps: 25 };

test('Words are cut by their numbers and put back whole', () => {
  const { trim, cut } = scriptCut(ctx, 'original', { action: 'cut', words: [{ line: 2, from: 2, to: 3 }] });
  assert.ok(cut > 0.5 && cut < 2, String(cut));
  const back = scriptCut({ ...ctx, trim }, 'original', { action: 'put_all_back' });
  assert.equal(back.trim, null);
  assert.throws(() => scriptCut(ctx, 'original', { action: 'cut', words: [{ line: 7, from: 1, to: 1 }] }), /line/i);
});

test('Pauses and filler words are found, and gone once cut', () => {
  assert.equal(openPauses(ctx, 'original', 0.8, 0.2).length >= 1, true);
  const pauses = scriptCut(ctx, 'original', { action: 'cut_pauses', min: 0.8, keep: 0.2 });
  assert.equal(openPauses({ ...ctx, trim: pauses.trim }, 'original', 0.8, 0.2).length, 0);
  assert.equal(JSON.stringify(openFillers(ctx)).includes('um'), true);
  assert.ok(scriptCut(ctx, 'original', { action: 'cut_fillers' }).cut > 0);
});

test('a piece of V1 is faded in and out, and read back so', () => {
  const videoTransform = fadePiece(job, 30, { piece: 2, fadeIn: 1, fadeOut: 2 });
  assert.deepEqual(videoTransform, { zoom: 1, x: 0, y: 0, rotation: 0, fades: [{ side: 'in', at: 10, seconds: 1 }, { side: 'out', at: 20, seconds: 2 }] });
  const faded = { ...job, videoTransform } as BatchJob;
  assert.deepEqual(v1State(faded, 30).pieces.map((p) => [p.fadeIn, p.fadeOut]), [[undefined, undefined], [1, 2], [undefined, undefined]]);
  // One given leaves the other; both 0 leave nothing to keep.
  assert.equal(fadePiece(faded, 30, { piece: 2, fadeIn: 0 })?.fades?.length, 1);
  assert.equal(fadePiece(faded, 30, { piece: 2, fadeIn: 0, fadeOut: 0 }), null);
  assert.throws(() => fadePiece(job, 30, { fadeIn: 1 }), /piece, 1 to 3/);
  assert.throws(() => fadePiece(job, 30, { piece: 1 }), /fadeIn, fadeOut/);
  // V1's effects set by an AI app leave its fades.
  assert.equal(withV1Effects(videoTransform, { start: 0, end: 30 }, { motionBlur: 0.5 })?.fades?.length, 2);
});

test('a sound track, a bus and a volume line for an AI app', () => {
  const tracks = [{ id: 't1', name: 'Song', color: '#fff', gainDb: -6 }, { id: 't2', name: 'Bell', color: '#fff', gainDb: 0 }];
  const sent = changeStrip(null, tracks, 'bell', { bus: 'Effects', pan: -40, line: [{ t: 4, db: -12 }, { t: 1, db: 0 }] });
  const bus = sent.videoMix.buses![0];
  assert.equal(bus.name, 'Effects');
  assert.deepEqual(sent.syncAudioTracks![1], { id: 't2', name: 'Bell', color: '#fff', gainDb: 0, bus: bus.id, sound: { pan: -40 }, line: [{ t: 1, db: 0 }, { t: 4, db: -12 }] });
  assert.equal(sent.syncAudioTracks![0], tracks[0]);
  // The same bus by its name, then back to Music.
  const again = changeStrip(sent.videoMix, sent.syncAudioTracks, 't1', { bus: 'effects' });
  assert.equal(again.videoMix.buses!.length, 1);
  assert.equal(again.syncAudioTracks![0].bus, bus.id);
  assert.equal('bus' in changeStrip(again.videoMix, again.syncAudioTracks, 't1', { bus: 'music' }).syncAudioTracks![0], false);
  assert.equal(changeStrip(again.videoMix, tracks, 'Effects', { gain: -3, duck: true }).videoMix.sound![bus.id]!.gain, -3);
  assert.deepEqual(changeStrip(null, tracks, 'dub', { line: [{ t: 2, db: -3 }] }).videoMix.sound!.dub!.line, [{ t: 2, db: -3 }]);
  assert.throws(() => changeStrip(null, tracks, 'dub', { line: [{ t: 2 }] }), /volume line/);
  assert.throws(() => changeStrip(null, tracks, 'nobody', { pan: 1 }), /Song/);
  assert.throws(() => changeStrip(null, tracks, 'Song', { gain: 1 }), /audio_levels/);
  assert.throws(() => changeStrip(null, tracks, 'dub', { room: { decay: [1, 1, 1] } }), /matchRoom/);
});

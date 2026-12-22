import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanV1Fx, setV1Fx, v1FxDrawn, v1FxForExport, v1FxOn, v1SourceTime, withOldBlur } from './v1Fx.ts';
import { RAMP_PRESETS } from '../server/lib/clipFx.js';
import { insertLayers, mainTransform, type VideoInsert } from './videoEdit.ts';

const spans = (list: { start: number; end: number }[]) => list.map((e) => [e.start, e.end]);
const chroma = { color: '#00ff00', strength: 0.5, spill: 0.5 };

test('an effect goes on one piece, and the rest of the video keeps its own', () => {
  const blur = setV1Fx([], { start: 0, end: 30 }, { motionBlur: 0.5 });
  const both = setV1Fx(blur, { start: 10, end: 20 }, { chroma });
  assert.deepEqual(spans(both), [[0, 10], [10, 20], [20, 30]]);
  assert.equal(v1FxOn(both, { start: 10, end: 20 }).motionBlur, 0.5);
  assert.equal(v1FxOn(both, { start: 0, end: 10 }).chroma, undefined);
  // Taken off again, the three are one stretch as before.
  assert.deepEqual(spans(setV1Fx(both, { start: 10, end: 20 }, { chroma: undefined })), [[0, 30]]);
  assert.deepEqual(setV1Fx(both, { start: 0, end: 30 }, { chroma: undefined, motionBlur: undefined }), []);
});

test('an effect on the whole video keeps what only one piece has', () => {
  const one = setV1Fx([], { start: 10, end: 20 }, { chroma });
  const all = setV1Fx(one, { start: 0, end: 30 }, { stabilise: true });
  assert.deepEqual(spans(all), [[0, 10], [10, 20], [20, 30]]);
  assert.ok(all.every((e) => e.stabilise));
  assert.deepEqual(all.map((e) => Boolean(e.chroma)), [false, true, false]);
});

test('every ready-made ramp starts and ends its stretch on the file\'s own time, and never goes back', () => {
  for (const preset of RAMP_PRESETS) {
    const list = setV1Fx([], { start: 4, end: 10 }, { ramp: preset.points(6) });
    assert.equal(v1SourceTime(list, 3).t, 3);
    assert.ok(Math.abs(v1SourceTime(list, 4).t - 4) < 1e-6);
    assert.ok(Math.abs(v1SourceTime(list, 9.9999).t - 10) < 0.01, preset.id);
    let last = 4;
    for (let t = 4; t < 10; t += 0.02) {
      const at = v1SourceTime(list, t).t;
      assert.ok(at >= last - 1e-9 && at <= 10.001);
      last = at;
    }
  }
});

test('a ramp has its stretch to itself; cut short it is gone, not bent', () => {
  const ramp = RAMP_PRESETS[0].points(10);
  const list = setV1Fx([], { start: 0, end: 10 }, { ramp });
  assert.equal(setV1Fx(list, { start: 0, end: 10 }, { motionBlur: 0.4 })[0].ramp?.length, ramp.length);
  assert.ok(setV1Fx(list, { start: 5, end: 10 }, { motionBlur: 0.4 }).every((e) => !e.ramp));
});

test('broken or overlapping saved effects are made safe', () => {
  const bad = cleanV1Fx([{ start: 5, end: 9, motionBlur: 3 }, { start: 0, end: 6, stabilise: true }, { start: 'x' }, { start: 9, end: 12 }, null]);
  assert.deepEqual(spans(bad), [[0, 6], [6, 9]]);
  assert.equal(bad[1].motionBlur, 1);
  assert.equal(cleanV1Fx([{ start: 0, end: 2, chroma, bg: { image: 'http://x/y.jpg' } }])[0].bg?.image, undefined);
});

test('the motion blur V1 had before is an effect over all of it, once', () => {
  const t = mainTransform({ zoom: 1, motionBlur: 0.6 });
  assert.equal(t.motionBlur, undefined);
  assert.equal(t.fx?.[0].motionBlur, 0.6);
  assert.deepEqual(mainTransform(t), t);
  assert.deepEqual(withOldBlur([], undefined), []);
});

test('an export gets the stretches it reaches, with the bursts and speeds the preview draws', () => {
  const list = setV1Fx(setV1Fx([], { start: 0, end: 5 }, { glitch: { amount: 0.5, every: 1, seed: 3 } }), { start: 20, end: 25 }, { ramp: RAMP_PRESETS[1].points(5) });
  const sent = v1FxForExport(list, 4, 10);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], v1FxDrawn(list[0]));
  assert.ok(sent[0].glitch!.length > 2);
});

test('a clip\'s own look is drawn with it; an unknown one is left out', () => {
  const clip = { id: 'a', file: new File([], 'a.mp4'), start: 0, duration: 4 } as VideoInsert;
  const [layer] = insertLayers([{ ...clip, look: { look: 'mono', strength: 1 } }], 10);
  assert.equal(layer.look?.matrix.length, 9);
  assert.equal(insertLayers([{ ...clip, look: { look: 'nope' as 'mono', strength: 1 } }], 10)[0].look, undefined);
  assert.equal(insertLayers([{ ...clip, look: { look: 'mono', strength: 0 } }], 10)[0].look, undefined);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutFxAt, cutFxCss, cutFxPeak, normalizeCutFx, setCutFx } from './cutFx.ts';

test('cut effects: one per cut, strongest on it, gone half their length either side', () => {
  const list = normalizeCutFx([{ at: 3.24, kind: 'whip', seconds: 0.6 }, { at: 1, kind: 'spin' }, { at: 3.25, kind: 'dip' }, { at: 5, kind: 'lightLeak', seconds: 9 }]);
  assert.deepEqual(list.map((f) => [f.at, f.kind, f.seconds]), [[3.24, 'whip', 0.6], [5, 'lightLeak', 3]]);
  assert.equal(cutFxPeak(list[0], 3.24), 1);
  assert.ok(cutFxPeak(list[0], 3.54) < 1e-9);
  assert.equal(cutFxAt(list, 2), null);
  assert.match(cutFxCss(list, 3.24, 1000).filter, /blur/);
  assert.match(cutFxCss(list, 3.24, 1000).transform, /scale/);
  assert.deepEqual(cutFxCss(list, 2.5, 1000), { filter: '', transform: '' });
  const changed = setCutFx(list, 3.25, 'flash');
  assert.deepEqual(changed.map((f) => f.kind), ['flash', 'lightLeak']);
  assert.equal(changed[0].id, list[0].id);
  assert.deepEqual(setCutFx(changed, 3.25, null).map((f) => f.kind), ['lightLeak']);
});

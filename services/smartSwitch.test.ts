import test from 'node:test';
import assert from 'node:assert/strict';
import { SWITCH_START, aloneOf, camerasBySound, looksAt, pickCameras, planSwitches, turnsOf } from './smartSwitch.ts';

const talk = turnsOf([
  { who: 'A', start: 1, end: 4 },
  { who: 'A', start: 4.5, end: 9 },
  { who: 'B', start: 9.5, end: 10.1 },
  { who: 'A', start: 10.4, end: 15 },
  { who: 'B', start: 15.5, end: 22 },
  { who: 'A', start: 22.2, end: 23.5 },
  { who: 'B', start: 23.6, end: 30 },
]);
const cams = { A: 'one', B: 'two' };
const rules = { ...SWITCH_START, away: 0 };

test('lines of one person that follow one another are one turn', () => {
  assert.deepEqual(talk.map((t) => [t.who, t.start, t.end]), [['A', 1, 9], ['B', 9.5, 10.1], ['A', 10.4, 15], ['B', 15.5, 22], ['A', 22.2, 23.5], ['B', 23.6, 30]]);
});

test('it cuts to who speaks a moment before the words, and not for a nod or a shot too short', () => {
  assert.deepEqual(planSwitches(talk, cams, rules, { start: 0, end: 32 }), [{ at: 0, camera: 'one' }, { at: 15.3, camera: 'two' }]);
  // Shots of a second allowed: the short answer at 22.2 is seen.
  assert.deepEqual(planSwitches(talk, cams, { ...rules, shortest: 1 }, { start: 0, end: 32 }).map((s) => [s.at, s.camera]), [[0, 'one'], [15.3, 'two'], [22, 'one'], [23.45, 'two']]);
});

test('somebody without a camera leaves the picture as it is', () => {
  assert.deepEqual(planSwitches(talk, { A: 'one', B: null }, rules, { start: 0, end: 32 }), [{ at: 0, camera: 'one' }]);
  assert.deepEqual(planSwitches(talk, {}, rules, { start: 0, end: 32 }), []);
});

test('two at once: the camera that sees everybody, then whoever goes on', () => {
  const both = [{ who: 'A', start: 0, end: 8 }, { who: 'B', start: 5, end: 14 }];
  assert.deepEqual(planSwitches(both, cams, { ...rules, wide: 'all' }, { start: 0, end: 15 }), [{ at: 0, camera: 'one' }, { at: 4.8, camera: 'all' }, { at: 8, camera: 'two' }]);
});

test('a long speech is left now and then, where a line starts', () => {
  const long = [{ who: 'A', start: 0, end: 60 }, { who: 'B', start: 61, end: 66 }];
  const cuts = planSwitches(long, cams, { ...rules, away: 20, wide: 'all' }, { start: 0, end: 66, breaks: [18, 21.4, 24.2, 44, 47.3] });
  assert.deepEqual(cuts.slice(0, 3), [{ at: 0, camera: 'one' }, { at: 21.4, camera: 'all' }, { at: 24.2, camera: 'one' }]);
  assert.ok(cuts.every((c, n) => n === 0 || c.at - cuts[n - 1].at >= 2));
  assert.ok(cuts.every((c, n) => n === 0 || c.camera !== cuts[n - 1].camera));
  assert.equal(cuts[cuts.length - 1].camera, 'two');
});

test('the microphones tell whose camera is whose, each started at its own time', () => {
  const outline = (near: string, offset: number) => {
    const out = new Uint8Array(200 * 40).fill(10);
    for (const t of talk) for (let i = Math.round((t.start + offset) * 200); i < (t.end + offset) * 200; i++) if (i >= 0) out[i] = t.who === near ? 70 + (i % 7) : 62 + (i % 5);
    return out;
  };
  const guess = camerasBySound(talk, [{ camera: 'x', outline: outline('B', 3), offset: 3 }, { camera: 'y', outline: outline('A', 0.5), offset: 0.5 }]);
  assert.deepEqual(guess, { cameraOf: { A: 'y', B: 'x' }, sure: true });
  // One sound on both cameras says nothing.
  const same = outline('B', 0);
  assert.equal(camerasBySound(talk, [{ camera: 'x', outline: same, offset: 0 }, { camera: 'y', outline: same, offset: 0 }]).sure, false);
});

test('the best pairs first, each camera once', () => {
  const guess = pickCameras(['A', 'B'], ['x', 'y', 'z'], { x: { A: 5, B: 0 }, y: { A: 4, B: 3 }, z: { A: 0, B: 0.5 } }, 0.3);
  assert.deepEqual(guess.cameraOf, { A: 'x', B: 'z' });
  assert.equal(guess.sure, true);
});

test('mouths are looked at where one speaks alone', () => {
  assert.deepEqual(aloneOf([{ who: 'A', start: 0, end: 10 }, { who: 'B', start: 6, end: 12 }], 'A'), [{ start: 0.15, end: 5.8 }]);
  assert.equal(looksAt(talk, 'A', 2).length, 2);
  assert.deepEqual(looksAt(talk, 'nobody', 3), []);
});

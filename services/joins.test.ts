import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMade, checkTransition, cleanMade, cleanTransition, isTransitionCode, madeShader } from './comp/made.ts';
import { cleanJoin, JOIN_SECONDS, READY_JOINS, v1Joins } from './joins.ts';
import { cutFxName, normalizeCutFx, setCutFx, setCutJoin } from './cutFx.ts';
import { insertLayers, joinsApart, transitionKind, withJoin, withTransition, type VideoInsert } from './videoEdit.ts';
import { cleanV1Fx } from './v1Fx.ts';

const fade = { id: 'f', name: 'Fade', code: 'vec4 transition(vec2 uv) { return mix(from(uv), to(uv), progress * amount); }', settings: { amount: { kind: 'number' as const, def: 1 } } };

test('the ready transitions may all run, begin on the one picture and end on the other', () => {
  assert.equal(READY_JOINS.length, 8);
  for (const m of READY_JOINS) {
    assert.equal(checkTransition(m), null, m.name);
    assert.equal(cleanMade(m), null, m.name);
    assert.ok(m.about && isTransitionCode(m.code));
    assert.match(madeShader(m), /vec4 c = transition\(/);
  }
  assert.equal(new Set(READY_JOINS.map((m) => m.id)).size, 8);
});

test('a transition is written with both pictures, an effect with its one', () => {
  assert.equal(checkTransition(fade), null);
  assert.match(checkTransition({ ...fade, code: 'vec4 transition(vec2 uv) { return texture(u_src, uv); }' })!, /from\(uv\) and to\(uv\)/);
  assert.match(checkTransition({ ...fade, code: 'vec4 effect(vec2 uv) { return from(uv); }' })!, /needs vec4 transition/);
  assert.match(checkTransition({ ...fade, settings: { progress: { kind: 'number', def: 1 } } })!, /cannot be called "progress"/);
  assert.match(checkMade(fade)!, /needs vec4 effect/);
  // An effect made before may have a setting called from: it goes on running.
  assert.equal(checkMade({ name: 'x', code: 'vec4 effect(vec2 uv) { return pic(uv) * from; }', settings: { from: { kind: 'number', def: 1 } } }), null);
  assert.equal(cleanTransition(fade)?.name, 'Fade');
});

test('a cut carries its transition whole, and only the settings it has', () => {
  const join = cleanJoin({ made: fade, p: { amount: 0.5, other: 3 } })!;
  assert.deepEqual(join.p, { amount: 0.5 });
  assert.equal(cleanJoin({ made: { ...fade, code: 'void' } }), undefined);
  let list = setCutJoin([], 4, join);
  assert.deepEqual([list[0].kind, list[0].seconds, cutFxName(list[0])], ['made', JOIN_SECONDS, 'Fade']);
  list = setCutJoin(list, 4.01, join, 1.2);
  assert.equal(list.length, 1);
  assert.equal(normalizeCutFx(JSON.parse(JSON.stringify(list)))[0].join!.made.code, fade.code);
  assert.equal(setCutFx(list, 4, 'flash')[0].join, undefined);
  assert.deepEqual(normalizeCutFx([{ at: 1, kind: 'made' }]), []);
});

test("on V1's cut each side plays its own picture and holds the other", () => {
  const list = setCutJoin([], 10, { made: fade }, 1);
  const [a, b] = v1Joins(list, []);
  assert.deepEqual([a.start, a.end, a.after, b.start, b.end, b.after], [9.5, 10, false, 10, 10.5, true]);
  assert.deepEqual([a.at(9.5).progress, a.at(9.75).progress, b.at(10).progress, b.at(10.25).progress], [0, 0.25, 0.5, 0.75]);
  assert.ok(a.held.t > 10 && b.held.t < 10);
  // Round a stretch left out, the two sides are at its ends.
  const apart = v1Joins(list, [{ start: 10, end: 14 }]);
  assert.deepEqual(apart.map((j) => [j.start, j.end]), [[9.5, 10], [14, 14.5]]);
  assert.ok(apart[0].held.t > 14 && apart[0].held.t < 14.1);
});

test("V1's own effects stay under a transition, each part with one set of them", () => {
  const fx = cleanV1Fx([{ id: 'g', start: 9.8, end: 20, effects: [{ type: 'glow', p: { radius: 20 } }] }]);
  const parts = v1Joins(setCutJoin([], 10, { made: fade }, 1), [], fx);
  assert.deepEqual(parts.map((j) => [j.start, j.end, Boolean(j.fx)]), [[9.5, 9.8, false], [9.8, 10, true], [10, 10.5, true]]);
  assert.equal(parts[0].held.effects.length, 1);
  assert.ok(Math.abs(parts[0].held.from - 0.2167) < 0.001);
});

const clip = (id: string, start: number, more: Partial<VideoInsert> = {}): VideoInsert => ({ id, file: new File(['x'], `${id}.mp4`), duration: 20, start, from: 2, length: 4, track: 2, ...more }) as VideoInsert;
test('between two clips: the one before is held as it is when the transition begins', () => {
  const b = withJoin(clip('b', 4), { made: fade });
  assert.equal(transitionKind(b), 'made');
  assert.equal(transitionKind(withTransition(b, 'dissolve')), 'dissolve');
  assert.equal(transitionKind({ ...b, join: undefined }), 'dissolve');
  const layers = insertLayers([clip('a', 0), b], 60);
  const on = layers.find((l) => l.id === 'b')!;
  assert.equal(on.start, 3.6);
  assert.equal(on.join!.seconds, 0.8);
  assert.deepEqual([on.join!.held!.file.name, on.join!.held!.t, on.fadeIn, on.reveal], ['a.mp4', 5.6, 0, undefined]);
  // One with no picture before its in point comes in on the cut: the last frame before it is held, not the first past it.
  const whole = insertLayers([clip('a', 0), { ...b, from: 0 }], 60).find((l) => l.id === 'b')!;
  assert.equal(whole.start, 4);
  assert.ok(whole.join!.held!.t < 6 && whole.join!.held!.t > 5.97);
  // For the MP4 only the transition's own frames go through the page.
  const apart = joinsApart(layers);
  assert.deepEqual(apart.map((l) => [l.id, l.start, l.end, l.from, Boolean(l.join)]), [['a', 0, 4.4, 2, false], ['b', 3.6, 4.4, 1.6, true], ['b~', 4.4, 8, 2.4, false]]);
  const kept = joinsApart(insertLayers([clip('a', 0), { ...b, motionBlur: 0.5 }], 60));
  assert.equal(kept.length, 2);
});

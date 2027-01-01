import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderHold } from './renderHold.ts';

const holds = () => {
  const rendered: [string, string | undefined][] = [];
  return { rendered, hold: createRenderHold<string>((id, input) => rendered.push([id, input])) };
};

test('a run of retakes renders once, as the last of them left the dub', () => {
  const { rendered, hold } = holds();
  const run = hold.hold('a');
  for (const take of ['one', 'two', 'three']) {
    // Each take is held for its own place and room as well, and may still be at it when the run ends.
    const free = hold.hold('a');
    assert.equal(hold.keep('a', `${take} put in`), true);
    assert.equal(hold.keep('a', `${take} placed`), true);
    if (take === 'three') run();
    free();
  }
  assert.deepEqual(rendered, [['a', 'three placed']]);
  assert.equal(hold.isHeld('a'), false);
});

test('nothing is kept for a project that is not held: it renders as before', () => {
  const { rendered, hold } = holds();
  const free = hold.hold('a');
  assert.equal(hold.keep('b', 'edit'), false);
  free();
  assert.equal(hold.keep('a', 'edit'), false);
  assert.deepEqual(rendered, [['a', undefined]]);
});

test('letting go twice counts once, so another hold is not ended by it', () => {
  const { rendered, hold } = holds();
  const first = hold.hold('a');
  const second = hold.hold('a');
  hold.keep('a', 'edit');
  first();
  first();
  assert.equal(hold.isHeld('a'), true);
  assert.deepEqual(rendered, []);
  second();
  assert.deepEqual(rendered, [['a', 'edit']]);
});

test('what is kept can be rendered before the end (an export in the middle), and is not rendered again', () => {
  const { rendered, hold } = holds();
  const free = hold.hold('a');
  hold.keep('a', 'edit');
  assert.equal(hold.take('a'), 'edit');
  assert.equal(hold.take('a'), undefined);
  free();
  assert.deepEqual(rendered, [['a', undefined]]);
});

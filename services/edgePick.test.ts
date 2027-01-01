import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeDoer, edgeKey, edgeLetsGo, edgePick, litSide, pickEdge, subscribeEdgePick, type EdgePick } from './edgePick.ts';
import { formatFrames } from './timecode.ts';

const key = (name: string, more = {}) => ({ key: name, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...more });

test('one edge is picked at a time, and it lights the side it is', () => {
  let told = 0;
  const off = subscribeEdgePick(() => told++);
  pickEdge({ owner: 'dub', left: 'a', right: null });
  pickEdge({ owner: 'dub', left: 'a', right: null });
  assert.equal(told, 1, 'the same edge again says nothing');
  assert.equal(litSide(edgePick(), 'dub', 'a'), 'end');
  assert.equal(litSide(edgePick(), 'clip', 'a'), null, "another lane's part of the same name is not lit");
  pickEdge({ owner: 'clip', left: 'x', right: 'y' });
  assert.equal(litSide(edgePick(), 'dub', 'a'), null);
  assert.equal(litSide(edgePick(), 'clip', 'y'), 'start');
  pickEdge({ owner: 'clip', left: null, right: null });
  assert.equal(edgePick(), null);
  off();
});

test(', and . move the picked edge, Shift by five, and Delete takes out a whole cut alone', () => {
  const did: string[] = [];
  const off = edgeDoer('dub', { step: (p: EdgePick, n) => Boolean(did.push(`${p.left}|${p.right} ${n}`)), join: () => Boolean(did.push('join')) });
  assert.equal(edgeKey(key(',')), false, 'nothing picked: the key is everyone else’s');
  pickEdge({ owner: 'dub', left: 'a', right: null });
  assert.equal(edgeKey(key(',')), true);
  assert.equal(edgeKey(key('>', { shiftKey: true })), true);
  assert.equal(edgeKey(key('.', { ctrlKey: true })), false);
  assert.equal(edgeKey(key('Delete')), false, 'one side alone: Delete is the clip’s');
  assert.equal(edgePick(), null, 'and the edge goes with it');
  pickEdge({ owner: 'dub', left: 'a', right: 'b' });
  assert.equal(edgeKey(key('Delete')), true);
  assert.deepEqual(did, ['a|null -1', 'a|null 5', 'join']);
  assert.equal(edgeKey(key('Escape')), false, 'Esc is still the drag’s and the pick’s');
  assert.equal(edgePick(), null);
  pickEdge({ owner: 'dub', left: 'a', right: null });
  off();
  assert.equal(edgePick(), null, 'its lane gone, nothing is picked');
});

test('keys that may pick or change something else let the edge go; its own, playing and undo do not', () => {
  for (const name of [',', '>', 'Delete', 'Shift', ' ', 'j', '=', 'Home']) assert.equal(edgeLetsGo(key(name)), false, name);
  for (const name of ['ArrowRight', 'ArrowUp', 's', 'b', 'm', 'Tab', 'F2']) assert.equal(edgeLetsGo(key(name)), true, name);
  assert.equal(edgeLetsGo(key('a', { ctrlKey: true })), true);
  assert.equal(edgeLetsGo(key(',', { ctrlKey: true, shiftKey: true })), true, 'Ctrl + Shift + , swaps clips');
  assert.equal(edgeLetsGo(key('z', { ctrlKey: true })), false);
  assert.equal(edgeLetsGo(key('Control', { ctrlKey: true })), false);
});

test('an edge that is gone is let go, and the key goes on to the rest', () => {
  const off = edgeDoer('v1', { step: () => false, join: () => false });
  pickEdge({ owner: 'v1', left: 'a', right: null });
  assert.equal(edgeKey(key('.')), false);
  assert.equal(edgePick(), null);
  off();
});

test('a change is told in seconds and frames, as Resolve tells it', () => {
  assert.equal(formatFrames(0.24, 25, true), '+00:06');
  assert.equal(formatFrames(-0.2, 25, true), '-00:05');
  assert.equal(formatFrames(0, 25, true), '00:00');
  assert.equal(formatFrames(4.8, 25), '04:20');
  assert.equal(formatFrames(137.28, 25), '02:17:07');
  assert.equal(formatFrames(3600 + 61, 25), '01:01:01:00');
  assert.equal(formatFrames(1, 29.97), '01:00');
});

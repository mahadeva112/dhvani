import assert from 'node:assert/strict';
import test from 'node:test';
import { changeLooks } from './agentScreen.ts';

test('an AI app makes a graph, and changes one node of it', () => {
  const grade = { gain: { master: 1.2, color: '#ffffff' } };
  const graph = { nodes: [{ id: 'a', look: 'grade', grade }, { id: 'b', look: 'warm', window: { x: 0.5, y: 0.5, w: 0.3, h: 0.3, shape: 'oval' } }], links: [{ from: 'in', to: 'a' }, { from: 'a', to: 'b' }, { from: 'b', to: 'out' }] };
  const made = changeLooks([], { action: 'add', look: 'grade', start: 0, end: 5, graph }, 10);
  assert.deepEqual(made.looks[0].graph!.nodes.map((n) => [n.id, n.look, n.window?.shape]), [['a', 'grade', undefined], ['b', 'warm', 'oval']]);
  const id = made.id;
  const edited = changeLooks(made.looks, { action: 'edit', id, node: 'b', look: 'grade', grade: { contrast: 1.5, hdr: { global: { exposure: 1 } } } }, 10).looks[0];
  assert.equal(edited.graph!.nodes[1].grade!.contrast, 1.5);
  assert.equal(edited.graph!.nodes[1].grade!.hdr!.global.exposure, 1);
  assert.equal(edited.graph!.nodes[0].grade!.gain.master, 1.2);
  // Its place alone moved: the nodes stay.
  assert.equal(changeLooks(made.looks, { action: 'edit', id, start: 2 }, 10).looks[0].graph!.nodes.length, 2);
  assert.equal(changeLooks(made.looks, { action: 'edit', id, graph: null }, 10).looks[0].graph, undefined);
  assert.throws(() => changeLooks(made.looks, { action: 'edit', id, node: 'z', grade }, 10), /No node z/);
  assert.throws(() => changeLooks([], { action: 'add', look: 'grade', start: 0, end: 5, graph: { nodes: [{ id: 'a', look: 'grade' }] } }, 10), /graph is/);
});

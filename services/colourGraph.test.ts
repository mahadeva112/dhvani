import assert from 'node:assert/strict';
import test from 'node:test';
import { lookPixel } from './colourTools.ts';
import { addBeside, addOutside, addSerial, ANY_PICK, cleanGraph, compileGraph, connect, disconnect, graphOf, IN, inputsOf, lookOfNode, oneTable, OUT, pickWeight, removeNodes, tidyGraph, withGraph, withNodeLook, type ColourGraph, type ColourNode, type GradeStep, type Part } from './colourGraph.ts';
import { runTable } from './gradeBake.ts';
import { lookMath, NEUTRAL_GRADE, normalizeLooks, type LookGrade, type VideoLook } from './videoLooks.ts';

const near = (a: number, b: number, by = 0.004) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const offset = (v: number): LookGrade => ({ ...NEUTRAL_GRADE, offset: { master: v, color: '#ffffff' } });
const gain = (v: number): LookGrade => ({ ...NEUTRAL_GRADE, gain: { master: v, color: '#ffffff' } });
const node = (id: string, grade: LookGrade, more: Partial<ColourNode> = {}): ColourNode => ({ id, kind: 'node', x: 0, y: 0, look: 'grade', strength: 1, grade, ...more });
const line = (...ids: string[]) => [IN, ...ids, OUT].slice(1).map((to, i) => ({ from: [IN, ...ids, OUT][i], to }));
const look = (more: Partial<VideoLook> = {}): VideoLook => ({ id: 'l', start: 0, end: 5, look: 'grade', strength: 1, grade: NEUTRAL_GRADE, ...more });

/** The steps run on one colour, the window counted as `inside` of it: what the preview's shader and the MP4 do at each pixel. */
const run = (steps: GradeStep[], c: number[], inside = 1): number[] => {
  const pictures = [c];
  const read = (p: Part) => {
    const buf = Float32Array.from(pictures[p.reg]);
    if (p.lut) runTable(p.lut, buf);
    return [...buf];
  };
  for (const s of steps) {
    if (s.kind === 'add') {
      const base = read(s.base);
      const of = s.of.map(read);
      pictures.push(base.map((v, i) => Math.min(1, Math.max(0, v + of.reduce((sum, o) => sum + o[i] - v, 0)))));
    } else {
      const [a, b] = [read(s.a), read(s.b)];
      const w = (s.weight ? read(s.weight)[0] : 1) * (s.window ? inside : 1) * (s.amount ?? 1);
      pictures.push(a.map((v, i) => v + w * (b[i] - v)));
    }
  }
  return pictures[pictures.length - 1];
};
const WINDOW = { x: 0.5, y: 0.5, w: 0.4, h: 0.4 };

test('nodes in a row, with nothing kept to a part of the picture, are one table', () => {
  const g: ColourGraph = { nodes: [node('a', offset(0.1)), node('b', gain(0.5))], links: line('a', 'b') };
  const steps = compileGraph(g);
  assert.ok(oneTable(steps));
  near(run(steps, [0.4, 0.4, 0.4])[0], 0.25);
  // Off, or with no way to the end, it does nothing.
  near(run(compileGraph({ ...g, nodes: [g.nodes[0], { ...g.nodes[1], off: true }] }), [0.4, 0.4, 0.4])[0], 0.5);
  assert.deepEqual(compileGraph({ ...g, links: [] }), []);
  assert.deepEqual(compileGraph({ nodes: [node('a', NEUTRAL_GRADE, { off: true })], links: line('a') }), []);
  // Half of it.
  near(run(compileGraph(g, 0.5), [0.4, 0.4, 0.4])[0], 0.325);
});

test('side by side: a parallel mixer adds what each changed, a layer mixer shows the last', () => {
  const nodes = [node('a', offset(0.1)), node('b', offset(0.05)), node('m', NEUTRAL_GRADE, { kind: 'parallel' })];
  const links = [{ from: IN, to: 'a' }, { from: IN, to: 'b' }, { from: 'a', to: 'm' }, { from: 'b', to: 'm' }, { from: 'm', to: OUT }];
  near(run(compileGraph({ nodes, links }), [0.4, 0.4, 0.4])[0], 0.55);
  const layered = nodes.map((n) => (n.id === 'm' ? { ...n, kind: 'layer' as const } : n));
  near(run(compileGraph({ nodes: layered, links }), [0.4, 0.4, 0.4])[0], 0.45);
  // Only its picked colour of the upper one covers.
  const reds = layered.map((n) => (n.id === 'b' ? { ...n, pick: { ...ANY_PICK, hue: 0, range: 30 } } : n));
  const steps = compileGraph({ nodes: reds, links });
  assert.ok(oneTable(steps));
  near(run(steps, [0.8, 0.1, 0.1])[0], 0.85, 0.01);
  near(run(steps, [0.1, 0.1, 0.8])[2], 0.9, 0.01);
});

test('a window is a step of its own; outside it the picture is what came in', () => {
  const g: ColourGraph = { nodes: [node('a', offset(0.1)), node('b', gain(0.5), { window: WINDOW }), node('c', offset(0.05))], links: line('a', 'b', 'c') };
  const steps = compileGraph(g);
  assert.deepEqual(steps.map((s) => (s.kind === 'merge' && s.window ? 'window' : s.kind)), ['window', 'merge']);
  near(run(steps, [0.4, 0.4, 0.4], 1)[0], 0.3);
  near(run(steps, [0.4, 0.4, 0.4], 0)[0], 0.55);
  // Shown small it is all of the picture.
  assert.ok(oneTable(compileGraph(g, 1, { windows: false })));
  // Half strength with a window: a last step mixes it with the picture.
  near(run(compileGraph(g, 0.5), [0.4, 0.4, 0.4], 1)[0], 0.35);
});

test('windows in a parallel and a layer mixer', () => {
  const links = [{ from: IN, to: 'a' }, { from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'm' }, { from: 'c', to: 'm' }, { from: 'm', to: OUT }];
  const nodes = [node('a', offset(0.1)), node('b', offset(0.1), { window: WINDOW }), node('c', offset(0.05)), node('m', NEUTRAL_GRADE, { kind: 'parallel' })];
  const steps = compileGraph({ nodes, links });
  near(run(steps, [0.3, 0.3, 0.3], 1)[0], 0.55);
  near(run(steps, [0.3, 0.3, 0.3], 0)[0], 0.45);
  const over = compileGraph({ nodes: nodes.map((n) => (n.id === 'm' ? { ...n, kind: 'layer' as const } : n.id === 'c' ? { ...n, window: WINDOW, pick: { ...ANY_PICK, light: [0, 0.6] as [number, number] } } : { ...n, window: undefined })), links });
  near(run(over, [0.3, 0.3, 0.3], 1)[0], 0.45);
  near(run(over, [0.3, 0.3, 0.3], 0)[0], 0.5);
  // Too light for the upper one's pick: the lower one shows, inside the window too.
  near(run(over, [0.7, 0.7, 0.7], 1)[0], 0.9);
});

test('the picked colours of a node', () => {
  const skin = { ...ANY_PICK, hue: 20, range: 25 };
  assert.ok(pickWeight(skin, 0.85, 0.6, 0.5) > 0.95);
  assert.equal(pickWeight(skin, 0.2, 0.3, 0.9), 0);
  assert.equal(pickWeight(skin, 0.5, 0.5, 0.5), 0);
  assert.ok(pickWeight({ ...skin, invert: true }, 0.2, 0.3, 0.9) > 0.99);
  const darks = { ...ANY_PICK, light: [0, 0.3] as [number, number], soft: 0 };
  assert.deepEqual([pickWeight(darks, 0.1, 0.1, 0.1), pickWeight(darks, 0.5, 0.5, 0.5)], [1, 0]);
});

test('what a look was is a graph that looks the same', () => {
  const old = look({ grade: { ...NEUTRAL_GRADE, saturation: 1.3, temperature: 20 }, nodes: [{ look: 'warm', strength: 0.8, hue: 20, range: 180 }, { look: 'cool', strength: 0.5, hue: 200, range: 60, parallel: true }, { look: 'faded', strength: 0.4, hue: 0, range: 180 }] });
  const g = graphOf(old);
  assert.equal(g.nodes.length, 5);
  const was = lookPixel(lookMath(old));
  const now = compileGraph(g);
  // The older table had 17 steps a side and a harder edge round a picked colour.
  for (const c of [[0.5, 0.5, 0.5], [0.8, 0.5, 0.4], [0.2, 0.3, 0.25]]) run(now, c).forEach((v, i) => near(v, was(c[0], c[1], c[2])[i], 0.03));
  assert.deepEqual(graphOf(look()).links, [{ from: IN, to: '1' }, { from: '1', to: OUT }]);
});

test('a node is edited as a look by itself, and one plain node is a plain look again', () => {
  const old = look({ grade: offset(0.1), window: WINDOW, key: { hue: 10, range: 20, shift: 0, sat: 0.5, light: 0 }, fx: { grain: 0.2 } });
  const one = lookOfNode(old, graphOf(old).nodes[0]);
  assert.deepEqual([one.grade, one.window, one.key], [old.grade, old.window, old.key]);
  const same = withNodeLook(old, '1', { ...one, grade: offset(0.2) });
  assert.equal(same.graph, undefined);
  assert.deepEqual([same.grade, same.window, same.fx], [offset(0.2), WINDOW, { grain: 0.2 }]);
  const two = addSerial(graphOf(old), '1', NEUTRAL_GRADE)!;
  const grown = withGraph(old, two.graph);
  assert.equal(grown.graph!.nodes.length, 2);
  assert.equal(grown.window, undefined);
  const edited = withNodeLook(grown, two.id, { ...lookOfNode(grown, grown.graph!.nodes[1]), grade: gain(0.5) });
  assert.deepEqual(edited.graph!.nodes.map((n) => n.grade), [offset(0.1), gain(0.5)]);
  // It goes through a save.
  assert.deepEqual(normalizeLooks(JSON.parse(JSON.stringify([edited])))[0].graph, cleanGraph(JSON.parse(JSON.stringify(edited.graph))));
});

test('adding, linking and taking out', () => {
  const g: ColourGraph = { nodes: [node('a', offset(0.1), { x: 60, y: 60 })], links: line('a') };
  const serial = addSerial(g, 'a', NEUTRAL_GRADE)!;
  assert.deepEqual(serial.graph.links, [{ from: IN, to: 'a' }, { from: serial.id, to: OUT }, { from: 'a', to: serial.id }]);
  const before = addSerial(g, 'a', NEUTRAL_GRADE, true)!;
  assert.deepEqual(inputsOf(before.graph, 'a'), [before.id]);
  const beside = addBeside(serial.graph, serial.id, 'parallel', NEUTRAL_GRADE)!;
  const mixer = beside.graph.nodes.find((n) => n.kind === 'parallel')!;
  assert.deepEqual(inputsOf(beside.graph, mixer.id), [serial.id, beside.id]);
  assert.deepEqual(inputsOf(beside.graph, OUT), [mixer.id]);
  // A third goes into the same mixer.
  const third = addBeside(beside.graph, beside.id, 'parallel', NEUTRAL_GRADE)!;
  assert.equal(third.graph.nodes.filter((n) => n.kind === 'parallel').length, 1);
  assert.equal(new Set(third.graph.nodes.map((n) => `${n.x},${n.y}`)).size, third.graph.nodes.length);
  // Taken out again, the mixer goes with the second last of them.
  const less = removeNodes(third.graph, new Set([third.id, beside.id]));
  assert.deepEqual(less.nodes.map((n) => n.id), ['a', serial.id]);
  assert.deepEqual(inputsOf(less, OUT), [serial.id]);
  assert.deepEqual(removeNodes(g, new Set(['a'])).nodes.length, 1);
  // Never round.
  assert.equal(connect(serial.graph, serial.id, 'a'), null);
  assert.equal(connect(serial.graph, 'a', 'a'), null);
  assert.deepEqual(inputsOf(connect(serial.graph, 'a', OUT)!, OUT), ['a']);
  assert.deepEqual(disconnect(g, { from: 'a', to: OUT }).links, [{ from: IN, to: 'a' }]);
  assert.equal(addOutside(g, 'a', NEUTRAL_GRADE), null);
  const out = addOutside({ ...g, nodes: [{ ...g.nodes[0], window: WINDOW }] }, 'a', NEUTRAL_GRADE)!;
  assert.equal(out.graph.nodes.find((n) => n.id === out.id)!.window!.outside, true);
  const tidy = tidyGraph(third.graph);
  assert.equal(new Set(tidy.nodes.map((n) => `${n.x},${n.y}`)).size, tidy.nodes.length);
});

test('a saved graph is read safely', () => {
  assert.equal(cleanGraph(null), undefined);
  assert.equal(cleanGraph({ nodes: [] }), undefined);
  const g = cleanGraph({
    nodes: [node('a', NEUTRAL_GRADE), node('a', NEUTRAL_GRADE), node('in', NEUTRAL_GRADE), { id: 'b', look: 'nothing' }, { id: 'c', kind: 'node', look: 'warm', strength: 7, x: -5, y: 'z' }, null],
    links: [{ from: 'in', to: 'a' }, { from: 'c', to: 'a' }, { from: 'a', to: 'c' }, { from: 'c', to: 'zzz' }, { from: 'c', to: 'out' }, { from: 'c', to: 'in' }],
  })!;
  assert.deepEqual(g.nodes.map((n) => [n.id, n.look, n.strength]), [['a', 'grade', 1], ['c', 'warm', 1]]);
  assert.deepEqual(g.links, [{ from: 'in', to: 'a' }, { from: 'a', to: 'c' }, { from: 'c', to: 'out' }]);
});

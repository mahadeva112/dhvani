import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ffmpeg from 'ffmpeg-static';
import { stepFilters, stepSettings, writeStepFiles } from './gradeSteps.js';
import { buildExportArgs, lookSettings } from './videoExport.js';
import { looksForExport, NEUTRAL_GRADE } from '../../services/videoLooks.ts';
import { ANY_PICK, compileGraph } from '../../services/colourGraph.ts';
import { runTable } from '../../services/gradeBake.ts';

const bad = () => new Error('bad steps');
const wheel = (master, color = '#ffffff') => ({ master, color });
const node = (id, grade, more = {}) => ({ id, kind: 'node', x: 0, y: 0, look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, ...grade }, ...more });
/** Eight patches across, four down, of colours all over the place. */
const W = 128;
const H = 64;
const patch = (x, y) => {
  const n = Math.floor(x / 16) + 8 * Math.floor(y / 16);
  return [((n * 37) % 11) / 10, ((n * 53) % 7) / 6, ((n * 29) % 9) / 8];
};
const WINDOW = { x: 0.25, y: 0.5, w: 0.5, h: 1 };
/** What the preview shows at a pixel. */
const shown = (steps, c, inside) => {
  const pictures = [c];
  const read = (p) => {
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
      const w = (s.weight ? read(s.weight)[0] : 1) * (s.window ? Number(inside) : 1) * (s.amount ?? 1);
      pictures.push(a.map((v, i) => v + w * (b[i] - v)));
    }
  }
  return pictures.at(-1);
};
const GRAPHS = {
  'a window in a row of nodes': {
    nodes: [node('a', { contrast: 1.2, temperature: 20 }), node('b', { gain: wheel(0.6), saturation: 0.2 }, { window: WINDOW }), node('c', { lift: wheel(0.06, '#c0d0ff') })],
    links: [{ from: 'in', to: 'a' }, { from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'out' }],
  },
  'a parallel mixer with a window in one way': {
    nodes: [node('a', { offset: wheel(0.05) }), node('b', { gain: wheel(1.3) }, { window: WINDOW }), node('c', { saturation: 0.5 }), node('m', {}, { kind: 'parallel' })],
    links: [{ from: 'in', to: 'a' }, { from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'm' }, { from: 'c', to: 'm' }, { from: 'm', to: 'out' }],
  },
  'a layer mixer with a picked colour in a window': {
    nodes: [node('a', { saturation: 0 }), node('b', { saturation: 1.6 }, { window: { ...WINDOW, outside: true }, pick: { ...ANY_PICK, hue: 0, range: 50 } }), node('m', {}, { kind: 'layer' })],
    links: [{ from: 'in', to: 'a' }, { from: 'in', to: 'b' }, { from: 'a', to: 'm' }, { from: 'b', to: 'm' }, { from: 'm', to: 'out' }],
  },
};

for (const [name, graph] of Object.entries(GRAPHS))
  for (const strength of [1, 0.6])
    test(`${name}, at ${strength * 100} %: the MP4's picture is the preview's`, async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grade-'));
      try {
        const [raw] = looksForExport([{ id: 'l', start: 0, end: 0.1, look: 'grade', strength, graph }], 0, 1);
        assert.equal(raw.lut, undefined);
        const [look] = lookSettings(JSON.parse(JSON.stringify([raw])), 0, 1);
        await writeStepFiles(look.steps, dir, 'look');
        const picture = Buffer.alloc(W * H * 3 * 2);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) patch(x, y).forEach((v, c) => picture.writeUInt16LE(Math.round(v * 65535), ((y * W + x) * 3 + c) * 2));
        fs.writeFileSync(path.join(dir, 'in.raw'), Buffer.concat([picture, picture, picture]));
        const filters = stepFilters(look.steps, {
          input: '[0:v]', output: '[v]', tag: 't', width: W, height: H, on: 'between(t,0,0.1)', format: 'rgb48le', filePath: (f) => `'${f.replace(/\\/g, '/').replace(/:/g, '\\:')}'`,
          place: (win, k, size) => `${win[k]}*${size}`,
        });
        const out = path.join(dir, 'out.raw');
        // Three pictures at 10 a second: the third is after the look.
        execFileSync(ffmpeg, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-s', `${W}x${H}`, '-r', '10', '-i', path.join(dir, 'in.raw'), '-filter_complex', filters.join(';'), '-map', '[v]', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-y', out]);
        const got = fs.readFileSync(out);
        assert.equal(got.length, picture.length * 3);
        const steps = compileGraph(graph, strength);
        let worst = 0;
        let changed = 0;
        for (let y = 8; y < H; y += 16)
          for (let x = 8; x < W; x += 16) {
            const c = patch(x, y);
            const want = shown(steps, c, (x < W / 2) !== Boolean(graph.nodes[1].window.outside));
            for (let k = 0; k < 3; k++) {
              const at = ((y * W + x) * 3 + k) * 2;
              worst = Math.max(worst, Math.abs(got.readUInt16LE(at) / 65535 - want[k]));
              changed = Math.max(changed, Math.abs(want[k] - c[k]));
              assert.ok(Math.abs(got.readUInt16LE(picture.length * 2 + at) / 65535 - c[k]) < 0.002, 'after its time the picture is as it came');
            }
          }
        assert.ok(changed > 0.1, 'the look does something');
        assert.ok(worst < 0.004, `the furthest is ${worst.toFixed(4)} off`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

test('steps from a request are checked', () => {
  const windowOf = (w) => (w.w > 0 ? w : null);
  assert.equal(stepSettings(undefined, windowOf, bad), null);
  for (const raw of [[], 'x', [{ kind: 'merge', a: { reg: 1 }, b: { reg: 0 } }], [{ kind: 'merge', a: { reg: 0 }, b: { reg: 0, lut: { size: 2, data: 'AAAA' } } }], [{ kind: 'blur' }], [{ kind: 'add', base: { reg: 0 }, of: [] }], [{ kind: 'merge', a: { reg: 0 }, b: { reg: 0 }, window: { w: 0 } }]])
    assert.throws(() => stepSettings(raw, windowOf, bad), /bad steps/);
});

test('a graph with a window goes into the MP4 by its steps, one without as one table', () => {
  const graph = GRAPHS['a window in a row of nodes'];
  const looks = lookSettings(JSON.parse(JSON.stringify(looksForExport([{ id: 'l', start: 0, end: 4, look: 'grade', strength: 1, graph }], 0, 4))), 0, 4);
  for (const s of looks[0].steps) for (const p of [s.a, s.b]) if (p.lut) p.file = 'C:/t.cube';
  looks[0].steps.find((s) => s.window).maskFile = 'C:/m.pgm';
  const args = buildExportArgs({ video: 'v.mp4', dub: 'd.wav', looks, duration: 4, width: 640, height: 360, encoder: { args: ['-c:v', 'libx264'] }, output: 'o.mp4' });
  const text = args[args.indexOf('-filter_complex') + 1];
  assert.match(text, /maskedmerge=enable='between\(t,0,4\)'/);
  assert.match(text, /gbrp12le/);
  const plain = { ...graph, nodes: graph.nodes.map(({ window: _w, ...n }) => n) };
  const [one] = looksForExport([{ id: 'l', start: 0, end: 4, look: 'grade', strength: 1, graph: plain }], 0, 4);
  assert.ok(one.lut && !one.steps);
});

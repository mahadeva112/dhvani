import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERAS } from './gradeBake.ts';
import { cameraEnter, isHdrCodec, runCameraHdr, takeCamera } from './hdrRoom.ts';
import { NEUTRAL_GRADE, type VideoLook } from './videoLooks.ts';

const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
const px = (id: string, v: number) => {
  const buf = Float32Array.of(v, v, v);
  runCameraHdr(id, buf);
  return [...buf];
};
/** The value a camera records `light` as, searched for. */
const codeOf = (id: string, light: number) => {
  const camera = CAMERAS.find((c) => c.id === id)!;
  let [lo, hi] = [0, 1];
  for (let n = 0; n < 40; n++) camera.light((lo + hi) / 2) < light ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
  return lo;
};

test('a grey card filmed in any log is at 38 % of HLG and white paper at 75 %, as BT.2408 has them; brighter goes on rising, never cut', () => {
  for (const { id } of CAMERAS) {
    const [r, g, b] = px(id, codeOf(id, 0.18));
    near(r, 0.378, 0.006, id);
    near(g, r, 0.004, id);
    near(b, r, 0.004, id);
    near(px(id, codeOf(id, 1))[1], 0.75, 0.006, id);
    for (let x = 0.3, last = 0; x <= 1; x += 0.02) {
      const v = px(id, x)[1];
      assert.ok(v > last && v < 1, `${id} at ${x}`);
      last = v;
    }
  }
  assert.equal(cameraEnter('slog3').lut.size > 16, true);
});

const look = (more: Partial<VideoLook>): VideoLook => ({ id: 'a', start: 0, end: 9, look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, camera: 'slog3', saturation: 1.2 }, ...more }) as VideoLook;

test('the camera comes out of a look and the rest of it stays; one that is not first, or on a part, says so', () => {
  const plain = takeCamera(look({}));
  assert.equal(plain.camera, 'slog3');
  assert.equal(plain.look.grade?.camera, undefined);
  assert.equal(plain.look.grade?.saturation, 1.2);
  const none = look({ grade: NEUTRAL_GRADE });
  assert.deepEqual(takeCamera(none), { look: none, camera: null });
  const node = (id: string, camera?: string, more = {}) => ({ id, kind: 'node', x: 0, y: 0, look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, ...(camera && { camera }) }, ...more });
  const graph = (nodes: unknown[], links: [string, string][]) => look({ grade: NEUTRAL_GRADE, graph: { nodes, links: links.map(([from, to]) => ({ from, to })) } as VideoLook['graph'] });
  const inRow: [string, string][] = [['in', '1'], ['1', '2'], ['2', 'out']];
  const first = takeCamera(graph([node('1', 'vlog'), node('2')], inRow));
  assert.equal(first.camera, 'vlog');
  assert.ok(first.look.graph!.nodes.every((n) => !n.grade?.camera));
  assert.throws(() => takeCamera(graph([node('1'), node('2', 'vlog')], inRow)), /first node/);
  assert.throws(() => takeCamera(look({ only: 'person' })), /first node/);
  assert.equal(takeCamera(graph([node('1', 'vlog', { off: true }), node('2')], inRow)).camera, null);
  assert.deepEqual([isHdrCodec('hlg'), isHdrCodec('pq'), isHdrCodec('h265x'), isHdrCodec(undefined)], [true, true, false, false]);
});

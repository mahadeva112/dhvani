import assert from 'node:assert/strict';
import test from 'node:test';
import { SHARED, addPiece, cutIn, keepColours, pieceOf, saidTime, say, largerSize } from './enlarge.ts';

test('a picture is cut in pieces of one size that cover it and share a little', () => {
  for (const size of [8, 100, 256, 257, 360, 640, 720, 1280, 1921]) {
    const { at, size: piece } = cutIn(size);
    assert.equal(piece % 8, 0);
    assert.ok(piece <= 256);
    assert.equal(at[0], 0);
    if (at.length > 1) assert.equal(at.at(-1)! + piece, size, `${size}`);
    else assert.ok(piece >= size);
    for (let n = 1; n < at.length; n++) assert.ok(at[n] - at[n - 1] <= piece - SHARED, `${size}: ${at} of ${piece}`);
  }
});

const W = 200;
const H = 90;
const picture = () => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([x, (y * 2) % 256, (x + y) % 256, 255], (y * W + x) * 4);
  return d;
};
/** What the model would give if it only doubled each pixel. */
const doubled = (piece: Float32Array, pw: number, ph: number) => {
  const out = new Float32Array(piece.length * 4);
  for (let c = 0; c < 3; c++) for (let y = 0; y < ph * 2; y++) for (let x = 0; x < pw * 2; x++) out[(c * ph * 2 + y) * pw * 2 + x] = piece[(c * ph + (y >> 1)) * pw + (x >> 1)];
  return out;
};

test('the pieces put together again are the picture, with no seam', () => {
  const small = picture();
  const [across, down] = [cutIn(W, 64), cutIn(H, 64)];
  assert.ok(across.at.length > 2);
  const sum = new Float32Array(W * H * 16);
  for (const y of down.at) for (const x of across.at) addPiece(sum, W * 2, H * 2, doubled(pieceOf(small, W, H, x, y, across.size, down.size), across.size, down.size), x, y, across.size, down.size, { w: W, h: H });
  const data = new Uint8ClampedArray(W * H * 16);
  for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) data.set(small.subarray(((y >> 1) * W + (x >> 1)) * 4, ((y >> 1) * W + (x >> 1)) * 4 + 4), (y * W * 2 + x) * 4);
  const plain = data.slice();
  keepColours(data, sum, W * 2, H * 2);
  let worst = 0;
  for (let i = 0; i < data.length; i++) worst = Math.max(worst, Math.abs(data[i] - plain[i]));
  assert.ok(worst <= 1, `${worst} off`);
});

test('the colours stay the file’s own, the detail is the model’s', () => {
  const [w, h] = [64, 48];
  const plain = new Uint8ClampedArray(w * h * 4).fill(120);
  const sum = new Float32Array(w * h * 4);
  // Fine stripes, all of it 20 too dark.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sum.set([100 + (x % 2 ? 9 : -9), 100, 100, 1], (y * w + x) * 4);
  keepColours(plain, sum, w, h);
  assert.deepEqual([plain[0], plain[4], plain[1]], [111, 129, 120]);
});

test('a piece counts less where its neighbour does', () => {
  assert.equal(say(0, 100, true, false), 1);
  assert.ok(say(0, 100, false, false) < 0.05 && say(50, 100, false, false) === 1);
  assert.equal(saidTime(43), 'about 45 s');
  assert.equal(saidTime(380), 'about 6 min');
});

test('a stretch comes out twice as large, or as large as its frames can be drawn on', () => {
  assert.deepEqual(largerSize(1280, 720), { width: 2560, height: 1440 });
  assert.deepEqual(largerSize(1920, 1080), { width: 3840, height: 2160 });
  // A phone's tall video, and a very wide one: to 3,840, in the same shape.
  assert.deepEqual(largerSize(1080, 2340), { width: 1772, height: 3840 });
  assert.deepEqual(largerSize(2560, 1080), { width: 3840, height: 1620 });
  assert.equal(largerSize(3840, 1000), null);
  assert.equal(largerSize(3400, 1080), null);
});

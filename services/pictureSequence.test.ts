import test from 'node:test';
import assert from 'node:assert/strict';
import { packed, picturesApart } from './pictureSequence.ts';

const file = (name: string, size = 3) => new File([new Uint8Array(size)], name);
const row = (prefix: string, from: number, count: number, ext = 'png', digits = 4) => Array.from({ length: count }, (_, n) => file(`${prefix}${String(from + n).padStart(digits, '0')}.${ext}`));

test('a render’s numbered pictures are asked about, a film’s own kinds are one video at once, photographs stay photographs', () => {
  const render = row('shot_', 1, 24);
  const film = row('A001.', 86400, 30, 'exr', 7);
  const others = [file('logo.png'), file('talk.mp4'), ...row('IMG_', 2041, 5, 'jpg')];
  const mixed = [...render.slice(12), others[0], ...film, ...render.slice(0, 12), ...others.slice(1)];
  const { sure, ask, rest } = picturesApart(mixed);
  assert.deepEqual(sure.map((s) => [s.name, s.frames]), [['A001.[0086400-0086429]', 30]]);
  assert.deepEqual(ask.map((s) => [s.name, s.frames]), [['shot_[0001-0024]', 24]]);
  assert.deepEqual(ask[0].files.map((f) => f.name), render.map((f) => f.name), 'in order, however they came');
  assert.deepEqual(rest, others);
});

test('missing numbers are held; a day’s photographs, whose numbers jump, are left alone', () => {
  const [s] = picturesApart([...row('f', 1, 20), ...row('f', 23, 5)]).ask;
  assert.equal(s.frames, 27);
  assert.deepEqual(s.stays.slice(18, 22), [1, 3, 1, 1]);
  const day = Array.from({ length: 30 }, (_, n) => file(`IMG_20250102_1${String(n * 137).padStart(5, '0')}.jpg`));
  assert.deepEqual(picturesApart(day).ask, []);
  // TIFFs of another kind, each with its own number, are single pictures; one with no number too.
  const singles = picturesApart([file('scan 3.tif'), file('scan 900.tif'), file('poster.tiff')]);
  assert.deepEqual(singles.sure.map((x) => [x.name, x.frames]), [['scan 3', 1], ['scan 900', 1], ['poster', 1]]);
  assert.deepEqual(singles.rest, []);
  // A few scanned photographs are photographs too; a film's frames are not few.
  assert.deepEqual(picturesApart(row('scan', 1, 5, 'tif', 1)).sure.map((x) => [x.name, x.frames]), [1, 2, 3, 4, 5].map((n) => [`scan${n}`, 1]));
  assert.deepEqual(picturesApart(row('film', 1, 30, 'tif')).sure.map((x) => x.frames), [30]);
});

test('the same numbers from two folders are two videos, each in its own order', () => {
  const [a, b] = [row('shot_', 1, 20, 'exr'), row('shot_', 1, 20, 'exr')];
  const { sure } = picturesApart([...a, ...b]);
  assert.deepEqual(sure.map((s) => [s.name, s.frames]), [['shot_[0001-0020]', 20], ['shot_[0001-0020]', 20]]);
  assert.ok(sure[0].files.every((f, n) => f === a[n]) && sure[1].files.every((f, n) => f === b[n]));
});

test('packed: the list first, then every file whole', async () => {
  const body = new Uint8Array(await packed({ files: [file('a1.PNG', 4), file('a2.PNG', 7)], stays: [1, 2] }).arrayBuffer());
  const length = new DataView(body.buffer).getUint32(0, true);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length))), { kind: 'png', pictures: [{ size: 4, stays: 1 }, { size: 7, stays: 2 }] });
  assert.equal(body.length, 4 + length + 11);
});

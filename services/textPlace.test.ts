import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePlaces, faceTiles, faceWeight, fixedMarks, gridOf, lightAndDetail, sameFaces, stillWords, wordCells, type FaceBox, type FrameRead, type TextRoom } from './textPlace.ts';

const TALL = 9 / 16;
const WIDE = 16 / 9;
/** A frame that is dark and empty, but for what is put in it (boxes in shares of the picture). */
const frame = (aspect: number, put: { faces?: FaceBox[]; body?: number[][]; busy?: number[][]; light?: number[][]; marks?: number[][]; words?: number[][] } = {}): FrameRead => {
  const { cols, rows } = gridOf(aspect);
  const fill = (boxes: number[][] = []) => {
    const out = new Float32Array(cols * rows);
    for (const [x, y, w, h, v = 1] of boxes) for (let r = Math.floor(y * rows); r < Math.min(rows, (y + h) * rows); r++) for (let c = Math.floor(x * cols); c < Math.min(cols, (x + w) * cols); c++) out[r * cols + c] = v;
    return out;
  };
  return { cols, rows, faces: put.faces ?? [], body: fill(put.body), busy: fill(put.busy), light: fill(put.light), marks: fill(put.marks), words: fill(put.words) };
};
const face = (x: number, y: number, w: number, h: number, score = 0.9): FaceBox => ({ x, y, w, h, score });
const text = (frames: FrameRead[], over: Partial<TextRoom> = {}): TextRoom => ({ w: 0.7, h: 0.12, side: 'center', smaller: true, frames, ...over });
const over = (t: TextRoom, s: { x: number; y: number; size: number }, b: { x: number; y: number; w: number; h: number }) =>
  Math.max(0, Math.min(s.x + (t.w * s.size) / 2, b.x + b.w) - Math.max(s.x - (t.w * s.size) / 2, b.x)) * Math.max(0, Math.min(s.y + (t.h * s.size) / 2, b.y + b.h) - Math.max(s.y - (t.h * s.size) / 2, b.y));

test('an empty picture has the text low, whole, and clear of what a phone lays over it', () => {
  const [tall] = choosePlaces([text([frame(TALL)])], TALL);
  assert.ok(tall && Math.abs(tall.y - 0.68) < 0.02 && tall.x === 0.5 && tall.size === 1 && tall.shade === 0, JSON.stringify(tall));
  const [wide] = choosePlaces([text([frame(WIDE)], { h: 0.2 })], WIDE);
  assert.ok(wide && wide.y > 0.75 && wide.y + 0.1 <= 0.931, JSON.stringify(wide));
});

test('never over a face, in any shot that is under the text', () => {
  const low = face(0.3, 0.55, 0.4, 0.28);
  const high = face(0.3, 0.12, 0.4, 0.2);
  const t = text([frame(TALL, { faces: [low] }), frame(TALL, { faces: [high] })]);
  const [spot] = choosePlaces([t], TALL);
  assert.ok(spot);
  assert.equal(over(t, spot, low), 0);
  assert.equal(over(t, spot, high), 0);
});

test('a face the finder is hardly sure of counts where a person’s head is, not on a chest', () => {
  const unsure = face(0.4, 0.3, 0.2, 0.15, 0.52);
  assert.ok(faceWeight(unsure, frame(TALL, { body: [[0.35, 0.3, 0.3, 0.7]] })) >= 0.8);
  assert.ok(faceWeight(unsure, frame(TALL, { body: [[0.2, 0.05, 0.6, 0.95]] })) < 0.2);
  assert.equal(faceWeight(face(0.4, 0.3, 0.2, 0.15, 0.9), frame(TALL)), 1);
});

test('the words never touch a logo: smaller or a little aside before that', () => {
  // Down the left, all the height a text may have.
  const logo = { x: 0.02, y: 0.1, w: 0.15, h: 0.75 };
  const t = text([frame(TALL, { marks: [[logo.x, logo.y, logo.w, logo.h]] })]);
  const [spot] = choosePlaces([t], TALL);
  assert.ok(spot && over(t, spot, logo) === 0 && (spot.size < 1 || spot.x > 0.5), JSON.stringify(spot));
});

test('a crowd or a bright sky under it gets a darker halo, and an emptier part is taken first', () => {
  const [away] = choosePlaces([text([frame(TALL, { busy: [[0, 0.5, 1, 0.5, 0.3]] })])], TALL);
  assert.ok(away && away.y + 0.06 <= 0.52 && away.shade === 0, JSON.stringify(away));
  const [sky] = choosePlaces([text([frame(TALL, { light: [[0, 0, 1, 1, 0.8]] })])], TALL);
  assert.equal(sky?.shade, 1);
});

test('words already on the picture are not written over; a face that fills it is covered at the chin or the hair', () => {
  const plate = { x: 0.1, y: 0.62, w: 0.8, h: 0.08 };
  const t = text([frame(TALL, { words: [[plate.x, plate.y, plate.w, plate.h]] })]);
  assert.ok(over(t, choosePlaces([t], TALL)[0]!, { ...plate, y: 0.63, h: 0.06 }) === 0);
  const big = face(0, 0.1, 1, 0.75);
  const [spot] = choosePlaces([text([frame(TALL, { faces: [big] })])], TALL);
  assert.ok(spot!.y > 0.7 || spot!.y < 0.36, JSON.stringify(spot));
});

test('a line of letters is told from a crowd', () => {
  const [w, h] = [360, 640];
  const { cols, rows } = gridOf(TALL);
  const draw = (x0: number, y0: number, x1: number, y1: number) => Float32Array.from({ length: w * h }, (_, i) => (i % w >= x0 && i % w < x1 && i / w >= y0 && i / w < y1 && (i % w) % 6 < 3 ? 1 : 0.1));
  const lines = wordCells(draw(60, 400, 300, 440), w, h, cols, rows);
  assert.ok(lines[Math.floor((420 / 640) * rows) * cols + cols / 2] === 1 && lines[Math.floor((200 / 640) * rows) * cols + cols / 2] === 0);
  assert.equal(wordCells(draw(0, 250, 360, 640), w, h, cols, rows).reduce((a, b) => a + b, 0), 0);
});

test('letters that stand still count whole, what one frame of a shot takes for them less', () => {
  const frames = [[1, 0, 1], [1, 0, 0], [1, 1, 0]].map((w) => ({ words: Float32Array.from(w) }));
  stillWords(frames);
  assert.deepEqual(frames.map((f) => [...f.words].map((v) => Math.round(v * 10) / 10)), [[1, 0, 0.4], [1, 0, 0], [1, 0.4, 0]]);
});

test('one place through the film, unless moving is worth it', () => {
  const a = text([frame(TALL, { busy: [[0, 0.7, 1, 0.3, 0.04]] })]);
  const calm = text([frame(TALL)]);
  const spots = choosePlaces([a, calm, a], TALL);
  assert.equal(new Set(spots.map((s) => s!.y)).size, 1);
  const low = face(0.2, 0.5, 0.6, 0.4);
  const [first, second] = choosePlaces([text([frame(TALL, { busy: [[0, 0, 1, 0.55, 0.3]] })]), text([frame(TALL, { faces: [low] })])], TALL);
  assert.ok(first!.y > 0.55 && over(calm, second!, low) === 0);
});

test('a text put beside others already there keeps to their place', () => {
  const [spot] = choosePlaces([text([frame(TALL)])], TALL, { x: 0.5, y: 0.5 });
  assert.ok(Math.abs(spot!.y - 0.68) < 0.02 || Math.abs(spot!.y - 0.5) < 0.02);
  const near = choosePlaces([text([frame(TALL)])], TALL, { x: 0.5, y: 0.6 });
  assert.ok(near[0]!.y === 0.6);
});

test('a size the user has set is not touched, and a text with nothing read under it is left alone', () => {
  const logo = [[0.02, 0.1, 0.15, 0.75]];
  const spots = choosePlaces([text([frame(TALL, { marks: logo })], { smaller: false }), text([]), text([frame(TALL)])], TALL);
  assert.equal(spots[0]?.size, 1);
  assert.equal(spots[1], null);
  assert.ok(spots[2]);
});

test('a text wider or taller than there is room for still gets a place, or none, never an error', () => {
  for (const [w, h] of [[1.3, 0.1], [0.7, 0.95], [1.5, 1.5]]) assert.doesNotThrow(() => choosePlaces([text([frame(TALL)], { w, h }), text([frame(TALL)])], TALL));
  assert.ok(choosePlaces([text([frame(TALL)], { w: 0.92 })], TALL)[0]);
});

test('a design set to a side stays there, and on a wide picture leaves it for a face', () => {
  const t = text([frame(WIDE)], { w: 0.4, h: 0.2, side: 'left' });
  assert.equal(choosePlaces([t], WIDE)[0]!.side, 'left');
  const filled = face(0, 0, 0.48, 1);
  const [spot] = choosePlaces([{ ...t, frames: [frame(WIDE, { faces: [filled] })] }], WIDE);
  assert.ok(spot!.side === 'right' && over(t, spot!, filled) === 0, JSON.stringify(spot));
});

test('every part of a frame is looked at for faces, and one face seen twice is one', () => {
  for (const [w, h] of [[360, 640], [640, 360], [640, 640]]) {
    const tiles = faceTiles(w, h);
    assert.ok(tiles.length < 20, `${tiles.length}`);
    const small = tiles.filter((t) => t.side < Math.min(w, h));
    for (let x = 1; x < w; x += 20) for (let y = 1; y < h; y += 20) assert.ok(small.some((t) => x >= t.x && x <= t.x + t.side && y >= t.y && y <= t.y + t.side), `${w}x${h} ${x},${y}`);
  }
  assert.deepEqual(sameFaces([face(0.1, 0.1, 0.2, 0.2, 0.6), face(0.11, 0.1, 0.2, 0.2, 0.9), face(0.6, 0.6, 0.1, 0.1, 0.7)]).map((f) => f.score), [0.9, 0.7]);
});

test('a logo is what stays in shots that show different things', () => {
  const [w, h] = [90, 160];
  const picture = (n: number, logo = true) => {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = 0.05 + 0.5 * (((Math.floor((x + n * 4) / 15) * 7 + Math.floor((y + n * 7) / 15) * 13 + n * 5) % 11) / 11);
    if (logo) for (let y = 130; y < 138; y++) for (let x = 10; x < 22; x++) out[y * w + x] = x % 4 < 2 ? 0.95 : 0.05;
    return out;
  };
  const marks = fixedMarks(Array.from({ length: 8 }, (_, n) => picture(n)), w, h);
  assert.ok(marks);
  let [inside, outside] = [0, 0];
  marks.forEach((v, i) => v && (Math.floor(i / w) >= 127 && Math.floor(i / w) < 141 && i % w >= 7 && i % w < 25 ? inside++ : outside++));
  assert.ok(inside > 40 && outside < 30, `${inside} ${outside}`);
  assert.equal(fixedMarks(Array.from({ length: 8 }, () => picture(1)), w, h), null);
});

test('light and detail are told cell by cell', () => {
  const [w, h] = [40, 40];
  const grey = Float32Array.from({ length: w * h }, (_, i) => (i % w < 20 ? 0.5 : (i % 4 < 2 ? 1 : 0)));
  const { busy, light } = lightAndDetail(grey, w, h, 4, 4);
  assert.ok(busy[0] < 0.01 && busy[3] > 0.5 && Math.abs(light[0] - 0.5) < 0.01);
});

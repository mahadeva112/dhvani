import assert from 'node:assert/strict';
import test from 'node:test';
import { clipReader } from './clipWords.ts';

/* seenFind.ts reaches the page's own modules; its sums are tried here through the same file with those left out. */
import { registerHooks } from 'node:module';
registerHooks({
  resolve: (name, context, next) => (/apiClient|aiModel|personCutout/.test(name) ? { url: 'data:text/javascript,export const apiJson=0,openModel=0,runModel=0,openHiddenVideo=0,seekVideo=0', shortCircuit: true } : next(name === './clipWords' ? './clipWords.ts' : name, context)),
});
const { SIZE, SURE, asRow, isEnglish, lookTimes, momentsOf, nearness, squaresOf } = await import('./seenFind.ts');

test('words are cut as the list says, between a start and an end', () => {
  const vocab = { 'c</w>': 1, a: 2, b: 3, ab: 4, 'abc</w>': 5, 'b</w>': 6 };
  const read = clipReader({ model: { vocab, merges: ['a b', ['ab', 'c</w>']] } });
  assert.deepEqual(read('ABC  ab'), [49406, 5, 2, 6, 49407]);
  assert.equal(read('abc '.repeat(200)).length, 77);
});

test('a short video is looked at every second, a long one never more than 1500 times', () => {
  assert.deepEqual(lookTimes(3), [0.5, 1.5, 2.5]);
  assert.equal(lookTimes(0.4).length, 1);
  assert.equal(lookTimes(3600).length, 1500);
  assert.deepEqual(lookTimes(0), []);
});

test('a wide picture is seen to both its ends', () => {
  assert.deepEqual(squaresOf(1920, 1080), [[0, 0, 1080], [840, 0, 1080]]);
  assert.deepEqual(squaresOf(1080, 1920), [[0, 0, 1080], [0, 840, 1080]]);
  assert.deepEqual(squaresOf(1000, 1000), [[0, 0, 1000]]);
});

test('a stretch is found once, with where it starts and ends; what is not there is said to be not sure', () => {
  const times = Array.from({ length: 20 }, (_, i) => i + 0.5);
  const near = times.map(() => 0.1);
  for (const i of [4, 5, 6, 7]) near[i] = 0.16;
  near[6] = 0.17;
  for (const i of [15, 16]) near[i] = 0.155;
  const found = momentsOf(times, near);
  assert.deepEqual(found.map(({ t, start, end }) => [t, start, end]), [[6.5, 4, 8], [15.5, 15, 17]]);
  const none = momentsOf(times, times.map((_, i) => 0.09 + i / 1000));
  assert.equal(none.length, 1);
  assert.ok(none[0].score < SURE);
});

test('the nearest frame to the words is the one that shows them, by its best side', () => {
  const unit = (k: number) => Float32Array.from({ length: SIZE }, (_, i) => (i === k ? 0.4 : i < 40 ? 0.02 : 0));
  const rows = new Int8Array(SIZE * 4);
  [unit(100), unit(101), unit(102), unit(103)].forEach((r, n) => rows.set(asRow(r), n * SIZE));
  const near = nearness({ key: 'x', times: [0, 1], views: 2, rows }, Float32Array.from({ length: SIZE }, (_, i) => (i === 103 ? 1 : 0)), new Float32Array(SIZE));
  assert.ok(near[1] > 0.45 && near[0] < 0.05, near.join());
});

test('only words the model cannot read are put in English', () => {
  for (const q of ['a man on stage', 'café, 2 people']) assert.equal(isEnglish(q), true, q);
  for (const q of ['পাহাড়', 'मंच पर आदमी', 'a পাহাড়']) assert.equal(isEnglish(q), false, q);
});

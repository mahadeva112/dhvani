import test from 'node:test';
import assert from 'node:assert/strict';
import { saveLanes } from './saveLanes.ts';

const slowDisk = () => {
  const written: string[] = [];
  const ends: { end: () => void; fail: (err: Error) => void }[] = [];
  const lanes = saveLanes<string>(
    (value) =>
      new Promise<void>((resolve, reject) => {
        ends.push({ end: () => (written.push(value), resolve()), fail: reject });
      })
  );
  return { lanes, written, ends };
};
const turn = () => new Promise((r) => setTimeout(r, 0));

test('the states between are not written, the newest always is', async () => {
  const { lanes, written, ends } = slowDisk();
  const saves = ['1', '2', '3', '4'].map((v) => lanes.save('a', v));
  assert.equal(ends.length, 1);
  ends[0].end();
  await saves[0];
  await turn();
  assert.equal(ends.length, 2);
  let settled = false;
  void saves[1].then(() => (settled = true));
  await turn();
  assert.equal(settled, false, 'a joined save is not said to be done before it is');
  ends[1].end();
  await Promise.all(saves);
  assert.deepEqual(written, ['1', '4']);
});

test('one project does not wait for another', () => {
  const { lanes, ends } = slowDisk();
  void lanes.save('a', 'a1');
  void lanes.save('b', 'b1');
  assert.equal(ends.length, 2);
});

test('after a failed save the newest state is still written', async () => {
  const { lanes, written, ends } = slowDisk();
  const first = lanes.save('a', '1');
  const second = lanes.save('a', '2');
  ends[0].fail(new Error('full'));
  await assert.rejects(first, /full/);
  await turn();
  ends[1].end();
  await second;
  assert.deepEqual(written, ['2']);
  const third = lanes.save('a', '3');
  await turn();
  ends[2].end();
  await third;
  assert.deepEqual(written, ['2', '3']);
});

test('a project deleted is not saved again by what waited', async () => {
  const { lanes, written, ends } = slowDisk();
  void lanes.save('a', '1');
  const waiting = lanes.save('a', '2');
  const cleared = lanes.clear('a');
  await waiting;
  ends[0].end();
  await cleared;
  await turn();
  assert.deepEqual(written, ['1']);
  assert.equal(ends.length, 1);
});

test('a save asked for in a while takes what comes until then with it, and is written once', async () => {
  const { lanes, written, ends } = slowDisk();
  const saves = ['1', '2', '3'].map((v) => lanes.save('a', v, 20));
  assert.equal(ends.length, 0);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ends.length, 1);
  ends[0].end();
  await Promise.all(saves);
  await turn();
  assert.deepEqual(written, ['3']);
});

test('a save asked for now does not wait, and the one waiting goes with it', async () => {
  const { lanes, written, ends } = slowDisk();
  const waits = lanes.save('a', '1', 10_000);
  const now = lanes.save('a', '2');
  assert.equal(ends.length, 1);
  ends[0].end();
  await Promise.all([waits, now]);
  assert.deepEqual(written, ['2']);
});

test('a project deleted while its save waits for its time is not saved', async () => {
  const { lanes, ends } = slowDisk();
  const waits = lanes.save('a', '1', 10);
  await lanes.clear();
  await waits;
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(ends.length, 0);
  void lanes.save('a', '2');
  assert.equal(ends.length, 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addTakes, dropTake, keepTake, playTake, takesOf } from './clipTakes.ts';
import type { VideoInsert } from './videoEdit.ts';

const file = (name: string) => ({ name, size: 1 }) as File;
const clip: VideoInsert = { id: 'c', file: file('a'), start: 4, duration: 20, length: 5, from: 3, speed: 2, opacity: 0.5 };
const b = { file: file('b'), duration: 30, from: 1 };
const short = { file: file('s'), duration: 6, from: 0 };

test('takes are added after what plays, and picked in its place', () => {
  assert.equal(takesOf(clip), null);
  const two = addTakes(clip, [b, short]);
  assert.deepEqual([two.file.name, two.takes!.at, two.takes!.list.map((t) => t.file.name)], ['a', 0, ['a', 'b', 's']]);
  const on = playTake(two, 1, 'd', 99)!;
  assert.deepEqual([on.id, on.file.name, on.start, on.length, on.from, on.speed, on.opacity, on.takes!.at], ['d', 'b', 4, 5, 1, 2, 0.5, 1]);
  assert.equal(playTake(two, 9, 'd', 99), null);
});

test('each take keeps where it was slipped to', () => {
  const on = playTake(addTakes(clip, [b]), 1, 'd', 99)!;
  const slipped = { ...on, from: 8 };
  const back = playTake(slipped, 0, 'e', 99)!;
  assert.deepEqual([back.file.name, back.from], ['a', 3]);
  assert.equal(playTake(back, 1, 'f', 99)!.from, 8);
});

test('a take too short ends the clip early, and the next one fills the place again', () => {
  const on = playTake(addTakes(clip, [b, short]), 2, 'd', 99)!;
  assert.deepEqual([on.length, on.takes!.span], [3, 5]);
  const back = playTake(on, 0, 'e', 99)!;
  assert.deepEqual([back.length, back.takes!.span], [5, undefined]);
  assert.equal(playTake({ ...on, length: 2 }, 0, 'e', 99)!.length, 2, 'trimmed by hand since: that stands');
});

test('taken out, or only one kept', () => {
  const three = playTake(addTakes(clip, [b, short]), 1, 'd', 99)!;
  assert.deepEqual([dropTake(three, 0).takes!.at, dropTake(three, 0).takes!.list.length], [0, 2]);
  assert.equal(dropTake(three, 1), three, 'the one that plays stays');
  assert.equal(dropTake(addTakes(clip, [b]), 1).takes, undefined);
  assert.equal(keepTake(three).takes, undefined);
  const still = playTake(addTakes(clip, [{ file: file('p'), duration: 1, from: 0, still: 'image' }]), 1, 'd', 99)!;
  assert.deepEqual([still.still, still.freeze, still.length], ['image', true, 5]);
  assert.equal(playTake(still, 0, 'e', 99)!.freeze, undefined);
});

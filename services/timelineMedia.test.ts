import test from 'node:test';
import assert from 'node:assert/strict';
import { trackOver } from './timelineMedia.ts';

const on = (track: number, top: number, empty = false) => ({ track, top, bottom: top + 40, empty });

test('over the top track a file makes a new one', () => {
  assert.deepEqual(trackOver([on(3, 100), on(2, 140), on(1, 180)], 0), { track: 4, fresh: true, edge: 100 });
  assert.deepEqual(trackOver([on(1, 180)], 0), { track: 2, fresh: true, edge: 180 }, 'over V1 alone: V2');
});

test('an empty top track is used, not one more over it', () => {
  assert.deepEqual(trackOver([on(2, 140, true), on(1, 180)], 0), { track: 2, fresh: false, edge: 140 });
});

test('tracks scrolled out of sight still count, and "over" starts at the pane', () => {
  assert.deepEqual(trackOver([on(4, 20), on(3, 60), on(2, 100)], 80), { track: 5, fresh: true, edge: 80 });
  assert.equal(trackOver([], 0), null);
  assert.equal(trackOver([{ track: 2, top: 50, bottom: 50, empty: false }], 0), null, 'folded away: nowhere to be over');
});

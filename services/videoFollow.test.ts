import test from 'node:test';
import assert from 'node:assert/strict';
import { catchUpRate, createFollowState, followClock, seekLanded, JUMP } from './videoFollow.ts';

const fakeVideo = (currentTime: number, playbackRate = 1) => ({ currentTime, playbackRate, seeking: false, readyState: 4 });

test('a playing picture a little off the clock is nudged, never seeked', () => {
  const state = createFollowState();
  for (const drift of [0.05, 0.2, 0.4, -0.05, -0.2, -0.4]) {
    const v = fakeVideo(10 + drift);
    assert.equal(followClock(v, 10, true, 1, state, 0), 'rate');
    assert.equal(v.currentTime, 10 + drift, `drift ${drift} must not seek`);
    // Ahead runs slower, behind runs faster, never past 15%.
    if (drift > 0) assert.ok(v.playbackRate < 1 && v.playbackRate >= 0.85);
    else assert.ok(v.playbackRate > 1 && v.playbackRate <= 1.15);
  }
});

test('on the clock it plays at the clock rate', () => {
  const v = fakeVideo(10.01, 1.07);
  followClock(v, 10, true, 1, createFollowState(), 0);
  assert.equal(v.playbackRate, 1);
  assert.equal(catchUpRate(0.005, 1.5), 1.5);
});

test('a jump seeks once, ahead by how long seeks take', () => {
  const state = createFollowState();
  state.seekLag = 0.3;
  const v = fakeVideo(10);
  assert.equal(followClock(v, 10 + JUMP + 1, true, 1, state, 1000), 'seek');
  assert.ok(Math.abs(v.currentTime - (11.5 + 0.3)) < 1e-9);
  // While that seek lands nothing more is asked.
  const landing = { ...v, seeking: true };
  assert.equal(followClock(landing, 12, true, 1, state, 1100), 'wait');
  seekLanded(state, 1200);
  assert.ok(Math.abs(state.seekLag - 0.25) < 1e-9);
  assert.equal(state.seekAskedAt, null);
});

test('the seek never goes past the end of the file', () => {
  const v = fakeVideo(0);
  followClock(v, 9.9, true, 1, createFollowState(), 0, 10);
  assert.equal(v.currentTime, 10);
});

test('paused, the picture goes to the exact frame at the clock rate', () => {
  const state = createFollowState();
  const v = fakeVideo(10, 1.1);
  assert.equal(followClock(v, 10.05, false, 1, state, 0), 'seek');
  assert.equal(v.currentTime, 10.05);
  assert.equal(v.playbackRate, 1);
  assert.equal(followClock(v, 10.055, false, 1, state, 0), 'still');
});

test('rates follow a faster clock and change in fine steps', () => {
  const rate = catchUpRate(-0.1, 2);
  assert.ok(rate > 2 && rate <= 2.3);
  assert.ok(Math.abs(rate / 0.005 - Math.round(rate / 0.005)) < 1e-6);
});

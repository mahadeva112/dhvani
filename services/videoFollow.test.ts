import test from 'node:test';
import assert from 'node:assert/strict';
import { catchUpRate, clockStalled, createFollowState, followClock, seekLanded, JUMP, ON_CLOCK, STALL, START } from './videoFollow.ts';

const fakeVideo = (currentTime: number, playbackRate = 1) => ({ currentTime, playbackRate, seeking: false, readyState: 4 });

test('a playing picture a little off the clock is nudged, never seeked', () => {
  for (const drift of [0.05, 0.2, 0.4, -0.05, -0.2, -0.4]) {
    const v = fakeVideo(10 + drift);
    assert.equal(followClock(v, 10, true, 1, createFollowState(), 0), 'rate');
    assert.equal(v.currentTime, 10 + drift, `drift ${drift} must not seek`);
    // Ahead runs slower, behind runs faster, never past 8%.
    if (drift > 0) assert.ok(v.playbackRate < 1 && v.playbackRate >= 0.92 - 1e-9, `drift ${drift}: ${v.playbackRate}`);
    else assert.ok(v.playbackRate > 1 && v.playbackRate <= 1.08 + 1e-9, `drift ${drift}: ${v.playbackRate}`);
  }
});

test('within a frame or so of the clock the rate is left alone', () => {
  const v = fakeVideo(10 + START * 0.9, 1);
  followClock(v, 10, true, 1, createFollowState(), 0);
  assert.equal(v.playbackRate, 1);
  assert.equal(catchUpRate(ON_CLOCK / 2, 1.5), 1.5);
});

test('a picture left at a catch-up rate goes back to the clock rate once on the clock', () => {
  const v = fakeVideo(10.005, 1.07);
  followClock(v, 10, true, 1, createFollowState(), 0);
  assert.equal(v.playbackRate, 1);
});

test('noisy readings around the clock never change the rate', () => {
  const state = createFollowState();
  const v = fakeVideo(0);
  let changes = 0;
  let rate = v.playbackRate;
  // 10 s at 60 frames a second, each reading off by up to ±30 ms of noise.
  for (let i = 0; i < 600; i++) {
    const now = i * (1000 / 60);
    const t = now / 1000;
    v.currentTime = t + 0.03 * Math.sin(i * 2.3) * Math.cos(i * 0.7);
    followClock(v, t, true, 1, state, now);
    if (v.playbackRate !== rate) {
      changes++;
      rate = v.playbackRate;
    }
  }
  assert.equal(changes, 0);
});

test('a real drift is closed with few rate changes, then the clock rate again', () => {
  const state = createFollowState();
  const v = fakeVideo(0.3);
  let changes = 0;
  let rate = v.playbackRate;
  let pos = 0.3;
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 12; i++) {
    const now = i * dt * 1000;
    const t = i * dt;
    pos += dt * v.playbackRate;
    v.currentTime = pos;
    followClock(v, t, true, 1, state, now);
    if (v.playbackRate !== rate) {
      changes++;
      rate = v.playbackRate;
    }
  }
  const left = pos - (60 * 12 - 1) * dt;
  assert.ok(Math.abs(left) < START, `still ${left} off`);
  assert.equal(v.playbackRate, 1);
  // At most a few changes a second while catching up, not one a frame.
  assert.ok(changes <= 20, `${changes} rate changes`);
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

test('rates follow a faster clock in coarse steps of it', () => {
  const rate = catchUpRate(-0.1, 2);
  assert.ok(rate > 2 && rate <= 2 * 1.08 + 1e-9);
  const share = rate / 2 - 1;
  assert.ok(Math.abs(share / 0.01 - Math.round(share / 0.01)) < 1e-6);
});

test('a clock that stops while playing holds the picture instead of replaying it', () => {
  const state = createFollowState();
  // Playing on: the clock moves every frame, never a stall.
  for (let i = 0; i < 60; i++) assert.equal(clockStalled(state, 2 + i / 60, true, i * (1000 / 60)), false);
  // The audio waits for data: its time stands at 3 s.
  const stopAt = 60 * (1000 / 60);
  assert.equal(clockStalled(state, 3, true, stopAt), false);
  assert.equal(clockStalled(state, 3, true, stopAt + STALL / 2), false);
  assert.equal(clockStalled(state, 3, true, stopAt + STALL + 1), true);
  assert.equal(clockStalled(state, 3, true, stopAt + 2000), true);
  // It moves again: the picture follows at once.
  assert.equal(clockStalled(state, 3.01, true, stopAt + 2016), false);
  // Paused is never a stall.
  assert.equal(clockStalled(state, 3.01, false, stopAt + 5000), false);
  assert.equal(clockStalled(state, 3.01, true, stopAt + 5000), false);
});

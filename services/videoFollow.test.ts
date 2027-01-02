import test from 'node:test';
import assert from 'node:assert/strict';
import { catchUpRate, CHASE_LOOK, clockStalled, createFollowState, followClock, seekLanded, JUMP, ON_CLOCK, STALL, START, onFrame } from './videoFollow.ts';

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
  assert.equal(v.currentTime, onFrame(10.05));
  // A time worked out a hair short of the frame's own start still shows that frame (25 a second: number 40, not 39).
  const worked = 1 + (7.8 - 7.2);
  assert.ok(worked < 1.6);
  assert.equal(Math.floor(onFrame(worked) * 25), 40);
  assert.equal(Math.floor(onFrame(1.6) * 25), 40);
  assert.equal(v.playbackRate, 1);
  assert.equal(followClock(v, 10.0515, false, 1, state, 0), 'still');
});

test('each step of a frame moves a standing picture, at 23.976 as at 60 a second', () => {
  for (const fps of [24000 / 1001, 25, 60000 / 1001, 60]) {
    const state = createFollowState();
    const v = fakeVideo(0);
    const shown = (n: number) => Math.floor(v.currentTime * fps + 1e-6) === n;
    for (let n = 1; n <= 60; n++) {
      assert.equal(followClock(v, n / fps, false, 1, state, 0), 'seek', `${fps}: frame ${n}`);
      assert.ok(shown(n), `${fps}: ${v.currentTime} is not frame ${n}`);
      assert.equal(followClock(v, n / fps, false, 1, state, 0), 'still');
    }
    for (let n = 59; n >= 0; n--) assert.ok(followClock(v, n / fps, false, 1, state, 0) === 'seek' && shown(n), `${fps}: back to ${n}`);
  }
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

/**
 * A file with a key frame each `gap` seconds, decoded `speed` times as fast as
 * it plays: a seek takes as long as the way from the key frame before it.
 * Plays from 0; at 1 s the playhead jumps to `to`. Returns how long the
 * picture stood on one frame, how many seeks it took, and how far off it was
 * at the end.
 */
const playOn = (gap: number, speed: number, to: number, seconds = 20, base = 1) => {
  const state = createFollowState();
  const v = { currentTime: 0, playbackRate: base, seeking: false, readyState: 4 };
  let lands = Infinity;
  let stood = 0;
  let seeks = 0;
  const dt = 1 / 60;
  let t = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const now = i * dt * 1000;
    t += dt * base;
    if (i === 60) t = to;
    if (v.seeking && now >= lands) {
      v.seeking = false;
      seekLanded(state, now);
    }
    if (!v.seeking) v.currentTime += dt * Math.min(v.playbackRate, speed);
    if (v.seeking || v.playbackRate < 0.5) stood += dt;
    if (followClock(v, t, true, base, state, now) === 'seek') {
      seeks += 1;
      v.seeking = true;
      lands = now + Math.max(5, ((v.currentTime % gap) / speed) * 1000);
    }
  }
  return { stood, seeks, off: Math.abs(v.currentTime - t) };
};

test('few key frames: the picture stands for one seek at most, then catches up, and is on the clock again', () => {
  // A jump to 19 s behind its key frame: 2.4 s to decode. It used to be asked for again and again.
  const slow = playOn(20, 8, 59);
  assert.ok(slow.stood < 2.7, `stood ${slow.stood.toFixed(1)} s`);
  assert.equal(slow.seeks, 1);
  assert.ok(slow.off < 0.05, `${slow.off} off`);
  for (const to of [3, 11, 24, 39.5, 47, 75]) {
    const out = playOn(20, 8, to);
    assert.ok(out.stood < 2.8 && out.seeks <= 2 && out.off < 0.05, `to ${to}: ${JSON.stringify(out)}`);
  }
  // Many key frames: nothing to notice.
  const light = playOn(0.5, 30, 59);
  assert.ok(light.stood < 0.2 && light.seeks === 1 && light.off < 0.05, JSON.stringify(light));
});

test('a computer that decodes hardly faster than it plays seeks again, further ahead, and waits there', () => {
  const out = playOn(4, 1.3, 62, 30);
  assert.ok(out.off < 0.05, JSON.stringify(out));
  assert.ok(out.seeks <= 4, JSON.stringify(out));
  assert.ok(out.stood < 12, JSON.stringify(out));
});

test('landed ahead it waits for the clock; a clock moved back by hand is followed at once', () => {
  const state = createFollowState();
  const v = fakeVideo(12);
  seekLanded({ ...state, seekAskedAt: 0 } as never, 0);
  state.landed = true;
  assert.equal(followClock(v, 10, true, 1, state, 0), 'hold');
  assert.ok(v.playbackRate < 0.1);
  assert.equal(followClock(v, 11, true, 1, state, 1000), 'hold');
  assert.equal(followClock(v, 5, true, 1, state, 1100), 'seek');
  assert.equal(v.playbackRate, 1);
  const on = createFollowState();
  on.landed = true;
  const w = fakeVideo(12);
  followClock(w, 11, true, 1, on, 0);
  assert.equal(followClock(w, 12, true, 1, on, 1000), 'rate');
  assert.equal(w.playbackRate, 1);
});

test('catching up that gains nothing gives way to a seek', () => {
  const state = createFollowState();
  state.landed = true;
  const v = fakeVideo(10);
  assert.equal(followClock(v, 12, true, 1, state, 0), 'chase');
  assert.ok(v.playbackRate > 2);
  assert.equal(followClock(v, 12 + 0.01, true, 1, state, CHASE_LOOK - 10), 'chase');
  assert.equal(followClock(v, 12 + CHASE_LOOK / 1000, true, 1, state, CHASE_LOOK + 1), 'seek');
});

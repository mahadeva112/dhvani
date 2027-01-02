/**
 * Keeps a silent <video> on the player's clock the way an editor's viewer
 * does: small drift is closed by running the picture a touch faster or
 * slower, never by a seek. A seek makes the picture stop while it decodes
 * from the last keyframe, and by the time it lands the clock has moved on,
 * so seeking for every 0.2 s of drift froze the picture again and again.
 * Only a real jump (the playhead moved, a clip started late) seeks, and then
 * a little ahead, by as long as the last seeks took to land.
 *
 * The rate is left alone while the picture is within a frame or so of the
 * clock. Two clocks read in the same frame disagree by up to a frame of
 * noise, and a picture whose rate was set from each reading changed rate
 * almost every frame: each change makes the browser re-time its frames, so
 * the picture shook. The drift is smoothed first, a correction starts only
 * past START and runs until the picture is back on the clock, and a rate is
 * held for a while before another is set.
 *
 * In a file with few key frames one seek can take seconds: the picture is
 * decoded from the last key frame on. It was aimed at most 0.6 s ahead then,
 * so it always landed late and was asked for again at once: the playhead ran
 * on and the picture stood on one frame (user report, 2027-01-02). Now a seek
 * that lands behind the clock is caught up by playing fast, one that lands
 * ahead waits there, and the next is aimed as far ahead as the last one took.
 */

/** The parts of a <video> element this reads and sets. */
export interface FollowedVideo {
  currentTime: number;
  playbackRate: number;
  readonly seeking: boolean;
  readonly readyState: number;
}

export interface FollowState {
  /** How long seeks on this file take to land, seconds (a running average). */
  seekLag: number;
  /** When the seek under way was asked for (performance.now()), or null. */
  seekAskedAt: number | null;
  /** The picture's drift from the clock, smoothed, seconds (ahead positive); null until read. */
  drift: number | null;
  /** When `drift` was last read (performance.now()). */
  driftAt: number;
  /** A drift past START is being closed, until it is back under ON_CLOCK. */
  catching: boolean;
  /** When a catch-up rate was last set (performance.now()). */
  rateAt: number;
  /** The clock's last reading while playing, and when it last moved (performance.now()); null when not playing. */
  clockTime: number | null;
  clockMovedAt: number;
  /** A seek has landed and nothing was read since. */
  landed: boolean;
  /** Landed ahead of the clock: how far it still is, seconds, while it waits there. */
  hold: number | null;
  /** Landed behind: how far it was, and when that was read, while it plays fast to catch up. */
  chase: { behind: number; at: number } | null;
}

export const createFollowState = (): FollowState => ({
  seekLag: 0.15,
  seekAskedAt: null,
  drift: null,
  driftAt: 0,
  catching: false,
  rateAt: Number.NEGATIVE_INFINITY,
  clockTime: null,
  clockMovedAt: 0,
  landed: false,
  hold: null,
  chase: null,
});

/** Drift this small is the picture on the clock: a correction ends here. */
export const ON_CLOCK = 0.012;
/** A correction starts only past this drift (a little over a frame at 30 fps). */
export const START = 0.04;
/** Drift beyond this is a jump, put right with one seek. */
export const JUMP = 0.5;
/** Drift is closed over about this many seconds of playing. */
const CATCH_UP = 1;
/** The picture never runs more than this share faster or slower than the clock. */
const MAX_NUDGE = 0.08;
/** Catch-up rates are set in steps of this share of the clock rate. */
const RATE_STEP = 0.01;
/** Readings are smoothed over about this long, seconds: a frame of noise moves the drift little. */
const SMOOTH = 0.25;
/** A catch-up rate is held at least this long, ms, before another is set. */
const RATE_HOLD = 300;
/** A clock that has not moved for this long, ms, while playing has stalled (its audio is waiting for data). */
export const STALL = 150;
/** A seek is aimed at most this far ahead, seconds. */
export const LEAD_MOST = 8;
/** Landed further behind than this, it catches up by playing fast, unless it is further than CHASE_MOST. */
const CHASE_FROM = 0.1;
export const CHASE_MOST = 6;
/** How fast, at most: times the clock's rate. */
const CHASE_RATE = 4;
/** Is it gaining? Looked at this often, ms; a computer that cannot decode that fast seeks again instead. */
export const CHASE_LOOK = 700;
/** The slowest a browser plays: as good as standing still. */
const SLOWEST = 0.0625;
/** A clock read this much elsewhere than it should be was moved by hand. */
const MOVED = 0.25;
/** A paused picture is put on the exact frame: this is a quarter of one at 60 a second, as each step there must move it. */
const PAUSED_TOLERANCE = 0.004;

/**
 * The rate that brings a picture `drift` seconds ahead (negative: behind)
 * back onto a clock running at `base`.
 */
export const catchUpRate = (drift: number, base: number): number => {
  if (Math.abs(drift) < ON_CLOCK) return base;
  const share = Math.min(MAX_NUDGE, Math.max(-MAX_NUDGE, -drift / CATCH_UP / base));
  // At least one step, so a drift past START is always being closed.
  const steps = Math.sign(share) * Math.max(1, Math.round(Math.abs(share) / RATE_STEP));
  return base * (1 + steps * RATE_STEP);
};

const forget = (state: FollowState) => {
  state.drift = null;
  state.catching = false;
};
const settle = (state: FollowState) => {
  state.landed = false;
  state.hold = null;
  state.chase = null;
};

/**
 * Where to put a picture for it to show the frame `t` is the start of. A clip's
 * time is worked out (1 + (7.8 - 7.2) is 1.5999999999999996), and that hair
 * before the frame shows the one before it: the viewer stood a frame behind
 * the MP4 (found by bench/same-picture.mjs, 2027-01-02).
 */
export const onFrame = (t: number) => t + 0.0005;

/**
 * Moves `v` toward `target` (seconds in its file). `playing` says whether the
 * picture should be moving; `base` is the rate it plays at on the clock.
 * Returns what it did, for tests.
 */
export const followClock = (
  v: FollowedVideo,
  target: number,
  playing: boolean,
  base: number,
  state: FollowState,
  now: number = performance.now(),
  duration: number = Number.POSITIVE_INFINITY
): 'wait' | 'seek' | 'rate' | 'still' | 'hold' | 'chase' => {
  if (v.readyState < 1 || v.seeking) return 'wait';
  if (!playing) {
    forget(state);
    settle(state);
    if (v.playbackRate !== base) v.playbackRate = base;
    if (Math.abs(v.currentTime - onFrame(target)) <= PAUSED_TOLERANCE) return 'still';
    state.seekAskedAt = now;
    v.currentTime = onFrame(target);
    return 'seek';
  }
  const raw = v.currentTime - target;
  if (state.landed) {
    settle(state);
    if (raw > START && raw <= LEAD_MOST * base) state.hold = raw;
    else if (raw < -CHASE_FROM && raw >= -CHASE_MOST) state.chase = { behind: -raw, at: now };
  }
  if (state.hold !== null) {
    // The clock comes to it; one moved back by hand does not.
    if (raw > ON_CLOCK && raw <= state.hold + MOVED) {
      state.hold = Math.min(state.hold, raw);
      forget(state);
      if (v.playbackRate !== SLOWEST) v.playbackRate = SLOWEST;
      return 'hold';
    }
    state.hold = null;
  }
  if (state.chase) {
    const behind = -raw;
    const slow = now - state.chase.at >= CHASE_LOOK && behind > state.chase.behind * 0.75;
    if (behind > ON_CLOCK && behind <= state.chase.behind + MOVED && !slow) {
      if (now - state.chase.at >= CHASE_LOOK) state.chase = { behind, at: now };
      forget(state);
      const rate = Math.min(16, base * Math.min(CHASE_RATE, 1 + Math.ceil(behind * 6) / 2));
      if (v.playbackRate !== rate) v.playbackRate = rate;
      return 'chase';
    }
    state.chase = null;
  }
  if (Math.abs(raw) > JUMP) {
    // Seek ahead by as long as a seek takes, so it lands where the clock is by then.
    // Near the end of the file, or of its piece, no further than half of what is left: the rest is caught up.
    const lead = Math.min(Math.min(LEAD_MOST, state.seekLag) * base, Math.max(0.15, (duration - target) / 2));
    forget(state);
    state.seekAskedAt = now;
    if (v.playbackRate !== base) v.playbackRate = base;
    v.currentTime = Math.min(target + lead, duration);
    return 'seek';
  }
  const dt = state.drift === null ? 0 : Math.max(0, (now - state.driftAt) / 1000);
  state.drift = state.drift === null ? raw : state.drift + (raw - state.drift) * (1 - Math.exp(-dt / SMOOTH));
  state.driftAt = now;
  const drift = state.drift;
  if (!state.catching && Math.abs(drift) > START) state.catching = true;
  else if (state.catching && Math.abs(drift) < ON_CLOCK) state.catching = false;
  const rate = state.catching ? catchUpRate(drift, base) : base;
  if (Math.abs(v.playbackRate - rate) > 1e-4) {
    // Back to the clock rate at once; one catch-up rate to another only after a hold.
    if (rate === base || now - state.rateAt >= RATE_HOLD) {
      v.playbackRate = rate;
      state.rateAt = rate === base ? Number.NEGATIVE_INFINITY : now;
    }
  }
  return 'rate';
};

/**
 * Whether the clock has stopped while it says it is playing: the audio that
 * drives it is waiting for data, so its time stands still. The picture must
 * hold its frame then. Played on, it ran half a second ahead, was seeked back
 * as a jump, ran ahead again, and so replayed the same half second over and
 * over (user report, 2026-12-15); each of those seeks also read the file
 * again and kept the audio waiting longer. `clock` is the clock's own time,
 * not the picture's target (a frozen clip's target never moves).
 */
export const clockStalled = (state: FollowState, clock: number, playing: boolean, now: number = performance.now()): boolean => {
  if (!playing) {
    state.clockTime = null;
    return false;
  }
  if (state.clockTime === null || Math.abs(clock - state.clockTime) > 1e-4) {
    state.clockTime = clock;
    state.clockMovedAt = now;
    return false;
  }
  if (now - state.clockMovedAt <= STALL) return false;
  // Held, the picture is off the clock by design: start the smoothing afresh when it moves again.
  forget(state);
  return true;
};

/** Call on the video's `seeked`: learns how long seeks on this file take. */
export const seekLanded = (state: FollowState, now: number = performance.now()) => {
  if (state.seekAskedAt === null) return;
  const took = Math.min(LEAD_MOST, Math.max(0, (now - state.seekAskedAt) / 1000));
  // A slow one is learned at once: aimed short, the next would land late as well.
  state.seekLag = took > state.seekLag ? took : state.seekLag * 0.5 + took * 0.5;
  state.seekAskedAt = null;
  state.landed = true;
};

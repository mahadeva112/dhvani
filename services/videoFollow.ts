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
/** A paused picture is put on the exact frame. */
const PAUSED_TOLERANCE = 1 / 60;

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
): 'wait' | 'seek' | 'rate' | 'still' => {
  if (v.readyState < 1 || v.seeking) return 'wait';
  if (!playing) {
    forget(state);
    if (v.playbackRate !== base) v.playbackRate = base;
    if (Math.abs(v.currentTime - target) <= PAUSED_TOLERANCE) return 'still';
    state.seekAskedAt = now;
    v.currentTime = target;
    return 'seek';
  }
  const raw = v.currentTime - target;
  if (Math.abs(raw) > JUMP) {
    // Seek ahead by as long as a seek takes, so it lands where the clock is by then.
    const lead = Math.min(0.6, state.seekLag) * base;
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
  const took = Math.min(1, Math.max(0, (now - state.seekAskedAt) / 1000));
  state.seekLag = state.seekLag * 0.5 + took * 0.5;
  state.seekAskedAt = null;
};

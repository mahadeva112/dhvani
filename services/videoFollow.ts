/**
 * Keeps a silent <video> on the player's clock the way an editor's viewer
 * does: small drift is closed by running the picture a touch faster or
 * slower, never by a seek. A seek makes the picture stop while it decodes
 * from the last keyframe, and by the time it lands the clock has moved on,
 * so seeking for every 0.2 s of drift froze the picture again and again.
 * Only a real jump (the playhead moved, a clip started late) seeks, and then
 * a little ahead, by as long as the last seeks took to land.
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
}

export const createFollowState = (): FollowState => ({ seekLag: 0.15, seekAskedAt: null });

/** Drift this small is left alone: the picture is on the clock. */
export const ON_CLOCK = 0.015;
/** Drift beyond this is a jump, put right with one seek. */
export const JUMP = 0.5;
/** Drift is closed over about this many seconds of playing. */
const CATCH_UP = 0.8;
/** The picture never runs more than this share faster or slower than the clock. */
const MAX_NUDGE = 0.15;
/** Rates are set in steps this fine, so a steady drift does not set one every frame. */
const RATE_STEP = 0.005;
/** A paused picture is put on the exact frame. */
const PAUSED_TOLERANCE = 1 / 60;

/**
 * The rate that brings a picture `drift` seconds ahead (negative: behind)
 * back onto a clock running at `base`.
 */
export const catchUpRate = (drift: number, base: number): number => {
  if (Math.abs(drift) < ON_CLOCK) return base;
  const stepped = Math.round((base - drift / CATCH_UP) / RATE_STEP) * RATE_STEP;
  return Math.min(base * (1 + MAX_NUDGE), Math.max(base * (1 - MAX_NUDGE), stepped));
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
    if (v.playbackRate !== base) v.playbackRate = base;
    if (Math.abs(v.currentTime - target) <= PAUSED_TOLERANCE) return 'still';
    state.seekAskedAt = now;
    v.currentTime = target;
    return 'seek';
  }
  const drift = v.currentTime - target;
  if (Math.abs(drift) > JUMP) {
    // Seek ahead by as long as a seek takes, so it lands where the clock is by then.
    const lead = Math.min(0.6, state.seekLag) * base;
    state.seekAskedAt = now;
    if (v.playbackRate !== base) v.playbackRate = base;
    v.currentTime = Math.min(target + lead, duration);
    return 'seek';
  }
  const rate = catchUpRate(drift, base);
  if (Math.abs(v.playbackRate - rate) > 1e-4) v.playbackRate = rate;
  return 'rate';
};

/** Call on the video's `seeked`: learns how long seeks on this file take. */
export const seekLanded = (state: FollowState, now: number = performance.now()) => {
  if (state.seekAskedAt === null) return;
  const took = Math.min(1, Math.max(0, (now - state.seekAskedAt) / 1000));
  state.seekLag = state.seekLag * 0.5 + took * 0.5;
  state.seekAskedAt = null;
};

/*
 * The timelines' timecode (HH:MM:SS:FF) at the video's own frame rate, and
 * the sums behind Video edit's playback keys: a frame step, a typed timecode,
 * and J/K/L's shuttle speeds.
 *
 * The rate is one for the whole app (the open project's review video gives
 * it; 25 without one), kept here so every timecode on screen agrees.
 */

/** Frames a second when no video says otherwise (and Resolve's PAL default). */
export const DEFAULT_TIMECODE_FPS = 25;

let fps = DEFAULT_TIMECODE_FPS;
const listeners = new Set<() => void>();

/** The frame rate the timecodes count in now. */
export const timecodeFps = () => fps;

/** Sets the frame rate (a bad value puts back the default). */
export const setTimecodeFps = (next: number | null | undefined) => {
  const value = typeof next === 'number' && Number.isFinite(next) && next >= 5 && next <= 240 ? next : DEFAULT_TIMECODE_FPS;
  if (value === fps) return;
  fps = value;
  listeners.forEach((l) => l());
};

export const subscribeTimecodeFps = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Frames counted in a second's timecode: 30 for 29.97, 24 for 23.976. */
export const timecodeBase = (rate: number) => Math.max(1, Math.round(rate));

/** A rate as people say it: 25, 29.97, 23.976. */
export const fpsLabel = (rate: number) => String(Math.round(rate * 1000) / 1000);

/**
 * 3725.4 → "01:02:05:10" at 25 fps. Frames are counted as Resolve counts them (non-drop): the frame the
 * picture is on, written in seconds of `timecodeBase` frames, so each frame step moves it by exactly one
 * and at 29.97 it runs a little behind the clock (01:00:00:00 at 3603.6 s), as in Resolve.
 */
export const formatTimecodeAt = (seconds: number, rate: number) => {
  const base = timecodeBase(rate);
  const frame = Math.max(0, Math.floor(Math.max(0, seconds || 0) * rate + 1e-6));
  const secs = Math.floor(frame / base);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}:${pad(frame % base)}`;
};

/** A length or a change, as Resolve tells a trim: 0.24 → "00:06", 137.28 → "02:17:07" at 25 fps; `signed`: "+00:06", "-00:05". */
export const formatFrames = (seconds: number, rate: number, signed = false) => {
  const base = timecodeBase(rate);
  const all = Math.round(Math.abs(seconds || 0) * rate);
  const secs = Math.floor(all / base);
  const parts = [secs % 60, all % base];
  if (secs >= 60) parts.unshift(Math.floor(secs / 60) % 60);
  if (secs >= 3600) parts.unshift(Math.floor(secs / 3600));
  return `${signed && all > 0 ? (seconds < 0 ? '-' : '+') : ''}${parts.map((n) => String(n).padStart(2, '0')).join(':')}`;
};

/** The time `frames` frames from `t` (on a frame's start, as the picture shows it), never below 0. */
export const stepFrames = (t: number, frames: number, rate: number) => {
  const now = Math.floor(Math.max(0, t) * rate + 1e-6);
  return Math.max(0, (now + frames) / rate);
};

/**
 * A timecode typed as Resolve takes it, in seconds (null when it isn't one):
 * - "01:02:03:04", "2:10:00" or "1.2.3.4": parts counted from the right (frames, seconds, minutes, hours);
 * - "1000" (digits only): pairs from the right, so 1000 = 10 s 00 f and 5 = 5 frames;
 * - a leading + or − moves from `now` instead.
 */
export const parseTimecode = (text: string, rate: number, now = 0): number | null => {
  const raw = text.trim().replace(/\s+/g, '');
  if (!raw) return null;
  const sign = raw[0] === '+' ? 1 : raw[0] === '-' || raw[0] === '−' ? -1 : 0;
  const body = sign ? raw.slice(1) : raw;
  if (!body || !/^[\d:;.,]+$/.test(body)) return null;
  let parts: number[];
  if (/[:;.,]/.test(body)) {
    const bits = body.split(/[:;.,]/);
    if (bits.length > 4 || bits.some((b) => b === '' || b.length > 3)) return null;
    parts = bits.map(Number).reverse();
  } else {
    if (body.length > 8) return null;
    parts = [];
    for (let end = body.length; end > 0; end -= 2) parts.push(Number(body.slice(Math.max(0, end - 2), end)));
  }
  const [frames = 0, secs = 0, mins = 0, hours = 0] = parts;
  if (frames >= timecodeBase(rate)) return null;
  const base = timecodeBase(rate);
  // Frames counted as the timecode shows them, then their time (an exact rate gives the plain sum).
  const seconds = ((hours * 3600 + mins * 60 + secs) * base + frames) / rate;
  return sign ? Math.max(0, now + sign * seconds) : seconds;
};

/** J/K/L's speeds: each press of the same key goes up one, as in Resolve. */
export const SHUTTLE_SPEEDS = [1, 2, 4, 8];

/** The next shuttle speed after `speed` (stays at the top). */
export const nextShuttleSpeed = (speed: number) => SHUTTLE_SPEEDS.find((s) => s > speed + 1e-9) ?? SHUTTLE_SPEEDS[SHUTTLE_SPEEDS.length - 1];

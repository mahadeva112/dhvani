/**
 * Voice change line by line: each synced line of the dub put through the
 * voice changer on its own and fitted back to its old length, so it lands
 * exactly where it was. Edit timing's moves, trims, splits and fades name
 * samples inside a line; a line that keeps its length keeps every one of them.
 *
 * The fit is a stretch with the pitch kept (ffmpeg's atempo, passed in as
 * `stretch`), the same one Edit timing uses, and the app shows how much each
 * line was fitted. A line the voice changer gave back much longer or shorter
 * is fitted all the same and flagged, for the user to check.
 *
 * A take only a hair off is not stretched at all: the difference is taken
 * from, or added to, the quiet at its end, so its sound stays as it came.
 */

import { speechLoudness } from './loudness.js';

/** A line whose new take was off by more than this share of its length is flagged for the user to check. */
export const FLAG_SHARE = 0.05;

/** atempo's range; a take further off than this is padded or cut after the stretch. */
const MIN_RATE = 0.5;
const MAX_RATE = 2;

/** Under this share the take is only padded or cut by a few samples at its end, which is silence. */
const EXACT_SHARE = 0.0005;
/** A take off by no more than this (both limits) is padded, or cut where its end is quiet, not stretched: no word moves by more than a video frame or so. */
const END_FIT_SECONDS = 0.06;
const END_FIT_SHARE = 0.02;
/** Quieter than this at its loudest is quiet enough to cut (about -46 dBFS). */
const QUIET_PEAK = 0.005;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** `samples` padded with silence, or cut, to exactly `length`. */
export const toLength = (samples, length) => {
  if (samples.length === length) return samples;
  const out = new Float32Array(length);
  out.set(samples.length > length ? samples.subarray(0, length) : samples, 0);
  return out;
};

/**
 * The take fitted to `length` samples. `stretch(samples, rate)` plays them
 * at `rate` with the pitch kept. Returns `{ samples, change }`, `change` how
 * much longer (positive) or shorter the take was than the line, as a share.
 */
export const fitToLength = async (samples, length, stretch, sampleRate = 0) => {
  if (!(length > 0)) throw new Error('A line has no length to fit to.');
  const change = samples.length / length - 1;
  if (Math.abs(change) <= EXACT_SHARE) return { samples: toLength(samples, length), change };
  const off = Math.abs(samples.length - length);
  if (off <= Math.min(END_FIT_SECONDS * sampleRate, END_FIT_SHARE * length) && samples.subarray(length).every((s) => Math.abs(s) < QUIET_PEAK)) {
    return { samples: toLength(samples, length), change };
  }
  const rate = clamp(samples.length / length, MIN_RATE, MAX_RATE);
  const stretched = await stretch(samples, rate);
  return { samples: toLength(stretched, length), change };
};

/** Whether a line's change is big enough for the user to check it. */
export const needsCheck = (change) => Math.abs(change) > FLAG_SHARE;

/** The PCM rates ElevenLabs gives a voice change back in; a bank at another rate can't be changed without resampling. */
export const STS_PCM_RATES = [16000, 22050, 24000, 44100, 48000];

/* ---------- Very short lines ---------- */

/** A line shorter than this gives the voice changer too little to hear who should speak: it goes with the speech either side of it. */
export const SHORT_LINE_SECONDS = 1.5;
/** Up to this much of the neighbour on each side. */
const CONTEXT_SECONDS = 2;
/** Silence put between the line and its neighbours, so a small drift never brings a neighbour's word into the line. */
const CONTEXT_GAP_SECONDS = 0.35;

/**
 * How many samples go to the voice changer for a line of `length`: the line,
 * and for a short one the neighbours sent along (withNeighbours). ElevenLabs
 * is paid for all of it. `before` and `after` are the neighbours' lengths.
 */
export const sentLength = (length, { before = 0, after = 0 } = {}, sampleRate) => {
  if (length >= SHORT_LINE_SECONDS * sampleRate) return length;
  const most = Math.round(CONTEXT_SECONDS * sampleRate);
  const gap = Math.round(CONTEXT_GAP_SECONDS * sampleRate);
  return length + (before > 0 ? Math.min(before, most) + gap : 0) + (after > 0 ? Math.min(after, most) + gap : 0);
};

/**
 * A short line with the end of what the same speaker says before it and the
 * start of what they say after it, silence between. Returns what to send and
 * where the line is in it; null when the line is long enough, or alone.
 */
export const withNeighbours = (line, { before, after }, sampleRate) => {
  if (line.length >= SHORT_LINE_SECONDS * sampleRate) return null;
  const most = Math.round(CONTEXT_SECONDS * sampleRate);
  const head = before?.length ? before.subarray(Math.max(0, before.length - most)) : null;
  const tail = after?.length ? after.subarray(0, most) : null;
  if (!head && !tail) return null;
  const gap = Math.round(CONTEXT_GAP_SECONDS * sampleRate);
  const from = head ? head.length + gap : 0;
  const samples = new Float32Array(from + line.length + (tail ? gap + tail.length : 0));
  if (head) samples.set(head, 0);
  samples.set(line, from);
  if (tail) samples.set(tail, from + line.length + gap);
  return { samples, from, to: from + line.length };
};

/** The line out of what came back for it and its neighbours: the same stretch of it, as much longer or shorter as the whole was. */
export const lineOutOf = (changed, sent) => {
  const scale = changed.length / sent.samples.length;
  return changed.slice(Math.round(sent.from * scale), Math.round(sent.to * scale));
};

/* ---------- Words that went missing ---------- */

const FRAME_SECONDS = 0.02;
/** A frame this close to the line's speech level is speech; this far under the take's, silence. */
const SPEECH_SHARE = 0.25;
const SILENCE_SHARE = 0.03;
/** A take may be this many frames early or late and still count as saying it. */
const SLACK_FRAMES = 3;
const MISSING_SECONDS = 0.2;

const frameLevels = (samples, size) =>
  Array.from({ length: Math.floor(samples.length / size) }, (_, n) => {
    let sum = 0;
    for (let i = n * size; i < (n + 1) * size; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / size);
  });

/**
 * The longest stretch where the old line speaks and the new take is silent,
 * `{ start, end }` seconds into the line: a word the voice changer dropped.
 * Null when there is none. Both must be as long as each other.
 */
export const missingStretch = (old, take, sampleRate) => {
  const oldLevel = speechLoudness(old, sampleRate);
  const newLevel = speechLoudness(take, sampleRate);
  if (!oldLevel || !newLevel) return null;
  const size = Math.max(1, Math.round(FRAME_SECONDS * sampleRate));
  const was = frameLevels(old, size);
  const is = frameLevels(take, size);
  let best = null;
  let start = -1;
  for (let n = 0; n <= was.length; n++) {
    const heard = is.slice(Math.max(0, n - SLACK_FRAMES), n + SLACK_FRAMES + 1).some((level) => level >= newLevel * SILENCE_SHARE);
    const missing = n < was.length && was[n] >= oldLevel * SPEECH_SHARE && !heard;
    if (missing && start < 0) start = n;
    if (!missing && start >= 0) {
      if (!best || n - start > best.end - best.start) best = { start, end: n };
      start = -1;
    }
  }
  if (!best || (best.end - best.start) * FRAME_SECONDS < MISSING_SECONDS - 1e-9) return null;
  return { start: (best.start * size) / sampleRate, end: (best.end * size) / sampleRate };
};

/* ---------- Long files ---------- */

/** ElevenLabs changes at most 5 minutes at once; longer files go in parts under this. */
export const PART_SECONDS = 285;
/** A part ends at the quietest moment of its last seconds. */
const PART_SEARCH_SECONDS = 45;
const PART_QUIET_SECONDS = 0.3;

/** Where to cut `samples` into parts of at most `maxSeconds`, each at the quietest moment near its end: `[from, to]` pairs covering all of it. */
export const partsOfFile = (samples, sampleRate, maxSeconds = PART_SECONDS, searchSeconds = PART_SEARCH_SECONDS) => {
  const most = Math.round(maxSeconds * sampleRate);
  const search = Math.round(Math.min(searchSeconds, maxSeconds / 2) * sampleRate);
  const window = Math.max(1, Math.round(PART_QUIET_SECONDS * sampleRate));
  const step = Math.max(1, Math.round(window / 6));
  const parts = [];
  let from = 0;
  while (samples.length - from > most) {
    let best = from + most;
    let least = Infinity;
    for (let at = from + most - window; at >= from + most - search; at -= step) {
      let sum = 0;
      for (let i = at; i < at + window; i++) sum += samples[i] * samples[i];
      if (sum < least) {
        least = sum;
        best = at + Math.round(window / 2);
      }
    }
    parts.push([from, best]);
    from = best;
  }
  parts.push([from, samples.length]);
  return parts;
};

/** A long file changed part by part (`convert` takes and gives samples), each part fitted to its own length, so the whole keeps its timing. */
export const changeInParts = async (samples, sampleRate, convert, stretch, limits = {}) => {
  const out = new Float32Array(samples.length);
  for (const [from, to] of partsOfFile(samples, sampleRate, limits.maxSeconds, limits.searchSeconds)) {
    const part = samples.subarray(from, to);
    // Nothing is said in it: nothing to change, or to pay for.
    if (speechLoudness(part, sampleRate) === null) {
      out.set(part, from);
      continue;
    }
    const { samples: fitted } = await fitToLength(await convert(part), part.length, stretch, sampleRate);
    out.set(fitted, from);
  }
  return out;
};

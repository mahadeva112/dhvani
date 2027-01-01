/**
 * Audio side of a synced dub: trimming clips, shortening their pauses, and
 * rendering every placed clip into one track.
 *
 * Nothing here changes the voice. A clip's audio is copied sample for sample:
 * no speed change, no pitch change, no gain and no fades. The only edits are
 * cuts, and every cut is made inside silence (below the clip's own room tone
 * level, read in short windows: see quietStretches), so a word's natural
 * decay and every breath are kept whole; a cut in room tone rather than true
 * silence blends its two sides over 5 ms, so it can't be heard as a click. A word is never cut off to make
 * room.
 *
 * The one place a clip can meet the track somewhere that isn't silent is its
 * own edge: a voice that stops (or starts) with no silence around it, or a
 * line cut at 0:00. Placed against silence, a sample that isn't near zero is
 * a step, and a step clicks. There the edge moves to the nearest quiet sample
 * within EDGE_SEARCH_SECONDS, and only when there is none does the edge get a
 * MICRO_FADE_SECONDS fade, in the render, never in the clip.
 *
 * Two opt-in settings do change the audio (see syncSettings.js): a crossfade
 * at each pause cut, and a longer fade than the micro-fade for an edge that
 * stops on sound. Both are off unless asked for.
 *
 * One setting the user asked to have on by default also changes it:
 * `removeBreaths` silences the breaths the voice makes around its words (see
 * removeBreaths). The words themselves are left sample for sample.
 */
import { matchingGains } from './loudness.js';
import { pauseAllowances, pausePositions } from './sourcePauses.js';
import { wavSamples } from './wav.js';

/** Raised-cosine weight for sample `i` of a fade `length` samples long, rising from 0 to 1. */
const fadeWeight = (i, length) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / length);

/** About -50 dBFS: louder than this is speech, for finding where a line's first and last words are. */
const SPEECH_THRESHOLD = 0.0032;

/** About -60 dBFS. Audio this quiet for QUIET_RUN_SECONDS is silence, and only silence is ever cut. */
const QUIET = 0.001;
const QUIET_RUN_SECONDS = 0.02;

/**
 * About -40 dBFS: a clip that is this loud within its last CUT_OFF_WINDOW_SECONDS,
 * with no silence after its last word, was stopped by the voice mid-word. A
 * clip that only trails off in breath or room noise is not.
 */
const CUT_OFF_LEVEL = 0.01;
const CUT_OFF_WINDOW_SECONDS = 0.01;

/** A pause inside a line is never shortened below this, so the line still breathes. */
export const MIN_INNER_PAUSE_SECONDS = 0.18;

/** How far into a clip an edge may move to reach a quiet sample, so no syllable is lost. */
export const EDGE_SEARCH_SECONDS = 0.005;

/** The fade an edge gets when no quiet sample is that close: too short to hear as a fade. */
export const MICRO_FADE_SECONDS = 0.003;

/**
 * The first index at or after `from` where the audio has been quiet for
 * `run` samples, i.e. where a cut is inaudible; -1 when the audio never goes
 * quiet that long.
 */
const quietAfter = (samples, from, run, quiet = QUIET) => {
  let count = 0;
  for (let i = from; i < samples.length; i++) {
    count = Math.abs(samples[i]) < quiet ? count + 1 : 0;
    if (count >= run) return i + 1;
  }
  return -1;
};

/** The last index at or before `from` such that the `run` samples after it are quiet; 0 when none are. */
const quietBefore = (samples, from, run) => {
  let count = 0;
  for (let i = from; i >= 0; i--) {
    count = Math.abs(samples[i]) < QUIET ? count + 1 : 0;
    if (count >= run) return i;
  }
  return 0;
};

/** Breath detection works on frames this long. */
const BREATH_FRAME_SECONDS = 0.01;

/**
 * A frame this far below the clip's speech level (dB) is not part of any
 * sound, nor is one within BREATH_NOISE_MARGIN_DB of the clip's room noise
 * (its quietest tenth of frames), so a voice cloned from a recording with
 * room tone still has pauses between its sounds.
 */
const BREATH_FLOOR_DB = -45;
const BREATH_NOISE_MARGIN_DB = 6;

/**
 * Gaps shorter than this don't split a sound. A breath sits in a pause of its
 * own; anything closer to a word than this is taken as part of it (a stop
 * consonant's closure, an "s" running into its vowel).
 */
const BREATH_BRIDGE_SECONDS = 0.04;

/**
 * A voiced frame: at most this many zero crossings a second, and no more than
 * BREATH_VOICED_DB below the clip's speech level. Words carry voiced frames;
 * a breath is noise, which crosses zero far more often.
 */
const BREATH_VOICED_CROSSINGS = 2500;
const BREATH_VOICED_DB = -35;

/** A sound with this many seconds of voiced frames is speech and is never touched. */
const BREATH_MIN_VOICED_SECONDS = 0.03;

/** A sound shorter than this is not taken for a breath. */
const BREATH_MIN_SECONDS = 0.08;

/**
 * A sound peaking above this (dB below speech level) is not taken for a
 * breath. Breaths measured on v4 voices peak near -30; an "s" or "sh" on its
 * own sits around -18, and must never be taken.
 */
const BREATH_MAX_DB = -22;

/**
 * `samples` with the breaths the voice made silenced: before the first word,
 * in pauses between words, and after the last one. A breath is a sound of its
 * own, with near-silence (or room noise) either side, that has no voiced frames and stays well
 * below the clip's speech level. A sound that runs straight into a word, or
 * has any voiced frame, is kept, so no part of a word is ever lost. Each
 * silenced stretch is faded over MICRO_FADE_SECONDS at its edges, inside the
 * stretch. Returns `{ samples, removed }`, `removed` the breaths silenced;
 * `samples` is the input itself when there were none.
 */
export const removeBreaths = (samples, sampleRate, { reduction = 1 } = {}) => {
  const amount = Number.isFinite(reduction) ? Math.max(0, Math.min(1, reduction)) : 1;
  if (amount === 0) return { samples, removed: 0 };
  const frame = Math.max(1, Math.round(BREATH_FRAME_SECONDS * sampleRate));
  const breaths = breathFrames(samples, sampleRate);
  if (breaths.length === 0) return { samples, removed: 0 };

  const out = Float32Array.from(samples);
  const fade = Math.max(1, Math.round(MICRO_FADE_SECONDS * sampleRate));
  for (const { start, end } of breaths) {
    const from = start * frame;
    const to = Math.min(samples.length, end * frame);
    const ramp = Math.min(fade, Math.floor((to - from) / 2));
    for (let i = from; i < to; i++) {
      const weight = i - from < ramp ? 1 - fadeWeight(i - from, ramp) : to - 1 - i < ramp ? 1 - fadeWeight(to - 1 - i, ramp) : 0;
      // Fully removed is exactly the fade weight, as before breath reduction existed, so earlier takes keep their hashes.
      out[i] = samples[i] * (amount === 1 ? weight : 1 - amount * (1 - weight));
    }
  }
  return { samples: out, removed: breaths.length };
};

/**
 * The breaths in `samples`, as `{ start, end }` sample ranges, by the same
 * rule removeBreaths silences them with: a sound of its own with no voiced
 * frame, well below speech level, so an "s" or "sh" is never one.
 */
export const breathSpans = (samples, sampleRate) => {
  const frame = Math.max(1, Math.round(BREATH_FRAME_SECONDS * sampleRate));
  return breathFrames(samples, sampleRate).map(({ start, end }) => ({ start: start * frame, end: Math.min(samples.length, end * frame) }));
};

/** The breath frames removeBreaths and breathSpans share. */
const breathFrames = (samples, sampleRate) => {
  const frame = Math.max(1, Math.round(BREATH_FRAME_SECONDS * sampleRate));
  const count = Math.floor(samples.length / frame);
  if (count === 0) return [];
  const rms = new Float64Array(count);
  const crossings = new Float64Array(count);
  for (let f = 0; f < count; f++) {
    let sum = 0;
    let crossed = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++) {
      sum += samples[i] * samples[i];
      if (i > 0 && samples[i] >= 0 !== samples[i - 1] >= 0) crossed++;
    }
    rms[f] = Math.sqrt(sum / frame);
    crossings[f] = (crossed * sampleRate) / frame;
  }
  const audible = Array.from(rms).filter((level) => level > QUIET).sort((a, b) => a - b);
  if (audible.length === 0) return [];
  const speechLevel = audible[Math.floor(audible.length * 0.95)];
  const level = (db) => speechLevel * 10 ** (db / 20);
  const roomNoise = Array.from(rms).sort((a, b) => a - b)[Math.floor(count * 0.1)];
  const floor = Math.max(QUIET, level(BREATH_FLOOR_DB), roomNoise * 10 ** (BREATH_NOISE_MARGIN_DB / 20));

  // Sounds: runs of frames above the floor, bridged across very short gaps.
  const bridge = Math.round(BREATH_BRIDGE_SECONDS / BREATH_FRAME_SECONDS);
  const sounds = [];
  for (let f = 0; f < count; f++) {
    if (rms[f] <= floor) continue;
    const last = sounds[sounds.length - 1];
    if (last && f - last.end <= bridge) last.end = f + 1;
    else sounds.push({ start: f, end: f + 1 });
  }

  const voicedNeeded = Math.round(BREATH_MIN_VOICED_SECONDS / BREATH_FRAME_SECONDS);
  return sounds.filter(({ start, end }) => {
    if ((end - start) * BREATH_FRAME_SECONDS < BREATH_MIN_SECONDS) return false;
    let voiced = 0;
    let peak = 0;
    for (let f = start; f < end; f++) {
      peak = Math.max(peak, rms[f]);
      if (rms[f] >= level(BREATH_VOICED_DB) && crossings[f] <= BREATH_VOICED_CROSSINGS) voiced++;
    }
    return voiced < voicedNeeded && peak <= level(BREATH_MAX_DB);
  });
};

/**
 * The part of a generated clip from the silence before its first sound to the
 * silence after its last one, decay and breaths included. Returns
 * `{ samples, lead, speech, start, end, cutOff }` — `lead` is the seconds
 * before the first word, `speech` the seconds from first to last word,
 * `start`/`end` the range of the clip kept, and `cutOff` true when the clip
 * ends at speech level, before its last sound has died away (the voice
 * stopped mid-word; the clip is kept as it is) — or null when the clip is silent.
 *
 * `tailQuiet` is how quiet (linear) the audio after the last word must stay
 * before the tail ends; a lower level keeps more of a voice's decay.
 * `tailHold` keeps that many more seconds after it, as far as the clip goes.
 * Either way the tail ends inside silence.
 */
export const prepareClip = (samples, sampleRate, { tailQuiet = QUIET, tailHold = 0 } = {}) => {
  let first = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > SPEECH_THRESHOLD) {
      first = i;
      break;
    }
  }
  if (first === -1) return null;
  let last = samples.length - 1;
  while (last > first && Math.abs(samples[last]) <= SPEECH_THRESHOLD) last--;

  const run = Math.max(1, Math.round(QUIET_RUN_SECONDS * sampleRate));
  const start = quietBefore(samples, first - 1, run);
  const tail = quietAfter(samples, last + 1, run, Math.min(QUIET, tailQuiet));
  let endPeak = 0;
  for (let i = Math.max(0, samples.length - Math.round(CUT_OFF_WINDOW_SECONDS * sampleRate)); i < samples.length; i++) endPeak = Math.max(endPeak, Math.abs(samples[i]));
  const end = Math.min(samples.length, (tail === -1 ? samples.length : tail) + Math.round(Math.max(0, tailHold) * sampleRate));
  return {
    samples: samples.slice(start, end),
    lead: (first - start) / sampleRate,
    speech: (last + 1 - first) / sampleRate,
    start,
    end,
    cutOff: quietAfter(samples, last + 1, run) === -1 && endPeak >= CUT_OFF_LEVEL,
  };
};

/** A sound at the very end of a take no longer than this, after END_BURST_GAP_SECONDS of silence, is a cut-off burst: shorter than any syllable. */
export const END_BURST_MAX_SECONDS = 0.12;
/** ...and the silence before it must last at least this long. */
export const END_BURST_GAP_SECONDS = 0.15;
/** About -55 dBFS: the silence before a burst stays under this, room tone included. */
const END_BURST_QUIET = 0.0018;
const END_BURST_FRAME_SECONDS = 0.005;

/**
 * Drops the sound a voice starts just as its take ends. ElevenLabs often
 * finishes a line, falls silent, then begins a breath or a new sound and stops
 * the file inside it: kept, it plays as a cut at the line's end (measured on
 * 2026-12-10 in 206 of 3491 stored takes). When the take ends on sound
 * (above END_BURST_QUIET) and that sound is at most END_BURST_MAX_SECONDS long, after
 * at least END_BURST_GAP_SECONDS of silence with speech before it, the take
 * ends inside that silence instead. Every sample kept is as voiced, and
 * nothing moves: the cut is only at the end. A take with no such burst comes
 * back as it was.
 *
 * Returns `{ samples, dropped }`, `dropped` the seconds taken off the end.
 */
export const dropEndBurst = (samples, sampleRate) => {
  const unchanged = { samples, dropped: 0 };
  const frame = Math.max(1, Math.round(END_BURST_FRAME_SECONDS * sampleRate));
  const frames = Math.floor(samples.length / frame);
  if (frames < 4) return unchanged;

  // Frames counted from the end: the last one may be short and still belongs to the burst.
  const rmsOf = (f) => {
    const to = Math.min(samples.length, samples.length - f * frame);
    const from = Math.max(0, to - frame);
    let sum = 0;
    for (let i = from; i < to; i++) sum += samples[i] * samples[i];
    return Math.sqrt(sum / Math.max(1, to - from));
  };
  const burstFrames = Math.round(END_BURST_MAX_SECONDS / END_BURST_FRAME_SECONDS);
  const gapFrames = Math.round(END_BURST_GAP_SECONDS / END_BURST_FRAME_SECONDS);
  let f = 0;
  while (f < frames && rmsOf(f) >= END_BURST_QUIET) f++;
  if (f === 0 || f > burstFrames) return unchanged;
  const burstStart = samples.length - f * frame;
  let quiet = 0;
  while (f + quiet < frames && rmsOf(f + quiet) < END_BURST_QUIET) quiet++;
  if (quiet < gapFrames || f + quiet >= frames) return unchanged;
  // Speech before the silence (past the decay of its last word): a take that is only the burst is left alone.
  let spoken = false;
  for (let k = f + quiet; k < frames && !spoken; k++) spoken = rmsOf(k) >= SPEECH_THRESHOLD;
  if (!spoken) return unchanged;
  // End a frame before the burst, inside the silence, so its first rise is gone too.
  const end = Math.max(0, burstStart - frame);
  return { samples: samples.slice(0, end), dropped: (samples.length - end) / sampleRate };
};

/** Silence is read in windows this long... */
export const QUIET_WINDOW_SECONDS = 0.02;
/** ...one every this often. */
const QUIET_HOP_SECONDS = 0.005;

/**
 * The stretches of `samples` (from `from` to `to`) below `level` (linear), as
 * `{ start, end }` sample ranges in order. Each QUIET_HOP_SECONDS is quiet
 * when the RMS of the QUIET_WINDOW_SECONDS around it is below `level`, so a
 * pause on room tone with a little hiss or a click in it is still one pause,
 * not a string of slivers too short to count. A window reaching into a word
 * is loud, so a stretch ends a little before the word, never inside it. A
 * stretch running to `to` ends exactly there; one from `from` starts there.
 *
 * `close` (linear, above `level`) reads the edges as REAPER's gate does with
 * hysteresis: a stretch starts where the audio drops below `level`, and once
 * started it lasts while the audio stays below `close`, so a little hiss or
 * a soft bump in a pause doesn't break it in two. Without it, one level.
 */
export const quietStretches = (samples, sampleRate, level, { from = 0, to = samples.length, close } = {}) => {
  const start = Math.max(0, Math.min(samples.length, Math.round(from)));
  const end = Math.max(start, Math.min(samples.length, Math.round(to)));
  const hop = Math.max(1, Math.round(QUIET_HOP_SECONDS * sampleRate));
  const half = Math.max(1, Math.round((QUIET_WINDOW_SECONDS * sampleRate) / 2));
  // Running sum of squares, for any window's RMS in one step.
  const energy = new Float64Array(end - start + 1);
  for (let i = start; i < end; i++) energy[i - start + 1] = energy[i - start] + samples[i] * samples[i];
  const limit = level * level;
  const holdLimit = Number.isFinite(close) && close > level ? close * close : limit;
  const quietAt = (a, b, held) => {
    const mid = Math.floor((a + b) / 2);
    const lo = Math.max(start, mid - half);
    const hi = Math.min(end, mid + half);
    return hi > lo && (energy[hi - start] - energy[lo - start]) / (hi - lo) < (held ? holdLimit : limit);
  };
  const stretches = [];
  // Each edge then moves out sample by sample to the last quiet one, so a pause is as long as it really is.
  const push = (a, b) => {
    while (a > start && Math.abs(samples[a - 1]) < level) a--;
    while (b < end && Math.abs(samples[b]) < level) b++;
    stretches.push({ start: a, end: b });
  };
  let runStart = -1;
  for (let a = start; a < end; a += hop) {
    const quiet = quietAt(a, Math.min(end, a + hop), runStart !== -1);
    if (quiet && runStart === -1) runStart = a;
    if (!quiet && runStart !== -1) {
      push(runStart, a);
      runStart = -1;
    }
  }
  if (runStart !== -1) push(runStart, end);
  return stretches;
};

/**
 * Stretches of silence between the words of a clip, as `{ start, end }`
 * sample ranges, longest first: below `level` (see quietStretches), true
 * silence (QUIET) unless given. A breath inside a pause is louder, so it
 * splits the pause in two and is never cut.
 */
const innerPauses = (samples, sampleRate, level = QUIET) => {
  const run = Math.max(1, Math.round(QUIET_RUN_SECONDS * sampleRate));
  // Silence touching the clip's start or end is its lead-in or tail, not a pause between words.
  return quietStretches(samples, sampleRate, level)
    .filter((pause) => pause.start > 0 && pause.end < samples.length && pause.end - pause.start >= run)
    .sort((a, b) => b.end - b.start - (a.end - a.start));
};

/**
 * Shortens the pauses between words in a clip by up to `seconds` in total,
 * taking from the longest pauses first and never leaving one shorter than
 * `minPause` (MIN_INNER_PAUSE_SECONDS unless given) and never taking more
 * than `maxTake` of any one pause. Only silence is removed: each pause loses
 * its middle, and the audio either side of every cut is silent, so the cut
 * can't be heard. `crossfade` (seconds, 0 by default) blends the two sides of
 * each cut with an equal-power crossfade instead, for room tone that differs
 * either side; it changes those samples.
 *
 * `source` (`{ lead, speech, pauses, keep }`) first matches the clip's pauses
 * to the original's (see sourcePauses.js): `lead` and `speech` are the
 * clip's seconds before its first word and of speech, `pauses` the
 * original's, and a pause the original doesn't have is cut to `keep`
 * seconds whatever `seconds` asks, a matched one to the original's length.
 * `source.kept` (pausesKeptAt in sourceCuts.js) are the places the original's
 * pauses are known to belong in the clip: a pause there is that one, wherever
 * in the line it falls, and no other pause is matched to it.
 * What that takes counts towards `seconds`.
 *
 * Returns `{ samples, removed, cuts, matched }`, `cuts` being the sample
 * ranges taken out, in order, and `matched` the seconds the source match took.
 */
export const shortenPauses = (samples, sampleRate, seconds, { minPause = MIN_INNER_PAUSE_SECONDS, maxTake = 1, crossfade = 0, protectAbove = Infinity, source = null } = {}) => {
  const floor = Math.round(minPause * sampleRate);
  const fade = Math.round(Math.max(0, crossfade) * sampleRate);
  // A voice cloned from a recording pauses on room tone: measured against the clip's own floor (see silenceLevel).
  const level = silenceLevel(samples, sampleRate);
  const pauses = innerPauses(samples, sampleRate, level).map((pause) => ({ ...pause, take: 0 }));
  let matched = 0;
  if (source && source.speech > 0) {
    const firstWord = source.lead * sampleRate;
    const span = source.speech * sampleRate;
    // Only pauses between the first word and the last: silence around a breath before or after them is not the speaker's.
    const between = pauses
      .filter((pause) => pause.start > firstWord && pause.end < firstWord + span)
      .sort((a, b) => a.start - b.start);
    const at = pausePositions(
      between.map((pause) => ({ start: pause.start / sampleRate, end: pause.end / sampleRate })),
      source.lead,
      source.lead + source.speech
    );
    const known = between.map((pause) => (source.kept || []).find((place) => pause.start < place.to && pause.end > place.from) ?? null);
    const claimed = known.filter((place) => place && Number.isFinite(place.resume)).map((place) => place.resume);
    const others = between.flatMap((pause, n) => (known[n] ? [] : [n]));
    const allowed = pauseAllowances(
      others.map((n) => ({ at: at[n], length: (between[n].end - between[n].start) / sampleRate })),
      source.pauses.filter((pause) => !claimed.some((resume) => Math.abs(resume - pause.resume) < 0.01)),
      { keep: source.keep }
    );
    between.forEach((pause, n) => {
      const stays = known[n] ? Math.max(source.keep, known[n].seconds) : allowed[others.indexOf(n)];
      pause.take = Math.max(0, pause.end - pause.start - Math.round(stays * sampleRate));
      matched += pause.take;
    });
  }
  let budget = Math.round(Math.max(0, seconds) * sampleRate) - matched;
  for (const pause of pauses) {
    if (budget <= 0) break;
    if ((pause.end - pause.start) / sampleRate >= protectAbove) continue;
    const length = pause.end - pause.start - pause.take;
    const spare = Math.min(length - floor, Math.floor(Math.max(0, maxTake) * length));
    if (spare <= 0) continue;
    const take = Math.min(spare, budget);
    pause.take += take;
    budget -= take;
  }
  const cuts = pauses
    .filter((pause) => pause.take > 0)
    .map((pause) => {
      const start = Math.round((pause.start + pause.end - pause.take) / 2);
      // A cut in room tone rather than true silence blends its two sides, as Tighten silences does.
      return { start, end: start + pause.take, ...(level > QUIET && { blend: Math.max(fade, Math.round(TIGHT_BLEND_SECONDS * sampleRate)) }) };
    });
  if (cuts.length === 0) return { samples, removed: 0, cuts, matched: 0 };

  cuts.sort((a, b) => a.start - b.start);
  const output = applyCuts(samples, cuts, fade);
  return { samples: output, removed: (samples.length - output.length) / sampleRate, cuts, matched: matched / sampleRate };
};

/** Tighten silences reads a clip's levels in frames this long. */
const TIGHT_FRAME_SECONDS = 0.01;

/** Frames quieter than this (dBFS) are digital silence, a silenced breath, and say nothing of the room. */
const TIGHT_DIGITAL_SILENCE_DB = -90;

/** Silence sits at most this far above a clip's own noise floor, so a word's dying sound stays above it. */
const TIGHT_FLOOR_MARGIN_DB = 6;

/** Never louder than this, however noisy the clip: anything louder may be part of a word. */
const TIGHT_MAX_THRESHOLD_DB = -45;

/**
 * The noise floor is trusted only this far below the clip's speech level. A
 * line with hardly any pause has no floor to measure: its quietest frames are
 * words, and there Tighten silences falls back to true silence (QUIET).
 */
const TIGHT_MIN_RANGE_DB = 25;

/** The blend at each cut Tighten silences makes, for room tone that differs either side. Too short to hear as a fade. */
export const TIGHT_BLEND_SECONDS = 0.005;

/**
 * The level (linear) below which a clip is silent for Tighten silences: a
 * little above the clip's own noise floor (its quietest tenth of frames), but
 * never louder than TIGHT_MAX_THRESHOLD_DB, and true silence (QUIET) when the
 * clip has no floor clearly below its speech. A voice cloned from a recording
 * pauses on room tone around -55 to -70 dBFS, which QUIET alone never counts
 * as silence.
 */
export const silenceLevel = (samples, sampleRate) => {
  const levels = lineLevelsDb(samples, sampleRate);
  if (!levels || levels.speech - levels.floor < TIGHT_MIN_RANGE_DB) return QUIET;
  return Math.max(QUIET, 10 ** (Math.min(levels.floor + TIGHT_FLOOR_MARGIN_DB, TIGHT_MAX_THRESHOLD_DB) / 20));
};

/**
 * A clip's noise floor and speech level in dBFS, from the peaks of its
 * TIGHT_FRAME_SECONDS frames: the quietest tenth (digital silence and
 * silenced breaths left out) and the loudest tenth. Null with too few frames.
 */
export const lineLevelsDb = (samples, sampleRate) => {
  const hop = Math.max(1, Math.round(TIGHT_FRAME_SECONDS * sampleRate));
  const levels = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let peak = 0;
    for (let j = i; j < i + hop; j++) peak = Math.max(peak, Math.abs(samples[j]));
    const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
    if (db > TIGHT_DIGITAL_SILENCE_DB) levels.push(db);
  }
  if (levels.length < 10) return null;
  levels.sort((a, b) => a - b);
  return { floor: levels[Math.floor(levels.length * 0.1)], speech: levels[Math.floor(levels.length * 0.9)] };
};

/**
 * Tighten silences: takes up to `seconds` of silence out of a clip that runs
 * long, as a sound engineer would, where Shorten pauses could not, because the
 * voice pauses on room tone rather than true silence (see silenceLevel).
 *
 * Silence is audio below the clip's silence level for at least
 * QUIET_RUN_SECONDS, from the first word (`firstWord`, a sample index) on:
 * nothing before the first word is touched. The tail, silence running to the
 * clip's end, is taken first, keeping `margin` seconds after the last sound;
 * then the pauses between words, longest first, each keeping
 * max(`minPause`, 2 × `margin`) so `margin` is left either side of every
 * sound. `protect` (`[{ start, end }]` sample ranges, the words as forced
 * alignment hears them) is never cut into, nor `margin` either side of it.
 * Every cut lies inside audio below the silence level, so a word's start and
 * its dying sound are never cut; a cut inside a pause blends its two sides
 * over `blend` samples (each cut carries its own `blend`), one at the end of
 * the clip is a plain cut.
 *
 * Returns `{ samples, removed, tail, inner, cuts, level }`: seconds taken in all,
 * from the tail and from between words, the cuts in order, and the silence level used.
 */
export const tightenSilences = (samples, sampleRate, seconds, { firstWord = 0, minPause = 0.15, margin = 0.08, protect = [], blend = 0 } = {}) => {
  const none = (level) => ({ samples, removed: 0, tail: 0, inner: 0, cuts: [], level });
  let budget = Math.round(Math.max(0, seconds) * sampleRate);
  const level = silenceLevel(samples, sampleRate);
  if (budget <= 0) return none(level);
  const run = Math.max(1, Math.round(QUIET_RUN_SECONDS * sampleRate));
  const keepEdge = Math.round(Math.max(0, margin) * sampleRate);
  const keepInner = Math.max(Math.round(Math.max(0, minPause) * sampleRate), 2 * keepEdge);
  const guarded = protect
    .filter((word) => Number.isFinite(word?.start) && Number.isFinite(word?.end) && word.end > word.start)
    .map((word) => ({ start: Math.max(0, word.start - keepEdge), end: word.end + keepEdge }));

  // Stretches below the silence level from the first word on, less any guarded word.
  const stretches = [];
  for (const quiet of quietStretches(samples, sampleRate, level, { from: Math.max(0, firstWord) })) {
    let pieces = [quiet];
    for (const word of guarded) {
      pieces = pieces.flatMap((piece) =>
        word.end <= piece.start || word.start >= piece.end
          ? [piece]
          : [{ start: piece.start, end: word.start }, { start: word.end, end: piece.end }].filter((part) => part.end > part.start)
      );
    }
    // Silence touching the first word's side is its lead-in: kept, like everything before the first word.
    for (const piece of pieces) if (piece.start > firstWord && piece.end - piece.start >= run) stretches.push({ ...piece, tail: piece.end === samples.length });
  }

  const cuts = [];
  let tail = 0;
  let inner = 0;
  const end = stretches.find((stretch) => stretch.tail);
  if (end) {
    const take = Math.min(budget, end.end - end.start - keepEdge);
    if (take > 0) {
      cuts.push({ start: end.end - take, end: end.end, blend: 0 });
      tail = take;
      budget -= take;
    }
  }
  for (const pause of stretches.filter((stretch) => !stretch.tail).sort((a, b) => b.end - b.start - (a.end - a.start))) {
    if (budget <= 0) break;
    const take = Math.min(budget, pause.end - pause.start - keepInner);
    if (take <= 0) continue;
    const start = Math.round((pause.start + pause.end - take) / 2);
    cuts.push({ start, end: start + take, blend: Math.max(0, Math.round(blend)) });
    inner += take;
    budget -= take;
  }
  if (cuts.length === 0) return none(level);
  cuts.sort((a, b) => a.start - b.start);
  const output = applyCuts(samples, cuts);
  return { samples: output, removed: (tail + inner) / sampleRate, tail: tail / sampleRate, inner: inner / sampleRate, cuts, level };
};

/**
 * `added` cuts, made on `applyCuts(samples, base)`, as cuts of `samples`
 * itself, merged with `base` into one list in order: what a later sync needs
 * to rebuild the line in one go. Cuts that meet or overlap become one, with
 * the larger blend; a cut of `base` without its own blend has `baseBlend`.
 */
export const composeCuts = (base, added, baseBlend = 0) => {
  const toSource = (at) => {
    let position = at;
    for (const cut of base) {
      if (cut.start <= position) position += cut.end - cut.start;
      else break;
    }
    return position;
  };
  const all = [
    ...base.map((cut) => ({ start: cut.start, end: cut.end, blend: cut.blend ?? baseBlend })),
    ...added.map((cut) => ({ start: toSource(cut.start), end: toSource(cut.end), blend: cut.blend ?? 0 })),
  ].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const cut of all) {
    const last = merged.at(-1);
    if (last && cut.start <= last.end) {
      last.end = Math.max(last.end, cut.end);
      last.blend = Math.max(last.blend, cut.blend);
    } else merged.push({ ...cut });
  }
  return merged;
};

/**
 * Takes `cuts` (sample ranges in order, as shortenPauses returns them) out of
 * `samples`, blending each join over `blend` samples (0 for a plain cut), or
 * over the cut's own `blend` where it has one. The same cuts and blend on the
 * same samples give the same samples, so a sync can rebuild a line exactly as
 * an earlier one cut it.
 */
export const applyCuts = (samples, cuts, blend = 0) => {
  if (cuts.length === 0) return samples;
  const removedSamples = cuts.reduce((sum, cut) => sum + cut.end - cut.start, 0);
  const output = new Float32Array(samples.length - removedSamples);
  let from = 0;
  let to = 0;
  for (const cut of cuts) {
    // The last `fade` samples before the cut fade out over the last `fade` samples it removes, which fade in.
    const fade = Math.min(Number.isInteger(cut.blend) ? cut.blend : blend, cut.end - cut.start, cut.start - from);
    output.set(samples.subarray(from, cut.start - fade), to);
    to += cut.start - fade - from;
    for (let k = 0; k < fade; k++) {
      const t = ((k + 0.5) / fade) * (Math.PI / 2);
      output[to + k] = samples[cut.start - fade + k] * Math.cos(t) + samples[cut.end - fade + k] * Math.sin(t);
    }
    to += fade;
    from = cut.end;
  }
  output.set(samples.subarray(from), to);
  return output;
};

/**
 * Where to start a clip that must lose its first `from` samples (the part
 * before 0:00). The kept part must begin on a quiet sample: the first one at
 * or after `from` but before the first word at `firstWord`, or else the last
 * one before `from`, keeping up to EDGE_SEARCH_SECONDS more and starting the
 * clip `delay` samples later. A first word's attack is never faded to hide a
 * cut. Returns `{ from, delay }`; with no quiet sample that close, `from` as
 * given and no delay.
 */
export const startAfterCut = (samples, from, firstWord, sampleRate) => {
  const limit = Math.round(EDGE_SEARCH_SECONDS * sampleRate);
  const quiet = (i) => Math.abs(samples[i]) < QUIET;
  for (let i = from; i < Math.min(firstWord, from + limit + 1); i++) if (quiet(i)) return { from: i, delay: 0 };
  for (let i = from - 1; i >= Math.max(0, from - limit); i--) if (quiet(i)) return { from: i, delay: from - i };
  return { from, delay: 0 };
};

/**
 * Where a clip may start and end so neither edge steps against silence.
 * An edge that is already quiet stays put. Otherwise it moves inward to the
 * first quiet sample within `startLimit` (start) or `endLimit` (end) samples,
 * dropping only what lies beyond it; an edge with no quiet sample that close
 * stays put and is marked for a micro-fade. An edge that is `joined` to the
 * rest of its own source (see renderTimeline) meets no silence, and is left
 * exactly as it is. Returns `{ from, to, fadeIn, fadeOut }`: the range to copy
 * and the fade lengths in samples (0 for none).
 */
export const clipEdges = (samples, { startLimit, endLimit, fadeLength, joinedStart = false, joinedEnd = false }) => {
  const quiet = (i) => Math.abs(samples[i]) < QUIET;
  const length = samples.length;

  let from = 0;
  let fadeIn = 0;
  if (length > 0 && !joinedStart && !quiet(0)) {
    let i = 1;
    while (i <= Math.min(startLimit, length - 1) && !quiet(i)) i++;
    if (i <= Math.min(startLimit, length - 1)) from = i;
    else fadeIn = fadeLength;
  }

  let to = length;
  let fadeOut = 0;
  if (length > from && !joinedEnd && !quiet(length - 1)) {
    let i = length - 2;
    while (i >= Math.max(from, length - 1 - endLimit) && !quiet(i)) i--;
    if (i >= Math.max(from, length - 1 - endLimit)) to = i + 1;
    else fadeOut = fadeLength;
  }

  const half = Math.floor((to - from) / 2);
  return { from, to, fadeIn: Math.min(fadeIn, half), fadeOut: Math.min(fadeOut, half) };
};

/** Whether a mix peaks above full scale: 16-bit can't hold it, so it is written as 32-bit float, as summed. */
export const overFullScale = (samples) => {
  for (let i = 0; i < samples.length; i++) if (samples[i] > 1 || samples[i] < -1) return true;
  return false;
};

/**
 * Renders placed clips into one mono track at least `length` seconds long.
 * `clips[i]` is `{ samples, position | startSample, maxStartShift?, gain?,
 * fadeInSamples?, fadeOutSamples? }`: where the clip's first sample goes, in
 * seconds or as a whole sample, how many samples its start edge may move
 * (EDGE_SEARCH_SECONDS unless less is allowed), a gain asked for by the caller
 * (1 unless given) and fades the user drew on the line in Edit timing (none
 * unless given), raised-cosine, over the clip as copied.
 *
 * Each clip is copied in sample for sample at a gain of 1, at a whole-sample
 * offset (rounded once from `position`). Moving an edge (see clipEdges) only
 * drops samples at that edge; every other sample stays exactly where it was.
 * Two clips that are neighbouring views of one source (the second's samples
 * start where the first's end, in memory and on the timeline) are joined: the
 * join is left alone and plays straight through, sample N then N + 1. Clips
 * with a `line` are joined only to others of that same line: lines lie side by
 * side in their bank without one being the other's next sample.
 * Clips are mixed rather than overwritten, so even a mistaken overlap would
 * be heard rather than silently cut.
 *
 * `matchLoudness` first brings every clip to the same speech loudness (one
 * gain per clip). It is off unless asked for, since it changes how each line
 * was voiced. `fadeSeconds` is the fade an edge that stops on sound gets
 * (MICRO_FADE_SECONDS unless asked for longer). A mix that would clip is
 * turned down as a whole unless `limitPeak` is false. `log`, when given, is
 * called once per clip with exactly what the render did to it.
 */
export const renderTimeline = (
  clips,
  { sampleRate, length = 0, runOut = 0.3, matchLoudness = false, fadeSeconds = MICRO_FADE_SECONDS, limitPeak = true, log } = {}
) => {
  const matched = matchLoudness ? matchingGains(clips.map((clip) => clip.samples), sampleRate) : clips.map(() => 1);
  const gains = clips.map((clip, n) => matched[n] * (Number.isFinite(clip.gain) ? clip.gain : 1));
  const searchLimit = Math.round(EDGE_SEARCH_SECONDS * sampleRate);
  const fadeLength = Math.max(1, Math.round(Math.max(MICRO_FADE_SECONDS, fadeSeconds) * sampleRate));

  const starts = clips.map((clip) => Math.max(0, Number.isInteger(clip.startSample) ? clip.startSample : Math.round(clip.position * sampleRate)));
  const continues = (a, b) =>
    clips[a].line === clips[b].line &&
    clips[a].samples.buffer === clips[b].samples.buffer &&
    clips[a].samples.byteOffset + clips[a].samples.byteLength === clips[b].samples.byteOffset &&
    starts[a] + clips[a].samples.length === starts[b];

  const placements = clips.map((clip, n) => {
    const edges = clipEdges(clip.samples, {
      startLimit: Math.min(searchLimit, clip.maxStartShift ?? searchLimit),
      endLimit: searchLimit,
      fadeLength,
      joinedStart: clips.some((_, m) => m !== n && continues(m, n)),
      joinedEnd: clips.some((_, m) => m !== n && continues(n, m)),
    });
    return { ...edges, start: starts[n] + edges.from };
  });
  const lastEnd = placements.reduce((max, p) => Math.max(max, p.start + p.to - p.from), 0);
  const total = Math.max(Math.round(length * sampleRate), lastEnd + Math.round(runOut * sampleRate));

  // With room for its file's header, so writing that file copies nothing (wav.js).
  const output = wavSamples(total);
  clips.forEach((clip, n) => {
    const { samples } = clip;
    const { from, to, fadeIn, fadeOut, start } = placements[n];
    const gain = gains[n];
    const span = to - from;
    const half = Math.floor(span / 2);
    const userIn = Math.min(half, Math.max(0, Math.round(clip.fadeInSamples || 0)));
    const userOut = Math.min(half, Math.max(0, Math.round(clip.fadeOutSamples || 0)));
    for (let i = 0; i < span; i++) {
      let weight = gain;
      if (i < fadeIn) weight *= fadeWeight(i, fadeIn);
      if (i >= span - fadeOut) weight *= fadeWeight(span - 1 - i, fadeOut);
      if (i < userIn) weight *= fadeWeight(i, userIn);
      if (i >= span - userOut) weight *= fadeWeight(span - 1 - i, userOut);
      output[start + i] += samples[from + i] * weight;
    }
  });

  // Only a mix that would clip is turned down, and then the whole track by one
  // gain. With `limitPeak` off the mix is left as summed, for a float file.
  let top = 0;
  if (limitPeak) for (let i = 0; i < output.length; i++) top = Math.max(top, Math.abs(output[i]));
  const peakGain = top > 1 ? 1 / top : 1;
  if (peakGain < 1) for (let i = 0; i < output.length; i++) output[i] *= peakGain;

  if (log) {
    placements.forEach(({ from, to, fadeIn, fadeOut, start }, n) =>
      log({
        timelineStartSample: start,
        timelineEndSample: start + to - from,
        gain: gains[n] * peakGain,
        edgeTrimStartSamples: from,
        edgeTrimEndSamples: clips[n].samples.length - to,
        fadeInSamples: fadeIn,
        fadeOutSamples: fadeOut,
        microFade: fadeIn > 0 || fadeOut > 0,
        userFadeInSamples: Math.max(0, Math.round(clips[n].fadeInSamples || 0)),
        userFadeOutSamples: Math.max(0, Math.round(clips[n].fadeOutSamples || 0)),
      })
    );
  }
  return output;
};

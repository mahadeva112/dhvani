/**
 * Edit timing: a synced dub rendered again from its bank (see runSync), with
 * the lines moved, trimmed, split, stretched, turned up or down, faded or
 * muted by hand.
 *
 * The bank holds every line exactly as the sync rendered it, so a line the
 * user left alone is copied in exactly as before, and rendering the bank with
 * no edits is the synced dub again. Everything the sync never does to a voice
 * happens here only because the user asked for it, on the lines they asked:
 *
 * - a move or a trim copies the same samples to a new place, or fewer of them;
 *   a trim that lands on sound gets the render's usual edge treatment (the
 *   edge moves to a quiet sample within 5 ms, or a 3 ms micro-fade);
 * - a split is two views of one line; played back to back where they were,
 *   they join without a seam, as if never split;
 * - a stretch changes the line's speed and keeps its pitch (ffmpeg's atempo,
 *   passed in as `stretch`); a gain and a fade change its level.
 */
import { overFullScale, renderTimeline } from './syncRender.js';
import { mixSpeakers } from './speakerMix.js';

/** Speeds a part may be stretched to, as a share of how it was voiced. */
export const MIN_RATE = 0.5;
export const MAX_RATE = 2;

/**
 * The speaker a clip of the original renders as: a stretch of the original's
 * own voice the user put on the dub to fill a gap (services/syncEditService.ts).
 */
export const ORIGINAL_SPEAKER = 'Original audio';

/** Gain the user may set on a part, in dB. */
export const MIN_GAIN_DB = -48;
export const MAX_GAIN_DB = 24;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * The parts to render, checked against the bank. `parts[i]` is `{ line, from,
 * to, startSample, rate, gainDb, fadeIn, fadeOut }`: the index of a bank line,
 * the samples of it to play (from, to), where the first of them goes on the
 * timeline, its speed (1 as voiced), gain in dB and fades in seconds. A part
 * outside its line, or naming a line the bank doesn't have, is refused.
 */
export const checkParts = (parts, bank) => {
  if (!Array.isArray(parts)) throw new Error('parts must be a list');
  return parts.map((part, n) => {
    const line = bank.lines[part?.line];
    if (!line) throw new Error(`part ${n} names no line of the bank`);
    const from = Math.round(Number(part.from));
    const to = Math.round(Number(part.to));
    if (!(from >= 0 && to <= line.length && to > from)) throw new Error(`part ${n} is outside its line`);
    const startSample = Math.round(Number(part.startSample));
    if (!(startSample >= 0)) throw new Error(`part ${n} starts before 0:00`);
    const rate = Number.isFinite(Number(part.rate)) ? clamp(Number(part.rate), MIN_RATE, MAX_RATE) : 1;
    const gainDb = Number.isFinite(Number(part.gainDb)) ? clamp(Number(part.gainDb), MIN_GAIN_DB, MAX_GAIN_DB) : 0;
    const fade = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0);
    // An audio clip's volume line (pack 6): { t: seconds into the line, db }, in time order.
    const vol = Array.isArray(part.vol)
      ? part.vol
          .slice(0, 500)
          .map((k) => ({ t: Number(k?.t), db: clamp(Number(k?.db), -60, 12) }))
          .filter((k) => Number.isFinite(k.t) && Number.isFinite(k.db))
          .sort((a, b) => a.t - b.t)
      : [];
    return { line: part.line, from, to, startSample, rate, gainDb, fadeIn: fade(part.fadeIn), fadeOut: fade(part.fadeOut), ...(vol.length > 0 && { vol }) };
  });
};

/** The level (dB) of a volume line at `t` seconds: straight between points, held outside (services/volumeLine.ts volumeDbAt). */
export const volumeDbAt = (keys, t) => {
  if (!keys?.length) return 0;
  if (t <= keys[0].t) return keys[0].db;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.db;
  for (let n = 1; n < keys.length; n++) {
    const b = keys[n];
    if (t < b.t) {
      const a = keys[n - 1];
      return a.db + ((b.db - a.db) * (t - a.t)) / (b.t - a.t);
    }
  }
  return last.db;
};

/**
 * A part's samples (played from line sample `from` at `rate`) times its
 * volume line, in a new array: sample i is the line's `from + i·rate`.
 */
export const withVolume = (samples, keys, from, rate, sampleRate) => {
  const out = new Float32Array(samples.length);
  // The gain changes slowly: worked out every 32 samples and straight between.
  const STEP = 32;
  let g0 = 10 ** (volumeDbAt(keys, from / sampleRate) / 20);
  for (let i = 0; i < samples.length; i += STEP) {
    const j = Math.min(samples.length, i + STEP);
    const g1 = 10 ** (volumeDbAt(keys, (from + j * rate) / sampleRate) / 20);
    for (let k = i; k < j; k++) out[k] = samples[k] * (g0 + ((g1 - g0) * (k - i)) / STEP);
    g0 = g1;
  }
  return out;
};

/**
 * Each bank line's samples, where they are in the bank: nothing is copied.
 * Two parts of one line are views of the same memory, which is what lets the
 * render join a split played straight through; parts of different lines never
 * join (renderEdits names each part's line).
 */
export const lineArrays = (bank) => bank.lines.map((line) => bank.samples.subarray(line.bankStart, line.bankStart + line.length));

/**
 * Renders the edited dub. `params`: `{ bank, arrays, parts, sourceDuration,
 * edgeFade, multiSpeaker, peak }`, `arrays` from lineArrays and `parts` from
 * checkParts. `deps.stretch(samples, rate, { line, from, to })` returns the
 * samples played at `rate` with their pitch kept; it is only called for a
 * part that is stretched, for `deps.together` parts at a time (one unless
 * given). `deps.stopped()` true ends the render where it is, and it returns
 * null: a newer edit has taken its place. Returns `{ track, stems?, report? }` as runSync
 * renders them: `stems` and the mix report with `multiSpeaker`. `float` says
 * the file must be 32-bit float. One voice peaking over full scale is never
 * turned down: one loud syllable took the whole dub down with it, up to the
 * gain the user had just given the lines (2026-12-24). `ownLines` is how many
 * lines, from the first, are lines of their own; the clips of the original
 * after them are cut from one recording, and two that follow on in it join.
 */
export const renderEdits = async ({ bank, arrays, parts, ownLines = arrays.length, sourceDuration = 0, edgeFade = 0, multiSpeaker = false, peak = 'float' }, deps = {}) => {
  const { sampleRate } = bank;
  const stopped = () => Boolean(deps.stopped?.());
  const played = parts.map((part) => arrays[part.line].subarray(part.from, part.to));
  const stretches = parts.flatMap((part, n) => (Math.abs(part.rate - 1) > 1e-6 ? [n] : []));
  if (stretches.length > 0) {
    if (!deps.stretch) throw new Error('Stretching a line needs ffmpeg.');
    let next = 0;
    const work = async () => {
      while (next < stretches.length && !stopped()) {
        const n = stretches[next++];
        const { line, from, to, rate } = parts[n];
        try {
          played[n] = await deps.stretch(played[n], rate, { line, from, to });
        } catch (err) {
          // The others start no more lines of a render that has failed.
          next = stretches.length;
          throw err;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(stretches.length, Math.max(1, deps.together ?? 1)) }, work));
  }
  if (stopped()) return null;
  const clips = [];
  for (const [n, part] of parts.entries()) {
    const line = bank.lines[part.line];
    let samples = played[n];
    if (samples.length === 0) continue;
    if (part.vol?.length) samples = withVolume(samples, part.vol, part.from, part.rate, sampleRate);
    clips.push({
      samples,
      ...(part.line < ownLines && { line: part.line }),
      startSample: part.startSample,
      // The line's own start keeps the edge limit the sync gave it (none for a line cut at 0:00).
      ...(part.from === 0 && line.maxStartShift !== undefined && { maxStartShift: line.maxStartShift }),
      gain: (Number.isFinite(line.gain) ? line.gain : 1) * 10 ** (part.gainDb / 20),
      fadeInSamples: Math.round(part.fadeIn * sampleRate),
      fadeOutSamples: Math.round(part.fadeOut * sampleRate),
      speaker: line.speaker,
    });
  }

  if (multiSpeaker) {
    const gains = new Map(Object.entries(bank.speakerGains || {}).filter(([, gain]) => Number.isFinite(gain)));
    const mixed = mixSpeakers(clips, { sampleRate, length: sourceDuration, fadeSeconds: edgeFade, peak, gains });
    return { track: mixed.mix, stems: mixed.stems, report: mixed.report, float: mixed.report.peak === 'float' };
  }
  const track = renderTimeline(clips, { sampleRate, length: sourceDuration, fadeSeconds: edgeFade, limitPeak: false });
  return { track, float: overFullScale(track) };
};

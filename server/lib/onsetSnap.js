/**
 * Onset correction for ElevenLabs word timestamps (from Srutilekha).
 *
 * Scribe, like every ASR, marks a word as starting where it gets LOUD — at the
 * vowel — not where the speaker actually begins it. A leading fricative or
 * plosive carries almost no energy, so a subtitle cut on the raw timestamp pops
 * in a few frames after the sound. Measured on a Hindi reel, every cue that
 * began out of clear silence was late, by +34 to +209 ms (median +70 ms), and
 * not one was early.
 *
 * So each word that begins out of a real gap is moved back onto the onset found
 * in the waveform. Only ever earlier, never past the previous word, never more
 * than SNAP_MAX_PULL — the worst case is that a word stays where Scribe put it.
 * Words inside continuous speech have no onset to snap to and are left alone.
 *
 * The walk back uses the same gate as pause detection and Chunk sync
 * (silenceGate.js): a word has to be above the open level where Scribe put
 * it, the walk carries on over anything still above the close level (a soft
 * "s" or "h" the word starts with), and only a run below the close level is
 * a gap. With one level, a soft consonant between the two read as silence
 * and the start stayed late.
 *
 * Word ends are corrected the same way (trimWordEnds): one that runs on into
 * silence comes back to where the word stops being heard, so the pause after
 * it is as long as the speaker made it.
 */

import { dbToGain } from './silenceGate.js';

export const ENVELOPE_HOP = 0.005; // 5 ms, about 1/8 of a frame
const ENV_OPEN = 0.04; // fraction of peak a word start has to reach (about -28 dB)
const ENV_HYSTERESIS_DB = 6; // the walk back stops only below this much under ENV_OPEN
const ENV_CLOSE = ENV_OPEN * dbToGain(-ENV_HYSTERESIS_DB);
const SNAP_MAX_PULL = 0.3; // never drag a start back further than this
const SNAP_DIP = 0.04; // quiet shorter than this is inside a word, not a gap
const SNAP_MIN_KEEP = 0.08; // never trim the previous word shorter than this
const TAIL_MIN_QUIET = 0.1; // quiet around a word's end shorter than this is a stop inside speech, not a pause
const TAIL_KEEP = 0.03; // left after the last sound: a voice dies away, it doesn't stop dead
const NO_AUDIO_LEAD = 0.08; // fixed pull when the waveform cannot be read
const NO_AUDIO_MIN_GAP = 0.12; // …applied only to words that follow a pause

const round3 = (value) => Math.round(value * 1000) / 1000;

/**
 * Where the run of speech containing `t` begins, or null when `t` is already
 * in silence or the walk back stays inside continuous speech for `maxPull`.
 */
export const onsetBefore = (envelope, t, { hop = ENVELOPE_HOP, maxPull = SNAP_MAX_PULL } = {}) => {
  const i = Math.floor(t / hop);
  if (i <= 0 || i >= envelope.length || envelope[i] <= ENV_OPEN) return null;

  const limit = Math.max(0, i - Math.round(maxPull / hop));
  const dip = Math.max(1, Math.round(SNAP_DIP / hop));
  let quiet = 0;
  let onset = i;
  for (let j = i - 1; j >= limit; j -= 1) {
    if (envelope[j] >= ENV_CLOSE) {
      quiet = 0;
      onset = j;
    } else {
      quiet += 1;
      if (quiet >= dip) return onset * hop;
    }
  }
  return null;
};

/**
 * Where the sound of a word marked `start` to `end` stops, or null when its
 * end is not in silence: the word is still heard there, the quiet around it
 * is too short to be a pause, or nothing in the word is above the open level
 * (said too softly to tell).
 */
export const offsetBefore = (envelope, start, end, { hop = ENVELOPE_HOP } = {}) => {
  const from = Math.max(0, Math.floor(start / hop));
  const to = Math.min(envelope.length, Math.ceil(end / hop - 1e-6));
  let last = to - 1;
  while (last >= from && envelope[last] < ENV_CLOSE) last -= 1;
  if (last < from || last === to - 1) return null;
  let heard = false;
  for (let i = from; i <= last && !heard; i += 1) heard = envelope[i] > ENV_OPEN;
  if (!heard) return null;
  let quiet = to - 1 - last;
  for (let i = to; quiet * hop < TAIL_MIN_QUIET && i < envelope.length && envelope[i] < ENV_CLOSE; i += 1) quiet += 1;
  return quiet * hop + 1e-9 >= TAIL_MIN_QUIET ? (last + 1) * hop : null;
};

/**
 * Returns a copy of `words` with each end that runs on into silence brought
 * back to where the word stops being heard. Scribe often lets a word's end
 * run into the pause after it, and a pause is measured from it: 0.4 s of
 * silence read as 0.25 s is under the 0.3 s the translation and Sync look
 * for, and was lost. Only ever earlier, never under SNAP_MIN_KEEP of word,
 * and only where the waveform is silent, so an end over music or room noise
 * stays where Scribe put it. Nothing changes with no envelope.
 */
export const trimWordEnds = (words = [], envelope = null, { hop = ENVELOPE_HOP } = {}) =>
  words.map((word) => {
    if (!envelope?.length || !isSpoken(word)) return { ...word };
    const offset = offsetBefore(envelope, Number(word.start), Number(word.end), { hop });
    if (offset === null) return { ...word };
    const end = round3(Math.max(offset + TAIL_KEEP, Number(word.start) + SNAP_MIN_KEEP));
    return end < Number(word.end) ? { ...word, end } : { ...word };
  });

const isSpoken = (word) =>
  (word?.type || 'word') === 'word' &&
  typeof word?.start === 'number' &&
  typeof word?.end === 'number' &&
  String(word.text || '').trim().length > 0;

/**
 * Returns a copy of Scribe's `words` with onset-corrected starts. Spacing and
 * audio-event tokens pass through untouched. With no envelope (no ffmpeg), a
 * word that follows a pause gets a small fixed lead instead.
 */
export const snapWordOnsets = (words = [], envelope = null, { hop = ENVELOPE_HOP } = {}) => {
  const out = words.map((word) => ({ ...word }));
  let prev = null;

  for (const word of out) {
    if (!isSpoken(word)) continue;
    const start = Number(word.start);
    const prevEnd = prev ? Number(prev.end) : 0;
    let next = start;

    if (envelope && envelope.length) {
      const onset = onsetBefore(envelope, start, { hop });
      if (onset !== null && onset < start) {
        next = onset;
        // Scribe's word ENDS overshoot too, so the previous word can still be
        // "running" when this one audibly begins. onsetBefore only returns a
        // time with real silence in front of it, so hand those frames over.
        if (prev && next < prevEnd && next - Number(prev.start) >= SNAP_MIN_KEEP) {
          prev.end = round3(next);
        }
      }
    } else if (!prev || start - prevEnd >= NO_AUDIO_MIN_GAP) {
      next = start - NO_AUDIO_LEAD;
    }

    const floor = prev ? Number(prev.end) : 0;
    next = Math.max(next, floor, 0);
    if (next < start && next < Number(word.end)) word.start = round3(next);
    prev = word;
  }

  return out;
};

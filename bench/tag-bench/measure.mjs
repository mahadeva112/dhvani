/**
 * Measurements for the tag bench, kept pure so they can be tested: how long
 * the speech runs, the longest silence inside it, and whether a tag was read
 * aloud (the transcript has words the plain read doesn't).
 */

const FRAME_SECONDS = 0.01;
/** Below this level (dBFS, RMS over 10 ms) counts as silence. */
export const SILENCE_DB = -40;

const frameLevels = (samples, rate) => {
  const size = Math.max(1, Math.round(rate * FRAME_SECONDS));
  const levels = [];
  for (let at = 0; at < samples.length; at += size) {
    let sum = 0;
    const end = Math.min(samples.length, at + size);
    for (let i = at; i < end; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / Math.max(1, end - at));
    levels.push(rms > 0 ? 20 * Math.log10(rms) : -120);
  }
  return levels;
};

/**
 * Where the speech starts and ends, its length without the silence around it,
 * and the longest silence inside it (seconds).
 */
export const measureSpeech = (samples, rate, { silenceDb = SILENCE_DB } = {}) => {
  const levels = frameLevels(samples, rate);
  const loud = levels.map((db) => db > silenceDb);
  const first = loud.indexOf(true);
  const last = loud.lastIndexOf(true);
  if (first < 0) return { start: 0, end: 0, seconds: 0, longestGap: 0, total: samples.length / rate };
  let longest = 0;
  let run = 0;
  for (let i = first; i <= last; i++) {
    run = loud[i] ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  const round = (s) => Math.round(s * 1000) / 1000;
  return {
    start: round(first * FRAME_SECONDS),
    end: round((last + 1) * FRAME_SECONDS),
    seconds: round((last + 1 - first) * FRAME_SECONDS),
    longestGap: round(longest * FRAME_SECONDS),
    total: round(samples.length / rate),
  };
};

// Scribe's own event marks such as (laughs) are not words.
const withoutEvents = (text) => String(text || '').normalize('NFC').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');

const wordsOf = (text) =>
  withoutEvents(text)
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean);

/**
 * Whether the tag looks read aloud: the transcript has two or more words more
 * than the plain read's, or (in a language not written in Latin letters) a
 * Latin word of 3+ letters the plain read doesn't have, or one extra word
 * said before the line starts (v4 says a stressed word once on its own before
 * the line). One extra word elsewhere is normal transcription noise.
 */
export const readAloud = (transcript, plainTranscript, { latinScript = false } = {}) => {
  const heard = wordsOf(transcript);
  const plain = wordsOf(plainTranscript);
  const extraWords = heard.length - plain.length;
  const sameStart = (a, b) => a === b || (a && b && a.slice(0, 2) === b.slice(0, 2));
  const leadingWord = extraWords >= 1 && heard.length > 1 && !sameStart(heard[0], plain[0]) && sameStart(heard[1], plain[0]);
  const latinOf = (text) => new Set((withoutEvents(text).match(/[A-Za-z]{3,}/g) || []).map((w) => w.toLowerCase()));
  const plainLatin = latinOf(plainTranscript);
  const newLatin = latinScript ? [] : [...latinOf(transcript)].filter((w) => !plainLatin.has(w));
  return { extraWords, newLatin, leadingWord, flagged: extraWords >= 2 || leadingWord || newLatin.length > 0 };
};

/** 16-bit mono WAV of float samples. */
export const floatToWav = (samples, rate) => {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
};

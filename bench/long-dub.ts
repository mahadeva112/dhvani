// Puts a made-up synced dub of any length into this page's own project list, to
// try Audio edit and the player in the real app on a long project: from the
// console of the app on a dev server,
//   (await import('/bench/long-dub.ts')).seedLongDub({ lines: 1471 })
// then reload; `video` puts a video (a Blob, as long as the lines) in place of the sound. Every dub line is a tone of its own (toneOf), the original a low
// hum, so what is heard can be measured. Nothing here reaches the app's build.
import { pcmToWav } from './long-dub-wav';
import { saveJobToStorage } from '../services/storageService';
import type { AudioSegment, BatchJob } from '../types';

/** Seconds from one line's start to the next, and how long each is voiced for. */
export const STEP = 4.95;
export const VOICED = 4;
/** The tone of line `i` (from 0), in Hz: neighbours are never the same. */
export const toneOf = (i: number) => 400 + (i % 16) * 100;
export const HUM = 120;

export const seedLongDub = async ({ lines: N = 300, rate = 16000, speed = 1.05, id = 'bench-long-dub', name = `Long dub, ${N} lines`, video = null as Blob | null, cut = false } = {}) => {
  const seconds = Math.ceil(N * STEP) + 5;
  // With `cut`, a line's four words are a second apart, their times known, and line 2 is cut in three parts, to retake one.
  const line = (i: number, k: number) => (cut && (k / rate) % 1 > 0.8 ? 0 : 0.3) * Math.sin((2 * Math.PI * toneOf(i) * k) / rate) * Math.min(1, k / 400, (VOICED * rate - k) / 400);
  const file = (length: number, at: (n: number) => number, type = 'audio/wav') => pcmToWav(length, rate, at, type);
  const per = VOICED * rate;
  const bankBlob = file(N * per, (n) => line(Math.floor(n / per), n % per));
  const hum = file(seconds * rate, (n) => 0.05 * Math.sin((2 * Math.PI * HUM * n) / rate));
  const synced = file(seconds * rate, (n) => {
    const i = Math.floor(n / (STEP * rate));
    const k = Math.round((n - Math.round(i * STEP * rate)) * speed);
    return i < N && k >= 0 && k < per ? line(i, k) : 0;
  });
  const segments = Array.from({ length: N }, (_, i) => {
    const startTime = i * STEP;
    const endTime = startTime + 4.2;
    const text = `Line ${i + 1} of the talk`;
    const target = `बातचीत की पंक्ति ${i + 1}`;
    const each = 4.2 / 6;
    return {
      id: i + 1, startTime, endTime, duration: 4.2, speaker: 'Speaker 1', originalText: text, textSource: text, targetText: target, textTarget: target,
      words: text.split(' ').map((w, k) => ({ text: w, start: startTime + k * each, end: startTime + (k + 0.8) * each, type: 'word', speaker_id: 'speaker_0' })),
    } as unknown as AudioSegment;
  });
  const units = segments.map((s, i) => ({
    index: i, key: String(i + 1), cueIds: [i + 1], speaker: 'Speaker 1', text: s.targetText, sourceText: s.originalText, srcStart: s.startTime, srcEnd: s.endTime,
    placedStart: s.startTime, placedEnd: s.startTime + VOICED / speed, offset: 0, overrun: 0, inSync: true, silent: false, exceeded: false, exceededBy: 0, short: false, shortBy: 0,
    speech: VOICED, targetChars: null, suggestion: null, pauseTrimmed: 0, voiceId: 'v1',
    ...(cut && { readWords: String(s.targetText).split(' ').map((w, k) => [w, k, k + 0.8]) }),
  }));
  const report = {
    tolerance: 0.3, duration: seconds, precision: 'standard', join: {}, units,
    summary: { lines: N, inSync: N, medianError: 0, p90Error: 0, maxError: 0, overlaps: 0, exceeded: 0, short: 0, suggestionsAsked: 0, suggested: 0, meaningRejected: 0, suggestionError: null, pauseTrimmed: 0, late: 0, tightJoins: 0, silent: 0 },
  };
  const bank = {
    bankId: `bench-bank-${N}-${rate}`, sampleRate: rate, float: false, speakerGains: {}, ...(cut && { outputFormat: `pcm_${rate}` }),
    lines: units.map((u, i) => ({ key: u.key, speaker: 'Speaker 1', bankStart: i * per, length: per, startSample: Math.round(i * STEP * rate), lead: 0, speech: VOICED, gain: 1, hash: `h${i}`, cuts: [], crossfade: 0, dropped: 0, locked: false })),
  };
  const edits = speed === 1 ? null : Object.fromEntries(units.map((u, i) => [u.key, { locked: true, parts: [{ id: `${u.key}#0`, start: i * STEP, from: 0, to: VOICED, rate: speed, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }] }]));
  const part = (n: number, start: number, from: number, to: number) => ({ id: `2#${n}`, start: STEP + start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
  if (cut && edits) edits['2'] = { locked: true, parts: [part(0, 0, 0, 0.9), part(1, 1.1, 0.9, 2.9), part(2, 3.4, 2.9, 4)] };
  await saveJobToStorage({
    id, name, createdAt: Date.now(), updatedAt: Date.now(), file: video ? new File([video], 'talk.mp4', { type: 'video/mp4' }) : new File([hum], 'talk.wav', { type: 'audio/wav' }), status: 'COMPLETED', script: '', language: 'Hindi', sourceLanguage: 'English', manualDuration: '',
    expression: '', pronunciations: [], history: { past: [], future: [] }, audioMetadata: null, audioBuffer: null, segments, xmlOutput: '', validationResult: null, synthesizedAudioUrl: null, synthesizedBlob: null, synthAudioBuffer: null,
    srtUrl: null, srtBlob: null, lastStep: 3, targetSource: 'ai', syncedBlob: synced, syncBank: bank, syncBankBlob: bankBlob, syncBaseReport: report, syncReport: report, syncEdits: edits, syncEpoch: 'first',
  } as unknown as BatchJob);
  return { id, name, seconds, bankMB: Math.round(bankBlob.size / 1e6) };
};

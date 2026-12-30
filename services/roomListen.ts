import { listenForRoom } from '../server/lib/soundRoom.js';
import type { RoomMatch } from './videoEdit';
import { isStreamedAudio, type WaveAudio } from './waveform.ts';

/*
 * Match the room (Audio): hears where somebody speaks in the original and in
 * the dub, and says what the place adds (server/lib/soundRoom.js). It only
 * measures, on this computer; what it finds is the user's to change.
 */

export interface Span {
  start: number;
  end: number;
}
/** What was found: null when there is nothing to match, and how sure it is (0 to 1; music or a crowd under the voice makes it a guess). */
export interface RoomHeard {
  room: RoomMatch | null;
  sure: number;
  /** Seconds the place rings; 0 for a dry one. */
  ring: number;
}

const MOST_SECONDS = 60;
/** Heard on after a line's end: how the sound falls is what tells the place. */
const AFTER = 0.7;

/**
 * The stretches to hear: each line and a moment after it, those that touch as
 * one, evenly over the whole when there are more than a minute of them.
 */
export const stretchesOf = (spoken: Span[], duration: number, near?: Span | null): Span[] => {
  const within = near ? spoken.filter((s) => s.end > near.start && s.start < near.end) : spoken;
  const joined: Span[] = [];
  for (const s of [...within].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, s.start - 0.15);
    const end = Math.min(duration, s.end + AFTER, start + 12);
    const last = joined[joined.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else if (end - start > 0.4) joined.push({ start, end });
  }
  const total = joined.reduce((sum, s) => sum + s.end - s.start, 0);
  if (total <= MOST_SECONDS) return joined;
  const every = total / MOST_SECONDS;
  const kept: Span[] = [];
  let due = 0;
  let passed = 0;
  for (const s of joined) {
    const length = s.end - s.start;
    if (passed >= due) {
      const take = Math.min(length, 12);
      kept.push({ start: s.start, end: s.start + take });
      due += take * every;
    }
    passed += length;
  }
  return kept;
};

const samplesOf = async (audio: WaveAudio, spans: Span[]): Promise<{ parts: Float32Array[][]; rate: number } | null> => {
  const file = isStreamedAudio(audio) ? audio.samples : null;
  if (isStreamedAudio(audio) && !file) return null;
  const rate = file ? file.sampleRate : (audio as AudioBuffer).sampleRate;
  const parts: Float32Array[][] = [];
  for (const { start, end } of spans) {
    const from = Math.round(start * rate);
    const to = Math.min(Math.floor(audio.duration * rate), Math.round(end * rate));
    if (to - from < rate * 0.3) continue;
    parts.push(file ? await file.read(from, to) : Array.from({ length: Math.min(2, (audio as AudioBuffer).numberOfChannels) }, (_, ch) => (audio as AudioBuffer).getChannelData(ch).slice(from, to)));
  }
  return parts.length ? { parts, rate } : null;
};

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, (heard: RoomHeard | null) => void>();
type Ears = { parts: Float32Array[][]; rate: number };
/** The sums run beside the page: they take a second or two. Here when no worker can be had. */
const heardIn = (original: Ears, dub: Ears): Promise<RoomHeard | null> => {
  try {
    if (!worker) {
      worker = new Worker(new URL('./roomListen.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ id: number; heard: RoomHeard | null }>) => {
        waiting.get(data.id)?.(data.heard);
        waiting.delete(data.id);
      };
      worker.onerror = () => {
        worker = null;
        waiting.forEach((done) => done(null));
        waiting.clear();
      };
    }
    const id = ++asked;
    const answer = new Promise<RoomHeard | null>((resolve) => waiting.set(id, resolve));
    worker.postMessage({ id, original, dub });
    return answer;
  } catch {
    return Promise.resolve(listenForRoom(original, dub) as RoomHeard | null);
  }
};

/** `near`: only the lines round there, in each sound's own seconds. */
export const listenToRoom = async (
  original: { audio: WaveAudio; spoken: Span[]; near?: Span | null },
  dub: { audio: WaveAudio; spoken: Span[] }
): Promise<RoomHeard | null> => {
  const [a, b] = await Promise.all([
    samplesOf(original.audio, stretchesOf(original.spoken, original.audio.duration, original.near)),
    samplesOf(dub.audio, stretchesOf(dub.spoken, dub.audio.duration)),
  ]);
  return a && b ? heardIn(a, b) : null;
};

/**
 * What an open project sounds like, for the motion titles that follow it
 * (services/comp/heard.ts): the words of the voice that is heard, each where
 * it is on the timeline, the music, and the voice itself.
 */
import type { BatchJob } from '../types';
import type { ProjectSound, SaidWordAt, SoundPiece } from './comp/heard.ts';
import { audioParts, type AudioFileInfo } from './syncEditModel.ts';
import type { ScriptLine } from './scriptCuts.ts';
import type { WaveAudio } from './waveform.ts';

const db = (x: number | undefined) => 10 ** ((x ?? 0) / 20);

/** A script's words as they are heard: the dub's where there is one, else the original's. */
export const wordsHeard = (lines: ScriptLine[], voice: 'dub' | 'original'): SaidWordAt[] =>
  lines
    .flatMap((l) => l[voice].map((w, word) => ({ line: l.id, word, text: w.text, start: w.start, end: w.end })))
    .filter((w) => w.text.trim() && Number.isFinite(w.start) && Number.isFinite(w.end))
    .sort((a, b) => a.start - b.start);

/** The project's sound. `files` and `buffers` are the audio tracks' own, as they are decoded; a file still loading is left out. */
export const projectSound = (
  job: Pick<BatchJob, 'syncEdits' | 'syncAudioTracks' | 'syncedAudioBuffer' | 'audioBuffer' | 'videoRuns'>,
  { lines, dubbed, files = {}, buffers = {} }: { lines: ScriptLine[]; dubbed: boolean; files?: Record<string, AudioFileInfo>; buffers?: Record<string, WaveAudio> },
): ProjectSound => {
  // A video clip's own sound is music only where there is no other.
  const own = (job.syncAudioTracks ?? []).filter((t) => !t.muted && !t.videoInsertId);
  const music = audioParts(job.syncEdits, own.length ? own : job.syncAudioTracks, files).flatMap(({ part, file, track }): SoundPiece[] => {
    const wave = buffers[file];
    const rate = part.rate || 1;
    return wave ? [{ wave, start: part.start, offset: part.from, length: (part.to - part.from) / rate, ...(rate !== 1 ? { rate } : {}), gain: db(part.gainDb) * db(job.syncAudioTracks?.find((t) => t.id === track)?.gainDb) }] : [];
  });
  const original = job.audioBuffer;
  const spoken: SoundPiece[] = dubbed
    ? job.syncedAudioBuffer
      ? [{ wave: job.syncedAudioBuffer, start: 0, offset: 0, length: job.syncedAudioBuffer.duration }]
      : []
    : original
      ? job.videoRuns?.length
        ? job.videoRuns.map((r) => ({ wave: original, start: r.at, offset: r.from, length: r.to - r.from }))
        : [{ wave: original, start: 0, offset: 0, length: original.duration }]
      : [];
  // With no music of its own on the timeline, an undubbed video's sound is its music too.
  return { words: wordsHeard(lines, dubbed ? 'dub' : 'original'), music: music.length || dubbed ? music : spoken, voice: spoken };
};

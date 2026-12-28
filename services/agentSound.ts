/*
 * What a project sounds like, for an AI app that animates to it
 * (dhvani_app_comp_sound), and its comps put on the words and beats they name.
 */
import type { BatchJob } from '../types';
import { dubWordsOf } from './agentMore';
import { followsSound, measure, tuneComp, wordOf, type ProjectSound } from './comp/heard.ts';
import type { Comp } from './comp/model.ts';
import { projectSound } from './compSound';
import { isEditOnly } from './editOnly';
import { scriptLinesOf } from './scriptCuts';
import type { AudioFileInfo } from './syncEditModel';
import { syncedSegments } from './syncService';
import type { WaveAudio } from './waveform';

/** The project's sound as the open window has it; the audio tracks' files are those of `buffers`. */
export const soundOfJob = (job: BatchJob, buffers: Record<string, WaveAudio>): ProjectSound => {
  const dubbed = Boolean(job.syncBank && job.syncReport) && !isEditOnly(job);
  const lines = scriptLinesOf(job.segments ?? [], { ...(dubbed && { dubWords: dubWordsOf(job), synced: syncedSegments(job.segments, job.syncReport!) }), runs: job.videoRuns });
  const files = Object.fromEntries((job.syncAudioFiles ?? []).map(({ blob: _blob, ...info }) => [info.id, info as AudioFileInfo]));
  return projectSound(job, { lines, dubbed, files, buffers });
};

/** A comp an AI app gave, put on its words and beats; and in words, what it names that is not heard there. */
export const hearComp = (comp: Comp, start: number, length: number, sound: ProjectSound): { comp: Comp; missing: string[] } => {
  if (!followsSound(comp)) return { comp, missing: [] };
  const lost: string[] = [];
  const tuned = tuneComp(comp, start, length, sound, lost);
  const missing = lost.map((w) => `The word "${w}" is not said: dhvani_app_comp_sound lists what is.`);
  for (const l of tuned.layers) {
    if (!l.cue) continue;
    const w = wordOf(sound.words, l.cue, start);
    if (w && (w.start < start - 0.05 || w.start > start + length)) missing.push(`"${l.cue.text}" is said at ${w.start.toFixed(2)} s, outside this comp (${start.toFixed(2)}-${(start + length).toFixed(2)} s).`);
    if (!sound.words.length) missing.push(`Layer "${l.name ?? l.id}" waits for the word "${l.cue.text}", and this project has no words yet.`);
  }
  const listens = (what: 'music' | 'voice') => tuned.layers.some((l) => l.moves && (l.moves.to === 'voice') === (what === 'voice'));
  if (listens('music') && !tuned.soundtrack && !tuned.heard?.music) missing.push('No music is heard under this comp, so what follows the beat or the music stands still: dhvani_app_add_music puts some in.');
  if (listens('voice') && !tuned.heard?.voice) missing.push('No voice is heard under this comp, so what follows it stands still.');
  return { comp: tuned, missing: [...new Set(missing)] };
};

const r2 = (v: number) => Math.round(v * 100) / 100;
/** The words, beats and loudness between two seconds, for dhvani_app_comp_sound. */
export const soundReport = (sound: ProjectSound, from: number, to: number) => {
  const words = sound.words.filter((w) => w.end > from && w.start < to);
  const music = measure(sound, 'music', from, to);
  const voice = measure(sound, 'voice', from, to);
  // A figure for each half second: enough to see where it swells and where it rests.
  const loud = (levels: number[]) => Array.from({ length: Math.ceil(levels.length / 15) }, (_, n) => Math.max(...levels.slice(n * 15, n * 15 + 15)));
  const beats = (music?.beats ?? []).map((b) => r2(from + b));
  const gaps = beats.slice(1).map((b, n) => b - beats[n]).sort((a, b) => a - b);
  return {
    from: r2(from),
    to: r2(to),
    words: words.slice(0, 400).map((w) => ({ text: w.text, start: r2(w.start), end: r2(w.end), line: w.line, word: w.word })),
    ...(words.length > 400 ? { more: `${words.length - 400} more words: ask for a shorter stretch.` } : {}),
    music: music ? { beats: beats.slice(0, 400), ...(gaps.length > 3 ? { beatsPerMinute: Math.round(60 / gaps[Math.floor(gaps.length / 2)]) } : {}), loudnessEachHalfSecond: loud(music.levels) } : null,
    voice: voice ? { loudnessEachHalfSecond: loud(voice.levels) } : null,
  };
};

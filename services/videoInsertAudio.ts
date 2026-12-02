import type { BatchJob } from '../types';
import { AUDIO_CLIP_PREFIX, type AudioFileRecord, type AudioTrack, type SyncEdits } from './syncEditModel.ts';
import { videoInsertEnd, type VideoInsert } from './videoEdit.ts';

export interface VideoInsertAudio {
  record: AudioFileRecord;
  buffer: AudioBuffer;
}

export type ChangeVideoInserts = (clips: VideoInsert[], limit: number, audio?: VideoInsertAudio[]) => void;

const clipKey = (id: string) => `${AUDIO_CLIP_PREFIX}video:${id}`;
const clipDuration = (clip: VideoInsert, audioDuration: number, limit: number) =>
  Math.max(0, Math.min(audioDuration, videoInsertEnd(clip, limit) - clip.start));

/** One project change for the V2 clips and the audio they brought in. */
export const updateVideoInserts = (
  job: Pick<BatchJob, 'videoInserts' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles'>,
  clips: VideoInsert[],
  limit: number,
  recordings: AudioFileRecord[]
): Partial<BatchJob> => {
  const previous = job.videoInserts ?? [];
  const byId = new Map(clips.map((clip) => [clip.id, clip]));
  const edits: SyncEdits = { ...job.syncEdits };
  let tracks = job.syncAudioTracks ?? [];
  const files = [...(job.syncAudioFiles ?? []), ...recordings];
  const durations = new Map(files.map((file) => [file.id, file.duration]));
  let audioChanged = false;

  for (const clip of previous) {
    const key = clipKey(clip.id);
    const edit = edits[key];
    const moved = byId.get(clip.id);
    if (!moved) {
      delete edits[key];
      const used = new Set(Object.values(edits).map((other) => other.audio?.track));
      const remaining = tracks.filter((track) => track.videoInsertId !== clip.id || used.has(track.id));
      audioChanged ||= Boolean(edit) || remaining.length !== tracks.length;
      tracks = remaining;
    } else if (edit?.audio && moved.start !== clip.start) {
      const delta = moved.start - clip.start;
      const duration = durations.get(edit.audio.file) ?? 0;
      edits[key] = {
        ...edit,
        parts: edit.parts.map((part) => {
          const whole = edit.parts.length === 1 && part.start === clip.start && part.from === 0 && part.rate === 1 &&
            Math.abs(part.to - clipDuration(clip, duration, limit)) < 0.001;
          return { ...part, start: part.start + delta, to: whole ? clipDuration(moved, duration, limit) : part.to };
        }),
      };
      audioChanged = true;
    }
  }

  for (const file of recordings) {
    const clip = byId.get(file.id);
    if (!clip) continue;
    const to = clipDuration(clip, file.duration, limit);
    if (to <= 0) continue;
    const id = `video:${clip.id}`;
    const name = clip.file.name.replace(/\.[^.]+$/, '').trim() || clip.file.name;
    const track: AudioTrack = { id, name: `${name} audio`, color: '#a78bfa', gainDb: 0, place: 'top', videoInsertId: clip.id };
    const key = clipKey(clip.id);
    tracks = [...tracks, track];
    edits[key] = {
      audio: { file: file.id, track: id },
      parts: [{ id: `${key}#0`, start: clip.start, from: 0, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }],
      locked: true,
    };
    audioChanged = true;
  }

  return {
    videoInserts: clips.length > 0 ? clips : null,
    ...(audioChanged && { syncEdits: Object.keys(edits).length > 0 ? edits : null, syncAudioTracks: tracks.length > 0 ? tracks : null }),
    ...(recordings.length > 0 && { syncAudioFiles: files }),
  };
};

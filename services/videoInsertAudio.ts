import type { BatchJob } from '../types';
import { AUDIO_CLIP_PREFIX, trackLane, type AudioFileRecord, type AudioTrack, type SyncEdits, type SyncLineEdit } from './syncEditModel.ts';
import { insertFrom, insertSpeed, insertTrack, videoInsertEnd, type VideoInsert } from './videoEdit.ts';

export interface VideoInsertAudio {
  record: AudioFileRecord;
  buffer: AudioBuffer;
}

export interface VideoInsertChange {
  /** Off: the clips' own sound stays where it is (Resolve's Linked selection off). On by default. */
  linked?: boolean;
  /** Clips cut from another, by new id: the half gets its sound from the clip it was cut from. */
  splitFrom?: Record<string, string>;
  /** Clips cut and pasted back, by new id: the sound the cut one had and its track, as the cut one is no longer there to copy it from. */
  sounds?: Record<string, { edit: SyncLineEdit; track: AudioTrack }>;
  /** V1 opened for a clip put into it, or closed where one was (services/v1Clips.ts changeOnV1). */
  v1?: import('./v1Clips').V1Change;
}

export type ChangeVideoInserts = (clips: VideoInsert[], limit: number, audio?: VideoInsertAudio[], change?: VideoInsertChange) => void;

/** The one track the sounds of V1's clips are on, however many there are: they follow each other. */
export const V1_SOUND = 'V1 clips';
export const videoInsertClipKey = (id: string) => `${AUDIO_CLIP_PREFIX}video:${id}`;
const close = (a: number, b: number) => Math.abs(a - b) < 0.001;

/** Where a clip's sound plays from and to in its file's audio (which starts at the file's start). */
const soundSpan = (clip: VideoInsert, audioDuration: number, limit: number) => {
  const from = Math.min(insertFrom(clip), audioDuration);
  // A freeze frame has no sound, nor a speed-ramped one (its speed changes as it plays); a faster clip plays more of it in the same time.
  if (clip.freeze || (clip.ramp && clip.ramp.length >= 2)) return { from, to: from, rate: 1 };
  const rate = insertSpeed(clip);
  return { from, to: Math.max(from, Math.min(audioDuration, from + (videoInsertEnd(clip, limit) - clip.start) * rate)), rate };
};

/** The sound's one part as the clip plays it: still untouched in Edit timing, so it follows trims too. */
const isWhole = (edit: SyncLineEdit, clip: VideoInsert, audioDuration: number, limit: number) => {
  if (edit.parts.length !== 1) return false;
  const [part] = edit.parts;
  const span = soundSpan(clip, audioDuration, limit);
  return close(part.start, clip.start) && close(part.from, span.from) && close(part.to, span.to) && close(part.rate, span.rate);
};

const wholeParts = (key: string, clip: VideoInsert, audioDuration: number, limit: number, like?: SyncLineEdit['parts'][number]) => {
  const span = soundSpan(clip, audioDuration, limit);
  if (span.to <= span.from) return [];
  return [{ fadeIn: 0, fadeOut: 0, muted: false, gainDb: 0, ...like, id: `${key}#0`, start: clip.start, from: span.from, to: span.to, rate: span.rate }];
};

/** One project change for the video clips and the sound they brought in. */
export const updateVideoInserts = (
  job: Pick<BatchJob, 'videoInserts' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes'>,
  clips: VideoInsert[],
  limit: number,
  recordings: AudioFileRecord[],
  { linked = true, splitFrom = {}, sounds = {} }: VideoInsertChange = {}
): Partial<BatchJob> => {
  const previous = job.videoInserts ?? [];
  const before = new Map(previous.map((clip) => [clip.id, clip]));
  const byId = new Map(clips.map((clip) => [clip.id, clip]));
  const edits: SyncEdits = { ...job.syncEdits };
  let tracks = job.syncAudioTracks ?? [];
  const files = [...(job.syncAudioFiles ?? []), ...recordings];
  const durations = new Map(files.map((file) => [file.id, file.duration]));
  let audioChanged = false;
  // Sound on a locked track stays as it is, as with Linked off.
  const locked = new Set(job.syncLockedLanes ?? []);
  const held = (edit?: SyncLineEdit) => Boolean(edit?.audio && locked.has(trackLane(edit.audio.track)));

  for (const clip of previous) {
    const key = videoInsertClipKey(clip.id);
    const edit = edits[key];
    const moved = byId.get(clip.id);
    if (!moved) {
      // A detached clip's sound, or one on a locked track, stays on its track when the picture goes.
      if (clip.detached || held(edit)) continue;
      delete edits[key];
      const used = new Set(Object.values(edits).map((other) => other.audio?.track));
      // Its own track goes with it, and one it shared once nothing is left there.
      const remaining = tracks.filter((track) => !track.videoInsertId || (track.videoInsertId !== clip.id && track.id !== edit?.audio?.track) || used.has(track.id));
      audioChanged ||= Boolean(edit) || remaining.length !== tracks.length;
      tracks = remaining;
      continue;
    }
    if (!edit?.audio || !linked || held(edit) || moved.detached || moved === clip) continue;
    // Turned off or on: its sound goes quiet with it, and only what that muted is heard again.
    if (Boolean(moved.off) !== Boolean(clip.off)) {
      edits[key] = { ...edits[key], parts: edits[key].parts.map((part) => (moved.off ? (part.muted ? part : { ...part, muted: true, offWith: true }) : part.offWith ? { ...part, muted: false, offWith: undefined } : part)) };
      audioChanged = true;
    }
    const changed =
      moved.start !== clip.start || insertFrom(moved) !== insertFrom(clip) || videoInsertEnd(moved, limit) !== videoInsertEnd(clip, limit) || insertSpeed(moved) !== insertSpeed(clip) || Boolean(moved.freeze) !== Boolean(clip.freeze);
    if (!changed) continue;
    const duration = durations.get(edit.audio.file) ?? 0;
    if (isWhole(edit, clip, duration, limit)) {
      edits[key] = { ...edit, parts: wholeParts(key, moved, duration, limit, edit.parts[0]) };
    } else if (moved.start !== clip.start) {
      // Cut or moved in Edit timing: it goes along, as it is.
      const delta = moved.start - clip.start;
      edits[key] = { ...edit, parts: edit.parts.map((part) => ({ ...part, start: part.start + delta })) };
    } else continue;
    audioChanged = true;
  }

  // A half cut from a clip plays the same sound file from where it now starts.
  for (const [id, parentId] of Object.entries(splitFrom)) {
    const clip = byId.get(id);
    const parent = before.get(parentId);
    const edit = edits[videoInsertClipKey(parentId)];
    if (!clip || before.has(id) || !parent?.id || parent.detached || !edit?.audio || held(edit)) continue;
    const duration = durations.get(edit.audio.file) ?? 0;
    const key = videoInsertClipKey(id);
    const parts = wholeParts(key, clip, duration, limit, edit.parts[0]);
    if (parts.length === 0) continue;
    edits[key] = { ...edit, parts };
    audioChanged = true;
  }

  // A clip cut (Ctrl + X) and pasted: its sound comes back with it, on its own track, made again when that went too.
  for (const [id, sound] of Object.entries(sounds)) {
    const clip = byId.get(id);
    if (!clip || before.has(id) || !sound.edit.audio) continue;
    const key = videoInsertClipKey(id);
    const parts = wholeParts(key, clip, durations.get(sound.edit.audio.file) ?? 0, limit, sound.edit.parts[0]);
    if (parts.length === 0) continue;
    let track = tracks.find((t) => t.id === sound.track.id && !locked.has(trackLane(t.id)));
    if (!track) {
      track = { ...sound.track, id: `video:${id}`, videoInsertId: id };
      tracks = [...tracks, track];
    }
    edits[key] = { ...sound.edit, audio: { ...sound.edit.audio, track: track.id }, parts };
    audioChanged = true;
  }

  for (const file of recordings) {
    const clip = byId.get(file.id);
    if (!clip) continue;
    const key = videoInsertClipKey(clip.id);
    const parts = wholeParts(key, clip, file.duration, limit);
    if (parts.length === 0) continue;
    const id = `video:${clip.id}`;
    const name = clip.file.name.replace(/\.[^.]+$/, '').trim() || clip.file.name;
    const v1 = insertTrack(clip) === 1;
    const clear = (t: AudioTrack) =>
      Object.values(edits).every((e) => e.audio?.track !== t.id || e.parts.every((p) => p.start >= parts[0].start + (parts[0].to - parts[0].from) / parts[0].rate - 1e-3 || p.start + (p.to - p.from) / p.rate <= parts[0].start + 1e-3));
    const shared = v1 ? tracks.find((t) => t.videoInsertId && t.name === V1_SOUND && !locked.has(trackLane(t.id)) && clear(t)) : undefined;
    if (!shared) tracks = [...tracks, { id, name: v1 ? V1_SOUND : `${name} audio`, color: '#a78bfa', gainDb: 0, place: 'top', videoInsertId: clip.id }];
    edits[key] = { audio: { file: file.id, track: shared?.id ?? id }, parts, locked: true };
    audioChanged = true;
  }

  return {
    videoInserts: clips.length > 0 ? clips : null,
    ...(audioChanged && { syncEdits: Object.keys(edits).length > 0 ? edits : null, syncAudioTracks: tracks.length > 0 ? tracks : null }),
    ...(recordings.length > 0 && { syncAudioFiles: files }),
  };
};

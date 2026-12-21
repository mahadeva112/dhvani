import { insertTrack, videoInsertEnd, type VideoInsert, type MediaItem, type VideoTracks } from './videoEdit.ts';

export interface AngleCut {
  at: number;
  offset: number;
  angle: MediaItem;
}
// Time-aligned picture edits on a fresh track keep the project's original voice and music.
export function angleSequence(cuts: AngleCut[], limit: number, inserts: VideoInsert[], tracks?: VideoTracks | null) {
  const track = Math.max(1, ...inserts.map(insertTrack), ...(tracks?.locked ?? []), ...(tracks?.hidden ?? [])) + 1;
  if (track > 64) throw new Error('No free upper video track');
  const sorted = cuts.slice().sort((a, b) => a.at - b.at);
  const group = { id: crypto.randomUUID(), name: 'Multicam' };
  return sorted.map(({ at, offset, angle }, i): VideoInsert => {
    const end = sorted[i + 1]?.at ?? limit,
      from = at + offset;
    const length = Math.min(angle.duration - from, end - at);
    if (!Number.isFinite(length) || !Number.isFinite(from) || from < 0 || at < 0 || at >= limit || length < 0.1 || angle.kind !== 'video')
      throw new Error('Check the angle offset and leave at least 0.1 s per cut');
    return {
      id: crypto.randomUUID(),
      track,
      file: angle.file,
      duration: angle.duration,
      from,
      length,
      start: at,
      ...(sorted.length > 1 ? { compound: group } : {}),
    };
  });
}

export function nestedBounds(clips: VideoInsert[], limit: number) {
  const start = Math.min(...clips.map((c) => c.start)),
    end = Math.max(...clips.map((c) => videoInsertEnd(c, limit)));
  return { start, end, span: Math.max(0.1, end - start) };
}

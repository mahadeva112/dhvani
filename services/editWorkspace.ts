import { insertTrack, videoInsertEnd, type VideoInsert, type MediaItem, type VideoTracks } from './videoEdit.ts';

export interface AngleCut {
  at: number;
  offset: number;
  /** Null: V1 itself, with nothing over it. */
  angle: MediaItem | null;
}
// Time-aligned picture edits on a fresh track keep the project's original voice and music.
export function angleSequence(cuts: AngleCut[], limit: number, inserts: VideoInsert[], tracks?: VideoTracks | null) {
  const track = Math.max(1, ...inserts.map(insertTrack), ...(tracks?.locked ?? []), ...(tracks?.hidden ?? [])) + 1;
  if (track > 64) throw new Error('No free upper video track');
  const sorted = cuts.slice().sort((a, b) => a.at - b.at);
  const group = { id: crypto.randomUUID(), name: 'Multicam' };
  return sorted.flatMap(({ at, offset, angle }, i): VideoInsert[] => {
    if (!angle) return [];
    const end = sorted[i + 1]?.at ?? limit,
      from = at + offset;
    const length = Math.min(angle.duration - from, end - at);
    if (!Number.isFinite(length) || !Number.isFinite(from) || from < 0 || at < 0 || at >= limit || length < 0.1 || angle.kind !== 'video')
      throw new Error('Check the angle offset and leave at least 0.1 s per cut');
    return [{
      id: crypto.randomUUID(),
      track,
      file: angle.file,
      duration: angle.duration,
      from,
      length,
      start: at,
      ...(sorted.length > 1 ? { compound: group } : {}),
    }];
  });
}

export function nestedBounds(clips: VideoInsert[], limit: number) {
  const start = Math.min(...clips.map((c) => c.start)),
    end = Math.max(...clips.map((c) => videoInsertEnd(c, limit)));
  return { start, end, span: Math.max(0.1, end - start) };
}

import type { V1Runs } from './v1Runs.ts';
import { v1Pieces, insertFrom, insertSpeed, type VideoTrim } from './videoEdit.ts';
import { formatTimecodeAt } from './timecode.ts';
import { openGaps } from './v1Clips.ts';
/** Single-track CMX picture conform. Reel names link back to the original media. */
export function pictureEdl(title: string, original: string, trim: VideoTrim, inserts: VideoInsert[], track: number, rate: number, runs?: V1Runs | null) {
  const clean = (s: string) => s.replace(/[\r\n]/g, ' ');
  const lines = ['TITLE: ' + clean(title) + ' V' + track, 'FCM: NON-DROP FRAME', ''];
  const tc = (s: number) => formatTimecodeAt(Math.round(s * rate) / rate, rate);
  const files = new Map<string, string>();
  let cursor = 0,
    count = 0;
  function emit(file: string, from: number, at: number, duration: number) {
    if (duration <= 0 || tc(at) === tc(at + duration)) return;
    if (++count > 999) throw Error('CMX supports up to 999 events per list.');
    if (!files.has(file)) files.set(file, 'R' + String(files.size + 1).padStart(7, '0'));
    const frames = Math.round((at + duration) * rate) - Math.round(at * rate);
    lines.push(
      [String(count).padStart(3, '0'), files.get(file), 'V', 'C', tc(from), tc(from + frames / rate), tc(at), tc(at + duration)].join('  '),
      '* FROM CLIP NAME: ' + clean(file),
      '',
    );
  }
  const onTrack = (n: number, part: { start: number; end: number }) =>
    inserts
      .filter((c) => insertTrack(c) === n)
      .sort((a, b) => a.start - b.start)
      .flatMap((c) => {
        const start = Math.max(c.start, part.start),
          end = videoInsertEnd(c, part.end);
        if (end <= start) return [];
        if (c.still || c.freeze || c.ramp?.length || insertSpeed(c) !== 1)
          throw Error('EDL supports normal-speed video cuts only. Use DaVinci export for this track.');
        return [{ start, end, file: c.file.name, from: insertFrom(c) + start - c.start }];
      });
  const splits = [...new Set([...(trim.splits ?? []), ...(trim.removed ?? []).flatMap((p) => [p.start, p.end])])]
    .filter((t) => t > trim.start && t < trim.end)
    .sort((a, b) => a - b);
  for (const part of v1Pieces({ ...trim, splits })) {
    if (part.removed) continue;
    if (track === 1)
      // Each piece of V1 under this part, from its own place in the file; an empty stretch is a gap in the list.
      // A clip of another file on V1 stands there in its place.
      for (const e of [
        ...(runs ?? [{ at: 0, from: 0, to: Infinity }]).flatMap((run) => {
          const whole = { start: Math.max(part.start, run.at), end: Math.min(part.end, run.at + run.to - run.from) };
          return whole.end > whole.start ? openGaps([whole], inserts).map((s) => ({ ...s, file: original, from: run.from + s.start - run.at })) : [];
        }),
        ...onTrack(1, part),
      ].sort((a, b) => a.start - b.start))
        emit(e.file, e.from, cursor + e.start - part.start, e.end - e.start);
    else
      for (const e of onTrack(track, part)) emit(e.file, e.from, cursor + e.start - part.start, e.end - e.start);
    cursor += part.end - part.start;
  }
  if (!count) throw Error('No video cuts in this range.');
  return lines.join('\r\n');
}

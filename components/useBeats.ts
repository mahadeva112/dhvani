import { useEffect, useMemo, useState } from 'react';
import { beatsAt, beatsOfBuffer, type BeatMark, type MusicBeats } from '../services/musicBeats';
import type { AudioTrack, SyncEditPart } from '../services/syncEditModel';

/** A beat on the timeline, and the part of a clip that plays it. */
export type PlacedBeat = BeatMark & { part: string };
interface Clip {
  track: string;
  file: string;
  part: SyncEditPart;
}

/**
 * The beats of the tracks that have their marks on, where their clips play
 * them now. A file is read once, on the page, a little at a time.
 */
export const useBeats = (clips: Clip[], tracks: AudioTrack[], buffers: Record<string, AudioBuffer> | undefined) => {
  const [found, setFound] = useState<Record<string, MusicBeats | null>>({});
  const on = useMemo(() => new Set(tracks.filter((t) => t.beats).map((t) => t.id)), [tracks]);
  const files = [...new Set(clips.filter((c) => on.has(c.track)).map((c) => c.file))].filter((id) => buffers?.[id]);
  const wanted = files.join('|');
  useEffect(() => {
    let left = false;
    for (const id of files)
      if (!(id in found))
        void beatsOfBuffer(buffers![id])
          .catch(() => null)
          .then((r) => left || setFound((was) => ({ ...was, [id]: r })));
    return () => {
      left = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  const marks = useMemo<PlacedBeat[]>(
    () =>
      on.size === 0
        ? []
        : clips
            .filter((c) => on.has(c.track) && !c.part.muted && found[c.file])
            .flatMap((c) => beatsAt(found[c.file]!, c.part).map((m) => ({ ...m, part: c.part.id })))
            .sort((a, b) => a.t - b.t),
    [clips, on, found]
  );
  /** Reads the clips of a track now: how fast its first music goes, and how many clips it has. */
  const read = async (track: string): Promise<{ bpm: number | null; clips: number }> => {
    const own = clips.filter((c) => c.track === track && buffers?.[c.file]);
    for (const id of new Set(own.map((c) => c.file))) {
      const r = await beatsOfBuffer(buffers![id]).catch(() => null);
      if (r) return { bpm: r.bpm, clips: own.length };
    }
    return { bpm: null, clips: own.length };
  };
  return { marks, read };
};

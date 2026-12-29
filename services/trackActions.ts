/**
 * What a sound track's menu and its keys do to the tracks and their clips:
 * deleting, every empty one at once, a copy, and which are picked by a click.
 * The timeline (SyncEditTimeline) turns each into one step of the history.
 */
import { AUDIO_CLIP_PREFIX, isAudioClip, trackLane, type AudioTrack, type SyncEdits } from './syncEditModel.ts';

/** How many clips are on the tracks `ids`, as their heads count them (a cut clip is as many as its parts), muted ones too. */
export const clipCount = (edits: SyncEdits, ids: readonly string[]) =>
  Object.entries(edits).reduce((sum, [key, edit]) => (isAudioClip(key) && edit.audio && ids.includes(edit.audio.track) ? sum + edit.parts.length : sum), 0);

/** The tracks with nothing on them. A locked one is left out: nothing takes it away until it is unlocked. */
export const emptyTracks = (tracks: AudioTrack[], edits: SyncEdits, locked: ReadonlySet<string> = new Set()) =>
  tracks.filter((track) => !locked.has(trackLane(track.id)) && clipCount(edits, [track.id]) === 0);

/** The tracks `ids` gone, with their clips. */
export const withoutTracks = (tracks: AudioTrack[], edits: SyncEdits, ids: readonly string[]) => ({
  tracks: tracks.filter((track) => !ids.includes(track.id)),
  edits: Object.fromEntries(Object.entries(edits).filter(([key, edit]) => !(isAudioClip(key) && edit.audio && ids.includes(edit.audio.track)))) as SyncEdits,
});

/** `Music copy`, or `Music copy 2` when that is taken. */
export const copyName = (name: string, tracks: AudioTrack[]) => {
  const base = `${name.replace(/ copy( \d+)?$/, '')} copy`;
  const taken = new Set(tracks.map((track) => track.name));
  let n = 1;
  while (taken.has(n === 1 ? base : `${base} ${n}`)) n++;
  return n === 1 ? base : `${base} ${n}`;
};

/**
 * A copy of track `id` right under it, with its clips where they are. The
 * copy of a video clip's own sound is a plain track: it does not follow the
 * clip. Null when there is no such track.
 */
export const duplicateTrack = (tracks: AudioTrack[], edits: SyncEdits, id: string, fresh: { track: string; clip: () => string; part: (key: string) => string }) => {
  const at = tracks.findIndex((track) => track.id === id);
  if (at < 0) return null;
  const { videoInsertId: _clip, ...own } = tracks[at];
  const copy: AudioTrack = { ...own, id: fresh.track, name: copyName(own.name, tracks) };
  const next: SyncEdits = { ...edits };
  for (const [key, edit] of Object.entries(edits)) {
    if (!isAudioClip(key) || edit.audio?.track !== id) continue;
    const newKey = `${AUDIO_CLIP_PREFIX}${fresh.clip()}`;
    next[newKey] = { audio: { ...edit.audio, track: copy.id }, parts: edit.parts.map((part) => ({ ...part, id: fresh.part(newKey) })), locked: edit.locked };
  }
  return { tracks: [...tracks.slice(0, at + 1), copy, ...tracks.slice(at + 1)], edits: next, copy };
};

/**
 * The tracks picked after a click on `id`'s name, as in a file list: alone;
 * with Ctrl added or let go; with Shift everything from the one clicked
 * before (`anchor`). `order` is the tracks from top to bottom.
 */
export const pickTracks = (order: readonly string[], picked: readonly string[], anchor: string | null, id: string, how: 'one' | 'add' | 'range'): string[] => {
  const known = picked.filter((p) => order.includes(p));
  if (how === 'add') return known.includes(id) ? known.filter((p) => p !== id) : [...known, id];
  if (how === 'range' && anchor !== null && order.includes(anchor)) {
    const [from, to] = [order.indexOf(anchor), order.indexOf(id)].sort((a, b) => a - b);
    return order.slice(from, to + 1);
  }
  return [id];
};

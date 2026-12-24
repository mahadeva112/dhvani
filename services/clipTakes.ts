import { STILL_FILE_SECONDS, insertFrom, insertLength, insertSpeed, videoInsertEnd, type StillKind, type VideoInsert } from './videoEdit.ts';
import { keepKeysInPlace } from './clipFill.ts';

/*
 * Take selector (Resolve's): several files for one place on the timeline,
 * kept in the one clip. One plays; picking another changes only the picture
 * and its sound. The place, length, speed and effects are the clip's own, the
 * same for all of them.
 */

export interface ClipTake {
  file: File;
  duration: number;
  /** Where in the file it starts: each take's own. */
  from: number;
  still?: StillKind;
  reversed?: VideoInsert['reversed'];
}
export interface ClipTakes {
  list: ClipTake[];
  /** The one that plays. */
  at: number;
  /** How long the clip was before a take too short for it ended it early. */
  span?: number;
}
/** The most a clip keeps. */
export const MAX_TAKES = 12;

const ms = (v: number) => Math.round(v * 1000) / 1000;
const takeOf = (clip: VideoInsert): ClipTake => ({ file: clip.file, duration: clip.duration, from: insertFrom(clip), ...(clip.still && { still: clip.still }), ...(clip.reversed && { reversed: clip.reversed }) });

/** The clip's takes with the one that plays as it is now (slipped, or its file replaced); null when it has none. */
export const takesOf = (clip: VideoInsert): ClipTakes | null => {
  const t = clip.takes;
  if (!t || t.list.length === 0) return null;
  const at = Math.min(t.list.length - 1, Math.max(0, t.at));
  return { ...t, at, list: t.list.map((take, n) => (n === at ? takeOf(clip) : take)) };
};

/** The clip with `takes` added after the ones it has; it goes on playing the one it plays. */
export const addTakes = (clip: VideoInsert, takes: ClipTake[]): VideoInsert => {
  const now = takesOf(clip) ?? { list: [takeOf(clip)], at: 0 };
  return { ...clip, takes: { ...now, list: [...now.list, ...takes].slice(0, MAX_TAKES) } };
};

/** The clip playing take `n` in its place, under a new id: its sound goes by the id. */
export const playTake = (clip: VideoInsert, n: number, id: string, limit: number): VideoInsert | null => {
  const now = takesOf(clip);
  const take = now?.list[n];
  if (!now || !take) return null;
  const length = videoInsertEnd(clip, limit) - clip.start;
  // The clip was ended by a take too short for it: another may fill the whole place again.
  const cut = !clip.freeze && insertFrom(clip) + insertLength(clip) * insertSpeed(clip) > clip.duration - 0.05;
  const want = cut && now.span && now.span > length ? now.span : length;
  const { still: _s, freeze: _f, reversed: _r, ...kept } = clip;
  const speed = insertSpeed(clip);
  const from = take.still ? 0 : Math.max(0, Math.min(take.from, take.duration - want * speed));
  const got = take.still ? want : Math.min(want, (take.duration - from) / speed);
  const next: VideoInsert = {
    ...kept,
    id,
    file: take.file,
    duration: take.still ? STILL_FILE_SECONDS : take.duration,
    from: ms(from),
    length: ms(got),
    ...(take.still && { still: take.still, freeze: true }),
    ...(take.reversed && { reversed: take.reversed }),
    takes: { list: now.list, at: n, ...(got < want - 0.02 && { span: ms(want) }) },
  };
  return keepKeysInPlace(clip, next);
};

/** One take taken out; not the one that plays. With one left it is an ordinary clip again. */
export const dropTake = (clip: VideoInsert, n: number): VideoInsert => {
  const now = takesOf(clip);
  if (!now || n === now.at || !now.list[n]) return clip;
  const list = now.list.filter((_, i) => i !== n);
  if (list.length < 2) return keepTake(clip);
  return { ...clip, takes: { ...now, list, at: n < now.at ? now.at - 1 : now.at } };
};

/** Only the take that plays kept. */
export const keepTake = (clip: VideoInsert): VideoInsert => {
  const { takes: _t, ...only } = clip;
  return only;
};

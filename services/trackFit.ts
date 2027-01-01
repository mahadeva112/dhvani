/*
 * Video edit's timeline sized so that every track is in sight (Mock A,
 * 2026-12-30). The timeline takes the height its tracks ask for while the
 * picture keeps about half the window; with less room than that they all
 * shrink together, each toward the least it can be read at. A track sized by
 * hand keeps its size, and the others make the room.
 */

export interface FitTrack {
  key: string;
  /** Its height with room to spare, px. */
  own: number;
  /** The least it can still be read at. */
  least: number;
  /** Sized by hand: this, whatever the room. */
  kept?: number;
  /** With only some tracks in sight: how far it may grow into the room the others left. None: never past its own. */
  most?: number;
}

const total = (tracks: FitTrack[], of: 'own' | 'least') => tracks.reduce((sum, t) => sum + (t.kept ?? t[of]), 0);

/** The height the tracks get, of a window `body` tall where all that is not tracks takes `chrome` and the picture needs `stage`. */
export const roomForTracks = (tracks: FitTrack[], extra: number, { body, chrome, stage }: { body: number; chrome: number; stage: number }): number => {
  const own = total(tracks, 'own') + extra;
  if (!(body > 0)) return own;
  const half = body / 2 - chrome;
  const most = body - stage - chrome;
  // Under half the window only what they need at least, and never into the picture's own room.
  return Math.round(Math.max(80, Math.min(own, most, Math.max(half, total(tracks, 'least') + extra))));
};

/** Each track's height in `room` px (all of them, without what lies between them). Whole pixels that add up to it. */
export const fitTracks = (tracks: FitTrack[], room: number): Map<string, number> => {
  const free = tracks.filter((t) => t.kept === undefined);
  const left = room - tracks.reduce((sum, t) => sum + (t.kept ?? 0), 0);
  const own = total(free, 'own');
  const least = total(free, 'least');
  // 1: their own size; 0: the least.
  const share = own <= left ? 1 : own - least < 1 ? 0 : Math.max(0, (left - least) / (own - least));
  const out = new Map(tracks.map((t) => [t.key, t.kept ?? t.own]));
  if (share >= 1) {
    // Room to spare: each that may grow by the same share of its own size, until the room or its most ends it.
    let open = free.filter((t) => t.most !== undefined && t.most > t.own);
    let room = left - total(free.filter((t) => !open.includes(t)), 'own');
    while (open.length > 0) {
      const by = Math.max(1, room / total(open, 'own'));
      const full = open.filter((t) => t.own * by >= t.most!);
      for (const t of full.length > 0 ? full : open) {
        const px = full.length > 0 ? t.most! : Math.floor(t.own * by);
        out.set(t.key, px);
        room -= px;
      }
      if (full.length === 0) break;
      open = open.filter((t) => !full.includes(t));
    }
    return out;
  }
  let exact = 0;
  let given = 0;
  for (const t of free) {
    exact += t.least + (t.own - t.least) * share;
    const px = Math.round(exact + 1e-6) - given;
    given += px;
    out.set(t.key, px);
  }
  return out;
};

/**
 * Where the divider between the picture's tracks and the sound's goes, px from
 * the top of `room`: right after the picture's, room to spare shared by both
 * sides, and room too small shared by what each needs. `moved` is how far the
 * user has dragged it from there.
 */
export const dividerAt = (picture: number, sound: number, room: number, moved = 0, least = 40): number => {
  if (sound <= 0) return Math.max(0, room);
  if (picture <= 0) return 0;
  const spare = room - picture - sound;
  const at = spare >= 0 ? picture + spare / 2 : (room * picture) / (picture + sound);
  const edge = Math.min(least, room / 2);
  return Math.round(Math.min(room - edge, Math.max(edge, at + moved)));
};

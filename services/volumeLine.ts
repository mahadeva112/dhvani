/*
 * The volume line on an audio clip (pack 6): points of level over time, as
 * Resolve's and REAPER's volume envelope. Each point is at a time of the
 * clip's own file (the same clock as a part's `from` and `to`), so trimming,
 * moving or splitting the clip keeps every point on the same sound. Between
 * points the level goes straight in dB; before the first and after the last
 * it holds. It is on top of the clip's gain. With no points the clip plays as
 * it always did: nothing is added unless the user draws it.
 */

export interface VolumeKey {
  /** Seconds of the clip's file. */
  t: number;
  /** Level in dB at that point, on top of the clip's gain. */
  db: number;
}

export const MIN_VOLUME_DB = -60;
export const MAX_VOLUME_DB = 12;
/** Two points closer than this are one. */
const SAME = 0.005;

const clampDb = (db: number) => Math.min(MAX_VOLUME_DB, Math.max(MIN_VOLUME_DB, db));

/** Points made safe: finite, in time order, one per time, levels in range; undefined with none. */
export const cleanVolume = (raw: unknown): VolumeKey[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const keys = raw
    .filter((k): k is VolumeKey => Boolean(k) && Number.isFinite((k as VolumeKey).t) && Number.isFinite((k as VolumeKey).db))
    .map((k) => ({ t: Math.round(k.t * 1000) / 1000, db: Math.round(clampDb(k.db) * 10) / 10 }))
    .sort((a, b) => a.t - b.t)
    .filter((k, n, all) => n === 0 || k.t - all[n - 1].t >= SAME)
    .slice(0, 500);
  return keys.length > 0 ? keys : undefined;
};

/** The level (dB) at file time `t`: straight between points, held outside; 0 with none. */
export const volumeDbAt = (keys: VolumeKey[] | undefined, t: number): number => {
  if (!keys || keys.length === 0) return 0;
  if (t <= keys[0].t) return keys[0].db;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.db;
  for (let n = 1; n < keys.length; n++) {
    const b = keys[n];
    if (t < b.t) {
      const a = keys[n - 1];
      return a.db + ((b.db - a.db) * (t - a.t)) / (b.t - a.t);
    }
  }
  return last.db;
};

/** The same as a gain (1 = as it is). */
export const volumeGainAt = (keys: VolumeKey[] | undefined, t: number) => 10 ** (volumeDbAt(keys, t) / 20);

/** A point at `t` set to `db`: the one there changed, or a new one. */
export const withVolumePoint = (keys: VolumeKey[] | undefined, t: number, db: number): VolumeKey[] | undefined => {
  const list = (keys ?? []).filter((k) => Math.abs(k.t - t) >= SAME);
  return cleanVolume([...list, { t, db }]);
};

/** The point at `t` taken away; undefined when none are left. */
export const withoutVolumePoint = (keys: VolumeKey[] | undefined, t: number): VolumeKey[] | undefined =>
  cleanVolume((keys ?? []).filter((k) => Math.abs(k.t - t) >= SAME));

/** A point moved from `t` to `to` (and `db`), kept between its neighbours. */
export const moveVolumePoint = (keys: VolumeKey[] | undefined, t: number, to: number, db: number): VolumeKey[] | undefined => {
  const list = keys ?? [];
  const at = list.findIndex((k) => Math.abs(k.t - t) < SAME);
  if (at < 0) return keys;
  const lo = at > 0 ? list[at - 1].t + SAME * 2 : -Infinity;
  const hi = at < list.length - 1 ? list[at + 1].t - SAME * 2 : Infinity;
  return cleanVolume(list.map((k, n) => (n === at ? { t: Math.min(hi, Math.max(lo, to)), db } : k)));
};

/** Points drawn on one reading put on another of the same words: each stays at the same place in the same word or pause. */
export const volumeOnWords = (keys: VolumeKey[] | undefined, was: { start: number; end: number }[], now: { start: number; end: number }[]): VolumeKey[] | undefined => {
  if (!keys?.length || was.length === 0 || was.length !== now.length) return undefined;
  const a = was.flatMap((w) => [w.start, w.end]);
  const b = now.flatMap((w) => [w.start, w.end]);
  const at = (t: number) => {
    if (t <= a[0]) return Math.max(0, b[0] - (a[0] - t));
    for (let n = 1; n < a.length; n++) if (t <= a[n]) return a[n] - a[n - 1] < 1e-6 ? b[n] : b[n - 1] + ((t - a[n - 1]) / (a[n] - a[n - 1])) * (b[n] - b[n - 1]);
    return b[b.length - 1] + (t - a[a.length - 1]);
  };
  return cleanVolume(keys.map((k) => ({ t: at(k.t), db: k.db })));
};

/** What a line needs to know of a part to lie over it: where it plays, and which of its file. */
interface PlayedPart {
  start: number;
  from: number;
  to: number;
  rate: number;
  vol?: VolumeKey[];
}

/**
 * A part with its track's volume line over its own: the track's line is drawn
 * on the timeline's seconds, the part's on its file's, and what plays is the
 * two together. A part the line does not touch comes back as it is.
 */
export const underTrackLine = <T extends PlayedPart>(part: T, line: VolumeKey[] | undefined): T => {
  if (!line?.length) return part;
  const played = (t: number) => part.start + (t - part.from) / part.rate;
  const inFile = (t: number) => part.from + (t - part.start) * part.rate;
  const end = played(part.to);
  const inside = line.filter((k) => k.t > part.start && k.t < end);
  if (inside.length === 0 && volumeDbAt(line, part.start) === 0 && volumeDbAt(line, end) === 0) return part;
  const times = [part.from, ...inside.map((k) => inFile(k.t)), ...(part.vol ?? []).map((k) => k.t).filter((t) => t > part.from && t < part.to), part.to].sort((a, b) => a - b);
  const vol: VolumeKey[] = [];
  for (const t of times) if (vol.length === 0 || t - vol[vol.length - 1].t > 1e-4) vol.push({ t, db: volumeDbAt(part.vol, t) + volumeDbAt(line, played(t)) });
  return { ...part, vol };
};

/** A line drawn by moving a fader while it played, with only the points it needs: none is off by more than `by` dB. */
export const thinLine = (keys: VolumeKey[], by = 0.4): VolumeKey[] => {
  if (keys.length < 3) return keys;
  const keep = new Set([0, keys.length - 1]);
  const spans: [number, number][] = [[0, keys.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    let worst = by;
    let at = -1;
    for (let n = a + 1; n < b; n++) {
      const straight = keys[a].db + ((keys[b].db - keys[a].db) * (keys[n].t - keys[a].t)) / Math.max(1e-6, keys[b].t - keys[a].t);
      const off = Math.abs(keys[n].db - straight);
      if (off > worst) {
        worst = off;
        at = n;
      }
    }
    if (at < 0) continue;
    keep.add(at);
    spans.push([a, at], [at, b]);
  }
  return keys.filter((_, n) => keep.has(n));
};

/** A line with the stretch `keys` covers taken anew: the points there before go, and the line comes back to what it was at both ends. */
export const lineWritten = (was: VolumeKey[] | undefined, keys: VolumeKey[]): VolumeKey[] | undefined => {
  if (keys.length === 0) return was;
  const from = keys[0].t;
  const to = keys[keys.length - 1].t;
  const outside = (was ?? []).filter((k) => k.t < from - 0.05 || k.t > to + 0.05);
  const ends = [{ t: from - 0.03, db: volumeDbAt(was, from - 0.03) }, { t: to + 0.15, db: volumeDbAt(was, to + 0.15) }].filter((k) => k.t > 0 && !outside.some((o) => Math.abs(o.t - k.t) < 0.02));
  return cleanVolume([...outside, ...ends, ...thinLine(keys)]);
};

/** The points as seconds from `from` (what the server's render counts in a part's own samples). */
export const volumeFrom = (keys: VolumeKey[] | undefined, from: number): VolumeKey[] | undefined =>
  keys && keys.length > 0 ? keys.map((k) => ({ t: Math.round((k.t - from) * 10000) / 10000, db: k.db })) : undefined;

/**
 * Where a level sits on a clip `height` px tall, as Resolve draws it: +12 dB
 * at the top, 0 dB a fifth of the way down, −60 dB at the bottom (more room
 * for the levels used most).
 */
export const volumeY = (db: number, height: number) => {
  const d = clampDb(db);
  const share = d >= 0 ? ((MAX_VOLUME_DB - d) / MAX_VOLUME_DB) * 0.2 : 0.2 + 0.8 * Math.sqrt(-d / -MIN_VOLUME_DB);
  return share * height;
};
/** The level at `y` px down a clip `height` px tall: volumeY's inverse. */
export const volumeDbAtY = (y: number, height: number) => {
  const share = Math.min(1, Math.max(0, y / Math.max(1, height)));
  const db = share <= 0.2 ? MAX_VOLUME_DB - (share / 0.2) * MAX_VOLUME_DB : -(((share - 0.2) / 0.8) ** 2) * -MIN_VOLUME_DB;
  return Math.round(clampDb(db) * 10) / 10;
};

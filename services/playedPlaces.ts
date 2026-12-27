/*
 * Where the user was listening, to come back to (user, 2026-12-27: on a long
 * track the playhead ends up at the end or somewhere else by accident, and the
 * place is gone). A browser's Back for Audio edit's and Video edit's timeline:
 * the last 20 places, however old, kept for each project on this computer.
 *
 * Times are the timeline's own (the original's clock). Nothing here is part of
 * the project: no Undo step, and it isn't working on it.
 */

/** A place the playhead was moved away from. */
export interface PlayedPlace {
  id: number;
  t: number;
  /** Seconds listened there before it was left. */
  heard: number;
  /** It was playing when it was left: gone back to, it plays on. */
  playing: boolean;
  /** When it was left (ms since 1970). */
  on: number;
}
/** `passing`: only somewhere Alt + → can return to, never listed or kept. */
export interface PlayedStop extends PlayedPlace {
  passing: boolean;
}

export interface PlayedState {
  /** Where Back goes; null when there is nowhere. */
  last: PlayedPlace | null;
  /** Every place kept, the newest first. */
  places: PlayedPlace[];
  /** Back was pressed, so forward goes somewhere. */
  ahead: boolean;
  /** Counts the times a place was left for one far away. */
  jumps: number;
}

/** The player as it is at a call. */
export interface PlayerNow {
  /** Milliseconds, as Date.now(). */
  now: number;
  playing: boolean;
  /** The playback speed. */
  rate: number;
  /** Where the timeline starts (the lead-in is before 0) and ends. */
  start: number;
  end: number;
}

const MOST = 20;
/** A place passed through in less than this isn't one: two wrong keys in a row still lead back to where the user was. */
const STAY_MS = 2000;
/** A move shorter than this (s) is a step of a few frames, or playing on. */
const STEP = 0.5;
/** Moved no farther than this (s), the user is still there. */
const HERE = 2;
/** Going back a sentence or two to hear it again is still listening at the same place: moved this little (s), it is one place in the list. */
export const AROUND = 30;
/** Listened at for less than this (s), a place was only stopped at: just the latest of those is kept. */
export const HEARD = 2;
/** The very start and end are a key away (Home, End). */
const EDGE = 0.5;
/** While playing, where it is now is saved this often, for a Dhvani that closes without warning. */
const SAVE_MS = 10_000;

export interface PlacesStore {
  read: (projectId: string) => string | null;
  write: (projectId: string, value: string) => void;
  remove: (projectId: string) => void;
}

const KEY = 'dhvani.playedPlaces.v1:';
/** On this computer. A browser that keeps nothing still has them until it closes. */
export const localPlaces: PlacesStore = {
  read: (id) => {
    try {
      return localStorage.getItem(KEY + id);
    } catch {
      return null;
    }
  },
  write: (id, value) => {
    try {
      localStorage.setItem(KEY + id, value);
    } catch {
      // Full, or not allowed: they last while the page is open.
    }
  },
  remove: (id) => {
    try {
      localStorage.removeItem(KEY + id);
    } catch {
      // Nothing was kept.
    }
  },
};

/*
 * The app's own seeks: a loop back to its start, a cut-out piece jumped over,
 * a transition's preview, playing backwards. The user moved nothing, so they
 * leave no place behind.
 */
let quiet = 0;
export const quietly = (run: () => void) => {
  quiet++;
  try {
    run();
  } finally {
    quiet--;
  }
};
export const isQuiet = () => quiet > 0;

/** `place` put last in `list`: one of its near ones is it, and of the places only stopped at just the latest stays. */
const withPlace = (list: PlayedPlace[], place: PlayedPlace): PlayedPlace[] => {
  const near = list.filter((p) => Math.abs(p.t - place.t) <= AROUND);
  const heard = Math.max(place.heard, ...near.map((p) => p.heard));
  return [...list.filter((p) => !near.includes(p) && (p.heard >= HEARD || heard >= HEARD)), { ...place, heard }].slice(-MOST);
};

const isPlace = (p: unknown): p is PlayedPlace => {
  const v = p as PlayedPlace | null;
  return Boolean(v) && Number.isFinite(v!.t) && Number.isFinite(v!.heard) && Number.isFinite(v!.on);
};

export type PlayedPlaces = ReturnType<typeof createPlayedPlaces>;

export const createPlayedPlaces = (store: PlacesStore) => {
  let project: string | null = null;
  /** Oldest first. */
  let back: PlayedPlace[] = [];
  let ahead: PlayedStop[] = [];
  let jumps = 0;
  let ids = 0;

  /** Where the playhead was last seen, and when. */
  let at = 0;
  let seenAt = 0;
  /** `at` less this is how long this place was listened at. */
  let began = 0;
  /** When the user last moved the playhead. */
  let movedAt = 0;
  /** Where a move began that hasn't gone far yet (a drag along the ruler). */
  let left: PlayedStop | null = null;
  let wasPlaying = false;
  let savedAt = 0;

  let state: PlayedState = { last: null, places: [], ahead: false, jumps: 0 };
  const listeners = new Set<() => void>();
  const kept = () => [...back, ...ahead.filter((p) => !p.passing).reverse()];
  const tell = () => {
    state = { last: back[back.length - 1] ?? null, places: kept().sort((a, b) => b.on - a.on || b.id - a.id), ahead: ahead.length > 0, jumps };
    listeners.forEach((fn) => fn());
  };

  /** Where it is by now: the clock is only read a few times a second. */
  const due = (p: PlayerNow) => at + (p.playing && wasPlaying ? Math.min(1, Math.max(0, (p.now - seenAt) / 1000)) * p.rate : 0);
  const here = (p: PlayerNow, t = due(p)): PlayedStop => ({
    id: ++ids,
    t,
    heard: Math.max(0, t - began),
    playing: p.playing,
    on: p.now,
    passing: p.now - movedAt < STAY_MS || t <= p.start + EDGE || t >= p.end - EDGE,
  });
  const plain = ({ passing: _, ...place }: PlayedStop): PlayedPlace => place;

  const save = (p?: PlayerNow) => {
    if (!project) return;
    const now = p && here(p);
    const list = (now && !now.passing ? withPlace(kept(), plain(now)) : kept()).sort((a, b) => a.on - b.on);
    if (p) savedAt = p.now;
    if (list.length === 0) store.remove(project);
    else store.write(project, JSON.stringify(list.map(({ t, heard, playing, on }) => ({ t: Math.round(t * 1000) / 1000, heard: Math.round(heard), playing, on }))));
  };

  const goneFrom = (stop: PlayedStop) => {
    // What was gone back from stays in the list: a new move loses nothing.
    if (!stop.passing) back = withPlace(kept(), plain(stop));
    else back = kept().slice(-MOST);
    ahead = [];
  };

  /** The user moved the playhead to `t`. */
  const moved = (t: number, p: PlayerNow) => {
    const from = due(p);
    const by = t - from;
    if (Math.abs(by) >= STEP) {
      if (p.now - movedAt >= STAY_MS) left = here(p, from);
      movedAt = p.now;
      if (left && Math.abs(t - left.t) > HERE) {
        if (!left.passing) {
          goneFrom(left);
          jumps++;
        }
        left = null;
      }
      began = Math.abs(by) > AROUND ? t : began + by;
      at = t;
      save();
      tell();
    }
    at = t;
    seenAt = p.now;
  };

  /** After going to `stop`, which put the playhead at `t`. */
  const landed = (stop: PlayedPlace, t: number, p: PlayerNow) => {
    at = t;
    seenAt = p.now;
    began = t - stop.heard;
    // It is a place already: left again at once, it is still one.
    movedAt = 0;
    left = null;
    wasPlaying = false;
    // Taken off the list to go there: it is kept as where the playhead is now.
    save(p);
    tell();
  };

  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    get: () => state,

    /** Another project (null: none): what is kept of the one left, and what was of this one. */
    open: (projectId: string | null, p: PlayerNow) => {
      if (projectId === project) return;
      save(p);
      project = projectId;
      ahead = [];
      left = null;
      began = at = p.start;
      movedAt = p.now;
      wasPlaying = false;
      let saved: unknown = null;
      try {
        saved = JSON.parse((projectId && store.read(projectId)) || 'null');
      } catch {
        // Not readable: this project starts with none.
      }
      back = (Array.isArray(saved) ? saved.filter(isPlace) : []).slice(-MOST).map((s) => ({ id: ++ids, t: s.t, heard: Math.max(0, s.heard), playing: Boolean(s.playing), on: s.on }));
      tell();
    },
    /** A project deleted: nothing of it is kept. */
    forget: (projectId: string) => {
      store.remove(projectId);
      if (projectId !== project) return;
      project = null;
      back = [];
      ahead = [];
      tell();
    },
    save,

    /** The timeline opened, with the playhead at `t`. */
    arrive: (t: number, p: PlayerNow) => {
      if (Math.abs(t - at) > AROUND) {
        began = t;
        movedAt = p.now;
      } else began += t - at;
      at = t;
      seenAt = p.now;
      left = null;
      wasPlaying = p.playing;
    },
    /** The playhead as the player's clock has it, a few times a second. One found far from where it was due was moved all the same. */
    seen: (t: number, p: PlayerNow) => {
      const farthest = at + (p.playing ? Math.max(0, (p.now - seenAt) / 1000) * p.rate : 0) + AROUND;
      if (t < at - AROUND || t > farthest) moved(t, p);
      at = t;
      seenAt = p.now;
      if ((wasPlaying && !p.playing) || (p.playing && p.now - savedAt > SAVE_MS)) save(p);
      wasPlaying = p.playing;
    },
    moved,
    /** Moved by the app itself (quietly): the same place goes on there. */
    shifted: (t: number, p: PlayerNow) => {
      began += t - due(p);
      at = t;
      seenAt = p.now;
    },

    /** Where Back goes, taken off the list; the player goes there, then `landed`. */
    back: (p: PlayerNow): PlayedStop | null => {
      const stop = here(p);
      // Already there, come back to by hand.
      while (back.length > 0 && Math.abs(back[back.length - 1].t - stop.t) <= HERE) stop.heard = Math.max(stop.heard, back.pop()!.heard);
      const to = back.pop();
      if (!to) {
        tell();
        return null;
      }
      ahead.push(stop);
      return { ...to, passing: false };
    },
    forward: (p: PlayerNow): PlayedStop | null => {
      const to = ahead.pop();
      if (!to) return null;
      const stop = here(p);
      if (!stop.passing) back = withPlace(back, plain(stop));
      return to;
    },
    /** One of the list; the others stay in it. */
    pick: (id: number, p: PlayerNow): PlayedStop | null => {
      const to = kept().find((place) => place.id === id);
      if (!to) return null;
      goneFrom(here(p));
      back = back.filter((place) => place.id !== id);
      return { ...to, passing: false };
    },
    landed,
  };
};

/** 12:29, or 1:24:10 from an hour on. */
export const placeClock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds + 1e-6));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

/** Today, Yesterday, or the date. */
export const placeDay = (on: number, now = new Date()) => {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((day(now) - day(new Date(on))) / 86_400_000);
  return ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : new Date(on).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

/** The dub's lines as going back needs them, in the order they start. */
export interface SaidLine {
  key: string;
  start: number;
}
/** The line said at `t`, or the last one before it. */
export const lineSaidAt = <T extends SaidLine>(lines: T[], t: number): T | null => {
  let found: T | null = null;
  for (const line of lines) {
    if (line.start > t + 0.05) break;
    found = line;
  }
  return found;
};
/**
 * Where a place is gone back to: one that was playing starts its sentence
 * over, so nothing is heard from the middle; one stopped at is that very spot,
 * for the cut or the move being made there. A long line starts over from the
 * part of it that was heard, and with no line near, from two seconds before.
 */
export const landingOf = (place: Pick<PlayedPlace, 't' | 'playing'>, lines: SaidLine[], from: number) => {
  if (!place.playing) return place.t;
  const part = lineSaidAt(lines, place.t);
  const first = part && lines.find((line) => line.key === part.key);
  const near = [first, part].find((line) => line && place.t - line.start <= 15);
  return Math.max(from, near ? Math.min(place.t, near.start - 0.15) : place.t - 2);
};

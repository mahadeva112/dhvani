import { OUTLINE_RATE } from './soundSync.ts';

/*
 * Multicam that follows who speaks (Studio step 5, 2026-12-30), as Resolve's
 * Multicam SmartSwitch: the script knows who says what and when, so all that
 * is left is whose camera is whose, and cutting as an editor would: not on
 * every "yes", never a shot too short to see, a moment before the words, and
 * now and then away from a long speech. What comes out are the cuts the user
 * could have made by hand, to look at and change.
 */

export interface Turn {
  who: string;
  start: number;
  end: number;
}

/** Each stretch one person holds the floor: their lines that follow one another as one. */
export const turnsOf = (lines: { who: string; start: number; end: number }[]): Turn[] => {
  const turns: Turn[] = [];
  for (const { who, start, end } of [...lines].filter((l) => l.end > l.start).sort((a, b) => a.start - b.start)) {
    const last = turns[turns.length - 1];
    if (last && last.who === who && start - last.end < 4) last.end = Math.max(last.end, end);
    else turns.push({ who, start, end });
  }
  return turns;
};

export interface SwitchRules {
  /** The shortest a shot may be, seconds. */
  shortest: number;
  /** In a speech longer than this, away for a moment to another camera; 0 never. */
  away: number;
  /** The camera that sees everybody, for when two talk at once and to go away to; null when there is none. */
  wide: string | null;
}
export const SWITCH_START: SwitchRules = { shortest: 2, away: 20, wide: null };

/** How long before the words a cut comes. */
const LEAD = 0.2;
/** A reply shorter than this is a nod: the camera stays. */
const NOD = 1.1;
/** How long it stays away in a long speech. */
const AWAY_SECONDS = 3;

export interface Switch {
  at: number;
  camera: string;
}

/**
 * The cuts for `turns`: `cameraOf` says whose camera is whose (a person with
 * none is left to the camera before). `breaks`: where lines start, for the
 * cuts away to fall on.
 */
export const planSwitches = (
  turns: Turn[],
  cameraOf: Record<string, string | null | undefined>,
  rules: SwitchRules,
  { start, end, breaks = [] }: { start: number; end: number; breaks?: number[] }
): Switch[] => {
  const shots: Switch[] = [];
  const put = (at: number, camera: string) => {
    const t = Math.max(start, Math.round(at * 1000) / 1000);
    if (t >= end - 0.1) return;
    const last = shots[shots.length - 1];
    if (last && last.camera === camera) return;
    if (last && t <= last.at + 0.05) shots.pop();
    if (shots[shots.length - 1]?.camera !== camera) shots.push({ at: t, camera });
  };
  turns.forEach((turn, n) => {
    const camera = cameraOf[turn.who];
    const before = turns[n - 1];
    const over = before && before.who !== turn.who ? before.end - turn.start : 0;
    // Two at once for a while: everybody in sight, then whoever goes on.
    if (over > 1 && rules.wide) {
      put(turn.start - LEAD, rules.wide);
      if (camera && turn.end > before.end + rules.shortest) put(before.end, camera);
      return;
    }
    if (!camera) return;
    if (turn.end - turn.start < NOD && shots.length > 0) return;
    // Not into the last words of the one before.
    put(Math.max(turn.start - LEAD, before && over <= 0 ? before.end - 0.05 : turn.start - LEAD), camera);
  });
  if (shots.length === 0) return [];
  shots[0].at = start;
  // Too short to see: the shot before it stays on.
  for (let changed = true; changed; ) {
    changed = false;
    for (let n = 1; n < shots.length; n++) {
      if ((shots[n + 1]?.at ?? end) - shots[n].at >= rules.shortest) continue;
      shots.splice(n, 1);
      if (shots[n] && shots[n].camera === shots[n - 1].camera) shots.splice(n, 1);
      changed = true;
      break;
    }
  }
  if (rules.away <= 0) return shots;
  const others = [...new Set([...(rules.wide ? [rules.wide] : []), ...Object.values(cameraOf).filter((c): c is string => Boolean(c))])];
  const out: Switch[] = [];
  let turnAway = 0;
  shots.forEach((shot, n) => {
    out.push(shot);
    const until = shots[n + 1]?.at ?? end;
    const choice = others.filter((c) => c !== shot.camera);
    if (choice.length === 0) return;
    let from = shot.at;
    while (until - from > rules.away * 1.5) {
      // Where a line starts, near the time for it; else at the time itself.
      const want = from + rules.away;
      const near = breaks.filter((b) => Math.abs(b - want) < rules.away * 0.3 && b < until - AWAY_SECONDS - rules.shortest).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
      const at = near ?? want;
      const back = breaks.find((b) => b > at + AWAY_SECONDS * 0.7 && b < at + AWAY_SECONDS * 1.6) ?? at + AWAY_SECONDS;
      if (back > until - rules.shortest) break;
      // The one that sees everybody first, then each other in turn.
      out.push({ at: Math.round(at * 1000) / 1000, camera: rules.wide && rules.wide !== shot.camera ? rules.wide : choice[turnAway++ % choice.length] });
      out.push({ at: Math.round(back * 1000) / 1000, camera: shot.camera });
      from = back;
    }
  });
  return out;
};

/** Where only this person speaks, their edges left out. */
export const aloneOf = (turns: Turn[], who: string): { start: number; end: number }[] =>
  turns
    .filter((t) => t.who === who)
    .flatMap((t) => {
      const others = turns.filter((o) => o.who !== who && o.end > t.start - 0.2 && o.start < t.end + 0.2);
      const start = Math.max(t.start + 0.15, ...others.filter((o) => o.start <= t.start).map((o) => o.end + 0.2));
      const end = Math.min(t.end - 0.15, ...others.filter((o) => o.start > t.start).map((o) => o.start - 0.2));
      return end - start > 0.5 ? [{ start, end }] : [];
    });

export interface Guess {
  /** Who → camera. */
  cameraOf: Record<string, string>;
  /** Whether it can be trusted: the cameras told the people apart. */
  sure: boolean;
}

/** `scores[camera][who]`: higher the more a camera is that person's. Each person's best, two on one camera only when it is clear. */
export const pickCameras = (people: string[], cameras: string[], scores: Record<string, Record<string, number>>, least: number): Guess => {
  const cameraOf: Record<string, string> = {};
  let sure = people.length > 0 && cameras.length > 1;
  // How much more a camera is this one's than the others'.
  const own = (camera: string, who: string) => {
    const mine = scores[camera]?.[who];
    if (mine === undefined) return -Infinity;
    const rest = people.filter((p) => p !== who).map((p) => scores[camera]?.[p]).filter((v): v is number => v !== undefined);
    return rest.length ? mine - Math.max(...rest) : mine;
  };
  const pairs = people.flatMap((who) => cameras.map((camera) => ({ who, camera, by: own(camera, who) }))).sort((a, b) => b.by - a.by);
  const taken = new Set<string>();
  for (const { who, camera, by } of pairs) {
    if (cameraOf[who] || taken.has(camera) || !(by > -Infinity)) continue;
    cameraOf[who] = camera;
    taken.add(camera);
    if (by < least) sure = false;
  }
  if (Object.keys(cameraOf).length < Math.min(people.length, cameras.length)) sure = false;
  return { cameraOf, sure };
};

/**
 * Whose camera is whose by the microphones: a camera stands nearest its own
 * person, so they are louder on it than the others are, against what every
 * camera hears at that moment. `heard`: each camera's loudness, dB steps 200
 * times a second (services/videoAnalyse soundOutline), and its offset.
 */
export const camerasBySound = (turns: Turn[], heard: { camera: string; outline: ArrayLike<number>; offset: number }[]): Guess => {
  const people = [...new Set(turns.map((t) => t.who))];
  const scores: Record<string, Record<string, number>> = Object.fromEntries(heard.map((h) => [h.camera, {}]));
  for (const who of people) {
    const sums = heard.map(() => 0);
    let count = 0;
    for (const { start, end } of aloneOf(turns, who)) {
      for (let t = start; t < end; t += 0.05) {
        const levels = heard.map((h) => h.outline[Math.round((t + h.offset) * OUTLINE_RATE)] ?? NaN);
        if (levels.some((v) => !Number.isFinite(v))) continue;
        const mean = levels.reduce((s, v) => s + v, 0) / levels.length;
        levels.forEach((v, n) => (sums[n] += v - mean));
        count++;
      }
    }
    if (count > 10) heard.forEach((h, n) => (scores[h.camera][who] = sums[n] / count));
  }
  return pickCameras(people, heard.map((h) => h.camera), scores, 1.5);
};

/** Moments to look at a person's mouth: `count` of them, in the middle of what they say alone, spread over the whole. */
export const looksAt = (turns: Turn[], who: string, count: number): number[] => {
  const spans = aloneOf(turns, who).filter((s) => s.end - s.start > 1.2);
  if (spans.length === 0) return [];
  return Array.from({ length: Math.min(count, spans.length) }, (_, n) => spans[Math.floor(((n + 0.5) * spans.length) / Math.min(count, spans.length))]).map((s) => Math.round(((s.start + s.end) / 2 - 0.5) * 100) / 100);
};

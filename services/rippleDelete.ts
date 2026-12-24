/*
 * Ripple delete on the sound's tracks (Shift + Del), as DaVinci Resolve's:
 * the picked parts go, and what comes after them on the same track moves up
 * by the time they leave empty. The dub's lanes go together, so two speakers
 * keep their places against each other; each added track is on its own.
 *
 * Time another part of the same scope still plays in is not empty, so it is
 * not closed: nothing that was apart ends up over each other.
 */

export interface RipplePart {
  id: string;
  start: number;
  end: number;
  /** What it moves with: 'dub', or its track's lane. */
  scope: string;
  /** Not heard: it moves along, but holds no time open. */
  muted?: boolean;
}

const EPS = 1e-6;

/** Seconds each part left on the timeline moves earlier once `gone` are taken off, by part id; parts that stay put are left out. */
export const rippleShifts = (parts: readonly RipplePart[], gone: ReadonlySet<string>): Map<string, number> => {
  const out = new Map<string, number>();
  const scopes = new Set(parts.filter((p) => gone.has(p.id)).map((p) => p.scope));
  for (const scope of scopes) {
    const here = parts.filter((p) => p.scope === scope);
    const staying = here.filter((p) => !gone.has(p.id));
    // The time the picked parts took, without what the others still play in.
    let empty = here.filter((p) => gone.has(p.id)).map((p) => [p.start, p.end] as [number, number]);
    for (const p of staying) {
      if (p.muted) continue;
      empty = empty.flatMap(([a, b]): [number, number][] =>
        p.end <= a + EPS || p.start >= b - EPS ? [[a, b]] : ([[a, p.start], [p.end, b]] as [number, number][]).filter(([x, y]) => y - x > EPS)
      );
    }
    empty.sort((a, b) => a[0] - b[0]);
    const joined: [number, number][] = [];
    for (const [a, b] of empty) {
      const last = joined[joined.length - 1];
      if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
      else joined.push([a, b]);
    }
    for (const p of staying) {
      const by = joined.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, p.start) - a), 0);
      if (by > EPS) out.set(p.id, by);
    }
  }
  return out;
};

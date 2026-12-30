import { lookAt, type VideoLook } from './videoLooks.ts';

/** One stretch of the video as the Color page's strip shows it: a piece of V1, or the part of one a look begins or ends in. */
export interface Shot {
  start: number;
  end: number;
  /** The look over it (its middle), if any. */
  look: string | null;
}

/** A look's edge this near a cut is the cut. */
const NEAR = 0.15;

/** V1's kept pieces, cut again where a look starts or ends: what one would colour by itself. */
export const shotsOf = (pieces: { start: number; end: number; removed?: boolean }[], looks: VideoLook[]): Shot[] => {
  const edges = [...new Set(looks.flatMap((l) => [l.start, l.end]))].sort((a, b) => a - b);
  let n = 0;
  return pieces.flatMap((p) => {
    if (p.removed) return [];
    const cuts = [p.start];
    while (n < edges.length && edges[n] <= p.start + NEAR) n++;
    for (let k = n; k < edges.length && edges[k] < p.end - NEAR; k++) if (edges[k] - cuts[cuts.length - 1] >= NEAR) cuts.push(edges[k]);
    return cuts.map((start, i) => {
      const end = cuts[i + 1] ?? p.end;
      return { start, end, look: lookAt(looks, (start + end) / 2)?.id ?? null };
    });
  });
};

/** The shot at `t`: the one it is in, else the last one before it. */
export const shotAt = (shots: Shot[], t: number): number => {
  let lo = 0;
  let hi = shots.length - 1;
  let at = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (shots[mid].start <= t + 1e-3) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
};

import { simplifyLine } from './autoReframe.ts';
import { followFrames, followFrameTime, followPoint, type Follow } from './follow.ts';
import type { ClipKeys, ClipTransform } from './videoEdit.ts';

/*
 * What was found of a thing (services/follow.ts) as a clip's keyframes or a
 * colour window's points: these are drawn by ffmpeg as sums, so they are as
 * few as keep to the way it went.
 */

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
/** The fewest points that keep every line within `off` of all of them, at most `most`: the worst that has to be let go is as small as can be. */
const fewest = (lines: { t: number; v: number }[][], off: number, most: number) => {
  for (let k = off; ; k *= 1.5) {
    const kept = lines.map((l) => simplifyLine(l, k));
    if (kept.every((l) => l.length <= most) || k > 1) return kept;
  }
};

/**
 * A clip's keyframes that keep it on a thing: moved with it from where it is
 * at the frame it was picked on, and sized and turned with it when asked.
 * `now` is how the clip lies there; times from `base` later than the path's.
 */
export const clipKeysOn = (follow: Follow, now: ClipTransform, by: number): ClipKeys => {
  const at = Array.from({ length: followFrames(follow) }, (_, n) => {
    const t = followFrameTime(follow, n);
    return { t: r4(t + by), ...followPoint(follow, t + 0.4 / follow.fps, 0.5 + now.x, 0.5 + now.y) };
  });
  const line = (v: (p: (typeof at)[number]) => number) => at.map((p) => ({ t: p.t, v: r4(v(p)) }));
  const [x, y] = fewest([line((p) => p.x - 0.5), line((p) => p.y - 0.5)], 0.0004, 190);
  const [zoom] = fewest([line((p) => p.scale * now.zoom)], 0.001, 190);
  const [rotation] = fewest([line((p) => p.turn + now.rotation)], 0.05, 190);
  return { x, y, ...(follow.size && { zoom }), ...(follow.turn && { rotation }) };
};

/** A colour window's way along a thing, in at most `most` points: its middle goes with the thing's. */
export const windowPointsOn = (follow: Follow, at: { x: number; y: number }, most = 32): { t: number; x: number; y: number }[] => {
  const all = Array.from({ length: followFrames(follow) }, (_, n) => ({ t: r4(Math.max(0, followFrameTime(follow, n))), ...followPoint({ ...follow, size: false, turn: false }, followFrameTime(follow, n) + 0.4 / follow.fps, at.x, at.y) }));
  const near = (off: number): number[] => {
    const keep = (a: number, b: number): number[] => {
      let [worst, k] = [0, -1];
      for (let n = a + 1; n < b; n++) {
        const u = (all[n].t - all[a].t) / Math.max(1e-6, all[b].t - all[a].t);
        const d = Math.hypot(all[n].x - all[a].x - (all[b].x - all[a].x) * u, all[n].y - all[a].y - (all[b].y - all[a].y) * u);
        if (d > worst) [worst, k] = [d, n];
      }
      return worst <= off ? [a] : [...keep(a, k), ...keep(k, b)];
    };
    return [...keep(0, all.length - 1), all.length - 1];
  };
  for (let off = 0.0008; ; off *= 1.4) {
    const kept = near(off);
    if (kept.length <= most || off > 1) return kept.map((n) => ({ t: all[n].t, x: r4(all[n].x), y: r4(all[n].y) }));
  }
};

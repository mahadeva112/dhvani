import type { PathData } from '../services/comp/model';

const n = (v: number) => Math.round(v * 100) / 100;
/** A path as an SVG path's `d`. */
export const svgOf = (p: PathData): string => {
  if (!p.v.length) return '';
  const seg = (a: number, b: number) => {
    const [ax, ay] = p.v[a];
    const [bx, by] = p.v[b];
    const [ox, oy] = p.o[a] ?? [0, 0];
    const [ix, iy] = p.i[b] ?? [0, 0];
    return !ox && !oy && !ix && !iy ? `L${n(bx)},${n(by)}` : `C${n(ax + ox)},${n(ay + oy)} ${n(bx + ix)},${n(by + iy)} ${n(bx)},${n(by)}`;
  };
  const out = [`M${n(p.v[0][0])},${n(p.v[0][1])}`];
  for (let k = 1; k < p.v.length; k++) out.push(seg(k - 1, k));
  if (p.c) out.push(seg(p.v.length - 1, 0), 'Z');
  return out.join('');
};

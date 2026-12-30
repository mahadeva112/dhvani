import { lookPixel, type CubeLut } from './colourTools.ts';
import { compileGraph, graphSteps, hasGraph, type GradeStep } from './colourGraph.ts';
import { gridOf, runTable, TABLE } from './gradeBake.ts';
import type { GradePass, Place } from './gradeGl.ts';
import { lookMath, looksAt, type VideoLook } from './videoLooks.ts';
import type { ClipTransform } from './videoEdit.ts';

/*
 * Which looks the preview draws on the graphics card, and how. A look of a
 * matrix, a line and curves is exact in an SVG filter; one with a table in it
 * (a LUT, Log, HDR, a graph) only comes near, so while one of those is on
 * everything on is drawn by its table (services/gradeGl.ts).
 */

/** A look only a table can say. */
export const needsCard = (l: VideoLook): boolean => hasGraph(l) || Boolean(lookMath(l).lut);

const plain = new WeakMap<VideoLook, GradeStep[]>();
/** A look as steps: its graph's, or its own sums as one table, in its window. */
export const stepsOfLook = (l: VideoLook): GradeStep[] => {
  if (l.graph && hasGraph(l)) return graphSteps(l.graph, l.strength);
  let steps = plain.get(l);
  if (!steps) {
    const px = lookPixel(lookMath(l));
    const data = gridOf(TABLE);
    for (let i = 0; i < data.length; i += 3) [data[i], data[i + 1], data[i + 2]] = px(data[i], data[i + 1], data[i + 2]);
    const lut: CubeLut = { name: 'Look', size: TABLE, data };
    steps = [{ kind: 'merge', a: { reg: 0 }, b: { reg: 0, lut }, ...(l.window && { window: l.window }) }];
    plain.set(l, steps);
  }
  return steps;
};

/** The looks on at `t` as the card draws them, one over another; null while the SVG filter is exact. */
export const passesAt = (looks: VideoLook[], t: number): GradePass[] | null => {
  const on = looksAt(looks, t).filter((l) => !l.only && l.strength > 0);
  if (!on.some(needsCard)) return null;
  return on.map((l) => ({ steps: stepsOfLook(l), t: t - l.start }));
};

/** What black becomes, where V1 leaves the frame empty: a colour for the page. */
export const groundOf = (passes: GradePass[]): string => {
  const c = Float32Array.of(0, 0, 0);
  for (const p of passes) for (const s of p.steps) if (s.kind === 'merge' && !s.window && !s.weight && s.b.lut) runTable(s.b.lut, c);
  return `rgb(${[...c].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(' ')})`;
};

/** Where a picture `w` by `h`, fitted in a frame `fw` by `fh` and then moved, lies in it: its shares to the frame's. */
export const placeIn = (w: number, h: number, fw: number, fh: number, { zoom, x, y, rotation }: Pick<ClipTransform, 'zoom' | 'x' | 'y' | 'rotation'>): Place => {
  const fit = Math.min(fw / w, fh / h);
  const [pw, ph] = [w * fit * zoom, h * fit * zoom];
  const a = (rotation * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  // Share of the picture → pixels from the frame's middle → share of the frame.
  const m = [(c * pw) / fw, (s * pw) / fh, (-s * ph) / fw, (c * ph) / fh] as const;
  return [m[0], m[1], m[2], m[3], 0.5 + x - (m[0] + m[2]) / 2, 0.5 + y - (m[1] + m[3]) / 2];
};
/** `inner` first, then `outer`. */
export const placeAfter = (o: Place, i: Place): Place => [
  o[0] * i[0] + o[2] * i[1], o[1] * i[0] + o[3] * i[1], o[0] * i[2] + o[2] * i[3], o[1] * i[2] + o[3] * i[3], o[0] * i[4] + o[2] * i[5] + o[4], o[1] * i[4] + o[3] * i[5] + o[5],
];

/** A look's steps up to one of its nodes, for the node's own small picture. */
export const stepsUpTo = (l: VideoLook, id: string): GradeStep[] => (l.graph ? compileGraph(l.graph, 1, { upTo: id }) : stepsOfLook(l));

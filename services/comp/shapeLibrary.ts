/**
 * Shapes by name, as outlines: what Motion's Shape row offers and what an AI
 * app may write in a path's place ({shape: "star", size: 300}, or an SVG's own
 * {d: "M0 0…"}). Each is one closed outline about 0, 0.
 */
import type { PathData } from './model.ts';
import { ellipsePath, mapPath, pathBounds, rectPath, starPath, svgPath } from './path.ts';

/** On a board of 100 × 100. */
const DRAWN: Record<string, string> = {
  heart: 'M50 92C24 69 5 51 5 31C5 17 15 8 28 8C37 8 46 13 50 23C54 13 63 8 72 8C85 8 95 17 95 31C95 51 76 69 50 92Z',
  petal: 'M50 3C86 30 88 68 50 97C12 68 14 30 50 3Z',
  drop: 'M50 4C62 26 82 44 82 65C82 83 68 96 50 96C32 96 18 83 18 65C18 44 38 26 50 4Z',
  arrow: 'M55 10L95 50L55 90V66H5V34H55Z',
  bubble: 'M20 12H80C89 12 95 18 95 27V60C95 69 89 75 80 75H48L28 93V75H20C11 75 5 69 5 60V27C5 18 11 12 20 12Z',
  moon: 'M66 7C40 7 18 26 18 50C18 74 40 93 66 93C74 93 81 91 87 88C66 84 51 69 51 50C51 31 66 16 87 12C81 9 74 7 66 7Z',
  bolt: 'M58 3L17 56H45L38 97L83 40H53Z',
  cross: 'M36 6H64V36H94V64H64V94H36V64H6V36H36Z',
};
const star = (kind: 'star' | 'polygon', points: number, inner = 0) => starPath({ kind, points, cx: 0, cy: 0, rotation: 0, inner, outer: 50, innerRound: 0, outerRound: 0 });
const made: Record<string, () => PathData> = {
  circle: () => ellipsePath(0, 0, 100, 100),
  square: () => rectPath(0, 0, 100, 100, 12),
  triangle: () => star('polygon', 3),
  hexagon: () => star('polygon', 6),
  star: () => star('star', 5, 21),
};
export const SHAPE_NAMES = ['circle', 'square', 'triangle', 'hexagon', 'star', 'heart', 'petal', 'drop', 'arrow', 'bubble', 'moon', 'bolt', 'cross'] as const;
export type ShapeName = (typeof SHAPE_NAMES)[number];
const isName = (v: unknown): v is ShapeName => typeof v === 'string' && (SHAPE_NAMES as readonly string[]).includes(v);

/** `p` with its longer side `size` long and its middle at `at`. */
export const fitPath = (p: PathData, size: number, at: readonly number[] = [0, 0]): PathData => {
  const b = pathBounds([p]);
  const k = size / Math.max(1e-6, b.w, b.h);
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
  const round = (x: number) => Math.round(x * 1000) / 1000;
  const q = mapPath(p, (x, y) => [(x - cx) * k + at[0], (y - cy) * k + at[1]]);
  const tidy = (list: [number, number][]) => list.map(([x, y]) => [round(x), round(y)] as [number, number]);
  return { v: tidy(q.v), i: tidy(q.i), o: tidy(q.o), c: q.c };
};
export const namedShape = (name: ShapeName, size = 300, at: readonly number[] = [0, 0]): PathData => fitPath(DRAWN[name] ? svgPath(DRAWN[name])[0] : made[name](), size, at);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** What a path is called or drawn as, made into its points; undefined when `v` is neither (points already, or nothing known). */
export const pathFrom = (v: unknown): PathData | undefined => {
  if (isName(v)) return namedShape(v);
  if (!isObj(v) || Array.isArray(v.v)) return undefined;
  const size = typeof v.size === 'number' && v.size > 0 ? Math.min(20000, v.size) : undefined;
  const at = Array.isArray(v.at) && v.at.length >= 2 && v.at.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v.at as number[]) : undefined;
  if (isName(v.shape)) return namedShape(v.shape, size, at);
  if (typeof v.d !== 'string' || v.d.length > 100_000) return undefined;
  // One outline goes into a path: the largest, when the drawing has several.
  const area = (p: PathData) => { const b = pathBounds([p]); return b.w * b.h; };
  const parts = svgPath(v.d).filter((p) => p.v.length > 1);
  const best = parts.sort((a, b) => area(b) - area(a))[0];
  if (!best) return undefined;
  const b = pathBounds([best]);
  return size || at ? fitPath(best, size ?? Math.max(b.w, b.h), at) : best;
};
/** Why `v`, given where a path goes, draws nothing; null when it is all right. */
export const pathTrouble = (v: unknown): string | null => {
  if (pathFrom(v)) return null;
  if (typeof v === 'string') return `there is no shape "${v.slice(0, 40)}" (there are: ${SHAPE_NAMES.join(', ')})`;
  if (!isObj(v) || Array.isArray(v.v)) return null;
  if ('shape' in v) return `there is no shape "${String(v.shape).slice(0, 40)}" (there are: ${SHAPE_NAMES.join(', ')})`;
  if ('d' in v) return 'its d has no outline in it (an SVG path, as "M0 0L100 0L50 80Z")';
  return null;
};

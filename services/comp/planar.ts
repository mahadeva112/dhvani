import { patchAt, trackSpot, type Gray } from '../spotTrack.ts';
import { pinMatrix } from './dynamics.ts';

type Point = number[];
type Pair = { from: Point; to: Point };
const project = (m: number[][], [x, y]: Point) => {
  const [a, b, w] = m.map(([u, v, c]) => x * u + y * v + c);
  return [a / w, b / w];
};
const inverse = (m: number[][]) => {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  return [
    [e * i - f * h, c * h - b * i, b * f - c * e],
    [f * g - d * i, a * i - c * g, c * d - a * f],
    [d * h - e * g, b * g - a * h, a * e - b * d],
  ];
};

// Four point hypotheses scored against the other features. A feature can
// disappear without pulling the whole board out of shape.
export function fitBoard(pairs: Pair[], corners: Point[], tolerance: number) {
  if (pairs.length < 4) return null;
  let best = Infinity,
    result: Point[] | null = null;
  let seed = 123;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 96; i++) {
    const picks = i === 0 ? [0, 1, 2, 3] : Array.from({ length: 4 }, () => Math.floor(next() * pairs.length));
    if (new Set(picks).size < 4) continue;
    const a = pinMatrix(picks.map((j) => pairs[j].from)),
      b = pinMatrix(picks.map((j) => pairs[j].to));
    if (!a || !b) continue;
    const inv = inverse(b);
    const move = (p: Point) => project(inv, project(a, p));
    let score = 0,
      hits = 0;
    for (const p of pairs) {
      const [x, y] = move(p.from);
      const d = Math.hypot(x - p.to[0], y - p.to[1]);
      if (d <= tolerance) hits++;
      score += Math.min(d, tolerance * 2);
    }
    if (hits < Math.max(4, pairs.length * 0.55) || !(score < best)) continue;
    const predicted = corners.map(move);
    if (predicted.some((p) => !p.every(Number.isFinite))) continue;
    best = score;
    result = predicted;
  }
  return result;
}
export function features(gray: Gray, corners: Point[]) {
  const m = pinMatrix(corners);
  if (!m) throw new Error('Place the four corners on a flat object first.');
  const inv = inverse(m);
  const candidates: { pt: Point; score: number }[] = [];
  for (let i = 0; i <= 8; i++)
    for (let j = 0; j <= 8; j++) {
      const pt = project(inv, [i / 8, j / 8]);
      const patch = patchAt(gray, pt[0] * gray.w, pt[1] * gray.h, 5);
      if (!patch) continue;
      const score = patch.reduce((n, v) => n + v * v, 0);
      if (score > 0.02) candidates.push({ pt, score });
    }
  const points: Point[] = [];
  for (const { pt } of candidates.sort((a, b) => b.score - a.score)) {
    if (points.every((p) => Math.hypot((p[0] - pt[0]) * gray.w, (p[1] - pt[1]) * gray.h) > 14)) points.push(pt);
    if (points.length >= 12) break;
  }
  return points;
}
export async function trackBoard(frames: { gray: Gray; t: number }[], corners: Point[], progress: (s: string) => void) {
  const pts = features(frames[0].gray, corners);
  if (pts.length < 4) throw new Error('The board needs at least four visible, textured features.');
  const tracks = [];
  for (const [x, y] of pts) {
    progress('Planar feature ' + (tracks.length + 1) + ' / ' + pts.length);
    await new Promise((resolve) => setTimeout(resolve, 0));
    tracks.push(trackSpot(frames, { x, y }, 5, 10, 0.72));
  }
  const result = frames
    .map(({ t }, i) => {
      const pairs = tracks.flatMap((track) => {
        const a = track[0],
          b = track[i];
        return a.x === null || a.y === null || b.x === null || b.y === null ? [] : [{ from: [a.x, a.y], to: [b.x, b.y] }];
      });
      return { t, points: fitBoard(pairs, corners, 3 / Math.min(frames[0].gray.w, frames[0].gray.h)) };
    })
    .filter((f) => !!f.points);
  if (result.length < 2) throw new Error('Not enough consistent matches to track this plane.');
  return result;
}

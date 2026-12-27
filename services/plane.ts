/*
 * A flat thing seen at an angle (a sign, a screen, a page): the sums that take
 * a point of it from one view to another. Four corners in each view say all of
 * it. Points are in any even units (across and down the same).
 */

/** Nine numbers, row by row: x → (a·x + b·y + c) / (g·x + h·y + i), y likewise. */
export type Plane = readonly number[];
export type Quad = readonly number[];

export const SAME: Plane = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The plane that takes the square 0–1 to four corners (top left, top right, bottom right, bottom left, as x, y pairs); null when they lie on a line. */
export const squareTo = (q: Quad): Plane | null => {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const [ux, uy, vx, vy] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2];
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-12) return null;
  const g = (sx * vy - sy * vx) / det;
  const h = (ux * sy - uy * sx) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
};

export const planeTimes = (a: Plane, b: Plane): Plane => Array.from({ length: 9 }, (_, n) => a[n - (n % 3)] * b[n % 3] + a[n - (n % 3) + 1] * b[(n % 3) + 3] + a[n - (n % 3) + 2] * b[(n % 3) + 6]);

/** The way back; null when there is none. */
export const planeBack = ([a, b, c, d, e, f, g, h, i]: Plane): Plane | null => {
  const m = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  const det = a * m[0] + b * m[3] + c * m[6];
  return Math.abs(det) < 1e-15 ? null : m.map((v) => v / det);
};

export const onPlane = (m: Plane, x: number, y: number): [number, number] => {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
};

/** The plane from four corners to four others. */
export const planeBetween = (from: Quad, to: Quad): Plane | null => {
  const [a, b] = [squareTo(from), squareTo(to)];
  const back = a && planeBack(a);
  return back && b ? planeTimes(b, back) : null;
};

/** Whether the corners go round as a sheet's do: no side crosses another, no corner is folded in. */
export const isSheet = (q: Quad): boolean => {
  let way = 0;
  for (let k = 0; k < 4; k++) {
    const at = (n: number) => [q[((k + n) % 4) * 2], q[((k + n) % 4) * 2 + 1]];
    const [a, b, c] = [at(0), at(1), at(2)];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-12 || (way && Math.sign(cross) !== way)) return false;
    way = Math.sign(cross);
  }
  return true;
};

/** The upright rectangle a sheet would be seen as from the front: its middle where the sheet's is, its sides as long as the sheet's on average. */
export const frontOf = (q: Quad): number[] => {
  const long = (a: number, b: number) => Math.hypot(q[a * 2] - q[b * 2], q[a * 2 + 1] - q[b * 2 + 1]);
  const [w, h] = [(long(0, 1) + long(3, 2)) / 4, (long(0, 3) + long(1, 2)) / 4];
  const m = squareTo(q);
  const [x, y] = m ? onPlane(m, 0.5, 0.5) : [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2];
  return [x - w, y - h, x + w, y - h, x + w, y + h, x - w, y + h];
};

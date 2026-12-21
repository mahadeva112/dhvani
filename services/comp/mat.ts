/** 4×4 matrices (column-major, as DOMMatrix keeps them) for layer transforms in 2D and 3D. */

export type M4 = number[]; // 16, column-major: m[col * 4 + row]

export const identity = (): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export const mul = (a: M4, b: M4): M4 => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
};

export const translate = (x: number, y: number, z = 0): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y: number, z = 1): M4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const rad = (d: number) => (d * Math.PI) / 180;
export const rotateZ = (deg: number): M4 => {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};
export const rotateX = (deg: number): M4 => {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
};
export const rotateY = (deg: number): M4 => {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
};
/** Skew by `deg` along the axis at `axisDeg` (as After Effects' Skew and Skew Axis). */
export const skew = (deg: number, axisDeg: number): M4 => {
  if (!deg) return identity();
  const k = Math.tan(rad(-deg));
  return mul(rotateZ(axisDeg), mul([1, 0, 0, 0, k, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], rotateZ(-axisDeg)));
};

export const apply = (m: M4, x: number, y: number, z = 0): [number, number, number] => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/** Whether `m` moves anything in depth (then it needs a camera to be drawn). */
export const is3D = (m: M4) => Math.abs(m[2]) > 1e-9 || Math.abs(m[6]) > 1e-9 || Math.abs(m[8]) > 1e-9 || Math.abs(m[9]) > 1e-9 || Math.abs(m[14]) > 1e-9 || Math.abs(m[10] - 1) > 1e-9;

/** The 2D part of `m` as a canvas transform [a, b, c, d, e, f]. */
export const affine = (m: M4): [number, number, number, number, number, number] => [m[0], m[1], m[4], m[5], m[12], m[13]];

/** Inverse of the 2D part (for picking on the picture). */
export const invertAffine = ([a, b, c, d, e, f]: number[]) => {
  const det = a * d - b * c || 1e-12;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};

export const transformMatrix = (o: {
  anchor: number[];
  position: number[];
  scale: number[];
  rotation: number;
  rotationX?: number;
  rotationY?: number;
  skew?: number;
  skewAxis?: number;
}): M4 => {
  let m = translate(o.position[0], o.position[1], o.position[2] ?? 0);
  if (o.rotationX) m = mul(m, rotateX(o.rotationX));
  if (o.rotationY) m = mul(m, rotateY(o.rotationY));
  if (o.rotation) m = mul(m, rotateZ(o.rotation));
  if (o.skew) m = mul(m, skew(o.skew, o.skewAxis ?? 0));
  m = mul(m, scale(o.scale[0] / 100, o.scale[1] / 100, (o.scale[2] ?? 100) / 100));
  return mul(m, translate(-o.anchor[0], -o.anchor[1], -(o.anchor[2] ?? 0)));
};

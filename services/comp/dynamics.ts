import type { Ctx2D } from './canvas.ts';
import type { Layer } from './model.ts';
import { numAt, vecAt, type PropCtx } from './value.ts';
import { runGpu } from './gpu.ts';
import type { AnyCanvas } from './canvas.ts';

type Emitter = NonNullable<Layer['particles']>;
export function emitterPreset(name: string): Emitter {
  switch (name) {
    case 'fire':
      return { shape: name, speed: 270, gravity: -185, rate: 155, life: 1.1, size: 80, spread: 28, turbulence: 22 };
    case 'smoke':
      return { shape: name, speed: 100, gravity: -28, rate: 38, life: 3.2, size: 98, spread: 45, turbulence: 28, wind: 30 };
    case 'water':
      return { shape: name, speed: 980, gravity: 1700, rate: 260, life: 1.8, size: 10, spread: 26, bounce: 28 };
    case 'sparks':
      return { shape: name, speed: 760, gravity: 900, rate: 145, life: 1.5, size: 5, spread: 88, bounce: 42 };
    default:
      return { shape: name === 'circle' ? 'circle' : 'confetti' };
  }
}
export function bounceY(v: number, g: number, t: number, floor: number, bounce: number) {
  let y = v * t + (g * t * t) / 2;
  if (g <= 0 || floor <= 0 || y <= floor) return y;
  let speed = Math.sqrt(v * v + 2 * g * floor);
  let remaining = t - (speed - v) / g;
  for (let j = 0; j < 16; j++) {
    speed *= Math.max(0, Math.min(1, bounce));
    if (speed < 1) return floor;
    const span = (2 * speed) / g;
    if (remaining <= span) return floor - speed * remaining + (g * remaining * remaining) / 2;
    remaining -= span;
  }
  return floor;
}

// Analytic trajectories make backwards seeking and motion blur deterministic.
export function drawParticles(c: Ctx2D, p: NonNullable<Layer['particles']>, pc: PropCtx, seed: number) {
  const t = pc.t;
  if (t < 0) return;
  const rate = Math.min(1000, Math.max(0, p.rate ?? 85));
  if (!rate) return;
  const life = Math.min(30, Math.max(0.01, p.life ?? 3));
  const speed = numAt(p.speed, 600, pc);
  const gravity = numAt(p.gravity, 800, pc);
  const drag=Math.max(0,Math.min(50,numAt(p.drag,0,pc)))
  const wind = numAt(p.wind, 0, pc);
  const size = Math.min(500, Math.max(0.1, numAt(p.size, 18, pc)));
  const floor = numAt(p.floor, 450, pc);
  const spread = numAt(p.spread, 100, pc) / 100;
  const curl = numAt(p.turbulence, 0, pc);
  const last = Math.floor(t * rate);
  const start = Math.max(0, last - 2999, Math.ceil((t - life) * rate));
  const colors = p.colors?.length ? p.colors : ['#ef476f', '#ffcf49', '#12dcaa', '#6fa7ff', '#fcfbff'];
  c.save();
  c.textAlign = 'center';
  c.font = 'bold ' + size + 'px sans-serif';
  for (let i = start; i <= last; i++) {
    let state = (Math.imul(i + 1, 2654435761) ^ seed) >>> 0;
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const age = t - i / rate;
    const vx = speed * (random() - 0.5) * 1.8 * spread;
    const vy = -speed * (0.25 + random() * 0.8);
    const phase = i * 1.734;
    // Linear horizontal drag under constant wind acceleration.
    const travel=drag>1e-5?-Math.expm1(-drag*age)/drag:age
    const x = vx * travel + wind*(drag>1e-5?(age-travel)/drag:age*age/2) + curl * (Math.sin(age * 5 + phase) - Math.sin(phase)) * Math.min(1, age * 3);
    const y = bounceY(vy, gravity, age, floor, (p.bounce ?? 55) / 100);
    const u = age / life;
    c.save();
    c.translate(x, y);
    c.globalAlpha = Math.min(1, (life - age) * 4);
    if (!p.text && (p.shape === 'fire' || p.shape === 'smoke')) {
      const fire = p.shape === 'fire';
      const radius = size * (fire ? 1.03 - u : 0.35 + u * 1.5) * (0.7 + random() * 0.6);
      const gradient = c.createRadialGradient(0, 0, 0, 0, 0, radius);
      gradient.addColorStop(0, fire ? (u < 0.27 ? '#fff6ae' : '#ff570d') : '#b7c2cf');
      gradient.addColorStop(0.45, fire ? '#ff46087a' : '#8794a359');
      gradient.addColorStop(1, fire ? '#ef240000' : '#63697500');
      c.globalCompositeOperation = fire ? 'lighter' : 'source-over';
      c.globalAlpha = (fire ? 0.32 : 0.22) * (1 - u);
      c.fillStyle = gradient;
      c.fillRect(-radius, -radius, 2 * radius, 2 * radius);
      c.restore();
      continue;
    }
    if (!p.text && (p.shape === 'water' || p.shape === 'sparks')) {
      const spark = p.shape === 'sparks';
      const dirY = vy + gravity * age;
      c.rotate(Math.atan2(dirY, vx + wind * age));
      if (spark) c.globalCompositeOperation = 'lighter';
      c.globalAlpha = (spark ? 1 : 0.76) * (1 - u);
      const length = size + Math.min(42, Math.hypot(vx + wind * age, dirY) * 0.025);
      const streak = c.createLinearGradient(-length, 0, 0, 0);
      streak.addColorStop(0, spark ? '#ff440000' : '#278ee522');
      streak.addColorStop(0.72, spark ? '#ff8429' : '#43b8f0');
      streak.addColorStop(1, spark ? '#fffbd8' : '#dffaff');
      c.fillStyle = streak;
      c.beginPath();
      c.ellipse(-length / 2, 0, length / 2, size * 0.38, 0, 0, 2 * Math.PI);
      c.fill();
      c.restore();
      continue;
    }
    c.rotate(random() * 6 + age * (random() - 0.5) * 15);
    c.fillStyle = colors[Math.floor(random() * colors.length)];
    if (p.text) c.fillText(String(p.text).slice(0, 40), 0, 0);
    else if (p.shape === 'circle') {
      c.beginPath();
      c.arc(0, 0, size / 2, 0, Math.PI * 2);
      c.fill();
    } else c.fillRect(-size / 2, -size / 4, size, size / 2);
    c.restore();
  }
  c.restore();
}

// Inverse projective mapping from four output corners into the input rectangle.
export function pinMatrix([a, b, c, d]: number[][]) {
  const x = b[0] - c[0],
    y = b[1] - c[1],
    u = d[0] - c[0],
    v = d[1] - c[1];
  const dx = a[0] - b[0] + c[0] - d[0],
    dy = a[1] - b[1] + c[1] - d[1];
  const det = x * v - y * u;
  if (Math.abs(det) < 1e-8) return null;
  const g = (dx * v - dy * u) / det,
    h = (x * dy - y * dx) / det;
  const A = b[0] * (1 + g) - a[0],
    B = d[0] * (1 + h) - a[0],
    C = a[0];
  const D = b[1] * (1 + g) - a[1],
    E = d[1] * (1 + h) - a[1],
    F = a[1];
  return [
    [E - F * h, C * h - B, B * F - C * E],
    [F * g - D, A - C * g, C * D - A * F],
    [D * h - E * g, B * g - A * h, A * E - B * D],
  ];
}

/**
 * The picture on `pic` as it is seen on a flat thing: `back` says where on it
 * each pixel comes from (nine numbers, in pixels; positive where it is seen).
 */
export function layOnSheet(pic: { canvas: AnyCanvas; ctx: Ctx2D }, back: readonly number[]) {
  const { width: w, height: h } = pic.canvas;
  const m = [back[0] / w, back[1] / w, back[2] / w, back[3] / h, back[4] / h, back[5] / h, back[6], back[7], back[8]];
  if (runGpu(pic, { passes: [{ shader: 'sheet', uniforms: { rowA: m.slice(0, 3), rowB: m.slice(3, 6), rowC: m.slice(6, 9) } }] }, w, h)) return;
  const src = pic.ctx.getImageData(0, 0, w, h).data;
  const out = pic.ctx.createImageData(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const [x, y] = [i + 0.5, j + 0.5];
      const z = m[6] * x + m[7] * y + m[8];
      if (!(z > 0)) continue;
      const sx = ((m[0] * x + m[1] * y + m[2]) / z) * w - 0.5;
      const sy = ((m[3] * x + m[4] * y + m[5]) / z) * h - 0.5;
      if (sx < 0 || sy < 0 || sx >= w - 1 || sy >= h - 1) continue;
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      const [u, v] = [sx - x0, sy - y0];
      const at = (y0 * w + x0) * 4;
      const weigh = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
      const from = [at, at + 4, at + w * 4, at + w * 4 + 4];
      const a = from.reduce((sum, p, k) => sum + src[p + 3] * weigh[k], 0);
      if (a <= 0) continue;
      const to = (j * w + i) * 4;
      for (let c = 0; c < 3; c++) out.data[to + c] = from.reduce((sum, p, k) => sum + src[p + c] * src[p + 3] * weigh[k], 0) / a;
      out.data[to + 3] = a;
    }
  pic.ctx.putImageData(out, 0, 0);
}

export function warp(
  pic: { canvas: AnyCanvas; ctx: Ctx2D },
  pin: NonNullable<Layer['pin']>,
  pc: PropCtx,
  w: number,
  h: number,
  scale: number
) {
  const corners = [pin.tl, pin.tr, pin.br, pin.bl].map((p, i) =>
    vecAt(
      p,
      [
        [0, 0],
        [w / scale, 0],
        [w / scale, h / scale],
        [0, h / scale],
      ][i],
      pc
    )
      .slice(0, 2)
      .map((v) => v * scale)
  );
  const m = pinMatrix(corners);
  if (!m) return;
  const point = vecAt(pin.point, [w / (2 * scale), h / (2 * scale)], pc);
  const offset = vecAt(pin.offset, [0, 0], pc);
  const radius = Math.max(1, numAt(pin.radius, 200, pc) * scale);
  // Bilinear displacement on a 3 by 3 control lattice in destination space.
  const grid = Array.from({ length: 9 }, (_, i) =>
    vecAt(pin.grid?.[i] ?? undefined, [0, 0], pc)
      .slice(0, 2)
      .map((v) => v * scale)
  );
  const joints = (Array.isArray(pin.joints) ? pin.joints : []).slice(0, 6).map((j) => ({
    point: vecAt(j.point, [0, 0], pc).map((v) => v * scale),
    offset: vecAt(j.offset, [0, 0], pc).map((v) => v * scale),
    radius: Math.max(1, (j.radius ?? 160) * scale),
  }));
  if (
    joints.length &&
    runGpu(
      pic,
      { passes: joints.map((j) => ({ shader: 'bend' as const, uniforms: { center: j.point, shift: j.offset, radius: j.radius } })) },
      w,
      h
    )
  )
    joints.length = 0;
  const uniforms = {
    ...Object.fromEntries(grid.map((v, i) => ['g' + i, v])),
    rowA: m[0],
    rowB: m[1],
    rowC: m[2],
    center: point.map((v) => v * scale),
    shift: offset.map((v) => v * scale),
    radius,
  };
  if (!joints.length && runGpu(pic, { passes: [{ shader: 'pin', uniforms }] }, w, h)) return;
  const src = pic.ctx.getImageData(0, 0, w, h),
    dst = pic.ctx.createImageData(w, h);
  const read = new Uint32Array(src.data.buffer),
    write = new Uint32Array(dst.data.buffer);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let x = i + 0.5,
        y = j + 0.5;
      if (pin.grid) {
        const u = (x / w) * 2,
          v = (y / h) * 2,
          a = Math.floor(u),
          b = Math.floor(v);
        const n = b * 3 + a,
          fx = u - a,
          fy = v - b;
        for (let axis = 0; axis < 2; axis++) {
          const delta =
            (1 - fy) * ((1 - fx) * grid[n][axis] + fx * grid[n + 1][axis]) + fy * ((1 - fx) * grid[n + 3][axis] + fx * grid[n + 4][axis]);
          if (axis) y -= delta;
          else x -= delta;
        }
      }
      const r = Math.max(0, 1 - Math.hypot(x - uniforms.center[0], y - uniforms.center[1]) / radius);
      x -= uniforms.shift[0] * r * r * (3 - 2 * r);
      y -= uniforms.shift[1] * r * r * (3 - 2 * r);
      for (let k = joints.length - 1; k >= 0; k--) {
        const j = joints[k];
        const falloff = Math.max(0, 1 - Math.hypot(x - j.point[0] - j.offset[0], y - j.point[1] - j.offset[1]) / j.radius);
        x -= j.offset[0] * falloff * falloff * (3 - 2 * falloff);
        y -= j.offset[1] * falloff * falloff * (3 - 2 * falloff);
      }
      const z = m[2][0] * x + m[2][1] * y + m[2][2];
      const sx = Math.floor((w * (m[0][0] * x + m[0][1] * y + m[0][2])) / z);
      const sy = Math.floor((h * (m[1][0] * x + m[1][1] * y + m[1][2])) / z);
      if (sx >= 0 && sx < w && sy >= 0 && sy < h) write[j * w + i] = read[sy * w + sx];
    }
  pic.ctx.putImageData(dst, 0, 0);
}

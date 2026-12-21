/**
 * The effect stack: each effect works on a layer's own picture (already in the
 * comp's place, `s` device pixels per comp pixel), in order, as in After Effects.
 * Echo and Posterize Time change time and are run by the renderer.
 */
import type { Effect, EffectType } from './model.ts';
import { cssColor, numAt, parseColor, propAt, vecAt, type PropCtx } from './value.ts';
import { makeCanvas, type AnyCanvas, type Ctx2D } from './canvas.ts';

export interface FxTarget {
  canvas: AnyCanvas;
  ctx: Ctx2D;
}
export interface FxCtx {
  w: number;
  h: number;
  /** Device pixels per comp pixel. */
  s: number;
  pc: PropCtx;
}

/** Each effect's settings, with their defaults (also what the editor and the MCP tool list). */
export const EFFECT_PARAMS: Record<EffectType, Record<string, unknown>> = {
  gaussianBlur: { blurriness: 10, dimensions: 'both' },
  directionalBlur: { direction: 0, length: 20 },
  radialBlur: { amount: 10, center: [960, 540], type: 'zoom' },
  glow: { radius: 20, intensity: 1, threshold: 50, color: '' },
  dropShadow: { color: '#000000', opacity: 50, direction: 135, distance: 5, softness: 10 },
  fill: { color: '#ff0000', opacity: 100 },
  tint: { black: '#000000', white: '#ffffff', amount: 100 },
  brightnessContrast: { brightness: 0, contrast: 0 },
  hueSaturation: { hue: 0, saturation: 0, lightness: 0 },
  invert: { amount: 100 },
  gradientRamp: { start: [960, 0], startColor: '#000000', end: [960, 1080], endColor: '#ffffff', shape: 'linear', blend: 0 },
  fractalNoise: { contrast: 100, brightness: 0, scale: 100, complexity: 6, evolution: 0, offset: [0, 0], opacity: 100 },
  turbulentDisplace: { amount: 50, size: 100, complexity: 2, evolution: 0, offset: [0, 0] },
  linearWipe: { completion: 0, angle: 90, feather: 0 },
  radialWipe: { completion: 0, startAngle: 0, center: [960, 540], direction: 'cw', feather: 0 },
  venetianBlinds: { completion: 0, direction: 0, width: 40, feather: 0 },
  mosaic: { horizontal: 20, vertical: 20 },
  echo: { time: -0.033, count: 4, startIntensity: 1, decay: 0.6, operator: 'composite' },
  posterizeTime: { fps: 12 },
  chromaticAberration: { amount: 6, angle: 0 },
  stroke: { color: '#ffffff', size: 4 },
};

export const fxNum = (e: Effect, k: string, pc: PropCtx) => numAt(e.p?.[k] as never, Number(EFFECT_PARAMS[e.type][k] ?? 0), pc);
export const fxVec = (e: Effect, k: string, pc: PropCtx) => vecAt(e.p?.[k] as never, (EFFECT_PARAMS[e.type][k] as number[]) ?? [0, 0], pc);
export const fxStr = (e: Effect, k: string, pc: PropCtx) => String(propAt(e.p?.[k] as never, String(EFFECT_PARAMS[e.type][k] ?? '')) ?? '');

const copyOf = (t: FxTarget, w: number, h: number) => {
  const c = makeCanvas(w, h);
  if (!c) return null;
  c.ctx.drawImage(t.canvas as CanvasImageSource, 0, 0);
  return c;
};
const reset = (ctx: Ctx2D) => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
};

/** Draws `src` on `t` several times along offsets, averaged. */
const smearCopies = (t: FxTarget, w: number, h: number, offsets: [number, number][] | ((ctx: Ctx2D, k: number) => void), n: number) => {
  const src = copyOf(t, w, h);
  if (!src) return;
  reset(t.ctx);
  t.ctx.clearRect(0, 0, w, h);
  t.ctx.globalCompositeOperation = 'lighter';
  t.ctx.globalAlpha = 1 / n;
  for (let k = 0; k < n; k++) {
    t.ctx.save();
    if (Array.isArray(offsets)) t.ctx.translate(offsets[k][0], offsets[k][1]);
    else offsets(t.ctx, k);
    t.ctx.drawImage(src.canvas as CanvasImageSource, 0, 0);
    t.ctx.restore();
  }
  reset(t.ctx);
};

// A 2D value noise, smooth and repeatable, for Fractal Noise and Turbulent Displace.
const hash2 = (x: number, y: number, z: number) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const noise2 = (x: number, y: number, z = 0) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const w = zf * zf * (3 - 2 * zf);
  const at = (zz: number) => {
    const a = hash2(xi, yi, zz);
    const b = hash2(xi + 1, yi, zz);
    const c = hash2(xi, yi + 1, zz);
    const d = hash2(xi + 1, yi + 1, zz);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const z0 = at(zi);
  return z0 + (at(zi + 1) - z0) * w;
};
export const fbm = (x: number, y: number, z: number, octaves: number) => {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    s += noise2(x * f + o * 17.1, y * f - o * 9.3, z * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return s / (norm || 1);
};

const wipeMask = (t: FxTarget, w: number, h: number, draw: (m: Ctx2D) => void) => {
  const m = makeCanvas(w, h);
  if (!m) return;
  draw(m.ctx);
  reset(t.ctx);
  t.ctx.globalCompositeOperation = 'destination-out';
  t.ctx.drawImage(m.canvas as CanvasImageSource, 0, 0);
  reset(t.ctx);
};

/** Applies one effect to the layer picture `t`. */
export const applyEffect = (t: FxTarget, e: Effect, fx: FxCtx) => {
  if (e.enabled === false) return;
  const { w, h, s, pc } = fx;
  const ctx = t.ctx;
  switch (e.type) {
    case 'gaussianBlur': {
      const b = fxNum(e, 'blurriness', pc) * s;
      if (b <= 0.05) return;
      const dim = fxStr(e, 'dimensions', pc);
      if (dim === 'horizontal' || dim === 'vertical') {
        const n = 16;
        const offs = Array.from({ length: n }, (_, k) => (k / (n - 1) - 0.5) * b * 2.5).map((d) => (dim === 'horizontal' ? [d, 0] : [0, d]) as [number, number]);
        smearCopies(t, w, h, offs, n);
        return;
      }
      const src = copyOf(t, w, h);
      if (!src) return;
      reset(ctx);
      ctx.clearRect(0, 0, w, h);
      ctx.filter = `blur(${b.toFixed(2)}px)`;
      ctx.drawImage(src.canvas as CanvasImageSource, 0, 0);
      reset(ctx);
      return;
    }
    case 'directionalBlur': {
      const len = fxNum(e, 'length', pc) * s;
      if (len <= 0.5) return;
      // 0 degrees blurs up and down, as After Effects does.
      const a = ((fxNum(e, 'direction', pc) - 90) * Math.PI) / 180;
      const n = Math.min(48, Math.max(6, Math.round(len / 2)));
      smearCopies(t, w, h, Array.from({ length: n }, (_, k) => {
        const d = (k / (n - 1) - 0.5) * len;
        return [Math.cos(a) * d, Math.sin(a) * d] as [number, number];
      }), n);
      return;
    }
    case 'radialBlur': {
      const amount = fxNum(e, 'amount', pc);
      if (amount <= 0.1) return;
      const [cx, cy] = fxVec(e, 'center', pc).map((v) => v * s);
      const spin = fxStr(e, 'type', pc) === 'spin';
      const n = 24;
      smearCopies(t, w, h, (c, k) => {
        const f = k / (n - 1) - 0.5;
        c.translate(cx, cy);
        if (spin) c.rotate(((f * amount) * Math.PI) / 180);
        else {
          const z = 1 + f * (amount / 100);
          c.scale(z, z);
        }
        c.translate(-cx, -cy);
      }, n);
      return;
    }
    case 'glow': {
      const r = fxNum(e, 'radius', pc) * s;
      const intensity = fxNum(e, 'intensity', pc);
      const color = fxStr(e, 'color', pc);
      const g = makeCanvas(w, h);
      if (!g) return;
      g.ctx.filter = `blur(${Math.max(0.1, r).toFixed(2)}px)`;
      g.ctx.drawImage(t.canvas as CanvasImageSource, 0, 0);
      g.ctx.filter = 'none';
      if (color) {
        g.ctx.globalCompositeOperation = 'source-in';
        g.ctx.fillStyle = cssColor(color);
        g.ctx.fillRect(0, 0, w, h);
      }
      reset(ctx);
      ctx.globalCompositeOperation = 'lighter';
      let left = intensity;
      while (left > 0) {
        ctx.globalAlpha = Math.min(1, left);
        ctx.drawImage(g.canvas as CanvasImageSource, 0, 0);
        left -= 1;
      }
      reset(ctx);
      return;
    }
    case 'dropShadow': {
      const sh = makeCanvas(w, h);
      if (!sh) return;
      const dir = ((fxNum(e, 'direction', pc) - 90) * Math.PI) / 180;
      const dist = fxNum(e, 'distance', pc) * s;
      sh.ctx.filter = `blur(${Math.max(0, fxNum(e, 'softness', pc) * s * 0.5).toFixed(2)}px)`;
      sh.ctx.drawImage(t.canvas as CanvasImageSource, Math.cos(dir) * dist, Math.sin(dir) * dist);
      sh.ctx.filter = 'none';
      sh.ctx.globalCompositeOperation = 'source-in';
      sh.ctx.fillStyle = cssColor(fxStr(e, 'color', pc), fxNum(e, 'opacity', pc) / 100);
      sh.ctx.fillRect(0, 0, w, h);
      reset(ctx);
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(sh.canvas as CanvasImageSource, 0, 0);
      reset(ctx);
      return;
    }
    case 'fill': {
      reset(ctx);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = Math.min(1, Math.max(0, fxNum(e, 'opacity', pc) / 100));
      ctx.fillStyle = cssColor(fxStr(e, 'color', pc));
      ctx.fillRect(0, 0, w, h);
      reset(ctx);
      return;
    }
    case 'brightnessContrast':
    case 'hueSaturation':
    case 'invert': {
      const f =
        e.type === 'brightnessContrast'
          ? `brightness(${1 + fxNum(e, 'brightness', pc) / 100}) contrast(${1 + fxNum(e, 'contrast', pc) / 100})`
          : e.type === 'hueSaturation'
            ? `hue-rotate(${fxNum(e, 'hue', pc)}deg) saturate(${Math.max(0, 1 + fxNum(e, 'saturation', pc) / 100)}) brightness(${1 + fxNum(e, 'lightness', pc) / 100})`
            : `invert(${Math.min(1, Math.max(0, fxNum(e, 'amount', pc) / 100))})`;
      const src = copyOf(t, w, h);
      if (!src) return;
      reset(ctx);
      ctx.clearRect(0, 0, w, h);
      ctx.filter = f;
      ctx.drawImage(src.canvas as CanvasImageSource, 0, 0);
      reset(ctx);
      return;
    }
    case 'tint': {
      const amount = Math.min(1, Math.max(0, fxNum(e, 'amount', pc) / 100));
      if (!amount) return;
      const black = parseColor(fxStr(e, 'black', pc));
      const white = parseColor(fxStr(e, 'white', pc));
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let k = 0; k < d.length; k += 4) {
        if (!d[k + 3]) continue;
        const l = (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / 255;
        for (let c = 0; c < 3; c++) d[k + c] = d[k + c] + ((black[c] + (white[c] - black[c]) * l) * 255 - d[k + c]) * amount;
      }
      ctx.putImageData(img, 0, 0);
      return;
    }
    case 'gradientRamp': {
      const [sx, sy] = fxVec(e, 'start', pc).map((v) => v * s);
      const [ex, ey] = fxVec(e, 'end', pc).map((v) => v * s);
      const g = fxStr(e, 'shape', pc) === 'radial' ? ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.hypot(ex - sx, ey - sy) || 1) : ctx.createLinearGradient(sx, sy, ex, ey);
      g.addColorStop(0, cssColor(fxStr(e, 'startColor', pc)));
      g.addColorStop(1, cssColor(fxStr(e, 'endColor', pc)));
      reset(ctx);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = 1 - Math.min(1, Math.max(0, fxNum(e, 'blend', pc) / 100));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      reset(ctx);
      return;
    }
    case 'fractalNoise': {
      const scale = Math.max(1, fxNum(e, 'scale', pc)) * s;
      const oct = Math.max(1, Math.min(8, Math.round(fxNum(e, 'complexity', pc))));
      const evo = fxNum(e, 'evolution', pc) / 360;
      const [ox, oy] = fxVec(e, 'offset', pc);
      const contrast = fxNum(e, 'contrast', pc) / 100;
      const bright = fxNum(e, 'brightness', pc) / 100;
      const step = 4;
      const gw = Math.ceil(w / step);
      const gh = Math.ceil(h / step);
      const n = makeCanvas(gw, gh);
      if (!n) return;
      const img = n.ctx.createImageData(gw, gh);
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          const v = fbm((x * step - ox * s) / scale, (y * step - oy * s) / scale, evo, oct);
          const c = Math.min(1, Math.max(0, (v - 0.5) * contrast + 0.5 + bright));
          const k = (y * gw + x) * 4;
          img.data[k] = img.data[k + 1] = img.data[k + 2] = c * 255;
          img.data[k + 3] = 255;
        }
      n.ctx.putImageData(img, 0, 0);
      reset(ctx);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = Math.min(1, Math.max(0, fxNum(e, 'opacity', pc) / 100));
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(n.canvas as CanvasImageSource, 0, 0, w, h);
      reset(ctx);
      return;
    }
    case 'turbulentDisplace': {
      const amount = fxNum(e, 'amount', pc) * s * 0.5;
      if (Math.abs(amount) < 0.1) return;
      const size = Math.max(1, fxNum(e, 'size', pc)) * s;
      const oct = Math.max(1, Math.min(6, Math.round(fxNum(e, 'complexity', pc))));
      const evo = fxNum(e, 'evolution', pc) / 360;
      const [ox, oy] = fxVec(e, 'offset', pc);
      const src = ctx.getImageData(0, 0, w, h);
      const out = ctx.createImageData(w, h);
      const step = 6;
      const gw = Math.ceil(w / step) + 1;
      const gh = Math.ceil(h / step) + 1;
      const dx = new Float32Array(gw * gh);
      const dy = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          const px = (x * step - ox * s) / size;
          const py = (y * step - oy * s) / size;
          dx[y * gw + x] = (fbm(px, py, evo, oct) - 0.5) * 2 * amount;
          dy[y * gw + x] = (fbm(px + 31.4, py - 17.2, evo, oct) - 0.5) * 2 * amount;
        }
      const sd = src.data;
      const od = out.data;
      for (let y = 0; y < h; y++) {
        const gy = y / step;
        const y0 = Math.floor(gy);
        const fy = gy - y0;
        for (let x = 0; x < w; x++) {
          const gx = x / step;
          const x0 = Math.floor(gx);
          const fx = gx - x0;
          const i00 = y0 * gw + x0;
          const lerp2 = (a: Float32Array) => (a[i00] * (1 - fx) + a[i00 + 1] * fx) * (1 - fy) + (a[i00 + gw] * (1 - fx) + a[i00 + gw + 1] * fx) * fy;
          const sx = Math.min(w - 1, Math.max(0, Math.round(x + lerp2(dx))));
          const sy = Math.min(h - 1, Math.max(0, Math.round(y + lerp2(dy))));
          const si = (sy * w + sx) * 4;
          const oi = (y * w + x) * 4;
          od[oi] = sd[si];
          od[oi + 1] = sd[si + 1];
          od[oi + 2] = sd[si + 2];
          od[oi + 3] = sd[si + 3];
        }
      }
      ctx.putImageData(out, 0, 0);
      return;
    }
    case 'linearWipe': {
      const c = Math.min(100, Math.max(0, fxNum(e, 'completion', pc))) / 100;
      if (c <= 0) return;
      const feather = fxNum(e, 'feather', pc) * s;
      // 90 degrees wipes from the left, as After Effects' Linear Wipe does.
      const a = ((fxNum(e, 'angle', pc) - 90) * Math.PI) / 180;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const half = (Math.abs(ux) * w + Math.abs(uy) * h) / 2;
      const cx = w / 2;
      const cy = h / 2;
      const from = -half - feather;
      const at = from + (2 * half + 2 * feather) * c;
      wipeMask(t, w, h, (m) => {
        const g = m.createLinearGradient(cx + ux * from, cy + uy * from, cx + ux * (half + feather), cy + uy * (half + feather));
        const total = 2 * half + 2 * feather;
        const p = (at - from) / total;
        const f = feather / total;
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(Math.max(0, Math.min(1, p - f)), 'rgba(0,0,0,1)');
        g.addColorStop(Math.max(0, Math.min(1, p)), 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        m.fillStyle = g;
        m.fillRect(0, 0, w, h);
      });
      return;
    }
    case 'radialWipe': {
      const c = Math.min(100, Math.max(0, fxNum(e, 'completion', pc))) / 100;
      if (c <= 0) return;
      const [cx, cy] = fxVec(e, 'center', pc).map((v) => v * s);
      const start = ((fxNum(e, 'startAngle', pc) - 90) * Math.PI) / 180;
      const dir = fxStr(e, 'direction', pc);
      const sweep = c * Math.PI * 2;
      wipeMask(t, w, h, (m) => {
        m.fillStyle = '#000';
        m.beginPath();
        m.moveTo(cx, cy);
        const r = Math.hypot(w, h) * 2;
        if (dir === 'both') m.arc(cx, cy, r, start - sweep / 2, start + sweep / 2);
        else if (dir === 'ccw') m.arc(cx, cy, r, start - sweep, start);
        else m.arc(cx, cy, r, start, start + sweep);
        m.closePath();
        m.fill();
      });
      return;
    }
    case 'venetianBlinds': {
      const c = Math.min(100, Math.max(0, fxNum(e, 'completion', pc))) / 100;
      if (c <= 0) return;
      const width = Math.max(1, fxNum(e, 'width', pc) * s);
      const a = (fxNum(e, 'direction', pc) * Math.PI) / 180;
      wipeMask(t, w, h, (m) => {
        m.translate(w / 2, h / 2);
        m.rotate(a);
        m.fillStyle = '#000';
        const R = Math.hypot(w, h);
        for (let y = -R; y < R; y += width) m.fillRect(-R, y, 2 * R, width * c);
      });
      return;
    }
    case 'mosaic': {
      const bx = Math.max(1, Math.round(fxNum(e, 'horizontal', pc)));
      const by = Math.max(1, Math.round(fxNum(e, 'vertical', pc)));
      const small = makeCanvas(bx, by);
      if (!small) return;
      small.ctx.imageSmoothingEnabled = true;
      small.ctx.drawImage(t.canvas as CanvasImageSource, 0, 0, bx, by);
      reset(ctx);
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small.canvas as CanvasImageSource, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      return;
    }
    case 'chromaticAberration': {
      const amount = fxNum(e, 'amount', pc) * s;
      if (Math.abs(amount) < 0.3) return;
      const a = (fxNum(e, 'angle', pc) * Math.PI) / 180;
      const ox = Math.round(Math.cos(a) * amount);
      const oy = Math.round(Math.sin(a) * amount);
      const src = ctx.getImageData(0, 0, w, h);
      const out = ctx.createImageData(w, h);
      const sd = src.data;
      const od = out.data;
      const at = (x: number, y: number) => (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          const r = at(x - ox, y - oy);
          const b = at(x + ox, y + oy);
          od[o] = sd[r];
          od[o + 1] = sd[o + 1];
          od[o + 2] = sd[b + 2];
          od[o + 3] = Math.max(sd[r + 3], sd[o + 3], sd[b + 3]);
        }
      ctx.putImageData(out, 0, 0);
      return;
    }
    case 'stroke': {
      // An outline round what the layer shows: its shape grown in every direction, coloured, behind it.
      const size = fxNum(e, 'size', pc) * s;
      if (size <= 0.2) return;
      const o = makeCanvas(w, h);
      if (!o) return;
      const n = 24;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        o.ctx.drawImage(t.canvas as CanvasImageSource, Math.cos(a) * size, Math.sin(a) * size);
      }
      o.ctx.globalCompositeOperation = 'source-in';
      o.ctx.fillStyle = cssColor(fxStr(e, 'color', pc));
      o.ctx.fillRect(0, 0, w, h);
      reset(ctx);
      ctx.globalCompositeOperation = 'destination-over';
      ctx.drawImage(o.canvas as CanvasImageSource, 0, 0);
      reset(ctx);
      return;
    }
    case 'echo':
    case 'posterizeTime':
      return;
  }
};

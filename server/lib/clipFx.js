/**
 * Video edit's clip effects, one copy of the numbers for the preview
 * (services/*.ts import this file) and the MP4 (server/lib/videoExport.js):
 *
 * - speed ramp: the clip's speed changing over its time (slow in the middle,
 *   fast then slow…), as steps short enough to look smooth;
 * - green screen: a colour taken out (made see-through) and its spill
 *   greyed, as one straight colour matrix, so the preview's SVG filter and
 *   ffmpeg's geq give the same pixels;
 * - glitch: short bursts where the colours split sideways, with grain and a
 *   flicker, at times picked the same way every time;
 * - motion blur: how many frames are blended;
 * - camera shake: keyframes that move and turn the picture a little, as a
 *   hand-held camera, an earthquake or one hit;
 * - split screen: the zoom, place and crop that make a clip fill one part of
 *   the frame (a half, a third, a quarter);
 * - 3D tilt: a picture turned in depth (tiltX forward/back, tiltY sideways)
 *   seen with a camera this far away, as CSS's perspective() draws it.
 */

const finite = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const n6 = (v) => String(Math.round(v * 1e6) / 1e6);

/* ---------- speed ramp ---------- */

/** How short a step of a changing speed is, seconds of the clip's time. */
export const RAMP_STEP = 1 / 15;

/** A ramp from a request or a project: points {t (seconds into the clip), v (speed 0.1–8)} in time order; null with fewer than two or all the same. */
export const cleanRamp = (raw) => {
  if (!Array.isArray(raw)) return null;
  const points = raw
    .filter((p) => p && Number.isFinite(p.t) && Number.isFinite(p.v))
    .map((p) => ({ t: Math.round(Math.max(0, p.t) * 1000) / 1000, v: Math.round(within(p.v, 0.1, 8) * 1000) / 1000 }))
    .sort((a, b) => a.t - b.t)
    .filter((p, n, all) => n === 0 || p.t - all[n - 1].t > 0.01)
    .slice(0, 40);
  return points.length >= 2 && points.some((p) => p.v !== points[0].v) ? points : null;
};

/** The ramp's speed at `t` seconds into the clip: straight from point to point, held outside them. */
export const rampSpeedAt = (ramp, t) => {
  if (!ramp?.length) return 1;
  if (t <= ramp[0].t) return ramp[0].v;
  const last = ramp[ramp.length - 1];
  if (t >= last.t) return last.v;
  for (let k = 1; k < ramp.length; k++) {
    const a = ramp[k - 1];
    const b = ramp[k];
    if (t < b.t) return a.v + ((b.v - a.v) * (t - a.t)) / Math.max(1e-6, b.t - a.t);
  }
  return last.v;
};

/**
 * The ramp over a clip `length` seconds long as steps of one speed each:
 * {u0, u1 (clip time), s0 (its file's time at u0, from the in point), v}.
 * A changing stretch is cut into RAMP_STEP steps at their middle's speed; a
 * steady one is one step.
 */
export const rampSteps = (ramp, length) => {
  const steps = [];
  const cuts = new Set([0, length]);
  for (const p of ramp ?? []) if (p.t > 0 && p.t < length) cuts.add(p.t);
  const edges = [...cuts].sort((a, b) => a - b);
  let s = 0;
  for (let k = 0; k + 1 < edges.length; k++) {
    const a = edges[k];
    const b = edges[k + 1];
    const steady = Math.abs(rampSpeedAt(ramp, a + 1e-6) - rampSpeedAt(ramp, b - 1e-6)) < 1e-4;
    const n = steady ? 1 : Math.max(1, Math.ceil((b - a) / RAMP_STEP));
    for (let i = 0; i < n; i++) {
      const u0 = a + ((b - a) * i) / n;
      const u1 = a + ((b - a) * (i + 1)) / n;
      const v = rampSpeedAt(ramp, (u0 + u1) / 2);
      const last = steps[steps.length - 1];
      if (last && Math.abs(last.v - v) < 1e-4) last.u1 = u1;
      else steps.push({ u0, u1, s0: s, v });
      s += (u1 - u0) * v;
    }
  }
  return steps;
};

/** Its file's time (seconds after the in point) at clip time `u`. */
export const rampSource = (steps, u) => {
  if (!steps.length) return u;
  const step = steps.find((p) => u < p.u1) ?? steps[steps.length - 1];
  return step.s0 + (Math.max(step.u0, u) - step.u0) * step.v;
};

/** The clip time at which its file reaches `s` seconds after the in point (the other way round). */
export const rampOutput = (steps, s) => {
  if (!steps.length) return s;
  const step = steps.find((p) => s < p.s0 + (p.u1 - p.u0) * p.v) ?? steps[steps.length - 1];
  return step.u0 + (s - step.s0) / step.v;
};

/**
 * ffmpeg's setpts for a ramped clip whose filters start `from0` seconds into
 * it (the file read from rampSource(from0)): each frame's file time to its
 * time on the clip, from from0.
 */
export const rampSetpts = (steps, from0) => {
  const s0 = rampSource(steps, from0);
  const T = `(${n6(s0)}+(PTS-STARTPTS)*TB)`;
  let expr = '';
  const parts = steps.filter((p) => p.s0 + (p.u1 - p.u0) * p.v > s0 - 1e-9);
  for (let k = parts.length - 1; k >= 0; k--) {
    const p = parts[k];
    const here = `(${n6(p.u0 - from0)}+(${T}-${n6(p.s0)})/${n6(p.v)})`;
    expr = k === parts.length - 1 ? here : `if(lt(${T},${n6(p.s0 + (p.u1 - p.u0) * p.v)}),${here},${expr})`;
  }
  return `setpts='(${expr || `${T}-${n6(s0)}`})/TB'`;
};

/** A ramp made to play exactly `length` seconds of its file in `length` seconds (V1, which never moves): every speed scaled by the same share. */
export const fitRamp = (ramp, length) => {
  const steps = rampSteps(ramp, length);
  const played = steps.reduce((sum, p) => sum + (p.u1 - p.u0) * p.v, 0);
  const k = played > 0 ? length / played : 1;
  return ramp.map((p) => ({ t: p.t, v: p.v * k }));
};

/** Ready-made ramps over a clip `length` long. */
export const RAMP_PRESETS = [
  { id: 'slowMiddle', label: 'Slow in the middle', points: (L) => [{ t: 0, v: 1 }, { t: L * 0.35, v: 1 }, { t: L * 0.45, v: 0.3 }, { t: L * 0.6, v: 0.3 }, { t: L * 0.7, v: 1 }] },
  { id: 'fastSlowFast', label: 'Fast, slow, fast', points: (L) => [{ t: 0, v: 3 }, { t: L * 0.3, v: 3 }, { t: L * 0.42, v: 0.4 }, { t: L * 0.58, v: 0.4 }, { t: L * 0.7, v: 3 }] },
  { id: 'speedUp', label: 'Speed up', points: (L) => [{ t: 0, v: 1 }, { t: L, v: 4 }] },
  { id: 'slowDown', label: 'Slow down', points: (L) => [{ t: 0, v: 2 }, { t: L, v: 0.35 }] },
  { id: 'hitPause', label: 'Hit and hold', points: (L) => [{ t: 0, v: 1 }, { t: L * 0.5, v: 1 }, { t: L * 0.52, v: 0.15 }, { t: L * 0.75, v: 0.15 }, { t: L * 0.8, v: 1 }] },
];

/* ---------- green screen ---------- */

const hexRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const n = m ? parseInt(m[1], 16) : 0x00ff00;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
};

/** A key from a request or a project: colour, strength 0–1, spill 0–1; null with none. */
export const cleanChroma = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const color = /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color.toLowerCase() : '#00ff00';
  return { color, strength: within(finite(raw.strength, 0.5), 0, 1), spill: within(finite(raw.spill, 0.5), 0, 1) };
};

/**
 * The key as one colour matrix on 0–1 colours: how much of the key colour a
 * pixel has (d = w·rgb, w the key colour less its own grey) makes it clear
 * (alpha = 1 + g·th − g·d, held 0–1), and that much of the key colour is
 * taken back out of it (spill). `rgb` rows are [r, g, b, offset] for the new
 * r, g, b; `alpha` the same for its alpha.
 */
export const chromaMatrix = (key) => {
  const k = hexRgb(key.color);
  const grey = (k[0] + k[1] + k[2]) / 3;
  let w = k.map((c) => c - grey);
  const len = Math.hypot(...w) || 1;
  w = w.map((c) => c / len);
  // Strength: how far from the key a colour may be and still go (threshold), and how soft its edge is (gain).
  const th = 0.42 - 0.34 * key.strength;
  const g = 3 + 9 * key.strength;
  // Spill: the key's own channel pulled toward the mean of the other two (grey and skin barely move; a green fringe goes grey).
  const sp = key.spill;
  const main = w.indexOf(Math.max(...w));
  const rgb = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i !== main ? (i === j ? 1 : 0) : j === main ? 1 - sp : sp / 2)).concat(0));
  const alpha = [-g * w[0], -g * w[1], -g * w[2], 1 + g * th];
  return { rgb, alpha };
};

/**
 * The matrix as an SVG feColorMatrix's 20 values (rows r, g, b, a; columns r,
 * g, b, a, offset). Its alpha's constant rides on the pixel's own alpha, so
 * the clear edge round the picture stays clear (an opaque pixel gets the same
 * sum as ffmpeg's).
 */
export const chromaSvgValues = (m) =>
  [...m.rgb.map((r) => [r[0], r[1], r[2], 0, r[3]]), [m.alpha[0], m.alpha[1], m.alpha[2], m.alpha[3], 0]].flat().map((v) => n6(v)).join(' ');

/** The matrix as ffmpeg's geq on rgba (0–255): the same sums, held 0–255. */
export const chromaGeq = (m) => {
  const row = (r) => `clip(${n6(r[0])}*r(X,Y)+${n6(r[1])}*g(X,Y)+${n6(r[2])}*b(X,Y)+${n6(r[3] * 255)},0,255)`;
  const a = `clip(${n6(m.alpha[0])}*r(X,Y)+${n6(m.alpha[1])}*g(X,Y)+${n6(m.alpha[2])}*b(X,Y)+${n6(m.alpha[3] * 255)},0,255)*alpha(X,Y)/255`;
  return `geq=r='${row(m.rgb[0])}':g='${row(m.rgb[1])}':b='${row(m.rgb[2])}':a='${a}'`.replace(/\+-/g, '-');
};

/** One pixel (0–1 rgb) through the matrix: its colour and alpha, as both draw it. */
export const chromaPixel = (m, [r, g, b]) => {
  const c = (row) => within(row[0] * r + row[1] * g + row[2] * b + row[3], 0, 1);
  return { rgb: m.rgb.map(c), alpha: c(m.alpha) };
};

/* ---------- glitch ---------- */

/** A glitch from a request or a project: amount 0–1, a burst about every `every` seconds, its own seed; null with none. */
export const cleanGlitch = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  return { amount: within(finite(raw.amount, 0.5), 0.05, 1), every: within(finite(raw.every, 1.2), 0.2, 10), seed: Math.round(within(finite(raw.seed, 1), 0, 1e6)) };
};

const rand = (seed) => {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
};

/** The bursts over a clip `length` long: {a, b (seconds into the clip), shift (share of the frame's width, + red right)}. */
export const glitchBursts = (glitch, length) => {
  if (!glitch) return [];
  const next = rand(glitch.seed + 1);
  const out = [];
  let t = glitch.every * (0.3 + 0.5 * next());
  while (t < length && out.length < 400) {
    const d = 0.08 + 0.12 * next();
    const shift = (next() < 0.5 ? -1 : 1) * glitch.amount * (0.008 + 0.022 * next());
    out.push({ a: Math.round(t * 1000) / 1000, b: Math.round(Math.min(length, t + d) * 1000) / 1000, shift: Math.round(shift * 1e5) / 1e5 });
    t += glitch.every * (0.6 + 0.8 * next());
  }
  return out;
};

/** The burst at `t`, or null. */
export const glitchAt = (bursts, t) => bursts.find((g) => t >= g.a && t < g.b) ?? null;

/** ffmpeg filters for the bursts on a layer `width` wide whose filter time is 0 at `from0` seconds into the clip. */
export const glitchFilters = (bursts, from0, width, amount) =>
  bursts
    .filter((g) => g.b > from0)
    .flatMap((g) => {
      const on = `enable='between(t,${n6(Math.max(0, g.a - from0))},${n6(g.b - from0)})'`;
      const px = Math.max(1, Math.round(Math.abs(g.shift) * width));
      const sign = g.shift >= 0 ? 1 : -1;
      return [`rgbashift=rh=${sign * px}:bh=${-sign * px}:edge=smear:${on}`, `noise=alls=${Math.round(10 + 30 * amount)}:allf=t:${on}`, `eq=brightness=${n6(0.06 * amount)}:${on}`];
    });

/* ---------- motion blur ---------- */

/** How many frames motion blur blends (2–9) for an amount 0–1; 0 with none. */
export const blurFrames = (amount) => (finite(amount, 0) > 0 ? Math.round(2 + 7 * within(amount, 0, 1)) : 0);

/* ---------- camera shake ---------- */

export const SHAKE_KINDS = [
  { id: 'handheld', label: 'Hand-held', hint: 'A slow, gentle drift as a camera held by hand.', rate: 2.2, move: 0.006, turn: 0.35 },
  { id: 'walk', label: 'Walking', hint: 'A camera carried by someone walking: a bob up and down.', rate: 3.5, move: 0.012, turn: 0.6 },
  { id: 'earthquake', label: 'Earthquake', hint: 'Fast, strong shaking.', rate: 14, move: 0.03, turn: 1.6 },
  { id: 'impact', label: 'Impact', hint: 'One hit: a hard jolt that settles in half a second.', rate: 16, move: 0.04, turn: 2.2 },
];

/**
 * Shake as keyframes from `t0` to `t1` (seconds, the keys' own clock): x and
 * y offsets (shares of the frame) and turn (degrees) around `base`, made of
 * two slow waves and a fast one so it never loops; `strength` 0–2 scales it.
 * An impact dies away over half a second. At most 200 keys each.
 */
export const shakeKeys = (kindId, t0, t1, strength = 1, seed = 1, base = { x: 0, y: 0, rotation: 0 }) => {
  const kind = SHAKE_KINDS.find((k) => k.id === kindId) ?? SHAKE_KINDS[0];
  const span = Math.max(0.05, t1 - t0);
  const impact = kind.id === 'impact';
  const len = impact ? Math.min(span, 0.6) : span;
  const per = Math.min(kind.rate * 2.2, 199 / len);
  const count = Math.max(2, Math.ceil(len * per));
  const next = rand(seed + 7);
  const ph = [0, 1, 2, 3, 4, 5].map(() => next() * Math.PI * 2);
  const s = within(finite(strength, 1), 0, 2);
  const x = [];
  const y = [];
  const rotation = [];
  for (let i = 0; i <= count; i++) {
    const u = (i / count) * len;
    const t = Math.round((t0 + u) * 1000) / 1000;
    const fade = impact ? Math.exp(-u * 7) : i === 0 || i === count ? 0 : 1;
    const w = (f, p) => Math.sin(u * kind.rate * f * Math.PI * 2 + p);
    const nx = (0.6 * w(1, ph[0]) + 0.3 * w(1.7, ph[1]) + 0.15 * w(4.3, ph[2])) * fade * s;
    const ny = (0.6 * w(1.13, ph[3]) + 0.3 * w(2.1, ph[4]) + 0.15 * w(3.7, ph[5])) * fade * s;
    const nr = (0.7 * w(0.9, ph[2]) + 0.3 * w(2.6, ph[0])) * fade * s;
    x.push({ t, v: Math.round((base.x + nx * kind.move) * 1e5) / 1e5, e: 'inOut' });
    y.push({ t, v: Math.round((base.y + ny * kind.move) * 1e5) / 1e5, e: 'inOut' });
    rotation.push({ t, v: Math.round((base.rotation + nr * kind.turn) * 1000) / 1000, e: 'inOut' });
  }
  return { x, y, rotation };
};

/* ---------- a look's window ---------- */

/** The window's mask in its own box, `n` × `n` (0–255, 255 the look in full): a rectangle, an oval or a drawn shape, fading in from its edge by `soft`. */
export const windowMask = ({ shape = 'rect', soft = 0, path = [], w = 1, h = 1 }, n = 256) => {
  const out = new Uint8Array(n * n);
  const fade = Math.max(soft, 2 / n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n;
      const v = (y + 0.5) / n;
      let inside;
      if (shape === 'draw') {
        // How far in from the nearest side, in halves of the box; outside the shape, none.
        let odd = false;
        let near = Infinity;
        for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
          const [ax, ay] = path[j];
          const [bx, by] = path[i];
          if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) odd = !odd;
          // Distances in the frame's own shape, so the fade is as wide across as down.
          const dx = (bx - ax) * w;
          const dy = (by - ay) * h;
          const px = (u - ax) * w;
          const py = (v - ay) * h;
          const t = within((px * dx + py * dy) / (dx * dx + dy * dy || 1), 0, 1);
          near = Math.min(near, Math.hypot(px - t * dx, py - t * dy));
        }
        inside = odd ? near / (Math.min(w, h) / 2) : 0;
      } else {
        const dx = Math.abs(u - 0.5) * 2;
        const dy = Math.abs(v - 0.5) * 2;
        inside = 1 - (shape === 'oval' ? Math.hypot(dx, dy) : Math.max(dx, dy));
      }
      out[y * n + x] = Math.round(255 * within(inside / fade, 0, 1));
    }
  }
  return out;
};

/* ---------- split screen ---------- */

export const SPLIT_SLOTS = [
  { id: 'top', label: 'Top half', r: [0, 0, 1, 0.5] },
  { id: 'bottom', label: 'Bottom half', r: [0, 0.5, 1, 0.5] },
  { id: 'left', label: 'Left half', r: [0, 0, 0.5, 1] },
  { id: 'right', label: 'Right half', r: [0.5, 0, 0.5, 1] },
  { id: 'top3', label: 'Top third', r: [0, 0, 1, 1 / 3] },
  { id: 'middle3', label: 'Middle third', r: [0, 1 / 3, 1, 1 / 3] },
  { id: 'bottom3', label: 'Bottom third', r: [0, 2 / 3, 1, 1 / 3] },
  { id: 'topLeft', label: 'Top left', r: [0, 0, 0.5, 0.5] },
  { id: 'topRight', label: 'Top right', r: [0.5, 0, 0.5, 0.5] },
  { id: 'bottomLeft', label: 'Bottom left', r: [0, 0.5, 0.5, 0.5] },
  { id: 'bottomRight', label: 'Bottom right', r: [0.5, 0.5, 0.5, 0.5] },
];

/**
 * A clip of `clipAspect` (width ÷ height) filling slot `slotId` of a frame of
 * `frameAspect`: its picture cut at its sides (or top and bottom) to the
 * slot's shape and grown to fill it, its middle on the slot's. A shape that
 * needs more than 45 % off a side fills as far as that allows.
 */
export const splitPlace = (slotId, clipAspect, frameAspect) => {
  const slot = SPLIT_SLOTS.find((s) => s.id === slotId) ?? SPLIT_SLOTS[0];
  const [sx, sy, sw, sh] = slot.r;
  // Fitted in the frame: its size in frame heights.
  const fitW = Math.min(frameAspect, clipAspect);
  const fitH = fitW / clipAspect;
  const want = (sw * frameAspect) / sh;
  let crop = { left: 0, right: 0, top: 0, bottom: 0 };
  let zoom;
  if (clipAspect > want) {
    const cut = Math.min(0.45, (1 - want / clipAspect) / 2);
    crop = { ...crop, left: cut, right: cut };
    zoom = Math.max(sh / fitH, (sw * frameAspect) / (fitW * (1 - 2 * cut)));
  } else {
    const cut = Math.min(0.45, (1 - clipAspect / want) / 2);
    crop = { ...crop, top: cut, bottom: cut };
    zoom = Math.max((sw * frameAspect) / fitW, sh / (fitH * (1 - 2 * cut)));
  }
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  return {
    transform: { zoom: r4(within(zoom, 0.05, 8)), x: r4(sx + sw / 2 - 0.5), y: r4(sy + sh / 2 - 0.5), rotation: 0 },
    crop: { left: r4(crop.left), right: r4(crop.right), top: r4(crop.top), bottom: r4(crop.bottom) },
  };
};

/* ---------- 3D tilt ---------- */

/** How far the camera is from a tilted picture, in frame heights (CSS perspective(), the MP4's corners). */
export const TILT_DEPTH = 1.6;

/**
 * Where a point (x, y pixels from the picture's middle) lands once turned
 * tiltX degrees about its across line and tiltY about its up line, then seen
 * from `depth` pixels away: CSS's perspective(depth) rotateY(tiltY) rotateX(tiltX).
 */
export const tiltPoint = (x, y, tiltX, tiltY, depth) => {
  const a = (tiltX * Math.PI) / 180;
  const b = (tiltY * Math.PI) / 180;
  const y1 = y * Math.cos(a);
  const z1 = y * Math.sin(a);
  const x2 = x * Math.cos(b) + z1 * Math.sin(b);
  const z2 = -x * Math.sin(b) + z1 * Math.cos(b);
  const k = depth / Math.max(1e-3, depth - z2);
  return { x: x2 * k, y: y1 * k };
};

/** The same as ffmpeg expressions: `X`, `Y`, `A`, `B` (radians) and `D` are expressions. */
export const tiltExpr = (X, Y, A, B, D) => {
  const z1 = `(${Y})*sin(${A})`;
  const z2 = `(-(${X})*sin(${B})+${z1}*cos(${B}))`;
  const k = `((${D})/max(0.001,(${D})-${z2}))`;
  return { x: `((${X})*cos(${B})+${z1}*sin(${B}))*${k}`, y: `(${Y})*cos(${A})*${k}` };
};

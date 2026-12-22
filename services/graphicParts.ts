/*
 * Copy animation, the picture sums: a graphic (a lower third, a title card)
 * told apart from the video behind it, from frames of the reference alone.
 * What stays put while the graphic is up, and was not there before nor after,
 * is the graphic; its flat stretches of colour are its bars, lines, discs,
 * rings and frames, and what is left is a logo or a picture. Each is then
 * followed frame by frame by its own colour, so a bar passing behind a title
 * is never taken for the title moving. Nothing here reads a file or a video:
 * services/graphicScan.ts hands it the frames.
 */

export type Rgb = [number, number, number];
/** A frame's pixels, RGBA. */
export interface Raster {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}
/** A box in pixels: from x0, y0 up to (not with) x1, y1. */
export interface PxBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type PartForm = 'rect' | 'ellipse' | 'ring' | 'frame' | 'picture';
export interface FoundPart {
  form: PartForm;
  box: PxBox;
  color: Rgb;
  /** Its pixels, holes filled (a ring's and a frame's are not). */
  mask: Uint8Array;
  /** A rect's corner radius, pixels. */
  round: number;
  /** A ring's or a frame's line, pixels. */
  stroke: number;
  /** 0 the lowest. */
  z: number;
}

const far = (d: Uint8ClampedArray, i: number, c: ArrayLike<number>) => Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]);
const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
export const colourGap = (a: Rgb, b: Rgb) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
export const boxArea = (b: PxBox) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const growBox = (b: PxBox, x: number, y: number, w: number, h: number): PxBox => ({ x0: Math.max(0, Math.floor(b.x0 - x)), y0: Math.max(0, Math.floor(b.y0 - y)), x1: Math.min(w, Math.ceil(b.x1 + x)), y1: Math.min(h, Math.ceil(b.y1 + y)) });
const meets = (a: PxBox, b: PxBox) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const joined = (a: PxBox, b: PxBox): PxBox => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

/** The middle frame of several (each pixel's mean), which pixels hardly change across them, and by how much each did. */
export const settle = (frames: Raster[], wobble = 34): { still: Raster; stable: Uint8Array; moved: Uint8Array } => {
  const { w, h } = frames[0];
  const data = new Uint8ClampedArray(w * h * 4);
  const stable = new Uint8Array(w * h);
  const moved = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    let ok = true;
    for (let c = 0; c < 3; c++) {
      let lo = 255;
      let hi = 0;
      let sum = 0;
      for (const f of frames) {
        const v = f.data[p * 4 + c];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
        sum += v;
      }
      if (hi - lo > wobble) ok = false;
      if (hi - lo > moved[p]) moved[p] = hi - lo;
      data[p * 4 + c] = Math.round(sum / frames.length);
    }
    data[p * 4 + 3] = 255;
    stable[p] = ok ? 1 : 0;
  }
  return { still: { w, h, data }, stable, moved };
};

interface Blob {
  px: number[];
  box: PxBox;
  color: Rgb;
}

/** Runs of one colour among the pixels `on` allows, grown from flat spots (never from the soft edge between two colours). */
const flatBlobs = (r: Raster, on: Uint8Array, least: number): { blobs: Blob[]; owner: Int32Array } => {
  const { w, h, data } = r;
  const owner = new Int32Array(w * h).fill(-1);
  const blobs: Blob[] = [];
  const step = (p: number, q: number) => Math.abs(data[p * 4] - data[q * 4]) + Math.abs(data[p * 4 + 1] - data[q * 4 + 1]) + Math.abs(data[p * 4 + 2] - data[q * 4 + 2]);
  const flat = (p: number) => {
    const x = p % w;
    if (x === 0 || x === w - 1 || p < w || p >= w * (h - 1)) return false;
    return on[p - 1] && on[p + 1] && on[p - w] && on[p + w] && step(p, p + 1) <= 24 && step(p, p + w) <= 24;
  };
  // A thin line has no flat middle: seeds with a like neighbour each side along one way do too.
  const along = (p: number) => {
    const x = p % w;
    if (x === 0 || x === w - 1 || p < w || p >= w * (h - 1)) return false;
    const like = (q: number) => on[q] && step(p, q) <= 18;
    return (like(p - 1) && like(p + 1)) || (like(p - w) && like(p + w));
  };
  for (const pass of [flat, along])
    for (let s = 0; s < w * h; s++) {
      if (!on[s] || owner[s] >= 0 || !pass(s)) continue;
      const id = blobs.length;
      const px = [s];
      owner[s] = id;
      const sum = [data[s * 4], data[s * 4 + 1], data[s * 4 + 2]];
      const mean: Rgb = [sum[0], sum[1], sum[2]];
      const box: PxBox = { x0: w, y0: h, x1: 0, y1: 0 };
      for (let k = 0; k < px.length; k++) {
        const p = px[k];
        const x = p % w;
        const y = (p - x) / w;
        if (x < box.x0) box.x0 = x;
        if (x + 1 > box.x1) box.x1 = x + 1;
        if (y < box.y0) box.y0 = y;
        if (y + 1 > box.y1) box.y1 = y + 1;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
          if (q < 0 || !on[q] || owner[q] >= 0) continue;
          const j = q * 4;
          if (far(data, j, mean) > 66) continue;
          if (step(p, q) > 42) continue;
          owner[q] = id;
          px.push(q);
          for (let c = 0; c < 3; c++) {
            sum[c] += data[j + c];
            mean[c] = sum[c] / px.length;
          }
        }
      }
      blobs.push({ px, box, color: [Math.round(mean[0]), Math.round(mean[1]), Math.round(mean[2])] });
    }
  return { blobs: blobs.map((b) => (b.px.length >= least ? b : { ...b, px: [] })), owner };
};

/** A mask's holes (what its outside cannot reach within its box) filled in. */
export const filled = (mask: Uint8Array, box: PxBox, w: number): Uint8Array => {
  const bw = box.x1 - box.x0 + 2;
  const bh = box.y1 - box.y0 + 2;
  const out = new Uint8Array(bw * bh);
  const at = (x: number, y: number) => (x < 1 || y < 1 || x > bw - 2 || y > bh - 2 ? 0 : mask[(y - 1 + box.y0) * w + (x - 1 + box.x0)]);
  const stack = [0];
  out[0] = 1;
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % bw;
    const y = (p - x) / bw;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= bw || ny >= bh || out[ny * bw + nx] || at(nx, ny)) continue;
      out[ny * bw + nx] = 1;
      stack.push(ny * bw + nx);
    }
  }
  const whole = new Uint8Array(mask.length);
  for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) if (!out[y * bw + x]) whole[(y - 1 + box.y0) * w + (x - 1 + box.x0)] = 1;
  return whole;
};

/** How well a form explains a mask (`over`: pixels hidden under something else, which count for it either way). */
const agreement = (mask: Uint8Array, over: Uint8Array, box: PxBox, w: number, inside: (x: number, y: number) => boolean) => {
  let both = 0;
  let any = 0;
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      const p = y * w + x;
      if (!mask[p] && over[p]) continue;
      const a = mask[p] === 1;
      const b = inside(x + 0.5, y + 0.5);
      if (a || b) any++;
      if (a && b) both++;
    }
  return any ? both / any : 0;
};
const inEllipse = (b: PxBox, inset = 0) => {
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  const rx = Math.max(0.5, (b.x1 - b.x0) / 2 - inset);
  const ry = Math.max(0.5, (b.y1 - b.y0) / 2 - inset);
  return (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
};
const inRound = (b: PxBox, r: number) => (x: number, y: number) => {
  const dx = Math.max(b.x0 + r - x, x - (b.x1 - r), 0);
  const dy = Math.max(b.y0 + r - y, y - (b.y1 - r), 0);
  return dx * dx + dy * dy <= r * r + 0.01;
};
/** A pixel or so of soft edge is not a miss: how much agreement a form this size must have. */
const enough = (box: PxBox) => {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  return Math.max(0.62, 0.95 - (1.1 * (w + h)) / Math.max(1, w * h));
};

/** What form a mask is: a (round-cornered) box, an oval, or either drawn as a line; null for anything else. */
const formOf = (own: Uint8Array, whole: Uint8Array, over: Uint8Array, box: PxBox, w: number): { form: PartForm; round: number; stroke: number } | null => {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  let a = 0;
  let full = 0;
  let covered = 0;
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) {
      const p = y * w + x;
      a += own[p];
      full += whole[p];
      if (!whole[p] && over[p]) covered++;
    }
  // A line round nothing: hollow through its middle, not just where letters sit.
  if (bw >= 8 && bh >= 8) {
    let hollow = 0;
    let middle = 0;
    for (let y = Math.round(box.y0 + bh * 0.25); y < box.y1 - bh * 0.25; y++)
      for (let x = Math.round(box.x0 + bw * 0.25); x < box.x1 - bw * 0.25; x++) {
        middle++;
        if (!own[y * w + x]) hollow++;
      }
    if (middle && hollow / middle > 0.94 && a > (bw + bh) * 0.7) {
      const s = bw + bh;
      // Area of a line `t` wide along the inside of the form's edge, solved for t.
      const solve = (k: number) => Math.max(1, (s - Math.sqrt(Math.max(0, s * s - (4 * a) / k))) / 4);
      const te = solve(Math.PI / 4);
      const tr = solve(1);
      const oval = inEllipse(box);
      const ovalIn = inEllipse(box, te);
      const e = agreement(own, over, box, w, (x, y) => oval(x, y) && !ovalIn(x, y));
      const r = agreement(own, over, box, w, (x, y) => !(x > box.x0 + tr && x < box.x1 - tr && y > box.y0 + tr && y < box.y1 - tr));
      if (Math.max(e, r) > 0.5) return e >= r ? { form: 'ring', round: 0, stroke: te } : { form: 'frame', round: 0, stroke: tr };
      return null;
    }
  }
  const need = enough(box);
  // The corners missing from a box give its radius.
  const missing = Math.max(0, bw * bh - full - covered);
  const round = Math.min(Math.min(bw, bh) / 2, Math.sqrt(missing / (4 - Math.PI)));
  const oval = bw >= 5 && bh >= 5 ? agreement(whole, over, box, w, inEllipse(box)) : 0;
  const plain = agreement(whole, over, box, w, inRound(box, round < 1.5 ? 0 : round));
  if (oval >= need && oval > plain + 0.004) return { form: 'ellipse', round: 0, stroke: 0 };
  if (plain >= need) return { form: 'rect', round: round < 1.5 ? 0 : round, stroke: 0 };
  return null;
};

export interface PartsInput {
  /** The frame with the graphic settled, and which pixels hold still while it is up. */
  still: Raster;
  stable: Uint8Array;
  moved: Uint8Array;
  /** The shot just before and just after it, when the video has one. */
  before: Raster | null;
  after: Raster | null;
  /** The texts on it (their tight boxes): their letters are not parts. */
  texts: { box: PxBox }[];
  /** A spot the user drew: only there, and with a gentler eye. */
  only?: PxBox;
}

/**
 * The graphic's parts in its settled frame, lowest first. Text is left out
 * (it is read elsewhere). At most 14: past that it is the shot, not a graphic.
 */
export const findParts = ({ still, stable, moved, before, after, texts, only }: PartsInput): FoundPart[] => {
  if (!before && !after) return [];
  const { w, h, data } = still;
  const n = w * h;
  const on = new Uint8Array(n);
  const unlike = only ? 34 : 60;
  for (let p = 0; p < n; p++) {
    if (only && !(p % w >= only.x0 && p % w < only.x1 && p >= only.y0 * w && p < only.y1 * w)) continue;
    const i = p * 4;
    if (stable[p] && (!before || apart(data, before.data, i) > unlike) && (!after || apart(data, after.data, i) > unlike)) on[p] = 1;
  }
  const inText = (b: PxBox) =>
    texts.some(({ box: t }) => {
      const th = t.y1 - t.y0;
      const g = growBox(t, th * 0.25, th * 0.3, w, h);
      return b.x0 >= g.x0 && b.x1 <= g.x1 && b.y0 >= g.y0 && b.y1 <= g.y1;
    });
  const least = Math.max(8, Math.round(n * 0.00006));
  const { blobs, owner } = flatBlobs(still, on, least);
  /** A drawn thing holds quite still and has a sharp edge; a patch of the shot drifts, and ends nowhere in particular. */
  const drawnThing = (b: Blob, id: number) => {
    let drift = 0;
    for (const p of b.px) drift += moved[p];
    if (drift / b.px.length > 13) return false;
    let sum = 0;
    let k = 0;
    let sharp = 0;
    for (const p of b.px) {
      const x = p % w;
      if (x < 2 || x >= w - 2 || p < 2 * w || p >= n - 2 * w) continue;
      for (const s of [1, -1, w, -w])
        if (owner[p + s] !== id && owner[p + 2 * s] !== id) {
          const step = Math.abs(data[p * 4] - data[(p + 2 * s) * 4]) + Math.abs(data[p * 4 + 1] - data[(p + 2 * s) * 4 + 1]) + Math.abs(data[p * 4 + 2] - data[(p + 2 * s) * 4 + 2]);
          sum += step;
          if (step > 30) sharp++;
          k++;
        }
    }
    // All round it, not only where it meets a real part.
    return k === 0 || (sum / k > 48 && sharp / k > 0.8);
  };
  let list = blobs
    .map((b, id) => ({ b, id }))
    .filter(({ b, id }) => b.px.length && b.px.length < n * 0.9 && !inText(b.box) && drawnThing(b, id))
    .sort((a, b) => b.b.px.length - a.b.px.length)
    .slice(0, 36)
    .map(({ b }) => {
      const own = new Uint8Array(n);
      for (const p of b.px) own[p] = 1;
      return { ...b, own, whole: filled(own, b.box, w) };
    });
  // What lies over each: the other blobs' own pixels and the texts.
  const texty = new Uint8Array(n);
  for (const { box: t } of texts) {
    const g = growBox(t, 1, 1, w, h);
    for (let y = g.y0; y < g.y1; y++) texty.fill(1, y * w + g.x0, y * w + g.x1);
  }
  const holds = (a: PxBox, b: PxBox) => a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;
  const overOf = (skip: (typeof list)[number][], box: PxBox) => {
    const over = texty.slice();
    // What reaches all round it is under it, not over it.
    for (const o of list) if (!skip.includes(o) && meets(o.box, box) && !holds(o.box, box)) for (let y = o.box.y0; y < o.box.y1; y++) for (let x = o.box.x0; x < o.box.x1; x++) if (o.whole[y * w + x]) over[y * w + x] = 1;
    // The soft edge between two parts belongs to neither.
    const soft = over.slice();
    for (let p = w + 1; p < n - w - 1; p++) if (!over[p] && (over[p - 1] || over[p + 1] || over[p - w] || over[p + w])) soft[p] = 1;
    return soft;
  };
  // A bar cut in two by a ring or a disc over it is one bar.
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < list.length && !again; i++)
      for (let j = i + 1; j < list.length && !again; j++) {
        const a = list[i];
        const b = list[j];
        if (colourGap(a.color, b.color) > 36 || holds(a.box, b.box) || holds(b.box, a.box)) continue;
        const box = joined(a.box, b.box);
        if (boxArea(box) > (a.px.length + b.px.length) * 3.2) continue;
        const own = new Uint8Array(n);
        for (const p of a.px) own[p] = 1;
        for (const p of b.px) own[p] = 1;
        const whole = filled(own, box, w);
        const over = overOf([a, b], box);
        const form = formOf(own, whole, over, box, w);
        if (!form || form.form === 'ring' || form.form === 'frame') continue;
        const big = a.px.length >= b.px.length ? a : b;
        list = [...list.filter((o) => o !== a && o !== b), { px: [...a.px, ...b.px], box, color: big.color, own, whole }];
        again = true;
      }
  }
  const parts: FoundPart[] = [];
  const odd: typeof list = [];
  for (const b of list) {
    const form = formOf(b.own, b.whole, overOf([b], b.box), b.box, w);
    if (form) parts.push({ ...form, box: b.box, color: b.color, mask: form.form === 'ring' || form.form === 'frame' ? b.own : b.whole, z: 0 });
    else odd.push(b);
  }
  // What is left that is part of it and flat nowhere (a photograph, a shaded logo).
  const used = new Uint8Array(n);
  for (const b of list) for (let p = 0; p < n; p++) if (b.whole[p]) used[p] = 1;
  const rest = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (on[p] && moved[p] <= 16 && !used[p] && !texty[p]) rest[p] = 1;
  const loose = looseBlobs(rest, w, h, Math.max(30, Math.round(n * 0.0006)));
  // Odd shapes near one another are one logo.
  const clusters: { box: PxBox; mask: Uint8Array; px: number; color: Rgb }[] = [];
  const reach = h * 0.018;
  for (const o of [...odd.map((b) => ({ box: b.box, mask: b.own, px: b.px.length, color: b.color })), ...loose.map((b) => ({ ...b, color: meanColour(still, b.mask) }))]) {
    let now = o;
    for (;;) {
      const k = clusters.findIndex((c) => meets(growBox(c.box, reach, reach, w, h), now.box));
      if (k < 0) break;
      const c = clusters.splice(k, 1)[0];
      const mask = c.mask.slice();
      for (let p = 0; p < n; p++) if (now.mask[p]) mask[p] = 1;
      now = { box: joined(c.box, now.box), mask, px: c.px + now.px, color: c.px >= now.px ? c.color : now.color };
    }
    clusters.push(now);
  }
  const span = [...parts.map((p) => p.box), ...texts.map((t) => t.box)].reduce<PxBox | null>((a, b) => (a ? joined(a, b) : b), null);
  const near = span ? growBox(span, w * 0.08, h * 0.08, w, h) : null;
  const drift = (mask: Uint8Array, px: number) => {
    let sum = 0;
    for (let p = 0; p < n; p++) if (mask[p]) sum += moved[p];
    return sum / Math.max(1, px);
  };
  // Kept when it is of some size, by the rest of the graphic, quite still, with an edge of its own (a patch of the shot has none).
  const real = clusters.filter((c) => c.px >= n * 0.0003 && (!near || meets(near, c.box)) && drift(c.mask, c.px) <= 9 && edgeOf(still, c.mask, c.box) >= 60);
  for (const c of real.sort((a, b) => b.px - a.px).slice(0, 4)) {
    parts.push({ form: 'picture', box: c.box, color: c.color, mask: c.mask, round: 0, stroke: 0, z: 0 });
  }
  if (parts.length > 14) return stacked(parts.sort((a, b) => boxArea(b.box) - boxArea(a.box)).slice(0, 14), w);
  return stacked(parts, w);
};

const meanColour = (r: Raster, mask: Uint8Array): Rgb => {
  const s = [0, 0, 0];
  let n = 0;
  for (let p = 0; p < mask.length; p++)
    if (mask[p]) {
      for (let c = 0; c < 3; c++) s[c] += r.data[p * 4 + c];
      n++;
    }
  return n ? [Math.round(s[0] / n), Math.round(s[1] / n), Math.round(s[2] / n)] : [255, 255, 255];
};
/** Runs of set pixels, whatever their colour. */
const looseBlobs = (on: Uint8Array, w: number, h: number, least: number) => {
  const seen = new Uint8Array(on.length);
  const out: { box: PxBox; mask: Uint8Array; px: number }[] = [];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const px = [s];
    seen[s] = 1;
    const box: PxBox = { x0: w, y0: h, x1: 0, y1: 0 };
    for (let k = 0; k < px.length; k++) {
      const p = px[k];
      const x = p % w;
      const y = (p - x) / w;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1])
        if (q >= 0 && on[q] && !seen[q]) {
          seen[q] = 1;
          px.push(q);
        }
    }
    // Thin leftovers are the soft edges of the parts.
    if (px.length < least || px.length < (box.x1 - box.x0 + box.y1 - box.y0) * 1.6) continue;
    const mask = new Uint8Array(on.length);
    for (const p of px) mask[p] = 1;
    out.push({ box, mask, px: px.length });
  }
  return out;
};
/** How sharply a mask stands off from round it: the colour step across its edge, two pixels either side; 0 when much of its edge has none. */
const edgeOf = (r: Raster, mask: Uint8Array, box: PxBox) => {
  const { w, h, data } = r;
  let sum = 0;
  let n = 0;
  let sharp = 0;
  for (let y = Math.max(2, box.y0); y < Math.min(h - 2, box.y1); y++)
    for (let x = Math.max(2, box.x0); x < Math.min(w - 2, box.x1); x++) {
      const p = y * w + x;
      if (!mask[p]) continue;
      for (const step of [1, -1, w, -w])
        if (!mask[p + step] && !mask[p + 2 * step]) {
          const i = p * 4;
          const j = (p + 2 * step) * 4;
          const by = Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);
          sum += by;
          if (by > 30) sharp++;
          n++;
        }
    }
  return n && sharp / n > 0.8 ? sum / n : 0;
};

/** Lowest first: the bigger under the smaller, and whatever is seen inside another's box over it. */
const stacked = (parts: FoundPart[], w: number): FoundPart[] => {
  const list = [...parts].sort((a, b) => boxArea(b.box) - boxArea(a.box));
  const over = (a: FoundPart, b: FoundPart) => {
    // Pixels seen as a's in the spot both boxes cover, against b's.
    if (!meets(a.box, b.box)) return 0;
    const box = { x0: Math.max(a.box.x0, b.box.x0), y0: Math.max(a.box.y0, b.box.y0), x1: Math.min(a.box.x1, b.box.x1), y1: Math.min(a.box.y1, b.box.y1) };
    let mine = 0;
    let theirs = 0;
    for (let y = box.y0; y < box.y1; y++)
      for (let x = box.x0; x < box.x1; x++) {
        const p = y * w + x;
        if (a.mask[p]) mine++;
        else if (b.mask[p]) theirs++;
      }
    return mine - theirs;
  };
  for (let pass = 0; pass < list.length; pass++)
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      // A line or a ring is over what it crosses unless the other hides it.
      const thin = (p: FoundPart) => p.form === 'ring' || p.form === 'frame';
      if (thin(a) && !thin(b) && b.form === 'rect' && over(a, b) !== 0) [list[i], list[i + 1]] = [b, a];
    }
  return list.map((p, z) => ({ ...p, z }));
};

/* ---------- following a part ---------- */

/** Where a part is in one frame: its edges (pixels, whole even where the picture's edge cuts it), and how much it shows. */
export interface PartPose extends PxBox {
  /** 0–1. */
  alpha: number;
  seen: boolean;
}

/** How far a pixel has gone from `bg` towards `c`: 0–1, or 0 when it is on neither's way. */
const towards = (d: Uint8ClampedArray, i: number, bg0: number, bg1: number, bg2: number, c: ArrayLike<number>, stray = 48) => {
  const vx = c[0] - bg0;
  const vy = c[1] - bg1;
  const vz = c[2] - bg2;
  const len = vx * vx + vy * vy + vz * vz;
  if (len < 900) return 0;
  const px = d[i] - bg0;
  const py = d[i + 1] - bg1;
  const pz = d[i + 2] - bg2;
  const a = (px * vx + py * vy + pz * vz) / len;
  const off = px * px + py * py + pz * pz - a * a * len;
  return off > stray * stray ? 0 : Math.min(1, Math.max(0, a));
};

/** Where other parts of nearly a part's colour are at rest: a pixel there that is more their colour than its own is theirs. */
export interface Rivals {
  /** 0, or which of `colors` (from 1). */
  at: Uint8Array;
  colors: Rgb[];
}
export const theirs = (r: Rivals | null, d: Uint8ClampedArray, p: number, c: Rgb) => {
  if (r === null || r.at[p] === 0) return false;
  const other = r.colors[r.at[p] - 1];
  // Of one colour there is no telling: what rests there is the other's.
  return colourGap(other, c) < 70 || far(d, p * 4, other) <= far(d, p * 4, c);
};

/**
 * A part followed through `frames`, which run from the settled one away in
 * time (back for its coming in, on for its going). `not`: where other parts of
 * its colour are. Each frame looks near where it was last.
 */
export const followPart = (frames: Raster[], part: Pick<FoundPart, 'box' | 'color' | 'mask' | 'form'>, before: Raster | null, not: Rivals | null): PartPose[] => {
  const { w, h } = frames[0];
  const full = part.box;
  const fw = full.x1 - full.x0;
  const fh = full.y1 - full.y0;
  let last: PxBox = full;
  let vx = 0;
  let vy = 0;
  let lost = false;
  let area = 0;
  for (let p = 0; p < part.mask.length; p++) area += part.mask[p];
  let lastArea = area;
  const out: PartPose[] = [];
  const seen = new Uint8Array(w * h);
  for (const f of frames) {
    const d = f.data;
    const spot = growBox(last, w * 0.13 + Math.abs(vx) * 1.5, h * 0.13 + Math.abs(vy) * 1.5, w, h);
    let found: PxBox | null = null;
    let count = 0;
    let alphaSum = 0;
    if (!lost) {
      seen.fill(0);
      const isIt = (p: number) => !theirs(not, d, p, part.color) && far(d, p * 4, part.color) <= 84 && (!before || apart(d, before.data, p * 4) > 40);
      const reach = growBox({ x0: last.x0 + vx, y0: last.y0 + vy, x1: last.x1 + vx, y1: last.y1 + vy }, w * 0.03 + Math.abs(vx), h * 0.03 + Math.abs(vy), w, h);
      const runs: { box: PxBox; px: number }[] = [];
      for (let y = spot.y0; y < spot.y1; y++)
        for (let x = spot.x0; x < spot.x1; x++) {
          const s = y * w + x;
          if (seen[s] || !isIt(s)) continue;
          const px = [s];
          seen[s] = 1;
          const box: PxBox = { x0: x, y0: y, x1: x + 1, y1: y + 1 };
          for (let k = 0; k < px.length; k++) {
            const p = px[k];
            const cx = p % w;
            const cy = (p - cx) / w;
            if (cx < box.x0) box.x0 = cx;
            if (cx + 1 > box.x1) box.x1 = cx + 1;
            if (cy < box.y0) box.y0 = cy;
            if (cy + 1 > box.y1) box.y1 = cy + 1;
            for (const q of [cx > 0 ? p - 1 : -1, cx < w - 1 ? p + 1 : -1, cy > 0 ? p - w : -1, cy < h - 1 ? p + w : -1])
              if (q >= 0 && !seen[q] && isIt(q)) {
                seen[q] = 1;
                px.push(q);
              }
          }
          if (px.length >= Math.max(3, lastArea * 0.015) && meets(box, reach)) runs.push({ box, px: px.length });
        }
      for (const r of runs) {
        found = found ? joined(found, r.box) : r.box;
        count += r.px;
      }
      // Far more of the colour than the part could have grown to: the shot has it too.
      if (found && count > lastArea * 2.4 + 40) found = null;
    }
    if (found) {
      // Cut by the picture's edge while it slides: whole beyond it.
      const box = { ...found };
      if (box.x0 <= 1 && full.x0 > 2 && box.x1 < full.x1 - 1) box.x0 = box.x1 - fw;
      if (box.x1 >= w - 1 && full.x1 < w - 2 && box.x0 > full.x0 + 1) box.x1 = box.x0 + fw;
      if (box.y0 <= 1 && full.y0 > 2 && box.y1 < full.y1 - 1) box.y0 = box.y1 - fh;
      if (box.y1 >= h - 1 && full.y1 < h - 2 && box.y0 > full.y0 + 1) box.y1 = box.y0 + fh;
      if (before) {
        let k = 0;
        for (let y = Math.max(0, found.y0); y < found.y1; y++)
          for (let x = Math.max(0, found.x0); x < found.x1; x++) {
            const i = (y * w + x) * 4;
            if (far(d, i, part.color) > 84) continue;
            alphaSum += towards(d, i, before.data[i], before.data[i + 1], before.data[i + 2], part.color, 70);
            k++;
          }
        alphaSum = k ? alphaSum / k : 1;
      } else alphaSum = 1;
      vx = out.length ? (box.x0 + box.x1 - last.x0 - last.x1) / 2 : 0;
      vy = out.length ? (box.y0 + box.y1 - last.y0 - last.y1) / 2 : 0;
      last = box;
      lastArea = Math.max(count, 12);
      out.push({ ...box, alpha: alphaSum > 0.9 ? 1 : alphaSum, seen: true });
      continue;
    }
    // Not to be seen in its colour: fading where it was, or gone.
    lost = true;
    let sum = 0;
    let k = 0;
    if (before) {
      const same = last.x0 === full.x0 && last.x1 === full.x1 && last.y0 === full.y0 && last.y1 === full.y1;
      const b = growBox(last, 0, 0, w, h);
      for (let y = b.y0; y < b.y1; y++)
        for (let x = b.x0; x < b.x1; x++) {
          const p = y * w + x;
          if (theirs(not, d, p, part.color) || (same && !part.mask[p])) continue;
          k++;
          if (apart(d, before.data, p * 4) < 14) continue;
          sum += towards(d, p * 4, before.data[p * 4], before.data[p * 4 + 1], before.data[p * 4 + 2], part.color, 40);
        }
    }
    const alpha = k ? sum / k : 0;
    out.push({ ...last, alpha: alpha < 0.06 ? 0 : alpha, seen: false });
    if (alpha < 0.06) {
      while (out.length < frames.length) out.push({ ...last, alpha: 0, seen: false });
      break;
    }
  }
  return out;
};

/**
 * How much of a ring or a frame is drawn in a frame, for one that draws
 * itself: the share of its line there, and where along it the line starts
 * (0–1, clockwise from the top of a ring, from the top left of a frame).
 * Null when it is not in its place (it grows or slides instead).
 */
export const drawnShare = (f: Raster, part: Pick<FoundPart, 'box' | 'color' | 'form' | 'stroke'>): { share: number; from: number; runs: number } => {
  const steps = 160;
  const { x0, y0, x1, y1 } = part.box;
  const half = part.stroke / 2;
  const there: boolean[] = [];
  for (let k = 0; k < steps; k++) {
    const u = k / steps;
    let x: number;
    let y: number;
    if (part.form === 'ring') {
      const a = u * Math.PI * 2 - Math.PI / 2;
      x = (x0 + x1) / 2 + Math.cos(a) * ((x1 - x0) / 2 - half);
      y = (y0 + y1) / 2 + Math.sin(a) * ((y1 - y0) / 2 - half);
    } else {
      const bw = x1 - x0 - half * 2;
      const bh = y1 - y0 - half * 2;
      let d = u * 2 * (bw + bh);
      if (d < bw) [x, y] = [x0 + half + d, y0 + half];
      else if ((d -= bw) < bh) [x, y] = [x1 - half, y0 + half + d];
      else if ((d -= bh) < bw) [x, y] = [x1 - half - d, y1 - half];
      else [x, y] = [x0 + half, y1 - half - (d - bw)];
    }
    let hit = false;
    for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const px = Math.min(f.w - 1, Math.max(0, Math.floor(x + ox)));
      const py = Math.min(f.h - 1, Math.max(0, Math.floor(y + oy)));
      if (far(f.data, (py * f.w + px) * 4, part.color) <= 64) hit = true;
    }
    there.push(hit);
  }
  const share = there.filter(Boolean).length / steps;
  // The longest gap: the line starts after it.
  let runs = 0;
  let best = 0;
  let from = 0;
  for (let k = 0; k < steps; k++) if (there[k] && !there[(k + steps - 1) % steps]) runs++;
  if (share > 0 && share < 1)
    for (let k = 0; k < steps; k++) {
      let g = 0;
      while (g < steps && !there[(k + g) % steps]) g++;
      if (g > best) {
        best = g;
        from = ((k + g) % steps) / steps;
      }
    }
  return { share, from, runs };
};

/** The rows (or columns) of ink that go on from `at` without a gap: one line of text, not the one above it. */
export const runFrom = (list: ArrayLike<number>, at: number, gap: number): [number, number] => {
  let most = 0;
  for (let i = 0; i < list.length; i++) most = Math.max(most, list[i]);
  const least = most * 0.03;
  let seed = -1;
  for (let k = 0; k < list.length && seed < 0; k++) for (const i of [at - k, at + k]) if (seed < 0 && i >= 0 && i < list.length && list[i] > least) seed = i;
  if (seed < 0) return [0, list.length - 1];
  const go = (dir: 1 | -1) => {
    let end = seed;
    for (let i = seed + dir, none = 0; i >= 0 && i < list.length; i += dir) {
      if (list[i] > least) {
        end = i;
        none = 0;
      } else if (++none > gap) break;
    }
    return end;
  };
  return [go(-1), go(1)];
};

/** The separate lines of ink in a spot, top to bottom: their rows and how far across each reaches. */
export const inkLines = (pix: Uint8ClampedArray, w: number, h: number, color: Rgb, band: Rgb | null, gap: number): PxBox[] => {
  const ink = inkOfText(pix, null, w, h, color, band);
  if (ink.n < 4) return [];
  const most = ink.rows.reduce((a, b) => Math.max(a, b), 0);
  const out: PxBox[] = [];
  let from = -1;
  let last = -1;
  const end = () => {
    if (from < 0) return;
    const own = inkOfText(pix.subarray(from * w * 4, (last + 1) * w * 4), null, w, last + 1 - from, color, band);
    if (own.n >= 4 && last - from >= 2) out.push({ x0: own.x0, y0: from, x1: own.x1 + 1, y1: last + 1 });
    from = -1;
  };
  for (let y = 0; y < h; y++) {
    if (ink.rows[y] > most * 0.03) {
      if (from < 0) from = y;
      last = y;
    } else if (from >= 0 && y - last > gap) end();
  }
  end();
  return out;
};

/**
 * Which line of ink each text is, when their boxes were read coarsely and
 * run into one another: near its box, about as long for its height as its
 * letters are, no line taken twice, and in the order they are read down the
 * picture. Null for a text no line fits.
 */
export const linesFor = (texts: { box: PxBox; letters: number }[], lines: PxBox[]): (PxBox | null)[] => {
  const order = texts.map((_, i) => i).sort((a, b) => texts[a].box.y0 + texts[a].box.y1 - texts[b].box.y0 - texts[b].box.y1);
  const cost = (t: { box: PxBox; letters: number }, l: PxBox) => {
    const tall = Math.max(1, t.box.y1 - t.box.y0);
    const away = Math.abs((l.y0 + l.y1) / 2 - (t.box.y0 + t.box.y1) / 2) / tall;
    const shape = Math.abs(Math.log((l.x1 - l.x0) / Math.max(1, l.y1 - l.y0) / Math.max(0.5, t.letters * 0.6)));
    return away + shape * 0.8;
  };
  let best: { sum: number; pick: (PxBox | null)[] } = { sum: Infinity, pick: texts.map(() => null) };
  const go = (n: number, from: number, sum: number, pick: (PxBox | null)[]) => {
    if (sum >= best.sum) return;
    if (n === order.length) {
      best = { sum, pick: [...pick] };
      return;
    }
    const t = texts[order[n]];
    for (let k = from; k < lines.length; k++) {
      const c = cost(t, lines[k]);
      if (c > 2.2) continue;
      pick[order[n]] = lines[k];
      // Two texts side by side may share a line's rows, never the line.
      go(n + 1, k + 1, sum + c, pick);
      pick[order[n]] = null;
    }
    go(n + 1, from, sum + 2.4, pick);
  };
  go(0, 0, 0, texts.map(() => null));
  return best.pick;
};

/** A box cut out of a frame. */
export const crop = (r: Raster, b: PxBox): Raster => {
  const w = Math.max(1, b.x1 - b.x0);
  const h = Math.max(1, b.y1 - b.y0);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(r.data.subarray(((y + b.y0) * r.w + b.x0) * 4, ((y + b.y0) * r.w + b.x0 + w) * 4), y * w * 4);
  return { w, h, data };
};

/* ---------- following letters ---------- */

/** A text's pixels in one frame by its own colour: how much ink there is, where, and column by column. */
export interface Ink {
  n: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cx: number;
  cy: number;
  cols: Float32Array;
  rows: Float32Array;
}

/**
 * The ink of a text of colour `color` in a frame's spot: each pixel's share of
 * the way from what is behind (the band it sits on, or the shot as it was) to
 * the text's colour. A bar of another colour passing through is no ink, nor is
 * anything the shot already had there. `skip`: pixels that are other things of
 * the same colour.
 */
export const inkOfText = (pix: Uint8ClampedArray, away: Uint8ClampedArray | null, w: number, h: number, color: Rgb, band: Rgb | null, skip?: Uint8Array | null, from = 0, to = w): Ink => {
  const cols = new Float32Array(w);
  const rows = new Float32Array(h);
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < h; y++)
    for (let x = from; x < to; x++) {
      const p = y * w + x;
      if (skip && skip[p]) continue;
      const i = p * 4;
      if (away && apart(pix, away, i) < 36) continue;
      let a = away ? towards(pix, i, away[i], away[i + 1], away[i + 2], color) : 0;
      if (band) a = Math.max(a, towards(pix, i, band[0], band[1], band[2], color));
      if (!away && !band) a = far(pix, i, color) < 90 ? 1 : 0;
      // Under a third of the way is as likely the shot's own light changing.
      if (a < 0.3) continue;
      n += a;
      sx += x * a;
      sy += y * a;
      cols[x] += a;
      rows[y] += a;
    }
  if (n < 1) return { n: 0, x0: w, x1: -1, y0: h, y1: -1, cx: 0, cy: 0, cols, rows };
  const edge = (list: Float32Array, share: number) => {
    let sum = 0;
    for (let k = 0; k < list.length; k++) if ((sum += list[k]) > n * share) return k;
    return list.length - 1;
  };
  return { n, x0: edge(cols, 0.01), x1: edge(cols, 0.99), y0: edge(rows, 0.02), y1: edge(rows, 0.98), cx: sx / n, cy: sy / n, cols, rows };
};

/** Other things of the text's colour in its spot once all is settled: everything of its colour outside its own box. */
export const otherInk = (pix: Uint8ClampedArray, away: Uint8ClampedArray | null, w: number, h: number, color: Rgb, band: Rgb | null, own: PxBox): Uint8Array => {
  const skip = new Uint8Array(w * h);
  const mark = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < w && y < h && !(x >= own.x0 && x < own.x1 && y >= own.y0 && y < own.y1)) skip[y * w + x] = 1;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= own.x0 && x < own.x1 && y >= own.y0 && y < own.y1) continue;
      const i = (y * w + x) * 4;
      let a = away ? towards(pix, i, away[i], away[i + 1], away[i + 2], color) : 0;
      if (band) a = Math.max(a, towards(pix, i, band[0], band[1], band[2], color));
      if (a < 0.4 || (away && apart(pix, away, i) < 36)) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mark(x + dx, y + dy);
    }
  return skip;
};

export interface Order {
  by: 'whole' | 'word' | 'letter';
  /** Seconds from one unit to the next. */
  step: number;
}

/**
 * Whether a text comes in all at once, word by word or letter by letter: when
 * each stretch of it has half its ink, against its place along the line.
 */
export const orderOf = (frames: Ink[], full: Ink, step: number, letters: number, wordLengths: number[]): Order => {
  const whole: Order = { by: 'whole', step: 0 };
  const width = full.x1 - full.x0 + 1;
  const bins = Math.min(14, Math.max(2, Math.min(letters, Math.floor(width / 4))));
  if (letters < 2 || width < 8 || frames.length < 3) return whole;
  const share = (ink: Ink, k: number) => {
    let s = 0;
    for (let x = Math.round(full.x0 + (k * width) / bins); x < Math.round(full.x0 + ((k + 1) * width) / bins); x++) s += ink.cols[x] ?? 0;
    return s;
  };
  const on: number[] = [];
  const at: number[] = [];
  for (let k = 0; k < bins; k++) {
    const all = share(full, k);
    if (all < full.n / bins / 6) continue;
    const f = frames.findIndex((ink) => share(ink, k) >= all * 0.5);
    if (f < 0) return whole;
    on.push(f * step);
    at.push((k + 0.5) / bins);
  }
  if (on.length < 2) return whole;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(at);
  const my = mean(on);
  const sxx = at.reduce((s, x) => s + (x - mx) ** 2, 0);
  const sxy = at.reduce((s, x, k) => s + (x - mx) * (on[k] - my), 0);
  const syy = on.reduce((s, y) => s + (y - my) ** 2, 0);
  const slope = sxy / Math.max(1e-9, sxx);
  // Under a tenth of a second from the first letter to the last is all at once.
  if (slope < 0.1 || syy < 1e-6 || (sxy * sxy) / (sxx * syy) < 0.72) return whole;
  const lineMiss = on.reduce((s, y, k) => s + (y - my - slope * (at[k] - mx)) ** 2, 0);
  if (wordLengths.length > 1) {
    const total = wordLengths.reduce((a, b) => a + b, 0) + wordLengths.length - 1;
    let c = 0;
    const ends = wordLengths.map((l) => (c += l + 1) / total);
    const groups = ends.map((_, g) => on.filter((_y, k) => at[k] < ends[g] && (g === 0 || at[k] >= ends[g - 1])));
    const wordMiss = groups.reduce((s, g) => (g.length ? s + g.reduce((q, y) => q + (y - mean(g)) ** 2, 0) : s), 0);
    if (groups.every((g) => g.length) && wordMiss < lineMiss * 0.6 + step * step * 0.3) {
      const mids = groups.map(mean);
      return { by: 'word', step: Math.max(0.01, (mids[mids.length - 1] - mids[0]) / (mids.length - 1)) };
    }
  }
  return { by: 'letter', step: Math.max(0.004, slope / Math.max(1, letters)) };
};

/* ---------- a way in or out, from the poses ---------- */

/** A pose as offsets from the settled one: middles in shares of the picture, sizes in shares of its own. */
export interface AwayKey {
  /** Frames from the settled one. */
  k: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
}

/**
 * Where something covers a part's end once all is settled (a disc over a
 * bar's left end), the part was seen whole before: sliding at one width, or
 * wiping on from an edge that stayed put. Its true box from those frames, and
 * the poses with the covered end put back.
 */
export const uncovered = (poses: PartPose[], full: PxBox): { full: PxBox; poses: PartPose[] } => {
  const near = (a: number, b: number, by = 1.5) => Math.abs(a - b) <= by;
  let out = { ...full };
  let next = poses;
  for (const [lo, hi, a, b] of [['x0', 'x1', 'y0', 'y1'], ['y0', 'y1', 'x0', 'x1']] as const) {
    const long = full[hi] - full[lo];
    const whole = next.filter((p) => p.seen && p.alpha > 0.85 && near(p[a], full[a]) && near(p[b], full[b]));
    // An end that stayed where it is, further out than it is seen at rest.
    const held = (side: 'lo' | 'hi') => {
      const key = side === 'lo' ? lo : hi;
      const further = whole.filter((p) => (side === 'lo' ? p[key] < full[key] - 2.5 : p[key] > full[key] + 2.5));
      const at = further.map((p) => p[key]).sort((x, y) => x - y)[side === 'lo' ? 0 : further.length - 1];
      return at !== undefined && further.filter((p) => near(p[key], at, 1)).length >= 3 ? at : null;
    };
    const start = held('lo');
    const end = held('hi');
    if (start !== null || end !== null) {
      out = { ...out, ...(start !== null ? { [lo]: start } : {}), ...(end !== null ? { [hi]: end } : {}) };
      next = next.map((p) => ({ ...p, ...(start !== null && p.seen && p[lo] > start ? { [lo]: start } : {}), ...(end !== null && p.seen && p[hi] < end ? { [hi]: end } : {}) }));
      continue;
    }
    // One width all the way in, more than is seen at rest.
    const wide = whole.map((p) => ({ p, w: p[hi] - p[lo] })).filter(({ p, w }) => w > long + 2.5 && p[lo] > 1);
    const sizes = wide.map((q) => q.w).sort((x, y) => x - y);
    const w = sizes[Math.floor(sizes.length / 2)];
    if (sizes.length < 3 || sizes.filter((v) => near(v, w)).length < Math.max(3, sizes.length * 0.6)) continue;
    // The end that is hidden is the one further from where it was then, as the part came to rest.
    const last = wide[0].p;
    const hidden = Math.abs(last[lo] - full[lo]) >= Math.abs(last[hi] - full[hi]) ? lo : hi;
    out = { ...out, [hidden]: hidden === lo ? full[hi] - w : full[lo] + w };
    next = next.map((p) => (near(p[a], full[a]) && near(p[b], full[b]) ? { ...p, [hidden]: hidden === lo ? p[hi] - w : p[lo] + w } : p));
  }
  return { full: out, poses: next };
};

/**
 * The poses (from the settled one away in time) as keys: from the last frame
 * it is in place to the first it is gone, with where it must have been just
 * then (off the picture, at nothing, or faded out). Empty for a plain cut.
 */
export const awayKeys = (poses: PartPose[], full: PxBox, w: number, h: number): AwayKey[] => {
  const fw = Math.max(1, full.x1 - full.x0);
  const fh = Math.max(1, full.y1 - full.y0);
  const keyOf = (p: PartPose, k: number): AwayKey => {
    // A pixel's wobble is no move.
    const snap = (v: number, still: number, px: number) => (Math.abs(v - still) <= px ? still : v);
    const sx = snap((p.x1 - p.x0) / fw, 1, 1.6 / fw);
    const sy = snap((p.y1 - p.y0) / fh, 1, 1.6 / fh);
    return { k, x: snap((p.x0 + p.x1 - full.x0 - full.x1) / 2 / w, 0, 1.1 / w), y: snap((p.y0 + p.y1 - full.y0 - full.y1) / 2 / h, 0, 1.1 / h), sx, sy, o: p.alpha > 0.93 ? 1 : p.alpha };
  };
  const keys = poses.map(keyOf);
  const gone = keys.findIndex((k) => k.o <= 0);
  const seen = gone < 0 ? keys : keys.slice(0, gone);
  if (!seen.length) return [];
  const still = (k: AwayKey) => k.x === 0 && k.y === 0 && k.sx === 1 && k.sy === 1 && k.o === 1;
  const first = seen.findIndex((k) => !still(k));
  if (first < 0) return [];
  const move = seen.slice(Math.max(0, first - 1));
  if (move.length && !still(move[0])) move.unshift({ ...move[0], k: move[0].k - 1, x: 0, y: 0, sx: 1, sy: 1, o: 1 });
  if (gone >= 0) {
    const a = move[move.length - 1];
    const b = move[move.length - 2] ?? a;
    const end: AwayKey = { ...a, k: gone };
    if (a.o < 0.6) end.o = 0;
    else if (Math.min(a.sx, a.sy) < 0.55) {
      if (a.sx < 0.55) end.sx = 0;
      if (a.sy < 0.55) end.sy = 0;
      // Wiping, not shrinking: the side that stays put stays put.
      if (end.sx === 0 && a.sy > 0.9 && a.x) end.x = Math.sign(a.x) * (fw / w / 2);
      if (end.sy === 0 && a.sx > 0.9 && a.y) end.y = Math.sign(a.y) * (fh / h / 2);
    } else {
      // Off past the picture's edge, the way it was going.
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const left = full.x1 / w + a.x < 0.25 && dx < 0;
      const right = full.x0 / w + a.x > 0.75 && dx > 0;
      const up = full.y1 / h + a.y < 0.25 && dy < 0;
      const down = full.y0 / h + a.y > 0.75 && dy > 0;
      if (left || right) end.x = left ? Math.min(a.x + dx, -full.x1 / w) : Math.max(a.x + dx, 1 - full.x0 / w);
      else if (up || down) end.y = up ? Math.min(a.y + dy, -full.y1 / h) : Math.max(a.y + dy, 1 - full.y0 / h);
      else end.o = 0;
    }
    move.push(end);
  }
  return move;
};

/** How much two boxes agree, 0–1. */
export const boxesAgree = (a: PxBox, b: PxBox) => {
  const both = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
  const i = boxArea(both);
  const u = boxArea(a) + boxArea(b) - i;
  return u > 0 ? i / u : 1;
};

/**
 * Sparks: many small spots of one colour on the move while the rest holds
 * still. `frames` are from the hold; `still` their middle. Null when there are
 * none, or when what moves is the shot.
 */
export const findSparks = (frames: Raster[], still: Raster, before: Raster | null): { box: PxBox; color: Rgb; count: number; size: number } | null => {
  const { w, h } = still;
  const n = w * h;
  const spots: { x: number; y: number; px: number; c: Rgb }[] = [];
  let busy = 0;
  let counts = 0;
  for (const f of frames) {
    const on = new Uint8Array(n);
    let k = 0;
    for (let p = 0; p < n; p++)
      if (apart(f.data, still.data, p * 4) > 110 && (!before || apart(f.data, before.data, p * 4) > 80)) {
        on[p] = 1;
        k++;
      }
    // Most of the picture changing is the shot moving.
    if (k > n * 0.03) return null;
    let here = 0;
    for (let s = 0; s < n; s++) {
      if (!on[s]) continue;
      const px = [s];
      on[s] = 0;
      let sx = 0;
      let sy = 0;
      const c = [0, 0, 0];
      const box = { x0: w, y0: h, x1: 0, y1: 0 };
      for (let i = 0; i < px.length; i++) {
        const p = px[i];
        const x = p % w;
        const y = (p - x) / w;
        sx += x;
        sy += y;
        box.x0 = Math.min(box.x0, x);
        box.x1 = Math.max(box.x1, x + 1);
        box.y0 = Math.min(box.y0, y);
        box.y1 = Math.max(box.y1, y + 1);
        for (let q = 0; q < 3; q++) c[q] += f.data[p * 4 + q];
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1])
          if (q >= 0 && on[q]) {
            on[q] = 0;
            px.push(q);
          }
      }
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      if (px.length > n * 0.0012 || Math.max(bw, bh) > 2.6 * Math.min(bw, bh) + 1 || px.length < bw * bh * 0.45) continue;
      here++;
      spots.push({ x: sx / px.length, y: sy / px.length, px: px.length, c: [c[0] / px.length, c[1] / px.length, c[2] / px.length] });
    }
    if (here >= 6) busy++;
    counts += here;
  }
  if (busy < Math.max(3, frames.length * 0.7)) return null;
  const middle = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const color: Rgb = [middle(spots.map((s) => s.c[0])), middle(spots.map((s) => s.c[1])), middle(spots.map((s) => s.c[2]))].map(Math.round) as Rgb;
  const alike = spots.filter((s) => colourGap(s.c, color) < 90);
  if (alike.length < spots.length * 0.7) return null;
  const at = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];
  const xs = alike.map((s) => s.x);
  const ys = alike.map((s) => s.y);
  return {
    box: { x0: Math.floor(at(xs, 0.04)), y0: Math.floor(at(ys, 0.04)), x1: Math.ceil(at(xs, 0.96)) + 1, y1: Math.ceil(at(ys, 0.96)) + 1 },
    color,
    count: Math.round(counts / frames.length),
    size: 2 * Math.sqrt(middle(alike.map((s) => s.px)) / Math.PI),
  };
};

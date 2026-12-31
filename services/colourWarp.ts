/*
 * The Color Warper and the RGB Mixer (2026-12-31), as Resolve's: sums on a
 * whole list of colours, for the same table the Log and HDR wheels go in
 * (services/gradeBake.ts).
 *
 * The Warper is a net over the wheel of colours, the one a vectorscope shows:
 * grey in the middle, stronger outwards. Twelve spokes and four rings; a knot
 * pulled takes the colours round it along, and what is under another knot
 * stays. A colour keeps its light unless the knot is made lighter or darker.
 */

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const num = (v: unknown, lo: number, hi: number, none = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : none);
const r3 = (v: number) => Math.round(v * 1000) / 1000 || 0;

/* ---------- The Warper ---------- */

export const SPOKES = 12;
/** How far out each ring is; 1 is the strongest a colour can be. Closer together near grey, where skin is. */
export const RINGS = [0.14, 0.32, 0.6, 1] as const;
/** Where a colour lies on the net: across is blue against yellow, up is red against cyan. */
export type Place2 = [x: number, y: number];
/** A knot that was moved: how far it was pulled over the net, and how much lighter (1) or darker (-1). */
export interface WarpKnot {
  dx: number;
  dy: number;
  light: number;
}
/** The knots that were moved, by name; the rest are where they were. */
export type ColourWarp = Record<string, WarpKnot>;

/** `ring` 0 is the innermost; the middle is a knot of its own. */
export const knotId = (spoke: number, ring: number) => `${spoke}.${ring}`;
export const MIDDLE = 'middle';
export const KNOTS: string[] = [MIDDLE, ...Array.from({ length: SPOKES }, (_, s) => RINGS.map((_r, n) => knotId(s, n))).flat()];
const KNOWN = new Set(KNOTS);

/** Rec.709's own brightness, and how far off grey the strongest colour is: pure green. */
const [KR, KG, KB] = [0.2126, 0.7152, 0.0722];
const FULL = 0.6;
/** A colour's light and its place on the net. */
export const toNet = (r: number, g: number, b: number): [light: number, x: number, y: number] => {
  const y = KR * r + KG * g + KB * b;
  return [y, (b - y) / 1.8556 / FULL, (r - y) / 1.5748 / FULL];
};
export const fromNet = (light: number, x: number, y: number): [number, number, number] => {
  const b = light + x * FULL * 1.8556;
  const r = light + y * FULL * 1.5748;
  return [r, (light - KR * r - KB * b) / KG, b];
};
/** Where a knot is before anything pulls it. The first spoke is where skin of every shade lies. */
export const SKIN = 123;
export const restOf = (id: string): Place2 => {
  if (id === MIDDLE) return [0, 0];
  const [s, n] = id.split('.').map(Number);
  const a = ((SKIN + (s * 360) / SPOKES) * Math.PI) / 180;
  return [Math.cos(a) * RINGS[n], Math.sin(a) * RINGS[n]];
};
const still = (k: WarpKnot | undefined) => !k || (k.dx === 0 && k.dy === 0 && k.light === 0);
export const placeOf = (warp: ColourWarp | undefined, id: string): Place2 => {
  const [x, y] = restOf(id);
  const k = warp?.[id];
  return k ? [x + k.dx, y + k.dy] : [x, y];
};
export const warpChanged = (warp: ColourWarp | undefined): boolean => Boolean(warp) && Object.values(warp!).some((k) => !still(k));
/** A saved net made safe; undefined with nothing moved. */
export const cleanWarp = (raw: unknown): ColourWarp | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: ColourWarp = {};
  for (const [id, k] of Object.entries(raw as Record<string, Partial<WarpKnot> | null>)) {
    if (!KNOWN.has(id) || !k || typeof k !== 'object') continue;
    const knot = { dx: r3(num(k.dx, -2, 2)), dy: r3(num(k.dy, -2, 2)), light: r3(num(k.light, -1, 1)) };
    if (!still(knot)) out[id] = knot;
  }
  return Object.keys(out).length > 0 ? out : undefined;
};
/** The net with a knot at a place (kept inside the wheel), or lighter. */
export const pullKnot = (warp: ColourWarp | undefined, id: string, to: { at?: Place2; light?: number }): ColourWarp | undefined => {
  const [rx, ry] = restOf(id);
  const was = warp?.[id] ?? { dx: 0, dy: 0, light: 0 };
  let [x, y] = to.at ?? [rx + was.dx, ry + was.dy];
  const far = Math.hypot(x, y);
  if (far > 1) [x, y] = [x / far, y / far];
  return cleanWarp({ ...warp, [id]: { dx: x - rx, dy: y - ry, light: to.light ?? was.light } });
};
/** The knot nearest a colour, for a click on the picture. */
export const knotNear = (r: number, g: number, b: number): string => {
  const [, x, y] = toNet(r, g, b);
  let best = MIDDLE;
  let least = Infinity;
  for (const id of KNOTS) {
    const [kx, ky] = restOf(id);
    const d = Math.hypot(kx - x, ky - y);
    if (d < least) [best, least] = [id, d];
  }
  return best;
};

/** One colour brought to another, for those who say colours and not knots: what lies round it goes as far. Greys stay. */
export const pullColour = (warp: ColourWarp | undefined, from: [number, number, number], to: [number, number, number]): ColourWarp | undefined => {
  const [y0, x, y] = toNet(...from);
  const [y1, x1, z1] = toNet(...to);
  const turn = ((((Math.atan2(y, x) * 180) / Math.PI - SKIN + 720) % 360) * SPOKES) / 360;
  const far = Math.hypot(x, y);
  const outer = Math.max(0, RINGS.findIndex((r) => far <= r));
  const light = Math.max(-1, Math.min(1, Math.log2(Math.max(0.02, y1) / Math.max(0.02, y0)) / 1.2));
  let next = warp;
  for (const s of [Math.floor(turn), Math.floor(turn) + 1])
    for (const n of outer > 0 ? [outer - 1, outer] : [0]) {
      const id = knotId(s % SPOKES, n);
      const [px, py] = placeOf(next, id);
      next = pullKnot(next, id, { at: [px + x1 - x, py + z1 - y], light: Math.max(-1, Math.min(1, (next?.[id]?.light ?? 0) + light)) });
    }
  return next;
};

/** Gently from one knot to the next, so a pull has no crease in it. */
const ease = (t: number) => t * t * (3 - 2 * t);
export const runWarp = (warp: ColourWarp, buf: Float32Array) => {
  // The rings with the middle under them, which is one knot whatever the spoke.
  const rows = [0, ...RINGS];
  const pull = new Float32Array(SPOKES * rows.length * 3);
  for (let s = 0; s < SPOKES; s++)
    for (let n = 0; n < rows.length; n++) {
      const k = warp[n === 0 ? MIDDLE : knotId(s, n - 1)];
      if (k) pull.set([k.dx, k.dy, k.light], (s * rows.length + n) * 3);
    }
  const at = (s: number, n: number, c: number) => pull[((s % SPOKES) * rows.length + n) * 3 + c];
  for (let i = 0; i < buf.length; i += 3) {
    const [r, g, b] = [buf[i], buf[i + 1], buf[i + 2]];
    const [y, u, v] = toNet(r, g, b);
    const far = Math.hypot(u, v);
    const turn = ((((Math.atan2(v, u) * 180) / Math.PI - SKIN + 720) % 360) * SPOKES) / 360;
    const s0 = Math.floor(turn) % SPOKES;
    const fs = ease(turn - Math.floor(turn));
    let n0 = 0;
    while (n0 < rows.length - 2 && far >= rows[n0 + 1]) n0++;
    const fn = ease(clamp01((far - rows[n0]) / (rows[n0 + 1] - rows[n0])));
    const mix = (c: number) => (1 - fn) * ((1 - fs) * at(s0, n0, c) + fs * at(s0 + 1, n0, c)) + fn * ((1 - fs) * at(s0, n0 + 1, c) + fs * at(s0 + 1, n0 + 1, c));
    const [dx, dy, dl] = [mix(0), mix(1), mix(2)];
    if (dx === 0 && dy === 0 && dl === 0) continue;
    const light = clamp01(y * 2 ** (dl * 1.2));
    const [r1, g1, b1] = fromNet(light, u + dx, v + dy);
    // One stronger than a screen can show is made weaker, not cut off: cut, it would turn to another colour. Black and white have no room for any.
    let keep = 1;
    for (const c of [r1, g1, b1]) {
      if (c > 1) keep = Math.min(keep, (1 - light) / (c - light));
      else if (c < 0) keep = Math.min(keep, light / (light - c));
    }
    buf[i] = clamp01(light + keep * (r1 - light));
    buf[i + 1] = clamp01(light + keep * (g1 - light));
    buf[i + 2] = clamp01(light + keep * (b1 - light));
  }
};

/* ---------- The RGB Mixer ---------- */

/** What red, green and blue are each made of; `mono`: all three of the first row, a black and white picture. */
export interface ColourMix {
  /** Red out of red, green and blue; then green's three; then blue's. -2 to 2. */
  rows: [number, number, number, number, number, number, number, number, number];
  mono?: boolean;
  /** A colour is as light as it was, whatever it is made of. */
  keepLight?: boolean;
}
export const PLAIN_MIX: ColourMix = { rows: [1, 0, 0, 0, 1, 0, 0, 0, 1], keepLight: true };
/** Black and white as the eye sees it, where its sliders start. */
export const MONO_ROW: [number, number, number] = [KR, KG, KB];
export const mixChanged = (m: ColourMix | undefined): boolean => Boolean(m) && (Boolean(m!.mono) || m!.rows.some((v, i) => v !== PLAIN_MIX.rows[i]));
export const cleanMix = (raw: unknown): ColourMix | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const m = raw as Partial<ColourMix>;
  const rows = PLAIN_MIX.rows.map((none, i) => r3(num(Array.isArray(m.rows) ? m.rows[i] : undefined, -2, 2, none))) as ColourMix['rows'];
  const out: ColourMix = { rows, ...(m.mono === true && { mono: true }), ...(m.keepLight === true && { keepLight: true }) };
  return mixChanged(out) ? out : undefined;
};
export const runMix = (m: ColourMix, buf: Float32Array) => {
  const k = m.rows;
  for (let i = 0; i < buf.length; i += 3) {
    const [r, g, b] = [buf[i], buf[i + 1], buf[i + 2]];
    let out = [k[0] * r + k[1] * g + k[2] * b, k[3] * r + k[4] * g + k[5] * b, k[6] * r + k[7] * g + k[8] * b];
    if (m.mono) out = [out[0], out[0], out[0]];
    else if (m.keepLight) {
      const by = KR * r + KG * g + KB * b - (KR * out[0] + KG * out[1] + KB * out[2]);
      out = out.map((v) => v + by);
    }
    for (let c = 0; c < 3; c++) buf[i + c] = clamp01(out[c]);
  }
};

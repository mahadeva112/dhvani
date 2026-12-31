import path from 'node:path';
import fs from 'node:fs';
import { windowMask } from './clipFx.js';

/*
 * A look that is a graph of nodes with windows (services/colourGraph.ts
 * compileGraph), in the MP4: its steps as ffmpeg's filters. Picture 0 is what
 * comes in; each step makes the next from those before it, reading them
 * through tables (lut3d, in tetrahedra as the preview reads them). Everything
 * is in 12 bits. Outside its time each filter hands on its first picture, so
 * what comes in goes out untouched.
 */

const num = (v, digits = 5) => String(Number(Number(v).toFixed(digits)));
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const MAX_STEPS = 48;

/** Steps from a request made safe; `bad()` makes the error to throw. */
export const stepSettings = (raw, windowOf, bad) => {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_STEPS) throw bad();
  return raw.map((s, n) => {
    const part = (p) => {
      if (!p || !Number.isInteger(p.reg) || p.reg < 0 || p.reg > n) throw bad();
      if (p.lut === undefined || p.lut === null) return { reg: p.reg };
      const size = Number(p.lut.size);
      if (!Number.isInteger(size) || size < 2 || size > 65 || typeof p.lut.data !== 'string') throw bad();
      const bytes = Buffer.from(p.lut.data, 'base64');
      if (bytes.length !== size ** 3 * 6) throw bad();
      return { reg: p.reg, lut: { size, bytes } };
    };
    if (s?.kind === 'add') {
      if (!Array.isArray(s.of) || s.of.length < 1 || s.of.length > 24) throw bad();
      return { kind: 'add', base: part(s.base), of: s.of.map(part) };
    }
    if (s?.kind !== 'merge') throw bad();
    const window = s.window ? windowOf(s.window) : null;
    if (s.window && !window) throw bad();
    return { kind: 'merge', a: part(s.a), b: part(s.b), ...(s.weight && { weight: part(s.weight) }), ...(window && { window }), ...(fin(s.amount) && { amount: Math.min(1, Math.max(0, s.amount)) }) };
  });
};

const cube = ({ size, bytes }) => {
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let i = 0; i < size ** 3; i++) lines.push([0, 1, 2].map((c) => (bytes.readUInt16LE((i * 3 + c) * 2) / 65535).toFixed(6)).join(' '));
  return `${lines.join('\n')}\n`;
};

/** Every table and window mask of the steps as a file beside the job; the steps then name them. */
export const writeStepFiles = async (steps, dir, name) => {
  let n = 0;
  for (const s of steps) {
    for (const p of [s.a, s.b, s.weight, s.base, ...(s.of ?? [])])
      if (p?.lut) {
        p.file = path.join(dir, `${name}_step${n++}.cube`);
        await fs.promises.writeFile(p.file, cube(p.lut));
      }
    if (s.window) {
      s.maskFile = path.join(dir, `${name}_step${n++}.pgm`);
      await fs.promises.writeFile(s.maskFile, Buffer.concat([Buffer.from('P5\n256 256\n255\n'), Buffer.from(windowMask(s.window, 256))]));
    }
  }
};

/**
 * The filters from `input` to `output` (labels). `on`: when it works, as an
 * enable expression. `place(window, 'x' | 'y', size)`: where the middle of a
 * window is, in pixels, as an expression of the time.
 */
export const stepFilters = (steps, { input, output, tag, width, height, on, place, filePath, format }) => {
  const time = `enable='${on}'`;
  const out = [];
  // How often each picture is read, so it is split into as many.
  const uses = new Map([[0, 0]]);
  // One laid over all of the other does not read what is under it.
  const covers = (s) => !s.window && !s.weight && s.amount === undefined;
  const parts = (s) => (s.kind === 'add' ? [s.base, ...s.of] : covers(s) ? [s.b] : [s.a, s.b, s.weight].filter(Boolean));
  for (const s of steps) for (const p of parts(s)) uses.set(p.reg, (uses.get(p.reg) ?? 0) + 1);
  // A window needs a picture of the frame's own size and rate to be laid on black.
  for (const s of steps) if (s.window) uses.set(0, uses.get(0) + 1);
  const taken = new Map();
  const label = (reg) => {
    const n = taken.get(reg) ?? 0;
    taken.set(reg, n + 1);
    return `[${tag}r${reg}_${n}]`;
  };
  const make = (reg, from) => {
    const n = uses.get(reg) ?? 0;
    const names = Array.from({ length: n }, (_, i) => `[${tag}r${reg}_${i}]`).join('');
    if (n === 0) return `${from}nullsink`;
    return n === 1 ? `${from}null${names}` : `${from}split=${n}${names}`;
  };
  out.push(make(0, `${input}format=gbrp12le,`));
  let made = 0;
  const read = (p) => {
    const from = label(p.reg);
    if (!p.file) return from;
    const to = `[${tag}p${made++}]`;
    out.push(`${from}lut3d=file=${filePath(p.file)}:interp=tetrahedral:${time}${to}`);
    return to;
  };
  steps.forEach((s, n) => {
    const reg = n + 1;
    const last = reg === steps.length;
    const end = last ? `${tag}end` : `${tag}o${reg}`;
    if (s.kind === 'add') {
      const base = read(s.base);
      const of = s.of.map(read);
      out.push(`${base}${of.join('')}mix=inputs=${of.length + 1}:weights='${[1 - of.length, ...of.map(() => 1)].join(' ')}':scale=1:${time}[${end}]`);
    } else {
      let mask = null;
      if (s.window) {
        const mw = Math.max(2, Math.round(s.window.w * width));
        const mh = Math.max(2, Math.round(s.window.h * height));
        const to = `[${tag}m${n}]`;
        out.push(
          `${label(0)}format=gbrp,drawbox=c=black:t=fill[${tag}k${n}]`,
          `movie=${filePath(s.maskFile)},scale=${mw}:${mh}:flags=bilinear,format=gbrp[${tag}s${n}]`,
          `[${tag}k${n}][${tag}s${n}]overlay=x='${place(s.window, 'x', 'main_w')}-overlay_w/2':y='${place(s.window, 'y', 'main_h')}-overlay_h/2':eval=frame:eof_action=repeat:format=gbrp,format=gbrp12le${s.window.outside ? ',negate' : ''}${to}`
        );
        mask = to;
      }
      if (s.weight) {
        const w = read(s.weight);
        if (mask) {
          const to = `[${tag}w${n}]`;
          out.push(`${mask}${w}blend=all_mode=multiply${to}`);
          mask = to;
        } else mask = w;
      }
      if (covers(s)) out.push(`${read(s.b)}null[${end}]`);
      else {
      const a = read(s.a);
      const b = read(s.b);
      if (mask) out.push(`${a}${b}${mask}maskedmerge=${time}[${end}]`);
      // `normal` lays its first picture over its second.
      else out.push(`${b}${a}blend=all_mode=normal:all_opacity=${num(s.amount, 4)}:${time}[${end}]`);
      }
    }
    if (!last) out.push(make(reg, `[${end}]`));
  });
  out.push(`[${tag}end]format=${format}${output}`);
  return out;
};

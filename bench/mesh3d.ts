// Bench: 3D layers side by side, drawn by the engine the app and the MP4 use. window.grid(cases, seconds, columns).
import '../index.css';
import { compReady } from '../services/comp/item.ts';
import { normalizeComp, type Comp } from '../services/comp/model.ts';
import { renderComp } from '../services/comp/render.ts';
import { buildPreset } from '../services/comp/presets.ts';

const grid = async (cases: [string, unknown][], t = 1.6, cols = 3, bg = '#3a3f4a') => {
  const root = document.getElementById('root')!;
  root.style.cssText = `display:grid;gap:2px;grid-template-columns:repeat(${cols},1fr)`;
  root.replaceChildren();
  const out: Record<string, string> = {};
  for (const [name, given] of cases) {
    const comp = (given as Comp).layers ? (given as Comp) : normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 4, layers: Array.isArray(given) ? given : [given] })!;
    await compReady(comp).catch(() => undefined);
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = Math.round((960 * comp.h) / comp.w);
    canvas.style.width = '100%';
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const errors = new Set<string>();
    const start = performance.now();
    renderComp(ctx, comp, t, canvas.width, canvas.height, { errors });
    ctx.getImageData(0, 0, 1, 1);
    out[name] = `${Math.round(performance.now() - start)} ms${errors.size ? ` ${[...errors]}` : ''}`;
    const cell = document.createElement('div');
    cell.style.cssText = 'font:11px sans-serif;color:#ff0';
    cell.append(canvas, name);
    root.append(cell);
  }
  return out;
};
Object.assign(window, { grid, buildPreset });

/** The same words in several looks at full size, one part of each: window.big([[name, comp, seconds?]], seconds, [x, y, w, h]). */
const big = async (cases: [string, Comp, number?][], t = 2.2, crop = [300, 330, 1024, 370], bg = '#0c0f16') => {
  const root = document.getElementById('root')!;
  root.style.cssText = 'display:block';
  root.replaceChildren();
  const out: Record<string, string> = {};
  for (const [name, comp, at] of cases) {
    await compReady(comp).catch(() => undefined);
    const full = Object.assign(document.createElement('canvas'), { width: comp.w, height: comp.h });
    const ctx = full.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, comp.w, comp.h);
    const errors = new Set<string>();
    const start = performance.now();
    renderComp(ctx, comp, at ?? t, comp.w, comp.h, { errors });
    ctx.getImageData(0, 0, 1, 1);
    out[name] = `${Math.round(performance.now() - start)} ms ${[...errors]}`;
    const seen = Object.assign(document.createElement('canvas'), { width: crop[2], height: crop[3] });
    seen.style.display = 'block';
    seen.getContext('2d')!.drawImage(full, -crop[0], -crop[1]);
    const label = Object.assign(document.createElement('div'), { textContent: name });
    label.style.cssText = 'font:11px sans-serif;color:#ff0;height:14px';
    root.append(seen, label);
  }
  window.scrollTo(0, 0);
  return out;
};
/** A ready 3D title in Hindi with its first layer changed. */
const title = (more: Record<string, unknown> = {}, preset = 'gold-floor', words = 'महाशिवरात्रि') => {
  const made = buildPreset(preset, { text: words, font: 'Kalam', weight: 700, size: 260, w: 1920, h: 1080 })!;
  Object.assign(made.layers[0], more);
  return made;
};
Object.assign(window, { big, title });

/** Flat words flying in from behind the viewer, as in a promo's opening; `samples` as the old eight, or left to the engine. */
const flying = (samples?: number, effects: unknown[] = []) =>
  normalizeComp({
    w: 1920, h: 1080, fps: 25, duration: 2, ...(samples ? { blurSamples: samples } : {}),
    layers: [{
      id: 't', type: 'text', motionBlur: true, effects,
      text: { text: 'महाशिवरात्रि', font: 'Kalam', weight: 700, size: 260, fill: '#ffe9c4', justify: 'center' },
      transform: { anchor: [0, -70], position: [955, 520], scale: { k: [{ t: 0, v: [900, 900], e: 'outExpo' }, { t: 0.5, v: [100, 100] }] }, rotation: { k: [{ t: 0, v: -14, e: 'outExpo' }, { t: 0.5, v: 0 }] } },
    }],
  })!;
Object.assign(window, { flying });

/** Milliseconds a frame takes while it plays at full size, the first (which measures the letters) apart. */
const pace = async (comp: Comp, frames = 12, from = 0.4) => {
  await compReady(comp).catch(() => undefined);
  const ctx = Object.assign(document.createElement('canvas'), { width: comp.w, height: comp.h }).getContext('2d', { willReadFrequently: false })!;
  const took: number[] = [];
  for (let k = 0; k < frames; k++) {
    const start = performance.now();
    ctx.clearRect(0, 0, comp.w, comp.h);
    renderComp(ctx, comp, from + k / comp.fps, comp.w, comp.h);
    ctx.getImageData(0, 0, 1, 1);
    took.push(performance.now() - start);
  }
  const rest = took.slice(1).sort((a, b) => a - b);
  return { first: Math.round(took[0]), typical: Math.round(rest[rest.length >> 1]), slowest: Math.round(rest[rest.length - 1]) };
};
/** The ready title as older projects have it: no surroundings. */
const older = (preset = 'gold-floor', more: Record<string, unknown> = {}) => {
  const made = title(more, preset);
  for (const l of made.layers) delete l.surroundings;
  return made;
};
Object.assign(window, { pace, older });

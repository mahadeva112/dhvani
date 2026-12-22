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

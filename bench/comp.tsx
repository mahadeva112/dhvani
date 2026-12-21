// Bench: the motion engine's demo comps drawn frame by frame (a sheet per demo, and a scrubbable player).
import { renderComp } from '../services/comp/render.ts';
import { compReady } from '../services/comp/item.ts';
import { DEMOS } from './comp-demos.ts';
import { COMP_PRESETS, buildPreset } from '../services/comp/presets.ts';

const root = document.getElementById('root')!;
const params = new URLSearchParams(location.search);
const only = params.get('demo');
const frames = Number(params.get('frames') ?? 8);
const tw = 160;
const th = 90;

const all: Record<string, import('../services/comp/model.ts').Comp> = params.get('presets')
  ? Object.fromEntries(COMP_PRESETS.map((p) => [p.id, buildPreset(p.id, { text: params.get('text') ?? p.name.toUpperCase() })!]))
  : DEMOS;

const run = async () => {
  for (const [name, comp] of Object.entries(all)) {
    if (only && name !== only) continue;
    await compReady(comp);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;margin:4px 0;align-items:center';
    const label = document.createElement('div');
    label.textContent = name;
    label.style.cssText = 'width:90px;color:#ccc;font:12px sans-serif';
    row.appendChild(label);
    for (let k = 0; k < frames; k++) {
      const t = (comp.duration * k) / frames;
      const c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      c.title = `${name} @ ${t.toFixed(2)}s`;
      const ctx = c.getContext('2d')!;
      const errors = new Set<string>();
      const t0 = performance.now();
      renderComp(ctx, comp, t, tw, th, { errors });
      const ms = performance.now() - t0;
      ctx.fillStyle = '#e0262b';
      ctx.font = '10px sans-serif';
      ctx.fillText(`${t.toFixed(2)}s ${ms.toFixed(0)}ms${errors.size ? ' ERR ' + [...errors].join(';') : ''}`, 3, 11);
      row.appendChild(c);
    }
    root.appendChild(row);
  }
  document.title = 'comp bench ready';
};
void run();

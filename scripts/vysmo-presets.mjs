/*
 * Writes services/motion/vysmoPresets.ts from the @vysmo/text package (MIT):
 *   node scripts/vysmo-presets.mjs <folder with its dist/presets/*.js>
 * Its px become letter heights (its samples are set at 80 px), its curves the
 * app's names, so each one is an own animation (services/motion/build.ts) that
 * can be opened and changed layer by layer.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const EM = 80;
const dir = process.argv[2];
if (!dir) throw new Error('Give the folder that holds enter.js, exit.js, emphasis.js and generated.js.');

// The files are plain `export const name = { … }` data: read as data, never run as modules.
const found = new Map();
for (const file of ['enter', 'exit', 'emphasis', 'generated']) {
  const src = readFileSync(join(dir, `${file}.js`), 'utf8');
  for (const m of src.matchAll(/export const \w+ = (\{[\s\S]*?\n\});/g)) {
    const json = m[1].replace(/(\{|,|\n)(\s*)([A-Za-z]\w*):/g, '$1$2"$3":').replace(/([{,]\s*)([A-Za-z]\w*):/g, '$1"$2":').replace(/,(\s*[}\]])/g, '$1');
    const p = JSON.parse(json);
    if (typeof p.name === 'string') found.set(p.name, p);
  }
}

const PROP = { opacity: 'opacity', translateX: 'x', translateY: 'y', translateZ: 'z', scale: 'scale', scaleX: 'scaleX', scaleY: 'scaleY', rotate: 'turn', rotateZ: 'turn', rotateX: 'tiltX', rotateY: 'tiltY', skewX: 'skewX', skewY: 'skewY', blur: 'blur' };
const ALIAS = { power1: 'quad', power2: 'cubic', power3: 'quart', power4: 'quint' };
const PX = new Set(['x', 'y', 'z', 'blur']);
const round = (v) => Math.round(v * 1000) / 1000;
const value = (v, prop) => {
  const one = (n) => round(PX.has(prop) ? n / EM : n);
  if (typeof v === 'number') return one(v);
  return v.min === v.max ? one(v.min) : [one(v.min), one(v.max)];
};
const pivot = (o) => (o ? [o.x, o.y, ...(o.z ? [round(o.z / EM)] : [])] : undefined);
const ease = (e) => e?.replace(/^(\w+)\./, (_, k) => `${ALIAS[k] ?? k}.`);
const order = (o) => (o && o !== 'start' ? o : undefined);
const nameOf = (id) => {
  const words = id.split('-').map((w) => (w === 'x' || w === 'y' || w === 'z' ? w.toUpperCase() : w));
  const s = words.join(' ').replace(/ word( |$)/, ', words$1');
  return s[0].toUpperCase() + s.slice(1);
};

const rows = [...found.values()].map((p) => {
  const [part, id] = p.name.split('/');
  const anim = {
    by: { character: 'letters', word: 'words', line: 'lines' }[p.split ?? 'character'],
    gap: p.stagger ?? 30,
    order: order(p.staggerOrder),
    pivot: pivot(p.transformOrigin),
    lens: p.perspective ? round(p.perspective / EM) : undefined,
    rest: part === 'emphasis' ? (p.repeatDelay ?? 700) : undefined,
    layers: p.animations.map((a) => {
      const prop = PROP[a.prop];
      if (!prop) throw new Error(`${p.name}: ${a.prop} is not something the app moves.`);
      return {
        prop,
        from: value(a.from, prop),
        to: value(a.to, prop),
        ms: a.duration ?? 600,
        delay: a.delay || undefined,
        ease: ease(a.ease),
        gap: a.stagger,
        order: a.staggerOrder,
        jitter: a.jitterDelay || undefined,
        pivot: pivot(a.transformOrigin),
        lens: a.perspective ? round(a.perspective / EM) : undefined,
      };
    }),
  };
  return [part, id, nameOf(id), anim];
});
const rank = { enter: 0, exit: 1, emphasis: 2 };
rows.sort((a, b) => rank[a[0]] - rank[b[0]] || a[1].localeCompare(b[1], 'en', { numeric: true }));

writeFileSync(
  'services/motion/vysmoPresets.ts',
  `/*
 * ${rows.length} text animations from @vysmo/text 0.5.0, kept as layers (services/motion/build.ts).
 * Written by scripts/vysmo-presets.mjs: change that, not this.
 *
${readFileSync(join(dir, 'LICENSE'), 'utf8').trim().split('\n').map((l) => ` * ${l}`.trimEnd()).join('\n')}
 */
import type { BuildAnim } from './build.ts';

type Row = ['enter' | 'exit' | 'emphasis', string, string, BuildAnim];
export const VYSMO: Row[] = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`
);
console.log(rows.length, 'written;', rows.filter((r) => r[0] === 'enter').length, 'in,', rows.filter((r) => r[0] === 'exit').length, 'out,', rows.filter((r) => r[0] === 'emphasis').length, 'emphasis');

/*
 * Writes public/icons/tabler.json from the @tabler/icons package (MIT):
 *   node scripts/tabler-icons.mjs <folder with icons.json and tabler-nodes-*.json>
 * One row an icon: [id, name, kind, words it is found by, its lines, the parts
 * of it that are filled, its filled look]. Every stroke starts with an
 * absolute M, so an icon can be drawn on stroke by stroke like a pen.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Give the folder that holds icons.json, tabler-nodes-outline.json, tabler-nodes-filled.json and LICENSE.');
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const info = read('icons.json');
const outline = read('tabler-nodes-outline.json');
const filled = read('tabler-nodes-filled.json');

const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const round = (n) => String(Math.round(n * 1000) / 1000).replace(/^(-?)0\./, '$1.');
/** The numbers after a command; an arc's two flags may be written with nothing between them. */
const numbers = (text, cmd) => {
  const out = [];
  const re = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
  let at = 0;
  while (at < text.length) {
    if (cmd === 'a' && (out.length % 7 === 3 || out.length % 7 === 4)) {
      const m = /[01]/.exec(text.slice(at));
      if (!m) break;
      out.push(Number(m[0]));
      at += m.index + 1;
      continue;
    }
    re.lastIndex = at;
    const m = re.exec(text);
    if (!m) break;
    out.push(Number(m[0]));
    at = re.lastIndex;
  }
  return out;
};
/** A path with each of its strokes started by an absolute M; the rest stays as it is written. */
const absoluteStarts = (d) => {
  let [x, y, sx, sy] = [0, 0, 0, 0];
  let out = '';
  for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e[+-]?\d+[^a-zA-Z]*)*)/g)) {
    const c = letter.toLowerCase();
    const rel = letter === c;
    const n = numbers(rest, c);
    const size = ARGS[c];
    if (size === undefined || (size && (n.length === 0 || n.length % size))) throw new Error(`Cannot read ${d}`);
    if (c === 'z') {
      [x, y] = [sx, sy];
      out += 'z';
      continue;
    }
    for (let i = 0; i < n.length; i += size) {
      const a = n.slice(i, i + size);
      if (c === 'm' && i === 0) {
        x = rel ? x + a[0] : a[0];
        y = rel ? y + a[1] : a[1];
        [sx, sy] = [x, y];
        out += `M${round(x)} ${round(y)}`;
        continue;
      }
      const cmd = c === 'm' ? (rel ? 'l' : 'L') : letter;
      out += cmd + a.map(round).join(' ');
      if (c === 'h') x = rel ? x + a[0] : a[0];
      else if (c === 'v') y = rel ? y + a[0] : a[0];
      else {
        x = rel ? x + a[size - 2 < 0 ? 0 : (c === 'm' ? 0 : size - 2)] : a[c === 'm' ? 0 : size - 2];
        y = rel ? y + a[c === 'm' ? 1 : size - 1] : a[c === 'm' ? 1 : size - 1];
      }
    }
  }
  return out;
};

const kindOf = { Mood: 'Faces', Brand: 'Brand logos', 'E-commerce': 'Shopping', 'Version control': 'Development', Extensions: 'Document', Logic: 'Math', Computers: 'Devices', Laundry: 'Household' };
const nameOf = (id) => {
  const s = id.replace(/^(brand|mood)-/, '').replace(/-/g, ' ');
  return s[0].toUpperCase() + s.slice(1);
};
const rows = Object.entries(info)
  .filter(([id]) => outline[id])
  .map(([id, about]) => {
    const parts = outline[id].map(([, a]) => a);
    const join = (list) => list.map((a) => absoluteStarts(a.d)).join('');
    const lines = join(parts.filter((a) => a.stroke !== 'none'));
    const solid = join(parts.filter((a) => a.fill === 'currentColor'));
    const full = filled[id] ? join(filled[id].map(([, a]) => a)) : '';
    const kind = kindOf[about.category] ?? about.category ?? 'Other';
    const words = [...new Set((about.tags ?? []).map(String).flatMap((t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u)))].filter((t) => t && !id.split('-').includes(t));
    return [id, nameOf(id), kind, words.join(' '), lines, solid, full];
  })
  .sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/tabler.json', `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
copyFileSync(join(dir, 'LICENSE'), 'public/icons/LICENSE.txt');
console.log(rows.length, 'icons;', rows.filter((r) => r[6]).length, 'with a filled look;', new Set(rows.map((r) => r[2])).size, 'kinds');

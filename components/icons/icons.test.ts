import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fitIcon, isSlanted, parsePath, snapLine } from './fitIcon.ts';
import { BAR_SIZES, ICON_PX, ICON_STEPS, lineWidth, mayBeInBar, sizeFromClass } from './iconSize.ts';
import { appIconsModule } from '../../scripts/vite-plugin-icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

test('a path is read whole: relative steps, flags run together, moves with more pairs', () => {
  assert.deepEqual(parsePath('M2 3h4v5H1z'), [
    { c: 'M', x: 2, y: 3 },
    { c: 'L', x: 6, y: 3 },
    { c: 'L', x: 6, y: 8 },
    { c: 'L', x: 1, y: 8 },
    { c: 'Z' },
  ]);
  assert.deepEqual(parsePath('m6 9 6 6 6-6'), [
    { c: 'M', x: 6, y: 9 },
    { c: 'L', x: 12, y: 15 },
    { c: 'L', x: 18, y: 9 },
  ]);
  assert.deepEqual(parsePath('M0 0a2 2 0 012 2')[1], { c: 'A', rx: 2, ry: 2, rot: 0, large: 0, sweep: 1, x: 2, y: 2 });
  assert.deepEqual(parsePath('M0 0C1 0 2 1 2 2S3 4 4 4')[2], { c: 'C', x1: 2, y1: 3, x2: 3, y2: 4, x: 4, y: 4 });
});

test('a line goes to where one of its edges is on a whole pixel, half a pixel away at most', () => {
  for (const width of [1, 1.25, 1.5, 2.25])
    for (let p = 0; p < 20; p += 0.137) {
      const q = snapLine(p, width, 10);
      const edge = Math.min(...[q - width / 2, q + width / 2].map((e) => Math.abs(e - Math.round(e))));
      assert.ok(edge < 1e-9, `${p} at ${width}`);
      assert.ok(Math.abs(q - p) <= 0.5 + 1e-9);
    }
});

test('a box is sharp on all four sides at every size, and closes its corners', () => {
  const box = [['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }]] as const;
  for (const size of [10, 12, 14, 16, 18, 20]) {
    const width = lineWidth(size);
    const { lines, fills } = fitIcon(box, size, width);
    assert.equal(fills.length, 1);
    const at = parsePath(lines[0]).flatMap((g) => (g.c === 'Z' ? [] : [g]));
    for (const side of [Math.min(...at.map((g) => g.x)), Math.max(...at.map((g) => g.x)), Math.min(...at.map((g) => g.y)), Math.max(...at.map((g) => g.y))]) {
      const edge = Math.min(...[side - width / 2, side + width / 2].map((e) => Math.abs(e - Math.round(e))));
      assert.ok(edge < 0.002, `${side} at ${size}`);
      assert.ok(side >= 0 && side <= size);
    }
  }
});

test('a circle stays round, an open mark gets no soft inside, a tick is drawn a little wider when small', () => {
  const [d] = fitIcon([['circle', { cx: 12, cy: 12, r: 9 }]], 14, 1.25).lines;
  const [, , rx, ry] = numbers(d);
  assert.equal(rx, ry);
  const tick = [['path', { d: 'M20 6 9 17l-5-5' }]] as const;
  assert.deepEqual(fitIcon(tick, 14, 1.5).fills, []);
  assert.ok(isSlanted(tick));
  assert.ok(!isSlanted([['path', { d: 'M5 12h14' }]]));
  assert.ok(lineWidth(12, true) > lineWidth(12));
});

test('the size comes from the icon’s own classes, in whole pixels at every spacing', () => {
  assert.equal(sizeFromClass('w-3.5 h-3.5 text-slate-400', 'compact'), 12);
  assert.equal(sizeFromClass('shrink-0 w-4 h-4', 'normal'), 16);
  assert.equal(sizeFromClass('w-[18px] h-[18px]', 'roomy'), 18);
  assert.equal(sizeFromClass('max-w-4 text-white', 'normal'), null);
  assert.equal(sizeFromClass(undefined, 'normal'), null);
  assert.ok(mayBeInBar('w-4 h-4') && !mayBeInBar('w-4.5 h-4') && !mayBeInBar('w-3 h-3'));
  for (const sizes of Object.values(ICON_PX)) for (const px of Object.values(sizes)) assert.equal(px % 2, 0);
});

test('index.css gives the boxes the same sizes, and the bars theirs', async () => {
  const css = (await readFile(path.join(root, 'index.css'), 'utf8')).replace(/\r\n/g, '\n');
  const own = { normal: ':root', compact: ':root[data-spacing="compact"]', roomy: ':root[data-spacing="roomy"]' } as const;
  for (const [spacing, selector] of Object.entries(own) as [keyof typeof ICON_PX, string][]) {
    const line = css.split('\n').find((l) => l.startsWith(`${selector} { --icon-2:`));
    assert.ok(line, spacing);
    for (const step of ICON_STEPS) assert.ok(line.includes(`--icon-${step.replace('.', '-')}: ${ICON_PX[spacing][step]}px;`), `${spacing} ${step}`);
  }
  for (const step of ICON_STEPS)
    for (const side of ['w', 'h']) assert.ok(css.includes(`svg.lucide:is(.${side}-${step.replace('.', '\\.')}, .size-${step.replace('.', '\\.')}) {`), `${side}-${step}`);
  for (const { inside, px } of BAR_SIZES) {
    const at = css.indexOf(`${inside} :is(svg.w-3\\.5, svg.w-4)`);
    assert.ok(at >= 0, inside);
    assert.ok(css.slice(css.indexOf('{', at)).startsWith(`{ width: ${px}px; height: ${px}px; }`), inside);
  }
});

test('every icon the app imports is in the module, under the name it is asked by', async () => {
  const made = await appIconsModule(root);
  for (const name of ['Scissors', 'AlertTriangle', 'TriangleAlert', 'Loader2', 'Image', 'Grid3X3', 'Subtitles', 'X']) assert.match(made, new RegExp(` as ${name}[, ]`), name);
});

test('every one of Lucide’s drawings can be fitted', async () => {
  const made = await appIconsModule(root);
  let n = 0;
  for (const m of made.matchAll(/createAppIcon\((\{[\s\S]*?\n\})\);/g)) {
    const icon = new Function(`return ${m[1]}`)() as { name: string; size: number; node: Parameters<typeof fitIcon>[0] };
    for (const size of [10, 14, 18]) {
      const { lines, fills } = fitIcon(icon.node, size, lineWidth(size), icon.size);
      assert.equal(lines.length, icon.node.length, icon.name);
      for (const d of [...lines, ...fills]) assert.ok(!/NaN|Infinity|undefined/.test(d), icon.name);
    }
    n += 1;
  }
  assert.ok(n > 1000);
});

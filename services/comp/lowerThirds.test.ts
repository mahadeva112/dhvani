import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { CLEAN_LOWER_THIRDS, buildLowerThird, lowerThirdById, newLowerThirdItem } from './lowerThirds.ts';
import { controlValue, heldTime, isTall, withControl } from './controls.ts';
import { normalizeComp, type Comp, type Layer } from './model.ts';
import { keyedAt, isKeyed } from './value.ts';
import { checkExpression } from './expression.ts';
import { normalizeTextItems, pickedMotion, textFrameKey } from '../textOverlay.ts';
import { changeText, newAgentText, textOptions } from '../agentText.ts';
import { BUNDLED_FONTS } from '../bundledFonts.ts';

const layer = (c: Comp, id: string) => c.layers.find((l) => l.id === id)!;
const control = (c: Comp, id: string) => c.controls!.find((x) => x.id === id)!;
/** Every expression anywhere in a comp. */
const expressions = (o: unknown): string[] =>
  !o || typeof o !== 'object' ? [] : [...(typeof (o as { x?: unknown }).x === 'string' ? [(o as { x: string }).x] : []), ...Object.values(o).flatMap(expressions)];
/** Every keyed property. */
const keyed = (o: unknown): { k: { t: number; v: unknown }[] }[] => (!o || typeof o !== 'object' ? [] : isKeyed(o as never) ? [o as never] : Object.values(o).flatMap(keyed));

test('nine lower thirds, each a comp whose layers, mattes and settings are all there', () => {
  assert.equal(CLEAN_LOWER_THIRDS.length, 9);
  assert.equal(new Set(CLEAN_LOWER_THIRDS.map((d) => d.id)).size, 9);
  for (const d of CLEAN_LOWER_THIRDS) {
    const c = buildLowerThird(d);
    const ids = new Set(c.layers.map((l) => l.id));
    assert.equal(ids.size, c.layers.length, d.id);
    for (const l of c.layers) {
      if (l.parent) assert.ok(ids.has(l.parent), `${d.id} ${l.id} parent`);
      if (l.matte) assert.ok(ids.has(l.matte.layer), `${d.id} ${l.id} matte`);
    }
    for (const x of c.controls!) assert.notEqual(controlValue(c, x), undefined, `${d.id} ${x.id}`);
    for (const x of c.controls!) for (const { layer: id, path } of [...x.to, ...(x.tall ?? [])]) {
      const at = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], layer(c, id));
      assert.notEqual(at, undefined, `${d.id} ${x.id}: ${id}.${path}`);
    }
    for (const x of expressions(c.layers)) assert.equal(checkExpression(x), null, `${d.id}: ${x}`);
    assert.deepEqual(normalizeComp(JSON.parse(JSON.stringify(c))), c, `${d.id} survives a save`);
  }
});

test('the way out is the way in played backwards', () => {
  for (const d of CLEAN_LOWER_THIRDS) {
    const c = buildLowerThird(d);
    const moves = keyed(c.layers);
    assert.ok(moves.length >= 5, d.id);
    for (const p of moves)
      for (const t of [0.2, 0.6, 0.9, 1.3, 1.8]) {
        const [a, b] = [JSON.stringify(keyedAt(p.k, t)), JSON.stringify(keyedAt(p.k, c.duration - t))];
        const [x, y] = [a, b].map((s) => (s.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number));
        assert.ok(x.every((v, i) => Math.abs(v - y[i]) < 0.02), `${d.id} at ${t}: ${a} ${b}`);
      }
  }
});

test('a clip of any length keeps the way in at its start and the way out at its end', () => {
  const c = { duration: 6, fixedEnds: { in: 2, out: 2 } };
  assert.equal(heldTime(c, 500, 20000), 500);
  assert.equal(heldTime(c, 10000, 20000), 4000);
  assert.equal(heldTime(c, 19500, 20000), 5500);
  assert.equal(heldTime(c, 20000, 20000), 6000);
  // Too short for both: both play, quicker.
  assert.equal(heldTime(c, 500, 2000), 1000);
  assert.equal(heldTime(c, 1500, 2000), 5000);
  assert.equal(heldTime(c, 1000, 2000), 2000);
  // Never backwards.
  for (const len of [900, 3900, 4100, 5000, 6000, 9000]) {
    let last = -1;
    for (let ms = 0; ms <= len; ms += 20) {
      const t = heldTime(c, ms, len);
      assert.ok(t >= last - 1e-6, `${len} at ${ms}`);
      last = t;
    }
  }
  // A comp without fixed ends plays as it did.
  assert.equal(heldTime({ duration: 6 }, 9000, 20000), 9000);
});

test('its settings change its words, font, size and colours, and leave what Motion took away', () => {
  const c = buildLowerThird(lowerThirdById('clean-tag')!, { name: 'Ada' });
  const named = withControl(c, 'name', 'Grace Hopper');
  assert.equal(layer(named, 'name').text!.text, 'Grace Hopper');
  assert.equal(layer(c, 'name').text!.text, 'Ada');
  assert.equal(controlValue(withControl(c, 'plateColor', '#112233'), control(c, 'plateColor')), '#112233');
  assert.match(JSON.stringify(layer(withControl(c, 'plateColor', '#112233'), 'line2')), /#112233/);
  assert.deepEqual(layer(withControl(c, 'size', 1.5), 'place').transform!.scale, [150, 150]);
  assert.equal(layer(withControl(c, 'font', 'Khand'), 'cut').text!.font, 'Khand');
  const cut: Comp = { ...c, layers: c.layers.filter((l: Layer) => l.id !== 'role') };
  assert.equal(controlValue(cut, control(cut, 'role')), undefined);
  assert.equal(withControl(cut, 'role', 'x').layers.length, cut.layers.length);
});

test('Indian letters are set to clear the plate, and back for Latin ones; a size set by hand stays', () => {
  assert.ok(isTall('সদ্গুরু') && isTall('सद्गुरु') && !isTall('Renée “Ann” – O’Neil'));
  const d = lowerThirdById('clean-ribbon')!;
  const latin = buildLowerThird(d, { name: 'Ada' });
  const bangla = withControl(latin, 'name', 'সদ্গুরু');
  assert.notEqual(layer(bangla, 'name').text!.size, layer(latin, 'name').text!.size);
  assert.deepEqual(layer(bangla, 'cut').text!.size, layer(bangla, 'name').text!.size);
  assert.deepEqual(layer(bangla, 'name'), layer(buildLowerThird(d, { name: 'সদ্গুরু' }), 'name'));
  assert.equal(layer(withControl(bangla, 'name', 'Ada'), 'name').text!.size, layer(latin, 'name').text!.size);
  layer(latin, 'name').text!.size = 50;
  assert.equal(layer(withControl(latin, 'name', 'সদ্গুরু'), 'name').text!.size, 50);
});

test('a text on the timeline keeps it through a save, shows it whole when picked, and holds still pictures', () => {
  const t = newLowerThirdItem(CLEAN_LOWER_THIRDS[0], 3, 60, 9 / 16);
  assert.deepEqual([t.comp!.w, t.comp!.h], [1080, 1920]);
  const [saved] = normalizeTextItems(JSON.parse(JSON.stringify([{ ...t, end: 33 }])));
  assert.deepEqual(saved.comp, t.comp);
  // Its still middle is one picture, however long.
  assert.equal(textFrameKey(saved, 10000), textFrameKey(saved, 20000));
  assert.notEqual(textFrameKey(saved, 500), textFrameKey(saved, 600));
  assert.ok(pickedMotion(saved, saved.start).ms! >= t.comp!.fixedEnds!.in * 1000);
});

test('an AI app can add one and change its words', () => {
  assert.ok((JSON.stringify(textOptions('titles', 'clean')).match(/clean-/g) ?? []).length >= 9);
  const t = newAgentText({ start: 1, preset: 'clean-chip', text: 'সদ্গুরু', sub: 'যোগী' }, 60, 16 / 9);
  assert.equal(layer(t.comp!, 'role').text!.text, 'যোগী');
  const { item } = changeText(t, { text: 'Ada', sub: 'Author' });
  assert.equal(layer(item.comp!, 'name').text!.text, 'Ada');
  assert.equal(layer(item.comp!, 'role').text!.text, 'Author');
});

test('its font comes with Dhvani', () => {
  const f = BUNDLED_FONTS.find((x) => x.family === 'Montserrat')!;
  assert.ok(existsSync(new URL(`../../public/${f.file}`, import.meta.url)) && existsSync(new URL('../../public/fonts/OFL-Montserrat.txt', import.meta.url)));
});

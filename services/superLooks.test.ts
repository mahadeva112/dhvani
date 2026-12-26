import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { BUNDLED_FONTS } from './bundledFonts.ts';
import { keyLookOf } from './myStyle.ts';
import { superText, type MeasureText } from './story.ts';
import { SUPER_LOOKS, lookStyle } from './superLooks.ts';

const TALL = 9 / 16;
const span = { start: 0, end: 3 };
/** Every line's letters at their own size. */
const measure: MeasureText = (t, aspect) => {
  const scale = keyLookOf(t).look.scale ?? 1;
  const lines = t.text.split('\n');
  const w = Math.max(...lines.map((l, i) => l.length * (lines.length > 1 && i === lines.length - 1 ? scale : 1)));
  return { w: (w * t.size * 0.5) / 100 / aspect, h: (lines.length * t.size * 1.2) / 100 };
};

test('every design makes a Hindi text whole, its key word on a line of its own, inside the picture', () => {
  for (const { id } of SUPER_LOOKS) {
    const t = superText('a', 'आपके जीवन में असीम खुशहाली', 'असीम खुशहाली', span, {}, TALL, measure, id);
    assert.equal(t.text.replace(/\s+/g, ' '), 'आपके जीवन में असीम खुशहाली', id);
    assert.equal(t.text.split('\n').at(-1), 'असीम खुशहाली', id);
    assert.ok(measure(t, TALL).w <= 0.87, `${id} ${measure(t, TALL).w}`);
    assert.ok(!t.shade?.tracking, id);
  }
});

test('a text that is all key word is drawn as one', () => {
  const s = lookStyle('cinema', 'महाशिवरात्रि', '');
  assert.ok((s.size as number) > (lookStyle('cinema', 'आपके जीवन में असीम खुशहाली', '').size as number));
});

test('what the user has taught goes over a design; no design is the plain text', () => {
  const t = superText('a', 'one sacred night', 'sacred night', span, { color: '#ff0000', size: 9 }, TALL, measure, 'headline');
  assert.deepEqual([t.color, t.size], ['#ff0000', superText('a', 'one sacred night', 'sacred night', span, { size: 9 }, TALL, measure).size]);
  assert.deepEqual(lookStyle('plain', 'x', ''), {});
  assert.deepEqual(superText('a', 'one two', '', span, {}, TALL, measure, 'plain'), superText('a', 'one two', '', span, {}, TALL, measure));
});

test('the fonts that come with the app are there, with their licences', () => {
  for (const f of BUNDLED_FONTS) assert.ok(existsSync(new URL(`../public/${f.file}`, import.meta.url)), f.file);
  for (const licence of ['OFL-Eczar-Hind-Tiro.txt', 'OFL-Indian-languages.txt']) assert.ok(existsSync(new URL(`../public/fonts/${licence}`, import.meta.url)), licence);
});

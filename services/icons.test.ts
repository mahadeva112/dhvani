import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decoIconName, iconDeco, iconFromSvg, normalizeIcon } from './iconItem.ts';
import { BRANDS, findIcons, iconKinds, iconsFromRows, libraryIcon, lookOf } from './iconLibrary.ts';
import { drawTextItem, newIconItem, newTextItem, normalizeTextItems, textFrameKey, textMotion, withMotion, type TextItem } from './textOverlay.ts';
import { normalizeDecos } from './textDeco.ts';
import { asksForIcon, changeCaptionStyle, changeText, iconOptions, withAgentIcon } from './agentText.ts';
import { DEFAULT_CAPTION_STYLE } from './captionStyle.ts';
import { screenStills } from './screenTextStills.ts';

const icons = iconsFromRows(JSON.parse(readFileSync('public/icons/tabler.json', 'utf8')));
const first = (q: string) => findIcons(icons, q)[0]?.id;

test('every icon in the library can be drawn, and each stroke starts where it says', () => {
  assert.ok(icons.length > 5600);
  assert.equal(new Set(icons.map((i) => i.id)).size, icons.length);
  for (const icon of icons) for (const look of ['line', 'filled'] as const) {
    const made = libraryIcon(icon, look);
    assert.deepEqual(normalizeIcon(JSON.parse(JSON.stringify(made))), made, icon.id);
    // Only absolute moves: a pen can be lifted between any two strokes.
    assert.ok(!/m/.test(`${made.line ?? ''}${made.solid ?? ''}`), icon.id);
  }
  assert.ok(icons.filter((i) => i.filled).length > 1300);
});

test('icons are found by name, by use, and in Bangla and Hindi', () => {
  assert.equal(first('phone'), 'phone');
  assert.equal(first('ফোন'), 'phone');
  assert.equal(first('हृदय'), 'heart');
  assert.equal(first('ভালোবাসা'), 'heart');
  assert.equal(first('ধ্যান'), 'yoga');
  assert.equal(first('om'), 'om');
  assert.equal(first('smile'), 'mood-smile');
  assert.equal(first('youtube'), 'brand-youtube');
  assert.equal(first('arrow right'), 'arrow-right');
  assert.deepEqual(findIcons(icons, 'qqqzz'), []);
  assert.ok(findIcons(icons, 'heart', 'filled').every((i) => i.filled));
  const kinds = iconKinds(icons);
  assert.equal(kinds[kinds.length - 1].id, BRANDS);
  assert.equal(kinds.reduce((n, k) => n + k.count, 0), icons.length);
});

test('an icon is saved with its shape, and nothing but path data gets in', () => {
  const heart = libraryIcon(icons.find((i) => i.id === 'heart')!, 'filled');
  assert.equal(lookOf(heart), 'filled');
  const item = newIconItem(heart, 2, 20);
  const [saved] = normalizeTextItems(JSON.parse(JSON.stringify([item])));
  assert.deepEqual(saved.icon, heart);
  assert.equal(saved.text, 'Heart');
  assert.equal(normalizeIcon({ line: '<script>alert(1)</script>' }), undefined);
  assert.equal(normalizeIcon({ line: 'url(#x)' }), undefined);
  assert.equal(normalizeTextItems([{ ...item, icon: { line: 'nonsense!' } }])[0].icon, undefined);
  // It goes to Resolve and the MP4 as any text does.
  assert.equal(screenStills([item], 'p').length, 1);
});

test('a new icon keeps clear of what shows in the middle', () => {
  const icon = libraryIcon(icons[0]);
  assert.equal(newIconItem(icon, 0, 20).y, 0.5);
  const there = { ...newTextItem(0, 20, 'a'), y: 0.5 };
  assert.ok(Math.abs(newIconItem(icon, 0, 20, [there]).y - 0.5) >= 0.1);
});

test('an SVG file is read as lines or filled, as it is drawn', () => {
  const lines = iconFromSvg('<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><path d="M0 0h10"/></svg>', 'mine')!;
  assert.equal(lines.line, 'M0 0h10');
  assert.equal(lines.solid, undefined);
  assert.equal(lines.stroke, 1.5);
  const solid = iconFromSvg('<svg viewBox="0 0 10 20"><path fill="#f00" d="M0 0h10v20z"/></svg>', 'mine')!;
  assert.equal(solid.solid, 'M0 0h10v20z');
  assert.equal(solid.vh, 20);
  assert.equal(iconFromSvg('<svg><rect width="3" height="3"/></svg>', 'x'), null);
});

test('an icon beside a text is one of its shapes, by its own name', () => {
  const d = iconDeco(libraryIcon(icons.find((i) => i.id === 'map-pin')!), '#ffffff');
  const [saved] = normalizeDecos([JSON.parse(JSON.stringify(d))])!;
  assert.equal(decoIconName(saved), 'Map pin');
  assert.ok(Math.abs(saved.line! - (2 / 24) * 1.1) < 1e-9);
  assert.equal(decoIconName({ shape: 'star' }), null);
});

test('every animation moves an icon as one letter', () => {
  // A canvas that only notes what is asked of it.
  const drawn = (item: TextItem, t: number) => {
    const calls: string[] = [];
    const ctx = new Proxy({ globalAlpha: 1, filter: 'none', measureText: (s: string) => ({ width: s.length * 10 }) } as Record<string, unknown>, {
      get: (o, k: string) => (k in o ? o[k] : (...a: unknown[]) => (calls.push(`${k}(${a.map((v) => (typeof v === 'number' ? v.toFixed(3) : '')).join()})`), { addColorStop() {} })),
      set: (o, k: string, v) => ((o[k] = v), true),
    }) as unknown as CanvasRenderingContext2D;
    const box = drawTextItem(ctx, item, 1920, 1080, textMotion(item, t));
    return { box: box!, moves: calls.filter((c) => /^(translate|scale|rotate|transform)/.test(c)).join(' ') };
  };
  const base = { ...newIconItem(libraryIcon(icons.find((i) => i.id === 'star')!), 0, 6), animIn: 'none' as const, animOut: 'none' as const, start: 0, end: 5 };
  const still = drawn(base, 2);
  assert.ok(Math.abs(still.box.h - 0.24 * 1080) < 1e-6 && Math.abs(still.box.w - still.box.h) < 1e-6);
  for (const made of [withMotion(base, 'v-enter-spin-scatter'), withMotion(base, 'rise'), { ...base, animIn: 'cascade' as const }, withMotion(base, 'v-enter-flip-x')]) {
    assert.notEqual(drawn(made, 0.12).moves, still.moves);
    assert.equal(drawn(made, 3).moves, still.moves);
  }
  assert.notEqual(textFrameKey(withMotion(base, 'v-enter-fade-up'), 40), textFrameKey(withMotion(base, 'v-enter-fade-up'), 200));
});

test('an AI app asks for an icon by name', () => {
  const asked = withAgentIcon({ icon: 'phone', color: '#ff0000' }, icons);
  assert.equal((asked.icon as { id: string }).id, 'phone');
  assert.equal(asked.text, 'Phone');
  assert.ok((withAgentIcon({ icon: { name: 'heart', look: 'filled' } }, icons).icon as { solid?: string }).solid);
  assert.throws(() => withAgentIcon({ icon: 'qqqzz' }, icons), /No icon/);
  assert.equal(iconOptions(icons, 'phone').items[0].id, 'phone');
  assert.ok(iconOptions(icons).items.length <= 60);
});

test('an AI app puts an icon beside the words by its name', () => {
  const change = { shade: { deco: [{ icon: 'phone', side: 'right', color: '#22c55e', size: 2.2 }, { kind: 'bar', color: '#ffffff' }] } };
  assert.ok(asksForIcon(change));
  assert.ok(!asksForIcon({ shade: { deco: [{ kind: 'bar' }] } }) && !asksForIcon({ text: 'x' }));
  const { item, ignored } = changeText({ ...newTextItem(0, 10, 't'), text: '98765' }, withAgentIcon(change, icons));
  assert.deepEqual(ignored, []);
  const [icon, bar] = item.shade!.deco!;
  assert.equal(decoIconName(icon), 'Phone');
  assert.equal(icon.side, 'right');
  assert.ok(Math.abs(icon.line! - (2 / 24) * 2.2) < 1e-9);
  assert.equal(bar.kind, 'bar');
});

test('an AI app animates every caption, one part at a time', () => {
  const one = changeCaptionStyle(DEFAULT_CAPTION_STYLE, { motion: 'v-enter-fade-up', size: 6 });
  assert.equal(one.motion, 'v-enter-fade-up');
  assert.equal(one.size, 6);
  const two = changeCaptionStyle(one, { motion: 'v-exit-fade-down' });
  assert.deepEqual(Object.keys(two.motionBuild!).sort(), ['in', 'out']);
  const own = changeCaptionStyle(two, { motionBuild: { in: { by: 'words', gap: 80, layers: [{ prop: 'draw', from: 0, to: 1, ms: 600 }] }, out: null } });
  assert.equal(own.motionBuild!.in!.by, 'words');
  assert.equal(own.motionBuild!.out, undefined);
  assert.equal(changeCaptionStyle(own, { motionBuild: null }).motion, '');
  assert.equal(changeCaptionStyle(own, { motion: 'pop' }).motion, 'pop');
  // Anything else leaves the animation as it is.
  assert.deepEqual(changeCaptionStyle(own, { color: '#ff0000' }).motionBuild, own.motionBuild);
});

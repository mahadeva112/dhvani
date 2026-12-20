import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decoFrameKey, decoIn, decoLeave, decoSpans, newDeco, normalizeBackdrop, normalizeDecos, normalizePicture, shapeDeco, shapeFromSvg, textPartRects, withAlpha } from './textDeco.ts';
import { normalizeShade } from './textShade.ts';
import { normalizeTextItems } from './textOverlay.ts';
import { TEMPLATES, templateText } from './motion/templateText.ts';

test('a shape comes in on its own timing and leaves as the text ends', () => {
  const bar = newDeco('bar');
  assert.equal(decoIn(bar, 0), 0);
  assert.equal(decoIn(bar, 5000), 1);
  assert.equal(decoLeave(0, 1, 1000, 5000), 1);
  assert.ok(decoLeave(0, 1, 4990, 5000) < 0.05);
  const spans = decoSpans([bar], 5000);
  assert.deepEqual(spans[0], [0, 700]);
  // Still stretches share one key; moving ones step.
  assert.equal(decoFrameKey([bar], 2000, 5000), decoFrameKey([bar], 3000, 5000));
  assert.notEqual(decoFrameKey([bar], 100, 5000), decoFrameKey([bar], 300, 5000));
});

test('shapes, backdrop and picture are kept in a look and made safe on load', () => {
  const shade = normalizeShade({ deco: [newDeco('frame'), { kind: 'nope' }], backdrop: { on: true, mode: 'gradient', color: '#112233' }, picture: { on: true, src: 'javascript:x' } });
  assert.equal(shade?.deco?.length, 1);
  assert.equal(shade?.backdrop?.color, '#112233');
  assert.equal(shade?.picture?.src, '');
  assert.equal(normalizeDecos('x'), undefined);
  assert.equal(normalizeBackdrop(null), undefined);
  assert.equal(normalizePicture(undefined), undefined);
});

test('every MotionCaption template becomes a text that survives a save', () => {
  assert.ok(TEMPLATES.length >= 150);
  for (const tpl of TEMPLATES) {
    const item = templateText(tpl, 2, 60);
    assert.equal(item.preset, tpl.preset, tpl.id);
    assert.ok(item.size >= 2 && item.size <= 30, `${tpl.id} size ${item.size}`);
    assert.ok(item.x > 0 && item.x < 1 && item.y > 0 && item.y < 1, tpl.id);
    const [back] = normalizeTextItems([item]);
    assert.deepEqual(back.shade?.deco?.length ?? 0, item.shade?.deco?.length ?? 0, tpl.id);
    assert.deepEqual(back.words, item.words, tpl.id);
  }
});

test('backdrop gradient can fade to clear: #rrggbbaa and transparent become an end opacity', () => {
  const b = normalizeBackdrop({ on: true, mode: 'gradient', color: '#00000000', color2: '#000000', opacity2: 0.9 })!;
  assert.deepEqual([b.color, b.opacity1, b.color2, b.opacity2], ['#000000', 0, '#000000', 0.9]);
  const t = normalizeBackdrop({ on: true, mode: 'gradient', color: '#112233', color2: 'transparent' })!;
  assert.deepEqual([t.color2, t.opacity2], ['#112233', 0]);
  assert.equal(withAlpha('#ff0000', 0.5), 'rgba(255,0,0,0.500)');
  assert.equal(withAlpha('#ff0000', 1), '#ff0000');
});

test('drawn shapes: a ready shape by id, an SVG file read, unsafe path data left out', () => {
  const [star, own, bad] = [
    normalizeDecos([{ kind: 'path', shape: 'star', color: '#ffcc00' }])![0],
    shapeFromSvg('<svg viewBox="0 0 300 120"><path d="M0 0 L300 120"/><path d="M10 10 L20 20"/></svg>'),
    normalizeDecos([{ kind: 'path', path: 'M0 0 L10 10"/><script>' }]),
  ];
  assert.deepEqual([star.kind, star.vw, star.fill, star.path?.startsWith('M50 5')], ['path', 100, true, true]);
  assert.deepEqual(own, { path: 'M0 0 L300 120 M10 10 L20 20', vw: 300, vh: 120 });
  assert.equal(bad, undefined);
  assert.equal(shapeFromSvg('<svg><rect/></svg>'), null);
  assert.equal(shapeDeco('speed').side, 'right');
});

test('a text\'s parts: box, shapes and picture each have their own place; a hidden shape has none', () => {
  const block = { x: 100, y: 50, w: 200, h: 40 };
  const parts = textPartRects(
    { box: { on: true, padX: 0.5, padY: 0.25, cover: 'block' }, deco: [{ kind: 'bar', color: '#ffffff', side: 'left', size: 0.2, gap: 0.5 }, { kind: 'line', color: '#ffffff', hidden: true }] },
    block,
    20,
    1000,
    false
  );
  assert.deepEqual(parts.map((p) => p.key), ['box', 'deco:0']);
  assert.deepEqual(parts[0].rect, { x: 90, y: 45, w: 220, h: 50 });
  assert.deepEqual(parts[1].rect, { x: 86, y: 50, w: 4, h: 40 });
  assert.equal(parts[1].movable, true);
  assert.equal(normalizeDecos([{ kind: 'bar', color: '#ffffff', hidden: true }])?.[0].hidden, true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decoFrameKey, decoIn, decoLeave, decoSpans, newDeco, normalizeBackdrop, normalizeDecos, normalizePicture } from './textDeco.ts';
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

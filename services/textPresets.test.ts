import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTextPreset, presetHolds, presetOfText } from './textPresets.ts';
import { newTextItem, normalizeTextItems } from './textOverlay.ts';

const made = () => normalizeTextItems([{ ...newTextItem(5, 60, 'a'), text: 'আজ থেকে', x: 0.3, y: 0.7, size: 12, shapeSize: 8, effect: 'neon', color: '#ff00aa', animIn: 'stomp', loop: 'wordmark', amounts: { in: { size: 2 } }, titleTune: undefined }])[0];

test('a preset keeps the look and the animation with every number, never the words, time or place', () => {
  const look = presetOfText(made());
  assert.equal(look.effect, 'neon');
  assert.equal(look.shapeSize, 8);
  assert.equal(look.animIn, 'stomp');
  assert.deepEqual(look.amounts, { in: { size: 2 } });
  assert.equal((look as Record<string, unknown>).text, undefined);
  assert.equal((look as Record<string, unknown>).x, undefined);
  assert.deepEqual(presetHolds(look), { look: true, motion: true });
  const onlyMotion = presetOfText(made(), { look: false, motion: true });
  assert.deepEqual(presetHolds(onlyMotion), { look: false, motion: true });
});

test('a preset used on another text gives it the preset, keeping its own words, time and place', () => {
  const other = { ...newTextItem(20, 60, 'b'), text: 'Other words', x: 0.8, y: 0.1 };
  const next = applyTextPreset(other, presetOfText(made()));
  assert.equal(next.text, 'Other words');
  assert.equal(next.start, 20);
  assert.equal(next.x, 0.8);
  assert.equal(next.effect, 'neon');
  assert.equal(next.size, 12);
  assert.equal(next.shapeSize, 8);
  assert.equal(next.animIn, 'stomp');
  assert.deepEqual(next.amounts, { in: { size: 2 } });
  // An animation-only preset leaves the look as it was.
  const moved = applyTextPreset(other, presetOfText(made(), { look: false, motion: true }));
  assert.equal(moved.effect, other.effect);
  assert.equal(moved.animIn, 'stomp');
  // A preset from someone else's file is checked: nothing unsafe comes in.
  const odd = applyTextPreset(other, { animIn: 'nope', size: 999, color: 'red' } as never);
  assert.equal(odd.animIn, 'none');
  assert.equal(odd.size, 30);
  assert.equal(odd.color, '#ffffff');
});

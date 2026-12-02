import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphemes, newTextItem, normalizeTextItems, textMotion, typedText } from './textOverlay.ts';

test('newTextItem starts at the playhead, three seconds, inside the video', () => {
  const item = newTextItem(5, 60, 'a');
  assert.equal(item.start, 5);
  assert.equal(item.end, 8);
  const late = newTextItem(59.8, 60, 'b');
  assert.ok(late.start <= 59.5 && late.end <= 60 && late.end > late.start);
});

test('normalizeTextItems drops broken ones and keeps fields in range', () => {
  const items = normalizeTextItems([null, { text: 'no id' }, { id: 'x', text: 'हाँ', start: 4, end: 2, x: 3, size: 99, effect: 'sparkle', animIn: 'pop', color: 'red' }]);
  assert.equal(items.length, 1);
  const [x] = items;
  assert.equal(x.end, 4.2);
  assert.equal(x.x, 1);
  assert.equal(x.size, 30);
  assert.equal(x.effect, 'plain');
  assert.equal(x.animIn, 'pop');
  assert.equal(x.color, '#ffffff');
  assert.deepEqual(normalizeTextItems('nope'), []);
});

test('textMotion: in over animSeconds, out over the last of it, never more than half', () => {
  const item = { start: 10, end: 14, animIn: 'fade' as const, animOut: 'fade' as const, animSeconds: 0.5 };
  assert.deepEqual(textMotion(item, 10), { inShare: 0, outShare: 0 });
  assert.deepEqual(textMotion(item, 10.25), { inShare: 0.5, outShare: 0 });
  assert.deepEqual(textMotion(item, 12), { inShare: 1, outShare: 0 });
  assert.deepEqual(textMotion(item, 13.75), { inShare: 1, outShare: 0.5 });
  const short = { start: 0, end: 0.4, animIn: 'pop' as const, animOut: 'none' as const, animSeconds: 1 };
  assert.equal(textMotion(short, 0.2).inShare, 1);
});

test('typedText types whole letters: a conjunct or a vowel sign never splits', () => {
  assert.deepEqual(graphemes('ध्यान'), ['ध्या', 'न']);
  assert.equal(typedText('ध्यान', 0.5), 'ध्या');
  assert.equal(typedText('ध्यान', 1), 'ध्यान');
  assert.equal(typedText('abc', 0), '');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAPTION_STYLE, captionFont, layoutCaption, normalizeCaptionStyle } from './captionStyle.ts';
import { captionWordTimes, sayingWordAt } from './videoEdit.ts';

// Every letter 10 px wide, a space 10 px too.
const measure = (t: string) => t.length * 10;

test('normalizeCaptionStyle fills gaps and keeps numbers in range', () => {
  assert.deepEqual(normalizeCaptionStyle(null), DEFAULT_CAPTION_STYLE);
  const s = normalizeCaptionStyle({ size: 99, boxOpacity: -1, color: 'red', place: 'side' as never, font: '  Arial ' });
  assert.equal(s.size, 15);
  assert.equal(s.boxOpacity, 0);
  assert.equal(s.color, DEFAULT_CAPTION_STYLE.color);
  assert.equal(s.place, 'bottom');
  assert.equal(s.font, 'Arial');
});

test('captionFont falls back to fonts with Indian scripts', () => {
  const font = captionFont({ ...DEFAULT_CAPTION_STYLE, font: 'Arial', bold: false }, 40.4);
  assert.match(font, /^400 40px "Arial", "Nirmala UI", "Noto Sans Devanagari"/);
});

test('layoutCaption centres each line and numbers words across lines', () => {
  const style = { ...DEFAULT_CAPTION_STYLE, size: 10, margin: 10, place: 'bottom' as const };
  const l = layoutCaption('ab cd\nefg', style, 1000, 500, measure);
  assert.equal(l.fontPx, 50);
  assert.deepEqual(l.words.map((w) => [w.text, w.index]), [['ab', 0], ['cd', 1], ['efg', 2]]);
  // "ab cd" is 50 px wide, centred on 1000.
  assert.equal(l.words[0].x, 475);
  assert.equal(l.words[1].x, 505);
  assert.equal(l.words[2].x, 485);
  // Two lines of 65 px, ending 50 px above the bottom.
  assert.equal(l.boxes.length, 2);
  assert.ok(Math.abs(l.boxes[1].y + l.boxes[1].height - (500 - 50)) < 4);
});

test('layoutCaption puts the block at the top or the middle', () => {
  const top = layoutCaption('a', { ...DEFAULT_CAPTION_STYLE, size: 10, margin: 10, place: 'top' }, 100, 500, measure);
  assert.ok(top.boxes[0].y < 60 && top.boxes[0].y >= 50);
  const mid = layoutCaption('a', { ...DEFAULT_CAPTION_STYLE, size: 10, place: 'middle' }, 100, 500, measure);
  const centre = mid.boxes[0].y + mid.boxes[0].height / 2;
  assert.ok(Math.abs(centre - 250) < 4);
});

test('captionWordTimes uses the measured words when they match, else spreads by length', () => {
  const words = [
    { start: 0.9, end: 1.1 },
    { start: 1.2, end: 1.5 },
    { start: 1.6, end: 2 },
    { start: 5, end: 6 },
  ];
  assert.deepEqual(captionWordTimes({ start: 1, end: 2, text: 'a bb\nccc' }, words), words.slice(0, 3));
  const spread = captionWordTimes({ start: 1, end: 2, text: 'aa bbbbbb' }, words);
  assert.equal(spread.length, 2);
  assert.ok(Math.abs(spread[0].end - 1.25) < 1e-9);
  assert.ok(Math.abs(spread[1].end - 2) < 1e-9);
  assert.deepEqual(captionWordTimes({ start: 1, end: 2, text: '  ' }, words), []);
});

test('sayingWordAt keeps a word lit until the next begins', () => {
  const times = [
    { start: 1, end: 1.2 },
    { start: 1.5, end: 1.8 },
  ];
  assert.equal(sayingWordAt(times, 0.9), -1);
  assert.equal(sayingWordAt(times, 1), 0);
  assert.equal(sayingWordAt(times, 1.4), 0);
  assert.equal(sayingWordAt(times, 1.6), 1);
  assert.equal(sayingWordAt([], 1), -1);
});

test('captionPresets: a hand pick beats Smart Auto, which beats Take turns, which beats the one for all', async () => {
  const { captionPresets, autoLitWords, captionAnimAt } = await import('./captionStyle.ts');
  const cues = [
    { start: 0, end: 2, text: 'one', motion: 'fade' },
    { start: 2, end: 4, text: 'two' },
    { start: 4, end: 6, text: 'three' },
    { start: 6, end: 6, text: 'empty' },
  ];
  const all = normalizeCaptionStyle({ motion: 'fade' });
  assert.deepEqual([...captionPresets(all, cues).values()], ['fade', 'fade', 'fade']);
  const turns = normalizeCaptionStyle({ motion: 'fade', pattern: { ids: ['pop', 'slam'], every: 1, order: 'seq', seed: 1 } });
  const picked = [...captionPresets(turns, [...cues]).values()];
  assert.equal(picked[0], 'fade');
  assert.notEqual(picked[1], picked[2]);
  const smart = normalizeCaptionStyle({ smart: { on: true, mood: 'cinematic', seed: 1 } });
  const bySmart = [...captionPresets(smart, [...cues]).values()];
  assert.equal(bySmart[0], 'fade');
  assert.ok(bySmart.slice(1).every((id) => id.length > 0));
  assert.equal(captionAnimAt(normalizeCaptionStyle({}), cues, cues[1], 3).play, null);
  assert.deepEqual([...autoLitWords('last', ['a', 'b', 'c'])], [2]);
  assert.deepEqual([...autoLitWords('longest', ['a', 'hello,', 'hey'])], [1]);
  assert.deepEqual([...autoLitWords('numbers', ['only', '5', 'मिनट', '२०'])], [1, 3]);
  assert.equal(autoLitWords('off', ['a']).size, 0);
});

test('normalizeCaptionStyle keeps the motion settings in range', () => {
  const s = normalizeCaptionStyle({ motion: 'nope', motionSpeed: 9, motionOut: 'spin' as never, autoWord: 'all' as never });
  assert.equal(s.motion, '');
  assert.equal(s.motionSpeed, 3);
  assert.equal(s.motionOut, 'preset');
  assert.equal(s.autoWord, 'off');
});

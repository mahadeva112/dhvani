import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAPTION_STYLE, captionFont, layoutCaption, lookOnCaptions, motionOnCaptions, motionOnEvery, normalizeCaptionStyle, type CaptionLookPatch } from './captionStyle.ts';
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

test('Words at a time shows a caption a few words at a time, timed as they are said', async () => {
  const { chunkCaptions, chunkGroups, normalizeCaptionStyle } = await import('./captionStyle.ts');
  const style = normalizeCaptionStyle({ chunk: 2 });
  const cue = { start: 10, end: 14, text: 'one two three four five', words: { '3': { color: '#ff0000' } } };
  const times = [10, 10.8, 11.6, 12.4, 13.2].map((s) => ({ start: s, end: s + 0.6 }));
  const out = chunkCaptions(style, [cue], () => times);
  assert.deepEqual(out.map((c) => c.text), ['one two', 'three four', 'five']);
  assert.deepEqual(out.map((c) => c.start), [10, 11.6, 13.2]);
  assert.equal(out[2].end, 14);
  // A word's own look stays on that word in its piece.
  assert.deepEqual(out[1].words, { '1': { color: '#ff0000' } });
  // Whole captions come back as they are; one caption can be whole by itself.
  assert.equal(chunkCaptions(normalizeCaptionStyle({}), [cue], () => times)[0], cue);
  assert.equal(chunkCaptions(style, [{ ...cue, chunk: 'all' as const }], () => times).length, 1);
  // Auto breaks at a long pause and after a phrase ends.
  const auto = chunkGroups(['a', 'b,', 'c', 'd'], [0, 0.3, 0.6, 2].map((s) => ({ start: s, end: s + 0.2 })), 'auto');
  assert.deepEqual(auto, [[0, 2], [2, 3], [3, 4]]);
});

test('stacked captions: lit words get a big line of their own, small words share theirs', () => {
  const measure = (t: string) => t.length * 10;
  const style = { ...DEFAULT_CAPTION_STYLE, size: 10, stack: true };
  const scale = (i: number) => (i === 2 || i === 3 ? 1.8 : 1);
  const l = layoutCaption('If you dont make', style, 1000, 500, measure, scale);
  const lines = [...new Set(l.words.map((w) => w.y))];
  assert.equal(lines.length, 2);
  assert.deepEqual(l.words.filter((w) => w.y === lines[1]).map((w) => w.text), ['dont', 'make']);
  assert.ok(l.boxes[1].height > l.boxes[0].height);
  const flat = layoutCaption('If you dont make', { ...style, stack: false }, 1000, 500, measure, scale);
  assert.equal(new Set(flat.words.map((w) => w.y)).size, 1);
  assert.equal(normalizeCaptionStyle({ stack: true, stackScale: 9 }).stackScale, 3);
});

test('an animation goes on every picked caption; all of them picked, it is the one for all', () => {
  const style = { ...DEFAULT_CAPTION_STYLE, smart: { ...DEFAULT_CAPTION_STYLE.smart, on: true } };
  const captions = [{ text: 'a', motion: 'wave' }, { text: 'b' }, { text: 'c' }] as { text: string; motion?: string }[];
  const some = motionOnCaptions(style, captions, [1, 2], 'pop');
  assert.equal(some.style, style);
  assert.deepEqual(some.captions.map((c) => c.motion), ['wave', 'pop', 'pop']);
  const all = motionOnCaptions(style, captions, [0, 1, 2], 'pop');
  assert.equal(all.style.motion, 'pop');
  assert.equal(all.style.smart.on, false);
  assert.deepEqual(all.captions.map((c) => c.motion), [undefined, undefined, undefined]);
  // The only caption, picked on its own, keeps its own.
  assert.equal(motionOnCaptions(style, [{}], [0], 'pop').style, style);
  assert.equal(motionOnEvery(style, [{}], 'pop').style.motion, 'pop');
});

test('a look goes on every picked caption, each staying where it was moved to', () => {
  const style = DEFAULT_CAPTION_STYLE;
  const next = { ...style, color: '#ff0000' };
  const captions: { look?: CaptionLookPatch }[] = [{ look: { color: '#00ff00', offsetX: 0.2 } }, {}, {}];
  const some = lookOnCaptions(style, next, captions, [0, 1]);
  assert.equal(some.style, style);
  assert.deepEqual(some.captions.map((c) => c.look), [{ color: '#ff0000', offsetX: 0.2 }, { color: '#ff0000' }, undefined]);
  const all = lookOnCaptions(style, next, captions, [0, 1, 2]);
  assert.equal(all.style, next);
  assert.deepEqual(all.captions.map((c) => c.look), [{ offsetX: 0.2 }, undefined, undefined]);
});

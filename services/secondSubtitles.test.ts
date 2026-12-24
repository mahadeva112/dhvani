import assert from 'node:assert/strict';
import test from 'node:test';
import { cuesFromSrtText, cuesFromWords, lookOfText, secondSubtitles } from './secondSubtitles.ts';
import { normalizeTextItems } from './textOverlay.ts';

const line = (text: string, start: number, each: number, more = {}) => ({ id: 'l', who: '', start, end: 0, dub: [], guessed: { original: false, dub: false }, original: text.split(' ').map((t, i) => ({ text: t, start: start + i * each, end: start + (i + 0.8) * each })), ...more });

test('the original’s words are cut at sentences, pauses and length, never over each other', () => {
  const cues = cuesFromWords([line('Hello there. How are you today my dear old friend of so many good years?', 1, 0.3), line('Yes', 7, 0.3)] as never);
  assert.equal(cues[0].text, 'Hello there.');
  assert.ok(cues.every((c) => c.text.length <= 42));
  assert.ok(cues.every((c, n) => n === 0 || c.start >= cues[n - 1].end));
  assert.equal(cues.at(-1)!.end, 7.8, 'one word stays long enough to read');
});

test('an .srt becomes the track, in the look the track had', () => {
  const cues = cuesFromSrtText('1\n00:00:01,000 --> 00:00:03,000\nNamaste\n\n2\n00:00:04,000 --> 00:00:05,000\nji\n');
  const first = secondSubtitles(cues);
  assert.deepEqual(first.map((t) => [t.text, t.start, t.end, t.sub2]), [['Namaste', 1, 3, true], ['ji', 4, 5, true]]);
  const again = secondSubtitles(cues, lookOfText({ ...first[0], color: '#ff0000' }));
  assert.equal(again[1].color, '#ff0000');
  assert.notEqual(again[0].id, first[0].id);
  // Kept when the project is opened again.
  assert.equal(normalizeTextItems(JSON.parse(JSON.stringify(first)))[1].sub2, true);
});

test('a line too long for one cue is cut evenly, no word left on its own', () => {
  const words = 'My voice, you know, was the only tool I had.'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.28 }));
  const cues = cuesFromWords([{ original: words, tight: false } as unknown as Parameters<typeof cuesFromWords>[0][number]]);
  assert.equal(cues.length, 2);
  assert.ok(cues.every((c) => c.text.split(' ').length > 2), JSON.stringify(cues.map((c) => c.text)));
  assert.equal(cues.map((c) => c.text).join(' '), 'My voice, you know, was the only tool I had.');
});

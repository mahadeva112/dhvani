import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSegment } from '../types';
import { heardTags, insertTagAt, linePieces, originalAt, pauseSeconds, removeTagAt, sourceLinePieces } from './lineTags.ts';

test('a tag goes before any word, after the tags already there, and comes out again', () => {
  const line = '[calm] वे एक विचार थे, इस बात का विचार';
  assert.equal(insertTagAt(line, 4, 'pause 0.6s'), '[calm] वे एक विचार थे, [pause 0.6s] इस बात का विचार');
  assert.equal(insertTagAt(line, 0, 'serious'), '[calm] [serious] वे एक विचार थे, इस बात का विचार');
  assert.equal(insertTagAt(line, 99, 'falling pitch'), '[calm] वे एक विचार थे, इस बात का विचार [falling pitch]');
  const two = insertTagAt(line, 4, 'firm');
  assert.equal(removeTagAt(two, 0), 'वे एक विचार थे, [firm] इस बात का विचार');
  assert.equal(removeTagAt(two, 1), line);
  const pieces = linePieces(two);
  assert.deepEqual(pieces.filter((p) => p.kind === 'tag').map((p) => p.kind === 'tag' && [p.tag, p.at]), [['calm', 0], ['firm', 4]]);
});

test('the original: its pauses by word, and what it did at each spot of the dub line', () => {
  const seg = {
    id: 1, startTime: 10, endTime: 13, duration: 3, textSource: 'He was an idea, an idea',
    words: [
      { text: 'He', start: 10, end: 10.2 }, { text: 'was', start: 10.25, end: 10.4 }, { text: 'an', start: 10.45, end: 10.5 },
      { text: 'idea,', start: 10.55, end: 11 }, { text: 'an', start: 11.6, end: 11.7 }, { text: 'idea', start: 11.75, end: 12.2 },
    ],
  } as unknown as AudioSegment;
  assert.deepEqual(sourceLinePieces(seg).map((w) => w.pause), [null, null, null, 0.6, null, null]);
  const line = 'वे एक विचार थे, इस बात का';
  const at = originalAt(line, '[explaining] वे एक विचार थे, इस बात का', 'वे एक विचार थे, [pause 0.6s] इस बात का');
  assert.deepEqual(at.get(0), ['explaining']);
  assert.deepEqual(at.get(4), ['pause 0.6s']);
  // Heard for other words: offered nowhere.
  assert.equal(originalAt(line, '[calm] something else', null).size, 0);
  assert.deepEqual(heardTags('[calm] a [firm] b [calm] c'), ['calm', 'firm']);
  assert.equal(pauseSeconds('pause 0.6s'), 0.6);
  assert.equal(pauseSeconds('calm'), null);
});

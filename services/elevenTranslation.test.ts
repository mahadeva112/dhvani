import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateDubCredits, parseSrt, placeElevenLines, splitByWeights } from './elevenTranslation.ts';

test('parseSrt reads timed lines and drops tags', () => {
  const srt = '﻿1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>नमस्ते</i> दोस्तों\r\n\r\n2\r\n00:00:03,200 --> 00:00:05,000\r\nआज हम\r\nबात करेंगे\r\n';
  assert.deepEqual(parseSrt(srt), [
    { start: 1, end: 2.5, text: 'नमस्ते दोस्तों' },
    { start: 3.2, end: 5, text: 'आज हम बात करेंगे' },
  ]);
  assert.deepEqual(parseSrt('WEBVTT\n\n00:00:00.500 --> 00:00:01.000\nहाँ'), [{ start: 0.5, end: 1, text: 'हाँ' }]);
});

test('splitByWeights cuts between words, near a full stop', () => {
  assert.deepEqual(splitByWeights('एक दो तीन। चार पाँच छह', [1, 1]), ['एक दो तीन।', 'चार पाँच छह']);
  const parts = splitByWeights('a b c d e f g h', [3, 1]);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].split(' ').length > parts[1].split(' ').length);
  // Every part gets a word while there are enough.
  assert.deepEqual(splitByWeights('one two', [1, 1, 1]), ['one', 'two', '']);
  assert.deepEqual(splitByWeights('x y z', [0.01, 5, 0.01]).map((p) => p.length > 0), [true, true, true]);
});

test('placeElevenLines gives lines to the cues they overlap', () => {
  const cues = [
    { id: 1, startTime: 0, endTime: 2 },
    { id: 2, startTime: 2.2, endTime: 4 },
    { id: 3, startTime: 4.2, endTime: 6 },
    { id: 4, startTime: 10, endTime: 11 },
  ];
  const entries = [
    { start: 0.1, end: 1.9, text: 'पहली बात' },
    // Spans cues 2 and 3.
    { start: 2.3, end: 5.9, text: 'दूसरी बात यहाँ है। तीसरी बात वहाँ है' },
    // Grazes cue 4 by nothing; overlaps none, nearest is cue 4.
    { start: 8.5, end: 9.6, text: 'अकेली' },
  ];
  const { lines, flags } = placeElevenLines(cues, entries);
  assert.equal(lines['1'], 'पहली बात');
  assert.equal(lines['2'], 'दूसरी बात यहाँ है।');
  assert.equal(lines['3'], 'तीसरी बात वहाँ है');
  assert.equal(lines['4'], 'अकेली');
  assert.deepEqual(flags, { '2': 'split', '3': 'split' });
});

test('placeElevenLines flags cues no words fell on, and ignores a graze', () => {
  const cues = [
    { id: 'a', startTime: 0, endTime: 3 },
    { id: 'b', startTime: 3, endTime: 6 },
  ];
  // Touches cue b for 0.05 s only.
  const { lines, flags } = placeElevenLines(cues, [{ start: 0.2, end: 3.05, text: 'पूरी लाइन' }]);
  assert.equal(lines.a, 'पूरी लाइन');
  assert.equal(lines.b, '');
  assert.deepEqual(flags, { b: 'missing' });
});

test('estimateDubCredits rounds up to a hundred', () => {
  assert.equal(estimateDubCredits(90), 4500);
  assert.equal(estimateDubCredits(61, 2000), 2100);
  assert.equal(estimateDubCredits(0), 0);
});

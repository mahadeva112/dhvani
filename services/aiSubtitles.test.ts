import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiSrtOptions, srtStats, type SrtRules } from './aiSubtitles.ts';
import type { SrtOptions } from './srtService.ts';

const current: SrtOptions = {
  maxWordsPerLine: 5,
  maxLinesPerCue: 1,
  maxCharsPerLine: 32,
  maxDurationSeconds: 3.5,
  fillLines: true,
  frameRate: 0,
  minGapFrames: 0,
  includePunctuation: false,
  removeSpeakerLabel: true,
};

const rules: SrtRules = {
  presets: [
    { id: 'broadcast_netflix', options: { maxWordsPerLine: 8, maxLinesPerCue: 2, maxCharsPerLine: 37, maxDurationSeconds: 6, includePunctuation: false, removeSpeakerLabel: false } },
  ],
  withLineCount: (options, lines) => ({ ...options, maxLinesPerCue: lines, maxDurationSeconds: ({ 1: 3.5, 2: 6, 3: 7.5 } as Record<number, number>)[lines] }),
  frameRates: [24, 25, 30],
};

test('a preset sets only the cut; punctuation and speaker names stay as they were', () => {
  const next = aiSrtOptions(current, { preset: 'broadcast_netflix' }, rules);
  assert.equal(next.maxCharsPerLine, 37);
  assert.equal(next.maxLinesPerCue, 2);
  assert.equal(next.maxDurationSeconds, 6);
  assert.equal(next.removeSpeakerLabel, true);
});

test('sizes given override the preset, lines move the time on screen, out-of-range values are held in', () => {
  const next = aiSrtOptions(current, { preset: 'broadcast_netflix', maxCharsPerLine: 42, maxLinesPerCue: 3, frameRate: 25, minGapFrames: 2 }, rules);
  assert.equal(next.maxCharsPerLine, 42);
  assert.equal(next.maxLinesPerCue, 3);
  assert.equal(next.maxDurationSeconds, 7.5);
  assert.equal(next.frameRate, 25);
  assert.equal(next.minGapFrames, 2);
  assert.equal(aiSrtOptions(current, { maxCharsPerLine: 500 }, rules).maxCharsPerLine, 60);
  assert.throws(() => aiSrtOptions(current, { preset: 'nope' }, rules), /broadcast_netflix/);
  assert.throws(() => aiSrtOptions(current, { frameRate: 26 }, rules), /not offered/);
  assert.deepEqual(aiSrtOptions(current, {}, rules), current);
});

test('srtStats measures the file and lists the subtitles over the size', () => {
  const srt = [
    '1', '00:00:01,000 --> 00:00:03,000', 'यह सच है', '',
    '2', '00:00:03,100 --> 00:00:10,000', 'a line that is far too long for the size', 'and a second line', '',
  ].join('\n');
  const stats = srtStats(srt, { maxCharsPerLine: 20, maxLinesPerCue: 1, maxDurationSeconds: 6 });
  assert.equal(stats.cues, 2);
  assert.equal(stats.mostLines, 2);
  assert.equal(stats.longestSeconds, 6.9);
  assert.equal(stats.shortestSeconds, 2);
  assert.equal(stats.tooLong.length, 1);
  assert.equal(stats.tooLong[0].cue, 2);
  assert.match(stats.tooLong[0].why, /letters on a line.*2 lines.*6\.90 s/);
});

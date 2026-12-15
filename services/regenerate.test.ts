import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRegens, frameDiff, shotPrompt, shotsFrom, wordsToWrite } from './regenerate.ts';

test('Regenerate: a jump between two frames is a cut; a slow change is not', () => {
  assert.equal(frameDiff([0, 0, 0, 255], [255, 255, 255, 255]), 1);
  assert.equal(frameDiff([10, 10, 10, 255], [10, 10, 10, 255]), 0);
  // Frames every 0.25 s over 0–4 s: a cut at 2 s, small changes elsewhere.
  const times = Array.from({ length: 17 }, (_, i) => i * 0.25);
  const diffs = times.slice(1).map((t) => (t === 2 ? 0.5 : 0.03));
  assert.deepEqual(shotsFrom(0, 4, times, diffs), [{ start: 0, end: 2 }, { start: 2, end: 4 }]);
  // A steady pan (every step alike) has no cut.
  assert.deepEqual(shotsFrom(0, 4, times, times.slice(1).map(() => 0.2)), [{ start: 0, end: 4 }]);
  // A cut 0.5 s from the start makes too short a shot: it joins.
  assert.deepEqual(shotsFrom(0, 4, times, times.slice(1).map((t) => (t === 0.5 ? 0.6 : 0.02))), [{ start: 0, end: 4 }]);
  // Too many shots: the shortest join their neighbours.
  const many = shotsFrom(0, 4, times, times.slice(1).map((t) => (t % 1 === 0 ? 0.6 : 0.02)), { maxShots: 2 });
  assert.equal(many.length, 2);
  assert.equal(many[0].start, 0);
  assert.equal(many[1].end, 4);
});

test('Regenerate: the shot prompt keeps words out, or asks the model to write them in the language', () => {
  const shot = { description: 'A temple on a hill', motion: 'slow push in', texts: [{ text: 'WHY', replace: 'क्यों', box: { x: 0, y: 0, w: 0.1, h: 0.1 }, color: '#ffffff', background: '#000000' }] };
  const ours = shotPrompt(shot, { language: 'Hindi', note: 'Indian dress', how: 'frame', textBy: 'dhvani' });
  assert.match(ours, /Movement: slow push in\./);
  assert.match(ours, /Indian dress\./);
  assert.match(ours, /start picture/);
  assert.match(ours, /Do not add any new words/);
  const theirs = shotPrompt(shot, { language: 'Hindi', note: '', how: 'prompt', textBy: 'model' });
  assert.match(theirs, /"क्यों" in place of "WHY"/);
  assert.doesNotMatch(theirs, /start picture/);
});

test('Regenerate: saved groups come back safe; a clip that is gone loses its link', () => {
  const groups = cleanRegens(
    [
      { id: 'g', source: 'v1', name: 'V1', track: 2, start: 1, end: 5, language: 'Hindi', note: '', how: 'x', textBy: 'model', state: 'made', shots: [{ start: 1, end: 3, description: 'd', motion: '', texts: [], clipId: 'gone' }, { start: 3, end: 2 }] },
      { id: 'h', source: 'missing-clip', track: 3, start: 0, end: 2, state: 'read', shots: [] },
      { id: 'bad' },
    ],
    new Set(['c1'])
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].how, 'frame');
  assert.equal(groups[0].textBy, 'model');
  assert.equal(groups[0].shots.length, 1);
  assert.equal(groups[0].shots[0].clipId, undefined);
});

test('Regenerate: subtitles burned into the video are left out; words in the picture are made in the language', () => {
  const box = { x: 0, y: 0.85, w: 1, h: 0.08 };
  const texts = [
    { kind: 'subtitle' as const, text: 'Why does it matter?', replace: 'यह क्यों मायने रखता है?', box, color: '#ffffff', background: '#000000' },
    { kind: 'text' as const, text: 'WHY', replace: 'क्यों', box, color: '#ffffff', background: '#000000' },
  ];
  assert.deepEqual(wordsToWrite(texts).map((t) => t.text), ['WHY']);
  const theirs = shotPrompt({ description: 'A temple', motion: '', texts }, { language: 'Hindi', note: '', how: 'frame', textBy: 'model' });
  assert.match(theirs, /"क्यों" in place of "WHY"/);
  assert.doesNotMatch(theirs, /मायने/);
  assert.match(theirs, /No subtitles/);
  const kept = cleanRegens([{ id: 'g', source: 'v1', track: 2, start: 0, end: 2, state: 'read', shots: [{ start: 0, end: 2, description: '', motion: '', texts }] }], new Set());
  assert.equal(kept[0].shots[0].texts[0].kind, 'subtitle');
  assert.equal(kept[0].shots[0].texts[1].kind, undefined);
});

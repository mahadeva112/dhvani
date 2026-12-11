import test from 'node:test';
import assert from 'node:assert/strict';
import { readScreenText, readScreenTranslations, screenTextPrompt } from './screenText.js';

test('a box is placed in the frame its middle falls in, in that frame\'s shares', () => {
  // 2 x 2 grid; a box in the bottom-right frame.
  const frames = readScreenText({ items: [{ frame: 1, text: 'Breathe in', box: [600, 550, 700, 950], kind: 'title' }] }, { cols: 2, rows: 2, count: 4 });
  assert.equal(frames[0].length, 0);
  assert.equal(frames[3].length, 1);
  const { box, text, kind } = frames[3][0];
  assert.equal(text, 'Breathe in');
  assert.equal(kind, 'title');
  assert.ok(Math.abs(box.x - 0.1) < 1e-9 && Math.abs(box.y - 0.2) < 1e-9);
  assert.ok(Math.abs(box.w - 0.8) < 1e-9 && Math.abs(box.h - 0.2) < 1e-9);
});

test('unreadable items are dropped and kinds default to title', () => {
  const frames = readScreenText(
    {
      items: [
        { frame: 1, text: '', box: [0, 0, 100, 100] },
        { frame: 1, text: 'x', box: [0, 0, 100] },
        { frame: 1, text: 'Line one\\nLine two', box: [100, 100, 200, 400], kind: 'weird' },
      ],
    },
    { cols: 2, rows: 1, count: 2 }
  );
  assert.equal(frames[0].length, 1);
  assert.equal(frames[0][0].text, 'Line one\nLine two');
  assert.equal(frames[0][0].kind, 'title');
});

test('a box whose middle is in an empty cell is dropped', () => {
  const frames = readScreenText({ items: [{ frame: 2, text: 'Hi', box: [600, 600, 700, 900] }] }, { cols: 2, rows: 2, count: 2 });
  assert.equal(frames[0].length + frames[1].length, 0);
});

test('translations line up with the texts asked', () => {
  assert.deepEqual(readScreenTranslations({ texts: ['एक', 5] }, 3), ['एक', '', '']);
  assert.match(screenTextPrompt(4, 4, 13), /frame 13/);
});

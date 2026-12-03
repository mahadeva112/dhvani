import test from 'node:test';
import assert from 'node:assert/strict';
import { fontFamilies } from './systemFonts.ts';

test("the computer's fonts list each family once, A to Z, without hidden faces", () => {
  const fonts = [
    { family: 'Segoe UI' },
    { family: 'Arial' },
    { family: 'Segoe UI' },
    { family: '@MS Gothic' },
    { family: '.SF NS' },
    { family: ' Noto Sans Bengali ' },
    { family: '' },
    { family: 'arial black' },
  ];
  assert.deepEqual(fontFamilies(fonts), ['Arial', 'arial black', 'Noto Sans Bengali', 'Segoe UI']);
});

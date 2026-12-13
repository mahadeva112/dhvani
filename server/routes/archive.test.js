import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkFile, checkTarget } from './archive.js';

test('only a full path ending in a legal archive name is a target', () => {
  const root = path.resolve('/ILP_Archive');
  assert.equal(checkTarget(path.join(root, 'SGYThin_xVbcVQApKig_A-Lesson_09-Jul-2021')), path.join(root, 'SGYThin_xVbcVQApKig_A-Lesson_09-Jul-2021'));
  assert.throws(() => checkTarget(''), /Pick the folder/);
  assert.throws(() => checkTarget('SGYThin_abc_X_09-Jul-2021'), /full path/);
  assert.throws(() => checkTarget(path.join(root, 'My Video')), /naming rules/);
});

test('files go only into the template folders, under legal names', () => {
  assert.deepEqual(checkFile('Audio Output', 'Voice1_A-Lesson_hin.wav'), { folder: 'Audio Output', name: 'Voice1_A-Lesson_hin.wav' });
  assert.throws(() => checkFile('..', 'Voice1_A-Lesson_hin.wav'), /not one of/);
  assert.throws(() => checkFile('Audio Output', '../evil.wav'), /naming rules/);
  assert.throws(() => checkFile('Audio Output', 'Voice 1.wav'), /naming rules/);
});

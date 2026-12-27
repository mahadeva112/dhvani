import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeDiff } from './takeDiff.ts';

test('the same words are no difference, whatever the spaces', () => {
  assert.equal(takeDiff('a b  c', 'a b c '), null);
});

test('only the words that differ, whole, with three around them', () => {
  assert.deepEqual(takeDiff('one two three four five "और-गहरी" six seven eight nine', 'one two three four five और गहरी six seven eight nine'), [
    { text: '…three four five', kind: 'same' },
    { text: 'और गहरी', kind: 'new' },
    { text: 'six seven eight…', kind: 'same' },
  ]);
});

test('between two changes both sides keep their words', () => {
  assert.deepEqual(takeDiff('X a b c d e f g h Y', 'P a b c d e f g h Q')?.map((p) => p.text), ['P', 'a b c…f g h', 'Q']);
  assert.deepEqual(takeDiff('X a b c d Y', 'P a b c d Q')?.map((p) => p.text), ['P', 'a b c d', 'Q']);
});

test('words the take leaves out are shown as gone', () => {
  assert.deepEqual(takeDiff('it is very deep', 'it is deep'), [
    { text: 'it is', kind: 'same' },
    { text: 'very', kind: 'gone' },
    { text: 'deep', kind: 'same' },
  ]);
});

test('a new wording is shown whole', () => {
  assert.deepEqual(takeDiff('one two three', 'four five three'), [{ text: 'four five three', kind: 'same' }]);
  assert.deepEqual(takeDiff('', 'all new'), [{ text: 'all new', kind: 'same' }]);
});

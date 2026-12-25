import test from 'node:test';
import assert from 'node:assert/strict';
import {
  caretAt,
  cutScriptRange,
  deleteReach,
  moveScriptLines,
  moveScriptRange,
  pasteScript,
  replaceScriptRange,
  textOfRange,
  wholeLinesOf,
  type ScriptRange,
} from './scriptEditing.ts';

const lines = ['एक दो तीन।', 'चार पाँच।', 'छह सात।', 'आठ।'];
const range = (a: number, b: number, c: number, d: number): ScriptRange => ({ from: { line: a, at: b }, to: { line: c, at: d } });
const whole = (i: number, j = i) => range(i, 0, j, lines[j].length);
const yes = () => true;

test('typing over a selection across lines keeps what is left on each line', () => {
  const out = replaceScriptRange(lines, range(0, 3, 2, 3), 'नया');
  assert.deepEqual(out.texts, ['एक नया', '', 'सात।', 'आठ।']);
  assert.deepEqual(out.range, caretAt(0, 6));
});

test('copy reads as running text, paragraphs apart', () => {
  assert.equal(textOfRange(lines, range(0, 6, 1, 3)), 'तीन। चार');
  assert.equal(textOfRange(lines, whole(1, 2), (i) => i === 1), 'चार पाँच।\n\nछह सात।');
});

test('cutting whole words leaves one space, and none before a full stop', () => {
  assert.equal(cutScriptRange(['a b c'], range(0, 2, 0, 3)).texts[0], 'a c');
  assert.equal(cutScriptRange(['a b c.'], range(0, 4, 0, 5)).texts[0], 'a b.');
  assert.equal(cutScriptRange(['a b c'], range(0, 0, 0, 1)).texts[0], 'b c');
  assert.equal(cutScriptRange(['a b c'], range(0, 4, 0, 5)).texts[0], 'a b');
  assert.equal(cutScriptRange(['abcd'], range(0, 1, 0, 2)).texts[0], 'acd');
});

test('a whole line dragged between two others changes places with those it passes', () => {
  const up = moveScriptRange(lines, whole(2), { line: 1, at: 0 }, yes)!;
  assert.deepEqual(up.texts, [lines[0], lines[2], lines[1], lines[3]]);
  assert.deepEqual(up.range, { from: { line: 1, at: 0 }, to: { line: 1, at: lines[2].length } });
  const down = moveScriptRange(lines, whole(0, 1), { line: 2, at: lines[2].length }, yes)!;
  assert.deepEqual(down.texts, [lines[2], lines[0], lines[1], lines[3]]);
});

test('past another speaker the words go into the line they are dropped in', () => {
  const out = moveScriptRange(lines, whole(2), { line: 1, at: 0 }, () => false)!;
  assert.deepEqual(out.texts, [lines[0], 'छह सात। चार पाँच।', '', lines[3]]);
});

test('words dragged elsewhere take their spaces with them', () => {
  assert.equal(moveScriptRange(['a b c d'], range(0, 0, 0, 1), { line: 0, at: 5 }, yes)!.texts[0], 'b c a d');
  assert.equal(moveScriptRange(['a b c d.'], range(0, 0, 0, 1), { line: 0, at: 7 }, yes)!.texts[0], 'b c d a.');
  assert.equal(moveScriptRange(['a b c d'], range(0, 6, 0, 7), { line: 0, at: 0 }, yes)!.texts[0], 'd a b c');
  assert.deepEqual(moveScriptRange(['a b', 'c d'], range(0, 2, 0, 3), { line: 1, at: 2 }, yes)!.texts, ['a', 'c b d']);
  const across = moveScriptRange(['a b', 'c d'], range(0, 2, 1, 1), { line: 1, at: 3 }, yes)!;
  assert.deepEqual(across.texts, ['a', 'd b c']);
});

test('no word is lost or doubled, wherever a selection is dropped', () => {
  const t = ['one two, three.', 'four', '', 'five six?'];
  const letters = (all: string[]) => all.join('').replace(/\s/g, '').split('').sort().join('');
  const points = t.flatMap((x, line) => Array.from({ length: x.length + 1 }, (_, at) => ({ line, at })));
  for (let a = 0; a < points.length; a++)
    for (let b = a + 1; b < points.length; b++)
      for (const to of points) {
        const out = moveScriptRange(t, { from: points[a], to: points[b] }, to, yes);
        if (!out) continue;
        assert.equal(letters(out.texts), letters(t));
        assert.equal(out.texts.length, t.length);
        assert.ok(out.range.to.at <= out.texts[out.range.to.line].length);
      }
});

test('dropped on itself nothing changes', () => {
  assert.equal(moveScriptRange(lines, whole(1), { line: 1, at: 3 }, yes), null);
  assert.equal(moveScriptRange(lines, whole(1), { line: 0, at: lines[0].length }, yes), null);
});

test('whole lines are seen with the selection ending at the next line, not with half a line', () => {
  assert.deepEqual(wholeLinesOf(lines, range(0, lines[0].length, 2, 0)), [1, 1]);
  assert.deepEqual(wholeLinesOf(lines, whole(1, 2)), [1, 2]);
  assert.equal(wholeLinesOf(lines, range(1, 1, 2, lines[2].length)), null);
});

test('lines moved by key', () => {
  assert.deepEqual(moveScriptLines(lines, 1, 1, 0)!.texts, [lines[1], lines[0], lines[2], lines[3]]);
  assert.deepEqual(moveScriptLines(lines, 1, 1, 3)!.texts, [lines[0], lines[2], lines[1], lines[3]]);
  assert.equal(moveScriptLines(lines, 1, 1, 2), null);
});

test('a paste over several lines is spread over them; elsewhere it goes in at the caret', () => {
  const spread = (text: string, over: string[]) => text.split('|').concat(over.map(() => '')).slice(0, over.length);
  assert.deepEqual(pasteScript(lines, whole(1, 2), 'क|ख', { spread }).texts, [lines[0], 'क', 'ख', lines[3]]);
  assert.deepEqual(pasteScript(lines, caretAt(3, 2), 'क\nख', { spread }).texts[3], 'आठक ख।');
  assert.equal(pasteScript(['a c'], caretAt(0, 2), 'b', { words: true }).texts[0], 'a b c');
});

test('delete keys take a sign, a letter or a word, and only cross the gap between lines', () => {
  assert.deepEqual(deleteReach(['कि'], { line: 0, at: 2 }, true), range(0, 1, 0, 2));
  assert.deepEqual(deleteReach(['किa'], { line: 0, at: 0 }, false), range(0, 0, 0, 2));
  assert.deepEqual(deleteReach(['ab cd '], { line: 0, at: 6 }, true, true), range(0, 3, 0, 6));
  assert.deepEqual(deleteReach(lines, { line: 1, at: 0 }, true), caretAt(0, lines[0].length));
  assert.deepEqual(deleteReach(lines, { line: 0, at: lines[0].length }, false), caretAt(1, 0));
});

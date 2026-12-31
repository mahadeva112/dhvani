import test from 'node:test';
import assert from 'node:assert/strict';
import { markableCues, markPauses, readMarkedLine } from './pauseMarks.js';

const shivaji = {
  id: 'cue-12',
  text: 'But these are great beings and, uh, being here and',
  line: 'लेकिन ये महान विभूतियाँ हैं और, यहाँ आकर,',
  words: [
    { text: 'But', start: 0.3, end: 0.5 }, { text: 'these', start: 0.55, end: 0.8 }, { text: 'are', start: 0.85, end: 1 }, { text: 'great', start: 1.05, end: 1.4 },
    { text: 'beings', start: 1.45, end: 1.9 }, { text: 'and,', start: 1.95, end: 2.2 }, { text: 'uh,', start: 2.3, end: 2.6 },
    { text: 'being', start: 3.1, end: 3.4 }, { text: 'here', start: 3.45, end: 3.7 }, { text: 'and', start: 3.75, end: 4.06 },
  ],
};

test('only cues with a pause inside them and a dub line are sent, the English marked at each pause', () => {
  const smooth = { ...shivaji, id: 'x', words: shivaji.words.map((w, i) => (i >= 7 ? { ...w, start: w.start - 0.25, end: w.end - 0.25 } : w)) };
  const list = markableCues([shivaji, smooth, { ...shivaji, id: 'y', line: '' }]);
  assert.deepEqual(list.map((c) => c.id), ['cue-12']);
  assert.equal(list[0].english, 'But these are great beings and, uh, ‖1 being here and');
});

test('a marked line is kept only with the same words and one mark per pause', () => {
  const [cue] = markableCues([shivaji]);
  assert.equal(readMarkedLine(cue, 'लेकिन ये महान विभूतियाँ हैं और, ‖ यहाँ आकर,'), 'लेकिन ये महान विभूतियाँ हैं और, [pause 0.5s] यहाँ आकर,');
  // A changed word, a missing or extra mark, or no answer: nothing.
  assert.equal(readMarkedLine(cue, 'लेकिन ये महान लोग हैं और, ‖ यहाँ आकर,'), null);
  assert.equal(readMarkedLine(cue, 'लेकिन ये महान विभूतियाँ हैं और, यहाँ आकर,'), null);
  assert.equal(readMarkedLine(cue, 'लेकिन ये ‖ महान विभूतियाँ हैं और, ‖ यहाँ आकर,'), null);
  assert.equal(readMarkedLine(cue, null), null);
});

// Three pauses: after "speaking," (0.5 s), after "here" (0.8 s) and after "slowly" (0.4 s).
const three = {
  id: 'cue-20',
  text: 'I am speaking, here and now, slowly and clearly',
  line: 'मैं यहाँ और अभी, धीरे और साफ़, बोल रहा हूँ',
  words: [
    { text: 'I', start: 0, end: 0.1 }, { text: 'am', start: 0.15, end: 0.3 }, { text: 'speaking,', start: 0.35, end: 0.8 },
    { text: 'here', start: 1.3, end: 1.5 }, { text: 'and', start: 2.3, end: 2.4 }, { text: 'now,', start: 2.45, end: 2.7 },
    { text: 'slowly', start: 2.75, end: 3.1 }, { text: 'and', start: 3.5, end: 3.6 }, { text: 'clearly', start: 3.65, end: 4 },
  ],
};

test('numbered marks may leave out a pause the word order has no place for; the rest keep their own lengths', () => {
  const [cue] = markableCues([three]);
  assert.equal(cue.english, 'I am speaking, ‖1 here ‖2 and now, slowly ‖3 and clearly');
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖2 और अभी, धीरे ‖3 और साफ़, बोल रहा हूँ'), 'मैं यहाँ [pause 0.8s] और अभी, धीरे [pause 0.4s] और साफ़, बोल रहा हूँ');
  assert.equal(readMarkedLine(cue, 'मैं ‖1 यहाँ ‖2 और अभी, धीरे ‖3 और साफ़, बोल रहा हूँ'), 'मैं [pause 0.5s] यहाँ [pause 0.8s] और अभी, धीरे [pause 0.4s] और साफ़, बोल रहा हूँ');
  // Out of order, twice, a number with no pause, a mark at an edge, or a changed word: nothing.
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖3 और अभी, धीरे ‖2 और साफ़, बोल रहा हूँ'), null);
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖2 और अभी, धीरे ‖2 और साफ़, बोल रहा हूँ'), null);
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖4 और अभी, धीरे और साफ़, बोल रहा हूँ'), null);
  assert.equal(readMarkedLine(cue, '‖1 मैं यहाँ और अभी, धीरे और साफ़, बोल रहा हूँ'), null);
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖2 और अब, धीरे और साफ़, बोल रहा हूँ'), null);
  // Numbered and bare marks mixed: nothing.
  assert.equal(readMarkedLine(cue, 'मैं यहाँ ‖2 और अभी, धीरे ‖ और साफ़, बोल रहा हूँ'), null);
});

test('a number starting the word after a mark is not read as part of the mark', () => {
  const cue = { id: 'n', line: 'साल 2020 में हम आए', pauses: [0.5, 0.6] };
  assert.equal(readMarkedLine(cue, 'साल ‖2 2020 में हम आए'), 'साल [pause 0.6s] 2020 में हम आए');
  assert.equal(readMarkedLine(cue, 'साल ‖22020 में हम आए'), null);
});

test('markPauses asks the model, keeps good lines and lists the rest as missed', async () => {
  const other = { ...shivaji, id: 'cue-13', line: 'जब मैंने देखा कि उन्होंने कैसे संभाला,' };
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    assert.ok(prompt.includes('‖'));
    return {
      modelUsed: 'test-model',
      response: { text: JSON.stringify({ lines: [
        { id: 'cue-12', split: 'लेकिन ये महान विभूतियाँ हैं और, ‖ यहाँ आकर,' },
        { id: 'cue-13', split: 'जब मैंने देखा ‖ कि उन्होंने कैसे सँभाला,' },
      ] }) },
    };
  };
  const out = await markPauses([shivaji, other], { targetLanguage: 'Hindi', generate });
  assert.deepEqual([...out.marked.keys()], ['cue-12']);
  assert.deepEqual(out.missed, ['cue-13']);
  assert.equal(out.modelUsed, 'test-model');
});

test('the cues of a call that failed are named, so they are not taken for lines with no place for their pauses', async () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ ...shivaji, id: `m-${i}` }));
  const generate = async ({ contents }) => {
    // Twenty cues a call: the 21st is alone in the second, which fails.
    if (contents.parts[0].text.includes('"m-20"')) throw new Error('busy');
    return { modelUsed: 'test-model', response: { text: JSON.stringify({ lines: [{ id: 'm-0', split: 'लेकिन ये महान विभूतियाँ हैं और, ‖1 यहाँ आकर,' }] }) } };
  };
  const out = await markPauses(many, { targetLanguage: 'Hindi', generate });
  assert.deepEqual([...out.marked.keys()], ['m-0']);
  assert.equal(out.missed.length, 20);
  assert.deepEqual(out.failed, ['m-20']);
});

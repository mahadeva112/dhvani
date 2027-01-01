import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { styleFile, styleLine, stylesInFile, type WholeStyle } from './ownStyles.ts';
import { keepStyleChoice, styleChoiceFor, wordsToSend } from './styleChoice.ts';
import { styleFrom, styleSources } from './styleMake.ts';
import { askedBefore, keepAsked, worthAsking } from './styleAsk.ts';
import { promptStyleName } from './savedTranslationPrompts.ts';
import { DEFAULT_PROMPT_PRESET_ID, currentPromptChoice, getPresetById } from './translationPromptPresets.ts';
import { BASE_LABELS, startReviewHistory } from './reviewHistory.ts';
import type { AudioSegment, BatchJob } from '../types';

const kept = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
// Read once, before the first name is asked for.
kept.set('dhvani_own_style_names', JSON.stringify({ own_talks: { name: 'Sadhguru talks', language: 'Hindi' } }));
beforeEach(() => {
  kept.delete('dhvani_own_style_by_language');
  kept.delete('dhvani_style_asked');
});

test('a project is called by its own style only in the language of that style', () => {
  assert.equal(promptStyleName('own_talks', 'Hindi'), 'Sadhguru talks');
  assert.equal(promptStyleName('own_talks', 'Bengali'), getPresetById(DEFAULT_PROMPT_PRESET_ID).name);
  assert.equal(promptStyleName('own_gone', 'Hindi'), getPresetById(DEFAULT_PROMPT_PRESET_ID).name);
  // What is kept beside the id is only for when the style is gone.
  assert.deepEqual(currentPromptChoice('own_talks', 'an old text'), { presetId: 'own_talks', prompt: getPresetById(DEFAULT_PROMPT_PRESET_ID).prompt });
});

test('an own style is for its language alone; the app-wide choice stays for all the others', () => {
  const mine = { presetId: 'my_all', prompt: 'My prompt for every language, as it reads today.' };
  assert.deepEqual(styleChoiceFor('Hindi', mine), mine);
  keepStyleChoice('Hindi', 'own_talks');
  assert.equal(styleChoiceFor('Hindi', mine).presetId, 'own_talks');
  assert.deepEqual(styleChoiceFor('Tamil', mine), mine);
  // Another style picked for Hindi leaves it with the app-wide choice again, in its text of today.
  keepStyleChoice('Hindi', 'my_all');
  assert.deepEqual(styleChoiceFor('Hindi', { ...mine, prompt: 'Edited since.' }), { ...mine, prompt: 'Edited since.' });
  // A style since deleted, and an own one that was ever taken for the app-wide choice.
  keepStyleChoice('Hindi', 'own_gone');
  assert.deepEqual(styleChoiceFor('Hindi', mine), mine);
  assert.equal(styleChoiceFor('Tamil', { presetId: 'own_talks', prompt: 'x' }).presetId, DEFAULT_PROMPT_PRESET_ID);
});

test('beside an own style only what was asked for on top of it is sent', () => {
  assert.equal(wordsToSend('own_talks', 'Hindi', 'the default'), '');
  assert.equal(wordsToSend('own_talks', 'Hindi', 'the default', 'the default'), '');
  assert.equal(wordsToSend('own_talks', 'Hindi', 'the default', 'Keep "karma".'), 'Keep "karma".');
  assert.equal(wordsToSend('own_talks', 'Bengali', 'the default'), 'the default');
  assert.equal(wordsToSend('my_all', 'Hindi', 'mine', 'asked'), 'asked');
});

test('a style is shared whole, and another file has none', () => {
  const style: WholeStyle = { id: 'own_talks', chosen: true, language: 'Hindi', name: 'Talks: Q/A', rules: [], text: null, sentences: [{ english: 'One.', line: 'एक।' }], words: [], sample: null };
  const file = styleFile(style);
  assert.equal(file.name, 'Talks Q A - Hindi.dhvanipreset');
  assert.deepEqual(stylesInFile(file.text), [{ language: 'Hindi', name: 'Talks: Q/A', rules: [], text: null, sentences: style.sentences, words: [], sample: null }]);
  assert.deepEqual([stylesInFile('{"format":"dhvani-presets","presets":{"glossary":[{}]}}'), stylesInFile('no json')], [[], []]);
});

test('what is in a style, in a line', () => {
  const none = { on: true, sentences: 0, words: 0, sample: null };
  assert.equal(styleLine(none), '');
  assert.equal(styleLine({ ...none, sentences: 380, on: false, sample: 'S' }), 'a sample, 380 sentences (off)');
  assert.equal(styleLine({ ...none, waiting: 1, rules: [{ id: 'a', title: 'A', on: true }, { id: 'b', title: 'B', on: false }], sentences: 1 }), '1 word to answer, 1 rule, 1 sentence');
  assert.equal(styleLine({ ...none, text: 'x', rules: [{ id: 'a', title: 'A', on: true }] }), 'your own text');
});

const seg = (id: string, textSource: string, textTarget: string) => ({ id, textSource, textTarget, startTime: Number(id), endTime: Number(id) + 1, speaker: 'S' }) as unknown as AudioSegment;
const job = (id: string, name: string, language: string, now: string[], first = now, updatedAt = 1) =>
  ({ id, name, language, updatedAt, targetSource: 'custom', segments: now.map((line, i) => seg(String(i), `English ${i}`, line)), reviewHistory: startReviewHistory(first.map((line, i) => seg(String(i), `English ${i}`, line)), BASE_LABELS.script) }) as unknown as BatchJob;

test('a style can be made from the scripts of its language and from what was learned before', () => {
  const projects = [
    job('a', 'A talk', 'Hindi', ['बगीचा अपने आप हरा रहता है।', 'बस देखिए।'], ['बगीचा ठीक है।', 'बस देखिए !'], 2),
    job('b', 'A film', 'Hindi', ['नावें खड़ी हैं।'], undefined, 3),
    job('c', 'Bangla', 'Bengali', ['দেখুন।']),
  ];
  const sources = styleSources(projects, 'Hindi', (j) => j.name!, [{ project: 'A film', sentences: 331 }, { project: 'Old', sentences: 4 }]);
  assert.deepEqual(sources.map(({ key, size, corrected }) => [key, size, corrected]), [['project:b', 1, 0], ['project:a', 2, 2], ['learned:Old', 4, 0]]);
  const body = styleFrom(sources, 'Hindi');
  assert.deepEqual([body.learned, body.scripts.map((s) => [s.project, s.cues.length, s.written.length]), body.sample?.name], [['Old'], [['A film', 1, 1], ['A talk', 2, 2]], 'A talk']);
  assert.match(body.sample!.text, /^बगीचा अपने आप हरा रहता है।\nबस देखिए।$/);
  assert.equal(styleFrom([sources[2]], 'Hindi').sample, null);
});

test('an export asks once, and again only when there is more to add', () => {
  assert.equal(worthAsking({ fresh: 0 }, null), false);
  assert.equal(worthAsking({ fresh: 2 }, askedBefore('p', 'Hindi')), true);
  keepAsked('p', 'Hindi', 38);
  assert.equal(askedBefore('p', 'own_talks'), null);
  assert.equal(worthAsking({ fresh: 40 }, askedBefore('p', 'Hindi')), false);
  assert.equal(worthAsking({ fresh: 43 }, askedBefore('p', 'Hindi')), true);
});

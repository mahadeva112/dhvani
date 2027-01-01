import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addStyle, bookFor, changeStyle, chooseStyle, composeStyle, openOwnStyles, removeStyle, styleBlock, styleById, styleFor, styleInUse, styleKey, stylesFor } from './ownStyles.js';
import { learnPairs, learnedBlock, learnedCount, learnedFrom, learnedProjects, learnedWords, openLearnedLines, settleWord, teachingPairs, writeBook } from './learnedLines.js';
import { addSample, openSampleScripts, sampleBlock, sampleKey, sampleSays } from './sampleScripts.js';
import { withProject } from './memory.js';
import { bookishWordsIn } from './spokenWords.js';
import { readRules, rulesMaterial, rulesPrompt } from './styleRules.js';
import { translateNatural } from '../providers/gemini/naturalTranslation.js';
import { translateThreeStep } from '../providers/gemini/threeStepTranslation.js';

let dir;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-styles-'));
  openOwnStyles(path.join(dir, 'own-styles.json'));
  openLearnedLines(path.join(dir, 'learned-lines.json'));
  openSampleScripts(path.join(dir, 'sample-scripts.json'));
});
test.afterEach(() => {
  openOwnStyles(null);
  openLearnedLines(null);
  openSampleScripts(null);
  fs.rmSync(dir, { recursive: true, force: true });
});

const RULE = { title: 'Whole sentences', say: 'Keep the verb at the end.', english: 'What need?', was: 'क्या जरूरत?', now: 'क्या जरूरत है?' };
const s = (text, line, end) => ({ text, line, end });
const pairs = (...rows) => teachingPairs(rows.map(([en, hi], i) => s(en, hi, i + 1)), rows.map(([en, , was], i) => s(en, was ?? '', i + 1)), { all: true });
const inStyle = (style, fn) => withProject({ people: [], reels: false, off: [], ...(style !== undefined && { style }) }, fn);

test('a style is kept under a name of its own, changed, and taken out', () => {
  const id = addStyle('Hindi', { name: ' Sadhguru  talks ', rules: [RULE, { title: '' }, null] });
  const two = addStyle('Hindi', { name: 'sadhguru talks' });
  assert.deepEqual(stylesFor('Hindi').styles.map((x) => x.name), ['sadhguru talks 2', 'Sadhguru talks']);
  assert.equal(styleById('Hindi', id).rules.length, 1);
  assert.equal(styleById('Bengali', id), null);
  const rule = styleById('Hindi', id).rules[0];
  changeStyle('Hindi', id, { name: 'Talks', rules: [{ ...rule, on: false }, { title: 'Mine', mine: true }] });
  const now = styleById('Hindi', id);
  assert.deepEqual([now.name, now.rules.map((r) => [r.title, r.on, r.mine ?? false])], ['Talks', [['Whole sentences', false, false], ['Mine', true, true]]]);
  assert.equal(changeStyle('Hindi', 'own_gone', { name: 'x' }), null);
  assert.equal(chooseStyle('Hindi', two), true);
  assert.equal(chooseStyle('Hindi', 'own_gone'), false);
  removeStyle('Hindi', two);
  assert.equal(stylesFor('Hindi').chosen, null);
  // Read again from the disk, as after a restart.
  openOwnStyles(path.join(dir, 'own-styles.json'));
  assert.equal(stylesFor('Hindi').styles[0].name, 'Talks');
  // Put back under the id it had.
  assert.equal(addStyle('Hindi', { id: two, name: 'Back' }), two);
});

test('the project says the style; work with no project takes the one put in use; another language none', () => {
  const talks = addStyle('Hindi', { name: 'Talks', rules: [RULE] });
  const film = addStyle('Hindi', { name: 'Film' });
  assert.equal(styleInUse('Hindi'), null);
  assert.equal(bookFor('Hindi'), 'Hindi');
  chooseStyle('Hindi', film);
  assert.equal(styleInUse('Hindi').id, film);
  inStyle(undefined, () => assert.equal(bookFor('Hindi'), film));
  inStyle(talks, () => {
    assert.equal(bookFor('Hindi'), talks);
    assert.equal(bookFor('Bengali'), 'Bengali');
  });
  // A style that comes with the app, and one that is gone: the language's own.
  inStyle('', () => assert.equal(bookFor('Hindi'), 'Hindi'));
  inStyle('own_gone', () => assert.equal(styleFor('Hindi', 'sent'), 'sent'));
});

test('its instructions come first, with what was asked for on top of them', () => {
  const id = addStyle('Hindi', { name: 'Talks', rules: [RULE, { title: 'Off', now: 'नहीं', on: false }] });
  inStyle(id, () => {
    const text = styleFor('Hindi');
    assert.match(text, /1\. Whole sentences: Keep the verb at the end\.\n {3}"What need\?": not "क्या जरूरत\?", but "क्या जरूरत है\?"/);
    assert.ok(!text.includes('ASKED FOR') && !text.includes('नहीं'));
    assert.match(styleFor('Hindi', 'Shorter, please.'), /Whole sentences[\s\S]*ASKED FOR THIS JOB AS WELL:\nShorter, please\./);
    assert.match(styleBlock('Hindi'), /OWN STYLE[\s\S]*Whole sentences/);
    assert.equal(styleBlock('Tamil'), '');
  });
  chooseStyle('Hindi', id);
  assert.match(styleFor('Hindi', 'Keep "karma".'), /Whole sentences[\s\S]*ASKED FOR THIS JOB AS WELL:\nKeep "karma"\./);
  const before = styleKey('Hindi');
  changeStyle('Hindi', id, { text: 'Only this.' });
  assert.equal(styleFor('Hindi'), 'Only this.');
  assert.notEqual(styleKey('Hindi'), before);
  changeStyle('Hindi', id, { text: null });
  assert.equal(styleFor('Hindi'), composeStyle('Hindi', styleById('Hindi', id)));
});

test('the sample, sentences and words of one style never come into another', () => {
  const talks = addStyle('Hindi', { name: 'Talks', rules: [{ ...RULE, now: 'यदि आप बैठें' }] });
  const film = addStyle('Hindi', { name: 'Film' });
  addSample('Hindi', { text: 'भाषा का अपना नमूना है।' });
  addSample('Hindi', { text: 'बातचीत का नमूना है।', book: talks });
  learnPairs('Hindi', pairs(['Karma is yours.', 'कर्म आपका है।', 'कर्म आपका।']));
  learnPairs(talks, pairs(['Karma is yours.', 'कर्म तो आपका अपना है।', 'कर्म आपका है।']), { project: 'A' });
  settleWord(talks, { word: 'सफर', say: 'यात्रा', accept: true });
  inStyle(talks, () => {
    assert.match(sampleBlock('Hindi'), /बातचीत का नमूना/);
    assert.match(learnedBlock('Hindi', ['karma']), /कर्म तो आपका अपना है/);
    assert.deepEqual(learnedWords('Hindi'), [{ word: 'सफर', say: 'यात्रा' }]);
    // What a rule shows as right is no word to avoid.
    assert.equal(sampleSays('Hindi')('यदि'), true);
    assert.equal(bookishWordsIn('यदि', 'Hindi').length, 0);
  });
  inStyle(film, () => {
    assert.equal(sampleBlock('Hindi'), '');
    assert.equal(learnedBlock('Hindi', ['karma']), '');
    assert.deepEqual(learnedWords('Hindi'), []);
  });
  inStyle('', () => {
    assert.match(sampleBlock('Hindi'), /भाषा का अपना/);
    assert.match(learnedBlock('Hindi', ['karma']), /कर्म आपका है/);
    assert.equal(bookishWordsIn('यदि', 'Hindi').length, 1);
  });
  const keys = [talks, film, ''].map((id) => inStyle(id, () => sampleKey('Hindi')));
  assert.equal(new Set(keys).size, 3);
  assert.deepEqual([learnedCount(talks), learnedProjects(talks)], [{ on: true, sentences: 1, words: 1 }, [{ project: 'A', sentences: 1 }]]);
});

test("a book written whole keeps one wording a sentence and nothing that is not one", () => {
  writeBook('own_abcd', { pairs: [{ english: 'One.', line: 'एक।', was: 'इक', project: 'P', extra: 1 }, { english: 'one', line: 'दूसरा।' }, { english: 'Two.', line: ' ' }, { english: 'Long', line: 'ल'.repeat(3000) }, null], words: [{ word: 'अ', say: 'आ' }, { word: 1 }], off: true });
  const kept = learnedFrom('own_abcd');
  assert.deepEqual(kept.map(({ english, line, was, project }) => [english, line, was, project]), [['One.', 'एक।', 'इक', 'P']]);
  assert.equal('extra' in kept[0], false);
  assert.deepEqual(learnedCount('own_abcd'), { on: false, sentences: 1, words: 1 });
});

test("the user's own pasted script teaches what they changed in it with its first wording", () => {
  const made = pairs(['One.', 'एक।', 'एक।'], ['The garden is green.', 'बगीचा हरा रहता है।', 'बगीचा ठीक है।'], ['It is here.', 'आ गई है।', 'आ गई है!']);
  assert.deepEqual(made.map((p) => p.was), [undefined, 'बगीचा ठीक है।', 'आ गई है!']);
  // A change of punctuation alone is shown to the reader of rules too, after the words.
  assert.deepEqual(rulesMaterial(made).corrections.map((c) => c.english), ['The garden is green.', 'It is here.']);
});

test("rules are read from the corrections, each with the user's own line and never one the model wrote", () => {
  const taught = pairs(['What need?', 'क्या जरूरत है?', 'क्या जरूरत?'], ['Sit.', 'बैठिए।', 'बैठिए।'], ['The garden is green.', 'बगीचा हरा रहता है।', 'बगीचा ठीक है।']);
  const material = rulesMaterial(taught);
  assert.deepEqual([material.corrections.map((c) => c.id), material.lines.map((l) => l.id)], [['c1', 'c2'], ['s1']]);
  const prompt = rulesPrompt('Hindi', material, [{ title: 'Calm ends' }]);
  assert.match(prompt, /"first": "बगीचा ठीक है।"[\s\S]*LINES THEY APPROVED[\s\S]*- Calm ends/);
  const rules = readRules(
    { rules: [{ title: 'Whole sentences', say: 'Keep the verb.', line: 'c1', was: 'made up' }, { title: 'whole sentences', line: 'c2' }, { title: 'No line', line: 'c9' }, { say: 'no title', line: 'c1' }, { title: 'Plain', line: 's1' }] },
    material
  );
  assert.deepEqual(rules.map(({ title, was, now }) => [title, was, now]), [['Whole sentences', 'क्या जरूरत?', 'क्या जरूरत है?'], ['Plain', undefined, 'बैठिए।']]);
  assert.deepEqual(readRules(null, material), []);
  // A long script is shown in part, from all of it.
  const long = Array.from({ length: 900 }, (_, i) => ({ english: `Line ${i}`, was: `पहला ${i}`, line: `दूसरा ${i} है` }));
  const some = rulesMaterial(long).corrections;
  assert.ok(some.length <= 90 && some.at(-1).english !== 'Line 89');
});

const CUES = [
  { id: 'a', text: 'Sit quietly for ten minutes.', startTime: 0, endTime: 3, speaker: 'S' },
  { id: 'b', text: 'Then see what happens.', startTime: 3.5, endTime: 6, speaker: 'S' },
];
const listening = () => {
  const prompts = [];
  return { prompts, generate: async (request) => {
    const prompt = request.contents.parts[0].text;
    prompts.push(prompt);
    const rows = [...new Set([...prompt.matchAll(/"id":\s*"(n-\d+)"/g)].map((m) => m[1]))].map((id) => ({ id, natural: 'बस चुपचाप बैठिए।', split: 'बस चुपचाप बैठिए।', translatedText: 'बस चुपचाप बैठिए।' }));
    return { response: { text: JSON.stringify({ sentences: rows, translations: rows, terms: [], falseStops: [] }) }, modelUsed: 'test' };
  } };
};

test('Natural, Fast, Full and 3-Step are all written in the style of the project, and as sent without one', async () => {
  const id = addStyle('Hindi', { name: 'Talks', rules: [RULE] });
  for (const mode of [{}, { quick: true }, { thorough: true }]) {
    const model = listening();
    await inStyle(id, () => translateNatural(CUES, { targetLanguage: 'Hindi', customPrompt: 'ASKED ON TOP', generate: model.generate, ...mode }));
    assert.ok(model.prompts.some((p) => p.includes('1. Whole sentences')), JSON.stringify(mode));
    assert.ok(model.prompts.some((p) => p.includes('1. Whole sentences') && p.includes('ASKED ON TOP')), JSON.stringify(mode));
  }
  const three = listening();
  await inStyle(id, () => translateThreeStep(CUES, { targetLanguage: 'Hindi', generate: three.generate })).catch(() => {});
  assert.ok(three.prompts[0].includes("THIS USER'S OWN STYLE"));
  const plain = listening();
  await inStyle('', () => translateNatural(CUES, { targetLanguage: 'Hindi', customPrompt: 'THE APP DEFAULT', generate: plain.generate }));
  assert.ok(plain.prompts.some((p) => p.includes('THE APP DEFAULT')) && !plain.prompts.some((p) => p.includes('Whole sentences')));
});

test('a line reworded in Review keeps to the style of the project too', async () => {
  const { buildRewritePrompt } = await import('./syncRewrite.js');
  const id = addStyle('Hindi', { name: 'Talks', rules: [RULE] });
  assert.match(inStyle(id, () => buildRewritePrompt({ text: 'क्या जरूरत है?', language: 'Hindi', sourceText: 'What need?', targetChars: 10 })), /OWN STYLE[\s\S]*Whole sentences/);
});

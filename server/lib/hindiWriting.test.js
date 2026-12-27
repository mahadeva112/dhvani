import test from 'node:test';
import assert from 'node:assert/strict';
import { inHouseWriting, keepsHouseWriting, staysInHouse, withoutNukta, writesInHouse, writingRule } from './hindiWriting.js';
import { translateNatural, buildNaturalPrompt, buildNaturalUnits } from '../providers/gemini/naturalTranslation.js';
import { translateCueTexts } from '../providers/gemini/translation.js';
import { translateThreeStep, continueThreeStep, promptFor } from '../providers/gemini/threeStepTranslation.js';
import { teamPromptIn, withExamples, STEP_EXAMPLE_LANGUAGES } from '../providers/gemini/threeStepExamples.js';
import { examplesBlock } from './translationExamples.js';
import { checkGrammar } from './grammarCheck.js';
import { quickLine } from './syncRewrite.js';
import { moveBreak, phraseBreak } from './phraseBreaks.js';

const hindi = (text) => inHouseWriting(text, 'Hindi');
/** A borrowed-sound nukta, in either way of writing it. */
const NUKTA = /[कखगजफय]\u093C|[\u0958-\u095B\u095E\u095F]/u;

test('वह and वे become वो, as whole words only', () => {
  assert.equal(hindi('वह आया, और वे चले गए।'), 'वो आया, और वो चले गए।');
  assert.equal(hindi('"वह" ‖ वह… वे।'), '"वो" ‖ वो… वो।');
  assert.equal(hindi('[pause 0.5s]वह\nवे'), '[pause 0.5s]वो\nवो');
  for (const same of ['वही बात वहीं, वहाँ', 'उसने उन्हें देखा', 'वहम और वेदना', 'विवाह', 'हाईवे पर', 'वन-वे सड़क', 'मिल्की वे में', 'वो यह है']) assert.equal(hindi(same), same);
});

test('the nukta goes from borrowed sounds and stays on ड़ and ढ़, however it is written', () => {
  assert.equal(hindi('ज़रूरत सिर्फ़ ख़ास क़लम बग़ैर'), 'जरूरत सिर्फ खास कलम बगैर');
  assert.equal(hindi('\u095Bरूरत \u095Eिर \u0959ास \u0958लम \u095Aम'), 'जरूरत फिर खास कलम गम');
  assert.equal(hindi('लड़का बड़ा पढ़ना'), 'लड़का बड़ा पढ़ना');
  assert.equal(hindi('ब\u095Cा प\u095Dना'), 'ब\u095Cा प\u095Dना');
  assert.equal(withoutNukta(undefined), '');
});

test('it is safe to run twice, and no other language is touched', () => {
  const once = hindi('वह ज़्यादा बड़ा है');
  assert.equal(hindi(once), once);
  const same = { Marathi: 'वह वे ज़', Nepali: 'वह वे ज़', Bengali: 'বড় আষাঢ় হয়', Punjabi: 'ਜ਼ਮੀਨ ਸ਼ਬਦ', Odia: 'ବଡ଼', Tamil: 'வணக்கம்', '': 'वह ज़' };
  for (const [language, text] of Object.entries(same)) {
    assert.equal(inHouseWriting(text, language), text);
    assert.equal(writingRule(language), '');
    const generate = () => {};
    assert.equal(writesInHouse(generate, language), generate);
  }
  assert.equal(inHouseWriting(undefined, 'Hindi'), undefined);
});

test('the prompts ask Hindi for it, and only Hindi', () => {
  const units = buildNaturalUnits([{ id: 'a', text: 'He came.', startTime: 0, endTime: 1, speaker: 'S', words: [] }]);
  for (const language of STEP_EXAMPLE_LANGUAGES) {
    const asks = language === 'Hindi';
    assert.equal(examplesBlock(language).includes('always "वो"'), asks, language);
    assert.equal(buildNaturalPrompt({ batch: units, targetLanguage: language }).includes('always "वो"'), asks, language);
  }
  // Its own examples keep the rule they stand beside (the rule names no nukta word itself).
  assert.doesNotMatch(examplesBlock('Hindi'), NUKTA);
  for (const step of ['step1', 'step2', 'step3']) assert.doesNotMatch(promptFor(null, step, 'Hindi'), NUKTA);
});

test('a prompt saved with the older Hindi examples still gets another language\'s', () => {
  const hindiNow = teamPromptIn(promptFor(null, 'step1', ''), 'step1', 'Hindi');
  assert.ok(hindiNow.includes('सिर्फ') || hindiNow.includes('फोन'));
  const tamil = withExamples(hindiNow, 'Tamil');
  assert.doesNotMatch(tamil, /नया फ़?ोन/u);
});

const cues = [
  { id: 'c1', text: 'He needs only this.', startTime: 0, endTime: 2, speaker: 'S', words: [] },
  { id: 'c2', text: 'They are big boys.', startTime: 4, endTime: 6, speaker: 'S', words: [] },
];
const SAID = { c1: 'उसे सिर्फ़ इसकी ज़रूरत है, वह यही चाहता है।', c2: 'वे बड़े लड़के हैं।' };
const WANTED = { c1: 'उसे सिर्फ इसकी जरूरत है, वो यही चाहता है।', c2: 'वो बड़े लड़के हैं।' };

const sentences = (prompts) => async ({ contents }) => {
  const prompt = contents.parts[0].text;
  // The read that looks for full stops inside a sentence writes nothing.
  if (prompt.includes('{"falseStops":')) return { response: { text: '{"falseStops":[]}' }, modelUsed: 'stub' };
  prompts.push(prompt);
  if (prompt.includes('strict reviewer')) return { response: { text: JSON.stringify({ sentences: [] }) }, modelUsed: 'stub' };
  const list = [['n-1', SAID.c1], ['n-2', SAID.c2]];
  const body = { sentences: list.map(([id, line]) => ({ id, natural: line, split: line })), translations: list.map(([id, line]) => ({ id, translatedText: line })), terms: [] };
  return { response: { text: JSON.stringify(body) }, modelUsed: 'stub' };
};

for (const [mode, flags] of [['Natural', {}], ['Fast', { quick: true }], ['Full', { thorough: true }]]) {
  test(`${mode} writes Hindi by the two rules whatever the model answers`, async () => {
    const prompts = [];
    const heard = [];
    const out = await translateNatural(cues, { targetLanguage: 'Hindi', generate: sentences(prompts), onBatchDone: ({ translations }) => heard.push(...translations.values()), ...flags });
    assert.deepEqual(Object.fromEntries(out.translations), WANTED);
    assert.ok(prompts[0].includes('always "वो"'));
    assert.ok(heard.length && heard.every((line) => hindi(line) === line), 'what a restart carries on from is in it too');
  });

  test(`${mode} leaves Marathi as the model wrote it`, async () => {
    const prompts = [];
    const out = await translateNatural(cues, { targetLanguage: 'Marathi', generate: sentences(prompts), ...flags });
    assert.deepEqual(Object.fromEntries(out.translations), SAID);
    assert.ok(prompts.every((prompt) => !prompt.includes('always "वो"')));
  });
}

test('sentences and key terms saved before the rules are put in them', async () => {
  const resumed = await translateNatural(cues, { targetLanguage: 'Hindi', thorough: true, generate: sentences([]), resumeFrom: { translations: { 'n-1': SAID.c1, 'n-2': SAID.c2 } } });
  assert.deepEqual(Object.fromEntries(resumed.translations), WANTED);
  const prompts = [];
  await translateNatural(cues, { targetLanguage: 'Hindi', generate: sentences(prompts), savedTerms: { terms: [{ english: 'need', translated: 'ज़रूरत' }] } });
  assert.ok(prompts[0].includes('need') && !prompts.some((prompt) => prompt.includes('ज़रूरत')));
});

test('the cue-by-cue translation keeps the rules, fast or checked', async () => {
  const generate = async () => ({ response: { text: JSON.stringify({ translations: Object.entries(SAID).map(([id, translatedText]) => ({ id, translatedText })) }) }, modelUsed: 'stub' });
  for (const options of [{ fast: true }, { check: false }, {}]) {
    const out = await translateCueTexts(cues, { targetLanguage: 'Hindi', generate, ...options });
    assert.deepEqual(Object.fromEntries(out.translations), WANTED);
    assert.ok([...out.pausedTexts.values()].every((line) => hindi(line) === line));
  }
});

test('3-Step Script keeps the rules, and places a Step 3 the user wrote as it is', async () => {
  const prompts = [];
  const place = (script) => JSON.stringify({ pieces: script.split('\n').map((text, i) => ({ id: cues[i].id, text })) });
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    if (!prompt.startsWith('You place a finished')) return { response: { text: `${SAID.c1}\n${SAID.c2}` } };
    return { response: { text: place(prompt.split('SCRIPT:\n').at(-1).split('\n\nRespond')[0]) } };
  };
  const out = await translateThreeStep(cues, { targetLanguage: 'Hindi', generate });
  assert.deepEqual(Object.fromEntries(out.translations), WANTED);
  assert.equal(out.steps[0].step3, `${WANTED.c1}\n${WANTED.c2}`);
  assert.equal(out.steps[0].placedByTime, undefined);
  assert.ok(prompts.slice(0, 3).every((prompt) => prompt.includes('always "वो"')));

  const own = await continueThreeStep(cues, { targetLanguage: 'Hindi', from: 4, step3: `${SAID.c1}\n${SAID.c2}`, generate });
  assert.deepEqual(own.translations, SAID);

  prompts.length = 0;
  const marathi = await translateThreeStep(cues, { targetLanguage: 'Marathi', generate });
  assert.deepEqual(Object.fromEntries(marathi.translations), SAID);
  assert.ok(prompts.every((prompt) => !prompt.includes('always "वो"')));
});

test('Check grammar does not put the nukta back, but still repairs ड़', async () => {
  const generate = async () => ({ response: { text: JSON.stringify({ fixes: [{ id: '1', fixed: 'मुझे ज़रूरत है', kind: 'Matra', why: 'nukta' }, { id: '2', fixed: 'वह लड़का है', kind: 'Spelling', why: 'nukta' }] }) } });
  const house = await checkGrammar({ lines: [{ id: '1', text: 'मुझे जरूरत है' }, { id: '2', text: 'वो लडका है' }], language: 'Hindi' }, { generate, effort: null });
  assert.deepEqual(house.fixes.map((f) => [f.id, f.fixed]), [['2', 'वो लड़का है']]);
  // A pasted script that has its nuktas keeps being checked for them.
  const pasted = await checkGrammar({ lines: [{ id: '1', text: 'मुझे जरूरत है' }, { id: '3', text: 'सिर्फ़ यह' }], language: 'Hindi' }, { generate, effort: null });
  assert.deepEqual(pasted.fixes.map((f) => f.fixed), ['मुझे ज़रूरत है']);
});

test('a line said another way stays in the spelling of its script', async () => {
  const generate = async () => ({ response: { text: 'वह बस इतना ही चाहता है ज़रा' } });
  const ask = (text, context = null) => quickLine({ text, language: 'Hindi', targetChars: 60, direction: 'same', context }, { generate, effort: null });
  assert.equal((await ask('वो बस इतना ही चाहता है अभी')).line, 'वो बस इतना ही चाहता है जरा');
  assert.equal((await ask('वो बस इतना ही चाहता है अभी', { before: ['सिर्फ़ यही'], after: [] })).line, 'वह बस इतना ही चाहता है ज़रा');
  assert.equal(keepsHouseWriting(['जरूरत', undefined], 'Hindi'), true);
  assert.equal(keepsHouseWriting(['जरूरत'], 'Marathi'), false);
  assert.equal(staysInHouse(generate, ['ज़रूरत'], 'Hindi'), generate);
});

test('the phrase check knows the new spellings', () => {
  assert.equal(phraseBreak('वो दिन था दस', 'फरवरी का', 'Hindi')?.kind, 'date');
  assert.equal(phraseBreak('वो दिन था दस', 'फ़रवरी का', 'Hindi')?.kind, 'date');
  const moved = moveBreak('और फिर सिर्फ', 'में वो रहा करता था', 'Hindi');
  assert.ok(!moved || !/(?:सिर्फ|वो|ज्यादा)$/.test(moved.before));
});

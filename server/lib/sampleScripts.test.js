import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addSample, chooseSample, openSampleScripts, removeSample, sampleBlock, sampleKey, sampleSays, samplesFor, shownPart, SHOWN_CHARS } from './sampleScripts.js';
import { bookishLine, bookishWordsIn } from './spokenWords.js';
import { translateNatural } from '../providers/gemini/naturalTranslation.js';
import { translateThreeStep } from '../providers/gemini/threeStepTranslation.js';

const HINDI = 'देखिए, सुबह उठते ही आप क्या करते हैं? फोन उठाते हैं, है ना?\r\n\r\n\r\nबस इतनी सी बात है।';
let dir;
let file;
test.beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'samples-'));
  file = path.join(dir, 'sample-scripts.json');
  openSampleScripts(file);
});
test.afterEach(() => {
  openSampleScripts(null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a sample is kept for its language and put in use; none can be, and one taken out is not', () => {
  assert.deepEqual(samplesFor('Hindi'), { language: 'Hindi', chosen: null, samples: [] });
  const one = addSample('Hindi', { name: '  Ep 8   final ', text: HINDI });
  const two = addSample('Hindi', { text: 'अब दूसरी बात सुनिए, ध्यान से।' });
  const kept = samplesFor('Hindi');
  assert.equal(kept.chosen, two);
  assert.deepEqual(kept.samples.map((s) => s.name), ['अब दूसरी बात सुनिए,', 'Ep 8 final']);
  assert.equal(kept.samples[1].text, HINDI.replace(/\r\n\r\n\r\n/, '\n\n'));
  assert.equal(sampleKey('Bengali'), null);

  assert.equal(chooseSample('Hindi', one), true);
  assert.equal(sampleKey('Hindi'), one);
  assert.equal(chooseSample('Hindi', 'gone'), false);
  // The same script again is not kept twice.
  chooseSample('Hindi', null);
  assert.equal(sampleBlock('Hindi'), '');
  assert.equal(addSample('Hindi', { name: 'Again', text: HINDI }), one);
  assert.equal(samplesFor('Hindi').samples.length, 2);
  assert.equal(sampleKey('Hindi'), one);
  removeSample('Hindi', one);
  assert.equal(sampleKey('Hindi'), null);
  assert.equal(samplesFor('Hindi').samples.length, 1);
  addSample('Tamil', { text: '[laughs] வணக்கம் ‖ நண்பர்களே. [pause 0.4s]' });
  assert.equal(samplesFor('Tamil').samples[0].text, 'வணக்கம் நண்பர்களே.');
  // Read again from the disk, as after a restart.
  openSampleScripts(file);
  assert.equal(samplesFor('Hindi').samples[0].id, two);
});

test('an empty script, another language and one far too long are refused; English words in it are not', () => {
  const code = (text, language = 'Hindi') => {
    try {
      addSample(language, { text });
      return null;
    } catch (err) {
      return err.code;
    }
  };
  assert.equal(code(' … '), 'empty_sample');
  assert.equal(code('This is an English script.'), 'sample_wrong_language');
  assert.equal(code('সকালে উঠে আপনি কী করেন?'), 'sample_wrong_language');
  assert.equal(code('बात '.repeat(80_000)), 'sample_too_long');
  assert.equal(code('अपना phone उठाइए और app खोलिए, फिर देखिए क्या होता है।'), null);
  assert.equal(code('Una frase en español.', 'Spanish'), null);
  assert.equal(samplesFor('Hindi').samples.length, 1);
});

test('a broken file is put aside, never written over', () => {
  fs.writeFileSync(file, '{broken');
  openSampleScripts(file);
  assert.equal(samplesFor('Hindi').samples.length, 0);
  addSample('Hindi', { text: HINDI });
  const aside = fs.readdirSync(dir).filter((n) => n.includes('.broken-'));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, aside[0]), 'utf8'), '{broken');
});

test('a long sample is shown in whole sentences from its start, middle and end, within the room', () => {
  assert.deepEqual(shownPart('एक। दो।'), ['एक। दो।']);
  const sentences = Array.from({ length: 900 }, (_, i) => `यह वाक्य संख्या ${i} है।`);
  const parts = shownPart(sentences.join(' '));
  assert.equal(parts.length, 3);
  assert.ok(parts.join('').length <= SHOWN_CHARS);
  assert.ok(parts.join('').length > SHOWN_CHARS * 0.9);
  const known = new Set(sentences);
  for (const part of parts) for (const s of part.match(/[^।]+।/gu)) assert.ok(known.has(s.trim()), s);
  assert.ok(parts[0].startsWith(sentences[0]));
  assert.ok(parts[1].includes('संख्या 45'), parts[1].slice(0, 60));
  assert.ok(parts[2].endsWith(sentences.at(-1)));
  // A little over the room: no stretch twice.
  const little = shownPart(sentences.slice(0, 150).join(' '));
  const shown = little.join(' ').match(/संख्या \d+/gu);
  assert.equal(new Set(shown).size, shown.length);
  // No full stops at all: still cut at a word, and within the room.
  const run = shownPart('शब्द '.repeat(2000).trim());
  assert.ok(run.length >= 1 && run.join('').length <= SHOWN_CHARS);
  for (const part of run) assert.match(part, /^(?:शब्द ?)+$/u);
});

test('a word the sample says is not one to avoid', () => {
  assert.equal(bookishWordsIn('यदि आप केवल बैठें', 'Hindi').length, 2);
  addSample('Hindi', { text: 'यदि आप सुन रहे हैं, तो रुकिए और देखिए।' });
  assert.deepEqual(bookishWordsIn('यदि आप केवल बैठें', 'Hindi').map((w) => w.said), ['केवल']);
  assert.ok(!bookishLine('Hindi').includes('यदि'));
  assert.equal(sampleSays('Hindi')('यदि'), true);
  assert.equal(sampleSays('Bengali')('यदि'), false);
});

const CUES = [
  { id: 'a', text: 'Sit quietly for ten minutes.', startTime: 0, endTime: 3, speaker: 'S' },
  { id: 'b', text: 'Then see what happens.', startTime: 3.5, endTime: 6, speaker: 'S' },
];
/** A stand-in model that notes what it is asked. */
const listening = (reply) => {
  const prompts = [];
  return { prompts, generate: async (request) => {
    const prompt = request.contents.parts[0].text;
    prompts.push(prompt);
    return { response: { text: reply(prompt) }, modelUsed: 'test' };
  } };
};
const natural = (prompt) => {
  const ids = [...prompt.matchAll(/"id":\s*"(n-\d+)"/g)].map((m) => m[1]);
  const rows = [...new Set(ids)].map((id) => ({ id, natural: 'बस चुपचाप बैठिए।', split: 'बस चुपचाप बैठिए।', translatedText: 'बस चुपचाप बैठिए।' }));
  return JSON.stringify({ sentences: rows, translations: rows, terms: [], falseStops: [] });
};

test('Natural, Fast, Full and 3-Step are all written like the sample in use, and as before without one', async () => {
  const without = listening(natural);
  await translateNatural(CUES, { targetLanguage: 'Hindi', generate: without.generate });
  assert.ok(without.prompts.length && !without.prompts.some((p) => p.includes('SAMPLE OF')));
  addSample('Hindi', { text: HINDI });
  for (const mode of [{}, { quick: true }, { thorough: true }]) {
    const model = listening(natural);
    await translateNatural(CUES, { targetLanguage: 'Hindi', generate: model.generate, ...mode });
    assert.ok(model.prompts.some((p) => p.includes('SAMPLE OF THE HINDI') && p.includes('सुबह उठते ही')), JSON.stringify(mode));
  }
  const three = listening((p) => (p.includes('"pieces"') ? '{}' : 'बस चुपचाप बैठिए। फिर देखिए क्या होता है।'));
  await translateThreeStep(CUES, { targetLanguage: 'Hindi', generate: three.generate });
  assert.equal(three.prompts.filter((p) => p.includes('SAMPLE OF THE HINDI')).length, 3);
  const other = listening(natural);
  await translateNatural(CUES, { targetLanguage: 'Bengali', generate: other.generate });
  assert.ok(!other.prompts.some((p) => p.includes('SAMPLE OF')));
});

test('words chosen before the sample changed are not held on to, but for lines filled in later', async () => {
  const id = addSample('Hindi', { text: HINDI });
  const terms = [{ english: 'happens', translated: 'घटित होना' }];
  const asked = async (options) => {
    const model = listening(natural);
    await translateNatural(CUES, { targetLanguage: 'Hindi', generate: model.generate, ...options });
    return model.prompts.some((p) => p.includes('घटित होना'));
  };
  assert.equal(await asked({ savedTerms: { terms, brief: null } }), false);
  assert.equal(await asked({ savedTerms: { terms, brief: null, sample: id } }), true);
  assert.equal(await asked({ savedTerms: { terms, brief: null }, partial: true }), true);
  chooseSample('Hindi', null);
  assert.equal(await asked({ savedTerms: { terms, brief: null } }), true);
});

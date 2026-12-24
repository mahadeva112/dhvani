import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { countNew, forgetPair, learnPairs, learnedBlock, learnedFor, openLearnedLines, pickLearned, setLearnedUse, settleWord, teachingPairs, wordProposals } from './learnedLines.js';
import { bookishLine, bookishWordsIn } from './spokenWords.js';
import { buildNaturalPrompt, translateNatural } from '../providers/gemini/naturalTranslation.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-learned-'));
const file = path.join(dir, 'learned-lines.json');
beforeEach(() => {
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name));
  openLearnedLines(file);
});
after(() => {
  openLearnedLines(null);
  fs.rmSync(dir, { recursive: true, force: true });
});

const s = (text, line, end) => ({ text, line, end });
const pair = (english, line, was) => teachingPairs([s(english, line, 1)], [s(english, was, 1)])[0];

test('only sentences whose words the user changed teach', () => {
  const written = [s('One.', 'एक।', 1), s('This is my conclusion.', 'यह मेरा निष्कर्ष है।', 2), s('Two.', 'Two.', 3)];
  const now = [s('One.', 'एक !', 1), s('This is my conclusion.', 'यही मेरा नतीजा है। [laughs]', 2), s('Two.', 'दो।', 3)];
  const pairs = teachingPairs(now, written);
  assert.deepEqual(pairs.map((p) => [p.was, p.line]), [['यह मेरा निष्कर्ष है।', 'यही मेरा नतीजा है।']]);
});

test('lines split, joined or retimed in Review still meet what was written', () => {
  const written = [s('Sit down. Be quiet.', 'बैठ जाइए। शांत रहिए।', 4), s('Go.', 'जाओ।', 6)];
  const now = [s('Sit down.', 'बैठ जाओ।', 2), s('Be quiet.', 'चुप रहो।', 4), s('Go.', 'जाओ।', 6)];
  assert.deepEqual(teachingPairs(now, written).map((p) => [p.english, p.line, p.was]), [['Sit down. Be quiet.', 'बैठ जाओ। चुप रहो।', 'बैठ जाइए। शांत रहिए।']]);
  // Nothing in common in time: nothing is guessed.
  assert.deepEqual(teachingPairs([s('Go.', 'चलो।', 9)], [s('Go.', 'जाओ।', 6)]), []);
});

test("the user's own pasted script teaches every sentence, never an untranslated one", () => {
  const pairs = teachingPairs([s('One.', 'एक।', 1), s('Two.', 'Two.', 2)], [], { all: true });
  assert.deepEqual(pairs.map((p) => [p.line, p.was]), [['एक।', undefined]]);
});

test('learning again counts nothing twice and takes the newest wording', () => {
  const first = pair('Be quiet.', 'चुप रहो।', 'शांत रहिए।');
  assert.equal(learnPairs('Hindi', [first]), 1);
  assert.equal(learnPairs('Hindi', [first]), 0);
  const second = pair('Be quiet!', 'चुपचाप रहो।', 'शांत रहिए।');
  assert.equal(countNew('Hindi', [second]), 1);
  learnPairs('Hindi', [second]);
  assert.deepEqual(learnedFor('Hindi').pairs.map((p) => p.line), ['चुपचाप रहो।']);
  assert.equal(learnedFor('Bengali').pairs.length, 0);
  const removed = forgetPair('Hindi', first.id);
  assert.equal(learnedFor('Hindi').pairs.length, 0);
  assert.equal(learnPairs('Hindi', [removed]), 1);
});

test('the closest sentences are picked first, then recent corrections; off shows none', () => {
  learnPairs('Hindi', [
    pair('Your karma is your own making.', 'आपका कर्म आपका अपना बनाया हुआ है।', 'कर्म आपकी रचना है।'),
    pair('The river needs trees on its banks.', 'नदी को किनारों पर पेड़ चाहिए।', 'नदी को वृक्षों की आवश्यकता है।'),
    pair('Meditation is not an act.', 'ध्यान कोई काम नहीं है।', 'ध्यान एक कृत्य नहीं है।'),
  ]);
  assert.equal(pickLearned('Hindi', ['So karma means making your own life.'])[0].english, 'Your karma is your own making.');
  assert.equal(pickLearned('Hindi', ['zzz'])[0].english, 'Meditation is not an act.');
  assert.match(learnedBlock('Hindi', ['karma']), /"firstWritten": "कर्म आपकी रचना है।"/);
  assert.equal(learnedBlock('Tamil', ['karma']), '');
  setLearnedUse('Hindi', false);
  assert.equal(learnedBlock('Hindi', ['karma']), '');
  assert.equal(learnedFor('Hindi').pairs.length, 3);
});

test('the writing prompt carries them, and says nothing when there are none', () => {
  const ask = (targetLanguage) => buildNaturalPrompt({ batch: [{ id: 'a', text: 'Karma is yours.', breaks: [], pauses: [], parts: [], cues: [{ speaker: 'S' }] }], targetLanguage });
  learnPairs('Hindi', [pair('Your karma is your own making.', 'आपका कर्म आपका अपना बनाया हुआ है।', 'कर्म आपकी रचना है।')]);
  assert.match(ask('Hindi'), /THIS USER'S OWN HINDI[\s\S]*आपका अपना बनाया हुआ/);
  assert.doesNotMatch(ask('Bengali'), /THIS USER'S OWN/);
});

test('Natural, Full and Fast all send them with the sentences being written', async () => {
  learnPairs('Hindi', [pair('Your karma is your own making.', 'आपका कर्म आपका अपना बनाया हुआ है।', 'कर्म आपकी रचना है।')]);
  for (const mode of [{}, { thorough: true }, { quick: true }]) {
    const prompts = [];
    const generate = async ({ contents }) => {
      prompts.push(contents.parts[0].text);
      return { response: { text: '{}' }, modelUsed: 'test' };
    };
    await translateNatural([{ id: '1', text: 'Karma is yours.', startTime: 0, endTime: 2 }], { targetLanguage: 'Hindi', generate, ...mode }).catch(() => {});
    assert.match(prompts[0] ?? '', /THIS USER'S OWN HINDI/, JSON.stringify(mode));
  }
});

test('a word changed the same way in three sentences is offered; a word the user also keeps is not', () => {
  const of = (n) => pair(`Conclusion number ${n}.`, `नतीजा ${n} यहाँ हैं`, `निष्कर्ष ${n} यहाँ है`);
  learnPairs('Hindi', [of(1), of(2)]);
  assert.deepEqual(wordProposals('Hindi'), []);
  learnPairs('Hindi', [of(3), pair('He is there.', 'वो वहीं है', 'वह वहाँ है')]);
  assert.deepEqual(wordProposals('Hindi'), [{ word: 'निष्कर्ष', say: 'नतीजा', times: 3 }]);
  assert.deepEqual(wordProposals('Hindi', { known: ['निष्कर्ष'] }), []);

  settleWord('Hindi', { word: 'निष्कर्ष', say: 'नतीजा', accept: true });
  assert.deepEqual(wordProposals('Hindi'), []);
  assert.deepEqual(bookishWordsIn('यही निष्कर्ष है', 'Hindi').map((w) => w.say), ['नतीजा']);
  assert.match(bookishLine('Hindi'), /यदि → अगर.*निष्कर्ष → नतीजा/s);
  settleWord('Hindi', { word: 'निष्कर्ष', accept: false });
  assert.deepEqual(bookishWordsIn('यही निष्कर्ष है', 'Hindi'), []);
  assert.deepEqual(wordProposals('Hindi'), []);
});

test('a file that cannot be read is put aside, not lost', () => {
  fs.writeFileSync(file, '{ half');
  assert.equal(learnedFor('Hindi').pairs.length, 0);
  learnPairs('Hindi', [pair('Go.', 'चलो।', 'जाओ।')]);
  assert.equal(learnedFor('Hindi').pairs.length, 1);
  assert.equal(fs.readdirSync(dir).filter((name) => name.includes('.broken-')).length, 1);
});

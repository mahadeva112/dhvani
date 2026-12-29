import test from 'node:test';
import assert from 'node:assert/strict';
import { ownLetters, strayWords, writesOwnLetters } from './scriptLetters.js';
import { bookishWordsIn, englishWordsRule, termsSaidInEnglish, writtenForEnglish } from './spokenWords.js';
import { bookishIssues, scriptIssues } from './translationChecks.js';
import { translateNatural } from '../providers/gemini/naturalTranslation.js';

/** "হি" as the model wrote it on the measured talk: in Devanagari. */
const SLIPPED = 'ব\u0939\u093Fর্মুখী';

test('a letter slipped in from another Indian script is put right', () => {
  assert.equal(ownLetters(`${SLIPPED} বা`, 'Bengali'), 'বহির্মুখী বা');
  // The same slip the other way round, and in a script further off.
  assert.equal(ownLetters('अंतर\u09CDमुखी', 'Hindi'), 'अंतर्मुखी');
  assert.equal(ownLetters('ಮನು\u0C37್ಯರು', 'Kannada'), 'ಮನುಷ್ಯರು');
  // Assamese has its own র and ৱ.
  assert.equal(ownLetters('আমা\u0930', 'Assamese'), 'আমাৰ');
});

test('what is right already is not touched', () => {
  for (const [line, language] of [
    ['তাই হয়তো Twitter, Facebook-এ নেই। ৫ π', 'Bengali'],
    ['वो आया। [laughs] ‖ ठीक है॥', 'Hindi'],
    ['ಇಂಟ್ರೋವರ್ಟ್ ‌ಅಂತ', 'Kannada'],
    ['Nothing to do', 'English'],
    ['Он сказал', 'Russian'],
  ]) {
    assert.equal(ownLetters(line, language), line);
    assert.deepEqual(strayWords(line, language), []);
  }
  assert.equal(ownLetters(undefined, 'Bengali'), undefined);
});

test('a whole word in another script is found, not guessed at', () => {
  const line = 'আমি और তুমি।';
  assert.equal(ownLetters(line, 'Bengali'), line);
  assert.deepEqual(strayWords(line, 'Bengali'), ['और']);
  assert.deepEqual(strayWords(line, 'Bengali', 'He said और to me'), [], 'the source has it itself');
  // A letter that could be two in Bengali (य: য or য়) is asked for as well.
  assert.deepEqual(strayWords(ownLetters('সম\u092F', 'Bengali'), 'Bengali'), ['সম\u092F']);
  const [issue] = scriptIssues([{ id: 'a', text: 'Me and you.' }], new Map([['a', line]]), 'Bengali');
  assert.deepEqual(issue, { id: 'a', kind: 'script', words: ['और'], language: 'Bengali' });
});

test('answers are put right before anything reads them', async () => {
  const generate = async () => ({ response: { text: `{"a":"${SLIPPED}"}` }, modelUsed: 'm' });
  assert.deepEqual(await writesOwnLetters(generate, 'Bengali')({}), { response: { text: '{"a":"বহির্মুখী"}' }, modelUsed: 'm' });
  assert.equal(writesOwnLetters(generate, 'French'), generate);
});

test('the written word for "introvert" counts only where the English says introvert', () => {
  const found = writtenForEnglish('They are introverts.', 'তারা অন্তর্মুখীদের মতো।', 'Bengali');
  assert.deepEqual(found, [{ word: 'অন্তর্মুখীদের', said: 'অন্তর্মুখীদের', say: 'ইন্ট্রোভার্ট' }]);
  assert.deepEqual(writtenForEnglish('Turn inward.', 'অন্তর্মুখী হন।', 'Bengali'), []);
  assert.deepEqual(bookishWordsIn('অন্তর্মুখী হন।', 'Bengali'), []);
  assert.deepEqual(writtenForEnglish('They are introverts.', 'তারা অন্তর্মুখী।', 'Bengali', 'introvert = অন্তর্মুখী'), [], "the user's own style asks for it");
  assert.match(englishWordsRule(['No extrovert or introvert.'], 'Hindi'), /"introvert" is "इंट्रोवर्ट"/);
  assert.equal(englishWordsRule(['No such thing.'], 'Hindi'), '');
});

test('a key term never keeps the written word', () => {
  const terms = [{ english: 'introvert', translated: 'অন্তর্মুখী' }, { english: 'life', translated: 'জীবন' }];
  assert.deepEqual(termsSaidInEnglish(terms, 'Bengali'), [{ english: 'introvert', translated: 'ইন্ট্রোভার্ট' }, { english: 'life', translated: 'জীবন' }]);
  const cues = [{ id: 'a', text: 'They are introvert.' }];
  assert.equal(bookishIssues(cues, new Map([['a', 'তারা অন্তর্মুখী।']]), 'Bengali', terms).length, 1);
});

const cue = { id: 'c1', text: "This doesn't mean they're introvert.", startTime: 0, endTime: 3, speaker: 'Speaker 1', words: [] };

test('Natural sends both back once and keeps the line put right', async () => {
  const prompts = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    let body;
    if (prompt.includes('INPUT SENTENCES')) body = { sentences: [{ id: 'n-1', natural: 'এর मतलब এই নয় যে তারা অন্তর্মুখী।' }], terms: [{ english: 'introvert', translated: 'অন্তর্মুখী' }] };
    else if (prompt.includes('strict reviewer')) body = { sentences: [{ ids: ['n-1'], problem: '' }] };
    else body = { translations: [{ id: 'n-1', translatedText: 'এর মানে এই নয় যে তারা ইন্ট্রোভার্ট।' }] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
  };
  const out = await translateNatural([cue], { targetLanguage: 'Bengali', voiceRate: 5.8, generate });
  assert.match(prompts[0], /"introvert" is "ইন্ট্রোভার্ট"/);
  const fix = prompts.find((p) => p.includes('FIX THESE CUES'));
  assert.match(fix, /"मतलब" is written in the letters of another language/);
  assert.match(fix, /"অন্তর্মুখী" is a written, bookish word/);
  assert.equal(out.translations.get('c1'), 'এর মানে এই নয় যে তারা ইন্ট্রোভার্ট।');
  assert.deepEqual(out.doubts, []);
});

test('Natural marks a line for Review when another script stays in it', async () => {
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    const body = prompt.includes('INPUT SENTENCES') ? { sentences: [{ id: 'n-1', natural: 'এর मतलब এই নয় যে তারা ইন্ট্রোভার্ট।' }] } : { sentences: [], translations: [] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
  };
  const out = await translateNatural([cue], { targetLanguage: 'Bengali', voiceRate: 5.8, generate });
  assert.match(out.doubts[0].problem, /"मतलब" has letters of another script/);
  assert.match(out.doubts[0].problem, /Meaning review incomplete/);
});

test('Fast asks again for a written word or another script', async () => {
  let asked = 0;
  const generate = async ({ contents }) => {
    if (contents.parts[0].text.includes('strict reviewer')) return { response: { text: '{"sentences":[]}' }, modelUsed: 'fake' };
    asked += 1;
    const translatedText = asked === 1 ? 'এর मतलब এই নয় যে তারা অন্তর্মুখী।' : 'এর মানে এই নয় যে তারা ইন্ট্রোভার্ট।';
    return { response: { text: JSON.stringify({ translations: [{ id: 'n-1', translatedText }] }) }, modelUsed: 'fake' };
  };
  const out = await translateNatural([cue], { targetLanguage: 'Bengali', generate, quick: true });
  assert.equal(asked, 2);
  assert.equal(out.translations.get('c1'), 'এর মানে এই নয় যে তারা ইন্ট্রোভার্ট।');
});

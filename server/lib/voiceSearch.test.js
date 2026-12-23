import test from 'node:test';
import assert from 'node:assert/strict';
import { libraryFilters, parseVoiceQuery, romanize, searchVoices, voiceIdIn } from './voiceSearch.js';

const voice = (name, labels = {}, more = {}) => ({ voice_id: name, name, category: 'professional', labels, ...more });
const names = (voices, query, options) => searchVoices(voices, query, options).map((v) => v.name);

const VOICES = [
  voice('Aarohi - Calm Narrator', { language: 'hi', gender: 'female', age: 'young' }),
  voice('Manish', { language: 'hi', gender: 'male', age: 'old' }),
  voice('Rachel', { language: 'en', gender: 'female', accent: 'american' }, { verified_languages: [{ language: 'hi' }] }),
  voice('BANGLA Sadhguru New'),
  voice('Sadhguru', { gender: 'male', language: 'en', accent: 'indian' }),
  voice('Puja Di', { language: 'bn', gender: 'female' }, { description: 'A bold, warm storyteller' }),
  voice('José', { language: 'es', gender: 'male' }),
];

test('a language finds voices labelled only with its code, its own voices before ones verified in it', () => {
  assert.deepEqual(names(VOICES, 'hindi'), ['Aarohi - Calm Narrator', 'Manish', 'Rachel']);
  assert.deepEqual(names(VOICES, 'বাংলা').sort(), ['BANGLA Sadhguru New', 'Puja Di']);
  assert.deepEqual(names(VOICES, 'spanish'), ['José']);
});

test('words in any language say man, woman and age, and every word must match', () => {
  assert.deepEqual(names(VOICES, 'hindi মহিলা calm'), ['Aarohi - Calm Narrator']);
  assert.deepEqual(names(VOICES, 'old man hindi'), ['Manish']);
  assert.deepEqual(names(VOICES, 'bengali woman'), ['Puja Di']);
});

test('male never matches a woman, and a clone with no gender comes last', () => {
  assert.ok(!names(VOICES, 'male').includes('Aarohi - Calm Narrator'));
  assert.deepEqual(names(VOICES, 'sadhguru male'), ['Sadhguru', 'BANGLA Sadhguru New']);
});

test('a name is found by its sound, in any script and without accents', () => {
  for (const typed of ['sadguru', 'সদগুরু', 'সদ্গুরু', 'सद्गुरु', 'sadhguru']) {
    assert.deepEqual(names(VOICES, typed).sort(), ['BANGLA Sadhguru New', 'Sadhguru'], typed);
  }
  assert.deepEqual(names(VOICES, 'jose'), ['José']);
  assert.deepEqual(names([voice('সদগুরু'), voice('Rachel')], 'sadhguru'), ['সদগুরু']);
  assert.equal(romanize('রাহুল'), 'rahul');
});

test('a slip of the keyboard is forgiven only when little else matches', () => {
  assert.deepEqual(names(VOICES, 'rachle'), ['Rachel']);
  assert.deepEqual(names(VOICES, 'xqzwk'), []);
  const many = Array.from({ length: 6 }, (_, i) => voice(`Ananya ${i}`));
  assert.ok(!names([...many, voice('Anamya')], 'ananya').includes('Anamya'));
});

test('a description matches from the start of a word: old is not bold', () => {
  assert.deepEqual(names(VOICES, 'bold'), ['Puja Di']);
  assert.ok(!names(VOICES, 'old').includes('Puja Di'));
});

test('the bonus orders equal matches and hides nothing', () => {
  const two = [voice('Maya One'), voice('Maya Two')];
  assert.deepEqual(names(two, 'maya', { bonus: (v) => (v.name === 'Maya Two' ? 8 : 0) }), ['Maya Two', 'Maya One']);
});

test('a voice ID or an ElevenLabs link finds that voice alone', () => {
  const id = 'Pealfz5lzZgnSsq0oIpZ';
  assert.equal(voiceIdIn(id), id);
  assert.equal(voiceIdIn(`https://elevenlabs.io/app/voice-library?voiceId=${id}`), id);
  assert.equal(voiceIdIn('internationalization'), null);
  assert.deepEqual(names([...VOICES, { voice_id: id, name: 'Riddo' }], id), ['Riddo']);
});

test('ElevenLabs is asked with filters, and names in Latin letters', () => {
  assert.deepEqual(libraryFilters(parseVoiceQuery('hindi মহিলা calm')), { search: 'calm', language: 'hi', gender: 'female' });
  assert.deepEqual(libraryFilters(parseVoiceQuery('রাহুল')), { search: 'rahul' });
});

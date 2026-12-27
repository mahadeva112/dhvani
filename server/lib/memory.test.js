import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alsoPeople, cleanItem, fits, memoryVoices, memoryWords, openMemory, projectOf, readMemory, readTold, tellPrompt, tellRequest, wishesBlock, withProject, writeMemory } from './memory.js';
import { bookishWordsIn } from './spokenWords.js';
import { buildRewordPrompt } from './syncRewrite.js';
import { translateCueTexts } from '../providers/gemini/translation.js';

const item = (id, more = {}) => ({ id, area: 'tr', text: `wish ${id}`, how: 'told', scope: 'all', on: true, ...more });
const kept = (items, more = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-memory-'));
  openMemory(path.join(dir, 'memory.json'));
  assert.ok(writeMemory({ on: true, items, ...more }, 0));
  return dir;
};
test.afterEach(() => openMemory(null));

test('with no file nothing is kept or used', () => {
  assert.deepEqual(readMemory().items, []);
  assert.equal(wishesBlock('tr', 'Hindi'), '');
});

test('it is kept whole, and a change made on an old copy is refused', () => {
  kept([item('a'), item('a'), { id: 'x' }, item('b', { area: 'subs' }), item('c', { area: 'subs', set: { kind: 'srt', options: { maxLinesPerCue: 1 } } })]);
  const now = readMemory();
  assert.deepEqual([now.rev, now.items.map((i) => i.id)], [1, ['a', 'c']]);
  assert.equal(writeMemory({ ...now, items: [] }, 0), null);
  assert.equal(readMemory().items.length, 2);
  assert.equal(writeMemory({ ...now, items: [] }, 1).rev, 2);
});

test('a file that cannot be read is put aside, not written over', () => {
  const dir = kept([item('a')]);
  fs.writeFileSync(path.join(dir, 'memory.json'), '{half');
  assert.deepEqual(readMemory().items, []);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.broken-')));
});

test('a wish no work reads is not taken; a setting is', () => {
  assert.equal(cleanItem(item('a', { area: 'dub' })), null);
  assert.ok(cleanItem(item('a', { area: 'dub', set: { kind: 'expression', value: 'natural' } })));
  assert.equal(cleanItem(item('a', { scope: 'nowhere' })).scope, 'all');
  assert.equal(cleanItem(item('a', { set: { kind: 'format-disk' } })).set, undefined);
});

test('each item is for its own projects', () => {
  const on = (scope, about) => fits(cleanItem(item('a', { scope })), about);
  assert.ok(on('lang:Hindi', { language: 'Hindi' }) && !on('lang:Hindi', { language: 'Tamil' }));
  assert.ok(on('person:Sadhguru', { people: ['Sadguru'] }) && on('person:Sadhguru', { people: ['Sadhguru (stage)'] }) && !on('person:Sadhguru', { people: ['Priya'] }));
  assert.ok(on('reels', { reels: true }) && !on('reels', {}));
  assert.ok(!on('all', { off: ['a'] }));
  assert.ok(!fits(cleanItem(item('a', { on: false })), {}));
});

test('the header says which project it is, and a broken one says nothing', () => {
  assert.deepEqual(projectOf(encodeURIComponent(JSON.stringify({ people: ['প্রিয়া', ''], reels: true, off: ['a'] }))), { people: ['প্রিয়া'], reels: true, off: ['a'] });
  assert.deepEqual(projectOf('%%%'), { people: [], reels: false, off: [] });
});

test('wishes go into the work they are about, for the project that is asked for, however late', async () => {
  kept([item('a'), item('b', { scope: 'person:Priya' }), item('c', { scope: 'lang:Tamil' }), item('d', { area: 'edit' }), item('e', { set: { kind: 'word', language: 'Hindi', word: 'सहायता', say: 'मदद' } })]);
  assert.match(wishesBlock('tr', 'Hindi'), /- wish a\n$/);
  await withProject({ people: [], reels: false, off: ['a'] }, async () => {
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(wishesBlock('tr', 'Hindi'), '');
    alsoPeople(['Priya']);
    assert.match(wishesBlock('tr', 'Hindi'), /wish b/);
  });
  assert.match(wishesBlock('edit'), /wish d/);
  assert.match(buildRewordPrompt({ text: 'x', language: 'Tamil', targetChars: 9 }), /wish c/);
  writeMemory({ ...readMemory(), on: false }, 1);
  assert.equal(wishesBlock('tr', 'Hindi'), '');
});

test('a word always said one way joins the spoken words; a voice is known by its speaker', () => {
  kept([item('w', { set: { kind: 'word', language: 'Hindi', word: 'सहायता', say: 'मदद' } }), item('v', { area: 'src', set: { kind: 'voice', speaker: 'Priya ', voiceId: 'v1' } })]);
  assert.deepEqual(memoryWords('Hindi'), [{ word: 'सहायता', say: 'मदद' }]);
  assert.deepEqual(memoryWords('Tamil'), []);
  assert.deepEqual(bookishWordsIn('उसकी सहायता कीजिए।', 'Hindi').map((f) => f.say), ['मदद']);
  assert.deepEqual(memoryVoices('Hindi'), { priya: 'v1' });
  // Sadhguru's: the dub language's own before one for every language, and never a Cartesia one, which this dub cannot read with.
  const his = (id, scope, voiceId, at) => item(id, { area: 'src', scope, at, set: { kind: 'voice', speaker: 'Sadguru', voiceId } });
  kept([his('all', 'all', 'any', 9), his('hi', 'lang:Hindi', 'h1', 1), his('c', 'lang:Hindi', 'cartesia:c1', 5)]);
  assert.deepEqual([memoryVoices('Hindi'), memoryVoices('Tamil')], [{ sadhguru: 'h1' }, { sadhguru: 'any' }]);
  // Said of all and of one language, in either order: the narrower wins, and the word is there once.
  const say = (id, scope, word, at) => item(id, { scope, at, set: { kind: 'word', language: 'Hindi', word: 'सहायता', say: word } });
  kept([say('all', 'all', 'मदद', 9), say('hindi', 'lang:Hindi', 'सहारा', 1)]);
  assert.deepEqual(memoryWords('Hindi'), [{ word: 'सहायता', say: 'सहारा' }]);
});

test('a translation carries the wishes in its style', async () => {
  kept([item('a', { text: 'Speak to the listener as आप' })]);
  let seen = '';
  await translateCueTexts([{ id: '1', text: 'Sit down.', startTime: 0, endTime: 2 }], {
    targetLanguage: 'Hindi',
    fast: true,
    generate: async (request) => {
      seen += JSON.stringify(request.contents);
      return { response: { text: JSON.stringify({ translations: [{ id: '1', text: 'बैठिए।' }] }) }, modelUsed: 'x' };
    },
  }).catch(() => {});
  assert.match(seen, /Speak to the listener as आप/);
});

test('what was said becomes entries, or a question; only what is there is replaced', () => {
  assert.equal(tellRequest({ say: ' ' }), null);
  const asked = tellRequest({ say: 'Subtitle দুই লাইনের বেশি না', language: 'Hindi', voices: [{ id: 'v1', name: 'Meera' }, {}], now: [{ id: 'm1', text: 'One line', scope: 'all' }] });
  const prompt = tellPrompt(asked);
  for (const s of [/দুই লাইনের/, /v1 = Meera/, /m1\tall\tOne line/, /"kind":"srt"/]) assert.match(prompt, s);
  const lines = { area: 'subs', text: 'সর্বোচ্চ দুই লাইন', scope: 'all', set: { kind: 'srt', options: { maxLinesPerCue: 2 } } };
  const told = readTold({ entries: [lines], replaces: ['m1', 'zz'], ask: '' }, asked);
  assert.deepEqual([told.entries.length, told.entries[0].area, told.entries[0].set.options.maxLinesPerCue, told.replaces], [1, 'subs', 2, ['m1']]);
  // Two things in one sentence are two entries, each with its own setting; a model that answers with one still works.
  const both = readTold({ entries: [{ area: 'edit', text: 'লেখা হলুদ', set: { kind: 'style', key: 'color', value: '#ffd400' } }, { area: 'edit', text: 'লেখা নিচে', set: { kind: 'style', key: 'place', value: { h: 'center', v: 'bottom' } } }, null] }, asked);
  assert.deepEqual(both.entries.map((e) => e.set.key), ['color', 'place']);
  assert.equal(readTold({ entry: lines }, asked).entries.length, 1);
  assert.deepEqual(readTold({ entries: [], replaces: ['m1'], ask: 'কোন ভয়েস?' }, asked), { entries: [], replaces: [], ask: 'কোন ভয়েস?' });
  assert.deepEqual(readTold({ entries: [{ area: 'exp', text: 'send the file by mail' }] }, asked).entries, []);
});

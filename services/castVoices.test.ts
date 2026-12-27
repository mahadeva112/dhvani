import test from 'node:test';
import assert from 'node:assert/strict';
import type { Voice } from './elevenLabsService';
import type { LibraryVoice } from './voiceFinder';
import { castList, dubLanguageCode, NO_FILTERS, ownCounts, toCastVoice, voicePreference, withUsers, type CastListInput } from './castVoices.ts';

const voice = (name: string, labels: Voice['labels'] = {}, more: Partial<Voice> = {}): Voice => ({ voice_id: name, name, category: 'professional', labels, ...more });
const mine = (...voices: Voice[]) => voices.map((v) => toCastVoice(v, 'Hindi'));
const lib = (name: string, used_by: number, created_at_unix = used_by) => {
  const v = { ...voice(name, { language: 'hi', gender: 'female' }), used_by, created_at_unix, public_owner_id: 'o' } as LibraryVoice;
  return toCastVoice(v, 'Hindi', v);
};
const run = (input: Partial<CastListInput>) =>
  castList({ own: [], library: [], libraryMore: false, libraryTotal: 0, filters: NO_FILTERS, sort: 'best', query: '', speaker: {}, recent: [], favourites: new Set(), ...input });
const ids = (input: Partial<CastListInput>) => run(input).rows.map((v) => v.id);

const OWN = mine(
  voice('Asha', { language: 'hi', gender: 'female', age: 'young' }, { used_by: 50, in_library: true }),
  voice('Ravi', { language: 'hi', gender: 'male' }, { used_by: 5 }),
  voice('Rachel', { language: 'en', gender: 'female' }, { used_by: 900 }),
  voice('Sadhguru Hindi')
);

test('a speaker is best voiced in the dub language and their gender', () => {
  assert.deepEqual(voicePreference({ gender: 'woman' }, 'Hindi'), { language: 'hi', gender: 'female' });
  assert.deepEqual(voicePreference({}, 'English'), { language: 'en', gender: '' });
  assert.deepEqual(voicePreference({ gender: null, sadhguru: true }, 'Hindi'), { language: 'hi', gender: 'male' });
  assert.equal(dubLanguageCode('Klingon'), '');
});

test('nothing is left out: what suits the speaker first, yours and the library, then all the others', () => {
  const prefers = { language: 'hi', gender: 'female' };
  const own = mine(voice('Rachel', { language: 'en', gender: 'female' }, { used_by: 900 }), voice('Ravi', { language: 'hi', gender: 'male' }), voice('Hindi clone 2'), voice('Asha', { language: 'hi', gender: 'female' }));
  const first = { own, prefers, libraryFirst: [lib('Meera', 40)], library: [lib('Zed', 99), lib('Meera', 40)], libraryTotal: 500 };
  // While more of the first are to come, the others wait; the count has them already.
  const loading = run({ ...first, libraryFirstMore: true });
  assert.deepEqual(loading.rows.map((v) => v.id), ['Asha', 'Hindi clone 2', 'Meera']);
  assert.equal(loading.total, 504);
  assert.deepEqual(ids(first), ['Asha', 'Hindi clone 2', 'Meera', 'Ravi', 'Rachel', 'Zed']);
  // Cartesia has no library beside its list.
  assert.deepEqual(ids({ own, prefers }), ['Asha', 'Hindi clone 2', 'Ravi', 'Rachel']);
});

test('the best voices first: the one in use, those picked lately, then the dub language; Sadhguru last for others', () => {
  assert.deepEqual(ids({ own: OWN }), ['Asha', 'Ravi', 'Rachel', 'Sadhguru Hindi']);
  assert.deepEqual(ids({ own: OWN, speaker: { voiceId: 'Rachel' }, recent: ['Ravi'] }), ['Rachel', 'Ravi', 'Asha', 'Sadhguru Hindi']);
  assert.equal(ids({ own: OWN, speaker: { sadhguru: true } })[0], 'Sadhguru Hindi');
});

test('a voice another speaker has comes after the free ones, though it was picked last', () => {
  assert.deepEqual(ids({ own: OWN, recent: ['Asha'], taken: new Set(['Asha']) }), ['Ravi', 'Rachel', 'Asha', 'Sadhguru Hindi']);
});

test('a library voice already on the account is not offered to be added again', () => {
  const v = { ...voice('Asha'), used_by: 1, public_owner_id: 'o', on_account: true } as LibraryVoice;
  assert.equal(toCastVoice(v, 'Hindi', v).library, undefined);
  assert.ok(lib('Meera', 1).library);
});

test('a clone listed under its ID comes after the named ones', () => {
  assert.deepEqual(ids({ own: mine(voice('3S5F64BzY8IEm63FThZL', { language: 'hi' }), voice('Zara', { language: 'hi' })) }), ['Zara', '3S5F64BzY8IEm63FThZL']);
});

test("a language filter keeps a clone named for it, though it says nothing in its labels", () => {
  assert.deepEqual(ids({ own: OWN, filters: { ...NO_FILTERS, language: 'hi' } }), ['Asha', 'Ravi', 'Sadhguru Hindi']);
});

test('with another language picked, its own voices come before ones only verified in it', () => {
  const own = mine(
    voice('Parnita', { language: 'hi' }, { used_by: 900, verified_languages: [{ language: 'bn' }] }),
    voice('Dipankar', { language: 'bn' }, { used_by: 3 })
  );
  assert.deepEqual(ids({ own, filters: { ...NO_FILTERS, language: 'bn' } }), ['Dipankar', 'Parnita']);
});

test("the library follows the account's voices, without those already on it", () => {
  const list = run({ own: OWN, library: [lib('Asha', 50), lib('Meera', 40)], libraryTotal: 1000 });
  assert.equal(list.rows.at(-1)?.id, 'Meera');
  // Asha is in the library too, so she is counted there.
  assert.equal(list.total, 1003);
});

test('Most used puts both together, and holds back rows the next library page may come before', () => {
  const library = [lib('Meera', 400), lib('Tara', 40)];
  assert.deepEqual(ids({ own: OWN, library, sort: 'used', libraryMore: true }), ['Rachel', 'Meera', 'Asha', 'Tara']);
  assert.deepEqual(ids({ own: OWN, library, sort: 'used' }), ['Rachel', 'Meera', 'Asha', 'Tara', 'Ravi', 'Sadhguru Hindi']);
  // Nothing of the library yet: nothing can be placed.
  assert.deepEqual(ids({ own: OWN, sort: 'used', libraryMore: true }), []);
  // The account alone waits for nobody.
  assert.equal(ids({ own: OWN, sort: 'used', libraryMore: true, filters: { ...NO_FILTERS, where: 'mine' } }).length, 4);
});

test("the account's copy of a library voice takes its users from the library", () => {
  const own = withUsers(mine(voice('Asha', {}, { in_library: true }), voice('Ravi')), [lib('Asha', 50)]);
  assert.deepEqual(own.map((v) => v.voice.used_by), [50, undefined]);
});

test('a search says how many matches the filters hide', () => {
  const list = run({ own: OWN, query: 'ra', filters: { ...NO_FILTERS, gender: 'male' } });
  assert.deepEqual(list.rows.map((v) => v.id), ['Ravi']);
  assert.equal(list.hidden, 1);
});

test('a near spelling comes after what the library has, and only when little matches', () => {
  const own = mine(voice('Riko'), voice('Ravi'));
  assert.deepEqual(ids({ own, query: 'riddo', library: [lib('Riddo', 9)], libraryTotal: 1 }), ['Riddo', 'Riko']);
  assert.deepEqual(ids({ own, query: 'riddo', libraryMore: true }), []);
});

test('favourites and the library copies can be listed alone', () => {
  assert.deepEqual(ids({ own: OWN, favourites: new Set(['Ravi']), filters: { ...NO_FILTERS, where: 'favourites' }, library: [lib('Meera', 1)] }), ['Ravi']);
  assert.deepEqual(ids({ own: OWN, filters: { ...NO_FILTERS, where: 'library' }, library: [lib('Meera', 1)] }), ['Asha', 'Meera']);
});

test('counts by filter leave copies of library voices to the library', () => {
  assert.deepEqual(ownCounts(OWN, 'gender', ['male', 'female'], { ...NO_FILTERS, gender: 'male' }, new Set()), { male: 1, female: 1 });
  assert.deepEqual(ownCounts(OWN, 'gender', ['male', 'female'], { ...NO_FILTERS, where: 'mine' }, new Set()), { male: 1, female: 2 });
});

test('a voice ElevenLabs is taking away stays listed, after those that stay, and says so', () => {
  const roger = 'CwhRBWXzGAHq8TQ4Fs17';
  const own = mine(voice('Roger', { language: 'hi', gender: 'male' }, { voice_id: roger, used_by: 900 }), voice('Ravi', { language: 'hi', gender: 'male' }, { used_by: 5 }));
  assert.deepEqual(ids({ own }), ['Ravi', roger]);
  assert.equal(own[0].ending?.instead?.name, 'Darian');
  assert.equal(own[1].ending, null);
  // The one in use stays on top all the same.
  assert.deepEqual(ids({ own, speaker: { voiceId: roger } }), [roger, 'Ravi']);
});

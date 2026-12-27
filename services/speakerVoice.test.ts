import test from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSegment } from '../types';
import type { Voice } from './elevenLabsService';
import { pickDistinctVoices, speakerClipRanges, suggestSpeakerVoices, voiceGender } from './speakerVoice.ts';

const cue = (id: number, speaker: string, startTime: number, endTime: number) =>
  ({ id, speaker, startTime, endTime, duration: endTime - startTime }) as unknown as AudioSegment;

test("a speaker is heard in their longest lines no one talks over, in file order", () => {
  const segments = [
    cue(1, 'Host', 0, 5),
    cue(2, 'Anita', 4, 12), // Host talks over its start
    cue(3, 'Anita', 13, 17),
    cue(4, 'Anita', 18, 18.5), // too short to judge
    cue(5, 'Anita', 20, 26),
    cue(6, 'Host', 27, 30),
  ];
  assert.deepEqual(speakerClipRanges(segments, 'Anita'), [
    { start: 13, end: 17 },
    { start: 20, end: 26 },
  ]);
  // Only talked-over lines: those are used rather than nothing.
  assert.deepEqual(speakerClipRanges([cue(1, 'A', 0, 5), cue(2, 'B', 1, 4)], 'B'), [{ start: 1, end: 4 }]);
  assert.deepEqual(speakerClipRanges([cue(1, 'A', 0, 0.5)], 'A'), []);
});

test('a long speaker is heard for about twelve seconds, never more than twenty', () => {
  const segments = [cue(1, 'A', 0, 30), cue(2, 'A', 31, 40)];
  const ranges = speakerClipRanges(segments, 'A');
  const total = ranges.reduce((sum, r) => sum + r.end - r.start, 0);
  assert.equal(total, 20);
  assert.equal(ranges.length, 1);
});

const voice = (voice_id: string, gender: string | undefined, extra: Partial<Voice> = {}): Voice =>
  ({ voice_id, name: voice_id, category: 'premade', labels: gender ? { gender } : {}, ...extra }) as Voice;

test('voices are read as a man or a woman from their labels only', () => {
  assert.equal(voiceGender(voice('a', 'female')), 'woman');
  assert.equal(voiceGender(voice('b', 'Male')), 'man');
  assert.equal(voiceGender(voice('c', 'neutral')), null);
  assert.equal(voiceGender(voice('d', undefined)), null);
});

test("suggested voices match the gender, skip taken ones, and put the dub language's first", () => {
  const voices = [
    voice('w1', 'female', { labels: { gender: 'female', accent: 'american' } }),
    voice('m1', 'male'),
    voice('w2', 'female', { verified_languages: [{ language: 'hi' }] }),
    voice('w3', 'female', { labels: { gender: 'female', accent: 'indian' } }),
    voice('w4', 'female'),
    voice('wc', 'female', { provider: 'cartesia' }),
  ];
  const ids = (list: Voice[]) => list.map((v) => v.voice_id);
  assert.deepEqual(ids(suggestSpeakerVoices(voices, 'woman', { language: 'Hindi', engine: 'elevenlabs', taken: ['w4'] })), ['w2', 'w3', 'w1']);
  assert.deepEqual(ids(suggestSpeakerVoices(voices, 'man', { language: 'Hindi', engine: 'elevenlabs', taken: [] })), ['m1']);
  assert.deepEqual(ids(suggestSpeakerVoices(voices, 'woman', { language: 'Hindi', engine: 'cartesia', taken: [] })), ['wc']);
  assert.deepEqual(ids(suggestSpeakerVoices(voices, 'woman', { language: 'French', engine: 'elevenlabs', taken: [], count: 2 })), ['w1', 'w2']);
});

test('speakers with no voice get different ones: preferred first, then the dub language, none taken, no copies', () => {
  const voices = [
    voice('a', 'female'),
    voice('b', 'male', { verified_languages: [{ language: 'hi' }] }),
    voice('c', 'male'),
    voice('copy-of-c', 'male', { name: 'c' }),
    voice('d', 'female'),
    voice('k', 'female', { provider: 'cartesia' }),
  ];
  const ids = (list: Voice[]) => list.map((v) => v.voice_id);
  // The main voice (taken) is never handed out again; the Hindi voice leads.
  assert.deepEqual(ids(pickDistinctVoices(voices, 2, { language: 'Hindi', engine: 'elevenlabs', taken: ['a'] })), ['b', 'c']);
  // The user's own shortlist comes first; a copy of a voice already picked is skipped.
  assert.deepEqual(ids(pickDistinctVoices(voices, 3, { language: 'Hindi', engine: 'elevenlabs', taken: [], prefer: ['c'] })), ['c', 'b', 'a']);
  assert.deepEqual(ids(pickDistinctVoices(voices, 5, { language: 'Hindi', engine: 'cartesia', taken: [] })), ['k']);
  assert.deepEqual(pickDistinctVoices(voices, 0, { language: 'Hindi', engine: 'elevenlabs', taken: [] }), []);
});

test('Auto cast: Sadhguru always gets the Sadhguru voice, others a voice of their kind, all different', async () => {
  const { autoCastPlan, voiceKind } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, labels: Record<string, string> = {}) => ({ voice_id, name, category: 'cloned', labels }) as Voice;
  const voices = [
    v('sg-en', 'Sadhguru English'),
    v('sg-hi', 'Sadhguru Hindi'),
    v('m1', 'Arjun', { gender: 'male' }),
    v('m2', 'Ravi', { gender: 'male' }),
    v('w1', 'Meera', { gender: 'female' }),
    v('c1', 'Chotu', { gender: 'male', description: 'young boy, playful' }),
    v('g1', 'Pari', { gender: 'female', age: 'child' }),
    v('crowd', 'Temple crowd', { use_case: 'chorus' }),
  ];
  assert.equal(voiceKind(voices[5]), 'child');
  assert.equal(voiceKind(voices[6]), 'child');
  assert.equal(voiceKind(voices[7]), 'crowd');
  const heard = (kind: 'man' | 'woman' | 'child' | 'crowd' | null, voice: 'man' | 'woman' | null = null, sadhguru = 0) => ({ kind, voice, sure: 0.9, sadhguru });
  const plan = autoCastPlan(
    [
      { name: 'Speaker 1', heard: heard('man', 'man', 0.95), voiceId: 'm1' },
      { name: 'Speaker 2', heard: heard('man', 'man') },
      { name: 'Speaker 3', heard: heard('woman', 'woman') },
      { name: 'Speaker 4', heard: heard('child', 'woman') },
      { name: 'Speaker 5', heard: heard('crowd') },
      { name: 'Speaker 6', heard: heard(null) },
    ],
    voices,
    { language: 'Hindi', engine: 'elevenlabs' }
  );
  assert.deepEqual(plan.voices, { 'Speaker 1': 'sg-hi', 'Speaker 2': 'm1', 'Speaker 3': 'w1', 'Speaker 4': 'g1', 'Speaker 5': 'crowd' });
  assert.deepEqual(plan.sadhguru, ['Speaker 1']);
  assert.deepEqual(plan.missing, []);

  // A named Sadhguru is fixed over a voice Dhvani picked before; other picks stay.
  const named = autoCastPlan(
    [
      { name: 'Sadhguru', voiceId: 'm2', picked: true },
      { name: 'Host', heard: heard('man', 'man'), voiceId: 'm2', picked: true },
      { name: 'Guest', heard: heard('man', 'man') },
    ],
    voices,
    { language: 'English', engine: 'elevenlabs' }
  );
  assert.deepEqual(named.voices, { Sadhguru: 'sg-en', Guest: 'm1' });

  // What the user chose stays, on Sadhguru too, and in any language; only the others are picked.
  const mine = autoCastPlan(
    [
      { name: 'Sadhguru', heard: heard('man', 'man', 0.95), voiceId: 'm1', byHand: true },
      { name: 'Asker', heard: heard('woman', 'woman'), byHand: true },
      { name: 'Guest', heard: heard('man', 'man') },
    ],
    voices,
    { language: 'Hindi', engine: 'elevenlabs' }
  );
  assert.deepEqual(mine.voices, { Guest: 'm2' });
  // Set to a woman in the Cast, heard as a man: a woman's voice.
  assert.deepEqual(autoCastPlan([{ name: 'Asker', gender: 'woman', heard: heard('man', 'man') }], voices, { language: 'Hindi', engine: 'elevenlabs' }).voices, { Asker: 'w1' });

  // Nothing of a kind on the account: said, not guessed.
  const none = autoCastPlan([{ name: 'A', heard: heard('crowd') }], voices.slice(0, 5), { language: 'Hindi', engine: 'elevenlabs' });
  assert.deepEqual(none.missing, [{ name: 'A', kind: 'crowd' }]);
});

test('a voice made for another Indian language is known by its name or label', async () => {
  const { madeForOtherLanguage } = await import('./speakerVoice.ts');
  const v = (name: string, language?: string) => ({ name, labels: language ? { language } : {} }) as Voice;
  assert.equal(madeForOtherLanguage(v('Sadhguru Malayalam', 'ml'), 'Hindi'), true);
  assert.equal(madeForOtherLanguage(v('Sadhguru Tamil'), 'Hindi'), true);
  assert.equal(madeForOtherLanguage(v('Sadhguru Hindi - Clip Clone 1', 'hi'), 'Hindi'), false);
  assert.equal(madeForOtherLanguage(v('BANGLA Sadhguru New'), 'Bengali'), false);
  // An English clone, or one that says nothing, may be meant for any dub; so may any voice for a dub outside India.
  assert.equal(madeForOtherLanguage(v('New Sadhguru PVC', 'en'), 'Hindi'), false);
  assert.equal(madeForOtherLanguage(v('Sadhguru'), 'Hindi'), false);
  assert.equal(madeForOtherLanguage(v('Sadhguru Malayalam', 'ml'), 'French'), false);
});

test('Auto cast: a Sadhguru voice of another language is changed, and voices of earlier dubs come first', async () => {
  const { autoCastPlan } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, labels: Record<string, string> = {}) => ({ voice_id, name, category: 'cloned', labels }) as Voice;
  const voices = [
    v('sg-ml', 'Sadhguru Malayalam', { language: 'ml' }),
    v('sg-hi', 'Hindi Sadhguru', { language: 'hi' }),
    v('sg-clip', 'Sadhguru Hindi - Clip Clone 1', { language: 'hi' }),
    v('w1', 'Aarohi - Calm Hindi Narrator', { gender: 'female', language: 'hi' }),
    v('w2', 'Aisha', { gender: 'female', language: 'hi' }),
  ];
  const woman = { kind: 'woman' as const, voice: 'woman' as const, sure: 1, sadhguru: 0 };
  const sadhguru = { kind: 'man' as const, voice: 'man' as const, sure: 1, sadhguru: 0.95 };
  const speakers = [{ name: 'Speaker 2', heard: sadhguru, voiceId: 'sg-ml' }, { name: 'Speaker 1', heard: woman }];
  const options = { language: 'Hindi', engine: 'elevenlabs' as const };
  assert.deepEqual(autoCastPlan(speakers, voices, { ...options, used: ['w2', 'sg-clip'] }).voices, { 'Speaker 2': 'sg-clip', 'Speaker 1': 'w2' });
  assert.deepEqual(autoCastPlan(speakers, voices, options).voices, { 'Speaker 2': 'sg-hi', 'Speaker 1': 'w1' });
  // Heard by pitch alone, a man in a Sadhguru voice is still taken to be him; with no Sadhguru voice he is any man.
  const byPitch = { kind: 'man' as const, voice: 'man' as const, sure: 0.7, sadhguru: 0, byPitch: true as const };
  assert.deepEqual(autoCastPlan([{ name: 'Speaker 2', heard: byPitch, voiceId: 'sg-clip' }], voices, options).voices, {});
  assert.deepEqual(autoCastPlan([{ name: 'Speaker 2', heard: byPitch, voiceId: 'sg-ml' }], voices, options).voices, { 'Speaker 2': 'sg-hi' });
  // The Hindi clone the user chose stays, whichever Hindi one comes first.
  assert.deepEqual(autoCastPlan([{ name: 'Speaker 2', heard: sadhguru, voiceId: 'sg-clip' }], voices, options).voices, {});
});

test('before a dub: who still needs a voice', async () => {
  const { needVoices } = await import('./speakerVoice.ts');
  const seg = (id: number, speaker: string, startTime: number, endTime: number) => ({ id, speaker, startTime, endTime, duration: endTime - startTime }) as unknown as AudioSegment;
  const segments = [seg(1, 'Asker', 0, 5), seg(2, 'Sadhguru', 12, 400), seg(3, 'Host', 401, 410)];
  const main = { voice_id: 'sg-hi', name: 'Sadhguru Hindi', labels: { language: 'hi' } } as unknown as Voice;
  const wrong = { voice_id: 'sg-ml', name: 'Sadhguru Malayalam', labels: { language: 'ml' } } as unknown as Voice;
  const need = (job: object, mainVoice = main, language = 'Hindi') => needVoices({ segments, ...job } as never, { mainVoice, language });

  assert.deepEqual(need({}), { lead: null, waiting: ['Host', 'Asker'] });
  assert.deepEqual(need({}, wrong), { lead: null, waiting: ['Sadhguru', 'Host', 'Asker'] });
  // The main voice picked in this project stays, whatever language it was made for; one left from another project does not.
  assert.deepEqual(need({ mainVoicePicked: 'sg-ml' }, wrong).waiting, ['Host', 'Asker']);
  assert.deepEqual(need({ mainVoicePicked: 'sg-hi' }, wrong).waiting, ['Sadhguru', 'Host', 'Asker']);
  // The main voice was never meant for who speaks most: they wait too, until it is picked for them.
  assert.deepEqual(need({ mainVoiceWaits: true }).waiting, ['Sadhguru', 'Host', 'Asker']);
  assert.deepEqual(need({ mainVoiceWaits: true, mainVoicePicked: 'sg-hi' }).waiting, ['Host', 'Asker']);
  // One of their own, whoever it is on.
  assert.deepEqual(need({ mainVoiceWaits: true, cast: { Sadhguru: { voiceId: 'x' } } }).waiting, ['Host', 'Asker']);
  // Picked by hand: kept in any language. Picked by Dhvani: kept in its own language only.
  assert.deepEqual(need({ cast: { Host: { voiceId: 'm1' }, Asker: { voiceId: 'w1', auto: 'Hindi' } } }).waiting, []);
  assert.deepEqual(need({ cast: { Host: { voiceId: 'm1' }, Asker: { voiceId: 'w1', auto: 'Tamil' } } }).waiting, ['Asker']);
  // Handed back to the main voice by hand.
  assert.deepEqual(need({ speakerProfiles: { Host: { likeMain: true } } }).waiting, ['Asker']);
  // Dubbed before in the main voice: nobody's voice changes, only someone new gets one.
  assert.deepEqual(need({ syncBank: { lines: [{ speaker: 'Sadhguru' }, { speaker: 'Host' }] } }, wrong), { lead: null, waiting: ['Asker'] });
  assert.deepEqual(needVoices({ segments: segments.slice(1, 2) } as never, { mainVoice: main, language: 'Hindi' }), { lead: null, waiting: [] });
});

test('voices of earlier dubs: this language only, the latest project first', async () => {
  const { voicesUsedIn } = await import('./speakerVoice.ts');
  const jobs = [
    { id: 'old', language: 'Hindi', updatedAt: 1, cast: { A: { voiceId: 'w1' } } },
    { id: 'new', language: 'Hindi', updatedAt: 5, cast: { A: { voiceId: 'w2' } }, syncBaseReport: { units: [{ voiceId: 'sg' }, { voiceId: 'w1' }] } },
    { id: 'ta', language: 'Tamil', updatedAt: 9, cast: { A: { voiceId: 't' } } },
    { id: 'me', language: 'Hindi', updatedAt: 10, cast: { A: { voiceId: 'mine' } } },
  ];
  assert.deepEqual(voicesUsedIn(jobs as never, 'Hindi', 'me'), ['w2', 'sg', 'w1']);
  // Picked there as the main voice, dubbed or not.
  assert.deepEqual(voicesUsedIn([...jobs, { id: 'picked', language: 'Hindi', updatedAt: 7, mainVoicePicked: 'sg-mine' }] as never, 'Hindi', 'me'), ['sg-mine', 'w2', 'sg', 'w1']);
});

test("Sadhguru keeps the voice the user picked for him, in every new project of the language", async () => {
  const { autoCastPlan, needVoices, sadhguruVoiceFor } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, labels: Record<string, string> = {}) => ({ voice_id, name, category: 'cloned', labels }) as Voice;
  const voices = [
    v('sg-first', 'Hindi Sadhguru', { language: 'hi' }),
    v('sg-clip', 'Sadhguru Hindi - Clip Clone 1', { language: 'hi' }),
    v('sg-plus', 'Sadhguru Clip Clone 1 Plus', { language: 'hi' }),
    v('sg-ml', 'Sadhguru Malayalam', { language: 'ml' }),
    v('own', 'Isha narrator', { gender: 'male', language: 'hi' }),
    v('m1', 'Aaditya', { gender: 'male', language: 'hi' }),
    v('w1', 'Aisha', { gender: 'female', language: 'hi' }),
  ];
  const options = { language: 'Hindi', engine: 'elevenlabs' as const };
  const man = (sadhguru: number) => ({ kind: 'man' as const, voice: 'man' as const, sure: 0.95, sadhguru });
  const woman = { kind: 'woman' as const, voice: 'woman' as const, sure: 0.95, sadhguru: 0 };
  const cast = (speakers: object[], more: object = {}) => autoCastPlan(speakers as never, voices, { ...options, ...more });
  const kept = { remembered: { sadhguru: 'sg-plus' } };

  // Whatever the main voice was left as, and whichever of his comes first on the account.
  for (const voiceId of ['sg-ml', 'sg-clip', 'w1', 'gone']) assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0.95), voiceId, usual: true }], kept).voices, { 'Speaker 1': 'sg-plus' }, voiceId);
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0.95), voiceId: 'sg-plus', usual: true }], kept).voices, {});
  // Not named for him, yet kept for him: his, and no other man's.
  const narrator = cast([{ name: 'Speaker 1', heard: man(0.95), voiceId: 'sg-clip', usual: true }, { name: 'Speaker 2', heard: man(0) }], { remembered: { sadhguru: 'own' } });
  assert.deepEqual(narrator.voices, { 'Speaker 1': 'own', 'Speaker 2': 'm1' });
  // A voice picked by hand in this project still wins; one gone from the account, or on the other engine, does not.
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0.95), voiceId: 'sg-clip', byHand: true }], kept).voices, {});
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0.95), voiceId: 'sg-ml' }], { remembered: { sadhguru: 'deleted' } }).voices, { 'Speaker 1': 'sg-first' });

  // Nothing kept yet: the one last used in the language comes before one that only has its name.
  assert.equal(sadhguruVoiceFor(voices, { ...options, used: ['w1', 'sg-plus'] })?.voice_id, 'sg-plus');
  assert.equal(sadhguruVoiceFor(voices, { ...options, used: ['sg-ml', 'sg-clip'] })?.voice_id, 'sg-clip');

  // The model is not sure it is him: the user's Sadhguru voice stays on a man and on a voice it could not tell.
  for (const heard of [man(0.7), man(0.3), { kind: null, voice: null, sure: 0.2, sadhguru: 0 }, null]) assert.deepEqual(cast([{ name: 'Speaker 1', heard, voiceId: 'sg-clip', usual: true }]), { voices: {}, sadhguru: ['Speaker 1'], missing: [], waiting: [] });
  // Heard as another man, and Auto cast asked for: another man's.
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0), voiceId: 'sg-clip', usual: true }]).voices, { 'Speaker 1': 'own' });
  // Half sure, and the main voice is someone else's: the one kept for him.
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: man(0.6), voiceId: 'w1', usual: true }], kept).voices, { 'Speaker 1': 'sg-plus' });
  // A woman never keeps it, nor does a man when Sadhguru is someone else here.
  assert.deepEqual(cast([{ name: 'Speaker 1', heard: woman, voiceId: 'sg-clip', usual: true }], kept).voices, { 'Speaker 1': 'w1' });
  const both = cast([{ name: 'Speaker 1', heard: man(0.6), voiceId: 'sg-clip', usual: true }, { name: 'Speaker 2', heard: man(0.95) }], kept);
  assert.deepEqual([both.voices, both.sadhguru], [{ 'Speaker 1': 'own', 'Speaker 2': 'sg-plus' }, ['Speaker 2']]);

  // Before a dub: another of his voices, left from another project, gives way to the one kept; one picked here does not.
  const segments = [cue(1, 'Speaker 1', 0, 60)];
  const need = (job: object) => needVoices({ segments, ...job } as never, { mainVoice: voices[1], language: 'Hindi', his: voices[2] }).lead;
  assert.equal(need({}), 'Speaker 1');
  assert.equal(need({ mainVoicePicked: 'sg-clip' }), null);
});

test('a voice is a child\'s or a crowd\'s only when it is one, not when a word of its name is', async () => {
  const { autoCastPlan, voiceKind } = await import('./speakerVoice.ts');
  const kindOf = (name: string, labels: Record<string, string> = {}, description = '') => voiceKind({ name, labels, description });
  const young = (gender: string) => ({ gender, age: 'young' });
  for (const name of ['Little girl', 'Young Boy', 'Max - young British boy', 'Gudiya - Innocent Kid Narrator', 'Gungun - Kids Show Character', 'The Kid', 'Hallie - first grade girl']) assert.equal(kindOf(name, young('female')), 'child', name);
  assert.equal(kindOf('Mini - Lively Cute Little female', young('female'), 'Mini brings the authentic voice of a cute little girl to life'), 'child');
  assert.equal(kindOf('Mishi - Children Animation videos', young('female'), 'A beautifully natural, gender-neutral child’s voice'), 'child');
  assert.equal(kindOf('Amit Gupta – Lover Boy Romantic Voice', { gender: 'male', age: 'middle_aged' }), 'man');
  for (const name of ['Gargi - Girl Next Door', 'Leighton - Apathetic Valley Girl', "Clara - Children's Storyteller", 'Sparkles for Kids', 'Paola - young girl', 'Nakiyah - Teen and Vibrant']) assert.equal(kindOf(name, young('female')), 'woman', name);
  assert.equal(kindOf('How do you choose the name of your child'), null);
  assert.equal(kindOf('01 dead people'), null);
  assert.equal(kindOf('Crowd'), 'crowd');

  const v = (voice_id: string, name: string, labels: Record<string, string>) => ({ voice_id, name, category: 'cloned', labels }) as Voice;
  const voices = [v('lover', 'Amit – Lover Boy', { gender: 'male', age: 'middle_aged', language: 'hi' }), v('tr', 'The Kid', { gender: 'male', age: 'young', language: 'tr' }), v('hi', 'Munni – Animated Kid Character', { gender: 'female', age: 'young', language: 'hi' })];
  const boy = { kind: 'child' as const, voice: 'man' as const, sure: 1, sadhguru: 0 };
  // A Hindi child before a Turkish boy.
  assert.deepEqual(autoCastPlan([{ name: 'Boy', heard: boy }], voices, { language: 'Hindi', engine: 'elevenlabs' }).voices, { Boy: 'hi' });
  assert.deepEqual(autoCastPlan([{ name: 'Boy', heard: boy }], voices.slice(0, 1), { language: 'Hindi', engine: 'elevenlabs' }), { voices: {}, sadhguru: [], missing: [{ name: 'Boy', kind: 'child' }], waiting: [] });
  // An Indian child before one from Spain that is verified in Tamil.
  const spanish = { ...v('es', 'Leo - Young Kid', { gender: 'male', age: 'young', language: 'es' }), verified_languages: [{ language: 'ta' }] } as Voice;
  assert.deepEqual(autoCastPlan([{ name: 'Boy', heard: boy }], [spanish, voices[2]], { language: 'Tamil', engine: 'elevenlabs' }).voices, { Boy: 'hi' });
  // A woman gets a plain woman's voice before a "Girl", one of those before none.
  const women = [v('girl', 'Barsha - Engaging Odia Young Girl', { gender: 'female', age: 'young', language: 'hi' }), v('kiran', 'Kiran Akka Odia', { gender: 'female', language: 'or' })];
  const woman = [{ name: 'W', heard: { kind: 'woman' as const, voice: 'woman' as const, sure: 1, sadhguru: 0 } }];
  assert.deepEqual([women, women.slice(0, 1)].map((of) => autoCastPlan(woman, of, { language: 'Odia', engine: 'elevenlabs' }).voices.W), ['kiran', 'girl']);
});

test("with nothing picked or used, Sadhguru's voice is one of the dub language, else a general one, never another language's", async () => {
  const { sadhguruVoiceFor } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, language = '', category = 'cloned') => ({ voice_id, name, category, labels: language ? { language } : {} }) as Voice;
  // By name, as the account lists them.
  const voices = [
    v('title', '90 of Your Karma Can Be Handled With This  Sadhguru_1080p'),
    v('ne-ta', 'Nepali Sadhguru PVC Tamil', 'ne'),
    v('general', 'New Sadhguru PVC', 'en', 'professional'),
    v('es', 'Sadhguru Es'),
    v('ml', 'Sadhguru Malayalam', 'ml'),
    v('ne', 'Sadhguru Nepali', 'ne'),
    v('ta-old', 'Sadhguru Older Tamil Voice', 'ta'),
    v('ru', 'Sadhguru PVC - (Russian Interview)', '', 'professional'),
    v('ta-test', 'Sadhguru Tamil Test 1', 'ta'),
    v('te-en', 'Sadhguru telugu 360', 'en'),
    v('tel', 'sadhguru tel bhargav', 'te'),
    v('te', 'Sadhguru Telugu Clone 1', 'te'),
    v('kan', 'Sadhguru_Kan_S_1'),
    v('ta', 'Tamil Sadhguru', 'ta'),
  ];
  const first = (language: string, used: string[] = [], of = voices) => sadhguruVoiceFor(of, { language, engine: 'elevenlabs', used })?.voice_id;
  assert.deepEqual(['Tamil', 'Telugu', 'Malayalam', 'Nepali', 'Kannada', 'Punjabi', 'Odia'].map((l) => first(l)), ['ta', 'te', 'ml', 'ne', 'kan', 'general', 'general']);
  // Used before: a general one may be the user's choice, a Nepali one in a Tamil dub was the old mistake.
  assert.equal(first('Tamil', ['ne-ta', 'general']), 'general');
  assert.equal(first('Tamil', ['ne-ta']), 'ta');
  // There is no other: better his voice than none.
  assert.equal(first('Tamil', [], [voices[4]]), 'ml');
});

test('a new project gets only the voices the user keeps; the rest wait for a pick or for Auto cast', async () => {
  const { autoCastPlan } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, labels: Record<string, string> = {}) => ({ voice_id, name, category: 'cloned', labels }) as Voice;
  const voices = [
    v('sg-first', 'Hindi Sadhguru', { language: 'hi' }),
    v('sg-mine', 'Sadhguru Hindi - Clip Clone 1', { language: 'hi' }),
    v('sg-ml', 'Sadhguru Malayalam', { language: 'ml' }),
    v('m1', 'Aaditya', { gender: 'male', language: 'hi' }),
    v('w1', 'Aisha', { gender: 'female', language: 'hi' }),
    v('w2', 'Meera', { gender: 'female', language: 'hi' }),
  ];
  const heard = (kind: 'man' | 'woman' | null, sadhguru = 0) => ({ kind, voice: kind, sure: 0.95, sadhguru });
  const start = (speakers: object[], remembered: Record<string, string> = { sadhguru: 'sg-mine' }) => autoCastPlan(speakers as never, voices, { language: 'Hindi', engine: 'elevenlabs', remembered, onlyKept: true });
  const lead = (h: object | null, voiceId = 'w1') => ({ name: 'Speaker 1', heard: h, voiceId, usual: true });

  // One man, heard as Sadhguru, half so, as another (a dubbed track), or not at all: the voice kept for him.
  for (const h of [heard('man', 0.95), heard('man', 0.4), heard('man', 0), heard(null), null]) {
    for (const voiceId of ['w1', 'm1', 'sg-ml', 'sg-first']) assert.deepEqual(start([lead(h, voiceId)]), { voices: { 'Speaker 1': 'sg-mine' }, sadhguru: ['Speaker 1'], missing: [], waiting: [] });
  }
  assert.deepEqual(start([lead(heard('man', 0.95), 'sg-mine')]).voices, {});
  // Picked by hand here: never touched.
  assert.deepEqual(start([{ ...lead(heard('man', 0.95), 'sg-first'), byHand: true }]).voices, {});
  // Nobody else is given a voice: they wait.
  assert.deepEqual(start([lead(heard('man', 0.95), 'sg-mine'), { name: 'Speaker 2', heard: heard('woman') }, { name: 'Speaker 3', heard: heard(null) }]), { voices: {}, sadhguru: ['Speaker 1'], missing: [], waiting: ['Speaker 2', 'Speaker 3'] });
  // He is the second to speak: his voice on him, and the first waits.
  assert.deepEqual(start([lead(heard('man', 0), 'sg-mine'), { name: 'Speaker 2', heard: heard('man', 0.95) }]), { voices: { 'Speaker 2': 'sg-mine' }, sadhguru: ['Speaker 2'], missing: [], waiting: ['Speaker 1'] });
  // A woman speaks: her voice is not picked for the user either; one that suits her stays.
  assert.deepEqual([start([lead(heard('woman'), 'sg-mine')]), start([lead(heard('woman'), 'w1')])].map((p) => [p.voices, p.waiting]), [[{}, ['Speaker 1']], [{}, []]]);
  // Kept in Memory for someone by name.
  assert.deepEqual(start([lead(heard('man', 0.95), 'sg-mine'), { name: 'Priya', heard: heard('woman') }], { sadhguru: 'sg-mine', priya: 'w2' }).voices, { Priya: 'w2' });
  // Nothing kept for him yet: nothing is picked, and it is said; one of his in the right language stays.
  assert.deepEqual(start([lead(heard('man', 0.95), 'w1')], {}), { voices: {}, sadhguru: ['Speaker 1'], missing: [{ name: 'Speaker 1', kind: 'sadhguru' }], waiting: [] });
  assert.deepEqual(start([lead(heard('man', 0.95), 'sg-ml')], {}).missing.length, 1);
  assert.deepEqual(start([lead(heard('man', 0.95), 'sg-first')], {}).missing, []);
});

test('Auto cast takes a voice ElevenLabs is taking away only when there is no other, and never off a speaker who has it', async () => {
  const { autoCastPlan } = await import('./speakerVoice.ts');
  const v = (voice_id: string, name: string, gender: string, language = 'en') => ({ voice_id, name, category: 'premade', labels: { gender, language } }) as Voice;
  const roger = v('CwhRBWXzGAHq8TQ4Fs17', 'Roger', 'male', 'hi');
  const ravi = v('ravi', 'Ravi', 'male');
  const man = { name: 'Asker', heard: { kind: 'man' as const, voice: 'man' as const, sure: 0.9, sadhguru: 0 } };
  const wish = { language: 'Hindi', engine: 'elevenlabs' as const, used: [roger.voice_id] };
  assert.deepEqual(autoCastPlan([man], [roger, ravi], wish).voices, { Asker: 'ravi' });
  assert.deepEqual(autoCastPlan([man], [roger], wish).voices, { Asker: roger.voice_id });
  assert.deepEqual(autoCastPlan([{ ...man, voiceId: roger.voice_id, byHand: true }], [roger, ravi], wish).voices, {});
});

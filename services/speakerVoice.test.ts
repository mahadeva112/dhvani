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

  assert.deepEqual(need({}), { lead: null, speakers: ['Host', 'Asker'] });
  assert.deepEqual(need({}, wrong).lead, 'Sadhguru');
  // The main voice picked in this project stays, whatever language it was made for; one left from another project does not.
  assert.deepEqual(need({ mainVoicePicked: 'sg-ml' }, wrong).lead, null);
  assert.deepEqual(need({ mainVoicePicked: 'sg-hi' }, wrong).lead, 'Sadhguru');
  // Picked by hand: kept in any language. Picked by Dhvani: kept in its own language only.
  assert.deepEqual(need({ cast: { Host: { voiceId: 'm1' }, Asker: { voiceId: 'w1', auto: 'Hindi' } } }).speakers, []);
  assert.deepEqual(need({ cast: { Host: { voiceId: 'm1' }, Asker: { voiceId: 'w1', auto: 'Tamil' } } }).speakers, ['Asker']);
  // Handed back to the main voice by hand.
  assert.deepEqual(need({ speakerProfiles: { Host: { likeMain: true } } }).speakers, ['Asker']);
  // Dubbed before in the main voice: nobody's voice changes, only someone new gets one.
  assert.deepEqual(need({ syncBank: { lines: [{ speaker: 'Sadhguru' }, { speaker: 'Host' }] } }, wrong), { lead: null, speakers: ['Asker'] });
  assert.deepEqual(needVoices({ segments: segments.slice(1, 2) } as never, { mainVoice: main, language: 'Hindi' }), { lead: null, speakers: [] });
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

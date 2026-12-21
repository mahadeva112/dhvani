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

  // A named Sadhguru is fixed even over a voice picked by hand; other picks stay.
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

  // Nothing of a kind on the account: said, not guessed.
  const none = autoCastPlan([{ name: 'A', heard: heard('crowd') }], voices.slice(0, 5), { language: 'Hindi', engine: 'elevenlabs' });
  assert.deepEqual(none.missing, [{ name: 'A', kind: 'crowd' }]);
});

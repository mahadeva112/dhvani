import test from 'node:test';
import assert from 'node:assert/strict';
import { audioEffectsBody, formatWithEffects, soundsPastTheWords } from './audioEffects.js';

test('the app’s effects become the request’s, and nothing on is no field at all', () => {
  assert.deepEqual(audioEffectsBody({ distance: 'medium', filter: 'phone', space: 'small_room', noise: 'cafe' }), {
    distance: 0.6,
    filter_preset_id: 'phone',
    environment_id: 'small_room',
    background_noise_id: 'cafe',
  });
  for (const none of [undefined, null, {}, 'far', { distance: 'miles' }, { filter: '../x' }, { space: 3 }, { distance: 'toString' }]) assert.equal(audioEffectsBody(none), undefined);
});

test('a dub takes only the effects that leave a line whole', () => {
  assert.deepEqual(audioEffectsBody({ distance: 'far', space: 'hall', noise: 'city' }, { dub: true }), { distance: 1 });
  assert.equal(audioEffectsBody({ space: 'hall' }, { dub: true }), undefined);
});

test('a room is asked for in a format that holds stereo; the rest stays as picked', () => {
  const hall = audioEffectsBody({ space: 'hall' });
  assert.equal(formatWithEffects('pcm_44100', hall), 'wav_44100');
  assert.equal(formatWithEffects('mp3_44100_128', hall), 'mp3_44100_128');
  assert.equal(formatWithEffects('pcm_44100', audioEffectsBody({ noise: 'cafe' })), 'pcm_44100');
  assert.equal(formatWithEffects('pcm_44100', undefined), 'pcm_44100');
  assert.ok(soundsPastTheWords(hall));
  assert.ok(!soundsPastTheWords(audioEffectsBody({ distance: 'far', filter: 'phone' })));
  assert.ok(!soundsPastTheWords(undefined));
});

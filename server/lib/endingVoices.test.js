import test from 'node:test';
import assert from 'node:assert/strict';
import { ENDING_VOICE_IDS, endingVoice, isLastingVoice } from './endingVoices.js';
import { synthesizeSpeech } from '../providers/elevenlabs/speech.js';

const ROGER = 'CwhRBWXzGAHq8TQ4Fs17';
const CALLUM = 'N2lVS1w4EtoT3dr4eOWO';

test('the 19 voices are known by ID, and what is suggested is never one that stops too', () => {
  assert.equal(ENDING_VOICE_IDS.length, 19);
  const suggested = ENDING_VOICE_IDS.map((id) => endingVoice(id).instead?.id).filter(Boolean);
  assert.equal(new Set(suggested).size, 18);
  for (const id of [...ENDING_VOICE_IDS, ...suggested]) assert.match(id, /^[A-Za-z0-9]{20}$/);
  assert.ok(suggested.every(isLastingVoice));
  // Its suggested voice is not in ElevenLabs' library.
  assert.equal(endingVoice(CALLUM).instead, null);
  for (const other of ['', null, undefined, 'toString', 'cartesia:x', 'pNInz6obpgDQGcFmaJgB']) assert.equal(endingVoice(other), null);
});

test('it speaks through 31 December, and is gone from 1 January', () => {
  assert.equal(endingVoice(ROGER, new Date(2026, 11, 31, 23, 59).getTime()).note, 'Stops after 31 December');
  assert.equal(endingVoice(ROGER, new Date(2027, 0, 1).getTime()).note, 'No longer on ElevenLabs');
});

test('a read ElevenLabs refuses for a voice it took away says so; other refusals keep their words', async () => {
  const real = globalThis.fetch;
  const read = (voiceId, message, status = 404) => {
    globalThis.fetch = async () => new Response(JSON.stringify({ detail: { status: 'refused', message } }), { status, headers: { 'content-type': 'application/json' } });
    return synthesizeSpeech({ voiceId, text: 'Hello.', modelId: 'eleven_v4', voiceSettings: { stability: 0.5 } }, { apiKey: 'k' });
  };
  try {
    await assert.rejects(read(ROGER, 'A voice with this ID was not found.'), (err) => err.code === 'voice_ended' && err.status === 404 && /Roger is no longer.*Darian/.test(err.message));
    await assert.rejects(read(CALLUM, 'A voice with this ID was not found.'), /Callum is no longer on ElevenLabs. Pick another voice in Cast\.$/);
    await assert.rejects(read(ROGER, 'Text is too long.', 400), (err) => err.code === 'provider_error');
    await assert.rejects(read('someOtherVoice000000', 'A voice with this ID was not found.'), (err) => err.code === 'provider_error');
  } finally {
    globalThis.fetch = real;
  }
});

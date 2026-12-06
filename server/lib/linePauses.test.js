import test from 'node:test';
import assert from 'node:assert/strict';
import { dotsToPauses, normalizePauses, pauseSeconds, spokenPause, stripPauses } from './linePauses.js';
import { cleanTextForNaturalSpeech, readsPauseTags } from '../providers/elevenlabs/speech.js';
import { resolveJoinSettings } from './syncSettings.js';
import { cacheKey } from './syncDub.js';

test('v4 pause tags: on by default, read by Eleven v4 alone, and a clip of its own', () => {
  assert.equal(resolveJoinSettings({}).pauseTags, true);
  assert.equal(resolveJoinSettings({ pauseTags: false }).pauseTags, false);
  assert.equal(readsPauseTags('eleven_v4'), true);
  assert.equal(readsPauseTags('eleven_v4_turbo'), true);
  assert.equal(readsPauseTags('eleven_v4', false), false);
  assert.equal(readsPauseTags('eleven_v3'), false);
  assert.equal(readsPauseTags('eleven_multilingual_v2'), false);

  const voice = { voiceId: 'v', modelId: 'eleven_v4', outputFormat: 'pcm_24000', seed: 1, tuneStability: true };
  const marked = 'That is all [pause 0.4s] there is.';
  // Off reads as before the tags (an ellipsis), so it keeps the clip voiced then.
  assert.equal(cacheKey({ ...voice, pauseTags: false }, marked), cacheKey(voice, marked));
  assert.notEqual(cacheKey({ ...voice, pauseTags: true }, marked), cacheKey({ ...voice, pauseTags: false }, marked));
  // A line with no mark sounds the same either way.
  assert.equal(cacheKey({ ...voice, pauseTags: true }, 'That is all.'), cacheKey({ ...voice, pauseTags: false }, 'That is all.'));
});

test('the script keeps the words of a paused line, without its marks', () => {
  assert.equal(stripPauses('That is all [pause 0.4s] there is.'), 'That is all there is.');
  assert.equal(stripPauses("That's all. [pause 0.5s] That is all."), "That's all. That is all.");
  assert.equal(stripPauses('Wait [pause 0.3s], listen.'), 'Wait, listen.');
});

test('pauses are summed, tidied, and never left at the start or end', () => {
  assert.equal(pauseSeconds('a [pause 0.4s] b [pause 1.25s] c'), 1.7);
  assert.equal(pauseSeconds('a [pause 9s] b'), 2);
  assert.equal(normalizePauses('[pause 0.2s] a  [PAUSE 0.35 s]b [pause 1s]'), 'a [pause 0.4s] b');
});

test('an ellipsis typed between words becomes a pause mark; at the edges it stays', () => {
  assert.equal(dotsToPauses('हम यहाँ हैं... ध्यान के लिए।'), 'हम यहाँ हैं [pause 0.4s] ध्यान के लिए।');
  assert.equal(dotsToPauses('Wait…listen'), 'Wait [pause 0.4s] listen');
  assert.equal(dotsToPauses('...so it ends...'), '...so it ends...');
  assert.equal(stripPauses(dotsToPauses('That is all ... there is.')), 'That is all there is.');
});

test('each engine hears a pause the way it performs one', () => {
  assert.equal(spokenPause(0.4, 'break'), ' <break time="0.4s" /> ');
  assert.equal(spokenPause(0.4, 'cartesia'), ' <break time="400ms"/> ');
  assert.equal(spokenPause(0.4, 'ellipsis'), '… ');
  assert.equal(spokenPause(0.3, 'tags'), ' [short pause] ');
  assert.equal(spokenPause(0.4, 'tags'), ' [short pause] ');
  assert.equal(spokenPause(0.5, 'tags'), ' [pause] ');
  assert.equal(spokenPause(0.9, 'tags'), ' [pause] ');
  assert.equal(spokenPause(1, 'tags'), ' [long pause] ');
  assert.equal(spokenPause(5, 'tags'), ' [long pause] ');
  const line = 'That is all [pause 0.4s] there is.';
  assert.equal(cleanTextForNaturalSpeech(line, { pauses: 'break' }), 'That is all <break time="0.4s" /> there is.');
  assert.equal(cleanTextForNaturalSpeech(line, { pauses: 'ellipsis' }), 'That is all … there is.');
  assert.equal(cleanTextForNaturalSpeech(line, { pauses: 'tags' }), 'That is all [short pause] there is.');
  assert.equal(cleanTextForNaturalSpeech('मैं थका हूँ [pause 1.2s] बस।', { pauses: 'tags' }), 'मैं थका हूँ [long pause] बस।');
  // Unasked, a mark is never read aloud, and a break written in the script is still stripped.
  assert.equal(cleanTextForNaturalSpeech(line), 'That is all there is.');
  assert.equal(cleanTextForNaturalSpeech('a <break time="3s"/> b', { pauses: 'break' }), 'a b');
});

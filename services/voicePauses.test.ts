import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pausedVoiceTexts, voicedWithoutPauses, withMeasuredPauses } from './voicePauses.ts';
import { buildSyncUnits } from '../server/lib/syncUnits.js';
import { cleanTextForNaturalSpeech } from '../server/providers/elevenlabs/speech.js';
import type { AudioSegment } from '../types';
import type { SyncReport } from './syncService.ts';

const line = 'लेकिन ये विभूतियाँ, यहाँ आकर';
const paused = 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर';
const seg = (extra: Partial<AudioSegment> = {}): AudioSegment =>
  ({ id: 'c1', startTime: 0, endTime: 3, duration: 3, speaker: 'A', textTarget: line, pausedTarget: paused, ...extra }) as AudioSegment;

test('a measured pause goes after the same word of the tagged line, before the tags of what follows', () => {
  assert.equal(withMeasuredPauses(`[explaining, calm] ${line}`, paused), `[explaining, calm] ${paused}`);
  assert.equal(withMeasuredPauses('[calm] लेकिन ये विभूतियाँ, [slow] यहाँ आकर', paused), '[calm] लेकिन ये विभूतियाँ, [pause 0.5s] [slow] यहाँ आकर');
  // A dash standing alone stays with the words before it.
  assert.equal(withMeasuredPauses('एक दो — [calm] तीन', 'एक दो — [pause 0.4s] तीन'), 'एक दो — [pause 0.4s] [calm] तीन');
  // Several, in order.
  assert.equal(withMeasuredPauses('[calm] एक दो तीन', 'एक [pause 0.3s] दो [pause 1.2s] तीन'), '[calm] एक [pause 0.3s] दो [pause 1.2s] तीन');
});

test('where the voice stops already nothing is added, and other words take no marks', () => {
  for (const tagged of ['लेकिन ये विभूतियाँ, [sentence-build pause] यहाँ आकर', 'लेकिन ये विभूतियाँ, [calm] [sharp pause] यहाँ आकर', 'लेकिन ये विभूतियाँ,... यहाँ आकर', 'लेकिन ये विभूतियाँ… यहाँ आकर', paused])
    assert.equal(withMeasuredPauses(tagged, paused), tagged);
  assert.equal(withMeasuredPauses('[calm] लेकिन ये लोग, यहाँ आकर', paused), '[calm] लेकिन ये लोग, यहाँ आकर');
  assert.equal(withMeasuredPauses(`[calm] ${line}`, line), `[calm] ${line}`);
});

test('the pause between two cues of a line is voiced as for untagged cues, and the voice gets it as its engine performs it', () => {
  const cues = [seg(), seg({ id: 'c2', startTime: 3.6, endTime: 5, textTarget: 'और बोलते हैं', pausedTarget: 'और बोलते हैं' })];
  const texts = { c1: `[calm] ${line}`, c2: 'और बोलते हैं' };
  const out = pausedVoiceTexts(cues, texts);
  assert.equal(out.c1, `[calm] ${paused} [pause 0.6s]`);
  assert.equal(out.c2, 'और बोलते हैं');
  const units = buildSyncUnits(cues.map((cue) => ({ ...cue, voiceText: out[String(cue.id)] })));
  const spoken = units.map((unit: { voiceText: string }) => unit.voiceText).join(' | ');
  assert.ok(spoken.startsWith(`[calm] ${paused}`));
  assert.ok(!/\[pause [\d.]+s\]$/.test(units[0].voiceText), 'none after the line');
  // Eleven v3 and v4: the tag stays, the pause is an ellipsis; other models an SSML break.
  assert.equal(cleanTextForNaturalSpeech(`[calm] ${paused}`, { keepPerformanceTags: true, pauses: 'ellipsis' }), '[calm] लेकिन ये विभूतियाँ, … यहाँ आकर');
  // Its own pause after each line (Match pace and pauses), another speaker next, or a finished sentence: none between.
  assert.equal(pausedVoiceTexts(cues, texts, { between: false }).c1, `[calm] ${paused}`);
  assert.equal(pausedVoiceTexts([cues[0], { ...cues[1], speaker: 'B' }], texts).c1, `[calm] ${paused}`);
  const full = [seg({ textTarget: `${line}।`, pausedTarget: `${paused}।` }), cues[1]];
  assert.equal(pausedVoiceTexts(full, { ...texts, c1: `${line}।` }).c1, `${paused}।`);
});

test('marks from an older wording are not used, and kept cues are voiced as they were', () => {
  assert.equal(pausedVoiceTexts([seg({ textTarget: 'नई लाइन यहाँ' })], { c1: '[calm] नई लाइन यहाँ' }).c1, '[calm] नई लाइन यहाँ');
  assert.equal(pausedVoiceTexts([seg()], { c1: `[calm] ${line}` }, { keep: new Set(['c1']) }).c1, `[calm] ${line}`);
});

test('a line voiced before tagged lines had pauses keeps its read until its words or voice change', () => {
  const unit = { key: 'c1', cueIds: ['c1'], text: line, speaker: 'A', voiceId: 'v1', silent: false };
  const report = (extra: object = {}, more: object = {}) => ({ units: [{ ...unit, ...extra }], readAs: { v1: 'as1' }, ...more }) as unknown as SyncReport;
  const now = () => ({ voiceId: 'v1', readAs: 'as1' });
  assert.deepEqual([...voicedWithoutPauses([seg()], report(), now)], ['c1']);
  // Voiced with them since, untagged with its pauses, never voiced, no Sync yet.
  assert.equal(voicedWithoutPauses([seg()], report({}, { measuredPauses: ['c1'] }), now).size, 0);
  assert.equal(voicedWithoutPauses([seg()], report({ pausedText: paused }), now).size, 0);
  assert.equal(voicedWithoutPauses([seg()], report({ silent: true }), now).size, 0);
  assert.equal(voicedWithoutPauses([seg()], null, now).size, 0);
  // New words, another voice, or the voice read another way: it is voiced again anyway.
  assert.equal(voicedWithoutPauses([seg({ textTarget: 'नई लाइन' })], report(), now).size, 0);
  assert.equal(voicedWithoutPauses([seg()], report(), () => ({ voiceId: 'v2', readAs: 'as1' })).size, 0);
  assert.equal(voicedWithoutPauses([seg()], report(), () => ({ voiceId: 'v1', readAs: 'as2' })).size, 0);
});

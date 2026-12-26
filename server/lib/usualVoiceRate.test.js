import test from 'node:test';
import assert from 'node:assert/strict';
import { usualVoiceRate } from './usualVoiceRate.js';
import { SAMPLE_PASSAGES } from './samplePassages.js';
import { cleanVoiceRate } from '../providers/gemini/translation.js';

test('every dub language has a usual pace the translation takes', () => {
  for (const language of [...Object.keys(SAMPLE_PASSAGES), 'French']) {
    assert.equal(cleanVoiceRate(usualVoiceRate(language)), usualVoiceRate(language), language);
  }
});

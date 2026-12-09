import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { measureSpeech, readAloud, floatToWav } from './measure.mjs';
import { testsOf, TESTS, BASE_OF } from './tests.mjs';

const RATE = 1000;
const tone = (seconds) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin(i / 3));
const quiet = (seconds) => new Float32Array(seconds * RATE);
const join = (...parts) => Float32Array.from(parts.flatMap((p) => [...p]));

test('speech length leaves out the silence around it; longest gap is inside it', () => {
  const m = measureSpeech(join(quiet(0.5), tone(1), quiet(0.4), tone(1), quiet(1)), RATE);
  assert.equal(m.start, 0.5);
  assert.equal(m.seconds, 2.4);
  assert.equal(m.longestGap, 0.4);
  assert.equal(m.total, 3.9);
});

test('all silence measures as no speech', () => {
  assert.equal(measureSpeech(quiet(1), RATE).seconds, 0);
});

test('a tag read aloud shows as extra words or a new Latin word', () => {
  assert.equal(readAloud('मन शांत होता है', 'मन शांत होता है').flagged, false);
  assert.equal(readAloud('मन शांत होता है ना', 'मन शांत होता है').flagged, false, 'one extra word is noise');
  assert.equal(readAloud('calm मन शांत होता है', 'मन शांत होता है').flagged, true);
  assert.equal(readAloud('कैल्म डाउन मन शांत होता है', 'मन शांत होता है').flagged, true);
  assert.equal(readAloud('कैसे? बात यह नहीं है कि आप कैसे करते हैं', 'बात यह नहीं है कि आप कैसे करते हैं').flagged, true, 'stressed word said first');
  assert.equal(readAloud('बात यह नहीं है कि आप कैसे करते हैं ना', 'बात यह नहीं है कि आप कैसे करते हैं').leadingWord, false);
  assert.equal(readAloud('(laughs) मन शांत होता है', 'मन शांत होता है').flagged, false, "Scribe's event marks are not words");
  assert.equal(readAloud('The mind settles calmly', 'The mind settles', { latinScript: true }).flagged, false, 'English words are not new Latin words');
  assert.equal(readAloud('Calm. The mind settles', 'The mind settles', { latinScript: true }).flagged, true, 'a tag said before the line');
});

test('WAV header carries the sample count', () => {
  const wav = floatToWav(tone(1), RATE);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(40), RATE * 2);
});

test('every set brings the plain reads its tests are measured against', () => {
  for (const set of ['p1', 'p2', 'all']) {
    const ids = new Set(testsOf(set).map((t) => t.id));
    for (const t of testsOf(set)) assert.ok(ids.has(BASE_OF[t.carrier]), `${set}: ${t.id}`);
  }
  assert.ok(!testsOf('p2').some((t) => t.id === 'plain-pause'));
  assert.equal(new Set(TESTS.map((t) => t.id)).size, TESTS.length);
});

test('every language line builds every test, and the stressed word is quoted', () => {
  const { languages } = JSON.parse(fs.readFileSync(new URL('./lines.json', import.meta.url), 'utf8'));
  assert.equal(languages.length, 13);
  for (const lang of languages) {
    assert.ok(lang.stress.includes(lang.stressWord), lang.name);
    for (const t of TESTS) assert.ok(t.build(lang).length > 10, `${lang.name} ${t.id}`);
    assert.ok(TESTS.find((t) => t.id === 's:quotes').build(lang).includes(`"${lang.stressWord}"`), lang.name);
  }
});

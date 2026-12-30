import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCommas, commasByCue, lineCommas, planCueCommas, planVoiceCommas, stillAsRead, withVoiceCommas } from './voiceCommas.js';
import { canStopAt } from './phraseBreaks.js';
import { clearClipCache, runSync } from './syncDub.js';

const letters = (text) => text.replace(/[^\p{L}\p{N}]/gu, '').length;
/** A cue whose original words are timed `[start, end]`, all named w. */
const cue = (text, words, extra = {}) => ({ id: 1, startTime: words[0][0], endTime: words.at(-1)[1], textTarget: text, words: words.map(([start, end]) => ({ text: 'w', start, end })), ...extra });
/** Line 123 of a real dub: the original pauses twice, the voice reads it in 3.6 s of 5.23. */
const LINE = 'और मार्गली शरीर में वो स्थिरता लाने का शानदार समय है।';
const margazhi = (extra) => cue(LINE, [[0, 1.03], [1.57, 2.63], [3.05, 5.23]], { pausedTarget: 'और मार्गली [pause 0.5s] शरीर में वो स्थिरता लाने का [pause 0.4s] शानदार समय है।', ...extra });
const plan = (c, over = {}) => planVoiceCommas({ cues: [c], text: c.textTarget, read: 3.6, spoken: c.endTime - c.startTime, language: 'Hindi', ...over });

test('a line that would end early gets a comma where the original pauses, not where it would part a word from its noun', () => {
  const at = plan(margazhi());
  assert.ok(at.includes(letters('और मार्गली')));
  assert.ok(!at.includes(letters('और मार्गली शरीर में वो स्थिरता लाने का')), '"का" waits for "शानदार समय"');
  assert.equal(withVoiceCommas(LINE, [letters('और मार्गली')]), 'और मार्गली, शरीर में वो स्थिरता लाने का शानदार समय है।');
});

test('a line that fills its time, or whose read is not known, gets none', () => {
  assert.deepEqual(plan(margazhi(), { read: 4.6 }), []);
  assert.deepEqual(plan(margazhi(), { read: null }), []);
  assert.deepEqual(plan(margazhi(), { read: 0.9, spoken: 1.2 }), [], 'too little left to fill');
});

test('a pause turned off on the dub lane gets no comma', () => {
  assert.ok(!plan(margazhi(), { skip: [letters('और मार्गली')] }).includes(letters('और मार्गली')));
});

test('with no pause to use, commas go at phrase ends, never before "and", "not" or the closing verb', () => {
  const text = 'फसल सिर्फ खेतों में उगी उपज तक सीमित नहीं है।';
  const c = cue(text, [[0, 5.3]]);
  const at = plan(c, { read: 3.1 });
  assert.equal(withVoiceCommas(text, at), 'फसल सिर्फ खेतों में, उगी उपज तक, सीमित नहीं है।');
  assert.equal(canStopAt('संत जो चौथी', 'और पांचवीं सदी में हुए', 'Hindi'), false);
  assert.equal(canStopAt('ये घटना', 'नहीं थी', 'Hindi'), false);
  assert.equal(canStopAt('रोज कम से', 'कम बीस मिनट', 'Hindi'), false);
  assert.equal(canStopAt('आसमान में होने वाली', 'ये चीजें', 'Hindi'), false);
  assert.equal(canStopAt('मानसिक संतुलन के लिए', 'जल तत्व की स्थिरता', 'Hindi'), true);
  // A language with no phrase lists gets commas at the original's pauses only.
  assert.deepEqual(planVoiceCommas({ cues: [c], text, read: 3.1, spoken: 5.3, language: 'English' }), []);
});

test('never more commas than the line has time for, nor more than two at phrase ends', () => {
  const text = 'इस घर में लोग सुबह से बाहर बैठे रहते हैं और शाम को अपने घर में साथ खाना खाने के लिए लौटते हैं फिर रात को सोते हैं।';
  const c = cue(text, [[0, 30]]);
  assert.ok(plan(c, { read: 8 }).length <= 2);
  const tight = cue(text, [[0, 8.45]]);
  assert.ok(plan(tight, { read: 7.1, spoken: 8.45 }).length <= 4);
  for (const spoken of [4.3, 4.5, 5, 7]) {
    const at = plan(margazhi(), { spoken });
    assert.ok(3.6 + at.length * 0.32 <= spoken + 1e-9, `${spoken}`);
  }
});

test('the words stay, and tags, pause marks and marks of the script are left as they are', () => {
  const tagged = '[calm, slow] और मार्गली [pause 0.5s] शरीर में, वो';
  const out = withVoiceCommas(tagged, [letters('और मार्गली'), letters('और मार्गली शरीर में')]);
  assert.equal(out, '[calm, slow] और मार्गली, [pause 0.5s] शरीर में, वो');
  assert.equal(withVoiceCommas(LINE, []), LINE);
  assert.equal(withVoiceCommas(LINE, [3]), LINE, 'inside a word is no place');
  assert.equal(withVoiceCommas(LINE, [5]).replace(/,/g, ''), LINE);
});

test("commas go between a line and its cues and back, and one after the line's last word is left out", () => {
  const cues = [{ id: 1, textTarget: 'एक दो' }, { id: 2, textTarget: 'तीन चार' }];
  const a = letters('एक दो');
  const at = [letters('एक'), a, a + letters('तीन')];
  const by = commasByCue(cues, at);
  assert.deepEqual(by, [[1, [letters('एक'), a]], [2, [letters('तीन')]]]);
  assert.deepEqual(lineCommas(cues.map((c) => ({ ...c, voiceCommas: new Map(by).get(c.id) }))), at);
  assert.deepEqual(lineCommas([{ ...cues[0], voiceCommas: [a] }]), []);
  assert.deepEqual(cleanCommas([5, 3, 3, -1, 99, 1.5, 'x'], 'abcdef'), [3, 5]);
});

test('planned for a whole script: by cue, and lines that keep what they had keep it', () => {
  const segments = [margazhi({ id: 'a' }), cue('ठीक है।', [[10, 11]], { id: 'b' })];
  const readOf = () => 3.6;
  assert.deepEqual([...planCueCommas({ segments, language: 'Hindi', readOf }).keys()], ['a']);
  assert.equal(planCueCommas({ segments, language: 'Hindi', readOf, keep: () => [] }).size, 0);
  assert.equal(planCueCommas({ segments, language: 'Hindi', readOf: () => null }).size, 0);
});

test('a cue of one continuous read is cut from it again only with the same words and the same commas', () => {
  const read = [{ id: 1, text: 'ek do' }, { id: 2, text: 'tin char', commas: [3] }, { id: 3, text: 'panch' }];
  const same = stillAsRead(read, [{ id: 1, textTarget: 'ek do' }, { id: 2, textTarget: 'tin char', voiceCommas: [3] }, { id: 3, textTarget: 'chhay' }]);
  assert.deepEqual([same(1), same(2), same(3), same(4)], [true, true, false, false]);
  const now = stillAsRead(read, [{ id: 1, textTarget: 'ek do', voiceCommas: [2] }, { id: 2, textTarget: 'tin char' }]);
  assert.deepEqual([now(1), now(2)], [false, false]);
});

// ---- In a sync, with a voice that stops 0.3 s at a comma and nowhere else ----

const RATE = 8000;
const wordSeconds = (word) => word.replace(/[^a-z]/g, '').length * 0.08;
const read = (text) => {
  const words = text.replace(/[.\u0964]$/u, '').split(/\s+/).filter(Boolean);
  const samples = new Float32Array(Math.round((0.3 + words.reduce((sum, w) => sum + wordSeconds(w) + (w.endsWith(',') ? 0.3 : 0.05), 0)) * RATE));
  let at = 0.15;
  for (const w of words) {
    for (let i = Math.round(at * RATE); i < Math.round((at + wordSeconds(w)) * RATE); i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    at += wordSeconds(w) + (w.endsWith(',') ? 0.3 : 0.05);
  }
  return samples;
};
const align = async ({ samples, text }) => {
  const runs = [];
  for (let i = 0; i + 80 <= samples.length; i += 80) {
    if (!samples.subarray(i, i + 80).some((v) => Math.abs(v) > 0.01)) continue;
    const last = runs.at(-1);
    if (last && i - last[1] <= 240) last[1] = i + 80;
    else runs.push([i, i + 80]);
  }
  return { words: text.split(/\s+/).map((word, n) => ({ text: word, start: runs[n][0] / RATE, end: runs[n][1] / RATE })) };
};
const sync = async (segments) => {
  clearClipCache();
  const said = [];
  const result = await runSync(
    { segments, sourceDuration: 9, sampleRate: RATE, voice: { voiceId: 'v', modelId: 'm', outputFormat: 'pcm_8000' } },
    {
      voiceLines: async (lines, { onLine }) => lines.map((line, n) => (said.push(line.text), onLine(n + 1), read(line.text))),
      decode: async (samples) => samples,
      encode: async (samples) => ({ buffer: Buffer.from(new Uint8Array(samples.buffer.slice(0))), contentType: 'audio/test' }),
      align,
    }
  );
  return { ...result, said };
};
/** The speaker stops 0.5 s after two words; the dub has a place for it (`pausedTarget`) and no mark there. */
const short = (extra) => ({
  id: 1, startTime: 1, endTime: 5, textTarget: 'aaaaa bbbbb ccccc ddddd', textSource: 'A B C D',
  words: [[1, 1.8], [1.85, 2.4], [2.9, 4], [4.05, 5]].map(([start, end], n) => ({ text: 'ABCD'[n], start, end })), ...extra,
});

test('the voice gets the comma and the script does not; the line is cut there and its rest starts with the speaker', async () => {
  const plain = await sync([short({ pausedTarget: 'aaaaa bbbbb [pause 0.5s] ccccc ddddd' })]);
  assert.equal(plain.bank.lines[0].chunks.length, 1, 'read straight on, it stays whole');
  const end = (r) => r.report.units[0].placedEnd;

  const { said, report, bank } = await sync([short({ pausedTarget: 'aaaaa bbbbb [pause 0.5s] ccccc ddddd', voiceCommas: [10] })]);
  assert.match(said[0], /bbbbb, /);
  assert.equal(report.units[0].text, 'aaaaa bbbbb ccccc ddddd');
  assert.deepEqual(report.units[0].voiceCommas, [10]);
  assert.ok(!/,/.test(report.units[0].pausedText || ''));
  assert.equal(bank.lines[0].chunks.length, 2);
  assert.ok(Math.abs(bank.lines[0].chunks[1].startSample / RATE - 2.9) < 0.1, 'the second part starts where the speaker starts again');
  assert.ok(end({ report }) > end(plain) + 0.4);
});

test('the pause a comma makes where the original runs on is kept while the line has time for it', async () => {
  const { report } = await sync([short({ words: [[1, 2.9], [2.92, 3.4], [3.42, 4], [4.02, 5]].map(([start, end], n) => ({ text: 'ABCD'[n], start, end })), voiceCommas: [10] })]);
  assert.equal(report.units[0].sourcePauseTrimmed || 0, 0);
});

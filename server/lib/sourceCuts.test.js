import test from 'node:test';
import assert from 'node:assert/strict';
import { sourcePauseCuts, soundFirstCut, levelDb, nearestResume, pausesOfMarks, pausesKeptAt } from './sourceCuts.js';
import { wordKinds } from './chunkSync.js';
import { stripPauses } from './linePauses.js';
import { runSync, clearClipCache } from './syncDub.js';
import { prepareSyncPauseCuts } from '../../services/pauseMarks.ts';

const RATE = 8000;
const letters = (text) => text.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').length;
const cue = (id, startTime, endTime, text, words, extra = {}) => ({ id, startTime, endTime, textTarget: text, textSource: `src ${id}`, words, ...extra });

test("a line's cuts at pauses: between its cues, and inside a cue where its translation marked the speaker's pause", () => {
  const one = cue(1, 1, 3, 'नमस्ते दोस्तों, आज हम', [
    { text: 'Hello', start: 1, end: 1.4 },
    { text: 'friends,', start: 1.45, end: 1.9 },
    { text: 'today', start: 2.5, end: 2.8 },
    { text: 'we', start: 2.85, end: 3 },
  ], { pausedTarget: 'नमस्ते दोस्तों, [pause 0.6s] आज हम' });
  const two = cue(2, 3.35, 4.2, 'कुछ नया लाए हैं।', [{ text: 'bring', start: 3.35, end: 3.7 }, { text: 'something', start: 3.75, end: 4.2 }]);
  const text = 'नमस्ते दोस्तों, आज हम कुछ नया लाए हैं।';
  const cuts = sourcePauseCuts([two, one], text);
  assert.deepEqual(cuts, [
    { letters: letters('नमस्ते दोस्तों'), seconds: 0.6, resume: 2.5 },
    { letters: letters('नमस्ते दोस्तों आज हम'), seconds: 3.35 - 3, resume: 3.35 },
  ]);
  // Pauses shorter than asked for, and cuts the user turned off, are left out.
  assert.deepEqual(sourcePauseCuts([one, two], text, { minPause: 0.5 }).map((c) => c.letters), [letters('नमस्ते दोस्तों')]);
  assert.deepEqual(sourcePauseCuts([one, two], text, { skip: [letters('नमस्ते दोस्तों')] }).map((c) => c.letters), [letters('नमस्ते दोस्तों आज हम')]);
  // Edited, the cue's marks no longer say where its pauses are; the pause between the cues still stands.
  const edited = { ...one, textTarget: 'नमस्ते साथियों, आज हम' };
  assert.deepEqual(sourcePauseCuts([edited, two], 'नमस्ते साथियों, आज हम कुछ नया लाए हैं।').map((c) => c.letters), [letters('नमस्ते साथियों आज हम')]);
  // A line that isn't its cues' words has none.
  assert.deepEqual(sourcePauseCuts([one, two], 'कुछ और'), []);
  // Marks fewer than the cue's pauses: where the speaker starts again isn't known for certain.
  const fewer = { ...one, words: [...one.words.slice(0, 3), { text: 'we', start: 3.4, end: 3.6 }], endTime: 3.6 };
  assert.equal(sourcePauseCuts([fewer], 'नमस्ते दोस्तों, आज हम')[0].resume, null);
});

const tone = (samples, from, to, level = 0.3) => {
  for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) samples[i] = level * Math.sin((2 * Math.PI * 220 * i) / RATE);
};

test("marks for some of a cue's pauses are matched to theirs by length, where only one way fits", () => {
  const pauses = [{ seconds: 0.5, resume: 1 }, { seconds: 0.8, resume: 2 }, { seconds: 0.42, resume: 3 }];
  assert.deepEqual(pausesOfMarks([0.5, 0.8, 0.4], pauses), [0, 1, 2]);
  assert.deepEqual(pausesOfMarks([0.8, 0.4], pauses), [1, 2]);
  assert.deepEqual(pausesOfMarks([0.5], pauses), [0]);
  // Two pauses as long: which one a single mark is for isn't certain.
  const even = [{ seconds: 0.5, resume: 1 }, { seconds: 0.5, resume: 2 }, { seconds: 0.9, resume: 3 }];
  assert.deepEqual(pausesOfMarks([0.5, 0.9], even), [null, 2]);
  assert.deepEqual(pausesOfMarks([0.5, 0.5], even), [0, 1]);
  // A length no pause has, or more marks than pauses: none.
  assert.deepEqual(pausesOfMarks([0.7], pauses), [null]);
  assert.deepEqual(pausesOfMarks([0.5, 0.5, 0.5, 0.5], pauses), [null, null, null, null]);
});

test('a line marked at some of its pauses is cut at those, each part starting where the speaker does', () => {
  const words = [
    { text: 'I', start: 0, end: 0.1 }, { text: 'am', start: 0.15, end: 0.3 }, { text: 'speaking,', start: 0.35, end: 0.8 },
    { text: 'here', start: 1.3, end: 1.5 }, { text: 'and', start: 2.3, end: 2.4 }, { text: 'now', start: 2.45, end: 2.7 },
  ];
  const text = 'मैं यहाँ और अभी बोल रहा हूँ';
  const one = cue(1, 0, 2.7, text, words, { pausedTarget: 'मैं यहाँ [pause 0.8s] और अभी बोल रहा हूँ' });
  assert.deepEqual(sourcePauseCuts([one], text), [{ letters: letters('मैं यहाँ'), seconds: 0.8, resume: 2.3 }]);
});

test('sound first: at the voice own pause, else only after a comma where the sound dips, never where it runs on', () => {
  const samples = new Float32Array(RATE * 2);
  tone(samples, 0.1, 0.6);
  tone(samples, 0.6, 0.62, 0.02); // the sound dips to a murmur between the first two words
  tone(samples, 0.62, 1.1);
  tone(samples, 1.1, 1.6); // the last two run straight on
  const words = [
    { text: 'aaaa,', start: 0.1, end: 0.6 },
    { text: 'bbbb', start: 0.62, end: 1.1 },
    { text: 'cccc', start: 1.1, end: 1.6 },
  ];
  const text = 'aaaa, bbbb cccc';
  const kinds = wordKinds(text, words);
  const speechDb = levelDb(samples, 0.1 * RATE, 1.6 * RATE);
  const at = (n, chunks = [{ from: 0, to: RATE * 2 }]) => soundFirstCut({ samples, sampleRate: RATE, words, kinds, chunks, letters: n, speechDb });
  const quiet = at(4);
  assert.equal(quiet.how, 'quiet');
  assert.ok(quiet.at >= 0.6 * RATE && quiet.at <= 0.62 * RATE, `cut in the dip, at ${quiet.at / RATE}`);
  assert.deepEqual(at(8), { why: 'runs-on' }, 'no comma there, and no pause of its own');
  assert.deepEqual(at(5), { why: 'words' }, 'not between two words');
  // Where the voice went quiet itself, its own pause is used, comma or not.
  assert.deepEqual(at(8, [{ from: 0, to: 1.1 * RATE }, { from: 1.1 * RATE, to: 2 * RATE }]), { at: 1.1 * RATE, how: 'voice' });
  // A comma where the sound doesn't dip is no place to cut.
  const loud = new Float32Array(samples);
  tone(loud, 0.6, 0.62);
  assert.deepEqual(soundFirstCut({ samples: loud, sampleRate: RATE, words, kinds, chunks: [{ from: 0, to: RATE * 2 }], letters: 4, speechDb }), { why: 'runs-on' });
});

test('a part without a known place to start again starts at the nearest end of a pause of the original', () => {
  assert.equal(nearestResume([[1, 1.5], [3, 3.6]], 3.2), 3.6);
  assert.equal(nearestResume([[1, 1.5]], 4), null);
});

// ---- In a sync ----

const voice = { voiceId: 'v', modelId: 'm', outputFormat: 'pcm_8000' };
/** A voice that reads each word as 0.08 s a letter and runs straight on, 0.05 s between words; pause marks it doesn't say. */
const runOn = (text) => {
  const words = stripPauses(text).replace(/<break[^>]*>|…/g, ' ').replace(/[.।]$/u, '').split(/\s+/).filter(Boolean);
  const length = 0.15 + words.reduce((sum, w) => sum + w.replace(/[^a-z]/g, '').length * 0.08 + 0.05, 0);
  const samples = new Float32Array(Math.round(length * RATE));
  let at = 0.15;
  for (const w of words) {
    const seconds = w.replace(/[^a-z]/g, '').length * 0.08;
    tone(samples, at, at + seconds);
    at += seconds + 0.05;
  }
  return samples;
};
/** Forced alignment for the fake voice: each stretch of sound is the next word. */
const align = async ({ samples, text, sampleRate }) => {
  const hop = Math.round(0.01 * sampleRate);
  const regions = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let peak = 0;
    for (let j = i; j < i + hop; j++) peak = Math.max(peak, Math.abs(samples[j]));
    const last = regions.at(-1);
    if (peak > 0.01) {
      if (last && i - last.end <= 3 * hop) last.end = i + hop;
      else regions.push({ start: i, end: i + hop });
    }
  }
  return { words: text.split(/\s+/).map((word, n) => ({ text: word, start: regions[n].start / sampleRate, end: regions[n].end / sampleRate })) };
};
const deps = {
  voiceLines: async (lines, { onLine }) => lines.map((line, n) => (onLine(n + 1), runOn(line.text))),
  decode: async (samples) => samples,
  encode: async (samples) => ({ buffer: Buffer.from(new Uint8Array(samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength))), contentType: 'audio/test' }),
  align,
};

/** The speaker pauses 0.8 s after the first word; translation marked it, after a comma; the voice reads straight on. */
const PAUSED = (text = 'aaaaaaa, bbbbbbb ccccccc', mark = 'aaaaaaa, [pause 0.8s] bbbbbbb ccccccc') =>
  cue(1, 1, 4, text, [
    { text: 'A', start: 1, end: 1.6 },
    { text: 'B', start: 2.4, end: 3.2 },
    { text: 'C', start: 3.25, end: 4 },
  ], { pausedTarget: mark });
const sync = async (segments, join = {}, locked = {}) => {
  clearClipCache();
  return runSync({ segments, sourceDuration: 8, sampleRate: RATE, voice, join, locked }, deps);
};
/** Seconds of silence the dub leaves between each two chunks of line `n`. */
const gapsOf = (bank, n = 0) => {
  const chunks = bank.lines[n].chunks;
  return chunks.slice(1).map((chunk, k) => (chunk.startSample - (chunks[k].startSample + chunks[k].to - chunks[k].from)) / RATE);
};

test("a line the voice read straight on is cut at the original's pause, the part after it where the speaker starts again", async () => {
  const off = await sync([PAUSED()], { cutAtSourcePauses: false });
  assert.equal(off.bank.lines[0].chunks.length, 1, 'off, it stays in one piece');

  const { bank, report } = await sync([PAUSED()], { sourceCutMaxInsert: 1 });
  assert.equal(bank.lines[0].chunks.length, 2);
  // The cut is in the 0.05 s between the words, so the part's first word is about 0.025 s in.
  const second = bank.lines[0].chunks[1];
  assert.ok(Math.abs(second.startSample / RATE + 0.025 - 2.4) < 0.02, `the second word at ${(second.startSample / RATE + 0.025).toFixed(3)} s`);
  assert.deepEqual(report.units[0].sourceCuts, { made: [{ letters: 7, how: 'quiet' }], skipped: [] });
  assert.equal(report.summary.sourceCuts, 1);
});

test('a cut at a pause adds no more silence than sourceCutMaxInsert to what the voice left', async () => {
  const { bank, report } = await sync([PAUSED()], { spreadPauses: false, sourceCutMaxInsert: 0.4 });
  assert.equal(bank.lines[0].chunks.length, 2);
  const [gap] = gapsOf(bank);
  assert.ok(Math.abs(gap - 0.4) < 0.02, `0.4 s of new silence: ${gap.toFixed(3)}`);
  assert.equal(report.units[0].timingConflict, null, 'held back by its cap, which is no limit of the user');
  // A line that ends early may open its pause further, up to spreadMax, to reach the original's next phrase.
  const spread = gapsOf((await sync([PAUSED()], { sourceCutMaxInsert: 0.4, spreadMax: 0.6 })).bank)[0];
  assert.ok(Math.abs(spread - 0.6) < 0.02, `0.6 s of new silence: ${spread.toFixed(3)}`);
  // Not when the voice already fills enough of the original's time.
  const enough = gapsOf((await sync([PAUSED()], { sourceCutMaxInsert: 0.4, fillUnder: 0.5 })).bank)[0];
  assert.ok(Math.abs(enough - 0.4) < 0.02, `left at the cap: ${enough.toFixed(3)}`);
});

test('where the voice runs on with no comma, the line is left as it is, and says why', async () => {
  const { bank, report } = await sync([PAUSED('aaaaaaa bbbbbbb ccccccc', 'aaaaaaa [pause 0.8s] bbbbbbb ccccccc')]);
  assert.equal(bank.lines[0].chunks.length, 1);
  assert.deepEqual(report.units[0].sourceCuts, { made: [], skipped: [{ letters: 7, why: 'runs-on' }] });
});

test('with Cut at pauses on, a line the voice reads straight on is cut at the mark all the same', async () => {
  const runOnLine = PAUSED('aaaaaaa bbbbbbb ccccccc', 'aaaaaaa [pause 0.8s] bbbbbbb ccccccc');
  const { bank, report } = await sync([{ ...runOnLine, cutEveryPause: true }], { sourceCutMaxInsert: 1 });
  assert.equal(bank.lines[0].chunks.length, 2);
  assert.deepEqual(report.units[0].sourceCuts, { made: [{ letters: 7, how: 'sure' }], skipped: [] });
  // The part after it starts where the speaker starts again.
  const second = bank.lines[0].chunks[1];
  assert.ok(Math.abs(second.startSample / RATE + 0.025 - 2.4) < 0.02, `the second word at ${(second.startSample / RATE + 0.025).toFixed(3)} s`);
  // Still not where it would run the line later into the next one, nor where the user turned it off.
  const off = await sync([{ ...runOnLine, cutEveryPause: true, dubPlace: { text: 'aaaaaaa bbbbbbb ccccccc', skip: [7] } }]);
  assert.equal(off.bank.lines[0].chunks.length, 1);
});

test('Sync asks for marks but no longer forces a cut at every pause of an unmarked cue', async (t) => {
  const { pausedTarget: _mark, ...timed } = PAUSED('aaaaaaa bbbbbbb ccccccc');
  const original = { ...timed, textSource: 'A B C' };
  const locked = { ...original, id: 2, cutEveryPause: true };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ marked: [] }));
  const options = { lockedCueIds: new Set(['2']) };
  const prepared = await prepareSyncPauseCuts([original, locked], 'English', options);
  assert.equal(fetch.mock.callCount(), 1);
  const body = JSON.parse(fetch.mock.calls[0].arguments[1].body);
  assert.deepEqual(body.cues.map(({ id }) => id), ['1']);
  // No guessed marks, no forced cut; a locked cue only loses its forced cut.
  assert.strictEqual(prepared[0], original);
  assert.deepEqual(prepared[1], { ...original, id: 2 });
  const preparedAgain = await prepareSyncPauseCuts(prepared, 'English', options);
  assert.equal(fetch.mock.callCount(), 1, 'does not ask again for the same line');
  assert.strictEqual(preparedAgain[0], prepared[0]);
});

test('pause cuts survive a released lock and keep the voicing hash of a valid lock', async () => {
  const { pausedTarget: sourcePauseText, ...original } = PAUSED('aaaaaaa bbbbbbb ccccccc', 'aaaaaaa [pause 0.8s] bbbbbbb ccccccc');
  const before = await sync([original]);
  const [line] = before.bank.lines;
  const cue = { ...original, sourcePauseText, cutEveryPause: true };
  const lock = { hash: line.hash, cuts: line.cuts, crossfade: line.crossfade, start: 1, end: 4 };

  const kept = await sync([cue], {}, { [line.key]: lock });
  assert.equal(kept.bank.lines[0].locked, true);
  assert.equal(kept.report.units[0].sourceCuts, undefined);

  const released = await sync([cue], {}, { [line.key]: { ...lock, hash: 'old-take' } });
  assert.equal(released.bank.lines[0].hash, line.hash);
  assert.deepEqual(released.report.units[0].sourceCuts, { made: [{ letters: 7, how: 'sure' }], skipped: [] });
});

test('a cue set to Cut at pauses makes its cuts sure, the one before it too', () => {
  const words = [{ text: 'A', start: 1, end: 1.6 }, { text: 'B', start: 2.4, end: 3.2 }];
  const one = cue(1, 1, 3.2, 'aaa bbb', words, { pausedTarget: 'aaa [pause 0.8s] bbb', cutEveryPause: true });
  const two = cue(2, 3.6, 4, 'ccc', [{ text: 'C', start: 3.6, end: 4 }], { cutEveryPause: true });
  const cuts = sourcePauseCuts([one, two], 'aaa bbb ccc').map((c) => ({ ...c, seconds: Math.round(c.seconds * 10) / 10 }));
  assert.deepEqual(cuts, [
    { letters: 3, seconds: 0.8, resume: 2.4, sure: true },
    { letters: 6, seconds: 0.4, resume: 3.6, sure: true },
  ]);
  assert.deepEqual(sourcePauseCuts([{ ...one, cutEveryPause: false }], 'aaa bbb'), [{ letters: 3, seconds: 0.8, resume: 2.4 }]);
});

test('a cut that would run a line later into the next one is not made', async () => {
  // After the pause the speaker says the rest quickly, and the next line starts 3.4 s in:
  // started where the speaker starts again, the line's last word would run into it.
  const quick = { ...PAUSED(), endTime: 3.2, words: [{ text: 'A', start: 1, end: 1.6 }, { text: 'B', start: 2.4, end: 2.8 }, { text: 'C', start: 2.85, end: 3.2 }] };
  const next = cue(2, 3.4, 4.2, 'ddddddd', [{ text: 'D', start: 3.4, end: 4.2 }]);
  const { bank, report } = await sync([quick, next], { sourceCutMaxInsert: 1, unitGap: 0 });
  assert.equal(bank.lines[0].chunks.length, 1);
  assert.deepEqual(report.units[0].sourceCuts.skipped, [{ letters: 7, why: 'later' }]);
  const forced = await sync([{ ...quick, cutEveryPause: true }, next], { sourceCutMaxInsert: 1, unitGap: 0 });
  assert.equal(forced.bank.lines[0].chunks.length, 2);
  assert.equal(forced.report.units[0].sourceCuts.made.length, 1);
  assert.ok(gapsOf(forced.bank)[0] < 0.08, 'a crowded cut keeps a shorter gap');
});

test('a cut the user turned off on the dub lane is not made', async () => {
  const segments = [{ ...PAUSED(), dubPlace: { text: 'aaaaaaa, bbbbbbb ccccccc', skip: [7] } }];
  const { bank } = await sync(segments);
  assert.equal(bank.lines[0].chunks.length, 1);
});

// ---- The voice's own pauses at the marks ----

test('a word that dies away slowly before a pause: the pause is the voice\'s own, comma or not', () => {
  const samples = new Float32Array(RATE * 2);
  tone(samples, 0.1, 0.6);
  tone(samples, 0.6, 1, 0.004); // still sounding under the gate's close, far below the speech
  tone(samples, 1, 1.6);
  const words = [{ text: 'aaaa', start: 0.1, end: 0.6 }, { text: 'bbbb', start: 1, end: 1.6 }];
  const speechDb = levelDb(samples, 0.1 * RATE, 1.6 * RATE);
  const at = (from = samples) => soundFirstCut({ samples: from, sampleRate: RATE, words, kinds: wordKinds('aaaa bbbb', words), chunks: [{ from: 0, to: RATE * 2 }], letters: 4, speechDb });
  const cut = at();
  assert.equal(cut.how, 'voice');
  assert.ok(cut.at > 0.95 * RATE && cut.at <= RATE, `the part starts just before its first word, at ${cut.at / RATE}`);
  // Quiet for only 0.1 s of it: a word gap, not a pause.
  const short = new Float32Array(samples);
  tone(short, 0.6, 0.9);
  assert.deepEqual(at(short), { why: 'runs-on' });
});

test("the original's pauses in the voice are found by the words they follow", () => {
  const words = [{ text: 'aaaa', start: 0.1, end: 0.6 }, { text: ' ', start: 0.6, end: 1 }, { text: 'bbbb', start: 1, end: 1.6 }];
  const [kept, ...rest] = pausesKeptAt([{ letters: 4, seconds: 0.7, resume: 3 }, { letters: 5, seconds: 1, resume: 4 }, { letters: 8, seconds: 1, resume: 5 }], words, 1000);
  assert.deepEqual(rest, [], 'inside a word, and after the last one, there is no pause');
  assert.deepEqual({ ...kept, from: Math.round(kept.from), to: Math.round(kept.to) }, { from: 580, to: 1020, seconds: 0.7, resume: 3 });
  assert.deepEqual(pausesKeptAt([{ letters: 4, seconds: 0.7, resume: 3 }], null, 1000), []);
});

/** Reads as runOn does, stopping `stops[n]` seconds after word `n`. */
const stopping = (stops) => (text) => {
  const words = stripPauses(text).replace(/<break[^>]*>|…/g, ' ').replace(/[.।]$/u, '').split(/\s+/).filter(Boolean);
  const samples = new Float32Array(RATE * 5);
  let at = 0.15;
  words.forEach((w, n) => {
    tone(samples, at, at + w.length * 0.08);
    at += w.length * 0.08 + (stops[n] ?? 0.05);
  });
  return samples.slice(0, Math.round((at + 0.1) * RATE));
};

test('Match source pauses leaves the voice pausing at a mark, wherever in the line the words put it', async () => {
  // The speaker stops after one short word, the translation after a long one: far apart by how much of the line is said.
  const text = 'aaaaaaaaaa bbbb cccc';
  const line = cue(1, 1, 4, text, [
    { text: 'A', start: 1, end: 1.2 },
    { text: 'B', start: 2, end: 3 },
    { text: 'C', start: 3.05, end: 4 },
  ], { pausedTarget: 'aaaaaaaaaa [pause 0.8s] bbbb cccc' });
  let aligned = 0;
  const run = async (stops) => {
    clearClipCache();
    aligned = 0;
    const voiceLines = async (lines, { onLine }) => lines.map((l, n) => (onLine(n + 1), stopping(stops)(l.text)));
    return runSync({ segments: [line], sourceDuration: 8, sampleRate: RATE, voice, join: {}, locked: {} }, { ...deps, voiceLines, align: async (request) => ((aligned += 1), align(request)) });
  };
  const { report, bank } = await run([0.5]);
  assert.deepEqual(report.units[0].sourceCuts, { made: [{ letters: 10, how: 'voice' }], skipped: [] });
  assert.equal(report.units[0].sourcePauseTrimmed ?? 0, 0, 'nothing is taken out of the pause');
  assert.equal(aligned, 1, 'timed once, as before');
  const second = bank.lines[0].chunks[1];
  assert.ok(Math.abs(second.startSample / RATE - 2) < 0.05, `the part after it starts with the speaker, at ${(second.startSample / RATE).toFixed(3)} s`);
  // A stop of the voice's own, where no mark is, is still cut to a word gap.
  const own = await run([0.5, 0.5]);
  assert.ok(own.report.units[0].sourcePauseTrimmed > 0.3, `${own.report.units[0].sourcePauseTrimmed}`);
  assert.deepEqual(own.report.units[0].sourceCuts.made, [{ letters: 10, how: 'voice' }]);
});

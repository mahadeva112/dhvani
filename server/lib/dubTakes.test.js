import test from 'node:test';
import assert from 'node:assert/strict';
import { alignmentText, cueSpans, cutDubTakes, quietestPoint, unreadCues } from './dubTakes.js';
import { runSync, clearClipCache, MAX_RETAKES, RETAKE_TAKES } from './syncDub.js';

const RATE = 8000;

/** A dub: `parts` of [seconds, level], each a stretch of sine (level > 0) or silence. */
const dub = (parts) => {
  const total = parts.reduce((sum, [seconds]) => sum + seconds, 0);
  const samples = new Float32Array(Math.round(total * RATE));
  let at = 0;
  for (const [seconds, level] of parts) {
    const n = Math.round(seconds * RATE);
    for (let i = at; i < at + n; i++) samples[i] = level * Math.sin((2 * Math.PI * 220 * i) / RATE);
    at += n;
  }
  return samples;
};

test('alignmentText gives the words the dub says, without tags', () => {
  assert.equal(alignmentText([{ id: 1, text: '[calm] আমি এলাম।' }, { id: 2, text: ' তুমি?' }]), 'আমি এলাম। তুমি?');
});

test('cueSpans gives each cue the time of its words, whatever the punctuation', () => {
  const cues = [
    { id: 1, text: 'আমি আজ সকালে,' },
    { id: 2, text: 'বাজারে গিয়েছিলাম।' },
  ];
  const words = [
    { text: 'আমি', start: 0.1, end: 0.3 },
    { text: 'আজ', start: 0.35, end: 0.5 },
    { text: 'সকালে', start: 0.55, end: 0.9 },
    { text: 'বাজারে', start: 1.2, end: 1.5 },
    { text: 'গিয়েছিলাম।', start: 1.55, end: 2.1 },
  ];
  const spans = cueSpans(words, cues);
  assert.deepEqual(spans.get('1'), { start: 0.1, end: 0.9 });
  assert.deepEqual(spans.get('2'), { start: 1.2, end: 2.1 });
});

test('cueSpans refuses words that are not the script', () => {
  const cues = [{ id: 1, text: 'one two' }];
  assert.equal(cueSpans([{ text: 'one', start: 0, end: 1 }, { text: 'three', start: 1, end: 2 }], cues), null);
  assert.equal(cueSpans([{ text: 'one', start: 0, end: 1 }], cues), null, 'words left over in the script');
});

test('quietestPoint lands inside the silence between two words', () => {
  const samples = dub([[1, 0.3], [0.3, 0], [1, 0.3]]);
  const at = quietestPoint(samples, 0.8 * RATE, 1.5 * RATE, 80);
  assert.ok(at > 1 * RATE && at < 1.3 * RATE, `cut at ${at / RATE} s`);
});

test('cutDubTakes cuts each line in the pause around it, and leaves a changed line to be voiced', () => {
  const samples = dub([[0.2, 0], [1, 0.3], [0.4, 0], [1, 0.3], [0.4, 0], [1, 0.3], [0.2, 0]]);
  const spans = new Map([
    ['1', { start: 0.22, end: 1.18 }],
    ['2', { start: 1.62, end: 2.58 }],
    ['3', { start: 3.02, end: 3.98 }],
  ]);
  const units = [{ cueIds: [1] }, { cueIds: [2] }, { cueIds: [3] }];
  const takes = cutDubTakes({ units, spans, usable: (id) => id !== '3', samples, sampleRate: RATE });
  assert.equal(takes[2], null, 'a changed line is voiced again');
  const seconds = (take) => take.length / RATE;
  // The first line runs from before the dub (a first line reaches back at most 0.5 s) into the pause after it.
  assert.ok(seconds(takes[0]) > 1.2 && seconds(takes[0]) < 1.6, `first take ${seconds(takes[0])} s`);
  // The second takes all of its words, and no sound of its neighbours.
  const second = takes[1];
  assert.ok(seconds(second) > 1 && seconds(second) < 1.8, `second take ${seconds(second)} s`);
  assert.ok(Math.abs(second[0]) < 1e-6 && Math.abs(second[second.length - 1]) < 1e-6, 'cut inside silence on both sides');
});

test('cutDubTakes finds the pause when forced alignment puts the words a little off', () => {
  // Words 0.2–1.25, pause 1.25–1.4, words 1.4–2.4; alignment puts the join at 1.18–1.2, still inside the first line's last word.
  const samples = dub([[0.2, 0], [1.05, 0.3], [0.15, 0], [1, 0.3], [0.2, 0]]);
  const spans = new Map([
    ['1', { start: 0.2, end: 1.18 }],
    ['2', { start: 1.2, end: 2.4 }],
  ]);
  const units = [{ cueIds: [1] }, { cueIds: [2] }];
  const takes = cutDubTakes({ units, spans, usable: () => true, samples, sampleRate: RATE });
  for (const take of takes) {
    assert.ok(take, 'both lines are cut');
    assert.ok(Math.abs(take[0]) < 1e-6 && Math.abs(take[take.length - 1]) < 1e-6, 'cut inside silence on both sides');
  }
  // Every sound of the read is in one line or the other: nothing of a word is lost or doubled.
  const loud = (take) => take.filter((v) => Math.abs(v) > 0.01).length;
  assert.equal(loud(takes[0]) + loud(takes[1]), loud(samples));
});

test('cutDubTakes cuts at the pause even when alignment says the words overlap', () => {
  const samples = dub([[0.2, 0], [1, 0.3], [0.15, 0], [1, 0.3], [0.2, 0]]);
  // Alignment has the second line start before the first ends (1.1 < 1.15), both inside a word; the real pause is 1.2–1.35.
  const spans = new Map([
    ['1', { start: 0.2, end: 1.15 }],
    ['2', { start: 1.1, end: 2.35 }],
  ]);
  const takes = cutDubTakes({ units: [{ cueIds: [1] }, { cueIds: [2] }], spans, usable: () => true, samples, sampleRate: RATE });
  assert.ok(takes[0] && takes[1]);
  // Silent for its first 5 ms, not just a zero crossing of a word.
  assert.ok(takes[1].subarray(0, 0.005 * RATE).every((v) => Math.abs(v) < 1e-6), 'the second line starts in silence');
  assert.ok(takes[0].subarray(-0.005 * RATE).every((v) => Math.abs(v) < 1e-6), 'the first line ends in silence');
});

test('cutDubTakes never cuts through a word: lines read with no pause between them are voiced again', () => {
  // Two lines the voice ran together: sound all through, with only a 10 ms dip (a stop inside a word) near the edge.
  const samples = dub([[0.2, 0], [1.2, 0.3], [0.01, 0], [1, 0.3], [0.2, 0]]);
  const spans = new Map([
    ['1', { start: 0.2, end: 1.4 }],
    ['2', { start: 1.41, end: 2.41 }],
  ]);
  const noPause = [];
  const takes = cutDubTakes({
    units: [{ cueIds: [1] }, { cueIds: [2] }],
    spans,
    usable: () => true,
    samples,
    sampleRate: RATE,
    noPause: (i) => noPause.push(i),
  });
  assert.deepEqual(takes, [null, null]);
  assert.deepEqual(noPause, [0, 1]);
});

test('cutDubTakes takes the pause alignment points at over a longer quiet stretch further off', () => {
  // A 0.06 s pause right where alignment puts the join, and a 0.07 s quiet stretch 0.07 s into the next line's word.
  const samples = dub([[0.2, 0], [1, 0.3], [0.06, 0], [0.07, 0.3], [0.07, 0], [1, 0.3], [0.2, 0]]);
  const spans = new Map([
    ['1', { start: 0.2, end: 1.2 }],
    ['2', { start: 1.26, end: 2.4 }],
  ]);
  const takes = cutDubTakes({ units: [{ cueIds: [1] }, { cueIds: [2] }], spans, usable: () => true, samples, sampleRate: RATE });
  const seconds = takes[0].length / RATE;
  assert.ok(seconds < 1.29, `first line ends in the pause at 1.2–1.26 s, not later (${seconds} s)`);
});

/** A fake voice as in syncDub.test.js: 0.08 s a character, 0.15 s of silence either side. */
const fakeVoice = () => {
  const voiced = [];
  return {
    voiced,
    voiceLines: async (lines, { onLine }) =>
      lines.map((line, n) => {
        voiced.push(line.text);
        onLine(n + 1);
        return dub([[0.15, 0], [line.text.replace(/[.।]$/u, '').length * 0.08, 0.3], [0.15, 0]]);
      }),
  };
};

test('a sync takes the lines the dub has and voices only the rest', async () => {
  clearClipCache();
  const cue = (id, startTime, endTime, text) => ({ id, startTime, endTime, textTarget: text, textSource: `src ${id}` });
  const segments = [cue(1, 1, 2, 'aaaaaaaaaa.'), cue(2, 4, 5, 'bbbbbbbbbb.'), cue(3, 7, 8, 'cccccccccc.')];
  const { voiced, voiceLines } = fakeVoice();
  const dubbed = dub([[0.1, 0], [0.8, 0.3], [0.1, 0]]);
  const { report } = await runSync(
    { segments, sourceDuration: 10, sampleRate: RATE, voice: { voiceId: 'v', modelId: 'm', outputFormat: 'pcm_8000' }, lineSeeds: { 3: 99 } },
    {
      voiceLines,
      dubTakes: async (units) => units.map((unit) => (unit.cueIds[0] === 2 ? null : dubbed)),
      decode: async (samples) => samples,
      encode: async (samples) => ({ buffer: Buffer.from(new Uint8Array(samples.buffer)), contentType: 'audio/test' }),
    }
  );
  // Line 2 isn't in the dub, and line 3 was asked to be retaken: RETAKE_TAKES takes of it.
  assert.deepEqual(voiced, ['bbbbbbbbbb.', ...Array(RETAKE_TAKES).fill('cccccccccc.')]);
  assert.deepEqual(report.units.map((unit) => unit.fromDub), [true, false, false]);
  assert.equal(report.summary.fromDub, 1);
});

/** Words as forced alignment gives them: `[text, seconds, loss]`, one after another. */
const aligned = (list) => {
  let at = 0;
  return list.map(([text, seconds, loss]) => {
    const word = { text, start: at, end: at + seconds, ...(loss !== undefined && { loss }) };
    at = word.end + 0.02;
    return word;
  });
};

test('unreadCues finds the cues a read that stopped early does not say, and the one it stopped in', () => {
  const cues = [
    { id: 1, text: 'one two.' },
    { id: 2, text: 'three four five.' },
    { id: 3, text: 'six seven.' },
    { id: 4, text: 'eight nine.' },
    { id: 5, text: 'ten eleven.' },
  ];
  // It stops after "three"; the next passage goes on at "ten". One word soaks up the silence, as measured.
  const words = aligned([['one', 0.3, 0.9], ['two', 0.3, 1], ['three', 0.3, 1.1], ['four', 0, 15], ['five', 0.001, 15.4], ['six', 0, 11], ['seven', 0.001, 10], ['eight', 0.5, 9], ['nine', 0.02, 8], ['ten', 0.3, 1], ['eleven', 0.4, 0.8]]);
  assert.deepEqual([...unreadCues(words, cues)], ['2', '3', '4']);
});

test('unreadCues leaves a good read alone: one word with no time, or two the alignment is sure of', () => {
  const cues = [{ id: 1, text: 'one two three four.' }];
  assert.equal(unreadCues(aligned([['one', 0.3, 1], ['two', 0.001, 7], ['three', 0.3, 1], ['four', 0.3, 1]]), cues).size, 0);
  assert.equal(unreadCues(aligned([['one', 0.3, 1], ['two', 0.001, 1.3], ['three', 0.001, 1.2], ['four', 0.3, 1]]), cues).size, 0);
  assert.equal(unreadCues(undefined, cues).size, 0);
  // An alignment kept from before losses were: the times alone say it.
  assert.deepEqual([...unreadCues(aligned([['one', 0.3], ['two', 0], ['three', 0], ['four', 0.3]]), cues)], ['1']);
});

const threeLines = () => {
  const cue = (id, startTime, endTime, text) => ({ id, startTime, endTime, textTarget: text, textSource: `src ${id}` });
  return [cue(1, 1, 2, 'aaaaaaaaaa.'), cue(2, 4, 5, 'bbbbbbbbbb.'), cue(3, 7, 8, 'cccccccccc.')];
};
const syncWith = (deps, params = {}) =>
  runSync(
    { segments: threeLines(), sourceDuration: 10, sampleRate: RATE, voice: { voiceId: 'v', modelId: 'm', outputFormat: 'pcm_8000' }, ...params },
    { decode: async (samples) => samples, encode: async (samples) => ({ buffer: Buffer.from(new Uint8Array(samples.buffer)), contentType: 'audio/test' }), ...deps }
  );
const said = () => dub([[0.1, 0], [0.8, 0.3], [0.1, 0]]);
const nothing = () => dub([[1, 0]]);

test('a line whose cut from the dub is only silence is voiced on its own', async () => {
  clearClipCache();
  const { voiced, voiceLines } = fakeVoice();
  const { report } = await syncWith({ voiceLines, dubTakes: async (units) => units.map((_, i) => (i === 1 ? nothing() : said())) });
  assert.deepEqual(voiced, ['bbbbbbbbbb.']);
  assert.deepEqual(report.units.map((unit) => unit.silent), [false, false, false]);
  assert.deepEqual(report.units.map((unit) => unit.fromDub), [true, false, true]);
});

test('a line the dub does not say in full is voiced on its own, though its cut has sound', async () => {
  clearClipCache();
  const { voiced, voiceLines } = fakeVoice();
  const { report } = await syncWith({ voiceLines, dubTakes: async (units) => ({ takes: units.map(said), unread: new Set([2]) }) });
  assert.deepEqual(voiced, ['cccccccccc.']);
  assert.deepEqual(report.units.map((unit) => unit.fromDub), [true, true, false]);
});

test('a line the voice gave no sound for is voiced again with another seed, and no more than MAX_RETAKES times', async () => {
  for (const silentTakes of [1, 99]) {
    clearClipCache();
    const seeds = [];
    const voice = fakeVoice();
    const { report } = await syncWith({
      voiceLines: async (lines, options) => {
        const takes = await voice.voiceLines(lines, options);
        return lines.map((line, n) => {
          if (line.text !== 'bbbbbbbbbb.') return takes[n];
          seeds.push(line.seed);
          return seeds.length <= silentTakes ? nothing() : takes[n];
        });
      },
    });
    assert.equal(report.units[1].silent, silentTakes > MAX_RETAKES);
    assert.equal(seeds.length, 1 + Math.min(silentTakes, MAX_RETAKES));
    assert.equal(new Set(seeds.map(String)).size, seeds.length, 'each take has a seed of its own');
    assert.equal(report.units[1].retakes, Math.min(silentTakes, MAX_RETAKES));
  }
});

test('a run that may spend nothing voices no missing line, and uses its take when one is kept', async () => {
  clearClipCache();
  const refuse = async () => assert.fail('nothing may be voiced');
  const dubTakes = async (units) => ({ takes: units.map((_, i) => (i === 1 ? nothing() : said())), unread: new Set([1, 2]) });
  const before = await syncWith({ voiceLines: refuse, voicesNothing: true, dubTakes });
  assert.deepEqual(before.report.units.map((unit) => [unit.silent, unit.fromDub]), [[false, true], [true, true], [false, true]], 'left as the dub has them');
  const { voiceLines } = fakeVoice();
  await syncWith({ voiceLines, dubTakes });
  const after = await syncWith({ voiceLines: refuse, voicesNothing: true, dubTakes });
  assert.deepEqual(after.report.units.map((unit) => [unit.silent, unit.fromDub]), [[false, true], [false, false], [false, false]]);
});

test('a line the user locked as it is stays, though the dub does not say it in full', async () => {
  clearClipCache();
  const dubTakes = async (units) => units.map(said);
  const { bank } = await syncWith({ voiceLines: fakeVoice().voiceLines, dubTakes });
  const line = bank.lines[2];
  const locked = { [line.key]: { hash: line.hash, cuts: line.cuts || [], crossfade: 0, start: line.startSample / RATE, end: (line.startSample + line.length) / RATE } };
  const { voiced, voiceLines } = fakeVoice();
  await syncWith({ voiceLines, dubTakes: async (units) => ({ takes: units.map(said), unread: new Set([2]) }) }, { locked });
  assert.deepEqual(voiced, []);
});

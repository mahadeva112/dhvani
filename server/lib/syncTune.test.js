import test from 'node:test';
import assert from 'node:assert/strict';
import { runSync, clearClipCache } from './syncDub.js';
import { resolveJoinSettings } from './syncSettings.js';
import { refusal, scoreOf, TUNED, tuneSync } from './syncTune.js';

const RATE = 8000;
const voice = { voiceId: 'v', modelId: 'm', outputFormat: 'pcm_8000' };

/** A voice that says each word in 0.08 s a letter and runs straight on, with a short stop at a comma. */
const read = (text) => {
  const words = text.replace(/[.।]$/u, '').split(' ');
  const long = (w) => w.replace(/[^a-z]/g, '').length * 0.08;
  const stop = (w) => (w.endsWith(',') ? 0.25 : 0.06);
  const samples = new Float32Array(Math.round((0.35 + words.reduce((sum, w) => sum + long(w) + stop(w), 0)) * RATE));
  let at = 0.15;
  for (const w of words) {
    for (let i = Math.round(at * RATE); i < Math.round((at + long(w)) * RATE); i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    at += long(w) + stop(w);
  }
  return samples;
};
const align = (asked) => async ({ samples, text, sampleRate }) => {
  asked.push(text);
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
const voicedText = [];
const deps = (asked) => ({
  voiceLines: async (lines, { onLine }) =>
    lines.map((line, n) => {
      voicedText.push(line.text);
      onLine(n + 1);
      return read(line.text);
    }),
  decode: async (samples) => samples,
  encode: async () => ({ buffer: Buffer.alloc(0), contentType: 'audio/test' }),
  align: align(asked),
});
const free = {
  voiceLines: async () => {
    throw Object.assign(new Error('no take'), { code: 'would_voice' });
  },
  decode: async (samples) => samples,
  encode: () => assert.fail('a trial encodes nothing'),
  align: () => assert.fail('a trial aligns nothing'),
};

const words = (list) => list.map(([text, start, end]) => ({ text, start, end }));
const cue = (id, startTime, endTime, textTarget, list) => ({ id, startTime, endTime, duration: endTime - startTime, textTarget, textSource: `src ${id}`, words: words(list) });
/** One sentence over three cues: the speaker stops 1 s inside it, twice, and the dub is much shorter. */
const SEGMENTS = [
  cue(1, 1, 3, 'aaaaaa bbbbbb,', [['A', 1, 2], ['B', 2, 3]]),
  cue(2, 4, 6, 'cccccc dddddd,', [['C', 4, 5], ['D', 5, 6]]),
  cue(3, 7, 9, 'eeeeee ffffff.', [['E', 7, 8], ['F', 8, 9]]),
  cue(4, 11, 12, 'gggggg.', [['G', 11, 12]]),
];
const params = { segments: SEGMENTS, sourceDuration: 14, sampleRate: RATE, voice };

test('trying other settings voices nothing, times nothing, and lands where a real sync with them does', async () => {
  clearClipCache();
  const asked = [];
  const real = await runSync(params, deps(asked));
  assert.ok(real.report.summary.drift.overHalf > 0, 'the cues inside the line drift');
  const timed = asked.length;
  const tuned = await tuneSync({ join: real.report.join }, async (join) => (await runSync({ ...params, join, trial: true }, { ...free, fitted: new Map() })).report);
  assert.ok(tuned.after.cost < tuned.before.cost, `${tuned.before.cost} -> ${tuned.after.cost}`);
  assert.equal(tuned.before.drift.cost, real.report.summary.drift.cost, 'the first try is the dub as it is');
  assert.ok(tuned.changes.length > 0);
  // Applied for real, from the takes kept: the same placing, and still nothing voiced.
  const voicedBefore = voicedText.length;
  const again = await runSync({ ...params, join: tuned.join }, { ...deps(asked), voiceLines: free.voiceLines });
  assert.equal(voicedText.length, voicedBefore);
  assert.equal(asked.length, timed, 'its words were timed once');
  assert.deepEqual(again.report.summary.drift, tuned.after.drift);
});

test('settings that would need a new take are counted, not voiced', async () => {
  clearClipCache();
  const real = await runSync(params, deps([]));
  const tuned = await tuneSync({ join: real.report.join }, async (join) => (await runSync({ ...params, join, trial: true }, free)).report);
  // Keeping 0.6 s pauses clear splits the sentence into lines the dub has no takes of.
  assert.ok(tuned.needsVoice > 0);
  assert.equal(tuned.join.preserveLongPauses, false);
});

const report = ({ cost = 1, onTime = 5, overTwo = 1, untimed = 0, overlaps = 0, silent = 0, endsPast = 0, tooLong = 0, startsOff = 0, overOne = 4 } = {}) => ({
  summary: { drift: { cues: 10, cost, onTime, overOne, overTwo, untimed }, overlaps, tightJoins: 0, endsPastVideo: endsPast },
  units: Array.from({ length: 10 }, (_, i) => ({ cueIds: [i], exceeded: i < tooLong, silent: i < silent, inSync: i >= startsOff })),
});

test('a better score never excuses lines over each other, a line gone or a dub past the video', () => {
  const base = scoreOf(report());
  assert.equal(refusal(base, base), null);
  for (const worse of [{ overlaps: 1 }, { silent: 1 }, { untimed: 1 }, { onTime: 4 }, { overTwo: 2 }, { endsPast: 1 }, { startsOff: 1 }]) {
    assert.ok(refusal(scoreOf(report({ cost: 0, ...worse })), base), JSON.stringify(worse));
  }
  // Four cues brought back from over a second off are worth one line starting late; three are not.
  assert.equal(refusal(scoreOf(report({ cost: 0, startsOff: 1, overOne: 0 })), base), null);
  assert.ok(refusal(scoreOf(report({ cost: 0, startsOff: 1, overOne: 1 })), base));
});

test('settings that help nothing leave the user\'s settings exactly as they were', async () => {
  const join = resolveJoinSettings({ minGap: 0.21, wordGap: 0.2, removeBreaths: false });
  const tuned = await tuneSync({ join }, async () => report());
  assert.deepEqual(tuned.join, join);
  assert.deepEqual(tuned.changes, []);
});

test('only where silence goes is tried: the sound, the takes and the words of a phrase stay as set', async () => {
  const join = resolveJoinSettings({});
  const touched = new Set();
  await tuneSync({ join }, async (settings) => {
    for (const key of Object.keys(settings)) if (settings[key] !== join[key]) touched.add(key);
    return report();
  });
  const allowed = new Set([...Object.keys(TUNED), 'preserveLongPauses', 'protectedPause']);
  assert.deepEqual([...touched].filter((key) => !allowed.has(key)), []);
});

test('a change that stops earning its place is taken back, and time and tries are bounded', async () => {
  const good = (settings) => (settings.sourceCutMaxInsert === 1 ? 0.5 : 1) - (settings.minGap === 0.09 && settings.sourceCutMaxInsert !== 1 ? 0.2 : 0);
  const tuned = await tuneSync({ join: {} }, async (settings) => report({ cost: good(settings) }));
  assert.deepEqual(tuned.changes, [{ key: 'sourceCutMaxInsert', from: 0.4, to: 1 }]);
  const few = await tuneSync({ join: {} }, async () => report(), { mostTries: 5 });
  assert.deepEqual([few.tries, few.stopped], [5, 'tries']);
  let clock = 0;
  const slow = await tuneSync({ join: {} }, async () => ((clock += 100_000), report()), { now: () => clock });
  assert.equal(slow.stopped, 'time');
});

test('an error that is not about a missing take is not hidden', async () => {
  let n = 0;
  await assert.rejects(() => tuneSync({ join: {} }, async () => { if (n++) throw new Error('disk full'); return report(); }), /disk full/);
});

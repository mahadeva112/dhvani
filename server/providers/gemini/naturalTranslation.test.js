import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNaturalUnits, cutPiece, cutUnit, evenOut, evenOutBetweenStops, readNaturalLine, naturalIssues, translateNatural } from './naturalTranslation.js';
import { reviewEffort, translationParallel, writeEffort } from './translation.js';
import { shareListOwner } from '../../lib/naturalLists.js';
import { config } from '../../env.js';

/** The read that looks for full stops inside a sentence (falseStops.js). */
const isStopCheck = (prompt) => prompt.includes('{"falseStops":');

/** A cue whose words are spread evenly over its time. */
const cue = (id, text, startTime, endTime, extra = {}) => {
  const list = text.split(' ');
  const step = (endTime - startTime) / list.length;
  return {
    id,
    text,
    startTime,
    endTime,
    speaker: 'Speaker 1',
    words: list.map((w, i) => ({ text: w, start: startTime + i * step, end: startTime + (i + 1) * step - 0.02 })),
    ...extra,
  };
};

const talk = [
  cue('c1', 'This one way of', 90.34, 91.34),
  cue('c2', 'handling', 91.5, 92.68),
  cue('c3', 'the fear and the resistance that you have.', 93.94, 97.02),
  cue('c4', 'Another way is', 98.94, 99.92),
  cue('c5', 'you know some mantra.', 100.1, 101.92),
];

test('cues are joined until the English sentence ends, and every pause of 0.3 s or more is a stop', () => {
  const units = buildNaturalUnits(talk);
  assert.deepEqual(units.map((u) => u.cues.map((c) => c.id)), [['c1', 'c2', 'c3'], ['c4', 'c5']]);
  const [first, second] = units;
  // 91.34 → 91.5 is 0.16 s (no stop); 92.68 → 93.94 is 1.26 s (a stop).
  assert.equal(first.pauses.length, 1);
  assert.equal(first.pausedText, 'This one way of handling ‖ the fear and the resistance that you have.');
  assert.equal(second.pauses.length, 0);
  assert.equal(second.pausedText, undefined);
});

const idsOf = (units) => units.map((u) => u.cues.map((c) => c.id));

test('a sentence is joined across the long pause in the middle of it, never over a new speaker or a long silence', () => {
  const slow = [cue('a', 'If you do not know', 0, 2), cue('b', 'how to handle your own mind', 5, 8), cue('c', 'you will suffer everything.', 8.2, 10)];
  const units = buildNaturalUnits([...slow, cue('d', 'And then', 10.2, 11), cue('e', 'go.', 11.1, 11.5, { speaker: 'Speaker 2' })]);
  assert.deepEqual(idsOf(units), [['a', 'b', 'c'], ['d'], ['e']]);
  assert.deepEqual(units[0].pauses.map((p) => Math.round(p)), [3], 'the voice still stops where the speaker did');
  assert.match(units[0].markedText, /know ‖ how to/);
  const silent = [cue('a', 'So this is', 0, 2), cue('b', 'the end of it.', 14, 16)];
  assert.deepEqual(idsOf(buildNaturalUnits(silent)), [['a'], ['b']]);
});

test('a transcript that does not mark its sentence ends is still parted at a long pause', () => {
  const bare = [cue('a', 'if you do not know', 0, 2), cue('b', 'how to handle your mind', 5, 8), cue('c', 'you will suffer', 8.2, 10)];
  assert.deepEqual(idsOf(buildNaturalUnits(bare)), [['a'], ['b', 'c']]);
});

test('a sentence too long to write whole is parted at its longest pause, never just before its last words', () => {
  const long = [cue('a', 'When you sit here', 0, 12), cue('b', 'with your eyes closed', 16, 28), cue('c', 'you are still.', 28.2, 31)];
  assert.deepEqual(idsOf(buildNaturalUnits(long)), [['a'], ['b', 'c']]);
});

test('a small letter after a full stop or a "…" goes on with the sentence, and the project text is left alone', () => {
  const cues = [cue('a', 'If you do not know…', 0, 2), cue('b', 'how to handle your mind.', 2.3, 5), cue('c', 'you will suffer.', 5.1, 7), cue('d', 'This is it.', 7.2, 8)];
  const units = buildNaturalUnits(cues);
  assert.deepEqual(idsOf(units), [['a', 'b', 'c'], ['d']]);
  assert.equal(units[0].text, 'If you do not know how to handle your mind you will suffer.');
  assert.equal(cues[0].text, 'If you do not know…');
});

test('a sound note on its own never becomes part of a sentence', () => {
  assert.deepEqual(idsOf(buildNaturalUnits([cue('a', '[Music]', 0, 2), cue('b', 'Welcome', 2.1, 3), cue('c', 'everyone.', 3.1, 4), cue('d', '(applause)', 4.1, 5)])), [['a'], ['b', 'c'], ['d']]);
});

/** A model that finds `falseStops` and writes every sentence it is sent as "<id> …।" with the marks of its English. */
const writer = (falseStops, prompts = []) => async ({ contents }) => {
  const prompt = contents.parts[0].text;
  prompts.push(prompt);
  if (isStopCheck(prompt)) return { response: { text: JSON.stringify({ falseStops }) }, modelUsed: 'fake' };
  if (!prompt.includes('INPUT SENTENCES')) return { response: { text: JSON.stringify({ sentences: [], translations: [], terms: [] }) }, modelUsed: 'fake' };
  const rows = JSON.parse(prompt.split('INPUT SENTENCES (JSON):')[1].split('Respond with ONLY')[0]);
  const sentences = rows.map(({ id, english }) => {
    const split = english.split(/\s*([‖¦])\s*/).map((part, i) => (i % 2 ? part : `ক${i}`)).join(' ');
    return { id, natural: `${split.replace(/ [‖¦]/g, '')}।`, split: `${split}।` };
  });
  return { response: { text: JSON.stringify({ sentences, terms: [] }) }, modelUsed: 'fake' };
};
const broken = [cue('a', 'If you do not know.', 0, 2), cue('b', 'How to handle your own mind.', 2.3, 5), cue('c', 'You will suffer.', 5.1, 7), cue('d', 'This is not a philosophy.', 7.5, 9)];

test('short Natural jobs overlap drafting and review with punctuation checks without publishing early', async () => {
  const calls = [];
  const saved = [];
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const generate = async (request) => {
    const p = request.contents.parts[0].text;
    if (isStopCheck(p)) {
      calls.push('stops');
      await pending;
    } else if (p.includes('INPUT SENTENCES')) {
      calls.push('draft');
      assert.equal(request.effort, writeEffort());
    } else if (p.includes('strict reviewer')) calls.push('review');
    return writer([])(request);
  };
  const running = translateNatural([cue('a', 'I read.', 0, 2), cue('b', 'I write.', 2.2, 4)], {
    targetLanguage: 'Bengali', generate, onBatchDone: (progress) => saved.push(progress),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const early = calls.slice();
  const published = saved.length;
  release();
  await running;
  assert.equal(published, 0);
  assert.deepEqual(early, translationParallel() > 1 ? ['stops', 'draft', 'review'] : ['stops']);
  assert.deepEqual(calls, ['stops', 'draft', 'review']);
  assert.equal(saved.length, 1);
});

test('Natural keeps one draft prompt across durations, languages and review outcomes', async (t) => {
  t.mock.getter(config, 'translationEffort', () => 'medium');
  t.mock.getter(config, 'translationParallel', () => 2);
  const source = [cue('a', 'I read.', 0, 1)];
  for (const status of ['clear', 'array', 'incomplete', 'wrong', 'unsized', 'other language', 'long']) {
    const drafts = [];
    const generate = async ({ contents, effort }) => {
      const prompt = contents.parts[0].text;
      let body;
      if (prompt.includes('INPUT SENTENCES')) {
        assert.equal(effort, 'medium');
        drafts.push(prompt);
        body = { sentences: [{ id: 'n-1', split: 'আমি পড়ি।' }] };
      } else {
        const first = drafts.length === 1;
        body = { sentences: status === 'incomplete' ? [] : [
          { ids: ['n-1'], problem: status === 'wrong' ? 'tense changed' : '' },
        ] };
        if (status === 'array') body = [{ ids: ['n-1'] }];
      }
      return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
    };
    const result = await translateNatural(status === 'long' ? [cue('a', 'I read.', 0, 45)] : source, {
      sourceLanguage: status === 'other language' ? 'Hindi' : 'English',
      targetLanguage: 'Bengali', voiceRate: status === 'unsized' ? null : 5, generate,
    });
    assert.equal(drafts.length, 1, status);
    assert.match(drafts[0], /dubbing script for one continuous talk/);
    assert.doesNotMatch(drafts[0], /HOW TO WRITE EACH SENTENCE/);
    assert.equal(result.doubts.length, ['incomplete', 'wrong'].includes(status) ? 1 : 0, status);
  }
});

test('a late punctuation correction discards even a reviewed draft before checkpointing', async () => {
  const prompts = [];
  const saved = [];
  const model = writer([1, 2], prompts);
  const generate = async (request) => {
    if (isStopCheck(request.contents.parts[0].text)) await new Promise((resolve) => setImmediate(resolve));
    return model(request);
  };
  const result = await translateNatural(broken, {
    targetLanguage: 'Bengali', generate, onBatchDone: ({ translations }) => saved.push([...translations.keys()]),
  });
  assert.equal(prompts.filter((p) => p.includes('INPUT SENTENCES')).length, translationParallel() > 1 ? 2 : 1);
  assert.deepEqual(saved, [['n-1', 'n-2']]);
  assert.deepEqual(result.units.map((u) => u.cueIds), [['a', 'b', 'c'], ['d']]);
});

test('full stops the transcription put inside a sentence are found, and the sentence is written whole', async () => {
  const prompts = [];
  const out = await translateNatural(broken, { targetLanguage: 'Bengali', generate: writer([1, 2], prompts) });
  assert.deepEqual(out.units.map((u) => u.cueIds), [['a', 'b', 'c'], ['d']]);
  assert.equal(out.units[0].english, 'If you do not know How to handle your own mind You will suffer.');
  assert.deepEqual([...out.translations.values()], ['ক0', 'ক2', 'ক4।', 'ক0।'], 'every cue has its own part');
  assert.equal(prompts.filter(isStopCheck).length, 1);
  assert.ok(prompts.every((p) => !/startTime|endTime|2\.3/.test(p)), 'no timing reaches the model');
});

test('single lines, Fast and a run carried on ask no such check, and the last keeps the stops it had', async () => {
  for (const flags of [{ partial: true }, { quick: true }]) {
    const prompts = [];
    await translateNatural(broken, { targetLanguage: 'Bengali', generate: async (request) => {
      prompts.push(request.contents.parts[0].text);
      return { response: { text: JSON.stringify({ sentences: broken.map((_, i) => ({ id: `n-${i + 1}`, natural: 'ক।' })), translations: broken.map((_, i) => ({ id: `n-${i + 1}`, translatedText: 'ক খ গ ঘ ঙ চ ছ জ ঝ।' })) }) }, modelUsed: 'fake' };
    }, ...flags });
    assert.ok(prompts.length && !prompts.some(isStopCheck));
  }
  let saved = null;
  await translateNatural(broken, { targetLanguage: 'Bengali', thorough: true, generate: writer([1, 2]), onBatchDone: ({ translations, stops }) => { saved = JSON.parse(JSON.stringify({ translations: Object.fromEntries(translations), stops })); } });
  assert.deepEqual(saved.stops, [['a', 4], ['b', 5]]);
  const prompts = [];
  const again = await translateNatural(broken, { targetLanguage: 'Bengali', thorough: true, generate: writer([], prompts), resumeFrom: saved });
  assert.equal(prompts.length, 0);
  assert.deepEqual(again.units.map((u) => u.cueIds), [['a', 'b', 'c'], ['d']]);
});

test('a piece is cut over its cues by speaking time, at a nearby comma, and every cue gets a word', () => {
  const cut = cutPiece('यह उस डर और हिचक से, निपटने का एक तरीका है', [
    { index: 0, talk: 1 },
    { index: 1, talk: 0.6 },
  ]);
  assert.equal(cut.length, 2);
  assert.equal(cut.map(([, t]) => t).join(' '), 'यह उस डर और हिचक से, निपटने का एक तरीका है');
  assert.ok(cut[0][1].endsWith('से,'), cut[0][1]);
  assert.ok(cut.every(([, t]) => t.length > 0));
});

test('a sentence goes back onto its cues at its stop marks, words unchanged', () => {
  const [unit] = buildNaturalUnits(talk);
  const line = 'यह उस डर और हिचक से निपटने का ‖ एक तरीका है जो आपको होती है।';
  const { lines, paused } = cutUnit(unit, line);
  assert.equal(lines.length, 3);
  assert.ok(lines.every(Boolean));
  assert.equal(lines.join(' '), line.replace(' ‖', ''));
  // The stop falls between c2 and c3, so c3 starts with what came after the mark.
  assert.equal(lines[2], 'एक तरीका है जो आपको होती है।');
  assert.deepEqual(paused, [null, null, null]);
});

test('the English shows every line break, a long stop as ‖ and a run-on line end as ¦', () => {
  const [first] = buildNaturalUnits(talk);
  assert.deepEqual(first.breaks, ['¦', '‖']);
  assert.equal(first.markedText, 'This one way of ¦ handling ‖ the fear and the resistance that you have.');
});

test('a line with the same marks as the English is cut where the model put them', () => {
  const [unit] = buildNaturalUnits(talk);
  const { lines } = cutUnit(unit, 'यह उस डर और हिचक ¦ से निपटने का ‖ एक तरीका है जो आपको होती है।');
  assert.deepEqual(lines, ['यह उस डर और हिचक', 'से निपटने का', 'एक तरीका है जो आपको होती है।']);
  // Marks in another order fall back to the stop marks and speaking time.
  const fallback = cutUnit(unit, 'यह उस डर और हिचक ‖ से निपटने का ¦ एक तरीका है जो आपको होती है।');
  assert.ok(fallback.lines.every(Boolean));
  assert.ok(fallback.lines.every((l) => !/[‖¦]/.test(l)));
});

test('a line that lost its stop marks is cut by speaking time over all the cues', () => {
  const [unit] = buildNaturalUnits(talk);
  const { lines } = cutUnit(unit, 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।');
  assert.equal(lines.length, 3);
  assert.ok(lines.every(Boolean));
  assert.equal(lines.join(' '), 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।');
});

test('a stop inside one cue becomes a pause mark for the voice only', () => {
  const one = { ...cue('x', 'So I went there and sat.', 0, 4), words: [
    { text: 'So', start: 0, end: 0.2 }, { text: 'I', start: 0.25, end: 0.3 }, { text: 'went', start: 0.35, end: 0.6 }, { text: 'there', start: 0.65, end: 1 },
    { text: 'and', start: 2.5, end: 2.7 }, { text: 'sat.', start: 2.75, end: 3.2 },
  ] };
  const [unit] = buildNaturalUnits([one]);
  assert.equal(unit.pauses.length, 1);
  const { lines, paused } = cutUnit(unit, 'तो मैं वहाँ गया ‖ और बैठ गया।');
  assert.equal(lines[0], 'तो मैं वहाँ गया और बैठ गया।');
  assert.equal(paused[0], 'तो मैं वहाँ गया [pause 1.5s] और बैठ गया।');
});

test('a short breath inside a cue (0.3 s or more) is a stop too, so Sync can cut the dub there', () => {
  const one = { ...cue('y', 'But these are great beings and, uh, being here and', 0, 4), words: [
    { text: 'But', start: 0.3, end: 0.5 }, { text: 'these', start: 0.55, end: 0.8 }, { text: 'are', start: 0.85, end: 1 }, { text: 'great', start: 1.05, end: 1.4 },
    { text: 'beings', start: 1.45, end: 1.9 }, { text: 'and,', start: 1.95, end: 2.2 }, { text: 'uh,', start: 2.3, end: 2.6 },
    { text: 'being', start: 3.1, end: 3.4 }, { text: 'here', start: 3.45, end: 3.7 }, { text: 'and', start: 3.75, end: 4.06 },
  ] };
  const [unit] = buildNaturalUnits([one]);
  assert.deepEqual(unit.pauses.map((p) => +p.toFixed(1)), [0.5]);
  assert.equal(unit.markedText, 'But these are great beings and, uh, ‖ being here and');
  const { lines, paused } = cutUnit(unit, 'लेकिन ये महान विभूतियाँ हैं और, ‖ यहाँ आकर,');
  assert.equal(lines[0], 'लेकिन ये महान विभूतियाँ हैं और, यहाँ आकर,');
  assert.equal(paused[0], 'लेकिन ये महान विभूतियाँ हैं और, [pause 0.5s] यहाँ आकर,');
  // A gap under 0.3 s is no stop.
  const [smooth] = buildNaturalUnits([{ ...one, words: one.words.map((w, i) => (i >= 7 ? { ...w, start: w.start - 0.25, end: w.end - 0.25 } : w)) }]);
  assert.equal(smooth.pauses.length, 0);
});

test('split is kept only when it has the same words as natural', () => {
  assert.equal(readNaturalLine({ natural: 'एक दो तीन', split: 'एक ‖ दो तीन' }), 'एक ‖ दो तीन');
  assert.equal(readNaturalLine({ natural: 'एक दो तीन', split: 'एक ‖ चार तीन' }), 'एक दो तीन');
  // A plain bar between words is the model's mark, never part of the line (seen in Odia).
  assert.equal(readNaturalLine({ natural: 'ଆପଣ ବସନ୍ତି, | ମନ ଶାନ୍ତ ହୁଏ।' }), 'ଆପଣ ବସନ୍ତି, ¦ ମନ ଶାନ୍ତ ହୁଏ।');
  assert.equal(readNaturalLine({ natural: 'ଏକ || ଦୁଇ' }), 'ଏକ ‖ ଦୁଇ');
  assert.equal(readNaturalLine({ natural: '', split: 'एक ‖ दो' }), 'एक ‖ दो');
});

test('a wrong number of stop marks is an issue', () => {
  const [unit] = buildNaturalUnits(talk);
  const issues = naturalIssues([unit], new Map([[unit.id, 'यह एक तरीका है।']]));
  assert.ok(issues.some((i) => i.kind === 'pauses' && i.want === 1 && i.have === 0));
});

test('translateNatural writes whole sentences, checks them and cuts them back onto every cue', async () => {
  const calls = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    calls.push(prompt);
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      body = {
        sentences: [
          { id: 'n-1', natural: 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।', split: 'यह उस डर और हिचक से निपटने का ‖ एक तरीका है जो आपको होती है।' },
          { id: 'n-2', natural: 'दूसरा तरीका, कोई मंत्र आता हो।', split: 'दूसरा तरीका, कोई मंत्र आता हो।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) {
      body = { sentences: [{ ids: ['n-1'], problem: '', englishShaped: '' }, { ids: ['n-2'], problem: '', englishShaped: '' }] };
    } else {
      body = { translations: [] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.equal(out.translations.size, 5);
  assert.deepEqual(out.missingIds, []);
  // The model's cut left "निपटने का" (of dealing) waiting for its noun: the phrase goes on one line.
  assert.equal(out.translations.get('c3'), 'निपटने का एक तरीका है जो आपको होती है।');
  assert.equal(out.modelUsed, 'test-model');
  assert.equal(out.units.length, 2);
  // Timings never reach the model.
  assert.ok(calls.every((p) => !/90\.34|startTime|endTime/.test(p)));
});

test('the checks think at low effort and the fix call reads only the sentences it has to change', async () => {
  const calls = [];
  const generate = async ({ contents, effort }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      calls.push({ kind: 'write', effort });
      assert.ok(prompt.includes('never inside a pair joined by'));
      body = {
        sentences: [
          { id: 'n-1', natural: 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।', split: 'यह उस डर और हिचक से ¦ निपटने का ‖ एक तरीका है जो आपको होती है।' },
          { id: 'n-2', natural: 'दूसरा तरीका, कोई मंत्र आता हो।', split: 'दूसरा तरीका, ¦ कोई मंत्र आता हो।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) {
      calls.push({ kind: 'review', effort });
      body = { sentences: [{ ids: ['n-1'], problem: '', englishShaped: '' }, { ids: ['n-2'], problem: '"Another way" lost "is"', englishShaped: '' }] };
    } else if (isStopCheck(prompt)) {
      body = { falseStops: [] };
    } else {
      calls.push({ kind: 'fix', effort, prompt });
      body = { translations: [{ id: 'n-2', translatedText: 'दूसरा तरीका है, ¦ कोई मंत्र आता हो।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.equal(calls.find((c) => c.kind === 'review').effort, 'low');
  const fix = calls.find((c) => c.kind === 'fix');
  assert.equal(fix.effort, 'low');
  const sent = JSON.parse(fix.prompt.slice(fix.prompt.indexOf('CUES (JSON):') + 12, fix.prompt.indexOf('Respond with ONLY')));
  const listed = fix.prompt.slice(fix.prompt.indexOf('FIX THESE CUES'), fix.prompt.indexOf('RULES'));
  assert.ok(sent.some((row) => row.id === 'n-2'));
  assert.ok(sent.every((row) => listed.includes(`id ${row.id}`)), 'only flagged sentences are sent to the fix call');
  assert.equal(out.translations.get('c4'), 'दूसरा तरीका है,');
  // The fix call is told what "¦" means and sees it in the English too.
  assert.ok(fix.prompt.includes('A "¦" is where one subtitle line ends'));
  assert.ok(fix.prompt.includes('never inside a pair joined by'));
  assert.equal(sent.find((row) => row.id === 'n-2').english, 'Another way is ¦ you know some mantra.');
});

test('the glossary keeps only terms the talk says more than once', async () => {
  const { termsThatComeBack } = await import('./translation.js');
  const cues = [{ text: 'He feeds the ghosts every amavasya.' }, { text: 'Not one ghost came out, in a shrine like place.' }, { text: 'Amavasya after amavasya.' }];
  const kept = termsThatComeBack(
    [
      { english: 'ghost', translated: 'ভূত' },
      { english: 'Amavasya', translated: 'অমাবস্যা' },
      { english: 'shrine', translated: 'মাজার' },
    ],
    cues
  );
  assert.deepEqual(kept.map((t) => t.english), ['ghost', 'Amavasya']);
});

const requestedFastIds = (prompt) =>
  JSON.parse(prompt.match(/^Translate only these sentence IDs: (\[.*?\])\./m)[1]);

const answerFast = (translations) => ({ response: { text: JSON.stringify({ translations }) }, modelUsed: 'fake' });

test('Fast Translate sends the full sentence and the custom style in one request and maps it back to the cues', async () => {
  const cues = [
    cue('q1', 'It took me a while', 0, 1),
    cue('q2', 'to wrap my head around it.', 4.5, 5.5),
  ];
  const customPrompt = 'Use সহজ কথ্য বাংলা and address the audience as আপনি.';
  const prompts = [];
  const generate = async ({ contents }) => {
    prompts.push(contents.parts[0].text);
    return answerFast([{ id: 'n-1', translatedText: 'ব্যাপারটা বুঝতে ‖ আমার একটু সময় লেগেছিল।' }]);
  };
  const out = await translateNatural(cues, { sourceLanguage: 'English', targetLanguage: 'Bengali', customPrompt, generate, quick: true });
  assert.equal(prompts.length, 1);
  assert.ok(prompts[0].includes(customPrompt));
  assert.match(prompts[0], /Avoid word-for-word translation/);
  assert.match(prompts[0], /জীবন্ত সত্তা হিসেবে/);
  assert.match(prompts[0], /ওদের প্রতি পক্ষপাত/);
  assert.match(prompts[0], /It took me a while ‖ to wrap my head around it\./);
  assert.deepEqual(requestedFastIds(prompts[0]), ['n-1']);
  assert.deepEqual([...out.translations], [['q1', 'ব্যাপারটা বুঝতে'], ['q2', 'আমার একটু সময় লেগেছিল।']]);
  assert.deepEqual(out.missingIds, []);
});

test('each Fast Translate batch can see the other end of the talk and previews the finished sentences', async () => {
  const cues = Array.from({ length: 16 }, (_, i) => cue(`q${i + 1}`, `Sentence number ${i + 1} is here.`, i * 3, i * 3 + 2));
  const prompts = [];
  const events = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    // A short line is read by Fast's meaning check: here it finds nothing.
    if (prompt.includes('strict reviewer')) return { response: { text: JSON.stringify({ sentences: [] }) }, modelUsed: 'fake' };
    prompts.push(prompt);
    return answerFast(requestedFastIds(prompt).map((id) => ({ id, translatedText: 'তার কথা।' })));
  };
  const out = await translateNatural(cues, { targetLanguage: 'Bengali', generate, quick: true, onProgress: (event) => events.push(event) });
  assert.equal(prompts.length, 2);
  for (const prompt of prompts) {
    assert.match(prompt, /FULL SOURCE TRANSCRIPT/);
    assert.match(prompt, /Sentence number 1 is here\.[\s\S]*Sentence number 16 is here\./);
  }
  assert.equal(out.translations.size, cues.length);
  assert.equal(events.filter((event) => event.preview).length, 2);
});

test('Fast Translate gives every batch context from the beginning through the end of a long talk', async () => {
  const cues = Array.from({ length: 24 }, (_, i) => ({
    ...cue(`q${i + 1}`, `Part ${i + 1} ${'source '.repeat(430)}ends here.`, i * 3, i * 3 + 2),
    words: [],
    speaker: i === 23 ? 'Guest' : 'Host',
  }));
  const contextPrompts = [];
  const translationPrompts = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    if (prompt.includes('preparing the glossary')) {
      contextPrompts.push(prompt);
      const about = contextPrompts.length === 1 ? 'The host introduces a story.' : 'The guest explains the ending.';
      return { response: { text: JSON.stringify({ brief: { about } }) }, modelUsed: 'fake' };
    }
    if (prompt.includes('strict reviewer')) return { response: { text: JSON.stringify({ sentences: [] }) }, modelUsed: 'fake' };
    translationPrompts.push(prompt);
    return answerFast(requestedFastIds(prompt).map((id) => ({ id, translatedText: 'তার কথা।' })));
  };
  const out = await translateNatural(cues, { targetLanguage: 'Bengali', customPrompt: 'Use familiar address.', generate, quick: true });
  assert.equal(contextPrompts.length, 2);
  assert.ok(contextPrompts.every((prompt) => prompt.includes('Use familiar address.')));
  assert.match(contextPrompts[0], /Host: Part 1 source/);
  assert.match(contextPrompts[1], /Guest: Part 24 source/);
  assert.equal(translationPrompts.length, 2);
  for (const prompt of translationPrompts) {
    assert.match(prompt, /The host introduces a story\.[\s\S]*The guest explains the ending\./);
    assert.match(prompt, /SOURCE SENTENCES AND NEIGHBORS/);
  }
  assert.equal(out.translations.size, cues.length);
});

test('Fast Translate retries only missing IDs and keeps the already translated sentence', async () => {
  const cues = [cue('q1', 'I got it.', 0, 1), cue('q2', 'What comes next?', 2, 3)];
  const calls = [];
  const generate = async ({ contents }) => {
    const ids = requestedFastIds(contents.parts[0].text);
    calls.push(ids);
    return calls.length === 1
      ? answerFast([{ id: 'n-1', translatedText: 'বুঝতে পেরেছি।' }, { id: 'unknown', translatedText: 'ভুল।' }])
      : answerFast([{ id: 'n-1', translatedText: 'আগেরটা বদলে দিন।' }, { id: 'n-2', translatedText: 'এরপর কী?' }]);
  };
  const out = await translateNatural(cues, { targetLanguage: 'Bengali', generate, quick: true });
  assert.deepEqual(calls, [['n-1', 'n-2'], ['n-2']]);
  assert.deepEqual([...out.translations], [['q1', 'বুঝতে পেরেছি।'], ['q2', 'এরপর কী?']]);
});

test('Fast Translate checks a name mentioned once and retries only the sentence with the wrong spelling', async () => {
  const cues = Array.from({ length: 24 }, (_, i) => ({
    id: `q${i + 1}`, startTime: i * 3, endTime: i * 3 + 2, speaker: 'Host',
    text: `${i === 4 ? 'I visited Shivamogga. ' : ''}Part ${i + 1} ${'source '.repeat(100)}ends here.`,
  }));
  const writes = [];
  let contextPrompt;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    if (prompt.includes('preparing the glossary')) {
      contextPrompt = prompt;
      return {
        modelUsed: 'fake',
        response: { text: JSON.stringify({
          brief: { about: 'A trip.' },
          names: [{ english: 'Shivamogga', translated: 'शिवमोग्गा' }, { english: 'Mysuru', translated: 'मैसूरु' }],
        }) },
      };
    }
    const ids = requestedFastIds(prompt);
    writes.push({ ids, prompt });
    return answerFast(ids.map((id) => ({
      id,
      translatedText: id === 'n-5' ? (ids.length === 1 ? 'मैं शिवमोग्गा गया था।' : 'मैं शिवमंगल गया था।') : 'यह मेरी यात्रा थी।',
    })));
  };
  const out = await translateNatural(cues, { targetLanguage: 'Hindi', generate, quick: true });
  assert.match(contextPrompt, /uncommon names that occur only once/);
  assert.match(contextPrompt, /Nagalingam \(Na-ga-lin-gam\) is नागलिंगम/);
  assert.equal(writes.length, 3, 'two writing batches and one spelling retry');
  assert.ok(writes.every(({ prompt }) => prompt.includes('a path is a way')));
  const withName = writes.filter(({ prompt }) => prompt.includes('SOURCE NAMES FOR THESE SENTENCES'));
  assert.equal(withName.length, 2);
  assert.ok(withName.every(({ prompt }) => !prompt.includes('मैसूरु')));
  const retry = writes.find(({ ids }) => ids.length === 1);
  assert.deepEqual(retry.ids, ['n-5']);
  assert.match(retry.prompt, /FIX THESE SENTENCES.*"n-5".*"शिवमोग्गा"/);
  assert.equal(out.translations.get('q5'), 'मैं शिवमोग्गा गया था।');
  assert.equal(out.translations.size, cues.length);
});

test('Fast Translate retries a changed concept and a lost pun together, keeping the other sentences', async () => {
  const cues = [
    cue('q1', 'This is a spiritual path.', 0, 2),
    cue('q2', "It's not mobile, it is table.", 3, 5),
    cue('q3', 'It stays where it is.', 6, 8),
  ];
  const initial = ['यह साधना का समय है।', 'यह गतिशील नहीं, स्थिर है।', 'यह अपनी जगह रहता है।'];
  const fixed = ['यह साधना का मार्ग है।', 'यह मोबाइल नहीं, टेबल है।'];
  const writes = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    const ids = requestedFastIds(prompt);
    writes.push({ ids, prompt });
    const lines = writes.length === 1 ? initial : fixed;
    return answerFast(ids.map((id, i) => ({ id, translatedText: lines[i] })));
  };
  const out = await translateNatural(cues, { targetLanguage: 'Hindi', generate, quick: true });
  assert.deepEqual(writes.map(({ ids }) => ids), [['n-1', 'n-2', 'n-3'], ['n-1', 'n-2']]);
  assert.match(writes[1].prompt, /FIX THESE SENTENCES.*मार्ग.*मोबाइल and टेबल/);
  assert.deepEqual([...out.translations.values()], [...fixed, initial[2]]);
  assert.equal(out.found, 2);
  assert.equal(out.fixed, 2);
});

test('a "¦" inside a pair moves so the whole pair sits on one line, words unchanged', async () => {
  const { mendLineSplits } = await import('./naturalTranslation.js');
  // Malayalam marks "fear and resistance" on both words.
  assert.equal(
    mendLineSplits('അങ്ങനെ ചെയ്യുമ്പോഴുള്ള പേടിയും ¦ എതിർപ്പും മാറ്റാൻ ‖ ഇതൊരു വഴിയാണ്.'),
    'അങ്ങനെ ചെയ്യുമ്പോഴുള്ള ¦ പേടിയും എതിർപ്പും മാറ്റാൻ ‖ ഇതൊരു വഴിയാണ്.'
  );
  // A line never ends on "and".
  assert.equal(mendLineSplits('तुमची भीती आणि ¦ विरोध हाताळण्याचा मार्ग'), 'तुमची भीती ¦ आणि विरोध हाताळण्याचा मार्ग');
  // A "¦" between whole phrases stays, and a line keeps at least one word of its own.
  assert.equal(mendLineSplits('"ശിവ" എന്ന് പറഞ്ഞ് ¦ നടക്കുക.'), '"ശിവ" എന്ന് പറഞ്ഞ് ¦ നടക്കുക.');
  assert.equal(mendLineSplits('ഇതാണ് ‖ പേടിയും ¦ എതിർപ്പും.'), 'ഇതാണ് ‖ പേടിയും ¦ എതിർപ്പും.');
});

test('a whole sentence is sent back for length only from three syllables over', async () => {
  const { NATURAL_LONG_MIN } = await import('./naturalTranslation.js');
  assert.equal(NATURAL_LONG_MIN, 3);
  const unit = { id: 'n-1', text: 'Some god you believe in.', syllables: 7, pauses: [], cues: [] };
  const over = (n) => naturalIssues([unit], new Map([['n-1', `${Array(n).fill('का').join(' ')}।`]])).filter((i) => i.kind === 'long');
  assert.equal(over(9).length, 0, 'two over is left alone');
  assert.equal(over(10).length, 1, 'three over is fixed');
});

test('a fix the second read finds more wrong than before goes back to how it was written', async () => {
  let reviews = 0;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      body = {
        sentences: [
          { id: 'n-1', natural: 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।', split: 'यह उस डर और हिचक से ¦ निपटने का ‖ एक तरीका है जो आपको होती है।' },
          { id: 'n-2', natural: 'दूसरा तरीका, कोई मंत्र आता हो।', split: 'दूसरा तरीका, ¦ कोई मंत्र आता हो।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) {
      reviews += 1;
      body =
        reviews === 1
          ? { sentences: [{ ids: ['n-1'], problem: '"have" became "feel"', words: [{ english: 'have', translatedAs: 'feel', same: false }] }, { ids: ['n-2'], problem: '' }] }
          : { sentences: [{ ids: ['n-1'], problem: '"fear" and "have" are missing', words: [{ english: 'fear', translatedAs: '', same: false }, { english: 'have', translatedAs: '', same: false }] }, { ids: ['n-2'], problem: '' }] };
    } else {
      assert.ok(prompt.includes('never drops "gave"'), 'the fix keeps every word of a short sentence');
      assert.ok(prompt.includes('a dargah or a mazar'), 'the fix keeps the picture');
      body = { translations: [{ id: 'n-1', translatedText: 'यह उस हिचक से ¦ निपटने का ‖ एक तरीका है जो आपको होती है।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.equal(reviews, 2, 'the fixed batch is read a second time');
  assert.equal(out.reverted, 1);
  assert.equal(out.fixed, 0);
  assert.equal(out.translations.get('c1'), 'यह उस डर और हिचक से');
});

test('thorough (Full translate) checks at full effort, puts spoken words before length and fixes bookish words the review hears', async () => {
  const calls = [];
  const generate = async ({ contents, effort }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      calls.push({ kind: 'write', effort, prompt });
      body = {
        sentences: [
          { id: 'n-1', natural: 'এটা সেই ভয় আর বাধা সামলানোর একটা উপায় যা আপনার আছে।', split: 'এটা সেই ভয় আর বাধা ¦ সামলানোর ‖ একটা উপায় যা আপনার আছে।' },
          { id: 'n-2', natural: 'আরেকটা উপায়, কোনো মন্ত্র আবশ্যক।', split: 'আরেকটা উপায়, ¦ কোনো মন্ত্র আবশ্যক।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) {
      calls.push({ kind: 'review', effort, prompt });
      body = { sentences: [{ ids: ['n-1'], problem: '' }, { ids: ['n-2'], problem: '', bookish: [{ word: 'আবশ্যক', say: 'লাগে' }, { word: 'নেই-এমন', say: 'x' }] }] };
    } else if (isStopCheck(prompt)) {
      body = { falseStops: [] };
    } else {
      calls.push({ kind: 'fix', effort, prompt });
      body = { translations: [{ id: 'n-2', translatedText: 'আরেকটা উপায়, ¦ কোনো একটা মন্ত্র লাগে।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Bengali', voiceRate: 5.8, generate, thorough: true });
  const write = calls.find((c) => c.kind === 'write');
  assert.ok(write.prompt.includes('a little under is better than over, in everyday words'));
  assert.ok(write.prompt.includes('Every idea still has to be there'));
  const review = calls.find((c) => c.kind === 'review');
  // The app's own effort (Settings), whatever it is set to here or in CI.
  assert.equal(review.effort, reviewEffort());
  assert.ok(review.prompt.includes('"bookish"'));
  const fix = calls.find((c) => c.kind === 'fix');
  assert.equal(fix.effort, writeEffort());
  assert.match(fix.prompt, /"আবশ্যক" is a written, bookish word/);
  assert.ok(!fix.prompt.includes('নেই-এমন'), 'a word the line does not have is never sent');
  assert.equal(out.heard, 1);
  assert.equal(out.translations.get('c5'), 'কোনো একটা মন্ত্র লাগে।');
});

test('a fix that brings in a listed bookish word is not kept', async () => {
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      body = { sentences: [{ id: 'n-1', natural: 'এটা একটা উপায়।' }, { id: 'n-2', natural: 'আরেকটা উপায় মন্ত্র।' }], terms: [] };
    } else if (prompt.includes('strict reviewer')) {
      body = { sentences: [{ ids: ['n-1'], problem: '' }, { ids: ['n-2'], problem: '"you know" is missing' }] };
    } else {
      body = { translations: [{ id: 'n-2', translatedText: 'আরেকটা উপায় হইল মন্ত্র।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Bengali', voiceRate: 5.8, generate, thorough: true });
  assert.ok(![...out.translations.values()].some((line) => line.includes('হইল')));
});

test('Full carries on after a restart from the sentences it saved, and saves after every batch', async () => {
  const cues = Array.from({ length: 12 }, (_, i) => cue(`r${i + 1}`, `Sentence number ${i + 1} is here.`, i * 3, i * 3 + 2));
  const prompts = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    if (prompt.includes('INPUT SENTENCES')) {
      const ids = [...prompt.split('INPUT SENTENCES')[1].matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]);
      return { response: { text: JSON.stringify({ sentences: ids.map((id) => ({ id, natural: `নতুন ${id}।` })) }) }, modelUsed: 'fake' };
    }
    return { response: { text: JSON.stringify({ sentences: [], translations: [], terms: [] }) }, modelUsed: 'fake' };
  };
  const saved = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`n-${i + 1}`, `পুরোনো ${i + 1}।`]));
  const all = await translateNatural(cues, { targetLanguage: 'Bengali', generate, thorough: true, resumeFrom: { translations: saved, terms: [], brief: null, modelUsed: 'fake' } });
  assert.equal(prompts.length, 0, 'nothing is asked again when every sentence was saved');
  assert.equal(all.translations.get('r3'), 'পুরোনো 3।');

  const heard = [];
  const fresh = await translateNatural(cues, { targetLanguage: 'Bengali', generate, thorough: true, onBatchDone: (p) => heard.push(p.translations.size) });
  assert.equal(fresh.translations.size, 12);
  assert.ok(heard.length >= 2 && heard.at(-1) === 12, 'saved after every batch');
});

test('Full reviews the lines with their marks and sends a sentence with an idea in another line back', async () => {
  const calls = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      calls.push({ kind: 'write', prompt });
      body = {
        sentences: [
          { id: 'n-1', natural: 'এটা ভয় আর বাধা সামলানোর একটা উপায় যা আপনার আছে।', split: 'এটা ভয় আর বাধা ¦ সামলানোর ‖ একটা উপায় যা আপনার আছে।' },
          { id: 'n-2', natural: 'কোনো মন্ত্র জানা থাকলে, আরেকটা উপায়।', split: 'কোনো মন্ত্র জানা থাকলে, ¦ আরেকটা উপায়।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) {
      calls.push({ kind: 'review', prompt });
      body = { sentences: [{ ids: ['n-1'], problem: '', offLine: '' }, { ids: ['n-2'], problem: '', offLine: '"Another way" is said in the second piece' }] };
    } else if (isStopCheck(prompt)) {
      body = { falseStops: [] };
    } else {
      calls.push({ kind: 'fix', prompt });
      body = { translations: [{ id: 'n-2', translatedText: 'আরেকটা উপায়, ¦ কোনো মন্ত্র জানা থাকলে।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Bengali', voiceRate: 5.8, generate, thorough: true });
  assert.ok(calls.find((c) => c.kind === 'write').prompt.includes('keeps each idea in its own piece'));
  const review = calls.find((c) => c.kind === 'review').prompt;
  assert.ok(review.includes('"offLine"'));
  assert.ok(review.includes('Another way is ¦ you know some mantra.'), 'the review sees the English marks');
  assert.ok(review.includes('আরেকটা উপায়।"') || review.includes('¦ আরেকটা উপায়'), 'and the translation marks');
  assert.match(calls.find((c) => c.kind === 'fix').prompt, /do not line up with the English/);
  assert.equal(out.offline, 1);
  assert.equal(out.translations.get('c4'), 'আরেকটা উপায়,');
});

test('every sentence-first mode keeps one respect form per person', async () => {
  const { buildNaturalPrompt } = await import('./naturalTranslation.js');
  const prompt = buildNaturalPrompt({ batch: buildNaturalUnits(talk), targetLanguage: 'Bengali' });
  assert.ok(prompt.includes('A person keeps one respect form'));
  assert.ok(!prompt.includes('keeps each idea in its own piece'), 'the line-order rule is Full only');
});

test('Natural gives each marked phrase a budget, splitting a cue at its pause and adding spare time only at the end', async () => {
  const { buildNaturalPrompt, withRoomAfter } = await import('./naturalTranslation.js');
  const cues = [
    cue('a', 'My pen,', 0, 1, { syllables: 5 }),
    cue('b', 'my notebook.', 1, 3.5, {
      syllables: 10,
      words: [{ text: 'my', start: 1, end: 1.5 }, { text: 'notebook.', start: 2, end: 3.5 }],
    }),
    cue('c', 'Your bag.', 5, 6, { syllables: 5 }),
  ];
  const batch = withRoomAfter(buildNaturalUnits(cues), cues, () => 5);
  const prompt = buildNaturalPrompt({ batch, targetLanguage: 'Bengali' });
  const input = JSON.parse(prompt.split('INPUT SENTENCES (JSON):')[1].split('Respond with ONLY')[0]);
  assert.deepEqual(input[0].pieceSyllables, [5, 3, 8]);
  assert.equal(input[1].pieceSyllables, undefined);
  assert.match(prompt, /আমার কলম, আপনার খাতা/);
  const full = buildNaturalPrompt({ batch, targetLanguage: 'Bengali', spokenFirst: true });
  assert.doesNotMatch(full, /SPOKEN EDIT|pieceSyllables/);
  assert.match(full, /"natural":"<the sentence/);
});

test('Natural can return only the marked sentence, still reviews meaning and keeps all cue ids', async () => {
  const cues = [cue('a', 'My pen,', 0, 1), cue('b', 'my notebook.', 1, 2)];
  const prompts = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    const body = prompt.includes('INPUT SENTENCES')
      ? { sentences: [{ id: 'n-1', split: 'আমার কলম, ¦ খাতা।' }] }
      : { sentences: [{ ids: ['n-1'], words: [], problem: '', englishShaped: '' }] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
  };
  const out = await translateNatural(cues, { targetLanguage: 'Bengali', generate });
  assert.deepEqual([...out.translations], [['a', 'আমার কলম,'], ['b', 'খাতা।']]);
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts[0].split('INPUT SENTENCES (JSON):')[1], /"pieceSyllables"|"natural":/);
  assert.match(prompts[1], /strict reviewer/);
  assert.match(prompts[1], /Report only changed or missing words/);
});

test('Natural suggests sharing one owner without rewriting the original or joining across a pause', async () => {
  const { buildNaturalPrompt } = await import('./naturalTranslation.js');
  const inputFor = (text, spokenFirst = false) => {
    const batch = buildNaturalUnits([cue('s', text, 0, 4)]);
    const prompt = buildNaturalPrompt({ batch, targetLanguage: 'Tamil', spokenFirst });
    return JSON.parse(prompt.split('INPUT SENTENCES (JSON):')[1].split('Respond with ONLY')[0])[0];
  };
  const list = 'Our books, ¦ our pens, ¦ and our bags.';
  assert.deepEqual(inputFor(list).spokenLists, ['Our books, ¦ pens, ¦ and bags']);
  assert.equal(inputFor(list).english, list);
  assert.equal(inputFor(list, true).spokenLists, undefined);
  for (const text of ['My pen, your pen, my bag.', 'My pen, my pen, my pen!', 'My dog, ‖ my cat, my bird.']) {
    assert.equal(inputFor(text).spokenLists, undefined);
  }
});

test('Natural shares an aligned list owner in every dub language without changing the item words or marks', () => {
  const examples = {
    Assamese: 'আমাৰ ঘৰ, ¦ আমাৰ কাম, ¦ আমাৰ পৰিয়াল।',
    Bengali: 'আমাদের ঘর, ¦ আমাদের কাজ, ¦ আমাদের পরিবার।',
    Gujarati: 'આપણું ઘર, ¦ આપણું કામ, ¦ આપણો પરિવાર.',
    Hindi: 'हमारा घर, ¦ हमारी नौकरी, ¦ हमारे बच्चे।',
    Kannada: 'ನಮ್ಮ ಮನೆ, ¦ ನಮ್ಮ ಕೆಲಸ, ¦ ನಮ್ಮ ಕುಟುಂಬ.',
    Malayalam: 'നമ്മുടെ വീട്, ¦ നമ്മുടെ ജോലി, ¦ നമ്മുടെ കുടുംബം.',
    Marathi: 'आपलं घर, ¦ आपलं काम, ¦ आपली मुलं.',
    Nepali: 'हाम्रो घर, ¦ हाम्रो काम, ¦ हाम्रा बच्चाहरू।',
    Odia: 'ଆମ ଘର, ¦ ଆମ କାମ, ¦ ଆମ ପରିବାର।',
    Punjabi: 'ਸਾਡਾ ਘਰ, ¦ ਸਾਡੀ ਨੌਕਰੀ, ¦ ਸਾਡੇ ਬੱਚੇ।',
    Tamil: 'நம்ம வீடு, ¦ நம்ம வேலை, ¦ நம்ம குடும்பம்.',
    Telugu: 'మన ఇల్లు, ¦ మన పని, ¦ మన కుటుంబం.',
  };
  for (const [language, line] of Object.entries(examples)) {
    const source = 'Our house, ¦ our job, ¦ our family.';
    const result = shareListOwner(source, line, language);
    assert.equal(result, line.replace(/¦ \S+ /g, '¦ '), language);
    assert.equal(shareListOwner(source, result, language), result);
  }
  const line = examples.Bengali;
  assert.equal(shareListOwner('Our house, ¦ our job, ¦ our family.', 'আমাদের ঘর, ¦ কাজ, ¦ আমাদের পরিবার।', 'Bengali'), 'আমাদের ঘর, ¦ কাজ, ¦ পরিবার।');
  for (const source of ['Our house, ¦ my job, ¦ our family.', 'Our house, ‖ our job, ¦ our family.', 'Our house, ¦ our house, ¦ our house!']) {
    assert.equal(shareListOwner(source, line, 'Bengali'), line);
  }
  const mixed = 'మన ఇల్లు, ¦ మా పని, ¦ మన కుటుంబం.';
  assert.equal(shareListOwner('Our house, ¦ our job, ¦ our family.', mixed, 'Telugu'), mixed);
});

test('only Natural shares list owners and the original survives an incomplete review', async () => {
  const source = [cue('a', 'Our house,', 0, 1), cue('b', 'our job,', 1, 2), cue('c', 'our family.', 2, 4)];
  for (const [thorough, reviewed] of [[true, true], [false, false], [false, true]]) {
    const generate = async ({ contents }) => {
      const prompt = contents.parts[0].text;
      const body = prompt.includes('INPUT SENTENCES')
        ? { sentences: [{ id: 'n-1', split: 'আমাদের ঘর, ¦ আমাদের কাজ, ¦ আমাদের পরিবার।' }] }
        : { sentences: reviewed ? [{ ids: ['n-1'], problem: '' }] : [] };
      return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
    };
    const result = await translateNatural(source, { targetLanguage: 'Bengali', thorough, generate });
    assert.equal(result.translations.get('b'), !thorough && reviewed ? 'কাজ,' : 'আমাদের কাজ,');
  }
});

test('Natural accepts an echo fix only after a clear second review and leaves unflagged sentences untouched', async () => {
  const source = [cue('a', 'My book, my pen, my bag.', 0, 4), cue('b', 'I read.', 5, 7)];
  const draft = 'আমার বই, আমার কলম, আমার ব্যাগ।';
  const shorter = 'আমার বই, কলম, ব্যাগ।';
  for (const status of ['clear', 'missing', 'meaning', 'repeated']) {
    let reviews = 0;
    const generate = async ({ contents }) => {
      const prompt = contents.parts[0].text;
      let body;
      if (isStopCheck(prompt)) body = { falseStops: [] };
      else if (prompt.includes('INPUT SENTENCES')) body = { sentences: [{ id: 'n-1', split: draft }, { id: 'n-2', split: 'আমি পড়ি।' }] };
      else if (prompt.includes('strict reviewer')) {
        const first = ++reviews === 1;
        body = { sentences: !first && status === 'missing' ? [] : [{
          ids: ['n-1'], repetition: first || status === 'repeated' ? 'আমার' : '',
          problem: !first && status === 'meaning' ? 'lost bag' : '',
        }] };
      } else {
        assert.match(prompt, /remove this needless echo/);
        body = { translations: [{ id: 'n-1', translatedText: shorter }, { id: 'n-2', translatedText: 'অন্য কথা।' }] };
      }
      return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
    };
    const result = await translateNatural(source, { targetLanguage: 'Bengali', generate });
    assert.equal(reviews, 2);
    assert.equal(result.translations.get('a'), status === 'clear' ? shorter : draft);
    assert.equal(result.translations.get('b'), 'আমি পড়ি।');
  }
});

test('a line that lost its "not" is sent back from code, and a fix that loses one is never kept', async () => {
  const neg = [cue('c1', 'You do not need a mantra.', 0, 2)];
  let fixes = 0;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) body = { sentences: [{ id: 'n-1', natural: 'आपको एक मंत्र चाहिए।', split: 'आपको एक मंत्र चाहिए।' }], terms: [] };
    else if (prompt.includes('strict reviewer')) body = { sentences: [{ ids: ['n-1'], problem: '' }] };
    else {
      fixes += 1;
      assert.ok(prompt.includes('lost it, so it now says the opposite'), 'the fix hears what code found');
      body = { translations: [{ id: 'n-1', translatedText: 'आपको मंत्र की ज़रूरत नहीं है।' }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(neg, { targetLanguage: 'Hindi', generate });
  assert.equal(fixes, 1);
  assert.equal(out.translations.get('c1'), 'आपको मंत्र की जरूरत नहीं है।');
});

test('a line that runs long takes the shortest offered wording that keeps everything', async () => {
  const long = [cue('c1', 'Some god you believe in.', 0, 1.2)];
  let fixPrompt = '';
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) body = { sentences: [{ id: 'n-1', natural: 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।', split: 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।' }], terms: [] };
    else if (prompt.includes('strict reviewer')) body = { sentences: [{ ids: ['n-1'], problem: '' }] };
    else {
      fixPrompt = prompt;
      body = { translations: [{ id: 'n-1', translatedText: 'कोई भगवान जिस पर आप भरोसा करते हैं।', options: ['कोई भगवान जिसे आप मानते हैं।', 'भगवान, मानते नहीं।'] }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(long, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.ok(fixPrompt.includes('"options"'), 'a long line is asked for other wordings');
  assert.equal(out.translations.get('c1'), 'कोई भगवान जिसे आप मानते हैं।', 'the wording that added a "not" is never taken');
});

/** One long line, the fixes it gets in turn, and what each read of it says; the first read finds nothing. */
const longLineRun = async (fixes, reads, options = {}) => {
  const written = 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।';
  const fixPrompts = [];
  let reviews = 0;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) body = { sentences: [{ id: 'n-1', natural: written, split: written }], terms: [] };
    else if (prompt.includes('strict reviewer')) {
      const lost = reads[reviews++ - 1];
      body = { sentences: [{ ids: ['n-1'], problem: lost ? `"${lost}" is missing` : '', ...(lost && { words: [{ english: lost, translatedAs: '', same: false }] }) }] };
    } else {
      fixPrompts.push(prompt);
      body = { translations: [{ id: 'n-1', translatedText: fixes[fixPrompts.length - 1] }] };
    }
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural([cue('c1', 'Some god you believe in.', 0, 1.2)], { targetLanguage: 'Hindi', voiceRate: 5.8, generate, ...options });
  return { out, line: out.translations.get('c1'), written, fixPrompts };
};

test('a line still too long after its fix is sent back once more, and no more than that', async () => {
  const better = await longLineRun(['कोई ऐसा भगवान जिस पर आप भरोसा करते हैं।', 'कोई भगवान जिसे आप मानते हैं।'], ['', '']);
  assert.equal(better.fixPrompts.length, 2);
  assert.ok(better.fixPrompts[1].includes('still too long'));
  assert.equal(better.line, 'कोई भगवान जिसे आप मानते हैं।');
  assert.equal(better.out.fixed, 1, 'one line, however often it was fixed');

  const stuck = await longLineRun(['कोई ऐसा भगवान जिस पर आप भरोसा करते हैं।', 'कोई ऐसा भगवान जिस पर आप भरोसा करते हैं।'], ['']);
  assert.equal(stuck.fixPrompts.length, 2);
  assert.equal(stuck.line, 'कोई ऐसा भगवान जिस पर आप भरोसा करते हैं।');
});

test('a second try that loses meaning is not kept, and hears what the first one lost', async () => {
  const { line, written, fixPrompts, out } = await longLineRun(['कोई भरोसा।', 'कोई भगवान।'], ['god', 'believe']);
  assert.ok(fixPrompts[1].includes('कोई भरोसा।') && fixPrompts[1].includes('"god" is missing'));
  assert.equal(line, written);
  assert.equal(out.reverted, 2);
});

test('with no pace at all nothing is sent back for its length', async () => {
  const { fixPrompts, line, written } = await longLineRun([], [], { voiceRate: undefined });
  assert.equal(fixPrompts.length, 0);
  assert.equal(line, written);
});

test('a fix made only for length is not kept when no second read can check it', async () => {
  const long = [cue('c1', 'Some god you believe in.', 0, 1.2)];
  let reviews = 0;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    if (prompt.includes('strict reviewer')) {
      reviews += 1;
      if (reviews > 1) throw new Error('model down');
      return { response: { text: JSON.stringify({ sentences: [{ ids: ['n-1'], problem: '' }] }) }, modelUsed: 'test-model' };
    }
    const body = prompt.includes('INPUT SENTENCES')
      ? { sentences: [{ id: 'n-1', natural: 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।', split: 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।' }], terms: [] }
      : { translations: [{ id: 'n-1', translatedText: 'कोई भगवान।' }] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(long, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.equal(out.reverted, 1);
  assert.equal(out.translations.get('c1'), 'कोई ऐसा भगवान जिस पर आप पूरी तरह से भरोसा करते हैं।');
});

test('Fast reads only lines shorter than their English, and keeps a rewrite only when it lost less', async () => {
  const cues = [cue('q1', 'Some god you believe in deeply.', 0, 2), cue('q2', 'Most people run every single day.', 3, 5)];
  const reviewed = [];
  let reviews = 0;
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    if (prompt.includes('strict reviewer')) {
      reviews += 1;
      reviewed.push(prompt);
      const body = reviews === 1
        ? { sentences: [{ ids: ['n-1'], problem: '', words: [{ english: 'believe', translatedAs: '', same: false }] }] }
        : { sentences: [{ ids: ['n-1'], problem: '' }] };
      return { response: { text: JSON.stringify(body) }, modelUsed: 'fake' };
    }
    const ids = requestedFastIds(prompt);
    if (prompt.includes('FIX THESE SENTENCES')) return answerFast([{ id: 'n-1', translatedText: 'कोई भगवान जिसे आप दिल से मानते हैं।' }]);
    return answerFast(ids.map((id) => ({ id, translatedText: id === 'n-1' ? 'कोई भगवान।' : 'ज़्यादातर लोग हर एक दिन बस भागते रहते हैं।' })));
  };
  const out = await translateNatural(cues, { targetLanguage: 'Hindi', generate, quick: true });
  assert.equal(reviews, 2);
  assert.ok(!reviewed[0].includes('Most people'), 'a line longer than its English is not read');
  assert.equal(out.translations.get('q1'), 'कोई भगवान जिसे आप दिल से मानते हैं।');
});

test('a saved term list is used as it is and the talk is not read for terms again', async () => {
  const many = Array.from({ length: 12 }, (_, i) => cue(`s${i + 1}`, `Sadhana is the way number ${i + 1}.`, i * 3, i * 3 + 2));
  const prompts = [];
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      const ids = [...prompt.matchAll(/"id":\s*"(n-\d+)"/g)].map((m) => m[1]);
      body = { sentences: ids.map((id) => ({ id, natural: 'साधना ही रास्ता है, बिल्कुल यही रास्ता है।', split: 'साधना ही रास्ता है, बिल्कुल यही रास्ता है।' })), terms: [] };
    } else if (prompt.includes('strict reviewer')) body = { sentences: [] };
    else body = { translations: [] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(many, { targetLanguage: 'Hindi', generate, savedTerms: { terms: [{ english: 'sadhana', translated: 'साधना' }], brief: { about: 'A talk on sadhana.' } } });
  assert.ok(!prompts.some((p) => p.includes('preparing the glossary')), 'no glossary call');
  assert.ok(prompts.filter((p) => p.includes('INPUT SENTENCES')).every((p) => p.includes('साधना')), 'every batch gets the saved terms');
  assert.equal(out.terms[0].translated, 'साधना');
});

test('a meaning problem no kept fix cleared comes back as a doubt on its cues', async () => {
  const generate = async ({ contents }) => {
    const prompt = contents.parts[0].text;
    let body;
    if (prompt.includes('INPUT SENTENCES')) {
      body = {
        sentences: [
          { id: 'n-1', natural: 'यह उस डर और हिचक से निपटने का एक तरीका है जो आपको होती है।', split: 'यह उस डर और हिचक से ¦ निपटने का ‖ एक तरीका है जो आपको होती है।' },
          { id: 'n-2', natural: 'दूसरा तरीका, कोई मंत्र आता हो।', split: 'दूसरा तरीका, ¦ कोई मंत्र आता हो।' },
        ],
        terms: [],
      };
    } else if (prompt.includes('strict reviewer')) body = { sentences: [{ ids: ['n-1'], problem: '' }, { ids: ['n-2'], problem: '"some" is missing', words: [{ english: 'some', translatedAs: '', same: false }] }] };
    else body = { translations: [] };
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  const out = await translateNatural(talk, { targetLanguage: 'Hindi', voiceRate: 5.8, generate });
  assert.equal(out.doubts.length, 1);
  assert.deepEqual(out.doubts[0].cueIds, ['c4', 'c5']);
  assert.match(out.doubts[0].problem, /some/);
});

test('a sentence is sized for the silence after it that Sync lets a line run into, up to 0.3 s', async () => {
  const { withRoomAfter, ROOM_AFTER_SECONDS, BREATH_SECONDS } = await import('./naturalTranslation.js');
  assert.equal(ROOM_AFTER_SECONDS, 0.3);
  assert.equal(BREATH_SECONDS, 0.15);
  const cues = [{ id: 'a', startTime: 0, endTime: 2, syllables: 10 }, { id: 'b', startTime: 2.08, endTime: 4, syllables: 10 }, { id: 'c', startTime: 6, endTime: 7, syllables: 5 }];
  const units = cues.map((c, i) => ({ id: `n-${i + 1}`, cues: [c], syllables: c.syllables }));
  const out = withRoomAfter(units, cues, () => 5);
  assert.deepEqual(out.map((u) => u.syllables), [10, 11, 5], 'a 0.08 s gap adds nothing, a long one 0.3 s at 5/s, the last line nothing');
  const over = [{ id: 'a', startTime: 0, endTime: 2, syllables: 10 }, { id: 'b', startTime: 1.5, endTime: 3, syllables: 8 }, { id: 'c', startTime: 3.4, endTime: 5, syllables: 8 }];
  const talking = withRoomAfter(over.map((c, i) => ({ id: `n-${i + 1}`, cues: [c], syllables: c.syllables })), over, () => 6);
  assert.deepEqual(talking.map((u) => u.syllables), [10, 9, 8], 'no room where the next speaker already talks; a breath is kept before the next line');
});

test('a tight line is asked to stay in its time and to keep every idea, in every mode', async () => {
  const { buildNaturalPrompt, buildNaturalUnits } = await import('./naturalTranslation.js');
  const batch = buildNaturalUnits([{ id: '1', text: 'Only because you are attached to this body.', startTime: 0, endTime: 3, speaker: 'A', syllables: 14 }]);
  for (const spokenFirst of [false, true]) {
    const prompt = buildNaturalPrompt({ batch, targetLanguage: 'Kannada', spokenFirst });
    assert.ok(prompt.includes('a little under is better than over'));
    assert.ok(prompt.includes('Every idea still has to be there'));
    assert.ok(!prompt.includes('syllable or two over'));
  }
});

test('the silence after a line counts for it, but not when only some of the lines are translated', async () => {
  const cues = [cue('c1', 'Some god you believe in.', 0, 2), cue('c2', 'He never came back.', 6, 8)];
  const sizes = async (options) => {
    let asked = [];
    const generate = async ({ contents }) => {
      const prompt = contents.parts[0].text;
      if (prompt.includes('INPUT SENTENCES')) asked = [...prompt.split('INPUT SENTENCES')[1].matchAll(/"syllables":\s*(\d+)/g)].map((m) => Number(m[1]));
      return { response: { text: JSON.stringify({ sentences: [{ id: 'n-1', natural: 'कोई भगवान जिसे आप मानते हैं।' }, { id: 'n-2', natural: 'वो कभी वापस नहीं आया।' }], translations: [], terms: [] }) }, modelUsed: 'test-model' };
    };
    await translateNatural(cues, { targetLanguage: 'Hindi', voiceRate: 6, generate, ...options });
    return asked;
  };
  const whole = await sizes({});
  const some = await sizes({ partial: true });
  assert.equal(whole.length, 2);
  assert.equal(whole[0], some[0] + 1);
  assert.equal(whole[1], some[1]);
});

/** A model that answers each kind of call from `answers`, and keeps every prompt by kind. */
const byKind = (answers) => {
  const seen = { write: [], review: [], fix: [], pick: [] };
  const generate = async ({ contents, generationConfig }) => {
    const prompt = contents.parts[0].text;
    const kind = prompt.includes('INPUT SENTENCES') ? 'write' : prompt.includes('strict reviewer') ? 'review' : prompt.includes('dubbing editor') ? 'pick' : 'fix';
    seen[kind].push(prompt);
    const answer = answers[kind];
    const body = typeof answer === 'function' ? answer(prompt, seen[kind].length, generationConfig) : answer;
    return { response: { text: JSON.stringify(body) }, modelUsed: 'test-model' };
  };
  return { generate, seen };
};
/** The number an editor's prompt gave a version. */
const numberOf = (prompt, line) => Number(prompt.match(new RegExp(`"(\\d)": "${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`))[1]);

test('two drafts only when asked for; the picked one is voiced, and one that lost a "not" is never a choice', async () => {
  const neg = [cue('c1', 'You do not need a mantra.', 0, 3), cue('c2', 'He looked at me as if I had lost my mind.', 4, 8)];
  const first = { 'n-1': 'आपको मंत्र की जरूरत नहीं है।', 'n-2': 'उसने मुझे ऐसे देखा जैसे मेरा मन खो गया हो।' };
  const second = { 'n-1': 'आपको एक मंत्र तो चाहिए।', 'n-2': 'वो मुझे ऐसे देखने लगा जैसे मैं पागल हो गया हूँ।' };
  const answers = {
    write: (prompt) => ({ sentences: Object.entries(prompt.includes('Another writer') ? second : first).map(([id, natural]) => ({ id, natural, split: natural })), terms: [] }),
    review: { sentences: [{ ids: ['n-1'], problem: '' }, { ids: ['n-2'], problem: '' }] },
    fix: { translations: [] },
    pick: (prompt) => ({ picks: [{ id: 'n-2', versions: [{ n: numberOf(prompt, second['n-2']), says: 'as if mad', exact: true }], best: numberOf(prompt, second['n-2']) }] }),
  };
  const off = byKind(answers);
  const plain = await translateNatural(neg, { targetLanguage: 'Hindi', generate: off.generate });
  assert.equal(off.seen.write.length, 1);
  assert.equal(off.seen.pick.length, 0);
  assert.equal(plain.translations.get('c2'), first['n-2']);
  const on = byKind(answers);
  const out = await translateNatural(neg, { targetLanguage: 'Hindi', generate: on.generate, secondDraft: true });
  assert.equal(on.seen.write.length, 2);
  assert.ok(!on.seen.pick[0].includes(second['n-1']), 'the draft without its "not" is not offered');
  assert.equal(out.translations.get('c1'), first['n-1']);
  assert.equal(out.translations.get('c2'), second['n-2']);
  assert.equal(out.chosen, 1);
});

test('a sentence crowded on one line gives words to its other lines, at the end of a phrase', () => {
  const cues = [
    { id: 'a', startTime: 0, endTime: 5.6, speaker: 'A', text: 'beings were expected to take part in keeping the cosmic harmony', syllables: 30 },
    { id: 'b', startTime: 6, endTime: 9.5, speaker: 'A', text: 'within oneself and in the world around them.', syllables: 20 },
  ];
  const [unit] = buildNaturalUnits(cues);
  const cut = { lines: ['इंसानों से अपेक्षा की जाती थी', 'कि वो अपने भीतर और आसपास की दुनिया में इस ब्रह्मांडीय संतुलन को बनाए रखने में योगदान दें।'], paused: [null, null] };
  const even = evenOut(unit, cut, { rate: 5.9, language: 'Hindi', nextStart: 10 });
  assert.deepEqual(even.lines, ['इंसानों से अपेक्षा की जाती थी कि वो अपने भीतर और आसपास की दुनिया में', 'इस ब्रह्मांडीय संतुलन को बनाए रखने में योगदान दें।']);
  assert.equal(even.lines.join(' '), cut.lines.join(' '));
  // Nothing to gain, no voice pace, or a pause mark inside a line: left as the model put it.
  assert.equal(evenOut(unit, cut, { rate: 12, language: 'Hindi', nextStart: 10 }), cut);
  assert.equal(evenOut(unit, cut, { rate: null, language: 'Hindi', nextStart: 10 }), cut);
  const marked = { ...cut, paused: [null, 'कि वो अपने भीतर [pause 0.5s] और आसपास की दुनिया में इस ब्रह्मांडीय संतुलन को बनाए रखने में योगदान दें।'] };
  assert.equal(evenOut(unit, marked, { rate: 5.9, language: 'Hindi', nextStart: 10 }), marked);
});

test('Flow writes the sentence without its stops, then places them in the finished words', async () => {
  const cues = [cue('c1', 'You', 0, 0.4), cue('c2', 'must look', 1.1, 1.9), cue('c3', 'within yourself.', 2.6, 4)];
  const prompts = [];
  const flow = (bodies) => async ({ contents }) => {
    const prompt = contents.parts[0].text;
    prompts.push(prompt);
    const kind = prompt.includes('INPUT SENTENCES') ? 'write' : prompt.includes('strict reviewer') ? 'review' : prompt.includes('Find where in it') ? 'places' : prompt.includes('was a thought torn') ? 'torn' : 'other';
    return { response: { text: JSON.stringify(bodies[kind] ?? {}) }, modelUsed: 'm' };
  };
  const bodies = {
    // A mark the writer was told not to use is taken out, not counted as wrong.
    write: { sentences: [{ id: 'n-1', natural: 'आपको अपने भीतर ‖ देखना ही होगा।' }], terms: [] },
    review: { sentences: [{ ids: ['n-1'], problem: '', words: [] }] },
    places: { lines: [{ id: 'n-1', marked: 'आपको ‖1 अपने भीतर ‖2 देखना ही होगा।', stress: [1], search: [] }] },
    torn: { lines: [{ id: 'n-1', torn: [] }] },
  };
  const out = await translateNatural(cues, { targetLanguage: 'Hindi', voiceRate: 5.8, generate: flow(bodies), pausesAfter: true });
  assert.deepEqual([...out.translations.values()], ['आपको', 'अपने भीतर', 'देखना ही होगा।']);
  assert.deepEqual([out.leftOut, out.doubts.filter((d) => d.kind === 'pause')], [[], []]);
  const [draft] = prompts.filter((p) => p.includes('INPUT SENTENCES'));
  const input = draft.split('INPUT SENTENCES (JSON):')[1];
  assert.match(input, /"english":"You must look within yourself\."/);
  assert.doesNotMatch(input, /partSyllables|pieceSyllables|"pauses"/);
  assert.doesNotMatch(draft, /place exactly the same sequence|before placing any marks/);
  assert.ok(!prompts.some((p) => p.includes('"kind":"pauses"')) && !prompts.some((p) => /where the speaker stops\) and the line has/.test(p)), 'no fix is asked for a stop count');
  assert.ok(prompts.every((p) => !/startTime|endTime/.test(p)), 'no time reaches the model');
  // Natural's own prompt is as it was.
  prompts.length = 0;
  await translateNatural(cues, { targetLanguage: 'Hindi', voiceRate: 5.8, generate: flow(bodies) });
  assert.match(prompts.find((p) => p.includes('INPUT SENTENCES')), /You ‖ must look ‖ within yourself\./);
  assert.ok(!prompts.some((p) => p.includes('Find where in it')));
});

test('Flow says which cues kept no pause and where a cue ends inside a thought, and a failed placing never loses the translation', async () => {
  // "if you ‖ do it" pauses inside the first cue; the second cue is another line of the same sentence.
  const first = cue('c1', 'if you do it', 0, 2);
  first.words = [['if', 0, 0.3], ['you', 0.35, 0.6], ['do', 1.2, 1.5], ['it', 1.55, 2]].map(([text, start, end]) => ({ text, start, end }));
  const cues = [first, cue('c2', 'it works.', 2.7, 3.6)];
  const said = 'ऐसा करने से फल मिलता है।';
  const flow = (places, torn) => async ({ contents }) => {
    const prompt = contents.parts[0].text;
    if (prompt.includes('Find where in it') && !places) throw new Error('busy');
    const body = prompt.includes('INPUT SENTENCES') ? { sentences: [{ id: 'n-1', natural: said }], terms: [] }
      : prompt.includes('strict reviewer') ? { sentences: [{ ids: ['n-1'], problem: '', words: [] }] }
      : prompt.includes('Find where in it') ? { lines: [{ id: 'n-1', ...places }] }
      : prompt.includes('was a thought torn') ? { lines: [{ id: 'n-1', torn }] } : {};
    return { response: { text: JSON.stringify(body) }, modelUsed: 'm' };
  };
  const run = (places, torn) => translateNatural(cues, { targetLanguage: 'Hindi', voiceRate: 5.8, generate: flow(places, torn), pausesAfter: true });
  const out = await run({ marked: 'ऐसा करने से ‖2 फल मिलता है।', stress: [], search: [] }, [2]);
  assert.deepEqual([...out.translations.values()], ['ऐसा करने से', 'फल मिलता है।']);
  assert.equal(out.pausedTexts.size, 0);
  assert.deepEqual(out.leftOut, [{ cueId: 'c1', searching: false }]);
  assert.deepEqual(out.doubts.filter((d) => d.kind === 'pause').map((d) => d.cueIds), [['c1']]);
  const failed = await run(null, []);
  assert.equal([...failed.translations.values()].join(' '), said);
  assert.deepEqual([failed.missingIds, failed.leftOut], [[], []], 'left for Mark pauses, not called placeless');
});

test('evening out a Flow line never carries a word over a stop', () => {
  const soft = [cue('a', 'we go on', 0, 1), cue('b', 'and on and on we go.', 1.1, 4)];
  const hard = [cue('a', 'we go on', 0, 1), cue('b', 'and on and on we go.', 1.6, 4.5)];
  const cut = { lines: ['हम चलते रहते हैं, और फिर भी हम', 'चलते हैं।'], paused: [null, null] };
  const options = { rate: 5, language: 'Hindi' };
  const [unitSoft] = buildNaturalUnits(soft);
  const [unitHard] = buildNaturalUnits(hard);
  assert.notDeepEqual(evenOut(unitHard, cut, options).lines, cut.lines, 'evening out would move words here');
  assert.deepEqual(evenOutBetweenStops(unitHard, cut, options).lines, cut.lines);
  assert.deepEqual(evenOutBetweenStops(unitSoft, cut, options).lines, evenOut(unitSoft, cut, options).lines);
});

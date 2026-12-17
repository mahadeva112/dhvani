import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeScript, joinTokens, resolveBoundaries, alignScript, closeSentence, groupByLines, snapToLineEnds, checkPreservation, findCollapsed } from './scriptAlign.js';

const words = (n, prefix = 'w') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const cuesOf = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, text: `English cue ${i}` }));

/** Every word of the script, in order, exactly once. */
const assertWholeScript = (result, script) => {
  const placed = result.cues.map((c) => c.text).filter(Boolean).join(' ').split(/\s+/);
  assert.deepEqual(placed, script.split(/\s+/));
};

test('tokens keep line breaks and rejoin without them', () => {
  const tokens = tokenizeScript('नमस्ते दोस्तों,\nआज हम  बात करेंगे।');
  assert.deepEqual(tokens.map((t) => t.text), ['नमस्ते', 'दोस्तों,', 'आज', 'हम', 'बात', 'करेंगे।']);
  assert.equal(tokens[1].sep, '\n');
  assert.equal(joinTokens(tokens), 'नमस्ते दोस्तों, आज हम बात करेंगे।');
});

test('a pause typed with no spaces is a cut between words, and rejoins exactly as typed', () => {
  const typed = 'अस्तित्व में हर जीवित चीज़ के प्रति,...तब...हर दिन। है ना?...हाँ। क्या ?...अब,...आपको ये पता';
  const tokens = tokenizeScript(typed);
  assert.deepEqual(tokens.map((t) => t.text), [
    'अस्तित्व', 'में', 'हर', 'जीवित', 'चीज़', 'के', 'प्रति,...', 'तब...', 'हर', 'दिन।',
    'है', 'ना?...', 'हाँ।', 'क्या', '?...', 'अब,...', 'आपको', 'ये', 'पता',
  ]);
  assert.equal(joinTokens(tokens), typed);
  // A pause at the end of a word, or before one, or with spaces, stays as it was.
  assert.deepEqual(tokenizeScript('हर सेल... इस ...अब हाँ…').map((t) => t.text), ['हर', 'सेल...', 'इस', '...अब', 'हाँ…']);
});

test('a cue can end right after a pause typed with no spaces, so the next word starts the next cue', async () => {
  // From a pasted Hindi script (SaR6): "हर" was said after the pause, with "दिन".
  const script = 'अस्तित्व में हर जीवित चीज़ के प्रति,...तब...हर दिन लोग मरते रहते हैं।';
  const cues = [
    { id: '81', text: 'is alive in the existence,' },
    { id: '82', text: 'then' },
    { id: '83', text: 'every day people keep dying.' },
  ];
  const callModel = async (prompt) => {
    if (/firstCue/.test(prompt) && !/numbered \{/.test(prompt)) return { firstCue: 1, lastCue: 3 };
    assert.match(prompt, /\{6\}प्रति,\.\.\. \{7\}तब\.\.\. \{8\}हर \{9\}दिन/, 'each piece is numbered on its own');
    return { cues: [{ n: 1, last: 6, fit: 'full' }, { n: 2, last: 7, fit: 'full' }, { n: 3, last: 13, fit: 'full' }] };
  };
  const result = await alignScript(cues, script, { callModel, targetLanguage: 'Hindi' });
  assert.deepEqual(result.cues.map((c) => c.text), ['अस्तित्व में हर जीवित चीज़ के प्रति,...', 'तब...', 'हर दिन लोग मरते रहते हैं।']);
});

test('a long run with no spaces is cut into words and rejoined without adding any', () => {
  const run = '今日はとても良い天気ですね私たちは公園に行きます。';
  const tokens = tokenizeScript(run);
  assert.ok(tokens.length > 1);
  assert.equal(joinTokens(tokens), run);
});

test('consistent answers are used as given', () => {
  const { ends, estimated } = resolveBoundaries({
    answers: [2, 5, 9],
    weights: [1, 1, 1],
    start: 0,
    stop: 10,
    final: true,
    rate: 1,
  });
  assert.deepEqual(ends, [3, 6, 10]);
  assert.deepEqual(estimated, [false, false, false]);
});

test('an answer that goes backwards is dropped and its cue is spread by weight', () => {
  const { ends, estimated } = resolveBoundaries({
    answers: [3, 1, 7, 11],
    weights: [1, 1, 1, 1],
    start: 0,
    stop: 12,
    final: true,
    rate: 1,
  });
  assert.deepEqual(ends, [4, 6, 8, 12]);
  assert.deepEqual(estimated, [false, true, false, false]);
});

test('null means empty, and the last cue of the final window closes the script', () => {
  const { ends, estimated } = resolveBoundaries({
    answers: [4, null, 6],
    weights: [5, 5, 5],
    start: 0,
    stop: 10,
    final: true,
    rate: 1,
  });
  assert.deepEqual(ends, [5, 5, 10]);
  // The model stopped short of the end, so the last cue is flagged.
  assert.deepEqual(estimated, [false, false, true]);
});

test('with no answers at all the words are shared by weight and flagged', () => {
  const { ends, estimated } = resolveBoundaries({
    answers: [undefined, undefined, undefined],
    weights: [1, 2, 1],
    start: 10,
    stop: 30,
    final: true,
    rate: 1,
  });
  assert.deepEqual(ends, [15, 25, 30]);
  assert.deepEqual(estimated, [true, true, true]);
});

test('a perfect model places every cue exactly, across many windows', async () => {
  const n = 130;
  const perCue = 7;
  const script = words(n * perCue).join(' ');
  const cues = cuesOf(n);
  let calls = 0;
  const callModel = async (prompt) => {
    if (isLocate(prompt)) return { firstCue: 1, lastCue: n };
    calls += 1;
    const [, first] = prompt.match(/numbered \{(\d+)\}/);
    const start = Number(first);
    const cueLines = prompt.split('ENGLISH CUES\n')[1].split('\n\n')[0].split('\n');
    const firstCue = start / perCue;
    return { cues: cueLines.map((_, i) => ({ n: i + 1, last: (firstCue + i + 1) * perCue - 1, fit: 'full' })) };
  };

  const result = await alignScript(cues, script, { callModel, targetLanguage: 'Hindi' });
  assert.ok(calls >= 3, 'long input runs in windows');
  assert.equal(result.failedWindows, 0);
  result.cues.forEach((cue, i) => {
    assert.equal(cue.text, words(perCue, 'w').map((_, k) => `w${i * perCue + k}`).join(' '));
    assert.equal(cue.fit, 'full');
    assert.equal(cue.estimated, false);
  });
});

test('nonsense answers still place the whole script once, in order', async () => {
  const script = words(500).join(' ');
  const cues = cuesOf(90);
  const callModel = async () => ({
    cues: Array.from({ length: 50 }, (_, i) => ({ n: i + 1, last: (i * 7919) % 600, fit: 'full' })),
  });
  const result = await alignScript(cues, script, { callModel });
  assertWholeScript(result, script);
});

test('a failing window falls back to a flagged estimate instead of failing the run', async () => {
  const script = words(300).join(' ');
  const cues = cuesOf(60);
  const errors = [];
  const callModel = async () => {
    throw Object.assign(new Error('malformed JSON'), { code: 'bad_model_output', retryable: true });
  };
  const result = await alignScript(cues, script, { callModel, onWindowError: (err) => errors.push(err) });
  assertWholeScript(result, script);
  assert.ok(result.failedWindows > 0);
  assert.equal(errors.length, result.failedWindows);
  assert.ok(result.cues.every((c) => c.estimated));
});

test('cancelling stops before the next window', async () => {
  let cancelled = false;
  const callModel = async () => {
    cancelled = true;
    return { cues: [] };
  };
  await assert.rejects(
    alignScript(cuesOf(120), words(600).join(' '), { callModel, isCancelled: () => cancelled }),
    (err) => err.code === 'cancelled'
  );
});

test('when the script runs out the remaining cues are marked as unmatched', async () => {
  const cues = cuesOf(100);
  // The first window swallows the whole (short) script.
  const callModel = async (prompt) => {
    if (isLocate(prompt)) return {};
    const [, last] = prompt.match(/to \{(\d+)\}/);
    return { cues: Array.from({ length: 40 }, (_, i) => ({ n: i + 1, last: Number(last), fit: 'partial' })) };
  };
  const script = words(20).join(' ');
  const result = await alignScript(cues, script, { callModel, margin: 0, slack: 10 });
  assertWholeScript(result, script);
  assert.equal(result.cues.at(-1).text, '');
  assert.equal(result.cues.at(-1).fit, 'none');
});

test('a cue that is only a sound tag gets no words and no flag', async () => {
  const cues = [
    { id: 'a', text: 'Hello there.' },
    { id: 'b', text: '[music]' },
    { id: 'c', text: 'Welcome back.' },
  ];
  const callModel = async (prompt) => {
    assert.match(prompt, /2\. \(no speech\)/);
    return { cues: [{ n: 1, last: 1, fit: 'full' }, { n: 2, last: null, fit: 'none' }, { n: 3, last: 3, fit: 'full' }] };
  };
  const result = await alignScript(cues, 'नमस्ते दोस्तों। फिर स्वागत।', { callModel });
  assert.deepEqual(result.cues.map((c) => c.text), ['नमस्ते दोस्तों।', '', 'फिर स्वागत।']);
  assert.equal(result.cues[1].fit, undefined);
});

test('a miscounted index is corrected from the echoed word', async () => {
  const cues = [
    { id: 'a', text: 'When you wake up,' },
    { id: 'b', text: 'sit quietly.' },
  ];
  // "उठते हैं," is word 4, but the model says 2 while echoing the right word.
  const callModel = async () => ({
    cues: [{ n: 1, last: 2, word: 'हैं,', fit: 'full' }, { n: 2, last: 6, word: 'बैठिए।', fit: 'full' }],
  });
  const result = await alignScript(cues, 'जब आप उठते हैं, चुपचाप बैठिए।', { callModel });
  assert.deepEqual(result.cues.map((c) => c.text), ['जब आप उठते हैं,', 'चुपचाप बैठिए।']);
  assert.equal(result.cues[0].estimated, false);
});

test('a reply that gives up is asked again with a smaller window', async () => {
  const perCue = 3;
  const n = 40;
  const script = words(n * perCue).join(' ');
  const sizes = [];
  const callModel = async (prompt) => {
    if (isLocate(prompt)) return {};
    const [, first] = prompt.match(/numbered \{(\d+)\}/);
    const count = prompt.split('ENGLISH CUES\n')[1].split('\n\n')[0].split('\n').length;
    sizes.push(count);
    // Gives up on anything bigger than 15 cues.
    if (count > 15) return { cues: Array.from({ length: count }, (_, i) => ({ n: i + 1, last: null, fit: 'none' })) };
    const firstCue = Number(first) / perCue;
    return { cues: Array.from({ length: count }, (_, i) => ({ n: i + 1, last: (firstCue + i + 1) * perCue - 1, fit: 'full' })) };
  };
  const result = await alignScript(cuesOf(n), script, { callModel });
  assert.equal(sizes[0], 30);
  assert.ok(sizes.includes(15));
  assertWholeScript(result, script);
  assert.ok(result.cues.every((c) => c.fit === 'full' && !c.estimated));
});

test('a bad key stops the run instead of being retried', async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    throw Object.assign(new Error('API key not valid'), { status: 401, retryable: false });
  };
  await assert.rejects(alignScript(cuesOf(50), words(200).join(' '), { callModel }), /API key/);
  assert.equal(calls, 1);
});

const isLocate = (prompt) => prompt.includes('Find where it sits');

/** A model that places `perCue` words per cue, starting at cue `offset`, and locates as told. */
const placingModel = ({ perCue, offset = 0, located }) => async (prompt) => {
  if (isLocate(prompt)) return located;
  const [, first] = prompt.match(/numbered \{(\d+)\}/);
  const lines = prompt.split('ENGLISH CUES\n')[1].split('\n\n')[0].split('\n');
  const firstWordCue = Number(first) / perCue;
  return {
    cues: lines.map((_, i) => ({ n: i + 1, last: (firstWordCue + i + 1) * perCue - 1, fit: 'full' })),
  };
};

test('a script for only the first part of the video stays on those cues', async () => {
  const perCue = 6;
  const cues = cuesOf(100).map((c) => ({ ...c, text: 'one two three four five six' }));
  const script = words(40 * perCue).join(' ');
  const result = await alignScript(cues, script, {
    callModel: placingModel({ perCue, located: { firstCue: 1, lastCue: 40 } }),
  });
  assert.deepEqual(result.coverage, { firstCue: 1, lastCue: 40 });
  assertWholeScript(result, script);
  result.cues.slice(0, 40).forEach((c, i) => assert.equal(c.text, words(perCue).map((_, k) => `w${i * perCue + k}`).join(' ')));
  result.cues.slice(42).forEach((c) => {
    assert.equal(c.text, '');
    assert.equal(c.fit, 'none');
  });
});

test('a located range the script is far too short or long for is ignored', async () => {
  const cues = cuesOf(100).map((c) => ({ ...c, text: 'one two three four five six' }));
  const script = words(600).join(' ');
  // 600 words cannot translate cues 1-10 (60 English words).
  const result = await alignScript(cues, script, {
    callModel: placingModel({ perCue: 6, located: { firstCue: 1, lastCue: 10 } }),
  });
  assert.equal(result.coverage, null);
  assertWholeScript(result, script);
  assert.ok(result.cues.at(-1).text);
});

test('a script that covers everything is not trimmed', async () => {
  const cues = cuesOf(80).map((c) => ({ ...c, text: 'one two three four' }));
  const script = words(320).join(' ');
  const result = await alignScript(cues, script, {
    callModel: placingModel({ perCue: 4, located: { firstCue: 1, lastCue: 80 } }),
  });
  assert.equal(result.coverage, null);
  assert.ok(result.cues.every((c) => c.fit === 'full'));
});

test('an unreachable model is reported at once, not guessed around', async () => {
  let calls = 0;
  const callModel = async () => {
    calls += 1;
    throw Object.assign(new Error('Could not reach LLM gateway'), { code: 'network_error', retryable: true });
  };
  await assert.rejects(alignScript(cuesOf(10), words(50).join(' '), { callModel }), /Could not reach/);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(alignScript(cuesOf(100), words(500).join(' '), { callModel }), /Could not reach/);
  assert.equal(calls, 1);
});

test('a network fault after the model was reached only estimates that window', async () => {
  let calls = 0;
  const good = placingModel({ perCue: 5, located: { firstCue: 1, lastCue: 80 } });
  const callModel = async (prompt) => {
    calls += 1;
    if (calls === 3) throw Object.assign(new Error('socket hang up'), { code: 'network_error', retryable: true });
    return good(prompt);
  };
  const script = words(400).join(' ');
  const result = await alignScript(cuesOf(80), script, { callModel });
  assertWholeScript(result, script);
  assert.equal(result.failedWindows, 1);
  assert.ok(result.cues.some((c) => c.estimated));
  assert.ok(result.cues.some((c) => c.fit === 'full'));
});

test('a sentence-closing word cut into the next cue goes back to its sentence', async () => {
  const script = 'ये परे जाने का है। इसलिए दसवां दिन विजयदशमी, विजय।';
  const cues = cuesOf(2);
  // The model cuts before the verb "है।".
  const callModel = async () => ({ cues: [{ n: 1, last: 3, fit: 'full' }, { n: 2, last: 9, fit: 'full' }] });
  const result = await alignScript(cues, script, { callModel, targetLanguage: 'Hindi' });
  assert.equal(result.cues[0].text, 'ये परे जाने का है।');
  assert.equal(result.cues[1].text, 'इसलिए दसवां दिन विजयदशमी, विजय।');
  assertWholeScript(result, script);
});

test('a sentence end further away, or the whole next cue, is left where it is', () => {
  const tokens = tokenizeScript('a b c d e. f g');
  assert.equal(closeSentence(tokens, 0, 2, 7), 2, 'three words away');
  assert.equal(closeSentence(tokens, 0, 3, 5), 3, 'would empty the next cue');
  assert.equal(closeSentence(tokens, 0, 3, 7), 5);
  assert.equal(closeSentence(tokenizeScript('a b. c d.'), 0, 2, 4), 2, 'already closed');
});

const isLinePrompt = (prompt) => prompt.includes('(numbered lines)');
const promptCues = (prompt) => prompt.split('ENGLISH CUES\n')[1].split('\n\n')[0].split('\n');
const promptLines = (prompt) =>
  prompt
    .split('(numbered lines)\n')[1]
    .split('\n\n')[0]
    .split('\n')
    .map((line) => line.replace(/^\[\d+\] /, ''));

test('a script in lines keeps every line whole on its cue, in one call', async () => {
  const lines = ['पहली पंक्ति यहाँ है।', 'दूसरी पंक्ति थोड़ी लंबी है।', 'तीसरी।', 'और चौथी पंक्ति।'];
  const prompts = [];
  const callModel = async (prompt) => {
    prompts.push(prompt);
    assert.ok(isLinePrompt(prompt));
    return { cues: promptCues(prompt).map((_, i) => ({ n: i + 1, last: i, inside: false, fit: 'full' })) };
  };
  const result = await alignScript(cuesOf(4), lines.join('\n'), { callModel, targetLanguage: 'Hindi' });
  assert.equal(prompts.length, 1);
  assert.deepEqual(promptLines(prompts[0]), lines);
  assert.deepEqual(result.cues.map((c) => c.text), lines);
  assert.ok(result.cues.every((c) => c.fit === 'full' && !c.estimated));
});

const isSplitPrompt = (prompt) => prompt.includes('separate passages');
/** Each passage of a split prompt: its cue count and word range. */
const promptPassages = (prompt) =>
  prompt
    .split(/\nPASSAGE \d+\n/)
    .slice(1)
    .map((block) => {
      const [, first, last] = block.match(/words \{(\d+)\} to \{(\d+)\}/);
      return { cues: block.split('English cues:\n')[1].split('\n').filter((l) => /^\d+\. /.test(l)).length, first: Number(first), last: Number(last) };
    });

test('only a line that runs over several cues is cut, and only over those cues', async () => {
  const lines = ['a0 a1 a2', 'b0 b1 b2 b3 b4 b5', 'c0 c1'];
  const splitPrompts = [];
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      return {
        cues: [
          { n: 1, last: 0, inside: false, fit: 'full' },
          { n: 2, last: 1, inside: true, fit: 'full' },
          { n: 3, last: 1, inside: false, fit: 'full' },
          { n: 4, last: 2, inside: false, fit: 'full' },
        ],
      };
    }
    splitPrompts.push(prompt);
    // Cue 2 ends at b2, cue 3 takes the rest of the line.
    return { passages: [{ p: 1, cues: [{ n: 1, last: 2, word: 'b2', fit: 'full' }, { n: 2, last: 5, word: 'b5', fit: 'full' }] }] };
  };
  const result = await alignScript(cuesOf(4), lines.join('\n'), { callModel });
  assert.equal(splitPrompts.length, 1);
  assert.deepEqual(promptPassages(splitPrompts[0]), [{ cues: 2, first: 0, last: 5 }]);
  assert.doesNotMatch(splitPrompts[0], /a0|c0/);
  assert.deepEqual(result.cues.map((c) => c.text), ['a0 a1 a2', 'b0 b1 b2', 'b3 b4 b5', 'c0 c1']);
});

/** A line model that makes every line run over two cues. */
const twoCuesPerLine = async (prompt) => {
  const first = Number(prompt.match(/lines numbered \[(\d+)\]/)[1]);
  return { cues: promptCues(prompt).map((_, i) => ({ n: i + 1, last: first + Math.floor(i / 2), inside: i % 2 === 0, fit: 'full' })) };
};

test('many lines that run over several cues are cut together in a few calls', async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `l${i}a l${i}b l${i}c l${i}d`);
  let splitCalls = 0;
  const callModel = async (prompt) => {
    if (isLocate(prompt)) return {};
    if (isLinePrompt(prompt)) return twoCuesPerLine(prompt);
    splitCalls += 1;
    // Each line is cut in half.
    return { passages: promptPassages(prompt).map(({ first }, p) => ({ p: p + 1, cues: [{ n: 1, last: first + 1 }, { n: 2, last: first + 3 }] })) };
  };
  const result = await alignScript(cuesOf(60), lines.join('\n'), { callModel });
  assert.ok(splitCalls <= 5, `${splitCalls} split calls for 30 lines`);
  result.cues.forEach((cue, i) => {
    const line = lines[Math.floor(i / 2)].split(' ');
    assert.equal(cue.text, (i % 2 === 0 ? line.slice(0, 2) : line.slice(2)).join(' '), `cue ${i + 1}`);
  });
});

test('a passage with an unusable answer is asked again on its own', async () => {
  const lines = ['p0 p1 p2 p3', 'q0 q1 q2 q3'];
  const prompts = [];
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) return twoCuesPerLine(prompt);
    prompts.push(prompt);
    if (isSplitPrompt(prompt)) {
      // The second passage comes back empty.
      const [{ first }] = promptPassages(prompt);
      return { passages: [{ p: 1, cues: [{ n: 1, last: first + 1 }, { n: 2, last: first + 3 }] }] };
    }
    const [, first] = prompt.match(/numbered \{(\d+)\}/);
    assert.match(prompt, /\{0\}q0/);
    return { cues: [{ n: 1, last: Number(first) + 2 }, { n: 2, last: Number(first) + 3 }] };
  };
  const result = await alignScript(cuesOf(4), lines.join('\n'), { callModel });
  assert.equal(prompts.length, 2);
  assert.deepEqual(result.cues.map((c) => c.text), ['p0 p1', 'p2 p3', 'q0 q1 q2', 'q3']);
});

test('a cut a word away from a line break moves onto it', async () => {
  const lines = ['a0 a1 a2', 'a3 a4 a5', 'b0 b1'];
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      return { cues: [{ n: 1, last: 1, inside: true }, { n: 2, last: 1 }, { n: 3, last: 2 }] };
    }
    // Ends cue 1 one word into the second line.
    return { passages: [{ p: 1, cues: [{ n: 1, last: 3 }, { n: 2, last: 5 }] }] };
  };
  const result = await alignScript(cuesOf(3), lines.join('\n'), { callModel });
  assert.deepEqual(result.cues.map((c) => c.text), ['a0 a1 a2', 'a3 a4 a5', 'b0 b1']);
});

test('a bad answer for one cue does not move words out of the other lines', async () => {
  const lines = Array.from({ length: 8 }, (_, i) => `l${i}x l${i}y`);
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      // Cue 4 is answered as if it ended before cue 3: it is dropped and estimated.
      return { cues: promptCues(prompt).map((_, i) => ({ n: i + 1, last: i === 3 ? 0 : i, inside: false, fit: 'full' })) };
    }
    // The two cues sharing lines 3 and 4 take one line each.
    return { passages: promptPassages(prompt).map(({ first }, p) => ({ p: p + 1, cues: [{ n: 1, last: first + 1 }, { n: 2, last: first + 3 }] })) };
  };
  const result = await alignScript(cuesOf(8), lines.join('\n'), { callModel });
  result.cues.forEach((cue, i) => assert.equal(cue.text, lines[i], `cue ${i + 1}`));
  assertWholeScript(result, lines.join(' '));
});

test('a cut near a line break snaps onto it, but never empties a cue', () => {
  const tokens = tokenizeScript('a b c\nd e f\ng');
  assert.deepEqual(snapToLineEnds([4, 7], tokens, 0), [3, 7], 'one word past the break');
  assert.deepEqual(snapToLineEnds([2, 7], tokens, 0), [3, 7], 'one word before it');
  assert.deepEqual(snapToLineEnds([1, 3, 7], tokens, 0), [1, 3, 7], 'already on a break');
  assert.deepEqual(snapToLineEnds([4, 5, 6], tokens, 3), [4, 5, 6], 'would empty a cue');
});

test('cues that share a line, or got no line, are grouped with their neighbours', () => {
  const span = (start, end, more = {}) => ({ start, end, inside: false, empty: false, ...more });
  const groups = groupByLines(
    [span(0, 0), span(0, 1), span(1, 2, { inside: true }), span(2, 2), span(2, 3), span(3, 3, { empty: true }), span(3, 4)],
    0,
    7
  );
  assert.deepEqual(
    groups.map((g) => [g.cues, g.start, g.end]),
    [
      [[0, 1], 0, 1],
      [[2, 3], 1, 2],
      [[4], 2, 3],
      [[5], 3, 3],
      [[6], 3, 4],
    ]
  );
});

test('a range the user picked is used as given, without locating', async () => {
  const prompts = [];
  const callModel = async (prompt) => {
    prompts.push(prompt);
    return { cues: promptCues(prompt).map((_, i) => ({ n: i + 1, last: i, inside: false, fit: 'full' })) };
  };
  const lines = Array.from({ length: 10 }, (_, i) => `line${i} words`);
  const result = await alignScript(cuesOf(60), lines.join('\n'), { callModel, coverage: { firstCue: 21, lastCue: 30 } });
  assert.ok(prompts.every((p) => !isLocate(p)));
  assert.deepEqual(result.coverage, { firstCue: 21, lastCue: 30 });
  result.cues.slice(20, 30).forEach((cue, i) => assert.equal(cue.text, lines[i]));
  assert.ok(result.cues.slice(0, 20).every((c) => c.text === '' && c.fit === 'none'));
});

test('lineAnchors off places a script in lines word by word, as before', async () => {
  const prompts = [];
  const callModel = async (prompt) => {
    prompts.push(prompt);
    return { cues: [{ n: 1, last: 2 }, { n: 2, last: 4 }] };
  };
  const result = await alignScript(cuesOf(2), 'a b c\nd e', { callModel, lineAnchors: false });
  assert.ok(prompts.every((p) => !isLinePrompt(p)));
  assert.deepEqual(result.cues.map((c) => c.text), ['a b c', 'd e']);
});

test('a split call that fails whole is asked again in halves, not line by line', async () => {
  const lines = Array.from({ length: 8 }, (_, i) => `l${i}a l${i}b l${i}c l${i}d`);
  const sizes = [];
  let failed = false;
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) return twoCuesPerLine(prompt);
    assert.ok(isSplitPrompt(prompt), 'no line is cut on its own');
    const passages = promptPassages(prompt);
    sizes.push(passages.length);
    if (!failed) {
      failed = true;
      throw Object.assign(new Error('cut off'), { code: 'bad_model_output' });
    }
    return { passages: passages.map(({ first }, p) => ({ p: p + 1, cues: [{ n: 1, last: first + 1 }, { n: 2, last: first + 3 }] })) };
  };
  const result = await alignScript(cuesOf(16), lines.join('\n'), { callModel, splitBatchCues: 40, splitBatchWords: 500 });
  assert.deepEqual(sizes, [8, 4, 4]);
  result.cues.forEach((cue, i) => assert.equal(cue.text, lines[Math.floor(i / 2)].split(' ').slice((i % 2) * 2, (i % 2) * 2 + 2).join(' ')));
});

// --- Segmentation of long and collapsed scripts -----------------------------

const isSpreadPrompt = (prompt) => prompt.includes('were first given to one cue');
const wordRange = (prompt) => {
  const [, first, last] = prompt.match(/numbered \{(\d+)\} to \{(\d+)\}/);
  return { start: Number(first), stop: Number(last) + 1 };
};

test('a paragraph left in one cue is spread over the empty cues it says, from its own words', async () => {
  const sentences = [0, 1, 2, 3].map((k) => `${Array.from({ length: 8 }, (_, j) => `पद${k}${j}`).join(' ')}।`);
  const paragraph = sentences.join(' ');
  const script = `${paragraph}\nअंत में धन्यवाद।`;
  const cues = [0, 1, 2, 3, 4].map((i) => ({ id: `c${i}`, text: `English sentence number ${i} said here.` }));
  const spreadPrompts = [];
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      // The whole paragraph goes to cue 1 and the next three get nothing.
      return {
        cues: [
          { n: 1, last: 0, inside: false, fit: 'full' },
          { n: 2, last: null, fit: 'none' },
          { n: 3, last: null, fit: 'none' },
          { n: 4, last: null, fit: 'none' },
          { n: 5, last: 1, inside: false, fit: 'full' },
        ],
      };
    }
    assert.ok(isSpreadPrompt(prompt));
    spreadPrompts.push(prompt);
    return { cues: [7, 15, 23, 31].map((last, i) => ({ n: i + 1, last, fit: 'full' })) };
  };
  const result = await alignScript(cues, script, { callModel, targetLanguage: 'Hindi' });
  assert.equal(spreadPrompts.length, 1);
  // Only the paragraph's words are offered, never the line after it.
  assert.doesNotMatch(spreadPrompts[0], /धन्यवाद/);
  assert.deepEqual(result.cues.map((c) => c.text), [...sentences, 'अंत में धन्यवाद।']);
  assert.ok(result.cues.every((c) => !c.flag && !c.estimated));
  assert.equal(result.collapsed, 1);
  assert.deepEqual(result.integrity, { preserved: true });
});

test('a paragraph pasted as one line that says twenty cues is spread over all twenty, not only the first twelve after it', async () => {
  const own = (k) => `पंक्ति${k} यहाँ अपनी है।`;
  const sentences = Array.from({ length: 20 }, (_, k) => `${Array.from({ length: 8 }, (_, j) => `पद${k}x${j}`).join(' ')}।`);
  // Ten cues with their own lines, the paragraph (cues 11-30), then eleven more.
  const lines = [...Array.from({ length: 10 }, (_, k) => own(k)), sentences.join(' '), ...Array.from({ length: 11 }, (_, k) => own(10 + k))];
  const script = lines.join('\n');
  const cues = Array.from({ length: 41 }, (_, i) => ({ id: `c${i}`, text: `English sentence number ${i} said here.` }));
  const lineOf = (i) => (i < 10 ? i : i < 30 ? (i === 10 ? 10 : null) : i - 19);
  const spread = [];
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      // The paragraph goes whole to cue 11 and the nineteen after it get nothing.
      return { cues: promptCues(prompt).map((_, i) => (lineOf(i) === null ? { n: i + 1, last: null, fit: 'none' } : { n: i + 1, last: lineOf(i), inside: false, fit: 'full' })) };
    }
    assert.ok(isSpreadPrompt(prompt));
    spread.push({ ...wordRange(prompt), cues: promptCues(prompt).length });
    return { cues: sentences.map((_, k) => ({ n: k + 1, last: k * 8 + 7, fit: 'full' })) };
  };
  // The whole transcript, and no second looks: this is about the spread alone.
  const result = await alignScript(cues, script, { callModel, targetLanguage: 'Hindi', coverage: { firstCue: 1, lastCue: 41 }, guardBudget: 0 });
  assert.deepEqual(spread, [{ start: 0, stop: 160, cues: 20 }]);
  assert.deepEqual(result.cues.map((c) => c.text), [...lines.slice(0, 10), ...sentences, ...lines.slice(11)]);
  assert.ok(result.cues.every((c) => !c.flag && !c.estimated));
  assert.equal(result.collapsed, 1);
  assert.deepEqual(result.integrity, { preserved: true });
});

test('a passage is not spread past the empty cues its size accounts for', () => {
  const weights = Array(40).fill(40);
  // Four cues' worth in cue 0, then 30 empty cues: the old twelve, no further.
  const texts = ['क'.repeat(160), ...Array(30).fill(''), ...Array(9).fill('ख'.repeat(40))];
  assert.deepEqual(findCollapsed(texts, weights, 0, 40), [{ from: 0, to: 13, cue: 0 }]);
  // Twenty cues' worth: on until the run's English covers it, with a little slack.
  texts[0] = 'क'.repeat(800);
  const [run] = findCollapsed(texts, weights, 0, 40);
  assert.equal(run.from, 0);
  assert.ok(run.to >= 20 && run.to <= 31, `ran to ${run.to}`);
});

test('a cue the paragraph does not say stays empty and is marked missing, not filled', async () => {
  const sentences = [0, 1, 2].map((k) => `${Array.from({ length: 10 }, (_, j) => `शब्द${k}${j}`).join(' ')}।`);
  const script = `${sentences.join(' ')}\nअंत।`;
  const cues = [0, 1, 2, 3, 4].map((i) => ({ id: `c${i}`, text: `English sentence number ${i} said here.` }));
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) {
      return { cues: [{ n: 1, last: 0 }, { n: 2, last: null }, { n: 3, last: null }, { n: 4, last: null }, { n: 5, last: 1 }] };
    }
    // The script has no translation for cue 4.
    return { cues: [{ n: 1, last: 9 }, { n: 2, last: 19 }, { n: 3, last: 29 }, { n: 4, last: null, fit: 'none' }] };
  };
  const result = await alignScript(cues, script, { callModel });
  assert.deepEqual(result.cues.map((c) => c.text), [...sentences, '', 'अंत।']);
  assert.equal(result.cues[3].flag, 'missing');
  assert.equal(result.cues[3].estimated, false);
  assert.equal(result.cues[3].fit, 'none');
  assert.ok(checkPreservation(script, result.cues.map((c) => c.text)).preserved);
});

test('a passage whose spread cannot be used stays in its cue, flagged, not cut by length', async () => {
  const paragraph = Array.from({ length: 40 }, (_, j) => `पद${j}`).join(' ');
  const script = `${paragraph}\nअंत।`;
  const cues = [0, 1, 2, 3].map((i) => ({ id: `c${i}`, text: `English sentence number ${i} said here.` }));
  const callModel = async (prompt) => {
    if (isLinePrompt(prompt)) return { cues: [{ n: 1, last: 0 }, { n: 2, last: null }, { n: 3, last: null }, { n: 4, last: 1 }] };
    throw Object.assign(new Error('cut off'), { code: 'bad_model_output' });
  };
  const result = await alignScript(cues, script, { callModel });
  assert.deepEqual(result.cues.map((c) => c.text), [paragraph, '', '', 'अंत।']);
  assert.equal(result.cues[0].flag, 'collapsed');
  assert.deepEqual(result.unresolved, [{ firstCue: 1, lastCue: 1, reason: 'collapsed' }]);
});

/**
 * A model that knows which cue each word says (word w says cue w / perCue),
 * but takes every word in view when it is shown far more than its cues need,
 * as a model asked not to leave words over can.
 */
const greedyModel = ({ perCue, calls }) => async (prompt) => {
  if (isLocate(prompt)) return {};
  calls.push(prompt);
  const { start, stop } = wordRange(prompt);
  const lines = promptCues(prompt);
  const firstCue = Number(lines[0].match(/cue (\d+)/)[1]);
  const wide = stop - start > lines.length * perCue * 1.3 + 12;
  return {
    cues: lines.map((_, i) => {
      const last = wide ? Math.min(stop - 1, start + 3 * perCue * (i + 1) - 1) : (firstCue + i + 1) * perCue - 1;
      return { n: i + 1, last: last >= start && last < stop ? last : undefined, fit: 'full' };
    }),
  };
};

test("a window that takes later cues' script is asked again, so the script does not run out early", async () => {
  const perCue = 5;
  const n = 100;
  const cues = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, text: `cue ${i} says one two three four` }));
  const script = words(n * perCue).join(' ');

  // Without a second look the first window swallows most of the script, so
  // the cues after it cannot get their own words.
  const before = await alignScript(cues, script, { callModel: greedyModel({ perCue, calls: [] }), guardBudget: 0 });
  assert.ok(before.cues.slice(0, 24).every((c) => c.flag === 'overrun'));
  assert.notEqual(before.cues[50].text, 'w250 w251 w252 w253 w254');
  assert.ok(before.unresolved.some((r) => r.reason === 'overrun'));

  const calls = [];
  const result = await alignScript(cues, script, { callModel: greedyModel({ perCue, calls }) });
  result.cues.forEach((cue, i) => assert.equal(cue.text, words(perCue).map((_, k) => `w${i * perCue + k}`).join(' '), `cue ${i + 1}`));
  assert.ok(result.cues.every((c) => !c.flag));
  assert.deepEqual(result.unresolved, []);
  assert.ok(calls.length <= 4 + 8, `${calls.length} calls`);
  assertWholeScript(result, script);
});

test('a script that really ends early leaves the rest empty and says where, after one bounded second look', async () => {
  const perCue = 5;
  const n = 60;
  const cues = Array.from({ length: n }, (_, i) => ({ id: `c${i}`, text: `cue ${i} says one two three four` }));
  // The script translates only the first 20 cues.
  const script = words(20 * perCue).join(' ');
  const calls = [];
  const callModel = async (prompt) => {
    if (isLocate(prompt)) return {};
    calls.push(prompt);
    const { start, stop } = wordRange(prompt);
    const lines = promptCues(prompt);
    const firstCue = Number(lines[0].match(/cue (\d+)/)[1]);
    return {
      cues: lines.map((_, i) => {
        const last = (firstCue + i + 1) * perCue - 1;
        // Past the end of the script nothing says the cue; past the words in
        // view the model cannot say where it ends.
        if (last >= 20 * perCue) return { n: i + 1, last: null, fit: 'none' };
        return { n: i + 1, last: last >= start && last < stop ? last : undefined, fit: 'full' };
      }),
    };
  };
  const result = await alignScript(cues, script, { callModel });
  result.cues.slice(0, 20).forEach((cue, i) => assert.equal(cue.text, words(perCue).map((_, k) => `w${i * perCue + k}`).join(' ')));
  assert.ok(result.cues.slice(20).every((c) => c.text === '' && (c.flag === 'missing' || c.flag === 'ran-out')));
  assert.ok(calls.length <= 8, `${calls.length} calls`);
  assertWholeScript(result, script);
});

test('Indian punctuation, combining marks, joiners and mixed script come back exactly', async () => {
  const script = 'नमस्ते… आज हम ध्यान की बात करेंगे। क्‍या आप तैयार हैं? AI मॉडल ॥ ক্ষমা করবেন। ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ... ok';
  const callModel = async () => ({ cues: [{ n: 1, last: 4 }, { n: 2, last: 4 }, { n: 3, last: 99 }, { n: 4, last: 9 }] });
  const result = await alignScript(cuesOf(4), script, { callModel });
  assert.deepEqual(result.integrity, { preserved: true });
  assert.equal(result.cues.map((c) => c.text).filter(Boolean).join(' '), script);
  for (const cue of result.cues) assert.doesNotMatch(cue.text, /^\p{M}|‍$/u, 'no cue starts inside a letter');
});

test('the preservation check catches added, dropped, repeated and reordered text', () => {
  const script = 'एक दो।\nतीन चार…';
  assert.deepEqual(checkPreservation(script, ['एक दो।', 'तीन', 'चार…']), { preserved: true });
  assert.equal(checkPreservation(script, ['एक दो।', 'तीन चार… पाँच']).preserved, false);
  assert.equal(checkPreservation(script, ['एक', 'तीन चार…']).preserved, false);
  assert.equal(checkPreservation(script, ['एक दो।', 'दो। तीन चार…']).preserved, false);
  assert.equal(checkPreservation(script, ['तीन चार…', 'एक दो।']).preserved, false);
  assert.equal(checkPreservation(script, ['एक दो', 'तीन चार…']).preserved, false, 'punctuation counts');
});

test('only a long cue beside empty cues with English counts as collapsed', () => {
  const weights = [20, 20, 20, 0, 20, 20];
  const long = 'क'.repeat(120);
  // Long, with empty speech cues after it: one run, stopping at the cue with no speech.
  assert.deepEqual(findCollapsed([long, '', '', '', 'ख'.repeat(20), 'ग'.repeat(20)], weights, 0, 6), [{ from: 0, to: 3, cue: 0 }]);
  // Equally long, but every neighbour has its own text: nothing to spread.
  assert.deepEqual(findCollapsed([long, 'ख'.repeat(20), 'ग'.repeat(20), '', 'घ'.repeat(20), 'ङ'.repeat(20)], weights, 0, 6), []);
  // Empty neighbours, but a cue of ordinary length.
  assert.deepEqual(findCollapsed(['क'.repeat(20), '', 'ग'.repeat(20), '', '', 'ङ'.repeat(20)], weights, 0, 6), []);
});

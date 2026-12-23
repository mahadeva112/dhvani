import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AudioSegment } from '../types';
import { clampTrim, isTrimmed, keptLength, splitV1, v1Pieces, type VideoTrim } from './videoEdit.ts';
import { cutSpans, cutTest, fillersIn, pausesOf, pauseSpan, putAllBack, putBackSpans, removedSeconds, scriptLinesOf, spansOfWords, wordsInOrder, type PlacedWord, type ScriptLine } from './scriptCuts.ts';

const seg = (id: string, start: number, end: number, source: string, target: string, words?: [string, number, number][], speaker?: string) =>
  ({
    id,
    startTime: start,
    endTime: end,
    duration: end - start,
    textSource: source,
    textTarget: target,
    speaker,
    ...(words && { words: words.map(([text, s, e]) => ({ text, start: s, end: e })) }),
  }) as AudioSegment;

const script = () =>
  scriptLinesOf(
    [
      seg('b', 5, 7, 'You know, it began', 'यह शुरू हुआ', [['You', 5, 5.2], ['know,', 5.2, 5.5], ['it', 5.6, 5.8], ['began', 5.9, 6.4]], 'Priya'),
      seg('a', 1, 3, 'So, um, how', 'तो कैसे', [['So,', 1, 1.3], ['um,', 1.5, 1.8], ['how', 2, 2.4]], 'Host'),
    ],
    { speakers: true }
  );
const near = (got: number, want: number, why?: string) => assert.ok(Math.abs(got - want) < 1e-6, `${why ?? ''} ${got} is not ${want}`);
const tidy = (trim: VideoTrim) => (trim.removed ?? []).map((r) => [r.start, r.end]);

test('the script: lines in order, words at the times they were heard', () => {
  const lines = script();
  assert.deepEqual(lines.map((l) => [l.id, l.who]), [['a', 'Host'], ['b', 'Priya']]);
  assert.deepEqual(lines[0].original[1], { text: 'um,', start: 1.5, end: 1.8 });
  assert.deepEqual(lines[0].dub, [], 'no dub given');
  assert.deepEqual(lines[0].guessed, { original: false, dub: false });
  // Without measured words the line's time is shared out, and the line says so.
  const [typed] = scriptLinesOf([seg('t', 0, 2, 'ab cd', '')]);
  assert.deepEqual(typed.original, [{ text: 'ab', start: 0, end: 1 }, { text: 'cd', start: 1, end: 2 }]);
  assert.equal(typed.guessed.original, true);
  assert.equal(typed.who, '');
  // A word changed by hand: the others keep their times.
  const [edited] = scriptLinesOf([seg('e', 1, 3, 'So, how then', '', [['So,', 1, 1.3], ['um,', 1.5, 1.8], ['how', 2, 2.4]])]);
  assert.deepEqual(edited.original.slice(0, 2), [{ text: 'So,', start: 1, end: 1.3 }, { text: 'how', start: 2, end: 2.4 }]);
  // No spaces in the writing: a word at a time as heard.
  const [chinese] = scriptLinesOf([seg('c', 0, 1, '今天很好', '', [['今', 0, 0.2], ['天', 0.2, 0.4], ['很', 0.5, 0.7], ['好', 0.7, 1]])]);
  assert.equal(chinese.tight, true);
  assert.equal(chinese.original.length, 4);
});

test('the script: the dub where it is heard, words nothing says left out, unmeasured lines guessed', () => {
  const segments = [seg('a', 1, 3, 'one', 'एक दो तीन'), seg('b', 5, 7, 'two', 'चार पाँच'), seg('c', 8, 9, 'three', 'छह')];
  const lines = scriptLinesOf(segments, {
    dubWords: new Map([['a', [{ text: 'एक', start: 1, end: 1.4 }, null, { text: 'तीन', start: 2, end: 2.5 }]]]),
    synced: [segments[0], { ...segments[1], startTime: 6, endTime: 8 }],
  });
  assert.deepEqual(lines[0].dub.map((w) => w.text), ['एक', 'तीन']);
  assert.equal(lines[0].guessed.dub, false);
  assert.equal(lines[1].dub[0].start, 6);
  assert.equal(lines[1].guessed.dub, true);
  assert.deepEqual(lines[2].dub, [], 'Sync placed nothing for it');
});

test('picked words become one stretch with the pauses between them, never over a word that stays', () => {
  const words = wordsInOrder(script(), 'original');
  const pick = (...texts: string[]) => (w: PlacedWord) => texts.includes(w.text);
  // "um," alone: 0.2 s of quiet each side, so its own time and a little more.
  const [um] = spansOfWords(pick('um,'), words);
  near(um.start, 1.46);
  near(um.end, 1.84);
  // From one line into the next: the pause between goes too.
  const across = spansOfWords(pick('how', 'You'), words);
  assert.equal(across.length, 1);
  near(across[0].start, 1.96);
  near(across[0].end, 5.2, 'the next word starts at once');
  // Two words apart, two stretches.
  assert.equal(spansOfWords(pick('So,', 'how'), words).length, 2);
  // On frames, and still not over a neighbour.
  for (const fps of [23.976, 25, 29.97, 60]) {
    for (const text of ['So,', 'um,', 'how', 'You', 'know,', 'it', 'began']) {
      const [s] = spansOfWords(pick(text), words, fps);
      const w = words.find((x) => x.text === text)!;
      for (const t of [s.start, s.end]) near(t * fps, Math.round(t * fps), `${text} at ${fps}`);
      assert.ok(Math.abs(s.start - w.start) <= 0.04 + 1 / fps && Math.abs(s.end - w.end) <= 0.04 + 1 / fps, `${text} at ${fps}`);
      for (const other of words) if (other !== w) assert.ok(other.end <= s.start + 0.51 / fps || other.start >= s.end - 0.51 / fps, `${text} over ${other.text} at ${fps}`);
    }
  }
});

test('a line moved past another in the dub is cut where it is heard, not over what lies between', () => {
  const lines = [
    { id: '1', who: '', start: 0, end: 1, original: [], dub: [{ text: 'moved', start: 10, end: 11 }], guessed: { original: false, dub: false } },
    { id: '2', who: '', start: 2, end: 3, original: [], dub: [{ text: 'stays', start: 5, end: 6 }], guessed: { original: false, dub: false } },
    { id: '3', who: '', start: 4, end: 5, original: [], dub: [{ text: 'picked', start: 2, end: 3 }], guessed: { original: false, dub: false } },
  ] as ScriptLine[];
  const spans = spansOfWords((w) => w.text !== 'stays', wordsInOrder(lines, 'dub'));
  assert.deepEqual(spans.map((s) => [Math.round(s.start), Math.round(s.end)]), [[2, 3], [10, 11]]);
});

test('cut out and put back: V1 is as it was, with the Blade’s own cuts kept', () => {
  const words = wordsInOrder(script(), 'original');
  const whole = splitV1(clampTrim(null, 10), 8, 10)!;
  const um = spansOfWords((w) => w.text === 'um,', words, 25);
  const cut = cutSpans(whole, um, 10, words)!;
  assert.deepEqual(tidy(cut), [[1.48, 1.84]]);
  assert.deepEqual(cut.splits, [1.48, 1.84, 8]);
  assert.deepEqual(v1Pieces(cut).map((p) => p.removed), [false, true, false, false]);
  const isCut = cutTest(cut);
  assert.deepEqual(words.map((w) => isCut(w.start, w.end)), [false, true, false, false, false, false, false]);
  assert.deepEqual(putBackSpans(cut, um, 10, words), whole);
  assert.equal(isTrimmed(putAllBack(cutSpans(clampTrim(null, 10), um, 10, words)!, 10), 10), false, 'nothing left behind');
  // A middle word put back out of a longer cut: its neighbours stay out.
  const three = cutSpans(clampTrim(null, 10), spansOfWords((w) => w.line === 0, words, 25), 10, words)!;
  const some = putBackSpans(three, um, 10, words);
  assert.deepEqual(words.map((w) => cutTest(some)(w.start, w.end)), [true, false, true, false, false, false, false]);
});

test('quiet too short to see between two cuts goes with them; a word there stays', () => {
  const words = wordsInOrder(script(), 'original');
  const pick = (text: string) => spansOfWords((w) => w.text === text, words, 25);
  const two = cutSpans(cutSpans(clampTrim(null, 10), pick('So,'), 10, words)!, pick('um,'), 10, words)!;
  assert.equal(two.removed!.length, 1);
  assert.equal(v1Pieces(two).filter((p) => p.removed).length >= 1, true);
  const apart = cutSpans(cutSpans(clampTrim(null, 10), pick('You'), 10, words)!, pick('it'), 10, words)!;
  assert.equal(apart.removed!.length, 2, '“know,” is still said');
  // Two cuts of the Blade’s own that near are left alone.
  const own = clampTrim({ start: 0, end: 10, removed: [{ start: 8, end: 8.5 }, { start: 8.6, end: 9 }] }, 10);
  assert.equal(cutSpans(own, pick('um,'), 10, words)!.removed!.length, 3);
});

test('never everything, and what In and Out cut off comes back alone', () => {
  const words = wordsInOrder(script(), 'original');
  assert.equal(cutSpans(clampTrim(null, 6), [{ start: 0, end: 5.5 }], 6, words), null);
  const ranged = clampTrim({ start: 5, end: 9 }, 10);
  assert.equal(cutTest(ranged)(1.5, 1.8), true);
  const back = putBackSpans(ranged, spansOfWords((w) => w.text === 'um,', words, 25), 10, words);
  assert.equal(back.start, 1.48);
  assert.deepEqual(tidy(back), [[1.84, 5]]);
  near(keptLength(back), 4.36);
  const after = putBackSpans(clampTrim({ start: 0, end: 4 }, 10), [{ start: 6, end: 7 }], 10);
  assert.deepEqual([after.end, tidy(after)], [7, [[4, 6]]]);
});

test('pauses: only where nobody speaks, with a little left beside each word', () => {
  const words = wordsInOrder(script(), 'original');
  const pauses = pausesOf(words, 0.8, 10);
  assert.deepEqual(pauses, [{ start: 0, end: 1, edge: 'start' }, { start: 2.4, end: 5 }, { start: 6.4, end: 10, edge: 'end' }]);
  assert.deepEqual(pauseSpan(pauses[1], 0.2, 25), { start: 2.6, end: 4.8 });
  assert.equal(pauseSpan({ start: 1, end: 2 }, 0.5, 25), null, 'nothing left to cut');
  // The dub talks through the original's pause: what is left is where both are quiet.
  assert.deepEqual(pausesOf([...words, { text: 'डब', start: 2.2, end: 4 }], 0.8, 10)[1], { start: 4, end: 5 });
  // One voice over another: a pause starts where the last of them stops.
  assert.deepEqual(pausesOf([{ text: 'long', start: 0, end: 5 }, { text: 'in', start: 1, end: 2 }, { text: 'next', start: 6, end: 7 }], 0.5, 7), [{ start: 5, end: 6 }]);
  assert.deepEqual(pausesOf([], 0.5, 7), []);
});

test('filler words: sounds, and asides only between commas; never another language’s words', () => {
  const kinds = fillersIn(script(), 'English');
  assert.deepEqual(kinds, [
    { text: 'um', places: [{ line: 0, from: 1, to: 1 }] },
    { text: 'you know', places: [{ line: 1, from: 0, to: 1 }] },
  ]);
  const say = (text: string, language: string) => fillersIn(scriptLinesOf([seg('x', 0, 5, text, '')]), language).map((k) => k.text);
  assert.deepEqual(say('Do you know him, I mean it.', 'en'), []);
  assert.deepEqual(say('It is, like, small. I like, really, this', 'en-IN'), ['like']);
  assert.deepEqual(say('Ele tem um livro e um carro', 'Portuguese'), []);
  assert.deepEqual(say('उम, आज हम बात करेंगे', 'Hindi'), ['उम']);
  assert.deepEqual(say('um uh um', ''), [], 'the language is not known');
});

test('a long video: a thousand cuts, quickly', () => {
  const segments = Array.from({ length: 1000 }, (_, i) => seg(`s${i}`, i * 4, i * 4 + 2, 'one two', '', [['one', i * 4, i * 4 + 0.8], ['two', i * 4 + 1, i * 4 + 2]]));
  const started = performance.now();
  const words = wordsInOrder(scriptLinesOf(segments), 'original');
  const spans = pausesOf(words, 0.8, 4000).flatMap((p) => (p.edge ? [] : pauseSpan(p, 0.2, 25) ?? []));
  const cut = cutSpans(clampTrim(null, 4000), spans, 4000, words)!;
  assert.equal(cut.removed!.length, 999);
  near(Math.round(removedSeconds(cut) * 100) / 100, 999 * 1.6);
  assert.equal(isTrimmed(putBackSpans(cut, spans, 4000, words), 4000), false);
  const took = performance.now() - started;
  assert.ok(took < 1500, `${took.toFixed(0)} ms`);
});

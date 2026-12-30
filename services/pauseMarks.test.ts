import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessMissingMarks, linesToPause, markPausesAhead, needsPauseMarks, pauseAskOf, pauseAnswersVersion, pausesLeftOutOf, pausesLeftToMark, requestPauseMarks, unvoicedCues, watchPauseAnswers, withoutForcedCuts, withPauseMarks } from './pauseMarks.ts';
import type { AudioSegment } from '../types';

const words = [
  { text: 'But', start: 0.3, end: 0.5 }, { text: 'these', start: 0.55, end: 0.8 }, { text: 'beings,', start: 0.85, end: 1.3 },
  { text: 'being', start: 1.8, end: 2.1 }, { text: 'here', start: 2.15, end: 2.4 },
];
const seg = (extra: Partial<AudioSegment> = {}): AudioSegment =>
  ({ id: 'c1', startTime: 0, endTime: 3, duration: 3, textSource: 'But these beings, being here', textTarget: 'लेकिन ये विभूतियाँ, यहाँ आकर', words, ...extra }) as AudioSegment;

test('a cue needs marks when its original pauses inside it and its line has none for that', () => {
  assert.equal(needsPauseMarks(seg()), true);
  assert.equal(needsPauseMarks(seg({ pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' })), false);
  // Marks for some of its pauses: Mark pauses found no place for the rest, so asking again won't either.
  const three = seg({ words: [...words, { text: 'now', start: 2.9, end: 3 }], textSource: 'But these beings, being here now' });
  assert.equal(needsPauseMarks(three), true);
  assert.equal(needsPauseMarks({ ...three, pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' }), false);
  // Marks from an older wording no longer count.
  assert.equal(needsPauseMarks(seg({ pausedTarget: 'लेकिन ये लोग, [pause 0.5s] यहाँ आकर' })), true);
  // No pause, no dub line, or words that don't match the original: nothing to mark.
  assert.equal(needsPauseMarks(seg({ words: words.map((w, i) => (i >= 3 ? { ...w, start: w.start - 0.3, end: w.end - 0.3 } : w)) })), false);
  assert.equal(needsPauseMarks(seg({ textTarget: '' })), false);
  assert.equal(needsPauseMarks(seg({ textSource: 'But these beings' })), false);
});

test('marks go only on a cue that still says the line they were made for', () => {
  const marked = [{ id: 'c1', line: 'लेकिन ये विभूतियाँ, यहाँ आकर', pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर' }];
  assert.equal(withPauseMarks([seg()], marked)?.[0].pausedTarget, marked[0].pausedTarget);
  assert.equal(withPauseMarks([seg({ textTarget: 'बदली हुई लाइन' })], marked), null);
});

test('a pause with no place in the line is marked by estimate, at the nearest comma as far through as the speaker is', () => {
  const guess = guessMissingMarks(seg());
  assert.deepEqual(guess, { pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर', guessed: [0] });
  // Already marked, or no pause: nothing to guess.
  assert.equal(guessMissingMarks(seg({ pausedTarget: guess!.pausedTarget })), null);
  assert.equal(guessMissingMarks(seg({ words: words.map((w, i) => (i >= 3 ? { ...w, start: w.start - 0.3, end: w.end - 0.3 } : w)) })), null);
});

test('marks the line has stay as they are; only the missing ones are guessed, in order, words unchanged', () => {
  // Three pauses: after "one" (0.5 s), "two" (0.8 s) and "four" (0.4 s).
  const timed = [
    { text: 'one', start: 0, end: 0.5 }, { text: 'two', start: 1, end: 1.5 }, { text: 'three', start: 2.3, end: 2.8 },
    { text: 'four', start: 2.85, end: 3.3 }, { text: 'five', start: 3.7, end: 4.2 },
  ];
  const line = 'एक दो, तीन चार पाँच छह';
  const three = seg({ textSource: 'one two three four five', textTarget: line, words: timed, pausedTarget: 'एक दो, [pause 0.8s] तीन चार पाँच छह' });
  const guess = guessMissingMarks(three)!;
  assert.ok(guess);
  const tags = [...guess.pausedTarget.matchAll(/\[pause ([\d.]+)s\]/g)].map((m) => m[1]);
  assert.deepEqual(tags, ['0.5', '0.8', '0.4']);
  assert.deepEqual(guess.guessed, [0, 2]);
  assert.equal(guess.pausedTarget.replace(/ \[pause [\d.]+s\]/g, ''), line);
  assert.ok(guess.pausedTarget.includes('दो, [pause 0.8s] तीन'), 'the mark it had stays where it was');
});

test('pauses marked ahead are not asked for again when Sync asks', async () => {
  const line = 'Lekin ye vibhutiyan, yahan aakar';
  const paused = 'Lekin ye vibhutiyan, [pause 0.5s] yahan aakar';
  const cues = [seg({ id: 'ahead1', textTarget: line }), seg({ id: 'ahead2', textTarget: 'Kuch aur, yahan bhi' })];
  const sent: string[][] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const ids = JSON.parse(init.body).cues.map((c: { id: string }) => c.id);
    sent.push(ids);
    // Only the first line takes marks; the second has no place for them.
    return new Response(JSON.stringify({ marked: ids.includes('ahead1') ? [{ id: 'ahead1', pausedTarget: paused }] : [], missed: ['ahead2'] }), { status: 200 });
  }) as typeof fetch;
  try {
    assert.equal(pausesLeftToMark(cues, 'hi'), 2);
    await markPausesAhead(cues, 'hi');
    assert.deepEqual(sent, [['ahead1', 'ahead2']]);
    assert.equal(pausesLeftToMark(cues, 'hi'), 0);
    // Sync asks: both answers are already here, nothing goes to the server.
    const got = await requestPauseMarks(cues, 'hi');
    assert.equal(sent.length, 1);
    assert.deepEqual(got.marked, [{ id: 'ahead1', line, pausedTarget: paused }]);
    assert.deepEqual(got.missed, ['ahead2']);
    // Mark pauses by hand asks again for the line that took none.
    await requestPauseMarks(cues, 'hi', { retryMissed: true });
    assert.deepEqual(sent[1], ['ahead2']);
    // A changed line is a new question.
    await requestPauseMarks([seg({ id: 'ahead1', textTarget: 'Lekin ye log, yahan aakar' })], 'hi');
    assert.deepEqual(sent[2], ['ahead1']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a Sync pressed while marks are being asked for waits for that answer', async () => {
  const cue = seg({ id: 'wait1', textTarget: 'Lekin ye vibhutiyan, yahan aakar' });
  let calls = 0;
  let answer: (r: Response) => void = () => {};
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    calls += 1;
    return new Promise<Response>((resolve) => (answer = resolve));
  }) as typeof fetch;
  try {
    const ahead = markPausesAhead([cue], 'hi');
    const sync = requestPauseMarks([cue], 'hi');
    answer(new Response(JSON.stringify({ marked: [{ id: 'wait1', pausedTarget: 'Lekin ye vibhutiyan, [pause 0.5s] yahan aakar' }] }), { status: 200 }));
    await ahead;
    assert.equal((await sync).marked.length, 1);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
test('Sync no longer cuts at every pause: forced cuts and estimated marks from 1.5.96 come off, the model marks stay', () => {
  const line = 'एक दो, तीन चार पाँच छह';
  const guessed = 'एक [pause 0.5s] दो, [pause 0.8s] तीन चार [pause 0.4s] पाँच छह';
  const cleared = withoutForcedCuts(seg({ textTarget: line, pausedTarget: guessed, pauseGuess: { paused: guessed, marks: [0, 2] }, cutEveryPause: true }));
  assert.equal(cleared.cutEveryPause, undefined);
  assert.equal(cleared.pauseGuess, undefined);
  assert.equal(cleared.pausedTarget, 'एक दो, [pause 0.8s] तीन चार पाँच छह');
  // Every mark estimated: none left.
  const allGuessed = withoutForcedCuts(seg({ pausedTarget: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर', pauseGuess: { paused: 'लेकिन ये विभूतियाँ, [pause 0.5s] यहाँ आकर', marks: [0] }, cutEveryPause: true }));
  assert.equal(allGuessed.pausedTarget, undefined);
  // A cue Sync never touched is the same object.
  const plain = seg();
  assert.equal(withoutForcedCuts(plain), plain);
});

test('marks asked for ahead go into the lines, and Review can tell a line being asked about from one with no place', async () => {
  const line = 'Lekin ye vibhutiyan, yahan aakar';
  const paused = 'Lekin ye vibhutiyan, [pause 0.5s] yahan aakar';
  const cues = [seg({ id: 'put1', textTarget: line }), seg({ id: 'put2', textTarget: 'Kuch aur, yahan bhi' }), seg({ id: 'put3', textTarget: 'Ye bhi, wahan se' })];
  let told = 0;
  const stop = watchPauseAnswers(() => (told += 1));
  const realFetch = globalThis.fetch;
  let answer: (r: Response) => void = () => {};
  globalThis.fetch = (() => new Promise<Response>((resolve) => (answer = resolve))) as typeof fetch;
  try {
    assert.equal(linesToPause(cues, 'hi'), true);
    const asked = markPausesAhead(cues, 'hi');
    assert.deepEqual(cues.map((c) => pauseAskOf(c, 'hi')), ['asking', 'asking', 'asking']);
    // The call for the third line failed: nothing is known of it, and it may be asked about again.
    answer(new Response(JSON.stringify({ marked: [{ id: 'put1', pausedTarget: paused }], missed: ['put2', 'put3'], failed: ['put3'] }), { status: 200 }));
    const marks = await asked;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(cues.map((c) => pauseAskOf(c, 'hi')), [null, 'no-place', null]);
    assert.ok(told >= 2 && pauseAnswersVersion() >= 2);
    const next = withPauseMarks(cues, marks)!;
    assert.equal(next[0].pausedTarget, paused);
    assert.equal(linesToPause(next.slice(0, 2), 'hi'), false);
    // Undo took the marks off: the answer is known, so they go back in without asking.
    assert.equal(linesToPause(cues.slice(0, 1), 'hi'), true);
    assert.equal(pausesLeftToMark(cues.slice(0, 1), 'hi'), 0);
    assert.equal(pausesLeftToMark(cues, 'hi'), 1);
  } finally {
    stop();
    globalThis.fetch = realFetch;
  }
});

test('marks go in by themselves only on lines the last Sync did not voice', () => {
  const cues = [seg({ id: 'a' }), seg({ id: 'b' }), seg({ id: 'c' })];
  assert.equal(unvoicedCues(cues, null), cues);
  assert.deepEqual(unvoicedCues(cues, { units: [{ cueIds: ['a'] }, { cueIds: ['b'], silent: true }] }).map((c) => c.id), ['b', 'c']);
});

test('pauses a Flow translation left out are not asked about again by themselves, only when the user asks or the line changes', async () => {
  const line = 'Lekin ye log, yahan aakar';
  const none = seg({ id: 'left1', textTarget: line, pausesLeftOut: { text: line } });
  const search = seg({ id: 'left2', textTarget: line, pausesLeftOut: { text: line, searching: true } });
  assert.deepEqual([none, search].map((c) => pauseAskOf(c, 'hi')), ['no-place', 'searching']);
  assert.equal(pausesLeftToMark([none, search], 'hi'), 0);
  assert.equal(linesToPause([none, search], 'hi'), false);
  const realFetch = globalThis.fetch;
  const asked: string[][] = [];
  globalThis.fetch = (async (_url, init) => {
    asked.push(JSON.parse(String((init as RequestInit).body)).cues.map((c: { id: string }) => c.id));
    return new Response(JSON.stringify({ marked: [{ id: 'left1', pausedTarget: 'Lekin ye log, [pause 0.5s] yahan aakar' }], missed: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await markPausesAhead([none, search], 'hi'), []);
    assert.deepEqual(asked, []);
    const { marked } = await requestPauseMarks([none], 'hi', { retryMissed: true });
    assert.deepEqual(asked, [['left1']]);
    assert.equal(pausesLeftOutOf(withPauseMarks([none], marked)![0]), null, 'marked now');
    // Reworded: what was found of the old words says nothing of the new.
    const reworded = { ...none, textTarget: 'Lekin ye log yahan aakar, dekho' };
    assert.equal(pausesLeftOutOf(reworded), null);
    assert.equal(linesToPause([reworded], 'hi'), true);
  } finally {
    globalThis.fetch = realFetch;
  }
});

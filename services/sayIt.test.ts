import test from 'node:test';
import assert from 'node:assert/strict';
import { applySay, comesInSeconds, fitToPicture, keepDraft, quickSay, saidWords, sayBase, sayChanged, sayNow, sayOptions, sayRowsChanged, withInSeconds, SayError, type SayAnswer } from './sayIt.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';

const room = { length: 20, aspect: 16 / 9 };
const answer = (change: Record<string, unknown>, ask = ''): SayAnswer => ({ change, note: '', ask });
const base = () => sayBase(2, 20, []);

test('the words are only ever copied from what was said', () => {
  assert.equal(saidWords('আলো আসছে', '"আলো আসছে" লেখাটা লাফিয়ে পড়ুক'), 'আলো আসছে');
  assert.equal(saidWords('আলো\nআসছে', '"আলো আসছে" দুই লাইনে'), 'আলো\nআসছে');
  // Another case: the user's own letters.
  assert.equal(saidWords('BEGIN AGAIN', 'show "Begin again" in red'), 'Begin again');
  // Written, translated or corrected by the model: not used.
  assert.equal(saidWords('Light is coming', '"আলো আসছে" লেখাটা'), null);
  assert.equal(saidWords('', 'x'), null);
  // The text's own words in capitals, when asked for.
  assert.equal(saidWords('BEGIN AGAIN', 'all capitals', 'Begin again'), 'BEGIN AGAIN');
});

test('a new text takes the settings and the words said, on the timeline', () => {
  const { item } = applySay(base(), answer({ text: 'আলো আসছে', animIn: 'bounce', animSeconds: 0.8, loop: 'glow', effect: 'neon', color: '#ffcc00', x: 0.5, y: 0.4 }), '"আলো আসছে" লাফিয়ে পড়ুক', room);
  assert.equal(item.text, 'আলো আসছে');
  assert.equal(item.animIn, 'bounce');
  assert.equal(item.loop, 'glow');
  assert.equal(item.start, 2);
  assert.equal(item.end, 6);
  const late = applySay(base(), answer({ text: 'A', start: 30, end: 40 }), '"A" at 30 s', room).item;
  assert.ok(late.start <= 19.5 && late.end <= 20 && late.end > late.start);
});

test('no words, or a question: nothing is made', () => {
  assert.throws(() => applySay(base(), answer({ animIn: 'bounce' }), 'make it bounce', room), SayError);
  assert.throws(() => applySay(base(), answer({ text: 'Made up title' }), 'a title about light', room), /quotes/);
  assert.throws(() => applySay(base(), answer({}, 'কোন লেখাটা?'), 'xyz', room), /কোন লেখাটা/);
  const had = { ...newTextItem(1, 20), text: 'Hi' };
  assert.throws(() => applySay(had, answer({}), 'xyz', room), SayError);
});

test('an existing text keeps its words and whatever was not said', () => {
  const had: TextItem = { ...newTextItem(1, 20), text: 'নতুন শুরু', size: 11, animIn: 'fade' };
  const { item, warn } = applySay(had, answer({ text: 'New beginning', color: '#ff0000' }), 'লাল করো', room);
  assert.equal(item.text, 'নতুন শুরু');
  assert.equal(item.color, '#ff0000');
  assert.equal(item.size, 11);
  assert.match(warn, /kept/);
  assert.deepEqual(sayChanged(had, item), ['color']);
  assert.deepEqual([...sayRowsChanged(had, item)], ['color']);
});

test('a name the app does not have leaves that setting as it was', () => {
  const had: TextItem = { ...newTextItem(1, 20), text: 'Hi', animIn: 'drop' };
  const { item } = applySay(had, answer({ animIn: 'superfly', effect: 'nothing', color: '#00ff00' }), 'green', room);
  assert.equal(item.animIn, 'drop');
  assert.equal(item.effect, had.effect);
});

test('an own animation takes the place of the ready one, even named beside it', () => {
  const own = { by: 'letters', gap: 60, layers: [{ prop: 'y', from: -3, to: 0, ms: 700, ease: 'bounce.out' }] };
  const { item } = applySay(base(), answer({ text: 'abc', animIn: 'bounce', build: { in: own } }), '"abc" drops', room);
  assert.equal(item.animIn, 'none');
  assert.equal(item.build?.in?.layers[0].ease, 'bounce.out');
  assert.ok(Math.abs(comesInSeconds(item) - 0.82) < 1e-6);
  assert.ok(Math.abs(comesInSeconds(withInSeconds(item, 2)) - 2) < 0.01);
  // Then a ready one again.
  const back = applySay(item, answer({ animIn: 'fade' }), 'just fade', room).item;
  assert.equal(back.animIn, 'fade');
  assert.equal(back.build?.in, undefined);
});

test('Slower and Faster move everything at another pace and undo each other', () => {
  const { item } = applySay(base(), answer({ text: 'abc', animIn: 'fade', animSeconds: 0.6, build: { in: { by: 'letters', gap: 50, layers: [{ prop: 'opacity', from: 0, to: 1, ms: 400 }] } }, keys: { x: [{ t: 0, v: 0.2 }, { t: 1, v: 0.8 }] } }), '"abc"', room);
  const slow = quickSay(item, 'slower', 16 / 9);
  assert.ok(comesInSeconds(slow) > comesInSeconds(item) * 1.45);
  assert.ok(Math.abs(slow.keys!.x![1].t - 1.5) < 1e-6);
  assert.ok(Math.abs(comesInSeconds(quickSay(slow, 'faster', 16 / 9)) - comesInSeconds(item)) < 0.01);
  // A move that fills the text's time does not run past its end.
  const full = { ...item, keys: { x: [{ t: 0, v: 0 }, { t: item.end - item.start, v: 1 }] } };
  assert.ok(quickSay(full, 'slower', 16 / 9).keys!.x![1].t <= item.end - item.start + 1e-6);
});

test('Keep: a new one joins in time order; a changed one keeps what was done by hand meanwhile', () => {
  const other: TextItem = { ...newTextItem(9, 20), text: 'later' };
  const draft = { ...base(), text: 'new' };
  assert.deepEqual(keepDraft([other], draft, null).map((t) => t.text), ['new', 'later']);
  const had: TextItem = { ...newTextItem(1, 20), text: 'Hi' };
  const meanwhile = { ...had, x: 0.9 };
  const [kept] = keepDraft([meanwhile, other], { ...had, color: '#ff0000' }, had);
  assert.equal(kept.color, '#ff0000');
  assert.equal(kept.x, 0.9);
  // Deleted meanwhile: it comes as a new one, nothing is lost.
  assert.equal(keepDraft([other], { ...had, color: '#ff0000' }, had).length, 2);
});

test('a text too wide is made to fit and moved inside', () => {
  const measure = (t: TextItem) => {
    const w = t.frame ? 0.88 : (t.size * t.text.length) / 200;
    const h = (t.size / 100) * (t.frame ? 2 : 1);
    return { x: t.x - w / 2, y: t.y - h / 2, w, h };
  };
  const wide = { ...base(), text: 'abcdefghijklmnopqrst', size: 10, x: 0.5, y: 0.02 };
  const fitted = fitToPicture(wide, 16 / 9, measure);
  assert.ok(measure(fitted).w <= 0.941);
  assert.ok(measure(fitted).y >= 0.029);
  assert.equal(fitToPicture({ ...wide, text: 'several words that run far too long', size: 12 }, 16 / 9, measure).frame?.w, 0.9);
  // One moving in from outside starts where it was told to.
  assert.equal(fitToPicture({ ...wide, x: -0.3, text: 'ab', keys: { x: [{ t: 0, v: -0.3 }] } }, 16 / 9, measure).x, -0.3);
});

test('the model is told every choice the app has, and only what a text may change', () => {
  const o = sayOptions();
  assert.ok(o.animIn.some((m) => m.id === 'bounce') && o.layers.length >= 15 && o.eases.some((e) => e.id === 'elastic'));
  assert.ok(!('id' in sayNow(newTextItem(0, 5))));
});

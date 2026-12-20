import test from 'node:test';
import assert from 'node:assert/strict';
import { KINETIC_STYLES, kineticBlocks, kineticTexts, markOf, saidWords } from './kineticText.ts';
import { faceFor } from './fontKinds.ts';
import { drawTextItem, newTextItem, normalizeTextItems, textFrameKey, textKinetic, textMotion, wordPoseAt, type TextItem } from './textOverlay.ts';

/** A canvas that only measures; what is written is kept with the opacity, font and softness it was written in. */
const measuringCtx = () => {
  const written: { text: string; alpha: number; font: string; filter: string }[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1, filter: 'none' };
  const stack: Record<string, unknown>[] = [];
  const px = () => Number(/(\d+)px/.exec(String(state.font))?.[1] ?? 10);
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === 'measureText') return (t: string) => ({ width: [...t].length * px() * 0.5 });
      if (key === 'fillText') return (text: string) => written.push({ text, alpha: Number(target.globalAlpha), font: String(target.font), filter: String(target.filter) });
      if (key === 'save') return () => stack.push({ ...target });
      if (key === 'restore') return () => Object.assign(target, stack.pop() ?? {});
      if (key in target) return target[key as string];
      return () => ({ addColorStop: () => undefined });
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, written };
};

const has = () => true;

test('hand marks: *big* and _soft_, the word kept without its marks', () => {
  assert.deepEqual(markOf('*CREATORS*'), { word: 'CREATORS', mark: 'big' });
  assert.deepEqual(markOf('_crazy_,'), { word: 'crazy,', mark: 'soft' });
  assert.deepEqual(markOf('plain'), { word: 'plain', mark: null });
});

test('words without their own times are spread over the line by length', () => {
  const words = saidWords([{ text: 'ab abcd', start: 0, end: 3 }]);
  assert.equal(words.length, 2);
  assert.equal(words[0].start, 0);
  assert.ok(Math.abs(words[0].end - 1) < 1e-9);
  assert.ok(Math.abs(words[1].end - 3) < 1e-9);
});

test('blocks close at most words, a pause and a sentence end', () => {
  const w = (text: string, start: number) => ({ text, start, end: start + 0.2 });
  const blocks = kineticBlocks([w('one', 0), w('two.', 0.3), w('three', 0.6), w('four', 2), w('five', 2.3), w('six', 2.6), w('seven', 2.9)], { maxWords: 3, pause: 0.5 });
  assert.deepEqual(
    blocks.map((b) => b.map((x) => x.text)),
    [['one', 'two.'], ['three'], ['four', 'five', 'six'], ['seven']]
  );
});

test('a reel stack: each word comes in as said, the big word bigger, the block pushed back when the next comes', () => {
  const lines = [
    { text: 'why do many creators add', start: 0, end: 1.5, words: [0, 0.2, 0.4, 0.6, 1.2].map((s, n) => ({ text: ['why', 'do', 'many', 'creators', 'add'][n], start: s, end: s + 0.18 })) },
    { text: '_crazy_ text', start: 2.2, end: 2.9 },
  ];
  const texts = kineticTexts(lines, { style: 'reelStack', installed: has, idPrefix: 't' });
  assert.equal(texts.length, 2);
  const [a, b] = texts;
  assert.equal(a.words?.['3']?.scale, KINETIC_STYLES[0].big!.scale, 'creators is the big word');
  assert.equal(a.text.includes('CREATORS'), true, 'a Latin big word in capitals');
  assert.equal(a.words?.['1']?.at, 0.2, 'do comes in when said (the block starts at 0: no lead before the video)');
  assert.ok(a.keys?.blur && a.keys.scale, 'pushed back');
  assert.equal(a.keys!.blur![0].t, b.start - a.start, 'pushed back as the next block starts');
  assert.ok(b.words?.['0']?.italic, 'the soft word slanted');
  assert.equal(b.words?.['0']?.color, '#ff9a3c');
  // Kept behind one block: with nothing after it, the first stays until the end of the second.
  assert.ok(a.end >= b.start);
  // Every text is one the app can save as it is.
  assert.deepEqual(normalizeTextItems(texts), texts);
});

test('Hindi words get Hindi faces, the big word narrower when no narrow face is on the computer', () => {
  const only = (fonts: string[]) => (f: string) => fonts.includes(f);
  assert.equal(faceFor('sans', 'क्यों बहुत', only(['Hind'])).font, 'Hind');
  const narrow = faceFor('condensed', 'क्रिएटर्स', only(['Hind', 'Nirmala UI']));
  assert.equal(narrow.font, 'Hind');
  assert.equal(narrow.wide, 0.8);
  assert.equal(faceFor('condensed', 'क्रिएटर्स', only(['Khand'])).wide, undefined);
  const soft = faceFor('serifItalic', 'पागल', only(['Tiro Devanagari Hindi']));
  assert.equal(soft.font, 'Tiro Devanagari Hindi');
  assert.equal(soft.italic, true);
  const texts = kineticTexts([{ text: 'कई *क्रिएटर्स* वीडियो पर', start: 0, end: 2 }], { installed: only(['Hind', 'Tiro Devanagari Hindi']) });
  assert.equal(texts[0].font, 'Hind');
  assert.equal(texts[0].words?.['1']?.scale, KINETIC_STYLES[0].big!.scale, 'the marked word is the big one');
  assert.equal(texts[0].text.includes('क्रिएटर्स'), true, 'Indian words are never changed');
});

test('a word before its time is not drawn; coming in it is fainter; then whole', () => {
  const look = { at: 1, in: 'fade' as const, inSeconds: 0.5 };
  assert.equal(wordPoseAt(look, 500)!.alpha, 0);
  const half = wordPoseAt(look, 1250)!.alpha;
  assert.ok(half > 0 && half < 1);
  assert.equal(wordPoseAt(look, 2000)!.alpha, 1);
  assert.equal(wordPoseAt({}, 0), null, 'a plain word is drawn as it is');
  assert.equal(wordPoseAt(look, undefined)!.alpha, 1, 'shown still: all in');
});

test('drawn: words not yet said are left out, a word in its own font, softness from keys', () => {
  const item: TextItem = {
    ...newTextItem(0, 10, 'k'),
    text: 'one two',
    size: 10,
    words: { '0': { at: 0 }, '1': { at: 1, font: 'Tiro Devanagari Hindi', italic: true } },
    keys: { blur: [{ t: 0, v: 0.2 }] },
  };
  assert.equal(textKinetic(item), true);
  const early = measuringCtx();
  drawTextItem(early.ctx, item, 1000, 1000, { ...textMotion(item, 0.5), ms: 500 });
  assert.deepEqual(early.written.filter((w) => w.alpha > 0).map((w) => w.text), ['one']);
  const late = measuringCtx();
  drawTextItem(late.ctx, item, 1000, 1000, { ...textMotion(item, 1.5), ms: 1500 });
  const two = late.written.find((w) => w.text === 'two')!;
  assert.match(two.font, /italic/);
  assert.match(two.font, /Tiro Devanagari Hindi/);
  assert.match(two.filter, /blur/);
  // A new picture every frame while it moves.
  assert.notEqual(textFrameKey(item, 500), textFrameKey(item, 540));
});

test('a word\'s own keys move it from its time on', () => {
  const look = { at: 0.5, keys: { scale: [{ t: 0, v: 1 }, { t: 1, v: 2 }], glow: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } };
  const p = wordPoseAt(look, 1000)!;
  assert.ok(Math.abs(p.scale - 1.5) < 1e-9);
  assert.ok(Math.abs(p.glow - 0.5) < 1e-9);
});

test('new word looks and keys survive saving; nonsense is dropped', () => {
  const [t] = normalizeTextItems([
    {
      ...newTextItem(0, 10, 'n'),
      words: { '0': { font: 'Eczar', italic: true, weight: 640, wide: 0.7, effect: 'neon', glow: '#ff8800', at: 0.3, in: 'slam', keys: { dx: [{ t: 0, v: 1 }], bad: [] } }, '1': { in: 'nope', wide: 1 } },
      keys: { blur: [{ t: 0, v: 9 }], glow: [{ t: 1, v: 1 }] },
    },
  ]);
  assert.deepEqual(t.words, { '0': { font: 'Eczar', italic: true, weight: 600, wide: 0.7, effect: 'neon', glow: '#ff8800', at: 0.3, in: 'slam', keys: { dx: [{ t: 0, v: 1 }] } } });
  assert.deepEqual(t.keys, { blur: [{ t: 0, v: 3 }], glow: [{ t: 1, v: 1 }] });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCase, joinedScript, normalizeShade, spacingFor, wrapLines } from './textShade.ts';
import { DEFAULT_CAPTION_STYLE, captionLayers, layoutCaption, lookPatch, normalizeCaptionStyle, normalizeLookPatch, styleForCue } from './captionStyle.ts';
import { normalizeTextItems, textLayers } from './textOverlay.ts';

// Every letter 10 px wide, a space 10 px too.
const measure = (t: string) => t.length * 10;

test('wrapLines: keep, one line, two even lines, as many as fit', () => {
  assert.deepEqual(wrapLines('ab cd\nef', 'keep', 100, measure), ['ab cd', 'ef']);
  assert.deepEqual(wrapLines('ab cd\nef', undefined, 100, measure), ['ab cd', 'ef']);
  assert.deepEqual(wrapLines('ab cd\nef', '1', 10, measure), ['ab cd ef']);
  // Fits on one line: stays one.
  assert.deepEqual(wrapLines('ab cd', '2', 100, measure), ['ab cd']);
  // Too wide: two lines as even as the words allow.
  assert.deepEqual(wrapLines('aaaa bb cc dddd', '2', 80, measure), ['aaaa bb', 'cc dddd']);
  assert.deepEqual(wrapLines('aa bb cc dd ee', 'auto', 50, measure), ['aa bb', 'cc dd', 'ee']);
});

test('applyCase changes Latin letters and leaves Indian scripts as they are', () => {
  assert.equal(applyCase('hello world', 'upper'), 'HELLO WORLD');
  assert.equal(applyCase('Hello World', 'lower'), 'hello world');
  assert.equal(applyCase('hello world', 'title'), 'Hello World');
  assert.equal(applyCase('ध्यान से', 'upper'), 'ध्यान से');
  assert.equal(applyCase('as is', 'as'), 'as is');
});

test('normalizeShade keeps what is set, in range, and nothing else', () => {
  assert.equal(normalizeShade(null), undefined);
  assert.equal(normalizeShade({}), undefined);
  assert.equal(normalizeShade({ junk: 1 }), undefined);
  const s = normalizeShade({ weight: 640, tracking: 9, lines: 'many', stroke: { on: true, width: 2, color: 'red' } });
  assert.equal(s?.weight, 600);
  assert.equal(s?.tracking, 1);
  assert.equal(s?.lines, undefined);
  assert.equal(s?.stroke?.width, 0.5);
  assert.equal(s?.stroke?.color, '#000000');
  assert.equal(s?.stroke?.outside, true);
});

test('a caption style without a fine look is unchanged by loading, and its layers say how it drew before', () => {
  assert.equal(normalizeCaptionStyle(DEFAULT_CAPTION_STYLE).shade, undefined);
  const l = captionLayers({ ...DEFAULT_CAPTION_STYLE, outline: 5.2 * 10.8 * 0.1, shadow: 'soft', background: 'strip' });
  assert.equal(l.stroke.on, true);
  assert.ok(Math.abs(l.stroke.width - 0.1) < 1e-9);
  assert.equal(l.shadow.on, true);
  assert.equal(l.box.cover, 'strip');
  assert.equal(captionLayers(DEFAULT_CAPTION_STYLE).glow.on, false);
});

test('layoutCaption: a caption moved right and aligned left', () => {
  const style = { ...DEFAULT_CAPTION_STYLE, size: 10, offsetX: 0.1, shade: { align: 'left' as const } };
  const l = layoutCaption('ab cd\nefg', style, 1000, 500, measure);
  // The block (50 wide) centred at 600: both lines start at 575.
  assert.equal(l.words[0].x, 575);
  assert.equal(l.words[2].x, 575);
  // Line height of its own.
  const tall = layoutCaption('a\nb', { ...DEFAULT_CAPTION_STYLE, size: 10, shade: { lineHeight: 2 } }, 1000, 500, measure);
  assert.equal(tall.words[1].y - tall.words[0].y, 100);
});

test('one caption’s own look: only what differs is kept, and it goes over the style for all', () => {
  const all = { ...DEFAULT_CAPTION_STYLE, shade: { tracking: 0.05 } };
  const next = { ...all, color: '#fde047', highlight: true, shade: { tracking: 0.05, lineHeight: 1.6 } };
  const patch = lookPatch(all, next);
  assert.deepEqual(patch, { color: '#fde047', shade: { lineHeight: 1.6 } });
  const drawn = styleForCue(all, patch);
  assert.equal(drawn.color, '#fde047');
  assert.deepEqual(drawn.shade, { tracking: 0.05, lineHeight: 1.6 });
  // Not a look setting: the caption's highlight follows all captions.
  assert.equal(drawn.highlight, false);
  assert.equal(lookPatch(all, all), undefined);
  assert.equal(styleForCue(all, undefined), all);
  assert.deepEqual(normalizeLookPatch({ size: 99, motion: 'x' }), { size: 15 });
});

test('a text keeps its fine look and turn through saving; without one it draws as before', () => {
  const [t] = normalizeTextItems([{ id: 'a', text: 'x', rotation: 12, shade: { lineHeight: 1.5, box: { on: true } } }]);
  assert.equal(t.rotation, 12);
  assert.equal(t.shade?.lineHeight, 1.5);
  assert.equal(t.shade?.box?.cover, 'line');
  const [plain] = normalizeTextItems([{ id: 'b', text: 'x' }]);
  assert.equal(plain.shade, undefined);
  assert.equal(plain.rotation, undefined);
  // A plain text's soft shadow and a box effect's box are what the Inspector shows before any change.
  assert.equal(textLayers(plain).shadow.on, true);
  assert.equal(textLayers({ ...plain, effect: 'box' }).box.on, true);
});

test('letter spacing in Hindi, Bangla or Tamil goes between the words, so no akshara or matra is pulled apart', () => {
  // English is spaced as asked.
  assert.deepEqual(spacingFor('Hello world', 6, 2), { letterPx: 6, wordPx: 2 });
  // धर्म क्षेत्र: 2 + 2 aksharas over 2 words → 2 letters' worth per word.
  assert.deepEqual(spacingFor('धर्म क्षेत्र', 6, 2), { letterPx: 0, wordPx: 14 });
  // আমি তোমাকে: 2 + 3 aksharas over 2 words → 2.5 letters' worth.
  assert.deepEqual(spacingFor('আমি তোমাকে', 4), { letterPx: 0, wordPx: 10 });
  assert.equal(spacingFor('வணக்கம் நண்பா', 3).letterPx, 0);
  // Squeezing an Indian script is left out; no spacing stays none.
  assert.deepEqual(spacingFor('नमस्ते दोस्त', -3, 1), { letterPx: 0, wordPx: 1 });
  assert.deepEqual(spacingFor('नमस्ते', 0, 0), { letterPx: 0, wordPx: 0 });
  assert.equal(joinedScript('Talk नमस्ते'), true);
  assert.equal(joinedScript('Talk'), false);
});

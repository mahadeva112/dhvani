import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lettersIn, fillFromScript, findState, gatherFinds, likeness, matchScript, motionFrom, replacementText, sameAs, textColours, type ScreenSample, type ScriptPair } from './screenText.ts';

const box = { x: 0.05, y: 0.8, w: 0.4, h: 0.08 };
const at = (t: number, ...texts: string[]): ScreenSample => ({ t, items: texts.map((text) => ({ text, kind: 'title' as const, box })) });

test('a text read in samples one after another is one find, half a step either side', () => {
  const finds = gatherFinds([at(0), at(1, 'Breathe in slowly'), at(2, 'Breathe in slowIy'), at(3, 'Breathe in slowly'), at(4)], 1, 600);
  assert.equal(finds.length, 1);
  assert.equal(finds[0].text, 'Breathe in slowly');
  assert.equal(finds[0].start, 0.5);
  assert.equal(finds[0].end, 3.5);
});

test('a sample without the text ends it; the same text later is a second find', () => {
  const finds = gatherFinds([at(0, 'Chapter 2'), at(1), at(2, 'Chapter 2')], 1, 600);
  assert.equal(finds.length, 2);
  assert.equal(sameAs(finds[0], finds).length, 2);
});

test('logos, filmed text and a text there most of the video are left out', () => {
  const logo: ScreenSample = { t: 0, items: [{ text: 'CH', kind: 'logo', box }, { text: 'EXIT', kind: 'scene', box }] };
  assert.equal(gatherFinds([logo], 1, 600).length, 0);
  const always = Array.from({ length: 100 }, (_, i) => at(i, 'watermark'));
  assert.equal(gatherFinds(always, 1, 100).length, 0);
});

test('a misread letter still reads as the same text', () => {
  assert.ok(likeness('Breathe in slowly', 'Breathe in sIowly') > 0.8);
  assert.equal(gatherFinds([at(0, 'Chapter 2'), at(1, 'Chapter 3')], 1, 600).length, 2);
});

const pairs: ScriptPair[] = [
  { line: 1, source: 'Welcome everyone, today we talk about breath.', target: 'आप सबका स्वागत है, आज हम साँस की बात करेंगे।', start: 0, end: 4 },
  { line: 2, source: 'Breathe in slowly.', target: 'धीरे-धीरे साँस लें।', start: 10, end: 12 },
  { line: 9, source: 'Breathe in slowly.', target: 'धीरे से साँस लें।', start: 300, end: 302 },
];

test('a found text takes the script line that says it, the nearest one on a tie', () => {
  assert.equal(matchScript('Breathe in slowly', 11, pairs)?.line, 2);
  assert.equal(matchScript('BREATHE IN SLOWLY', 299, pairs)?.line, 9);
  // A short title inside a long sentence is not that sentence.
  assert.equal(matchScript('Welcome', 1, pairs), null);
});

test('only finds with nothing of their own are filled from the script', () => {
  const finds = gatherFinds([at(10, 'Breathe in slowly'), at(11), at(12, 'Chapter 2')], 1, 600);
  const filled = fillFromScript([{ ...finds[0] }, { ...finds[1], replace: 'अध्याय 2' }], pairs);
  assert.equal(filled[0].replace, 'धीरे-धीरे साँस लें।');
  assert.equal(filled[0].line, 2);
  assert.equal(filled[1].replace, 'अध्याय 2');
  assert.equal(findState(filled[0]), 'ready');
  assert.equal(findState({ ...filled[0], replace: '' }), 'empty');
});

test('white letters on a dark band: text white, band dark', () => {
  const w = 20;
  const h = 10;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const letter = y >= 3 && y <= 6 && x >= 4 && x <= 15 && x % 2 === 0;
      data[i] = data[i + 1] = data[i + 2] = letter ? 250 : 20;
      data[i + 3] = 255;
    }
  const c = textColours(data, w, h);
  assert.equal(c.text, '#fafafa');
  assert.equal(c.band, '#141414');
});

test('a slow change at the edge is a fade, a jump is a cut', () => {
  assert.deepEqual(motionFrom([0, 0.3, 0.5, 0.7, 1], 0.1).kind, 'fade');
  assert.deepEqual(motionFrom([0, 0, 1, 1], 0.1).kind, 'cut');
});

test('the replacement sits in the old text\'s box over a cover, said from the script', () => {
  const [find] = gatherFinds([at(10, 'Breathe in slowly'), at(11)], 1, 600);
  const item = replacementText({ ...find, replace: 'धीरे-धीरे साँस लें', line: 2 }, { id: 't1', aspect: 16 / 9, cover: 'band' });
  assert.equal(item.text, 'धीरे-धीरे साँस लें');
  assert.ok(Math.abs(item.x - 0.25) < 1e-9 && Math.abs(item.y - 0.84) < 1e-9);
  assert.equal(item.cover?.kind, 'band');
  assert.ok(item.cover!.w > box.w && item.cover!.h > box.h);
  assert.deepEqual(item.screen, { from: 'Breathe in slowly', line: 2 });
  // A plate asked for without a picture stays a band.
  assert.equal(replacementText({ ...find, replace: 'x' }, { id: 't2', aspect: 1, cover: 'plate' }).cover?.kind, 'band');
});

test('stacked lines read as one are each their own find, going on when read apart', () => {
  const two = { text: 'Breathe in slowly\nMorning practice', kind: 'title' as const, box: { x: 0.05, y: 0.8, w: 0.4, h: 0.12 } };
  const top = { text: 'Breathe in slowly', kind: 'title' as const, box: { x: 0.05, y: 0.8, w: 0.4, h: 0.06 } };
  const low = { text: 'Morning practice', kind: 'title' as const, box: { x: 0.05, y: 0.86, w: 0.3, h: 0.04 } };
  const finds = gatherFinds([{ t: 2, items: [low] }, { t: 3, items: [two] }, { t: 4, items: [top, low] }, { t: 5, items: [] }], 1, 600);
  assert.deepEqual(finds.map((f) => [f.text, f.start, f.end]), [['Morning practice', 1.5, 4.5], ['Breathe in slowly', 2.5, 4.5]]);
});

test('in a plate of two lines, only the line asked for is boxed', () => {
  const w = 40;
  const h = 30;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Line one rows 4–10 (x 3–30), line two rows 18–22 (x 3–20), on a dark plate.
      const letter = ((y >= 4 && y <= 10 && x >= 3 && x <= 30) || (y >= 18 && y <= 22 && x >= 3 && x <= 20)) && x % 2 === 0;
      data[i] = data[i + 1] = data[i + 2] = letter ? 240 : 15;
      data[i + 3] = 255;
    }
  const top = lettersIn(data, w, h, 3, 11)!;
  assert.deepEqual([top.y0, top.y1, top.x0, top.x1], [4, 10, 4, 30]);
  assert.equal(top.text, '#f0f0f0');
  assert.equal(top.band, '#0f0f0f');
  // Where the model put it is a little off (it starts in the gap above): still line two.
  const low = lettersIn(data, w, h, 13, 23)!;
  assert.deepEqual([low.y0, low.y1], [18, 22]);
});

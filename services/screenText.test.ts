import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenStills, stillTracks } from './screenTextStills.ts';
import { boxOf, groupFinds, lettersIn, fillFromScript, placeOf, unsureFind, type ScreenFind, findState, gatherFinds, likeness, matchScript, motionOf, replacementText, textInFor, textOutFor, type Presence, sameAs, textColours, type ScreenSample, type ScriptPair } from './screenText.ts';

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

// The text all there: 200 px wide, 40 high, its middle at (200, 100).
const FULL: Presence = { n: 4000, x0: 100, x1: 299, y0: 80, y1: 119, cx: 200, cy: 100 };
const spot = (x0: number, x1: number, y0: number, y1: number, n = 2000): Presence => ({ n, x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 });
const NONE: Presence = { n: 0, x0: 0, x1: -1, y0: 0, y1: -1, cx: 0, cy: 0 };
const SHARES = [0, 0.3, 0.5, 0.7, 1];

test('how a text came in: cut, fade, slide, pop, punch, typewriter', () => {
  assert.equal(motionOf([0, 0, 1, 1], [NONE, NONE, FULL, FULL], FULL, 0.1).kind, 'cut');
  // In place, all of it, fainter.
  assert.equal(motionOf(SHARES, [NONE, spot(100, 299, 80, 119), spot(100, 299, 80, 119), spot(100, 299, 80, 119), FULL], FULL, 0.1).kind, 'fade');
  // From the left, its size kept.
  assert.deepEqual(motionOf(SHARES, [NONE, spot(20, 219, 80, 119), spot(60, 259, 80, 119), spot(90, 289, 80, 119), FULL], FULL, 0.1), { kind: 'slide', seconds: 0.4, side: 'left' });
  // From below.
  const up = motionOf(SHARES, [NONE, spot(100, 299, 110, 149), spot(100, 299, 95, 134), spot(100, 299, 85, 124), FULL], FULL, 0.1);
  assert.equal(up.kind, 'slide');
  assert.equal(up.side, 'down');
  // Growing round its middle.
  assert.equal(motionOf(SHARES, [NONE, spot(160, 239, 92, 107), spot(140, 259, 88, 111), spot(120, 279, 84, 115), FULL], FULL, 0.1).kind, 'pop');
  // Shrinking from big.
  assert.equal(motionOf(SHARES, [NONE, spot(0, 399, 40, 159), spot(50, 349, 60, 139), spot(80, 319, 70, 129), FULL], FULL, 0.1).kind, 'punch');
  // Its left edge in place, the right one growing.
  assert.equal(motionOf(SHARES, [NONE, spot(100, 159, 80, 119), spot(100, 209, 80, 119), spot(100, 259, 80, 119), FULL], FULL, 0.1).kind, 'typewriter');
  // Going off to the right, cut off at the edge of the spot looked at: a slide, not letters going.
  assert.deepEqual(motionOf(SHARES, [NONE, spot(250, 299, 80, 119, 800), spot(200, 299, 80, 119, 1200), spot(150, 299, 80, 119, 1500), FULL], FULL, 0.1), { kind: 'slide', seconds: 0.4, side: 'right' });
});

test('what was found becomes Video edit\'s animation, coming in and going', () => {
  assert.equal(textInFor({ kind: 'slide', seconds: 0.4, side: 'right' }), 'slideright');
  assert.equal(textInFor({ kind: 'slide', seconds: 0.4, side: 'down' }), 'slide');
  assert.equal(textInFor({ kind: 'typewriter', seconds: 0.4 }), 'typewriter');
  assert.equal(textInFor({ kind: 'cut', seconds: 0.1 }), 'none');
  assert.equal(textOutFor({ kind: 'slide', seconds: 0.4, side: 'left' }), 'slideoutleft');
  assert.equal(textOutFor({ kind: 'slide', seconds: 0.4, side: 'up' }), 'riseout');
  assert.equal(textOutFor({ kind: 'pop', seconds: 0.4 }), 'zoomout');
  assert.equal(textOutFor({ kind: 'typewriter', seconds: 0.4 }), 'untype');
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

test('for DaVinci, each replacement is a still in time order, its moves as fades', () => {
  const find = { id: 'f1', text: 'Breathe in slowly', kind: 'title' as const, start: 2, end: 7, box: { x: 0.1, y: 0.8, w: 0.3, h: 0.06 }, replace: 'धीरे-धीरे साँस लें।' };
  const late = replacementText({ ...find, start: 10, end: 12, look: { box: find.box, textColor: '#ffffff', bandColor: '#000000', in: { kind: 'slide', seconds: 0.4, side: 'left' }, out: { kind: 'cut', seconds: 0.1 } } }, { id: 't2', aspect: 16 / 9, cover: 'band' });
  const early = replacementText(find, { id: 't1', aspect: 16 / 9, cover: 'band' });
  const plain = { ...early, id: 't3', screen: undefined };
  // Video edit's own texts go too, numbered apart; screenOnly keeps the replacements.
  assert.deepEqual(screenStills([late, plain, early], 'Talk').map((s) => s.fileName), ['Talk - text 1.png', 'Talk - screen text 1.png', 'Talk - screen text 2.png']);
  assert.match(screenStills([late, plain, early], 'Talk')[0].name, /^Text 1 · /);
  const stills = screenStills([late, plain, early], 'Talk', true);
  assert.deepEqual(stills.map((s) => s.fileName), ['Talk - screen text 1.png', 'Talk - screen text 2.png']);
  assert.equal(stills[0].item.id, 't1');
  assert.equal(stills[1].start, 10);
  assert.equal(stills[1].fadeIn, 0.4);
  assert.equal(stills[1].fadeOut, 0);
  assert.match(stills[1].name, /^Screen text 2 · धीरे/);
});

test('for DaVinci, overlapping texts each get a track of their own, the lowest free one', () => {
  assert.deepEqual(
    stillTracks([
      { start: 0, length: 5 },
      { start: 2, length: 2 },
      { start: 4, length: 3 },
      { start: 5, length: 1 },
      { start: 9, length: 1 },
    ]),
    [0, 1, 1, 0, 0]
  );
});

test('a text typed in letter by letter is one find from its first letter', () => {
  const at = { x: 0.06, y: 0.78, w: 0.3, h: 0.07 };
  const samples: ScreenSample[] = [
    { t: 14, items: [] },
    { t: 15, items: [{ text: 'T', kind: 'title', box: { ...at, w: 0.03 } }] },
    { t: 16, items: [{ text: 'Type it out', kind: 'title', box: at }] },
    { t: 17, items: [{ text: 'Type it out', kind: 'title', box: at }] },
    { t: 18, items: [] },
  ];
  const finds = gatherFinds(samples, 1, 20);
  assert.equal(finds.length, 1);
  assert.equal(finds[0].text, 'Type it out');
  assert.equal(finds[0].start, 14.5);
});

const findOf = (text: string, more: Partial<ScreenFind> = {}): ScreenFind => ({ id: 'f', text, kind: 'title', start: 0, end: 3, box, replace: '', ...more });

test('a find says where it sits on the picture in words', () => {
  assert.equal(placeOf({ x: 0.05, y: 0.05, w: 0.4, h: 0.1 }), 'Top left');
  assert.equal(placeOf({ x: 0.25, y: 0.8, w: 0.5, h: 0.08 }), 'Bottom');
  assert.equal(placeOf({ x: 0.1, y: 0.85, w: 0.8, h: 0.08 }), 'Bottom');
  assert.equal(placeOf({ x: 0.4, y: 0.45, w: 0.2, h: 0.1 }), 'Centre');
  assert.equal(placeOf({ x: 0.75, y: 0.45, w: 0.2, h: 0.1 }), 'Middle right');
});

test('one short word, or a flash under half a second, is listed as unsure; drawn or placed ones never', () => {
  assert.equal(unsureFind(findOf('such')), true);
  assert.equal(unsureFind(findOf('no')), true);
  assert.equal(unsureFind(findOf('Introvert or Extrovert?')), false);
  assert.equal(unsureFind(findOf('2024')), false);
  assert.equal(unsureFind(findOf('Breathe in', { measured: true, start: 1, end: 1.3 })), true);
  assert.equal(unsureFind(findOf('such', { drawn: true })), false);
  assert.equal(unsureFind(findOf('such', { placed: true })), false);
});

test('the box a find is placed in is the measured one once measured', () => {
  const look = { box: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 }, textColor: '#fff', bandColor: '#000', in: { kind: 'cut' as const, seconds: 0.1 }, out: { kind: 'cut' as const, seconds: 0.1 } };
  assert.deepEqual(boxOf(findOf('Hi there')), box);
  assert.deepEqual(boxOf(findOf('Hi there', { look })), look.box);
});

test('subtitles go in the SRT group, titles and lower thirds in text animation; a hand pick wins', () => {
  const f = (id: string, text: string, kind: ScreenFind['kind'], b: ScreenFind['box'], extra: Partial<ScreenFind> = {}): ScreenFind => ({ id, text, kind, start: 0, end: 1, box: b, replace: '', ...extra });
  const low = (y: number) => ({ x: 0.3, y, w: 0.4, h: 0.05 });
  const finds = [
    f('a', 'Breathe in slowly now', 'title', low(0.84)),
    f('b', 'and let it all go', 'title', low(0.85)),
    f('c', 'one more time with me', 'title', low(0.83)),
    f('d', 'Sadhguru', 'title', { x: 0.05, y: 0.8, w: 0.2, h: 0.06 }),
    f('e', 'Chapter 2', 'title', { x: 0.35, y: 0.45, w: 0.3, h: 0.1 }),
    f('g', 'said by the model', 'caption', { x: 0.05, y: 0.1, w: 0.3, h: 0.05 }),
    f('h', 'moved by hand', 'caption', low(0.85), { group: 'motion' }),
  ];
  const g = groupFinds(finds);
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'g', 'h'].map((id) => g.get(id)), ['srt', 'srt', 'srt', 'motion', 'motion', 'srt', 'motion']);
  // One centred low text on its own is a title, not subtitles.
  assert.equal(groupFinds([finds[0], finds[3]]).get('a'), 'motion');
});

test('a find read mostly as a subtitle is a subtitle', () => {
  const read = (t: number, kind: 'title' | 'caption'): ScreenSample => ({ t, items: [{ text: 'we sat down together', kind, box }] });
  const [found] = gatherFinds([read(0, 'title'), read(1, 'caption'), read(2, 'caption')], 1, 600);
  assert.equal(found.kind, 'caption');
});

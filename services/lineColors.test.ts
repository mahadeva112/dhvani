import test from 'node:test';
import assert from 'node:assert/strict';
import { DAVINCI_AUDIO, LINE_HUES, ORIGINAL_HUE, clipColoursOf, timelineClipOf } from '../components/lineColors.ts';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("a line's wave is the line's colour, clear on its deep clip, and white reads on the name band", () => {
  for (const hue of LINE_HUES) {
    const { body, band, wave } = clipColoursOf(hue);
    for (const i of [1, 3, 5]) assert.ok(Math.abs(parseInt(wave.slice(i, i + 2), 16) - parseInt(hue.slice(i, i + 2), 16)) <= 3, `${wave} for ${hue}`);
    assert.ok(contrast(wave, body) >= 4.5, `${wave} on ${body}`);
    assert.ok(contrast('#ffffff', band) >= 7, `white on ${band}`);
  }
});

test("DaVinci green keeps its near-white wave", () => {
  assert.equal(timelineClipOf(DAVINCI_AUDIO).wave, 'rgba(240, 253, 244, 0.9)');
  assert.equal(timelineClipOf(LINE_HUES[0]), clipColoursOf(LINE_HUES[0]));
});

test('a clip of the original is told from every line, and lines side by side from each other', () => {
  const apart = (a: string, b: string) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
  const body = (hue: string) => clipColoursOf(hue).body;
  for (const [i, hue] of LINE_HUES.entries()) {
    assert.ok(apart(body(hue), body(ORIGINAL_HUE)) >= 25, `${hue} and the original`);
    assert.ok(apart(body(hue), body(LINE_HUES[(i + 1) % LINE_HUES.length])) >= 40, `${hue} and the next line`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanKey, cleanPictureFx, keyCube, keyMath, keyMask, keyPixel, keySettings, pictureFilters, vignetteLight } from './pictureTools.js';
import { ffmpegBinary } from './media.js';
import { lookFilter, lookSettings } from './videoExport.js';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} against ${b}`);

test('one colour: red is picked, skin beyond its width, greys and green are not', () => {
  const math = keyMath(cleanKey({ hue: 0, range: 15, shift: 0, sat: 0, light: 0 }));
  assert.equal(keyMask(math, 0.8, 0.1, 0.1), 1);
  for (const c of [[0.5, 0.5, 0.5], [0, 0, 0], [1, 1, 1], [0.1, 0.8, 0.1], [0.8, 0.6, 0.4]]) assert.equal(keyMask(math, ...c), 0, String(c));
});

test('one colour turned a third of the way round: red goes green, the rest is bit for bit as it was', () => {
  const math = keyMath(cleanKey({ hue: 0, range: 25, shift: 120, sat: 0, light: 0 }));
  const [r, g] = keyPixel(math, 0.8, 0.1, 0.1);
  assert.ok(g > r, `${r} ${g}`);
  assert.deepEqual(keyPixel(math, 0.2, 0.3, 0.8), [0.2, 0.3, 0.8]);
  const grey = keyMath(cleanKey({ hue: 0, range: 25, shift: 0, sat: -1, light: 0 }));
  const out = keyPixel(grey, 0.8, 0.1, 0.1);
  near(out[0], out[1], 0.01, 'greyed');
});

test('what a project or a request holds is made safe', () => {
  assert.equal(cleanKey({ hue: 'x' }), undefined);
  assert.deepEqual(cleanKey({ hue: -30, range: 500, sat: 9 }), { hue: 330, range: 90, shift: 0, sat: 1, light: 0 });
  assert.equal(cleanPictureFx({ sharpen: 0, grain: -1 }), undefined);
  assert.deepEqual(cleanPictureFx({ sharpen: 7, vignette: 0.5 }), { sharpen: 1, vignette: 0.5 });
  assert.equal(keySettings({ masks: [[1, 2, 3]], matrix: [] }), null);
  // Show is only the preview's.
  assert.equal('show' in keySettings(keyMath(cleanKey({ hue: 0, show: true }))), false);
});

test('ffmpeg draws them: the picked colour, a darker corner, specks, and the picture alone outside the look', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-picture-'));
  try {
    const math = keyMath(cleanKey({ hue: 0, range: 25, shift: 120, sat: 0, light: 0 }));
    const plain = { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1] };
    const run = (look, colour, frame = 0) => {
      const [safe] = lookSettings([{ ...plain, start: 0, end: 0.5, ...look }], 0, 2);
      if (safe.key) {
        safe.keyFile = path.join(dir, 'k.cube');
        fs.writeFileSync(safe.keyFile, keyCube(safe.key));
      }
      const res = spawnSync(binary, ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${colour}:s=160x90:r=10:d=1`, '-vf', `format=rgb24,${lookFilter(safe, 0)},format=rgb24,select=eq(n\\,${frame})`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 });
      assert.equal(res.status, 0, String(res.stderr));
      return res.stdout;
    };
    const at = (px, x, y) => [0, 1, 2].map((c) => px[(y * 160 + x) * 3 + c]);
    const want = keyPixel(math, 0.8, 0.1, 0.1).map((v) => v * 255);
    at(run({ key: math }, '0xCC1A1A'), 80, 45).forEach((v, c) => near(v, want[c], 3, `channel ${c}`));
    const dark = run({ fx: { vignette: 0.6 } }, '0xC0C0C0');
    near(at(dark, 80, 45)[0], 192, 3, 'the middle');
    near(at(dark, 1, 1)[0], 192 * vignetteLight(0.6, 0.98), 8, 'the corner');
    const grain = run({ fx: { grain: 0.5 } }, '0x808080');
    const reds = Array.from({ length: 160 * 90 }, (_, i) => grain[i * 3]);
    const spread = Math.max(...reds) - Math.min(...reds);
    assert.ok(spread > 25 && spread < 60, `grain spans ${spread}`);
    near(reds.reduce((a, b) => a + b) / reds.length, 128, 3, 'grain keeps the brightness');
    // After the look's end.
    at(run({ key: math, fx: { vignette: 1 } }, '0xCC1A1A', 8), 1, 1).forEach((v, c) => near(v, [204, 26, 26][c], 3, `outside ${c}`));
    assert.equal(pictureFilters(undefined), '');
    // The vignette works on red, green and blue, never on a video's own brightness (its blacks sank by 4 levels, 2026-12-24).
    assert.match(pictureFilters({ sharpen: 0.4, vignette: 0.5 }), /format=rgb24,vignette=[^,]+,format=rgb24$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a film glow: kept with its spread, stronger where it is bright, and nothing where it is dark', async () => {
  const { BLOOM_SPREAD, cleanPictureFx, glowsOf, pictureFilters } = await import('./pictureTools.js');
  assert.deepEqual(cleanPictureFx({ halation: 0.4, halationSpread: 0.7, bloom: 0, bloomSpread: 0.9, grainSize: 1 }), { halation: 0.4, halationSpread: 0.7 });
  assert.deepEqual(cleanPictureFx({ bloom: 0.5, bloomSpread: BLOOM_SPREAD, grain: 0.2, grainSize: 0.5 }), { bloom: 0.5, grain: 0.2, grainSize: 0.5 });
  assert.equal(cleanPictureFx({ halationSpread: 1, grainSize: 1 }), undefined);
  const [bloom, halation] = glowsOf({ halation: 1, bloom: 1 });
  assert.deepEqual([bloom.name, halation.name], ['bloom', 'halation']);
  assert.ok(bloom.sigma > halation.sigma);
  const lit = (g, rgb) => g.rows.map((r) => Math.max(0, r.mix.reduce((s, v, i) => s + v * rgb[i], 0) - r.less));
  const [r, g, b] = lit(halation, [1, 1, 1]);
  assert.ok(Math.abs(r - 1) < 0.001 && g < 0.35 && b < 0.15, 'white comes back red');
  assert.deepEqual(lit(halation, [0.5, 0.5, 0.5]), [0, 0, 0]);
  assert.deepEqual(lit(bloom, [0.4, 0.4, 0.4]), [0, 0, 0]);
  // Nothing of it in the filters of a look that has none, so an older project's MP4 is as it was.
  assert.equal(pictureFilters({ grain: 0.3, vignette: 0.2 }, 'e'), 'format=yuv444p,noise=c0s=20:c0f=t+u:e,format=rgb24,vignette=a=0.2100:e,format=rgb24');
  const names = (s) => [...s.matchAll(/\[(\w+)\]/g)].map((m) => m[1]);
  const [one, two] = [pictureFilters({ bloom: 1 }), pictureFilters({ bloom: 1 })];
  assert.ok(names(one).every((n) => !names(two).includes(n)), 'two looks never share a name');
});

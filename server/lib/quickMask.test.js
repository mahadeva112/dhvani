import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chromaGeq, chromaMatrix } from './clipFx.js';
import { ffmpegBinary } from './media.js';
import { colourOut, movingMask, sidesMask, stillMask } from './quickMask.js';

const [W, H, FRAMES] = [320, 180, 6];
/** What `filters` makes of a moving, coloured picture that is half see-through on the right: its frames, r g b a. */
const made = (binary, filters, clear = true) => {
  const source = `testsrc2=s=${W}x${H}:r=10,format=gbrap${clear ? `,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(X,200),120,255)'` : ''}`;
  const { stdout, stderr } = spawnSync(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', source, '-filter_complex', `[0:v]${filters},format=rgba[o]`, '-map', '[o]', '-frames:v', String(FRAMES), '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 26 });
  assert.equal(stdout.length, W * H * 4 * FRAMES, String(stderr).slice(-400));
  return stdout;
};
/** How far apart two are where something is seen: on average, and at most. Not the last upright line: there geq now and then reads a pixel of another row. */
const apart = (a, b) => {
  let sum = 0;
  let most = 0;
  for (let i = 0; i < a.length; i += 4) {
    if ((i / 4) % W === W - 1) continue;
    for (let k = 0; k < 4; k++) {
      const d = k === 3 ? Math.abs(a[i + 3] - b[i + 3]) : Math.abs(a[i + k] * a[i + 3] - b[i + k] * b[i + 3]) / 255;
      sum += d;
      most = Math.max(most, d);
    }
  }
  return { mean: sum / a.length, most };
};
/** The same sum by geq, for every pixel: slow, and what the preview draws. */
const slow = (inside, enable = '') => `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${inside}'${enable ? `:${enable}` : ''}`;
const binary = await ffmpegBinary();
const skip = binary ? false : 'no ffmpeg';

test('a mask that stays is the same as worked out on every picture', { skip }, () => {
  const inside = `clip((1-hypot(((X+0.5)/W-0.5)/0.25,((Y+0.5)/H-0.4)/0.3))/0.2,0,1)`;
  for (const sum of [inside, `(1-${inside})`]) {
    const { mean, most } = apart(made(binary, slow(sum)), made(binary, stillMask(sum)));
    assert.ok(mean < 0.3 && most <= 2, `${mean} ${most}`);
  }
});

test('sides that move, for a while or always, and any mask that moves', { skip }, () => {
  const across = `gte(X,W*(0.1+0.3*T))*lt(X,W*0.9)`;
  const down = `gte(Y,H*0.2)*lt(Y,H*(1-0.5*T))`;
  const size = { width: W, height: H };
  const wipe = `lt((X+0),${W}*clip(T/0.4,0,1))`;
  const on = `enable='lt(t,0.4)'`;
  const iris = `lt(hypot((X+0)-160,(Y+0)-90),clip(T/0.4,0,1)*180)`;
  for (const [was, is] of [
    [slow(`${across}*${down}`), sidesMask({ across, down, ...size })],
    [slow(wipe, on), sidesMask({ across: wipe, ...size, enable: on })],
    [slow(down), sidesMask({ down, ...size })],
    [slow(iris, on), movingMask(iris, on)],
  ]) {
    const { mean, most } = apart(made(binary, was), made(binary, is));
    assert.ok(mean < 0.3 && most <= 2, `${mean} ${most}: ${is}`);
  }
});

test('a colour taken out is the matrix the preview runs, whatever it is and with clear parts kept', { skip }, () => {
  for (const key of [{ color: '#00c800', strength: 0.5, spill: 0.5 }, { color: '#00ff00', strength: 1, spill: 1 }, { color: '#1040ff', strength: 0, spill: 0.3 }]) {
    const m = chromaMatrix(key);
    for (const clear of [true, false]) {
      const { mean, most } = apart(made(binary, chromaGeq(m), clear), made(binary, colourOut(m, { opaque: !clear }), clear));
      assert.ok(mean < 0.6 && most <= 12, `${JSON.stringify(key)} ${clear}: ${mean} ${most}`);
    }
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { GPU_SHADERS, gpuAvailable, runGpu, setGpuEnabled } from './gpu.ts';
import { EFFECT_PARAMS, GPU_FASTER, fbm, gpuJobFor } from './effects.ts';
import type { EffectType } from './model.ts';

const fx = { w: 1920, h: 1080, s: 1, pc: { t: 0 } };

test('without WebGL (as here) the GPU path says no and leaves the picture to the CPU', () => {
  assert.equal(gpuAvailable(), false);
  const fake = { canvas: {} as never, ctx: {} as never };
  assert.equal(runGpu(fake, { passes: [{ shader: 'copy' }] }, 4, 4), false);
  setGpuEnabled(false);
  assert.equal(gpuAvailable(), false);
  setGpuEnabled(true);
});

test('every effect sent to the GPU has a job there, made of shaders that exist', () => {
  const seen = new Set<string>();
  for (const type of GPU_FASTER) {
    const p: Record<string, unknown> = { ...EFFECT_PARAMS[type] };
    // Settings that do something (a wipe at 0 % does nothing and needs no job).
    if ('completion' in p) p.completion = 40;
    if ('amount' in p && type === 'tint') p.amount = 100;
    const job = gpuJobFor({ type: type as EffectType, p: p as never }, fx);
    assert.ok(job, type);
    for (const pass of job!.passes) {
      assert.ok(GPU_SHADERS.includes(pass.shader), `${type}: ${pass.shader}`);
      seen.add(pass.shader);
    }
  }
  assert.ok(seen.size >= 9);
});

test('positions go to the GPU with y up: a radial wipe centred near the top is near the top there too', () => {
  const job = gpuJobFor({ type: 'radialWipe', p: { completion: 50, center: [100, 50] } }, fx)!;
  const c = job.passes[0].uniforms!.u_center as number[];
  assert.deepEqual(c, [100, 1030]);
});

test('noise: the same picture every time, smooth from pixel to pixel, within 0-1', () => {
  const a = fbm(1.25, 3.5, 0.2, 6);
  assert.equal(fbm(1.25, 3.5, 0.2, 6), a);
  assert.ok(a > 0 && a < 1);
  assert.ok(Math.abs(fbm(1.25, 3.5, 0.2, 6) - fbm(1.2501, 3.5, 0.2, 6)) < 0.01);
  let lo = 1;
  let hi = 0;
  for (let k = 0; k < 400; k++) {
    const v = fbm(k * 0.37, k * 0.11, 0, 4);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  assert.ok(lo >= 0 && hi <= 1 && hi - lo > 0.3);
});

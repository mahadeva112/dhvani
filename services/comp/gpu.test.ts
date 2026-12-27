import test from 'node:test';
import assert from 'node:assert/strict';
import { GPU_SHADERS, gpuAvailable, runGpu, setGpuEnabled } from './gpu.ts';
import { EFFECT_PARAMS, GPU_FASTER, fbm, gpuJobFor } from './effects.ts';
import type { Comp, EffectType, Layer } from './model.ts';
import { layerIsStill } from './render.ts';
import { walls } from './mesh.ts';
import { frameAt, audioKeys } from './media.ts';
import { pinMatrix } from './dynamics.ts';
import { loadSandbox, runSandbox } from './sandbox.ts';
import { normalizeComp } from './model.ts';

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
      const shader = pass.shader as (typeof GPU_SHADERS)[number];
      assert.ok(GPU_SHADERS.includes(shader), `${type}: ${shader}`);
      seen.add(shader);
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

test('still layers: drawn once only when nothing on them (or their parents) changes with time', () => {
  const text = (id: string, extra: Partial<Layer> = {}): Layer => ({ id, type: 'text', text: { text: 'A' }, ...extra });
  const comp: Comp = {
    w: 100,
    h: 100,
    fps: 30,
    duration: 2,
    layers: [
      text('plain'),
      text('oneKey', { transform: { opacity: { k: [{ t: 0, v: 50 }] } } }),
      text('keyed', { transform: { opacity: { k: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } }),
      text('expr', { transform: { rotation: { x: 'time * 10' } } }),
      text('child', { parent: 'keyed' }),
      text('wiggly', { text: { text: 'A', animators: [{ props: { opacity: 0 }, selectors: [{ type: 'wiggly' }] }] } }),
      text('echo', { effects: [{ type: 'echo' }] }),
      { id: 'pre', type: 'precomp', precomp: { comp: 'x' } },
      text('deep', { threeD: true }),
    ],
  };
  const still = Object.fromEntries(comp.layers.map((l) => [l.id, layerIsStill(comp, l.id)]));
  assert.deepEqual(still, { plain: true, oneKey: true, keyed: false, expr: false, child: false, wiggly: false, echo: false, pre: false, deep: false });
});


test('extrusion merges straight walls and keeps internal counters', () => {
  const pixels = new Uint8ClampedArray(36).fill(255);
  assert.equal(walls(pixels,3,3)?.length,4*6);
  pixels[19] = 0;
  assert.equal(walls(pixels,3,3)?.length,8*6);
  assert.equal(walls(pixels.fill(0),3,3)?.length,0);
});

test('pin maps all four corners to normalized source coordinates', () => {
  const points = [[34,40],[260,30],[280,164],[10,200]];
  const m = pinMatrix(points)!;
  for (const [i,[x,y]] of points.entries()) {
    const [u,v,z] = m.map(([a,b,c]) => a*x+b*y+c);
    assert.ok(Math.abs(u/z-[0,1,1,0][i]) < 1e-6);
    assert.ok(Math.abs(v/z-[0,0,1,1][i]) < 1e-6);
  }
  assert.equal(pinMatrix(points.map(()=>[0,0])),null);
});

test('media import preserves long WebP frames and uses local time', () => {
  const src = 'data:image/webp;base64,'+'a'.repeat(200100);
  const second = src+'b';
  const comp = normalizeComp({layers:[{id:'m',type:'image',image:{src,w:1,h:1,frames:[second],fps:25}}]})!;
  const media = comp.layers[0].image!;
  assert.equal(frameAt(media,-1),src);
  assert.equal(frameAt(media,0.04),second);
  assert.equal(layerIsStill(comp,'m'),false);
  assert.equal(layerIsStill({...comp,layers:[{type:'shape',id:'p',particles:{}}]},'p'),false);
});

test('audio keys combine both channels without phase cancellation, release then reset', () => {
  const keys = audioKeys([Float32Array.of(0,1,0), Float32Array.of(0,-1,0)],30,30,1);
  assert.equal(keys[0].v,0);
  assert.equal(keys[1].v,100);
  assert.ok(keys[2].v > 0 && keys[2].v < 100);
  assert.equal(keys[3].v,0);
});

test('js expressions have bounded execution, fresh globals and no host access', async () => {
  await loadSandbox();
  assert.deepEqual(runSandbox('js: function f(a){return a*2} let v=0; for(let i=0;i<3;i++)v+=i;return [v,f(audioLevel)]',{audioLevel:4}),[3,8]);
  assert.equal(runSandbox('js: globalThis.x=1;return typeof fetch+typeof process+typeof document',{}),'undefinedundefinedundefined');
  assert.throws(()=>runSandbox('js: while(true){}',{}));
  assert.equal(runSandbox('js: return typeof x',{}),'undefined');
});

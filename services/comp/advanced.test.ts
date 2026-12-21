import test from 'node:test';
import assert from 'node:assert/strict';
import { fitBoard, features } from './planar.ts';
import { bounceY, emitterPreset } from './dynamics.ts';
import { beatsOf } from './media.ts';
import { measureTitle } from './reference.ts';
import { normalizeComp } from './model.ts';
import { layerHandles, layerIsStill } from './render.ts';
import { buildPreset } from './presets.ts';

test('a planar fit rejects a moving foreground feature', () => {
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const pairs = [...corners, [0.5, 0.3], [0.2, 0.3], [0.8, 0.6]].map((from) => ({
    from,
    to: [from[0] * 0.8 + 0.05, from[1] * 0.9 + 0.03],
  }));
  pairs[5].to = [1, 0];
  const result = fitBoard(pairs, corners, 0.005)!;
  assert.ok(result);
  for (let i = 0; i < 4; i++) assert.ok(Math.hypot(result[i][0] - pairs[i].to[0], result[i][1] - pairs[i].to[1]) < 1e-6);
  assert.equal(fitBoard(pairs.slice(0, 3), corners, 0.01), null);
  assert.deepEqual(features({ w: 50, h: 50, px: new Float32Array(2500) }, corners), []);
});

test('ballistic floor, bounce, and default emitter controls', () => {
  assert.equal(bounceY(0, 100, 1, 50, 0.5), 50);
  assert.equal(bounceY(0, 100, 1.5, 50, 0.5), 37.5);
  assert.equal(bounceY(0, 100, 8, 50, 0.5), 50);
  assert.ok(Number(emitterPreset('fire').gravity) < 0);
  assert.ok(Number(emitterPreset('water').gravity) > 0);
});

test('transients trigger independent pulses with no repeated times', () => {
  const levels = Array.from({ length: 90 }, (_, i) => ({ t: i / 30, v: i % 15 === 0 ? 100 : 5 }));
  const keys = beatsOf(levels, 30);
  assert.equal(keys.filter((k) => k.v === 100).length, 6);
  assert.ok(keys.slice(1).every((k, i) => k.t > keys[i].t));
});

test('video analysis locates a bright moving title and rejects a blank frame', () => {
  const data = new Uint8ClampedArray(100 * 50 * 4);
  assert.equal(measureTitle(data, 100, 50), null);
  for (let y = 15; y < 25; y++) for (let x = 10; x < 60; x++) data.fill(255, (y * 100 + x) * 4, (y * 100 + x + 1) * 4);
  const title = measureTitle(data, 100, 50)!;
  assert.deepEqual([title.cx, title.cy, title.angle], [34.5, 19.5, 0]);
});

test('animation controls survive normalization and dolly changes perspective', () => {
  const c = normalizeComp({
    w: 640,
    h: 360,
    gpuComposite: true,
    layers: [
      {
        type: 'camera',
        id: 'cam',
        camera: {
          zoom: 800,
          dolly: {
            k: [
              { t: 0, v: 0 },
              { t: 1, v: 200 },
            ],
          },
        },
      },
      { type: 'solid', id: 's', threeD: true, solid: { w: 200, h: 100, color: '#fff' }, metallic: 90, roughness: 21 },
      { type: 'image', id: 'clip', image: { src: '', clip: 'my-file', w: 640, h: 360 } },
    ],
  })!;
  assert.ok(c.gpuComposite);
  assert.equal(c.layers[1].metallic, 90);
  assert.ok(layerHandles(c, 's', 1)!.corners[1][0] > layerHandles(c, 's', 0)!.corners[1][0]);
  assert.equal(layerIsStill(c, 'clip'), false);
  assert.equal(buildPreset('studio-metal', { text: 'TITLE' })!.layers[0].threeD, true);
});

test('motion workspace keeps soundtrack, markers and bypass settings through JSON', () => {
  const comp = normalizeComp({layers:[{type:'text',id:'t',locked:true,skipTransform:true,transform:{position:[20,40]}}], markers:[1,2],soundtrack:{id:'tone:Atmosphere',name:'Atmosphere',fps:30,levels:[12,22,88],muted:true}})!
  assert.deepEqual(normalizeComp(JSON.parse(JSON.stringify(comp))),comp)
  assert.deepEqual(comp.markers,[1,2])
  assert.equal(comp.soundtrack?.muted,true)
  assert.equal(comp.layers[0].locked,true)
  assert.deepEqual(layerHandles(comp,'t',0)?.anchor.slice(0,2),[960,540])
  assert.equal(normalizeComp({...comp,soundtrack:{...comp.soundtrack,id:'unknown'}})?.soundtrack,undefined)
})

import { flowOrder, type Flow } from './model.ts';
test('Fusion shares branches and rejects cycles and missing inputs on reload',()=>{
 const flow:Flow={out:'m',nodes:[{id:'a',kind:'scene',x:0,y:0},{id:'b',kind:'effect',effect:{type:'invert'},a:'a',x:1,y:0},{id:'m',kind:'merge',a:'a',b:'b',x:2,y:0}]}
 assert.deepEqual(flowOrder(flow)?.map(n=>n.id),['a','b','m'])
 assert.equal(normalizeComp({layers:[],flow})?.flow?.out,'m')
 for(const id of ['m','missing']){flow.nodes[1].a=id;assert.equal(normalizeComp({layers:[],flow})?.flow,undefined)}
})

test('merge mix accepts zero and rejects invalid opacity',()=>{
 const flow:Flow={out:'m',nodes:[{id:'a',kind:'scene',x:0,y:0},{id:'m',kind:'merge',a:'a',b:'a',opacity:0,x:1,y:1}]}
 assert.equal(normalizeComp({layers:[],flow})?.flow?.nodes[1].opacity,0)
 flow.nodes[1].opacity=2
 assert.equal(normalizeComp({layers:[],flow})?.flow,undefined)
})

test('Fusion mattes require two valid inputs, retain shared branches and reject invalid modes', () => {
  const flow: Flow = { out: 'key', nodes: [
    { id: 'a', kind: 'scene', x: 0, y: 0 },
    { id: 'b', kind: 'effect', a: 'a', effect: { type: 'primaryGrade' }, x: 10, y: 0 },
    { id: 'key', kind: 'matte', a: 'a', b: 'b', matteMode: 'lumaInv', x: 20, y: 0 },
  ] };
  assert.deepEqual(flowOrder(flow)?.map(node => node.id), ['a', 'b', 'key']);
  assert.equal(normalizeComp({ layers: [], flow })?.flow?.nodes[2].matteMode, 'lumaInv');
  assert.equal(normalizeComp({ layers: [], flow: { ...flow, nodes: [...flow.nodes.slice(0,2), { ...flow.nodes[2], matteMode:'bad' }] } })?.flow, undefined);
  flow.nodes[2].b = 'key';
  assert.equal(flowOrder(flow), undefined);
  delete flow.nodes[2].b;
  assert.equal(flowOrder(flow), undefined);
});

test('primary grade respects neutral values, transparency and tone ranges', async () => {
  const { gradePixels } = await import('./effects.ts');
  const pixels = new Uint8ClampedArray([0,0,0,255, 100,100,100,140, 255,255,255,255, 10,20,30,0]);
  const original = pixels.slice();
  gradePixels(pixels, { type:'primaryGrade' }, { t:0 });
  assert.deepEqual(pixels, original);
  gradePixels(pixels, { type:'primaryGrade', p:{ shadows:50, temperature:25 } }, { t:0 });
  assert.ok(pixels[0] > 0);
  assert.ok(pixels[4] > pixels[6]);
  assert.equal(pixels[7], 140);
  assert.deepEqual(pixels.slice(12), original.slice(12));
});

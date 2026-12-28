import test from 'node:test';
import assert from 'node:assert/strict';
import { packGlb, sampleGlb } from '../../bench/glbSample.ts';
import { bonesOf, boundsOf, drawnNodes, fitOf, openGlb, parseGlb, poseOf, withImages } from './glb.ts';
import { apply } from './mat.ts';
import { copyOf, normalizeComp } from './model.ts';
import { applyOps, describeComp } from './ops.ts';
import { unreadIn } from './unread.ts';

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const near = (a: number[], b: number[], by = 0.002) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < by, `${a} is not near ${b}`));

test('a model is read whole: shapes, pictures, bones and animations', () => {
  const s = parseGlb(sampleGlb({ mime: 'image/png', bytes: png }));
  assert.deepEqual([s.meshes.length, s.images.length, s.skins.length], [4, 1, 1]);
  assert.deepEqual(s.animations.map((a) => [a.name, a.seconds]), [['Bend', 2], ['Turn', 2]]);
  assert.equal(s.materials[0].baseTex!.image, 0);
  assert.deepEqual([s.materials[1].metallic, s.materials[2].alpha], [1, 'blend']);
  assert.deepEqual([...s.images[0].bytes], [...png]);
  // The ball brought no normals: each points out from its middle.
  const ball = s.meshes[1][0];
  near([...ball.normal.subarray(3 * 700, 3 * 700 + 3)], [...ball.position.subarray(3 * 700, 3 * 700 + 3)], 0.02);
});

test('it lies in a layer the right way up, its middle at the place, its longest side 1', () => {
  const s = parseGlb(sampleGlb());
  const pose = poseOf(s, -1, 0);
  const { dims, fit } = fitOf(boundsOf(s, pose));
  assert.equal(Math.max(...dims), 1);
  const top = apply(fit, 3, 4, 0);
  const foot = apply(fit, 3, 0, 0);
  assert.ok(top[1] < foot[1], 'what is up in the model is up in the picture');
  near([(top[1] + foot[1]) / 2], [0], 0.01);
  assert.ok(apply(fit, 0, 0, 2)[2] < apply(fit, 0, 0, -2)[2], 'its front is towards the viewer');
});

test('bones bend it and parts turn, between two keys and round again', () => {
  const s = parseGlb(sampleGlb());
  const tip = (t: number, animation = 0) => {
    const pose = poseOf(s, animation, t);
    const bones = bonesOf(s, 0, pose);
    return apply([...bones.subarray(16, 32)], 0, 4, 0);
  };
  near(tip(0), [3, 4, 0]);
  near(tip(1), [3 + 2 * Math.sin(1), 2 + 2 * Math.cos(1), 0]);
  near(tip(0.5), [3 + 2 * Math.sin(0.5), 2 + 2 * Math.cos(0.5), 0]);
  // "Turn" carries everything round: a quarter at 1 s.
  near(apply(poseOf(s, 1, 1)[1], 0, 0, 0), [0, 1, 2.6]);
  assert.equal(drawnNodes(s).length, 4);
});

test('what cannot be opened is said in words', () => {
  const plain = openGlb(sampleGlb());
  const with_ = (more: object) => packGlb({ ...plain.json, ...more }, [plain.bin!], plain.bin!.length);
  assert.throws(() => parseGlb(with_({ extensionsRequired: ['KHR_draco_mesh_compression'] })), /packed with Draco/);
  assert.throws(() => parseGlb(with_({ buffers: [{ uri: 'robot.bin', byteLength: 4 }] })), /save it as one \.glb/);
  assert.throws(() => parseGlb(with_({ scenes: [], nodes: [], meshes: [] })), /nothing to show/);
  assert.throws(() => parseGlb(new TextEncoder().encode('solid cube\nfacet normal')), /not a glTF model/);
  assert.throws(() => parseGlb(sampleGlb().subarray(0, 4000)), /cut short/);
});

test('its pictures are changed for smaller ones, all else as it was', () => {
  const was = sampleGlb({ mime: 'image/png', bytes: png });
  const now = parseGlb(withImages(was, new Map([[0, { mime: 'image/webp', bytes: new Uint8Array([1, 2, 3]) }]])));
  assert.deepEqual([now.images[0].mime, [...now.images[0].bytes]], ['image/webp', [1, 2, 3]]);
  const before = parseGlb(was);
  assert.deepEqual([...now.meshes[3][0].weights!], [...before.meshes[3][0].weights!]);
  assert.deepEqual([...now.animations[1].channels[0].values], [...before.animations[1].channels[0].values]);
});

test('a comp keeps its model whole and its copies share it', () => {
  const src = `data:model/gltf-binary;base64,${'A'.repeat(900_000)}`;
  const comp = normalizeComp({ w: 1920, h: 1080, duration: 4, layers: [{ id: 'm', type: 'model', model: { src, name: 'Robot', size: 500, surroundings: 'moon', animations: [{ name: 'Walk', seconds: 1 }] } }] })!;
  assert.equal(comp.layers[0].model!.src.length, src.length);
  assert.deepEqual([comp.layers[0].threeD, comp.layers[0].model!.surroundings], [true, undefined]);
  const next = applyOps(comp, [{ op: 'key', layer: 'm', path: 'transform.rotationY', t: 0, v: 0 }, { op: 'set', layer: 'm', path: 'model.spin', value: 30 }]);
  assert.equal(next.layers[0].model!.src, src);
  assert.equal((describeComp(next).layers[0] as { model?: { name: string } }).model!.name, 'Robot');
  assert.deepEqual(copyOf({ a: [1, { b: undefined, c: 'x' }] }), { a: [1, { c: 'x' }] });
  assert.equal(normalizeComp({ layers: [{ type: 'model', model: { src: 'https://x.y/z.glb' } }] })!.layers[0].model, undefined);
  assert.match(unreadIn({ layers: [{ type: 'model', name: 'R', model: { src, surroundings: 'moon', animation: 'Run', animations: [{ name: 'Walk' }] } }] }).join(' '), /no surroundings "moon".*no animation "Run" \(it has: Walk\)/);
  assert.match(unreadIn({ layers: [{ type: 'model' }] })[0], /has no 3D model/);
});

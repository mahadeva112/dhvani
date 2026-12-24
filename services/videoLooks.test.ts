import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL_GRADE, colorLean, lookAt, lookMath, normalizeGrade, looksForExport, newLook, showVersion, normalizeLooks, svgMatrixValues, type VideoLook } from './videoLooks.ts';

test('a look at no strength changes nothing, at full strength is the look itself', () => {
  assert.deepEqual(lookMath({ look: 'mono', strength: 0 }), { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1] });
  const full = lookMath({ look: 'faded', strength: 1 });
  assert.deepEqual(full.slope, [0.85, 0.85, 0.85]);
  assert.deepEqual(full.intercept, [0.08, 0.08, 0.08]);
});

test('half strength is halfway between no change and the look', () => {
  const half = lookMath({ look: 'faded', strength: 0.5 });
  assert.deepEqual(half.slope, [0.925, 0.925, 0.925]);
  assert.deepEqual(half.intercept, [0.04, 0.04, 0.04]);
});

test('the last look on the lane that covers a time is the one shown', () => {
  const looks: VideoLook[] = [
    { id: 'a', start: 0, end: 10, look: 'warm', strength: 1 },
    { id: 'b', start: 5, end: 8, look: 'mono', strength: 1 },
  ];
  assert.equal(lookAt(looks, 6)?.id, 'b');
  assert.equal(lookAt(looks, 9)?.id, 'a');
  assert.equal(lookAt(looks, 10), null);
});

test('saved looks are checked: unknown looks, bad times and too short ones are dropped', () => {
  const kept = normalizeLooks([
    { id: 'x', start: 4, end: 9, look: 'cool', strength: 3 },
    { id: 'y', start: 1, end: 2, look: 'made-up', strength: 1 },
    { id: 'z', start: 2, end: 2.1, look: 'warm', strength: 1 },
    { id: 'w', start: 0, end: 3, look: 'sepia' },
    null,
  ]);
  assert.deepEqual(kept.map((l) => [l.id, l.strength]), [['w', 1], ['x', 1]]);
  assert.deepEqual(normalizeLooks('nope'), []);
});

test('a new look starts at the playhead and stays inside the video', () => {
  const look = newLook('warm', 28, 30);
  assert.equal(look.start, 28);
  assert.equal(look.end, 30);
  assert.equal(newLook('warm', 30, 30).start, 29.8);
});

test('the export gets only the looks in the kept stretch, cut to it', () => {
  const looks: VideoLook[] = [
    { id: 'a', start: 0, end: 4, look: 'warm', strength: 1 },
    { id: 'b', start: 3, end: 12, look: 'mono', strength: 0.5 },
    { id: 'c', start: 20, end: 25, look: 'cool', strength: 1 },
    { id: 'd', start: 6, end: 7, look: 'night', strength: 0 },
  ];
  const out = looksForExport(looks, 5, 15);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].start, out[0].end], [5, 12]);
});

test('the SVG matrix leaves alpha alone', () => {
  const values = svgMatrixValues(lookMath({ look: 'warm', strength: 0 })).split(' ').map(Number);
  assert.equal(values.length, 20);
  assert.deepEqual(values.slice(15), [0, 0, 0, 1, 0]);
});

test('Colour at its neutral settings changes nothing', () => {
  const m = lookMath({ look: 'grade', strength: 1, grade: NEUTRAL_GRADE });
  assert.deepEqual(m.slope, [1, 1, 1]);
  assert.deepEqual(m.intercept, [0, 0, 0]);
  assert.deepEqual(m.gamma, [1, 1, 1]);
  assert.deepEqual(m.matrix, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test('Colour: lift raises the blacks, gain the whites, gamma bends the middle, a colour leans one channel', () => {
  const lift = lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, lift: { master: 0.1, color: '#ffffff' } } });
  assert.deepEqual(lift.intercept, [0.1, 0.1, 0.1]);
  assert.deepEqual(lift.slope, [0.9, 0.9, 0.9]);
  const gain = lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, gain: { master: 1.2, color: '#ffffff' } } });
  assert.deepEqual(gain.slope, [1.2, 1.2, 1.2]);
  const mids = lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, gamma: { master: 0.5, color: '#ffffff' } } });
  assert.ok(mids.gamma.every((g) => g < 1));
  const warm = lookMath({ look: 'grade', strength: 1, grade: { ...NEUTRAL_GRADE, gain: { master: 1, color: '#ff0000' } } });
  assert.ok(warm.slope[0] > 1 && warm.slope[1] < 1 && warm.slope[2] < 1);
});

test('a saved Colour is made safe', () => {
  const g = normalizeGrade({ lift: { master: 9, color: 'red' }, contrast: -3, hue: 400 });
  assert.equal(g.lift.master, 0.5);
  assert.equal(g.lift.color, '#ffffff');
  assert.equal(g.contrast, 0);
  assert.equal(g.hue, 180);
  assert.equal(colorLean('#808080').every((v) => Math.abs(v) < 1e-9), true);
});

import {lookPixel} from './colourTools.ts'
import {angleSequence} from './editWorkspace.ts'
test('serial grades isolate hues, survive reload and bypass',()=>{
 const l=normalizeLooks([{...newLook('grade',0,10),nodes:[{look:'mono',strength:1,hue:0,range:35}]}])[0]
 const sample=lookPixel(lookMath(l))
 const [r,g]=sample(1,0,0)
 assert.ok(Math.abs(r-g)<.001)
 assert.deepEqual(sample(0,1,0),[0,1,0])
 assert.equal(lookMath({...l,nodes:[{...l.nodes![0],bypass:true}]}).lut,undefined)
})
test('multicam aligns offsets on an unused track without changing the audio',()=>{
 const angle={id:'a',file:new File([],'camera.mp4'),kind:'video' as const,duration:8}
 const cuts=angleSequence([{at:3,angle,offset:1},{at:0,angle,offset:0}],6,[])
 assert.deepEqual(cuts.map(c=>[c.track,c.from,c.start,c.length]),[[2,0,0,3],[2,4,3,3]])
 assert.ok(cuts[0].compound?.id===cuts[1].compound?.id)
 assert.throws(()=>angleSequence([{at:0,angle,offset:-1}],6,[]))
})

test('parallel correction samples the original grade and survives a project reload',()=>{
 const input={...newLook('grade',0,10),nodes:[{look:'mono',strength:1,hue:0,range:180},{look:'warm',strength:1,hue:0,range:35}]}
 const serial=normalizeLooks([input])[0]
 const parallel=normalizeLooks([{...input,nodes:[input.nodes[0],{...input.nodes[1],parallel:true}]}])[0]
 const px=(grade:VideoLook)=>lookPixel(lookMath(grade))(.75,.125,.125)
 assert.notDeepEqual(px(serial),px(parallel))
 assert.deepEqual(px(parallel),px(normalizeLooks([parallel])[0]))
})

test('a look keeps its picked colour, picture effects and versions through a save, and a version swap brings each back', () => {
  const look = { id: 'a', start: 0, end: 5, look: 'grade' as const, strength: 1, key: { hue: 349, range: 25, shift: -120, sat: 0, light: 0 }, fx: { vignette: 0.5 } };
  const two = showVersion(look, 1);
  assert.deepEqual(two.fx, look.fx);
  const changed = { ...two, fx: { sharpen: 1 }, key: undefined };
  const [saved] = normalizeLooks(JSON.parse(JSON.stringify([changed])));
  assert.deepEqual([saved.version, saved.fx, saved.key], [1, { sharpen: 1 }, undefined]);
  const back = showVersion(saved, 0);
  assert.deepEqual([back.version, back.fx, back.key, back.start, back.end], [0, look.fx, look.key, 0, 5]);
  assert.deepEqual(showVersion(back, 1).fx, { sharpen: 1 });
  // What the MP4 gets: the sums, at the look's strength, never its versions.
  const [sent] = looksForExport([{ ...look, strength: 0.5 }], 0, 5) as unknown as Record<string, unknown>[];
  assert.deepEqual(sent.fx, { vignette: 0.25 });
  assert.ok(sent.key && !('versions' in sent));
});

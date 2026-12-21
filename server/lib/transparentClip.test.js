import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { clipArgs, freeName, rateArg } from './transparentClip.js';

test('a clip never replaces a file: the next free name gets a number', () => {
  const taken = new Set([path.join('D:', 'x', 'Talk.mov'), path.join('D:', 'x', 'Talk 2.mov')]);
  assert.equal(freeName(path.join('D:', 'x'), 'Talk', '.mov', (f) => taken.has(f)), path.join('D:', 'x', 'Talk 3.mov'));
  assert.equal(freeName(path.join('D:', 'x'), 'A:b', '.mov', () => false), path.join('D:', 'x', 'A_b.mov'));
});

test('ProRes 4444 with alpha at an exact rate', () => {
  assert.equal(rateArg(29.97), '30000/1001');
  assert.equal(rateArg(25), '25');
  const args = clipArgs({ list: 'l.ffconcat', fps: 23.976, frames: 96, width: 1920, height: 1080, out: 'o.mov' });
  assert.ok(args.includes('prores_ks') && args.includes('4444'));
  assert.ok(args.join(' ').includes('format=yuva444p10le'));
  assert.equal(args[args.indexOf('-frames:v') + 1], '96');
  assert.equal(args[args.indexOf('-r') + 1], '24000/1001');
});

test('WebM uses VP9 with alpha and no ProRes encoder flags', () => {
  const args = clipArgs({list:'a.ffconcat',fps:30,frames:3,width:320,height:240,out:'a.webm',webm:true});
  assert.ok(args.includes('libvpx-vp9'));
  assert.ok(args.join(' ').includes('format=yuva420p'));
  assert.ok(!args.includes('-alpha_bits'));
});

test('soundtrack exports map the separate audio stem with the right codec', () => {
  for (const webm of [true,false]){
    const args=clipArgs({list:'a.ffconcat',fps:30,frames:90,width:320,height:180,out:'out',music:'dub.wav',webm})
    assert.equal(args[args.indexOf('-c:a')+1],webm?'libopus':'pcm_s16le')
    assert.ok(args.includes('1:a:0')&&!args.includes('-an'))
    assert.equal(args[args.indexOf('-t')+1],'3')
  }
})

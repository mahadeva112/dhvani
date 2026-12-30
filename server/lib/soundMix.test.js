import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { COMP_START, Compressor, LoudnessMeter, SoundMixer, cleanSound, eqGainAt, integratedLufs, listenForCleanUp, soundNeeded } from './soundMix.js';
import { isMono, renderSoundMix } from './soundRender.js';
import { ffmpegBinary } from './media.js';

const SR = 48000;
const tone = (hz, seconds, amp = 0.2) => Float32Array.from({ length: Math.round(seconds * SR) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
/** The same noise every run. */
const noise = (n, amp, seed = 1) => {
  let s = seed;
  return Float32Array.from({ length: n }, () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return amp * (s / 2 ** 31 - 1);
  });
};
const rms = (x, from = 0, to = x.length) => {
  let e = 0;
  for (let i = from; i < to; i++) e += x[i] * x[i];
  return Math.sqrt(e / (to - from));
};
const db = (v) => 20 * Math.log10(v);
/** Runs a mix over whole buffers, in the preview's 128-sample blocks. */
const mixOf = (mix, { dub, original, music }, { layout, span, start = 0 } = {}) => {
  const mixer = new SoundMixer(SR, { layout, instant: true });
  mixer.set(mix, { span });
  const n = dub.length;
  const outs = Array.from({ length: mixer.channels }, () => new Float32Array(n));
  const cut = (x, at) => [0, 1].map(() => (x ? Float32Array.from({ length: 128 }, (_, i) => x[at + i] ?? 0) : new Float32Array(128)));
  for (let at = 0; at < n; at += 128) {
    const out = outs.map(() => new Float32Array(128));
    mixer.run({ dub: cut(dub, at), original: cut(original, at), music: cut(music, at) }, out, 128, start + at / SR);
    out.forEach((b, ch) => outs[ch].set(b.subarray(0, Math.min(128, n - at)), at));
  }
  return { outs, latency: mixer.latency };
};

test('with nothing set, the dub comes out sample for sample and on time', () => {
  const dub = noise(SR, 0.5);
  const { outs, latency } = mixOf({ duck: false }, { dub });
  assert.equal(latency, 0);
  assert.deepEqual(outs[0], dub);
  assert.deepEqual(outs[1], dub);
});

test('one channel is one channel, however ffmpeg says it', () => {
  assert.equal(isMono('  Stream #0:0: Audio: pcm_f32le ([3][0][0][0] / 0x0003), 48000 Hz, 1 channels, flt, 1536 kb/s'), true);
  assert.equal(isMono('  Stream #0:0: Audio: pcm_s16le, 48000 Hz, mono, s16, 768 kb/s'), true);
  assert.equal(isMono('  Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo, fltp, 192 kb/s'), false);
  assert.equal(isMono('  Stream #0:1: Audio: ac3, 48000 Hz, 5.1(side), fltp'), false);
  assert.equal(isMono(), false);
});

test('only settings that do something are kept, in range', () => {
  assert.equal(cleanSound({ dub: { gain: 0, noise: 0, eq: [0, 0, 0, 0, 0], comp: COMP_START } }), undefined);
  assert.deepEqual(cleanSound({ dub: { noise: 140, lowCut: 5 }, music: { pan: -300, nope: 1 } }), { dub: { noise: 100 }, music: { pan: -100 } });
  assert.equal(soundNeeded({ master: { layout: '5.1' } }), false);
  assert.equal(soundNeeded({ sound: { dub: { hum: 20 } } }), true);
  assert.equal(soundNeeded({ master: { ceilingDb: -1 } }), true);
});

test('the EQ changes a tone by what its graph shows', () => {
  const eq = [6, 0, -9, 0, 4];
  for (const hz of [60, 1000, 12000]) {
    const { outs } = mixOf({ sound: { dub: { eq } }, duck: false }, { dub: tone(hz, 1) });
    const change = db(rms(outs[0], SR / 2) / rms(tone(hz, 1), SR / 2));
    assert.ok(Math.abs(change - eqGainAt(eq, hz)) < 0.1, `${hz} Hz: ${change} against ${eqGainAt(eq, hz)}`);
  }
});

test('noise under a voice goes down, the voice stays', () => {
  const n = 6 * SR;
  const hiss = noise(n, 0.01);
  // A "voice": a tone in half-second words.
  const voice = tone(440, 6, 0.3).map((v, i) => (Math.floor(i / (SR / 2)) % 2 ? v : 0));
  const dub = voice.map((v, i) => v + hiss[i]);
  const { outs, latency } = mixOf({ sound: { dub: { noise: 60 } }, duck: false }, { dub });
  assert.equal(latency, 1024);
  const at = (s) => Math.round(s * SR) + latency;
  const gap = db(rms(outs[0], at(4.15), at(4.4)) / rms(dub, at(4.15) - latency, at(4.4) - latency));
  const word = db(rms(outs[0], at(4.6), at(4.9)) / rms(voice, at(4.6) - latency, at(4.9) - latency));
  assert.ok(gap < -12, `the gap fell only ${gap} dB`);
  assert.ok(Math.abs(word) < 0.5, `the voice changed ${word} dB`);
});

test('a room ringing on after a word is shortened', () => {
  const n = 4 * SR;
  const dry = noise(n, 0.3).map((v, i) => (i % SR < SR / 4 ? v : 0));
  const ring = noise(n, 0.3, 7).map((v, i) => (i % SR >= SR / 4 ? v * 10 ** ((-3 * ((i % SR) - SR / 4)) / (0.5 * SR)) : 0));
  const dub = dry.map((v, i) => v + ring[i]);
  const { outs, latency } = mixOf({ sound: { dub: { echo: 100 } }, duck: false }, { dub });
  const part = (x, a, b, d = 0) => rms(x, Math.round(a * SR) + d, Math.round(b * SR) + d);
  assert.ok(db(part(outs[0], 2.35, 2.5, latency) / part(dub, 2.35, 2.5)) < -6);
  assert.ok(db(part(outs[0], 2.02, 2.05, latency) / part(dub, 2.02, 2.05)) > -3);
});

test('hum, low cut, de-ess and gate each take out their own', () => {
  const change = (sound, x, from = 0.6) => {
    const { outs } = mixOf({ sound: { dub: sound }, duck: false }, { dub: x });
    return db(rms(outs[0], from * SR) / rms(x, from * SR));
  };
  assert.ok(change({ hum: 100 }, tone(50, 2)) < -30);
  assert.ok(Math.abs(change({ hum: 100 }, tone(1000, 2))) < 0.3);
  assert.ok(change({ hum: 100, humHz: 60 }, tone(60, 2)) < -30);
  assert.ok(change({ lowCut: 80 }, tone(30, 2)) < -15);
  assert.ok(change({ deEss: 100 }, tone(8000, 2)) < -8);
  assert.ok(Math.abs(change({ deEss: 100 }, tone(300, 2))) < 0.1);
  assert.ok(change({ gate: -40 }, tone(440, 2, 0.002)) < -20);
  assert.ok(Math.abs(change({ gate: -40 }, tone(440, 2, 0.2))) < 0.01);
});

test('the original waits for the dub when only the dub is cleaned, and both stay together', () => {
  const click = new Float32Array(SR);
  click[20000] = 0.5;
  const { outs, latency } = mixOf({ sound: { dub: { noise: 30 } }, original: true, originalDb: 0, duck: false }, { dub: new Float32Array(SR), original: click });
  assert.equal(outs[0].indexOf(Math.max(...outs[0])), 20000 + latency);
});

test('the music dips under the dub, and only the track set not to stays', () => {
  const music = tone(200, 3, 0.1);
  const dub = tone(700, 3, 0.2);
  const only = (sound) => {
    const { outs } = mixOf({ duck: true, duckDb: -9, sound }, { dub, music });
    return db(rms(outs[0].map((v, i) => v - dub[i]), 2 * SR) / rms(music, 2 * SR));
  };
  assert.ok(only() < -7 && only() > -20, String(only()));
  assert.ok(Math.abs(only({ music: { duck: false } })) < 0.01);
});

test('the limiter never passes its ceiling, and leaves quiet sound alone', () => {
  const dub = noise(2 * SR, 1.8);
  const { outs, latency } = mixOf({ master: { ceilingDb: -3 }, duck: false }, { dub });
  assert.ok(Math.max(...outs[0].map(Math.abs)) <= 10 ** (-3 / 20) + 1e-6);
  const quiet = tone(440, 1, 0.1);
  const soft = mixOf({ master: { ceilingDb: -3 }, duck: false }, { dub: quiet });
  for (let i = 0; i < 40000; i++) assert.ok(Math.abs(soft.outs[0][i + latency] - quiet[i]) < 1e-6);
});

test('three bands with nothing to turn down add up to the same level', () => {
  for (const hz of [90, 200, 1000, 4000, 9000]) {
    const x = tone(hz, 1, 0.01);
    const { outs } = mixOf({ master: { bands: [-1, 0, 0] }, duck: false }, { dub: x });
    assert.ok(Math.abs(db(rms(outs[0], SR / 2) / rms(x, SR / 2))) < 0.1, `${hz}`);
  }
});

test('automation and the ramp follow the timeline', () => {
  const dub = new Float32Array(4 * SR).fill(0.5);
  const auto = mixOf({ master: { automation: [{ t: 11, v: 0 }, { t: 13, v: -20 }] }, duck: false }, { dub }, { start: 10 }).outs[0];
  assert.ok(Math.abs(db(auto[2 * SR] / 0.5) + 10) < 0.05);
  assert.ok(Math.abs(db(auto[3.5 * SR] / 0.5) + 20) < 0.05);
  const ramp = mixOf({ master: { startDb: -12, endDb: 0 }, duck: false }, { dub }, { start: 10, span: { start: 10, end: 14 } }).outs[0];
  assert.ok(Math.abs(db(ramp[2 * SR] / 0.5) + 6) < 0.05);
});

test('5.1 puts the dub in the centre and the bed in front and behind', () => {
  const dub = tone(700, 1, 0.2);
  const music = tone(200, 1, 0.1);
  const { outs } = mixOf({ duck: false, master: { layout: '5.1', rearDb: -12 } }, { dub, music }, { layout: '5.1' });
  assert.equal(outs.length, 6);
  assert.ok(Math.abs(outs[2][5000] - dub[5000]) < 1e-6 && Math.abs(outs[0][5000] - music[5000]) < 1e-6);
  assert.equal(rms(outs[3]), 0);
  assert.ok(Math.abs(db(rms(outs[4]) / rms(music)) + 12) < 0.01);
});

test('a -23 dB sine at 997 Hz in both channels measures -23 LUFS', () => {
  const x = tone(997, 4, 10 ** (-23 / 20));
  const steps = [];
  new LoudnessMeter(SR).run([x, x], x.length, (p) => steps.push(p));
  assert.ok(Math.abs(integratedLufs(steps) + 23) < 0.1, String(integratedLufs(steps)));
});

test('Listen finds hiss and hum, and leaves a clean voice as it is', () => {
  const n = 8 * SR;
  const voice = Float32Array.from({ length: n }, (_, i) => (i % SR < 0.6 * SR ? 0.2 * Math.sin((2 * Math.PI * 300 * i) / SR) : 0));
  const clean = listenForCleanUp([[voice.map((v, i) => v + 1e-4 * Math.sin(i * 0.9))]], SR);
  assert.deepEqual([clean.noise, clean.hum, clean.deEss, clean.lowCut], [0, 0, 0, 0]);
  const hiss = noise(n, 0.012);
  const dirty = listenForCleanUp([[voice.map((v, i) => v + hiss[i] + 0.02 * Math.sin((2 * Math.PI * 60 * i) / SR) + 0.01 * Math.sin((2 * Math.PI * 120 * i) / SR))]], SR);
  assert.ok(dirty.noise >= 30, `noise ${dirty.noise}`);
  assert.ok(dirty.hum >= 20 && dirty.humHz === 60, `hum ${dirty.hum} at ${dirty.humHz}`);
  assert.equal(listenForCleanUp([[new Float32Array(SR)]], SR), null);
});

const wav = (file, channels) => {
  const n = channels[0].length;
  const data = Buffer.alloc(n * channels.length * 4);
  for (let i = 0; i < n; i++) channels.forEach((c, ch) => data.writeFloatLE(c[i], (i * channels.length + ch) * 4));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20);
  head.writeUInt16LE(channels.length, 22);
  head.writeUInt32LE(SR, 24);
  head.writeUInt32LE(SR * channels.length * 4, 28);
  head.writeUInt16LE(channels.length * 4, 32);
  head.writeUInt16LE(32, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
};

test('real ffmpeg: the file is the preview\'s sound, on time; the compressor is ffmpeg\'s own', async (t) => {
  const binary = await ffmpegBinary();
  if (!binary) return t.skip('no ffmpeg');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-sound-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const read = (file, args = [], channels = 1) => {
    const raw = execFileSync(binary, ['-hide_banner', '-loglevel', 'error', '-i', file, ...args, '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 28 });
    const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    return Array.from({ length: channels }, (_, ch) => x.filter((_v, i) => i % channels === ch));
  };
  const words = noise(4 * SR, 0.4).map((v, i) => (Math.floor(i / 9000) % 2 ? v : v * 0.02));
  wav(path.join(dir, 'dub.wav'), [words]);
  wav(path.join(dir, 'music.wav'), [tone(220, 4, 0.2), tone(330, 4, 0.2)]);

  const [theirs] = read(path.join(dir, 'dub.wav'), ['-af', `acompressor=threshold=${(10 ** (-24 / 20)).toFixed(6)}:ratio=3:attack=15:release=180`]);
  const mine = Float32Array.from(words);
  const comp = new Compressor(SR);
  comp.set({ threshold: 10 ** (-24 / 20), ratio: 3, attack: 15, release: 180 });
  comp.run([mine], mine.length);
  let worst = 0;
  for (let i = 0; i < mine.length; i++) worst = Math.max(worst, Math.abs(mine[i] - theirs[i]));
  assert.ok(worst < 1e-3, `off by ${worst}`);

  const mix = { sound: { dub: { noise: 20, eq: [0, 0, 3, 0, 0] }, music: { gain: -3 } }, master: { ceilingDb: -1 }, duck: true, duckDb: -9 };
  const output = path.join(dir, 'out.wav');
  await renderSoundMix({ binary, dub: { file: path.join(dir, 'dub.wav'), mono: true }, tracks: [{ file: path.join(dir, 'music.wav'), mono: false }], mix, start: 1, duration: 2, output });
  const [left, right] = read(output, [], 2);
  assert.equal(left.length, 2 * SR);
  const stereo = new SoundMixer(SR, { instant: true });
  stereo.set({ ...mix, tracks: true }, { span: { start: 1, end: 3 } });
  const n = 128;
  const got = new Float32Array(2 * SR + 8192);
  for (let at = 0; at < got.length; at += n) {
    const slice = (x) => Float32Array.from({ length: n }, (_, i) => x[SR + at + i] ?? 0);
    const out = [new Float32Array(n), new Float32Array(n)];
    stereo.run({ dub: [slice(words), slice(words)], original: [new Float32Array(n), new Float32Array(n)], music: [slice(tone4a), slice(tone4b)] }, out, n, 1 + at / SR);
    got.set(out[0], at);
  }
  worst = 0;
  for (let i = 0; i < 2 * SR; i++) worst = Math.max(worst, Math.abs(left[i] - got[i + stereo.latency]));
  assert.ok(worst < 1e-5, `off by ${worst}`);
  assert.ok(rms(right) > 0);

  await renderSoundMix({ binary, dub: { file: path.join(dir, 'dub.wav'), mono: true }, tracks: [], mix: { sound: { dub: { gain: -6 } }, master: { layout: '7.1.4' } }, duration: 1, output: path.join(dir, 'top.wav') });
  const twelve = read(path.join(dir, 'top.wav'), [], 12);
  assert.ok(rms(twelve[2]) > 0 && rms(twelve[0]) === 0);
});
const tone4a = tone(220, 4, 0.2);
const tone4b = tone(330, 4, 0.2);

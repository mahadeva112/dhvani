import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ffmpegBinary } from './media.js';
import { SoundMixer, cleanTrackSound, soundNeeded, voiceCleanNeeded } from './soundMix.js';
import { loadVoiceClean } from './soundRender.js';
import { VOICE_LATENCY } from './voiceClean.js';

const SR = 48000;
const rms = (x, from, to) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
const db = (v) => 20 * Math.log10(v + 1e-9);
/** The sample video's voice: a real one, with nothing else in it. */
const voice = async () => {
  const out = execFileSync(await ffmpegBinary(), ['-v', 'error', '-i', fileURLToPath(new URL('../../public/samples/dhvani-sample.mp3', import.meta.url)), '-t', '8', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 26 });
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length - (out.length % 4)));
};
const pair = (x) => [Float32Array.from(x), Float32Array.from(x)];
const none = (n) => [new Float32Array(n), new Float32Array(n)];
/** The mix of `dub`, and of a track, in blocks of `block`, with its lateness taken off. */
const mixed = (sound, { dub, track, strip }, block = 4800) => {
  const n = (dub ?? track).length;
  const mixer = new SoundMixer(SR, { instant: true });
  mixer.set({ sound, original: false, tracks: true, duck: false }, { strips: track ? [{ id: 'a', bus: 'music', sound: strip }] : [] });
  const late = mixer.latency;
  const total = n + late;
  const at = (x) => { const y = new Float32Array(total); if (x) y.set(x); return y; };
  const buses = { dub: pair(at(dub)), original: none(total), music: none(total), strips: track ? [pair(at(track))] : [] };
  const out = none(total);
  const part = (bufs, a, b) => bufs.map((x) => x.subarray(a, b));
  for (let a = 0; a < total; a += block) {
    const b = Math.min(total, a + block);
    mixer.run({ dub: part(buses.dub, a, b), original: part(buses.original, a, b), music: part(buses.music, a, b), strips: buses.strips.map((s) => part(s, a, b)) }, part(out, a, b), b - a, a / SR);
  }
  return { out: out.map((x) => x.subarray(late)), late };
};

test('Voice only is a setting of its own, off until it is asked for', () => {
  assert.equal(cleanTrackSound({ voiceClean: 0 }), undefined);
  assert.deepEqual(cleanTrackSound({ voiceClean: 140 }), { voiceClean: 100 });
  assert.equal(soundNeeded({ sound: { original: { voiceClean: 60 } } }), true);
  assert.equal(voiceCleanNeeded({ sound: { original: { noise: 60 } } }), false);
  assert.equal(voiceCleanNeeded({ sound: {}, strips: [{ sound: { voiceClean: 5 } }] }), true);
});

test('Voice only takes changing noise out from behind a voice, and the voice stays', async () => {
  await loadVoiceClean();
  const said = await voice();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  // A keyboard, and traffic that comes and goes.
  let low = 0;
  const noise = Float32Array.from(said, (_, i) => (low = 0.985 * low + rnd() * 0.012) * (0.2 + Math.sin((i / SR) * 1.7) ** 4));
  for (let t = 3000; t + 2400 < noise.length; t += 9000) for (let k = 0; k < 2400; k++) noise[t + k] += rnd() * Math.exp(-k / 260) * 0.12;
  const both = said.map((v, i) => v + noise[i]);
  const [out] = mixed({ dub: { voiceClean: 100 } }, { dub: both }).out;
  const [clean] = mixed({ dub: { voiceClean: 100 } }, { dub: said }).out;
  let lost = 0;
  let frames = 0;
  let left = 0;
  let was = 0;
  let still = 0;
  for (let a = SR / 2; a + 960 < said.length; a += 960) {
    const v = rms(said, a, a + 960);
    if (v > 0.03) {
      frames++;
      if (rms(out, a, a + 960) < v / 4) lost++;
    } else if (v < 0.002) {
      still++;
      left += rms(out, a, a + 960) ** 2;
      was += rms(both, a, a + 960) ** 2;
    }
  }
  assert.ok(frames > 60, `${frames} stretches of voice`);
  assert.ok(lost / frames < 0.01, `${lost} of ${frames} lost`);
  if (still > 5) assert.ok(db(Math.sqrt(was / still)) - db(Math.sqrt(left / still)) > 15, `noise ${db(Math.sqrt(was / still))} to ${db(Math.sqrt(left / still))}`);
  assert.ok(Math.abs(db(rms(clean, 0, said.length)) - db(rms(said, 0, said.length))) < 1.5, 'a clean voice keeps its level');
});

test('A voice is not held down after a pause with somebody faint behind it', async () => {
  await loadVoiceClean();
  const said = await voice();
  // The same voice, 24 dB down, for four seconds; then the voice itself.
  const x = new Float32Array(SR * 8);
  x.set(said.subarray(0, SR * 4).map((v) => v * 0.063));
  x.set(said.subarray(0, SR * 4), SR * 4);
  const [out] = mixed({ dub: { voiceClean: 100 } }, { dub: x }).out;
  let lost = 0;
  let frames = 0;
  for (let a = SR * 4; a + 960 < x.length; a += 960) {
    if (rms(x, a, a + 960) < 0.03) continue;
    frames++;
    if (rms(out, a, a + 960) < rms(x, a, a + 960) / 4) lost++;
  }
  assert.ok(frames > 30 && lost === 0, `${lost} of ${frames} lost`);
});

test('A cleaned track and the ones beside it stay together to the sample, however the sound is cut up', async () => {
  await loadVoiceClean();
  const click = new Float32Array(SR);
  click[20000] = 0.5;
  // The dub is not cleaned; a silent track beside it is: the dub waits, and comes out where it was.
  const { out, late } = mixed(undefined, { dub: click, track: new Float32Array(SR), strip: { voiceClean: 100 } });
  assert.equal(late, VOICE_LATENCY);
  assert.equal(out[0].findIndex((v) => Math.abs(v) > 0.4), 20000);
  const bus = mixed({ music: { voiceClean: 80, noise: 40 } }, { dub: click });
  assert.equal(bus.late, VOICE_LATENCY + 1024);
  assert.equal(bus.out[0].findIndex((v) => Math.abs(v) > 0.4), 20000);
  const said = (await voice()).subarray(0, SR * 2);
  const small = mixed({ dub: { voiceClean: 90 } }, { dub: said }, 128).out[0];
  const big = mixed({ dub: { voiceClean: 90 } }, { dub: said }, 16384).out[0];
  assert.deepEqual(small, big);
});

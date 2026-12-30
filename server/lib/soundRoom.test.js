import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundMixer, cleanSound, soundNeeded } from './soundMix.js';
import { ROOM_BANDS, bandLevels, cleanRoom, listenForRoom, toneGainAt } from './soundRoom.js';

const SR = 48000;
const random = (seed) => {
  let s = seed;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 31 - 1;
  };
};
/** Something that goes like speech: syllables of buzz and hiss, four or five a second, with pauses between the sentences. */
const speechLike = (seconds, seed) => {
  const r = random(seed);
  const x = new Float32Array(seconds * SR);
  let at = Math.round(0.3 * SR);
  while (at < x.length - SR) {
    for (let word = 0; word < 5 + Math.round(3 * Math.abs(r())); word++) {
      const length = Math.round((0.11 + 0.09 * Math.abs(r())) * SR);
      const hz = 130 + 40 * r();
      const loud = 0.1 + 0.08 * Math.abs(r());
      let low = 0;
      for (let i = 0; i < length && at + i < x.length; i++) {
        const env = Math.min(1, i / 500, (length - i) / 700);
        let v = 0;
        for (let h = 1; h < 24; h++) v += Math.sin((2 * Math.PI * hz * h * i) / SR) / h;
        low += 0.4 * (r() - low);
        x[at + i] += loud * env * (0.5 * v + 0.35 * low + 0.1 * r());
      }
      at += length + Math.round((0.03 + 0.05 * Math.abs(r())) * SR);
    }
    at += Math.round((0.35 + 0.5 * Math.abs(r())) * SR);
  }
  return x;
};
/** The same place on every run: a tail of noise that dies by 60 dB in `ring` seconds, `wet` dB against the voice. */
const inRoom = (x, ring, wet, seed = 99) => {
  const r = random(seed);
  const n = Math.round(ring * SR);
  // A sparse tail (1 in 24 samples): dense enough to ring, quick enough to add up here.
  const taps = [];
  let e = 0;
  for (let i = Math.round(0.012 * SR); i < n; i += 24) {
    const g = Math.exp((-6.9078 * i) / n) * (r() > 0 ? 1 : -1);
    taps.push([i + Math.round(10 * r()), g]);
    e += g * g;
  }
  const level = 10 ** (wet / 20) / Math.sqrt(e);
  const out = Float32Array.from(x);
  for (const [d, g] of taps) for (let i = d; i < x.length; i++) out[i] += level * g * x[i - d];
  return out;
};
const run = (x, sound, { strips, line, block = 128, start = 0, still = false } = {}) => {
  const mixer = new SoundMixer(SR, { instant: true });
  mixer.set({ sound: { dub: { ...sound, ...(line && { line }) } }, duck: false }, { strips });
  const out = [new Float32Array(x.length), new Float32Array(x.length)];
  const pair = (from, at) => [0, 1].map(() => {
    const b = new Float32Array(block);
    if (from) b.set(from.subarray(at, at + block));
    return b;
  });
  for (let at = 0; at < x.length; at += block) {
    const o = pair(null, 0);
    mixer.run({ dub: pair(x, at), original: pair(null, 0), music: pair(null, 0) }, o, block, start + at / SR, still);
    o.forEach((b, ch) => out[ch].set(b.subarray(0, Math.min(block, x.length - at)), at));
  }
  return out;
};
const rms = (x, from = 0, to = x.length) => {
  let e = 0;
  for (let i = from; i < to; i++) e += x[i] * x[i];
  return Math.sqrt(e / (to - from));
};
const db = (v) => 20 * Math.log10(v + 1e-12);
const ears = (x) => ({ parts: [[x]], rate: SR });

const HERE = speechLike(14, 11);
const THERE = speechLike(14, 4242);

test('a match is kept safe, and none is none', () => {
  assert.equal(cleanRoom(null), undefined);
  assert.equal(cleanRoom({ tone: ROOM_BANDS.map(() => 0), decay: [1, 1, 1], wet: [-40, -40, -40] }), undefined);
  assert.deepEqual(cleanRoom({ decay: [9, 0.5, 0], wet: [-6, -3, 99], wide: 4, roomBy: 80, airBy: 100, junk: 1 }), { decay: [3, 0.5, 0.12], wet: [-6, -3, 12], wide: 1, roomBy: 80 });
  assert.equal(soundNeeded({ sound: { dub: { room: { decay: [1, 1, 1], wet: [-6, -6, -6] } } } }), true);
  // Turned off it is kept for later, and does nothing.
  const off = cleanSound({ dub: { room: { off: true, decay: [1, 1, 1], wet: [0, 0, 0] } } });
  assert.deepEqual(run(HERE.subarray(0, SR), off.dub)[0], HERE.slice(0, SR));
});

test('the tone goes through the levels asked for', () => {
  const tone = [2, 0, -3, -5, -2, 0, 3, 5, 4, 0, -4, -8];
  ROOM_BANDS.forEach((hz, i) => assert.ok(Math.abs(toneGainAt(tone, 100, hz) - tone[i]) < 0.4, `${hz} Hz`));
  assert.ok(Math.abs(toneGainAt(tone, 50, 2000) - 2.5) < 0.4);
});

test('the ring lasts as long and is as loud as set, and starts after the voice', () => {
  const click = new Float32Array(2 * SR);
  click[1000] = 1;
  const [l, r] = run(click, { room: { decay: [0.8, 0.8, 0.8], wet: [0, 0, 0], wide: 1 } });
  // As much energy again in the ring, so both are turned down to keep the voice as loud: by 3 dB here.
  const kept = l[1000];
  assert.ok(Math.abs(db(kept) + 3.01) < 0.01);
  assert.ok(db(rms(l, 1001, 1400)) < -150);
  const tail = l.map((v, i) => (i === 1000 ? 0 : v));
  // As much energy as the click had.
  assert.ok(Math.abs(10 * Math.log10(tail.reduce((s, v) => s + v * v, 0) / kept ** 2)) < 1.2);
  const fall = db(rms(tail, 0.1 * SR, 0.2 * SR)) - db(rms(tail, 0.5 * SR, 0.6 * SR));
  assert.ok(Math.abs(fall - 30) < 2.5, `fell ${fall} dB in 0.4 s`);
  let same = 0;
  for (let i = 1001; i < l.length; i++) same += l[i] * r[i];
  assert.ok(Math.abs(same) < 0.15 * kept ** 2, 'left and right ring apart');
  // Blocks of any size give the same sound: the preview's 128 and the file's 16384.
  const big = run(click, { room: { decay: [0.8, 0.8, 0.8], wet: [0, 0, 0], wide: 1 } }, { block: 16384 })[0];
  assert.ok(Math.max(...l.map((v, i) => Math.abs(v - big[i]))) < 1e-6);
});

test('the air is as loud as heard in every band, and quiet while the player stands', () => {
  const air = [-50, -52, -54, -56, -58, -60, -62, -64, -66, -68, -70, -72];
  const silence = new Float32Array(3 * SR);
  const [l] = run(silence, { room: { air } });
  const heard = bandLevels([[l.subarray(SR)]], SR).levels.map((x) => 10 * Math.log10(x.reduce((s, v) => s + v, 0) / x.length));
  ROOM_BANDS.forEach((hz, i) => i > 0 && assert.ok(Math.abs(heard[i] - air[i]) < (hz < 200 ? 3 : 2), `${hz} Hz: ${heard[i].toFixed(1)} against ${air[i]}`));
  assert.equal(rms(run(silence, { room: { air } }, { still: true })[0]), 0);
});

test('a voice from a hall is told from a dry one, and the dub then falls as it does', () => {
  const dry = listenForRoom(ears(THERE), ears(HERE));
  assert.equal(dry.room?.wet, undefined);
  const hall = inRoom(THERE, 1.2, -2);
  const found = listenForRoom(ears(hall), ears(HERE));
  assert.ok(found.room.decay[1] > 0.7 && found.room.decay[1] < 2.1, `rings ${found.room.decay}`);
  assert.ok(found.room.wet[1] >= -8 && found.room.wet[1] <= 3, `wet ${found.room.wet}`);
  // The dub in it, heard again against the hall: nothing much is missing.
  const placed = run(HERE, { room: { ...found.room, tone: undefined } })[0];
  const again = listenForRoom(ears(hall), ears(placed));
  assert.ok(!again.room?.wet || again.room.wet[1] <= found.room.wet[1] - 6, `still asks for ${again.room?.wet}`);
});

test('a duller, noisier original gives the dub its tone and its hush', () => {
  const r = random(5);
  let y = 0;
  const dull = Float32Array.from(THERE, (v) => (y += 0.25 * (v - y)) + 0.002 * r());
  const { room, under } = listenForRoom(ears(dull), ears(HERE));
  assert.ok(room.tone[9] < room.tone[4] - 5, `tone ${room.tone}`);
  assert.ok(room.air, 'its hush is heard');
  assert.ok(under < -20 && under > -60);
  assert.equal(listenForRoom(ears(new Float32Array(SR)), ears(HERE)), null);
  assert.equal(listenForRoom(ears(new Float32Array(9 * SR)), ears(HERE)), null);
});

test('a volume line is followed at the timeline\'s own time', () => {
  const x = new Float32Array(3 * SR).fill(0.5);
  const [l] = run(x, {}, { line: [{ t: 11, db: 0 }, { t: 12, db: -20 }], start: 10 });
  const at = (s) => db(l[Math.round((s - 10) * SR)] / 0.5);
  assert.ok(Math.abs(at(10.5)) < 0.01);
  assert.ok(Math.abs(at(11.5) + 10) < 0.05);
  assert.ok(Math.abs(at(12.6) + 20) < 0.01);
  // With noise reduction holding the track back, the line waits with it.
  const mixer = new SoundMixer(SR, { instant: true });
  mixer.set({ sound: { dub: { noise: 1, line: [{ t: 0.5, db: 0 }, { t: 0.51, db: -60 }] } }, duck: false });
  const tone = Float32Array.from({ length: SR }, (_, i) => 0.4 * Math.sin(i / 7));
  const out = [new Float32Array(SR), new Float32Array(SR)];
  mixer.run({ dub: [tone.slice(), tone.slice()], original: out.map(() => new Float32Array(SR)), music: out.map(() => new Float32Array(SR)) }, out, SR, 0);
  assert.ok(rms(out[0], 0.5 * SR, 0.5 * SR + 900) > 0.1);
  assert.ok(rms(out[0], 0.51 * SR + mixer.latency + 10, 0.6 * SR) < 0.002);
});

test('tracks go through their own chain into their bus, all in time', () => {
  const n = 20000;
  const click = (at, v) => {
    const x = new Float32Array(n);
    x[at] = v;
    return x;
  };
  const mixer = new SoundMixer(SR, { instant: true });
  const strips = [
    { id: 'a', bus: 'music', sound: { gain: -6 } },
    { id: 'b', bus: 'bus:fx', sound: { pan: -100 } },
    { id: 'c', bus: 'dub' },
    { id: 'd', bus: 'bus:gone-from-nowhere', sound: { noise: 5 } },
  ];
  mixer.set({ sound: { music: { gain: -6 }, 'bus:fx': { gain: 6 } }, duck: false }, { strips });
  assert.equal(mixer.latency, 1024);
  const pair = (x) => [x.slice(), x.slice()];
  const none = new Float32Array(n);
  const out = [new Float32Array(n), new Float32Array(n)];
  mixer.run({ dub: pair(click(3000, 0.5)), original: pair(none), music: pair(none), strips: [click(4000, 0.5), click(5000, 0.2), click(6000, 0.25), none].map(pair) }, out, n);
  const at = (i) => [out[0][i + 1024], out[1][i + 1024]];
  assert.deepEqual(at(3000), [0.5, 0.5]);
  assert.ok(Math.abs(at(4000)[0] - 0.5 * 10 ** (-12 / 20)) < 1e-5);
  assert.ok(Math.abs(at(5000)[0] - 0.2 * 10 ** (6 / 20)) < 1e-5 && at(5000)[1] === 0);
  assert.equal(at(6000)[0], 0.25);
  // A bus no track goes to is let go of.
  mixer.set({ duck: false }, { strips: [strips[0]] });
  assert.deepEqual(Object.keys(mixer.own), []);
  assert.equal(mixer.latency, 0);
});

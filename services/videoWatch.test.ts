import test from 'node:test';
import assert from 'node:assert/strict';
import { codecIn, createVideoWatch, MOST_LINES, noteVideo, readCodec, videoErrorText } from './videoWatch.ts';

type V = { currentTime: number; readyState: number; seeking: boolean; playbackRate: number; getVideoPlaybackQuality?: () => { droppedVideoFrames: number; totalVideoFrames: number } };
/** Looks once a second for `seconds`; `at(s)` gives the picture and the clock then. */
const run = (seconds: number, at: (s: number) => { v?: Partial<V>; playing?: boolean; clock?: number; hidden?: boolean }, step = 1) => {
  const said: string[] = [];
  const w = createVideoWatch((l) => said.push(l));
  for (let s = 0; s <= seconds; s += step) {
    const { v, playing = false, clock = 0, hidden } = at(s);
    w.look({ currentTime: 0, readyState: 4, seeking: false, playbackRate: 1, ...v }, { playing, clock }, s * 1000, hidden);
  }
  return said;
};

test('a picture that plays, or waits paused, says nothing', () => {
  assert.deepEqual(run(60, (s) => ({ v: { currentTime: s }, playing: true, clock: s })), []);
  assert.deepEqual(run(60, () => ({})), []);
});

test('one that never opens is told once, and when it opens', () => {
  assert.deepEqual(run(20, () => ({ v: { readyState: 0 } })), ['it has not opened for 4.0 s']);
  assert.deepEqual(run(20, (s) => ({ v: { readyState: s < 9 ? 0 : 4 } })), ['it has not opened for 4.0 s', 'it goes on after 9.0 s']);
});

test('one that stands still while the clock runs is told; one held because the sound waits is not', () => {
  const stuck = run(12, (s) => ({ v: { currentTime: Math.min(s, 3) }, playing: true, clock: s }));
  assert.deepEqual(stuck, ['it stands still for 4.0 s while the sound plays']);
  assert.deepEqual(run(12, (s) => ({ v: { currentTime: 3 }, playing: true, clock: 3 })), []);
});

test('a jump that never lands is told', () => {
  assert.deepEqual(run(8, () => ({ v: { seeking: true, readyState: 2 } })), ['a jump to another moment has not landed for 4.0 s']);
});

test('hidden, or after the computer slept, nothing is told', () => {
  assert.deepEqual(run(20, () => ({ v: { readyState: 0 }, hidden: true })), []);
  assert.deepEqual(run(100, () => ({ v: { readyState: 0 } }), 10), []);
});

test('lost frames are told only when many, and not when played fast', () => {
  const q = (each: number) => (s: number) => ({ getVideoPlaybackQuality: () => ({ droppedVideoFrames: s * each, totalVideoFrames: s * 30 }) });
  const play = (each: number, rate = 1) => run(12, (s) => ({ v: { currentTime: s, playbackRate: rate, ...q(each)(s) }, playing: true, clock: s }));
  assert.deepEqual(play(1), []);
  assert.deepEqual(play(15), ['it stutters: 150 of 300 frames in 10 s were not shown']);
  assert.deepEqual(play(15, 2), []);
});

test('jumps back onto the clock are told when they come close together', () => {
  const said: string[] = [];
  const w = createVideoWatch((l) => said.push(l));
  [0, 11_000, 22_000, 33_000].forEach((t) => w.jumped(t));
  assert.equal(said.length, 0);
  [34_000, 35_000, 36_000].forEach((t) => w.jumped(t));
  assert.deepEqual(said, ['it stutters: 4 jumps back onto the sound within 10 s']);
});

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const stsd = (codec: string, config: (string | number[])[] = []) => bytes('stsd', u32(0), u32(1), u32(90), codec, new Array(78).fill(0), ...config);

test('the codec is read past the sound, with the kind that often cannot play', () => {
  assert.equal(codecIn(new Uint8Array([...stsd('mp4a'), ...stsd('avc1', ['avcC', [1, 100]])])), 'H.264');
  assert.equal(codecIn(stsd('avc1', ['avcC', [1, 122]])), 'H.264 4:2:2');
  assert.equal(codecIn(stsd('hvc1', ['hvcC', [1, 0x22]])), 'HEVC 10-bit');
  assert.equal(codecIn(stsd('apch')), 'ProRes');
  assert.equal(codecIn(bytes('....V_VP9....')), 'VP9');
  assert.equal(codecIn(stsd('mp4a')), null);
});

test('the headers are found after the pictures without reading the pictures', async () => {
  const inner = stsd('hvc1', ['hvcC', [1, 1]]);
  const moov = new Uint8Array([...u32(8 + inner.length), ...bytes('moov'), ...inner]);
  const file = new Uint8Array([...u32(16), ...bytes('ftypisom'), ...u32(0), ...u32(50_008), ...bytes('mdat'), ...new Array(50_000).fill(7), ...moov]);
  let read = 0;
  const codec = await readCodec(async (a, b) => ((read += b - a), file.slice(a, b)), file.length);
  assert.equal(codec, 'HEVC');
  assert.ok(read < 500, `read ${read}`);
});

test('an error names no address, and one file never fills the log', async () => {
  assert.equal(videoErrorText({ code: 4, message: 'blob:http://127.0.0.1:8788/abc cannot open' }), 'error 4, not supported or not readable: the file cannot open');
  const logged: string[] = [];
  const url = 'data:video/mp4;base64,AAAA';
  noteVideo('a clip', url, 'first', null, (l) => logged.push(l), 0);
  noteVideo('a clip', url, 'first', null, (l) => logged.push(l), 500);
  for (let i = 1; i < 40; i++) noteVideo('a clip', url, 'again', null, (l) => logged.push(l), i * 60_000);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(logged.length, MOST_LINES);
  assert.match(logged[0], /^Video: a clip: first \(/);
  assert.match(logged.at(-1)!, /No more is written/);
});

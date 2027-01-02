import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightCopies, type LightWork } from './lightCopies.ts';
import { factsInMoov, lightSide, needsLight } from './videoFacts.ts';

const video = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'video/mp4', lastModified: 1 });
const heavy = { width: 1080, height: 1920, codec: 'H.264', keyGap: 250, clear: false, seconds: 60 };
const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));

/** A store whose copies are finished by hand: `done[name]()`. */
const store = (start = { auto: true, play: true }, more: Partial<LightWork> = {}) => {
  const log: string[] = [];
  const done: Record<string, (err?: unknown) => void> = {};
  const disk = new Map<string, File>();
  const lights = createLightCopies(
    {
      facts: async (file) => (file.name.startsWith('small') ? { ...heavy, keyGap: 12, width: 640, height: 360 } : heavy),
      kept: async (key) => disk.get(key) ?? null,
      keep: async (key, copy) => void disk.set(key, copy),
      drop: async (key) => void disk.delete(key),
      make: (file, _facts, { signal }) =>
        new Promise((ok, no) => {
          log.push(file.name);
          signal.addEventListener('abort', () => no(new DOMException('Stopped', 'AbortError')));
          done[file.name] = (err) => (err ? no(err) : ok(video(`${file.name} (light)`, 2)));
        }),
      sound: async (copy) => copy.name.startsWith('a'),
      address: (file) => `blob:${file.name}`,
      letGo: (url) => log.push(`let go ${url}`),
      never: (err) => err === 'never',
      ...more,
    },
    start
  );
  return { lights, log, done, disk };
};

test('copies are made by themselves, one at a time, V1’s before the clips’; a light video is left alone', async () => {
  const { lights, log, done, disk } = store();
  const [a, b, v1, small] = [video('a'), video('b'), video('v1'), video('small')];
  for (const f of [a, b, small]) await lights.want(f);
  await lights.want(v1, { first: true });
  assert.deepEqual(log, ['a']);
  assert.deepEqual([a, b, v1, small].map((f) => lights.of(f).state), ['making', 'waiting', 'waiting', 'light']);
  done.a();
  await tick();
  assert.deepEqual([lights.of(a).state, lights.of(a).url, lights.of(a).width], ['ready', 'blob:a (light)', 1080]);
  assert.deepEqual([lights.of(a).sound, lights.of(b).sound], [true, false]);
  assert.equal(disk.size, 1, 'kept for the next time');
  assert.deepEqual(log, ['a', 'v1']);
  // The same file asked for again, in another project too: nothing is made twice.
  await lights.want(video('a'));
  assert.deepEqual(log, ['a', 'v1']);
  const again = store();
  again.disk.set('a|10|1', video('kept'));
  await again.lights.want(a);
  assert.deepEqual([again.lights.of(a).state, again.log], ['ready', []]);
});

test('stopped it stays stopped until it is asked for; off, nothing is made by itself', async () => {
  const { lights, log, done } = store();
  const a = video('a');
  await lights.want(a);
  lights.stop(a);
  await tick();
  assert.equal(lights.of(a).state, 'heavy');
  await lights.want(a);
  assert.deepEqual(log, ['a'], 'not by itself again');
  await lights.want(a, { asked: true });
  assert.deepEqual(log, ['a', 'a']);
  done.a();
  await tick();
  assert.equal(lights.of(a).state, 'ready');
  const off = store({ auto: false, play: true });
  await off.lights.want(a);
  assert.deepEqual([off.lights.of(a).state, off.log], ['heavy', []]);
  off.lights.setAuto(true);
  assert.deepEqual(off.log, ['a'], 'turned on, what waits is made');
  off.lights.setAuto(false);
  await tick();
  assert.equal(off.lights.of(a).state, 'heavy');
});

test('a failure leaves the video as it is and the next one goes on; a file no copy can be made of is not tried again', async () => {
  const { lights, log, done } = store();
  const [a, b, c] = [video('a'), video('b'), video('c')];
  for (const f of [a, b, c]) await lights.want(f);
  done.a(new Error('no room'));
  await tick();
  assert.deepEqual([lights.of(a).state, lights.of(a).error, lights.of(a).url], ['failed', 'no room', null]);
  done.b('never');
  await tick();
  assert.equal(lights.of(b).state, 'light');
  assert.deepEqual(log, ['a', 'b', 'c']);
  await lights.want(a);
  assert.equal(log.length, 3, 'a failed one is not tried round and round');
});

test('a copy that does not play gives the video back; a viewer is told of every change', async () => {
  const { lights, done, disk } = store();
  const a = video('a');
  let told = 0;
  const off = lights.subscribe(() => (told += 1));
  await lights.want(a);
  done.a();
  await tick();
  const version = lights.version();
  // A clip knows only the copy it was given.
  await lights.refuse(lights.of(a).copy!);
  assert.deepEqual([lights.of(a).url, lights.of(a).copy, lights.of(a).state, disk.size], [null, null, 'failed', 0]);
  await lights.refuse(video('another'));
  assert.ok(lights.version() > version);
  const now = told;
  off();
  lights.setPlay(false);
  assert.ok(now > 3);
  assert.equal(told, now);
});

test('off and on again tries the ones that failed once more; what the user asks for is not made quietly', async () => {
  const asked: boolean[] = [];
  const { lights, log } = store(undefined, { make: async (file, _facts, how) => { log.push(file.name); asked.push(how.asked); throw new Error('no room'); } });
  const a = video('a');
  await lights.want(a);
  await tick();
  assert.equal(lights.of(a).state, 'failed');
  lights.setAuto(false);
  lights.setAuto(true);
  await tick();
  assert.deepEqual(log, ['a', 'a']);
  await lights.want(a, { asked: true });
  await tick();
  assert.deepEqual(asked, [false, false, true]);
});

test('an older proxy that does not play is let go for good, and a copy is made in its place', async () => {
  const { lights, log, done } = store();
  const a = video('a');
  let dropped = 0;
  const give = () => lights.give(a, video('old proxy'), () => (dropped += 1));
  give();
  assert.equal(lights.of(a).url, 'blob:old proxy');
  await lights.refuse(a);
  give();
  assert.deepEqual([lights.of(a).url, lights.of(a).state, dropped], [null, 'failed', 1]);
  lights.setAuto(false);
  lights.setAuto(true);
  await tick();
  assert.deepEqual([log.at(-1), lights.of(a).state], ['a', 'making']);
  done.a();
  await tick();
  assert.equal(lights.of(a).url, 'blob:a (light)');
});

test('a project closed takes its videos out of the queue, and they are asked for again when it opens', async () => {
  const { lights, log, done } = store();
  const [a, b] = [video('a'), video('b')];
  for (const f of [a, b]) await lights.want(f);
  for (const f of [a, b]) lights.leave(f);
  assert.deepEqual([a, b].map((f) => lights.of(f).state), ['making', 'light']);
  done.a();
  await tick();
  assert.deepEqual(log, ['a']);
  await lights.want(b);
  assert.deepEqual(log, ['a', 'b']);
});

test('which videos are worth a copy', () => {
  assert.equal(needsLight({ ...heavy }), true, '1080p, a key frame each 10 s');
  assert.equal(needsLight({ ...heavy, keyGap: 30 }), false, '1080p, a key frame each second');
  assert.equal(needsLight({ ...heavy, width: 3840, height: 2160, keyGap: 1 }), true, '4K, always');
  assert.equal(needsLight({ ...heavy, width: 1280, height: 720, keyGap: null }), true, 'not known: by its size');
  assert.equal(needsLight({ ...heavy, width: 640, height: 360, keyGap: 250 }), false);
  assert.equal(needsLight({ ...heavy, width: 640, height: 360, keyGap: 3000 }), true, 'small, with one key frame');
  assert.equal(needsLight({ ...heavy, codec: 'HEVC 10-bit', keyGap: 30 }), true);
  assert.equal(needsLight({ ...heavy, clear: true }), false, 'its clear parts would be lost');
  assert.equal(needsLight({ ...heavy, width: 0, height: 0 }), false);
  assert.deepEqual([lightSide(heavy, 60), lightSide(heavy, 3600), lightSide({ width: 640, height: 360 }, 60)], [720, 540, 360]);
});

/** A `moov` as an MP4 has it: a sound track, then a picture with `frames` frames and key frames at `keys`. */
const moov = (frames: number, keys: number[] | null) => {
  const u32 = (...v: number[]) => v.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const box = (type: string, ...body: number[][]): number[] => {
    const inside = body.flat();
    return [...u32(inside.length + 8), ...[...type].map((c) => c.charCodeAt(0)), ...inside];
  };
  const hdlr = (kind: string) => box('hdlr', u32(0, 0), [...kind].map((c) => c.charCodeAt(0)), u32(0, 0, 0));
  const entry = box('avc1', Array(24).fill(0), [1080 >> 8, 1080 & 255, 1920 >> 8, 1920 & 255], Array(40).fill(0));
  const stbl = box('stbl', box('stsd', u32(0, 1), entry), ...(keys ? [box('stss', u32(0, keys.length, ...keys))] : []), box('stsz', u32(0, 0, frames)));
  return new Uint8Array([...box('trak', box('mdia', hdlr('soun'))), ...box('trak', box('mdia', hdlr('vide'), box('minf', stbl)))]);
};

test('the widest gap between key frames is read from the headers', () => {
  assert.deepEqual(factsInMoov(moov(500, [1, 101, 351])), { width: 1080, height: 1920, keyGap: 250 });
  assert.equal(factsInMoov(moov(500, [1]))?.keyGap, 500, 'one key frame: all of it');
  assert.equal(factsInMoov(moov(500, [1, 51]))?.keyGap, 450, 'the last stretch counts');
  assert.equal(factsInMoov(moov(500, null))?.keyGap, 1, 'no list: every frame is one');
  assert.equal(factsInMoov(moov(0, null))?.keyGap, null, 'in fragments the headers do not say');
  assert.equal(factsInMoov(new Uint8Array([0, 0, 0, 1, 2, 3])), null);
});

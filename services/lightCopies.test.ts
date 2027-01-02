import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightCopies, type LightWork } from './lightCopies.ts';
import { ownSize, playFile, shownSize, whenStandIn, setStandIn } from './playFile.ts';
import { factsInMoov, formatAtFault, lightSide, needsLight } from './videoFacts.ts';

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
      kept: async (key) => (disk.has(key) ? { copy: disk.get(key)! } : null),
      keep: async (key, { copy }) => void disk.set(key, copy),
      drop: async (key) => void disk.delete(key),
      make: (file, _facts, { signal }) =>
        new Promise((ok, no) => {
          log.push(file.name);
          signal.addEventListener('abort', () => no(new DOMException('Stopped', 'AbortError')));
          done[file.name] = (err) => (err ? no(err) : ok({ copy: video(`${file.name} (light)`, 2) }));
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

/** A store that knows `camera…` files as ones the page cannot show, and what ffmpeg read of them. */
const cameras = (start = { auto: true, play: true }) => {
  const done: Record<string, (err?: unknown) => void> = {};
  return {
    done,
    ...store(start, {
      facts: async (file) => (file.name.startsWith('camera') ? { ...heavy, width: 0, height: 0, codec: 'ProRes', seconds: 0, plays: false } : heavy),
      make: (file, _facts, { signal, onShare }) =>
        new Promise((ok, no) => {
          onShare(0.5);
          signal.addEventListener('abort', () => no(new DOMException('Stopped', 'AbortError')));
          done[file.name] = (err) => (err ? no(err) : ok({ copy: video(`${file.name} (light)`, 2), about: { width: 3840, height: 2160, seconds: 9 } }));
        }),
      standIn: setStandIn,
    }),
    made: done,
  };
};

test('a file the page cannot show is edited by its copy: made first, whatever the settings, and told to every reader', async () => {
  const { lights, made } = cameras({ auto: false, play: false });
  const [a, camera] = [video('a'), video('camera 1')];
  await lights.want(a, { asked: true });
  assert.equal(lights.of(a).state, 'making');
  const told: number[] = [];
  let strip = 0;
  whenStandIn(camera, () => (strip += 1));
  // One that is not drawn any more hears nothing.
  whenStandIn(camera, () => (strip += 100))();
  const ready = lights.ready(camera, { onShare: (s) => told.push(s) });
  await tick();
  await tick();
  // What only makes things quicker waits for it, and is made afterwards.
  assert.deepEqual([lights.of(camera).state, lights.of(camera).only, lights.of(a).state], ['making', true, 'waiting']);
  assert.equal(playFile(camera), camera, 'nothing stands in for it yet');
  lights.setAuto(false);
  await tick();
  assert.equal(lights.of(camera).state, 'making', 'not stopped with the others');
  made['camera 1']();
  const copy = await ready;
  await tick();
  assert.equal(copy?.name, 'camera 1 (light)');
  assert.equal(playFile(camera), copy);
  assert.equal(playFile(video('camera 1')), copy, 'the same file read again');
  assert.deepEqual(ownSize(camera, { width: 1280, height: 720 }), { width: 3840, height: 2160 });
  assert.deepEqual([lights.of(camera).width, lights.of(camera).height, strip], [3840, 2160, 1]);
  assert.ok(told.includes(0.5));
  // One the page shows itself is not waited for, and is its own.
  assert.equal(await lights.ready(video('b')), null);
  assert.equal(playFile(a), a);
  assert.deepEqual(ownSize(a, { width: 5, height: 4 }), { width: 5, height: 4 });
});

test('a copy that stands in and cannot be read is made once more, not round and round; one that cannot be made says why', async () => {
  const { lights, made } = cameras();
  const camera = video('camera 2');
  void lights.ready(camera);
  await tick();
  made['camera 2']();
  await tick();
  await lights.refuse(camera);
  assert.equal(lights.of(camera).state, 'making');
  assert.equal(playFile(camera), camera);
  made['camera 2']();
  await tick();
  await lights.refuse(camera);
  assert.equal(lights.of(camera).state, 'failed');

  const other = video('camera 3');
  const ready = lights.ready(other);
  await tick();
  made['camera 3'](new Error('no room'));
  await assert.rejects(ready, /no room/);
  // Asked for again, it is tried again.
  const again = lights.ready(other);
  await tick();
  made['camera 3']();
  assert.equal((await again)?.name, 'camera 3 (light)');
  // Who asked went away: it is made all the same, as it may have taken minutes.
  const stop = new AbortController();
  const fourth = video('camera 4');
  const left = lights.ready(fourth, { signal: stop.signal });
  await tick();
  stop.abort();
  assert.equal(await left, null);
  assert.equal(lights.of(fourth).state, 'making');
  made['camera 4']();
  await tick();
  assert.equal((playFile(fourth) as File).name, 'camera 4 (light)');
});

test('who waits for a copy is not told no while it is on its way, nor has it taken from under them', async () => {
  const { lights, made } = cameras();
  const [busy, fifth] = [video('camera 0'), video('camera 5')];
  void lights.want(busy);
  await tick();
  // Asked for by the viewer and by an import at once.
  void lights.want(fifth, { first: true });
  const ready = lights.ready(fifth);
  await tick();
  assert.equal(lights.of(fifth).state, 'waiting');
  lights.leave(fifth);
  assert.equal(lights.of(fifth).state, 'waiting', 'another project closed: this one still waits');
  made['camera 0']();
  await tick();
  made['camera 5']();
  assert.equal((await ready)?.name, 'camera 5 (light)');
});

test('a file with no picture is said to have none, not to be on its way for ever', async () => {
  const { lights, made } = cameras();
  const sound = video('camera 6');
  const ready = lights.ready(sound);
  await tick();
  made['camera 6']('never');
  assert.equal(await ready, null);
  assert.deepEqual([lights.of(sound).state, lights.of(sound).only], ['light', false]);
});

test('a picture is as large as its file, in the shape it is seen in', () => {
  assert.deepEqual(shownSize({ width: 3840, height: 2160 }, { width: 1280, height: 720 }), { width: 3840, height: 2160 });
  assert.deepEqual(shownSize({ width: 1920, height: 1080 }, { width: 720, height: 1280 }), { width: 1080, height: 1920 }, 'filmed upright');
  assert.deepEqual(shownSize({ width: 1440, height: 1080 }, { width: 1280, height: 720 }), { width: 1920, height: 1080 }, 'wide pixels');
  assert.deepEqual(shownSize({ width: 1440, height: 1080 }, { width: 720, height: 1280 }), { width: 1080, height: 1920 }, 'both');
  assert.deepEqual(shownSize({ width: 720, height: 480 }, { width: 720, height: 540 }), { width: 720, height: 540 }, 'narrow ones');
  // A copy's sides are even: a hair off is the same shape.
  assert.deepEqual(shownSize({ width: 1998, height: 1080 }, { width: 1332, height: 720 }), { width: 1998, height: 1080 });
});

test('only a format is a reason to edit by a copy, not any failure', () => {
  assert.deepEqual(['ProRes', 'DNxHR', 'HEVC 10-bit', 'H.264 10-bit', null].map(formatAtFault), [true, true, true, true, true]);
  assert.deepEqual(['H.264', 'VP9', 'VP8'].map(formatAtFault), [false, false, false]);
  assert.equal(needsLight({ ...heavy, width: 0, height: 0, plays: false }), true);
  assert.equal(needsLight({ ...heavy, clear: true, plays: false }), true, 'there is nothing else to show');
  assert.equal(lightSide({ width: 0, height: 0 }, 60), 720, 'its size is not known');
});

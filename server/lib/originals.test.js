import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { borrowOriginal, createHolds, isPlainWav, originalPath, storeOriginal, storeOriginalFromPath, dropOriginal, sweepOriginals } from './originals.js';

const wavHead = ({ format = 1, bits = 16, channels = 2 } = {}) => {
  const b = Buffer.alloc(44 + 400);
  b.write('RIFF', 0, 'latin1');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVE', 8, 'latin1');
  b.write('fmt ', 12, 'latin1');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(format, 20);
  b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(48000 * channels * (bits / 8), 28);
  b.writeUInt16LE(channels * (bits / 8), 32);
  b.writeUInt16LE(bits, 34);
  b.write('data', 36, 'latin1');
  b.writeUInt32LE(400, 40);
  return b;
};

const quiet = { info: () => {} };

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-originals-test-'));

test('only the WAVs the app reads as they are count as plain', () => {
  assert.equal(isPlainWav(wavHead()), true);
  assert.equal(isPlainWav(wavHead({ format: 3, bits: 32, channels: 1 })), true);
  assert.equal(isPlainWav(wavHead({ bits: 24 })), false);
  assert.equal(isPlainWav(wavHead({ format: 0xfffe })), false);
  assert.equal(isPlainWav(Buffer.from('ftypisom not a wav')), false);
});

test('a plain WAV is kept as it is; nothing is extracted', async () => {
  const dir = tempDir();
  const wav = wavHead();
  let extracted = false;
  const { id, bytes } = await storeOriginal(Readable.from([wav]), { dir, extract: async () => (extracted = true) });
  assert.equal(extracted, false);
  assert.equal(bytes, wav.length);
  assert.deepEqual(fs.readFileSync(originalPath(id, dir)), wav);
  assert.deepEqual(fs.readdirSync(dir), [`${id}.wav`], 'the upload is not left behind');
  await dropOriginal(id, dir);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a video has its audio extracted, and the upload is deleted', async () => {
  const dir = tempDir();
  const { id } = await storeOriginal(Readable.from([Buffer.from('a video, as far as this test cares')]), {
    dir,
    extract: async (input, output) => {
      assert.ok(fs.existsSync(input));
      fs.writeFileSync(output, wavHead());
      return output;
    },
  });
  assert.deepEqual(fs.readdirSync(dir), [`${id}.wav`]);
});

test('without ffmpeg a video is refused in plain words, and nothing is left', async () => {
  const dir = tempDir();
  await assert.rejects(storeOriginal(Readable.from([Buffer.from('a video')]), { dir, extract: async () => null }), (err) => err.code === 'ffmpeg_missing' && err.status === 503);
  assert.deepEqual(fs.readdirSync(dir), []);
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test('only ids make paths', () => {
  assert.equal(originalPath('../../etc/passwd', tempDir()), null);
});

test('an original goes a grace after the last page holding it lets go, and stays while one holds it', async () => {
  const dropped = [];
  const holds = createHolds({ graceMs: 30, drop: (id) => dropped.push(id), log: quiet });
  const first = holds.hold('a');
  const second = holds.hold('a');
  first();
  first(); // letting go twice counts once
  await wait(60);
  assert.deepEqual(dropped, [], 'still held by the second page');
  second();
  assert.ok(holds.isWaiting('a'));
  await wait(60);
  assert.deepEqual(dropped, ['a']);
});

test('held again within the grace (a reload, a server restart), an original is kept', async () => {
  const dropped = [];
  const holds = createHolds({ graceMs: 30, drop: (id) => dropped.push(id), log: quiet });
  holds.dropLater('b'); // just stored, or found when the server started
  await wait(10);
  const release = holds.hold('b');
  await wait(60);
  assert.deepEqual(dropped, []);
  assert.ok(holds.isHeld('b'));
  release();
  await holds.dropNow('b'); // its project closed: gone at once, no second drop later
  await wait(60);
  assert.deepEqual(dropped, ['b']);
});

test('an original being read while nothing holds it waits the whole grace again, and the log says what happened', async () => {
  const dropped = [];
  const lines = [];
  const log = { info: (line) => lines.push(line) };
  const holds = createHolds({ graceMs: 40, drop: (id) => dropped.push(id), log });
  const id = '7de0ab3a-d2a7-42d7-976e-622917e67597';
  holds.hold(id)();
  await wait(25);
  holds.touch(id); // a render read it: the page still has its project open
  await wait(25);
  assert.deepEqual(dropped, [], 'kept: read within the grace');
  holds.touch('not-waiting'); // nothing to do for one held or unknown
  assert.equal(holds.isWaiting('not-waiting'), false);
  await wait(40);
  assert.deepEqual(dropped, [id]);
  assert.match(lines[0], /^Original 7de0ab3a: let go after \d+ s/);
  assert.match(lines.at(-1), /^Original 7de0ab3a: nothing held it for \d+ s; deleted\.$/);
  const again = createHolds({ graceMs: 40, drop: () => {}, log });
  again.dropLater(id);
  again.hold(id);
  assert.equal(lines.at(-1), 'Original 7de0ab3a: held again.');
});

test('when the server starts, cut-short uploads go at once and originals after the grace', async () => {
  const dir = tempDir();
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  fs.writeFileSync(path.join(dir, `${id}.wav`), 'x');
  fs.writeFileSync(path.join(dir, 'c9a646d3-9c61-4cb7-bfcd-ee2522c8f633.in'), 'x');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  const holds = createHolds({ graceMs: 30, drop: (gone) => dropOriginal(gone, dir), log: quiet });
  assert.deepEqual(await sweepOriginals({ dir, using: holds }), { uploads: 1, originals: 1 });
  assert.deepEqual(fs.readdirSync(dir).sort(), [`${id}.wav`, 'notes.txt']);
  await wait(80);
  assert.deepEqual(fs.readdirSync(dir), ['notes.txt']);
});

test('a borrowed original outlives its project closing, and a gone one says so', async () => {
  const dir = tempDir();
  const into = tempDir();
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  fs.writeFileSync(originalPath(id, dir), wavHead());
  const lent = await borrowOriginal(id, { dir, into });
  assert.equal(path.dirname(lent.path), into);
  assert.equal(lent.size, wavHead().length);
  // The project closes: its own name goes, the lent one still reads the same sound.
  fs.rmSync(originalPath(id, dir));
  assert.deepEqual(fs.readFileSync(lent.path), wavHead());
  await assert.rejects(borrowOriginal(id, { dir, into }), (err) => err.code === 'original_missing' && err.status === 404);
  await assert.rejects(borrowOriginal('../x', { dir, into }), (err) => err.code === 'original_missing');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(into, { recursive: true, force: true });
});

test('an original read where it is: its sound is kept, the file itself is only read', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-from-path-'));
  const video = path.join(dir, 'talk.mp4');
  fs.writeFileSync(video, 'a video, as far as this test cares');
  const { size, mtimeMs } = fs.statSync(video);
  let readFrom = null;
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-from-path-cache-'));
  const { id, bytes } = await storeOriginalFromPath(video, {
    size,
    lastModified: mtimeMs,
    dir,
    cacheDir,
    space: async () => ({ freeBytes: 100 * 1024 ** 3 }),
    extract: async (input, output) => {
      readFrom = input;
      fs.writeFileSync(output, wavHead());
      return true;
    },
  });
  assert.equal(readFrom, video, 'ffmpeg reads the file where it is: no copy is made first');
  assert.equal(bytes, wavHead().length);
  assert.ok(fs.existsSync(originalPath(id, dir)));
  assert.equal(fs.readFileSync(video, 'utf8'), 'a video, as far as this test cares', 'the file is unchanged');
  assert.deepEqual(fs.readdirSync(dir).sort(), [`${id}.wav`, 'talk.mp4'].sort(), 'nothing else is left behind');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(cacheDir, { recursive: true, force: true });
});

/** A video read where it is, its sound cached in a folder of its own; `free` is the room the drive has. */
const cacheCase = (free = 100 * 1024 ** 3) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-cache-'));
  const cacheDir = path.join(dir, 'cache');
  const video = path.join(dir, 'talk.mp4');
  fs.writeFileSync(video, 'a video');
  let reads = 0;
  const open = (more = {}) => {
    const { size, mtimeMs } = fs.statSync(video);
    return storeOriginalFromPath(video, {
      size,
      lastModified: mtimeMs,
      dir,
      cacheDir,
      space: async () => ({ freeBytes: free }),
      extract: async (input, output) => {
        reads++;
        fs.writeFileSync(output, wavHead());
        return true;
      },
      ...more,
    });
  };
  return { dir, cacheDir, video, open, reads: () => reads, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
};

test('a project opened again takes its sound from the cache: the video is not read through twice', async () => {
  const c = cacheCase();
  try {
    const first = await c.open();
    await dropOriginal(first.id, c.dir); // the project closed
    const again = await c.open();
    assert.equal(c.reads(), 1, 'read once');
    assert.equal(again.bytes, wavHead().length);
    assert.deepEqual([...fs.readFileSync(originalPath(again.id, c.dir))], [...wavHead()]);
    // Changed since: its sound is read again.
    fs.writeFileSync(c.video, 'the same video, edited');
    await c.open();
    assert.equal(c.reads(), 2);
  } finally {
    c.done();
  }
});

test('nothing is cached on a drive short of room, or past the most the cache keeps', async () => {
  const low = cacheCase(5 * 1024 ** 3);
  try {
    await low.open();
    assert.equal(fs.existsSync(low.cacheDir) ? fs.readdirSync(low.cacheDir).length : 0, 0, 'a drive with 5 GB free keeps no cache');
    await low.open();
    assert.equal(low.reads(), 2);
  } finally {
    low.done();
  }
  const small = cacheCase();
  try {
    await small.open({ cacheMaxBytes: 100 });
    assert.equal(fs.readdirSync(small.cacheDir).length, 0, 'a sound bigger than the cache is not kept');
  } finally {
    small.done();
  }
});

test('the cache lets the least recently opened go first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-cache-lru-'));
  const cacheDir = path.join(dir, 'cache');
  try {
    const one = wavHead().length;
    const opened = [];
    for (const name of ['a.mp4', 'b.mp4', 'c.mp4']) {
      const video = path.join(dir, name);
      fs.writeFileSync(video, name);
      const { size, mtimeMs } = fs.statSync(video);
      const { id } = await storeOriginalFromPath(video, {
        size,
        lastModified: mtimeMs,
        dir,
        cacheDir,
        cacheMaxBytes: one * 2,
        space: async () => ({ freeBytes: 100 * 1024 ** 3 }),
        extract: async (input, output) => {
          fs.writeFileSync(output, wavHead());
          return true;
        },
      });
      opened.push(id);
      // Opened one after another, each later than the last.
      await new Promise((done) => setTimeout(done, 20));
    }
    assert.equal(fs.readdirSync(cacheDir).length, 2, 'two fit');
    const readsOf = async (name) => {
      let reads = 0;
      const video = path.join(dir, name);
      const { size, mtimeMs } = fs.statSync(video);
      await storeOriginalFromPath(video, {
        size,
        lastModified: mtimeMs,
        dir,
        cacheDir,
        cacheMaxBytes: one * 2,
        space: async () => ({ freeBytes: 100 * 1024 ** 3 }),
        extract: async (input, output) => {
          reads++;
          fs.writeFileSync(output, wavHead());
          return true;
        },
      });
      return reads;
    };
    assert.equal(await readsOf('c.mp4'), 0, 'the last opened is in the cache');
    assert.equal(await readsOf('a.mp4'), 1, 'the first opened went');
    assert.ok(fs.existsSync(originalPath(opened[0], dir)), 'an original still open is not touched by the cache letting go');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only the very file the page picked is read: another size, time or a relative path is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-from-path-'));
  const video = path.join(dir, 'talk.mp4');
  fs.writeFileSync(video, 'a video');
  const { size, mtimeMs } = fs.statSync(video);
  const extract = async () => assert.fail('nothing is read');
  const refused = (err) => err.code === 'source_missing' && err.status === 404;
  await assert.rejects(storeOriginalFromPath(video, { size: size + 1, lastModified: mtimeMs, dir, extract }), refused);
  await assert.rejects(storeOriginalFromPath(video, { size, lastModified: mtimeMs - 60_000, dir, extract }), refused);
  await assert.rejects(storeOriginalFromPath('talk.mp4', { size, lastModified: mtimeMs, dir, extract }), refused);
  await assert.rejects(storeOriginalFromPath(path.join(dir, 'gone.mp4'), { size, lastModified: mtimeMs, dir, extract }), refused);
  await assert.rejects(storeOriginalFromPath(dir, { size, lastModified: mtimeMs, dir, extract }), refused);
  await assert.rejects(storeOriginalFromPath(video, { size, lastModified: mtimeMs, dir, extract: async () => null }), (err) => err.code === 'ffmpeg_missing');
  assert.deepEqual(fs.readdirSync(dir), ['talk.mp4'], 'a refusal leaves nothing behind');
  fs.rmSync(dir, { recursive: true, force: true });
});

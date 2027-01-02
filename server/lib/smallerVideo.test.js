import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readStreams, makeSmallerVideo, storeSmallerCopy, smallerPath, startSmallerJob, watchSmallerJob, stopSmallerJob, sweepSmaller } from './smallerVideo.js';
import { storeOriginal } from './originals.js';
import { ffmpegAvailable, extractOriginalWav, mediaReport } from './media.js';

const REPORT = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'talk.mp4':
  Duration: 01:02:14.52, start: 0.000000, bitrate: 8800 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 8600 kb/s, 25 fps, 25 tbr, 12800 tbn (default)
  Stream #0:1[0x2](eng): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 192 kb/s (default)`;

test('the report gives the picture size, sound codec and length', () => {
  assert.deepEqual(readStreams(REPORT), { videoCodec: 'h264', width: 1920, height: 1080, audioCodec: 'aac', duration: 3734.52 });
  assert.deepEqual(readStreams(''), { videoCodec: null, width: null, height: null, audioCodec: null, duration: null });
});

test('only an id names a finished copy', () => {
  assert.equal(smallerPath('../../etc/passwd'), null);
  assert.ok(smallerPath('0f8c2a52-3c3e-4b8e-9d55-2f4f0b0e9d11').endsWith('.mp4'));
});

const ffmpeg = (await ffmpegAvailable()) ? (await import('ffmpeg-static')).default : null;

/** A short 1080p video with a tone, packed loosely so a copy has room to be smaller. */
const makeVideo = (file, { audio = 'aac' } = {}) =>
  execFileSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=25:d=4',
    '-f', 'lavfi', '-i', 'sine=f=330:d=4:sample_rate=48000',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '8M',
    ...(audio === 'aac' ? ['-c:a', 'aac', '-b:a', '128k'] : ['-c:a', 'pcm_s16le']),
    '-shortest', '-y', file,
  ]);

/** Waits (up to 3 s) for `file` to be deleted: that happens just after a copy's end is told. */
const gone = async (file) => {
  for (let i = 0; i < 30 && fs.existsSync(file); i++) await new Promise((resolve) => setTimeout(resolve, 100));
};

const packets = (file) =>
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:a:0', '-c', 'copy', '-f', 'data', '-'], { maxBuffer: 1 << 26 });

test('a smaller copy keeps the sound packet for packet and the original WAV sample for sample', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const source = path.join(dir, 'talk.mp4');
    const copy = path.join(dir, 'copy.mp4');
    makeVideo(source);
    const shares = [];
    const made = await makeSmallerVideo(source, copy, { height: 360, onProgress: (share) => shares.push(share) });
    assert.equal(made.height, 360);
    assert.equal(made.width, 640);
    assert.equal(shares.at(-1), 1);
    assert.ok((await fs.promises.stat(copy)).size < (await fs.promises.stat(source)).size * 0.8);
    assert.ok(packets(source).equals(packets(copy)), 'the sound is copied, not encoded again');
    await extractOriginalWav(source, path.join(dir, 'a.wav'));
    await extractOriginalWav(copy, path.join(dir, 'b.wav'));
    assert.ok(fs.readFileSync(path.join(dir, 'a.wav')).equals(fs.readFileSync(path.join(dir, 'b.wav'))), 'Dhvani reads the same original');
    const report = (await mediaReport(copy)) || '';
    assert.match(report, /640x360/);
    assert.match(report, /\b25 fps\b/, 'the frame rate is kept');
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('a copy is refused when it would not be smaller, or the sound cannot be copied', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const source = path.join(dir, 'talk.mp4');
    makeVideo(source);
    await assert.rejects(makeSmallerVideo(source, path.join(dir, 'x.mp4'), { height: 1080 }), { code: 'bad_height' });
    const small = path.join(dir, 'small.mp4');
    await makeSmallerVideo(source, small, { height: 360 });
    await assert.rejects(makeSmallerVideo(small, path.join(dir, 'y.mp4'), { height: 360 }), { code: 'already_small' });
    const pcm = path.join(dir, 'pcm.mov');
    makeVideo(pcm, { audio: 'pcm' });
    await assert.rejects(makeSmallerVideo(pcm, path.join(dir, 'z.mp4'), { height: 480 }), { code: 'audio_not_copyable' });
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('one upload gives both the original WAV and the smaller copy, and is deleted after', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const source = path.join(dir, 'talk.mp4');
    makeVideo(source);
    const originals = path.join(dir, 'originals');
    const copies = path.join(dir, 'copies');
    let jobId = null;
    let upload = null;
    const stored = await storeOriginal(fs.createReadStream(source), {
      dir: originals,
      takeUpload: (input, read) => {
        upload = input;
        jobId = startSmallerJob(input, { height: 360, dir: copies, inputFree: read });
        return true;
      },
    });
    assert.ok(stored.bytes > 1000 && jobId);
    const lines = [];
    await new Promise((resolve) => {
      watchSmallerJob(jobId, (line) => {
        lines.push(line);
        if (line.done || line.error || line.stopped) resolve();
      });
    });
    const last = lines.at(-1);
    assert.equal(last.done, true, JSON.stringify(last));
    assert.ok(lines.some((line) => line.encoder));
    assert.ok(fs.existsSync(path.join(copies, `${jobId}.mp4`)));
    await gone(upload);
    assert.equal(fs.existsSync(upload), false, 'the upload is deleted once both are made');
    assert.ok(packets(source).equals(packets(path.join(copies, `${jobId}.mp4`))));
    // Following a finished copy again still gives its end.
    const again = [];
    watchSmallerJob(jobId, (line) => again.push(line));
    assert.equal(again.at(-1).done, true);
    assert.equal(watchSmallerJob('no-such-copy', () => {}), null);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('a copy stopped part way leaves no files, even while ffmpeg is still exiting', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const input = path.join(dir, 'upload.in');
    await fs.promises.copyFile((makeVideo(path.join(dir, 'talk.mp4')), path.join(dir, 'talk.mp4')), input);
    const copies = path.join(dir, 'copies');
    const id = startSmallerJob(input, { height: 360, dir: copies });
    await new Promise((resolve) => {
      watchSmallerJob(id, (line) => {
        if (line.encoder) stopSmallerJob(id);
        if (line.stopped || line.done || line.error) resolve();
      });
    });
    await gone(input);
    assert.equal(fs.existsSync(input), false);
    assert.deepEqual(fs.existsSync(copies) ? fs.readdirSync(copies) : [], []);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('a copy nobody follows any more is stopped, and its upload deleted', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const input = path.join(dir, 'upload.in');
    await fs.promises.writeFile(input, 'an upload');
    // A make that waits for its stop, so the test does not race a fast encoder.
    const make = (_in, _out, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))));
    const id = startSmallerJob(input, { height: 360, dir: path.join(dir, 'copies'), make, unwatchedMs: 50 });
    const lines = [];
    const unwatch = watchSmallerJob(id, (line) => lines.push(line));
    unwatch();
    await new Promise((resolve) => setTimeout(resolve, 300));
    watchSmallerJob(id, (line) => lines.push(line));
    assert.deepEqual(lines.at(-1), { stopped: true });
    await gone(input);
    assert.equal(fs.existsSync(input), false);
    assert.equal(stopSmallerJob(id), true);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('the upload is deleted once the copy is made, and a stopped copy leaves nothing', { skip: !ffmpeg }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    const source = path.join(dir, 'talk.mp4');
    makeVideo(source);
    const work = path.join(dir, 'work');
    const made = await storeSmallerCopy(fs.createReadStream(source), { height: 480, dir: work });
    assert.deepEqual(fs.readdirSync(work), [`${made.id}.mp4`]);
    assert.equal(made.bytes, fs.statSync(path.join(work, `${made.id}.mp4`)).size);

    const stopped = path.join(dir, 'stopped');
    const controller = new AbortController();
    const run = storeSmallerCopy(fs.createReadStream(source), {
      height: 480,
      dir: stopped,
      signal: controller.signal,
      onEncoder: () => controller.abort(),
    });
    await assert.rejects(run);
    assert.deepEqual(fs.readdirSync(stopped), []);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

test('starting tidies up what stopped part way, folders too, and leaves what another running Dhvani is at work on', async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-smaller-test-'));
  try {
    for (const name of ['111/a.in.frames', '222/b.in.frames', 'old.in.frames', 'new.in.frames']) {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'f_0.exr'), 'x');
    }
    fs.utimesSync(path.join(dir, 'old.in.frames'), new Date(0), new Date(0));
    assert.equal(await sweepSmaller({ dir, alive: (pid) => pid === 222 }), 2);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['222', 'new.in.frames']);
    assert.ok(fs.existsSync(path.join(dir, '222', 'b.in.frames', 'f_0.exr')));
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
});

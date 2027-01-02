import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { keepSlide, openEndSlides, readEndSlides, writeEndSlides } from './endSlides.js';
import { makeWithEndSlide, slideGraph } from './endSlideVideo.js';
import { planEndSlide } from './endSlidePlan.js';
import { ffmpegBinary, mediaReport } from './media.js';
import { readStreams } from './smallerVideo.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-slide-video-'));
const binary = await ffmpegBinary();
const ff = (...args) => execFileSync(binary, ['-v', 'error', '-y', ...args]);
const at = (name) => path.join(dir, name);
/** The colour in the middle of the picture at `t`, and how long the file is. */
const colour = (file, t) => [...execFileSync(binary, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'crop=8:8,scale=1:1,format=rgb24', '-f', 'rawvideo', '-'])];
const near = (got, want, by = 12) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${got} is not ${want}`);

test('the slide is over the original’s own in the MP4, from its frame to its end, and waits for a late last word', { skip: !binary && 'no ffmpeg' }, async () => {
  // A moving talk for 7 s, then the original's blue slide for 3.
  ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25:d=7', '-f', 'lavfi', '-i', 'color=c=0x2040c0:s=320x180:r=25:d=3', '-filter_complex', '[0][1]concat=n=2:v=1[v]', '-map', '[v]', '-pix_fmt', 'yuv420p', at('talk.mp4'));
  ff('-f', 'lavfi', '-i', 'sine=d=10', at('dub.wav'));
  ff('-f', 'lavfi', '-i', 'color=c=0xe06010:s=640x360', '-frames:v', '1', at('slide.png'));
  openEndSlides(at('end-slides.json'));
  const file = { file: keepSlide('slide.png', fs.readFileSync(at('slide.png'))), name: 'slide.png', kind: 'image', w: 640, h: 360, data: '' };
  writeEndSlides({ sets: [{ id: 'a', name: 'Offer', language: 'Hindi', files: { '16:9': file } }], picked: {} }, 0);
  const cues = [{ startTime: 1, endTime: 6.6 }];
  const make = (out, placedEnd, language = 'Hindi') => makeWithEndSlide({ video: at('talk.mp4'), audio: at('dub.wav'), out: at(out), language, cues, report: { units: [{ srcStart: 1, srcEnd: 6.6, placedEnd }] } });
  const [onTime, late, none] = await Promise.all([make('on.mp4', 6.5), make('late.mp4', 7.9), make('none.mp4', 6.5, 'Tamil')]);
  assert.equal(onTime.ending.kind, 'slide');
  assert.ok(onTime.ending.start > 6.9 && onTime.ending.start <= 7.001, `found at ${onTime.ending.start}`);
  near(colour(at('on.mp4'), 7.2), [0xe0, 0x60, 0x10]);
  near(colour(at('on.mp4'), 9.8), [0xe0, 0x60, 0x10]);
  // Waiting, the talk is held: neither slide shows.
  const held = colour(at('late.mp4'), 7.5);
  assert.ok(Math.abs(held[2] - 0xc0) > 20 || Math.abs(held[0] - 0x20) > 20, `the original’s slide shows: ${held}`);
  near(colour(at('late.mp4'), 8.3), [0xe0, 0x60, 0x10]);
  // A length of the user's own for every wide video: the MP4 ends with it, and a late one starts later and stays as long.
  const slides = readEndSlides();
  const longOf = async (file) => readStreams(await mediaReport(at(file))).duration;
  writeEndSlides({ ...slides, lengths: { wide: 1.6, tall: 9 } }, slides.rev);
  const [short, shortLate] = await Promise.all([make('short.mp4', 6.5), make('shortLate.mp4', 7.9)]);
  assert.deepEqual([short.made, shortLate.made], [true, true]);
  assert.ok(Math.abs((await longOf('short.mp4')) - (short.ending.start + 1.6)) < 0.08, `${await longOf('short.mp4')} s`);
  assert.ok(Math.abs((await longOf('shortLate.mp4')) - 9.6) < 0.08, `${await longOf('shortLate.mp4')} s`);
  writeEndSlides({ ...slides, lengths: { wide: 5 } }, slides.rev + 1);
  await make('long.mp4', 6.5);
  assert.ok(Math.abs((await longOf('long.mp4')) - (short.ending.start + 5)) < 0.08, `${await longOf('long.mp4')} s`);
  near(colour(at('long.mp4'), 11.5), [0xe0, 0x60, 0x10]);
  // None kept for the language: nothing is written, the plain MP4 is the one to make.
  assert.deepEqual([none.made, fs.existsSync(at('none.mp4'))], [false, false]);
  // A file that is there already is not touched.
  fs.writeFileSync(at('mine.mp4'), 'mine');
  assert.equal((await make('mine.mp4', 6.5)).made, false);
  assert.equal(fs.readFileSync(at('mine.mp4'), 'utf8'), 'mine');
  openEndSlides(null);
});

test('the graph lets go of the original where the slide begins, and lays one of another shape over its own blur', () => {
  const ending = { start: 44, end: 50, fade: 0.4, black: true, out: 0.2 };
  const size = { width: 1920, height: 1080, fps: '25', duration: 50, kind: 'image', matrix: 'bt709', told: true };
  const on = slideGraph({ ...size, plan: planEndSlide({ ending, spoken: 43, aspect: 16 / 9, file: { kind: 'image' } }), ending, fills: true });
  assert.match(on, /^\[0:v\]trim=end=44,tpad=stop_mode=add:color=black:stop_duration=6,/);
  assert.match(on, /fade=t=in:st=0:d=0\.4:alpha=1,setpts=PTS-STARTPTS\+44\/TB/);
  const late = slideGraph({ ...size, plan: planEndSlide({ ending, spoken: 45, aspect: 16 / 9, file: { kind: 'image' } }), ending, fills: false });
  assert.match(late, /^\[0:v\]trim=end=43\.8,tpad=stop_mode=clone/);
  assert.match(late, /gblur/);
});

/** A talk of 7 s and the original's blue slide to `end`, with `more` given to ffmpeg for the file. */
const talkAnd = (name, { end = 10, size = '320x180', more = [], tail = [] } = {}) =>
  ff('-f', 'lavfi', '-i', `testsrc2=s=${size}:r=25:d=7`, '-f', 'lavfi', '-i', `color=c=0x2040c0:s=${size}:r=25:d=${end - 7}`, '-filter_complex', `[0][1]concat=n=2:v=1${tail.length ? ',' + tail.join(',') : ''}[v]`, '-map', '[v]', '-pix_fmt', 'yuv420p', ...more, at(name));
const orange = [0xe0, 0x60, 0x10];
const store = (kind, name, w, h, duration) => {
  openEndSlides(at(`${name}-slides.json`));
  const file = { file: keepSlide(name, fs.readFileSync(at(name))), name, kind, w, h, data: '', ...(duration && { duration }) };
  writeEndSlides({ sets: [{ id: 'a', name: 'Offer', language: 'Hindi', files: { '16:9': file } }], picked: {}, lengths: { wide: 2 } }, 0);
};

test('what is said over the original’s slide is never cut off; talked over for long, the slide is asked about', { skip: !binary && 'no ffmpeg' }, async () => {
  talkAnd('said.mp4');
  ff('-f', 'lavfi', '-i', 'sine=d=12', at('said.wav'));
  ff('-f', 'lavfi', '-i', 'color=c=0xe06010:s=640x360', '-frames:v', '1', at('said.png'));
  store('image', 'said.png', 640, 360);
  const make = (out, units, cues) => makeWithEndSlide({ video: at('said.mp4'), audio: at('said.wav'), out: at(out), language: 'hindi ', cues, report: { units } });
  const one = { srcStart: 1, srcEnd: 6.6, placedEnd: 6.5 };
  // The voice over the slide ends at 10.6, past the 2 s asked for and the original's own end.
  const got = await make('said-out.mp4', [one, { srcStart: 8, srcEnd: 8.9, placedEnd: 10.6 }], [{ startTime: 1, endTime: 6.6 }, { startTime: 8, endTime: 8.9 }]);
  assert.equal(got.made, true);
  const long = readStreams(await mediaReport(at('said-out.mp4'))).duration;
  assert.ok(Math.abs(long - 10.7) < 0.09, `${long} s`);
  near(colour(at('said-out.mp4'), 10.5), orange);
  const over = await make('said-none.mp4', [one], [{ startTime: 1, endTime: 6.6 }, { startTime: 7.5, endTime: 9 }]);
  assert.deepEqual([over.made, over.why, fs.existsSync(at('said-none.mp4'))], [false, 'said', false]);
  openEndSlides(null);
});

test('a phone’s turned video, one of odd size and one frame for a whole slide get it too; an HD video slide keeps its colours', { skip: !binary && 'no ffmpeg' }, async () => {
  ff('-f', 'lavfi', '-i', 'sine=d=10', at('odd.wav'));
  // HD, and no word of its matrix in the file.
  ff('-f', 'lavfi', '-i', 'color=c=0xe06010:s=1280x720:r=25:d=3', '-vf', 'scale=out_color_matrix=bt709,format=yuv420p', at('hd.mp4'));
  store('video', 'hd.mp4', 1280, 720, 3);
  talkAnd('flat.mp4', { size: '180x320' });
  ff('-display_rotation', '90', '-i', at('flat.mp4'), '-c', 'copy', at('turned.mp4'));
  talkAnd('odd.mkv', { size: '322x182', tail: ['format=yuv444p', 'crop=321:181:0:0'], more: ['-c:v', 'ffv1', '-pix_fmt', 'yuv444p'] });
  talkAnd('few.mkv', { tail: ["select='lt(t,7.02)'"], more: ['-fps_mode', 'passthrough', '-c:v', 'ffv1'] });
  ff('-i', at('few.mkv'), '-i', at('odd.wav'), '-c', 'copy', at('few-sound.mkv'));
  const cues = [{ startTime: 1, endTime: 6.6 }];
  for (const [name, size] of [['turned.mp4', [320, 180]], ['odd.mkv', [320, 180]], ['few-sound.mkv', [320, 180]]]) {
    const out = at(`${name}-out.mp4`);
    const got = await makeWithEndSlide({ video: at(name), audio: at('odd.wav'), out, language: 'Hindi', cues, report: { units: [{ srcStart: 1, srcEnd: 6.6, placedEnd: 6.5 }] } });
    assert.deepEqual([name, got.made, got.ending.kind, got.why], [name, true, 'slide', undefined]);
    const { width, height, duration } = readStreams(await mediaReport(out));
    assert.deepEqual([width, height], size);
    assert.ok(Math.abs(duration - 9) < 0.1, `${name}: ${duration} s`);
    near(colour(out, 8.5), orange, 5);
  }
  openEndSlides(null);
});

test('MP4s with a slide are made one at a time; stopped, one leaves nothing and the next goes on', { skip: !binary && 'no ffmpeg' }, async () => {
  talkAnd('line.mp4', { size: '1280x720' });
  ff('-f', 'lavfi', '-i', 'sine=d=10', at('line.wav'));
  ff('-f', 'lavfi', '-i', 'color=c=0xe06010:s=640x360', '-frames:v', '1', at('line.png'));
  store('image', 'line.png', 640, 360);
  const ending = { kind: 'slide', start: 7, end: 10, fade: 0, black: false, out: 0 };
  const order = [];
  const make = (n, signal) =>
    makeWithEndSlide({ video: at('line.mp4'), audio: at('line.wav'), out: at(`line-${n}.mp4`), language: 'Hindi', cues: [], report: { units: [] }, ending, signal, onProgress: () => order.at(-1) !== n && order.push(n) });
  const [first, waiting] = [new AbortController(), new AbortController()];
  const all = [make('a'), make('b', first.signal), make('c', waiting.signal), make('d')];
  const answered = [];
  all.forEach((one, n) => one.catch(() => {}).then(() => answered.push('abcd'[n])));
  await new Promise((go) => setTimeout(go, 60));
  waiting.abort();
  first.abort();
  const done = await Promise.allSettled(all);
  assert.deepEqual(done.map((d) => d.status), ['fulfilled', 'rejected', 'rejected', 'fulfilled']);
  // Which of the two comes first is the machine's own: each reads its video before it queues.
  assert.deepEqual([...order].sort(), ['a', 'd']);
  // Stopped while they waited, they answer before the one that is made.
  assert.deepEqual(answered.slice(2), order);
  assert.deepEqual(['a', 'b', 'c', 'd'].map((n) => fs.existsSync(at(`line-${n}.mp4`))), [true, false, false, true]);
  // Stopped while it is made.
  const stop = new AbortController();
  await assert.rejects(makeWithEndSlide({ video: at('line.mp4'), audio: at('line.wav'), out: at('line-e.mp4'), language: 'Hindi', cues: [], report: { units: [] }, ending, signal: stop.signal, onProgress: () => stop.abort() }));
  assert.equal(fs.existsSync(at('line-e.mp4')), false);
  openEndSlides(null);
});

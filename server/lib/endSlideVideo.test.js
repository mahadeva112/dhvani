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

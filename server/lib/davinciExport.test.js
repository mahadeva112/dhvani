import { test } from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pcmToWav } from './wav.js';
import {
  buildFcpxml,
  fadeKeys,
  cutClips,
  insertChains,
  fcpTime,
  keepOneStartTimecode,
  parseMediaInfo,
  readWavChunks,
  partitionClips,
  rateFromFps,
  safeFileName,
  timecodeFrames,
  wavDuration,
  wavLayout,
  withBextTimecode,
} from './davinciExport.js';

test('timecodes count frames from midnight, non-drop', () => {
  assert.equal(timecodeFrames('01:00:00:00', '25'), 90000);
  assert.equal(timecodeFrames('00:00:01:12', '25'), 37);
  assert.equal(timecodeFrames('01:00:00:00', '29.97'), 108000);
  assert.equal(timecodeFrames('00:00:00:25', '25'), null, 'frame past the rate');
  assert.equal(timecodeFrames('1:00', '25'), null);
});

test('FCPXML times are exact rationals at NTSC rates', () => {
  assert.equal(fcpTime(0, '25'), '0s');
  assert.equal(fcpTime(90000, '25'), '90000/25s');
  assert.equal(fcpTime(2, '23.976'), '2002/24000s');
});

test('clips run edge to edge, cut halfway between lines, so the file plays whole', () => {
  const clips = partitionClips(
    [
      { start: 4, end: 6, name: 'two' },
      { start: 1, end: 3, name: 'one', note: 'Line 1: too long by 0.4 s' },
      { start: 8, end: 9.5, name: 'three' },
    ],
    10,
    '25'
  );
  assert.deepEqual(
    clips.map((c) => [c.name, c.from, c.to]),
    [
      ['one', 0, 88],
      ['two', 88, 175],
      ['three', 175, 250],
    ]
  );
  assert.deepEqual(clips[0].notes, [{ at: 25, note: 'Line 1: too long by 0.4 s' }]);
});

test('a line with no frame of its own joins the clip before it, its marker kept', () => {
  const clips = partitionClips(
    [
      { start: 1, end: 2, name: 'a' },
      { start: 2.001, end: 2.002, name: 'b', note: 'check b' },
      { start: 2.003, end: 4, name: 'c' },
    ],
    5,
    '25'
  );
  const total = clips.reduce((sum, c) => sum + (c.to - c.from), 0);
  assert.equal(total, 125);
  assert.ok(clips.some((c) => c.notes.some((n) => n.note === 'check b')));
});

test('silent lines (no placed words) make no clip', () => {
  assert.deepEqual(partitionClips([{ start: null, end: null, name: 'x' }], 5, '25'), []);
});

test('the timeline puts each speaker on a lane of their own at the start timecode', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const out = buildFcpxml({
    title: 'Talk & dub',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [
      { name: 'Speaker 1', file: path.join(dir, 'Talk - Speaker 1.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 Namaste', note: 'Line 1: <late>' }] },
      { name: 'Speaker 2', file: path.join(dir, 'Talk - Speaker 2.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 4, end: 6, name: '2 Haan' }] },
    ],
  });
  assert.match(out, /<fcpxml version="1\.9">/);
  assert.match(out, /tcStart="90000\/25s"/);
  assert.match(out, /<project name="Talk &amp; dub">/);
  assert.match(out, /lane="-1" name="1 Namaste" offset="90000\/25s" start="90000\/25s" duration="250\/25s"/);
  assert.match(out, /lane="-2" name="2 Haan"/);
  assert.match(out, /<marker start="90025\/25s" duration="1\/25s" value="Line 1: &lt;late&gt;"\/>/);
  const src = pathToFileURL(path.join(dir, 'Talk - Speaker 1.wav')).href;
  assert.ok(out.includes(`src="${src}"`), 'the file as a file:// URL');
  assert.match(src, /Talk%20-%20Speaker%201\.wav$/);
});

test("ffmpeg's report gives the video's size, rate, sound and timecode", () => {
  const report = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'talk.mp4':",
    '  Metadata:',
    '    timecode        : 10:00:00:00',
    '  Duration: 00:01:16.48, start: 0.000000, bitrate: 2400 kb/s',
    '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 2200 kb/s, 29.97 fps, 29.97 tbr, 30k tbn (default)',
    '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 192 kb/s (default)',
    '  Stream #0:2: Video: mjpeg, yuvj420p, 300x300, 90k tbr (attached pic)',
  ].join('\n');
  assert.deepEqual(parseMediaInfo(report), {
    duration: 76.48,
    hasVideo: true,
    width: 1920,
    height: 1080,
    fps: 29.97,
    rate: '29.97',
    hasAudio: true,
    sampleRate: 48000,
    channels: 2,
    timecode: '10:00:00:00',
  });
  assert.equal(rateFromFps('23.98'), '23.976');
  assert.equal(rateFromFps('15'), null, 'no Resolve timeline at 15 fps');
});

test('with the video, it is the storyline on V1 and the dub hangs from it; the original sound is a guide track, turned off', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 8, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }, { start: 8.5, end: 9.5, name: '2 b' }] }],
    video,
    guide: video,
  });
  assert.match(out, /<format id="r1" name="Dhvani 720p25" frameDuration="1\/25s" width="1280" height="720"\/>/);
  // One file, two assets: Resolve ignores srcEnable and takes every stream an asset declares.
  assert.match(out, /<asset id="s1" name="Talk - original.mp4" start="0s" duration="200\/25s" hasVideo="1" format="r1" hasAudio="0">/);
  assert.match(out, /<asset id="s2" name="Talk - original.mp4" start="0s" duration="200\/25s" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">/);
  assert.doesNotMatch(out, /srcEnable/);
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90000\/25s" start="0s" duration="200\/25s">/);
  // The first line hangs from the video, in the video's own time (its first frame is 0).
  assert.match(out, /<asset-clip ref="a1" lane="-1" name="1 a" offset="0s" start="90000\/25s" duration="144\/25s"/);
  // The dub runs past the video's end: a gap carries it, in timeline time.
  assert.match(out, /<gap name="Gap" offset="90200\/25s" start="90200\/25s" duration="50\/25s">/);
  assert.match(out, /<asset-clip ref="a1" lane="-1" name="2 b" offset="144\/25s" start="90144\/25s" duration="106\/25s"/, 'starts inside the video, so hangs from it');
  assert.match(out, /<asset-clip ref="s2" lane="-2" name="Original \(guide\)" offset="0s" start="0s" duration="200\/25s" enabled="0"/);
  assert.match(out, /<sequence format="r1" duration="250\/25s"/);
});

test('V1 turned off in Video edit goes in as a clip turned off; what hangs from it stays on', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 8, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 6, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }] }],
    video: { ...video, off: true },
  });
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90000\/25s" start="0s" duration="200\/25s" enabled="0">/);
  assert.match(out, /<asset-clip ref="a1" lane="-1" name="1 a"[^>]*\/>/);
  assert.doesNotMatch(out, /name="1 a"[^>]*enabled="0"/);
});

test('a lead-in puts a gap before the video, and everything hangs from it as much later', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 8, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }, { start: 8.5, end: 9.5, name: '2 b' }] }],
    video,
    guide: video,
    lead: 2,
  });
  assert.match(out, /<gap name="Gap" offset="90000\/25s" start="90000\/25s" duration="50\/25s">/);
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90050\/25s" start="0s" duration="200\/25s">/);
  // The dub still starts with the video's first frame, and the file still at the timeline's start timecode.
  assert.match(out, /<asset-clip ref="a1" lane="-1" name="1 a" offset="0s" start="90000\/25s" duration="144\/25s"/);
  assert.match(out, /<gap name="Gap" offset="90250\/25s" start="90250\/25s" duration="50\/25s">/);
  assert.match(out, /<sequence format="r1" duration="300\/25s"/);
});

test("Video edit's cut keeps only that stretch: the video, the dub and the clips over it start where it does", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 10, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }, { start: 8.5, end: 9.5, name: '2 b' }] }],
    video,
    guide: video,
    inserts: [
      { file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 3, enabled: true },
      { file: shotFile, info: shot, track: 2, start: 8, from: 0, length: 1, enabled: true },
    ],
    cut: { start: 3, end: 7 },
  });
  // V1 from the cut's first frame, four seconds of it, and nothing after.
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90000\/25s" start="75\/25s" duration="100\/25s">/);
  assert.match(out, /<sequence format="r1" duration="100\/25s"/);
  assert.doesNotMatch(out, /<gap /);
  // The dub's clips read the same place in their file, cut at the edges.
  assert.match(out, /name="1 a" offset="75\/25s" start="90075\/25s" duration="69\/25s"/);
  assert.match(out, /name="2 b" offset="144\/25s" start="90144\/25s" duration="31\/25s"/);
  // A clip across the cut's start begins at 0, a second further into its file; one after the cut is left out.
  assert.match(out, /name="Talk - insert 1 - shot.mp4" offset="75\/25s" start="125\/25s" duration="50\/25s"/);
  assert.equal((out.match(/name="Talk - insert 1 - shot.mp4" offset=/g) || []).length, 1);
  // The guide too.
  assert.match(out, /name="Original \(guide\)" offset="75\/25s" start="75\/25s" duration="100\/25s" enabled="0"/);
});

test('a cut off whole frames still ends every clip on its last frame, not one past it', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 60, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 60, sampleRate: 48000, channels: 1, lines: [{ start: 13, end: 14, name: '1 a' }] }],
    video,
    inserts: [{ file: path.join(dir, 'shot.mp4'), info: shot, track: 2, start: 40, from: 0, length: 5, enabled: true }],
    insertSounds: [{ file: path.join(dir, 'shot.mp4'), info: shot, lane: 0, name: 'shot audio', start: 40, from: 0, to: 5, enabled: true }],
    cut: { start: 12.3, end: 41.7 },
  });
  // The cut is frames 308 to 1043: the clip from frame 1000 is 43 frames, ending with the video.
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90000\/25s" start="308\/25s" duration="735\/25s">/);
  assert.match(out, /name="shot.mp4" offset="1000\/25s" start="0s" duration="43\/25s"/);
  assert.match(out, /name="shot audio" offset="1000\/25s" start="0s" duration="43\/25s"/);
  assert.match(out, /<sequence format="r1" duration="735\/25s"/);
});

test('a picture on V2 goes in as a still: no length, no rate, fades and dissolves with no end to its file', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 60, start: 0, hasVideo: true, hasAudio: true, width: 1920, height: 1080, rate: '25', sampleRate: 48000, channels: 2 };
  const pic = { image: true, hasVideo: true, hasAudio: false, width: 800, height: 600, duration: null, rate: null, timecode: null, startSeconds: 0 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 60, sampleRate: 48000, channels: 1, lines: [] }],
    video,
    inserts: [
      { file: path.join(dir, 'card.png'), info: pic, track: 2, start: 10, from: 3, length: 4, enabled: true, speed: 2, fadeIn: 1, fadeOut: 0 },
      { file: path.join(dir, 'card.png'), info: pic, track: 2, start: 14, from: 0, length: 4, enabled: true, dissolve: 1 },
    ],
  });
  assert.match(out, /<format id="r\d+" name="FFVideoFormatRateUndefined" width="800" height="600"\/>/);
  assert.match(out, /<asset id="s\d+" name="card.png" start="0s" duration="0s" hasVideo="1"/);
  // Its in point and speed are let go; the fade and the dissolve still come in.
  assert.doesNotMatch(out, /timeMap/);
  assert.match(out, /name="card.png" offset="[^"]+" start="0s"/);
  assert.equal((out.match(/name="Cross Dissolve" offset/g) || []).length, 2);
});

test('cutClips shortens clips across the cut, leaves out those outside it and moves the rest', () => {
  const { inserts, insertSounds, stills } = cutClips(
    {
      inserts: [{ start: 1, length: 4, from: 2, speed: 2, fadeIn: 1, dissolve: 1, keys: { zoom: [{ t: 1.5, v: 2 }] } }, { start: 9, length: 2, from: 0 }],
      insertSounds: [{ start: 4, from: 0, to: 6, speed: 1 }],
      stills: [{ start: 6, length: 3, fadeIn: 0.5, fadeOut: 0.5 }],
    },
    { start: 2, end: 7 }
  );
  assert.deepEqual(inserts, [{ start: 0, length: 3, from: 4, speed: 2, fadeIn: 0, dissolve: 0, keys: { zoom: [{ t: 0.5, v: 2 }] } }]);
  assert.deepEqual(insertSounds, [{ start: 2, from: 0, to: 3, speed: 1 }]);
  assert.deepEqual(stills, [{ start: 4, length: 1, fadeIn: 0.5, fadeOut: 0 }]);
  const all = { inserts: [{ start: 1, length: 1, from: 0 }] };
  assert.equal(cutClips(all, null).inserts, all.inserts);
});

test('video clips go on V2 and up from their in points, their sound under the dub at its level, before the guide', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 20, start: 0, hasVideo: true, hasAudio: true, width: 1920, height: 1080, rate: '25', sampleRate: 48000, channels: 2 };
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: true, width: 1080, height: 1920, rate: '30', sampleRate: 48000, channels: 2 };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 20, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }] }],
    video,
    guide: video,
    inserts: [
      { file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 3, enabled: true },
      { file: shotFile, info: shot, track: 3, start: 10, from: 0, length: 2, enabled: false },
    ],
    insertSounds: [{ file: shotFile, info: shot, lane: 0, name: 'shot audio', start: 2, from: 4, to: 7, gainDb: -6, enabled: true }],
  });
  // One picture and one sound asset for the file both clips use, in its own size and rate.
  assert.equal((out.match(/name="Talk - insert 1 - shot.mp4" start="0s" duration="750\/25s" hasVideo="1"/g) || []).length, 1);
  assert.match(out, /<format id="r2" name="Dhvani 1920p30" frameDuration="1\/30s" width="1080" height="1920"\/>/);
  assert.match(out, /<asset-clip ref="s3" lane="1" name="Talk - insert 1 - shot.mp4" offset="50\/25s" start="100\/25s" duration="75\/25s"\/>/);
  assert.match(out, /<asset-clip ref="s3" lane="2" name="Talk - insert 1 - shot.mp4" offset="250\/25s" start="0s" duration="50\/25s" enabled="0"\/>/);
  assert.match(out, /<asset-clip ref="s4" lane="-2" name="shot audio" offset="50\/25s" start="100\/25s" duration="75\/25s" audioRole="dialogue">\s*<adjust-volume amount="-6.0dB"\/>/);
  assert.match(out, /lane="-3" name="Original \(guide\)"/, 'the guide stays the last track');
});

test("a video clip's speed, crop, place, turn and opacity go in FCPXML's units and the DTD's order", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: false, width: 1920, height: 1080, rate: '25' };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 20, sampleRate: 48000, channels: 1, lines: [] }],
    inserts: [
      {
        file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 3, enabled: true,
        speed: 1.5, opacity: 0.8, transform: { zoom: 0.4, x: 0.25, y: 0.25, rotation: 10 }, crop: { left: 0.1, right: 0, top: 0.2, bottom: 0 },
      },
      { file: shotFile, info: shot, track: 3, start: 10, from: 6, length: 2, enabled: true, freeze: true },
      { file: shotFile, info: shot, track: 2, start: 14, from: 0, length: 1, enabled: true, speed: 1, opacity: 1, transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 } },
    ],
  });
  const lines = (from, to) => out.slice(out.indexOf(from), out.indexOf(to, out.indexOf(from)) + to.length).split('\n').map((l) => l.trim());
  // The map runs from the file's first frame at 1.5×, so the 4 s in point is 66.67 frames of
  // clip time, and 3 s later it is 8.5 s into the file: the only form Resolve reads (21.2).
  assert.deepEqual(lines('<asset-clip ref="s1" lane="1"', '</asset-clip>'), [
    '<asset-clip ref="s1" lane="1" name="Talk - insert 1 - shot.mp4" offset="90050/25s" start="6667/2500s" duration="75/25s">',
    '<timeMap>',
    '<timept time="0s" value="0s" interp="linear"/>',
    '<timept time="14167/2500s" value="21250/2500s" interp="linear"/>',
    '</timeMap>',
    // Crop: shares of the fitted picture as a percentage of the frame height (192 px of 1080, 216 of 1080).
    '<adjust-crop mode="trim">',
    '<trim-rect left="17.7778" top="20" right="0" bottom="0"/>',
    '</adjust-crop>',
    // Position: 0.25 of 1920 = 480 px = 44.44 % of 1080, and 25 % down = -25 (FCPXML's y goes up); turned anticlockwise -10.
    '<adjust-transform position="44.4444 -25" scale="0.4 0.4" rotation="-10"/>',
    '<adjust-blend amount="0.8"/>',
    '</asset-clip>',
  ]);
  // A freeze runs at 1× to the held frame, then holds it.
  assert.match(out, /<asset-clip ref="s1" lane="2"[^>]*start="150\/25s" duration="50\/25s">\s*<timeMap>\s*<timept time="0s" value="0s" interp="linear"\/>\s*<timept time="150\/25s" value="150\/25s" interp="linear"\/>\s*<timept time="200\/25s" value="150\/25s" interp="linear"\/>\s*<\/timeMap>\s*<\/asset-clip>/);
  // Settings left at their defaults write nothing.
  assert.match(out, /<asset-clip ref="s1" lane="1" name="Talk - insert 1 - shot.mp4" offset="90350\/25s" start="0s" duration="25\/25s"\/>/);
});

test('a bad start timecode is refused, not guessed', () => {
  assert.throws(() => buildFcpxml({ title: 'x', fps: '25', startTimecode: 'soon', tracks: [] }), /not a timecode/);
});

test('file names keep the words and lose only what Windows refuses', () => {
  assert.equal(safeFileName('Sadhguru: Q&A / part 2.'), 'Sadhguru_ Q&A _ part 2');
  assert.equal(safeFileName('  '), 'Dhvani dub');
  assert.equal(safeFileName('সাধগুরু কথা'), 'সাধগুরু কথা');
});

const wavOf = (samples, sampleRate = 48000) => pcmToWav(Buffer.from(Int16Array.from(samples).buffer), { sampleRate, channels: 1, bitsPerSample: 16 });

const through = async (input, opts, chunkSize = 7) => {
  const pieces = [];
  for (let i = 0; i < input.length; i += chunkSize) pieces.push(input.subarray(i, i + chunkSize));
  let seen;
  const out = await buffer(Readable.from(pieces).pipe(withBextTimecode({ ...opts, onLayout: (l) => (seen = l) })));
  return { out, seen };
};

test('the bext chunk says where the file starts and every sample goes through as it was', async () => {
  const samples = Array.from({ length: 4800 }, (_, i) => ((i * 37) % 2000) - 1000);
  const wav = wavOf(samples);
  const { out, seen } = await through(wav, { timeReferenceSeconds: 3600, description: 'Talk dub' });
  assert.equal(seen.format.sampleRate, 48000);
  const layout = wavLayout(out);
  assert.equal(layout.hasBext, true);
  assert.equal(out.readUInt32LE(4), out.length - 8, 'RIFF size grown with the chunk');
  const bextAt = out.indexOf('bext');
  assert.equal(out.readUInt32LE(bextAt + 8 + 338), 3600 * 48000);
  assert.equal(out.toString('latin1', bextAt + 8 + 256, bextAt + 8 + 262), 'DHVANI');
  const origData = wav.subarray(wavLayout(wav).dataAt);
  assert.ok(out.subarray(layout.dataAt).equals(origData), 'audio bytes identical');
  assert.equal(wavDuration(layout), 0.1);
});

test('anything that is not a WAV passes through untouched', async () => {
  const mp3 = Buffer.from('ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000 fake mp3 frames here', 'latin1');
  const { out, seen } = await through(mp3, { timeReferenceSeconds: 3600 });
  assert.ok(out.equals(mp3));
  assert.equal(seen, null);
});

test('a WAV that already has a bext keeps its own', async () => {
  const once = (await through(wavOf([1, 2, 3, 4]), { timeReferenceSeconds: 10 })).out;
  const twice = (await through(once, { timeReferenceSeconds: 99 })).out;
  assert.ok(twice.equals(once));
});

/** A chunk: its id, size and body, padded to an even length. */
const chunkOf = (id, body) => {
  const head = Buffer.alloc(8);
  head.write(id, 0, 4, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
};

/** A WAV as Adobe Media Encoder writes it: its LIST, bext (00:00:00:00), iXML and XMP after the audio. */
const adobeWav = (samples) => {
  const wav = wavOf(samples);
  const tail = Buffer.concat([
    chunkOf('LIST', Buffer.from('INFOISFT\u0006\u0000\u0000\u0000Adobe\u0000', 'latin1')),
    chunkOf('bext', Buffer.alloc(602)),
    chunkOf('iXML', Buffer.from('<BWFXML><SPEED><TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_LO>0</TIMESTAMP_SAMPLES_SINCE_MIDNIGHT_LO></SPEED></BWFXML>', 'latin1')),
    chunkOf('_PMX', Buffer.from('<x:xmpmeta><xmpDM:startTimecode/></x:xmpmeta>', 'latin1')),
  ]);
  const out = Buffer.concat([wav, tail]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
};

const onDisk = async (bytes) => {
  const fs = await import('node:fs');
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-wav-'));
  const file = path.join(dir, 'track.wav');
  await fs.promises.writeFile(file, bytes);
  return { file, read: () => fs.promises.readFile(file), done: () => fs.promises.rm(dir, { recursive: true, force: true }) };
};

test("a WAV with another app's start timecode after its audio keeps only Dhvani's, every sample as it was", async () => {
  const samples = Array.from({ length: 4800 }, (_, i) => ((i * 53) % 3000) - 1500);
  const src = adobeWav(samples);
  const { out } = await through(src, { timeReferenceSeconds: 3600, description: 'All Music' });
  const disk = await onDisk(out);
  try {
    assert.deepEqual(await keepOneStartTimecode(disk.file), ['bext', 'iXML', '_PMX']);
    const fixed = await disk.read();
    assert.equal(fixed.length, out.length, 'same size: only chunk names change');
    const fs = await import('node:fs');
    const handle = await fs.promises.open(disk.file, 'r');
    const chunks = await readWavChunks(handle).finally(() => handle.close());
    assert.deepEqual(chunks.map((c) => c.id), ['fmt ', 'bext', 'data', 'LIST', 'JUNK', 'JUNK', 'JUNK']);
    const layout = wavLayout(fixed);
    assert.equal(fixed.readUInt32LE(fixed.indexOf('bext') + 8 + 338), 3600 * 48000, 'the one bext left says 01:00:00:00');
    assert.ok(fixed.subarray(layout.dataAt, layout.dataAt + 8 + layout.dataSize).equals(src.subarray(wavLayout(src).dataAt, wavLayout(src).dataAt + 8 + layout.dataSize)), 'audio bytes identical');
    // Run again: nothing left to change.
    assert.deepEqual(await keepOneStartTimecode(disk.file), []);
  } finally {
    await disk.done();
  }
});

test("a WAV's own bext before its audio stays; a later one doesn't, and a plain WAV or an MP3 is left alone", async () => {
  const own = (await through(wavOf([1, 2, 3, 4]), { timeReferenceSeconds: 10 })).out;
  const withLater = Buffer.concat([own, chunkOf('bext', Buffer.alloc(602))]);
  withLater.writeUInt32LE(withLater.length - 8, 4);
  for (const [bytes, renamed] of [
    [withLater, ['bext']],
    [own, []],
    [wavOf([5, 6, 7]), []],
    [Buffer.from('ID3\u0004 fake mp3', 'latin1'), []],
  ]) {
    const disk = await onDisk(bytes);
    try {
      assert.deepEqual(await keepOneStartTimecode(disk.file), renamed);
      const after = await disk.read();
      assert.equal(after.length, bytes.length);
      if (renamed.length === 0) assert.ok(after.equals(bytes));
    } finally {
      await disk.done();
    }
  }
});

test("Studio one-click finds Resolve's own Python and scripting files", async () => {
  const { resolveScripting, fcpxmlFormat, STUDIO_ERRORS, OPEN_SCRIPT } = await import('./resolveStudio.js');
  const win = resolveScripting('C:\Program Files\Blackmagic Design\DaVinci Resolve\Resolve.exe', 'win32', { PROGRAMDATA: 'C:\ProgramData' });
  assert.ok(win.python.endsWith(path.join('ResolvePython', 'ResolvePython.exe')));
  assert.ok(win.api.endsWith(path.join('Support', 'Developer', 'Scripting')));
  assert.ok(win.lib.endsWith('fusionscript.dll'));
  assert.ok(resolveScripting('/Applications/DaVinci Resolve/DaVinci Resolve.app', 'darwin').python.endsWith(path.join('Contents', 'Applications', 'ResolvePython')));
  assert.deepEqual(fcpxmlFormat('<format id="r1" name="Dhvani 720p25" frameDuration="1/25s" width="1280" height="720"/>'), { width: 1280, height: 720 });
  assert.deepEqual(fcpxmlFormat('nothing'), { width: 1920, height: 1080 });
  for (const code of ['no_python', 'no_module', 'not_reachable', 'no_project', 'import_failed', 'failed']) assert.ok(STUDIO_ERRORS[code], code);
  // Subtitles that land anywhere but a subtitle track are taken back off.
  assert.match(OPEN_SCRIPT, /k == 'subtitle'/);
  assert.match(OPEN_SCRIPT, /timeline\.DeleteClips\(placed\)/);
});

test("fades and cross dissolves on V2 and up reach Resolve as Cross Dissolves in a storyline, centred on their edits", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: false, width: 1920, height: 1080, rate: '25' };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 20, sampleRate: 48000, channels: 1, lines: [] }],
    inserts: [
      { file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 4, enabled: true, fadeIn: 1 },
      { file: shotFile, info: shot, track: 2, start: 6, from: 12, length: 4, enabled: true, dissolve: 1, fadeOut: 1 },
      // E starts at its file's first frame: nothing before its in point to dissolve with, so a plain cut.
      { file: shotFile, info: shot, track: 3, start: 10, from: 0, length: 2, enabled: true },
      { file: shotFile, info: shot, track: 3, start: 12, from: 0, length: 2, enabled: true, dissolve: 1 },
    ],
  });
  assert.match(out, /<effect id="x1" name="Cross Dissolve" uid="FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265"\/>/);
  const block = out.slice(out.indexOf('<spine lane="1"'), out.indexOf('</spine>', out.indexOf('<spine lane="1"')) + 8).split('\n').map((l) => l.trim());
  const fx = '<filter-video ref="x1" name="Cross Dissolve"/></transition>';
  assert.deepEqual(block, [
    '<spine lane="1" offset="90050/25s">',
    // The 1 s fade in is 24 frames centred 12 frames into A: A starts 12 frames later in its file.
    '<gap name="Gap" offset="90050/25s" start="90000/25s" duration="12/25s"/>',
    `<transition name="Cross Dissolve" offset="90050/25s" duration="24/25s">${fx}`,
    '<asset-clip ref="s1" name="Talk - insert 1 - shot.mp4" offset="90062/25s" start="112/25s" duration="88/25s"/>',
    // The dissolve straddles the cut at 6 s.
    `<transition name="Cross Dissolve" offset="90138/25s" duration="24/25s">${fx}`,
    '<asset-clip ref="s1" name="Talk - insert 1 - shot.mp4" offset="90150/25s" start="300/25s" duration="88/25s"/>',
    `<transition name="Cross Dissolve" offset="90226/25s" duration="24/25s">${fx}`,
    '<gap name="Gap" offset="90238/25s" start="90000/25s" duration="12/25s"/>',
    '</spine>',
  ]);
  assert.match(out, /<asset-clip ref="s1" lane="2" name="Talk - insert 1 - shot.mp4" offset="90250\/25s" start="0s" duration="50\/25s"\/>/);
  assert.match(out, /<asset-clip ref="s1" lane="2" name="Talk - insert 1 - shot.mp4" offset="90300\/25s" start="0s" duration="50\/25s"\/>/);
  assert.equal((out.match(/<spine lane=/g) || []).length, 1);
});

test('a fade never takes more than its clip has, and a clip with none stays a plain clip', () => {
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: false, width: 1920, height: 1080, rate: '25' };
  const near = (s) => Math.round(s * 25);
  const frames = (s) => Math.floor(s * 25);
  const [one, two] = insertChains(
    [
      { file: 'a.mp4', info: shot, track: 2, start: 0, from: 1, length: 1, fadeIn: 2, fadeOut: 2 },
      { file: 'a.mp4', info: shot, track: 2, start: 5, from: 1, length: 1 },
    ],
    { near, frames }
  );
  // 25 frames: each fade gets 6 frames' half (2 × (6 + 6) = 24 ≤ 25).
  assert.deepEqual([one.storyline, one.clips[0].fadeIn, one.clips[0].fadeOut, one.clips[0].at, one.clips[0].len, one.clips[0].from], [true, 6, 6, 6, 13, 31]);
  assert.equal(two.storyline, false);
});

test('a sped-up clip fades by opacity keyframes in its own time, and a dissolve next to one says Resolve nests it', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: false, width: 1920, height: 1080, rate: '25' };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const notes = [];
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 20, sampleRate: 48000, channels: 1, lines: [] }],
    inserts: [
      { file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 4, enabled: true, speed: 2, opacity: 0.5, fadeIn: 1, fadeOut: 2 },
      { file: shotFile, info: shot, track: 3, start: 10, from: 4, length: 2, enabled: true },
      { file: shotFile, info: shot, track: 3, start: 12, from: 6, length: 2, enabled: true, speed: 2, dissolve: 1 },
    ],
    onNote: (note) => notes.push(note),
  });
  const block = out.slice(out.indexOf('<asset-clip ref="s1" lane="1"'), out.indexOf('</asset-clip>', out.indexOf('<asset-clip ref="s1" lane="1"')) + 13).split('\n').map((l) => l.trim());
  // In point 4 s = 100 frames of file = 50 frames of clip time at 2×; the fades ramp to the clip's 50 %.
  assert.deepEqual(block, [
    '<asset-clip ref="s1" lane="1" name="Talk - insert 1 - shot.mp4" offset="90050/25s" start="50/25s" duration="100/25s">',
    '<timeMap>',
    '<timept time="0s" value="0s" interp="linear"/>',
    '<timept time="150/25s" value="300/25s" interp="linear"/>',
    '</timeMap>',
    '<adjust-blend amount="0.5">',
    '<param name="amount">',
    '<keyframeAnimation>',
    '<keyframe time="50/25s" value="0"/>',
    '<keyframe time="75/25s" value="0.5"/>',
    '<keyframe time="100/25s" value="0.5"/>',
    '<keyframe time="150/25s" value="0"/>',
    '</keyframeAnimation>',
    '</param>',
    '</adjust-blend>',
    '</asset-clip>',
  ]);
  assert.equal((out.match(/<spine lane="2"/g) || []).length, 1);
  assert.deepEqual(notes, ['A cross dissolve next to a sped-up or frozen clip comes into Resolve inside a compound clip ("Secondary Storyline")']);
});

test('clipAdjustments: keyframes go into Resolve as keyframeAnimation in the clip own time', async () => {
  const { clipAdjustments } = await import('./davinciExport.js');
  const clip = { transform: { zoom: 1 }, keys: { zoom: [{ t: 0, v: 1 }, { t: 2, v: 1.5 }], x: [{ t: 1, v: 0.25 }], opacity: [{ t: 0, v: 0.5 }] } };
  const { lines } = clipAdjustments(clip, { from: 50, len: 100, picture: { width: 1920, height: 1080 }, t: (f) => `${f}/25s`, toFrames: (s) => Math.round(s * 25) });
  const xml = lines.join('\n');
  assert.match(xml, /<adjust-transform position="[^"]+" scale="1 1" rotation="0">/);
  assert.match(xml, /<param name="scale">[\s\S]*<keyframe time="50\/25s" value="1 1"\/>[\s\S]*<keyframe time="100\/25s" value="1.5 1.5"\/>/);
  assert.match(xml, /<param name="position">[\s\S]*<keyframe time="75\/25s" value="44.4444 0"\/>/);
  assert.match(xml, /<adjust-blend amount="0.5">[\s\S]*<keyframe time="50\/25s" value="0.5"\/>/);
});

test("an added track's clips go under the dub, a sped-up one with the timeMap Resolve reads", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const song = { duration: 40, start: 90000, hasVideo: false, hasAudio: true, sampleRate: 48000, channels: 2 };
  const songFile = path.join(dir, 'Talk - track 1 - song.wav');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }] }],
    insertSounds: [
      { file: songFile, info: song, lane: 0, name: 'Music', start: 0, from: 0, to: 5, gainDb: 0, enabled: true },
      { file: songFile, info: song, lane: 0, name: 'Music', start: 12, from: 5, to: 9, speed: 2, gainDb: -3, enabled: true },
    ],
  });
  assert.equal((out.match(/name="Talk - track 1 - song.wav"/g) || []).length, 1, 'one asset for the file');
  assert.match(out, /lane="-2" name="Music" offset="90000\/25s" start="90000\/25s" duration="125\/25s" audioRole="dialogue"\/>/);
  // 4 s of the file at 2x: 2 s on the timeline; the map runs from the file's first frame.
  assert.match(out, /lane="-2" name="Music" offset="90300\/25s" start="63\/25s" duration="50\/25s" audioRole="dialogue">\s*<timeMap>\s*<timept time="0s" value="90000\/25s" interp="linear"\/>\s*<timept time="113\/25s" value="90226\/25s" interp="linear"\/>\s*<\/timeMap>\s*<adjust-volume amount="-3.0dB"\/>/);
  assert.match(out, /<sequence format="r1" duration="350\/25s"/, 'the timeline runs to the end of the sped-up clip');
});

test('the Screen page replacements go in as stills on a track over the clips, fading as shown', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - Dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [] }],
    stills: [
      { file: path.join(dir, 'Talk - screen text 1.png'), name: 'Screen text 1', width: 1280, height: 720, start: 2, length: 5, fadeIn: 0.4, fadeOut: 0 },
      { file: path.join(dir, 'Talk - screen text 2.png'), name: 'Screen text 2', width: 1280, height: 720, start: 18, length: 4, fadeIn: 0, fadeOut: 0 },
    ],
  });
  assert.match(out, /<format id="rs1" name="FFVideoFormatRateUndefined" width="1280" height="720"\/>/);
  assert.match(out, /<asset id="p1" name="Talk - screen text 1\.png" start="0s" duration="0s" hasVideo="1" format="rs1">/);
  // Over V1 on its own lane, 2 s in, 5 s long, fading in over 10 frames; the second a plain still.
  assert.match(out, /<asset-clip ref="p1" lane="1" name="Screen text 1" offset="90050\/25s" start="0s" duration="125\/25s">/);
  assert.match(out, /<keyframe time="0s" value="0"\/>\s*<keyframe time="10\/25s" value="1"\/>/);
  assert.match(out, /<asset-clip ref="p2" lane="1" name="Screen text 2" offset="90450\/25s" start="0s" duration="100\/25s"\/>/);
  // The timeline runs to the last still's end (22 s), past the 10 s dub.
  assert.match(out, /<sequence format="r1" duration="550\/25s"/);
});

test('V1 pieces cut away in Video edit close up: each kept stretch of the video, the dub and the clips comes right after the last', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 10, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const shotFile = path.join(dir, 'Talk - insert 1 - shot.mp4');
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    startTimecode: '01:00:00:00',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 1, end: 3, name: '1 a' }, { start: 8.5, end: 9.5, name: '2 b' }] }],
    video,
    guide: video,
    inserts: [
      { file: shotFile, info: shot, track: 2, start: 2, from: 4, length: 3, enabled: true },
      { file: shotFile, info: shot, track: 2, start: 8, from: 0, length: 1, enabled: true },
    ],
    cut: { start: 0, end: 10, removed: [{ start: 4, end: 6 }] },
  });
  // Two pieces of V1, back to back: 0–4 s, then 6–10 s of the file.
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90000\/25s" start="0s" duration="100\/25s">/);
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4" offset="90100\/25s" start="150\/25s" duration="100\/25s">/);
  assert.match(out, /<sequence format="r1" duration="200\/25s"/);
  // The second line reads its own place in the dub file, on the second piece.
  assert.match(out, /name="2 b" offset="150\/25s" start="90150\/25s" duration="100\/25s"/);
  assert.match(out, /name="1 a" offset="0s" start="90000\/25s" duration="100\/25s"/);
  // The clip across the removed piece keeps its kept part; the later clip moves up by 2 s.
  assert.equal((out.match(/name="Talk - insert 1 - shot.mp4" offset=/g) || []).length, 2);
  assert.match(out, /name="Talk - insert 1 - shot.mp4" offset="50\/25s" start="100\/25s" duration="50\/25s"/);
  assert.match(out, /name="Talk - insert 1 - shot.mp4" offset="200\/25s" start="0s" duration="25\/25s"/);
  // The guide in two pieces too.
  assert.match(out, /name="Original \(guide\)" offset="0s" start="0s" duration="100\/25s"/);
  assert.match(out, /name="Original \(guide\) 2" offset="150\/25s" start="150\/25s" duration="100\/25s"/);
});

test('clipAdjustments: an eased keyframe gets in-between points; crop keys animate trim-rect', async () => {
  const { clipAdjustments } = await import('./davinciExport.js');
  const opts = { from: 0, len: 100, picture: { width: 1920, height: 1080 }, t: (f) => `${f}/25s`, toFrames: (s) => Math.round(s * 25) };
  const linear = clipAdjustments({ keys: { zoom: [{ t: 0, v: 1 }, { t: 2, v: 2 }] } }, opts).lines.filter((l) => l.includes('<keyframe ')).length;
  const eased = clipAdjustments({ keys: { zoom: [{ t: 0, v: 1, e: 'inOut' }, { t: 2, v: 2 }] } }, opts).lines.filter((l) => l.includes('<keyframe '));
  assert.equal(linear, 2);
  assert.ok(eased.length > 4, 'more points along the curve');
  const mid = eased.find((l) => l.includes('time="25/25s"'));
  assert.match(mid ?? '', /value="1\.5 1\.5"/, 'half way at the middle');
  const held = clipAdjustments({ keys: { zoom: [{ t: 0, v: 1, e: 'hold' }, { t: 2, v: 2 }] } }, opts).lines.filter((l) => l.includes('<keyframe '));
  assert.ok(held.some((l) => l.includes('time="49/25s"') && l.includes('value="1 1"')), 'held until a frame before');
  const crop = clipAdjustments({ keys: { cropLeft: [{ t: 0, v: 0 }, { t: 2, v: 0.2 }] } }, opts).lines.join('\n');
  assert.match(crop, /<adjust-crop mode="trim">\n  <trim-rect left="0" [^>]*>\n    <param name="left">/);
});

test('a volume line (pack 6) goes to Resolve as keyframes of the clip volume, on top of its gain', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 60, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const music = { duration: 30, start: 0, hasVideo: false, hasAudio: true, sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [],
    video,
    insertSounds: [{ file: path.join(dir, 'music.wav'), info: music, lane: 0, name: 'Music', start: 10, from: 2, to: 12, speed: 1, gainDb: -3, enabled: true, vol: [{ t: 4, db: 0 }, { t: 6, db: -12 }] }],
  });
  assert.match(out, /<adjust-volume amount="-3\.0dB">\n\s*<param name="amount">/);
  assert.match(out, /<keyframe time="100\/25s" value="-3\.0dB"\/>/, 'the point at file 4 s, 2 s into the clip');
  assert.match(out, /<keyframe time="150\/25s" value="-15\.0dB"\/>/);
  assert.match(out, /<keyframe time="300\/25s" value="-15\.0dB"\/>/, 'held to the end');
});

test('a dip to black between two clips comes in as Fade To Color (Resolve: Dip To Color Dissolve); white gets a note', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const shot = { duration: 30, start: 0, hasVideo: true, hasAudio: false, width: 1920, height: 1080, rate: '25' };
  const notes = [];
  const build = (dip) =>
    buildFcpxml({
      title: 'Talk',
      fps: '25',
      tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 60, sampleRate: 48000, channels: 1, lines: [] }],
      inserts: [
        { file: path.join(dir, 'a.mp4'), info: shot, track: 2, start: 10, from: 5, length: 4, enabled: true },
        { file: path.join(dir, 'b.mp4'), info: shot, track: 2, start: 14, from: 5, length: 4, enabled: true, dissolve: 1, dip },
      ],
      onNote: (n) => notes.push(n),
    });
  const black = build('black');
  assert.match(black, /<effect id="x2" name="Fade To Color" uid="[^"]*Fade To Color\.motr"\/>/);
  assert.match(black, /<transition name="Fade To Color" offset="[^"]+" duration="24\/25s"><filter-video ref="x2" name="Fade To Color"\/><\/transition>/);
  assert.doesNotMatch(black, /name="Cross Dissolve"/);
  assert.equal(notes.length, 0);
  build('white');
  assert.match(notes.join(' '), /dip to white/);
});

test("V1's own transform goes on its clip, keyframes moved to the clip's time", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 60, start: 0, hasVideo: true, hasAudio: true, width: 1920, height: 1080, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 60, sampleRate: 48000, channels: 1, lines: [] }],
    video,
    videoTransform: { zoom: 1.5, x: 0.1, y: 0, rotation: 0, keys: { zoom: [{ t: 20, v: 1 }, { t: 30, v: 2 }] } },
    cut: { start: 10, end: 50 },
  });
  // The V1 clip starts at 10 s of the original: the keys at 20 s and 30 s are 10 s and 20 s into it (frames 500 and 750 of its file).
  assert.match(out, /<asset-clip ref="s1" name="Talk - original.mp4"[^>]*>\n\s*<adjust-transform position="17\.7778 0" scale="1 1" rotation="0">/);
  assert.match(out, /<keyframe time="500\/25s" value="1 1"\/>/);
  assert.match(out, /<keyframe time="750\/25s" value="2 2"\/>/);
  // Nothing changed: no transform.
  const plain = buildFcpxml({ title: 'Talk', fps: '25', tracks: [], video, videoTransform: { zoom: 1, x: 0, y: 0, rotation: 0 } });
  assert.doesNotMatch(plain, /adjust-transform/);
});

test('a 9:16 Frame makes the timeline its window, V1 filled to it and moved as the window sits; texts on the window stay put', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 60, start: 0, hasVideo: true, hasAudio: true, width: 1920, height: 1080, rate: '25', sampleRate: 48000, channels: 2 };
  const card = { duration: 4, start: 0, hasVideo: true, hasAudio: false, width: 606, height: 1080, rate: '25' };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 60, sampleRate: 48000, channels: 1, lines: [] }],
    video,
    frame: { ratio: '9:16', x: 0, y: 0.5, keys: [] },
    inserts: [{ file: path.join(dir, 'Talk - text 1.mov'), info: card, track: 3, start: 1, from: 0, length: 4, enabled: true, onWindow: true }],
  });
  assert.match(out, /<format id="r1" name="Dhvani 1080p25" frameDuration="1\/25s" width="606" height="1080"\/>/);
  // V1 keeps a 1920 × 1080 format of its own; scaled back from Resolve's fit (606 / 1920) and moved so the window's left edge is the picture's.
  assert.match(out, /<format id="r2" name="Dhvani 1080p25" frameDuration="1\/25s" width="1920" height="1080"\/>/);
  assert.match(out, /<asset id="s1" name="Talk - original.mp4" [^>]*format="r2"/);
  assert.match(out, /<adjust-transform position="60\.8333 0" scale="3\.1683 3\.1683" rotation="0"\/>/);
  // The text made at the window's size: no transform.
  assert.match(out, /name="Talk - text 1.mov" offset="[^"]+" start="0s" duration="100\/25s"\/>/);
});

test('a Frame window that glides moves every picture with keyframes at its keys and the clip ends', () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 10, start: 0, hasVideo: true, hasAudio: true, width: 1920, height: 1080, rate: '25', sampleRate: 48000, channels: 2 };
  const out = buildFcpxml({
    title: 'Talk',
    fps: '25',
    tracks: [],
    video,
    frame: { ratio: '1:1', x: 0.5, y: 0.5, keys: [{ t: 2, x: 0, y: 0.5 }, { t: 6, x: 1, y: 0.5 }] },
  });
  // Square window 1080 × 1080: from its left end (shift 420 px) to its right end (−420 px), held outside.
  assert.match(out, /<keyframe time="0s" value="38\.8889 0"\/>/);
  assert.match(out, /<keyframe time="50\/25s" value="38\.8889 0"\/>/);
  assert.match(out, /<keyframe time="150\/25s" value="-38\.8889 0"\/>/);
  assert.match(out, /<keyframe time="250\/25s" value="-38\.8889 0"\/>/);
});

test('rendered Resolve timeline links one finished movie and preserves the mixed channels', async () => {
  const { parseMediaInfo, renderedTimeline } = await import('./davinciExport.js');
  const { resolvePage } = await import('./resolveStudio.js');
  for (const page of ['edit','color','fusion','fairlight','deliver']) assert.equal(resolvePage(page),page);
  assert.equal(resolvePage('invalid'),'edit');
  for (const [layout, count] of [['stereo',2],['5.1',6],['7.1.4',12]]) {
    const info = parseMediaInfo('Duration: 00:00:01.00\n Stream #0:0: Video: prores, 1920x1080, 25 fps\n Stream #0:1: Audio: pcm_s24le, 48000 Hz, '+layout+', s32');
    const text = renderedTimeline('Mix & master.mov', info);
    assert.ok(text.includes('audioChannels="'+count+'"'));
    assert.match(text, /Mix &amp; master.mov/);
    assert.match(text, /duration="25\/25s"/);
    assert.equal(text.match(/<asset-clip /g).length, 1);
    assert.match(text, /file:\/\//);
  }
  assert.throws(() => renderedTimeline('empty.mov',{}));
});

test("V1's pieces rearranged: each a clip where it is, reading its own place in the file, a gap where V1 is empty", () => {
  const dir = path.join(os.tmpdir(), 'Dubs', 'Talk');
  const video = { file: path.join(dir, 'Talk - original.mp4'), duration: 10, start: 0, hasVideo: true, hasAudio: true, width: 1280, height: 720, rate: '25', sampleRate: 48000, channels: 2 };
  const make = (more) => buildFcpxml({ title: 'Talk', fps: '25', startTimecode: '01:00:00:00', tracks: [{ name: 'Dub', file: path.join(dir, 'Talk - dub.wav'), duration: 10, sampleRate: 48000, channels: 1, lines: [{ start: 6, end: 7, name: 'one' }] }], video, guide: video, runs: [{ at: 0, from: 6, to: 10 }, { at: 6, from: 0, to: 4 }], ...more });
  const out = make({});
  const v1 = [...out.matchAll(/<asset-clip ref="s1"[^>]*offset="(\d+)\/25s" start="(\d+)(?:\/25)?s" duration="(\d+)\/25s"/g)].map((m) => m.slice(1).map(Number));
  assert.deepEqual(v1, [[90000, 150, 100], [90150, 0, 100]]);
  assert.match(out, /<gap name="Gap" offset="90100\/25s" start="90100\/25s" duration="50\/25s">/);
  // Its own sound the same way.
  const guide = [...out.matchAll(/<asset-clip ref="s2"[^>]*start="(\d+)(?:\/25)?s" duration="(\d+)\/25s"/g)].map((m) => m.slice(1).map(Number));
  assert.deepEqual(guide, [[150, 100], [0, 100]]);
  // A J cut: the second piece's sound from 1 s earlier, over the gap; the picture as it was.
  const early = make({ runs: [{ at: 0, from: 6, to: 10 }, { at: 6, from: 1, to: 4, si: -1 }], soundRuns: [{ at: 0, from: 6, to: 10 }, { at: 5, from: 0, to: 4 }] });
  assert.deepEqual([...early.matchAll(/<asset-clip ref="s2"[^>]*start="(\d+)(?:\/25)?s" duration="(\d+)\/25s"/g)].map((m) => m.slice(1).map(Number)), [[150, 100], [0, 100]]);
  assert.deepEqual([...early.matchAll(/<asset-clip ref="s1"[^>]*offset="(\d+)\/25s" start="(\d+)(?:\/25)?s" duration="(\d+)\/25s"/g)].map((m) => m.slice(1).map(Number)), [[90000, 150, 100], [90150, 25, 75]]);
  // With a piece left out of the export too, from 1 s to 2 s: the clip in two, the rest that much earlier.
  const cut = make({ cut: { start: 0, end: 10, removed: [{ start: 1, end: 2 }] } });
  assert.deepEqual([...cut.matchAll(/<asset-clip ref="s1"[^>]*offset="(\d+)\/25s" start="(\d+)(?:\/25)?s" duration="(\d+)\/25s"/g)].map((m) => m.slice(1).map(Number)), [[90000, 150, 25], [90025, 200, 50], [90125, 0, 100]]);
});

test('V1 fades go to Resolve as opacity keyframes, black between a fade out and the next piece', () => {
  const placed = [{ side: 'in', start: 0, end: 1, until: 1 }, { side: 'out', start: 4, end: 5, until: 6 }];
  assert.deepEqual(fadeKeys(placed, 0, 10, 0.04).filter((k) => [0, 1, 4, 5, 6, 10].includes(k.t)).map((k) => [k.t, k.v]), [[0, 0], [1, 1], [4, 1], [5, 0], [6, 1], [10, 1]]);
  assert.equal(fadeKeys(placed, 0, 10, 0.04).find((k) => Math.abs(k.t - 5.96) < 1e-6).v, 0);
  // A clip that ends where the fade does ends black; one with no fade on it gets nothing.
  assert.equal(fadeKeys(placed, 0, 5, 0.04).at(-1).v, 0);
  assert.equal(fadeKeys(placed, 7, 3, 0.04), null);
  const xml = (videoTransform) => buildFcpxml({ title: 'Fades', fps: '25', tracks: [], video: { file: '/x/v.mp4', duration: 10, width: 1920, height: 1080 }, videoTransform });
  assert.match(xml({ placed }), /<adjust-blend amount="0">[\s\S]*<keyframe time="[^"]*" value="1"/);
  assert.doesNotMatch(xml({}), /adjust-blend/);
});

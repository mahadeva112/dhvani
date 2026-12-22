import test from 'node:test';
import assert from 'node:assert/strict';
import { addTimeline, freeName, removeTimeline, renameTimeline, switchTimeline, timelinesOf } from './timelines.ts';
import { alignSounds, OUTLINE_RATE } from './soundSync.ts';
import { clipSpan, readTimeline, readXml, sameFileName, wantedFiles } from './timelineImport.ts';
import { pictureEdl } from './editWorkspace.ts';
import { recordProjectStep, startProjectHistory, stateAt } from './projectHistory.ts';
import type { BatchJob } from '../types';

const file = new File(['x'], 'cut.mp4');
const line = { parts: [{ id: 'l#0', start: 1 }], locked: false };
const music = { audio: { file: 'm', track: 't1' }, parts: [], locked: true };
const background = { audio: { file: 'b', track: 'background' }, parts: [], locked: true };
const job = {
  id: 'p',
  segments: [],
  leadIn: 1,
  videoInserts: [{ id: 'c', file, duration: 9, start: 2 }],
  videoTexts: [{ id: 't', text: 'Hi' }],
  videoMix: { gain: 2 },
  syncEdits: { l1: line, 'audio:x': music, 'audio:background': background },
  syncAudioTracks: [{ id: 'background', name: 'Background' }, { id: 't1', name: 'Music' }],
} as unknown as BatchJob;
const apply = (j: BatchJob, patch: Partial<BatchJob>) => ({ ...j, ...patch }) as BatchJob;

test('a new timeline is empty but for the dub; going back brings everything back', () => {
  const second = apply(job, addTimeline(job, 'Hindi dub', { id: 'b', name: 'Reel' }));
  assert.deepEqual([second.videoInserts, second.videoTexts, second.leadIn, second.videoMix], [null, null, 1, { gain: 2 }]);
  assert.deepEqual(Object.keys(second.syncEdits!), ['l1', 'audio:background']);
  assert.deepEqual(second.syncAudioTracks!.map((t) => t.id), ['background']);
  // The dub is one: a line moved here is moved there too.
  const moved = apply(second, { syncEdits: { ...second.syncEdits, l1: { ...line, locked: true } } as any, videoTexts: [{ id: 'r' }] as any });
  const back = apply(moved, switchTimeline(moved, 'Hindi dub', 'main'));
  assert.equal(back.videoInserts![0].file, file);
  assert.deepEqual(back.videoTexts, job.videoTexts);
  assert.equal((back.syncEdits as any).l1.locked, true);
  assert.deepEqual(Object.keys(back.syncEdits!).sort(), ['audio:background', 'audio:x', 'l1']);
  assert.deepEqual(back.syncAudioTracks, job.syncAudioTracks);
  const there = apply(back, switchTimeline(back, 'Hindi dub', 'b'));
  assert.deepEqual(there.videoTexts, [{ id: 'r' }]);
  assert.deepEqual(switchTimeline(there, 'Hindi dub', 'b'), {});
});

test('duplicate, rename, delete; the last one stays', () => {
  const copy = apply(job, addTimeline(job, 'Hindi dub', { id: 'b', name: freeName([{ name: 'Hindi dub' }], 'Hindi dub'), copy: true }));
  assert.deepEqual(timelinesOf(copy, '').list.map((t) => t.name), ['Hindi dub', 'Hindi dub 2']);
  assert.deepEqual(copy.videoTexts, job.videoTexts);
  const named = apply(copy, renameTimeline(copy, '', 'b', '  Reel '));
  assert.equal(named.videoTimelines!.list[1].name, 'Reel');
  const gone = apply(named, removeTimeline(named, ''));
  assert.deepEqual([gone.videoTimelines!.current, gone.videoTimelines!.list.length, gone.videoTimelines!.list[0].held], ['main', 1, null]);
  assert.deepEqual(removeTimeline(gone, ''), {});
});

test('undo goes back over a new timeline', () => {
  const first = apply(job, { videoTexts: [{ id: 'a', text: 'A' }] as any });
  const second = apply(first, addTimeline(first, 'Hindi dub', { id: 'b', name: 'Reel' }));
  const history = recordProjectStep(startProjectHistory(first), first, second, { label: 'New timeline' });
  const before = stateAt(history, history.at - 1).state as BatchJob;
  assert.equal(before.videoTimelines ?? null, null);
  assert.equal((before.videoTexts as any)[0].text, 'A');
  assert.equal(before.videoInserts![0].id, 'c');
});

/** Speech-like loudness: bursts at uneven times, the same for each microphone, with its own room and level. */
const talk = (seconds: number, shift: number, seed: number, level: number) => {
  const rand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const out = new Float64Array(seconds * OUTLINE_RATE).fill(30 + level);
  let t = 0;
  for (let n = 0; t < 400; n++) {
    t += 0.12 + rand(n) * 0.6;
    const from = Math.round((t - shift) * OUTLINE_RATE);
    for (let i = 0; i < 40; i++) if (from + i >= 0 && from + i < out.length) out[from + i] = Math.max(out[from + i], 45 + level + 25 * rand(n + 0.5) * 0.98 ** i);
  }
  for (let i = 0; i < out.length; i++) out[i] += (rand(i + seed) - 0.5) * 6;
  return out;
};

test('cameras line up by their sound, before or after the video, and a stranger does not', () => {
  const main = talk(180, 0, 1, 0);
  for (const offset of [12.34, -7.5, 0]) {
    const found = alignSounds(main, talk(90, -offset, 9, -12))!;
    // The camera's own time is the video's plus its offset.
    assert.ok(found.sure && Math.abs(found.offset - offset) < 0.02, `${offset} ${JSON.stringify(found)}`);
  }
  const noise = Float64Array.from({ length: 90 * OUTLINE_RATE }, (_, i) => 40 + ((Math.sin(i * 78.233) * 43758.5453) % 1) * 20);
  assert.equal(alignSounds(main, noise)?.sure ?? false, false);
  assert.equal(alignSounds(main, new Float64Array(2000).fill(20)), null);
});

test('an EDL made here comes back the same', () => {
  const inserts = [{ id: '1', file, duration: 60, start: 2, from: 4, length: 3, track: 2 }, { id: '2', file: new File([''], 'b cam.mov'), duration: 60, start: 8, from: 0, length: 2, track: 2 }] as any;
  const made = readTimeline(pictureEdl('My cut', 'talk.mp4', { start: 0, end: 20 } as any, inserts, 2, 25), 25);
  assert.equal(made.name, 'My cut V2');
  assert.deepEqual(made.clips.map((c) => [c.file, c.from, c.start, c.length, c.speed]), [['cut.mp4', 4, 2, 3, 1], ['b cam.mov', 0, 8, 2, 1]]);
});

test('an EDL from elsewhere: an hour start, a speed, sound left out', () => {
  const made = readTimeline(
    'TITLE: Reel\r\nFCM: NON-DROP FRAME\r\n001  A001     V     C        10:00:05:00 10:00:07:00 01:00:00:00 01:00:02:00\r\n* FROM CLIP NAME: A001_C002.MOV\r\n002  A001     A     C        10:00:05:00 10:00:07:00 01:00:00:00 01:00:02:00\r\n* FROM CLIP NAME: snd.wav\r\n003  B001     V2    D    012 10:00:10:00 10:00:12:00 01:00:02:00 01:00:06:00\r\nM2   B001       012.5       10:00:10:00\r\n* FROM CLIP NAME: B.MOV\r\n',
    25
  );
  assert.deepEqual(made.clips.map((c) => [c.file, c.start, c.length, c.track, c.speed]), [['A001_C002.MOV', 0, 2, 1, 1], ['B.MOV', 2, 4, 2, 0.5]]);
  assert.deepEqual(made.left, ['1 transitions']);
  // The camera's clock: ten hours in, five seconds into the file.
  assert.deepEqual(clipSpan(made.clips[0], 30), { from: 5, length: 2 });
});

const FCPXML = `<?xml version="1.0"?><!DOCTYPE fcpxml><fcpxml version="1.10"><resources><format id="r1" frameDuration="1/25s"/>
<asset id="r2" name="Main" start="3600s" duration="100s" hasVideo="1"><media-rep kind="original-media" src="file:///D:/My%20Shots/main%20cam.mp4"/></asset>
<asset id="r3" name="B" src="file:///b.mov" start="0s" duration="50s" hasVideo="1"/><asset id="r4" src="file:///m.wav" hasAudio="1" hasVideo="0"/></resources>
<library><event><project name="Edit &amp; cut"><sequence format="r1"><spine>
<asset-clip ref="r2" offset="0s" start="3610s" duration="4s"><asset-clip ref="r3" lane="1" offset="3611s" start="7s" duration="2s"/><asset-clip ref="r4" lane="-1" offset="3610s" duration="4s"/><title ref="r9" lane="2" offset="3610s" duration="1s"/></asset-clip>
<gap offset="4s" start="3600s" duration="2s"><video ref="r3" lane="1" offset="3601s" start="1s" duration="1s"/></gap>
<asset-clip ref="r3" offset="6s" start="10s" duration="100/25s"><timeMap><timept time="0s" value="0s"/><timept time="20s" value="40s"/></timeMap></asset-clip>
</spine></sequence></project></event></library></fcpxml>`;
test('FCPXML: connected clips, a gap, an asset’s own clock, a speed', () => {
  const made = readTimeline(FCPXML, 25);
  assert.equal(made.name, 'Edit & cut');
  assert.deepEqual(made.clips.map((c) => [c.file, c.from, c.start, c.length, c.track, c.speed]), [
    ['main cam.mp4', 10, 0, 4, 1, 1],
    ['b.mov', 7, 1, 2, 2, 1],
    ['b.mov', 1, 5, 1, 2, 1],
    ['b.mov', 20, 6, 4, 1, 2],
  ]);
  assert.deepEqual(made.left, ['1 sounds', '1 titles']);
  assert.deepEqual(wantedFiles(made), ['main cam.mp4', 'b.mov']);
});

test('Premiere’s XML: a file told once, a clip cut into a transition, a slow one', () => {
  const clip = (inside: string) => `<clipitem id="c">${inside}</clipitem>`;
  const made = readTimeline(
    `<?xml version="1.0"?><!DOCTYPE xmeml><xmeml version="4"><sequence><name>Seq</name><rate><timebase>25</timebase><ntsc>FALSE</ntsc></rate><media><video><track>${clip(
      '<enabled>TRUE</enabled><start>0</start><end>50</end><in>100</in><out>150</out><file id="f1"><name>a.mp4</name><pathurl>file://localhost/D%3a/x/a.mp4</pathurl><rate><timebase>25</timebase></rate></file>'
    )}<transitionitem/>${clip('<start>-1</start><end>150</end><in>200</in><out>275</out><file id="f1"/>')}</track><track>${clip(
      '<start>10</start><end>110</end><in>0</in><out>100</out><file id="f1"/><filter><effect><effectid>timeremap</effectid><parameter><parameterid>speed</parameterid><value>50</value></parameter></effect></filter>'
    )}<generatoritem/></track></video><audio><track><clipitem/></track></audio></media></sequence></xmeml>`,
    25
  );
  assert.deepEqual(made.clips.map((c) => [c.file, c.from, c.start, c.length, c.track, c.speed]), [['a.mp4', 4, 0, 2, 1, 1], ['a.mp4', 8, 3, 3, 1, 1], ['a.mp4', 0, 0.4, 4, 2, 0.5]]);
  assert.deepEqual(made.left, ['1 titles or generated clips', '1 transitions']);
});

test('files that are not timelines say so', () => {
  assert.throws(() => readTimeline('<html></html>', 25), /not a timeline/);
  assert.throws(() => readTimeline('hello', 25), /no video cuts/);
  assert.throws(() => readXml('<a><b></a>'), /broken/);
  assert.ok(sameFileName('A001.MOV', 'a001.mp4') && !sameFileName('A001.mov', 'A002.mov'));
});

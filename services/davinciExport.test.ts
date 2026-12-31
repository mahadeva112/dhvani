import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipName, davinciInserts, davinciLeftOut, davinciTracks, isTimecode, lineNote, pickDavinciInserts, resolveFileName, resolveFolderParts } from './davinciExport.ts';

const unit = (over: Record<string, unknown>) =>
  ({
    index: 0,
    key: 'c1',
    cueIds: ['c1'],
    text: 'नमस्ते',
    sourceText: 'Hello',
    srcStart: 0,
    srcEnd: 1,
    placedStart: 1,
    placedEnd: 2,
    offset: 0,
    overrun: null,
    inSync: true,
    silent: false,
    exceeded: false,
    exceededBy: 0,
    short: false,
    shortBy: 0,
    speech: 1,
    targetChars: null,
    suggestion: null,
    pauseTrimmed: 0,
    late: false,
    joinAfter: null,
    tightJoin: false,
    ...over,
  }) as any;

const wav = new Blob(['RIFF'], { type: 'audio/wav' });

test('timecodes are checked against the frame rate', () => {
  assert.equal(isTimecode('01:00:00:00', '25'), true);
  assert.equal(isTimecode('01:00:00:24', '24'), false);
  assert.equal(isTimecode('01:00:00:29', '29.97'), true);
  assert.equal(isTimecode('1 hour', '25'), false);
});

test('only lines the Dub page flags get a marker note', () => {
  assert.equal(lineNote(unit({})), null);
  assert.equal(lineNote(unit({ index: 4, exceeded: true, exceededBy: 0.42 })), 'Line 5: too long by 0.4 s');
  assert.equal(lineNote(unit({ inSync: false, offset: 0.31 })), 'Line 1: late by 0.3 s');
  assert.equal(lineNote(unit({ silent: true })), 'Line 1: came back silent');
});

test('clip names are the line number and its first words, without tags', () => {
  assert.equal(clipName(unit({ index: 11, text: '[sighs] नमस्ते   दोस्तों' })), '12 नमस्ते दोस्तों');
  assert.equal(clipName(unit({ text: '' })), 'Line 1');
});

test('one track per speaker reads each stem; lines go to their own speaker', () => {
  const report = {
    units: [
      unit({ index: 0, speaker: 'Asha', placedStart: 1, placedEnd: 2 }),
      unit({ index: 1, speaker: 'Ravi', placedStart: 3, placedEnd: 4 }),
      unit({ index: 2, speaker: 'Asha', placedStart: null, placedEnd: null, silent: true }),
    ],
  };
  const { tracks, perSpeakerPossible } = davinciTracks({
    report,
    dub: wav,
    stems: [
      { speaker: 'Asha', blob: wav },
      { speaker: 'Ravi: guest', blob: wav },
      { speaker: 'Ravi', blob: wav },
    ],
    fileStem: 'Talk',
    perSpeaker: true,
  });
  assert.equal(perSpeakerPossible, true);
  assert.deepEqual(
    tracks.map((t) => [t.name, t.fileName, t.lines.length]),
    [
      ['Asha', 'Talk - Asha.wav', 1],
      ['Ravi', 'Talk - Ravi.wav', 1],
    ]
  );
});

test('a line whose speaker has no stem puts everything on one dub track', () => {
  const report = { units: [unit({ speaker: 'Asha' }), unit({ index: 1, speaker: null, placedStart: 3, placedEnd: 4 })] };
  const { tracks, perSpeakerPossible } = davinciTracks({ report, dub: wav, stems: [{ speaker: 'Asha', blob: wav }, { speaker: 'Ravi', blob: wav }], fileStem: 'Talk', perSpeaker: true });
  assert.equal(perSpeakerPossible, false);
  assert.deepEqual(tracks.map((t) => [t.fileName, t.lines.length]), [['Talk - dub.wav', 2]]);
});

test("Resolve's clips carry each clip's look and speed, and and their fades and dissolves", () => {
  const file = new File(['x'], 'shot.mp4', { type: 'video/mp4' });
  const out = davinciInserts({
    fileStem: 'Talk',
    limit: 60,
    inserts: [
      { id: 'a', file, start: 2, duration: 30, from: 4, length: 3, speed: 2, opacity: 0.5, transform: { zoom: 0.5, rotation: 15 }, crop: { left: 0.2 } },
      { id: 'b', file, start: 5, duration: 30, from: 0, length: 2, dissolve: 1 },
      { id: 'c', file, start: 10, duration: 30, from: 6, length: 2, freeze: true, fadeOut: 0.5, track: 3 },
      { id: 'd', file, start: 20, duration: 30 },
    ],
  })!;
  assert.deepEqual(
    out.clips.map((c) => [c.speed, c.freeze, c.opacity, c.transform, c.crop.left, c.fadeIn, c.fadeOut, c.dissolve]),
    [
      [2, false, 0.5, { zoom: 0.5, x: 0, y: 0, rotation: 15 }, 0.2, 0, 0, 0],
      [1, false, 1, { zoom: 1, x: 0, y: 0, rotation: 0 }, 0, 0, 0, 1],
      [1, true, 1, { zoom: 1, x: 0, y: 0, rotation: 0 }, 0, 0, 0.5, 0],
      [1, false, 1, { zoom: 1, x: 0, y: 0, rotation: 0 }, 0, 0, 0, 0],
    ]
  );
  assert.equal(out.files.length, 1);
  // A dip to black or white goes as Resolve's Dip To Color Dissolve; a wipe as a cross dissolve, said in a note.
  const dipped = davinciInserts({
    fileStem: 'Talk',
    limit: 60,
    inserts: [
      { id: 'a', file, start: 2, duration: 30, length: 3 },
      { id: 'b', file, start: 5, duration: 30, length: 2, dissolve: 1, dip: 'black' },
      { id: 'c', file, start: 7, duration: 30, length: 2, dissolve: 1, wipe: 'iris' },
    ],
  })!;
  assert.deepEqual(dipped.clips.map((c) => [c.dissolve, c.dip]), [[0, undefined], [1, 'black'], [1, undefined]]);
  assert.match(dipped.notes.join(' '), /0:07\.0 on V2 comes in with an iris/);
});

test('tracks added in Edit timing go to Resolve: every clip and every cut piece, one track each, after the video clips sound', () => {
  const music = new Blob(['m'], { type: 'audio/wav' });
  const room = new Blob(['r'], { type: 'audio/mpeg' });
  const part = (id: string, start: number, from: number, to: number, over: Record<string, unknown> = {}) => ({ id, start, from, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, ...over });
  const out = davinciInserts({
    fileStem: 'Talk',
    limit: 60,
    inserts: [],
    audioTracks: [
      { id: 't1', name: 'Music', color: '#fff', gainDb: -3 },
      { id: 't2', name: 'Room', color: '#fff', gainDb: 0, muted: true },
    ],
    audioFiles: [
      { id: 'f1', name: 'song.wav', duration: 40, sampleRate: 48000, channels: 2, blob: music },
      { id: 'f2', name: 'room.mp3', duration: 10, sampleRate: 44100, channels: 1, blob: room },
    ],
    edits: {
      'audio:r1': { locked: false, audio: { file: 'f2', track: 't2' }, parts: [part('r#0', 1, 0, 30)] },
      // A clip cut in two, the second half moved, sped up and turned down.
      'audio:m1': { locked: false, audio: { file: 'f1', track: 't1' }, parts: [part('m#0', 0, 0, 5), part('m#1', 12, 5, 9, { rate: 1.25, gainDb: -2 })] },
      'audio:gone': { locked: false, audio: { file: 'nope', track: 't1' }, parts: [part('g#0', 0, 0, 1)] },
    },
  })!;
  assert.deepEqual(
    out.sounds.map((s) => [s.kind, s.lane, s.name, s.start, s.from, s.to, s.speed, s.gainDb, s.enabled]),
    [
      ['track', 1, 'Room', 1, 0, 10, 1, 0, false],
      ['track', 0, 'Music', 0, 0, 5, 1, -3, true],
      ['track', 0, 'Music', 12, 5, 9, 1.25, -5, true],
    ]
  );
  assert.deepEqual(out.files.map((f) => [f.fileName, f.kind]), [['Talk - track 1 - room.mp3', 'track'], ['Talk - track 2 - song.wav', 'track']]);
  assert.equal(pickDavinciInserts(out, { video: true, tracks: false }), null);
  const onlyRoom = pickDavinciInserts({ ...out, sounds: out.sounds.filter((s) => s.name === 'Room') }, { video: false, tracks: true })!;
  assert.deepEqual([onlyRoom.sounds[0].lane, onlyRoom.files.map((f) => f.fileName)], [0, ['Talk - track 1 - room.mp3']]);
});

test("the original's clips put on the dub are clips of their own, on the original's stem or in the one dub track", () => {
  const wav = new Blob(['x'], { type: 'audio/wav' });
  const report = { units: [unit({ speaker: 'Asha', placedStart: 1, placedEnd: 2 }), unit({ index: 1, key: 'c2', speaker: 'Ravi', placedStart: 4, placedEnd: 5 })] } as never;
  const edits = { 'original:1': { locked: false, parts: [{ id: 'o#0', start: 7, from: 3, to: 5, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }] } };
  const stems = [{ speaker: 'Asha', blob: wav }, { speaker: 'Ravi', blob: wav }, { speaker: 'Original audio', blob: wav }];
  const per = davinciTracks({ report, dub: wav, stems, fileStem: 'Talk', perSpeaker: true, edits });
  assert.deepEqual(per.tracks.map((t) => [t.name, t.lines.map((l) => [l.start, l.end])]), [['Asha', [[1, 2]]], ['Ravi', [[4, 5]]], ['Original audio', [[7, 9]]]]);
  const one = davinciTracks({ report, dub: wav, stems, fileStem: 'Talk', perSpeaker: false, edits });
  assert.deepEqual(one.tracks[0].lines.map((l) => l.name), ['1 नमस्ते', '2 नमस्ते', 'Original audio']);
});

test('resolveFolderParts reads a Project Manager folder path, any separator', () => {
  assert.deepEqual(resolveFolderParts(' Hindi / Reel › Dec '), ['Hindi', 'Reel', 'Dec']);
  assert.deepEqual(resolveFolderParts('a\\b'), ['a', 'b']);
  assert.deepEqual(resolveFolderParts(' / '), []);
});

test('a clip file goes to Resolve under a name it opens, or is left out', () => {
  assert.equal(resolveFileName('talk.MOV', 'video/quicktime', false), 'talk.MOV');
  assert.equal(resolveFileName('clip', 'video/mp4', false), 'clip.mp4');
  assert.equal(resolveFileName('clip.weird', 'video/webm', false), 'clip.webm');
  assert.equal(resolveFileName('voice', 'audio/x-wav', false), 'voice.wav');
  assert.equal(resolveFileName('old.ogv', 'video/ogg', false), null);
  assert.equal(resolveFileName('logo.webp', 'image/webp', true), 'logo.png');
  assert.equal(resolveFileName('photo.jpeg', 'image/jpeg', true), 'photo.jpeg');
  assert.equal(resolveFileName('a:b.png', 'image/png', true), 'a_b.png');
});

test("what Resolve won't get is said, and nothing when there is none", () => {
  assert.deepEqual(davinciLeftOut({}), []);
  const notes = davinciLeftOut({
    looks: [{ start: 0, end: 2 }],
    cutFx: [{ at: 1 }, { at: 3 }],
    mix: { original: true },
    texts: [{ behind: true, start: 0, end: 1 }, { behind: true, screen: { from: 'x' }, start: 0, end: 1 }],
    captionStyle: { font: 'Inter' },
  });
  assert.equal(notes.length, 5);
  assert.match(notes[0], /^1 look \(colour\)/);
  assert.match(notes[1], /^2 cut effects/);
  assert.match(notes[3], /^1 text behind the person/);
});

test('a clip with masks goes in made with them, the rest of it still to change; V1’s masked stretch lies over V1', () => {
  const file = new File(['x'], 'talk.mp4', { type: 'video/mp4', lastModified: 1 });
  const mask = { id: 'm', mode: 'add' as const, path: { v: [[0, 0], [1, 0], [0.5, 1]] as [number, number][], i: [[0, 0], [0, 0], [0, 0]] as [number, number][], o: [[0, 0], [0, 0], [0, 0]] as [number, number][], c: true } };
  const clip = { id: 'a', file, start: 4, duration: 20, from: 3, length: 5, speed: 2, look: { look: 'bw' as never, strength: 1 }, fadeIn: 0.5, transform: { zoom: 0.5 }, masks: [mask] };
  const plain = { id: 'b', file, start: 12, duration: 20, from: 0, length: 2 };
  const out = davinciInserts({ fileStem: 'P', inserts: [clip, plain], limit: 60, v1: { masked: [{ start: 1, end: 3 }], transform: { zoom: 1.2, x: 0, y: 0, rotation: 0 }, keys: null } })!;
  const [v1, masked, other] = out.clips;
  assert.deepEqual([v1.file, v1.track, v1.start, v1.length, v1.transform.zoom, v1.maskedV1], ['P - V1 masked 1.mp4', 2, 1, 2, 1.2, { start: 1, end: 3 }]);
  assert.deepEqual([masked.file, masked.track, masked.speed, masked.fadeIn, masked.transform.zoom, masked.masked?.id], ['P - masked 1 - talk.mov', 3, 1, 0.5, 0.5, 'a']);
  assert.deepEqual([other.file, other.track, other.masked], ['P - insert 1 - talk.mp4', 3, undefined]);
  assert.deepEqual(out.files.map((f) => f.fileName), ['P - insert 1 - talk.mp4'], 'what is made comes later');
  assert.equal(out.notes.length, 2, 'its look is in it already: no note to grade it again');
});

test('other files on V1 are laid right over V1, and every track above goes up one', () => {
  const file = new File(['x'], 'river.mp4', { type: 'video/mp4', lastModified: 1 });
  const clip = (id: string, track: number, start: number) => ({ id, file, start, duration: 20, from: 0, length: 2, track });
  const tracks = (more: object = {}) => davinciInserts({ fileStem: 'P', inserts: [clip('on', 1, 0), clip('up', 2, 0)], limit: 60, ...more })!;
  assert.deepEqual(tracks().clips.map((c) => [c.track, c.enabled]), [[2, true], [3, true]]);
  assert.ok(tracks().notes.some((n) => /other files on V1 come in on V2/i.test(n)), 'and it is said');
  // V1 off: what is on it is there, turned off.
  assert.deepEqual(tracks({ videoTracks: { v1Off: true } }).clips.map((c) => c.enabled), [false, true]);
  assert.deepEqual(davinciInserts({ fileStem: 'P', inserts: [clip('up', 2, 0)], limit: 60 })!.clips.map((c) => c.track), [2]);
});

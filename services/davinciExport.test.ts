import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipName, davinciInserts, davinciTracks, isTimecode, lineNote } from './davinciExport.ts';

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
  // A dip to black or white has no Resolve transition here: it goes as a straight cut.
  const dipped = davinciInserts({
    fileStem: 'Talk',
    limit: 60,
    inserts: [
      { id: 'a', file, start: 2, duration: 30, length: 3 },
      { id: 'b', file, start: 5, duration: 30, length: 2, dissolve: 1, dip: 'black' },
    ],
  })!;
  assert.deepEqual(dipped.clips.map((c) => c.dissolve), [0, 0]);
});

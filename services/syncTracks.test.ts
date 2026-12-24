import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_CLIP_PREFIX,
  audioTimelineEnd,
  newAudioPlacement,
  audioClipsOf,
  audioLines,
  audioParts,
  isClip,
  originalParts,
  rebaseEdits,
  renderPayload,
  trackLane,
  trackOfLane,
  withoutAudioClips,
  type AudioFileInfo,
  type AudioTrack,
  type SyncBank,
  type SyncBankLine,
  type SyncEditPart,
  type SyncEdits,
} from './syncEditModel.ts';
import { liveClips } from './liveDubEngine.ts';
import { describeProjectChange, HISTORY_FIELDS, recordProjectStep, stateAt, type HistoryState } from './projectHistory.ts';
import { exportProject, importProject } from './projectArchive.ts';
import { updateVideoInserts } from './videoInsertAudio.ts';
import type { BatchJob } from '../types';

const RATE = 1000;

const line = (key: string, start: number): SyncBankLine => ({
  key,
  speaker: 'A',
  bankStart: 0,
  length: 2 * RATE,
  startSample: start * RATE,
  lead: 0.1,
  speech: 1.8,
  gain: 1,
  hash: `h${key}`,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: true,
});
const bank = (lines: SyncBankLine[]): SyncBank => ({ bankId: 'b', sampleRate: RATE, float: false, lines, speakerGains: {} });
const part = (id: string, start: number, from: number, to: number, extra: Partial<SyncEditPart> = {}): SyncEditPart => ({
  id,
  start,
  from,
  to,
  rate: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
  ...extra,
});

const music: AudioFileInfo = { id: 'f1', name: 'music.wav', duration: 10, sampleRate: 44100, channels: 2 };
const files = { f1: music };
const tracks: AudioTrack[] = [{ id: 't1', name: 'Music', color: '#34d399', gainDb: -6 }];
const clipKey = `${AUDIO_CLIP_PREFIX}1`;
const edits: SyncEdits = {
  [clipKey]: { audio: { file: 'f1', track: 't1' }, parts: [part('p1', 3, 0, 4), part('p2', 8, 4, 12), part('p3', 1, 0, 1, { muted: true })], locked: true },
  l1: { parts: [part('l1#0', 0.5, 0, 2)], locked: true },
};

test('a clip on a track is a clip, never a line of the dub', () => {
  assert.equal(isClip(clipKey), true);
  assert.equal(isClip('original:1'), true);
  assert.equal(isClip('l1'), false);
  assert.equal(trackOfLane(trackLane('t1')), 't1');
  assert.equal(trackOfLane('t1'), null, 'a speaker called like a track id is not a track');
});

test('the parts of a clip that play are cut to its file, with their track', () => {
  const parts = audioParts(edits, tracks, files);
  assert.deepEqual(
    parts.map(({ part: p, file, track }) => [p.id, p.from, p.to, file, track]),
    [
      ['p1', 0, 4, 'f1', 't1'],
      ['p2', 4, 10, 'f1', 't1'],
    ],
    'the muted part plays nothing, and a part past the end of the file stops at it'
  );
  assert.deepEqual(audioParts(edits, [], files), [], 'a clip on a track that is gone plays nothing');
  assert.deepEqual(audioParts(edits, tracks, {}), [], 'nor does a clip of a file that is gone');
});

test('the synced dub is rendered without the clips on tracks', () => {
  const b = bank([line('l1', 0.5)]);
  assert.deepEqual(Object.keys(withoutAudioClips(edits)), ['l1']);
  assert.deepEqual(Object.keys(audioClipsOf(edits)), [clipKey]);
  // The render payload and the clips of the original never pick up a clip on a track.
  assert.equal(renderPayload(b, edits).parts.length, 1);
  assert.deepEqual(originalParts(edits, 60), []);
});

test('a clip on a track is drawn as its file, on its track', () => {
  const [clip] = audioLines(edits, files, RATE);
  assert.equal(clip.key, clipKey);
  assert.equal(clip.speaker, trackLane('t1'));
  assert.equal(clip.length, 10 * RATE);
  assert.equal(clip.original, true);
});

test('Sync again leaves the clips on tracks where they are', () => {
  const before = bank([line('l1', 0.5)]);
  const after = { ...bank([line('l1', 0.5)]), bankId: 'b2' };
  const { edits: kept } = rebaseEdits(edits, before, after);
  assert.deepEqual(kept[clipKey], edits[clipKey]);
});

test('the live dub plays a clip on a track from its file, at the track level', () => {
  const b = bank([line('l1', 0.5)]);
  const trackParts = audioParts(edits, tracks, files).map(({ part: p, file }) => ({ part: p, file, gain: 10 ** (-6 / 20) }));
  const clips = liveClips(b, edits, false, [], new Set(), trackParts);
  const fromFile = clips.filter((clip) => clip.file === 'f1');
  assert.equal(fromFile.length, 2);
  assert.equal(fromFile[0].bankFrom, 0);
  assert.equal(fromFile[0].bankTo, 4);
  assert.ok(Math.abs(fromFile[0].gain - 10 ** (-6 / 20)) < 1e-9);
  assert.equal(clips.filter((clip) => !clip.file).length, 1, 'the dub line plays too');
});

test('tracks are in the project history, and a change to them says so', () => {
  assert.ok((HISTORY_FIELDS as readonly string[]).includes('syncAudioTracks'));
  const before = { syncAudioTracks: null } as never;
  const after = { syncAudioTracks: tracks } as never;
  assert.equal(describeProjectChange(before, after)?.label, 'Tracks');
});

test('video insert audio is placed at the video time, follows moves, and honors track mute', () => {
  const clip = { id: 'insert', file: new File([], 'shot.mp4'), start: 8, duration: 4 };
  const recording = { ...music, id: clip.id, blob: new Blob([]) };
  const starting = { videoInserts: null, syncEdits: edits, syncAudioTracks: tracks };
  const added = { ...starting, ...updateVideoInserts(starting, [clip], 10, [recording]) };
  const linked = added.syncAudioTracks!.find((track) => track.videoInsertId === clip.id)!;
  const fileParts = (job: Partial<BatchJob>) => audioParts(job.syncEdits, job.syncAudioTracks, { [clip.id]: recording });
  assert.deepEqual(fileParts(added).map(({ part }) => [part.start, part.to]), [[8, 2]]);
  const history = recordProjectStep(null, starting as HistoryState, added as HistoryState, { label: 'Add video' });
  assert.equal(stateAt(history, 0).state.videoInserts, null);
  assert.equal(stateAt(history, 1).state.videoInserts?.[0].file, clip.file);

  const muted = { ...added, syncAudioTracks: [...tracks, { ...linked, muted: true }] };
  assert.deepEqual(fileParts(muted), []);
  const moved = { ...muted, ...updateVideoInserts(muted, [{ ...clip, start: 4 }], 10, []) };
  const unmuted = { ...moved, syncAudioTracks: [...tracks, linked] };
  assert.deepEqual(fileParts(unmuted).map(({ part }) => [part.start, part.to]), [[4, 4]]);
  const removed = updateVideoInserts(unmuted, [], 10, []);
  assert.deepEqual(removed.syncAudioTracks, tracks);
  assert.deepEqual(removed.syncEdits, edits);
});

test('a trimmed or cut video clip keeps its sound in step; unlinked, the sound stays put', () => {
  const clip = { id: 'cut', file: new File([], 'shot.mp4'), start: 2, duration: 6 };
  const recording = { ...music, id: clip.id, duration: 6, blob: new Blob([]) };
  const starting = { videoInserts: null, syncEdits: null, syncAudioTracks: null };
  const added = { ...starting, ...updateVideoInserts(starting, [clip], 20, [recording]) };
  const span = (job: Partial<BatchJob>, id = clip.id) => {
    const part = job.syncEdits![`audio:video:${id}`].parts[0];
    return [part.start, part.from, part.to];
  };
  assert.deepEqual(span(added), [2, 0, 6]);
  const trimmed = { ...added, ...updateVideoInserts(added, [{ ...clip, start: 3, from: 1, length: 4 }], 20, []) };
  assert.deepEqual(span(trimmed), [3, 1, 5]);
  const cut = { ...trimmed, ...updateVideoInserts(trimmed, [{ ...clip, start: 3, from: 1, length: 2 }, { ...clip, id: 'half', start: 5, from: 3, length: 2 }], 20, [], { splitFrom: { half: clip.id } }) };
  assert.deepEqual(span(cut), [3, 1, 3]);
  assert.deepEqual(span(cut, 'half'), [5, 3, 5]);
  const unlinked = updateVideoInserts(cut, [{ ...clip, start: 10, from: 1, length: 2 }, { ...clip, id: 'half', start: 5, from: 3, length: 2 }], 20, [], { linked: false });
  assert.equal(unlinked.syncEdits, undefined, 'the sound is not touched');
});

test('a detached video clip leaves its sound where it is: moved, cut, copied or removed', () => {
  const clip = { id: 'det', file: new File([], 'shot.mp4'), start: 2, duration: 6 };
  const recording = { ...music, id: clip.id, duration: 6, blob: new Blob([]) };
  const starting = { videoInserts: null, syncEdits: null, syncAudioTracks: null };
  const added = { ...starting, ...updateVideoInserts(starting, [clip], 20, [recording]) };
  const detached = { ...clip, detached: true };
  const marked = { ...added, ...updateVideoInserts(added, [detached], 20, []) };
  const moved = updateVideoInserts(marked, [{ ...detached, start: 9 }], 20, []);
  assert.equal(moved.syncEdits, undefined, 'moving it leaves the sound alone');
  const halves = updateVideoInserts(marked, [{ ...detached, length: 3 }, { ...detached, id: 'det2', start: 5, from: 3, length: 3 }], 20, [], { splitFrom: { det2: clip.id } });
  assert.equal(halves.syncEdits, undefined, 'its halves get no sound of their own');
  const removed = updateVideoInserts({ ...marked, videoInserts: [detached] }, [], 20, []);
  assert.equal(removed.syncEdits, undefined, 'removing it keeps the sound');
  assert.equal(removed.syncAudioTracks, undefined);
  // Linked again, it follows as before.
  const relinked = { ...marked, ...updateVideoInserts({ ...marked, videoInserts: [detached] }, [clip], 20, []) };
  const back = updateVideoInserts(relinked, [{ ...clip, start: 4 }], 20, []);
  assert.equal(back.syncEdits![`audio:video:${clip.id}`].parts[0].start, 4);
});

test('a full project keeps its tracks and their files; a light one leaves both out', async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' });
  const job = {
    id: 'j',
    name: 'Talk',
    file: new File([new Uint8Array([4])], 'talk.mp4', { type: 'video/mp4' }),
    segments: [],
    history: { past: [], future: [] },
    syncedBlob: new Blob([new Uint8Array([9])], { type: 'audio/wav' }),
    syncEdits: edits,
    syncAudioTracks: tracks,
    syncAudioFiles: [{ ...music, blob }],
  } as unknown as BatchJob;
  const full = (await importProject(await exportProject(job), 'n1')).job;
  assert.deepEqual(full.syncAudioTracks, tracks);
  assert.equal(full.syncAudioFiles?.[0].name, 'music.wav');
  assert.deepEqual([...new Uint8Array(await full.syncAudioFiles![0].blob.arrayBuffer())], [1, 2, 3]);
  assert.ok(full.syncEdits?.[clipKey]);

  const light = (await importProject(await exportProject(job, [], { light: true }), 'n2')).job;
  assert.equal(light.syncAudioTracks, null);
  assert.equal(light.syncAudioFiles, null);
  assert.deepEqual(Object.keys(light.syncEdits ?? {}), ['l1']);
});

test('audio range placement extends the timeline even when muted, without changing the audible mix', () => {
  const file = { id: 'f', name: 'room.wav', duration: 10, channels: 2, sampleRate: 48000 };
  const { key, track, edit } = newAudioPlacement(file, 22, 'test', 7, 8);
  const edits = { [key]: edit };
  const files = { f: file };
  assert.equal(audioTimelineEnd(edits, [track], files), 25);
  track.muted = true;
  assert.equal(audioParts(edits, [track], files).length, 0);
  assert.equal(audioTimelineEnd(edits, [track], files), 25);
  track.muted = false;
  edit.parts[0].muted = true;
  assert.equal(audioTimelineEnd(edits, [track], files), 25);
  assert.equal(audioTimelineEnd(edits, [], files), 0);
  assert.throws(() => newAudioPlacement(file, 22, 'bad', 11));
});

test('a clip cut and pasted has its sound again, on its track made anew', () => {
  const file = { name: 'b.mp4', size: 1 } as File;
  const clip = { id: 'v', file, start: 2, duration: 8, from: 1, length: 4 };
  const recording = { id: 'v', name: 'b.mp4', blob: null as unknown as Blob, duration: 8, sampleRate: RATE, channels: 1 };
  const starting = { videoInserts: null, syncEdits: null, syncAudioTracks: null, syncAudioFiles: null };
  const added = { ...starting, ...updateVideoInserts(starting, [clip], 20, [recording]) };
  const key = `${AUDIO_CLIP_PREFIX}video:v`;
  const louder = { ...added, syncEdits: { ...added.syncEdits!, [key]: { ...added.syncEdits![key], parts: [{ ...added.syncEdits![key].parts[0], gainDb: 3 }] } } };
  const sounds = { w: { edit: louder.syncEdits[key], track: louder.syncAudioTracks![0] } };
  const cut = { ...louder, ...updateVideoInserts(louder, [], 20, []) };
  assert.equal(cut.syncEdits, null);
  assert.equal(cut.syncAudioTracks, null);
  const pasted = updateVideoInserts(cut, [{ ...clip, id: 'w', start: 9 }], 20, [], { sounds });
  const [part] = pasted.syncEdits![`${AUDIO_CLIP_PREFIX}video:w`].parts;
  assert.deepEqual([part.start, part.from, part.to, part.gainDb], [9, 1, 5, 3]);
  assert.deepEqual(pasted.syncAudioTracks!.map((t) => [t.id, t.videoInsertId]), [['video:w', 'w']]);
  // It is the new clip's own from now on: it goes when that goes.
  assert.equal(updateVideoInserts({ ...cut, ...pasted }, [], 20, []).syncEdits, null);
});

test('sound on a locked track stays when its clip moves, is cut in two or goes', () => {
  const file = { name: 'b.mp4', size: 1 } as File;
  const clip = { id: 'v', file, start: 2, duration: 8, from: 0, length: 4 };
  const recording = { id: 'v', name: 'b.mp4', blob: null as unknown as Blob, duration: 8, sampleRate: RATE, channels: 1 };
  const starting = { videoInserts: null, syncEdits: null, syncAudioTracks: null, syncAudioFiles: null };
  const job = { ...starting, ...updateVideoInserts(starting, [clip], 20, [recording]), syncLockedLanes: [trackLane('video:v')] };
  assert.equal(updateVideoInserts(job, [{ ...clip, start: 7 }], 20, []).syncEdits, undefined);
  assert.equal(updateVideoInserts(job, [{ ...clip, length: 2 }, { ...clip, id: 'h', start: 4, from: 2, length: 2 }], 20, [], { splitFrom: { h: 'v' } }).syncEdits, undefined);
  assert.equal(updateVideoInserts(job, [], 20, []).syncEdits, undefined);
  assert.ok(updateVideoInserts({ ...job, syncLockedLanes: null }, [{ ...clip, start: 7 }], 20, []).syncEdits);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { APART_MIN_BYTES, fileIdOf, FILES_APART, isFileById, putFilesBack, takeFilesApart } from './filesApart.ts';

const big = (fill = 1) => new Blob([new Uint8Array(APART_MIN_BYTES).fill(fill)]);

test('files leave the record and come back where they were, one file staying one', () => {
  const dub = big();
  const video = new File([new Uint8Array(APART_MIN_BYTES)], 'v.mp4', { type: 'video/mp4' });
  const job = { id: 'a', file: video, syncedBlob: dub, stems: [{ speaker: 'A', blob: dub }], none: null, steps: { pool: [{ file: video }] } };
  const { record, files } = takeFilesApart(job);
  assert.equal(files.size, 2);
  assert.equal(JSON.stringify(record).includes('v.mp4'), false);
  assert.equal(job.file, video, 'the project in memory is left as it is');
  const back = putFilesBack(structuredClone(record), files) as unknown as typeof job;
  assert.equal(back.file, video);
  assert.equal(back.stems[0].blob, back.syncedBlob);
  assert.equal(back.steps.pool[0].file, video);
  assert.equal(FILES_APART in back, false);
});

test('a file keeps its id over saves and over a reading back', () => {
  const dub = big();
  const first = takeFilesApart({ dub });
  const second = takeFilesApart({ dub, text: 'changed' });
  assert.deepEqual([...first.files.keys()], [...second.files.keys()]);
  // Read from disk it is another object, with the id of its row.
  const read = big();
  const id = [...first.files.keys()][0];
  const back = putFilesBack(structuredClone(first.record), new Map([[id, read]]));
  assert.deepEqual([...takeFilesApart(back).files], [[id, read]]);
});

test('what holds no file is the very same object, shared ones shared', () => {
  const line = { text: 'x' };
  const piece = Int32Array.from([1, 2]);
  const steps = [{ piece, line }, { piece, line }];
  const clip = { file: big(), line };
  const { record } = takeFilesApart({ steps, clips: [clip, clip] }) as { record: any };
  assert.equal(record.steps, steps);
  assert.equal(record.clips[0], record.clips[1]);
  assert.equal(record.clips[0].line, line);
  assert.notEqual(record.clips[0], clip);
});

test('a small file stays in the record', () => {
  const srt = new Blob(['1\n']);
  const { record, files } = takeFilesApart({ srt });
  assert.equal(record.srt, srt);
  assert.equal(files.size, 0);
});

test('a file put into a part seen without one is still saved', () => {
  const clip: { file?: Blob } = {};
  takeFilesApart({ clip });
  clip.file = big();
  const { record, files } = takeFilesApart({ clip });
  assert.ok((record.clip as typeof clip).file === clip.file || files.size === 1);
});

test('a record from before, files inside it, is left alone', () => {
  const old = { id: 'a', file: big() };
  const file = old.file;
  assert.equal(putFilesBack(old, new Map()), old);
  assert.equal(old.file, file);
});

test('a missing file is an error, never a project without it', () => {
  const { record } = takeFilesApart({ file: big() });
  assert.throws(() => putFilesBack(structuredClone(record), new Map()), /missing/);
});

test('the kept copy of a file put in its place is the same row on disk: a save does not write it again', () => {
  const picked = new File([new Uint8Array(APART_MIN_BYTES)], 'talk.mp4');
  assert.equal(fileIdOf(picked), undefined);
  const [id] = takeFilesApart({ file: picked }).files.keys();
  assert.equal(fileIdOf(picked), id);
  const copy = new File([new Uint8Array(APART_MIN_BYTES)], 'talk.mp4');
  isFileById(copy, id);
  assert.deepEqual([...takeFilesApart({ file: copy }).files.keys()], [id]);
});

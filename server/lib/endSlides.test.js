import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { keepSlide, openEndSlides, readEndSlides, slidePath, writeEndSlides } from './endSlides.js';
import { keptFiles } from './keptFiles.js';
import { lengthForAll, planEndSlide, shapeOf, slideFor } from './endSlidePlan.js';

const at = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-slides-')), 'end-slides.json');
const pic = (file, w = 1080, h = 1920) => ({ file, name: 'a.png', kind: 'image', w, h, data: '' });

test('slides are kept with their files, once each, and a file goes with the last slide that has it', () => {
  const file = at();
  openEndSlides(file);
  assert.deepEqual(readEndSlides(), { rev: 0, on: true, sets: [], picked: {}, lengths: {} });
  const id = keepSlide('4.PNG', Buffer.from('tall'));
  assert.match(id, /^[0-9a-f]{40}\.png$/);
  assert.equal(keepSlide('x.exe', Buffer.from('x')), null);
  const set = (n) => ({ id: n, name: `Offer ${n}`, language: 'Hindi', files: { '9:16': pic(id), '2:1': pic(id) } });
  const kept = writeEndSlides({ on: false, sets: [set('a'), set('b'), { id: 'c', name: 'no files', language: 'Hindi', files: {} }], picked: { Hindi: 'b', Tamil: 'a' } }, 0);
  assert.deepEqual([kept.rev, kept.on, kept.sets.map((s) => s.id), Object.keys(kept.sets[0].files), kept.picked], [1, false, ['a', 'b'], ['9:16'], { Hindi: 'b' }]);
  assert.equal(writeEndSlides({ sets: [] }, 0), null);
  writeEndSlides({ sets: [set('b')] }, 1);
  assert.ok(slidePath(id));
  writeEndSlides({ sets: [] }, 2);
  assert.equal(slidePath(id), null);
  openEndSlides(null);
});

test('a length for every reel and one for every wide video are kept, each on its own', () => {
  openEndSlides(at());
  const kept = (lengths, rev) => writeEndSlides({ sets: [], lengths }, rev).lengths;
  assert.deepEqual(kept({ tall: 6.304, wide: 8 }, 0), { tall: 6.3, wide: 8 });
  const now = readEndSlides();
  assert.deepEqual([9 / 16, 3 / 4, 4 / 5, 1, 16 / 9].map((a) => lengthForAll(now, a)), [6.3, 6.3, 6.3, 6.3, 8]);
  // Nothing, and what is no length, is as the original's.
  assert.deepEqual([kept({ tall: null, wide: 0.2 }, 1), kept({ tall: '7', wide: 61, odd: 5 }, 2), kept(undefined, 3)], [{}, {}, {}]);
  assert.deepEqual([lengthForAll(readEndSlides(), 1), lengthForAll({ sets: [] }, 1)], [null, null]);
  openEndSlides(null);
});

test('a file that cannot be read is put aside, never written over', () => {
  const file = at();
  fs.writeFileSync(file, '{"sets": [');
  openEndSlides(file);
  assert.equal(readEndSlides().sets.length, 0);
  assert.equal(fs.readdirSync(path.dirname(file)).filter((n) => n.includes('.broken-')).length, 1);
  openEndSlides(null);
});

test('the slide for a video is the picked one in its language, in the nearest shape', () => {
  const slides = { picked: { Hindi: 'b' }, sets: [{ id: 'a', language: 'Hindi', files: { '9:16': pic('x') } }, { id: 'b', language: 'Hindi', files: { '9:16': pic('t'), '16:9': pic('w', 1920, 1080) } }] };
  assert.deepEqual([slideFor(slides, 'Hindi', 9 / 16).shape, slideFor(slides, 'Hindi', 9 / 16).fills], ['9:16', true]);
  assert.equal(slideFor(slides, 'Hindi', 1920 / 1080).file.file, 'w');
  assert.deepEqual([slideFor({ ...slides, picked: {} }, 'Hindi', 16 / 9).shape, slideFor({ ...slides, picked: {} }, 'Hindi', 16 / 9).fills], ['9:16', false]);
  assert.equal(slideFor(slides, 'Tamil', 1), null);
  assert.deepEqual([shapeOf(0.8), shapeOf(1.02), shapeOf(2.2), shapeOf(0.4)], ['3:4', '1:1', '16:9', '9:16']);
});

const still = { kind: 'image' };
const reel = { start: 44.13, end: 50.67, fade: 0.28, black: true };
const long = { start: 338.06, end: 343.34, fade: 0.6, black: true };

test('it is as long as the original’s, from the same moment', () => {
  const p = planEndSlide({ ending: reel, spoken: 43.5, aspect: 9 / 16, file: still });
  assert.deepEqual([p.start, p.length, p.end, p.late], [44.13, 6.54, 50.67, 0]);
  assert.deepEqual(p.under, { start: 44.13, length: 0.28, black: true });
  assert.equal(planEndSlide({ ending: { ...reel, fade: 0 }, spoken: 43.5, aspect: 9 / 16, file: still }).under, null);
});

test('it waits for a late last word and still ends with the original; a wide video keeps 5 s, a tall one 3', () => {
  const p = planEndSlide({ ending: reel, spoken: 45.33, aspect: 9 / 16, file: still });
  assert.deepEqual([p.start, p.end, p.under.black], [45.43, 50.67, false]);
  assert.equal(p.under.start, 44.13);
  const w = planEndSlide({ ending: long, spoken: 339.26, aspect: 16 / 9, file: still });
  assert.deepEqual([w.start, w.length, w.end], [339.36, 5, 344.36]);
  assert.equal(planEndSlide({ ending: reel, spoken: 49, aspect: 9 / 16, file: still }).length, 3);
  // A short one of the original's is not made longer than it was.
  assert.equal(planEndSlide({ ending: { start: 50, end: 52, fade: 0, black: false }, spoken: 49, aspect: 9 / 16, file: still }).length, 2);
  // A breath into it does not move it.
  assert.equal(planEndSlide({ ending: reel, spoken: 44.17, aspect: 9 / 16, file: still }).start, 44.13);
});

test('a video slide is sped or slowed a little, held when it is much too short, cut when too long', () => {
  const clip = { kind: 'video', duration: 5 };
  const p = planEndSlide({ ending: long, spoken: 337, aspect: 16 / 9, file: clip });
  assert.ok(Math.abs(p.pace - 5 / 5.28) < 1e-6 && p.held === 0);
  const held = planEndSlide({ ending: { start: 100, end: 106.8, fade: 0, black: false }, spoken: 99, aspect: 16 / 9, file: clip });
  assert.deepEqual([held.pace, held.held], [1, 1.8]);
  assert.deepEqual([planEndSlide({ ending: reel, spoken: 0, aspect: 1, own: 3, file: clip }).pace, planEndSlide({ ending: reel, spoken: 0, aspect: 1, own: 3, file: clip }).held], [1, 0]);
});

test('with none in the original it comes after the end', () => {
  const p = planEndSlide({ ending: null, length: 973.7, spoken: 973.2, aspect: 16 / 9, file: still });
  assert.deepEqual([p.start, p.length, p.under], [973.7, 5, null]);
});

test('the slide stays until the last word over it, whatever its length', () => {
  const said = planEndSlide({ ending: reel, spoken: 43.5, said: 49, own: 3, aspect: 9 / 16, file: still });
  assert.deepEqual([said.start, said.end], [44.13, 49.1]);
  assert.equal(planEndSlide({ ending: reel, spoken: 43.5, said: 51.2, aspect: 9 / 16, file: still }).end, 51.3);
  assert.equal(planEndSlide({ ending: reel, spoken: 43.5, said: 49, aspect: 9 / 16, file: still }).end, 50.67);
});

test('a file that is open when its slide goes is let be, and goes the next time', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-kept-'));
  const files = keptFiles(() => dir);
  const [a, b] = [files.keep('a.png', Buffer.from('a')), files.keep('b.png', Buffer.from('b'))];
  const real = fs.rmSync;
  fs.rmSync = () => {
    throw Object.assign(new Error('busy'), { code: 'EPERM' });
  };
  try {
    files.drop(new Set([a]), new Set([b]));
  } finally {
    fs.rmSync = real;
  }
  assert.ok(files.path(a));
  files.drop(new Set([b]), new Set([b]));
  assert.deepEqual([files.path(a), Boolean(files.path(b))], [null, true]);
});

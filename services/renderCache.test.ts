import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RenderFiles, cacheJobs, nextJob, v1Steps, type CacheJob } from './renderCache.ts';
import type { VideoLook } from './videoLooks.ts';
import type { V1Parts } from './rendered.ts';
import type { VideoInsert } from './videoEdit.ts';

const person = (id: string, start: number, end: number) => ({ id, start, end, look: 'warm', strength: 1, only: 'person' }) as unknown as VideoLook;
const plain = (id: string, start: number, end: number) => ({ id, start, end, look: 'warm', strength: 1 }) as unknown as VideoLook;

test('only what is heavy is made: V1 where a look is on the person, in short steps inside its pieces', () => {
  assert.deepEqual(v1Steps([{ start: 0, end: 60 }], { looks: [plain('a', 0, 60)], fx: [] }), []);
  const steps = v1Steps([{ start: 0, end: 10 }, { start: 10, end: 14, removed: true }, { start: 14, end: 40 }], { looks: [person('p', 4, 20), person('q', 18, 26)], fx: [] });
  assert.deepEqual(steps, [
    { start: 4, end: 10 },
    { start: 14, end: 20 },
    { start: 20, end: 26 },
  ]);
});

test('another look there is another file; one far from it is not', () => {
  const parts = (looks: VideoLook[]): V1Parts => ({ looks, fx: [], cutFx: [], source: (t) => t });
  const ids = (looks: VideoLook[]) => cacheJobs([], 60, [{ start: 0, end: 60 }], parts(looks), 'v', []).map((j) => j.id);
  const [first] = ids([person('p', 0, 6)]);
  assert.equal(ids([person('p', 0, 6), plain('x', 30, 40)])[0], first);
  assert.notEqual(ids([{ ...person('p', 0, 6), strength: 0.5 }])[0], first);
  assert.deepEqual(cacheJobs([], 60, [{ start: 0, end: 60 }], parts([person('p', 0, 6)]), 'v', [{ start: 0, end: 10 }]), [], 'rendered by hand already');
});

test('a clip that steadies or cuts the person out is made, a light or a long one is not', () => {
  const file = new File(['x'], 'a.mp4');
  const clip = (more: Partial<VideoInsert>) => ({ id: 'c', file, duration: 100, start: 2, length: 5, track: 2, ...more }) as VideoInsert;
  const jobs = (c: VideoInsert) => cacheJobs([c], 200, [], { looks: [], cutFx: [], source: (t) => t }, 'v', []);
  assert.equal(jobs(clip({})).length, 0);
  assert.equal(jobs(clip({ stabilise: true })).length, 1);
  assert.equal(jobs(clip({ stabilise: true, off: true })).length, 0);
  assert.equal(jobs(clip({ stabilise: true, length: 90 })).length, 0);
});

test('the one under the playhead first, then what comes, then what is just behind', () => {
  const job = (id: string, start: number, end: number): CacheJob => ({ id, start, end });
  const jobs = [job('a', 0, 6), job('b', 6, 12), job('c', 12, 18), job('z', 900, 906)];
  const next = (t: number, ...made: string[]) => nextJob(jobs, t, (id) => made.includes(id))?.id ?? null;
  assert.equal(next(7), 'b');
  assert.equal(next(7, 'b'), 'c');
  assert.equal(next(7, 'b', 'c'), 'a');
  assert.equal(next(7, 'a', 'b', 'c'), null, 'the far one waits');
  assert.equal(next(880), 'z');
});

test('the files used longest ago go when they are too large together', () => {
  const files = new RenderFiles<{ file: Blob }>(10);
  const of = (n: number) => ({ file: new Blob([new Uint8Array(n)]) });
  files.set('a', of(4));
  files.set('b', of(4));
  files.get('a');
  files.set('c', of(4));
  assert.deepEqual([files.has('a'), files.has('b'), files.has('c')], [true, false, true]);
  files.set('big', of(50));
  assert.equal(files.has('big'), true, 'the new one always stays');
  assert.equal(files.size, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { canRead, FAILS_OVER, MOST_REVIVALS, notTooOften, OPEN_AGAIN_AFTER, openAgainAfter, revive } from './mediaRevive.ts';

const media = (readyState: number, error: unknown = { code: 2 }) => ({ readyState, error, loads: 0, load() { this.loads++; } });

test('a file that failed after it had opened is loaded again', () => {
  const el = media(1);
  assert.equal(revive(el, 0), true);
  assert.equal(el.loads, 1);
});

test('a file that never opened is left alone', () => {
  const el = media(0);
  assert.equal(revive(el, 0), false);
  assert.equal(el.loads, 0);
});

test('without an error nothing is loaded again', () => {
  const el = media(4, null);
  assert.equal(revive(el, 0), false);
  assert.equal(el.loads, 0);
});

test('a file that keeps failing is given up, and may be tried again later', () => {
  const el = media(1);
  for (let i = 0; i < MOST_REVIVALS; i++) assert.equal(revive(el, i), true);
  assert.equal(revive(el, 100), false);
  assert.equal(el.loads, MOST_REVIVALS);
  assert.equal(revive(el, FAILS_OVER + 100), true);
});

test('one that failed before it opened is tried again a few times, and only once more when its file can be read', () => {
  assert.deepEqual([0, 1, 2, 3].map((tries) => openAgainAfter(tries, false)), [...OPEN_AGAIN_AFTER, null]);
  assert.deepEqual([0, 1].map((tries) => openAgainAfter(tries, true)), [OPEN_AGAIN_AFTER[0], null]);
});

test('a file that is there can be read; one that is gone, empty or refused cannot', async () => {
  const url = URL.createObjectURL(new Blob(['a video, or not: its bytes are there']));
  assert.equal(await canRead(url), true);
  URL.revokeObjectURL(url);
  assert.equal(await canRead(url), false);
  const was = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('no', { status: 503 })) as typeof fetch;
    assert.equal(await canRead('http://x/'), false);
    // A drive that never answers is not waited for.
    globalThis.fetch = ((_url: string, { signal }: RequestInit) => new Promise((_ok, no) => signal!.addEventListener('abort', () => no(new Error('aborted'))))) as unknown as typeof fetch;
    assert.equal(await canRead('http://x/', 20), false);
  } finally {
    globalThis.fetch = was;
  }
});

test('a file gets a new address only so often, whoever asks', () => {
  const video = {};
  assert.deepEqual(Array.from({ length: MOST_REVIVALS + 1 }, (_, i) => notTooOften(video, i)), [...Array(MOST_REVIVALS).fill(true), false]);
  assert.equal(notTooOften({}, 0), true);
});

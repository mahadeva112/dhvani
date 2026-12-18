import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepOnServer } from './originalAudio.ts';
import type { StreamedAudio } from './waveform.ts';

/**
 * Stands in for the backend's originals: `have` is what it still keeps (id →
 * bytes), `next` the copy a PUT makes. A hold stays open until let go; a hold
 * of one it no longer keeps is a 404, as the server answers.
 */
const fakeOriginals = (have: Map<string, Uint8Array>, next: { id: string; bytes: Uint8Array }) => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const id = url.match(/originals\/([^/?]+)/)?.[1];
    calls.push(`${method} ${url.replace(/^.*\/api/, '')}`);
    if (method === 'PUT') {
      have.set(next.id, next.bytes);
      return new Response(JSON.stringify({ id: next.id, bytes: next.bytes.length }), { headers: { 'Content-Type': 'application/json' } });
    }
    if (method === 'DELETE') {
      if (id) have.delete(id);
      return new Response('{"ok":true}');
    }
    if (url.endsWith('/hold')) {
      if (!id || !have.has(id)) return new Response('{}', { status: 404 });
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('let go'))));
    }
    const body = id ? have.get(id) : undefined;
    if (!body) return new Response('{}', { status: 404 });
    const [, from, to] = String((init?.headers as Record<string, string>)?.Range).match(/bytes=(\d+)-(\d+)/) ?? [];
    return new Response(body.slice(Number(from), Number(to) + 1), { status: 206 });
  }) as typeof fetch;
  return calls;
};

const file = new File([new Uint8Array(8)], 'talk.mp4', { type: 'video/mp4' });
const wav = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
const settle = () => new Promise((done) => setTimeout(done, 20));

test('an original the server let go of is sent again from its file, and reading goes on from the new copy', async () => {
  const have = new Map<string, Uint8Array>();
  const calls = fakeOriginals(have, { id: 'b', bytes: wav });
  const kept = keepOnServer(file, 'a', wav.length);
  const audio = { kind: 'streamed' } as StreamedAudio;
  kept.attach(audio);
  await settle();
  // Its hold found it gone and sent it again before anything had to read it.
  assert.equal(audio.serverOriginal, 'b');
  assert.deepEqual(new Uint8Array(await kept.source.bytes(2, 5)), Uint8Array.from([3, 4, 5]));
  assert.deepEqual(kept.source.origin, { url: '/api/media/originals/b', size: 8 });
  await kept.close();
  assert.ok(calls.includes('DELETE /media/originals/b'), 'closing lets go of the copy it reads now');
  assert.equal(have.size, 0);
});

test('a read that finds the original gone sends it again once, however many reads were waiting', async () => {
  const have = new Map([['a', wav]]);
  const calls = fakeOriginals(have, { id: 'c', bytes: wav });
  const kept = keepOnServer(file, 'a', wav.length);
  await settle();
  have.delete('a'); // the server deleted it while the hold was still open
  const reads = await Promise.all([kept.source.bytes(0, 2), kept.source.bytes(6, 8)]);
  assert.deepEqual(reads.map((r) => [...new Uint8Array(r)]), [[1, 2], [7, 8]]);
  assert.equal(calls.filter((c) => c.startsWith('PUT')).length, 1);
  await kept.close();
});

test('a copy of another length is not read as the original', async () => {
  const have = new Map<string, Uint8Array>();
  const calls = fakeOriginals(have, { id: 'd', bytes: Uint8Array.from([9, 9, 9]) });
  const kept = keepOnServer(file, 'a', wav.length);
  await assert.rejects(kept.source.bytes(0, 2), /different length/);
  assert.ok(calls.includes('DELETE /media/originals/d'), 'the wrong copy is not left on the server');
  await kept.close();
});

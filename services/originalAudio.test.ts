import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeOriginal, keepOnServer, loadOriginal } from './originalAudio.ts';
import { analyzeAudio, TooBigToDecodeError, tooBigToDecodeWhole, WHOLE_DECODE_MAX_BYTES } from './audioService.ts';
import { DhvaniApiError } from './apiClient.ts';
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

/** A video of `bytes` bytes that fails the test if anything reads it whole. */
const bigVideo = (bytes: number) => {
  const head = new File([new Uint8Array(64)], 'big.mp4', { type: 'video/mp4' });
  return {
    name: 'big.mp4',
    type: 'video/mp4',
    size: bytes,
    slice: (start?: number, end?: number) => head.slice(start, end),
    arrayBuffer: () => {
      throw new Error('read whole');
    },
  } as unknown as File;
};

/** The local server answering an upload with `status` and the error `body`. */
const fakeUpload = (status: number, body: unknown) => {
  (globalThis as any).XMLHttpRequest = class {
    status = status;
    responseText = JSON.stringify(body);
    upload = {};
    onload: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    send() {
      setTimeout(() => this.onload?.());
    }
  };
};

test('a file over the most is never read whole in the page', async () => {
  await assert.rejects(analyzeAudio(bigVideo(9e9)), (err: unknown) => err instanceof TooBigToDecodeError && /9\.0 GB/.test((err as Error).message));
  assert.equal(tooBigToDecodeWhole(WHOLE_DECODE_MAX_BYTES), false);
  assert.equal(tooBigToDecodeWhole(WHOLE_DECODE_MAX_BYTES + 1), true);
});

test('a big original the server could not take says why, and is not read whole', async () => {
  fakeUpload(507, { error: { message: 'The drive is full.', code: 'disk_full' } });
  await assert.rejects(loadOriginal(bigVideo(9e9)), (err: unknown) => err instanceof DhvaniApiError && err.code === 'disk_full');
});

test('a big original with no ffmpeg is refused for its size, not read whole', async () => {
  fakeUpload(503, { error: { message: 'Needs ffmpeg.', code: 'ffmpeg_missing' } });
  await assert.rejects(loadOriginal(bigVideo(9e9)), TooBigToDecodeError);
});

/** A plain 16-bit mono WAV of `frames` quiet samples, as the server keeps an original. */
const plainWav = (frames = 4800) => {
  const data = frames * 2;
  const b = new DataView(new ArrayBuffer(44 + data));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  b.setUint32(4, 36 + data, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, 48000, true);
  b.setUint32(28, 96000, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  tag(36, 'data');
  b.setUint32(40, data, true);
  return new Uint8Array(b.buffer);
};

/** The desktop app's bridge (`pathOf`) and the Big files setting, for one test. */
const desktop = (on: boolean, pathOf: (file: File) => string | null) => {
  const store = new Map<string, string>(on ? [['dhvani_read_by_path', '1']] : []);
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  (globalThis as any).window = { dhvaniFiles: { pathOf }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  return () => {
    delete (globalThis as any).window;
    delete (globalThis as any).localStorage;
  };
};

/** The server keeping originals read by path (`fromPath` answers the POST) and read back with a Range. */
const fakePathServer = (fromPath: { status: number; body: unknown }) => {
  const calls: string[] = [];
  const wav = plainWav();
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url.replace(/^.*\/api/, '')}${method === 'POST' ? ` ${String(init?.body)}` : ''}`);
    if (method === 'POST') return new Response(JSON.stringify(fromPath.body), { status: fromPath.status, headers: { 'Content-Type': 'application/json' } });
    if (method === 'DELETE') return new Response('{"ok":true}');
    if (url.endsWith('/hold')) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('let go'))));
    const [, from, to] = String((init?.headers as Record<string, string>)?.Range).match(/bytes=(\d+)-(\d+)/) ?? [];
    return new Response(wav.slice(Number(from), Number(to) + 1), { status: 206 });
  }) as typeof fetch;
  return { calls, bytes: wav.length };
};

const talk = new File([new Uint8Array(64)], 'talk.mp4', { type: 'video/mp4', lastModified: 1_700_000_000_000 });

test('with Big files on, the desktop app reads a video where it is: nothing is uploaded', async () => {
  const done = desktop(true, () => 'D:\\Videos\\talk.mp4');
  const { calls, bytes } = fakePathServer({ status: 200, body: { id: 'p1', bytes: plainWav().length } });
  (globalThis as any).XMLHttpRequest = class {
    open() {
      assert.fail('nothing is uploaded');
    }
  };
  const progress: number[][] = [];
  try {
    const { buffer } = await loadOriginal(talk, { detect: false }, { onProgress: (sent, total) => progress.push([sent, total]) });
    assert.equal(buffer.duration, 0.1);
    assert.equal(calls[0], `POST /media/originals/from-path {"path":"D:\\\\Videos\\\\talk.mp4","size":64,"lastModified":1700000000000}`);
    assert.ok(calls.some((c) => c.startsWith('GET /media/originals/p1')), 'its sound is read from the kept original');
    assert.deepEqual(progress, [[64, 64]], 'nothing to upload: the page shows the sound being taken out');
    assert.equal(bytes, plainWav().length);
    closeOriginal(buffer);
  } finally {
    done();
  }
});

test('a file moved or changed since it was picked is uploaded as before', async () => {
  const done = desktop(true, () => 'D:\\Videos\\talk.mp4');
  fakePathServer({ status: 404, body: { error: { message: 'That file is not where it was, or it changed.', code: 'source_missing' } } });
  fakeUpload(507, { error: { message: 'The drive is full.', code: 'disk_full' } });
  try {
    // The upload is what answers now: here, a full drive.
    await assert.rejects(loadOriginal(bigVideo(9e9)), (err: unknown) => err instanceof DhvaniApiError && err.code === 'disk_full');
  } finally {
    done();
  }
});

test('with Big files off, or no path to read, the file is uploaded as before', async () => {
  for (const [on, at] of [[false, 'D:\\Videos\\talk.mp4'], [true, null]] as const) {
    const done = desktop(on, () => at);
    const { calls } = fakePathServer({ status: 200, body: { id: 'p1', bytes: 1 } });
    fakeUpload(507, { error: { message: 'The drive is full.', code: 'disk_full' } });
    try {
      await assert.rejects(loadOriginal(bigVideo(9e9)), (err: unknown) => err instanceof DhvaniApiError && err.code === 'disk_full');
      assert.ok(!calls.some((c) => c.includes('from-path')), 'never asked to read it where it is');
    } finally {
      done();
    }
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { downloadResumable, parseContentRange } = require('./updateDownload.cjs');

const FILE = crypto.randomBytes(400_000);
const DIGEST = `sha256:${crypto.createHash('sha256').update(FILE).digest('hex')}`;
// Small numbers so a test takes a second or two, not minutes.
const FAST = { windowMs: 300, stallMs: 400, tickMs: 50, floorBytesPerSec: 200_000, errorPauseMs: 10 };

/**
 * A file server whose connections behave as `plan(n)` says for the n-th
 * request (0-based): { rate } bytes per second, { stallAfter } bytes then
 * silence, { ignoreRange } to send the whole file again.
 */
const serve = async (plan) => {
  const requests = [];
  const server = http.createServer((req, res) => {
    const n = requests.length;
    const how = plan(n) || {};
    const range = !how.ignoreRange && req.headers.range ? Number(/bytes=(\d+)-/.exec(req.headers.range)[1]) : 0;
    requests.push({ range: req.headers.range || null });
    const body = FILE.subarray(range);
    res.writeHead(range ? 206 : 200, {
      'Content-Length': body.length,
      ...(range ? { 'Content-Range': `bytes ${range}-${FILE.length - 1}/${FILE.length}` } : {}),
    });
    let sent = 0;
    const step = 4000;
    const tick = () => {
      if (res.destroyed) return;
      if (how.stallAfter !== undefined && sent >= how.stallAfter) return; // Goes silent.
      if (sent >= body.length) return res.end();
      res.write(body.subarray(sent, sent + step));
      sent += step;
      if (how.rate) setTimeout(tick, (step / how.rate) * 1000);
      else setImmediate(tick);
    };
    tick();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/file.zip`;
  const close = () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections(); // Kept-alive and silent connections too.
    });
  return { url, requests, close };
};

const run = async (plan, options = {}) => {
  const server = await serve(plan);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-dl-'));
  const target = path.join(dir, 'file.zip');
  const lines = [];
  try {
    const result = await downloadResumable({ url: server.url, size: FILE.length, digest: DIGEST }, target, {
      log: (line) => lines.push(line),
      options: { ...FAST, ...options },
    });
    return { result, saved: fs.readFileSync(target), requests: server.requests, lines };
  } finally {
    await server.close();
  }
};

test('a fast connection downloads in one go', async () => {
  const { result, saved, requests, lines } = await run(() => ({}));
  assert.ok(saved.equals(FILE));
  assert.equal(result.connections, 1);
  assert.equal(requests.length, 1);
  assert.match(lines.at(-1), /downloaded 0\.4 MB/);
});

test('a slow connection is swapped for a fresh one that carries on from the saved bytes', async () => {
  // First connection crawls; the next is fast.
  const { result, saved, requests, lines } = await run((n) => (n === 0 ? { rate: 40_000 } : {}));
  assert.ok(saved.equals(FILE));
  assert.equal(result.connections, 2);
  assert.equal(requests[0].range, null);
  assert.match(requests[1].range, /^bytes=[1-9]\d*-$/); // Resumed, not from the start.
  assert.ok(lines.some((line) => /download slow/.test(line)));
  assert.match(lines.at(-1), /over 2 connections: slow/);
});

test('a connection that goes silent is replaced', async () => {
  // Silence is caught as a stall when it comes before a full speed window.
  const { saved, requests, lines } = await run((n) => (n === 0 ? { stallAfter: 100_000 } : {}), { stallMs: 200 });
  assert.ok(saved.equals(FILE));
  assert.equal(requests.length, 2);
  assert.equal(requests[1].range, 'bytes=100000-');
  assert.ok(lines.some((line) => /nothing for/.test(line)));
});

test('a server that ignores the range starts the file over, and the file is still right', async () => {
  const { saved, lines } = await run((n) => (n === 0 ? { stallAfter: 100_000 } : { ignoreRange: true }));
  assert.ok(saved.equals(FILE));
  assert.ok(lines.some((line) => /whole file again/.test(line)));
});

test('a line that is slow every time stops being swapped after the allowed tries', async () => {
  const { result, saved } = await run(() => ({ rate: 160_000 }), { slowRetries: 2 });
  assert.ok(saved.equals(FILE));
  assert.equal(result.connections, 3); // Two fresh tries, then it keeps the third.
});

test('silence on every connection ends in a plain error and no .part file', async () => {
  const server = await serve(() => ({ stallAfter: 0 }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-dl-'));
  const target = path.join(dir, 'file.zip');
  try {
    await assert.rejects(
      downloadResumable({ url: server.url, size: FILE.length, digest: DIGEST }, target, { options: { ...FAST, stallMs: 200, errorRetries: 1 } }),
      /The download stopped/
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(fs.existsSync(`${target}.part`), false);
    assert.equal(server.requests.length, 2);
  } finally {
    await server.close();
  }
});

test('a missing file is an error at once, not a retry', async () => {
  const server = http.createServer((_req, res) => res.writeHead(404).end());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let calls = 0;
  server.on('request', () => (calls += 1));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-dl-'));
  try {
    await assert.rejects(
      downloadResumable({ url: `http://127.0.0.1:${server.address().port}/x`, size: 10 }, path.join(dir, 'x'), { options: FAST }),
      /answered 404/
    );
    assert.equal(calls, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Content-Range is read', () => {
  assert.deepEqual(parseContentRange('bytes 100-399999/400000'), { start: 100, total: 400000 });
  assert.equal(parseContentRange('nonsense'), null);
});

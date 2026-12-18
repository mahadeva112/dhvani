/**
 * Downloads an update file without getting stuck on a bad connection.
 *
 * One connection to the release host can turn slow for the whole download (a
 * 2026-12 log: 152 s and 205 s where a restart, on a fresh connection, took
 * 7-30 s). So the speed is watched: a connection that stops sending, or sends
 * far slower than this download has shown it can, is dropped and a fresh one
 * carries on from the bytes already saved (an HTTP Range request), instead of
 * starting over.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');

const DEFAULTS = {
  /** The speed of a connection is judged over this long. */
  windowMs: 15_000,
  /** No bytes at all for this long: a fresh connection. */
  stallMs: 20_000,
  /**
   * Slower than this is slow, whatever came before (bytes per second). Good
   * downloads of the 208 MB zip ran at 9-30 MB/s, the stuck ones at 1-1.4 MB/s.
   * A line that is always slower only spends `slowRetries` quick reconnects.
   */
  floorBytesPerSec: 3_000_000,
  /** Slower than this share of the best speed seen in this download is slow too. */
  bestShare: 1 / 3,
  /** Fresh connections for slowness; after these the download keeps what it has. */
  slowRetries: 3,
  /** Fresh connections after a stall or a dropped connection. */
  errorRetries: 5,
  /** How often the speed is looked at. */
  tickMs: 1000,
  /** Pause before a fresh connection after an error, times the number of errors. */
  errorPauseMs: 1000,
};

const mbps = (bytesPerSec) =>
  bytesPerSec >= 1_000_000 ? `${(bytesPerSec / 1_000_000).toFixed(1)} MB/s` : `${Math.round(bytesPerSec / 1000)} KB/s`;
const closeStream = (out) => new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));

/** `bytes 1000-1999/5000` → { start: 1000, total: 5000 }. */
const parseContentRange = (value) => {
  const match = String(value || '').match(/^bytes\s+(\d+)-\d+\/(\d+|\*)$/i);
  return match ? { start: Number(match[1]), total: match[2] === '*' ? 0 : Number(match[2]) } : null;
};

/**
 * Saves `asset` ({ url, size, digest }) to `target` through a .part file.
 * Checks the size and, when the release lists one, the SHA-256.
 * `onProgress({ transferred, total })` is called on every chunk; `log(line)` gets
 * a line for each fresh connection and one for the finished download.
 */
const downloadResumable = async (asset, target, { onProgress = () => {}, log = () => {}, options = {}, fetchImpl = fetch } = {}) => {
  const o = { ...DEFAULTS, ...options };
  const partial = `${target}.part`;
  let out = fs.createWriteStream(partial);
  let hash = crypto.createHash('sha256');
  let transferred = 0;
  let total = asset.size || 0;
  let best = 0;
  let slowUsed = 0;
  let errorsUsed = 0;
  let connections = 0;
  const started = Date.now();
  const why = [];

  /** The server sent the whole file again: what was saved goes. */
  const startOver = async () => {
    await closeStream(out);
    out = fs.createWriteStream(partial);
    hash = crypto.createHash('sha256');
    transferred = 0;
  };

  try {
    for (;;) {
      connections += 1;
      const controller = new AbortController();
      let dropped = null; // Why this connection was let go, when it was.
      let lastByteAt = Date.now();
      let samples = [[Date.now(), transferred]];
      const watch = setInterval(() => {
        const now = Date.now();
        if (now - lastByteAt >= o.stallMs) {
          dropped = { kind: 'stall' };
          controller.abort();
          return;
        }
        samples.push([now, transferred]);
        while (samples.length > 1 && now - samples[1][0] >= o.windowMs) samples.shift();
        const [t0, b0] = samples[0];
        if (now - t0 < o.windowMs) return; // Not long enough on this connection to judge it.
        const rate = ((transferred - b0) * 1000) / (now - t0);
        best = Math.max(best, rate);
        if (slowUsed >= o.slowRetries) return;
        if (rate >= Math.max(o.floorBytesPerSec, best * o.bestShare)) return;
        // Nearly done: a fresh connection would not finish it sooner.
        if (total && ((total - transferred) / Math.max(rate, 1)) * 1000 < o.windowMs) return;
        dropped = { kind: 'slow', rate };
        controller.abort();
      }, o.tickMs);

      try {
        const headers = transferred ? { Range: `bytes=${transferred}-` } : {};
        const response = await fetchImpl(asset.url, { headers, signal: controller.signal });
        if (transferred) {
          const range = response.status === 206 ? parseContentRange(response.headers.get('content-range')) : null;
          if (!range || range.start !== transferred) {
            log(`[update] the server sent the whole file again (answer ${response.status}); starting over\n`);
            await startOver();
          }
        }
        if (!response.ok || !response.body) {
          const err = new Error(`The download answered ${response.status}`);
          err.final = true;
          throw err;
        }
        if (!transferred) total = Number(response.headers.get('content-length')) || asset.size || 0;
        samples = [[Date.now(), transferred]];
        for await (const chunk of response.body) {
          hash.update(chunk);
          if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
          transferred += chunk.length;
          lastByteAt = Date.now();
          onProgress({ transferred, total });
        }
        break; // The whole file is here.
      } catch (err) {
        if (err?.final) throw err;
        const done = total ? Math.round((transferred / total) * 100) : 0;
        if (dropped?.kind === 'slow') {
          slowUsed += 1;
          why.push(`slow ${mbps(dropped.rate)}`);
          log(`[update] download slow (${mbps(dropped.rate)} at ${done}%, best ${mbps(best)}): trying a fresh connection\n`);
          continue;
        }
        if (errorsUsed >= o.errorRetries) throw dropped?.kind === 'stall' ? new Error('The download stopped. Try again.') : err;
        errorsUsed += 1;
        const what = dropped?.kind === 'stall' ? `nothing for ${Math.round(o.stallMs / 1000)} s` : String(err?.message || err).split('\n')[0];
        why.push(dropped?.kind === 'stall' ? 'stalled' : 'dropped');
        log(`[update] download interrupted (${what}) at ${done}%: trying a fresh connection\n`);
        await new Promise((resolve) => setTimeout(resolve, o.errorPauseMs * errorsUsed));
      } finally {
        clearInterval(watch);
      }
    }

    await closeStream(out);
    if (asset.size && transferred !== asset.size) throw new Error('The download was cut short. Try again.');
    const [kind, expected] = String(asset.digest || '').split(':');
    if (kind === 'sha256' && expected && hash.digest('hex') !== expected.toLowerCase()) {
      throw new Error('The download was damaged on the way. Try again.');
    }
    fs.renameSync(partial, target);
    const seconds = Math.max((Date.now() - started) / 1000, 0.001);
    log(
      `[update] downloaded ${(transferred / 1_000_000).toFixed(1)} MB in ${Math.round(seconds)} s (${mbps(transferred / seconds)})` +
        (connections > 1 ? ` over ${connections} connections: ${why.join(', ')}` : '') +
        '\n'
    );
    return { transferred, total, connections };
  } catch (err) {
    out.destroy();
    try {
      fs.rmSync(partial, { force: true });
    } catch {
      // A stray .part file is harmless; the next cleanup takes it.
    }
    throw err;
  }
};

module.exports = { downloadResumable, parseContentRange, DEFAULTS };

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { videoRuntime, videoRuntimeRoot, videoSelftest } from '../../mcp/videoRuntime.js';
import { logger } from '../logger.js';

/*
 * The desktop video tools (Python, OpenCV, MediaPipe, the face model, ffprobe) are
 * downloaded once, the first time someone asks for them, instead of shipping in every
 * installer. mcp/runtime.json names the archive, its size and its SHA-256; nothing
 * else is ever unpacked. The finished folder gets a .ready marker only after the
 * worker's selftest passes on the bundled sample video.
 */

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SAMPLE = path.join(APP_ROOT, 'dist/samples/dhvani-sample.mp4');

let job = null; // { state, received, error }

export function videoToolsStatus() {
  const runtime = videoRuntime();
  if (!runtime.managed) return { state: 'unmanaged' };
  const size = runtime.manifest?.size ?? 0;
  if (runtime.ready) return { state: 'ready', size };
  if (job && job.state !== 'failed') {
    return { state: job.state, size, received: job.received, progress: size ? Math.min(1, job.received / size) : 0 };
  }
  return { state: job?.state === 'failed' ? 'failed' : 'missing', size, ...(job?.error ? { error: job.error } : {}) };
}

/** Starts the download unless it is running or done. Returns the status at once. */
export function installVideoTools() {
  const runtime = videoRuntime();
  if (!runtime.managed || runtime.ready || (job && job.state !== 'failed')) return videoToolsStatus();
  job = { state: 'downloading', received: 0 };
  install(runtime, job).then(
    () => { job = null; },
    (error) => {
      logger.warn(`[video-tools] install failed: ${error.stack || error.message}`);
      Object.assign(job, { state: 'failed', error: friendly(error) });
    },
  );
  return videoToolsStatus();
}

function friendly(error) {
  if (error.code === 'ENOSPC') return 'Not enough free disk space for the video tools.';
  if (/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(error.message + (error.cause?.code || ''))) {
    return 'Could not reach GitHub to download the video tools. Check the internet connection and try again.';
  }
  return error.message;
}

async function install(runtime, state) {
  const { manifest, dir } = runtime;
  const root = videoRuntimeRoot();
  const name = path.basename(dir);
  const download = path.join(root, name + '.download');
  const partial = path.join(root, name + '.partial');
  fs.mkdirSync(root, { recursive: true });
  fs.rmSync(partial, { recursive: true, force: true });

  const res = await fetch(manifest.url);
  if (!res.ok) throw new Error(`Video tools download failed (${res.status} ${res.statusText}).`);
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(download);
  try {
    for await (const chunk of Readable.fromWeb(res.body)) {
      hash.update(chunk);
      state.received += chunk.length;
      if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
    }
  } finally {
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
  }
  if (state.received !== manifest.size || hash.digest('hex') !== manifest.sha256) {
    fs.rmSync(download, { force: true });
    throw new Error('The video tools download was incomplete or damaged. Try again.');
  }

  state.state = 'installing';
  fs.mkdirSync(partial);
  // Relative paths only: Windows tar.exe mishandles some non-ASCII user folders.
  await run(process.platform === 'win32'
    ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar',
  ['-xzf', path.basename(download), '-C', path.basename(partial)], root);
  fs.rmSync(download, { force: true });
  if (fs.existsSync(SAMPLE)) await videoSelftest(SAMPLE, { managed: true, ready: true, dir: partial });
  fs.writeFileSync(path.join(partial, '.ready'), new Date().toISOString());
  fs.rmSync(dir, { recursive: true, force: true });
  await renameWithRetry(partial, dir);

  // Older downloads are of no use to this version.
  for (const entry of fs.readdirSync(root)) {
    if (entry !== name) fs.rmSync(path.join(root, entry), { recursive: true, force: true, maxRetries: 3 });
  }
  logger.info(`[video-tools] installed ${name}`);
}

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true });
    let err = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => (err = (err + chunk).slice(-800)));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `${command} exited ${code}`))));
  });
}

// Antivirus scanners briefly hold new files on Windows.
async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { return fs.renameSync(from, to); } catch (error) {
      if (attempt >= 10 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

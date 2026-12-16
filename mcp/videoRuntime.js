import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const worker = path.join(here, 'video.py');
const windows = process.platform === 'win32';

/*
 * Desktop builds do not ship Python, MediaPipe and ffprobe. scripts/bundle-video.cjs
 * writes runtime.json beside this file instead: which archive to download on first
 * use, its size and its SHA-256. Source runs and Docker have no runtime.json and keep
 * using the system Python, as before.
 */
let manifest;
export function videoManifest() {
  if (manifest === undefined) {
    try { manifest = JSON.parse(readFileSync(path.join(here, 'runtime.json'), 'utf8')); } catch { manifest = null; }
  }
  return manifest;
}

/** Where downloaded runtimes live. Outside the app folder, so an app update keeps them. */
export function videoRuntimeRoot() {
  if (process.env.DHVANI_VIDEO_RUNTIME_ROOT) return process.env.DHVANI_VIDEO_RUNTIME_ROOT;
  const home = os.homedir();
  if (windows) return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'DHVANI', 'video-runtime');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'DHVANI', 'video-runtime');
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'DHVANI', 'video-runtime');
}

/** managed: this build downloads its runtime. ready: it has been downloaded and checked. */
export function videoRuntime() {
  const explicit = process.env.DHVANI_VIDEO_RUNTIME;
  if (explicit) return { managed: true, ready: existsSync(explicit), dir: explicit, manifest: videoManifest() };
  const info = videoManifest();
  if (!info) return { managed: false, ready: true, dir: null, manifest: null };
  const dir = path.join(videoRuntimeRoot(), info.key);
  return { managed: true, ready: existsSync(path.join(dir, '.ready')), dir, manifest: info };
}

export class VideoToolsMissing extends Error {
  constructor() {
    super('The video tools are not downloaded yet.');
    this.code = 'VIDEO_TOOLS_MISSING';
  }
}

export function spawnVideo(mode, signal, runtime = videoRuntime()) {
  const env = { ...process.env };
  let python = env.DHVANI_PYTHON || 'python';
  const args = ['-X', 'utf8', worker, mode];
  if (runtime.managed) {
    if (!runtime.ready) throw new VideoToolsMissing();
    const dir = runtime.dir;
    // The app must never pick up a user's site packages or PATH tools.
    python = path.join(dir, 'python', windows ? 'python.exe' : 'bin/python3.11');
    args.unshift('-I', '-B');
    env.DHVANI_FACE_MODEL = path.join(dir, 'face_landmarker.task');
    env.DHVANI_VIDEO_FFMPEG = path.resolve(here, '../node_modules/ffmpeg-static', windows ? 'ffmpeg.exe' : 'ffmpeg');
    env.DHVANI_VIDEO_FFPROBE = path.join(dir, windows ? 'ffprobe.exe' : 'ffprobe');
    if (process.platform === 'linux') {
      env.LD_LIBRARY_PATH = [path.join(dir, 'lib'), env.LD_LIBRARY_PATH].filter(Boolean).join(':');
    }
    env.MPLBACKEND = 'Agg';
  }
  return spawn(python, args, { windowsHide: true, signal, env });
}

/** Runs the worker's selftest on a sample file. Resolves its report or rejects with stderr. */
export function videoSelftest(file, runtime = videoRuntime()) {
  const child = spawnVideo('selftest', undefined, runtime);
  let out = '', err = '';
  child.stdout.setEncoding('utf8').on('data', chunk => out += chunk);
  child.stderr.setEncoding('utf8').on('data', chunk => err = (err + chunk).slice(-3000));
  child.stdin.on('error', () => {}); // child error/exit is authoritative
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error(err || 'Video tools check failed: ' + code));
      try {
        const report = JSON.parse(out);
        report.ready ? resolve(report) : reject(new Error('Missing video dependencies'));
      } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify({ file }));
  });
}

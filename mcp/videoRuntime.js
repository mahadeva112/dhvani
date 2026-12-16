import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const worker = fileURLToPath(new URL('./video.py', import.meta.url));
const runtime = path.join(path.dirname(worker), 'runtime');
const windows = process.platform === 'win32';

export function spawnVideo(mode, signal) {
  const env = { ...process.env };
  let python = env.DHVANI_PYTHON || 'python';
  const args = ['-X', 'utf8', worker, mode];
  if (existsSync(runtime)) {
    // The installed app must never pick up a user's site packages or PATH tools.
    python = path.join(runtime, 'python', windows ? 'python.exe' : 'bin/python3.11');
    args.unshift('-I', '-B');
    env.DHVANI_FACE_MODEL = path.join(runtime, 'face_landmarker.task');
    env.DHVANI_VIDEO_FFMPEG = path.resolve(runtime, '../../node_modules/ffmpeg-static', windows ? 'ffmpeg.exe' : 'ffmpeg');
    env.DHVANI_VIDEO_FFPROBE = path.join(runtime, windows ? 'ffprobe.exe' : 'ffprobe');
    if (process.platform === 'linux') {
      env.LD_LIBRARY_PATH = [path.join(runtime, 'lib'), env.LD_LIBRARY_PATH].filter(Boolean).join(':');
    }
    env.MPLBACKEND = 'Agg';
  }
  return spawn(python, args, { windowsHide: true, signal, env });
}

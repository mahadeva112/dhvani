import { playFile } from './playFile.ts';
import { findFaces } from './faceFinder';
import { looksAt, pickCameras, type Guess, type Turn } from './smartSwitch';
import type { FaceBox } from './textPlace';

/*
 * Whose camera is whose by the picture, when the microphones cannot tell (one
 * recorder's sound on every camera): on a person's own camera the mouth moves
 * while they speak and rests while the others do. A few seconds of each camera
 * are read, on this computer.
 */

const WIDTH = 640;
const FRAMES = 9;
const STEP = 0.12;
const LOOKS = 3;

const event = (el: HTMLVideoElement, name: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const off = () => {
      window.clearTimeout(timer);
      el.removeEventListener(name, done);
      el.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
    };
    const done = () => (off(), resolve());
    const failed = () => (off(), reject(signal.aborted ? new DOMException('Stopped', 'AbortError') : new Error('A camera could not be read.')));
    const timer = window.setTimeout(failed, 8000);
    el.addEventListener(name, done);
    el.addEventListener('error', failed);
    signal.addEventListener('abort', failed);
  });

/** One camera's frames, one after another. */
const reader = async (file: File, signal: AbortSignal) => {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(playFile(file));
  const ready = event(video, 'loadeddata', signal);
  video.src = url;
  await ready;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = Math.max(2, Math.round((WIDTH * video.videoHeight) / Math.max(1, video.videoWidth)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return {
    canvas,
    ctx,
    length: video.duration,
    at: async (t: number) => {
      if (Math.abs(video.currentTime - t) > 0.001) {
        const seeked = event(video, 'seeked', signal);
        video.currentTime = t;
        await seeked;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    },
    close: () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    },
  };
};

/** The grey levels of a part of a face, 24 × 16, so faces of any size compare. */
const patch = (ctx: CanvasRenderingContext2D, face: FaceBox, top: number, bottom: number): Float32Array => {
  const { width, height } = ctx.canvas;
  const x = Math.max(0, Math.round((face.x + face.w * 0.24) * width));
  const y = Math.max(0, Math.round((face.y + face.h * top) * height));
  const w = Math.max(4, Math.min(width - x, Math.round(face.w * 0.52 * width)));
  const h = Math.max(4, Math.min(height - y, Math.round(face.h * (bottom - top) * height)));
  const { data } = ctx.getImageData(x, y, w, h);
  const out = new Float32Array(24 * 16);
  const count = new Float32Array(24 * 16);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = Math.floor((j * 16) / h) * 24 + Math.floor((i * 24) / w);
      const p = (j * w + i) * 4;
      out[k] += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      count[k]++;
    }
  }
  for (let k = 0; k < out.length; k++) out[k] /= Math.max(1, count[k]);
  return out;
};
const change = (a: Float32Array, b: Float32Array) => {
  // Light that comes and goes over the whole face is not a mouth.
  let mean = 0;
  for (let k = 0; k < a.length; k++) mean += (a[k] - b[k]) / a.length;
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += Math.abs(a[k] - b[k] - mean);
  return sum / a.length;
};

export const camerasByFace = async (
  turns: Turn[],
  cameras: { camera: string; file: File; offset: number }[],
  { signal, onStep }: { signal: AbortSignal; onStep?: (done: number, of: number) => void }
): Promise<Guess & { /** The camera most people are seen on. */ wide: string | null }> => {
  const people = [...new Set(turns.map((t) => t.who))];
  const scores: Record<string, Record<string, number>> = {};
  const crowd: Record<string, number> = {};
  let done = 0;
  for (const { camera, file, offset } of cameras) {
    scores[camera] = {};
    const faces: number[] = [];
    const film = await reader(file, signal);
    try {
      for (const who of people) {
        const moves: number[] = [];
        for (const t of looksAt(turns, who, LOOKS)) {
          const from = t + offset;
          if (from < 0 || from + FRAMES * STEP > film.length - 0.1) continue;
          await film.at(from);
          const seen = await findFaces(film.canvas);
          faces.push(seen.length);
          if (seen.length === 0) continue;
          const parts = (f: FaceBox) => ({ mouth: patch(film.ctx, f, 0.66, 0.92), brow: patch(film.ctx, f, 0.2, 0.5) });
          let was = seen.map(parts);
          const totals = seen.map(() => ({ mouth: 0, brow: 0 }));
          for (let n = 1; n < FRAMES; n++) {
            await film.at(from + n * STEP);
            const now = seen.map(parts);
            now.forEach((p, k) => {
              totals[k].mouth += change(p.mouth, was[k].mouth);
              totals[k].brow += change(p.brow, was[k].brow);
            });
            was = now;
          }
          // The face that talks the most in the picture; a head that moves as a whole is not talking.
          moves.push(Math.max(...totals.map((m) => (m.mouth - 0.8 * m.brow) / (FRAMES - 1))));
          if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
        }
        if (moves.length) scores[camera][who] = moves.sort((a, b) => a - b)[Math.floor(moves.length / 2)];
        onStep?.(++done, cameras.length * people.length);
      }
    } finally {
      film.close();
    }
    crowd[camera] = faces.length ? faces.reduce((s, v) => s + v, 0) / faces.length : 0;
  }
  const most = cameras.map((c) => c.camera).sort((a, b) => crowd[b] - crowd[a])[0];
  const wide = most && crowd[most] >= Math.max(1.6, people.length * 0.7) ? most : null;
  // The one with everybody on it is nobody's own while there are enough others.
  const own = cameras.map((c) => c.camera).filter((c) => c !== wide || cameras.length - 1 < people.length);
  return { ...pickCameras(people, own, scores, 0.8), wide };
};

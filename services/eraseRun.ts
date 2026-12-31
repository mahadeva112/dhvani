import { closeModel, openModel, runModel } from './aiModel.ts';
import {
  SHOWN, SceneMove, STILL, after, back, fromPlateInto, larger, makePlate, moved, outside, plateFits, plateSpan, putIn, ringOf, squareRound, unknownIn, wider,
  type Hole, type Move, type Plate, type Sample,
} from './erase.ts';
import { followPoint, type Follow } from './follow.ts';
import { FrameReader } from './frameReader.ts';
import { openHiddenVideo, readFps, seekVideo } from './personCutout.ts';
import { frameAt, frameTime } from './personMasks.ts';
import { passSize } from '../server/lib/passSize.js';
import { makePainted } from './renderMake.ts';
import type { Gray } from './spotTrack.ts';
import type { NoiseClean } from './videoLooks.ts';

/*
 * Remove a thing, on the video itself (the sums are in services/erase.ts):
 * once through to see how the scene goes by, a few whole frames to put
 * together what is behind the thing, the rest of it made up by LaMa on this
 * computer (server/lib/aiModels.js), and then every frame drawn and put in a
 * new video, which goes on V1 over the old one. Nothing of the old is changed.
 */

export interface EraseJob {
  file: Blob;
  name: string;
  /** The stretch of the file, seconds. */
  from: number;
  to: number;
  /** The box round the thing: its middle and size, shares of the picture; and the moment of the file it was drawn at. */
  box: { x: number; y: number; w: number; h: number };
  at: number;
  /**
   * 'picture': it stays in its place in the picture (a logo, a scratch).
   * 'scene': it stands in the scene, and goes by as the camera moves (a sign, a
   * microphone's stand). 'moves': it goes about by itself, along `follow`.
   */
  way: 'picture' | 'scene' | 'moves';
  /** Its path on the file's own clock (services/followRun.ts). */
  follow?: Follow;
  /** Noise taken off V1 there: the new video lies over V1, so it has it taken off itself. */
  noise?: NoiseClean;
}
export type EraseStep = 'look' | 'gather' | 'make' | 'draw';
export interface Erased {
  file: File;
  /** The stretch of the old file it takes the place of; shorter than asked for when the shot was cut and the thing gone. */
  from: number;
  duration: number;
  /** Frames, and how many of them had to be made up by themselves. */
  frames: number;
  made: number;
}

/** The scene is followed at this width at most. */
const LOOK_WIDTH = 960;
/** Whole frames the plate is put together from, and how many videos fetch them side by side. */
const SAMPLES = 17;
const LANES = 3;
/** The plate is at most this many pixels; a larger one is put together smaller. */
const MOST_PLATE = 2.6e6;

const stopped = () => new DOMException('Stopped', 'AbortError');
const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** The thing's place in a frame of `w` by `h` pixels at a moment of the file, a little wider than it was drawn. */
export const holeAt = (job: Pick<EraseJob, 'box' | 'follow'>, t: number, w: number, h: number): Hole => {
  const { box, follow } = job;
  const grow = 1.06;
  const plain: Hole = { x: box.x * w - 0.5, y: box.y * h - 0.5, w: box.w * w * grow + 2, h: box.h * h * grow + 2, r: 0 };
  if (!follow) return plain;
  // The faster it goes, the more its place may be off: a little more room each way.
  const at = followPoint(follow, t, box.x, box.y);
  return { x: at.x * w - 0.5, y: at.y * h - 0.5, w: box.w * w * at.scale * grow + 4, h: box.h * h * at.scale * grow + 4, r: (at.turn * Math.PI) / 180 };
};

/** A hole carried along by the scene. */
const carried = (hole: Hole, m: Move): Hole => {
  const [x, y] = moved(m, hole.x, hole.y);
  const scale = Math.sqrt(Math.abs(m[0] * m[4] - m[1] * m[3]));
  return { x, y, w: hole.w * scale, h: hole.h * scale, r: hole.r + Math.atan2(m[3] - m[1], m[0] + m[4]) };
};

/** The size a video's frames are stored at: `videoWidth` is what they are shown at, which is another where the pixels are not square. */
export const storedSize = async (video: HTMLVideoElement): Promise<{ w: number; h: number }> => {
  const shown = { w: video.videoWidth, h: video.videoHeight };
  try {
    const frame = new VideoFrame(video, { timestamp: 0 });
    const kept = frame.visibleRect;
    frame.close();
    if (!kept?.width) return shown;
    // A phone's video held upright is stored lying down, and turned as it is read.
    return kept.width > kept.height === shown.w > shown.h ? { w: kept.width, h: kept.height } : { w: kept.height, h: kept.width };
  } catch {
    return shown;
  }
};

/* ---------- the AI ---------- */

type Pixels = (x: number, y: number, out: number[]) => boolean;
/** A square of a picture filled in where `hole` says: what is there after, as a place's colour. `pixels` gives false where nothing is known. */
const fillIn = async (square: { x: number; y: number; side: number }, pixels: Pixels, hole: (x: number, y: number) => boolean): Promise<Pixels> => {
  await openModel('erase', 'lama.onnx');
  const n = SHOWN;
  const k = square.side / n;
  const image = new Float32Array(3 * n * n);
  const mask = new Float32Array(n * n);
  const got = [0, 0, 0];
  // Larger than it is shown: each place is the middle of what it covers, so nothing thin shimmers.
  const sub = k > 1.4 ? [-0.25, 0.25] : [0];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = square.x + (x + 0.5) * k - 0.5;
      const py = square.y + (y + 0.5) * k - 0.5;
      const at = y * n + x;
      let held = 0;
      let sum = [0, 0, 0];
      let inHole = hole(px, py);
      if (!inHole) {
        for (const dy of sub) for (const dx of sub) if (pixels(px + dx * k, py + dy * k, got)) {
          held++;
          sum = sum.map((v, c) => v + got[c]);
        }
        if (!held) inHole = true;
      }
      mask[at] = inHole ? 1 : 0;
      if (!inHole) for (let c = 0; c < 3; c++) image[c * n * n + at] = sum[c] / held / 255;
    }
  }
  const { data } = await runModel('erase', 'lama.onnx', { image: { type: 'float32', data: image, dims: [1, 3, n, n] }, mask: { type: 'float32', data: mask, dims: [1, 1, n, n] } });
  return (x, y, out) => {
    const u = (x + 0.5 - square.x) / k - 0.5;
    const v = (y + 0.5 - square.y) / k - 0.5;
    if (!(u >= -0.5 && v >= -0.5 && u <= n - 0.5 && v <= n - 0.5)) return false;
    const ix = Math.min(n - 2, Math.max(0, Math.floor(u)));
    const iy = Math.min(n - 2, Math.max(0, Math.floor(v)));
    const fx = Math.min(1, Math.max(0, u - ix));
    const fy = Math.min(1, Math.max(0, v - iy));
    const at = iy * n + ix;
    for (let c = 0; c < 3; c++) {
      const p = c * n * n + at;
      out[c] = (data[p] * (1 - fx) + data[p + 1] * fx) * (1 - fy) + (data[p + n] * (1 - fx) + data[p + n + 1] * fx) * fy;
    }
    return true;
  };
};

/* ---------- the run ---------- */

export const runErase = async (job: EraseJob, { signal, onProgress }: { signal: AbortSignal; onProgress?: (step: EraseStep, share: number) => void }): Promise<Erased> => {
  const url = URL.createObjectURL(job.file);
  let reader: FrameReader | null = null;
  const videos: HTMLVideoElement[] = [];
  try {
    const video = await openHiddenVideo(url);
    videos.push(video);
    const fps = await readFps(video);
    await seekVideo(video, Math.max(0, job.at), signal);
    // The size its frames come to be drawn on: a video over 3,840 pixels wide, or of an odd size, comes a little smaller or by one pixel more.
    const stored = await storedSize(video);
    const { width: w, height: h } = passSize({ width: stored.w, height: stored.h });
    const first = frameAt(job.from, fps);
    const asked = Math.max(1, Math.round((job.to - job.from) * fps));
    const ref = Math.min(asked - 1, Math.max(0, frameAt(job.at, fps) - first));

    // 1. How the scene goes by, on small grey frames, from the one the box was drawn on both ways.
    const lw = Math.min(w, LOOK_WIDTH);
    const lh = Math.max(2, Math.round((lw * h) / w));
    reader = new FrameReader(url, fps, lw, lh);
    const plain = { box: job.box };
    const holeIn = (n: number, move: Move | null, width: number, height: number): Hole =>
      job.way === 'scene' ? carried(holeAt(plain, 0, width, height), move ?? STILL) : holeAt(job.way === 'moves' ? job : plain, frameTime(first + n, fps), width, height);
    const moves: Move[] = new Array(asked).fill(STILL);
    const parts: number[] = new Array(asked).fill(0);
    // Past a cut the scene is another, with a plate of its own; a thing that stood in the one before is gone.
    let part = 0;
    let [lo, hi] = [0, asked - 1];
    let read = 0;
    const walk = async (order: number[]) => {
      let walker = new SceneMove();
      let mine = 0;
      let last: Move = STILL;
      const pictures = reader!.frames(order.map((n) => first + n), signal);
      for (const n of order) {
        const gray = (await pictures.next()).value as Gray;
        const hole = holeIn(n, last, lw, lh);
        let move = walker.next(gray, hole);
        if (!move) {
          if (job.way === 'scene') {
            if (n > ref) hi = n - 1;
            else lo = n + 1;
            return;
          }
          walker = new SceneMove();
          mine = ++part;
          move = walker.next(gray, hole)!;
        }
        last = move;
        moves[n] = larger(move, w / lw);
        parts[n] = mine;
        onProgress?.('look', Math.min(1, ++read / (asked + 1)));
        await breathe();
        if (signal.aborted) throw stopped();
      }
    };
    await walk(Array.from({ length: asked - ref }, (_, k) => ref + k));
    if (ref > 0) await walk(Array.from({ length: ref + 1 }, (_, k) => ref - k));
    const count = hi - lo + 1;
    const holeOf = (n: number) => holeIn(n, moves[n], w, h);

    // 2. What is behind it, from whole frames spread over each scene.
    const plates: (Plate & { k: number })[] = [];
    while (videos.length < LANES) videos.push(await openHiddenVideo(url));
    const drawers = videos.map((from) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      return async (n: number) => {
        await seekVideo(from, frameTime(first + n, fps), signal);
        ctx.drawImage(from, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      };
    });
    for (let p = 0; p <= part; p++) {
      const mine = parts.flatMap((q, n) => (q === p && n >= lo && n <= hi ? [n] : []));
      if (!mine.length) {
        plates.push({ x: 0, y: 0, w: 1, h: 1, rgb: new Float32Array(3), known: new Uint8Array(1), k: 1 });
        continue;
      }
      const frames = mine.map((n) => ({ move: moves[n], hole: wider(holeOf(n), 6) }));
      const margin = Math.max(24, ...frames.slice(0, 1).map((f) => Math.max(f.hole.w, f.hole.h))) * 0.9;
      const span = plateSpan(frames, margin)!;
      // A plate of a long pan can be wide: smaller then, by as much as it must.
      const k = Math.min(1, Math.sqrt(MOST_PLATE / (span.w * span.h)));
      const small = k < 1 ? { x: Math.floor(span.x * k), y: Math.floor(span.y * k), w: Math.ceil(span.w * k) + 1, h: Math.ceil(span.h * k) + 1 } : span;
      const up: Move = [1 / k, 0, 0.5 / k - 0.5, 0, 1 / k, 0.5 / k - 0.5];
      const wanted = Math.min(SAMPLES, mine.length);
      const samples: Sample[] = new Array(wanted);
      let next = 0;
      let got = 0;
      await Promise.all(
        drawers.map(async (whole) => {
          while (next < wanted) {
            const i = next++;
            const n = mine[wanted === 1 ? 0 : Math.round((i * (mine.length - 1)) / (wanted - 1))];
            samples[i] = { data: await whole(n), w, h, move: after(moves[n], up), hole: wider(holeOf(n), 4) };
            onProgress?.('gather', (p + (0.7 * ++got) / wanted) / (part + 1));
          }
        })
      );
      const plate = await makePlate(small, samples, breathe);
      if (signal.aborted) throw stopped();
      // 3. What no frame shows, made up once.
      const small_ = mine.map((n) => ({ move: after(moves[n], up), hole: wider(holeOf(n), 6) }));
      const step = Math.max(1, Math.floor(small_.length / 60));
      const gap = unknownIn(plate, small_.filter((_, i) => i % step === 0 || i === small_.length - 1));
      if (gap) {
        const square = squareRound(gap, plate.w, plate.h);
        const known: Pixels = (x, y, out) => {
          const ix = Math.round(x);
          const iy = Math.round(y);
          const at = iy * plate.w + ix;
          if (ix < 0 || iy < 0 || ix >= plate.w || iy >= plate.h || !plate.known[at]) return false;
          for (let c = 0; c < 3; c++) out[c] = plate.rgb[at * 3 + c];
          return true;
        };
        const made = await fillIn(square, known, (x, y) => {
          const at = Math.round(y) * plate.w + Math.round(x);
          return !plate.known[at];
        });
        const put = [0, 0, 0];
        for (let at = 0; at < gap.need.length; at++) {
          if (!gap.need[at] || !made(at % plate.w, Math.floor(at / plate.w), put)) continue;
          for (let c = 0; c < 3; c++) plate.rgb[at * 3 + c] = put[c];
          plate.known[at] = 2;
        }
      }
      plates.push({ ...plate, k });
      onProgress?.('make', (p + 1) / (part + 1));
      await breathe();
      if (signal.aborted) throw stopped();
    }

    // 4. Every frame, as the file has it. Where the plate is not what is behind it, that frame's part is made up, eased with the one before.
    let made = 0;
    let before: { colour: Pixels; move: Move; part: number; n: number } | null = null;
    const paint = async (image: ImageData, n: number) => {
      if (signal.aborted) throw stopped();
      if (image.width !== w || image.height !== h) throw new Error(`The video's frames are ${image.width} × ${image.height}, not ${w} × ${h}.`);
      const at = lo + Math.min(count - 1, n);
      const { data } = image;
      const plate = plates[parts[at]];
      const move = moves[at];
      const hole = holeOf(at);
      onProgress?.('draw', (n + 1) / count);
      const { k } = plate;
      const there = after(move, [1 / k, 0, 0.5 / k - 0.5, 0, 1 / k, 0.5 / k - 0.5]);
      const ring = ringOf(plate, there, hole, data, w, h);
      if (plateFits(ring)) {
        before = null;
        return fromPlateInto(plate, there, hole, data, w, h, ring);
      }
      made++;
      const b = { x: hole.x - hole.w / 2, y: hole.y - hole.h / 2, w: hole.w, h: hole.h };
      const pixels: Pixels = (x, y, out) => {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false;
        const i = (iy * w + ix) * 4;
        for (let c = 0; c < 3; c++) out[c] = data[i + c];
        return true;
      };
      const wide = wider(hole, 4);
      const fresh = await fillIn(squareRound(b, w, h), pixels, (x, y) => outside(wide, x, y) < 0);
      const old = before && before.n === n - 1 && before.part === parts[at] ? { colour: before.colour, to: after(before.move, back(move)) } : null;
      const was = [0, 0, 0];
      const cache = new Map<number, [number, number, number]>();
      const colour: Pixels = (x, y, out) => {
        if (!fresh(x, y, out)) return false;
        if (old && old.colour(...moved(old.to, x, y), was)) for (let c = 0; c < 3; c++) out[c] = out[c] * 0.4 + was[c] * 0.6;
        cache.set(Math.round(y) * w + Math.round(x), [out[0], out[1], out[2]]);
        return true;
      };
      putIn(data, w, h, hole, [], colour);
      before = {
        n, move, part: parts[at],
        colour: (x, y, out) => {
          const c = cache.get(Math.round(y) * w + Math.round(x));
          if (!c) return false;
          [out[0], out[1], out[2]] = c;
          return true;
        },
      };
    };
    const from = job.from + lo / fps;
    const file = await makePainted(job.file, job.name, { from, to: from + count / fps, width: w, height: h, noise: job.noise }, paint, { signal, onProgress: () => undefined });
    return { file, from, duration: count / fps, frames: count, made };
  } finally {
    for (const v of videos) {
      v.removeAttribute('src');
      v.load();
    }
    (reader as { close?: () => void } | null)?.close?.();
    URL.revokeObjectURL(url);
    void closeModel('erase', 'lama.onnx');
  }
};

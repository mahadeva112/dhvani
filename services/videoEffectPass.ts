import { API_BASE } from './apiClient';
import { makeCanvas } from './comp/canvas';
import type { Effect } from './comp/model';
import { backdropPicture, drawBehind, drawMasks } from './clipMaskDraw';
import type { V1Backdrop } from './v1Fx';
import type { PathMask } from './clipMasks';
import { drawEffects } from './videoEffects';

/*
 * Motion's effects on the video, for the MP4: the local server reads a
 * stretch as the timeline plays it and sends its frames here, each is drawn on
 * by the engine the preview has, and goes back (server/lib/pageEffects.js).
 */

/** A stretch the server asks for, as it says it in the render's reply. */
export interface EffectPass {
  name: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
  /** Seconds from the stretch's start to its first frame. */
  at: number;
  /** See-through: each frame goes back as its colours, then how solid each pixel is in grey. */
  clear: boolean;
}

/** Bytes that go back at once: a few frames, so nothing waits long and little is held. */
const BATCH = 48_000_000;

/** A frame's colours and, in `clear`, its alpha as grey, at `at` in `out`. */
export const packFrame = (rgba: Uint8ClampedArray, out: Uint8Array, at: number, clear: boolean) => {
  out.set(rgba, at);
  const size = rgba.length;
  if (!clear) {
    // Nothing is behind V1: where it went clear it is black.
    for (let i = 0; i < size; i += 4) {
      const a = rgba[i + 3];
      if (a === 255) continue;
      out[at + i] = (rgba[i] * a) / 255;
      out[at + i + 1] = (rgba[i + 1] * a) / 255;
      out[at + i + 2] = (rgba[i + 2] * a) / 255;
      out[at + i + 3] = 255;
    }
    return;
  }
  const grey = at + size;
  for (let i = 0; i < size; i += 4) {
    const a = rgba[i + 3];
    out[grey + i] = out[grey + i + 1] = out[grey + i + 2] = a;
    out[at + i + 3] = out[grey + i + 3] = 255;
  }
};

/** Lets the window do what waits (a click, a line of the export's progress) between two frames. A timer would wait a whole second once the window is covered. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** What is drawn on a stretch: a clip's masks, then effects, each with its clock at the stretch's start. */
export interface Drawn {
  effects: Effect[];
  from: number;
  masks?: PathMask[];
  masksFrom?: number;
  /** Behind V1 where its masks let nothing through. */
  bg?: V1Backdrop;
}

/** The picture behind, read before the first frame is drawn. */
const backdropReady = (src: string) =>
  new Promise<void>((resolve, reject) => {
    if (backdropPicture(src, resolve)) resolve();
    setTimeout(() => reject(new Error('The picture behind the video could not be read.')), 20_000);
  });

/** Takes the frames of `pass`, draws on each and sends them back. */
export const drawPass = async (job: string, pass: EffectPass, { effects, from, masks, masksFrom = 0, bg }: Drawn, { signal, onFrame }: { signal: AbortSignal; onFrame?: (share: number) => void }) => {
  const url = `${API_BASE}/video-export/${encodeURIComponent(job)}/effects/${encodeURIComponent(pass.name)}`;
  const pic = makeCanvas(pass.width, pass.height);
  if (!pic) throw new Error('The effects could not be drawn here.');
  const size = pass.width * pass.height * 4;
  const back = size * (pass.clear ? 2 : 1);
  const perBatch = Math.max(1, Math.floor(BATCH / back));
  if (bg?.image) await backdropReady(bg.image);
  const reply = await fetch(url, { signal, cache: 'no-store' });
  if (!reply.ok || !reply.body) throw new Error('The video could not be read for its effects.');
  const reader = reply.body.getReader();
  const frame = new Uint8ClampedArray(size);
  const image = new ImageData(frame, pass.width, pass.height);
  const errors = new Set<string>();
  let filled = 0;
  let done = 0;
  let batch = new Uint8Array(back * Math.min(perBatch, pass.frames));
  let held = 0;
  /** The batch before on its way: the next is drawn meanwhile. */
  let sending: Promise<unknown> = Promise.resolve();
  const send = async (body: Uint8Array<ArrayBuffer>) => {
    const answer = await fetch(url, { method: 'PUT', body, signal, headers: { 'Content-Type': 'application/octet-stream' } });
    if (!answer.ok) throw new Error('The frames with their effects could not be put in the MP4.');
  };
  const drawn = async () => {
    pic.ctx.putImageData(image, 0, 0);
    // The frame ffmpeg gives is the nearest to its moment: half a frame on, a mask that steps with the frames is on that one's.
    if (masks) drawMasks(pic, masks, masksFrom + pass.at + (done + 0.48) / pass.fps);
    drawEffects(pic, effects, from + pass.at + done / pass.fps, errors);
    if (masks) drawBehind(pic, bg);
    if (errors.size) throw new Error([...errors][0]);
    packFrame(pic.ctx.getImageData(0, 0, pass.width, pass.height).data, batch, held * back, pass.clear);
    held++;
    done++;
    onFrame?.(done / pass.frames);
    if (held < perBatch && done < pass.frames) return;
    const full = batch.subarray(0, held * back);
    await sending;
    sending = send(full);
    // Told of only where it is waited for.
    sending.catch(() => undefined);
    batch = new Uint8Array(back * Math.min(perBatch, Math.max(1, pass.frames - done)));
    held = 0;
  };
  for (;;) {
    const { value, done: over } = await reader.read();
    if (over) break;
    for (let at = 0; at < value.length; ) {
      const take = Math.min(size - filled, value.length - at);
      frame.set(value.subarray(at, at + take), filled);
      filled += take;
      at += take;
      if (filled < size) continue;
      filled = 0;
      await drawn();
      await breathe();
    }
  }
  await sending;
  if (done !== pass.frames) throw new Error(`The video stopped after ${done} of ${pass.frames} frames while its effects were drawn.`);
};

import { holeRamp, type PersonMask } from './personCutout';
import { PERSON_EDGE, PERSON_GROW } from './personLook';

/*
 * The person's cuts of a stretch as one small video for the MP4's maker: a
 * grey picture per frame, white where the person is, written as VP8 in an IVF
 * file (a header and the frames, which ffmpeg reads as it is). A minute of it
 * is a few megabytes; as pictures it would be hundreds.
 */

/** Frames of an IVF file put together, `fps` as a fraction of a thousand. */
export const ivfFile = (width: number, height: number, fps: number, frames: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(32 + frames.reduce((sum, f) => sum + 12 + f.length, 0));
  const view = new DataView(out.buffer);
  out.set([0x44, 0x4b, 0x49, 0x46]); // DKIF
  view.setUint16(6, 32, true);
  out.set([0x56, 0x50, 0x38, 0x30], 8); // VP80
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  view.setUint32(16, Math.round(fps * 1000), true);
  view.setUint32(20, 1000, true);
  view.setUint32(24, frames.length, true);
  let at = 32;
  frames.forEach((frame, n) => {
    view.setUint32(at, frame.length, true);
    view.setUint32(at + 4, n, true);
    out.set(frame, at + 12);
    at += 12 + frame.length;
  });
  return out;
};

/** One cut as the brightness of a video frame, 0 to 255, its edge as soft as the preview draws it; no colour. */
export const maskFrame = (mask: PersonMask | null, width: number, height: number): Uint8Array<ArrayBuffer> => {
  const half = Math.ceil(width / 2) * Math.ceil(height / 2);
  const data = new Uint8Array(width * height + half * 2).fill(128, width * height);
  if (!mask) return data;
  const { lo, hi } = holeRamp(PERSON_EDGE, PERSON_GROW);
  const ramp = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    const k = Math.min(1, Math.max(0, (v / 255 - lo) / Math.max(1e-3, hi - lo)));
    ramp[v] = Math.round(k * k * (3 - 2 * k) * 255);
  }
  for (let y = 0; y < height; y++) {
    const row = Math.min(mask.height - 1, Math.floor((y * mask.height) / height)) * mask.width;
    for (let x = 0; x < width; x++) data[y * width + x] = ramp[mask.data[row + Math.min(mask.width - 1, Math.floor((x * mask.width) / width))]];
  }
  return data;
};

/**
 * `count` frames at `fps`, frame n's cut from `maskAt(n)`, as an IVF file.
 * Throws where this browser cannot make video (WebCodecs).
 */
export const maskVideo = async (count: number, fps: number, size: { width: number; height: number }, maskAt: (n: number) => Promise<PersonMask | null>, { signal, onFrame }: { signal?: AbortSignal; onFrame?: () => void } = {}): Promise<Blob> => {
  if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot make the cut-out video.');
  const k = Math.min(1, 640 / Math.max(size.width, size.height));
  const width = Math.max(16, Math.round((size.width * k) / 2) * 2);
  const height = Math.max(16, Math.round((size.height * k) / 2) * 2);
  const frames: Uint8Array[] = [];
  let failed: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      frames.push(bytes);
    },
    error: (err) => {
      failed = err;
    },
  });
  try {
    encoder.configure({ codec: 'vp8', width, height, framerate: fps, bitrate: 2_500_000, latencyMode: 'realtime' });
    for (let n = 0; n < count; n++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      if (failed) throw failed;
      const mask = await maskAt(n);
      const frame = new VideoFrame(maskFrame(mask, width, height), { format: 'I420', codedWidth: width, codedHeight: height, timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: n % 60 === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
      onFrame?.();
    }
    await encoder.flush();
    if (failed) throw failed;
    // A frame the encoder left out would put every later cut a frame early.
    if (frames.length !== count) throw new Error('The cut-out video lost frames.');
    return new Blob([ivfFile(width, height, fps, frames)], { type: 'video/x-ivf' });
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
};

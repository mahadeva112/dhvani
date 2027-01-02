import { findFaces } from './faceFinder';
import { openHiddenVideo, seekVideo } from './personCutout';
import { HOP, overSeam, peopleIn, seamOf, sureFaces, type Pixels } from './agentShots.ts';
import type { FaceBox } from './textPlace';
import { centreAt, cropOrigin, cropSize, type VideoFrame } from './videoFrame';
import { isStreamedAudio, type WaveAudio } from './waveform.ts';

/*
 * The reading behind services/agentShots.ts: a few frames of each shot as the
 * MP4's frame shows them, with the faces in them, and the original's loudness.
 * All on this computer.
 */

/** A frame is looked at this large, on its long side. */
const SIDE = 640;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface ShotSeen {
  people: number;
  faces: { x: number; y: number; w: number; h: number }[];
  /** Two pictures, one over the other: where they meet, as a share of the height, and the caption look that sits just over it. */
  split?: { at: number; captionLook: { place: 'top'; margin: number } | null };
}

/** What `shots` of a video show (seconds of its file), each looked at near its start, middle and end. */
export const seeShots = async (video: Blob, shots: { from: number; to: number; at: number }[], frame: VideoFrame): Promise<ShotSeen[]> => {
  const url = URL.createObjectURL(video);
  const v = await openHiddenVideo(url).catch((err) => {
    URL.revokeObjectURL(url);
    throw err;
  });
  try {
    const size = { width: v.videoWidth, height: v.videoHeight };
    const crop = cropSize(size, frame.ratio);
    const k = Math.min(1, SIDE / Math.max(crop.width, crop.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(crop.width * k), height: Math.round(crop.height * k) });
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const out: ShotSeen[] = [];
    for (const { from, to, at } of shots) {
      const frames: Pixels[] = [];
      const faces: FaceBox[][] = [];
      for (const share of to - from < 1 ? [0.5] : [0.15, 0.5, 0.85]) {
        const into = (to - from) * share;
        await seekVideo(v, from + into);
        const { left, top } = cropOrigin(size, crop, centreAt(frame, at + into));
        ctx.drawImage(v, left, top, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
        frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        faces.push(await findFaces(canvas));
      }
      const seam = seamOf(frames, faces);
      const sure = faces.map(sureFaces);
      const clearest = sure.reduce((best, list) => (list.length > best.length ? list : best), sure[0]);
      out.push({
        people: peopleIn(faces),
        faces: clearest.map(({ x, y, w, h }) => ({ x: r3(x), y: r3(y), w: r3(w), h: r3(h) })),
        ...(seam !== null && { split: { at: seam, captionLook: overSeam(seam) } }),
      });
    }
    return out;
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
};

/** The loudness of a sound in dB, one level each HOP; null when its samples cannot be read. */
export const levelsOf = async (audio: WaveAudio): Promise<Float32Array | null> => {
  const file = isStreamedAudio(audio) ? audio.samples : null;
  if (isStreamedAudio(audio) && !file) return null;
  const rate = file ? file.sampleRate : (audio as AudioBuffer).sampleRate;
  const hop = Math.round(rate * HOP);
  const levels = new Float32Array(Math.floor((audio.duration * rate) / hop));
  const block = 1000;
  for (let first = 0; first < levels.length; first += block) {
    const count = Math.min(block, levels.length - first);
    const from = first * hop;
    const chans = file
      ? await file.read(from, from + count * hop)
      : Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, ch) => (audio as AudioBuffer).getChannelData(ch).subarray(from, from + count * hop));
    for (let n = 0; n < count; n++) {
      let sum = 0;
      for (const data of chans) for (let i = n * hop; i < (n + 1) * hop; i++) sum += (data[i] ?? 0) ** 2;
      levels[first + n] = 10 * Math.log10(sum / (hop * chans.length) + 1e-10);
    }
    // A long sound leaves the page its turn.
    if (!file) await new Promise((done) => setTimeout(done, 0));
  }
  return levels;
};

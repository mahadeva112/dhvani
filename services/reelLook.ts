import { playFile } from './playFile';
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
  /** Its picture could not be read here: nobody knows who is in it. */
  unread?: true;
  faces: { x: number; y: number; w: number; h: number }[];
  /** Two pictures, one over the other: where they meet, as a share of the height, and the caption look that sits just over it. */
  split?: { at: number; captionLook: { place: 'top'; margin: number } | null };
}

/** A frame that does not come by then is not coming: the file is damaged there. */
const FRAME_MS = 15_000;
/** The face finder itself does not work here. */
class NoFaces extends Error {}
/** So many shots in a row that cannot be read, and the rest is not tried. */
const GIVE_UP = 4;

/**
 * Looks at `shots` of a video (seconds of its file), each near its start,
 * middle and end, and tells what each shows as soon as it is seen. It stops
 * between two frames when `wanted` says nobody asks any more. A shot whose
 * picture cannot be read is told as `unread`, and the video opened afresh.
 */
export const seeShots = async <S extends { from: number; to: number; at: number }>(video: Blob, shots: S[], frame: VideoFrame, onSeen: (shot: S, seen: ShotSeen) => void, wanted: () => boolean): Promise<void> => {
  const url = URL.createObjectURL(playFile(video));
  let open: HTMLVideoElement | null = null;
  const close = () => {
    open?.removeAttribute('src');
    open?.load();
    open = null;
  };
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const seeShot = async ({ from, to, at }: S): Promise<ShotSeen | null> => {
    const v = (open ??= await openHiddenVideo(url));
    const size = { width: v.videoWidth, height: v.videoHeight };
    const crop = cropSize(size, frame.ratio);
    const k = Math.min(1, SIDE / Math.max(crop.width, crop.height));
    canvas.width = Math.round(crop.width * k);
    canvas.height = Math.round(crop.height * k);
    const frames: Pixels[] = [];
    const faces: FaceBox[][] = [];
    for (const share of to - from < 1 ? [0.5] : [0.15, 0.5, 0.85]) {
      if (!wanted()) return null;
      const into = (to - from) * share;
      await Promise.race([seekVideo(v, from + into), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The picture did not come.')), FRAME_MS))]);
      const { left, top } = cropOrigin(size, crop, centreAt(frame, at + into));
      ctx.drawImage(v, left, top, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
      frames.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      faces.push(await findFaces(canvas).catch((err) => {
        throw new NoFaces(`Faces could not be looked for here: ${err instanceof Error ? err.message : String(err)}`);
      }));
    }
    const seam = seamOf(frames, faces);
    const sure = faces.map(sureFaces);
    const clearest = sure.reduce((best, list) => (list.length > best.length ? list : best), sure[0]);
    return {
      people: peopleIn(faces),
      faces: clearest.map(({ x, y, w, h }) => ({ x: r3(x), y: r3(y), w: r3(w), h: r3(h) })),
      ...(seam !== null && { split: { at: seam, captionLook: overSeam(seam) } }),
    };
  };
  try {
    // The first must open: a video this computer cannot show at all is an error, not so many unread shots.
    open = await openHiddenVideo(url);
    let failed = 0;
    for (const shot of shots) {
      const seen = failed >= GIVE_UP ? undefined : await seeShot(shot).catch((err) => {
            // Nobody knows who is in any shot then: that is an error, not a picture that could not be read.
            if (err instanceof NoFaces) throw err;
            return undefined;
          });
      if (seen === null) return;
      failed = seen ? 0 : failed + 1;
      // A late answer to the seek that failed must not pass for the next one's.
      if (!seen) close();
      onSeen(shot, seen ?? { people: 0, faces: [], unread: true });
    }
  } finally {
    close();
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

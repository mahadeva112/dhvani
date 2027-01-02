import { playFile } from './playFile.ts';
import { makeFollow, MOST_CORNERS, MOST_FRAMES, type Follow, type Found } from './follow.ts';
import { onFrame, onPicture, type Lay } from './followPlace.ts';
import { FrameReader } from './frameReader.ts';
import { frameAt } from './personMasks.ts';
import { openHiddenVideo, readFps } from './personCutout.ts';
import type { Gray } from './spotTrack.ts';
import { ThingTracker } from './thingTrack.ts';
import { CornerTracks, cameraOf, sheetIn, sheetSeen, type SceneWay } from './cameraTrack.ts';

/*
 * Runs the tracker (services/thingTrack.ts) over a video: every frame while a
 * text shows, from the frame its thing was picked on to the end and then back
 * to the start, read off screen on this computer. What comes out is a path
 * (services/follow.ts), one place for each frame of the video.
 */

export interface FollowJob {
  /** The video's file, or its address. */
  source: { url: string } | { file: Blob };
  /** The stretch and the moment its box was drawn at, on the owner's clock (seconds). */
  start: number;
  end: number;
  at: number;
  /** The moment of the file shown at a time of that clock; null where there is no picture. */
  moment: (t: number) => number | null;
  /** How fast the file plays there (1 as shot). */
  speed?: number;
  /** The box round the thing: its middle and size, shares of the frame, or without `lay` of the file's picture. */
  box: { x: number; y: number; w: number; h: number };
  /** Where the picture lies in the frame, for an owner laid on the frame; without it the path is in the picture's own shares. */
  lay?: { at: (t: number) => Lay; aspect: number };
  view?: string;
  /** Not the thing in the box is followed but the camera: the box is a place in the scene, stood up there or laid on what is there. */
  scene?: SceneWay;
}

/** The longest shot a camera is worked out for: 40 seconds at 30 a second. */
const MOST_SCENE = 1200;

/** A thing's box is at least this many pixels on its short side where the video has them. */
const LEAST_BOX = 40;

const stopped = () => new DOMException('Stopped', 'AbortError');
/** Lets the window do what waits between two frames; a timer would wait a whole second once the window is covered. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** The path of the thing in `job`, or why there is none, in words. */
export const runFollow = async (job: FollowJob, { signal, onProgress }: { signal: AbortSignal; onProgress?: (share: number) => void }): Promise<{ follow: Follow; short?: true; /** In the scene, but nothing flat was found to lie on. */ stood?: true } | { why: string }> => {
  const made = 'file' in job.source ? URL.createObjectURL(playFile(job.source.file)) : null;
  const url = made ?? (job.source as { url: string }).url;
  let video: HTMLVideoElement | null = null;
  let reader: FrameReader | null = null;
  try {
    video = await openHiddenVideo(url);
    if (signal.aborted) throw stopped();
    const own = await readFps(video);
    const speed = job.speed && job.speed > 0 ? job.speed : 1;
    const fps = Math.min(60, own * speed);
    // The frames' own edges: the first is the one that shows at the start.
    const first = job.moment(job.start);
    let from = first === null || fps < own * speed - 1e-6 ? job.start : job.start + (frameAt(first, own) / own - first) / speed;
    let count = Math.max(1, Math.ceil((job.end - from) * fps - 1e-3));
    let ref = Math.min(count - 1, Math.max(0, Math.floor((job.at - from) * fps + 0.02)));

    // Longer than is kept (a mask over a whole talk): as much as can be, round the frame it was picked on.
    const most = job.scene ? MOST_SCENE : MOST_FRAMES;
    const short = count > most;
    if (short) {
      const skip = Math.min(count - most, Math.max(0, ref - Math.floor(most / 2)));
      from += skip / fps;
      ref -= skip;
      count = most;
    }

    const [vw, vh] = [video.videoWidth || 16, video.videoHeight || 9];
    const middle = (n: number) => from + (n + 0.5) / fps;
    // The box on the video's own picture, whatever size and place that has in the frame.
    const laid = job.lay?.at(middle(ref));
    const picked = laid ? { ...onPicture(laid, job.lay!.aspect, job.box.x, job.box.y), w: (job.box.w * job.lay!.aspect) / laid.w, h: job.box.h / laid.h } : { ...job.box };
    if (picked.x <= 0 || picked.y <= 0 || picked.x >= 1 || picked.y >= 1) return { why: 'The box is off the video: draw it on the picture.' };
    const least = Math.max(1e-3, Math.min(picked.w * vw, picked.h * vh));
    const width = Math.round(job.scene ? Math.min(vw, 960) : Math.min(vw, Math.max(Math.min(640, vw), Math.min(1280, (vw * LEAST_BOX) / least))));
    const height = Math.max(2, Math.round((width * vh) / vw));
    reader = new FrameReader(url, own, width, height);
    const frameOf = (n: number) => {
      const m = job.moment(middle(n));
      return m === null ? null : frameAt(m, own);
    };
    const first0 = frameOf(ref);
    if (first0 === null) return { why: 'There is no picture at the playhead.' };
    const box = { x: picked.x * width - 0.5, y: picked.y * height - 0.5, w: picked.w * width, h: picked.h * height };
    let found: Found[] = new Array(count).fill(null);
    let done = 0;
    let stood = false;
    /** Goes through the frames `order` names, from the one the box was drawn on. */
    const go = async (order: number[]): Promise<boolean> => {
      // One picture of the file for each frame; held (a freeze) or empty ones are not read again.
      const steps = order.map((n) => ({ n, frame: frameOf(n) }));
      const list = steps.flatMap((s, k) => (s.frame !== null && s.frame !== steps[k - 1]?.frame ? [s.frame] : []));
      const pictures = reader!.frames(list, signal);
      let tracker: ThingTracker | null = null;
      let place: Found = null;
      for (const [k, { n, frame }] of steps.entries()) {
        if (frame === null) place = null;
        else if (frame !== steps[k - 1]?.frame) {
          const gray = (await pictures.next()).value as Gray;
          if (!tracker) {
            tracker = new ThingTracker(gray, box, count <= MOST_CORNERS);
            if (!tracker.holds) return false;
            const [w, h] = [picked.w / 2, picked.h / 2];
            place = { x: picked.x, y: picked.y, s: 1, r: 0, quad: [picked.x - w, picked.y - h, picked.x + w, picked.y - h, picked.x + w, picked.y + h, picked.x - w, picked.y + h] };
          } else {
            const p = tracker.next(gray);
            place = p.lost ? null : { x: (p.x + 0.5) / width, y: (p.y + 0.5) / height, s: p.s, r: p.r, ...(p.quad && { quad: p.quad.map((v, i) => (v + 0.5) / (i % 2 ? height : width)) }) };
          }
        }
        found[n] = place;
        onProgress?.(Math.min(1, ++done / (count + 1)));
        await breathe();
      }
      return true;
    };
    if (job.scene) {
      const steps = Array.from({ length: count }, (_, n) => frameOf(n));
      const pictures = reader.frames(steps.filter((s, k): s is number => s !== null && s !== steps[k - 1]), signal);
      const tracks = new CornerTracks(width, height);
      let gray: Gray | null = null;
      for (const [n, frame] of steps.entries()) {
        if (frame === null) gray = null;
        else if (frame !== steps[n - 1]) gray = (await pictures.next()).value as Gray;
        tracks.next(gray);
        onProgress?.((0.8 * (n + 1)) / count);
        await breathe();
        if (signal.aborted) throw stopped();
      }
      const solved = await cameraOf(
        tracks,
        count,
        ref,
        async () => {
          await breathe();
          if (signal.aborted) throw stopped();
        },
        (share) => onProgress?.(0.8 + 0.2 * share)
      );
      if ('why' in solved) return solved;
      const put = sheetIn(solved, picked, vw / vh, job.scene);
      if (!put) return { why: 'There is too little to go by where the box was drawn: draw it on something with some detail.' };
      stood = put.way !== job.scene;
      found = sheetSeen(solved, put.sheet, vw / vh);
      if (!found[ref]) return { why: 'That place could not be told: draw the box somewhere else.' };
    }
    const onward = Array.from({ length: count - ref }, (_, k) => ref + k);
    if (!job.scene && !(await go(onward))) return { why: 'There is nothing to hold on to there: draw the box round a part with some detail (an edge, a logo, a face), not a plain wall or sky.' };
    if (!job.scene && ref > 0) await go(Array.from({ length: ref + 1 }, (_, k) => ref - k));

    const aspect = job.lay?.aspect ?? vw / vh;
    const placed = job.lay
      ? found.map((p, n) => {
          if (!p) return null;
          const lay = job.lay!.at(middle(n));
          return { ...onFrame(lay, aspect, p.x, p.y), s: p.s * lay.h, r: p.r + (lay.r * Math.PI) / 180, ...(p.quad && { quad: [0, 1, 2, 3].flatMap((k) => (({ x, y }) => [x, y])(onFrame(lay, aspect, p.quad![k * 2], p.quad![k * 2 + 1]))) }) };
        })
      : found;
    const size = placed[ref]!.s;
    // On a floor or a wall the text leans as that does from the start: its corners there are the sheet's own.
    const lies = job.scene === 'lie' && !stood && placed[ref]!.quad;
    const follow = makeFollow(
      placed.map((p) => p && { ...p, s: p.s / size }),
      { fps, from: Math.round(from * 1e5) / 1e5, ref, aspect, box: { w: job.box.w, h: job.box.h }, ...(job.view && { view: job.view }), ...(job.scene && { flat: true, turn: true, scene: true, ...(lies && { corners: lies.map((v) => Math.round(v * 1e5) / 1e5) }) }) }
    );
    return follow ? { follow, ...(short && { short }), ...(stood && { stood }) } : { why: 'It was lost straight away: draw the box a little bigger, or on a frame where the thing is sharp.' };
  } finally {
    reader?.close();
    video?.removeAttribute('src');
    video?.load();
    if (made) URL.revokeObjectURL(made);
  }
};

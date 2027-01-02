import { playFile } from './playFile.ts';
import { findFaces } from './faceFinder';
import { cutPerson, loadPersonCutout } from './personCutout';
import type { SeenFile } from './story';
import { fixedMarks, gridOf, lightAndDetail, stillWords, wordCells, type FrameRead } from './textPlace';
import { clipTransform, insertAt, insertFileTime, mediaKey, transformAt, keyBase, videoInsertEnd, type VideoInsert } from './videoEdit';
import type { TextItem } from './textOverlay';

/*
 * The frames under a story's texts, read on this computer for
 * services/textPlace.ts: who is in them and where their faces are, how light
 * and how busy each part is, and where the footage has a logo of its own.
 */

/** The frame read, on its long side. */
const SIDE = 640;
/** How often a long shot under a text is looked at, and how many looks one text gets. */
const EVERY = 0.7;
const MOST = 12;

/** The moments of a text to look at: early and late in each shot under it, and in between on a long one. */
export const momentsUnder = (item: Pick<TextItem, 'start' | 'end'>, clips: VideoInsert[]): number[] => {
  const cuts = [...new Set(clips.flatMap((c) => [c.start, videoInsertEnd(c, Infinity)]))].filter((t) => t > item.start + 0.06 && t < item.end - 0.06).sort((a, b) => a - b);
  const edges = [item.start, ...cuts, item.end];
  const out = edges.slice(1).flatMap((end, i) => {
    const from = edges[i];
    const inset = Math.min(0.08, (end - from) / 4);
    const n = Math.max(1, Math.min(6, Math.round((end - from) / EVERY) + 1));
    return Array.from({ length: n }, (_, k) => (n === 1 ? (from + end) / 2 : from + inset + ((end - from - inset * 2) * k) / (n - 1)));
  });
  // Too many: every so many of them, the shots all still there as far as they go.
  return out.length <= MOST ? out : Array.from({ length: MOST }, (_, k) => out[Math.round((k * (out.length - 1)) / (MOST - 1))]);
};

const openVideo = async (file: File, signal: AbortSignal) => {
  const url = URL.createObjectURL(playFile(file));
  const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', playsInline: true, src: url });
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const end = (then: () => void) => () => {
        clearTimeout(timer);
        video.removeEventListener(event, ok);
        video.removeEventListener('error', bad);
        signal.removeEventListener('abort', bad);
        then();
      };
      const ok = end(resolve);
      const bad = end(() => reject(signal.aborted ? signal.reason : new Error('A frame of the footage could not be read.')));
      const timer = setTimeout(bad, 10_000);
      video.addEventListener(event, ok);
      video.addEventListener('error', bad);
      signal.addEventListener('abort', bad);
    });
  const close = () => {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  };
  try {
    if (video.readyState < 1) await once('loadedmetadata');
  } catch (err) {
    close();
    throw err;
  }
  return {
    video,
    seek: async (t: number) => {
      signal.throwIfAborted();
      const at = Math.max(0, Math.min(t, video.duration - 0.04));
      if (Math.abs(video.currentTime - at) > 0.001 || video.readyState < 2) {
        const there = once('seeked');
        video.currentTime = at;
        await there;
      }
    },
    close,
  };
};

const canvasOf = (width: number, height: number) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
};
const greyOf = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
  const { data } = ctx.getImageData(0, 0, width, height);
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
  return out;
};

/** The logo in a file, as a small picture of it (white where it is), from the stills Story took all over it. */
const logoOf = async (seen: SeenFile | undefined): Promise<HTMLCanvasElement | null> => {
  if (!seen || seen.looks.length < 4 || !(seen.width > 0 && seen.height > 0)) return null;
  const k = 256 / Math.max(seen.width, seen.height);
  const [w, h] = [Math.max(16, Math.round(seen.width * k)), Math.max(16, Math.round(seen.height * k))];
  const { canvas, ctx } = canvasOf(w, h);
  const greys: Float32Array[] = [];
  for (const look of seen.looks.slice(0, 40)) {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${look.still}`;
    if (!(await img.decode().then(() => true, () => false))) continue;
    ctx.drawImage(img, 0, 0, w, h);
    greys.push(greyOf(ctx, w, h));
  }
  const marks = fixedMarks(greys, w, h);
  if (!marks) return null;
  const picture = ctx.createImageData(w, h);
  for (let i = 0; i < marks.length; i++) picture.data.set([255, 255, 255, marks[i] ? 255 : 0], i * 4);
  ctx.putImageData(picture, 0, 0);
  return canvas;
};
const logos = new WeakMap<SeenFile, Promise<HTMLCanvasElement | null>>();

/**
 * The frames under each text of the film, as they lie in its picture. A text
 * whose frames cannot be read has none, and stays where its design puts it.
 */
export const readUnder = async (
  texts: Pick<TextItem, 'id' | 'start' | 'end'>[],
  clips: VideoInsert[],
  seen: SeenFile[],
  aspect: number,
  { signal, onProgress }: { signal: AbortSignal; onProgress?: (share: number) => void }
): Promise<Map<string, FrameRead[]>> => {
  const out = new Map<string, FrameRead[]>(texts.map((t) => [t.id, []]));
  const { cols, rows } = gridOf(aspect);
  const [width, height] = aspect < 1 ? [Math.round(SIDE * aspect), SIDE] : [SIDE, Math.round(SIDE / aspect)];
  const { canvas, ctx } = canvasOf(width, height);
  const small = canvasOf(cols * 4, rows * 4);
  const segmenter = await loadPersonCutout().catch(() => null);
  // File by file and forwards in each: a video goes back and forth far slower.
  const jobs = texts.flatMap((t) => momentsUnder(t, clips).flatMap((at) => {
    const clip = insertAt(clips, at, Infinity);
    return clip && !clip.still ? [{ id: t.id, at, clip, time: insertFileTime(clip, at) }] : [];
  }));
  const files = new Map<File, typeof jobs>();
  for (const j of jobs) files.set(j.clip.file, [...(files.get(j.clip.file) ?? []), j]);
  let done = 0;
  const shots = new Map<string, FrameRead[]>();
  for (const [file, list] of files) {
    const known = seen.find((f) => f.key === mediaKey(file));
    if (known && !logos.has(known)) logos.set(known, logoOf(known).catch(() => null));
    const logo = known ? await logos.get(known)! : null;
    let film: Awaited<ReturnType<typeof openVideo>> | null = null;
    try {
      film = await openVideo(file, signal);
      for (const { id, at, clip, time } of list.sort((a, b) => a.time - b.time)) {
        await film.seek(time);
        const move = transformAt(clipTransform(clip), clip.keys, at - keyBase(clip));
        /** Drawn as the film shows it: whole inside the frame, then zoomed, moved and turned. */
        const lay = (to: CanvasRenderingContext2D, what: CanvasImageSource, w: number, h: number) => {
          const [W, H] = [to.canvas.width, to.canvas.height];
          const fit = Math.min(W / w, H / h);
          to.save();
          to.translate(W * (0.5 + move.x), H * (0.5 + move.y));
          to.rotate((move.rotation * Math.PI) / 180);
          to.scale(move.zoom, move.zoom);
          to.drawImage(what, (-w * fit) / 2, (-h * fit) / 2, w * fit, h * fit);
          to.restore();
        };
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        const { videoWidth: vw, videoHeight: vh } = film.video;
        lay(ctx, film.video, vw, vh);
        small.ctx.drawImage(canvas, 0, 0, cols * 4, rows * 4);
        const read: FrameRead = { cols, rows, faces: await findFaces(canvas).catch(() => []), body: new Float32Array(cols * rows), marks: new Float32Array(cols * rows), words: wordCells(greyOf(ctx, width, height), width, height, cols, rows), ...lightAndDetail(greyOf(small.ctx, cols * 4, rows * 4), cols * 4, rows * 4, cols, rows) };
        const person = segmenter && cutPerson(segmenter, canvas, width, height, false);
        if (person) for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) read.body[y * cols + x] = person.data[Math.floor(((y + 0.5) / rows) * person.height) * person.width + Math.floor(((x + 0.5) / cols) * person.width)] / 255;
        if (logo) {
          small.ctx.fillStyle = '#000000';
          small.ctx.fillRect(0, 0, cols * 4, rows * 4);
          lay(small.ctx, logo, logo.width, logo.height);
          const lit = small.ctx.getImageData(0, 0, cols * 4, rows * 4).data;
          // With room round it: words that touch a logo read as part of it.
          for (let y = 0; y < rows * 4; y++)
            for (let x = 0; x < cols * 4; x++)
              if (lit[(y * cols * 4 + x) * 4] > 90)
                for (let dy = -1; dy <= 1; dy++)
                  for (let dx = -2; dx <= 2; dx++) {
                    const [cx, cy] = [(x >> 2) + dx, (y >> 2) + dy];
                    if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) read.marks[cy * cols + cx] = 1;
                  }
        }
        out.get(id)!.push(read);
        const shot = `${id}|${clip.id}`;
        shots.set(shot, [...(shots.get(shot) ?? []), read]);
        onProgress?.(++done / jobs.length);
        // The page stays alive between frames.
        await new Promise((r) => setTimeout(r));
      }
    } catch (err) {
      signal.throwIfAborted();
      console.warn('The texts of a story could not be placed by a file’s picture:', err);
    } finally {
      film?.close();
    }
  }
  shots.forEach((frames) => stillWords(frames));
  return out;
};

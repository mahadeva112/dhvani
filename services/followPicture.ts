import { ownSize, playFile } from './playFile.ts';
import { rampSource, rampSteps } from '../server/lib/clipFx.js';
import type { FollowJob } from './followRun.ts';
import { layClip, layV1, onPicture, viewKey, type Lay } from './followPlace.ts';
import { openHiddenVideo } from './personCutout.ts';
import { clipTransform, insertLayers, keyBase, mediaKey, transformAt, videoInsertEnd, type ClipKeys, type ClipTransform, type InsertLayer, type VideoInsert, type VideoTracks } from './videoEdit.ts';
import type { VideoFrame } from './videoFrame.ts';

/*
 * Which picture a thing on the frame is in: the top clip that covers it at
 * that moment, or V1 under them all, and how that picture plays and lies.
 */

export interface OnScreen {
  clips: VideoInsert[];
  limit: number;
  tracks?: VideoTracks | null;
  /** V1: its file, its picture's size, what of it shows at a time, and how it lies in the frame. */
  v1: { source: FollowJob['source']; size: { width: number; height: number } | null; moment: (t: number) => number | null; frame: VideoFrame; move: ClipTransform; keys: ClipKeys | null; off?: boolean };
  /** The frame's width ÷ height. */
  aspect: number;
}

type Size = { width: number; height: number };
const sizes = new Map<string, Promise<Size | null>>();
/** A clip's (or a picture's) own size, read once; null when it cannot be read. */
export const pictureSize = (file: File): Promise<Size | null> => {
  const key = mediaKey(file);
  let known = sizes.get(key);
  if (!known) {
    known = (async () => {
      if (file.type.startsWith('image/')) {
        const picture = await createImageBitmap(file).catch(() => null);
        const size = picture && { width: picture.width, height: picture.height };
        picture?.close();
        return size;
      }
      const url = URL.createObjectURL(playFile(file));
      try {
        const v = await openHiddenVideo(url);
        const size = v.videoWidth ? ownSize(file, { width: v.videoWidth, height: v.videoHeight }) : null;
        v.removeAttribute('src');
        v.load();
        return size;
      } catch {
        return null;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    sizes.set(key, known);
  }
  return known;
};

/** The moment of its file a layer shows at a time of the timeline; null when it is not on. */
export const layerMoment = (layer: Pick<InsertLayer, 'start' | 'end' | 'from' | 'speed' | 'freeze' | 'ramp'>) => {
  const steps = layer.ramp ? rampSteps(layer.ramp, Math.max(0.01, layer.end - layer.start)) : null;
  return (t: number): number | null => (t < layer.start || t >= layer.end ? null : layer.from + (layer.freeze ? 0 : steps ? rampSource(steps, t - layer.start) : (t - layer.start) * layer.speed));
};

const v1View = ({ v1 }: OnScreen) => `v1:${viewKey(v1.frame, v1.move.zoom, v1.move.x, v1.move.y, v1.move.rotation, v1.keys)}`;
const clipView = (c: Pick<VideoInsert, 'id' | 'transform' | 'keys'>) => `${c.id}:${viewKey(c.transform ?? null, c.keys ?? null)}`;
/** Whether the picture a path was found in still lies as it did then. */
export const sameView = (view: string | undefined, on: OnScreen): boolean => {
  if (!view) return true;
  if (view.startsWith('v1:')) return view === v1View(on);
  const clip = on.clips.find((c) => view.startsWith(`${c.id}:`));
  return Boolean(clip && view === clipView(clip));
};

/** The picture under a point of the frame at `t`, ready to be looked through; null where there is none that moves. `below`: only what is under that clip. */
export const pictureUnder = async (on: OnScreen, at: { x: number; y: number }, t: number, below?: string): Promise<Pick<FollowJob, 'source' | 'moment' | 'speed' | 'lay' | 'view'> | null> => {
  const layers = insertLayers(on.clips, on.limit, on.tracks).filter((l) => t >= l.start && t < l.end && l.still !== 'blur' && l.opacity > 0.4);
  const top = layers.find((l) => l.id === below)?.track ?? Infinity;
  for (const layer of [...layers].sort((a, b) => b.track - a.track || b.start - a.start)) {
    if (layer.track >= top) continue;
    const clip = on.clips.find((c) => c.id === layer.id);
    if (!clip || layer.still) continue;
    const size = await pictureSize(layer.file);
    if (!size) continue;
    const lay = (when: number): Lay => layClip(size, on.aspect, transformAt(layer.transform, layer.keys, when));
    const p = onPicture(lay(t), on.aspect, at.x, at.y);
    if (p.x < layer.crop.left || p.x > 1 - layer.crop.right || p.y < layer.crop.top || p.y > 1 - layer.crop.bottom) continue;
    return { source: { file: layer.file }, moment: layerMoment(layer), speed: layer.ramp || layer.freeze ? 1 : layer.speed, lay: { at: lay, aspect: on.aspect }, view: clipView(clip) };
  }
  const { v1 } = on;
  if (v1.off || !v1.size || v1.moment(t) === null) return null;
  return { source: v1.source, moment: v1.moment, speed: 1, lay: { at: (when) => layV1(v1.size!, v1.frame, transformAt(v1.move, v1.keys, when), when), aspect: on.aspect }, view: v1View(on) };
};

/** `picture`'s times said on a clock that starts at `start` of the timeline (a text's own). */
export const onClock = (picture: NonNullable<Awaited<ReturnType<typeof pictureUnder>>>, start: number): typeof picture => ({
  ...picture,
  moment: (t) => picture.moment(t + start),
  ...(picture.lay && { lay: { ...picture.lay, at: (t) => picture.lay!.at(t + start) } }),
});

/** What to look for a mask's thing in: its own clip's picture, on the clip's keyframe clock. `box` is drawn on the frame at `t` of the timeline. */
export const maskJob = async (clip: VideoInsert, limit: number, aspect: number, box: FollowJob['box'], t: number): Promise<FollowJob | null> => {
  const layer = insertLayers([clip], limit).find((l) => l.id === clip.id);
  const size = await pictureSize(clip.file);
  if (!layer || !size || layer.still || layer.freeze) return null;
  const base = keyBase(clip);
  const lay = layClip(size, aspect, transformAt(clipTransform(clip), clip.keys, t - base));
  const moment = layerMoment(layer);
  return {
    source: { file: clip.file },
    moment: (at) => moment(at + base),
    speed: layer.ramp ? 1 : layer.speed,
    start: clip.start - base,
    end: videoInsertEnd(clip, limit) - base,
    at: t - base,
    box: { ...onPicture(lay, aspect, box.x, box.y), w: (box.w * aspect) / lay.w, h: box.h / lay.h },
  };
};

/** The same for a mask on a stretch of V1, whose own clock is at `from` where the stretch starts. */
export const v1MaskJob = (on: OnScreen, stretch: { start: number; end: number; from: number }, box: FollowJob['box'], t: number): FollowJob | null => {
  const { v1, aspect } = on;
  if (!v1.size || v1.off || v1.moment(t) === null) return null;
  const lay = layV1(v1.size, v1.frame, transformAt(v1.move, v1.keys, t), t);
  const by = stretch.start - stretch.from;
  return { source: v1.source, moment: (at) => v1.moment(at + by), start: stretch.from, end: stretch.end - by, at: t - by, box: { ...onPicture(lay, aspect, box.x, box.y), w: (box.w * aspect) / lay.w, h: box.h / lay.h } };
};

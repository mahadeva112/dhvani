import { ownSize, playFile } from './playFile.ts';
import type { DavinciInserts } from './davinciExport';
import { DEFAULT_CAPTION_STYLE } from './captionStyle';
import { floatWav } from './backgroundStems';
import { EFFECTS_PART, exportVideoMp4 } from './videoExport';
import { renderKey, renderParts, renderSpan, v1RenderKey, type ClipRender, type V1Parts, type V1Render } from './rendered';
import { insertFrom, insertLength, insertSpeed, type ClipTransform, type VideoInsert } from './videoEdit';
import { cleanRamp } from '../server/lib/clipFx.js';
import { openHiddenVideo, readFps } from './personCutout';
import { pictureSize } from './followPicture';
import type { V1Runs } from './v1Runs';
import type { NoiseClean } from './videoLooks';

/*
 * Render in place, made: the MP4's own maker on the one clip (or the one
 * stretch of V1), at the picture's own size up to 1080 lines, with no sound.
 */

const MOST_LINES = 1080;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const sized = ({ width: w, height: h }: { width: number; height: number }) => {
  const k = Math.min(1, MOST_LINES / Math.min(w, h));
  return { width: even(w * k), height: even(h * k) };
};
const pictureOf = (file: Blob) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(playFile(file));
    const done = () => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
    };
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      const size = ownSize(file, { width: v.videoWidth, height: v.videoHeight });
      done();
      if (size.width) resolve(size);
      else reject(new Error('This file has no picture.'));
    };
    v.onerror = () => {
      done();
      reject(new Error('This file cannot be read here.'));
    };
    v.src = url;
  });
/** Silence as long as the render: the maker wants a dub. */
const silence = (seconds: number) => floatWav([new Float32Array(Math.ceil(seconds * 8000))], 8000);

type Making = { signal: AbortSignal; onProgress: (share: number) => void };
/** The three steps as one share: cutting the person out is most of it where there is one. */
const shareOf = (onProgress: (share: number) => void) => {
  let cut = false;
  return (p: { phase: string; share: number }) => {
    if (p.phase === 'person') cut = true;
    // Effects are drawn in the first part of the making (services/videoExport.ts EFFECTS_PART).
    if (p.phase === 'effects') p = { phase: 'encode', share: p.share * EFFECTS_PART };
    onProgress(p.phase === 'person' ? p.share * 0.6 : p.phase === 'encode' ? (cut ? 0.62 : 0.05) + p.share * (cut ? 0.38 : 0.95) : cut ? 0.61 : 0.02);
  };
};
const base = { captions: [], words: [], style: DEFAULT_CAPTION_STYLE, burn: false, quality: 'high' as const, name: 'made', keepHere: true, autoDialogue: false };

/** One clip rendered. */
export const makeClipRender = async (given: VideoInsert, { signal, onProgress }: Making): Promise<ClipRender> => {
  const clip = renderParts(given);
  const span = renderSpan(clip);
  const key = renderKey(given);
  const plain: VideoInsert = {
    id: clip.id, file: clip.file, duration: clip.duration, start: 0, track: 2, from: span.from, length: span.length,
    ...(clip.speed && { speed: clip.speed }), ...(clip.ramp && { ramp: clip.ramp }), ...(clip.slow && { slow: clip.slow }), ...(clip.stabilise && { stabilise: true }), ...(clip.freeze && { freeze: true }), ...(clip.look && { look: clip.look }), ...(clip.effects && { effects: clip.effects, effectsFrom: clip.effectsFrom }),
  };
  const made = await exportVideoMp4({
    ...base, video: clip.file, videoName: clip.file.name, inserts: [plain], videoTracks: { v1Off: true }, insertLimit: span.length, dub: silence(span.length), trim: { start: 0, end: span.length },
    size: sized(await pictureOf(clip.file)), signal, onProgress: shareOf(onProgress),
  });
  return { file: new File([made.file!], `${clip.file.name.replace(/\.[^.]+$/, '')} (rendered).mp4`, { type: 'video/mp4' }), duration: span.length, key, from: span.from };
};

/** V1 rendered from `start` to `end`: its own effects, the looks on the person, its Smooth Cuts and transitions of both pictures. */
export const makeV1Render = async (video: Blob, name: string, start: number, end: number, parts: V1Parts & { runs: V1Runs | null; transform: ClipTransform | null }, { signal, onProgress }: Making): Promise<V1Render> => {
  const key = v1RenderKey(start, end, parts);
  const only = parts.looks.filter((l) => l.only || l.fx?.blur).map((l) => (l.only ? { ...l, noise: undefined } : { id: l.id, start: l.start, end: l.end, look: 'grade' as const, strength: l.strength, fx: { blur: l.fx!.blur } }));
  const made = await exportVideoMp4({
    ...base, video, videoName: name, runs: parts.runs, dub: silence(end), trim: { start, end }, looks: only, cutFx: parts.cutFx.filter((f) => f.kind === 'smooth' || f.kind === 'made'),
    transform: parts.transform?.fx?.length ? { zoom: 1, x: 0, y: 0, rotation: 0, fx: parts.transform.fx, ...(parts.transform.hdr && { hdr: parts.transform.hdr }) } : null,
    size: sized(await pictureOf(video)), signal, onProgress: shareOf(onProgress),
  });
  return { start, end, file: new File([made.file!], `${name.replace(/\.[^.]+$/, '')} (rendered).mp4`, { type: 'video/mp4' }), key };
};

/** A stretch of a video's file with each of its frames changed by `paint` (services/eraseRun.ts), as a video of its own with no sound. */
export const makePainted = async (video: Blob, name: string, { from: start, to: end, width, height, noise }: { from: number; to: number; width: number; height: number; noise?: NoiseClean }, paint: NonNullable<Parameters<typeof exportVideoMp4>[0]['paint']>, { signal, onProgress }: Making, as = 'cleaned'): Promise<File> => {
  // At the size the video's frames are stored at, 4K too: it takes the place of the video.
  const made = await exportVideoMp4({
    ...base, video, videoName: name, paint, dub: silence(end), trim: { start, end }, size: { width: even(width), height: even(height) }, signal, onProgress: shareOf(onProgress),
    ...(noise && { looks: [{ id: 'noise', start, end, look: 'grade' as const, strength: 0, noise }] }),
  });
  return new File([made.file!], `${name.replace(/\.[^.]+$/, '')} (${as}).mp4`, { type: 'video/mp4' });
};
/** A stretch of a video's file at another size, with no sound. */
export const makePlain = async (video: Blob, name: string, { from: start, to: end, width, height }: { from: number; to: number; width: number; height: number }, { signal, onProgress }: Making): Promise<File> => {
  const made = await exportVideoMp4({ ...base, video, videoName: name, dub: silence(end), trim: { start, end }, size: { width: even(width), height: even(height) }, signal, onProgress: shareOf(onProgress) });
  return new File([made.file!], name.replace(/\.[^.]+$/, '.mp4'), { type: 'video/mp4' });
};

/** Seconds more of a masked clip at each end, for a dissolve or a small trim in the other editor. */
const HANDLE = 1;
/**
 * A clip with its masks cut out of it, for an editor that does not know them
 * (DaVinci Resolve): its own picture at its own size, see-through outside
 * them, as ProRes 4444. What Dhvani draws on the picture itself (its effects,
 * look, green screen, speed) is in it; its size, place, crop, fades and timing
 * are not, so they can still be changed there. `from`: where the clip starts in it.
 */
export const makeMaskedClip = async (clip: VideoInsert, { signal, onProgress }: Making): Promise<{ file: File; from: number }> => {
  const size = await pictureSize(clip.file);
  if (!size) throw new Error(`${clip.file.name} cannot be read here.`);
  const speed = insertSpeed(clip);
  // Its ramp, its effects' clock or its one frame are its start's: just that stretch then.
  const whole = Boolean(clip.still || clip.freeze || cleanRamp(clip.ramp) || clip.effects?.length || clip.glitch);
  const lead = whole ? 0 : Math.min(HANDLE, insertFrom(clip) / speed);
  const length = lead + insertLength(clip) + (whole ? 0 : Math.max(0, Math.min(HANDLE, (clip.duration - insertFrom(clip)) / speed - insertLength(clip))));
  const { transform: _t, crop: _c, keys: _k, fadeIn: _i, fadeOut: _o, opacity: _a, dissolve: _d, dip: _p, wipe: _w, blend: _b, off: _f, track: _n, rendered: _r, takes: _s, nest: _e, compound: _m, ownColor: _q, ...own } = clip;
  let fps = 25;
  if (!clip.still) {
    const url = URL.createObjectURL(playFile(clip.file));
    try {
      const video = await openHiddenVideo(url);
      fps = await readFps(video);
      video.removeAttribute('src');
      video.load();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const seconds = Math.round(length * 1000) / 1000;
  const made = await exportVideoMp4({
    ...base, video: new Blob([]), videoName: 'none.mp4', nothingUnder: { fps, as: 'prores' }, videoTracks: { v1Off: true },
    inserts: [{ ...own, start: 0, track: 2, from: Math.max(0, insertFrom(clip) - lead * speed), length: seconds }], insertLimit: seconds,
    dub: silence(seconds + 0.2), trim: { start: 0, end: seconds }, size: { width: even(size.width), height: even(size.height) }, signal, onProgress: shareOf(onProgress),
  });
  return { file: new File([made.file!], 'masked.mov', { type: 'video/quicktime' }), from: lead };
};

/** What V1's masked stretches are made from. */
export interface V1Source {
  name: string;
  parts: V1Parts & { runs: V1Runs | null; transform: ClipTransform | null };
}
/** The files Resolve needs that are not there yet (clips and stretches of V1 with masks), made; `video` is V1's own. */
export const makeForDavinci = async (inserts: DavinciInserts, video: Blob | null, v1: V1Source | null, { signal, onStep }: { signal: AbortSignal; onStep: (text: string) => void }): Promise<DavinciInserts> => {
  const all = inserts.clips.filter((c) => c.masked || c.maskedV1).length;
  if (!all) return inserts;
  const files = [...inserts.files];
  const clips: DavinciInserts['clips'] = [];
  let n = 0;
  for (const { masked, maskedV1, ...clip } of inserts.clips) {
    if (!masked && !maskedV1) {
      clips.push(clip);
      continue;
    }
    n++;
    const making = { signal, onProgress: (share: number) => onStep(`Cutting out the masks: ${n} of ${all}, ${Math.round(share * 100)} %…`) };
    making.onProgress(0);
    if (masked) {
      const made = await makeMaskedClip(masked, making);
      files.push({ fileName: clip.file, blob: made.file, kind: 'video' });
      clips.push({ ...clip, from: made.from });
    } else if (maskedV1 && video && v1) {
      const made = await makeV1Render(video, v1.name, maskedV1.start, maskedV1.end, v1.parts, making);
      files.push({ fileName: clip.file, blob: made.file, kind: 'video' });
      clips.push(clip);
    }
  }
  return { ...inserts, files, clips };
};

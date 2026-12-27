import { DEFAULT_CAPTION_STYLE } from './captionStyle';
import { floatWav } from './backgroundStems';
import { EFFECTS_PART, exportVideoMp4 } from './videoExport';
import { renderKey, renderParts, renderSpan, v1RenderKey, type ClipRender, type V1Parts, type V1Render } from './rendered';
import type { ClipTransform, VideoInsert } from './videoEdit';
import type { V1Runs } from './v1Runs';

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
    const url = URL.createObjectURL(file);
    const done = () => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
    };
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      const size = { width: v.videoWidth, height: v.videoHeight };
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

/** V1 rendered from `start` to `end`: its own effects, the looks on the person and its Smooth Cuts. */
export const makeV1Render = async (video: Blob, name: string, start: number, end: number, parts: V1Parts & { runs: V1Runs | null; transform: ClipTransform | null }, { signal, onProgress }: Making): Promise<V1Render> => {
  const key = v1RenderKey(start, end, parts);
  const only = parts.looks.filter((l) => l.only || l.fx?.blur).map((l) => (l.only ? l : { id: l.id, start: l.start, end: l.end, look: 'grade' as const, strength: l.strength, fx: { blur: l.fx!.blur } }));
  const made = await exportVideoMp4({
    ...base, video, videoName: name, runs: parts.runs, dub: silence(end), trim: { start, end }, looks: only, cutFx: parts.cutFx.filter((f) => f.kind === 'smooth'),
    transform: parts.transform?.fx?.length ? { zoom: 1, x: 0, y: 0, rotation: 0, fx: parts.transform.fx, ...(parts.transform.hdr && { hdr: parts.transform.hdr }) } : null,
    size: sized(await pictureOf(video)), signal, onProgress: shareOf(onProgress),
  });
  return { start, end, file: new File([made.file!], `${name.replace(/\.[^.]+$/, '')} (rendered).mp4`, { type: 'video/mp4' }), key };
};

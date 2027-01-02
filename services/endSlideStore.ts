import { isVideoFile } from './videoName.ts';
import { playFile } from './playFile.ts';
import { useSyncExternalStore } from 'react';
import type { BatchJob } from '../types';
import { LOOK_HEIGHT, LOOK_WIDTH, findEndSlide } from '../server/lib/endSlideFind.js';
import { SLIDE_SHAPES, lengthForAll, shapeOf, slideFor } from '../server/lib/endSlidePlan.js';
import { apiGet, apiGetBlob, apiJson, apiPutBlob } from './apiClient.ts';
import { endSlideOn, endingOnTimeline, freshNow, movedByHand, putEndSlide, slideByHand, takeOffEndSlide, withLengthOf, type Ending, type EndingFound, type EndSlideOn, type EndSlides, type SlideFile, type SlideKind, type SlideSet, type SlideShape, type SlideSound } from './endSlide.ts';
import { asV1Lies } from './followPlace.ts';
import { framePicture, readCardVideo, stillOf } from './formatStore.ts';
import { loadTimelineAudio } from './originalAudio.ts';
import { openHiddenVideo, seekVideo } from './personCutout.ts';
import type { AudioFileRecord } from './syncEditModel.ts';
import { runsEnd, sourceAt } from './v1Runs.ts';
import { cleanKeys, clipTransform, mediaKey, transformAt } from './videoEdit.ts';
import { normalizeFrame } from './videoFrame.ts';

/*
 * The user's end slides as kept on this computer (server/lib/endSlides.js),
 * one list for the whole page, and everything about them that reads a file:
 * how a video ends, the slide itself, the last picture of the talk. What one
 * does to a project is in services/endSlide.ts.
 */

let kept: EndSlides = { rev: 0, on: true, sets: [], picked: {}, lengths: {} };
const listeners = new Set<() => void>();
const show = (next: EndSlides) => {
  kept = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const endSlidesNow = () => kept;
export const useEndSlides = () => useSyncExternalStore(subscribe, endSlidesNow);
export const loadEndSlides = async () => {
  show(await apiGet<EndSlides>('/end-slides'));
  return kept;
};

let line: Promise<unknown> = Promise.resolve();
/** Makes one change and keeps it. Changed in another window meanwhile, it is made again on that. */
export const changeEndSlides = (change: (now: EndSlides) => EndSlides): Promise<EndSlides> => {
  const run = async () => {
    await loadEndSlides();
    for (let tries = 0; ; tries++) {
      const next = change(kept);
      if (next === kept) return kept;
      try {
        show(await apiJson<EndSlides>('/end-slides', { method: 'PUT', body: { ...next, rev: kept.rev }, retry: false }));
        return kept;
      } catch (err) {
        if (tries >= 3 || (err as { code?: string })?.code !== 'end_slides_changed') throw err;
        await loadEndSlides();
      }
    }
  };
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
};

/** The language a project's slides are kept under. */
export const slideLanguage = (job: Pick<BatchJob, 'language'>) => job.language || 'Any';
export const SHAPES = SLIDE_SHAPES as SlideShape[];

/** Biggest slide, bytes: one is a few seconds long. */
const SLIDE_BYTES = 200_000_000;
export const SLIDE_ACCEPT = 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,.mov';
/** A picture or a short video read and kept, for the shape it is nearest to. */
const keepFile = async (file: File): Promise<[SlideShape, SlideFile]> => {
  if (file.size > SLIDE_BYTES) throw new Error(`${file.name} is over 200 MB. An end slide is a few seconds: use a smaller file.`);
  const video = file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
  const picture = video ? null : await createImageBitmap(file).catch(() => null);
  const read = video ? await readCardVideo(file) : picture && { duration: undefined, data: stillOf(picture, picture.width, picture.height), w: picture.width, h: picture.height };
  picture?.close();
  if (!read) throw new Error(`${file.name} could not be read. Use a PNG, JPG or WebP picture, or an MP4, MOV or WebM video.`);
  const ext = /\.[^.]+$/.exec(file.name)?.[0] ?? (video ? '.mp4' : '.png');
  const { id } = await apiPutBlob<{ id: string }>(`/end-slides/files?name=${encodeURIComponent(`slide${ext}`)}`, file);
  return [shapeOf(read.w / read.h) as SlideShape, { file: id, name: file.name, kind: video ? 'video' : 'image', w: read.w, h: read.h, ...(read.duration && { duration: read.duration }), data: read.data }];
};
/** "New Year offer", "New Year offer 2": a name no other slide of the language has. */
const freeName = (sets: SlideSet[], name: string) => {
  const taken = new Set(sets.map((s) => s.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const one = n === 1 ? name : `${name} ${n}`;
    if (!taken.has(one.toLowerCase())) return one;
  }
};
/** Files given for a slide, each put in the place of its own shape; with no `setId` they are a new slide, and the one in use. */
export const giveSlideFiles = async (files: File[], language: string, setId: string | null): Promise<string> => {
  const made: Partial<Record<SlideShape, SlideFile>> = {};
  for (const file of files) {
    const [shape, one] = await keepFile(file);
    made[shape] = one;
  }
  const id = setId ?? crypto.randomUUID();
  await changeEndSlides((now) => {
    const own = now.sets.filter((s) => s.language === language);
    const sets = now.sets.some((s) => s.id === id)
      ? now.sets.map((s) => (s.id === id ? { ...s, files: { ...s.files, ...made } } : s))
      : [...now.sets, { id, name: freeName(own, 'End slide'), language, files: made }];
    return { ...now, sets, picked: { ...now.picked, [language]: id } };
  });
  return id;
};
export const pickSlide = (language: string, id: string) => changeEndSlides((now) => ({ ...now, picked: { ...now.picked, [language]: id } }));
export const renameSlide = (id: string, name: string) => changeEndSlides((now) => ({ ...now, sets: now.sets.map((s) => (s.id === id ? { ...s, name: name.trim().slice(0, 60) || s.name } : s)) }));
export const deleteSlide = (id: string) => changeEndSlides((now) => ({ ...now, sets: now.sets.filter((s) => s.id !== id) }));
export const switchEndSlides = (on: boolean) => changeEndSlides((now) => ({ ...now, on }));
/** The seconds every slide on such a video has from now on; null for as long as the original's. Videos that have theirs stay as they are. */
export const setSlideLength = (kind: SlideKind, seconds: number | null) =>
  changeEndSlides((now) => {
    const { [kind]: _was, ...rest } = now.lengths;
    return { ...now, lengths: { ...rest, ...(seconds !== null && { [kind]: seconds }) } };
  });

/* ---------- how a video ends ---------- */

/** Something said, not "[Music]". */
const isSaid = (text: string) => Boolean(text.trim()) && !/^\s*[[(♪].*[\])♪]\s*$/.test(text);
/** What is said in the original, on its own clock. */
const speechOf = (job: Pick<BatchJob, 'segments' | 'videoRuns'>): [number, number][] =>
  (job.segments ?? []).flatMap((s): [number, number][] => {
    const own = (t: number) => (job.videoRuns ? sourceAt(job.videoRuns, t) : t);
    const [a, b] = [own(Number(s.startTime)), own(Number(s.endTime) - 0.01)];
    return isSaid(s.textSource ?? '') && a !== null && b !== null && b > a ? [[a, b]] : [];
  });

/** How `video` ends, kept with the project once found (job.endingFound): read from its last seconds here, nothing is sent anywhere. */
export const findEnding = async (video: File | Blob, job: Pick<BatchJob, 'segments' | 'videoRuns' | 'endingFound'>, signal?: AbortSignal): Promise<EndingFound> => {
  const of = video instanceof File ? mediaKey(video) : `${video.size}`;
  if (job.endingFound?.of === of) return job.endingFound;
  const url = URL.createObjectURL(playFile(video));
  let el: HTMLVideoElement | null = null;
  try {
    el = await openHiddenVideo(url);
    const shown = el;
    const canvas = document.createElement('canvas');
    canvas.width = LOOK_WIDTH;
    canvas.height = LOOK_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    const look = async (t: number) => {
      signal?.throwIfAborted();
      await seekVideo(shown, t, signal);
      ctx.drawImage(shown, 0, 0, LOOK_WIDTH, LOOK_HEIGHT);
      const { data } = ctx.getImageData(0, 0, LOOK_WIDTH, LOOK_HEIGHT);
      const grey = new Uint8Array(LOOK_WIDTH * LOOK_HEIGHT);
      for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2] + 128) >> 8;
      return grey;
    };
    const length = Number.isFinite(shown.duration) ? shown.duration : 0;
    return { ...(await findEndSlide({ duration: length, speech: speechOf(job), look })), length, of } as EndingFound;
  } finally {
    el?.removeAttribute('src');
    el?.load();
    URL.revokeObjectURL(url);
  }
};

/* ---------- its files ---------- */

const canvasFile = (canvas: HTMLCanvasElement, name: string, type: string) =>
  new Promise<File>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(new File([blob], name, { type })) : reject(new Error('A picture for the end slide could not be made.'))), type, 0.95));

/** The picture of `video` at `t`, whole. */
const frameOf = async (video: Blob, t: number, signal?: AbortSignal): Promise<{ file: File; width: number; height: number }> => {
  const url = URL.createObjectURL(playFile(video));
  try {
    const el = await openHiddenVideo(url);
    await seekVideo(el, t, signal);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [el.videoWidth, el.videoHeight];
    canvas.getContext('2d')!.drawImage(el, 0, 0);
    el.removeAttribute('src');
    el.load();
    return { file: await canvasFile(canvas, 'Last picture.jpg', 'image/jpeg'), width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
};
/** A picture of another shape whole in the middle of the video's, over its own blur. */
const overItsBlur = async (picture: Blob, aspect: number, name: string): Promise<File> => {
  const img = await createImageBitmap(picture);
  const canvas = document.createElement('canvas');
  // No side smaller than the picture's own, so none of it is lost.
  const own = img.width / img.height;
  [canvas.width, canvas.height] = own > aspect ? [img.width, Math.round(img.width / aspect)] : [Math.round(img.height * aspect), img.height];
  const share = Math.min(1, 3840 / Math.max(canvas.width, canvas.height));
  [canvas.width, canvas.height] = [Math.round((canvas.width * share) / 2) * 2, Math.round((canvas.height * share) / 2) * 2];
  const ctx = canvas.getContext('2d')!;
  const at = (k: number) => [(canvas.width - img.width * k) / 2, (canvas.height - img.height * k) / 2, img.width * k, img.height * k] as const;
  ctx.filter = `blur(${Math.round(Math.min(canvas.width, canvas.height) / 12)}px) brightness(0.55)`;
  ctx.drawImage(img, ...at(Math.max(canvas.width / img.width, canvas.height / img.height) * 1.15));
  ctx.filter = 'none';
  ctx.drawImage(img, ...at(Math.min(canvas.width / img.width, canvas.height / img.height)));
  img.close();
  return canvasFile(canvas, name, 'image/png');
};

export interface EndSlidePlace {
  /** The project's own video (V1). */
  video: File | Blob;
  found: EndingFound;
  /** The timeline picture's shape, width / height. */
  aspect: number;
}
export interface MadeSlide {
  fresh: Omit<EndSlideOn, 'put'>;
  sound: AudioFileRecord[];
}
/** The slide for this project, its files read, ready to go on (putEndSlide); null when none is kept for its language. `after`: past the end, whatever the original has. */
export const makeEndSlide = async (job: BatchJob, { video, found, aspect }: EndSlidePlace, { after = false, sound = 'music' as SlideSound, signal }: { after?: boolean; sound?: SlideSound; signal?: AbortSignal } = {}): Promise<MadeSlide | null> => {
  const pick = slideFor(kept, slideLanguage(job), aspect) as { set: SlideSet; shape: SlideShape; file: SlideFile; fills: boolean } | null;
  if (!pick) return null;
  const { set, shape, file, fills } = pick;
  const ending: Ending | null = after ? null : endingOnTimeline(found, job);
  if (!after && !ending) return null;
  const blob = await apiGetBlob(`/end-slides/files/${file.file}`, { signal });
  const ext = file.file.slice(file.file.lastIndexOf('.'));
  const called = set.name.replace(/[\\/:*?"<>|]+/g, ' ');
  const name = /end slide/i.test(called) ? called : `End slide - ${called}`;
  const type = blob.type || (file.kind === 'video' ? 'video/mp4' : 'image/png');
  const slide = fills || file.kind === 'video' ? new File([blob], `${name}${ext}`, { type }) : await overItsBlur(blob, aspect, `${name}.png`);
  const own = file.w / file.h;
  const heard = sound === 'own' && file.kind !== 'video' ? 'music' : sound;
  const all = lengthForAll(kept, aspect) as number | null;
  // The last picture before the original's slide, for when this one waits for the voice or the original's dissolves in.
  const talk = ending ? await frameOf(video, Math.max(0, found.start! - (found.out || 0) - 0.03), signal) : null;
  const moves = Boolean(job.videoTransform) || Boolean(job.videoFrame && job.videoFrame.ratio !== 'source');
  const v1 = clipTransform({ transform: job.videoTransform as never });
  const keys = cleanKeys(job.videoTransform?.keys);
  const talkLies = talk && ending && moves ? asV1Lies(talk, normalizeFrame(job.videoFrame), aspect, (t) => transformAt(v1, keys, t), ending.start, ending.start + 0.04) : undefined;
  return {
    fresh: {
      setId: set.id,
      name: set.name,
      language: set.language,
      shape,
      kind: file.kind,
      ...(file.kind === 'video' && { duration: file.duration }),
      clips: { slide: crypto.randomUUID() },
      ending,
      after: job.videoRuns ? runsEnd(job.videoRuns) : found.length,
      ...(all !== null && { own: all, every: true }),
      sound: heard,
      aspect,
      zoom: fills ? Math.ceil(Math.max(own / aspect, aspect / own) * 1e4) / 1e4 : 1,
      backed: !fills && file.kind === 'video',
      ...(talkLies && { talkLies: { transform: talkLies.transform as never, ...(talkLies.keys && { keys: talkLies.keys }) } }),
      files: { slide, talk: talk?.file ?? null, black: framePicture('Black.png', aspect, (ctx, w, h) => ctx.fillRect(0, 0, w, h)) },
    },
    sound: heard === 'own' ? await slideSound(slide, file.duration ?? 0) : [],
  };
};
/** A video slide's own sound, for the timeline; none when it has none. */
export const slideSound = async (file: File, duration: number): Promise<AudioFileRecord[]> => {
  const heard = isVideoFile(file) ? await loadTimelineAudio(file, duration, new AbortController().signal).catch(() => null) : null;
  return heard ? [{ id: crypto.randomUUID(), name: file.name, blob: heard.blob, duration: heard.buffer.duration, sampleRate: heard.buffer.sampleRate, channels: heard.buffer.numberOfChannels }] : [];
};
/** The sound goes by its clip's id. */
export const withSlideId = (sound: AudioFileRecord[], id: string) => sound.map((s) => ({ ...s, id }));

/**
 * What a dub just made gets by itself: how the original ends, and the change
 * that puts the slide over it. No change where the user wants none, has put
 * one there already, or the ending is not surely a slide. A project dubbed
 * again in another language has that one's slide in the place of the last.
 */
export const endSlideAfterDub = async (job: BatchJob, video: File | Blob, aspect: () => Promise<number>, signal?: AbortSignal): Promise<{ found?: EndingFound; put: ((now: BatchJob) => Partial<BatchJob>) | null } | null> => {
  const { on, sets } = await loadEndSlides();
  const language = slideLanguage(job);
  const has = sets.some((s) => s.language === language);
  // One put on for the language the project was dubbed in before: this one's goes in its place, or none.
  const before = endSlideOn(job);
  const other = before && before.language !== language && !movedByHand(job, before) ? before : null;
  const still = (now: BatchJob) => endSlideOn(now)?.clips.slide === other?.clips.slide;
  if (other && !has) return { put: (now) => (still(now) ? takeOffEndSlide(now, false) : {}) };
  if (!has || (!other && (!on || job.endSlide))) return null;
  const found = await findEnding(video, job, signal);
  const ending = found.kind === 'slide' || other ? endingOnTimeline(found, job) : null;
  const after = Boolean(other && !other.ending);
  if (!after && (!ending || slideByHand(job, ending))) return { found, put: null };
  const made = await makeEndSlide(job, { video, found, aspect: await aspect() }, { after, sound: other?.sound, signal });
  return {
    found,
    put:
      made &&
      ((now) => {
        if (other ? !still(now) : now.endSlide) return {};
        const fresh = freshNow(made.fresh, found, now);
        return !fresh || (fresh.ending && slideByHand(now, fresh.ending)) ? {} : putEndSlide(now, other ? withLengthOf(fresh, other) : fresh, made.sound);
      }),
  };
};

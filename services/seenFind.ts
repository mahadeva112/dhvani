import { playFile } from './playFile.ts';
import { apiJson } from './apiClient';
import { openModel, runModel } from './aiModel';
import { clipReader, type WordList } from './clipWords';
import { openHiddenVideo, seekVideo } from './personCutout';

/*
 * Find by what is seen: a video is looked through once, a frame every second
 * or so, and each frame kept as 512 numbers that stand for what is in it
 * (CLIP, on this computer). Words become the same kind of numbers, and the
 * nearest frames are the answer. The numbers are kept in this browser by the
 * file, so a video is looked through once however often it is searched.
 */

export const SIDE = 224;
export const SIZE = 512;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
/** A frame every second, or fewer in a long video: never more than this many. */
const MOST = 1500;
const LANES = 3;
/** Frames the model is given at once. */
const BATCH = 8;

/** What was seen in one file: `views` rows a frame, each SIZE numbers of -127..127. */
export interface Seen {
  key: string;
  times: number[];
  views: number;
  rows: Int8Array;
}
export interface Moment {
  /** The best frame of it, and the stretch round it that shows the same. */
  t: number;
  start: number;
  end: number;
  score: number;
}
/** From here on a frame shows what was asked for; under it, only the nearest thing there is (measured on photos: 0.14 and up with it in, 0.11 without). */
export const SURE = 0.125;

/** The moments looked at in a video this long. */
export const lookTimes = (duration: number): number[] => {
  if (!(duration > 0)) return [];
  const step = Math.max(1, duration / MOST);
  const n = Math.max(1, Math.floor(duration / step));
  return Array.from({ length: n }, (_, i) => Math.min(duration - 0.01, (i + 0.5) * step));
};

/** The squares that cover a picture: one for a near-square, else one at each end, so nothing at the edge is missed. */
export const squaresOf = (w: number, h: number): [number, number, number][] => {
  const side = Math.min(w, h);
  if (Math.max(w, h) < side * 1.15) return [[(w - side) / 2, (h - side) / 2, side]];
  return w > h ? [[0, 0, side], [w - side, 0, side]] : [[0, 0, side], [0, h - side, side]];
};

/** A square of 224 pixels as the model wants it: red, green and blue one after another, evened out. */
export const asPlanes = (data: Uint8ClampedArray, out: Float32Array, at: number) => {
  const n = SIDE * SIDE;
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) out[at + c * n + i] = (data[i * 4 + c] / 255 - MEAN[c]) / STD[c];
};

/** Length 1, as whole numbers of -127..127. */
export const asRow = (x: Float32Array, from = 0): Int8Array => {
  let e = 0;
  for (let i = 0; i < SIZE; i++) e += x[from + i] ** 2;
  const k = 127 / Math.sqrt(e || 1);
  // The largest of 512 numbers of length 1 is well under 1: twice the steps, and it still fits.
  return Int8Array.from({ length: SIZE }, (_, i) => Math.max(-127, Math.min(127, Math.round(x[from + i] * k * 2))));
};

const dot = (rows: Int8Array, at: number, w: Float32Array) => {
  let s = 0;
  for (let i = 0; i < SIZE; i++) s += rows[at + i] * w[i];
  return s / 254;
};

/** How near each looked-at frame is to the words (`word`), over how near it is to nothing in particular (`plain`). */
export const nearness = (seen: Seen, word: Float32Array, plain: Float32Array): number[] =>
  seen.times.map((_, n) => {
    let best = -1;
    for (let v = 0; v < seen.views; v++) {
      const at = (n * seen.views + v) * SIZE;
      best = Math.max(best, dot(seen.rows, at, word) - 0.5 * dot(seen.rows, at, plain));
    }
    return best;
  });

/**
 * The moments that show what was asked for, the surest first: each the best
 * frame of a stretch that goes on as long as the frames stay about as near.
 * With nothing sure, the nearest one, for the user to judge.
 */
export const momentsOf = (times: number[], near: number[], most = 24): Moment[] => {
  if (!times.length) return [];
  const step = times.length > 1 ? times[1] - times[0] : 1;
  const order = near.map((_, i) => i).sort((a, b) => near[b] - near[a]);
  const top = near[order[0]];
  const least = Math.max(SURE, top - 0.02);
  const taken = new Array<boolean>(times.length).fill(false);
  const out: Moment[] = [];
  for (const i of order) {
    if (out.length >= most || (out.length > 0 && near[i] < least)) break;
    if (taken[i]) continue;
    const goes = (k: number) => k >= 0 && k < times.length && !taken[k] && near[k] > near[i] - 0.02;
    let a = i;
    let b = i;
    while (goes(a - 1)) a--;
    while (goes(b + 1)) b++;
    // A frame beside a stretch already found is the end of that one, not another.
    const beside = taken[a - 1] || taken[b + 1];
    for (let k = a; k <= b; k++) taken[k] = true;
    if (beside && b - a < 2) continue;
    out.push({ t: times[i], start: Math.max(0, times[a] - step / 2), end: times[b] + step / 2, score: near[i] });
  }
  return out;
};

/* ---------- kept by the file ---------- */

const DB = 'dhvani-seen';
const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const ask = indexedDB.open(DB, 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('files', { keyPath: 'key' });
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error);
  });
const inDb = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const ask = work(db.transaction('files', mode).objectStore('files'));
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = () => reject(ask.error);
    });
  } finally {
    db.close();
  }
};

/** A file by what is in it: its size and its first and last bytes, so a copy or a renamed file is the same one. */
export const fileKey = async (file: Blob): Promise<string> => {
  const parts = await new Blob([file.slice(0, 131072), file.slice(Math.max(0, file.size - 131072))]).arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', parts));
  return `${file.size}-${Array.from(hash.subarray(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')}`;
};
/** The way a frame is looked at; a change to it means looking again. */
const WAY = 1;
const keyOf = async (file: Blob) => `${WAY}:${await fileKey(file)}`;

/** What was seen in this file, if it has been looked through here. */
export const seenIn = async (file: Blob): Promise<Seen | null> => {
  const key = await keyOf(file);
  return (await inDb<Seen>('readonly', (s) => s.get(key) as IDBRequest<Seen>).catch(() => undefined)) ?? null;
};

/* ---------- looking ---------- */

const drawn = (canvas: HTMLCanvasElement, from: CanvasImageSource, [x, y, side]: [number, number, number]) => {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(from, x, y, side, side, 0, 0, SIDE, SIDE);
  return ctx.getImageData(0, 0, SIDE, SIDE).data;
};
const square = () => Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });

/** The model's rows for these pictures (each SIDE by SIDE, as planes one after another). */
const rowsOf = async (planes: Float32Array, count: number): Promise<Int8Array[]> => {
  const { data } = await runModel('find', 'clip-vision.onnx', { pixel_values: { type: 'float32', data: planes, dims: [count, 3, SIDE, SIDE] } });
  return Array.from({ length: count }, (_, i) => asRow(data, i * SIZE));
};

/** Looks through a video or a picture, once; what was seen is kept for the next time. */
export const lookThrough = async (file: Blob, { onShare, signal }: { onShare?: (share: number) => void; signal?: AbortSignal } = {}): Promise<Seen> => {
  const was = await seenIn(file);
  if (was) return was;
  await openModel('find', 'clip-vision.onnx');
  const url = URL.createObjectURL(playFile(file));
  const stopped = () => new DOMException('Stopped', 'AbortError');
  const room = SIDE * SIDE * 3;
  let seen: Seen;
  try {
    if (file.type.startsWith('image/')) {
      const img = await createImageBitmap(file);
      const squares = squaresOf(img.width, img.height);
      const planes = new Float32Array(room * squares.length);
      squares.forEach((q, v) => asPlanes(drawn(square(), img, q), planes, v * room));
      const rows = await rowsOf(planes, squares.length);
      seen = { key: await keyOf(file), times: [0], views: squares.length, rows: joined(rows) };
    } else {
      const videos = [await openHiddenVideo(url)];
      const { duration, videoWidth, videoHeight } = videos[0];
      if (!videoWidth) throw new Error('This file has no picture.');
      const times = lookTimes(Number.isFinite(duration) ? duration : 0);
      const squares = squaresOf(videoWidth, videoHeight);
      const rows: Int8Array[] = new Array(times.length * squares.length);
      while (videos.length < Math.min(LANES, times.length)) videos.push(await openHiddenVideo(url));
      let next = 0;
      let done = 0;
      // Each lane goes to its frames by itself; the model takes them a few at a time.
      const lane = async (video: HTMLVideoElement) => {
        const canvas = square();
        const each = Math.max(1, Math.floor(BATCH / squares.length));
        for (;;) {
          const mine: number[] = [];
          while (mine.length < each && next < times.length) mine.push(next++);
          if (!mine.length) return;
          const planes = new Float32Array(room * mine.length * squares.length);
          for (const [k, n] of mine.entries()) {
            if (signal?.aborted) throw stopped();
            await seekVideo(video, times[n], signal);
            squares.forEach((q, v) => asPlanes(drawn(canvas, video, q), planes, (k * squares.length + v) * room));
          }
          const got = await rowsOf(planes, mine.length * squares.length);
          mine.forEach((n, k) => squares.forEach((_, v) => (rows[n * squares.length + v] = got[k * squares.length + v])));
          done += mine.length;
          onShare?.(done / times.length);
        }
      };
      try {
        await Promise.all(videos.map(lane));
      } finally {
        for (const v of videos) {
          v.removeAttribute('src');
          v.load();
        }
      }
      seen = { key: await keyOf(file), times, views: squares.length, rows: joined(rows) };
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  if (signal?.aborted) throw stopped();
  // Not kept (the disk is full): it is found this once, and looked through again the next time.
  await inDb('readwrite', (s) => s.put(seen)).catch(() => undefined);
  return seen;
};
const joined = (rows: Int8Array[]) => {
  const all = new Int8Array(rows.length * SIZE);
  rows.forEach((r, i) => all.set(r, i * SIZE));
  return all;
};

/* ---------- the words ---------- */

let reader: Promise<(text: string) => number[]> | null = null;
const said = new Map<string, Promise<Float32Array>>();
/** One caption as the model's numbers, of length 1. */
const caption = (text: string): Promise<Float32Array> => {
  let was = said.get(text);
  if (!was) {
    was = (async () => {
      reader ??= fetch('/api/ai-models/find/clip-words.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('The AI part could not be read.')))).then((list: WordList) => clipReader(list));
      const [read] = await Promise.all([reader, openModel('find', 'clip-text.onnx', 'wasm')]);
      const ids = read(text);
      const { data } = await runModel('find', 'clip-text.onnx', { input_ids: { type: 'int64', data: BigInt64Array.from(ids, BigInt), dims: [1, ids.length] } });
      return evened([data]);
    })();
    said.set(text, was);
    was.catch(() => {
      said.delete(text);
      reader = null;
    });
  }
  return was;
};
const evened = (list: Float32Array[]) => {
  const out = new Float32Array(SIZE);
  for (const x of list) {
    const e = Math.sqrt(x.reduce((s, v) => s + v * v, 0)) || 1;
    for (let i = 0; i < SIZE; i++) out[i] += x[i] / e;
  }
  const e = Math.sqrt(out.reduce((s, v) => s + v * v, 0)) || 1;
  return out.map((v) => v / e);
};
/** What is looked for (in English), said a few ways and averaged: one way of saying it leans the answer. */
export const wordsOf = async (english: string) => evened(await Promise.all([`a photo of ${english}`, `${english}`, `a video frame showing ${english}`].map(caption)));
/** Nothing in particular: frames near to this are near to everything. */
export const plainWords = async () => evened(await Promise.all(['a photo', 'an image', 'a video frame', 'a picture of something'].map(caption)));

/** The model knows English only. Other words are put in English by the text model of the app's settings, once each. */
export const isEnglish = (query: string) => /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]*$/u.test(query);
const turned = new Map<string, string>();
export const inEnglish = async (query: string): Promise<string> => {
  const q = query.trim();
  if (isEnglish(q)) return q;
  const was = turned.get(q);
  if (was) return was;
  const { english } = await apiJson<{ english: string }>('/ai-models/find/words', { body: { query: q } });
  if (!english) throw new Error('Those words could not be put in English. Type them in English.');
  turned.set(q, english);
  return english;
};

/* ---------- all of it ---------- */

export interface Found extends Moment {
  /** Which of the files given it is in. */
  file: string;
}

/** What a file shows of `english`; it must have been looked through. */
export const findIn = async (seen: Seen, english: string): Promise<Moment[]> => {
  const [word, plain] = await Promise.all([wordsOf(english), plainWords()]);
  return momentsOf(seen.times, nearness(seen, word, plain));
};

/** Looks for `query` in each file, looking through first those that are new; the surest first, and whether any is sure. */
export const findSeen = async (files: { id: string; file: Blob }[], query: string, { onShare, signal }: { onShare?: (share: number) => void; signal?: AbortSignal } = {}): Promise<{ english: string; sure: boolean; found: Found[] }> => {
  const english = await inEnglish(query);
  const found: Found[] = [];
  let failed: unknown = null;
  let read = 0;
  for (const [n, { id, file }] of files.entries()) {
    let seen: Awaited<ReturnType<typeof lookThrough>>;
    try {
      seen = (await seenIn(file)) ?? (await lookThrough(file, { signal, onShare: (s) => onShare?.((n + s) / files.length) }));
      read++;
    } catch (err) {
      // One that cannot be read here (a drawing, a broken file) is passed over; the others are still looked through.
      if (signal?.aborted) throw err;
      failed ??= err;
      continue;
    }
    found.push(...(await findIn(seen, english)).map((m) => ({ ...m, file: id })));
  }
  if (failed && read === 0) throw failed;
  found.sort((a, b) => b.score - a.score);
  const sure = found.length > 0 && found[0].score >= SURE;
  return { english, sure, found: sure ? found.filter((f) => f.score >= Math.max(SURE, found[0].score - 0.03)) : found.slice(0, 3) };
};

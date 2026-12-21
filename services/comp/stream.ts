import type { Comp, Layer } from './model.ts';
import { waitFor } from './media.ts';

type Stream = { video: HTMLVideoElement; url: string; playing: boolean; busy?: Promise<void> };
const clips = new Map<string, Stream>();
const opening = new Map<string, Promise<Stream>>();
const keyOf = (l: Layer) => (l.image?.clip ? l.id + '|' + l.image.clip : '');
export const hasClip = (c: Comp) => [c, ...Object.values(c.assets ?? {})].some((a) => a.layers.some((l) => l.image?.clip));

export async function storeFile(key: string, file?: File) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('dhvani-motion-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('clips');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<File>((resolve, reject) => {
      const tx = db.transaction('clips', file ? 'readwrite' : 'readonly');
      const store = tx.objectStore('clips');
      const request = file ? store.put(file, key) : store.get(key);
      tx.oncomplete = () =>
        file || request.result ? resolve(file ?? request.result) : reject(new Error('Media unavailable in this profile. Import it again.'));
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function stream(l: Layer, file?: File): Promise<Stream> {
  const id = keyOf(l);
  if (!id) throw new Error('Missing video key');
  const hit = clips.get(id);
  if (hit) {
    clips.delete(id);
    clips.set(id, hit);
    return hit;
  }
  const pending = opening.get(id);
  if (pending) return pending;
  const load = (async () => {
    const media = file ?? (await storeFile(l.image!.clip!));
    const url = URL.createObjectURL(media);
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    try {
      const ready = waitFor(video, 'loadeddata');
      video.src = url;
      await ready;
      if (file) await storeFile(l.image!.clip!, file);
      const entry = { video, url, playing: false };
      clips.set(id, entry);
      if (clips.size > 16)
        for (const [key, c] of clips) {
          if (c.playing || c.busy || key === id) continue;
          c.video.removeAttribute('src');
          c.video.load();
          URL.revokeObjectURL(c.url);
          clips.delete(key);
          break;
        }
      return entry;
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  })();
  opening.set(id, load);
  try {
    return await load;
  } finally {
    opening.delete(id);
  }
}
export async function linkVideo(file: File, c: Comp): Promise<Layer> {
  const clip = crypto.randomUUID();
  const l: Layer = { id: 'video' + Date.now(), name: file.name, type: 'image', image: { src: '', clip, w: 1, h: 1 } };
  const { video } = await stream(l, file);
  const fit = Math.min(c.w / video.videoWidth, c.h / video.videoHeight, 1);
  l.image!.w = video.videoWidth * fit;
  l.image!.h = video.videoHeight * fit;
  l.out = video.duration;
  return l;
}
const timeOf = (v: HTMLVideoElement, t: number) => Math.max(0, Math.min(v.duration - 0.001, t));
async function seek(c: Stream, t: number) {
  const v = c.video;
  if (c.busy) await c.busy;
  const target = timeOf(v, t);
  if (!v.seeking && Math.abs(v.currentTime - target) < 0.0001) return;
  const done = waitFor(v, 'seeked');
  v.currentTime = target;
  c.busy = done;
  try {
    await done;
  } finally {
    c.busy = undefined;
  }
}
export async function prepareClips(comp: Comp, time: number) {
  const t = comp.loop ? time % comp.duration : time;
  await Promise.all(
    comp.layers.map(async (l) => {
      if (l.hidden || t < (l.in ?? 0) || t >= (l.out ?? comp.duration)) return;
      const at = (t - (l.start ?? 0)) / (l.stretch || 1);
      const sub = l.precomp && comp.assets?.[l.precomp.comp];
      if (sub) await prepareClips(sub, at);
      if (!l.image?.clip) return;
      const c = await stream(l);
      c.playing = false;
      c.video.pause();
      c.video.muted = true;
      await seek(c, at);
    })
  );
}
export function previewClip(l: Layer, t: number) {
  const c = clips.get(keyOf(l));
  if (!c) {
    void stream(l)
      .then(() => window.dispatchEvent(new Event('dhvani:plate-loaded')))
      .catch(() => undefined);
    return;
  }
  if (!c.playing && !c.busy && Math.abs(c.video.currentTime - timeOf(c.video, t)) > 0.001)
    void seek(c, t)
      .then(() => window.dispatchEvent(new Event('dhvani:plate-loaded')))
      .catch(() => undefined);
  return c.video.readyState >= 2 ? c.video : undefined;
}
export function playClips(comp: Comp, t: number, playing: boolean, audible: boolean) {
  for (const l of comp.layers) {
    const c = clips.get(keyOf(l));
    if (!c) continue;
    const active = playing && !l.hidden && t >= (l.in ?? 0) && t < (l.out ?? comp.duration) && (l.stretch ?? 1) > 0;
    const v = c.video;
    v.muted = !active || !audible;
    if (!active) {
      if (c.playing) v.pause();
      c.playing = false;
      continue;
    }
    const at = timeOf(v, (t - (l.start ?? 0)) / (l.stretch || 1));
    if (!v.seeking && Math.abs(v.currentTime - at) > 0.09) v.currentTime = at;
    v.playbackRate = Math.max(0.25, Math.min(4, 1 / (l.stretch || 1)));
    if (!c.playing || v.paused) {
      c.playing = true;
      void v.play().catch(() => {
        c.playing = false;
      });
    }
  }
}

import type { Comp, Key, Layer } from './model.ts';

// A normalized attack/release envelope, sampled at comp fps. Keep only
// editable keys in the project, so exporting never requires audio playback.
export function audioKeys(channels: Float32Array[], rate: number, fps: number, duration: number) {
  const levels: number[] = [];
  let peak = 0;
  for (let i = 0; i < Math.min(20000, Math.ceil(duration * fps)); i++) {
    const a = Math.floor((i * rate) / fps);
    const b = Math.min(channels[0].length, Math.floor(((i + 1) * rate) / fps));
    if (a >= b) break;
    let energy = 0;
    for (const data of channels) for (let j = a; j < b; j++) energy += data[j] ** 2;
    const rms = Math.sqrt(energy / ((b - a) * channels.length));
    peak = Math.max(peak, rms);
    levels.push(rms);
  }
  let prev = 0;
  const keys: Key<number>[] = levels.map((v, i) => {
    prev = Math.max(v / (peak || 1), prev * Math.exp(-12 / fps));
    return { t: i / fps, v: Math.round(prev * 100) };
  });
  keys.push({ t: levels.length / fps, v: 0 });
  return keys;
}

export async function soundKeys(file: File, comp: Comp) {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    return audioKeys(
      Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)),
      audio.sampleRate,
      comp.fps,
      comp.duration
    );
  } finally {
    await context.close();
  }
}

export function frameAt(image: NonNullable<Layer['image']>, t: number) {
  const frames = image.frames;
  if (!Array.isArray(frames) || !frames.length) return image.src;
  const i = Math.max(0, Math.min(frames.length, Math.floor(t * (image.fps || 30) + 1e-7)));
  return i ? frames[i - 1] : image.src;
}

export function waitFor(el: HTMLVideoElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      clean();
      resolve();
    };
    const fail = () => {
      clean();
      reject(new Error('Cannot decode this video. Try WebM or MP4.'));
    };
    const timer = setTimeout(fail, 15000);
    const clean = () => {
      clearTimeout(timer);
      el.removeEventListener('error', fail);
      el.removeEventListener(event, done);
    };
    el.addEventListener(event, done);
    el.addEventListener('error', fail);
  });
}

// Short overlays are embedded as seekable frames. Preview and offline export
// both select the same frame without relying on a running video clock.
export async function importFootage(files: File[], comp: Comp, progress: (message: string) => void): Promise<Layer> {
  const first = files[0];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const frames: string[] = [];
  let bytes = 0;
  const fps = comp.fps;
  let w = 0,
    h = 0;
  const add = (source: CanvasImageSource, width: number, height: number) => {
    if (!frames.length) {
      const fit = Math.min(1, comp.w / width, comp.h / height);
      w = Math.max(1, Math.round(width * fit));
      h = Math.max(1, Math.round(height * fit));
      canvas.width = w;
      canvas.height = h;
    }
    if ((frames.length + 1) * w * h > 48000000 || frames.length >= 600)
      throw new Error('This sequence exceeds the 48 megapixel or 600 frame limit. Use a shorter or smaller overlay.');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    const src = canvas.toDataURL('image/webp', 0.95);
    bytes += src.length;
    if (bytes > 16000000) throw new Error('Overlay exceeds 16 MB. Use a smaller clip.');
    frames.push(src);
    progress('Reading frame ' + frames.length);
  };
  if (first.type.startsWith('video/')) {
    const video = document.createElement('video');
    const url = URL.createObjectURL(first);
    try {
      video.muted = true;
      const ready = waitFor(video, 'loadeddata');
      video.src = url;
      await ready;
      for (let i = 0; i / fps < Math.min(comp.duration, video.duration); i++) {
        if (i) {
          const seek = waitFor(video, 'seeked');
          video.currentTime = i / fps;
          await seek;
        }
        add(video, video.videoWidth, video.videoHeight);
      }
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  } else if (first.type === 'image/gif' && files.length === 1) {
    const Decoder = (
      globalThis as typeof globalThis & {
        ImageDecoder?: new (options: { data: ArrayBuffer; type: string }) => {
          tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } };
          decode(options: { frameIndex: number }): Promise<{ image: VideoFrame }>;
          close(): void;
        };
      }
    ).ImageDecoder;
    if (!Decoder) throw new Error('GIF playback requires ImageDecoder.');
    const decoder = new Decoder({ data: await first.arrayBuffer(), type: first.type });
    try {
      await decoder.tracks.ready;
      let end = 0;
      for (let i = 0; i < decoder.tracks.selectedTrack.frameCount && end < comp.duration; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        try {
          end += (image.duration || 100000) / 1e6;
          while (frames.length / fps < Math.min(comp.duration, end)) add(image, image.displayWidth, image.displayHeight);
        } finally {
          image.close();
        }
      }
    } finally {
      decoder.close();
    }
  } else {
    for (const file of files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      const img = new Image();
      const url = URL.createObjectURL(file);
      try {
        img.src = url;
        await img.decode();
        add(img, img.naturalWidth, img.naturalHeight);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }
  if (!frames.length) throw new Error('No readable frames.');
  return {
    type: 'image',
    name: first.name,
    id: 'media' + Date.now(),
    image: { src: frames[0], w, h, fps, frames: frames.slice(1) },
    ...(frames.length > 1 ? { out: frames.length / fps } : {}),
  };
}

/** Keep simple SVG paths editable. Complex paints and transforms use the
 * browser's SVG decoder through the normal still-image import instead. */
export async function svgLayers(file: File, comp: Comp): Promise<Layer[] | null> {
  const { svgPath } = await import('./path.ts');
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('style, [style], [transform], [mask], [clip-path], [opacity], [class], defs'))
    return null;
  const paths = Array.from(root.children);
  if (!paths.length || paths.length > 100 || paths.some((p) => p.localName !== 'path')) return null;
  const view = root.getAttribute('viewBox')?.split(/[ ,]+/).map(Number);
  if (!view || view.length !== 4 || !(view[2] > 0 && view[3] > 0)) return null;
  const scale = Math.min(1, comp.w / view[2], comp.h / view[3]) * 100;
  const layers: Layer[] = [];
  for (const p of paths) {
    const d = p.getAttribute('d') || '';
    if (/[aAtT]|[zZ]\s*[-.0-9]/.test(d) || d.length > 100000) return null;
    const parts = svgPath(d);
    if (parts.length !== 1 || parts[0].v.some((v) => !v.every(Number.isFinite))) return null;
    const fill = p.getAttribute('fill') ?? '#000000';
    const stroke = p.getAttribute('stroke') ?? 'none';
    if (![fill, stroke].every((s) => /^(none|#[0-9a-f]{3}|#[0-9a-f]{6})$/i.test(s))) return null;
    const shapes: NonNullable<Layer['shapes']> = [{ ty: 'path', path: parts[0] }];
    if (fill !== 'none') shapes.push({ ty: 'fill', color: fill });
    if (stroke !== 'none') shapes.push({ ty: 'stroke', color: stroke, width: Number(p.getAttribute('stroke-width') || 1) });
    layers.push({
      id: 'svg' + Date.now() + '_' + layers.length,
      type: 'shape',
      name: p.id || file.name,
      shapes,
      transform: { anchor: [view[0] + view[2] / 2, view[1] + view[3] / 2], position: [comp.w / 2, comp.h / 2], scale: [scale, scale] },
    });
  }
  return layers;
}

// Track attacks against a rolling noise floor and reject double triggers.
export function beatsOf(levels: Key<number>[], fps: number) {
  let previous = -Infinity;
  const peaks: Key<number>[] = [];
  const window = Math.max(2, Math.round(0.35 * fps));
  for (let i = 0; i < levels.length; i++) {
    const { v, t } = levels[i];
    const before = levels.slice(Math.max(0, i - window), i);
    const mean = before.reduce((a, b) => a + b.v, 0) / Math.max(1, before.length);
    if (v < 12 || v < mean * 1.25 || v - (levels[i - 1]?.v ?? 0) < 6 || v < (levels[i + 1]?.v ?? 0) || t - previous < 0.19) continue;
    peaks.push({ t: Math.max(0, t - 0.035), v: 0 }, { t, v: 100 }, { t: t + 0.15, v: 0 });
    previous = t;
  }
  return peaks.filter((k, i) => peaks[i + 1]?.t !== k.t);
}

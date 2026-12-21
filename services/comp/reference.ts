import { matchMotion, traceFrameOf } from '../motionCopy.ts';
import type { Presence } from '../screenText.ts';
import type { Comp, Layer } from './model.ts';
import { waitFor } from './media.ts';

export interface Measurement extends Presence {
  angle: number;
  color: number[];
  brightness: number;
}

// Estimate background from the perimeter. Weighted second moments give
// stable orientation and dimensions even as individual glyphs change.
export function measureTitle(data: Uint8ClampedArray, w: number, h: number): Measurement | null {
  const bg = [0, 0, 0];
  let count = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x > 2 && x < w - 3 && y > 2 && y < h - 3) continue;
      const j = 4 * (y * w + x);
      for (let k = 0; k < 3; k++) bg[k] += data[j + k];
      count++;
    }
  for (let k = 0; k < 3; k++) bg[k] /= count;
  let n = 0,
    sx = 0,
    sy = 0,
    xx = 0,
    xy = 0,
    yy = 0,
    x0 = w,
    x1 = 0,
    y0 = h,
    y1 = 0,
    brightness = 0;
  const color = [0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = 4 * (y * w + x);
      const delta = Math.max(Math.abs(data[j] - bg[0]), Math.abs(data[j + 1] - bg[1]), Math.abs(data[j + 2] - bg[2]));
      if (delta < 72 || data[j + 3] < 80) continue;
      sx += x;
      sy += y;
      xx += x * x;
      xy += x * y;
      yy += y * y;
      n++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (let k = 0; k < 3; k++) color[k] += data[j + k];
      brightness += delta;
    }
  if (n < 10 || n > w * h * 0.68) return null;
  const cx = sx / n,
    cy = sy / n;
  const angle = (0.5 * Math.atan2(2 * (xy / n - cx * cy), xx / n - cx * cx - yy / n + cy * cy) * 180) / Math.PI;
  return { n, cx, cy, x0, x1, y0, y1, angle, color: color.map((v) => Math.round(v / n)), brightness: brightness / n };
}

export async function analyzeReference(file: File, comp: Comp, text: string, progress: (s: string) => void) {
  const v = document.createElement('video'),
    url = URL.createObjectURL(file);
  v.muted = true;
  try {
    const ready = waitFor(v, 'loadeddata');
    v.src = url;
    await ready;
    const canvas = document.createElement('canvas');
    const w = 320,
      h = Math.max(16, Math.min(640, Math.round((w * v.videoHeight) / v.videoWidth)));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const fps = Math.min(24, comp.fps),
      duration = Math.min(12, v.duration, comp.duration);
    const samples: (Measurement | null)[] = [];
    for (let i = 0; i < duration * fps; i++) {
      if (i) {
        const seek = waitFor(v, 'seeked');
        v.currentTime = i / fps;
        await seek;
      }
      ctx.drawImage(v, 0, 0, w, h);
      samples.push(measureTitle(ctx.getImageData(0, 0, w, h).data, w, h));
      if (i % 8 === 0) progress('Analyzing reference ' + Math.round((100 * i) / (duration * fps)) + '%');
    }
    const sorted = samples.filter((s): s is Measurement => !!s).sort((a, b) => a.n - b.n);
    if (sorted.length < 3) throw new Error('No distinct title found. Choose a high-contrast title on a simple background.');
    const full = sorted[Math.floor(sorted.length * 0.8)];
    const bw = full.x1 - full.x0 + 1,
      bh = full.y1 - full.y0 + 1;
    const frames = samples.map((s) => traceFrameOf(s ?? { ...full, n: 0 }, full));
    const [best] = matchMotion(
      {
        step: 1 / fps,
        frames: frames.slice(0, Math.ceil(fps * 3)),
        boxW: bw / w,
        boxH: bh / h,
        aspect: w / h,
        letters: Array.from(text).length,
      },
      1
    );
    ctx.font = '900 100px Arial';
    const size = (100 * ((bw / w) * comp.w)) / Math.max(1, ctx.measureText(text).width);
    const fill = '#' + full.color.map((v) => v.toString(16).padStart(2, '0')).join('');
    let last = full;
    const keys = samples.map((s, i) => {
      if (s) last = s;
      const scale = Math.max(2, (100 * (last.x1 - last.x0 + 1)) / bw);
      return {
        t: i / fps,
        position: [(last.cx / w) * comp.w, (last.cy / h) * comp.h],
        scale: [scale, scale],
        rotation: Math.abs(last.angle) < 55 ? last.angle : 0,
        opacity: s ? Math.min(100, (s.brightness / full.brightness) * 100) : 0,
      };
    });
    const track = <T extends 'position' | 'scale' | 'rotation' | 'opacity'>(prop: T) => ({ k: keys.map((k) => ({ t: k.t, v: k[prop] })) });
    const layer: Layer = {
      id: 'reference' + Date.now(),
      name: 'Reference · ' + (best?.name ?? 'Measured'),
      type: 'text',
      out: duration,
      text: { text, size, font: 'Arial', weight: 900, justify: 'center', fill },
      transform: {
        anchor: [0, -size * 0.35],
        position: track('position'),
        scale: track('scale'),
        rotation: track('rotation'),
        opacity: track('opacity'),
      },
      effects: [
        {
          type: 'gaussianBlur',
          p: {
            blurriness: {
              k: keys.map((k, i) => ({
                t: k.t,
                v: i
                  ? Math.min(12, Math.hypot(k.position[0] - keys[i - 1].position[0], k.position[1] - keys[i - 1].position[1]) * 0.05)
                  : 0,
              })),
            },
          },
        },
      ],
    };
    return {
      layer,
      message:
        keys.length + ' editable keys per property. Closest library motion: ' + (best ? best.name + ' (' + best.score + '%)' : 'none'),
    };
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

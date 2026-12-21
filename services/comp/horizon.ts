import type { Comp } from './model.ts';
import { importFootage } from './media.ts';
import { soundtrack } from './music.ts';
import { buildPreset } from './presets.ts';

export async function horizon(): Promise<Comp> {
  const comp = buildPreset('studio-metal', { w: 1920, h: 1080, text: 'HORIZON', font: 'Arial', size: 186, color: '#ffd588', duration: 12 })!;
  comp.name = 'Horizon';
  comp.fps = 30;
  comp.loop = true;
  comp.markers = [2, 7.5];
  const title = comp.layers[0];
  title.name = 'Horizon';
  title.in = 1;
  title.out = 10.8;
  title.extrusion = 14;
  title.reflection = 22;
  title.lighting = 76;
  title.text!.tracking = 80;
  title.transform = {
    position: [960, 550, 0],
    rotationY: {
      k: [
        { t: 1, v: -58 },
        { t: 3.4, v: 0 },
        { t: 10.8, v: 12 },
      ],
    },
    opacity: {
      k: [
        { t: 1, v: 0 },
        { t: 2, v: 100 },
        { t: 9.9, v: 100 },
        { t: 10.8, v: 0 },
      ],
    },
    scale: {
      k: [
        { t: 1, v: [65, 65, 65] },
        { t: 3.4, v: [100, 100, 100] },
        { t: 9.4, v: [107, 107, 107] },
        { t: 10.8, v: [120, 120, 120] },
      ],
    },
  };
  const res = await fetch(new URL('../../bench/motion-studio/summit.png', import.meta.url));
  if (!res.ok) throw new Error('Horizon image unavailable');
  const plate = await importFootage([new File([await res.blob()], 'Summit.png', { type: 'image/png' })], comp, () => {});
  const scale = 100 * Math.max(comp.w / plate.image!.w, comp.h / plate.image!.h);
  plate.transform = {
    scale: {
      k: [
        { t: 0, v: [scale, scale] },
        { t: 12, v: [scale * 1.12, scale * 1.12] },
      ],
    },
  };
  comp.layers.push(
    {
      id: 'embers',
      type: 'shape',
      name: 'Embers',
      in: 0.45,
      out: 11.55,
      transform: { position: [960, 1120] },
      particles: { shape: 'sparks', speed: 440, gravity: 10, rate: 38, spread: 175, life: 4, size: 4, turbulence: 30 },
    },
    {
      id: 'flare',
      type: 'shape',
      name: 'Sun Flare',
      in: 1.8,
      out: 9.8,
      blend: 'screen',
      transform: { position: [960, 722], opacity: 62 },
      shapes: [
        { ty: 'ellipse', size: [700, 8] },
        { ty: 'fill', color: '#ff943a' },
      ],
      effects: [{ type: 'gaussianBlur', p: { blurriness: 12 } }],
    },
    plate,
  );
  comp.soundtrack = (await soundtrack(comp, 'tone:Atmosphere')).track;
  return comp;
}

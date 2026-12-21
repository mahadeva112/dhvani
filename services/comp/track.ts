import { prepareClips } from './stream.ts';
import { trackBoard, features } from './planar.ts';
import { vecAt } from './value.ts';
import type { CompOp } from './ops.ts';
import { grayOf, trackSpot } from '../spotTrack.ts';
import { compReady, renderComp, layerHandles } from './render.ts';
import type { Comp, Layer } from './model.ts';

export async function trackFootage(comp: Comp, source: Layer, target: Layer, progress: (s: string) => void) {
  const plate = { ...comp, layers: comp.layers.map((l) => ({ ...l, solo: false })), bg: '#000000' };
  const start = Math.max(0, source.in ?? 0);
  const anchor = layerHandles(comp, target.id, start)!.anchor;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 512 / Math.max(comp.w, comp.h));
  canvas.width = Math.round(comp.w * scale);
  canvas.height = Math.round(comp.h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width: w, height: h } = canvas;
  const frames = [];
  const end = Math.min(comp.duration, source.out ?? comp.duration);
  const count = Math.ceil((end - start) * comp.fps);
  if (count > 600 || count * w * h > 64000000) throw new Error('Trim the tracking range to 600 frames or less at preview resolution.');
  await compReady(plate);
  for (let i = 0; i < count; i++) {
    const t = start + i / comp.fps;
    if (source.image?.clip) await prepareClips(plate, t);
    renderComp(ctx, plate, t, w, h, { only: source.id });
    frames.push({ t, gray: grayOf(ctx.getImageData(0, 0, w, h).data, w, h) });
    if (i % 12 === 0) {
      progress('Tracking frame ' + (i + 1) + ' of ' + count);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const follow = (point: number[], path: string, offset = [0, 0]): CompOp => {
    const samples = trackSpot(frames, { x: point[0] / comp.w, y: point[1] / comp.h });
    const keys = samples.flatMap((p) =>
      p.x == null || p.y == null
        ? []
        : [{ t: (p.t - (target.start ?? 0)) / (target.stretch || 1), v: [p.x * comp.w + offset[0], p.y * comp.h + offset[1]] }]
    );
    if (keys.length < 2) throw new Error('Choose distinct features away from the video edge. Lost ' + path);
    return { op: 'set', layer: target.id, path, value: { k: keys } };
  };
  if (!frames.length) throw new Error('The video layer has no visible frames.');
  if (!target.pin) {
    const x = anchor[0] / comp.w,
      y = anchor[1] / comp.h;
    const nearby = features(frames[0].gray, [
      [x - 0.06, y - 0.06],
      [x + 0.06, y - 0.06],
      [x + 0.06, y + 0.06],
      [x - 0.06, y + 0.06],
    ]);
    const [u, v] = nearby[0] ?? [x, y];
    const offset = [anchor[0] - u * comp.w, anchor[1] - v * comp.h];
    return [follow([u * comp.w, v * comp.h], 'transform.position', offset)];
  }
  const at = (start - (target.start ?? 0)) / (target.stretch || 1);
  const names = ['tl', 'tr', 'br', 'bl'] as const;
  const corners = names.map((name, i) => {
    const [x, y] = vecAt(
      target.pin![name],
      [
        [0, 0],
        [comp.w, 0],
        [comp.w, comp.h],
        [0, comp.h],
      ][i],
      { t: at }
    );
    return [x / comp.w, y / comp.h];
  });
  const samples = await trackBoard(frames, corners, progress);
  return names.map(
    (name, i): CompOp => ({
      op: 'set',
      layer: target.id,
      path: 'pin.' + name,
      value: {
        k: samples.map(({ t, points }) => ({
          t: (t - (target.start ?? 0)) / (target.stretch || 1),
          v: [points![i][0] * comp.w, points![i][1] * comp.h],
        })),
      },
    })
  );
}

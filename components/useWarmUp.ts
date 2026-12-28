import { useEffect } from 'react';
import { makeCanvas } from '../services/comp/canvas';
import type { Comp } from '../services/comp/model';
import { compReady, renderComp } from '../services/comp/render';
import { hasClip } from '../services/comp/stream';
import type { CutFx } from '../services/cutFx';
import { drawJoin, type Join } from '../services/joins';
import type { TextItem } from '../services/textOverlay';
import type { VideoInsert } from '../services/videoEdit';

/*
 * The first time a transition, a 3D model or an effect is drawn, the graphics
 * card makes its program: a quarter of a second in which the picture stands
 * still. Each is drawn once, very small and unseen, while nothing plays.
 */

/** What has been drawn since the page opened. */
const known = new Set<string>();

const kindsOf = (comp: Comp): string[] =>
  [comp.layers, ...Object.values(comp.assets ?? {}).map((a) => a.layers)].flat().flatMap((l) => [
    ...(l.model?.src ? [`model:${l.model.src.length}:${l.model.name ?? ''}`] : []),
    ...(l.extrusion ? [`solid:${l.surface ?? 'plain'}`] : []),
    ...(l.particles ? ['particles'] : []),
    ...(l.effects ?? []).filter((e) => e.enabled !== false).map((e) => `effect:${e.made?.code ?? e.type}`),
  ]);

const warmJoin = (join: Join) => {
  const [on, held] = [makeCanvas(16, 16), makeCanvas(16, 16)];
  if (on && held) drawJoin(on, held.canvas as CanvasImageSource, join, { progress: 0.5, after: false, time: 0.4 });
};
const warmComp = async (comp: Comp) => {
  await compReady(comp);
  const k = 64 / Math.max(comp.w, comp.h);
  const pic = makeCanvas(comp.w * k, comp.h * k);
  if (pic) renderComp(pic.ctx, comp, comp.duration * 0.4, comp.w * k, comp.h * k);
};

export const useWarmUp = (texts: TextItem[], cutFx: CutFx[], clips: VideoInsert[], playing: boolean) => {
  useEffect(() => {
    if (playing || typeof requestIdleCallback === 'undefined') return;
    const jobs: { keys: string[]; run: () => void | Promise<void> }[] = [];
    for (const join of [...cutFx.map((c) => c.join), ...clips.map((c) => (c.wipe === 'made' ? c.join : undefined))]) if (join) jobs.push({ keys: [`join:${join.made.code}`], run: () => warmJoin(join) });
    for (const { comp } of texts) if (comp && !hasClip(comp)) jobs.push({ keys: kindsOf(comp), run: () => warmComp(comp) });
    let handle = 0;
    let gone = false;
    const next = () => {
      const job = jobs.find((j) => j.keys.some((k) => !known.has(k)));
      if (!job || gone) return;
      handle = requestIdleCallback(
        async () => {
          job.keys.forEach((k) => known.add(k));
          try {
            await job.run();
          } catch {
            // It says so itself when it is really drawn.
          }
          next();
        },
        { timeout: 4000 }
      );
    };
    const soon = window.setTimeout(next, 700);
    return () => {
      gone = true;
      window.clearTimeout(soon);
      if (handle) cancelIdleCallback(handle);
    };
  }, [texts, cutFx, clips, playing]);
};

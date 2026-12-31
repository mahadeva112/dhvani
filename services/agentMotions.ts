/*
 * My animations for AI apps (MCP tool dhvani_app_my_animations): the motions
 * kept in Dhvani listed with the settings each has, read with a picture of
 * them, kept under a name, changed and deleted.
 */

import { makeCanvas } from './comp/canvas.ts';
import { normalizeComp, type Comp } from './comp/model.ts';
import { settingsShown } from './comp/ops.ts';
import { grownForGood } from './comp/grow.ts';
import { renderComp } from './comp/render.ts';
import { deleteMotion, findMotion, keepMotion, loadMotions, type KeptMotion } from './motionStore.ts';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** One in the list: what it is and what can be set, by the names the Inspector shows. */
export const motionShown = (m: Pick<KeptMotion, 'name' | 'about' | 'comp'>) => ({
  name: m.name,
  ...(m.about && { about: m.about }),
  shape: `${m.comp.w}×${m.comp.h}`,
  seconds: m.comp.duration,
  ...(m.comp.fixedEnds && { anyLength: `its way in (${m.comp.fixedEnds.in} s) and out (${m.comp.fixedEnds.out} s) keep their pace in a clip of any length` }),
  settings: settingsShown(m.comp).map(({ sets: _sets, ...s }) => s),
});

/** Three moments of it side by side (coming in, standing, going out) as a JPEG in base64. */
const pictureOf = async (comp: Comp): Promise<{ picture: string; moments: string[] }> => {
  const w = 400;
  const h = Math.max(1, Math.round((w * comp.h) / comp.w));
  const times = [Math.min(comp.fixedEnds?.in ?? 1, comp.duration) * 0.4, comp.duration / 2, comp.duration - Math.min(comp.fixedEnds?.out ?? 0.6, comp.duration) * 0.4];
  const canvas = document.createElement('canvas');
  canvas.width = w * 3 + 8;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, h);
  await Promise.all([...JSON.stringify(comp).matchAll(/"font":"([^"]{1,80})"/g)].slice(0, 6).map((f) => document.fonts?.load(`700 40px "${f[1]}"`).catch(() => undefined)));
  const cell = makeCanvas(w, h)!;
  times.forEach((t, n) => {
    cell.ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Over the grey a video is, so white and black words both show.
    cell.ctx.fillStyle = '#4a4e5a';
    cell.ctx.fillRect(0, 0, w, h);
    const layer = makeCanvas(w, h)!;
    renderComp(layer.ctx, comp, t, w, h);
    cell.ctx.drawImage(layer.canvas as CanvasImageSource, 0, 0);
    ctx.drawImage(cell.canvas as CanvasImageSource, n * (w + 4), 0);
  });
  return { picture: canvas.toDataURL('image/jpeg', 0.88).split(',')[1], moments: times.map((t) => `${Math.round(t * 100) / 100} s`) };
};

/** dhvani_app_my_animations in the window. */
export const motionsForAi = async (args: Record<string, unknown>): Promise<unknown> => {
  const action = str(args.action) || 'list';
  const all = await loadMotions();
  const asked = str(args.animation);
  const one = () => {
    const found = findMotion(all, asked);
    if (!found) throw new Error(`${asked ? `There is no animation called “${asked}” in My animations` : 'Give animation: its name'}. ${all.length ? `There are: ${all.map((m) => m.name).join(', ')}.` : 'None is kept yet.'}`);
    return found;
  };
  const compOf = (raw: unknown): Comp => {
    const comp = normalizeComp(raw);
    if (!comp?.layers.length) throw new Error('There is no animation to keep: it needs layers.');
    return comp;
  };
  const name = str(args.name).slice(0, 60);
  switch (action) {
    case 'list':
      return {
        animations: all.map(motionShown),
        note: all.length ? 'dhvani_app_add_comp {mine: its name, text, values: {setting: value}} puts one on the picture.' : 'None is kept yet. dhvani_app_my_animations {action: "keep", textId, name} keeps one that is on the picture.',
      };
    case 'read': {
      const m = one();
      return { ...motionShown(m), comp: grownForGood(m.comp), ...(args.picture === false ? {} : await pictureOf(m.comp)) };
    }
    case 'keep': {
      if (!name) throw new Error('Give name: what the user will look for it by.');
      const there = findMotion(all, name);
      if (there && args.replace !== true) throw new Error(`There is an animation called “${there.name}” already. Take another name, or give replace: true when the user wants this one in its place.`);
      const kept = await keepMotion({ id: there?.id, name, about: args.about === undefined ? there?.about : str(args.about), comp: { ...compOf(args.comp), name } });
      return { kept: motionShown(kept), ...(await pictureOf(kept.comp)), note: 'In Titles › Mine and in Motion › Mine, for every project. Its settings are rows in the Inspector.' };
    }
    case 'change': {
      const was = one();
      const other = name ? findMotion(all, name) : undefined;
      if (other && other.id !== was.id) throw new Error(`There is an animation called “${other.name}” already: take another name.`);
      const kept = await keepMotion({ id: was.id, name: name || was.name, about: args.about === undefined ? was.about : str(args.about), comp: args.comp ? compOf(args.comp) : was.comp });
      return { kept: motionShown(kept), ...(args.comp ? await pictureOf(kept.comp) : {}), note: 'Titles made from it before stay as they were.' };
    }
    case 'delete': {
      const was = one();
      await deleteMotion(was.id);
      return { deleted: was.name, note: 'Titles made from it stay.' };
    }
    default:
      throw new Error('action is list, read, keep, change or delete.');
  }
};

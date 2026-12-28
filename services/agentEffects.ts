/*
 * Effects and transitions made by AI apps (MCP tool dhvani_app_effects): the code checked
 * (services/comp/made.ts), built and timed on this computer's graphics card,
 * drawn on three samples for the AI app to look at, and kept under a name.
 */

import { makeCanvas } from './comp/canvas.ts';
import { madeUniforms } from './comp/effects.ts';
import { gpuAvailable, madeFault, timeMade } from './comp/gpu.ts';
import { MAX_CODE, MAX_SETTINGS, checkMade, checkTransition, cleanMade, cleanTransition, isTransitionCode, type MadeEffect, type MadeSetting } from './comp/made.ts';
import { normalizeComp, type Comp, type Layer } from './comp/model.ts';
import { renderComp } from './comp/render.ts';
import { deleteEffect, findEffect, loadEffects, saveEffect, transitionsNow } from './effectStore.ts';
import { cleanJoin, drawJoin, READY_JOINS, type Join } from './joins.ts';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** One in the list: what it is and what can be set, without its code. */
export const effectShown = (e: MadeEffect) => ({ name: e.name, ...(e.about && { about: e.about }), settings: e.settings });

/** What `change` makes of an effect: the fields given in place of its own; a setting given as null goes. */
export const effectWith = (was: MadeEffect | null, given: Record<string, unknown>): Record<string, unknown> => {
  const settings = given.settings && typeof given.settings === 'object' && !Array.isArray(given.settings) ? (given.settings as Record<string, MadeSetting | null>) : null;
  return {
    id: was?.id ?? '',
    name: str(given.name) || was?.name || '',
    about: given.about === undefined ? (was?.about ?? '') : str(given.about),
    code: typeof given.code === 'string' ? given.code : (was?.code ?? ''),
    settings: settings ? Object.fromEntries(Object.entries({ ...was?.settings, ...settings }).filter(([, s]) => s !== null)) : (given.settings ?? was?.settings ?? {}),
  };
};

/* ---------- how it looks ---------- */

const [W, H] = [320, 180];
const words: Partial<Layer> = { id: 'words', type: 'text', text: { text: 'Aa ধ্যান', font: 'Montserrat', weight: 800, size: 110, fill: '#ffffff', justify: 'center' }, transform: { position: [320, 220] } };
const scene: Partial<Layer>[] = [
  { ...words, text: { text: 'Dhvani', font: 'Montserrat', weight: 800, size: 90, fill: '#ffffff', justify: 'center' }, transform: { position: [320, 330] } },
  { id: 'sun', type: 'shape', shapes: [{ ty: 'ellipse', size: [150, 150] }, { ty: 'fill', color: '#ffd27a' }] as never, transform: { position: [440, 130] } },
  { id: 'hill', type: 'shape', shapes: [{ ty: 'ellipse', size: [620, 300] }, { ty: 'fill', color: '#2f6b4f' }] as never, transform: { position: [170, 350] } },
  { id: 'sky', type: 'solid', solid: { color: '#ffffff', w: 640, h: 360 }, effects: [{ type: 'gradientRamp', p: { start: [320, 0], startColor: '#26457d', end: [320, 360], endColor: '#e08a6a' } }] },
];
/** What the samples are, left to right, as the AI app is told. */
export const SAMPLES = ['on a word (a text layer)', 'on a whole picture (an adjustment layer)', 'on an empty layer (light or weather over a dark video)'];
const samplesOf = (made: MadeEffect, p: Record<string, unknown>): Comp[] => {
  const effects = [{ type: 'custom', made, p }];
  const comp = (layers: unknown[]) => normalizeComp({ w: 640, h: 360, fps: 30, duration: 10, bg: '#1a1d26', layers })!;
  return [
    comp([{ ...words, effects }]),
    comp([{ id: 'all', type: 'adjustment', effects }, ...scene]),
    comp([{ id: 'empty', type: 'solid', solid: { color: '#00000000', w: 640, h: 360 }, effects }]),
  ];
};

/** The effect on the samples (across) at each time (down), as one JPEG in base64. */
const sheet = async (made: MadeEffect, p: Record<string, unknown>, times: number[]): Promise<string> => {
  const canvas = document.createElement('canvas');
  canvas.width = W * 3 + 8;
  canvas.height = times.length * (H + 4) - 4;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const cell = makeCanvas(W, H)!;
  const errors = new Set<string>();
  await document.fonts?.load('800 60px Montserrat').catch(() => undefined);
  for (const [x, comp] of samplesOf(made, p).entries())
    for (const [y, t] of times.entries()) {
      cell.ctx.setTransform(1, 0, 0, 1, 0, 0);
      cell.ctx.clearRect(0, 0, W, H);
      renderComp(cell.ctx, comp, t, W, H, { errors });
      ctx.drawImage(cell.canvas as CanvasImageSource, x * (W + 4), y * (H + 4));
    }
  if (errors.size) throw new Error([...errors][0]);
  return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
};

/** Two shots for a transition's samples: a person in one light, then another place. */
const shots = (): [Comp, Comp] => [normalizeComp({ w: 640, h: 360, fps: 30, duration: 10, bg: '#1a1d26', layers: scene })!, normalizeComp({ w: 640, h: 360, fps: 30, duration: 10, bg: '#0d2b26', layers: [
  { ...words, text: { text: 'ধ্যান', font: 'Montserrat', weight: 800, size: 120, fill: '#0c1a18', justify: 'center' }, transform: { position: [320, 230] } },
  { id: 'moon', type: 'shape', shapes: [{ ty: 'star', points: 6, outerRadius: 90, innerRadius: 46 }, { ty: 'fill', color: '#ff7d5c' }] as never, transform: { position: [140, 110] } },
  { id: 'sky', type: 'solid', solid: { color: '#ffffff', w: 640, h: 360 }, effects: [{ type: 'gradientRamp', p: { start: [0, 0], startColor: '#8ff0d0', end: [640, 360], endColor: '#2f9be0' } }] },
] })!];
/** How far a transition is in its samples. */
export const STEPS = [0.1, 0.3, 0.45, 0.55, 0.7, 0.9];
/** A transition at six moments, three to a row, as one JPEG in base64. */
const passing = async (join: Join): Promise<string> => {
  const canvas = document.createElement('canvas');
  canvas.width = W * 3 + 8;
  canvas.height = H * 2 + 4;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await document.fonts?.load('800 60px Montserrat').catch(() => undefined);
  const [a, b] = shots().map((comp) => {
    const pic = makeCanvas(W, H)!;
    renderComp(pic.ctx, comp, 0, W, H);
    return pic.canvas as CanvasImageSource;
  });
  const errors = new Set<string>();
  for (const [n, progress] of STEPS.entries()) {
    const cell = makeCanvas(W, H)!;
    const after = progress >= 0.5;
    cell.ctx.drawImage(after ? b : a, 0, 0);
    drawJoin(cell, after ? a : b, join, { progress, after, time: progress * 0.8 }, errors);
    ctx.drawImage(cell.canvas as CanvasImageSource, (n % 3) * (W + 4), Math.floor(n / 3) * (H + 4));
  }
  if (errors.size) throw new Error([...errors][0]);
  return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
};
const triedTransition = async (raw: Record<string, unknown>, args: Record<string, unknown>) => {
  const wrong = checkTransition(raw);
  if (wrong) throw new Error(`Not kept, the code was not run. ${wrong}`);
  if (!gpuAvailable()) throw new Error('Made transitions are drawn by the graphics card, and WebGL 2 is not there on this computer (or Dhvani turned it off after a fault: starting it again may bring it back).');
  const made = cleanTransition({ ...raw, id: raw.id || crypto.randomUUID() })!;
  const values = (args.values && typeof args.values === 'object' ? args.values : {}) as Record<string, unknown>;
  const strange = Object.keys(values).find((k) => !Object.hasOwn(made.settings, k));
  if (strange) throw new Error(`values: there is no setting "${strange}". There are: ${Object.keys(made.settings).join(', ') || 'none'}.`);
  const hd = makeCanvas(1920, 1080)!;
  const ms = timeMade(made, { ...madeUniforms(made, values as never, { w: 1920, h: 1080, s: 1, pc: { t: 0.4 } }), progress: 0.5, dh_after: 0 }, hd);
  if (ms === undefined) throw new Error(`Not kept. The graphics card did not take the code (the lines are those of your code): ${madeFault(made) ?? 'it could not be drawn'}`);
  return { made, look: { picture: await passing({ made, p: values as never }), progress: STEPS, msAFullHdPicture: ms, ...(ms > SLOW_MS && { slow: `${ms} ms a picture is slow: the preview will stutter. Fewer turns of the loops make it quicker.` }) } };
};
const PUT_ON = 'On a cut of V1: dhvani_app_cut_effects {action: "set", at, transition: its name, seconds, p}. Between two clips: dhvani_app_edit_video_timeline {insert: {id, transition: "made", made: its name, p, seconds}}.';

/** A transition of both pictures an AI app asks for by name: Dhvani's own or a made one, with what is set on it. */
export const joinForAi = async (name: unknown, p: unknown): Promise<Join> => {
  await loadEffects().catch(() => undefined);
  const all = [...READY_JOINS, ...transitionsNow()];
  const made = findEffect(all, str(name));
  if (!made) throw new Error(`There is no transition called “${str(name)}”. There are: ${all.map((m) => m.name).join(', ')}.`);
  const given = p && typeof p === 'object' ? (p as Record<string, unknown>) : {};
  const strange = Object.keys(given).find((k) => !Object.hasOwn(made.settings, k));
  if (strange) throw new Error(`${made.name} has no setting "${strange}". It has: ${Object.keys(made.settings).join(', ') || 'none'}.`);
  return cleanJoin({ made, p: given })!;
};
/** The transitions of both pictures there are, as an AI app reads them. */
export const joinsShown = async () => {
  await loadEffects().catch(() => undefined);
  return { ready: READY_JOINS.map(effectShown), made: transitionsNow().map(effectShown) };
};

/** Slower than this on a full HD picture, and the user is better told: an MP4 has 30 pictures a second to draw. */
const SLOW_MS = 120;

/** Checked, built, timed and drawn; throws in words the AI app can act on. */
const tried = async (raw: Record<string, unknown>, args: Record<string, unknown>) => {
  const wrong = checkMade(raw);
  if (wrong) throw new Error(`Not kept, the code was not run. ${wrong}`);
  if (!gpuAvailable()) throw new Error('Made effects are drawn by the graphics card, and WebGL 2 is not there on this computer (or Dhvani turned it off after a fault: starting it again may bring it back).');
  const made = cleanMade({ ...raw, id: raw.id || crypto.randomUUID() })!;
  const values = (args.values && typeof args.values === 'object' ? args.values : {}) as Record<string, unknown>;
  const strange = Object.keys(values).find((k) => !Object.hasOwn(made.settings, k));
  if (strange) throw new Error(`values: there is no setting "${strange}". There are: ${Object.keys(made.settings).join(', ') || 'none'}.`);
  const hd = makeCanvas(1920, 1080)!;
  const ms = timeMade(made, madeUniforms(made, values as never, { w: 1920, h: 1080, s: 1, pc: { t: 0.5 } }), hd);
  if (ms === undefined) throw new Error(`Not kept. The graphics card did not take the code (the lines are those of your code): ${madeFault(made) ?? 'it could not be drawn'}`);
  const times = (Array.isArray(args.times) ? args.times : [0, 0.5, 1]).map(Number).filter((t) => t >= 0 && t < 10).slice(0, 4);
  return {
    made,
    look: {
      picture: await sheet(made, values, times.length ? times : [0]),
      across: SAMPLES,
      down: (times.length ? times : [0]).map((t) => `${t} s`),
      msAFullHdPicture: ms,
      ...(ms > SLOW_MS && { slow: `${ms} ms a picture is slow: the preview will stutter and an MP4 takes long. Fewer turns of the loops make it quicker.` }),
    },
  };
};

const triedAny = (raw: Record<string, unknown>, args: Record<string, unknown>) => (isTransitionCode(raw.code) ? triedTransition(raw, args) : tried(raw, args));

/** dhvani_app_effects in the window. */
export const effectsForAi = async (args: Record<string, unknown>): Promise<unknown> => {
  const action = str(args.action) || 'read';
  const effects = await loadEffects();
  const all = [...effects, ...transitionsNow()];
  const asked = str(args.effect);
  const one = () => {
    const found = findEffect(all, asked);
    if (!found) throw new Error(`${asked ? `There is no made effect called “${asked}”` : 'Give effect: its name'}. ${all.length ? `There are: ${all.map((e) => e.name).join(', ')}.` : 'None is kept yet.'}`);
    return found;
  };
  const free = (name: string, but?: string) => {
    const other = findEffect(all, name);
    if (name && other && other.id !== but) throw new Error(`There is an effect called “${other.name}” already. Change that one (action change), or take another name.`);
  };
  switch (action) {
    case 'read':
      if (asked) return one();
      return { effects: effects.map(effectShown), transitions: transitionsNow().map(effectShown), limits: { characters: MAX_CODE, settings: MAX_SETTINGS } };
    case 'try': {
      const { look } = await triedAny(effectWith(asked ? one() : null, { name: 'Try', ...args }), args);
      return { ...look, note: 'Nothing is kept yet: action make keeps it under a name.' };
    }
    case 'make': {
      free(str(args.name));
      const { made, look } = await triedAny(effectWith(null, args), args);
      await saveEffect(made);
      return { kept: effectShown(made), ...look, ...(isTransitionCode(made.code) && { note: PUT_ON }) };
    }
    case 'change': {
      const was = one();
      free(str(args.name), was.id);
      const { made, look } = await triedAny(effectWith(was, args), args);
      await saveEffect(made);
      return { kept: effectShown(made), ...look, note: 'Where it is on already it stays as it was: put it on again to use the changed one.' };
    }
    case 'delete': {
      const was = one();
      await deleteEffect(was.id);
      return { deleted: was.name, note: 'Titles that have it keep it.' };
    }
    default:
      throw new Error('action is read, try, make, change or delete.');
  }
};

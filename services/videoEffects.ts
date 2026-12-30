import { applyEffect, EFFECT_PARAMS, paramsOf } from './comp/effects.ts';
import type { AnyCanvas, Ctx2D } from './comp/canvas.ts';
import { cleanMade, madeMoves } from './comp/made.ts';
import { EFFECT_TYPES, normalizeComp, type Effect } from './comp/model.ts';
import { isExpr, isKeyed } from './comp/value.ts';

/*
 * Motion's effects on the video itself: on a stretch of V1 (V1Fx.effects) or
 * on a clip (VideoInsert.effects). The preview draws them over the video, frame
 * by frame (components/VideoEffects.tsx), and the MP4 with the same code
 * (services/videoExport.ts, server/lib/pageEffects.js), so both have one
 * picture. They go on the video's own picture first: green screen, glitch,
 * looks, size and place all come after.
 */

/** Effects of the engine's that change time have no other frames here to take from. */
const NOT_HERE = new Set(['echo', 'posterizeTime']);
/** The kinds that can go on a video. */
export const VIDEO_EFFECTS = EFFECT_TYPES.filter((t) => !NOT_HERE.has(t));
export const MOST_EFFECTS = 8;

const cleaned = new WeakMap<object, Effect[]>();
/** Saved effects made safe, as a comp's are; undefined for none. */
export const cleanEffects = (raw: unknown): Effect[] | undefined => {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  let list = cleaned.get(raw);
  if (!list) {
    list = (normalizeComp({ layers: [{ type: 'null', effects: raw.slice(0, MOST_EFFECTS) }] })?.layers[0].effects ?? []).filter((e) => !NOT_HERE.has(e.type));
    cleaned.set(raw, list);
    cleaned.set(list, list);
  }
  return list.length ? list : undefined;
};

/**
 * Lengths in effects are in px of a picture 1080 on its short side, whatever
 * the video's own size, so an effect looks the same on a 720p and a 4K video,
 * and in a small preview.
 */
export const effectUnit = (width: number, height: number) => Math.min(width, height) / 1080;

/** A centre in the middle of the picture for the effects that have one: theirs is a wide picture's. */
export const newEffect = (effect: Effect, width: number, height: number): Effect => {
  const params = EFFECT_PARAMS[effect.type];
  const s = effectUnit(width, height);
  return Array.isArray(params.center) && effect.p?.center === undefined ? { ...effect, p: { ...effect.p, center: [Math.round(width / s / 2), Math.round(height / s / 2)] } } : effect;
};

/** Draws `effects` on the picture already on `pic`, `t` seconds from where they start. */
export const drawEffects = (pic: { canvas: AnyCanvas; ctx: Ctx2D }, effects: Effect[], t: number, errors?: Set<string>) => {
  const { width: w, height: h } = pic.canvas;
  const s = effectUnit(w, h);
  for (const e of effects) applyEffect(pic, e, { w, h, s, whole: true, pc: { t, fps: 30, seed: 1, errors } });
};

/** The kinds that can take part of the picture away; a made one may too. */
const CLEARING = new Set(['linearWipe', 'radialWipe', 'venetianBlinds', 'custom']);
/** Whether a picture may show what is under it once they are on it. */
export const mayClear = (effects: Effect[] | undefined) => Boolean(effects?.some((e) => e.enabled !== false && CLEARING.has(e.type)));

/** Whether what they draw changes while the picture under them holds still. */
export const effectsMove = (effects: Effect[]): boolean => effects.some((e) => e.enabled !== false && (madeMoves(e.made) || Object.values(e.p ?? {}).some((p) => isExpr(p as never) || (isKeyed(p as never) && (p as { k: unknown[] }).k.length > 1))));

/** An effect said in short, for an AI app: its kind or name, and what is set on it. */
export const effectSaid = (e: Effect) => ({ ...(e.type === 'custom' ? { type: 'custom', effect: e.made?.name } : { type: e.type }), ...(e.enabled === false && { enabled: false }), p: e.p ?? {} });

/** What in effects given by an AI app will not be drawn, in words. */
export const effectsRefused = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return ['effects is a list, such as [{type: "glow", p: {radius: 30}}]'];
  if (raw.length > MOST_EFFECTS) return [`${MOST_EFFECTS} effects are the most on one stretch`];
  return raw.flatMap((e, n) => {
    const on = `Effect ${n + 1}`;
    const type = String((e as Effect | null)?.type);
    if (NOT_HERE.has(type)) return [`${on}: ${type} works on Motion's layers only`];
    if (type === 'custom' ? !cleanMade((e as Effect).made) : !(EFFECT_TYPES as string[]).includes(type)) return [`${on}: there is no effect "${type === 'custom' ? 'custom without its name' : type}" (there are: ${VIDEO_EFFECTS.join(', ')}, and the made ones: dhvani_app_effects)`];
    const known = paramsOf(cleanEffects([e])?.[0] ?? (e as Effect));
    return Object.keys((e as Effect).p ?? {}).filter((k) => !Object.hasOwn(known, k)).map((k) => `${on}: it has no setting "${k}" (it has: ${Object.keys(known).join(', ') || 'none'})`);
  });
};

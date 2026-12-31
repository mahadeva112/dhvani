import type { Effect } from './comp/model.ts';
import { cleanMasks, masksOn, type PathMask } from './clipMasks.ts';
import { cleanEffects } from './videoEffects.ts';
import { cleanChroma, cleanGlitch, cleanRamp, fitRamp, glitchBursts, rampSource, rampSpeedAt, rampSteps } from '../server/lib/clipFx.js';

/*
 * Effects on V1, the video itself: green screen, glitch, motion blur, a speed
 * ramp and stabilise, each over a stretch of it (a V1 piece, or all of it).
 * They are drawn on the video's own picture, before Frame and V1's Transform,
 * by the same sums as a clip's (server/lib/clipFx.js). V1 never moves on the
 * timeline, so a ramp keeps its stretch's length: what is slow in one part is
 * made up in the rest, and the dub stays in place.
 */

export interface V1Span {
  start: number;
  end: number;
}

/** What shows where a green screen went clear, or outside the masks: a colour, or a picture (a JPEG kept in the project). Black without it: nothing is under V1. */
export interface V1Backdrop {
  color?: string;
  image?: string;
}

export interface V1FxSettings {
  chroma?: { color: string; strength: number; spill: number };
  bg?: V1Backdrop;
  glitch?: { amount: number; every: number; seed: number };
  /** 0–1: the MP4 blends neighbouring frames. */
  motionBlur?: number;
  /** Steadied in the MP4; the preview shows it as it is. */
  stabilise?: boolean;
  /** Points {t: seconds into the stretch, v: speed against the rest of it}. */
  ramp?: { t: number; v: number }[];
  /** How the MP4 fills a ramp's slow parts: frames blended, or new ones made; unset repeats frames. */
  slow?: 'blend' | 'smooth';
  /** Motion's effects on the picture (services/videoEffects.ts), their time counted from the stretch's start. */
  effects?: Effect[];
  /** Seconds of that gone already at the start: the second half of a stretch cut in two goes on where it was. */
  effectsFrom?: number;
  /** Drawn masks (services/clipMasks.ts), before the effects; and their own seconds gone already at the start. */
  masks?: PathMask[];
  masksFrom?: number;
}
export type V1Fx = V1FxSettings & V1Span & { id: string };

/** "All of it" for a setting made before the video's length was known. */
const WHOLE = 360000;
const MIN_SPAN = 0.05;
const ms = (v: number) => Math.round(v * 1000) / 1000;
const HEX = /^#[0-9a-f]{6}$/i;

let made = 0;
const newId = () => `v1fx_${Date.now().toString(36)}_${++made}`;

const cleanSettings = (raw: Partial<V1FxSettings>): V1FxSettings => {
  const chroma = cleanChroma(raw.chroma);
  const glitch = cleanGlitch(raw.glitch);
  const ramp = cleanRamp(raw.ramp);
  const blur = typeof raw.motionBlur === 'number' && raw.motionBlur > 0 ? Math.min(1, raw.motionBlur) : 0;
  const image = typeof raw.bg?.image === 'string' && raw.bg.image.startsWith('data:image/jpeg;base64,') ? raw.bg.image : undefined;
  const effects = cleanEffects(raw.effects);
  const masks = cleanMasks(raw.masks);
  const color = typeof raw.bg?.color === 'string' && HEX.test(raw.bg.color) ? raw.bg.color.toLowerCase() : undefined;
  return {
    ...(effects && { effects }),
    ...(effects && Number(raw.effectsFrom) > 0 && { effectsFrom: ms(Number(raw.effectsFrom)) }),
    ...(masks && { masks }),
    ...(masks && Number(raw.masksFrom) > 0 && { masksFrom: ms(Number(raw.masksFrom)) }),
    ...(chroma && { chroma }),
    ...((chroma || masks) && (image || color) && { bg: image ? { image } : { color } }),
    ...(glitch && { glitch }),
    ...(blur && { motionBlur: blur }),
    ...(raw.stabilise === true && { stabilise: true }),
    ...(ramp && { ramp }),
    ...(ramp && (raw.slow === 'blend' || raw.slow === 'smooth') && { slow: raw.slow }),
  };
};
const isEmpty = (s: V1FxSettings) => Object.keys(s).length === 0;
const settingsOf = ({ id: _id, start: _s, end: _e, ...rest }: V1Fx): V1FxSettings => rest;

/** Its effects' and its masks' clocks, for a stretch that starts `by` seconds into `e`. */
export const later = (e: V1FxSettings, by: number): Partial<V1FxSettings> =>
  by > 0.0005 ? { ...(e.effects && { effectsFrom: ms((e.effectsFrom ?? 0) + by) }), ...(e.masks && { masksFrom: ms((e.masksFrom ?? 0) + by) }) } : {};

/** Saved effects made safe: in time order, none over another, only those that do something. */
export const cleanV1Fx = (raw: unknown): V1Fx[] => {
  if (!Array.isArray(raw)) return [];
  const list = raw
    .filter((e): e is V1Fx => Boolean(e) && Number.isFinite(e.start) && Number.isFinite(e.end))
    .map((e) => ({ id: typeof e.id === 'string' ? e.id : newId(), start: ms(Math.max(0, e.start)), end: ms(e.end), ...cleanSettings(e) }))
    .sort((a, b) => a.start - b.start);
  const out: V1Fx[] = [];
  for (const e of list) {
    const start = Math.max(e.start, out[out.length - 1]?.end ?? 0);
    if (e.end - start < MIN_SPAN || isEmpty(settingsOf(e))) continue;
    out.push(start === e.start ? e : { ...e, ...later(e, start - e.start), start, ramp: undefined });
  }
  return out.slice(0, 200);
};

export const v1FxAt = (list: V1Fx[] | undefined, t: number): V1Fx | null => list?.find((e) => t >= e.start && t < e.end) ?? null;
/** The effects on a stretch, as the Inspector shows them: those at its middle. */
export const v1FxOn = (list: V1Fx[] | undefined, span: V1Span): V1FxSettings => {
  const at = v1FxAt(list, (span.start + Math.min(span.end, WHOLE)) / 2);
  return at ? settingsOf(at) : {};
};

/** The stretch the Inspector's masks are for, as `effectStretch` says it for the effects. */
export const maskStretch = (list: V1Fx[] | undefined, span: V1Span, t: number): V1Span & { masks?: PathMask[]; bg?: V1Backdrop; from: number } => {
  const others = (list ?? []).filter((e) => e.masks && e.end > span.start && e.start < span.end);
  const here = others.find((e) => t >= e.start && t < e.end);
  if (here) return { start: Math.max(span.start, here.start), end: Math.min(span.end, here.end), masks: here.masks, bg: here.bg, from: ms((here.masksFrom ?? 0) + Math.max(0, span.start - here.start)) };
  return { start: Math.max(span.start, ...others.filter((e) => e.end <= t).map((e) => e.end)), end: Math.min(span.end, ...others.filter((e) => e.start > t).map((e) => e.start)), from: 0 };
};

/**
 * The stretch the Inspector's Motion effects are for: the one with effects at
 * `t`, or, with none there, what is free of them round it inside `span`; so a
 * short one (an AI app's) is seen and changed by itself, and never lost under
 * one put on all of the video.
 */
export const effectStretch = (list: V1Fx[] | undefined, span: V1Span, t: number): V1Span & { effects?: Effect[]; from: number } => {
  const others = (list ?? []).filter((e) => e.effects && e.end > span.start && e.start < span.end);
  const here = others.find((e) => t >= e.start && t < e.end);
  if (here) return { start: Math.max(span.start, here.start), end: Math.min(span.end, here.end), effects: here.effects, from: ms((here.effectsFrom ?? 0) + Math.max(0, span.start - here.start)) };
  return { start: Math.max(span.start, ...others.filter((e) => e.end <= t).map((e) => e.end)), end: Math.min(span.end, ...others.filter((e) => e.start > t).map((e) => e.start)), from: 0 };
};

/**
 * `patch` put on the stretch `span`, the rest of the video left as it was. A
 * stretch with other effects in part of it keeps them there; a speed ramp is
 * the one thing that must have the whole stretch to itself.
 */
export const setV1Fx = (list: V1Fx[] | undefined, span: V1Span, patch: Partial<V1FxSettings>): V1Fx[] => {
  const was = list ?? [];
  const start = ms(span.start);
  const end = ms(span.end);
  if (end - start < MIN_SPAN) return was;
  const out: V1Fx[] = [];
  for (const e of was) {
    if (e.end <= start || e.start >= end) {
      out.push(e);
      continue;
    }
    // What sticks out on either side stays; a ramp cut short is no longer that ramp.
    if (e.start < start) out.push({ ...e, end: start, ramp: undefined });
    if (e.end > end) out.push({ ...e, ...later(e, end - e.start), id: newId(), start: end, ramp: undefined });
  }
  const inside = was.filter((e) => e.end > start && e.start < end);
  if (patch.ramp) out.push({ id: inside[0]?.id ?? newId(), start, end, ...v1FxOn(was, { start, end }), ...patch });
  else {
    const edges = [...new Set([start, end, ...inside.flatMap((e) => [e.start, e.end]).filter((t) => t > start && t < end)])].sort((a, b) => a - b);
    for (let n = 0; n + 1 < edges.length; n++) {
      const part = { start: edges[n], end: edges[n + 1] };
      const e = v1FxAt(was, (part.start + part.end) / 2);
      const whole = e && e.start >= part.start - 1e-6 && e.end <= part.end + 1e-6;
      out.push({ id: whole ? e.id : newId(), ...part, ...(e ? { ...settingsOf(e), ...(!whole && { ramp: undefined }), ...later(e, part.start - e.start) } : {}), ...patch, ...(patch.effects && { effectsFrom: (patch.effectsFrom ?? 0) + part.start - start }), ...(patch.masks && { masksFrom: (patch.masksFrom ?? 0) + part.start - start }) });
    }
  }
  /** Its settings as they are `by` seconds in, to tell whether the next stretch only goes on. */
  const sameOn = (e: V1Fx, by: number) => {
    const { effectsFrom = 0, masksFrom = 0, ...rest } = settingsOf(e);
    return JSON.stringify([rest, e.effects && ms(effectsFrom + by), e.masks && ms(masksFrom + by)]);
  };
  // Two stretches side by side with the same effects are one.
  const joined: V1Fx[] = [];
  for (const e of cleanV1Fx(out)) {
    const last = joined[joined.length - 1];
    if (last && Math.abs(last.end - e.start) < 1e-6 && !last.ramp && !e.ramp && sameOn(last, last.end - last.start) === sameOn(e, 0)) last.end = e.end;
    else joined.push({ ...e });
  }
  return joined;
};

/** The motion blur V1 had on its Transform (before 2026-12-22), as an effect over all of it. */
export const withOldBlur = (list: V1Fx[], motionBlur: number | undefined): V1Fx[] =>
  motionBlur && motionBlur > 0 ? setV1Fx(list, { start: 0, end: WHOLE }, { motionBlur: Math.min(1, motionBlur) }) : list;

const stepsKept = new WeakMap<object, ReturnType<typeof rampSteps>>();
const fitted = new WeakMap<object, { t: number; v: number }[]>();
const rampOf = (e: V1Fx) => {
  if (!e.ramp) return null;
  let ramp = fitted.get(e);
  if (!ramp) {
    ramp = fitRamp(e.ramp, e.end - e.start) as { t: number; v: number }[];
    fitted.set(e, ramp);
    stepsKept.set(e, rampSteps(ramp, e.end - e.start));
  }
  return { ramp, steps: stepsKept.get(e)! };
};

/** Which moment of the video's file shows at `t`, and how fast it goes there: `t` itself but for a speed ramp. */
export const v1SourceTime = (list: V1Fx[] | undefined, t: number): { t: number; rate: number } => {
  const e = v1FxAt(list, t);
  const r = e && rampOf(e);
  return e && r ? { t: e.start + rampSource(r.steps, t - e.start), rate: rampSpeedAt(r.ramp, t - e.start) } : { t, rate: 1 };
};

/** What the preview and the MP4 draw for a stretch: its glitch as bursts, its ramp made to keep the length. */
export const v1FxDrawn = (e: V1Fx) => ({
  start: e.start,
  end: e.end,
  ...(e.chroma && { chroma: e.chroma, bg: e.bg }),
  ...(e.glitch && { glitch: glitchBursts(e.glitch, Math.min(3600, e.end - e.start)), glitchAmount: e.glitch.amount }),
  ...(e.motionBlur && { motionBlur: e.motionBlur }),
  ...(e.stabilise && { stabilise: true }),
  ...(e.ramp && { ramp: rampOf(e)!.ramp, ...(e.slow && { slow: e.slow }) }),
  ...(e.effects?.some((x) => x.enabled !== false) && { effects: e.effects, effectsFrom: e.effectsFrom ?? 0 }),
  ...(masksOn(e.masks) && { masks: e.masks, masksFrom: e.masksFrom ?? 0, bg: e.bg }),
});
/** The effects the stretch `from`–`to` of an export reaches, as sent to the server. */
export const v1FxForExport = (list: V1Fx[] | undefined, from: number, to: number) => (list ?? []).filter((e) => e.end > from && e.start < to).map(v1FxDrawn);

/** What V1 has of its own on a stretch, in words: a new video laid over it there would cover all of that. */
export const v1OwnOn = (list: V1Fx[] | undefined, span: { start: number; end: number }): string[] => {
  const found = new Set<string>();
  for (const e of list ?? []) {
    if (e.end <= span.start + 1e-3 || e.start >= span.end - 1e-3) continue;
    if (rampOf(e)) found.add('a speed change');
    if (masksOn(e.masks)) found.add('a mask');
    if (e.chroma) found.add('a green screen');
    if (e.stabilise) found.add('Stabilise');
    if (e.glitch || e.motionBlur || e.effects?.some((x) => x.enabled !== false)) found.add('an effect');
  }
  return [...found];
};

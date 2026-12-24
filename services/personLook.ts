import { lookMath, type LookMath, type VideoLook } from './videoLooks.ts';

/*
 * Looks on the person alone, or on what is behind them (Mock, 2026-12-24),
 * and the background blur. The person is cut out by the app's own cutter
 * (services/personCutout.ts). They go on the video's own picture, before
 * anything is laid over it: a clip over V1 is not touched by V1's.
 */

export type PersonOnly = 'person' | 'background';
/** What one look does by person: its colours on one side of the cut, and how much what is behind is blurred. */
export interface PersonPass {
  only?: PersonOnly;
  math?: LookMath;
  /** 0–1. */
  blur: number;
  show?: boolean;
}

/** How much of the cut's edge fades, and how far it is grown, for all of these. */
export const PERSON_EDGE = 0.3;
export const PERSON_GROW = 0;

const plain = (m: LookMath) =>
  m.matrix.every((v, i) => Math.abs(v - (i % 4 === 0 ? 1 : 0)) < 1e-4) && m.slope.every((v) => Math.abs(v - 1) < 1e-4) && m.intercept.every((v) => Math.abs(v) < 1e-4) && m.gamma.every((v) => Math.abs(v - 1) < 1e-4) && !m.curves && !m.lut && !m.hues && !m.key && !m.fx;

/** What of a look needs the person cut out; null when none of it does. */
export const personPass = (look: Pick<VideoLook, 'look' | 'strength' | 'nodes' | 'grade' | 'key' | 'fx' | 'only' | 'showOnly'>): PersonPass | null => {
  if (!(look.strength > 0)) return null;
  const blur = Math.round(Math.min(1, Math.max(0, look.fx?.blur ?? 0)) * Math.min(1, look.strength) * 100) / 100;
  if (!look.only) return blur > 0 ? { blur } : null;
  const math = lookMath(look);
  const show = look.showOnly === true;
  if (plain(math) && !(blur > 0) && !show) return null;
  return { only: look.only, ...(!plain(math) && { math }), blur, ...(show && { show }) };
};

/** The looks on the lane that need the person cut out, with what each does. */
export const personPasses = (looks: VideoLook[]): (PersonPass & { id: string; start: number; end: number })[] =>
  looks.flatMap((l) => {
    const pass = personPass(l);
    return pass ? [{ ...pass, id: l.id, start: l.start, end: l.end }] : [];
  });

/** A background blur's strength as a Gaussian's sigma, as a share of the picture's height. */
export const personBlurSigma = (blur: number) => Math.min(1, Math.max(0, blur)) * 0.028;

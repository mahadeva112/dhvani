import type { AudioSegment } from '../types';
import type { SyncPreviewUnit } from './syncService';
import { timeLine, TYPICAL_SYLLABLES_PER_SECOND } from './speechTiming.ts';
import { QUICK_RATE, withLineRate } from './linePlaces.ts';

/**
 * Before a dub: the lines that would run past their place, and what can bring
 * each one in without changing what it says. In this order:
 *
 * 1. 'speed': the same words read a little faster, up to QUICK_RATE, where a
 *    voice still sounds natural. No word is touched while this is enough;
 * 2. 'wording': past that, a shorter wording that says exactly the same
 *    (server/lib/strictWording.js), read a little faster if it still needs it;
 * 3. 'stuck': too little time for any wording that says it all. Its own words
 *    stay, read at QUICK_RATE, and the window says how far it still runs over.
 *
 * "Enough" is the app's own rule for a line that fits: no more than `allowed`
 * seconds past its place (ALLOWED_OVERFLOW for the precision picked).
 *
 * Pure: it plans and applies, and asks nothing of the voice or the text model.
 * Lengths are the preview's estimate, so a line can still come out a little
 * different once it is voiced.
 */

/** A new wording is asked for at the length that fits read this fast, so fewer words have to give. */
const AIM_RATE = 1.1;
/** The most of a line a shorter wording may cut (server/lib/syncRewrite.js MAX_CUT_SHARE). */
const MAX_CUT_SHARE = 0.35;
const EPS = 1e-6;

export type FitKind = 'speed' | 'wording' | 'stuck';

export interface FitItem {
  unit: SyncPreviewUnit;
  kind: FitKind;
  /** The speed for the line's own words: what brings them in, or the most that still sounds natural. */
  rate: number;
  /** Seconds they still run past the line's place at that speed. */
  over: number;
  /** Characters a new wording should aim for. */
  targetChars: number;
}

/** The speed at which `seconds` of speech end by `slot`, rounded up to a hundredth and never past QUICK_RATE, and what is still over. */
export const speedFor = (seconds: number, slot: number) => {
  const rate = Math.min(QUICK_RATE, Math.max(1, Math.ceil((seconds / Math.max(0.05, slot)) * 100 - EPS) / 100));
  return { rate, over: Math.max(0, seconds / rate - slot) };
};

/** How long the line lasts at the voice's own speed. */
const atOne = (unit: SyncPreviewUnit) => unit.estimate * (unit.rate ?? 1);

/** What to do about each line the preview calls too long; lines that fit are left out. */
export const planFit = (units: SyncPreviewUnit[], allowed: number): FitItem[] =>
  units
    .filter((unit) => unit.status === 'long')
    .map((unit) => {
      const seconds = atOne(unit);
      const own = speedFor(seconds, unit.slot);
      const chars = unit.text.trim().length;
      const targetChars = Math.max(1, Math.min(chars, Math.floor((chars * AIM_RATE * unit.slot) / Math.max(0.05, seconds))));
      const kind: FitKind = own.over <= allowed + EPS ? 'speed' : targetChars < chars * (1 - MAX_CUT_SHARE) ? 'stuck' : 'wording';
      return { unit, kind, ...own, targetChars };
    });

/** The speed a new wording of the line needs, from how much less there is to say; null when it still doesn't fit. */
export const speedOfWording = (unit: SyncPreviewUnit, text: string, allowed: number): { rate: number; over: number } | null => {
  const pace = unit.expert?.rate ?? TYPICAL_SYLLABLES_PER_SECOND;
  const pauses = unit.expert?.pauses;
  const before = timeLine(unit.text, pace, pauses).seconds;
  if (!(before > 0)) return null;
  const speed = speedFor((atOne(unit) * timeLine(text, pace, pauses).seconds) / before, unit.slot);
  return speed.over <= allowed + EPS ? speed : null;
};

/** One fix the user took: the line's new words (none: as they are) and the speed they are read at. */
export interface FitFix {
  unit: SyncPreviewUnit;
  text?: string;
  rate: number;
}

/**
 * The script with the fixes in, as one change. `spread` lays a line's new
 * words over its cues (distributeLineText). The speed goes on the line's first
 * cue, with the words it was set for, as a stretch on Review's dub lane does.
 */
export const applyFit = (segments: AudioSegment[], fixes: FitFix[], spread: (text: string, cueTexts: string[]) => string[]): AudioSegment[] => {
  const next = new Map<string, AudioSegment>();
  const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
  const textOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
  for (const { unit, text, rate } of fixes) {
    const cues = unit.cueIds.map((id) => byId.get(String(id))).filter((seg): seg is AudioSegment => Boolean(seg));
    if (cues.length === 0) continue;
    const texts = text ? spread(text, cues.map(textOf)) : null;
    cues.forEach((cue, i) => next.set(String(cue.id), texts ? { ...cue, textTarget: texts[i] ?? '', targetText: texts[i] ?? '' } : cue));
    const first = next.get(String(cues[0].id))!;
    // The line's words as Sync joins them from its cues (server/lib/syncUnits.js).
    const words = text ? cues.map((cue) => textOf(next.get(String(cue.id))!).trim()).filter(Boolean).join(' ') : unit.text;
    const { dubPlace, ...rest } = first;
    const place = withLineRate(dubPlace ?? null, { text: words }, rate);
    next.set(String(first.id), place ? { ...rest, dubPlace: place } : rest);
  }
  return segments.map((seg) => next.get(String(seg.id)) ?? seg);
};

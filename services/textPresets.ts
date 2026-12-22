/*
 * Your own text presets: everything about a text but its words, time and
 * place, kept under a name on this computer to use again on any text in any
 * project: its font, size and the size of its shapes, colours, effect and
 * fine look, a ready-made title's parts, and its animation with every number
 * set by hand. They go into a .dhvanipreset file with the other looks
 * (presetShare, kind textLooks), so a colleague gets them exactly.
 *
 * Looks saved before presets held animation still load: they set the look only.
 */

import { normalizeTextItems, type TextItem } from './textOverlay.ts';

/** What a preset keeps (each part optional, so an old saved look is a preset too). */
export type TextPresetLook = Partial<
  Pick<
    TextItem,
    | 'font'
    | 'size'
    | 'bold'
    | 'color'
    | 'accent'
    | 'effect'
    | 'shade'
    | 'shapeSize'
    | 'title'
    | 'titleTune'
    | 'animIn'
    | 'animOut'
    | 'loop'
    | 'animSeconds'
    | 'outSeconds'
    | 'loopSpeed'
    | 'amounts'
    | 'preset'
    | 'tune'
    | 'build'
  >
>;
export interface SavedTextPreset {
  id: string;
  label: string;
  look: TextPresetLook;
}

export const TEXT_PRESETS_KEY = 'dhvani.textLooks.v1';
/** Sent when the saved presets change, so every open list shows the same. */
export const TEXT_PRESETS_EVENT = 'dhvani:text-presets';

const LOOK_KEYS = ['font', 'size', 'bold', 'color', 'accent', 'effect', 'shade', 'shapeSize'] as const;
const TITLE_KEYS = ['title', 'titleTune'] as const;
const MOTION_KEYS = ['animIn', 'animOut', 'loop', 'animSeconds', 'outSeconds', 'loopSpeed', 'amounts', 'preset', 'tune', 'build'] as const;

/** What to keep from a text: its look, its animation, or both. */
export interface PresetParts {
  look: boolean;
  motion: boolean;
}

/** A text's preset: the parts asked for, nothing about its words, time or place. */
export const presetOfText = (item: TextItem, parts: PresetParts = { look: true, motion: true }): TextPresetLook => {
  const keys: readonly (keyof TextPresetLook)[] = [...(parts.look ? [...LOOK_KEYS, ...TITLE_KEYS] : []), ...(parts.motion ? MOTION_KEYS : [])];
  const out: Record<string, unknown> = {};
  for (const k of keys) if (item[k] !== undefined) out[k] = item[k];
  // A plain text keeps "no title", so using it on a title makes that title plain again only when asked: leave it out.
  if (out.title === 'none') delete out.title;
  return JSON.parse(JSON.stringify(out)) as TextPresetLook;
};

/** What a preset holds, for its label: "look", "animation" or both. */
export const presetHolds = (look: TextPresetLook): PresetParts => ({
  look: LOOK_KEYS.some((k) => look[k] !== undefined) || look.title !== undefined,
  motion: MOTION_KEYS.some((k) => look[k] !== undefined),
});

/**
 * A preset used on a text: the text with what the preset holds, made safe
 * (a preset from a file is checked as a saved project is). Its words, time
 * and place stay. Of an animation, what the preset leaves out goes back to
 * none, so it plays as it was saved.
 */
export const applyTextPreset = (item: TextItem, look: TextPresetLook): TextItem => {
  const holds = presetHolds(look);
  const next: Record<string, unknown> = { ...item };
  if (holds.motion) {
    for (const k of ['amounts', 'preset', 'tune', 'build'] as const) next[k] = undefined;
  }
  for (const [k, v] of Object.entries(look)) {
    if ((LOOK_KEYS as readonly string[]).includes(k) || (TITLE_KEYS as readonly string[]).includes(k) || (MOTION_KEYS as readonly string[]).includes(k)) next[k] = v;
  }
  // The size of its shapes goes with the look: a look saved with none sizes them with the text.
  if (holds.look && !('shapeSize' in look)) next.shapeSize = undefined;
  const [clean] = normalizeTextItems([next]);
  return clean ? { ...clean, start: item.start, end: item.end, x: item.x, y: item.y, text: item.text, sub: item.sub } : item;
};

/** The presets kept on this computer. */
export const loadTextPresets = (): SavedTextPreset[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(TEXT_PRESETS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && typeof p.label === 'string' && p.look && typeof p.look === 'object') : [];
  } catch {
    return [];
  }
};

/** Keeps the presets and tells the open lists. */
export const storeTextPresets = (next: SavedTextPreset[]) => {
  try {
    localStorage.setItem(TEXT_PRESETS_KEY, JSON.stringify(next));
  } catch {
    /* the presets stay for this session */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(TEXT_PRESETS_EVENT));
};

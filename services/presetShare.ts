/**
 * Presets to share, like DaVinci's preset export: the looks and settings a
 * user saved under their own names go into one .dhvanipreset file, and a
 * colleague imports it into their copy. Import only adds: nothing of theirs
 * is changed or removed. A preset whose name they already use comes in as
 * "Name (2)", unless it is the very same preset, which is skipped.
 */

import type { SrtOptions } from './srtService';
import { MY_STYLE_EVENT, MY_STYLE_KEY, isTrait } from './myStyle.ts';
import { PROMPT_SETS_EVENT, PROMPT_SETS_KEY, isPromptSet } from './threeStep.ts';

export const PRESET_FILE_FORMAT = 'dhvani-presets';
export const PRESET_FILE_EXTENSION = '.dhvanipreset';
export const PRESETS_IMPORTED_EVENT = 'dhvani:presets-imported';

export type PresetKind = 'captionLooks' | 'textLooks' | 'myStyle' | 'srtPresets' | 'syncPresets' | 'translationPrompts' | 'threeStepPrompts' | 'glossary';

type Item = Record<string, unknown>;

interface KindSpec {
  kind: PresetKind;
  label: string;
  hint: string;
  storageKey: string;
  /** The field that holds the name the user sees. */
  nameField: string;
  /** Whether a stored or imported entry is whole. */
  valid: (item: Item) => boolean;
  /** A new id for an imported preset, so it never takes the place of one already here. */
  newId?: (n: number) => string;
  /** After writing, the events the open panels listen for. */
  events?: string[];
  max?: number;
}

const isObj = (v: unknown): v is Item => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string' && v.trim() !== '';
const stamp = () => Date.now().toString(36);

export type SavedSrtPreset = { name: string; options: SrtOptions; maxCps?: number };

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max;

const isSrtPreset = (preset: Item): preset is SavedSrtPreset => {
  const opts = preset.options;
  return typeof preset.name === 'string' && str(preset.name) && preset.name.trim().length <= 60 && isObj(opts) &&
    inRange(opts.maxWordsPerLine, 1, 15) && Number.isInteger(opts.maxWordsPerLine) &&
    inRange(opts.maxLinesPerCue, 1, 3) && Number.isInteger(opts.maxLinesPerCue) &&
    inRange(opts.maxCharsPerLine, 15, 50) && Number.isInteger(opts.maxCharsPerLine) &&
    inRange(opts.maxDurationSeconds, 1, 10) && typeof opts.includePunctuation === 'boolean' &&
    (opts.fillLines === undefined || typeof opts.fillLines === 'boolean') &&
    (opts.removeSpeakerLabel === undefined || typeof opts.removeSpeakerLabel === 'boolean') &&
    (opts.frameRate === undefined || opts.frameRate === 0 || inRange(opts.frameRate, 1, 120)) &&
    (opts.minGapFrames === undefined || (inRange(opts.minGapFrames, 0, 2) && Number.isInteger(opts.minGapFrames))) &&
    (opts.captionHold === undefined || ['voice', 'bridge', 'hold'].includes(opts.captionHold as string)) &&
    (opts.bridgeSeconds === undefined || inRange(opts.bridgeSeconds, 0.2, 5)) &&
    (preset.maxCps === undefined || inRange(preset.maxCps, 5, 40));
};

export const PRESET_KINDS: KindSpec[] = [
  {
    kind: 'captionLooks',
    label: 'Caption looks',
    hint: 'Your saved caption looks (Video edit → Style)',
    storageKey: 'dhvani.captionPresets.v1',
    nameField: 'label',
    valid: (p) => str(p.id) && str(p.label) && isObj(p.style),
    newId: (n) => `my-${stamp()}-${n}`,
    events: ['dhvani-caption-looks'],
  },
  {
    kind: 'textLooks',
    label: 'Text presets',
    hint: 'Your text presets: look and animation (Video edit → Text)',
    storageKey: 'dhvani.textLooks.v1',
    nameField: 'label',
    valid: (p) => str(p.id) && str(p.label) && isObj(p.look),
    newId: (n) => `tl${stamp()}${n}`,
  },
  {
    kind: 'myStyle',
    label: 'My style',
    hint: 'What Story learned from your edits (Video edit → AI tools → Story)',
    storageKey: MY_STYLE_KEY,
    nameField: 'name',
    valid: (p) => isTrait(p),
    newId: (n) => `st${stamp()}${n}`,
    events: [MY_STYLE_EVENT],
  },
  {
    kind: 'srtPresets',
    label: 'SRT presets',
    hint: 'Subtitle cutting and timing settings',
    storageKey: 'dhvani.srtPresets.v1',
    nameField: 'name',
    valid: isSrtPreset,
  },
  {
    kind: 'syncPresets',
    label: 'Sync presets',
    hint: 'Named sync settings (Sync settings → Saved preset)',
    storageKey: 'dhvani_named_sync_presets',
    nameField: 'name',
    valid: (p) => str(p.name) && isObj(p.options),
    max: 30,
  },
  {
    kind: 'translationPrompts',
    label: 'Translation prompts',
    hint: 'Your own prompts (Translation style → Your prompts)',
    storageKey: 'dhvani_saved_prompts',
    nameField: 'name',
    valid: (p) => str(p.id) && String(p.id).startsWith('my_') && str(p.name) && typeof p.prompt === 'string',
    newId: (n) => `my_${stamp()}${n}`,
  },
  {
    kind: 'threeStepPrompts',
    label: '3-Step prompts',
    hint: 'Your own 3-Step Script prompts (3-Step Script → Prompts)',
    storageKey: PROMPT_SETS_KEY,
    nameField: 'name',
    valid: (p) => isPromptSet(p) && String(p.name).trim().length <= 60 && [p.step1, p.step2, p.step3].every((t) => String(t).length <= 60000),
    newId: (n) => `tsp_${stamp()}${n}`,
    events: [PROMPT_SETS_EVENT],
  },
  {
    kind: 'glossary',
    label: 'Glossary terms',
    hint: 'Names and words kept the same in every dub',
    storageKey: 'dhvani_glossary_terms',
    nameField: 'source',
    valid: (p) => str(p.id) && str(p.source) && (p.policy === 'keep' || p.policy === 'prefer'),
    newId: (n) => `g_${stamp()}${n}`,
    events: ['dhvani:glossary-changed'],
  },
];

export const kindSpec = (kind: PresetKind) => PRESET_KINDS.find((k) => k.kind === kind)!;

export const presetName = (kind: PresetKind, item: Item): string => {
  const name = String(item[kindSpec(kind).nameField] ?? '');
  return kind === 'glossary' && str(item.language) ? `${name} · ${item.language}` : name;
};

/** Reads one kind's list as it is stored, keeping only whole entries. */
export const parseStored = (kind: PresetKind, raw: string | null | undefined): Item[] => {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((p): p is Item => isObj(p) && kindSpec(kind).valid(p)) : [];
  } catch {
    return [];
  }
};

export type PresetLists = Partial<Record<PresetKind, Item[]>>;

export interface PresetFile {
  format: typeof PRESET_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  presets: PresetLists;
}

/** The file for the picked presets; kinds with nothing picked are left out. */
export const buildPresetFile = (lists: PresetLists, now = new Date()): PresetFile => {
  const presets: PresetLists = {};
  for (const { kind } of PRESET_KINDS) {
    const list = lists[kind];
    if (list && list.length) presets[kind] = list;
  }
  return { format: PRESET_FILE_FORMAT, version: 1, exportedAt: now.toISOString(), presets };
};

export const presetFileName = (lists: PresetLists, now = new Date()) => {
  const kinds = PRESET_KINDS.filter((k) => lists[k.kind]?.length);
  const what = kinds.length === 1 ? kinds[0].label.toLowerCase().replace(/\s+/g, '-') : 'presets';
  return `dhvani-${what}-${now.toISOString().slice(0, 10)}${PRESET_FILE_EXTENSION}`;
};

/**
 * Reads a preset file. Also takes the older Sync settings export
 * (dhvani-sync-presets.json), so files people already sent each other still work.
 */
export const parsePresetFile = (text: string): PresetLists => {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('This is not a Dhvani preset file.');
  }
  if (isObj(data) && data.format === 'dhvani-sync-presets' && Array.isArray(data.presets)) {
    const list = data.presets.filter((p): p is Item => isObj(p) && kindSpec('syncPresets').valid(p));
    if (!list.length) throw new Error('This file has no presets in it.');
    return { syncPresets: list };
  }
  if (!isObj(data) || data.format !== PRESET_FILE_FORMAT || !isObj(data.presets)) throw new Error('This is not a Dhvani preset file.');
  if (typeof data.version === 'number' && data.version > 1) throw new Error('This preset file is from a newer Dhvani. Update Dhvani, then import it again.');
  const out: PresetLists = {};
  for (const { kind, valid } of PRESET_KINDS) {
    const list = (data.presets as Item)[kind];
    if (!Array.isArray(list)) continue;
    const good = list.filter((p): p is Item => isObj(p) && valid(p));
    if (good.length) out[kind] = good;
  }
  if (!Object.keys(out).length) throw new Error('This file has no presets in it.');
  return out;
};

/** A preset with its name and id left out: two presets are the same preset when these match. */
const body = (kind: PresetKind, item: Item) => {
  const { id: _id, savedAt: _savedAt, ...rest } = item;
  const spec = kindSpec(kind);
  if (spec.nameField !== 'source') delete rest[spec.nameField];
  return stable(rest);
};
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(',')}]` : isObj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null';

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export interface MergeResult {
  list: Item[];
  added: number;
  renamed: number;
  skipped: number;
  /** Left out because the list is full (Sync presets keep 30). */
  full: number;
}

/**
 * Adds imported presets to the ones here. Nothing here changes. The same
 * preset again is skipped; a different one under a name already used comes
 * in as "Name (2)". Glossary terms are matched by term and language.
 */
export const mergePresets = (kind: PresetKind, here: Item[], incoming: Item[], now = Date.now()): MergeResult => {
  const spec = kindSpec(kind);
  const list = [...here];
  let added = 0;
  let renamed = 0;
  let skipped = 0;
  let full = 0;
  incoming.forEach((raw, n) => {
    if (!spec.valid(raw)) return;
    const item: Item = { ...raw };
    const name = String(item[spec.nameField]).trim();
    const same = list.find((p) => (kind === 'glossary' ? presetName(kind, p) === presetName(kind, item) : sameName(String(p[spec.nameField]), name)));
    if (same && (kind === 'glossary' || body(kind, same) === body(kind, item))) {
      skipped += 1;
      return;
    }
    if (spec.max && list.length >= spec.max) {
      full += 1;
      return;
    }
    if (same) {
      let i = 2;
      const withSuffix = (index: number) => {
        const suffix = ` (${index})`;
        return `${name.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
      };
      while (list.some((p) => sameName(String(p[spec.nameField]), withSuffix(i)))) i += 1;
      item[spec.nameField] = withSuffix(i);
      renamed += 1;
    }
    if (spec.newId) item.id = spec.newId(n);
    if (kind === 'translationPrompts' || kind === 'threeStepPrompts') item.savedAt = now;
    list.push(item);
    added += 1;
  });
  return { list, added, renamed, skipped, full };
};

/* ---- On this computer ---- */

export const loadPresetLists = (): Record<PresetKind, Item[]> => {
  const out = {} as Record<PresetKind, Item[]>;
  for (const { kind, storageKey } of PRESET_KINDS) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      /* nothing saved */
    }
    out[kind] = parseStored(kind, raw);
  }
  return out;
};

export type ImportSummary = Partial<Record<PresetKind, MergeResult>>;

export const loadSrtPresets = (): SavedSrtPreset[] => loadPresetLists().srtPresets.filter(isSrtPreset);

/** Writes the picked imported presets into this computer's lists, and tells open panels. */
export const importPresets = (picked: PresetLists): ImportSummary => {
  const here = loadPresetLists();
  const summary: ImportSummary = {};
  for (const spec of PRESET_KINDS) {
    const incoming = picked[spec.kind];
    if (!incoming?.length) continue;
    const result = mergePresets(spec.kind, here[spec.kind], incoming);
    summary[spec.kind] = result;
    if (!result.added) continue;
    localStorage.setItem(spec.storageKey, JSON.stringify(result.list));
    for (const ev of spec.events ?? []) {
      try {
        window.dispatchEvent(new CustomEvent(ev, { detail: result.list }));
      } catch {
        /* no listener */
      }
    }
  }
  try {
    window.dispatchEvent(new Event(PRESETS_IMPORTED_EVENT));
  } catch {
    /* no listener */
  }
  return summary;
};

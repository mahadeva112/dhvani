/**
 * Once, after the update that made every new project start on Auto: the
 * projects not dubbed yet that had only copied another project's hand-made
 * settings go to Auto too (syncAutoFit.ts inheritedSettings), and the
 * settings last fixed by hand are kept as a preset of the user's own, so
 * nothing they made is lost. Projects with a dub keep what they were made
 * with.
 */
import { forNewProject, heldByHand, inheritedSettings } from './syncAutoFit.ts';
import type { SyncOptions } from './syncService';

export const SETTLED_KEY = 'dhvani_sync_starts_on_auto';
export const NAMED_PRESETS_KEY = 'dhvani_named_sync_presets';
export const EARLIER_PRESET = 'My earlier sync settings';
const MOST_PRESETS = 30;

type Store = Pick<Storage, 'getItem' | 'setItem'>;
interface Project {
  id: string;
  syncOptions?: SyncOptions;
  syncReport?: unknown;
  syncBank?: unknown;
  syncedAudioUrl?: unknown;
  synthesizedAudioUrl?: unknown;
}

/** The last settings fixed by hand, kept under My presets. False when they could not be written. */
const keepEarlier = (last: SyncOptions, store: Store) => {
  if (!heldByHand(last)) return true;
  try {
    const list: unknown = JSON.parse(store.getItem(NAMED_PRESETS_KEY) || '[]');
    // A list that can't be read is left alone rather than written over.
    if (!Array.isArray(list)) return false;
    if (list.some((p) => p?.name === EARLIER_PRESET)) return true;
    if (list.length >= MOST_PRESETS) return false;
    store.setItem(NAMED_PRESETS_KEY, JSON.stringify([...list, { name: EARLIER_PRESET, options: last }]));
    return true;
  } catch {
    return false;
  }
};

/**
 * The projects whose settings change, with their new ones; empty once it has
 * run, or when the earlier settings could not be kept first. `read` reads a
 * project's settings as the app does. Call `settled` when they are saved.
 */
export const startsOnAuto = (projects: Project[], last: SyncOptions, read: (saved: unknown) => SyncOptions, store: Store): { id: string; syncOptions: SyncOptions }[] => {
  try {
    if (store.getItem(SETTLED_KEY)) return [];
  } catch {
    return [];
  }
  if (!keepEarlier(last, store)) return [];
  const known = projects.map((p) => ({
    id: p.id,
    dubbed: Boolean(p.syncReport || p.syncBank || p.syncedAudioUrl || p.synthesizedAudioUrl),
    options: p.syncOptions ? read(p.syncOptions) : null,
  }));
  const ids = new Set(inheritedSettings(known));
  return known.flatMap((p) => (ids.has(p.id) && p.options ? [{ id: p.id, syncOptions: forNewProject(p.options) }] : []));
};

export const settled = (store: Store) => {
  try {
    store.setItem(SETTLED_KEY, '1');
  } catch {
    /* Storage off: it is looked at again next time, which changes nothing twice. */
  }
};

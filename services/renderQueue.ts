import { useSyncExternalStore } from 'react';
import { cleanSettings, type ExportSettings } from './exportPresets';

/*
 * The render queue (pack 3, 2026-12-17): videos waiting to be made, from any
 * project and in any preset, made one after another by "Render all". The app
 * (App.tsx) opens each project in turn and lets its Video edit export make
 * the file, as an AI app's export does. Kept on this computer, so a queue
 * outlives a restart; one that was running when the app closed waits again.
 */

export type QueueState = 'waiting' | 'running' | 'done' | 'failed' | 'stopped';

export interface QueueItem {
  id: string;
  jobId: string;
  /** The project's name and dub language, as shown. */
  project: string;
  presetName: string;
  settings: ExportSettings;
  autoDialogue: boolean;
  /** The file's name (no extension) and folder ('' = Documents\DHVANI\Videos). */
  name: string;
  folder: string;
  state: QueueState;
  /** While it is being made: what it is doing and how far (0..1). */
  phase?: string;
  share?: number;
  path?: string;
  bytes?: number;
  error?: string;
}

const KEY = 'dhvani.renderQueue';
const listeners = new Set<() => void>();

const read = (): QueueItem[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((i) => i && typeof i.id === 'string' && typeof i.jobId === 'string')
      .slice(0, 200)
      .map((i) => ({
        ...i,
        settings: cleanSettings(i.settings),
        // One that was being made when the app closed is made again.
        state: i.state === 'running' ? 'waiting' : (['waiting', 'done', 'failed', 'stopped'] as QueueState[]).includes(i.state) ? i.state : 'waiting',
        phase: undefined,
        share: undefined,
      }));
  } catch {
    return [];
  }
};

let items: QueueItem[] = typeof localStorage === 'undefined' ? [] : read();
let running = false;

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.map(({ phase: _p, share: _s, ...rest }) => rest)));
  } catch {
    /* Not kept: it lasts until the app closes. */
  }
};

const change = (next: QueueItem[], keep = true) => {
  items = next;
  if (keep) save();
  listeners.forEach((l) => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

let snapshot = { items, running };
const getSnapshot = () => {
  if (snapshot.items !== items || snapshot.running !== running) snapshot = { items, running };
  return snapshot;
};

/** The queue and whether it is being worked through, drawing again as either changes. */
export const useRenderQueue = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

export const queueItems = () => items;
export const isQueueRunning = () => running;

export const setQueueRunning = (on: boolean) => {
  running = on;
  listeners.forEach((l) => l());
};

/** Adds a video to make; its name gets the preset's when the same project already waits under that name. */
export const addToQueue = (item: Omit<QueueItem, 'id' | 'state'>): QueueItem => {
  const clash = items.some((i) => i.jobId === item.jobId && i.name === item.name && i.state !== 'done');
  const added: QueueItem = { ...item, name: clash ? `${item.name} (${item.presetName})` : item.name, id: crypto.randomUUID(), state: 'waiting' };
  change([...items, added]);
  return added;
};

export const updateQueueItem = (id: string, patch: Partial<QueueItem>) => {
  // Progress alone is not written to disk on every step.
  const keep = Object.keys(patch).some((k) => k !== 'phase' && k !== 'share');
  change(items.map((i) => (i.id === id ? { ...i, ...patch } : i)), keep);
};

export const removeFromQueue = (id: string) => change(items.filter((i) => i.id !== id || i.state === 'running'));

/** Moves a waiting video up (-1) or down (+1) the line. */
export const moveInQueue = (id: string, by: -1 | 1) => {
  const at = items.findIndex((i) => i.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= items.length) return;
  const next = [...items];
  [next[at], next[to]] = [next[to], next[at]];
  change(next);
};

/** Takes the made, failed and stopped ones off the list. */
export const clearFinished = () => change(items.filter((i) => i.state === 'waiting' || i.state === 'running'));

/** Puts failed and stopped ones back in line. */
export const retryFailed = () => change(items.map((i) => (i.state === 'failed' || i.state === 'stopped' ? { ...i, state: 'waiting', error: undefined } : i)));

/** How many are still to make (waiting or being made). */
export const queueLeft = (list: QueueItem[] = items) => list.filter((i) => i.state === 'waiting' || i.state === 'running').length;

if (typeof window !== 'undefined') {
  // The desktop shell asks this before it closes the window: a running queue makes it ask the user first.
  (window as unknown as { __dhvaniBusyWork?: () => string }).__dhvaniBusyWork = () => {
    if (!running) return '';
    const n = queueLeft();
    return `The render queue is still making ${n} video${n === 1 ? '' : 's'}.`;
  };
  // A browser tab asks before it is closed while the queue runs.
  window.addEventListener('beforeunload', (e) => {
    if (!running || 'dhvaniUpdates' in window) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

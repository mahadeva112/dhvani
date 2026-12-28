import { useSyncExternalStore } from 'react';
import { apiGet, apiJson } from './apiClient.ts';
import { withWords, wordControls, controlValue, type ControlValue } from './comp/controls.ts';
import { copyOf, normalizeComp, type Comp } from './comp/model.ts';
import { drawnBox, laidOn } from './comp/laid.ts';
import { applyOps } from './comp/ops.ts';
import { fromUserPreset } from './comp/presets.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';

/*
 * My animations: the motions kept on this computer to use again
 * (server/lib/myMotions.js), one list for the whole page: Motion's Library,
 * Video edit's Titles and AI apps. Each is a whole comp with the settings the
 * Inspector shows for it (services/comp/controls.ts); one put on the video is
 * a copy, so changing or deleting the kept one changes no project.
 */

export interface KeptMotion {
  id: string;
  name: string;
  about: string;
  at: number;
  comp: Comp;
}

let kept: KeptMotion[] = [];
const listeners = new Set<() => void>();
const show = (next: KeptMotion[]) => {
  kept = [...next].sort((a, b) => b.at - a.at);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const motionsNow = () => kept;
export const useMotions = () => useSyncExternalStore(subscribe, motionsNow);

const read = (raw: unknown): KeptMotion | null => {
  const m = raw as KeptMotion;
  const comp = normalizeComp(m?.comp);
  return comp && m.id && m.name ? { id: m.id, name: m.name, about: m.about ?? '', at: Number(m.at) || 0, comp } : null;
};

/** Where they were kept until 1.6.91: in this window's own storage. They stay there too. */
const OLD_KEY = 'dhvani:compPresets';
const MOVED_KEY = 'dhvani:compPresets:moved';
const bringOld = async (have: KeptMotion[]): Promise<KeptMotion[]> => {
  let old: { name: string; comp: string; words: string }[] = [];
  try {
    if (localStorage.getItem(MOVED_KEY)) return [];
    old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '[]');
  } catch {
    return [];
  }
  const brought: KeptMotion[] = [];
  for (const p of Array.isArray(old) ? old : []) {
    const comp = typeof p?.comp === 'string' && typeof p.name === 'string' ? fromUserPreset(p.comp, p.words || 'TITLE') : null;
    if (comp && !findMotion(have, p.name)) brought.push(await send({ name: p.name, comp }));
  }
  localStorage.setItem(MOVED_KEY, '1');
  return brought;
};

let reading: Promise<KeptMotion[]> | null = null;
/** The motions as they are kept now. */
export const loadMotions = (): Promise<KeptMotion[]> => {
  reading ??= (async () => {
    try {
      const { motions } = await apiGet<{ motions: unknown[] }>('/my-motions');
      const have = motions.map(read).filter((m): m is KeptMotion => m !== null);
      show([...have, ...(await bringOld(have))]);
      return kept;
    } finally {
      reading = null;
    }
  })();
  return reading;
};

const same = (a: string) => a.normalize('NFC').trim().toLowerCase();
/** The one kept motion a name (or an id) means. */
export const findMotion = (all: KeptMotion[], asked: string) => all.find((m) => m.id === asked) ?? all.find((m) => same(m.name) === same(asked));

/** A comp to use again: with settings for the Inspector (picked by themselves when it has none), and nothing of the project it was made in. */
export const toKeep = (comp: Comp): Comp => {
  const { heard: _heard, markers: _markers, ...rest } = comp;
  const free = { ...rest, layers: comp.layers.map(({ cue: _cue, ...l }) => l) } as Comp;
  return free.controls?.length ? free : applyOps(free, [{ op: 'settings', list: 'auto' }]);
};
const send = async (m: { id?: string; name: string; about?: string; comp: Comp }): Promise<KeptMotion> => {
  const id = m.id ?? `m${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const answer = read(await apiJson(`/my-motions/${id}`, { method: 'PUT', body: { name: m.name.trim(), about: m.about ?? '', comp: toKeep(m.comp) }, retry: false }));
  if (!answer) throw new Error('The animation could not be kept.');
  return answer;
};
/** Keeps one: a new one, or in the place of the one with this id. */
export const keepMotion = async (m: { id?: string; name: string; about?: string; comp: Comp }): Promise<KeptMotion> => {
  const one = await send(m);
  show([one, ...kept.filter((x) => x.id !== one.id)]);
  return one;
};
export const deleteMotion = async (id: string) => {
  await apiJson(`/my-motions/${id}`, { method: 'DELETE', retry: false });
  show(kept.filter((m) => m.id !== id));
};

/** A kept motion with words and settings of its own, by the settings' names. Throws in words when one is not there. */
export const motionWith = (comp: Comp, words: (string | undefined)[] = [], values: Record<string, ControlValue> = {}): Comp =>
  applyOps(
    withWords(comp, words),
    Object.entries(values).map(([name, value]) => ({ op: 'setting', name, value }))
  );
/** What it says first: its bar's name on the timeline. */
export const firstWords = (m: Pick<KeptMotion, 'name' | 'comp'>): string => {
  const first = wordControls(m.comp)[0];
  const said = first && controlValue(m.comp, first);
  return (typeof said === 'string' && said.trim()) || m.name;
};
/** A title with a comp made for another shape of picture, laid on one `aspect` wide for its height. */
export const laidItem = (item: TextItem, aspect: number): TextItem => {
  if (!item.comp) return item;
  const { x, y, scale } = laidOn(item.comp, aspect, drawnBox(item.comp));
  return { ...item, x, y, ...(scale !== 1 && { keys: { ...item.keys, scale: [{ t: 0, v: scale }] } }) };
};
/** A kept motion on the timeline at `at`: as large on a picture of another shape as on its own. */
export const newKeptItem = (m: KeptMotion, at: number, total: number, aspect?: number): TextItem => {
  const base = newTextItem(at, total);
  const words = firstWords(m);
  const item: TextItem = { ...base, text: words, sub: words, comp: copyOf(m.comp), x: 0.5, y: 0.5, animIn: 'none', animOut: 'none', end: Math.max(base.start + 0.5, Math.min(total > base.start ? total : base.start + m.comp.duration, base.start + m.comp.duration)) };
  return aspect ? laidItem(item, aspect) : item;
};

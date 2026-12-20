/*
 * Which part of a text is picked on its own (a bar, its box, its picture):
 * shared by the Viewer, where a part is clicked, and the Inspector, which
 * opens that part's rows. One text and one part at a time; null: the whole text.
 */
import { useSyncExternalStore } from 'react';
import type { TextPartKey } from './textDeco.ts';

export interface PickedPart {
  id: string;
  part: TextPartKey;
  /** Counts up on every pick, so picking the same part again still brings its rows into view. */
  n: number;
}

let picked: PickedPart | null = null;
let count = 0;
const listeners = new Set<() => void>();

export const pickTextPart = (id: string, part: TextPartKey | null) => {
  if (!part) {
    if (!picked || picked.id !== id) return;
    picked = null;
  } else picked = { id, part, n: ++count };
  listeners.forEach((l) => l());
};

export const pickedTextPart = () => picked;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The part picked on this text, or null. */
export const useTextPart = (id: string | null | undefined): PickedPart | null => {
  const p = useSyncExternalStore(subscribe, pickedTextPart, pickedTextPart);
  return p && id && p.id === id ? p : null;
};

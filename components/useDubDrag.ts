import { useSyncExternalStore } from 'react';
import type { SyncEdits } from '../services/syncEditModel';

/**
 * A drag of the dub on the timeline, frame by frame: the dub as the drag has
 * it, or null when there is no drag. It is not the Dub page's state on purpose:
 * that drew the whole page again on every frame of a drag, which froze it.
 * Only what reads it with useDubDrag draws again (Video edit's captions).
 */
export interface DubDragFeed {
  get: () => SyncEdits | null;
  set: (edits: SyncEdits | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export const makeDubDragFeed = (): DubDragFeed => {
  let now: SyncEdits | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (edits) => {
      if (edits === now) return;
      now = edits;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const NO_DRAG: DubDragFeed = { get: () => null, set: () => {}, subscribe: () => () => {} };

/** The dub as the drag has it, while it lasts; null otherwise. */
export const useDubDrag = (feed: DubDragFeed | undefined) => {
  const source = feed ?? NO_DRAG;
  return useSyncExternalStore(source.subscribe, source.get);
};

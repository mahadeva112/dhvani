import type React from 'react';

/**
 * A Library card dragged onto the timeline (2026-12-19): it rides the Titles page's drag type, which the
 * timeline already takes, as "lib:<kind>:<id>"; Video edit works out what it landed on.
 */
export const LIBRARY_DRAG = 'application/x-dhvani-title';
let dragged: string | null = null;
export const startCardDrag = (e: React.DragEvent, card: string) => {
  e.dataTransfer.setData(LIBRARY_DRAG, `lib:${card}`);
  e.dataTransfer.effectAllowed = 'copy';
  // Read while dragging (a drag's data can only be read when it is dropped).
  dragged = card;
  const done = () => {
    dragged = null;
    window.removeEventListener('dragend', done, true);
  };
  window.addEventListener('dragend', done, true);
};
/** The Library card being dragged now, or null. */
export const draggingCard = () => dragged;

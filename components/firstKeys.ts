import { useEffect, useLayoutEffect, useRef } from 'react';

/*
 * Keys for what is being drawn on the picture (a mask, a box round a thing),
 * heard before Video edit's own: with a point of a mask picked, Delete takes
 * the point off, and must never reach the shortcut that deletes the clip.
 * Listeners on the window are called in the order they were put there, and
 * these overlays come last, so Video edit keeps one place at the front.
 */

type Taker = (e: KeyboardEvent) => boolean;
const takers: { current: Taker }[] = [];

/** The place at the front: once, in the window whose shortcuts have to wait. A layout effect comes before every ordinary one. */
export const useKeysFirst = () =>
  useLayoutEffect(() => {
    const hear = (e: KeyboardEvent) => {
      const last = takers[takers.length - 1];
      if (!last?.current(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', hear, true);
    return () => window.removeEventListener('keydown', hear, true);
  }, []);

/** While this is on screen, `take` hears each key first; true: it was for this, and no one else gets it. */
export const useTakeKeys = (take: Taker) => {
  const mine = useRef(take);
  mine.current = take;
  useEffect(() => {
    takers.push(mine);
    return () => {
      takers.splice(takers.indexOf(mine), 1);
    };
  }, []);
};

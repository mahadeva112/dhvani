import { useEffect, useState } from 'react';
import type React from 'react';

/** A menu goes when its fade out ends; by then at the latest, should the fade not run (reduced motion). */
const CLOSE_AT_MOST_MS = 400;

/**
 * The short open and close motion of a menu, list or small panel (the
 * keyframes are in index.css). Render it while `shown`, with `motion` in its
 * class and `onAnimationEnd` on the same element; give it a transform-origin
 * at the button it opens from. Closed, it stays until it has faded out and
 * takes no clicks meanwhile.
 */
export const useMenuMotion = (open: boolean) => {
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  const shown = open || kept;
  const closing = shown && !open;
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setKept(false), CLOSE_AT_MOST_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  return {
    shown,
    motion: closing ? 'anchored-popover-out' : 'anchored-popover-in',
    onAnimationEnd: (e: React.AnimationEvent) => {
      if (closing && e.target === e.currentTarget) setKept(false);
    },
  };
};

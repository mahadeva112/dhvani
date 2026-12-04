import { useEffect, useRef, useState } from 'react';

/**
 * A page that fills the window down to its bottom edge, its list scrolling
 * inside: the page around it has no fixed height, so its height is measured
 * from where it starts to the bottom, less the main area's bottom padding.
 */
export const useFillHeight = <T extends HTMLElement>(min = 480) => {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const fit = () => {
      const box = ref.current;
      if (!box) return;
      const top = box.getBoundingClientRect().top + window.scrollY;
      const below = parseFloat(getComputedStyle(box.parentElement?.parentElement ?? box).paddingBottom) || 0;
      setHeight(Math.max(min, Math.floor(window.innerHeight - top - below)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [min]);
  return { ref, height };
};

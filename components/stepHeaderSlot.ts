import { useEffect, useLayoutEffect, useState } from 'react';

/** The place in the app bar where the step on screen puts its own buttons (ProHeader renders it). */
export const STEP_HEADER_SLOT_ID = 'step-header-slot';

/** The app bar's slot for a step's buttons, once it is on the page; null where there is no app bar. */
export function useStepHeaderSlot(): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById(STEP_HEADER_SLOT_ID));
  }, []);
  return slot;
}

/** How tall the app's bar is (0 without one): Video edit and Motion sit right under it. */
export function useAppBarHeight(): number {
  const [height, setHeight] = useState(() => document.getElementById('app-header')?.offsetHeight ?? 0);
  useLayoutEffect(() => {
    // The bar scrolls with the page: the page goes to its top so the bar is there.
    window.scrollTo(0, 0);
    const bar = document.getElementById('app-header');
    if (!bar) return;
    const measure = () => setHeight(bar.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);
  return height;
}

/** Closes Motion from the app's bar: a click on the lit Video edit step (App). */
export const CLOSE_MOTION_EVENT = 'dhvani:close-motion';

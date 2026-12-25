import { useEffect, useRef } from 'react';
import { createVideoWatch, LOOK_EVERY, noteVideo, type Expected } from '../services/videoWatch';

/**
 * Watches the <video> `current()` gives while it shows `url`
 * (services/videoWatch.ts). The caller keeps `expected` as its frames go by,
 * and says `jumped` when it had to put a playing picture back on the clock.
 */
export const useVideoWatch = (what: string, url: string | null | undefined, current: () => HTMLVideoElement | null) => {
  const expected = useRef<Expected>({ playing: false, clock: 0 });
  const watch = useRef<ReturnType<typeof createVideoWatch> | null>(null);
  const read = useRef(current);
  read.current = current;
  useEffect(() => {
    if (!url) return;
    const w = createVideoWatch((line) => noteVideo(what, url, line, read.current()));
    watch.current = w;
    const timer = window.setInterval(() => {
      const v = read.current();
      // One that failed has said so already.
      if (v && !v.error) w.look(v, expected.current, performance.now(), v.ownerDocument.hidden);
    }, LOOK_EVERY);
    return () => {
      window.clearInterval(timer);
      watch.current = null;
    };
  }, [what, url]);
  return { expected, jumped: () => watch.current?.jumped(performance.now()) };
};

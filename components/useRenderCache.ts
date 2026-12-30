import { useEffect, useMemo, useRef, useState } from 'react';
import { cacheFiles, nextJob, type CacheFile, type CacheJob, type CacheSpan } from '../services/renderCache';

/** Nothing pressed, typed or scrolled for this long: the next heavy stretch is made. */
const IDLE_MS = 4000;
const LOOK_MS = 700;

type Making = { signal: AbortSignal; onProgress: (share: number) => void };

/**
 * Makes the timeline's heavy stretches while the user is away from the mouse
 * and the keyboard (services/renderCache.ts), one at a time, and stops at once
 * when it plays or something else is being made. Gives the ruler's lines.
 */
export const useRenderCache = ({ on, jobs, time, isPlaying, busy, make }: {
  on: boolean;
  jobs: CacheJob[];
  time: () => number;
  isPlaying: boolean;
  /** Something else is at work: an export, a render by hand. */
  busy: boolean;
  make: (job: CacheJob, making: Making) => Promise<CacheFile | null>;
}): CacheSpan[] => {
  const [now, setNow] = useState<{ id: string; share: number } | null>(null);
  const [made, setMade] = useState(0);
  const latest = useRef({ on, jobs, time, isPlaying, busy, make });
  latest.current = { on, jobs, time, isPlaying, busy, make };
  const running = useRef<{ id: string; stop: AbortController } | null>(null);
  /** Ones that could not be made are not tried again until something of them changes (another id). */
  const failed = useRef(new Set<string>());
  // Playing, another job, or the stretch changed or gone: what is being made is let go.
  const wanted = running.current ? jobs.some((j) => j.id === running.current!.id) : true;
  useEffect(() => {
    if (isPlaying || busy || !on || !wanted) running.current?.stop.abort();
  }, [isPlaying, busy, on, wanted]);
  useEffect(() => {
    let last = performance.now();
    const touch = () => (last = performance.now());
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { capture: true, passive: true }));
    const look = () => {
      const l = latest.current;
      if (!l.on || running.current || l.isPlaying || l.busy || document.hidden || performance.now() - last < IDLE_MS) return;
      const job = nextJob(l.jobs, l.time(), (id) => cacheFiles.has(id) || failed.current.has(id));
      if (!job) return;
      const stop = new AbortController();
      running.current = { id: job.id, stop };
      setNow({ id: job.id, share: 0 });
      let shown = 0;
      void l
        .make(job, {
          signal: stop.signal,
          onProgress: (share) => {
            const step = Math.floor(share * 20);
            if (step === shown || stop.signal.aborted) return;
            shown = step;
            setNow({ id: job.id, share });
          },
        })
        .then((file) => {
          if (stop.signal.aborted) return;
          if (file) cacheFiles.set(job.id, file);
          else failed.current.add(job.id);
          setMade((n) => n + 1);
        })
        .catch((err) => {
          if (stop.signal.aborted) return;
          failed.current.add(job.id);
          console.warn('A heavy stretch could not be made ready:', err);
        })
        .finally(() => {
          running.current = null;
          setNow(null);
        });
    };
    const timer = window.setInterval(look, LOOK_MS);
    return () => {
      window.clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
      running.current?.stop.abort();
    };
  }, []);
  return useMemo(
    () =>
      !on
        ? []
        : jobs.map(({ id, start, end }): CacheSpan => {
            const state = cacheFiles.has(id) ? 'ready' : now?.id === id ? 'making' : 'todo';
            return { id, start, end, state, ...(state === 'making' && { share: now!.share }) };
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, jobs, now, made]
  );
};

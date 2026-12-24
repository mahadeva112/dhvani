import { useCallback, useEffect, useRef, useState } from 'react';

/** Renders in place, one after another: how far each is, by what it is of (a clip's id, a stretch of V1). */
export interface Rendering {
  id: string;
  share: number;
}
type Work = (making: { signal: AbortSignal; onProgress: (share: number) => void }) => Promise<void>;

export const useRenderInPlace = (onNote: (text: string) => void) => {
  const [now, setNow] = useState<Rendering[]>([]);
  const queue = useRef<{ id: string; work: Work }[]>([]);
  const running = useRef<{ id: string; stop: AbortController } | null>(null);
  const note = useRef(onNote);
  note.current = onNote;
  const next = useCallback(async () => {
    if (running.current) return;
    const job = queue.current.shift();
    if (!job) return;
    const stop = new AbortController();
    running.current = { id: job.id, stop };
    let shown = -1;
    try {
      await job.work({
        signal: stop.signal,
        onProgress: (share) => {
          // A whole per cent at a time: the timeline draws again for each.
          const pct = Math.floor(share * 100);
          if (pct === shown || stop.signal.aborted) return;
          shown = pct;
          setNow((list) => list.map((r) => (r.id === job.id ? { ...r, share } : r)));
        },
      });
    } catch (err) {
      if (!stop.signal.aborted) note.current(`It could not be rendered: ${(err instanceof Error ? err.message : 'something went wrong').replace(/[.\s]+$/, '')}. Nothing was changed.`);
    } finally {
      running.current = null;
      if (!queue.current.some((j) => j.id === job.id)) setNow((list) => list.filter((r) => r.id !== job.id));
      void next();
    }
  }, []);
  const add = useCallback((id: string, work: Work) => {
    // One being stopped is not one being made: this waits for it to end.
    if ((running.current?.id === id && !running.current.stop.signal.aborted) || queue.current.some((j) => j.id === id)) return;
    queue.current.push({ id, work });
    setNow((list) => [...list.filter((r) => r.id !== id), { id, share: 0 }]);
    void next();
  }, [next]);
  const stop = useCallback((id: string) => {
    queue.current = queue.current.filter((j) => j.id !== id);
    if (running.current?.id === id) running.current.stop.abort();
    else setNow((list) => list.filter((r) => r.id !== id));
  }, []);
  useEffect(() => () => {
    queue.current = [];
    running.current?.stop.abort();
  }, []);
  return { now, add, stop };
};

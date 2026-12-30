import { useCallback, useState } from 'react';

/** An on or off kept on this computer; `start` until it is first changed. */
export const useKeptFlag = (key: string, start: boolean) => {
  const [on, setOn] = useState(() => {
    try {
      const kept = localStorage.getItem(key);
      return kept === null ? start : kept === '1';
    } catch {
      return start;
    }
  });
  const change = useCallback(
    (next: boolean | ((was: boolean) => boolean)) =>
      setOn((was) => {
        const now = typeof next === 'function' ? next(was) : next;
        try {
          localStorage.setItem(key, now ? '1' : '0');
        } catch {
          // Kept for this window only.
        }
        return now;
      }),
    [key]
  );
  return [on, change] as const;
};

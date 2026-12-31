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

/** One of a few choices kept on this computer; the first until it is changed. */
export const useKeptChoice = <T extends string>(key: string, choices: readonly T[]) => {
  const [now, setNow] = useState<T>(() => {
    try {
      const kept = localStorage.getItem(key) as T | null;
      return kept !== null && choices.includes(kept) ? kept : choices[0];
    } catch {
      return choices[0];
    }
  });
  const change = useCallback(
    (next: T) => {
      setNow(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // Kept for this window only.
      }
    },
    [key]
  );
  return [now, change] as const;
};

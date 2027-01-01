import { useLayoutEffect, useRef } from 'react';

/**
 * Whether a thing of a list was only just put there (by its id): a clip that
 * was dropped, pasted or made, not one that was there when the page opened.
 * Ask from an effect that comes after this one.
 */
export const useFresh = (ids: readonly string[]) => {
  const since = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const was = since.current;
    const now = performance.now();
    since.current = new Map(ids.map((id) => [id, was ? was.get(id) ?? now : -Infinity]));
  }, [ids]);
  return useRef((id: string) => performance.now() - (since.current?.get(id) ?? -Infinity) < 1500).current;
};

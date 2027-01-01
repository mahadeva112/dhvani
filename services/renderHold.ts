/*
 * Renders of a dub that wait for the work changing it to end.
 *
 * A take put in the dub changes it up to three times (the take, its place,
 * room for it), and a run of retakes does that once a line. Each change asked
 * for the whole dub to be rendered: on a long dub with several speakers the
 * engine ran out of memory in the middle of 46 retakes (2027-01-01), and all
 * but the last of those files were thrown away. While a project is held, what
 * it would have rendered is kept, the newest in place of the one before; once
 * nothing holds it any more, that one is rendered.
 */

export interface RenderHold<T> {
  /** Holds project `id` until the function it returns is called; holds add up, and calling one twice counts once. */
  hold: (id: string) => () => void;
  isHeld: (id: string) => boolean;
  /** Keeps `input` for later and says true while `id` is held; false when it is not, and nothing is kept. */
  keep: (id: string, input: T) => boolean;
  /** What is kept for `id`, which is then no longer kept: to render it before the hold ends, or not at all. */
  take: (id: string) => T | undefined;
}

/** `onFree` hears of every project let go, with what was kept for it (undefined for nothing). */
export const createRenderHold = <T>(onFree: (id: string, input: T | undefined) => void): RenderHold<T> => {
  const holds = new Map<string, number>();
  const kept = new Map<string, T>();
  const isHeld = (id: string) => (holds.get(id) ?? 0) > 0;
  const take = (id: string) => {
    const input = kept.get(id);
    kept.delete(id);
    return input;
  };
  return {
    isHeld,
    take,
    keep: (id, input) => {
      if (!isHeld(id)) return false;
      kept.set(id, input);
      return true;
    },
    hold: (id) => {
      holds.set(id, (holds.get(id) ?? 0) + 1);
      let over = false;
      return () => {
        if (over) return;
        over = true;
        const left = (holds.get(id) ?? 1) - 1;
        if (left > 0) {
          holds.set(id, left);
          return;
        }
        holds.delete(id);
        onFree(id, take(id));
      };
    },
  };
};

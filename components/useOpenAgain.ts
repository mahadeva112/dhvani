import { useEffect, useRef } from 'react';
import { canRead, openAgainAfter } from '../services/mediaRevive';

/** One address's tries at opening. A new object for each address, so what waited for an earlier one sees it is over. */
type Opening = { tries: number; busy: boolean; renewed: boolean; timer: number | undefined; stuck: number | null };
const fresh = (tries = 0): Opening => ({ tries, busy: false, renewed: false, timer: undefined, stuck: null });
/** How far from a damaged part it is tried again, seconds. */
const PAST_DAMAGE = 1;

/**
 * Opens a video again that failed before it ever opened, by itself a few
 * times. Before, one failure at the start was the end of it: the box said the
 * format cannot play, whatever was pressed, until the project was opened
 * again (found 2027-01-02; one way there is a video exported again while its
 * project is open).
 *
 * `reopen` gives the file a new address, from the copy the app keeps when it
 * has one; the video then loads from there. `gaveUp` is told whether the file
 * could be read: then its format is at fault, else the file is; and whether it
 * had opened: then a part of it is damaged.
 */
export const useOpenAgain = (
  url: string | null | undefined,
  act: { load: () => void; reopen?: (asked?: boolean) => Promise<boolean>; gaveUp?: (readable: boolean, opened: boolean) => void }
) => {
  const now = useRef<Opening>(fresh());
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    // An address it was given because the last one failed goes on counting.
    now.current = fresh(now.current.renewed ? now.current.tries : 0);
    return () => {
      const { tries, renewed, timer } = now.current;
      window.clearTimeout(timer);
      now.current = { ...fresh(tries), renewed };
    };
  }, [url]);

  const open = async (opening: Opening, readable: boolean, asked = false) => {
    const { reopen } = latest.current;
    if (!readable && reopen) {
      opening.renewed = true;
      const moved = await reopen(asked).catch(() => false);
      // Its new address loads by itself.
      if (moved || opening !== now.current) return;
      opening.renewed = false;
    }
    opening.busy = false;
    latest.current.load();
  };

  const again = () => {
    const opening = now.current;
    if (!url) return;
    window.clearTimeout(opening.timer);
    opening.tries = 0;
    opening.stuck = null;
    opening.busy = true;
    void canRead(url).then((readable) => {
      if (opening === now.current) void open(opening, readable, true);
    });
  };
  return {
    /** Call on the element's `error`, when it had not opened; `stuckAt` when it had and went on failing: the moment of the clock it failed at. */
    failed: (stuckAt: number | null = null) => {
      const opened = stuckAt !== null;
      const opening = now.current;
      if (!url || opening.busy) return;
      opening.busy = true;
      void canRead(url).then((readable) => {
        if (opening !== now.current) return;
        // Opened again it would fail there again, for ever.
        const after = opened && readable ? null : openAgainAfter(opening.tries, readable);
        if (after === null) {
          opening.busy = false;
          if (readable) opening.stuck = stuckAt;
          latest.current.gaveUp?.(readable, opened);
          return;
        }
        opening.tries += 1;
        opening.timer = window.setTimeout(() => void open(opening, readable), after);
      });
    },
    /** It opened: the next failure starts from the beginning. True when it had failed before. */
    opened: () => {
      const again = now.current.tries > 0;
      now.current.tries = 0;
      return again;
    },
    /** Asked for by the user: at once, and as many times again. */
    again,
    /** Where the clock is: away from the damaged part it stopped at, it is opened again. */
    moved: (t: number) => {
      const { stuck } = now.current;
      if (stuck !== null && Math.abs(t - stuck) >= PAST_DAMAGE) again();
    },
  };
};

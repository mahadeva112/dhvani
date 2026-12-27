/*
 * One save of a project at a time. A project changed again while it is being
 * saved waits, and only its newest state is written next: the states between
 * would each be written over at once. One edit changes a project a few times
 * in a moment, so a save can also be asked for in a little while: what comes
 * until then goes with it.
 */

interface Waiting<T> {
  value: T;
  done: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

export interface SaveLanes<T> {
  /** Settles once `value`, or a newer one given since, is written: at once, or `wait` ms from the first that waits. */
  save: (id: string, value: T, wait?: number) => Promise<void>;
  /** Drops what waits for `id` (every project without one) and settles once the save under way is over. */
  clear: (id?: string) => Promise<void>;
}

const waitingFor = <T>(value: T): Waiting<T> => {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const done = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { value, done, resolve, reject };
};

interface Lane<T> {
  /** The save under way; null while the lane only waits for its time. */
  running: Promise<void> | null;
  timer: ReturnType<typeof setTimeout> | null;
  next: Waiting<T> | null;
}

export const saveLanes = <T>(write: (value: T) => Promise<void>): SaveLanes<T> => {
  const lanes = new Map<string, Lane<T>>();

  const start = (id: string, value: T): Promise<void> => {
    const running = write(value);
    const lane: Lane<T> = { running, timer: null, next: null };
    lanes.set(id, lane);
    // A save that failed is told to whoever asked for it; the newest state is still tried after it.
    const onward = () => onwardFrom(id, lane);
    running.then(onward, onward);
    return running;
  };

  const onwardFrom = (id: string, lane: Lane<T>) => {
    if (lane.timer !== null) clearTimeout(lane.timer);
    lane.timer = null;
    const { next } = lane;
    if (!next) {
      lanes.delete(id);
      return;
    }
    start(id, next.value).then(next.resolve, next.reject);
  };

  return {
    save: (id, value, wait = 0) => {
      let lane = lanes.get(id);
      if (!lane) {
        if (wait <= 0) return start(id, value);
        const waits: Lane<T> = { running: null, timer: null, next: null };
        waits.timer = setTimeout(() => onwardFrom(id, waits), wait);
        lanes.set(id, waits);
        lane = waits;
      }
      if (lane.next) lane.next.value = value;
      else lane.next = waitingFor(value);
      const { done } = lane.next;
      // Asked for now: what waited for its time goes with it.
      if (wait <= 0 && lane.running === null) onwardFrom(id, lane);
      return done;
    },
    clear: async (id) => {
      const cleared = id === undefined ? [...lanes.entries()] : [...lanes.entries()].filter(([key]) => key === id);
      for (const [key, lane] of cleared) {
        // The project is going: what waited to be written has nothing left to be saved for.
        lane.next?.resolve();
        lane.next = null;
        if (lane.timer !== null) clearTimeout(lane.timer);
        lane.timer = null;
        if (lane.running === null) lanes.delete(key);
      }
      await Promise.allSettled(cleared.map(([, lane]) => lane.running));
    },
  };
};

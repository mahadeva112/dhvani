/*
 * One save of a project at a time. A project changed again while it is being
 * saved waits, and only its newest state is written next: the states between
 * would each be written over at once.
 */

interface Waiting<T> {
  value: T;
  done: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
}

export interface SaveLanes<T> {
  /** Settles once `value`, or a newer one given since, is written. */
  save: (id: string, value: T) => Promise<void>;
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

export const saveLanes = <T>(write: (value: T) => Promise<void>): SaveLanes<T> => {
  const lanes = new Map<string, { running: Promise<void>; next: Waiting<T> | null }>();

  const start = (id: string, value: T): Promise<void> => {
    const running = write(value);
    const lane = { running, next: null as Waiting<T> | null };
    lanes.set(id, lane);
    const onward = () => {
      const { next } = lane;
      if (!next) {
        lanes.delete(id);
        return;
      }
      start(id, next.value).then(next.resolve, next.reject);
    };
    // A save that failed is told to whoever asked for it; the newest state is still tried after it.
    running.then(onward, onward);
    return running;
  };

  return {
    save: (id, value) => {
      const lane = lanes.get(id);
      if (!lane) return start(id, value);
      if (lane.next) lane.next.value = value;
      else lane.next = waitingFor(value);
      return lane.next.done;
    },
    clear: async (id) => {
      const cleared = id === undefined ? [...lanes.values()] : [lanes.get(id)].filter((lane) => lane !== undefined);
      for (const lane of cleared) {
        // The project is going: what waited to be written has nothing left to be saved for.
        lane.next?.resolve();
        lane.next = null;
      }
      await Promise.allSettled(cleared.map((lane) => lane.running));
    },
  };
};

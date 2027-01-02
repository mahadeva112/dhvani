import { fileKey, type StandIn } from './playFile.ts';
import { needsLight, type VideoFacts } from './videoFacts.ts';

/*
 * Light copies to edit with, made by themselves (Resolve's optimized media).
 * A jump in a big video, or in one with few key frames, is decoded from the
 * last key frame on, and until then the picture stands still while the
 * playhead runs. In a copy of 720 lines with a key frame every quarter second it
 * is there at once. Every viewer plays the copy; exports, frames saved and
 * whatever reads a file read the original.
 *
 * One store for the whole app: V1's video and the clips of every open
 * project, by what the file is, one copy made at a time, the newest asked for
 * V1 first. Copies are kept on this computer (services/binCopies.ts).
 *
 * A file the page cannot show at all (ProRes, DNxHR, MXF…) is edited by its
 * copy alone (services/playFile.ts): that one is always made, before any
 * other, and played whatever the settings say.
 */

export type LightState =
  /** Its headers are being read, or whether a copy is kept. */
  | 'asking'
  /** Light as it is, or nothing a copy can be made of. */
  | 'light'
  /** It would be better with a copy, and none is asked for. */
  | 'heavy'
  | 'waiting'
  | 'making'
  | 'ready'
  | 'failed';

export interface Light {
  state: LightState;
  /** How much of it is made, 0 to 1. */
  share: number;
  copy: File | null;
  /** The copy's address, while there is one. */
  url: string | null;
  error: string | null;
  /** The copy has the video's own sound too, unchanged and as long: it is played from there. */
  sound: boolean;
  /** The user asked for it, rather than it making itself. */
  asked: boolean;
  /** The page cannot show the file itself: its copy is all there is to see. */
  only: boolean;
  /** The original's own size; 0 when it is not known. */
  width: number;
  height: number;
}

type Facts = VideoFacts & { seconds: number };
/** What the copy's maker read of the file, for one the page cannot read: kept with its copy. */
export interface LightAbout {
  width: number;
  height: number;
  seconds: number;
}
export interface KeptCopy {
  copy: File;
  about?: LightAbout;
}
export interface LightWork {
  facts: (file: File) => Promise<Facts>;
  kept: (key: string) => Promise<KeptCopy | null>;
  keep: (key: string, made: KeptCopy) => Promise<void>;
  drop: (key: string) => Promise<void>;
  /** `asked` by the user, who waits for it, rather than made by itself. */
  make: (file: File, facts: Facts, how: { signal: AbortSignal; asked: boolean; onShare: (share: number) => void }) => Promise<KeptCopy>;
  /** Whether a copy has the sound of its video, which is `seconds` long. */
  sound: (copy: File, seconds: number) => Promise<boolean>;
  address: (file: File) => string;
  letGo: (url: string) => void;
  /** True for a failure that says no copy can be made of this file, rather than that making it went wrong. */
  never: (err: unknown) => boolean;
  /** Tells the page's other readers which copy stands in for a file it cannot show; null when it went. */
  standIn?: (key: string, standIn: StandIn | null) => void;
}

const NONE: Light = { state: 'light', share: 0, copy: null, url: null, error: null, sound: false, asked: false, only: false, width: 0, height: 0 };
export const lightKey = fileKey;

export const createLightCopies = (work: LightWork, start = { auto: true, play: true }) => {
  const all = new Map<string, Light>();
  const files = new Map<string, { file: File; facts: Facts | null; drop?: () => void }>();
  /** Stopped for one that is waited for: made afterwards. */
  const putOff = new Set<string>();
  /** Files the page cannot show whose copy did not play and was made once more: not round and round. */
  const madeAgain = new Set<string>();
  /** Copies made elsewhere that did not play. */
  const refused = new Set<string>();
  /** How many wait for the copy of each. */
  const waitedFor = new Map<string, number>();
  const listeners = new Set<() => void>();
  let queue: string[] = [];
  let now: { key: string; stop: AbortController } | null = null;
  let auto = start.auto;
  let play = start.play;

  /** Counted up when a copy comes or goes. */
  let version = 0;
  /** Counted up at every change. */
  let changes = 0;
  const tell = () => {
    changes += 1;
    listeners.forEach((l) => l());
  };
  const set = (key: string, patch: Partial<Light>) => {
    const was = all.get(key) ?? NONE;
    const is = { ...was, ...patch };
    if (is.copy !== was.copy) version += 1;
    all.set(key, is);
    tell();
  };
  const isOnly = (key: string) => all.get(key)?.only === true;
  /** A copy is there, made or kept: it is played from now on. */
  const arrived = async (key: string, { copy, about }: KeptCopy, facts: Facts) => {
    const size = about?.width && about.height ? about : facts;
    const sound = await work.sound(copy, facts.seconds || about?.seconds || 0).catch(() => false);
    if (facts.plays === false) work.standIn?.(key, { copy, width: size.width, height: size.height });
    set(key, { state: 'ready', share: 1, copy, url: work.address(copy), sound, width: size.width, height: size.height });
  };
  const next = async () => {
    if (now || queue.length === 0) return;
    const key = queue.shift()!;
    const { file, facts } = files.get(key)!;
    const stop = new AbortController();
    now = { key, stop };
    set(key, { state: 'making', share: 0, error: null });
    try {
      const made = await work.make(file, facts!, {
        signal: stop.signal,
        asked: all.get(key)?.asked ?? false,
        onShare: (share) => {
          // Each step draws the whole editor again.
          if (!stop.signal.aborted && share - (all.get(key)?.share ?? 0) >= 0.05) set(key, { share });
        },
      });
      if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      // Used at once; without room on the disk it lasts until the app closes.
      await arrived(key, made, facts!);
      await work.keep(key, made).catch((err) => console.warn('A light copy could not be kept:', err));
    } catch (err) {
      if (stop.signal.aborted && putOff.has(key)) enqueue(key, false);
      else if (stop.signal.aborted) set(key, { state: 'heavy', share: 0 });
      // No copy can be made of it, and none stands in for it: what the page says of the file itself is right.
      else if (work.never(err)) set(key, { state: 'light', share: 0, only: false });
      else set(key, { state: 'failed', share: 0, error: err instanceof Error ? err.message : String(err) });
    } finally {
      putOff.delete(key);
      now = null;
      void next();
    }
  };
  const enqueue = (key: string, first: boolean) => {
    queue = queue.filter((k) => k !== key);
    if (first) queue.unshift(key);
    else queue.push(key);
    set(key, { state: 'waiting', share: 0, error: null });
    // Nothing of it is on screen until its copy is there; one that only makes things quicker can wait.
    if (isOnly(key) && first && now && !isOnly(now.key) && !now.stop.signal.aborted) {
      putOff.add(now.key);
      now.stop.abort();
    }
    void next();
  };

  /**
   * Says that `file` is being edited with: a copy kept of it is used, and one
   * is made when it is worth it. `asked` by the user it is made though it is
   * off, or failed or was stopped before; `first`, before the others.
   */
  const want = async (file: File, { asked = false, first = false } = {}): Promise<void> => {
    const key = lightKey(file);
    const was = all.get(key);
    if (was && asked) set(key, { asked });
    if (was?.state === 'waiting' && first) enqueue(key, true);
    if (was && !(asked && (was.state === 'heavy' || was.state === 'failed'))) return;
    if (was && files.get(key)?.facts) return enqueue(key, first);
    files.set(key, { file, facts: null });
    set(key, { state: 'asking', asked });
    try {
      const facts = await work.facts(file);
      files.set(key, { file, facts });
      const only = facts.plays === false;
      const size = { width: facts.width, height: facts.height, only };
      if (!needsLight(facts)) return set(key, { ...size, state: 'light' });
      const kept = await work.kept(key).catch(() => null);
      if (kept) {
        all.set(key, { ...(all.get(key) ?? NONE), ...size });
        return await arrived(key, kept, facts);
      }
      if (!(auto || asked || only)) return set(key, { ...size, state: 'heavy' });
      // Never heard of as one that is not made: who waits for it would take that as a no.
      all.set(key, { ...(all.get(key) ?? NONE), ...size });
      enqueue(key, first || only);
    } catch {
      // Not readable now: asked again the next time it is wanted.
      all.delete(key);
      files.delete(key);
      tell();
    }
  };

  /** Stops making it, or takes it out of the queue; it is not made again by itself. */
  const stop = (file: File) => {
    const key = lightKey(file);
    if (now?.key === key) return now.stop.abort();
    if (!queue.includes(key)) return;
    queue = queue.filter((k) => k !== key);
    set(key, { state: 'heavy' });
  };
  /**
   * The copy of a file the page cannot show, made now when there is none;
   * null for a file it shows itself, and for one no copy can be made of. Once
   * `signal` ends this it is waited for no more, and made all the same: it was
   * asked for, and it may take minutes.
   */
  const ready = async (file: File, { signal, onShare }: { signal?: AbortSignal; onShare?: (share: number) => void } = {}): Promise<File | null> => {
    const key = lightKey(file);
    const was = all.get(key)?.state;
    waitedFor.set(key, (waitedFor.get(key) ?? 0) + 1);
    await want(file, { first: true, asked: was === 'failed' || was === 'heavy' });
    return new Promise<File | null>((resolve, reject) => {
      const look = () => {
        const light = all.get(key);
        if (signal?.aborted) return end(() => resolve(null));
        if (light?.state === 'asking') return;
        if (!light?.only || light.state === 'light' || light.state === 'heavy') return end(() => resolve(null));
        if (light.state === 'ready') return end(() => resolve(light.copy));
        if (light.state === 'failed') return end(() => reject(new Error(light.error ?? 'No light copy could be made.')));
        onShare?.(light.share);
      };
      const end = (then: () => void) => {
        listeners.delete(look);
        signal?.removeEventListener('abort', look);
        then();
      };
      listeners.add(look);
      signal?.addEventListener('abort', look);
      look();
    }).finally(() => {
      const left = (waitedFor.get(key) ?? 1) - 1;
      if (left > 0) waitedFor.set(key, left);
      else waitedFor.delete(key);
    });
  };

  return {
    of: (file: File | null | undefined): Light => (file && all.get(lightKey(file))) || NONE,
    want,
    ready,
    stop,
    /** Its project was closed, or it was taken out of it: not worth a copy any more when it still waits for one. */
    leave: (file: File) => {
      const key = lightKey(file);
      if (!queue.includes(key) || all.get(key)?.asked || waitedFor.has(key)) return;
      queue = queue.filter((k) => k !== key);
      all.delete(key);
      files.delete(key);
      tell();
    },
    /** Deletes the copy of `file` (or the copy that `file` is), as it does not play: the original plays, or a new copy is made of one the page cannot show. */
    refuse: async (file: File) => {
      const key = [...all].find(([k, light]) => light.copy === file || k === lightKey(file))?.[0];
      const url = key && all.get(key)!.url;
      if (!url) return;
      const again = isOnly(key) && !madeAgain.has(key);
      if (isOnly(key)) work.standIn?.(key, null);
      refused.add(key);
      files.get(key)?.drop?.();
      set(key, { state: 'failed', share: 0, copy: null, url: null, sound: false, error: 'Its light copy did not play.' });
      // After the viewers let it go.
      setTimeout(() => work.letGo(url), 1000);
      await work.drop(key).catch(() => {});
      if (again && all.get(key)?.state === 'failed') {
        madeAgain.add(key);
        enqueue(key, true);
      }
    },
    /** A copy made elsewhere (an older Dhvani's proxy of this very file); `drop` deletes it there, if it does not play. */
    give: (file: File, copy: File, drop?: () => void) => {
      const key = lightKey(file);
      if (all.get(key)?.url || refused.has(key)) return;
      queue = queue.filter((k) => k !== key);
      files.set(key, { file, facts: files.get(key)?.facts ?? null, drop });
      set(key, { state: 'ready', share: 1, copy, url: work.address(copy) });
    },
    version: () => version,
    changes: () => changes,
    auto: () => auto,
    setAuto: (on: boolean) => {
      auto = on;
      if (on)
        for (const [key, light] of [...all]) {
          if (light.state !== 'heavy' && light.state !== 'failed') continue;
          const known = files.get(key);
          if (known?.facts) enqueue(key, false);
          else if (known) {
            // One given, not made here: looked at first, as any other.
            all.delete(key);
            void want(known.file);
          }
        }
      if (!on) {
        for (const key of queue) if (!isOnly(key)) set(key, { state: 'heavy' });
        queue = queue.filter(isOnly);
        if (now && !isOnly(now.key)) now.stop.abort();
      }
      tell();
    },
    play: () => play,
    setPlay: (on: boolean) => {
      play = on;
      tell();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};
export type LightCopies = ReturnType<typeof createLightCopies>;

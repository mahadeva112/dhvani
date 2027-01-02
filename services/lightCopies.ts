import { fileKey, type StandIn } from './playFile.ts';
import { needsLight, type VideoFacts } from './videoFacts.ts';

/*
 * Light copies to edit with, made by themselves (Resolve's optimized media).
 * A jump in a big video, or in one with few key frames, is decoded from the
 * last key frame on, and until then the picture stands still while the
 * playhead runs. In a copy of 720 lines with a key frame every half second it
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
  make: (file: File, facts: Facts, how: { signal: AbortSignal; onShare: (share: number) => void }) => Promise<KeptCopy>;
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
  const files = new Map<string, { file: File; facts: Facts | null }>();
  /** Stopped for one that is waited for: made afterwards. */
  const putOff = new Set<string>();
  /** Files the page cannot show whose copy could not be read and was made once more: not round and round. */
  const madeAgain = new Set<string>();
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
        onShare: (share) => {
          if (!stop.signal.aborted && share - (all.get(key)?.share ?? 0) >= 0.01) set(key, { share });
        },
      });
      if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      // Used at once; without room on the disk it lasts until the app closes.
      await arrived(key, made, facts!);
      await work.keep(key, made).catch((err) => console.warn('A light copy could not be kept:', err));
    } catch (err) {
      if (stop.signal.aborted && putOff.has(key)) enqueue(key, false);
      else if (stop.signal.aborted) set(key, { state: 'heavy', share: 0 });
      else if (work.never(err)) set(key, { state: 'light', share: 0 });
      else set(key, { state: 'failed', share: 0, error: err instanceof Error ? err.message : String(err) });
    } finally {
      putOff.delete(key);
      now = null;
      void next();
    }
  };
  const isOnly = (key: string) => all.get(key)?.only === true;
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

  const api = {
    of: (file: File | null | undefined): Light => (file && all.get(lightKey(file))) || NONE,
    /**
     * Says that `file` is being edited with: a copy kept of it is used, and one
     * is made when it is worth it. `asked` by the user it is made though it is
     * off, or failed or was stopped before; `first`, before the others.
     */
    want: async (file: File, { asked = false, first = false } = {}): Promise<void> => {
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
        set(key, { ...size, state: 'heavy' });
        if (auto || asked || only) enqueue(key, first || only);
      } catch {
        // Not readable now: asked again the next time it is wanted.
        all.delete(key);
        files.delete(key);
        tell();
      }
    },
    /**
     * The copy of a file the page cannot show, made now when there is none;
     * null for a file it shows itself, and for one no copy can be made of.
     */
    ready: async (file: File, { signal, onShare }: { signal?: AbortSignal; onShare?: (share: number) => void } = {}): Promise<File | null> => {
      const key = lightKey(file);
      const was = all.get(key)?.state;
      await api.want(file, { first: true, asked: was === 'failed' || was === 'heavy' });
      return new Promise((resolve, reject) => {
        const look = () => {
          const light = all.get(key);
          if (signal?.aborted) {
            api.stop(file);
            return end(() => resolve(null));
          }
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
      });
    },
    /** Stops making it, or takes it out of the queue; it is not made again by itself. */
    stop: (file: File) => {
      const key = lightKey(file);
      if (now?.key === key) return now.stop.abort();
      if (!queue.includes(key)) return;
      queue = queue.filter((k) => k !== key);
      set(key, { state: 'heavy' });
    },
    /** Deletes the copy: the original plays, or a new copy is made of one the page cannot show. */
    remove: async (file: File) => {
      const key = lightKey(file);
      const { url, only } = all.get(key) ?? NONE;
      if (!url) return;
      if (only) work.standIn?.(key, null);
      set(key, { state: 'heavy', share: 0, copy: null, url: null, sound: false });
      // After the viewers let it go.
      setTimeout(() => work.letGo(url), 1000);
      await work.drop(key).catch(() => {});
      if (only && !madeAgain.has(key) && all.get(key)?.state === 'heavy') {
        madeAgain.add(key);
        enqueue(key, true);
      }
    },
    /** A copy made elsewhere (an older Dhvani's proxy of this very file). */
    give: (file: File, copy: File) => {
      const key = lightKey(file);
      if (all.get(key)?.url) return;
      queue = queue.filter((k) => k !== key);
      set(key, { state: 'ready', share: 1, copy, url: work.address(copy) });
    },
    version: () => version,
    changes: () => changes,
    auto: () => auto,
    setAuto: (on: boolean) => {
      auto = on;
      if (on) for (const [key, light] of all) if (light.state === 'heavy') enqueue(key, false);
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
  return api;
};
export type LightCopies = ReturnType<typeof createLightCopies>;

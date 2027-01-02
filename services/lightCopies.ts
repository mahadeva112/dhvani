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
  /** The original's own size; 0 when it is not known. */
  width: number;
  height: number;
}

export interface LightWork {
  facts: (file: File) => Promise<VideoFacts & { seconds: number }>;
  kept: (key: string) => Promise<File | null>;
  keep: (key: string, copy: File) => Promise<void>;
  drop: (key: string) => Promise<void>;
  /** `asked` by the user, who waits for it, rather than made by itself. */
  make: (file: File, facts: VideoFacts & { seconds: number }, how: { signal: AbortSignal; asked: boolean; onShare: (share: number) => void }) => Promise<File>;
  /** Whether a copy has the sound of its video, which is `seconds` long. */
  sound: (copy: File, seconds: number) => Promise<boolean>;
  address: (file: File) => string;
  letGo: (url: string) => void;
  /** True for a failure that says no copy can be made of this file, rather than that making it went wrong. */
  never: (err: unknown) => boolean;
}

const NONE: Light = { state: 'light', share: 0, copy: null, url: null, error: null, sound: false, asked: false, width: 0, height: 0 };
export const lightKey = (file: { name: string; size: number; lastModified?: number }) => `${file.name}|${file.size}|${file.lastModified ?? 0}`;

export const createLightCopies = (work: LightWork, start = { auto: true, play: true }) => {
  const all = new Map<string, Light>();
  const files = new Map<string, { file: File; facts: (VideoFacts & { seconds: number }) | null; drop?: () => void }>();
  /** Copies made elsewhere that did not play. */
  const refused = new Set<string>();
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
  const next = async () => {
    if (now || queue.length === 0) return;
    const key = queue.shift()!;
    const { file, facts } = files.get(key)!;
    const stop = new AbortController();
    now = { key, stop };
    set(key, { state: 'making', share: 0, error: null });
    try {
      const copy = await work.make(file, facts!, {
        signal: stop.signal,
        asked: all.get(key)?.asked ?? false,
        onShare: (share) => {
          // Each step draws the whole editor again.
          if (!stop.signal.aborted && share - (all.get(key)?.share ?? 0) >= 0.05) set(key, { share });
        },
      });
      if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      // Used at once; without room on the disk it lasts until the app closes.
      set(key, { state: 'ready', share: 1, copy, url: work.address(copy), sound: await work.sound(copy, facts!.seconds).catch(() => false) });
      await work.keep(key, copy).catch((err) => console.warn('A light copy could not be kept:', err));
    } catch (err) {
      if (stop.signal.aborted) set(key, { state: 'heavy', share: 0 });
      else if (work.never(err)) set(key, { state: 'light', share: 0 });
      else set(key, { state: 'failed', share: 0, error: err instanceof Error ? err.message : String(err) });
    } finally {
      now = null;
      void next();
    }
  };
  const enqueue = (key: string, first: boolean) => {
    queue = queue.filter((k) => k !== key);
    if (first) queue.unshift(key);
    else queue.push(key);
    set(key, { state: 'waiting', share: 0, error: null });
    void next();
  };

  /**
   * Says that `file` is being edited with: a copy kept of it is used, and one
   * is made when it is worth it. `asked` by the user it is made though it is
   * off, or failed or was stopped before; `first`, before the others.
   */
  const want = async (file: File, { asked = false, first = false } = {}) => {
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
      const size = { width: facts.width, height: facts.height };
      if (!needsLight(facts)) return set(key, { ...size, state: 'light' });
      const copy = await work.kept(key).catch(() => null);
      if (copy) return set(key, { ...size, state: 'ready', share: 1, copy, url: work.address(copy), sound: await work.sound(copy, facts.seconds).catch(() => false) });
      set(key, { ...size, state: 'heavy' });
      if (auto || asked) enqueue(key, first);
    } catch {
      // Not readable now: asked again the next time it is wanted.
      all.delete(key);
      files.delete(key);
      tell();
    }
  };

  return {
    of: (file: File | null | undefined): Light => (file && all.get(lightKey(file))) || NONE,
    want,
    /** Stops making it, or takes it out of the queue; it is not made again by itself. */
    stop: (file: File) => {
      const key = lightKey(file);
      if (now?.key === key) return now.stop.abort();
      if (!queue.includes(key)) return;
      queue = queue.filter((k) => k !== key);
      set(key, { state: 'heavy' });
    },
    /** Its project was closed, or it was taken out of it: not worth a copy any more when it still waits for one. */
    leave: (file: File) => {
      const key = lightKey(file);
      if (!queue.includes(key) || all.get(key)?.asked) return;
      queue = queue.filter((k) => k !== key);
      all.delete(key);
      files.delete(key);
      tell();
    },
    /** Deletes the copy of `file` (or the copy that `file` is), as it does not play: the original plays. */
    refuse: async (file: File) => {
      const key = [...all].find(([k, light]) => light.copy === file || k === lightKey(file))?.[0];
      const url = key && all.get(key)!.url;
      if (!url) return;
      refused.add(key);
      files.get(key)?.drop?.();
      set(key, { state: 'failed', share: 0, copy: null, url: null, sound: false, error: 'Its light copy did not play.' });
      // After the viewers let it go.
      setTimeout(() => work.letGo(url), 1000);
      await work.drop(key).catch(() => {});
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
        for (const key of queue) set(key, { state: 'heavy' });
        queue = [];
        now?.stop.abort();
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

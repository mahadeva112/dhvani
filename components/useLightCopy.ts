import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { lightKey, type Light } from '../services/lightCopies';
import { lightCopies, setLightPlay } from '../services/lightCopiesApp';
import { deleteProxyVideo, getProxyVideo } from '../services/storageService';

/** What is known of a file's light copy (services/lightCopies.ts), as it changes. */
export const useLightCopy = (file: File | null | undefined): Light => useSyncExternalStore(lightCopies.subscribe, () => lightCopies.of(file));
/** The address of a file's light copy when that has its sound too: what plays both can play it instead. */
export const useLightSound = (file: File | null | undefined): string | null =>
  useSyncExternalStore(lightCopies.subscribe, () => {
    const light = lightCopies.of(file);
    return light.sound ? light.url : null;
  });
export const useLightAuto = () => useSyncExternalStore(lightCopies.subscribe, lightCopies.auto);
export const useLightPlay = () => useSyncExternalStore(lightCopies.subscribe, lightCopies.play);

/** How long a project is open before its copies are made: opening it comes first. */
const AFTER_OPENING = 2500;

/** Has the light copies of a project's videos made by themselves: V1's first, then the clips'. */
export const useLightCopiesOf = (projectId: string | undefined, v1: File | null | undefined, clips: readonly File[]) => {
  const which = clips.map(lightKey).join('|');
  const files = useMemo(() => clips, [which]);
  useEffect(() => {
    if (!projectId || (!v1 && files.length === 0)) return;
    const timer = window.setTimeout(async () => {
      if (v1) {
        // A proxy an older Dhvani made on its button, of this very video, is used as it is.
        const old = await getProxyVideo(projectId).catch(() => null);
        if (old && old.of === lightKey(v1)) lightCopies.give(v1, old.file, () => void deleteProxyVideo(projectId).catch(() => undefined));
        else if (old) void deleteProxyVideo(projectId).catch(() => undefined);
        void lightCopies.want(v1, { first: true });
      }
      for (const file of files) void lightCopies.want(file);
    }, AFTER_OPENING);
    return () => {
      window.clearTimeout(timer);
      for (const file of v1 ? [v1, ...files] : files) lightCopies.leave(file);
    };
  }, [projectId, v1, files]);
};

/** `clips` with the light copy of each in its place, where there is one and copies are played (or the page can show nothing else of it): for the viewer, never for an export. */
export const useLightClips = () => {
  const play = useLightPlay();
  // Any copy made or let go draws the viewer again.
  const made = useSyncExternalStore(lightCopies.subscribe, lightCopies.version);
  return useCallback(
    <T extends { file: File }>(clips: T[]): T[] => {
      let changed = false;
      const out = clips.map((clip) => {
        const { copy, only } = lightCopies.of(clip.file);
        if (!copy || !(play || only)) return clip;
        changed = true;
        return { ...clip, file: copy };
      });
      return changed ? out : clips;
    },
    [play, made]
  );
};

/** The light copies of a project's videos, as the Media bin's menu offers them. */
export interface PoolOptimize {
  /** Videos that would be better with one and have none. */
  pending: number;
  /** Videos that have one. */
  ready: number;
  /** They are played in place of the videos. */
  enabled: boolean;
  running: boolean;
  status: string;
  /** Makes the ones missing; stops while they are being made. */
  run: () => void;
  toggle: () => void;
}

export const useLightPool = (v1: File | undefined, media: readonly { file: File; kind?: string }[]): PoolOptimize => {
  useSyncExternalStore(lightCopies.subscribe, lightCopies.changes);
  const enabled = useLightPlay();
  const files = [...new Set([...(v1 ? [v1] : []), ...media.filter((m) => m.kind === 'video').map((m) => m.file)])];
  const states = files.map((file) => ({ file, light: lightCopies.of(file) }));
  const of = (...wanted: Light['state'][]) => states.filter(({ light }) => wanted.includes(light.state));
  const work = of('making', 'waiting');
  const making = of('making')[0];
  // One that could not be made by itself is not worth a word; one the user asked for is.
  const failed = of('failed').find(({ light }) => light.asked);
  const pending = of('heavy', 'failed');
  return {
    pending: pending.length,
    ready: of('ready').length,
    enabled,
    running: work.length > 0,
    status: making ? `Light copy of ${making.file.name} · ${Math.round(making.light.share * 100)}%${work.length > 1 ? ` · ${work.length - 1} more` : ''}` : failed ? `No light copy of ${failed.file.name}: ${failed.light.error}` : '',
    run: () => {
      if (work.length > 0) work.reverse().forEach(({ file }) => lightCopies.stop(file));
      else pending.forEach(({ file }) => void lightCopies.want(file, { asked: true }));
    },
    toggle: () => setLightPlay(!enabled),
  };
};

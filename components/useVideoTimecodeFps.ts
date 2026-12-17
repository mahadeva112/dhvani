import { useEffect } from 'react';
import { openHiddenVideo, readFps } from '../services/personCutout';
import { DEFAULT_TIMECODE_FPS, setTimecodeFps } from '../services/timecode';

/** Rates already read, by video address: a project opened again needs no second look. */
const known = new Map<string, number>();

/**
 * The timecodes count in the project's video's own frame rate (29.97, 24,
 * 50…): read once from a hidden copy of the video, 25 with no video.
 */
export const useVideoTimecodeFps = (url: string | null | undefined) => {
  useEffect(() => {
    if (!url) {
      setTimecodeFps(DEFAULT_TIMECODE_FPS);
      return;
    }
    const had = known.get(url);
    if (had) {
      setTimecodeFps(had);
      return;
    }
    let live = true;
    let hidden: HTMLVideoElement | null = null;
    openHiddenVideo(url)
      .then(async (v) => {
        hidden = v;
        if (!live) return;
        const fps = await readFps(v, DEFAULT_TIMECODE_FPS);
        known.set(url, fps);
        if (live) setTimecodeFps(fps);
      })
      .catch(() => {
        if (live) setTimecodeFps(DEFAULT_TIMECODE_FPS);
      })
      .finally(() => {
        if (hidden) {
          hidden.removeAttribute('src');
          hidden.load();
        }
      });
    return () => {
      live = false;
    };
  }, [url]);
};

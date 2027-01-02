import React, { useEffect, useRef, useState } from 'react';
import { playFile, whenStandIn } from '../services/playFile';
import { thumbTimes } from '../services/videoEdit';
import type { LaneClock } from './SyncEditTimeline';

type Thumb = { t: number; src: string };
interface FileThumbs {
  thumbs: Thumb[];
  /** Width over height of the file's picture. */
  aspect: number;
}

/** How tall the stills are taken, px: twice the clip's height on its lane, for sharpness. */
const STILL_HEIGHT = 64;
const EMPTY: FileThumbs = { thumbs: [], aspect: 16 / 9 };

/** Waits for `event` on `el`, or gives up after `ms` so one stuck seek never stops the rest. */
const once = (el: HTMLElement, event: string, ms = 4000) =>
  new Promise<void>((resolve) => {
    const done = () => {
      el.removeEventListener(event, done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    el.addEventListener(event, done);
  });

/**
 * Stills of each added video file, taken once per file and shared by every
 * clip cut from it. Files are read one after another, so adding many videos
 * never starts many decoders at once.
 */
/** `copied`: taken from the light copy of a file the page cannot show. */
const store = new WeakMap<File, { value: FileThumbs; subs: Set<(value: FileThumbs) => void>; copied: boolean }>();
let queue: Promise<void> = Promise.resolve();

const takeStills = async (file: File, publish: (value: FileThumbs) => void) => {
  const url = URL.createObjectURL(playFile(file));
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = url;
  try {
    if (video.readyState < 1) await once(video, 'loadedmetadata', 15000);
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) return;
    const aspect = video.videoWidth / video.videoHeight || 16 / 9;
    const canvas = document.createElement('canvas');
    canvas.height = STILL_HEIGHT;
    canvas.width = Math.round(STILL_HEIGHT * aspect);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const out: Thumb[] = [];
    for (const t of thumbTimes(video.duration)) {
      video.currentTime = t;
      await once(video, 'seeked');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      out.push({ t, src: canvas.toDataURL('image/jpeg', 0.6) });
      if (out.length % 6 === 0) publish({ thumbs: [...out], aspect });
    }
    publish({ thumbs: out, aspect });
  } catch (err) {
    console.warn('Could not take stills from the added video:', err);
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
};

const useFileThumbs = (file: File): FileThumbs => {
  const [value, setValue] = useState<FileThumbs>(() => store.get(file)?.value ?? EMPTY);
  useEffect(() => {
    const known = store.get(file);
    const entry = known ?? { value: EMPTY, subs: new Set<(value: FileThumbs) => void>(), copied: playFile(file) !== file };
    const take = () => {
      queue = queue.then(() =>
        takeStills(file, (next) => {
          entry.value = next;
          entry.subs.forEach((sub) => sub(next));
        })
      );
    };
    if (!known) {
      store.set(file, entry);
      take();
    }
    // One the page cannot show: from its light copy, once that is there.
    const off = entry.copied
      ? undefined
      : whenStandIn(file, () => {
          if (entry.copied) return;
          entry.copied = true;
          take();
        });
    const subs = entry.subs;
    subs.add(setValue);
    setValue(entry.value);
    return () => {
      off?.();
      subs.delete(setValue);
    };
  }, [file]);
  return value;
};

/**
 * An added clip's picture on its V2…Vn lane, as V1 draws the source: stills
 * of its own shape side by side, each the frame its place plays, so trimming
 * the start slides the picture along like in Resolve.
 */
export const VideoInsertFilmStrip: React.FC<{
  file: File;
  /** Where on the timeline the clip starts and ends, seconds. */
  start: number;
  end: number;
  /** Its in point in the file, seconds. */
  from: number;
  lane: LaneClock;
  view: 'film' | 'ends' | 'name';
}> = ({ file, start, end, from, lane, view }) => {
  const { thumbs, aspect } = useFileThumbs(file);
  const ref = useRef<HTMLDivElement>(null);
  const [laneWidth, setLaneWidth] = useState(0);
  useEffect(() => {
    // The clip's box sits in the lane: the lane's width turns seconds into pixels.
    const el = ref.current?.parentElement?.parentElement;
    if (!el) return;
    const measure = () => setLaneWidth(el.getBoundingClientRect().width);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const length = end - start;
  if (view === 'name' || thumbs.length === 0 || length <= 0) return <div ref={ref} className="hidden" />;
  const nearest = (t: number) => {
    let best = thumbs[0];
    for (const th of thumbs) if (Math.abs(th.t - t) < Math.abs(best.t - t)) best = th;
    return best.src;
  };
  const tileHeight = 30;
  const tileWidth = Math.max(16, tileHeight * aspect);
  const tiles: { at: number; src: string }[] = [];
  if (view === 'ends') {
    tiles.push({ at: 0, src: nearest(from) });
  } else if (laneWidth > 0 && lane.windowSeconds > 0) {
    const tileSeconds = (tileWidth / laneWidth) * lane.windowSeconds;
    const first = Math.max(0, Math.floor((lane.windowStart - start) / tileSeconds));
    const last = Math.ceil((lane.windowStart + lane.windowSeconds + lane.ahead - start) / tileSeconds);
    for (let k = first; k <= last && k * tileSeconds < length; k++) tiles.push({ at: k * tileSeconds, src: nearest(from + k * tileSeconds + tileSeconds / 2) });
  }
  return (
    <div ref={ref} aria-hidden="true" className="absolute inset-0 pointer-events-none">
      {tiles.map((tile) => (
        <span
          key={tile.at}
          className="absolute top-0 bottom-0 bg-cover bg-center border-r border-black/60"
          style={{ left: `${((tile.at / length) * 100).toFixed(4)}%`, width: tileWidth, backgroundImage: `url(${tile.src})` }}
        />
      ))}
      {view === 'ends' && (
        <span
          className="absolute right-0 top-0 bottom-0 bg-cover bg-center border-l border-black/60"
          style={{ width: tileWidth, backgroundImage: `url(${nearest(from + length)})` }}
        />
      )}
    </div>
  );
};

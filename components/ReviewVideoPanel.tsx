import { nextRun, runAt, runEnd, type V1Run, type V1Runs } from '../services/v1Runs';
import { ClipFxSvg, fxFilter } from './ClipFxSvg';
import { v1FxDrawn, v1SourceTime, type V1Fx } from '../services/v1Fx';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLiveFrame } from './useLiveTime';
import { clockStalled, createFollowState, followClock, seekLanded, onFrame } from '../services/videoFollow';
import { deleteReviewVideo, getKeptCopy, getReviewVideo, saveReviewVideo } from '../services/storageService';
import { reportError } from '../services/errorPopup';
import { shownSize } from '../services/playFile';
import { isVideoFile } from '../services/davinciExport';
import { noteVideo, noteVideoNotRead, videoErrorText } from '../services/videoWatch';
import { notTooOften, revive } from '../services/mediaRevive';
import { useOpenAgain } from './useOpenAgain';
import { useLightCopy, useLightPlay } from './useLightCopy';
import { lightCopies } from '../services/lightCopiesApp';
import { useVideoWatch } from './useVideoWatch';

/**
 * The video shown for review: one picked for it, kept with its project until
 * removed, or else the project's own upload when that is a video.
 */
export type ReviewVideo = {
  url: string;
  name: string;
  fromUpload?: boolean;
  /** The file itself: the viewers play its light copy when there is one (services/lightCopies.ts). */
  file?: File;
  /**
   * Gives it a new `url`, from the copy the app keeps when its own file cannot
   * be read any more. False when it stays as it is: there is nothing else to
   * try, or it was tried too often just now (unless the user `asked`).
   */
  reopen?: (asked?: boolean) => Promise<boolean>;
};

/** One reopening at a time, however many pictures of the video ask for it. */
const useReopen = (run: () => Promise<boolean>) => {
  const latest = useRef(run);
  latest.current = run;
  const busy = useRef<Promise<boolean> | null>(null);
  return useCallback((asked = false) => {
    if (!busy.current) {
      if (!asked && !notTooOften(latest)) return Promise.resolve(false);
      busy.current = latest.current().finally(() => {
        busy.current = null;
      });
    }
    return busy.current;
  }, []);
};

/** `video` as the page can show it: by its light copy, at the address everything here reads, where its format cannot be shown (services/playFile.ts). */
const useShown = (video: ReviewVideo | null): ReviewVideo | null => {
  const { only, url } = useLightCopy(video?.file);
  return useMemo(() => (video && only && url ? { ...video, url } : video), [video, only, url]);
};

/**
 * The review video: the one picked for it, or else the project's upload when
 * that is a video, so a video uploaded for transcription needs no Add video.
 * The upload plays from the file the project already keeps: no second copy.
 * `onFileBack` is given the kept copy of an upload whose own file can no
 * longer be read, to put in its place in the project.
 */
export const useProjectReviewVideo = (projectId: string | undefined, upload: File | null | undefined, onFileBack?: (projectId: string, file: File) => void) => {
  const picked = useReviewVideo(projectId);
  const uploadVideo = isVideoFile(upload) ? upload! : null;
  const [fromUpload, setFromUpload] = useState<ReviewVideo | null>(null);
  const now = useRef(uploadVideo);
  now.current = uploadVideo;
  /** Counted up for a new address of the same file. */
  const [turn, setTurn] = useState(0);
  const reopen = useReopen(async () => {
    const file = now.current;
    if (!file) return false;
    const copy = await getKeptCopy(file).catch(() => null);
    // Another project, or another video in this one, while it was looked for.
    if (now.current !== file) return true;
    if (copy && projectId && onFileBack) onFileBack(projectId, copy);
    else setTurn((n) => n + 1);
    return true;
  });
  useEffect(() => {
    if (!uploadVideo) {
      setFromUpload(null);
      return;
    }
    const url = URL.createObjectURL(uploadVideo);
    setFromUpload({ url, name: uploadVideo.name, fromUpload: true, file: uploadVideo, reopen });
    return () => URL.revokeObjectURL(url);
  }, [uploadVideo, turn]);
  const video = useShown(picked.video ?? fromUpload);
  return {
    video,
    pick: picked.pick,
    /** Takes a video file dropped on the app, as the picker would. */
    add: picked.add,
    /** Drops the picked video; the upload plays again when it is a video. */
    clear: picked.clear,
    /** A video was picked over an upload that is itself a video. */
    overUpload: Boolean(picked.video && fromUpload),
  };
};

/**
 * Picks a review video and keeps it with the project until replaced or
 * removed: a copy is saved beside the project, so it is back after the app
 * restarts. It plays through an object URL onto the file on disk, so nothing
 * is read into memory; the URL is revoked when it goes.
 */
export const useReviewVideo = (projectId: string | undefined) => {
  const [video, setVideo] = useState<ReviewVideo | null>(null);
  const urlRef = useRef<string | null>(null);
  /** The project shown now; a video read or picked for another one is dropped. */
  const projectRef = useRef(projectId);
  projectRef.current = projectId;
  const fileRef = useRef<File | null>(null);
  const reopen = useReopen(async () => {
    const file = fileRef.current;
    if (!file || !projectId) return false;
    const copy = await getReviewVideo(projectId).catch(() => null);
    if (fileRef.current === file) show(copy && copy.size === file.size ? copy : file);
    return true;
  });
  const show = useCallback((file: File | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    fileRef.current = file;
    urlRef.current = file ? URL.createObjectURL(file) : null;
    setVideo(file && urlRef.current ? { url: urlRef.current, name: file.name, file, reopen } : null);
  }, []);
  /** Removes the video from the project: it is gone after a restart and from its project file. */
  const clear = useCallback(() => {
    show(null);
    if (projectId) deleteReviewVideo(projectId).catch(console.warn);
  }, [projectId, show]);
  /** Shows a video file and keeps a copy with the project. */
  const add = useCallback(
    (file: File) => {
      if (projectRef.current !== projectId) return;
      show(file);
      if (projectId) {
        saveReviewVideo(projectId, file).catch((err) =>
          reportError(err, {
            title: "The video couldn't be kept with the project",
            safe: 'It plays now, but add it again after Dhvani restarts.',
          })
        );
      }
    },
    [projectId, show]
  );
  /**
   * Opens the file picker in `doc`, the window the click was in: a browser
   * shows one only from a click in its own window, so Replace in the video's
   * own window opens it there.
   */
  const pick = useCallback(
    (doc: Document = document) => {
      const input = doc.createElement('input');
      input.type = 'file';
      input.accept = 'video/*';
      input.hidden = true;
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        input.remove();
        if (file) add(file);
      });
      input.addEventListener('cancel', () => input.remove());
      doc.body.appendChild(input);
      input.click();
    },
    [add]
  );
  // A review video belongs to its project: the one kept for it comes back when it opens.
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    getReviewVideo(projectId)
      .then((file) => {
        // One picked while it was being read stays.
        if (live && file && !urlRef.current) show(file);
      })
      .catch((err) => {
        console.warn(err);
        noteVideoNotRead('the one kept with the project could not be read', err);
      });
    return () => {
      live = false;
      show(null);
    };
  }, [projectId, show]);
  return { video, pick, clear, add };
};

/** Where the picture's clock comes from: the player's position on the original's clock. */
export type ReviewClock = {
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  playbackRate: number;
};

/**
 * V1's pieces where the user put them (services/v1Runs.ts), for every picture
 * of the video on the dub's timeline; null while V1 is whole, and on pages
 * that show the video on its own clock (Review).
 */
export const V1RunsContext = createContext<V1Runs | null>(null);
/** The next piece is put ready on its first frame this long before it plays, seconds. */
const READY_AHEAD = 4;

/** Why the picture is not there, in its place. `again`: the file is at fault, so opening it again can help. */
type NotShown = { text: string; hint: string; again?: boolean; /** Its light copy can be asked for. */ make?: boolean };
const OTHER_FORMAT = 'Export it as an H.264 .mp4 or a .webm and choose Replace.';
const NO_PICTURE: NotShown = { text: 'This file has no picture to show.', hint: OTHER_FORMAT };
const DAMAGED: NotShown = { text: "The video couldn't be decoded here.", hint: 'A part of the file is damaged. Move the playhead and try again, or choose Replace.', again: true };
const NOT_READ: NotShown = { text: "The video file couldn't be read.", hint: 'It may have been moved, changed or deleted, or its drive is not connected. Your project is as it was.', again: true };
const ERROR_TEXT: Record<number, string> = {
  3: "The video couldn't be decoded.",
  4: "This video's format can't play here.",
};

/**
 * The silent picture itself, following the player's clock: it only mirrors
 * play, pause and position, and the audio stays the player's, so Original,
 * Dub and Both work as they do without it. The whole picture always shows,
 * in a box of its own shape (reel or landscape, read from the file), so no
 * black bars sit beside or above it.
 */
/** The filters of V1's effects, and what draws them for a moment: on the video, and behind it where a green screen went clear. */
const useV1Effects = (fx: V1Fx[] | undefined) => {
  const prefix = useRef(`v1${Math.random().toString(36).slice(2, 8)}`).current;
  const svgs = useRef(new Map<string, React.RefObject<SVGSVGElement | null>>()).current;
  const drawn = useMemo(() => (fx ?? []).map((e) => ({ id: e.id, layer: v1FxDrawn(e) })), [fx]);
  const svgOf = (id: string) => {
    if (!svgs.has(id)) svgs.set(id, { current: null });
    return svgs.get(id)!;
  };
  const draw = (video: HTMLVideoElement, box: HTMLDivElement | null, t: number) => {
    const now = drawn.find(({ layer }) => t >= layer.start && t < layer.end);
    const filter = now ? fxFilter(svgOf(now.id).current, `${prefix}-${now.id}`, now.layer, t, video.offsetWidth || 1, 1, { x: 0, y: 0 }) : '';
    if (video.style.filter !== filter) video.style.filter = filter;
    if (!box) return;
    const image = now?.layer.bg?.image ? `url("${now.layer.bg.image}")` : '';
    const color = now?.layer.bg?.color ?? '';
    // Compared by what was set, not by what the browser reads back: a picture's address can run to megabytes.
    const key = image || color;
    if (box.dataset.behind === String(key.length) + key.slice(-24)) return;
    box.dataset.behind = String(key.length) + key.slice(-24);
    box.style.backgroundImage = image;
    box.style.backgroundColor = color;
  };
  return { draw, defs: drawn.map(({ id, layer }) => <ClipFxSvg key={id} id={`${prefix}-${id}`} layer={layer} svgRef={svgOf(id)} />) };
};

export const ReviewPicture: React.FC<
  ReviewClock & {
    video: ReviewVideo;
    className?: string;
    style?: React.CSSProperties;
    /** The picture's width over its height, once known. */
    onAspect?: (aspect: number) => void;
    /** The window it is shown in, when that is not the app's own. */
    view?: Window;
    /** Effects on stretches of it (Video edit's V1): green screen, glitch, speed ramp. */
    fx?: V1Fx[];
  }
> = ({ video, currentTime, isPlaying, getLiveTime, playbackRate, className = '', style, onAspect, view, fx }) => {
  const runs = useContext(V1RunsContext);
  // With V1 in pieces there are two of the video: the one shown, and one waiting on the first frame of the next piece, so a cut plays without a seek.
  const els = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const front = useRef<0 | 1>(0);
  const [ref, spare] = useMemo(
    () => [
      { get current() { return els.current[front.current]; } },
      { get current() { return els.current[front.current === 0 ? 1 : 0]; } },
    ],
    []
  );
  const pair = Boolean(runs && runs.length > 1);
  /** The piece the spare one is ready for, and the piece shown. */
  const ready = useRef<V1Run | null>(null);
  const shown = useRef<V1Run | null>(null);
  /** The piece whose first frame had not come when its cut did: it is waited for, and the last frame before the cut stays. */
  const late = useRef<V1Run | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const effects = useV1Effects(fx);
  const [error, setError] = useState<NotShown | null>(null);
  /** The picture's own width and height, once the file says. */
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const followState = useRef(createFollowState());
  const lastTime = useRef(currentTime);

  // What plays: the light copy when there is one, else the file itself.
  const light = useLightCopy(video.file);
  const played = useLightPlay();
  const best = (played || light.only) && light.url ? light.url : video.url;
  const [using, setUsing] = useState({ of: video.url, url: best });
  const url = using.of === video.url ? using.url : best;
  /** The file's own picture fell behind while its copy was there: the copy does not wait for a stop any more. */
  const [behind, setBehind] = useState(false);
  /** The frame that was there, over the picture while the other file opens: changing them shows nothing. */
  const still = useRef<HTMLCanvasElement>(null);
  /** The other file is asked for, and not in the element yet. */
  const changing = useRef(false);
  const hideStill = () => {
    if (still.current && still.current.style.visibility !== 'hidden') still.current.style.visibility = 'hidden';
  };
  const keepStill = () => {
    const v = ref.current;
    const c = still.current;
    if (!v || !c || v.readyState < 2 || v.seeking || !v.videoWidth || v.style.visibility === 'hidden') return;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    c.style.filter = v.style.filter;
    c.style.visibility = 'visible';
  };
  useEffect(() => {
    if (using.of === video.url && using.url === best) return;
    if (using.of === video.url) {
      // A picture that plays well is left alone until it stops.
      if (isPlaying && !behind && using.url === video.url) return;
      keepStill();
    }
    changing.current = true;
    setBehind(false);
    setUsing({ of: video.url, url: best });
  }, [video.url, best, isPlaying, behind]);
  /** The picture's size as the file has it: its copy is smaller, to the nearest even line. */
  const sizeOf = (v: HTMLVideoElement) => ((url !== video.url || light.only) && light.width && v.videoWidth ? shownSize(light, { width: v.videoWidth, height: v.videoHeight }) : { width: v.videoWidth, height: v.videoHeight });

  /** Its format may be one only a light copy can show: looked at now, not when the copies' turn comes. */
  const askForCopy = () => {
    if (video.file) void lightCopies.want(video.file, { first: true });
  };
  const watch = useVideoWatch('the project\'s video', url, () => ref.current);
  const opening = useOpenAgain(url, {
    load: () => {
      followState.current = createFollowState();
      ready.current = null;
      els.current.forEach((v) => v?.error && v.load());
    },
    reopen:
      url === video.url && !light.only
        ? video.reopen
        : async () => {
            // The copy itself cannot be read: the file plays again.
            if (video.file) await lightCopies.refuse(video.file);
            return true;
          },
    gaveUp: (readable, opened) => {
      // A copy that does not play is no reason not to play the video.
      if ((url !== video.url || light.only) && light.url && video.file) return void lightCopies.refuse(video.file);
      const why = ref.current?.error;
      // Only the one waiting for the next piece failed: the picture is there.
      if (why && readable && !opened) askForCopy();
      if (why) setError(readable && opened ? DAMAGED : readable ? { text: ERROR_TEXT[why.code] || "This video can't be opened.", hint: OTHER_FORMAT } : NOT_READ);
    },
  });

  useEffect(() => {
    setError(null);
    // A file read already (from the cache) said its size before this ran: it does not say it again.
    const v = ref.current;
    const known = v && v.readyState >= 1 && v.videoWidth ? sizeOf(v) : null;
    setSize(known);
    if (known) onAspect?.(known.width / known.height);
    hideStill();
  }, [video.url]);
  useEffect(() => {
    setError(null);
    changing.current = false;
    followState.current = createFollowState();
    ready.current = null;
    late.current = null;
  }, [url]);

  /** Moves the picture toward `t`: a touch faster or slower for small drift, one seek for a jump. */
  const follow = (t: number) => {
    lastTime.current = t;
    opening.moved(t);
    // A speed ramp shows another moment of the file, at another speed; elsewhere the file's time is the clock's.
    const source = v1SourceTime(fx, t);
    const last = runs?.[runs.length - 1];
    // Stopped at the very end of V1, its last frame stays, as in Resolve.
    const run = runs ? runAt(runs, source.t) ?? (last && source.t - runEnd(last) < 0.05 && source.t >= runEnd(last) - 0.001 ? last : null) : null;
    if (runs) {
      const next = nextRun(runs, t);
      const other = spare.current;
      if (late.current && (late.current !== run || ready.current !== run || !isPlaying)) late.current = null;
      // The cut: the one waiting there is shown, the other waits for the piece after.
      const atCut = isPlaying && run && (run !== shown.current || late.current) && ready.current === run && other && !other.error && ref.current;
      const landed = atCut && other.readyState >= 2 && !other.seeking;
      if (atCut && !landed && (late.current || source.t - run.at < 1)) {
        // Sought for by both, the two would only hold each other up.
        late.current = run;
        shown.current = run;
        ref.current!.pause();
        watch.expected.current = { playing: true, clock: t };
        return;
      }
      if (landed && ref.current) {
        ref.current.pause();
        ref.current.dataset.standby = '';
        delete other.dataset.standby;
        front.current = front.current === 0 ? 1 : 0;
        ready.current = null;
        followState.current = { ...createFollowState(), landed: true };
        late.current = null;
      }
      shown.current = run;
      const waiting = spare.current;
      if (waiting && waiting.readyState >= 1 && next && next !== ready.current && next.at - t < READY_AHEAD) {
        ready.current = next;
        waiting.pause();
        waiting.currentTime = onFrame(next.from);
      }
      // An empty stretch of V1 is black, as in the MP4.
      if (ref.current) ref.current.style.visibility = run ? '' : 'hidden';
      if (spare.current) spare.current.style.visibility = 'hidden';
    }
    const v = ref.current;
    if (v) effects.draw(v, box.current, t);
    // Its own picture is there: nothing lies over it any more.
    if (v && v.readyState >= 2 && !v.seeking && !changing.current) hideStill();
    // Whether it should be moving now, for the watch: not on an empty stretch, a held frame or past its end.
    const before = watch.expected.current.clock;
    watch.expected.current = { playing: isPlaying && !(runs && !run) && source.rate > 0.1 && !(v?.duration && (run ? run.from + source.t - run.at : source.t) >= v.duration), clock: t };
    if (!v || error || v.readyState < 1 || v.seeking) return;
    if (runs && !run) {
      if (!v.paused) v.pause();
      return;
    }
    const moment = run ? Math.min(run.to - 0.02, run.from + Math.max(0, source.t - run.at)) : source.t;
    const target = Math.min(Math.max(0, moment), v.duration || moment);
    // Past the picture's end it holds the last frame; back inside, it plays again.
    const past = Boolean(v.duration) && (runs ? moment : t) >= v.duration;
    // The clock stopped while playing (its audio is waiting): hold this frame, no seek, until it moves.
    if (clockStalled(followState.current, t, isPlaying && !past)) {
      if (!v.paused) v.pause();
      return;
    }
    const playing = isPlaying && !past;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    // A jump, and its copy is there: that takes over while it lands, over the frame there was.
    if (playing && best !== url && Math.abs(v.currentTime - target) > 0.2) keepStill();
    const did = followClock(v, target, playing, Math.min(16, Math.max(0.0625, playbackRate * source.rate)), followState.current, performance.now(), run ? Math.min(run.to - 0.02, v.duration || run.to) : v.duration || Number.POSITIVE_INFINITY);
    if (playing && (did === 'seek' || did === 'chase') && best !== url) setBehind(true);
    // A jump while the clock ran on evenly: the picture had fallen behind, nobody moved the playhead.
    if (did === 'seek' && playing && !runs && !fx?.length && Math.abs(t - before) < 0.25) watch.jumped();
  };

  // The player's own clock drives it: every frame while playing, on each change while paused.
  useLiveFrame(currentTime, isPlaying, getLiveTime, follow, view);
  // An effect changed while paused shows at once.
  useEffect(() => {
    ready.current = null;
    if (!pair) front.current = 0;
    if (ref.current) ref.current.style.visibility = '';
    follow(lastTime.current);
  }, [fx, runs]);

  useEffect(() => {
    // Pausing is immediate; playing starts from the frame loop, which knows the clock.
    if (ref.current && (!isPlaying || error)) ref.current.pause();
    if (!isPlaying) spare.current?.pause();
  }, [isPlaying, error, url]);

  // Play on a file that could not be read asks for it again.
  useEffect(() => {
    if (isPlaying && error?.again) opening.again();
  }, [isPlaying]);

  useEffect(() => {
    // The frame loop nudges the rate around this while playing.
    if (ref.current) ref.current.playbackRate = playbackRate;
    if (spare.current) spare.current.playbackRate = playbackRate;
  }, [playbackRate, url]);

  // Until the file says its shape (or when it has none), the box fills the room.
  const fitted = size && !error;
  const making = light.only && (light.state === 'waiting' || light.state === 'making');
  const trouble: NotShown | null = making
    ? { text: `Making a light copy to show it with · ${Math.round(light.share * 100)}%`, hint: 'This format cannot be shown here itself. The MP4 is made from the file as it is.' }
    : light.only && light.state === 'failed'
      ? { text: 'A light copy to show it with could not be made.', hint: light.error ?? '', make: true }
      : light.only && light.state === 'heavy'
        ? { text: 'It can be shown here with a light copy only.', hint: 'Making one was stopped. The MP4 is made from the file as it is.', make: true }
      : error && light.state === 'asking'
        ? null
        : error;
  return (
    <div className={`relative grid place-items-center [container-type:size] ${className}`} style={style}>
      {effects.defs}
      <div
        ref={box}
        className={`relative overflow-hidden bg-black bg-cover bg-center rounded-[inherit] ${fitted ? '' : 'w-full h-full'}`}
        style={fitted ? { width: `min(100cqw, ${(size.width / size.height) * 100}cqh)`, aspectRatio: `${size.width} / ${size.height}` } : undefined}
      >
      {(pair ? [0, 1] : [0]).map((n) => (
      <video
        key={n}
        ref={(el) => {
          els.current[n] = el;
          if (el && n !== front.current) el.dataset.standby = '';
        }}
        src={url}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        className={`w-full h-full object-contain${pair ? ' absolute inset-0' : ''}`}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.muted = true;
          v.playbackRate = playbackRate;
          if (v !== ref.current) return;
          if (opening.opened()) noteVideo("the project's video", url, 'it was opened again and plays', v);
          // In a damaged part it opens and fails again: what is said of it stays until a picture is there.
          setError((was) => (was === DAMAGED ? was : null));
          const start = runs ? runAt(runs, currentTime) : null;
          const at = start ? start.from + currentTime - start.at : currentTime;
          v.currentTime = Math.min(onFrame(at), v.duration || at);
          if (!v.videoWidth) {
            askForCopy();
            setError(NO_PICTURE);
          } else {
            const own = sizeOf(v);
            setSize(own);
            onAspect?.(own.width / own.height);
          }
        }}
        onSeeked={(e) => {
          if (e.currentTarget !== ref.current) return;
          seekLanded(followState.current);
          hideStill();
          if (error === DAMAGED) setError(null);
          // Scrubbed on while that seek was landing: go to where the playhead is now.
          if (!isPlaying) follow(lastTime.current);
        }}
        onEnded={(e) => e.currentTarget.pause()}
        onError={(e) => {
          const v = e.currentTarget;
          hideStill();
          noteVideo(url === video.url ? "the project's video" : "the light copy of the project's video", url, videoErrorText(v.error), v);
          // It had opened, and a jump in it failed: opened again, it comes back to the clock by itself.
          if (revive(v)) {
            followState.current = createFollowState();
            if (v !== ref.current) ready.current = null;
            return;
          }
          // It never opened, or went on failing: tried again before anything is said of it.
          opening.failed(v.readyState >= 1 ? lastTime.current : null);
        }}
      />
      ))}
      <canvas ref={still} aria-hidden="true" className="absolute inset-0 w-full h-full object-contain pointer-events-none" style={{ visibility: 'hidden' }} />
      {trouble && (
        <div role={making ? 'status' : 'alert'} className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center bg-slate-950">
          {!making && <AlertTriangle className="w-6 h-6 text-amber-400" aria-hidden="true" />}
          <p className="text-[13px] text-slate-200">{trouble.text}</p>
          <p className="text-[11.5px] text-slate-500">{trouble.hint}</p>
          {(trouble.again || trouble.make) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (trouble.make && video.file) void lightCopies.want(video.file, { asked: true, first: true });
                else opening.again();
              }}
              className="mt-1 h-8 px-3 shrink-0 whitespace-nowrap rounded-lg border border-slate-700 text-[12px] font-medium text-slate-200 hover:bg-slate-800 cursor-default"
            >
              {trouble.make && light.state === 'heavy' ? 'Make the copy' : 'Try again'}
            </button>
          )}
        </div>
      )}
      </div>
    </div>
  );
};

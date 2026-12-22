import { ClipFxSvg, fxFilter } from './ClipFxSvg';
import { v1FxDrawn, v1SourceTime, type V1Fx } from '../services/v1Fx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLiveFrame } from './useLiveTime';
import { clockStalled, createFollowState, followClock, seekLanded } from '../services/videoFollow';
import { deleteReviewVideo, getReviewVideo, saveReviewVideo } from '../services/storageService';
import { reportError } from '../services/errorPopup';
import { isVideoFile } from '../services/davinciExport';

/**
 * The video shown for review: one picked for it, kept with its project until
 * removed, or else the project's own upload when that is a video.
 */
export type ReviewVideo = { url: string; name: string; fromUpload?: boolean };

/**
 * The review video: the one picked for it, or else the project's upload when
 * that is a video, so a video uploaded for transcription needs no Add video.
 * The upload plays from the file the project already keeps: no second copy.
 */
export const useProjectReviewVideo = (projectId: string | undefined, upload: File | null | undefined) => {
  const picked = useReviewVideo(projectId);
  const uploadVideo = isVideoFile(upload) ? upload! : null;
  const [fromUpload, setFromUpload] = useState<ReviewVideo | null>(null);
  useEffect(() => {
    if (!uploadVideo) {
      setFromUpload(null);
      return;
    }
    const url = URL.createObjectURL(uploadVideo);
    setFromUpload({ url, name: uploadVideo.name, fromUpload: true });
    return () => URL.revokeObjectURL(url);
  }, [uploadVideo]);
  return {
    video: picked.video ?? fromUpload,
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
  const show = useCallback((file: File | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = file ? URL.createObjectURL(file) : null;
    setVideo(file && urlRef.current ? { url: urlRef.current, name: file.name } : null);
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
      .catch(console.warn);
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
  const ref = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const effects = useV1Effects(fx);
  const [error, setError] = useState<string | null>(null);
  /** The picture's own width and height, once the file says. */
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const followState = useRef(createFollowState());
  const lastTime = useRef(currentTime);

  useEffect(() => {
    setError(null);
    // A file read already (from the cache) said its size before this ran: it does not say it again.
    const v = ref.current;
    const known = v && v.readyState >= 1 && v.videoWidth ? { width: v.videoWidth, height: v.videoHeight } : null;
    setSize(known);
    if (known) onAspect?.(known.width / known.height);
    followState.current = createFollowState();
  }, [video.url]);

  /** Moves the picture toward `t`: a touch faster or slower for small drift, one seek for a jump. */
  const follow = (t: number) => {
    lastTime.current = t;
    const v = ref.current;
    if (v) effects.draw(v, box.current, t);
    if (!v || error || v.readyState < 1 || v.seeking) return;
    // A speed ramp shows another moment of the file, at another speed; elsewhere the file's time is the clock's.
    const source = v1SourceTime(fx, t);
    const target = Math.min(Math.max(0, source.t), v.duration || source.t);
    // Past the picture's end it holds the last frame; back inside, it plays again.
    const past = Boolean(v.duration) && t >= v.duration;
    // The clock stopped while playing (its audio is waiting): hold this frame, no seek, until it moves.
    if (clockStalled(followState.current, t, isPlaying && !past)) {
      if (!v.paused) v.pause();
      return;
    }
    const playing = isPlaying && !past;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    followClock(v, target, playing, Math.min(16, Math.max(0.0625, playbackRate * source.rate)), followState.current, performance.now(), v.duration || Number.POSITIVE_INFINITY);
  };

  // The player's own clock drives it: every frame while playing, on each change while paused.
  useLiveFrame(currentTime, isPlaying, getLiveTime, follow, view);
  // An effect changed while paused shows at once.
  useEffect(() => follow(lastTime.current), [fx]);

  useEffect(() => {
    // Pausing is immediate; playing starts from the frame loop, which knows the clock.
    if (ref.current && (!isPlaying || error)) ref.current.pause();
  }, [isPlaying, error, video.url]);

  useEffect(() => {
    // The frame loop nudges the rate around this while playing.
    if (ref.current) ref.current.playbackRate = playbackRate;
  }, [playbackRate, video.url]);

  // Until the file says its shape (or when it has none), the box fills the room.
  const fitted = size && !error;
  return (
    <div className={`relative grid place-items-center [container-type:size] ${className}`} style={style}>
      {effects.defs}
      <div
        ref={box}
        className={`relative overflow-hidden bg-black bg-cover bg-center rounded-[inherit] ${fitted ? '' : 'w-full h-full'}`}
        style={fitted ? { width: `min(100cqw, ${(size.width / size.height) * 100}cqh)`, aspectRatio: `${size.width} / ${size.height}` } : undefined}
      >
      <video
        ref={ref}
        src={video.url}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        className="w-full h-full object-contain"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.muted = true;
          v.playbackRate = playbackRate;
          v.currentTime = Math.min(currentTime, v.duration || currentTime);
          if (!v.videoWidth) setError('This file has no picture to show.');
          else {
            setSize({ width: v.videoWidth, height: v.videoHeight });
            onAspect?.(v.videoWidth / v.videoHeight);
          }
        }}
        onSeeked={() => {
          seekLanded(followState.current);
          // Scrubbed on while that seek was landing: go to where the playhead is now.
          if (!isPlaying) follow(lastTime.current);
        }}
        onEnded={(e) => e.currentTarget.pause()}
        onError={(e) => setError(ERROR_TEXT[e.currentTarget.error?.code ?? 0] || "This video can't be opened.")}
      />
      {error && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center bg-slate-950">
          <AlertTriangle className="w-6 h-6 text-amber-400" aria-hidden="true" />
          <p className="text-[13px] text-slate-200">{error}</p>
          <p className="text-[11.5px] text-slate-500">Export it as an H.264 .mp4 or a .webm and choose Replace.</p>
        </div>
      )}
      </div>
    </div>
  );
};

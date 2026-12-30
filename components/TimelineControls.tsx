import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEFAULT_TIMECODE_FPS, formatTimecodeAt, fpsLabel, parseTimecode, subscribeTimecodeFps, timecodeBase, timecodeFps } from '../services/timecode';
import { ChevronsLeft, ChevronsRight, Maximize2, Pause, Play, ZoomIn, ZoomOut } from 'lucide-react';
import { ranOffRight, zoomHold } from '../services/playheadFollow';
import { withAlpha } from './lineColors';
import { useLiveFrame, useLiveTime } from './useLiveTime';
import { scrub } from '../services/scrubSound';

/**
 * Controls for the sync timelines (the preview's and the report's): zoom and
 * a time ruler above, a scroll bar over the whole dub, and play / pause with
 * the clock.
 */

const formatClock = (seconds: number, decimals = 1) => {
  const t = Math.max(0, seconds || 0);
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(decimals).padStart(3 + decimals, '0');
  return `${m}:${s}`;
};

/** Frames a second the timecodes started with (25); the open video's own rate is `timecodeFps()`. */
export const TIMECODE_FPS = DEFAULT_TIMECODE_FPS;

/** The frame rate the timecodes count in, drawing again when it changes (a video with another rate opened). */
export const useTimecodeFps = () => useSyncExternalStore(subscribeTimecodeFps, timecodeFps, timecodeFps);

/** 3725.4 -> "01:02:05:10", at the open video's frame rate. */
export const formatTimecode = (seconds: number) => formatTimecodeAt(seconds, timecodeFps());

/**
 * The playhead's timecode, frame by frame while playing (read from the audio
 * through `getLiveTime`), as DaVinci counts it. Only this text draws again on
 * each frame, not the timeline round it; the reported time alone moved it
 * about four times a second, six frames at a jump (2026-12-11).
 */
export const LiveTimecode: React.FC<{ time: number; isPlaying: boolean; getLiveTime?: () => number | null; /** The lead-in: the clock counts from its start. */ offset?: number }> = ({ time, isPlaying, getLiveTime, offset = 0 }) => {
  const rate = useTimecodeFps();
  return <>{formatTimecodeAt(useLiveTime(time, isPlaying, getLiveTime, 1 / rate) + offset, rate)}</>;
};

/** What a timecode's hover tip says about the keys, unless a timeline gives its own. */
const PLAY_KEYS = 'Space: play or pause · [ ]: slower, faster · \\: back to 1×';

/**
 * The playhead's timecode, as `LiveTimecode`, that takes a typed time on a
 * click (as Resolve's): 01:02:03:04, 1000 for 10 s, +2:10 forward, -10 back.
 * Enter goes there, Esc or a click away leaves it.
 */
export const TimecodeField: React.FC<{
  time: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  /** The lead-in: the clock counts from its start. */
  offset?: number;
  onSeek: (time: number) => void;
  /** The keys line in the hover tip. */
  keys?: string;
  className?: string;
}> = ({ time, isPlaying, getLiveTime, offset = 0, onSeek, keys = PLAY_KEYS, className = '' }) => {
  const rate = useTimecodeFps();
  const [typing, setTyping] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const title = `Playhead (hours:minutes:seconds:frames, ${fpsLabel(rate)} fps)\nClick to type a time: 01:02:03:04 · 1000 = 10 s · +2:10 forward · -10 back\n${keys}`;
  if (typing !== null) {
    return (
      <input
        autoFocus
        value={typing}
        spellCheck={false}
        aria-label="Go to timecode"
        title={title}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setTyping(e.target.value);
          setBad(false);
        }}
        onBlur={() => setTyping(null)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') setTyping(null);
          else if (e.key === 'Enter') {
            const at = parseTimecode(typing, rate, time + offset);
            if (at === null) setBad(true);
            else {
              onSeek(Math.max(0, at - offset));
              setTyping(null);
            }
          }
        }}
        className={`${className} w-[11.5ch] bg-black/60 outline-none rounded-sm px-0.5 -mx-0.5 ring-1 ${bad ? 'ring-rose-500 text-rose-200' : 'ring-indigo-500/70'}`}
      />
    );
  }
  return (
    <span
      role="button"
      tabIndex={-1}
      title={title}
      onClick={() => {
        setBad(false);
        setTyping(formatTimecodeAt((getLiveTime?.() ?? time) + offset, rate));
      }}
      className={`${className} cursor-text hover:text-white`}
    >
      <LiveTimecode time={time} isPlaying={isPlaying} getLiveTime={getLiveTime} offset={offset} />
    </span>
  );
};

/** A timecode ruler's steps, in seconds: whole frames up close, then seconds and minutes. */
const timecodeSteps = (rate: number) => [1 / rate, 2 / rate, 5 / rate, 10 / rate, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800];
/** Timecode labels are long: fewer of them across the ruler. */
const TIMECODE_MAX_TICKS = 7;
/** Smaller ticks between two timecode labels, `step` apart: frames, or a round part of a second. */
const timecodeMinor = (step: number, rate: number) => (step <= 1 / rate + 1e-9 ? 0 : Math.abs(step - 2 / rate) < 1e-9 ? 1 / rate : step === 2 ? 0.5 : step === 15 || step === 30 ? 5 : step / 5);

/** Decimals a ruler label needs to tell ticks `step` seconds apart. */
export const tickDecimals = (step: number) => (step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3);

/**
 * Ruler steps, in seconds, from a millisecond (zoomed in to the samples)
 * to half an hour.
 */
export const RULER_STEPS = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800];

/** Every `step` from `from` to `to`, counted in whole steps so they don't drift. */
export const ticksBetween = (from: number, to: number, step: number) => {
  const out: number[] = [];
  for (let k = Math.ceil(from / step - 1e-9); k * step <= to + 1e-9; k++) out.push(Number((k * step).toFixed(6)));
  return out;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The closest zoom: seconds of the timeline shown at once (a few hundred samples, so each one shows). */
export const MIN_WINDOW_SECONDS = 0.01;
/** A timeline shorter than this still shows this much when zoomed all the way out. */
const MIN_FULL_SECONDS = 4;
/** Each zoom button press shows this much less, or more, of the timeline. */
const ZOOM_STEP = 2;
/** Ruler steps, in seconds; the finest that keeps the labels apart is used. */
const MAX_TICKS = 8;
/** Gliding, the playhead stops this far across the window and the timeline moves under it. */
const GLIDE_ANCHOR = 0.4;
/** Gliding, this many windows are drawn past the right edge, so the timeline moves that far before it is drawn again. */
const GLIDE_AHEAD = 1;
/** Shift + Z on a timeline that opened on the whole track: this many seconds around the playhead. */
const FIRST_FIT_SECONDS = 20;
/** A wheel scroll is drawn again where it stopped this long after the last turn of the wheel (ms). */
const SETTLE_MS = 140;

export type TimelineZoom = ReturnType<typeof useTimelineZoom>;

/**
 * As in DaVinci Resolve: any drag on the timeline (the playhead, a clip, an
 * edge being trimmed, a selection box) held near its left or right edge
 * scrolls the timeline that way, slowly at first and faster the nearer the
 * edge or the further past it, and stops the moment the pointer comes back
 * in or is let go. Whatever is being dragged follows, because the drag is
 * told the pointer moved again at the same place after each step.
 *
 * Put the returned handler on the timeline's onPointerDownCapture. `box` is
 * the lanes' box, `scrollBy` moves the window by that many seconds, and
 * `skip` is true while another edge scroll (a dub line's own) has the drag.
 */
/** The moves useEdgeAutoScroll sends itself, so it doesn't take them for the pointer's. */
const ours = new WeakSet<Event>();
export const useEdgeAutoScroll = (opts: { box: () => DOMRect | null | undefined; windowSeconds: number; scrollBy: (seconds: number) => void; skip?: () => boolean }) => {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement | null;
    // Selecting text in a field on the timeline is not a drag along it.
    if (el?.closest?.('input, textarea, select, [contenteditable="true"], [role="separator"]')) return;
    // Only a drag that starts over the lanes or ruler: not a track head, a scroll bar or a panel divider.
    const box0 = optsRef.current.box();
    if (!box0 || e.clientX < box0.left || e.clientX > box0.right) return;
    stop.current?.();
    const id = e.pointerId;
    const x0 = e.clientX;
    let x = e.clientX;
    let y = e.clientY;
    let target: EventTarget = e.target;
    let moved = false;
    let frame: number | null = null;
    let last = 0;
    /** -1.5 … 1.5: how far into the edge strip (1 at the edge itself, more past it), 0 away from both edges. */
    const push = () => {
      const r = optsRef.current.box();
      if (!r || r.width <= 0) return 0;
      const reach = Math.min(56, r.width / 6);
      const p = x < r.left + reach ? (x - r.left - reach) / reach : x > r.right - reach ? (x - r.right + reach) / reach : 0;
      return clamp(p, -1.5, 1.5);
    };
    const step = (now: number) => {
      frame = null;
      const p = push();
      if (p === 0 || optsRef.current.skip?.()) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      // Of the window, a second: a slow creep at the strip's inner side, quicker at and past the edge.
      const rate = 0.08 + 0.5 * Math.abs(p) ** 1.5;
      optsRef.current.scrollBy(Math.sign(p) * rate * optsRef.current.windowSeconds * dt);
      // The pointer "moved" where it is, so the drag works out its time again on the moved timeline.
      const again = new PointerEvent('pointermove', { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: e.pointerType, isPrimary: true, clientX: x, clientY: y, buttons: 1 });
      ours.add(again);
      target.dispatchEvent(again);
      frame = requestAnimationFrame(step);
    };
    const move = (ev: PointerEvent) => {
      if (ours.has(ev) || ev.pointerId !== id) return;
      if (!(ev.buttons & 1)) return end();
      x = ev.clientX;
      y = ev.clientY;
      if (ev.target) target = ev.target;
      if (!moved && Math.abs(x - x0) < 4) return;
      moved = true;
      if (frame === null && push() !== 0) {
        last = 0;
        frame = requestAnimationFrame(step);
      }
    };
    const end = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== id) return;
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', blur);
      if (stop.current === halt) stop.current = null;
    };
    const blur = () => end();
    const halt = () => end();
    stop.current = halt;
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', blur);
  }, []);
};

/**
 * The part of a timeline on screen. It opens on the whole of `total`; zooming
 * in (the buttons, or Ctrl + wheel or a pinch over `lanesRef`) shows a window
 * of it, which follows playback while `follow` is on.
 * A plain up/down wheel over the lanes moves a zoomed window through time
 * instead of scrolling the page, as in a timeline editor.
 * `endGutter` reserves a fraction of the visible window after the content at the far right.
 * `runway` is time after the content that a zoomed-in window can scroll on into, as
 * DaVinci Resolve's timeline goes on past its last clip; `extent` is where it ends.
 * `reach` stretches it further, to that time, even when zoomed all the way out:
 * a clip held at the right edge while dragged carries the timeline on with it.
 * `zoomOutPast` lets zooming out go on past the whole timeline, to that many
 * times it, as DaVinci Resolve's does: the timeline then sits small at the left.
 *
 * With `glide`, following playback moves the timeline smoothly under a
 * playhead that stops at GLIDE_ANCHOR, as a DAW does, instead of paging.
 * The window is drawn `ahead` seconds wider than it shows, inside elements
 * given the `strip` ref, and only those are moved, on the GPU, each frame;
 * the timeline is drawn again only once it has moved that far.
 */
type ZoomOptions = { glide?: boolean; endGutter?: number; runway?: number; reach?: number; smoothScroll?: boolean; zoomOutPast?: number; /** Playing now: a zoom by the wheel keeps the playhead where it is. */ playing?: boolean };

/**
 * `lead` is the project's lead-in: seconds of black and silence before the
 * original's 0. The timeline then starts at -lead, so every time on it stays
 * the original's own (a line at 3 s is still at 3 s) and only where 0 sits moves;
 * the ruler and clocks show time from the start of the lead-in.
 */
export const useTimelineZoom = (total: number, currentTime: number, { lead = 0, reach = 0, ...rest }: ZoomOptions & { lead?: number } = {}) => {
  const shift = Math.max(0, lead);
  // Worked out from the start of the lead-in, then handed back in the original's time.
  const z = useZoomFromZero(total + shift, currentTime + shift, { ...rest, reach: reach > 0 ? reach + shift : 0 });
  const { glideTo } = z;
  return {
    ...z,
    /** Where the timeline starts: 0, or before it by the lead-in. */
    start: -shift,
    lead: shift,
    windowStart: z.windowStart - shift,
    scrollEnd: z.scrollEnd - shift,
    extent: z.extent - shift,
    viewStart: () => z.viewStart() - shift,
    glideTo: glideTo ? (time: number, on: boolean) => glideTo(time + shift, on) - shift : undefined,
    scrollTo: (start: number) => z.scrollTo(start + shift),
    smoothScrollTo: (start: number) => z.smoothScrollTo(start + shift),
    followTo: (time: number) => z.followTo(time + shift),
    zoomTo: (span: number, anchor: number, at: number) => z.zoomTo(span, anchor + shift, at),
  };
};

const useZoomFromZero = (total: number, currentTime: number, { glide = false, endGutter = 0, runway = 0, reach = 0, smoothScroll = false, zoomOutPast = 1, playing = false }: ZoomOptions = {}) => {
  const contentShare = 1 - endGutter;
  const fullSpan = Math.max(MIN_FULL_SECONDS, total / contentShare);
  /** The farthest zoom out: the whole timeline, or with `zoomOutPast` more than it. */
  const maxSpan = fullSpan * Math.max(1, zoomOutPast);
  // Seconds on screen; null is the whole timeline.
  const [zoomSpan, setZoomSpan] = useState<number | null>(null);
  const windowSeconds = zoomSpan === null ? fullSpan : Math.min(zoomSpan, maxSpan);
  const extent = Math.max(fullSpan, total + runway, reach, windowSeconds);
  const lastStart = (span: number) => {
    const reached = Math.max(0, reach - span);
    return span >= fullSpan ? reached : Math.max(0, total - span * contentShare, runway > 0 ? extent - span : 0, reached);
  };
  const maxStart = lastStart(windowSeconds);
  const [rawStart, setRawStart] = useState(0);
  // Where the drawn window starts; while gliding, what is on screen may have moved on from it.
  const windowStart = clamp(rawStart, 0, maxStart);
  const [follow, setFollowState] = useState(true);
  // Read at once by the playheads: a wheel scroll stops following before React draws again.
  const followRef = useRef(true);
  const setFollow = (on: boolean) => {
    followRef.current = on;
    setFollowState(on);
  };
  const zoomedIn = windowSeconds < fullSpan;
  const ahead = (glide || smoothScroll) && zoomedIn ? windowSeconds * GLIDE_AHEAD : 0;
  /** With `smoothScroll`, as much again is drawn before the left edge, for a scroll back to move into. */
  const behind = smoothScroll && zoomedIn ? windowSeconds * GLIDE_AHEAD : 0;

  // What is on screen starts here: windowStart, or further on while gliding.
  const view = useRef(windowStart);
  const strips = useRef(new Set<HTMLElement | SVGElement>());
  /** Told each time what is on screen moves, so the playheads move with the lanes in the same frame. */
  const viewers = useRef(new Set<() => void>());
  const painting = useRef(false);
  const paint = () => {
    const moved = ((view.current - windowStart) / windowSeconds) * 100;
    const transform = Math.abs(moved) < 1e-4 ? '' : `translate3d(${-moved}%, 0, 0)`;
    strips.current.forEach((el) => {
      if (el.style.transform !== transform) el.style.transform = transform;
    });
    if (painting.current) return;
    painting.current = true;
    try {
      viewers.current.forEach((fn) => fn());
    } finally {
      painting.current = false;
    }
  };
  /** For each element drawn in window time that moves while gliding: it must be as wide as the window. */
  const strip = useCallback((el: HTMLElement | SVGElement | null) => {
    if (!el) return;
    strips.current.add(el);
    return () => {
      strips.current.delete(el);
    };
  }, []);
  /** While a wheel scroll is under way (see smoothScrollTo), its time out to draw it where it stopped. */
  const settle = useRef<number | null>(null);
  const endSettle = () => {
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = null;
  };
  useEffect(() => endSettle, []);
  // Drawn again: what is on screen is what was drawn. Mid wheel scroll the
  // view may already be past what was just drawn, and stays where it is.
  useLayoutEffect(() => {
    if (settle.current === null) view.current = windowStart;
  }, [windowStart, windowSeconds]);
  useLayoutEffect(paint);
  /** Where what is on screen starts: for turning a pointer into a time, and for a scroll bar or clock read as the playback clock re-renders. */
  const viewStart = () => view.current;

  /**
   * Moves what is on screen with playback at `time` while `on`, and returns
   * where it starts. The playhead walks to GLIDE_ANCHOR, then the timeline
   * moves under it; once that passes what is drawn, it is drawn again there.
   * Off, a glide left part way is drawn where it stopped.
   */
  const glideTo = (time: number, on: boolean) => {
    let start = view.current;
    if (on) {
      const anchor = GLIDE_ANCHOR * windowSeconds;
      if (time < start || time > start + windowSeconds || time - start > anchor) start = clamp(time - anchor, 0, maxStart);
      view.current = start;
      const moved = start - windowStart;
      if (moved < 0 || moved > ahead * 0.75) setRawStart(start);
    } else if (Math.abs(start - windowStart) > 1e-6) {
      setRawStart(start);
    }
    paint();
    return start;
  };

  /** Shows `span` seconds, keeping `anchor` (a time) at `at` (0-1 across the lanes). */
  const zoomTo = (span: number, anchor: number, at: number) => {
    endSettle();
    const next = clamp(span, MIN_WINDOW_SECONDS, maxSpan);
    if (Math.abs(next - fullSpan) < 1e-6 * fullSpan) {
      setZoomSpan(null);
      setRawStart(0);
      return;
    }
    setZoomSpan(next);
    setRawStart(clamp(anchor - at * next, 0, lastStart(next)));
  };
  // The buttons zoom about the playhead when it is on screen, else the middle.
  const zoomBy = (factor: number) => {
    const start = view.current;
    const onScreen = currentTime >= start && currentTime <= start + windowSeconds;
    const anchor = onScreen ? currentTime : start + windowSeconds / 2;
    zoomTo(windowSeconds * factor, anchor, (anchor - start) / windowSeconds);
  };
  const fitAll = () => {
    endSettle();
    setZoomSpan(null);
    setRawStart(0);
  };
  // The zoom Shift + Z left, for the next press to come back to.
  const beforeFit = useRef<{ span: number; start: number } | null>(null);
  /**
   * Shift + Z, as in DaVinci Resolve: zoomed in, shows the whole track; on the
   * whole track, goes back to the zoom it left, with the playhead on screen.
   */
  const toggleFit = () => {
    if (zoomSpan !== null && Math.abs(windowSeconds - fullSpan) > 1e-6) {
      beforeFit.current = { span: windowSeconds, start: view.current };
      fitAll();
      return;
    }
    const back = beforeFit.current;
    // Nothing to go back to yet (the timeline opened on the whole track): zoom in around the playhead, so the key always does something.
    if (!back) {
      const span = Math.min(FIRST_FIT_SECONDS, fullSpan / 4);
      if (span < fullSpan - 1e-6) zoomTo(span, currentTime, glide ? GLIDE_ANCHOR : 0.5);
      return;
    }
    if (currentTime >= back.start && currentTime <= back.start + back.span) zoomTo(back.span, back.start, 0);
    else zoomTo(back.span, currentTime, glide ? GLIDE_ANCHOR : 0.5);
  };
  // Scrolling by hand stops the window following playback until play is pressed or a lane clicked.
  const scrollTo = (start: number) => {
    endSettle();
    setFollow(false);
    setRawStart(clamp(start, 0, maxStart));
  };
  /**
   * A wheel scroll, as DaVinci's timeline scrolls: with `smoothScroll`, only
   * what is drawn moves (on the GPU) until it nears the end of what was drawn
   * either side, or the wheel rests; then it is drawn again there. Without
   * it, the same as scrollTo.
   */
  const smoothScrollTo = (start: number) => {
    if (!smoothScroll || ahead <= 0) return scrollTo(start);
    setFollow(false);
    const next = clamp(start, 0, maxStart);
    view.current = next;
    const moved = next - windowStart;
    if (moved < -behind * 0.75 || moved > ahead * 0.75) setRawStart(next);
    else paint();
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      settle.current = null;
      setRawStart(view.current);
    }, SETTLE_MS);
  };
  /**
   * Pages the window to `time` while following playback. As in DaVinci
   * Resolve, played off the right edge the next page starts where this one
   * ended, with the playhead at its left; a jump elsewhere leaves a little room before it.
   */
  const followTo = (time: number) => {
    const next = !glide && time >= windowStart + windowSeconds && time < windowStart + 2 * windowSeconds ? windowStart + windowSeconds : time - windowSeconds * (glide ? GLIDE_ANCHOR : 1 / 15);
    setRawStart(clamp(next, 0, maxStart));
  };

  // Ctrl + wheel (and a trackpad pinch, which arrives as one) zooms about the
  // pointer. Listened for natively: React's wheel listener is passive, so it
  // can't keep the browser from zooming the page.
  const lanesRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const wheelZoom = useRef<(e: WheelEvent) => void>(() => {});
  wheelZoom.current = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) {
      // Shift + wheel and sideways swipes are wheelScroll's; the whole timeline on screen has nowhere to go.
      if (e.shiftKey || maxStart <= 0 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const width = lanesRef.current?.getBoundingClientRect().width;
      if (!width) return;
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1;
      smoothScrollTo(view.current + ((e.deltaY * lines) / width) * windowSeconds);
      return;
    }
    const r = rulerRef.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    e.preventDefault();
    // A trackpad sends many wheel events a frame: they add up and zoom once, at the next frame.
    zoomWheel.current.dy += e.deltaY;
    zoomWheel.current.at = clamp((e.clientX - r.left) / r.width, 0, 1);
    if (zoomWheel.current.frame === null) {
      zoomWheel.current.frame = requestAnimationFrame(() => {
        zoomWheel.current.frame = null;
        applyWheelZoom.current();
      });
    }
  };
  const zoomWheel = useRef<{ dy: number; at: number; frame: number | null }>({ dy: 0, at: 0, frame: null });
  const applyWheelZoom = useRef(() => {});
  applyWheelZoom.current = () => {
    const { dy, at } = zoomWheel.current;
    zoomWheel.current.dy = 0;
    if (dy === 0) return;
    const hold = zoomHold(playing, currentTime, at, view.current, windowSeconds);
    // Held on the playhead, the timeline goes on following it
    if (hold.at === at) setFollow(false);
    zoomTo(windowSeconds * Math.exp(dy * 0.0025), hold.time, hold.at);
  };
  useEffect(() => {
    const el = lanesRef.current;
    if (!el) return;
    const listener = (e: WheelEvent) => wheelZoom.current(e);
    el.addEventListener('wheel', listener, { passive: false });
    return () => {
      el.removeEventListener('wheel', listener);
      if (zoomWheel.current.frame !== null) cancelAnimationFrame(zoomWheel.current.frame);
    };
  }, []);

  const followNow = useCallback(() => followRef.current, []);
  const watchView = useCallback((fn: () => void) => {
    viewers.current.add(fn);
    return () => {
      viewers.current.delete(fn);
    };
  }, []);

  return {
    windowStart,
    windowSeconds,
    scrollEnd: maxStart + windowSeconds,
    /** Where the timeline ends, past the content by `runway`: the playhead can go anywhere up to it. */
    extent,
    ahead,
    behind,
    viewStart,
    strip,
    glideTo: glide ? glideTo : undefined,
    /** Zoomed in or out from the whole timeline: Fit has something to do. */
    zoomed: zoomSpan !== null && Math.abs(windowSeconds - fullSpan) > 1e-6,
    /** Seconds shown when the whole timeline fits. */
    fullSpan,
    /** Seconds shown zoomed all the way out. */
    maxSpan,
    canZoomIn: windowSeconds > MIN_WINDOW_SECONDS + 1e-6,
    canZoomOut: windowSeconds < maxSpan - 1e-6,
    follow,
    /** `follow` as it is now, before React draws again. */
    followNow,
    /** Calls `fn` whenever what is on screen moves (a wheel scroll slides it without drawing again); returns the stop. */
    watchView,
    setFollow,
    scrollTo,
    smoothScrollTo,
    followTo,
    zoomTo,
    zoomBy,
    fitAll,
    toggleFit,
    lanesRef,
    rulerRef,
    /** The same wheel handling as over `lanesRef`, for a second stack of lanes (Video edit's audio, under its video). */
    onLanesWheel: (e: WheelEvent) => wheelZoom.current(e),
  };
};

const ZOOM_BUTTON =
  'h-7 min-w-7 px-1.5 rounded-md flex items-center justify-center gap-1.5 text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:hover:bg-transparent cursor-default';

/** Zoom in / out and back to the whole timeline; Ctrl + scroll is told on hover only. */
export const TimelineZoomControls: React.FC<{ zoom: TimelineZoom }> = ({ zoom }) => (
  <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[11px] text-slate-500">
    <div className="flex items-center gap-0.5 rounded-lg border border-edge bg-slate-950/60 p-0.5" role="group" aria-label="Zoom">
      <button type="button" className={ZOOM_BUTTON} onClick={() => zoom.zoomBy(1 / ZOOM_STEP)} disabled={!zoom.canZoomIn} aria-label="Zoom in" title="Zoom in (Ctrl + scroll)">
        <ZoomIn className="w-4 h-4" />
      </button>
      <button type="button" className={ZOOM_BUTTON} onClick={() => zoom.zoomBy(ZOOM_STEP)} disabled={!zoom.zoomed} aria-label="Zoom out" title="Zoom out (Ctrl + scroll)">
        <ZoomOut className="w-4 h-4" />
      </button>
      <button type="button" className={ZOOM_BUTTON} onClick={zoom.fitAll} disabled={!zoom.zoomed} title="Show the whole track">
        <Maximize2 className="w-3.5 h-3.5" /> Whole track
      </button>
    </div>
  </div>
);

/**
 * Times across the window on screen. As in DaVinci Resolve, a click puts the
 * playhead there and a drag scrubs it along; the window holds still meanwhile
 * and follows playback again when the drag ends.
 */
/** The ruler's steps at this zoom: the main ticks' times, their step, and what a timecode second lasts. */
function mainTicks(zoom: TimelineZoom, rate: number, tc: boolean) {
  const { windowStart, windowSeconds, ahead, behind, lead } = zoom;
  // Timecode ticks fall on round timecodes, which at 29.97 sit a little after the round seconds (non-drop).
  const base = timecodeBase(rate);
  const scale = tc ? base / rate : 1;
  const tcSteps = timecodeSteps(base);
  const step = tc
    ? tcSteps.find((s) => windowSeconds / s <= TIMECODE_MAX_TICKS) ?? tcSteps[tcSteps.length - 1]
    : RULER_STEPS.find((s) => windowSeconds / s <= MAX_TICKS) ?? RULER_STEPS[RULER_STEPS.length - 1];
  const every = (s: number) => ticksBetween(Math.max(0, windowStart + lead - behind) / scale, (windowStart + lead + windowSeconds + ahead) / scale, s);
  return { base, scale, step, every, ticks: every(step).map((t) => t * scale - lead) };
}

/**
 * The ruler's main ticks carried down through the tracks, behind the clips, as
 * DaVinci Resolve's (measured from the user's screenshot, 2026-12-24). It covers its box.
 */
export const TimelineGrid: React.FC<{ zoom: TimelineZoom; className?: string }> = ({ zoom, className = 'inset-0' }) => {
  const rate = useTimecodeFps();
  return (
    <div aria-hidden="true" className={`absolute overflow-hidden pointer-events-none ${className}`}>
      <div ref={zoom.strip} className="absolute inset-0">
        {mainTicks(zoom, rate, true).ticks.map((t) => (
          <span key={t} data-grid-line className="absolute inset-y-0 w-px" style={{ left: `${((t - zoom.windowStart) / zoom.windowSeconds) * 100}%` }} />
        ))}
      </div>
    </div>
  );
};

export const TimelineRuler: React.FC<{
  zoom: TimelineZoom;
  onSeek: (time: number) => void;
  /** As in a DAW: taller, a tick under each time and smaller ticks between, times to the right of their tick. */
  marks?: boolean;
  /** With `marks`: labels in timecode (HH:MM:SS:FF), as Video edit's ruler, and frame ticks up close. */
  timecode?: boolean;
}> = ({ zoom, onSeek, marks = false, timecode = false }) => {
  const { windowStart, windowSeconds, rulerRef } = zoom;
  // With a lead-in the ruler counts from its start, so ticks fall on round times of the programme, not of the original.
  const lead = zoom.lead;
  const scrubbing = useRef(false);
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const timeAt = (clientX: number) => {
    const r = rulerRef.current!.getBoundingClientRect();
    return zoom.viewStart() + clamp((clientX - r.left) / r.width, 0, 1) * windowSeconds;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    scrubbing.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    zoom.setFollow(false);
    onSeek(timeAt(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbing.current) scrub(() => onSeek(timeAt(e.clientX)));
  };
  const endScrub = () => {
    if (!scrubbing.current) return;
    scrubbing.current = false;
    zoom.setFollow(true);
  };

  const tc = marks && timecode;
  const rate = useTimecodeFps();
  const { base, scale, step, every, ticks } = mainTicks(zoom, rate, tc);
  const decimals = tickDecimals(step);
  const label = (t: number) => (tc ? formatTimecode(t + lead) : decimals === 1 ? formatClock(t + lead).replace(/\.0$/, '') : formatClock(t + lead, decimals));
  // Smaller ticks between times: four of them, or (timecode) frames and round parts of a second.
  const minorStep = tc ? timecodeMinor(step, base) : step / 5;
  const minor = marks && minorStep > 0
    ? every(minorStep).filter((t) => Math.abs(t / step - Math.round(t / step)) > 1e-6).map((t) => t * scale - lead)
    : [];

  return (
    <div
      ref={rulerRef}
      className={`relative ${marks ? 'h-full' : 'h-4'} font-mono ${tc ? 'text-[11px]' : 'text-[10px]'} text-slate-500 tabular-nums cursor-default select-none touch-none`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endScrub}
      onPointerCancel={endScrub}
      title="Click to put the playhead here; drag to scrub"
    >
      <div ref={zoom.strip} className="absolute inset-0 pointer-events-none">
        {marks
          ? (
            <>
              {minor.map((t) => (
                <span key={`m${t}`} aria-hidden="true" className="absolute bottom-0 w-px h-1.5 bg-slate-700" style={{ left: `${pct(t)}%` }} />
              ))}
              {ticks.map((t) => (
                <React.Fragment key={t}>
                  <span aria-hidden="true" className="absolute bottom-0 w-px h-3 bg-slate-500" style={{ left: `${pct(t)}%` }} />
                  <span aria-hidden="true" className="absolute top-1 ml-1 whitespace-nowrap text-slate-400" style={{ left: `${pct(t)}%` }}>
                    {label(t)}
                  </span>
                </React.Fragment>
              ))}
            </>
          )
          : ticks.map((t) => (
              <span key={t} aria-hidden="true" className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: `${pct(t)}%` }}>
                {label(t)}
              </span>
            ))}
      </div>
    </div>
  );
};

/** The playhead's red, as in DaVinci Resolve. */
export const PLAYHEAD_RED = '#f0473c';

/**
 * The playhead as in DaVinci Resolve: one red line down the ruler and every
 * lane, and with `cap` a red head on the ruler at its top. Every timeline
 * uses this one, so they all look alike. It covers its box; place it with
 * placePlayheadAt (as useWindowPlayheads does). The line is exactly at the
 * time and the head's tip always sits on it, at the very start too: a head
 * pushed inward there leaves the line on its side, which reads wrong. It
 * never takes a click.
 */
export const Playhead = React.forwardRef<HTMLSpanElement, { cap?: boolean; className?: string }>(
  ({ cap = false, className = '' }, ref) => (
    <span ref={ref} aria-hidden="true" className={`absolute inset-0 pointer-events-none ${className}`} style={{ display: 'none' }}>
      <span className="absolute top-0 bottom-0 -ml-px w-0.5" style={{ left: 'calc(var(--playhead, 0) * 100%)', background: PLAYHEAD_RED }} />
      {cap && (
        <svg
          className="absolute top-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]"
          style={{ left: 'calc(var(--playhead, 0) * 100% - 6px)' }}
          width="12"
          height="15"
          viewBox="0 0 12 15"
        >
          <path d="M1.5 0h9A1.5 1.5 0 0 1 12 1.5V9l-6 6-6-6V1.5A1.5 1.5 0 0 1 1.5 0z" fill={PLAYHEAD_RED} />
        </svg>
      )}
    </span>
  )
);
Playhead.displayName = 'Playhead';

/** Puts a Playhead at fraction `f` across its box, hidden when off it. */
export const placePlayheadAt = (el: HTMLElement | null, f: number, hidden = false) => {
  if (!el) return;
  el.style.display = !hidden && f >= 0 && f <= 1 ? '' : 'none';
  el.style.setProperty('--playhead', String(f));
};

/**
 * Playheads for a timeline that shows `windowSeconds` from `windowStart`.
 * They move every frame through refs, so each is on the painted frame and
 * nothing re-renders to move it; following playback, the window pages
 * forward the frame the playhead leaves it, or with `glideTo` moves along
 * under it. Returns a ref for each playhead.
 */
export const useWindowPlayheads = ({
  reportedTime,
  isPlaying,
  getLiveTime,
  windowStart,
  windowSeconds,
  follow,
  onFollow,
  glideTo,
  view,
  hidden = false,
}: {
  reportedTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  windowStart: number;
  windowSeconds: number;
  follow: boolean;
  /** Called with the position when following playback and it has left the window. */
  onFollow: (time: number) => void;
  /** The zoom's `glideTo`: following playback, the timeline moves under the playhead instead of paging. */
  glideTo?: (time: number, on: boolean) => number;
  /**
   * The zoom, for a timeline that scrolls smoothly: the playheads are placed
   * against what is on screen (not what was last drawn) and move with each
   * wheel step, so they never lag the lanes and then jump.
   */
  view?: Pick<TimelineZoom, 'viewStart' | 'followNow' | 'watchView'>;
  /** Hides the playheads: the position being heard is not on this timeline's clock. */
  hidden?: boolean;
}) => {
  const heads = useRef<(HTMLElement | null)[]>([]);
  const live = useRef(reportedTime);
  const apply = (t: number) => {
    const before = live.current;
    live.current = t;
    const following = view ? view.followNow() : follow;
    const gliding = !hidden && following && isPlaying;
    const start = glideTo ? glideTo(t, gliding) : view ? view.viewStart() : windowStart;
    const f = (t - start) / windowSeconds;
    heads.current.forEach((el) => placePlayheadAt(el, f, hidden));
    const outside = t < start || t > start + windowSeconds;
    if (!hidden && following && !(glideTo && gliding) && outside) onFollow(t);
    // As in DaVinci Resolve: a playhead that runs off the right edge pages the timeline on, even after a scroll by hand.
    else if (!hidden && !following && ranOffRight(before, t, start, windowSeconds)) onFollow(t);
  };
  useLiveFrame(reportedTime, isPlaying, getLiveTime, apply);
  // A wheel scroll slides the lanes without a new render: the playheads go with them.
  const applyNow = useRef(apply);
  applyNow.current = apply;
  const watchView = view?.watchView;
  useEffect(() => watchView?.(() => applyNow.current(live.current)), [watchView]);
  // Scrolling the window moves where the position falls in it.
  useLayoutEffect(() => {
    apply(live.current);
  });
  return (index: number) => (el: HTMLElement | null) => {
    heads.current[index] = el;
  };
};

export interface TimelineMarker {
  time: number;
  /** 'warn' for a line to look at (amber), 'soft' for a tight one. */
  tone: 'warn' | 'soft';
}

/**
 * A horizontal scroll bar for a timeline that shows `windowSeconds` of
 * `total` at once. The thumb is the window on screen: drag it, click the
 * track to jump there, or use the arrow, Page and Home / End keys. The track
 * doubles as an overview, with a tick for every flagged line and the
 * playhead, so the lines to look at can be found without paging; with
 * `lines`, each line's stretch shows faintly in its colour under the ticks.
 */
export const TimelineScrollbar: React.FC<{
  total: number;
  windowStart: number;
  windowSeconds: number;
  currentTime: number;
  markers?: TimelineMarker[];
  lines?: { from: number; to: number; color: string }[];
  onScroll: (start: number) => void;
  /** Flat and thin, along the foot of a DAW's lanes; kept on screen with the whole track showing, as an overview. */
  inset?: boolean;
}> = ({ total, windowStart, windowSeconds, currentTime, markers = [], lines = [], onScroll, inset = false }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const maxStart = Math.max(0, total - windowSeconds);
  if (total <= 0 || (total <= windowSeconds && !inset)) return null;

  const pct = (t: number) => (t / total) * 100;
  const timeAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return clamp((clientX - r.left) / r.width, 0, 1) * total;
  };
  const scrollTo = (start: number) => onScroll(clamp(start, 0, maxStart));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const t = timeAt(e.clientX);
    const onThumb = t >= windowStart && t <= windowStart + windowSeconds;
    // On the thumb it moves with the pointer; elsewhere the window centres on the click first.
    drag.current = onThumb ? t - windowStart : windowSeconds / 2;
    if (!onThumb) scrollTo(t - windowSeconds / 2);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current === null) return;
    scrollTo(timeAt(e.clientX) - drag.current);
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step =
      e.key === 'ArrowLeft' ? -windowSeconds * 0.25
      : e.key === 'ArrowRight' ? windowSeconds * 0.25
      : e.key === 'PageUp' ? -windowSeconds * 0.8
      : e.key === 'PageDown' ? windowSeconds * 0.8
      : null;
    if (step !== null) scrollTo(windowStart + step);
    else if (e.key === 'Home') scrollTo(0);
    else if (e.key === 'End') scrollTo(maxStart);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={trackRef}
      role="scrollbar"
      aria-label="Timeline position"
      aria-orientation="horizontal"
      aria-controls={undefined}
      aria-valuemin={0}
      aria-valuemax={Math.round(maxStart)}
      aria-valuenow={Math.round(windowStart)}
      aria-valuetext={`${formatClock(windowStart)} to ${formatClock(windowStart + windowSeconds)} of ${formatClock(total)}`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      className={`group relative cursor-default touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
        inset ? 'h-2.5 rounded-sm bg-slate-900' : 'h-3.5 rounded-full bg-slate-950/80 border border-edge'
      }`}
    >
      {lines.map((line, i) => (
        <span
          key={`l${i}`}
          aria-hidden="true"
          className="absolute top-[2px] bottom-[2px] rounded-[1px] pointer-events-none"
          style={{ left: `${pct(line.from)}%`, width: `${Math.max(0.1, pct(line.to - line.from))}%`, background: withAlpha(line.color, 0.5) }}
        />
      ))}
      {markers.map((m, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`absolute top-0.5 bottom-0.5 w-0.5 rounded-full pointer-events-none ${m.tone === 'warn' ? 'bg-amber-400' : 'bg-amber-200/40'}`}
          style={{ left: `${pct(m.time)}%` }}
        />
      ))}
      <span
        aria-hidden="true"
        className={`absolute -top-px -bottom-px border border-slate-400/70 bg-slate-400/25 group-hover:bg-slate-400/35 ${inset ? 'rounded-sm' : 'rounded-full'}`}
        style={{ left: `${pct(windowStart)}%`, width: `${Math.max(2, Math.min(100, pct(windowSeconds)))}%` }}
      />
      <span
        aria-hidden="true"
        className="absolute -top-1 -bottom-1 w-0.5 rounded-full pointer-events-none"
        style={{ left: `${pct(clamp(currentTime, 0, total))}%`, background: PLAYHEAD_RED }}
      />
    </div>
  );
};

/** Play / pause for the timeline, with where playback is. */
export const TimelineTransport: React.FC<{
  isPlaying: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  total: number;
  /** The legend, shown at the right. */
  children?: React.ReactNode;
  /** With these, previous and next line buttons sit either side of play, and play is the big one of a page's main player. */
  onPrev?: () => void;
  onNext?: () => void;
  /** What is under the playhead or the pointer, between the clock and the legend. */
  status?: React.ReactNode;
}> = ({ isPlaying, onTogglePlay, currentTime, total, children, onPrev, onNext, status }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-slate-500">
    {onPrev && (
      <button
        type="button"
        onClick={onPrev}
        aria-label="Previous line"
        className="w-8 h-8 shrink-0 rounded-full border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
      >
        <ChevronsLeft className="w-4 h-4" />
      </button>
    )}
    <button
      type="button"
      onClick={onTogglePlay}
      aria-label={isPlaying ? 'Pause' : 'Play'}
      className={`${onPrev || onNext ? 'w-10 h-10' : 'w-8 h-8'} shrink-0 rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center cursor-default active:translate-y-px`}
    >
      {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
    </button>
    {onNext && (
      <button
        type="button"
        onClick={onNext}
        aria-label="Next line"
        className="w-8 h-8 shrink-0 rounded-full border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
      >
        <ChevronsRight className="w-4 h-4" />
      </button>
    )}
    <span
      className={`font-mono tabular-nums text-slate-200 ${
        onPrev || onNext ? 'text-[15px] px-2.5 py-1 rounded-md bg-slate-950 border border-edge' : 'text-[12px]'
      }`}
    >
      {formatClock(currentTime)} <span className="text-slate-500">/ {formatClock(total)}</span>
    </span>
    {status && <span className="flex-1 min-w-[16rem] flex items-center gap-2 pl-3 border-l border-edge">{status}</span>}
    {children && <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">{children}</span>}
  </div>
);

/**
 * Horizontal wheel or trackpad swipe over a lane scrolls the timeline.
 * Vertical wheel is left to the page.
 */
export const wheelScroll = (windowSeconds: number, scrollBy: (seconds: number) => void) => (e: React.WheelEvent<HTMLDivElement>) => {
  const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
  if (Math.abs(dx) < 1 || (!e.shiftKey && Math.abs(e.deltaX) < Math.abs(e.deltaY))) return;
  const width = e.currentTarget.getBoundingClientRect().width || 1;
  scrollBy((dx / width) * windowSeconds);
};

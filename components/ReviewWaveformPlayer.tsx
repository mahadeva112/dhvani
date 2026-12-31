import React, { useRef, useEffect, useLayoutEffect, useState, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Repeat,
  ZoomIn,
  ZoomOut,
  Crosshair,
  ChevronUp,
  LocateFixed,
  CircleHelp,
  Hash,
  Minus,
  Plus,
  Timer,
} from 'lucide-react';
import { createPortal, flushSync } from 'react-dom';
import { useMenuMotion } from './useMenuMotion';
import { AudioSegment } from '../types';
import { useLiveFrame, useLiveTime } from './useLiveTime';
import { computePeaks, drawCentreLine, drawPeaks, WaveStyle, type WaveAudio } from '../services/waveform';
import { MIN_WINDOW_SECONDS, PLAYHEAD_RED, Playhead, RULER_STEPS, placePlayheadAt, tickDecimals, ticksBetween } from './TimelineControls';
import { LINE_HUES, tintOf } from './lineColors';
import { LANE_ROWS } from './review/LineColumns';
import { Select } from './Select';

export interface ReviewWaveformPlayerProps {
  /** The audio the wave is drawn from: decoded, or its peaks only (a synced dub). */
  audioBuffer: WaveAudio | null;
  segments: AudioSegment[];
  currentTime: number;
  /**
   * The playing track's exact position. While playing, the player reads it
   * every frame instead of waiting for `currentTime`, which the audio element
   * only reports about four times a second.
   */
  getLiveTime?: () => number | null;
  duration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSelectSegment?: (segment: AudioSegment) => void;
  targetLanguage?: string;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  /** Pause detection now lives in the review panel; kept so callers need not change. */
  sensitivity?: number;
  onSensitivityChange?: (sensitivity: number) => void;
  /**
   * Lets the cut between two touching cues be dragged, called with the left
   * cue's id and the time under the pointer. Omitted, cuts can't be dragged.
   */
  onDragCut?: (leftId: string | number, time: number, phase: 'start' | 'move' | 'end') => void;
  /** The cue left of the cut being edited, whose cut is drawn as a handle. */
  selectedCutId?: string | number | null;
  /**
   * A lane drawn under the waveform on the same clock (the Sync fit's dub
   * lane): given the window on screen and the time, in seconds.
   */
  belowWave?: (view: { start: number; span: number; time: number; layers: LaneLayers }) => React.ReactNode;
  /** belowWave and sourceRow are on their way: their rows' room is kept until they come. */
  lanesComing?: boolean;
  /** Under the transport, inside the player: the picked line's wordings, once asked for. */
  footer?: React.ReactNode;
  /**
   * In the play row where the live caption goes: the picked line with its fit
   * and fixes. Given, it replaces the caption; on a narrow player it takes a
   * row of its own under the buttons.
   */
  caption?: React.ReactNode;
  /** First in the top bar, before the cue: the edit buttons (Split, Undo, History). */
  headerStart?: React.ReactNode;
  /** A thin row right under the waveform on the same clock: who speaks when. */
  speakerRow?: (view: { start: number; span: number }) => React.ReactNode;
  /** More lines for the ? hints: keys this screen adds. */
  extraHints?: [string[], string][];
  /** The lane's name in the legend. */
  belowWaveLabel?: string;
  /**
   * How a cue sits, for its mark on the waveform and its chip under the
   * player: the Sync fit of its line, when the caller has one. Without it a
   * cue is judged on its own, by characters a second.
   */
  cuePace?: (segment: AudioSegment) => { level: 'natural' | 'tight' | 'fast'; label: string };
  /** The marked cues' name in the legend: "Too fast" by characters, "Too long" by the Sync fit. */
  fastLabel?: string;
  /**
   * The original's stretch for each sync line, in that line's colour: the
   * waveform is drawn in it there, so a line's speech above and its dub chunk
   * below share one colour. Keep the array stable; a new one redraws.
   */
  lineSpans?: { from: number; to: number; color: string }[];
  /** With lineSpans and belowWave: behind every row of the lanes, on the same clock, a column per line (LineColumns). */
  columns?: (view: { start: number; span: number; time: number; layers: LaneLayers }) => React.ReactNode;
  /** A row right under the waveform on the same clock (the original's words). */
  sourceRow?: (view: { start: number; span: number; time: number; layers: LaneLayers }) => React.ReactNode;
  /**
   * The lanes can be put away with a Timeline switch (kept per computer): off,
   * the player is only its play row, with the edit buttons, speed and hints in it.
   */
  timelineOptional?: boolean;
  /** At the bottom of the page: its menus open upward. */
  docked?: boolean;
  /** At the end of the bar, before the Timeline switch (Review's Show video). */
  barEnd?: React.ReactNode;
  /** Loop the current cue, when another control (Review's video) shares it; else the player keeps its own. */
  loop?: boolean;
  onLoopChange?: (on: boolean) => void;
  /** Play, loop, the clock and the playing line are on Review's video instead: the play row keeps only its edit buttons and switches. */
  transportElsewhere?: boolean;
  /**
   * Where the edit buttons and the Timeline switch go instead of the player's
   * bars (Review's list toolbar, Mock A 2026-12-02). With the Timeline off the
   * player then shows nothing at all; on, it is the lanes and their zoom.
   */
  toolsSlot?: HTMLElement | null;
  /** With toolsSlot: where the edit buttons go instead (Review's ⋯ menu, 2026-12-07); the Timeline switch stays in toolsSlot. */
  editSlot?: HTMLElement | null;
}

/** What the timeline shows besides the lines, toggled beside its scroll bar: the original's pauses, what runs past its room, numbers. */
export interface LaneLayers {
  pauses: boolean;
  fit: boolean;
  numbers: boolean;
}
/** v3 since 2026-11-26: everyone starts once on these layers (Fit and Line numbers on); what was picked before is not carried over. */
const LAYERS_KEY = 'dhvani.reviewLayers.v3';
/** At first: the lines' colours, what runs past its room (Fit) and line numbers; pauses off until turned on. */
const NO_LAYERS: LaneLayers = { pauses: false, fit: true, numbers: true };
/** Two bars, as the ‖ marks in a script: not lucide's Pause, which here means stop playing. */
const PauseMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M8.5 5v14M15.5 5v14" />
  </svg>
);
/** The playhead, and the timeline sliding under it. */
const FollowIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v18M8.5 3h7M7 9l-3.5 3L7 15M17 9l3.5 3-3.5 3" />
  </svg>
);
const LAYER_TOOLS: { id: keyof LaneLayers; label: string; hint: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'pauses', label: 'Pauses', hint: 'How long the speaker stops, and what the dub does there', Icon: PauseMark },
  { id: 'fit', label: 'Fit', hint: 'What runs past its room, in red', Icon: Timer },
  { id: 'numbers', label: 'Line numbers', hint: "Each line's cue number, as in the list", Icon: Hash },
];
/** How much to have on view, picked from the list beside the zoom; whole tracks shorter than one leave it out. */
const VIEW_CHOICES = [
  { seconds: 10, label: '10 seconds' },
  { seconds: 30, label: '30 seconds' },
  { seconds: 60, label: '1 minute' },
];

/** Whether Review's timeline lanes show; off until turned on. */
const TIMELINE_KEY = 'dhvani.reviewTimeline.v1';
const readTimelineOn = () => {
  try {
    return localStorage.getItem(TIMELINE_KEY) === '1';
  } catch {
    return false;
  }
};

/** Cues closer than this share a cut that can be dragged. */
const CUT_GAP_SECONDS = 0.8;
/** How near the pointer must be to a cut to grab it, in pixels. */
const CUT_GRAB_PX = 6;

const RATES = [0.75, 1, 1.25, 1.5];
/** The deepest zoom shows about this many seconds, however long the track: a few hundred samples, each one drawn. */
const MIN_VIEW_SECONDS = MIN_WINDOW_SECONDS;
/**
 * The zoom steps for a track this long: half a power of two apart, from the
 * whole track down to MIN_VIEW_SECONDS on view. A fixed list ran out at a
 * minute or more on view for a long video.
 */
const zoomLevels = (total: number) => {
  const levels = [1];
  for (let k = 1; k < 60 && total / 2 ** (k / 2) >= MIN_VIEW_SECONDS; k++) levels.push(2 ** (k / 2));
  return levels;
};
/** Each frame (at 60 a second) a glide covers this share of the way left, so a wheel or a page turn eases in, not jumps. */
const GLIDE = 0.22;
/** A trackpad's sideways swipe follows the fingers more closely. */
const GLIDE_TRACKPAD = 0.5;
/**
 * The timeline is drawn this many views wider on each side than what shows,
 * so a scroll or a glide only slides what is drawn (a transform, as REAPER
 * scrolls) and redraws once it has slid most of that far.
 */
const BUFFER_PAD = 0.75;
/** Slid this share of a view from where it was drawn, the timeline is drawn again around where it is now. */
const REDRAW_AT = 0.6;
/** The timeline opens showing about this much, so the wheel and its scroll bar move it from the start. */
const OPEN_SECONDS = 30;
/** Where the waveform's bars start below the top of its strip, under the cue numbers. */
const WAVE_TOP = 15;
/** Height of the mini player bar along the bottom of the window. */
const MINI_BAR_PX = 40;

/** Canvas colours, in Graphite's neutral greys. */
const PALETTE = {
  wave: '#666972',
  /** The faint centre line, all a silent stretch shows. */
  guide: 'rgba(171,173,181,0.2)',
  played: '#22d3ee',
  cue: 'rgba(34,211,238,0.10)',
  cueEdge: 'rgba(34,211,238,0.45)',
  fast: 'rgba(251,113,133,0.16)',
  fastEdge: 'rgba(251,113,133,0.7)',
  current: 'rgba(129,140,248,0.18)',
  currentEdge: '#818cf8',
  hatch: '#232529',
  label: '#abadb5',
  playhead: PLAYHEAD_RED,
  view: '#818cf8',
};

const targetOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
const sourceOf = (seg: AudioSegment) => seg.textSource || seg.originalText || '';
const cpsOf = (seg: AudioSegment) => {
  const d = seg.endTime - seg.startTime;
  return d > 0 ? targetOf(seg).length / d : 0;
};

/** 57.1 -> "00:57.1", 3725 -> "1:02:05.0" */
const formatTime = (seconds: number, tenths: boolean | number = true): string => {
  const t = Math.max(0, seconds || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  // A number is how many decimals: the ruler's labels zoomed in past a second.
  const places = tenths === true ? 1 : tenths === false ? 0 : tenths;
  const sec = places > 0 ? s.toFixed(places).padStart(3 + places, '0') : String(Math.floor(s)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
};

type LiveClockProps = { reportedTime: number; isPlaying: boolean; getLiveTime?: () => number | null };

/** The playhead's time as text, re-rendering only itself, ten times a second while playing. */
const LiveTimeText: React.FC<LiveClockProps & { tenths?: boolean }> = ({ reportedTime, isPlaying, getLiveTime, tenths = true }) => (
  <>{formatTime(useLiveTime(reportedTime, isPlaying, getLiveTime, 0.1), tenths)}</>
);

/** What is drawn under the waveform, given the time in tenths without re-rendering the whole player. */
const LiveBelowWave: React.FC<
  LiveClockProps & { render: (time: number) => React.ReactNode }
> = ({ reportedTime, isPlaying, getLiveTime, render }) => <>{render(useLiveTime(reportedTime, isPlaying, getLiveTime, 0.1))}</>;

/** Sizes a canvas to its box at device resolution and hands back a drawing context. */
const prepareCanvas = (canvas: HTMLCanvasElement | null) => {
  if (!canvas) return null;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return null;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
};

/** The cue being heard at `t`, or between cues the one about to be heard. */
const cueIndexAt = (segments: AudioSegment[], t: number) => {
  const inside = segments.findIndex((s) => t >= s.startTime && t <= s.endTime);
  if (inside >= 0) return inside;
  const next = segments.findIndex((s) => s.endTime >= t);
  return next >= 0 ? next : segments.length - 1;
};

/** Puts a playhead at fraction `f` of its box, and shows the played layer up to it. */
const placePlayhead = (head: HTMLElement | null, played: HTMLElement | null, f: number) => {
  placePlayheadAt(head, f);
  if (played) played.style.clipPath = `inset(0 ${(1 - Math.max(0, Math.min(1, f))) * 100}% 0 0)`;
};

export const ReviewWaveformPlayer: React.FC<ReviewWaveformPlayerProps> = ({
  audioBuffer,
  segments,
  currentTime: reportedTime,
  getLiveTime,
  duration,
  isPlaying,
  onTogglePlay,
  onSeek,
  onSelectSegment,
  targetLanguage = 'Hindi',
  playbackRate = 1,
  onPlaybackRateChange,
  onDragCut,
  selectedCutId = null,
  belowWave,
  lanesComing = false,
  belowWaveLabel,
  footer,
  caption,
  headerStart,
  speakerRow,
  extraHints,
  cuePace,
  fastLabel = 'Too fast',
  lineSpans,
  columns,
  sourceRow,
  timelineOptional = false,
  docked = false,
  barEnd,
  loop: loopProp,
  onLoopChange,
  transportElsewhere = false,
  toolsSlot = null,
  editSlot = null,
}) => {
  const [timelineOn, setTimelineOn] = useState(readTimelineOn);
  const toolsAway = Boolean(toolsSlot);
  /** The lanes and their bar show; hidden, not unmounted, so their canvases keep drawing when they come back. */
  const lanesShown = !timelineOptional || timelineOn;
  const toggleTimeline = () =>
    setTimelineOn((on) => {
      try {
        localStorage.setItem(TIMELINE_KEY, on ? '0' : '1');
      } catch {
        /* the choice lasts this session only */
      }
      return !on;
    });
  /** Where the bar's menus open: under it, or over it once the player sits at the page's bottom. */
  const menuPlace = docked ? 'bottom-full mb-1.5 origin-bottom-right' : 'top-full mt-1.5 origin-top-right';
  /*
   * Two clocks for two jobs. Playheads and the played colour move every frame
   * through refs (applyFrame below), so they sit on the frame being painted
   * and the waveform is never redrawn to move them. The clock text and the
   * logic use the position in half seconds; the clock text and the lane
   * under the wave re-render on their own in tenths (LiveTimeText,
   * LiveBelowWave), so the whole player is not redrawn ten times a second
   * while playing, which made the playheads and the picture stutter.
   */
  const currentTime = useLiveTime(reportedTime, isPlaying, getLiveTime, 0.5);
  const liveClock = { reportedTime, isPlaying, getLiveTime };
  const liveRef = useRef(reportedTime);

  const total = duration || audioBuffer?.duration || segments[segments.length - 1]?.endTime || 0;
  const paceOf = (seg: AudioSegment) => {
    if (cuePace) return cuePace(seg);
    const cps = cpsOf(seg);
    return cps > 18 ? { level: 'fast' as const, label: 'Too fast' } : cps > 14 ? { level: 'tight' as const, label: 'Tight' } : { level: 'natural' as const, label: 'Natural' };
  };
  // The marked cues by id, so the waveforms redraw when a mark changes and not on every render.
  const fastIds = segments.filter((seg) => paceOf(seg).level === 'fast').map((seg) => String(seg.id)).join('|');
  const fastSet = useMemo(() => new Set(fastIds.split('|')), [fastIds]);
  const palette = PALETTE;
  /** The timeline's layers, remembered across sessions. */
  const [layers, setLayers] = useState<LaneLayers>(() => {
    try {
      const saved = localStorage.getItem(LAYERS_KEY);
      return saved ? { ...NO_LAYERS, ...JSON.parse(saved) } : NO_LAYERS;
    } catch {
      return NO_LAYERS;
    }
  });
  const toggleLayer = (id: keyof LaneLayers) =>
    setLayers((was) => {
      const next = { ...was, [id]: !was[id] };
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(next));
      } catch {
        /* Storage off: the layers last until the app closes. */
      }
      return next;
    });
  // Layers belong to the coloured lines; without them the timeline shows everything, as before.
  const layered = Boolean(lineSpans?.length && belowWave);
  /** The lanes as columns, a line each: their rows' heights. Null without the lines, when the wave is all there is. */
  const rows = layered ? LANE_ROWS : null;
  /** The lines are still being worked out: their rows' room is kept, so the list over the player does not shrink when they come. */
  const waiting = lanesComing && !layered && !belowWave;

  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStartState] = useState(0);
  /*
   * A glide toward a new view start: the wheel and following playback ease
   * the view there over a few frames. Anything that sets the view outright
   * (zoom, the scroll bar, a cue jump) stops a glide first.
   */
  const glideRef = useRef<{ at: number; target: number; raf: number; ease: number; last: number } | null>(null);
  const viewStartRef = useRef(0);
  viewStartRef.current = viewStart;
  /*
   * How far the view has slid past `viewStart` without a re-render: the
   * timeline's tracks (drawn BUFFER_PAD views wider each side) are moved by
   * it with a transform, the playhead and scroll bar with it. viewStart is
   * set, and the tracks drawn again around it, only when a glide ends or has
   * slid REDRAW_AT of a view.
   */
  const shiftRef = useRef(0);
  const timelineRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const slideRef = useRef<() => void>(() => {});
  const stopGlide = () => {
    const g = glideRef.current;
    if (!g) return;
    cancelAnimationFrame(g.raf);
    glideRef.current = null;
    // Stopped where it is: that is the view now.
    setViewStartState(g.at);
  };
  const setViewStart: typeof setViewStartState = (value) => {
    stopGlide();
    setViewStartState(value);
  };
  const glideTo = (target: number, close: number, ease = GLIDE) => {
    const g = glideRef.current;
    if (g) {
      g.target = target;
      g.ease = ease;
      return;
    }
    const glide = { at: viewStartRef.current + shiftRef.current, target, raf: 0, ease, last: performance.now() };
    glideRef.current = glide;
    const step = (now: number) => {
      // The same speed whatever the screen's frame rate.
      const k = 1 - Math.pow(1 - glide.ease, Math.min(4, Math.max(0.25, (now - glide.last) / (1000 / 60))));
      glide.last = now;
      const left = glide.target - glide.at;
      const done = Math.abs(left) <= close;
      glide.at = done ? glide.target : glide.at + left * k;
      if (done) glideRef.current = null;
      else glide.raf = requestAnimationFrame(step);
      shiftRef.current = glide.at - viewStartRef.current;
      slideRef.current();
      // Slid that far, it is drawn again within this frame: a frame later, a quick scroll is past what is drawn and shows bare lanes.
      if (Math.abs(shiftRef.current) > spanRef.current * REDRAW_AT) flushSync(() => setViewStartState(glide.at));
      else if (done) setViewStartState(glide.at);
    };
    glide.raf = requestAnimationFrame(step);
  };
  useEffect(() => stopGlide, []);
  const [follow, setFollow] = useState(true);
  const [ownLoop, setOwnLoop] = useState(false);
  const loop = loopProp ?? ownLoop;
  const setLoop = (next: boolean | ((on: boolean) => boolean)) => {
    const on = typeof next === 'function' ? next(loop) : next;
    if (onLoopChange) onLoopChange(on);
    else setOwnLoop(on);
  };
  const [showHelp, setShowHelp] = useState(false);
  const helpMotion = useMenuMotion(showHelp);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [showMini, setShowMini] = useState(false);
  // While the bar shows, the page ends that much further down, so the last cues can still be scrolled clear of it.
  useEffect(() => {
    if (!showMini) return;
    const body = document.body;
    const before = body.style.paddingBottom;
    body.style.paddingBottom = `${MINI_BAR_PX}px`;
    return () => {
      body.style.paddingBottom = before;
    };
  }, [showMini]);
  const [activeIndex, setActiveIndex] = useState(() => cueIndexAt(segments, reportedTime));
  const activeIndexRef = useRef(activeIndex);

  const sectionRef = useRef<HTMLElement>(null);
  /** The row with the play button: the mini player stands in for it once it is out of sight. */
  const [transportEl, transportRef] = useState<HTMLDivElement | null>(null);
  const waveRef = useRef<HTMLCanvasElement>(null);
  const wavePlayedRef = useRef<HTMLCanvasElement>(null);
  const waveHeadRef = useRef<HTMLSpanElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const miniPlayedRef = useRef<HTMLCanvasElement>(null);
  const miniHeadRef = useRef<HTMLSpanElement>(null);
  /** The playhead's mark on the scroll bar, moved every frame like the others. */
  const barHeadRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<'wave' | 'cut' | null>(null);
  /** The left cue of the cut being dragged. */
  const cutDragRef = useRef<string | number | null>(null);
  const [redrawTick, setRedrawTick] = useState(0);

  const span = total > 0 ? total / zoom : 1;
  const spanRef = useRef(span);
  spanRef.current = span;
  /** What the tracks are drawn over for a view from `start`: BUFFER_PAD views more each side, inside the track. */
  const bufferOf = (start: number) => {
    const from0 = zoom === 1 ? 0 : start;
    const pad = zoom === 1 ? 0 : span * BUFFER_PAD;
    const from = Math.max(0, from0 - pad);
    const to = Math.min(Math.max(total, from0 + span), from0 + span + pad);
    return { from, span: Math.max(span, to - from), view: from0 };
  };
  /** Where the view starts this instant, glide included. */
  const liveStart = () => (zoom === 1 ? 0 : viewStartRef.current + shiftRef.current);
  const ZOOMS = useMemo(() => zoomLevels(total), [total]);
  // A track longer than OPEN_SECONDS opens zoomed in on where playback is.
  const openedZoomRef = useRef(false);
  useEffect(() => {
    if (openedZoomRef.current || total <= 0) return;
    openedZoomRef.current = true;
    const z = ZOOMS.find((x) => total / x <= OPEN_SECONDS) ?? ZOOMS[ZOOMS.length - 1];
    if (z === 1) return;
    const ns = total / z;
    setZoom(z);
    setViewStart(Math.max(0, Math.min(total - ns, liveRef.current - ns * 0.25)));
  }, [total]);
  const clampStart = useCallback((start: number, s = span) => Math.max(0, Math.min(Math.max(0, total - s), start)), [total, span]);
  /** Where playback is this instant, not as of the last re-render. */
  const timeNow = () => liveRef.current;

  /*
   * Full-resolution peaks for the whole file, computed once per buffer, so
   * the deepest zoom still shows every transient, as DaVinci does. They are
   * placed by the buffer's own length, so they line up with the audio
   * whatever `duration` the caller passes.
   */
  const peaks = useMemo(() => {
    if (!audioBuffer || audioBuffer.length === 0) return null;
    try {
      return computePeaks(audioBuffer);
    } catch (e) {
      console.warn('Could not read the waveform:', e);
      return null;
    }
  }, [audioBuffer]);

  const activeCue = activeIndex >= 0 ? segments[activeIndex] ?? null : null;

  // ---------- navigation ----------
  const seekTo = useCallback(
    (time: number, select = true) => {
      const t = Math.max(0, Math.min(total, time));
      onSeek(t);
      if (select && onSelectSegment) {
        const seg = segments.find((s) => t >= s.startTime && t <= s.endTime);
        if (seg) onSelectSegment(seg);
      }
    },
    [total, onSeek, onSelectSegment, segments]
  );

  const goToCue = useCallback(
    (index: number) => {
      const seg = segments[Math.max(0, Math.min(segments.length - 1, index))];
      if (!seg) return;
      onSeek(seg.startTime);
      onSelectSegment?.(seg);
      // Bring the cue into the zoomed view.
      setViewStart((vs) => (seg.startTime < vs || seg.endTime > vs + span ? clampStart(seg.startTime - span * 0.25) : vs));
    },
    [segments, onSeek, onSelectSegment, span, clampStart]
  );

  const prevCue = () => {
    if (!segments.length) return;
    const t = timeNow();
    const index = cueIndexAt(segments, t);
    const cue = segments[index];
    const inside = Boolean(cue && t >= cue.startTime && t <= cue.endTime);
    // A second into a cue, "previous" restarts it, as a media player's back button does.
    if (cue && inside && t - cue.startTime > 1) return goToCue(index);
    let prev = -1;
    segments.forEach((s, i) => {
      if (s.startTime < t - 0.05) prev = i;
    });
    goToCue(Math.max(0, inside ? index - 1 : prev));
  };

  const nextCue = () => {
    const t = timeNow();
    const next = segments.findIndex((s) => s.startTime > t + 0.05);
    if (next >= 0) goToCue(next);
  };

  /** The zoom step nearest `z`: a span picked from the list falls between two. */
  const stepOf = (z: number) => {
    let best = 0;
    ZOOMS.forEach((step, i) => {
      if (Math.abs(Math.log(step / z)) < Math.abs(Math.log(ZOOMS[best] / z))) best = i;
    });
    return best;
  };
  /** Zooms to `z`, the playhead staying where it is on view, or, when it is off view, the middle. */
  const zoomTo = (z: number) => {
    const startNow = liveStart();
    const t = liveRef.current;
    const focus = t >= startNow && t <= startNow + span ? t : startNow + span / 2;
    const ns = total / z;
    stopGlide();
    setViewStartState(Math.max(0, Math.min(Math.max(0, total - ns), focus - ns * (zoom === 1 ? 0.35 : (focus - startNow) / span))));
    setZoom(z);
  };
  const changeZoom = useCallback(
    (dir: 1 | -1, anchor?: number) => {
      // The point zoomed at stays under the pointer, as in REAPER; zoomed by key, the playhead stays put.
      const startNow = liveStart();
      const focus = anchor ?? liveRef.current;
      const share = zoom === 1 && anchor === undefined ? 0.35 : Math.max(0, Math.min(1, (focus - startNow) / span));
      stopGlide();
      setZoom((z) => {
        const nz = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, stepOf(z) + dir))];
        const ns = total / nz;
        setViewStartState(Math.max(0, Math.min(Math.max(0, total - ns), focus - ns * share)));
        return nz;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [total, ZOOMS, zoom, span]
  );

  /*
   * Every frame while playing, and after every render: playheads, played
   * colour, the current cue, looping and following, all from the exact
   * position. Looping happens on the frame playback crosses the cue's end,
   * not up to a quarter-second later.
   */
  const applyFrame = (t: number) => {
    const prev = liveRef.current;
    liveRef.current = t;
    const vs = liveStart();
    const drawn = bufferOf(viewStartRef.current);
    placePlayhead(waveHeadRef.current, null, (t - vs) / span);
    placePlayhead(null, wavePlayedRef.current, (t - drawn.from) / drawn.span);
    placePlayhead(miniHeadRef.current, miniPlayedRef.current, total > 0 ? t / total : 0);
    if (barHeadRef.current && total > 0) barHeadRef.current.style.left = `${(Math.max(0, Math.min(total, t)) / total) * 100}%`;

    const looped = segments[activeIndexRef.current];
    if (loop && isPlaying && looped && prev < looped.endTime && t >= looped.endTime && t - prev < 0.5) {
      onSeek(looped.startTime);
      return;
    }
    const index = cueIndexAt(segments, t);
    if (index !== activeIndexRef.current) {
      activeIndexRef.current = index;
      setActiveIndex(index);
    }
    // Follow playback: keep the playhead in the view while zoomed in, gliding a page on rather than jumping.
    if (follow && zoom > 1 && !dragRef.current) {
      if (t < vs + span * 0.05 || t > vs + span * 0.85) glideTo(clampStart(t - span * 0.25), span * 0.001);
      // A seek far off view isn't glided to through everything between: it is shown at once.
      if (Math.abs(t - prev) > span && (t < vs || t > vs + span)) setViewStart(clampStart(t - span * 0.25));
    }
  };
  useLiveFrame(reportedTime, isPlaying, getLiveTime, applyFrame);
  /** Slides the tracks, the playhead and the scroll bar to where the view is this instant. */
  slideRef.current = () => {
    const w = waveBoxRef.current?.clientWidth || 0;
    timelineRef.current?.style.setProperty('--track-shift', `${(-shiftRef.current / span) * w}px`);
    if (thumbRef.current && total > 0) thumbRef.current.style.left = `${(liveStart() / total) * 100}%`;
    applyFrame(liveRef.current);
  };
  // Drawn again around a new view start: what is left of a glide is the slide now.
  useLayoutEffect(() => {
    shiftRef.current = glideRef.current && zoom > 1 ? glideRef.current.at - viewStart : 0;
    slideRef.current();
  }, [viewStart, zoom, span]);
  // Zoom, scroll, resizes and new cues move what the position maps to.
  useLayoutEffect(() => {
    applyFrame(liveRef.current);
  });

  // Keyboard: arrows move 5 s, comma and full stop step cues, L loops, + and − zoom, F shows the whole track. Space is the app's.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandler.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    if (e.key === 'ArrowLeft') seekTo(timeNow() - 5, false);
    else if (e.key === 'ArrowRight') seekTo(timeNow() + 5, false);
    else if (e.key === ',') prevCue();
    else if (e.key === '.') nextCue();
    else if (e.key === 'l' || e.key === 'L') setLoop((v) => !v);
    else if (e.key === '+' || e.key === '=') changeZoom(1);
    else if (e.key === '-') changeZoom(-1);
    else if (e.key === 'f' || e.key === 'F') setZoom(1);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /*
    Mini player: shown once the play button has scrolled up out of sight. Not
    the whole player: with one speaker the page can end before the player's
    last strip leaves the window, and then no play button was in reach. Nor
    the whole row: with one speaker the page can end with that row only
    partly clipped at the top, so the bar shows as soon as any of it is cut
    off above.
  */
  useEffect(() => {
    const el = transportEl;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const clippedAbove = entry.intersectionRatio < 1 && entry.boundingClientRect.top < 0;
        setShowMini(clippedAbove);
      },
      { threshold: [0, 1] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [transportEl]);

  // Redraw when any canvas changes size.
  useEffect(() => {
    const observer = new ResizeObserver(() => setRedrawTick((t) => t + 1));
    [waveRef, miniRef].forEach((r) => r.current && observer.observe(r.current));
    return () => observer.disconnect();
  }, [showMini]);

  // ---------- drawing ----------
  /*
   * The waveform is drawn twice per strip: once in the unplayed colour, and
   * once in the played colour on a layer above that applyFrame clips at the
   * playhead. Neither is redrawn as playback moves.
   */
  const drawBars = (
    ctx: CanvasRenderingContext2D,
    w: number,
    top: number,
    height: number,
    from: number,
    to: number,
    color: string | ((t: number) => WaveStyle)
  ) => drawPeaks(ctx, peaks, { x: 0, y: top, w, h: height, from, to, style: color });
  /** Inside a line, the wave in the line's own colour (dimmed until played); `base` between lines. */
  const lineBars = (base: string, played: boolean, from: number, to: number): string | ((t: number) => WaveStyle) => {
    if (!lineSpans?.length) return base;
    // Looked up for every bar, so only among the lines drawn: a long project has 1500.
    const near = lineSpans.filter((l) => l.to >= from && l.from <= to);
    // What no line holds stays grey, played or not.
    const fixed = { color: palette.wave, alpha: played ? 1 : 0.6 };
    return (t: number) => {
      const line = near.find((l) => t >= l.from && t <= l.to);
      return line ? { color: played ? tintOf(line.color, 0.25) : line.color, alpha: played ? 1 : 0.5 } : fixed;
    };
  };
  /** Where the wave is drawn in its row, `h` tall: under the cue numbers, or under the lines' numbers on their columns. */
  const waveBox = (h: number): { top: number; height: number } => rows?.waveBox ?? { top: WAVE_TOP, height: h - WAVE_TOP - 3 };

  // Both drawn before the frame is painted: the canvases move with `viewStart`, and drawn
  // after it they would show the stretch they held before, at the new place, for a frame.
  useLayoutEffect(() => {
    const c = prepareCanvas(waveRef.current);
    if (!c) return;
    const { ctx, w, h } = c;
    // The whole drawn stretch, wider than the view: a scroll slides it (see shiftRef).
    const { from: vs, span: drawnSpan } = bufferOf(viewStart);
    const ve = vs + drawnSpan;
    const x = (t: number) => ((t - vs) / drawnSpan) * w;

    // With the sync lines' colours, each line's speech is told apart by its colour alone, as its dub
    // below is: no cue boxes, no pause hatching and no mark over the cue being heard (its column is lit).
    // Without them, the cues are boxes on hatched pauses, as before.
    const coloured = Boolean(rows);
    if (!coloured) {
      ctx.strokeStyle = palette.hatch;
      ctx.lineWidth = 1;
      for (let p = -h; p < w; p += 6) {
        ctx.beginPath();
        ctx.moveTo(p, h);
        ctx.lineTo(p + h, 0);
        ctx.stroke();
      }
    }
    if (!coloured)
      segments.forEach((seg, i) => {
        if (seg.endTime < vs || seg.startTime > ve) return;
        const a = x(seg.startTime);
        const b = x(seg.endTime);
        const isCurrent = i === activeIndex;
        const fast = fastSet.has(String(seg.id));
        ctx.fillStyle = isCurrent ? palette.current : fast ? palette.fast : palette.cue;
        ctx.fillRect(a, 0, b - a, h);
        ctx.fillStyle = isCurrent ? palette.currentEdge : fast ? palette.fastEdge : palette.cueEdge;
        ctx.fillRect(a, 0, 1.5, h);
        if (b - a > 20) {
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.fillStyle = isCurrent ? palette.currentEdge : palette.label;
          ctx.fillText(String(i + 1).padStart(2, '0'), a + 5, 11);
        }
      });
    const box = waveBox(h);
    // Where nothing is said the wave leaves the lane blank, as DaVinci does, but for this faint centre guide (none on the columns).
    if (!coloured) drawCentreLine(ctx, { x: 0, y: box.top, w, h: box.height, color: palette.guide });
    drawBars(ctx, w, box.top, box.height, vs, ve, lineBars(palette.wave, false, vs, ve));
    const cue = segments[activeIndex];
    if (cue && !coloured) {
      ctx.strokeStyle = palette.currentEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x(cue.startTime), 0.75, x(cue.endTime) - x(cue.startTime), h - 1.5);
    }
    // The cut being edited: a bar with a grip, to show it can be dragged.
    const left = selectedCutId === null ? -1 : segments.findIndex((seg) => String(seg.id) === String(selectedCutId));
    if (left >= 0 && segments[left + 1]) {
      const cx = x((segments[left].endTime + segments[left + 1].startTime) / 2);
      ctx.fillStyle = palette.view;
      ctx.fillRect(cx - 1, 0, 2.5, h);
      ctx.fillRect(cx - 4, h / 2 - 10, 8.5, 20);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peaks, segments, activeIndex, zoom, viewStart, span, palette, redrawTick, selectedCutId, fastSet, lineSpans, layered]);

  useLayoutEffect(() => {
    const c = prepareCanvas(wavePlayedRef.current);
    if (!c) return;
    const { from: vs, span: drawnSpan } = bufferOf(viewStart);
    const box = waveBox(c.h);
    drawBars(c.ctx, c.w, box.top, box.height, vs, vs + drawnSpan, lineBars(palette.played, true, vs, vs + drawnSpan));
    applyFrame(liveRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peaks, zoom, viewStart, span, palette, redrawTick, lineSpans, layered]);

  // The mini player's strip: the whole file.
  useEffect(() => {
    if (!showMini || total <= 0) return;
    const c = prepareCanvas(miniRef.current);
    if (c) drawBars(c.ctx, c.w, 2, c.h - 4, 0, total, palette.wave);
    const p = prepareCanvas(miniPlayedRef.current);
    if (p) drawBars(p.ctx, p.w, 2, p.h - 4, 0, total, palette.played);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMini, peaks, total, palette, redrawTick]);

  // ---------- pointer ----------
  const timeAt = (e: React.PointerEvent | React.MouseEvent, el: HTMLElement, whole: boolean) => {
    const r = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    return whole ? f * total : liveStart() + f * span;
  };

  /** The left cue of the cut under the pointer, when cuts can be dragged. */
  const cutUnder = (e: React.PointerEvent, el: HTMLElement): string | number | null => {
    if (!onDragCut) return null;
    const r = el.getBoundingClientRect();
    const vs = liveStart();
    for (let i = 0; i < segments.length - 1; i++) {
      const a = segments[i];
      const b = segments[i + 1];
      if (b.startTime - a.endTime >= CUT_GAP_SECONDS) continue;
      const cx = r.left + (((a.endTime + b.startTime) / 2 - vs) / span) * r.width;
      if (Math.abs(e.clientX - cx) <= CUT_GRAB_PX) return a.id;
    }
    return null;
  };

  const onWavePointer = (e: React.PointerEvent<HTMLDivElement>, kind: 'down' | 'move' | 'up') => {
    const el = e.currentTarget;
    const t = timeAt(e, el, false);
    if (dragRef.current === 'cut' && cutDragRef.current !== null) {
      if (kind === 'up') {
        dragRef.current = null;
        onDragCut?.(cutDragRef.current, t, 'end');
        cutDragRef.current = null;
      } else if (kind === 'move') onDragCut?.(cutDragRef.current, t, 'move');
      return;
    }
    const cut = kind === 'up' ? null : cutUnder(e, el);
    el.style.cursor = cut !== null ? 'ew-resize' : '';
    if (kind === 'down' && cut !== null) {
      dragRef.current = 'cut';
      cutDragRef.current = cut;
      el.setPointerCapture(e.pointerId);
      onDragCut?.(cut, t, 'start');
      return;
    }
    if (kind === 'down') {
      dragRef.current = 'wave';
      el.setPointerCapture(e.pointerId);
      seekTo(t);
    } else if (kind === 'move') {
      setHoverTime(t);
      if (dragRef.current === 'wave') seekTo(t, false);
    } else {
      dragRef.current = null;
    }
  };

  /**
   * Pointed at: the line's column lights and says its seconds. Marked on the
   * elements themselves, so moving the pointer never draws the lanes again.
   */
  const pointedRef = useRef<string | null>(null);
  const pointAt = (line: string | null) => {
    if (pointedRef.current === line) return;
    pointedRef.current = line;
    lanesRef.current?.querySelectorAll<HTMLElement>('[data-line]').forEach((el) => el.toggleAttribute('data-hot', line !== null && el.dataset.line === line));
  };
  const onLanesPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rows) return;
    const t = timeAt(e, e.currentTarget, false);
    let line = (e.target as Element).closest<HTMLElement>('[data-dub-line]')?.dataset.dubLine ?? null;
    if (line === null)
      for (const el of lanesRef.current?.querySelectorAll<HTMLElement>('[data-line]') ?? [])
        if (t >= Number(el.dataset.from) && t <= Number(el.dataset.to)) {
          line = el.dataset.line ?? null;
          break;
        }
    pointAt(line);
  };

  /** Double-click a line on the dub lane: zoom until it fills most of the view. */
  const zoomToBox = (e: React.MouseEvent<HTMLDivElement>) => {
    const lane = e.currentTarget;
    let box = e.target as HTMLElement | null;
    // A line is a child of the lane's track (the drawn stretch that slides), not of the lane.
    while (box && box !== lane && !box.parentElement?.hasAttribute('data-track')) box = box.parentElement;
    if (!box || box === lane || total <= 0) return;
    const r = lane.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const vs = liveStart();
    const from = vs + ((b.left - r.left) / r.width) * span;
    const to = vs + ((b.right - r.left) / r.width) * span;
    const want = Math.max(0.5, (to - from) * 1.5);
    const nz = [...ZOOMS].reverse().find((z) => total / z >= want) ?? 1;
    const ns = total / nz;
    setFollow(false);
    setZoom(nz);
    setViewStart(Math.max(0, Math.min(Math.max(0, total - ns), (from + to) / 2 - ns / 2)));
  };

  /** The timeline's scroll bar: drag the thumb, or press the track to bring that part into view. */
  const thumbGrabRef = useRef<number | null>(null);
  const onScrollbarPointer = (e: React.PointerEvent<HTMLDivElement>, kind: 'down' | 'move' | 'up') => {
    if (total <= 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * total;
    if (kind === 'down') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const vs = liveStart();
      // Grabbed on the thumb, it keeps the point grabbed under the pointer; on the track, it centres there.
      thumbGrabRef.current = t >= vs && t <= vs + span ? t - vs : span / 2;
    }
    if (kind === 'up') {
      thumbGrabRef.current = null;
      return;
    }
    if (thumbGrabRef.current === null || zoom === 1) return;
    setFollow(false);
    setViewStart(clampStart(t - thumbGrabRef.current));
  };

  /*
   * The ruler over the timeline: a click moves the playhead there, and a drag
   * scrubs it along, as DaVinci Resolve's timecode ruler does. It only moves
   * the playhead: no cue is picked and the view stays where it is.
   */
  const rulerDragRef = useRef(false);
  const onRulerPointer = (e: React.PointerEvent<HTMLDivElement>, kind: 'down' | 'move' | 'up') => {
    if (kind === 'down') {
      if (e.button !== 0) return;
      rulerDragRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer that is already gone: the click still moves the playhead.
      }
    }
    if (!rulerDragRef.current) return;
    if (kind === 'up') {
      rulerDragRef.current = false;
      return;
    }
    // Scrubbing by hand: the view doesn't run after the playhead meanwhile.
    if (kind === 'down' && zoom > 1) setFollow(false);
    seekTo(timeAt(e, e.currentTarget, false), false);
  };

  // The page's own scroll is stopped by the native listeners below: React's wheel listener is passive and can't.
  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const el = e.currentTarget as HTMLElement;
      changeZoom(e.deltaY < 0 ? 1 : -1, timeAt(e, el, false));
    } else if (zoom > 1) {
      // Zoomed in, any wheel moves through time, as in a timeline editor: up/down, sideways or Shift + wheel.
      setFollow(false);
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const lines = e.deltaMode === 1 ? 16 : 1;
      const width = (e.currentTarget as HTMLElement).clientWidth || 600;
      // A sideways swipe moves the timeline as far as the fingers went; a wheel's turn a sixth of the view.
      const seconds = sideways ? ((e.deltaX * lines) / width) * span : ((e.deltaY * lines) / 600) * span;
      // Eased over a few frames from where the last turn of the wheel was headed, so quick turns add up smoothly.
      const from = glideRef.current?.target ?? liveStart();
      glideTo(clampStart(from + seconds), span * 0.0002, sideways && e.deltaMode === 0 ? GLIDE_TRACKPAD : GLIDE);
    }
  };

  // Ctrl+wheel and a zoomed-in wheel must be cancellable, so they are bound without React's passive listener.
  const waveBoxRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const laneRef = useRef<HTMLDivElement>(null);
  const sourceRowRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollbarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = waveBoxRef.current;
    if (!el) return;
    const stop = (e: WheelEvent) => {
      // Showing the whole track, a plain wheel is the page's.
      if (e.ctrlKey || e.metaKey || zoom > 1) e.preventDefault();
    };
    el.addEventListener('wheel', stop, { passive: false });
    const rowEls = [rulerRef.current, sourceRowRef.current, laneRef.current, scrollbarRef.current].filter((row): row is HTMLDivElement => Boolean(row));
    rowEls.forEach((row) => row.addEventListener('wheel', stop, { passive: false }));
    return () => {
      el.removeEventListener('wheel', stop);
      rowEls.forEach((row) => row.removeEventListener('wheel', stop));
    };
  }, [zoom, Boolean(sourceRow), Boolean(belowWave)]);

  // The hints close on a click outside them, or Esc.
  const helpRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showHelp) return;
    const onDown = (e: PointerEvent) => {
      if (!helpRef.current?.contains(e.target as Node)) setShowHelp(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setShowHelp(false);
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [showHelp]);

  // ---------- pieces ----------
  const vs = zoom === 1 ? 0 : viewStart;
  // The drawn stretch: the view and BUFFER_PAD views each side, slid by --track-shift while scrolling.
  const drawn = bufferOf(viewStart);
  const trackStyle: React.CSSProperties = {
    left: `${((drawn.from - vs) / span) * 100}%`,
    width: `${(drawn.span / span) * 100}%`,
    transform: 'translateX(var(--track-shift, 0px))',
  };
  const rulerStep = RULER_STEPS.find((s) => span / s <= 10) || 600;
  const ticks = ticksBetween(drawn.from, drawn.from + drawn.span, rulerStep);
  const tickPlaces = tickDecimals(rulerStep);

  const onView = zoom === 1 ? 'whole' : span < 1 ? `${Math.round(span * 1000)} ms` : `${span < 10 ? span.toFixed(1) : Math.round(span)} s`;
  const playheadOffView = zoom > 1 && (currentTime < vs || currentTime > vs + span);
  const activePace = activeCue ? paceOf(activeCue) : null;
  const paceClass =
    activePace?.level === 'fast' ? 'bg-rose-500/15 text-rose-300' : activePace?.level === 'tight' ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300';

  const iconBtn = (pressed = false) =>
    `w-[30px] h-[30px] flex items-center justify-center rounded-lg border transition-colors cursor-default ${
      pressed
        ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300'
        : 'border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800'
    }`;
  const segBtn = (on: boolean) =>
    `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
      on ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
    } disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-slate-400 cursor-default`;
  /** The timeline's own tools, beside its scroll bar: plain icons, lit when on. */
  const toolBtn = (on = false) =>
    `h-7 min-w-7 px-1.5 inline-flex items-center justify-center rounded-[7px] transition-colors disabled:opacity-40 cursor-default ${
      on ? 'bg-white/[0.08] text-slate-50' : 'text-slate-500 hover:bg-white/[0.06] hover:text-slate-100'
    }`;
  /**
   * The timeline has no bar over it: its tools stand at the end of its scroll
   * bar's row (Mock B, 2026-12-27). The line playing is lit in its column and
   * named under the video. The transcript, whose player has no lines, keeps its bar.
   */
  const toolsBelow = toolsAway || Boolean(rows);
  const smallRoundBtn = 'w-[30px] h-[30px] rounded-full border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-default';
  const stepBtn = 'w-7 h-7 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-default';

  const miniBtn =
    'w-7 h-7 shrink-0 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default';
  const playButton = (size: string) => (
    <button
      type="button"
      onClick={onTogglePlay}
      className={`${size} rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center shrink-0 cursor-default`}
      aria-label={isPlaying ? 'Pause' : 'Play'}
      title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
    >
      {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
    </button>
  );

  const loopButton = (
    <button
      type="button"
      onClick={() => setLoop((v) => !v)}
      aria-pressed={loop}
      title="Loop the current cue (L)"
      className={`h-7 px-2.5 flex items-center gap-1.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors cursor-default ${
        loop ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300' : 'border-edge text-slate-400 hover:text-slate-200'
      }`}
    >
      <Repeat className="w-3.5 h-3.5" /> Loop cue
    </button>
  );

  const legend = lineSpans?.length ? (
    <>
      <span className="flex items-center gap-1.5">
        <span className="flex gap-px">
          {LINE_HUES.map((c) => (
            <span key={c} className="w-1.5 h-2 rounded-[1px]" style={{ background: c }} />
          ))}
        </span>
        Each line in its own colour, its dub below in the same
      </span>
      {belowWave && (
        <>
          <span className="flex items-center gap-1.5">
            <span className="flex w-5 h-2.5 rounded-sm bg-white/10"><span className="w-3 rounded-sm bg-slate-400/60" /></span> Column: as long as the original speaks. Empty at its end, the dub ends early
          </span>
          <span className="flex items-center gap-1.5">
            <span className="flex w-5 h-2.5 rounded-sm overflow-hidden bg-slate-400/60"><span className="ml-auto w-1.5 bg-rose-400" /></span> {fastLabel}: past its room
          </span>
          <span className="flex items-center gap-1.5">
            <span className="flex w-5 h-2.5 rounded-sm overflow-hidden bg-slate-400/60"><span className="ml-auto w-1.5 bg-amber-400/50" /></span> Tight: a little past it
          </span>
          {/* At the original's pauses */}
          <span className="flex items-center gap-1.5">
            <span className="flex w-5 h-2.5 gap-0.5"><span className="flex-1 rounded-sm bg-slate-400/60" /><span className="flex-1 rounded-sm bg-slate-400/60" /></span> The original pauses: Sync cuts the dub
          </span>
          <span className="flex items-center gap-1.5">
            <svg viewBox="0 0 20 10" className="w-5 h-2.5 text-slate-400/60" aria-hidden="true"><path d="M2 0h6a2 2 0 0 0 4 0h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-6a2 2 0 0 0-4 0H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="currentColor" /></svg> Cut only if the voice pauses too
          </span>
          <span className="flex items-center gap-1.5">
            <span className="flex justify-center items-center w-5 h-2.5 rounded-sm bg-slate-400/60"><span className="w-px h-1.5 bg-white" /></span> Not cut: the dub reads on
          </span>
        </>
      )}
    </>
  ) : (
    <>
      <span className="flex items-center gap-1.5">
        <span className="w-3 h-2 rounded-sm bg-cyan-400/20 border border-cyan-400/50" /> Cue
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-3 h-2 rounded-sm bg-[repeating-linear-gradient(135deg,rgb(51_65_85)_0_2px,transparent_2px_5px)]" /> Pause
      </span>
      <span className="flex items-center gap-1.5">
        <span className="w-3 h-2 rounded-sm bg-rose-400/30" /> {fastLabel}
      </span>
      {belowWave && (
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-sm border border-dashed border-indigo-300 bg-indigo-300/15" /> {belowWaveLabel || 'Dub, est.'}
        </span>
      )}
    </>
  );
  const keyHints: [string[], string][] = [
    [['Space'], 'play / pause'],
    [['←', '→'], '5 s back / forward'],
    [[',', '.'], 'previous / next cue'],
    [['L'], 'loop cue'],
    [['+', '−'], 'zoom in / out'],
    [['F'], 'the whole track'],
    ...(extraHints || []),
  ];

  const rateButton = onPlaybackRateChange && (
            <button
              type="button"
              onClick={() => onPlaybackRateChange(RATES[(RATES.indexOf(playbackRate) + 1) % RATES.length] ?? 1)}
              className={`h-[30px] min-w-[42px] px-2 rounded-lg border font-mono text-xs tabular-nums transition-colors cursor-default ${
                playbackRate === 1 ? 'border-edge text-slate-300 hover:text-slate-100 hover:bg-slate-800' : 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
              }`}
              aria-label={`Playback speed ${playbackRate}×`}
              title={`Playback speed: ${RATES.map((r) => `${r}×`).join(', ')} (click to change)`}
            >
              {playbackRate}×
            </button>
          );
  /* The keys, the mouse and the colours, out of the way until asked for */
  const helpButton = (
            <div ref={helpRef} className="relative">
              <button
                type="button"
                onClick={() => setShowHelp((v) => !v)}
                aria-expanded={showHelp}
                aria-haspopup="dialog"
                className={toolsBelow && lanesShown ? toolBtn(showHelp) : iconBtn(showHelp)}
                aria-label="Keyboard and mouse hints"
                title="Hints"
              >
                <CircleHelp className="w-3.5 h-3.5" />
              </button>
              {helpMotion.shown && (
                <div
                  role="dialog"
                  onAnimationEnd={helpMotion.onAnimationEnd}
                  aria-label="Hints"
                  className={`absolute right-0 ${menuPlace} z-30 w-80 max-h-[min(600px,72vh)] overflow-y-auto custom-scrollbar p-3 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/60 text-[11.5px] text-slate-300 ${helpMotion.motion}`}
                >
                  <div className="grid gap-1.5">
                    {keyHints.map(([keys, label]) => (
                      <span key={label} className="flex items-center gap-1.5">
                        {keys.map((k) => (
                          <kbd key={k} className="font-mono text-[10px] px-1.5 rounded border border-slate-700 text-slate-400">
                            {k}
                          </kbd>
                        ))}
                        {label}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2.5 pt-2.5 border-t border-edge grid gap-1 text-slate-400">
                    <span>Click to jump · drag to scrub</span>
                    {onDragCut && <span>Drag a cut between cues to move it</span>}
                    <span>Ctrl + scroll to zoom · scroll to move once zoomed in</span>
                    {belowWave && <span>Double-click a dub line to type its words (Enter saves, Esc puts it back)</span>}
                    {belowWave && <span>Drag a dub line to where it should be heard · Backspace puts it back · drag its edge to stretch it</span>}
                    {belowWave && <span>Point between two words for the scissors, or press S, to cut there · point at the gap to join it again</span>}
                    <span>Drag the bar under the timeline to move along the track</span>
                  </div>
                  <div className="mt-2.5 pt-2.5 border-t border-edge flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {legend}
                  </div>
                </div>
              )}
            </div>
  );
  const toggleFollow = () => {
    setFollow((v) => !v);
    if (!follow) setViewStart(clampStart(timeNow() - span * 0.25));
  };
  /** What shows, how much of it, and whether it goes with the playhead: three groups. */
  const laneTools = (
    <div className="flex items-center gap-0.5 shrink-0">
      {rows && (
        <>
          {LAYER_TOOLS.map(({ id, label, hint, Icon }) => (
            <button key={id} type="button" aria-pressed={layers[id]} aria-label={label} title={`${label}: ${hint}`} onClick={() => toggleLayer(id)} className={toolBtn(layers[id])}>
              <Icon className="w-[15px] h-[15px]" />
            </button>
          ))}
          <span aria-hidden="true" className="w-px h-4 mx-1.5 bg-slate-700" />
        </>
      )}
      <button type="button" onClick={() => changeZoom(-1)} disabled={zoom === 1} className={toolBtn()} aria-label="Zoom out" title="Zoom out (−)">
        <Minus className="w-3.5 h-3.5" />
      </button>
      <input
        type="range"
        min={0}
        max={ZOOMS.length - 1}
        step={1}
        value={stepOf(zoom)}
        onChange={(e) => zoomTo(ZOOMS[Number(e.target.value)] ?? 1)}
        className="lane-zoom hidden @[620px]:block w-[92px] cursor-default"
        style={{ '--at': `${(stepOf(zoom) / Math.max(1, ZOOMS.length - 1)) * 100}%` } as React.CSSProperties}
        aria-label="Zoom"
        title="Zoom (Ctrl + scroll over the timeline)"
      />
      <button type="button" onClick={() => changeZoom(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} className={toolBtn()} aria-label="Zoom in" title="Zoom in (+)">
        <Plus className="w-3.5 h-3.5" />
      </button>
      <Select
        quiet
        says={zoom === 1 ? 'Whole' : onView}
        ariaLabel="On view"
        title="How much of the track is on view"
        menuWidth={176}
        className="min-w-[60px]"
        value={zoom === 1 ? 'whole' : String(VIEW_CHOICES.find((c) => Math.abs(span - c.seconds) < 0.05)?.seconds ?? '')}
        onChange={(v) => zoomTo(v === 'whole' ? 1 : total / Number(v))}
        options={[...VIEW_CHOICES.filter((c) => c.seconds < total * 0.95).map((c) => ({ value: String(c.seconds), label: c.label })), { value: 'whole', label: 'Whole track', hint: 'F' }]}
      />
      <span aria-hidden="true" className="w-px h-4 mx-1.5 bg-slate-700" />
      <button type="button" onClick={toggleFollow} aria-pressed={follow} className={toolBtn(follow)} aria-label="Follow playback" title="Keep the playhead in view while zoomed in">
        <FollowIcon className="w-[15px] h-[15px]" />
      </button>
      {helpButton}
    </div>
  );
  const timelineSwitch = timelineOptional && (
    <button
      type="button"
      role="switch"
      aria-checked={timelineOn}
      onClick={toggleTimeline}
      className="h-7 px-2 flex items-center gap-2 rounded-[9px] text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800 whitespace-nowrap cursor-default"
      title={timelineOn ? (toolsAway ? 'Hide the timeline: the lines and the video take the whole page' : 'Hide the timeline: only the play row stays') : "Show the timeline: the original's wave, the lines and how each dub line fits its room"}
    >
      <span className={`relative w-7 h-4 rounded-full transition-colors ${timelineOn ? 'bg-indigo-500' : 'bg-slate-700'}`}>
        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-slate-100 transition-[left] ${timelineOn ? 'left-3.5' : 'left-0.5'}`} />
      </span>
      Timeline
    </button>
  );

  return (
    <>
      {toolsSlot &&
        editSlot &&
        (headerStart || barEnd) &&
        createPortal(
          <>
            {headerStart}
            {barEnd}
          </>,
          editSlot
        )}
      {toolsSlot &&
        createPortal(
          <>
            {!editSlot && (headerStart || barEnd) && (
              <>
                <span className="w-px h-4 bg-edge mx-0.5" aria-hidden="true" />
                {headerStart}
                {barEnd}
              </>
            )}
            {timelineSwitch && (
              <>
                <span className="w-px h-4 bg-edge mx-0.5" aria-hidden="true" />
                {timelineSwitch}
              </>
            )}
          </>,
          toolsSlot
        )}
      <section
        ref={sectionRef}
        aria-label="Playback"
        className={`${toolsAway && transportElsewhere && !lanesShown ? 'hidden' : ''} bg-slate-900/90 border border-edge rounded-2xl`}
      >
        {/* Top bar, with the lanes only: the current cue, then how you listen and look. None when its buttons are elsewhere: the lanes have their tools below. */}
        <div className={`${lanesShown && !toolsAway ? 'flex' : 'hidden'} flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2 border-b border-edge`}>
          {lanesShown && !toolsAway && headerStart}
          <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
            <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 whitespace-nowrap">
              {activeCue ? `Cue ${String(activeIndex + 1).padStart(2, '0')} of ${segments.length}` : `${segments.length} cues`}
            </span>
            {activeCue && (
              <span className="hidden sm:inline font-mono text-xs text-slate-400 whitespace-nowrap tabular-nums">
                {formatTime(activeCue.startTime)} – {formatTime(activeCue.endTime)}
              </span>
            )}
            {activeCue?.speaker && (
              <span className="hidden sm:inline text-[11px] uppercase tracking-wide font-semibold text-slate-500 truncate">{activeCue.speaker}</span>
            )}
          </div>

          {lanesShown && !toolsAway && rateButton}

          <div className="flex items-center gap-1">
            {!toolsBelow && (
            <>
            <button type="button" onClick={() => changeZoom(-1)} disabled={zoom === 1} className={`${iconBtn()} disabled:opacity-40`} aria-label="Zoom out" title="Zoom out (−)">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={0}
              max={ZOOMS.length - 1}
              step={1}
              value={stepOf(zoom)}
              onChange={(e) => {
                const next = ZOOMS[Number(e.target.value)] ?? 1;
                const ns = total / next;
                setViewStart(Math.max(0, Math.min(Math.max(0, total - ns), liveRef.current - ns * 0.35)));
                setZoom(next);
              }}
              className="hidden md:block w-20 accent-indigo-500"
              aria-label="Zoom"
              title="Zoom (Ctrl + scroll over the timeline)"
            />
            <button type="button" onClick={() => changeZoom(1)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} className={`${iconBtn()} disabled:opacity-40`} aria-label="Zoom in" title="Zoom in (+)">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="w-14 text-center font-mono text-[11px] text-slate-400 tabular-nums" title="How much of the track is on view">
              {onView}
            </span>
            <button type="button" onClick={() => setZoom(1)} disabled={zoom === 1} className={`${segBtn(false)} disabled:opacity-40`} title="Show the whole track (F)">
              Fit
            </button>
            <button
              type="button"
              onClick={toggleFollow}
              aria-pressed={follow}
              className={iconBtn(follow)}
              aria-label="Follow playback"
              title="Keep the playhead in view while zoomed in"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
            </>
            )}
            {lanesShown && !toolsAway && barEnd}
            {lanesShown && !toolsAway && timelineSwitch}
            {lanesShown && !toolsBelow && helpButton}
          </div>
        </div>

        {/*
          The timeline: one lane on one clock. The original's waveform and cues
          on top, its pauses on the line between, the dub as Sync will place it
          below; then a plain scroll bar for the whole track.
        */}
        <div ref={timelineRef} className={`px-3.5 ${toolsAway ? 'pt-1.5' : ''} ${lanesShown ? '' : 'hidden'}`}>
          {/* The ruler and the lanes, with one playhead down both as in DaVinci Resolve */}
          <div className="relative">
          <div
            ref={rulerRef}
            className="relative h-5 overflow-hidden font-mono text-[10px] text-slate-500 cursor-pointer touch-none select-none hover:bg-slate-800/40 rounded-md"
            title="Click or drag to move the playhead"
            onPointerDown={(e) => onRulerPointer(e, 'down')}
            onPointerMove={(e) => onRulerPointer(e, 'move')}
            onPointerUp={(e) => onRulerPointer(e, 'up')}
            onPointerCancel={(e) => onRulerPointer(e, 'up')}
            onWheel={onWheel}
          >
            <div className="absolute inset-y-0 will-change-transform" style={trackStyle}>
              {ticks.map((t) => (
                <span key={t} className={`absolute top-1 -translate-x-1/2 tabular-nums pointer-events-none ${rows ? 'font-sans' : ''}`} style={{ left: `${((t - drawn.from) / drawn.span) * 100}%` }}>
                  {formatTime(t, rulerStep >= 1 ? false : tickPlaces)}
                </span>
              ))}
            </div>
          </div>
          <div
            ref={lanesRef}
            // Dragged over, the lines' words are never selected: a press here moves, stretches, cuts or seeks.
            className={`relative rounded-[10px] overflow-hidden select-none ${rows ? 'bg-[#0e0f11]' : 'bg-slate-950/60'}`}
            onPointerMove={rows ? onLanesPointer : undefined}
            onPointerLeave={rows ? () => pointAt(null) : undefined}
          >
            {rows && columns && (
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute inset-y-0 will-change-transform" style={trackStyle}>
                  <LiveBelowWave {...liveClock} render={(time) => columns({ start: drawn.from, span: drawn.span, time, layers })} />
                </div>
              </div>
            )}
            <div
              ref={waveBoxRef}
              id="review-timeline"
              role="slider"
              tabIndex={0}
              aria-label="Waveform with cues and pauses"
              aria-valuemin={0}
              aria-valuemax={Math.round(total)}
              aria-valuenow={Math.round(currentTime)}
              aria-valuetext={formatTime(currentTime)}
              className={`relative ${belowWave ? 'h-14' : 'h-[72px]'} cursor-default touch-none`}
              style={rows || waiting ? { height: LANE_ROWS.wave } : undefined}
              onPointerDown={(e) => onWavePointer(e, 'down')}
              onPointerMove={(e) => onWavePointer(e, 'move')}
              onPointerUp={(e) => onWavePointer(e, 'up')}
              onPointerLeave={() => setHoverTime(null)}
              onWheel={onWheel}
            >
              <div className="absolute inset-y-0 will-change-transform pointer-events-none" style={trackStyle}>
                <canvas ref={waveRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
                <canvas ref={wavePlayedRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
              </div>
              {!audioBuffer && (
                <span className="absolute inset-0 flex items-center justify-center text-xs text-slate-500">Reading the audio…</span>
              )}
              {hoverTime !== null && (
                <span
                  className="absolute z-30 top-1 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-950 font-mono text-[10.5px] pointer-events-none whitespace-nowrap"
                  style={{ left: `${((hoverTime - liveStart()) / span) * 100}%` }}
                >
                  {formatTime(hoverTime)}
                </span>
              )}
            </div>
            {speakerRow && (
              <div className="relative h-1 overflow-hidden pointer-events-none" aria-hidden="true">
                <div data-track="" className="absolute inset-y-0 will-change-transform" style={trackStyle}>
                  {speakerRow({ start: drawn.from, span: drawn.span })}
                </div>
              </div>
            )}
            {sourceRow && (
              <div ref={sourceRowRef} className="relative overflow-hidden cursor-default" style={{ height: LANE_ROWS.words }} onWheel={onWheel}>
                <div data-track="" className="absolute inset-y-0 will-change-transform pointer-events-none" style={trackStyle}>
                  <LiveBelowWave {...liveClock} render={(time) => sourceRow({ start: drawn.from, span: drawn.span, time, layers })} />
                </div>
              </div>
            )}
            {belowWave && (
              <div
                ref={laneRef}
                // Not clipped with columns (the lanes around it are): the scissors stand on a clip's edge, partly over the row above.
                className={`relative h-14 cursor-default ${rows ? '' : 'overflow-hidden border-t border-edge'}`}
                style={rows ? { height: rows.dub } : undefined}
                onWheel={onWheel}
                onDoubleClick={zoomToBox}
              >
                <div data-track="" className="absolute inset-y-0 will-change-transform" style={trackStyle}>
                  <LiveBelowWave {...liveClock} render={(time) => belowWave({ start: drawn.from, span: drawn.span, time, layers })} />
                </div>
              </div>
            )}
            {waiting && <div aria-hidden="true" style={{ height: LANE_ROWS.words + LANE_ROWS.dub }} />}
            {!follow && playheadOffView && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  setFollow(true);
                  setViewStart(clampStart(timeNow() - span * 0.25));
                }}
                className="absolute z-30 right-1.5 top-1.5 h-6 px-2 flex items-center gap-1 rounded-md border border-indigo-500/50 bg-indigo-950/90 text-[11px] text-indigo-200 cursor-default"
                title="Back to the playhead, and keep it in view"
              >
                <LocateFixed className="w-3 h-3" /> Playhead
              </button>
            )}
          </div>
          <Playhead ref={waveHeadRef} cap className="z-20" />
          </div>
          {/* The scroll bar, and beside it the timeline's own tools */}
          <div className={toolsBelow ? '@container pt-1 pb-1.5 -mr-1.5' : ''}>
          <div className={toolsBelow ? 'flex items-center gap-2.5' : ''}>
          <div
            ref={scrollbarRef}
            role="scrollbar"
            aria-orientation="horizontal"
            aria-controls="review-timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(vs)}
            aria-label="Move along the track"
            className={`group relative h-4 cursor-default touch-none ${
              toolsBelow
                ? "flex-1 min-w-[60px] before:content-[''] before:absolute before:inset-x-0 before:inset-y-[5px] before:rounded-full before:bg-[#0e0f11]"
                : 'mt-1.5 rounded-full bg-slate-950/60 border border-edge/80'
            }`}
            title={zoom === 1 ? 'The whole track is on view' : 'Drag to move along the track (or scroll over the timeline)'}
            onPointerDown={(e) => onScrollbarPointer(e, 'down')}
            onPointerMove={(e) => onScrollbarPointer(e, 'move')}
            onPointerUp={(e) => onScrollbarPointer(e, 'up')}
            onWheel={onWheel}
          >
            {total > 0 && (
              <>
                <span
                  ref={thumbRef}
                  className={`absolute rounded-full bg-slate-600 group-hover:bg-slate-500 pointer-events-none ${toolsBelow ? 'inset-y-1' : 'top-0.5 bottom-0.5'}`}
                  style={{ left: `${(vs / total) * 100}%`, width: `${Math.max(2, (span / total) * 100)}%` }}
                />
                <span
                  ref={barHeadRef}
                  aria-hidden="true"
                  className={`absolute w-0.5 -ml-px rounded-full pointer-events-none ${toolsBelow ? 'inset-y-px' : '-top-0.5 -bottom-0.5'}`}
                  style={{ left: `${(Math.max(0, Math.min(total, liveRef.current)) / total) * 100}%`, background: palette.playhead }}
                />
              </>
            )}
          </div>
          {toolsBelow && laneTools}
          </div>
          </div>
        </div>

        {/* Transport and the live caption */}
        <div ref={transportRef} className={`${transportElsewhere && lanesShown ? 'hidden' : 'flex'} flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3.5 py-2`}>
          {!transportElsewhere && (
          <>
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={() => seekTo(timeNow() - 5, false)} className={stepBtn} aria-label="Back 5 seconds" title="Back 5 seconds (←)">
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={prevCue} className={smallRoundBtn} aria-label="Previous cue" title="Previous cue (,)">
              <SkipBack className="w-3 h-3 fill-current" />
            </button>
            {playButton('w-9 h-9')}
            <button type="button" onClick={nextCue} className={smallRoundBtn} aria-label="Next cue" title="Next cue (.)">
              <SkipForward className="w-3 h-3 fill-current" />
            </button>
            <button type="button" onClick={() => seekTo(timeNow() + 5, false)} className={stepBtn} aria-label="Forward 5 seconds" title="Forward 5 seconds (→)">
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>
          {loopButton}
          <span className="font-mono text-[13px] text-slate-100 tabular-nums whitespace-nowrap">
            <LiveTimeText {...liveClock} /> <span className="text-slate-500">/ {formatTime(total)}</span>
          </span>
          {/*
            The caption's place never depends on how long its words are: basis 0
            beside the transport (basis auto measured the words on one line, so a
            long line dropped to a row of its own and a short one came back up,
            moving everything under the player), its own row on a narrow player,
            and one height whatever it holds.
          */}
          {caption ? (
            <div className="order-last min-[1500px]:order-none basis-full min-[1500px]:basis-0 flex-1 min-w-0 flex items-center min-[1500px]:ml-1 min-[1500px]:pl-3 min-[1500px]:border-l min-[1500px]:border-edge">
              {caption}
            </div>
          ) : (
          <div className="order-last min-[1500px]:order-none basis-full min-[1500px]:basis-0 flex-1 min-w-0 h-[58px] overflow-hidden flex items-center gap-3 min-[1500px]:pl-1" aria-live="polite">
            {activeCue ? (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] leading-snug text-slate-100 line-clamp-2">
                    {targetOf(activeCue) || <span className="text-slate-500">No {targetLanguage} line yet</span>}
                    {/* How it sits, right by its words */}
                    {targetOf(activeCue) && (
                      <span className={`ml-2 align-[1px] inline-block text-[10.5px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${paceClass}`}>{activePace?.label}</span>
                    )}
                  </span>
                  <span className="block text-[11.5px] leading-snug text-slate-400 truncate" title={sourceOf(activeCue)}>
                    {sourceOf(activeCue)}
                  </span>
                </span>
              </>
            ) : (
              <span className="text-xs text-slate-500">Press play to follow the cues line by line.</span>
            )}
          </div>
          )}
          </>
          )}
          {/* Timeline off: the play row is the whole player, so the edit buttons, speed and hints come into it. */}
          {!lanesShown && !toolsAway && (
            <div className="ml-auto flex items-center gap-1.5">
              {headerStart}
              {rateButton}
              {barEnd}
              {timelineSwitch}
              {helpButton}
            </div>
          )}
        </div>
        {footer}
      </section>

      {/*
        Mini player, once the full one has scrolled out of sight: one slim bar
        along the bottom of the window. The page keeps that much room below its
        content while it shows (see MINI_BAR_PX), so it never covers a cue.
      */}
      {showMini && (
        <div
          role="region"
          aria-label="Mini player"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-700 bg-slate-900/95 backdrop-blur-sm animate-in fade-in slide-in-from-bottom-1"
          style={{ height: MINI_BAR_PX }}
        >
          <div className="h-full mx-auto flex items-center gap-2 px-3 sm:px-6">
            {playButton('w-7 h-7')}
            <button type="button" onClick={prevCue} className={miniBtn} aria-label="Previous cue" title="Previous cue (,)">
              <SkipBack className="w-3 h-3 fill-current" />
            </button>
            <button type="button" onClick={nextCue} className={miniBtn} aria-label="Next cue" title="Next cue (.)">
              <SkipForward className="w-3 h-3 fill-current" />
            </button>
            <span className="shrink-0 font-mono text-[11.5px] text-slate-100 tabular-nums whitespace-nowrap">
              <span className="inline-block min-w-[8ch]">{activeCue ? `Cue ${String(activeIndex + 1).padStart(2, '0')}` : 'Playback'}</span>
              <span className="text-slate-500"> · <LiveTimeText {...liveClock} tenths={false} /> / {formatTime(total, false)}</span>
            </span>
            <div
              className="relative flex-1 min-w-0 h-5 rounded-md bg-slate-950/60 overflow-hidden cursor-default"
              onPointerDown={(e) => seekTo(timeAt(e, e.currentTarget, true))}
              title={activeCue ? targetOf(activeCue) || sourceOf(activeCue) : undefined}
            >
              <canvas ref={miniRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
              <canvas ref={miniPlayedRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
              <Playhead ref={miniHeadRef} />
            </div>
            <button
              type="button"
              onClick={() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className={miniBtn}
              aria-label="Back to the full player"
              title="Back to the full player"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

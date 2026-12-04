import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Music, Settings2, VolumeX, ZoomIn, ZoomOut } from 'lucide-react';
import { useLiveTime } from '../useLiveTime';
import { trimRange } from '../../services/lineTrim';
import { computePeaks, detailPeaks, drawPeaks, isStreamedAudio, wantsDetail, type Peaks, type WaveAudio } from '../../services/waveform';
import { Playhead, TimelineRuler, TimelineScrollbar, useTimelineZoom, useWindowPlayheads } from '../TimelineControls';

export interface SimpleTimelineSpeaker {
  name: string;
  /** "#rrggbb". */
  color: string;
}

export interface SimpleTimelineDub {
  key: string;
  cueIds: string[];
  speaker: string;
  start: number;
  end: number;
  roomEnd: number;
  long: boolean;
  trimmed?: boolean;
  /** Its words changed since it was voiced. */
  stale?: boolean;
  /** Taken out of the dub. */
  muted?: boolean;
  /** The line cut in two or more clips (S), each moving on its own; absent or one: the line is one clip. */
  clips?: { id: string; start: number; end: number; joinNext: boolean }[];
}

/** A "#rrggbb" colour at `alpha`; anything else as it is. */
const tint = (color: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(color) ? `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : color;

/** 71.84 -> "1:11.84". */
const clock = (t: number, decimals = 2) => {
  const s = Math.max(0, t || 0);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(decimals).padStart(3 + decimals, '0')}`;
};

/** The closest zoom the slider and keys go to, seconds on view (Ctrl + scroll goes on to single samples). */
const SLIDER_MIN_SECONDS = 0.5;
/** Each + / − press (or zoom button) shows this much less, or more. */
const ZOOM_FACTOR = 1.6;

/** Where playback is, big, re-rendering only itself. */
const Clock: React.FC<{ currentTime: number; isPlaying: boolean; getLiveTime?: () => number | null; total: number }> = ({ currentTime, isPlaying, getLiveTime, total }) => {
  const now = useLiveTime(currentTime, isPlaying, getLiveTime, 0.04);
  return (
    <span className="font-mono tabular-nums text-[13px] text-slate-100 px-2 py-0.5 rounded-md bg-slate-900 border border-edge" title="Where the playhead is">
      {clock(now)} <span className="text-slate-500">/ {clock(total, 1)}</span>
    </span>
  );
};

/**
 * The original's sound as a wave at its true level (as the other timelines
 * draw it), for the stretch `from` .. `from + seconds`, filling `share` of
 * the lane's width (the window and what is drawn past its right edge).
 */
const OriginalWave: React.FC<{ audio: WaveAudio; from: number; seconds: number; share: number; color?: string }> = ({ audio, from, seconds, share, color = 'rgba(148,163,184,0.8)' }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const peaks = useMemo(() => computePeaks(audio), [audio]);
  const [detail, setDetail] = useState<Peaks | null>(null);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const cssWidth = Math.round(width * share);
  // Zoomed in past the stored peaks of a long file read in slices: that stretch's samples are read.
  useEffect(() => {
    setDetail(null);
    if (!isStreamedAudio(audio) || !wantsDetail(peaks, from, from + seconds, cssWidth)) return;
    let live = true;
    void detailPeaks(audio, Math.max(0, from), from + seconds).then((d) => live && setDetail(d));
    return () => {
      live = false;
    };
  }, [audio, peaks, from, seconds, cssWidth]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || cssWidth <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const height = canvas.clientHeight || 28;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, height);
    drawPeaks(ctx, detail ?? peaks, { x: 0, y: 0, w: cssWidth, h: height, from, to: from + seconds, style: color });
  }, [peaks, detail, from, seconds, cssWidth, color]);
  return <canvas ref={ref} aria-hidden="true" className="absolute top-1 left-0 pointer-events-none" style={{ width: `${share * 100}%`, height: 'calc(100% - 8px)' }} />;
};

/**
 * Simple Mode's timeline, laid out as ElevenLabs' Dubbing Studio (Mock C) and
 * driven as the Review player is: the original's sound as a wave, then a pair
 * of lanes per speaker, their original lines over their dub lines.
 *
 * Zoom with − / + (buttons or keys), the slider, or Ctrl + scroll at the
 * pointer; F shows the whole track. Zoomed in, a scroll moves through time,
 * the scroll bar below shows where the view is, and the view follows the
 * playhead until moved by hand (Playhead brings it back). Click or drag the
 * ruler to move the playhead; hovering shows the time under the pointer.
 * ← → move 5 s, , . go to the line before or after. Double-click a line to
 * zoom to it.
 *
 * Lines: click to hear and open; drag a dub line sideways to move it (never
 * over its neighbours) or its edge to trim it (stretched at once, marked for
 * Regenerate); right-click for its menu. A line cut in clips (S) moves clip
 * by clip; ›|‹ between two clips joins them; its outer edges still trim the
 * whole line. Amber runs past its room (overhang
 * hatched), blue stripes are new words not voiced yet, faint is taken out.
 */
export const SimpleTimeline: React.FC<{
  duration: number;
  cues: { id: string; speaker: string; start: number; end: number }[];
  dubs: SimpleTimelineDub[];
  speakers: SimpleTimelineSpeaker[];
  /** The original's sound, drawn as a wave in its own lane. */
  wave?: WaveAudio | null;
  pickedCueId: string | null;
  pickedKey: string | null;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  targetLanguage: string;
  onSeek: (time: number) => void;
  onPick: (cueId: string) => void;
  /** A dub line dragged sideways by `delta` seconds. Without it the dub blocks only pick. */
  onMoveDub?: (key: string, delta: number) => void;
  /** A dub line's edge dragged: the box its words should fill now. Without it the edges don't trim. */
  onTrimDub?: (key: string, box: { start: number; end: number }) => void;
  /** One clip of a cut line dragged sideways by `delta` seconds, alone. */
  onMoveClip?: (key: string, clipId: string, delta: number) => void;
  /** ›|‹ between two clips of a line: join clip `clipId` to the one after it. */
  onJoinClips?: (key: string, clipId: string) => void;
  /** Right-click on a line (either lane): its menu at the pointer. */
  onLineMenu?: (cueId: string, x: number, y: number) => void;
  /** ⚙ on a speaker's dub lane: their voice. Absent: no ⚙. */
  onVoice?: (speaker: string, anchor: HTMLElement) => void;
  /** The picked line's panel, on the right. */
  inspector?: React.ReactNode;
  /**
   * The Background lane (Keep background): null when it is not kept (the lane
   * offers it), its sound and mute when it is. Absent: no lane.
   */
  background?: { audio: WaveAudio | null; muted: boolean; gainDb: number } | null;
  /** The Background lane's head: its window (keep it, or its volume and mute). */
  onBackground?: () => void;
}> = ({
  duration,
  cues,
  dubs,
  speakers,
  wave,
  pickedCueId,
  pickedKey,
  currentTime,
  isPlaying,
  getLiveTime,
  targetLanguage,
  onSeek,
  onPick,
  onMoveDub,
  onTrimDub,
  onMoveClip,
  onJoinClips,
  onLineMenu,
  onVoice,
  inspector,
  background,
  onBackground,
}) => {
  const total = Math.max(duration, cues.length ? cues[cues.length - 1].end : 0, dubs.length ? Math.max(...dubs.map((d) => d.end)) : 0, 1);
  const zoom = useTimelineZoom(total, currentTime, { glide: true });
  const { windowStart, windowSeconds, ahead, fullSpan } = zoom;
  const heads = useWindowPlayheads({
    reportedTime: currentTime,
    isPlaying,
    getLiveTime,
    windowStart,
    windowSeconds,
    follow: zoom.follow,
    onFollow: zoom.followTo,
    glideTo: zoom.glideTo,
  });
  // Pressing play follows the playhead again.
  useEffect(() => {
    if (isPlaying) zoom.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  const pct = (t: number) => `${(((t - windowStart) / windowSeconds) * 100).toFixed(4)}%`;
  const width = (seconds: number) => `max(4px, ${((seconds / windowSeconds) * 100).toFixed(4)}%)`;
  /** Only what can come on screen before the next redraw is drawn. */
  const inView = (start: number, end: number) => end >= windowStart - windowSeconds * 0.1 && start <= windowStart + windowSeconds + ahead;

  /** The dub line being dragged (moved or trimmed), and where it is drawn meanwhile (seconds). */
  const [drag, setDrag] = useState<{ key: string; start: number; end: number } | null>(null);
  /** A drag just ended: the click that follows it does not pick the line. */
  const dragged = useRef(false);
  const pickedCues = useMemo(() => new Set(dubs.find((d) => d.key === pickedKey)?.cueIds ?? (pickedCueId ? [pickedCueId] : [])), [dubs, pickedKey, pickedCueId]);

  /** The time under the pointer over the lanes (what is on screen, mid-glide too). */
  const timeAt = (clientX: number) => {
    const r = zoom.lanesRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return zoom.viewStart() + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * windowSeconds;
  };
  const seekAt = (e: React.MouseEvent) => {
    zoom.setFollow(true);
    onSeek(timeAt(e.clientX));
  };

  // The time under the pointer: a thin line down the lanes and its time on the ruler, moved without re-rendering.
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverText = useRef<HTMLSpanElement>(null);
  const showHover = (e: React.PointerEvent) => {
    const el = hoverRef.current;
    const r = zoom.lanesRef.current?.getBoundingClientRect();
    if (!el || !r) return;
    el.style.display = '';
    el.style.left = `${e.clientX - r.left}px`;
    if (hoverText.current) hoverText.current.textContent = clock(timeAt(e.clientX));
  };
  const hideHover = () => {
    if (hoverRef.current) hoverRef.current.style.display = 'none';
  };

  /** How far a dub line may move: up to the end of the line before it and the start of the one after (any speaker), and not before 0:00. */
  const room = (key: string) => {
    const d = dubs.find((x) => x.key === key)!;
    let prevEnd = 0;
    let nextStart = Infinity;
    for (const o of dubs) {
      if (o.key === key) continue;
      if (o.start < d.start) prevEnd = Math.max(prevEnd, o.end);
      else nextStart = Math.min(nextStart, o.start);
    }
    // Lines that already overlap are left as they are, not pushed apart.
    return { min: Math.min(0, prevEnd - d.start), max: Math.max(0, nextStart - d.end) };
  };

  /** Pointer within this many px of a dub block's edge trims it instead of moving it. */
  const EDGE_PX = 7;

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, key: string) => {
    dragged.current = false;
    if (e.button !== 0) return;
    const lane = e.currentTarget.parentElement?.getBoundingClientRect();
    const block = e.currentTarget.getBoundingClientRect();
    if (!lane || lane.width <= 0) return;
    // An edge trims (when the block is wide enough to tell its edges from its middle); the middle moves.
    const edge =
      onTrimDub && block.width > EDGE_PX * 3 ? (e.clientX - block.left <= EDGE_PX ? 'start' : block.right - e.clientX <= EDGE_PX ? 'end' : null) : null;
    if (!edge && !onMoveDub) return;
    const d = dubs.find((x) => x.key === key)!;
    const x0 = e.clientX;
    const { min, max } = room(key);
    const { min: shortest, max: longest } = trimRange(d.end - d.start);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    let box = { start: d.start, end: d.end };
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) zoom.setFollow(false);
      moved = true;
      const dt = ((ev.clientX - x0) / lane.width) * windowSeconds;
      if (edge === 'start') {
        // Never past the line before it, nor shorter or longer than the speed limits allow.
        const lo = Math.max(d.start + min, d.end - longest);
        box = { start: Math.min(d.end - shortest, Math.max(lo, d.start + dt)), end: d.end };
      } else if (edge === 'end') {
        const hi = Math.min(d.end + max, d.start + longest);
        box = { start: d.start, end: Math.max(d.start + shortest, Math.min(hi, d.end + dt)) };
      } else {
        const delta = Math.min(max, Math.max(min, dt));
        box = { start: d.start + delta, end: d.end + delta };
      }
      setDrag({ key, ...box });
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setDrag(null);
      if (!moved) return;
      dragged.current = true;
      if (edge) {
        if (Math.abs(box.start - d.start) >= 0.01 || Math.abs(box.end - d.end) >= 0.01) onTrimDub?.(key, box);
      } else if (Math.abs(box.start - d.start) >= 0.01) onMoveDub?.(key, box.start - d.start);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  /** The clip of a cut line being dragged, and how far (seconds). */
  const [clipDrag, setClipDrag] = useState<{ key: string; id: string; delta: number } | null>(null);

  /** A clip of a cut line: dragged alone, between the clips either side (or the lines either side, for the first and last). Near the line's outer edges the line's own trim takes it. */
  const startClipDrag = (e: React.PointerEvent<HTMLSpanElement>, d: SimpleTimelineDub, i: number) => {
    if (e.button !== 0 || !onMoveClip || !d.clips) return;
    const block = e.currentTarget.parentElement?.getBoundingClientRect();
    const lane = e.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
    if (!block || !lane || lane.width <= 0) return;
    if (onTrimDub && (e.clientX - block.left <= EDGE_PX || block.right - e.clientX <= EDGE_PX)) return;
    e.stopPropagation();
    dragged.current = false;
    const clips = d.clips;
    const c = clips[i];
    const { min, max } = room(d.key);
    const lo = i > 0 ? clips[i - 1].end - c.start : min;
    const hi = i + 1 < clips.length ? clips[i + 1].start - c.end : max;
    const x0 = e.clientX;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    let delta = 0;
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) zoom.setFollow(false);
      moved = true;
      delta = Math.min(Math.max(0, hi), Math.max(Math.min(0, lo), ((ev.clientX - x0) / lane.width) * windowSeconds));
      setClipDrag({ key: d.key, id: c.id, delta });
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setClipDrag(null);
      if (!moved) return;
      dragged.current = true;
      if (Math.abs(delta) >= 0.01) onMoveClip(d.key, c.id, delta);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  /** Zooms so a line fills most of the view, centred. */
  const zoomToLine = (start: number, end: number) => {
    zoom.setFollow(false);
    const span = Math.max(1, (end - start) * 1.6);
    zoom.zoomTo(span, (start + end) / 2, 0.5);
  };

  const menuAt = (cueId: string) => (e: React.MouseEvent) => {
    if (!onLineMenu) return;
    e.preventDefault();
    e.stopPropagation();
    onPick(cueId);
    onLineMenu(cueId, e.clientX, e.clientY);
  };

  // The slider runs from the whole track to SLIDER_MIN_SECONDS on view, evenly in powers of two.
  const sliderMin = Math.min(SLIDER_MIN_SECONDS, fullSpan);
  const sliderOf = (seconds: number) => (fullSpan <= sliderMin ? 0 : Math.log(fullSpan / Math.max(sliderMin, Math.min(fullSpan, seconds))) / Math.log(fullSpan / sliderMin));
  const zoomAround = (seconds: number) => {
    // About the playhead when it is on screen, else the middle of the view.
    const start = zoom.viewStart();
    const anchor = currentTime >= start && currentTime <= start + windowSeconds ? currentTime : start + windowSeconds / 2;
    zoom.zoomTo(seconds, anchor, (anchor - start) / windowSeconds);
  };

  // Keys, as in the Review player: + − zoom, F the whole track, ← → 5 s, , . the line before or after.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const starts = [...new Set(cues.map((c) => c.start))].sort((a, b) => a - b);
    const lineAt = (t: number) => cues.find((c) => Math.abs(c.start - t) < 1e-6);
    if (e.key === '+' || e.key === '=') zoomAround(windowSeconds / ZOOM_FACTOR);
    else if (e.key === '-' || e.key === '_') zoomAround(windowSeconds * ZOOM_FACTOR);
    else if (e.key === 'f' || e.key === 'F') zoom.fitAll();
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5));
    else if (e.key === 'ArrowRight') onSeek(Math.min(total, currentTime + 5));
    else if (e.key === ',' || e.key === '.') {
      const t = e.key === ',' ? [...starts].reverse().find((s) => s < currentTime - 0.3) : starts.find((s) => s > currentTime + 0.05);
      const cue = t === undefined ? null : lineAt(t);
      if (!cue) return;
      zoom.setFollow(true);
      onSeek(cue.start);
      onPick(cue.id);
    } else return;
    e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The playhead off screen with the view held by hand: a button brings it back.
  const [offView, setOffView] = useState(false);
  const live = useLiveTime(currentTime, isPlaying, getLiveTime, 0.25);
  useEffect(() => {
    const start = zoom.viewStart();
    setOffView(zoom.zoomed && !zoom.follow && (live < start || live > start + windowSeconds));
  }, [live, zoom, windowSeconds]);

  const LANE = 'h-9';
  const head = `${LANE} flex items-center gap-2 px-3 text-[12px] text-slate-300 border-b border-edge/60`;
  const lane = `relative ${LANE} border-b border-edge/60 overflow-hidden`;
  const iconBtn = 'w-7 h-7 rounded-md flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:hover:bg-transparent cursor-default';

  const flagged = dubs.filter((d) => d.long).map((d) => ({ time: d.start, tone: 'warn' as const }));
  const colourOf = (name: string) => speakers.find((s) => s.name === name)?.color ?? '#a78bfa';

  return (
    <section aria-label="Timeline" className="bg-slate-950 border border-edge rounded-2xl overflow-hidden flex shrink-0 select-none">
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Where the playhead is, and the zoom, as on the Review player. */}
        <div className="h-10 flex items-center gap-2 px-3 border-b border-edge/60">
          <Clock currentTime={currentTime} isPlaying={isPlaying} getLiveTime={getLiveTime} total={total} />
          <span className="ml-auto" />
          <button type="button" onClick={() => zoomAround(windowSeconds * ZOOM_FACTOR)} disabled={!zoom.zoomed} className={iconBtn} aria-label="Zoom out" title="Zoom out (−)">
            <ZoomOut className="w-4 h-4" />
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={sliderOf(windowSeconds)}
            onChange={(e) => zoomAround(fullSpan * (sliderMin / fullSpan) ** Number(e.target.value))}
            className="w-24 accent-indigo-500"
            aria-label="Zoom"
            title="Zoom (Ctrl + scroll over the timeline)"
          />
          <button type="button" onClick={() => zoomAround(windowSeconds / ZOOM_FACTOR)} disabled={!zoom.canZoomIn} className={iconBtn} aria-label="Zoom in" title="Zoom in (+)">
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[17rem] overflow-y-auto [scrollbar-width:thin]">
          <div className="flex">
            <div className="w-[10.5rem] shrink-0 border-r border-edge bg-slate-950">
              <div className="h-7 flex items-center px-3 border-b border-edge/60 text-[11px] text-slate-500">Lanes</div>
              {wave && <div className={head}>Original sound</div>}
              {background !== undefined && onBackground && (
                <div className={head}>
                  <Music className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="min-w-0 leading-tight flex-1">
                    <span className="block truncate">Background</span>
                    <span className="block text-[10.5px] text-slate-500 truncate">
                      {background ? (background.muted ? 'muted' : `${background.gainDb > 0 ? '+' : ''}${background.gainDb.toFixed(1)} dB`) : 'off'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={onBackground}
                    aria-label={background ? 'Background volume and mute' : 'Keep the background'}
                    title={background ? 'Volume, mute, M&E, remove' : "Keep the video's music and sounds under the dub (uses ElevenLabs credits; you are told first)"}
                    className={`h-6 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-default ${
                      background ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800' : 'border border-edge text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {background ? background.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Settings2 className="w-3.5 h-3.5" /> : 'Keep'}
                  </button>
                </div>
              )}
              {speakers.map((sp) => (
                <React.Fragment key={sp.name}>
                  <div className={`${head} bg-slate-900/40`}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: sp.color }} />
                    <span className="min-w-0 leading-tight">
                      <span className="block truncate">{sp.name}</span>
                      <span className="block text-[10.5px] text-slate-500">Original</span>
                    </span>
                  </div>
                  <div className={head}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: sp.color }} />
                    <span className="min-w-0 leading-tight flex-1">
                      <span className="block truncate">{sp.name}</span>
                      <span className="block text-[10.5px] text-slate-500 truncate">{targetLanguage}</span>
                    </span>
                    {onVoice && (
                      <button
                        type="button"
                        onClick={(e) => onVoice(sp.name, e.currentTarget)}
                        aria-label={`Voice for ${sp.name}`}
                        title={`Voice for ${sp.name}: lines voiced from now on use it`}
                        className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </React.Fragment>
              ))}
            </div>

            <div ref={zoom.lanesRef} className="relative flex-1 min-w-0 overflow-hidden" onPointerMove={showHover} onPointerLeave={hideHover}>
              <div className="h-7 border-b border-edge/60 overflow-hidden">
                <TimelineRuler zoom={zoom} onSeek={onSeek} marks />
              </div>

              {wave && (
                <div className={`${lane} cursor-default`} onClick={seekAt}>
                  <div ref={zoom.strip} className="absolute inset-0">
                    <OriginalWave audio={wave} from={windowStart} seconds={windowSeconds + ahead} share={(windowSeconds + ahead) / windowSeconds} />
                  </div>
                </div>
              )}

              {background !== undefined && onBackground && (
                <div className={`${lane} cursor-default ${background?.muted ? 'opacity-40' : ''}`} onClick={seekAt}>
                  <div ref={zoom.strip} className="absolute inset-0">
                    {background?.audio ? (
                      <OriginalWave
                        audio={background.audio}
                        from={windowStart}
                        seconds={windowSeconds + ahead}
                        share={(windowSeconds + ahead) / windowSeconds}
                        color="rgba(52,211,153,0.7)"
                      />
                    ) : (
                      !background && <span className="absolute inset-y-0 left-3 flex items-center text-[11px] text-slate-600">Off: the dub has no music under it</span>
                    )}
                  </div>
                </div>
              )}

              {speakers.map((sp) => (
                <React.Fragment key={sp.name}>
                  <div className={`${lane} bg-slate-900/40`} onClick={seekAt}>
                    <div ref={zoom.strip} className="absolute inset-0">
                      {cues
                        .filter((c) => c.speaker === sp.name && inView(c.start, c.end))
                        .map((c) => {
                          const on = pickedCues.has(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                zoom.setFollow(true);
                                onSeek(c.start);
                                onPick(c.id);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                zoomToLine(c.start, c.end);
                              }}
                              onContextMenu={menuAt(c.id)}
                              aria-label={`${sp.name}, original line at ${clock(c.start, 1)}`}
                              className={`absolute top-1.5 bottom-1.5 rounded-md cursor-default ${on ? 'bg-slate-500/50 ring-[1.5px] ring-white' : 'bg-slate-700/60 ring-1 ring-slate-600 hover:bg-slate-600/60'}`}
                              style={{ left: pct(c.start), width: width(c.end - c.start) }}
                            />
                          );
                        })}
                    </div>
                  </div>

                  <div className={lane} onClick={seekAt}>
                    <div ref={zoom.strip} className="absolute inset-0">
                      {dubs
                        .filter((d) => d.speaker === sp.name && (inView(d.start, d.end) || drag?.key === d.key))
                        .map((d) => {
                          const on = d.key === pickedKey;
                          const at = drag?.key === d.key ? drag : null;
                          const start = at?.start ?? d.start;
                          const end = at?.end ?? d.end;
                          const over = d.long ? Math.max(0, end - d.roomEnd) : 0;
                          const colour = d.long ? '#f59e0b' : sp.color;
                          const clips = d.clips && d.clips.length > 1 ? d.clips : null;
                          const fill = d.stale
                            ? `repeating-linear-gradient(135deg, rgba(56,189,248,.45) 0 4px, ${tint(colour, 0.22)} 4px 8px)`
                            : tint(colour, on ? 0.45 : 0.3);
                          const edge = on ? 'inset 0 0 0 1.5px #fff' : `inset 0 0 0 1px ${tint(d.stale ? '#38bdf8' : colour, 0.8)}`;
                          /** Where a moment of the line is drawn inside its block, % (mid-trim too: the line's clips scale with it). */
                          const inBlock = (t: number) => `${(((t - d.start) / Math.max(0.001, d.end - d.start)) * 100).toFixed(3)}%`;
                          return (
                            <button
                              key={d.key}
                              type="button"
                              onPointerDown={(e) => startDrag(e, d.key)}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (dragged.current) {
                                  dragged.current = false;
                                  return;
                                }
                                zoom.setFollow(true);
                                onSeek(d.start);
                                onPick(d.cueIds[0]);
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                zoomToLine(d.start, d.end);
                              }}
                              onContextMenu={menuAt(d.cueIds[0])}
                              aria-label={`${sp.name}, dub line at ${clock(d.start, 1)}${d.long ? ', runs long' : ''}${d.stale ? ', new words not voiced yet' : ''}${d.muted ? ', taken out' : ''}`}
                              title={
                                d.muted
                                  ? 'Taken out of the dub · right-click to put it back'
                                  : d.stale
                                    ? 'New words, old voice: Voice changed lines voices it again'
                                    : d.trimmed
                                      ? 'New length: Regenerate voices it again to fit · drag an edge to trim · drag the middle to move'
                                      : onMoveDub || onTrimDub
                                        ? `Click to hear it${onMoveDub ? ' · drag sideways to move it' : ''}${onTrimDub ? ' · drag an edge to trim it' : ''} · double-click to zoom to it · right-click for more`
                                        : undefined
                              }
                              className={`group/dub absolute top-1.5 bottom-1.5 rounded-md touch-none ${clips ? 'overflow-visible' : 'overflow-hidden'} ${onMoveDub ? (at ? 'cursor-grabbing z-10 shadow-lg' : 'cursor-grab') : 'cursor-default'} ${
                                d.trimmed ? 'outline-dashed outline-[1.5px] outline-offset-[-2px] outline-sky-400' : ''
                              } ${d.muted ? 'opacity-35' : ''} ${clipDrag?.key === d.key ? 'z-10' : ''}`}
                              style={{
                                left: pct(start),
                                width: width(end - start),
                                // Cut in clips: the clips are drawn, the gaps between them only hinted.
                                background: clips ? tint(colour, 0.06) : fill,
                                boxShadow: clips ? (on ? 'inset 0 0 0 1px rgba(255,255,255,.35)' : 'none') : edge,
                              }}
                            >
                              {clips &&
                                clips.map((c, i) => {
                                  const shift = clipDrag?.key === d.key && clipDrag.id === c.id ? clipDrag.delta : 0;
                                  const next = clips[i + 1];
                                  return (
                                    <React.Fragment key={c.id}>
                                      <span
                                        onPointerDown={(e) => startClipDrag(e, d, i)}
                                        aria-hidden="true"
                                        className={`absolute inset-y-0 rounded-md ${onMoveClip ? (shift ? 'cursor-grabbing shadow-lg' : 'cursor-grab') : ''}`}
                                        style={{ left: inBlock(c.start + shift), width: `calc(${inBlock(c.end + shift)} - ${inBlock(c.start + shift)})`, background: fill, boxShadow: edge }}
                                      />
                                      {next && c.joinNext && onJoinClips && (
                                        <span
                                          role="button"
                                          tabIndex={-1}
                                          onPointerDown={(e) => e.stopPropagation()}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onJoinClips(d.key, c.id);
                                          }}
                                          title="Join these two clips (M): the right one follows on from the left again, as voiced"
                                          aria-label="Join clips"
                                          className={`absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 h-4 px-1 rounded bg-slate-950/90 ring-1 ring-white/40 text-[10px] leading-4 font-mono text-white cursor-pointer ${
                                            on ? '' : 'opacity-0 group-hover/dub:opacity-100'
                                          }`}
                                          style={{ left: inBlock((c.end + next.start) / 2) }}
                                        >
                                          ›|‹
                                        </span>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              {onTrimDub && (
                                <>
                                  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[7px] cursor-ew-resize flex items-center justify-center opacity-0 group-hover/dub:opacity-100">
                                    <span className="w-[2px] h-3 rounded-full bg-white/70" />
                                  </span>
                                  <span aria-hidden="true" className="absolute inset-y-0 right-0 w-[7px] cursor-ew-resize flex items-center justify-center opacity-0 group-hover/dub:opacity-100">
                                    <span className="w-[2px] h-3 rounded-full bg-white/70" />
                                  </span>
                                </>
                              )}
                              {over > 0 && (
                                <span
                                  className="absolute inset-y-0 right-0"
                                  style={{
                                    width: `${Math.min(100, (over / Math.max(0.01, end - start)) * 100)}%`,
                                    background: 'repeating-linear-gradient(135deg, rgba(245,158,11,.55) 0 3px, transparent 3px 6px)',
                                  }}
                                />
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </React.Fragment>
              ))}

              {/* The time under the pointer. */}
              <div ref={hoverRef} aria-hidden="true" className="absolute top-0 bottom-0 w-px bg-slate-300/40 pointer-events-none z-10" style={{ display: 'none' }}>
                <span ref={hoverText} className="absolute top-1 left-1 px-1.5 py-px rounded bg-slate-100 text-slate-950 font-mono text-[10.5px] whitespace-nowrap" />
              </div>
              <Playhead ref={heads(0)} cap className="z-20" />
              {offView && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    zoom.setFollow(true);
                    zoom.followTo(live);
                  }}
                  className="absolute z-30 right-1.5 top-8 h-6 px-2 flex items-center gap-1 rounded-md border border-indigo-500/50 bg-indigo-950/90 text-[11px] text-indigo-200 cursor-default"
                  title="Back to the playhead, and keep it in view"
                >
                  <LocateFixed className="w-3 h-3" /> Playhead
                </button>
              )}
            </div>
          </div>
        </div>

        {/* The whole track: where the view is, each line in its speaker's colour, the lines to look at in amber. */}
        <div className="px-3 py-1.5 border-t border-edge/60" style={{ paddingLeft: 'calc(10.5rem + 0.75rem)' }}>
          <TimelineScrollbar
            inset
            total={total}
            windowStart={windowStart}
            windowSeconds={windowSeconds}
            currentTime={live}
            markers={flagged}
            lines={dubs.map((d) => ({ from: d.start, to: d.end, color: colourOf(d.speaker) }))}
            onScroll={zoom.scrollTo}
          />
        </div>
      </div>
      {inspector && <aside className="w-[15rem] shrink-0 border-l border-edge p-3 flex flex-col gap-3 overflow-y-auto max-h-[22rem]">{inspector}</aside>}
    </section>
  );
};

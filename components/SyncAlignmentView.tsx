import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SyncReport, SyncUnitReport } from '../services/syncService';
import { TRACK_TONES, hueOf, withAlpha } from './lineColors';
import { PassageLane, passageClips, useFarView, type PassagePart } from './PassageLane';
import { usePeaks } from './WindowWaveform';
import type { WaveAudio } from '../services/waveform';
import { ChevronsLeft, ChevronsRight, Pause, Play } from 'lucide-react';
import { Playhead, TimelineRuler, TimelineScrollbar, useTimelineZoom, useWindowPlayheads, wheelScroll } from './TimelineControls';
import { useLiveTime } from './useLiveTime';

/**
 * How every synced line landed against the original. It opens on the whole
 * track; zooming in (the buttons, Ctrl + wheel or a pinch) shows a window of
 * it, which moves along under the playhead while it plays.
 *
 *   ruler      time; a click puts the playhead there, a drag scrubs it
 *   Original   the original's waveform, each line a clip in its colour, a
 *              little dimmer so the dub reads first; past the original's end,
 *              a note that it has ended
 *   Synced     the synced dub's waveform the same way, right under the original
 *   scroll bar drag it to move along
 *
 * From afar, where a line is a few pixels wide, lines are drawn joined into
 * passages in one quiet colour a track (services/farView.ts); zooming in
 * opens them into lines again.
 *
 * Each line has its own colour (lineColors.ts), the same in both lanes, so a
 * line in sync is one colour stacked straight. Nothing is written or marked on
 * the lanes; a line's tooltip says how it landed.
 *
 * Hovering a line (or the line under the playhead) picks out the pair and
 * spells out its words underneath; the tooltip says how it landed.
 */


const formatClock = (seconds: number) => {
  const t = Math.max(0, seconds || 0);
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
};
/** A short gap, unsigned: milliseconds under a second, else tenths of a second. */
const formatMs = (seconds: number) => {
  const t = Math.abs(seconds);
  return t < 1 ? `${Math.round(t * 1000)} ms` : `${t.toFixed(1)} s`;
};

export const SyncAlignmentView: React.FC<{
  report: SyncReport;
  reportedTime: number;
  getLiveTime?: () => number | null;
  onSeek: (time: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  /** The original and the synced dub, for the lanes' waveforms. */
  sourceBuffer?: WaveAudio | null;
  dubBuffer?: WaveAudio | null;
  /** As the Dub step's player: each lane's header (name, mute, solo, level) in place of its plain label. */
  trackHead?: (track: 'source' | 'synth') => React.ReactNode;
  /** Lanes not heard now (muted, or left out by solo), drawn dimmed. */
  silent?: { source?: boolean; synth?: boolean };
  /** Previous and next line buttons either side of play. */
  onPrevLine?: () => void;
  onNextLine?: () => void;
  /** More of the player's controls, after the legend: speed, video. */
  transportExtras?: React.ReactNode;
  /** On the zoom's row, at its left: undo, history, Edit timing. */
  toolbar?: React.ReactNode;
  /** A click on a lane: with this, the player decides (a lane not being heard starts that track there). */
  onSeekTrack?: (track: 'source' | 'synth', time: number) => void;
}> = ({
  report,
  reportedTime,
  getLiveTime,
  onSeek,
  isPlaying,
  onTogglePlay,
  sourceBuffer,
  dubBuffer,
  trackHead,
  silent,
  onPrevLine,
  onNextLine,
  transportExtras,
  toolbar,
  onSeekTrack,
}) => {
  // The clocks and the line under the playhead use tenths; the playheads move every frame through playheadRef.
  const currentTime = useLiveTime(reportedTime, isPlaying, getLiveTime, 0.1);
  const units = useMemo(() => [...report.units].sort((a, b) => a.srcStart - b.srcStart), [report]);
  const total = Math.max(report.duration, ...units.map((u) => Math.max(u.srcEnd, u.placedEnd ?? 0)));
  const zoom = useTimelineZoom(total, currentTime);
  const { windowStart, windowSeconds: WINDOW_SECONDS, ahead, follow, setFollow, scrollTo } = zoom;
  const [hovered, setHovered] = useState<number | null>(null);
  const playheadRef = useWindowPlayheads({
    reportedTime,
    isPlaying,
    getLiveTime,
    windowStart,
    windowSeconds: WINDOW_SECONDS,
    follow,
    onFollow: zoom.followTo,
    glideTo: zoom.glideTo,
  });
  const sourcePeaks = usePeaks(sourceBuffer);
  /** Where the original's audio ends; past it the Original lane says so rather than sitting empty. */
  const sourceEnd = sourcePeaks?.seconds ?? report.duration;
  const dubPeaks = usePeaks(dubBuffer);

  // Gliding, `ahead` more is drawn past the right edge, for the timeline to move into.
  const end = windowStart + WINDOW_SECONDS + ahead;
  const pct = (t: number) => ((t - windowStart) / WINDOW_SECONDS) * 100;
  const visible = units.filter(
    (u) => Math.max(u.srcEnd, u.placedEnd ?? -Infinity) >= windowStart && Math.min(u.srcStart, u.placedStart ?? Infinity) <= end
  );

  const laneRef = useRef<HTMLDivElement>(null);
  const lineSpans = useMemo(() => units.map((u) => ({ from: u.srcStart, to: u.srcEnd })), [units]);
  const view = useFarView(lineSpans, WINDOW_SECONDS, laneRef);

  // The line picked out: the one hovered, else the one being heard. Where a line's dub runs into the next
  // line's time, the playhead is on the line that started last, not on the one before it.
  const atPlayhead = units.reduce<SyncUnitReport | undefined>((found, u) => {
    const from = Math.min(u.srcStart, u.placedStart ?? Infinity);
    if (currentTime < from || currentTime > Math.max(u.srcEnd, u.placedEnd ?? -Infinity)) return found;
    return !found || from >= Math.min(found.srcStart, found.placedStart ?? Infinity) ? u : found;
  }, undefined);
  // A line stops being hovered once the pointer leaves it: the Takes button under the lanes is for the line at the playhead, not the last one passed over.
  const unhover = (index: number) => () => setHovered((h) => (h === index ? null : h));
  const focus = hovered !== null ? units.find((u) => u.index === hovered) : atPlayhead;
  const focusIndex = focus?.index ?? null;
  /** Near, the other lines dim while one is pointed at; from afar its passage is framed instead. */
  const dimmed = view.far ? null : hovered;
  const sourceParts = useMemo<PassagePart[]>(
    () => units.map((u, line) => ({ from: u.srcStart, to: u.srcEnd, hue: hueOf(u.index), line, faint: dimmed !== null && u.index !== dimmed })),
    [units, dimmed]
  );
  const dubParts = useMemo<PassagePart[]>(
    () =>
      units.flatMap((u, line) =>
        u.placedStart === null || u.placedEnd === null ? [] : [{ from: u.placedStart, to: u.placedEnd, hue: hueOf(u.index), line, faint: dimmed !== null && u.index !== dimmed }]
      ),
    [units, dimmed]
  );
  /** Near, the line picked out has a ring. */
  const ring = (u: SyncUnitReport) => (!view.far && u.index === focusIndex ? { boxShadow: `inset 0 0 0 1px ${withAlpha(hueOf(u.index), 0.8)}` } : undefined);
  /** From afar, the passage of the line pointed at, framed in both lanes. */
  const pointed = view.far && hovered !== null ? units.findIndex((u) => u.index === hovered) : -1;
  const frames = (parts: PassagePart[]) =>
    pointed < 0
      ? null
      : passageClips(parts.filter((p) => view.passageOf(p.line) === view.passageOf(pointed)), view).map((clip) => (
          <span
            key={clip.from}
            aria-hidden="true"
            className="absolute top-px bottom-px rounded-[4px] bg-white/10 ring-1 ring-inset ring-white/50 pointer-events-none"
            style={{ left: `${pct(clip.from)}%`, width: `${Math.max(0.15, pct(clip.to) - pct(clip.from))}%` }}
          />
        ));
  /** How far a line's own area goes: from afar over the short pause after it too, so pointing along a passage never falls between two lines. */
  const reach = (to: number, next: number | null | undefined) => (view.far && next != null && next > to && next - to < view.gap ? next : to);
  /** How a line landed, in words, for its tooltip. */
  const landedAs = (u: SyncUnitReport) => {
    if (u.offset === null || u.placedStart === null) return 'silent';
    const parts: string[] = [];
    if (!u.inSync && Math.abs(u.offset) > report.tolerance) parts.push(`starts ${formatMs(u.offset)} ${u.offset > 0 ? 'late' : 'early'}`);
    if ((u.overrun ?? 0) > 0) parts.push(`runs ${formatMs(u.overrun ?? 0)} into the next line`);
    if (u.short) parts.push(`ends ${formatMs(u.shortBy)} early`);
    return parts.length ? parts.join(', ') : 'in sync';
  };

  /**
   * Home and End put the playhead at the start and the end, and Shift + Z shows
   * the whole track and, pressed again, the zoom it left: the keys Edit timing
   * has, wherever focus is, but not while typing or with a window open over the page.
   */
  const globalKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  globalKeys.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const jumpTo = (time: number) => {
      setFollow(true);
      onSeek(time);
    };
    if (e.key === 'Home') jumpTo(0);
    else if (e.key === 'End') jumpTo(total);
    else if (e.shiftKey && e.key.toLowerCase() === 'z') zoom.toggleFit();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => globalKeys.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const onWheel = wheelScroll(WINDOW_SECONDS, (seconds) => scrollTo(zoom.viewStart() + seconds));
  const seekAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setFollow(true);
    onSeek(zoom.viewStart() + ((e.clientX - r.left) / r.width) * WINDOW_SECONDS);
  };
  /** A click on a track's lane, through the player when it handles track switching. */
  const seekOn = (track: 'source' | 'synth') => (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeekTrack) return seekAt(e);
    const r = e.currentTarget.getBoundingClientRect();
    setFollow(true);
    onSeekTrack(track, Math.max(0, Math.min(total, zoom.viewStart() + ((e.clientX - r.left) / r.width) * WINDOW_SECONDS)));
  };
  /** Left and right arrows on a lane move the playhead 5 s. */
  const nudge = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setFollow(true);
    onSeek(Math.max(0, Math.min(total, currentTime + (e.key === 'ArrowRight' ? 5 : -5))));
  };
  const seekLine = (time: number) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setFollow(true);
    onSeek(Math.max(0, time));
  };

  const laneLabel = 'flex items-center gap-1.5 text-[11px] text-slate-400';
  /** A track header cell: the track's colour down its left edge, then its name and mixer. */
  const headCell = (track: 'original' | 'dub', children: React.ReactNode) => (
    <div className="flex min-w-0 self-stretch border-r border-b border-edge bg-slate-900/80">
      <span className="w-1 shrink-0" style={{ background: TRACK_TONES[track].wave }} aria-hidden="true" />
      <div className="flex-1 min-w-0 flex items-center px-2.5 py-2">{children}</div>
    </div>
  );
  const laneHeight = trackHead ? 'h-[4.75rem]' : 'h-14';

  return (
    <div className="flex flex-col gap-2" onMouseLeave={() => setHovered(null)}>
      {/* One row over the lanes: the editing tools, at its right. Zoom is Ctrl + scroll on the lanes, no buttons. */}
      {toolbar && <div className="flex flex-wrap items-center justify-end gap-2">{toolbar}</div>}

      {/* The arrange view, as in REAPER: track headers on the left, the ruler and lanes on the right, the scroll bar along their foot. */}
      <div className="rounded-xl border border-edge bg-slate-950/50 overflow-hidden">
        <div
          ref={zoom.lanesRef}
          className={`grid ${trackHead ? 'grid-cols-[12.5rem_minmax(0,1fr)]' : 'grid-cols-[5.5rem_minmax(0,1fr)]'}`}
          style={{ overflowX: 'clip' }}
        >
          {/* Ruler: a click puts the playhead there, a drag scrubs it */}
          <div className="flex items-center px-2.5 border-r border-b border-edge bg-slate-900/80 font-mono text-[10.5px] text-slate-500 tabular-nums">
            {formatClock(total)} in all
          </div>
          <div className="relative h-7 border-b border-edge bg-slate-900/60 overflow-hidden">
            <TimelineRuler zoom={zoom} marks onSeek={(t) => onSeek(Math.max(0, Math.min(total, t)))} />
            {/* The playhead's head, on the ruler as in DaVinci Resolve */}
            <Playhead ref={playheadRef(3)} cap />
          </div>

          {/* Original */}
          {trackHead ? (
            headCell('original', trackHead('source'))
          ) : (
            headCell('original', <span className={laneLabel}>Original</span>)
          )}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Original position"
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(currentTime)}
            ref={laneRef}
            className={`relative ${laneHeight} border-b border-edge overflow-hidden cursor-default transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-indigo-400 ${silent?.source ? 'opacity-40' : ''}`}
            onClick={seekOn('source')}
            onKeyDown={nudge}
            onWheel={onWheel}
          >
            <div ref={zoom.strip} className="absolute inset-0">
            {sourceEnd > 0 && sourceEnd < end && (
              <span
                aria-hidden="true"
                className="absolute top-1 bottom-1 rounded border border-dashed border-slate-600/70 bg-slate-800/40 pointer-events-none flex items-center overflow-hidden"
                style={{ left: `${Math.max(0, pct(sourceEnd))}%`, right: `${(-ahead / WINDOW_SECONDS) * 100}%` }}
              >
                <span className="px-2 text-[11px] text-slate-400 whitespace-nowrap">Original ends {formatClock(sourceEnd)}</span>
              </span>
            )}
            <PassageLane
              parts={sourceParts}
              view={view}
              tone={TRACK_TONES.original}
              data={sourcePeaks}
              gapColor="rgba(171, 173, 181, 0.3)"
              quiet={0.82}
              from={windowStart}
              span={WINDOW_SECONDS + ahead}
              className="top-0 left-0 h-full"
              style={{ width: `${((WINDOW_SECONDS + ahead) / WINDOW_SECONDS) * 100}%` }}
            />
            {frames(sourceParts)}
            {visible.map((u, i) => (
              <span
                key={u.index}
                onMouseEnter={() => setHovered(u.index)}
                onMouseLeave={unhover(u.index)}
                onClick={seekLine(u.srcStart)}
                title={`Line ${u.index + 1} · original\n${u.sourceText}`}
                className="absolute top-px bottom-px rounded-[1px]"
                style={{ left: `${pct(u.srcStart)}%`, width: `${Math.max(view.far ? 0.1 : 0.3, pct(reach(u.srcEnd, visible[i + 1]?.srcStart)) - pct(u.srcStart))}%`, ...ring(u) }}
              />
            ))}
            </div>
            <Playhead ref={playheadRef(0)} />
          </div>

          {/* Dub */}
          {trackHead ? (
            headCell('dub', trackHead('synth'))
          ) : (
            headCell('dub', <span className={laneLabel}>Synced</span>)
          )}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Synced dub position"
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(currentTime)}
            className={`relative ${laneHeight} border-b border-edge overflow-hidden cursor-default transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-indigo-400 ${silent?.synth ? 'opacity-40' : ''}`}
            onClick={seekOn('synth')}
            onKeyDown={nudge}
            onWheel={onWheel}
          >
            <div ref={zoom.strip} className="absolute inset-0">
            <PassageLane
              parts={dubParts}
              view={view}
              tone={TRACK_TONES.dub}
              data={dubPeaks}
              gapColor="rgba(171, 173, 181, 0.3)"
              from={windowStart}
              span={WINDOW_SECONDS + ahead}
              className="top-0 left-0 h-full"
              style={{ width: `${((WINDOW_SECONDS + ahead) / WINDOW_SECONDS) * 100}%` }}
            />
            {frames(dubParts)}
            {visible.map((u, i) =>
              u.placedStart === null || u.placedEnd === null ? null : (
                <span
                  key={u.index}
                  onMouseEnter={() => setHovered(u.index)}
                  onMouseLeave={unhover(u.index)}
                  onClick={seekLine(u.placedStart)}
                  title={`Line ${u.index + 1} · ${landedAs(u)}\n${u.text}`}
                  className="absolute top-px bottom-px rounded-[1px]"
                  style={{ left: `${pct(u.placedStart)}%`, width: `${Math.max(view.far ? 0.1 : 0.3, pct(reach(u.placedEnd, visible[i + 1]?.placedStart)) - pct(u.placedStart))}%`, ...ring(u) }}
                />
              )
            )}
            </div>
            <Playhead ref={playheadRef(2)} />
          </div>

          {/* The scroll bar, along the foot of the lanes */}
          <div className="border-r border-edge bg-slate-900/80" />
          <div className="px-1 py-px bg-slate-950/60">
            <TimelineScrollbar inset total={total} windowStart={zoom.viewStart()} windowSeconds={WINDOW_SECONDS} currentTime={currentTime} onScroll={scrollTo} />
          </div>
        </div>
        {/*
         * Mock B (2026-12-19, docs/dub-transport-mocks.html): the transport is the timeline's own foot, in its frame.
         * The line under the pointer, else the one heard: its original and its dub, small, one under the other.
         */}
        <div className="flex items-center gap-1.5 h-[54px] px-2.5 border-t border-edge bg-slate-900/70 min-w-0">
          {onPrevLine && (
            <button type="button" onClick={onPrevLine} aria-label="Previous line" title="Previous line" className="w-8 h-8 shrink-0 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
              <ChevronsLeft className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setFollow(true);
              onTogglePlay();
            }}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="w-9 h-9 shrink-0 rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center cursor-default"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>
          {onNextLine && (
            <button type="button" onClick={onNextLine} aria-label="Next line" title="Next line" className="w-8 h-8 shrink-0 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
              <ChevronsRight className="w-4 h-4" />
            </button>
          )}
          <span className="shrink-0 px-3 font-mono text-[14px] font-semibold text-slate-100 tabular-nums" title="Space play · Home start · End end · Shift+Z whole track · ← → 5 s">
            <span className="inline-block text-right" style={{ minWidth: `${formatClock(total).length}ch` }}>{formatClock(currentTime)}</span> <span className="text-[11px] font-normal text-slate-500">/ {formatClock(total)}</span>
          </span>
          {/* Only the two lines, small (user, 2026-12-19): the original above, the dub under it; nothing else */}
          <span className="flex-1 min-w-0 self-stretch flex flex-col justify-center px-3 border-l border-edge text-[12px] leading-[21px] whitespace-nowrap" aria-live="polite">
            {focus ? (
              <>
                <span className="truncate text-slate-500" title={focus.sourceText}>{focus.sourceText}</span>
                <span className="truncate text-slate-200" title={focus.text}>{focus.text}</span>
              </>
            ) : (
              <span className="truncate text-slate-500">Press play, or point at a line</span>
            )}
          </span>
          {transportExtras && <span className="shrink-0 flex items-center gap-2 pl-1">{transportExtras}</span>}
        </div>
      </div>
    </div>
  );
};

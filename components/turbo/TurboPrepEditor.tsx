import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, AudioWaveform, FolderOpen, Maximize, Maximize2, Mic, Minimize, Pause, Play, ScrollText, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import type { WaveAudio } from '../../services/waveform';
import { Playhead, TimelineRuler, TimelineScrollbar, formatTimecode, useTimelineZoom, useWindowPlayheads, wheelScroll } from '../TimelineControls';
import { WindowWaveform, usePeaks } from '../WindowWaveform';
import { PageScrollLock } from '../usePageScrollLock';
import { TURBO_BAR_HEIGHT, useTurboTop } from './TurboMode';
import { TurboScriptPanel, type TurboScriptLine } from './TurboScriptPanel';

/** The panels Turbo's editor has before Video edit can open: the media, the script, the voices, and Dub & sync. */
export type TurboPrepPane = 'media' | 'script' | 'voices' | 'dub';

/** A line on the timeline before the dub: where the original says it, and the speaker's colour. */
export interface TurboPrepLine extends TurboScriptLine {
  color?: string;
}

const PANEL = 'rounded-[14px] border border-edge bg-[linear-gradient(180deg,#131418_0%,#101114_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,.035)]';
const HEADS = 200;
const PANE_WIDTH = 440;

/**
 * Turbo before the dub: the same editor layout as Video edit (the picture,
 * panels on the left, tracks along the bottom) for the pages that come before
 * a dub exists: the script, the voices, and Dub & sync. Read-only on the
 * timeline: the lines sit where the original says them, and a click plays
 * from there. Once the dub is made, Video edit takes over.
 */
export const TurboPrepEditor: React.FC<{
  pane: TurboPrepPane | null;
  onPaneChange: (pane: TurboPrepPane | null) => void;
  targetLanguage: string;
  /** A file is in: without one the picture says where to start. */
  hasMedia: boolean;
  video: { url: string; name: string } | null;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  total: number;
  buffer: WaveAudio | null;
  /** The synced dub, once there is one and no video to edit it in: a lane under the original. */
  dub?: WaveAudio | null;
  lines: TurboPrepLine[];
  renderPanel: (pane: 'media' | 'voices' | 'dub') => React.ReactNode;
  /** The Script panel's editing: Translate and the like over it, the words typed in, Enter cutting a line. */
  scriptProps?: Partial<React.ComponentProps<typeof TurboScriptPanel>>;
  /** A sound-only project with a synced dub: the real Edit timing editor, in place of the read-only lanes. */
  editTimeline?: React.ReactNode;
}> = ({ pane, onPaneChange, targetLanguage, hasMedia, video, currentTime, isPlaying, getLiveTime, onSeek, onTogglePlay, total, buffer, dub = null, lines, renderPanel, scriptProps, editTimeline }) => {
  const top = useTurboTop();
  const videoRef = useRef<HTMLVideoElement>(null);
  const tcRef = useRef<HTMLSpanElement>(null);
  const length = Math.max(1, total);
  // The same zoom as Edit timing and Video edit: Ctrl + wheel, + and −, Shift + Z; a wheel turn scrolls through time.
  const zoom = useTimelineZoom(length, currentTime, { wheelScrollsTime: true });
  const { windowStart, windowSeconds } = zoom;
  const playheadRef = useWindowPlayheads({
    reportedTime: currentTime,
    isPlaying,
    getLiveTime,
    windowStart,
    windowSeconds,
    follow: zoom.follow,
    onFollow: zoom.followTo,
  });
  // Play follows the playhead again, after a scroll or zoom by hand stopped it.
  useEffect(() => {
    if (isPlaying) zoom.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);
  const peaks = usePeaks(buffer);
  const dubPeaks = usePeaks(dub);

  // Full screen for the picture, as in Video edit: Ctrl+F (or the button) opens it, Ctrl+F again or Esc leaves it.
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }, []);
  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const escape = e.key === 'Escape' && document.fullscreenElement === stageRef.current;
      const shortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
      if (!escape && !shortcut) return;
      // With a window open over the editor, Ctrl+F is left to it; without a picture there is nothing to show.
      if (shortcut && (!stageRef.current || document.querySelector('[role="dialog"][aria-modal="true"]'))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) void toggleFullscreen();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [toggleFullscreen]);

  // The picture follows the sound's clock: it plays and pauses with it, and jumps when it has drifted.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isPlaying) void v.play().catch(() => {});
    else v.pause();
  }, [isPlaying, video?.url]);
  useEffect(() => {
    const v = videoRef.current;
    if (v && Math.abs(v.currentTime - currentTime) > (isPlaying ? 0.3 : 0.04)) v.currentTime = currentTime;
  }, [currentTime, isPlaying]);

  // The big timecode, every frame while playing.
  useEffect(() => {
    const place = (t: number) => {
      if (tcRef.current) tcRef.current.textContent = formatTimecode(t);
    };
    place(currentTime);
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      place(getLiveTime?.() ?? currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [currentTime, isPlaying, getLiveTime]);

  const jump = (t: number) => {
    zoom.setFollow(true);
    onSeek(Math.min(length, Math.max(0, t)));
  };
  // A click or drag on the lanes puts the playhead there, as on the ruler.
  const seekAt = (clientX: number) => {
    const box = zoom.lanesRef.current?.getBoundingClientRect();
    if (!box) return;
    onSeek(Math.min(length, Math.max(0, zoom.viewStart() + ((clientX - box.left) / Math.max(1, box.width)) * windowSeconds)));
  };
  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    zoom.setFollow(false);
    seekAt(e.clientX);
  };
  const endScrub = () => zoom.setFollow(true);

  /** The line the playhead is in, or the last one before it. */
  const lineAt = (t: number) => {
    let at = -1;
    lines.forEach((l, i) => {
      if (l.start <= t + 1e-3) at = i;
    });
    return at;
  };
  // Keys, as in Edit timing: Shift + Z whole track and back, + and − zoom, Home and End, ← and → line to line, / plays the line.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    // The Edit timing editor has these keys itself.
    if (editTimeline) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const k = e.key;
    const now = getLiveTime?.() ?? currentTime;
    if (e.shiftKey && k.toLowerCase() === 'z') zoom.toggleFit();
    else if (k === '=' || k === '+') zoom.zoomBy(0.5);
    else if (k === '-' || k === '_') zoom.zoomBy(2);
    else if (k === 'Home') jump(0);
    else if (k === 'End') jump(length);
    else if (k === 'ArrowRight' || k === 'ArrowLeft') {
      if (lines.length === 0) return;
      const at = lineAt(now);
      const back = at >= 0 && now - lines[at].start > 0.3 ? at : at - 1;
      jump(lines[k === 'ArrowRight' ? Math.min(lines.length - 1, at + 1) : Math.max(0, back)].start);
    } else if (k === '/') {
      const at = lineAt(now);
      if (at < 0) return;
      jump(Math.max(0, lines[at].start - 0.3));
      if (!isPlaying) onTogglePlay();
    } else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const pct = (t: number) => `${((t - windowStart) / windowSeconds) * 100}%`;
  const onScreen = (from: number, to: number) => to >= windowStart - 1 && from <= windowStart + windowSeconds + 1;
  const panes: [TurboPrepPane, string, React.ReactNode, string][] = [
    ['media', 'Media', <FolderOpen key="i" className="w-3.5 h-3.5" />, 'The file, its languages and speakers, and Transcribe'],
    ['script', 'Script', <ScrollText key="i" className="w-3.5 h-3.5" />, 'Every line with the original under it; a click plays from it'],
    ['voices', 'Voices', <Mic key="i" className="w-3.5 h-3.5" />, 'Who speaks, and the voice each one gets'],
    ['dub', 'Dub', <AudioLines key="i" className="w-3.5 h-3.5" />, 'Dub & sync: what it uses, and starting it'],
  ];
  const translated = lines.some((l) => l.source);
  const rows: { badge: string; name: string; sub: string; h: number; lane: React.ReactNode }[] = [
    {
      badge: 'ST1',
      name: 'Script',
      sub: `${lines.length} lines · ${translated ? targetLanguage : 'not translated'}`,
      h: 30,
      lane: lines.filter((l) => onScreen(l.start, l.end)).map((l) => (
        <span
          key={l.key}
          title={`${l.speaker ? `${l.speaker}: ` : ''}${l.target}`}
          className="absolute top-[3px] bottom-[3px] rounded-[3px] overflow-hidden px-1 text-[10.5px] leading-[24px] whitespace-nowrap text-white/90 shadow-[inset_0_0_0_1px_rgba(0,0,0,.5)]"
          style={{ left: pct(l.start), width: pct(Math.max(0.05, l.end - l.start)), background: `${l.color ?? '#6b7280'}66` }}
        >
          {l.target}
        </span>
      )),
    },
    ...(video
      ? [
          {
            badge: 'V1',
            name: 'Video',
            sub: '1 clip',
            h: 40,
            lane: (
              <span
                className="absolute inset-y-[3px] rounded-[3px] bg-[#2b4870] shadow-[inset_0_0_0_1px_rgba(0,0,0,.55)] px-1.5 flex items-end pb-0.5 text-[10.5px] text-white/90 truncate"
                style={{ left: pct(0), width: `${(length / windowSeconds) * 100}%` }}
              >
                {video.name}
              </span>
            ),
          },
        ]
      : []),
    {
      badge: 'A1',
      name: 'Original',
      sub: 'source sound',
      h: 56,
      lane: (
        <span className="absolute inset-y-[3px] left-0 right-0 overflow-hidden">
          <WindowWaveform data={peaks} from={windowStart} span={windowSeconds} spans={[{ from: 0, to: length, color: '#2f9a62' }]} className="text-emerald-400/60" look="clips" muted />
        </span>
      ),
    },
    ...(dub
      ? [
          {
            badge: 'A2',
            name: `${targetLanguage} dub`,
            sub: 'the synced dub',
            h: 56,
            lane: (
              <span className="absolute inset-y-[3px] left-0 right-0 overflow-hidden">
                <WindowWaveform data={dubPeaks} from={windowStart} span={windowSeconds} spans={[{ from: 0, to: dub.duration, color: '#5b5fc7' }]} className="text-indigo-300/60" look="clips" muted />
              </span>
            ),
          },
        ]
      : []),
  ];

  return (
    <div
      role="region"
      aria-label="Turbo editor"
      className="fixed inset-x-0 z-[45] flex flex-col bg-[#08090a] text-slate-100 turbo-ve"
      style={{ top, bottom: TURBO_BAR_HEIGHT }}
    >
      <PageScrollLock />
      <div role="toolbar" aria-label="Panels" className="h-9 shrink-0 flex items-center gap-0.5 px-2 border-b border-black bg-[#17181b]">
        {panes.map(([id, label, icon, hint]) => {
          const on = pane === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onPaneChange(on ? null : id)}
              title={on ? `Hide ${label}` : hint}
              className={`h-7 px-2.5 rounded-md flex items-center gap-1.5 text-[12px] cursor-default ${on ? 'text-slate-100 [&>*:first-child]:text-violet-300' : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'}`}
            >
              {icon}
              {label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 flex flex-col p-3 gap-3">
        <div className="flex-1 min-h-0 flex gap-3">
          {pane && (
            <aside aria-label={pane === 'media' ? 'Media' : pane === 'script' ? 'Script' : pane === 'voices' ? 'Voices' : 'Dub'} className={`${PANEL} shrink-0 min-h-0 flex flex-col overflow-hidden`} style={{ width: PANE_WIDTH }}>
              {pane === 'script' ? (
                <>
                  <div className="h-11 shrink-0 flex items-center gap-2 px-3 border-b border-edge">
                    <ScrollText className="w-4 h-4 text-violet-300" aria-hidden="true" />
                    <span className="text-[13px] font-semibold">Script</span>
                    <span className="text-[11px] text-slate-500 truncate">{translated ? `${targetLanguage} · ${lines.length} lines` : `Not translated yet · ${lines.length} lines`}</span>
                  </div>
                  <div className="flex-1 min-h-0 flex flex-col">
                    <TurboScriptPanel
                      lines={lines}
                      time={currentTime}
                      playing={isPlaying}
                      onSeek={onSeek}
                      {...scriptProps}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="h-11 shrink-0 flex items-center gap-2 px-3 border-b border-edge">
                    {pane === 'media' ? (
                      <FolderOpen className="w-4 h-4 text-violet-300" aria-hidden="true" />
                    ) : pane === 'voices' ? (
                      <Mic className="w-4 h-4 text-violet-300" aria-hidden="true" />
                    ) : (
                      <AudioLines className="w-4 h-4 text-violet-300" aria-hidden="true" />
                    )}
                    <span className="text-[13px] font-semibold">{pane === 'media' ? 'Media' : pane === 'voices' ? 'Voices' : 'Dub'}</span>
                    <span className="text-[11px] text-slate-500 truncate">
                      {pane === 'media' ? 'The file, its languages, Transcribe' : pane === 'voices' ? 'Who speaks, and their voice' : `${targetLanguage} dub`}
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 flex flex-col gap-3 [&>*]:shrink-0">{renderPanel(pane)}</div>
                </>
              )}
            </aside>
          )}

          <section aria-label="Program" className={`${PANEL} relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden`}>
            <div ref={video ? stageRef : undefined} className="relative flex-1 min-h-0 bg-black rounded-t-[13px] overflow-hidden fullscreen:rounded-none">
              {fullscreen && (
                <button
                  type="button"
                  title="Exit full screen (Ctrl+F or Esc)"
                  aria-label="Exit full screen"
                  onClick={() => void toggleFullscreen()}
                  className="absolute top-3 right-3 z-30 w-9 h-9 grid place-items-center rounded-md bg-black/60 text-white hover:bg-slate-800 focus-visible:outline-white"
                >
                  <Minimize className="w-4 h-4" />
                </button>
              )}
              {fullscreenError && (
                <span role="status" className="absolute bottom-2 left-2 z-30 rounded bg-slate-900 px-2 py-1 text-xs text-amber-200">
                  Full screen is unavailable in this window.
                </span>
              )}
              {!hasMedia ? (
                <div className="absolute inset-0 grid place-items-center text-center p-6">
                  <div className="flex flex-col items-center gap-2 text-slate-500">
                    <Upload className="w-8 h-8" aria-hidden="true" />
                    <span className="text-[12.5px]">Drop a video or a sound file on Media to start</span>
                  </div>
                </div>
              ) : video ? (
                <video ref={videoRef} src={video.url} muted playsInline preload="auto" className="absolute inset-0 w-full h-full object-contain" />
              ) : (
                <div className="absolute inset-0 grid place-items-center text-center p-6">
                  <div className="flex flex-col items-center gap-2 text-slate-500">
                    <AudioWaveform className="w-8 h-8" aria-hidden="true" />
                    <span className="text-[12.5px]">Sound only: no picture in this project</span>
                  </div>
                </div>
              )}
            </div>
            <div className="h-11 shrink-0 flex items-center gap-3 px-3 border-t border-edge">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                title={isPlaying ? 'Pause (Space)' : 'Play the original (Space)'}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 grid place-items-center cursor-default"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 translate-x-[1px]" />}
              </button>
              <span className="font-mono tabular-nums text-[12px] text-slate-300">
                {formatTimecode(currentTime)} <span className="text-slate-600">/ {formatTimecode(length)}</span>
              </span>
              <span className="ml-auto text-[11px] text-slate-500">{dub ? 'The dub plays as picked in the Dub panel' : 'The original plays until the dub is made'}</span>
              {video && (
                <button
                  type="button"
                  title="Full screen (Ctrl+F)"
                  aria-label="Full screen"
                  aria-keyshortcuts="Control+F Meta+F"
                  onClick={() => void toggleFullscreen()}
                  className="w-8 h-8 rounded-md grid place-items-center text-slate-300 hover:text-white hover:bg-white/5 cursor-default"
                >
                  <Maximize className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>
        </div>

        {editTimeline ? (
          <section aria-label="Timeline" className={`${PANEL} shrink min-h-0 max-h-[68%] overflow-y-auto custom-scrollbar`}>
            {editTimeline}
          </section>
        ) : (
        <section aria-label="Timeline" className={`${PANEL} shrink-0 overflow-hidden`}>
          {/* The zoom, as on Edit timing: out, in, the whole track (Shift + Z), and how much is on screen. */}
          <div className="h-9 flex items-center gap-1 px-2 border-b border-edge text-[11px] text-slate-400">
            <span className="font-semibold text-[12px] text-slate-200 mr-2">Timeline</span>
            <span className="text-slate-500 truncate">{dub ? 'The dub under the original: add the video on Media to edit it in Video edit' : 'Before the dub: the lines sit where the original says them'}</span>
            <span className="ml-auto flex items-center gap-0.5" role="group" aria-label="Zoom">
              <button type="button" onClick={() => zoom.zoomBy(2)} disabled={!zoom.zoomed} title="Zoom out (−, or Ctrl + scroll)" aria-label="Zoom out" className="h-7 w-7 rounded-md grid place-items-center text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-35 cursor-default">
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="min-w-[3.75rem] text-center font-mono tabular-nums" title="Seconds on screen">
                {windowSeconds >= 60 ? `${Math.floor(windowSeconds / 60)}:${String(Math.round(windowSeconds % 60)).padStart(2, '0')}` : `${windowSeconds.toFixed(windowSeconds < 10 ? 1 : 0)} s`}
              </span>
              <button type="button" onClick={() => zoom.zoomBy(0.5)} disabled={!zoom.canZoomIn} title="Zoom in (=, or Ctrl + scroll)" aria-label="Zoom in" className="h-7 w-7 rounded-md grid place-items-center text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-35 cursor-default">
                <ZoomIn className="w-4 h-4" />
              </button>
              <button type="button" onClick={zoom.toggleFit} title="Whole track, and back to the zoom it left (Shift + Z)" aria-label="Fit" className="h-7 w-7 rounded-md grid place-items-center text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </span>
          </div>
          <div className="pro-heads grid" style={{ gridTemplateColumns: `${HEADS}px 1fr` }}>
            <div className="flex flex-col border-r border-edge text-[11px] text-slate-400">
              <div data-timecell className="h-8 px-3 flex flex-col justify-center font-mono tabular-nums leading-[1.15] whitespace-nowrap border-b border-edge">
                <span ref={tcRef} className="text-[13px] font-semibold text-slate-100">
                  {formatTimecode(currentTime)}
                </span>
                <span className="text-[10.5px] text-slate-500">of {formatTimecode(length)}</span>
              </div>
              {rows.map((r) => (
                <div key={r.badge} data-badge={r.badge} className="calm-row px-2 flex flex-col justify-center border-t border-edge/80 first:border-t-0 overflow-hidden" style={{ height: r.h }}>
                  <span className="truncate text-[11.5px] text-slate-200">{r.name}</span>
                  {r.h >= 36 && <span className="truncate text-[10px] text-slate-500">{r.sub}</span>}
                </div>
              ))}
            </div>
            <div
              ref={zoom.lanesRef}
              className="relative min-w-0 select-none overflow-hidden"
              onWheel={wheelScroll(windowSeconds, (seconds) => zoom.smoothScrollTo(zoom.viewStart() + seconds))}
            >
              <div className="relative h-8 border-b border-edge bg-[#141517]">
                <TimelineRuler zoom={zoom} marks timecode onSeek={(t) => onSeek(Math.min(length, Math.max(0, t)))} />
              </div>
              <div onPointerDown={startScrub} onPointerMove={(e) => e.buttons === 1 && seekAt(e.clientX)} onPointerUp={endScrub} onPointerCancel={endScrub}>
                {rows.map((r) => (
                  <div key={r.badge} className="relative border-t border-edge/80 first:border-t-0 overflow-hidden" style={{ height: r.h }}>
                    {r.lane}
                  </div>
                ))}
              </div>
              <Playhead ref={playheadRef(0)} cap className="z-10" />
            </div>
          </div>
          <div className="pl-[200px]">
            <TimelineScrollbar total={length} windowStart={windowStart} windowSeconds={windowSeconds} currentTime={currentTime} onScroll={(start) => zoom.scrollTo(start)} inset />
          </div>
        </section>
        )}
      </div>
    </div>
  );
};

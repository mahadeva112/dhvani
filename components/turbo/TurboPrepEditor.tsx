import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, AudioWaveform, Clapperboard, Mic, Pause, Play, ScrollText } from 'lucide-react';
import { computePeaks, type WaveAudio } from '../../services/waveform';
import { formatTimecode } from '../TimelineControls';
import { TURBO_BAR_HEIGHT } from './TurboMode';
import { TurboScriptPanel, type TurboScriptLine } from './TurboScriptPanel';

/** The panels Turbo's editor has before the dub: the script, the voices, and Dub & sync. */
export type TurboPrepPane = 'script' | 'voices' | 'dub';

/** A line on the timeline before the dub: where the original says it, and the speaker's colour. */
export interface TurboPrepLine extends TurboScriptLine {
  color?: string;
}

const PANEL = 'rounded-[14px] border border-edge bg-[linear-gradient(180deg,#131418_0%,#101114_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,.035)]';
const HEADS = 200;
const PANE_WIDTH = 440;

/** Each pixel's lowest and highest sample (-1..1) across the whole sound, from the coarsest peaks fine enough. */
const columns = (audio: WaveAudio, width: number): Float32Array => {
  const peaks = computePeaks(audio);
  const out = new Float32Array(width * 2);
  const levels = [...peaks.levels].filter((l) => l.max.length > 0).sort((a, b) => a.max.length - b.max.length);
  const level = levels.find((l) => l.max.length >= width) ?? levels[levels.length - 1];
  if (!level) return out;
  const n = level.max.length;
  for (let x = 0; x < width; x++) {
    const from = Math.floor((x * n) / width);
    const to = Math.max(from + 1, Math.floor(((x + 1) * n) / width));
    let lo = 0;
    let hi = 0;
    for (let i = from; i < to && i < n; i++) {
      if (level.min[i] < lo) lo = level.min[i];
      if (level.max[i] > hi) hi = level.max[i];
    }
    out[x * 2] = lo / 32767;
    out[x * 2 + 1] = hi / 32767;
  }
  return out;
};

/** The original's sound drawn as a wave across the lane, at its true level. */
const Wave: React.FC<{ buffer: WaveAudio | null; color: string }> = ({ buffer, color }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const peaks = useMemo(() => (buffer && width > 0 ? columns(buffer, width) : null), [buffer, width]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const h = el.clientHeight;
    el.width = Math.round(width * dpr);
    el.height = Math.round(h * dpr);
    const g = el.getContext('2d');
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, h);
    g.fillStyle = color;
    const mid = h / 2;
    // True level, as the app's waves are drawn: no stretching quiet audio to fill the lane.
    for (let x = 0; x < width; x++) {
      const top = mid - Math.max(0.5, peaks[x * 2 + 1] * (mid - 1));
      const bottom = mid - Math.min(-0.5, peaks[x * 2] * (mid - 1));
      g.fillRect(x, top, 1, bottom - top);
    }
  }, [peaks, width, color]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full" aria-hidden="true" />;
};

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
  projectName: string;
  targetLanguage: string;
  video: { url: string; name: string } | null;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  total: number;
  buffer: WaveAudio | null;
  lines: TurboPrepLine[];
  renderPanel: (pane: 'voices' | 'dub') => React.ReactNode;
  onEditScript: () => void;
}> = ({ pane, onPaneChange, projectName, targetLanguage, video, currentTime, isPlaying, getLiveTime, onSeek, onTogglePlay, total, buffer, lines, renderPanel, onEditScript }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const tcRef = useRef<HTMLSpanElement>(null);
  const length = Math.max(1, total);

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

  // The playhead and the big timecode, every frame while playing.
  useEffect(() => {
    const place = (t: number) => {
      if (headRef.current) headRef.current.style.left = `${Math.min(100, Math.max(0, (t / length) * 100))}%`;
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
  }, [currentTime, isPlaying, getLiveTime, length]);

  const seekAt = (clientX: number) => {
    const box = lanesRef.current?.getBoundingClientRect();
    if (!box) return;
    onSeek(Math.min(length, Math.max(0, ((clientX - box.left) / Math.max(1, box.width)) * length)));
  };
  const startScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  };

  // Ruler marks: about one label every 110 px at the lanes' width.
  const [lanesWidth, setLanesWidth] = useState(800);
  useEffect(() => {
    const el = lanesRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLanesWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].find((s) => (s / length) * lanesWidth >= 110) ?? 3600;
  const marks: number[] = [];
  for (let t = 0; t <= length; t += step) marks.push(t);

  const pct = (t: number) => `${(t / length) * 100}%`;
  const panes: [TurboPrepPane, string, React.ReactNode, string][] = [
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
      lane: lines.map((l) => (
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
              <span className="absolute inset-y-[3px] left-0 right-0 rounded-[3px] bg-[#2b4870] shadow-[inset_0_0_0_1px_rgba(0,0,0,.55)] px-1.5 flex items-end pb-0.5 text-[10.5px] text-white/90 truncate">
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
        <span className="absolute inset-y-[3px] left-0 right-0 rounded-[3px] bg-[#1d3a2c] shadow-[inset_0_0_0_1px_rgba(0,0,0,.55)] overflow-hidden">
          <Wave buffer={buffer} color="#6fd39b" />
        </span>
      ),
    },
  ];

  return (
    <div
      role="region"
      aria-label="Turbo editor"
      className="fixed inset-x-0 top-0 z-[45] flex flex-col bg-[#08090a] text-slate-100 turbo-ve"
      style={{ bottom: TURBO_BAR_HEIGHT }}
    >
      <header className="h-12 shrink-0 flex items-center gap-3 px-4 border-b border-black bg-[#111214]">
        <span className="w-7 h-7 rounded-lg bg-violet-500/15 grid place-items-center">
          <Clapperboard className="w-4 h-4 text-violet-300" aria-hidden="true" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[13.5px] font-semibold truncate">{projectName}</div>
          <div className="text-[11px] text-slate-500">{targetLanguage} dub · before the dub</div>
        </div>
        <span className="ml-auto text-[11.5px] text-slate-500">Edit and Deliver open here once the dub is made.</span>
      </header>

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
            <aside aria-label={pane === 'script' ? 'Script' : pane === 'voices' ? 'Voices' : 'Dub'} className={`${PANEL} shrink-0 min-h-0 flex flex-col overflow-hidden`} style={{ width: PANE_WIDTH }}>
              {pane === 'script' ? (
                <>
                  <div className="h-11 shrink-0 flex items-center gap-2 px-3 border-b border-edge">
                    <ScrollText className="w-4 h-4 text-violet-300" aria-hidden="true" />
                    <span className="text-[13px] font-semibold">Script</span>
                    <span className="text-[11px] text-slate-500 truncate">{translated ? `${targetLanguage} · ${lines.length} lines` : `Not translated yet · ${lines.length} lines`}</span>
                  </div>
                  <div className="flex-1 min-h-0 flex flex-col">
                    <TurboScriptPanel lines={lines} time={currentTime} playing={isPlaying} onSeek={onSeek} onEdit={onEditScript} editLabel={translated ? 'Change wording in Review' : 'Translate in Review'} />
                  </div>
                </>
              ) : (
                <>
                  <div className="h-11 shrink-0 flex items-center gap-2 px-3 border-b border-edge">
                    {pane === 'voices' ? <Mic className="w-4 h-4 text-violet-300" aria-hidden="true" /> : <AudioLines className="w-4 h-4 text-violet-300" aria-hidden="true" />}
                    <span className="text-[13px] font-semibold">{pane === 'voices' ? 'Voices' : 'Dub'}</span>
                    <span className="text-[11px] text-slate-500 truncate">{pane === 'voices' ? 'Who speaks, and their voice' : `${targetLanguage} dub`}</span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 flex flex-col gap-3 [&>*]:shrink-0">{renderPanel(pane)}</div>
                </>
              )}
            </aside>
          )}

          <section aria-label="Program" className={`${PANEL} relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden`}>
            <div className="relative flex-1 min-h-0 bg-black rounded-t-[13px] overflow-hidden">
              {video ? (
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
              <span className="ml-auto text-[11px] text-slate-500">The original plays until the dub is made</span>
            </div>
          </section>
        </div>

        <section aria-label="Timeline" className={`${PANEL} shrink-0 overflow-hidden`}>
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
            <div ref={lanesRef} className="relative min-w-0 select-none" onPointerDown={startScrub} onPointerMove={(e) => e.buttons === 1 && seekAt(e.clientX)}>
              <div className="relative h-8 border-b border-edge bg-[#141517]" aria-hidden="true">
                {marks.map((t) => (
                  <span key={t} className="absolute bottom-0 h-full border-l border-white/10" style={{ left: pct(t) }}>
                    <span className="absolute top-1 left-1 font-mono text-[10px] text-slate-500 whitespace-nowrap">{formatTimecode(t)}</span>
                  </span>
                ))}
              </div>
              {rows.map((r) => (
                <div key={r.badge} className="relative border-t border-edge/80 first:border-t-0" style={{ height: r.h }}>
                  {r.lane}
                </div>
              ))}
              <span ref={headRef} aria-hidden="true" className="absolute top-0 bottom-0 w-px bg-[#ff4d4d] pointer-events-none z-10" style={{ left: pct(currentTime) }} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

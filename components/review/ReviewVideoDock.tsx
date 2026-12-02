import React, { useEffect, useRef } from 'react';
import { Film, Pause, Play, RefreshCw, Repeat, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from '../ReviewVideoPanel';
import { useLiveTime } from '../useLiveTime';

/** One line under the video: a cue, on the original's clock. */
export interface ReviewDockLine {
  id: string;
  start: number;
  end: number;
  /** The dub language's words, as the list has them now. */
  text: string;
  /** The original's words. */
  source: string;
  /** How it fits its room, as its row in the list says it. */
  fit?: { label: string; tone: 'ok' | 'tight' | 'long' | 'short' } | null;
}

const RATES = [0.75, 1, 1.25, 1.5];
const FIT_TONE = {
  ok: 'text-emerald-300 bg-emerald-500/15',
  tight: 'text-amber-300 bg-amber-500/15',
  long: 'text-rose-300 bg-rose-500/15',
  short: 'text-sky-300 bg-sky-500/15',
} as const;
/** After the list is scrolled by hand, it leaves the playing line alone this long. */
const HAND_SCROLL_MS = 4000;

const clockText = (t: number) => {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

/** The line playing at `t`: the last one started by then (-1 before the first). */
const lineAt = (lines: ReviewDockLine[], t: number) => {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t + 0.001) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
};

const iconBtn =
  'w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-md text-slate-100 hover:bg-white/15 cursor-default disabled:opacity-40';

/**
 * Review's video, docked to the right of the line list (Mock A): the silent
 * picture on the original's clock, with the play controls inside it, as in a
 * media player, and the lines under it, the playing one large and kept in
 * view. Its controls drive the same player as the one at the bottom.
 */
export const ReviewVideoDock: React.FC<
  ReviewClock & {
    video: ReviewVideo;
    /** The original's length, seconds. */
    duration: number;
    lines: ReviewDockLine[];
    /** Moves the playhead to a time on the original's clock. */
    onSeek: (time: number) => void;
    onTogglePlay: () => void;
    /** Loop the current cue: shared with the player at the bottom. */
    loop: boolean;
    onLoopChange: (on: boolean) => void;
    onPlaybackRateChange?: (rate: number) => void;
    /** Original or the dub, once there is a dub to hear. */
    track?: { dub: boolean; onChange: (dub: boolean) => void } | null;
    /** Puts it away; Show video in the player brings it back. */
    onHide: () => void;
    /** Picks another video file in its place. */
    onReplace: () => void;
  }
> = ({ video, duration, lines, onSeek, onTogglePlay, loop, onLoopChange, onPlaybackRateChange, track, onHide, onReplace, ...clock }) => {
  const { currentTime, isPlaying, getLiveTime, playbackRate } = clock;
  const t = useLiveTime(currentTime, isPlaying, getLiveTime, 0.1);
  const index = lineAt(lines, t);
  const line = index >= 0 ? lines[index] : null;
  const inside = Boolean(line && t <= line.end);
  const total = Math.max(duration, lines.length ? lines[lines.length - 1].end : 0, 0.001);

  const prevLine = () => {
    if (!lines.length) return;
    // A second into a line, back restarts it, as a media player's back button does.
    if (line && inside && t - line.start > 1) return onSeek(line.start);
    onSeek(lines[Math.max(0, (inside ? index : index + 1) - 1)]?.start ?? 0);
  };
  const nextLine = () => {
    const next = lines.find((l) => l.start > t + 0.05);
    if (next) onSeek(next.start);
  };
  const again = () => {
    if (!line) return;
    onSeek(line.start);
    if (!isPlaying) onTogglePlay();
  };

  // The seek bar: press or drag anywhere on it.
  const seekRef = useRef<HTMLDivElement>(null);
  const seekAt = (clientX: number) => {
    const box = seekRef.current?.getBoundingClientRect();
    if (box && box.width > 0) onSeek(Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * total);
  };

  // The list keeps the playing line in the middle, unless it was just scrolled by hand.
  const listRef = useRef<HTMLDivElement>(null);
  const handScroll = useRef(0);
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-line="${index}"]`);
    if (!list || !row || performance.now() - handScroll.current < HAND_SCROLL_MS) return;
    list.scrollTo({ top: row.offsetTop - (list.clientHeight - row.offsetHeight) / 2, behavior: 'smooth' });
  }, [index]);
  const markHandScroll = () => {
    handScroll.current = performance.now();
  };

  const pct = (s: number) => `${(Math.min(1, Math.max(0, s / total)) * 100).toFixed(3)}%`;

  return (
    <aside aria-label="Video" className="flex flex-col min-h-[24rem] lg:min-h-0 bg-slate-950 border border-edge rounded-2xl overflow-hidden">
      <div className="flex items-center gap-1.5 h-9 px-2.5 bg-slate-900/90 border-b border-edge shrink-0">
        <Film className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[12px] text-slate-400" title={video.name}>
          {video.name}
        </span>
        <button
          type="button"
          onClick={onReplace}
          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
          aria-label="Replace the video"
          title={video.fromUpload ? 'Show another video in place of the one you uploaded' : 'Replace the video'}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onHide}
          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
          aria-label="Hide the video"
          title="Hide the video (Show video, by the play button, brings it back)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* The picture, its controls inside it: shown while paused or under the pointer. */}
      <div className="group relative shrink-0 aspect-video max-h-[55%] bg-black">
        <div className="absolute inset-0">
          <ReviewPicture video={video} {...clock} className="w-full h-full" />
        </div>
        <button
          type="button"
          onClick={onTogglePlay}
          className="absolute inset-0 cursor-default"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          <span
            className={`absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-black/55 text-white flex items-center justify-center transition-opacity ${
              isPlaying ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
            }`}
            aria-hidden="true"
          >
            {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-1" />}
          </span>
        </button>
        {inside && line && (
          <p
            className={`pointer-events-none absolute inset-x-3 text-center text-[14px] leading-snug text-white [text-shadow:0_1px_2px_#000,0_0_6px_#000] transition-[bottom] ${
              isPlaying ? 'bottom-3 group-hover:bottom-[4.75rem] group-focus-within:bottom-[4.75rem]' : 'bottom-[4.75rem]'
            }`}
          >
            {track?.dub ? line.text || line.source : line.source}
          </p>
        )}
        <div
          className={`absolute inset-x-0 bottom-0 px-2.5 pt-6 pb-2 bg-gradient-to-t from-black/85 to-transparent transition-opacity ${
            isPlaying ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
          }`}
        >
          <div
            ref={seekRef}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(t)}
            tabIndex={-1}
            className="relative h-3.5 cursor-default touch-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              seekAt(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e.clientX);
            }}
            title="Click or drag to move the playhead"
          >
            <span className="absolute inset-x-0 top-[5px] h-1 rounded-full bg-white/20" />
            {line && <span className="absolute top-[5px] h-1 bg-indigo-200/35" style={{ left: pct(line.start), width: `calc(${pct(line.end)} - ${pct(line.start)})` }} />}
            <span className="absolute left-0 top-[5px] h-1 rounded-full bg-indigo-400" style={{ width: pct(t) }} />
            <span className="absolute top-px w-3 h-3 -ml-1.5 rounded-full bg-white shadow-[0_0_0_2px_rgba(0,0,0,0.4)]" style={{ left: pct(t) }} />
          </div>
          <div className="flex items-center gap-0.5 mt-1">
            <button type="button" onClick={prevLine} className={iconBtn} aria-label="Previous line" title="Previous line (,)">
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="w-8 h-8 mx-0.5 shrink-0 rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center cursor-default"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
            <button type="button" onClick={nextLine} className={iconBtn} aria-label="Next line" title="Next line (.)">
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
            <button type="button" onClick={again} disabled={!line} className={iconBtn} aria-label="This line again" title="Play this line again">
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onLoopChange(!loop)}
              aria-pressed={loop}
              className={`${iconBtn} ${loop ? 'bg-indigo-500/30 text-indigo-200' : ''}`}
              aria-label="Loop this line"
              title={loop ? 'Looping this line (L)' : 'Loop this line (L)'}
            >
              <Repeat className="w-4 h-4" />
            </button>
            <span className="ml-1.5 font-mono text-[12px] tabular-nums text-slate-100 whitespace-nowrap">
              {clockText(t)} <span className="text-slate-400">/ {clockText(total)}</span>
            </span>
            <span className="flex-1" />
            {track && (
              <span className="inline-flex rounded-md border border-white/20 overflow-hidden text-[11px]" role="group" aria-label="What you hear">
                {([false, true] as const).map((dub) => (
                  <button
                    key={String(dub)}
                    type="button"
                    onClick={() => track.dub !== dub && track.onChange(dub)}
                    aria-pressed={track.dub === dub}
                    className={`px-2 py-1 cursor-default ${track.dub === dub ? 'bg-indigo-500/40 text-white' : 'text-slate-300 hover:bg-white/10'}`}
                  >
                    {dub ? 'Dub' : 'Original'}
                  </button>
                ))}
              </span>
            )}
            {onPlaybackRateChange && (
              <button
                type="button"
                onClick={() => onPlaybackRateChange(RATES[(RATES.indexOf(playbackRate) + 1) % RATES.length] ?? 1)}
                className="h-8 px-1.5 shrink-0 rounded-md font-mono text-[11.5px] tabular-nums text-slate-100 hover:bg-white/15 cursor-default"
                aria-label={`Playback speed ${playbackRate}×`}
                title={`Playback speed: ${RATES.map((r) => `${r}×`).join(', ')} (click to change)`}
              >
                {playbackRate}×
              </button>
            )}
          </div>
        </div>
      </div>

      {/* The lines under it: the playing one large, in the middle; a click plays from there. */}
      <div className="flex items-center gap-2 h-8 px-3 shrink-0 border-y border-edge bg-slate-900/80 text-[11px] text-slate-500">
        Lines
        <span className="font-mono tabular-nums">
          {index >= 0 ? index + 1 : 0} / {lines.length}
        </span>
      </div>
      <div ref={listRef} onWheel={markHandScroll} onTouchMove={markHandScroll} className="relative flex-1 min-h-0 overflow-y-auto py-1">
        {lines.map((l, i) => {
          const now = i === index;
          return (
            <button
              key={l.id}
              type="button"
              data-line={i}
              onClick={() => {
                handScroll.current = 0;
                onSeek(l.start);
              }}
              className={`relative block w-[calc(100%-0.75rem)] mx-1.5 my-px px-3 py-1.5 rounded-lg text-left cursor-default ${
                now ? 'bg-slate-800/70' : 'hover:bg-slate-800/40'
              }`}
              title={`Play from line ${i + 1}`}
            >
              {now && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-indigo-400" aria-hidden="true" />}
              <span className={`flex gap-2 font-mono text-[10.5px] tabular-nums ${now ? 'text-indigo-300' : 'text-slate-600'}`}>
                <span>{i + 1}</span>
                <span>{clockText(l.start)}</span>
              </span>
              <span className={`block leading-snug ${now ? 'text-[16px] text-slate-50' : 'text-[14px] text-slate-400'}`}>
                {l.text || <span className="text-slate-600">—</span>}
                {l.fit && l.text && (
                  <span className={`ml-2 inline-block align-[2px] px-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${FIT_TONE[l.fit.tone]}`}>{l.fit.label}</span>
                )}
              </span>
              <span className={`block mt-0.5 text-[12px] leading-snug ${now ? 'text-slate-400' : 'text-slate-600'}`}>{l.source}</span>
              {now && (
                <span className="block h-0.5 mt-1.5 rounded-full bg-slate-700 overflow-hidden" aria-hidden="true">
                  <span className="block h-full bg-indigo-400" style={{ width: `${Math.min(100, Math.max(0, ((t - l.start) / Math.max(0.05, l.end - l.start)) * 100))}%` }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
};

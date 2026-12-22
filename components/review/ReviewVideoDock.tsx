import React, { useRef, useState } from 'react';
import { VideoControls } from './VideoControls';
import { Film, Music, Pause, Play, RefreshCw, Repeat, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from '../ReviewVideoPanel';
import { useLiveTime } from '../useLiveTime';
import { isVideoFile } from '../../services/davinciExport';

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
 * picture on the original's clock, as large as the column allows, with the
 * play controls inside it, as in a media player, and under it only the line
 * being said. Its controls drive the same player as the one at the bottom,
 * whose play row then keeps only its edit buttons.
 *
 * A project with only sound keeps the same box (Mock A of
 * docs/review-audio-only-video-mocks.html, 2026-12-07): where the picture
 * would be, a place to drop a video and Add video; its controls play the sound.
 */
export const ReviewVideoDock: React.FC<
  ReviewClock & {
    /** Null for a project with only sound: the picture's place takes a video dropped on it. */
    video: ReviewVideo | null;
    /** Opens the file picker, for a project without a video. */
    onAdd?: () => void;
    /** A video file dropped on the box. */
    onDropFile?: (file: File) => void;
    /** The original's length, seconds. */
    duration: number;
    lines: ReviewDockLine[];
    /** Moves the playhead to a time on the original's clock. */
    onSeek: (time: number) => void;
    onTogglePlay: () => void;
    /** Loop the current cue: shared with the player at the bottom. */
    loop: boolean;
    onLoopChange: (on: boolean) => void;
    onReviewMute?: (muted: boolean) => void;
    onPlaybackRateChange?: (rate: number) => void;
    /** Original or the dub, once there is a dub to hear. */
    track?: { dub: boolean; onChange: (dub: boolean) => void } | null;
    /** Puts it away; Show video in the player brings it back. Omitted: no Hide button. */
    onHide?: () => void;
    /** Picks another video file in its place. Omitted: no Replace button. */
    onReplace?: () => void;
    /** The line being said, under the picture. Off where the list beside it already shows that line: the picture takes the room. */
    lineUnder?: boolean;
    /**
     * Small, beside the transcript before there is a script (Mock C of
     * docs/transcribe-video-mocks.html): the picture keeps its 16:9 at the
     * column's width, the controls keep only play and the line buttons, and
     * the line under it is the original's, smaller.
     */
    compact?: boolean;
    /**
     * A short strip over Tags or Grammar in the same column (Mock C of
     * docs/tags-panel-placement-mocks.html): no title row (the tabs above
     * name it), a short picture with play and the line buttons, no line under.
     */
    mini?: boolean;
    className?: string;
  }
> = ({ video, duration, lines, onSeek, onTogglePlay, loop, onLoopChange, onReviewMute, onPlaybackRateChange, track, onHide, onReplace, lineUnder = true, compact = false, mini = false, onAdd, onDropFile, className = '', ...clock }) => {
  // The mini strip keeps only what compact keeps: play and the line buttons.
  const small = compact || mini;
  const [dragOver, setDragOver] = useState(false);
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
  if (video && !mini) {
    return (
      <VideoControls
        {...clock}
        video={video}
        duration={total}
        compact={compact}
        // Before the first line it waits there, dimmed.
        line={lineUnder ? (line ?? lines[0] ?? null) : null}
        inside={inside}
        onPrevious={prevLine}
        onNext={nextLine}
        onReplay={again}
        {...{ onSeek, onTogglePlay, loop, onLoopChange, onPlaybackRateChange, onReviewMute, track, onHide, onReplace }}
      />
    );
  }
  const seekAt = (clientX: number) => {
    const box = seekRef.current?.getBoundingClientRect();
    if (box && box.width > 0) onSeek(Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * total);
  };

  const pct = (s: number) => `${(Math.min(1, Math.max(0, s / total)) * 100).toFixed(3)}%`;

  const seekBar = (
    <div
      ref={seekRef}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(total)}
      aria-valuenow={Math.round(t)}
      tabIndex={-1}
      className={`relative h-3.5 cursor-default touch-none ${mini ? 'flex-1 min-w-0 mx-1.5' : ''}`}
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
  );

  return (
    <aside aria-label="Video" className={`flex flex-col ${small ? '' : 'min-h-[24rem] lg:min-h-0'} bg-slate-950 border border-edge rounded-2xl overflow-hidden ${className}`}>
      {!mini && (
      <div className="flex items-center gap-1.5 h-9 px-2.5 bg-slate-900/90 border-b border-edge shrink-0">
        <Film className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
        {video ? (
          <span className="min-w-0 flex-1 truncate text-[12px] text-slate-400" title={video.name}>
            {video.name}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[12px] text-slate-500">No video · sound only</span>
        )}
        {video && onReplace && (
        <button
          type="button"
          onClick={onReplace}
          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
          aria-label="Replace the video"
          title={video?.fromUpload ? 'Show another video in place of the one you uploaded' : 'Replace the video'}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        )}
        {onHide && (
        <button
          type="button"
          onClick={onHide}
          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
          aria-label={video ? 'Hide the video' : 'Hide this box'}
          title={video ? 'Hide the video (Show video, by the play button, brings it back)' : 'Hide this box (Add video, by the play button, brings it back)'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
        )}
      </div>
      )}

      {/* The picture, its controls inside it: shown while paused or under the pointer. */}
      <div
        className={`group relative ${mini ? 'h-[10.5rem] shrink-0' : compact ? 'aspect-video shrink-0' : 'flex-1 min-h-[14rem]'}`}
        onDragOver={
          video || !onDropFile || mini
            ? undefined
            : (e) => {
                if (!Array.from(e.dataTransfer.types).includes('Files')) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDragOver(true);
              }
        }
        onDragLeave={video ? undefined : (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragOver(false)}
        onDrop={
          video || !onDropFile
            ? undefined
            : (e) => {
                e.preventDefault();
                setDragOver(false);
                const file = Array.from(e.dataTransfer.files).find((f) => isVideoFile(f));
                if (file) onDropFile(file);
              }
        }
      >
        {video ? (
        <>
        {/* Mini: the picture above its own control row, never under it. */}
        <div className={mini ? 'absolute inset-x-0 top-0 bottom-10 bg-black' : 'absolute inset-0'}>
          <ReviewPicture video={video} {...clock} className="w-full h-full" />
        </div>
        <button
          type="button"
          onClick={onTogglePlay}
          className={`${mini ? 'absolute inset-x-0 top-0 bottom-10' : 'absolute inset-0'} cursor-default`}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
        >
          <span
            className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/55 text-white flex items-center justify-center transition-opacity ${
              mini ? 'top-1/2 w-9 h-9' : compact ? 'top-[36%] w-10 h-10' : 'top-[42%] w-14 h-14'
            } ${
              isPlaying ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
            }`}
            aria-hidden="true"
          >
            {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-1" />}
          </span>
        </button>
        </>
        ) : mini ? (
          // Sound only, small: no place to drop here (the Video tab has it).
          <div className="absolute inset-x-0 top-0 bottom-10 flex items-center justify-center gap-1.5 text-[12px] text-slate-500">
            <Music className="w-3.5 h-3.5" /> Sound only
          </div>
        ) : (
          // No picture: a place to drop a video, over the controls' room.
          <div
            className={`absolute inset-x-3.5 top-3.5 bottom-[5.25rem] rounded-xl border-[1.5px] border-dashed flex flex-col items-center justify-center gap-2.5 px-4 text-center transition-colors ${
              dragOver ? 'border-indigo-400 bg-indigo-500/10 text-indigo-100' : 'border-slate-700 text-slate-400'
            }`}
          >
            <span className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center" aria-hidden="true">
              {dragOver ? <Film className="w-5 h-5" /> : <Music className="w-5 h-5 text-slate-500" />}
            </span>
            {dragOver ? (
              <span className="text-[14px]">Drop it: the video shows here</span>
            ) : (
              <>
                <span className="text-[13px]">Drop a video here</span>
                {onAdd && (
                  <button
                    type="button"
                    onClick={onAdd}
                    className="h-8 px-3.5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[12.5px] font-semibold cursor-default"
                  >
                    <Film className="w-3.5 h-3.5" /> Add video
                  </button>
                )}
                <span className="text-[11.5px] text-slate-500">To watch only: the sound stays the audio's</span>
              </>
            )}
          </div>
        )}
        <div
          className={mini
            // Mini: one slim row under the picture: line buttons, the seek bar, the time. Always shown, covering nothing.
            ? 'absolute inset-x-0 bottom-0 h-10 px-1.5 flex items-center bg-slate-900 border-t border-edge'
            : `absolute inset-x-0 bottom-0 px-2.5 pt-6 pb-2 bg-gradient-to-t from-black/85 to-transparent transition-opacity ${
            // Over a picture they fade while it plays; with sound only they always show, as an audio player's do.
            isPlaying && video ? 'opacity-0 group-hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
          }`}
        >
          {!mini && seekBar}
          <div className={`flex items-center gap-0.5 ${mini ? 'flex-1 min-w-0' : 'mt-1'}`}>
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
            {mini && seekBar}
            {!small && (
            <button type="button" onClick={again} disabled={!line} className={iconBtn} aria-label="This line again" title="Play this line again">
              <RotateCcw className="w-4 h-4" />
            </button>
            )}
            {!small && (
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
            )}
            <span className="ml-1.5 font-mono text-[12px] tabular-nums text-slate-100 whitespace-nowrap">
              {clockText(t)}
              {!small && <span className="text-slate-400"> / {clockText(total)}</span>}
            </span>
            {!mini && <span className="flex-1" />}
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
            {onPlaybackRateChange && !small && (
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

      {/* Under it, only the line being said; between lines, the last one, faded. */}
      {lineUnder && !mini && (
      <div className={`shrink-0 border-t ${compact ? 'min-h-[6.5rem] px-3.5 py-2.5' : 'h-[8.5rem] px-4 py-3'} border-edge bg-slate-900/80 overflow-hidden`} aria-live="polite">
        {line ? (
          <div className={`transition-opacity ${inside ? '' : 'opacity-45'}`}>
            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-indigo-300 whitespace-nowrap">
              <span>Line {index + 1}</span>
              <span className="text-slate-500">
                {clockText(line.start)} – {clockText(line.end)}
              </span>
              {!compact && <span className="text-slate-600">· {lines.length} lines</span>}
            </div>
            <p className={`mt-1 leading-snug text-slate-50 ${compact ? 'text-[14px] line-clamp-3' : 'text-[18px] line-clamp-2'}`}>
              {line.text || <span className="text-slate-500">{compact ? 'No speech' : 'No line written yet'}</span>}
              {line.fit && line.text && (
                <span className={`ml-2 inline-block align-[3px] px-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${FIT_TONE[line.fit.tone]}`}>{line.fit.label}</span>
              )}
            </p>
            {line.source && <p className="mt-0.5 text-[13px] leading-snug text-slate-400 line-clamp-2">{line.source}</p>}
            {inside && (
              <span className="block h-0.5 mt-2 rounded-full bg-slate-700 overflow-hidden" aria-hidden="true">
                <span className="block h-full bg-indigo-400" style={{ width: `${Math.min(100, Math.max(0, ((t - line.start) / Math.max(0.05, line.end - line.start)) * 100))}%` }} />
              </span>
            )}
          </div>
        ) : (
          <p className="text-[13px] text-slate-500">Press play: the line being said shows here.</p>
        )}
      </div>
      )}
    </aside>
  );
};

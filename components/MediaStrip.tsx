import React, { useEffect, useRef, useState } from 'react';
import { Upload, Film, Music, Play, RefreshCw } from 'lucide-react';
import { computeWave, drawWave } from '../services/waveform';
import { canLink, pickWithLink, rememberDropped } from '../services/fileLinks';
import { takeLink, useLinkImport } from '../services/linkImport';
import { LinkCard, LinkField } from './LinkImport';

interface MediaStripProps {
  file: File | null;
  audioBuffer: import('../services/waveform').WaveAudio | null;
  onFileSelect: (files: FileList | File[]) => void;
  onLoadSample: () => void;
  /** At the end of the loaded file's row, after Replace: the step's main button, so it never scrolls away. */
  action?: React.ReactNode;
  /** Stretches of the wave drawn in their own colour (seconds), such as each speaker's lines. */
  spans?: { from: number; to: number; color: string }[];
  /** In place of the length · rate · size line under the name, such as a smaller copy's progress. */
  meta?: React.ReactNode;
  /** Before Replace, such as a smaller copy's progress bar and Stop. */
  extra?: React.ReactNode;
  /** While the sound is read: how much of the file has gone to the server, for the wave's place. */
  reading?: { sent: number; total: number; startedAt: number } | null;
  /** Before a file is loaded: a big drop area that fills the room it is given, the page's main thing. */
  hero?: boolean;
  /** The hero bigger, for a page that has only it (Pro's first page). */
  heroLarge?: boolean;
  /** In the hero: a YouTube or Drive link can be given too; called with its file once downloaded, and whether to transcribe it. */
  onLinkFile?: (file: File, transcribe: boolean) => void;
  className?: string;
}

const gigabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

/**
 * In the wave's place while the sound is read: how much of a big file has
 * gone to the server, then that the sound is being taken out, with a clock,
 * so a long read never looks stuck.
 */
const ReadingNote: React.FC<{ reading: { sent: number; total: number; startedAt: number } }> = ({ reading }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((Date.now() - reading.startedAt) / 1000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const uploading = reading.total > 0 && reading.sent < reading.total;
  const share = reading.total > 0 ? reading.sent / reading.total : 0;
  return (
    <div className="h-full flex flex-col justify-center gap-1.5" role="status">
      <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
        <span className="truncate">
          {uploading ? `Reading the sound · ${gigabytes(reading.sent)} of ${gigabytes(reading.total)}` : 'Taking the sound out of the video…'}
        </span>
        <span className="ml-auto font-mono tabular-nums text-slate-500 shrink-0">{clock}</span>
      </div>
      <div className="h-1 rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
        <div className={`h-full rounded-full bg-cyan-500/70 ${uploading ? 'transition-[width] duration-300' : 'w-full animate-pulse'}`} style={uploading ? { width: `${share * 100}%` } : undefined} />
      </div>
    </div>
  );
};

const formatDuration = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 * 1024
    ? `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
    : bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Peak overview of an audio buffer, drawn at the canvas's own width in its
 * text colour; given `spans` (seconds into the buffer), each span's stretch
 * is drawn in that span's colour instead.
 */
export const MiniWaveform: React.FC<{ buffer: import('../services/waveform').WaveAudio; className?: string; spans?: { from: number; to: number; color: string }[] }> = ({
  buffer,
  className = 'text-cyan-400/70',
  spans,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // One bucket per device pixel over the whole file, so x on the canvas is time in the file.
      // Sampling every 16th value is plenty for an overview of a long file.
      const wave = computeWave(buffer, Math.round(width * dpr), 16);
      const color = getComputedStyle(canvas).color;
      drawWave(ctx, wave, {
        x: 0,
        y: 2,
        w: width,
        h: height - 4,
        from: 0,
        to: wave.seconds,
        style: spans ? (t) => ({ color: spans.find((s) => t >= s.from && t < s.to)?.color ?? color }) : color,
      });
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [buffer, spans]);

  return <canvas ref={canvasRef} className={`w-full h-full block ${className}`} aria-hidden="true" />;
};

/**
 * Slim media bar at the top of step 1: a drop target before a file is loaded,
 * then the loaded file's name, length and waveform with a Replace button.
 */
export const MediaStrip: React.FC<MediaStripProps> = ({
  file,
  audioBuffer,
  onFileSelect,
  onLoadSample,
  action,
  spans,
  meta: metaOverride,
  extra,
  reading,
  hero = false,
  heroLarge = false,
  onLinkFile,
  className = '',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const { item: linkItem } = useLinkImport();

  // With Big files on, the system's picker in place of the input: a big video is then kept as a link to the file, not a copy.
  const browse = () => {
    // Big files off: the file input, at once, exactly as before.
    if (!canLink()) {
      inputRef.current?.click();
      return;
    }
    pickWithLink()
      .then((picked) => {
        if (picked === undefined) inputRef.current?.click();
        else if (picked) onFileSelect([picked]);
      })
      .catch((err) => {
        console.warn('The file picker could not open; using the file input instead:', err);
        inputRef.current?.click();
      });
  };

  const dropHandlers = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(true);
    },
    onDragLeave: () => setIsDragOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        rememberDropped(e.dataTransfer);
        onFileSelect(e.dataTransfer.files);
      } else if (hero && onLinkFile) {
        // A link dragged from the browser.
        takeLink(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'));
      }
    },
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="audio/*,video/*"
      className="hidden"
      // The hero drop area opens the picker on a click; the input's own click must not reach it again.
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        if (e.target.files && e.target.files.length > 0) onFileSelect(e.target.files);
        // Picking the same file again after a reset should still fire.
        e.target.value = '';
      }}
    />
  );

  if (file) {
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|mkv|webm|avi)$/i.test(file.name);
    const meta = [
      audioBuffer ? formatDuration(audioBuffer.duration) : null,
      audioBuffer ? `${Math.round(audioBuffer.sampleRate / 1000)} kHz ${audioBuffer.numberOfChannels > 1 ? 'stereo' : 'mono'}` : null,
      formatSize(file.size),
    ].filter(Boolean);

    return (
      <section
        {...dropHandlers}
        aria-label="Loaded media"
        className={`flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-4 min-h-[72px] px-3 py-3 rounded-2xl border bg-slate-900/90 transition-colors ${
          isDragOver ? 'border-indigo-400 bg-indigo-950/30' : 'border-edge'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1 sm:flex-none sm:w-72">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0">
            {isVideo ? <Film className="w-5 h-5" /> : <Music className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-100 truncate" title={file.name}>
              {file.name}
            </p>
            <p className="text-xs font-mono text-slate-400 truncate tabular-nums">{metaOverride ?? meta.join(' · ')}</p>
          </div>
        </div>

        <div className="order-3 sm:order-none basis-full sm:basis-auto flex-1 min-w-0 h-11">
          {audioBuffer ? (
            <MiniWaveform buffer={audioBuffer} spans={spans} />
          ) : reading ? (
            <ReadingNote reading={reading} />
          ) : (
            <div className="h-full flex items-center gap-2 text-xs text-slate-500">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Reading audio…
            </div>
          )}
        </div>

        {extra}
        <button
          type="button"
          onClick={browse}
          className="shrink-0 px-3 py-1.5 rounded-lg border border-edge bg-slate-950 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition-colors cursor-default"
        >
          Replace
        </button>
        {action && (
          <>
            <span aria-hidden="true" className="hidden sm:block w-px h-8 bg-edge shrink-0" />
            <div className="shrink-0 flex items-center gap-2">{action}</div>
          </>
        )}
        {fileInput}
      </section>
    );
  }

  // A link was given: its card in the drop area's place, as tall, so nothing under it moves. A file can still be dropped on it.
  if (hero && onLinkFile && linkItem) {
    return (
      <section
        {...dropHandlers}
        aria-label="Add media from a link"
        className={`relative flex items-center justify-center min-h-[239px] px-6 py-8 rounded-2xl border-[1.5px] transition-colors ${
          isDragOver ? 'border-indigo-400 bg-indigo-950/30' : 'border-edge bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.07),transparent_70%)] bg-slate-900/60'
        } ${className}`}
      >
        <LinkCard onFile={onLinkFile} />
      </section>
    );
  }

  if (hero) {
    const sample = (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onLoadSample();
        }}
        title="Load a 30-second video with audio from two speakers"
        className={`flex items-center gap-1.5 shrink-0 ${heroLarge ? 'h-9 px-3.5 rounded-lg text-[13px]' : 'h-8 px-3 rounded-lg text-xs'} border border-edge bg-slate-950/70 hover:bg-slate-800 font-medium text-slate-200 transition-colors cursor-default`}
      >
        <Play className="w-3.5 h-3.5 text-slate-400" /> Try sample
      </button>
    );
    return (
      <section
        {...dropHandlers}
        aria-label="Add media"
        onClick={browse}
        className={`relative flex flex-col items-center justify-center ${heroLarge ? 'gap-3 px-8 py-12' : 'gap-2.5 px-6 py-9'} rounded-2xl border-[1.5px] border-dashed text-center cursor-default transition-colors ${
          isDragOver
            ? 'border-indigo-400 bg-indigo-950/30'
            : 'border-slate-700 hover:border-indigo-500/70 bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.07),transparent_70%)] bg-slate-900/60'
        } ${className}`}
      >
        <span
          className={`${heroLarge ? 'w-14 h-14 rounded-2xl' : 'w-11 h-11 rounded-xl'} bg-indigo-500/15 border border-indigo-500/20 text-indigo-300 flex items-center justify-center`}
        >
          <Upload className={heroLarge ? 'w-6 h-6' : 'w-5 h-5'} />
        </span>
        <span className={`${heroLarge ? 'text-lg' : 'text-base'} font-semibold text-slate-100`}>
          {isDragOver ? (
            'Drop to add it'
          ) : (
            <>
              Drop audio or video here, or{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  browse();
                }}
                className="text-indigo-400 border-b border-indigo-400/50 hover:text-indigo-300 cursor-default"
              >
                browse files
              </button>
            </>
          )}
        </span>
        <span className={`${heroLarge ? 'text-[13px]' : 'text-xs'} text-slate-500`}>
          WAV · MP3 · M4A · FLAC · MP4 · MOV · MKV. For video, only the sound is uploaded.
        </span>
        {onLinkFile ? (
          <div className="mt-1 w-full max-w-[640px] flex flex-wrap items-start justify-center gap-2">
            <LinkField />
            <span className="h-11 flex items-center">{sample}</span>
          </div>
        ) : (
          <span className="mt-1">{sample}</span>
        )}
        {fileInput}
      </section>
    );
  }

  return (
    <section
      {...dropHandlers}
      aria-label="Add media"
      className={`flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-4 min-h-[72px] px-3 py-3 rounded-2xl border-[1.5px] border-dashed transition-colors ${
        isDragOver
          ? 'border-indigo-400 bg-indigo-950/30'
          : 'border-slate-700 hover:border-indigo-500/70 bg-slate-900/90'
      }`}
    >
      <button
        type="button"
        onClick={browse}
        className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 text-left cursor-default group"
      >
        <span className="w-11 h-11 rounded-xl bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0 group-hover:bg-indigo-500/25 transition-colors">
          <Upload className="w-5 h-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-100">
            Drop audio or video here, or{' '}
            <span className="text-indigo-400 border-b border-indigo-400/50">browse files</span>
          </span>
          <span className="block text-xs text-slate-400 mt-0.5">
            WAV · MP3 · M4A · FLAC · MP4 · MOV · MKV. For video, only the audio track is uploaded.
          </span>
        </span>
      </button>

      <div className="flex items-center gap-1.5 w-full sm:w-auto sm:pl-4 sm:border-l border-edge shrink-0">
        <button
          type="button"
          onClick={() => onLoadSample()}
          title="Load a 30-second video with audio from two speakers"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-edge bg-slate-950 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors cursor-default"
        >
          <Play className="w-3.5 h-3.5 text-slate-400" /> Try sample
        </button>
      </div>
      {fileInput}
    </section>
  );
};

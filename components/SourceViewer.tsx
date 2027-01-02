import { playFile } from '../services/playFile';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Gauge, Layers, Pause, Play, Replace, ReplaceAll, Scissors } from 'lucide-react';

/*
 * Video edit's Source viewer: a file from the Media bin in the Program's
 * place, with its own play head, In and Out, and five ways onto the
 * timeline (Resolve's F9 Insert, F10 Overwrite, F11 Replace, Shift + F11 Fit
 * to Fill, F12 Place on top). Its keys win over the window's own while it shows: I / O mark it, not
 * the MP4's trim.
 */

/** 62.5 -> "1:02.50" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(2).padStart(5, '0')}`;

export type PlaceMode = 'insert' | 'overwrite' | 'replace' | 'fit' | 'top';
export type SourceMarks = { in: number; out: number | null };

export const SourceViewer: React.FC<{
  file?: File;
  sourceUrl?: string;
  /** A light copy of it with its sound, to jump in it at once; it takes over when this stands still. */
  light?: string | null;
  marks: SourceMarks;
  onMarks: (marks: SourceMarks) => void;
  /** The track Insert and Overwrite go to. */
  track: number;
  busy?: boolean;
  onPlace: (mode: PlaceMode, from: number, to: number) => void;
  /** The pointer is on Replace or Fit to Fill: the timeline shows where In–Out would go; null when it leaves. */
  onPreview?: (mode: PlaceMode | null, from: number, to: number) => void;
  /** Whether keys (Space, J K L, I, O, F9/F10/F12) go to this viewer; off while the Timeline viewer beside it is the one in use. */
  active?: boolean;
  /** Match frame: go to this moment; `n` changes each time it is asked. */
  at?: { t: number; n: number } | null;
  /** Keeps In–Out in the bin as a clip of its own. */
  onSubclip?: (from: number, to: number) => void;
  /** The file's name is shown above the viewer already (Turbo's dual viewer), so not on the picture. */
  named?: boolean;
}> = ({ file, sourceUrl, light = null, marks, onMarks, track, busy, onPlace, onPreview, active = true, named = false, at = null, onSubclip }) => {
  const [url, setUrl] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const lightNow = useRef(light);
  lightNow.current = light;
  /** The file itself; a copy that did not play; and where it stood when the other took over. */
  const own = useRef<string | null>(null);
  const bad = useRef<string | null>(null);
  const kept = useRef<number | null>(null);
  const change = (to: string | null) => {
    kept.current = time;
    setUrl(to);
  };
  useEffect(() => {
    const made = file ? URL.createObjectURL(playFile(file)) : sourceUrl ?? null;
    own.current = made;
    kept.current = null;
    setUrl(lightNow.current ?? made);
    setTime(0);
    setPlaying(false);
    return () => { if(file&&made) URL.revokeObjectURL(made); };
  }, [file,sourceUrl]);
  useEffect(() => {
    const best = light && light !== bad.current ? light : own.current;
    if (!playing && duration && url && best && url !== best) change(best);
  }, [light, playing, duration]);
  useEffect(()=>{if(!active)video.current?.pause()},[active]);
  const out = marks.out ?? duration;
  const seek = (t: number) => {
    const v = video.current;
    if (!v || !duration) return;
    v.currentTime = Math.max(0, Math.min(duration, t));
    setTime(v.currentTime);
  };
  useEffect(() => {
    if (at && duration) seek(at.t);
  }, [at?.n, duration]);
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };
  const place = (mode: PlaceMode) => {
    onPreview?.(null, 0, 0);
    if (out - marks.in >= 0.1) onPlace(mode, marks.in, out);
  };
  const latest = useRef({ time, marks, duration, place, toggle, seek });
  latest.current = { time, marks, duration, place, toggle, seek };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if(document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-label="Video edit"])'))return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { time: now, marks: m, duration: d, place: go, toggle: flip, seek: to } = latest.current;
      const k = e.key.toLowerCase();
      let done = true;
      if (k === 'i' && !e.shiftKey) onMarks({ in: Math.min(now, (m.out ?? d) - 0.1), out: m.out });
      else if (k === 'o' && !e.shiftKey) onMarks({ in: m.in, out: Math.max(now, m.in + 0.1) });
      else if (e.key === 'F9') go('insert');
      else if (e.key === 'F10') go('overwrite');
      else if (e.key === 'F11') go(e.shiftKey ? 'fit' : 'replace');
      else if (e.key === 'F12') go('top');
      else if (e.key === ' ' || k === 'k' || k === 'l') {
        if (e.key === ' ' || (k === 'k') === !video.current?.paused) flip();
      } else if (k === 'j') to(now - 5);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') to(now + (e.key === 'ArrowRight' ? 1 : -1) / 25);
      else done = false;
      if (!done) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onMarks, active]);
  const share = (t: number) => `${duration ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%`;
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !bar.current) return;
    const box = bar.current.getBoundingClientRect();
    const go = (x: number) => seek(((x - box.left) / box.width) * duration);
    go(e.clientX);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => go(ev.clientX);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };
  const preview = (mode: PlaceMode) => ({
    onPointerEnter: () => onPreview?.(mode, marks.in, out),
    onPointerLeave: () => onPreview?.(null, 0, 0),
  });
  const button = 'h-7 px-2 rounded-md flex items-center gap-1.5 text-[11.5px] whitespace-nowrap cursor-default disabled:opacity-40';
  return (
    <div className="absolute inset-0 flex flex-col bg-black rounded-[13px] overflow-hidden">
      <div className="relative flex-1 min-h-0">
        {url && (
          <video
            ref={video}
            src={url}
            playsInline
            preload="auto"
            disablePictureInPicture
            className="absolute inset-0 w-full h-full object-contain"
            onLoadedMetadata={(e) => {
              const at = kept.current;
              kept.current = null;
              // The same video as before: it stands where it stood.
              if (at !== null && duration) e.currentTarget.currentTime = at;
              else setDuration(e.currentTarget.duration || 0);
            }}
            onError={() => {
              if (url === own.current) return;
              bad.current = url;
              change(own.current);
            }}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={toggle}
          />
        )}
        {!named && (
          <span className="absolute left-2.5 top-2.5 max-w-[50%] truncate rounded-md bg-black/60 px-2 py-1 text-[11px] text-slate-200">
            Source · {file?.name??'Original'}
          </span>
        )}
      </div>
      <div className="shrink-0 px-2.5 pt-2 pb-2.5 bg-[#0d0e11] border-t border-white/10 flex flex-col gap-2">
        <div ref={bar} role="slider" aria-label="Source position" aria-valuenow={Math.round(time * 10) / 10} tabIndex={-1} onPointerDown={scrub} className="relative h-5 rounded bg-[#16171b] border border-[#2a2c32] cursor-pointer touch-none">
          <span className="absolute inset-y-0 bg-emerald-400/20 border-x-2 border-emerald-400" style={{ left: share(marks.in), width: `calc(${share(out)} - ${share(marks.in)})` }} />
          <span className="absolute inset-y-0 w-0.5 -ml-px bg-red-500" style={{ left: share(time) }} />
        </div>
        <div className="@container"><div className="flex items-center gap-1.5 flex-wrap">
          <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} title="Play or pause (Space, K, L)" className="w-7 h-7 rounded-full bg-white text-slate-950 grid place-items-center cursor-default">
            {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>
          <span className="font-mono text-[11.5px] tabular-nums text-slate-200">
            {clock(time)} <span className="text-slate-500">/ {clock(duration)}</span>
          </span>
          <button type="button" onClick={() => onMarks({ in: Math.min(time, out - 0.1), out: marks.out })} title="Mark In here (I)" className={`${button} border border-[#2a2c32] font-mono text-emerald-300`}>
            I {clock(marks.in)}
          </button>
          <button type="button" onClick={() => onMarks({ in: marks.in, out: Math.max(time, marks.in + 0.1) })} title="Mark Out here (O)" className={`${button} border border-[#2a2c32] font-mono text-rose-300`}>
            O {clock(out)}
          </button>
          <span className="flex-1" />
          <span className="hidden @[980px]:inline text-[11px] text-slate-500">at the playhead on V{track}</span>
          {onSubclip && (
            <button type="button" disabled={out - marks.in < 0.1} onClick={() => onSubclip(marks.in, out)} title="Keep In–Out in the bin as a clip of its own" className={`${button} border border-[#2a2c32] text-slate-200 hover:bg-white/5`}>
              <Scissors className="w-3.5 h-3.5" /> <span className="hidden @[860px]:inline">Subclip</span>
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => place('insert')} title={`Insert (F9): put In–Out at the playhead on V${track}; what comes after moves later`} className={`${button} bg-violet-500 hover:bg-violet-400 text-white`}>
            <ArrowDownToLine className="w-3.5 h-3.5" /> Insert <kbd className="hidden @[760px]:inline font-mono text-[10px] opacity-75">F9</kbd>
          </button>
          <button type="button" disabled={busy} onClick={() => place('overwrite')} title={`Overwrite (F10): put In–Out at the playhead on V${track}, over what is there`} className={`${button} border border-[#2a2c32] text-slate-100 hover:bg-slate-800`}>
            <Replace className="w-3.5 h-3.5" /> Overwrite <kbd className="hidden @[760px]:inline font-mono text-[10px] text-slate-500">F10</kbd>
          </button>
          <button type="button" disabled={busy} {...preview('replace')} onClick={() => place('replace')} title="Replace (F11): the picked clip plays this from In instead, keeping its place, length, speed and effects" className={`${button} border border-[#2a2c32] text-slate-100 hover:bg-slate-800`}>
            <ReplaceAll className="w-3.5 h-3.5" /> Replace <kbd className="hidden @[760px]:inline font-mono text-[10px] text-slate-500">F11</kbd>
          </button>
          <button type="button" disabled={busy} {...preview('fit')} onClick={() => place('fit')} title="Fit to Fill (Shift + F11): In to Out fills the gap at the playhead, or the picked clip's place, its speed set to fit" className={`${button} border border-[#2a2c32] text-slate-100 hover:bg-slate-800`}>
            <Gauge className="w-3.5 h-3.5" /> Fit <kbd className="hidden @[760px]:inline font-mono text-[10px] text-slate-500">⇧F11</kbd>
          </button>
          <button type="button" disabled={busy} onClick={() => place('top')} title="Place on top (F12): put In–Out at the playhead on the first track with room" className={`${button} border border-[#2a2c32] text-slate-100 hover:bg-slate-800`}>
            <Layers className="w-3.5 h-3.5" /> <span className="hidden @[760px]:inline">On top</span> <kbd className="hidden @[760px]:inline font-mono text-[10px] text-slate-500">F12</kbd>
          </button>
        </div></div>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { ScreenBoxes, type ScreenText } from './ScreenTextPanel';
import type { ReviewClock } from './ReviewVideoPanel';

const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(2).padStart(5, '0')}`;

/**
 * The reference video in the Program viewer's place while the Screen page
 * looks in it: its own playhead and play, its finds as boxes (paused), and
 * Shift C or Draw a box to read one spot. Only to learn from: it is never
 * on the timeline nor in an export.
 */
export const ReferenceViewer: React.FC<{
  url: string;
  name: string;
  screen: ScreenText;
  aspect: number;
  /** Set to this viewer's seek while it shows (the Screen page's list moves its playhead). */
  seekRef: React.MutableRefObject<(t: number) => void>;
  /** Holds this viewer's time, for what reads the frame it shows. */
  timeRef?: React.MutableRefObject<number>;
}> = ({ url, name, screen, aspect, seekRef, timeRef }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  if (timeRef) timeRef.current = time;

  useEffect(() => {
    seekRef.current = (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.pause();
      v.currentTime = Math.max(0, Math.min(v.duration || t, t));
      setTime(v.currentTime);
    };
    return () => {
      seekRef.current = () => undefined;
    };
  }, [seekRef, url]);

  // While it plays, its time is read each frame (timeupdate comes only a few times a second).
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) setTime(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };
  const fakeClock = { currentTime: time, isPlaying: playing } as unknown as ReviewClock;

  return (
    <div className="absolute inset-0 flex flex-col bg-black">
      <div className="relative flex-1 min-h-0">
        <video
          ref={videoRef}
          src={url}
          muted
          playsInline
          className="absolute inset-0 w-full h-full object-contain"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onPlay={() => setPlaying(true)}
          onPause={(e) => {
            setPlaying(false);
            setTime(e.currentTarget.currentTime);
          }}
          onSeeked={(e) => setTime(e.currentTarget.currentTime)}
        />
        <ScreenBoxes screen={screen} clock={fakeClock} aspect={aspect} reference />
        <span className="absolute left-2 top-2 z-20 px-1.5 h-5 rounded bg-black/70 text-[10px] text-slate-200 flex items-center pointer-events-none">Reference · {name} · not in the export</span>
      </div>
      <div className="h-8 shrink-0 flex items-center gap-2 px-2 border-t border-white/10 bg-[#111214] text-[11px] text-slate-300">
        <button type="button" onClick={toggle} aria-label={playing ? 'Pause the reference' : 'Play the reference'} className="h-6 w-6 rounded grid place-items-center hover:bg-white/10 cursor-default">
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={time}
          aria-label="Reference playhead"
          onChange={(e) => seekRef.current(Number(e.target.value))}
          className="flex-1 accent-indigo-400"
        />
        <span className="font-mono tabular-nums text-[10px] text-slate-400">
          {clock(time)} / {clock(duration)}
        </span>
      </div>
    </div>
  );
};

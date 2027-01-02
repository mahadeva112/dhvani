import { onFrame } from '../services/videoFollow';
import { playFile } from '../services/playFile';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Pause } from 'lucide-react';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import { timecodeFps } from '../services/timecode';
import { nextRun, nextSide, type TrimSide } from '../services/trimMode';

/*
 * Trim mode's Viewer (Resolve's): the last frame before a cut beside the
 * first after it, and under them the keys that move it. J and L run the trim
 * backwards and forwards, K stops it there; nothing on the timeline is
 * changed until it stops, so one run is one step to undo.
 */

/** One side of the cut: its file, the moment of it shown when trimmed by `by`, and its name. */
export interface TrimPane {
  name: string;
  source: File | string;
  still?: boolean;
  t: (side: TrimSide, by: number) => number;
}
export interface TrimTarget {
  /** Tells one cut from another: a new one starts from nothing. */
  id: string;
  /** "V2 cut". */
  name: string;
  at: number;
  left: TrimPane;
  right: TrimPane;
  /** How far a trim by `d` really goes, and where the cut is then. */
  attempt: (side: TrimSide, d: number) => { by: number; at: number };
  /** Keeps it, as one step. */
  keep: (side: TrimSide, d: number) => void;
}

/** Where the trimmed cut is now, drawn over the timeline without the window drawing again. */
export interface TrimLineStore {
  get: () => { at: number; from: number; text: string } | null;
  set: (line: { at: number; from: number; text: string } | null) => void;
  subscribe: (changed: () => void) => () => void;
}
export const trimLineStore = (): TrimLineStore => {
  let now: ReturnType<TrimLineStore['get']> = null;
  const all = new Set<() => void>();
  return {
    get: () => now,
    set: (line) => {
      now = line;
      all.forEach((f) => f());
    },
    subscribe: (f) => {
      all.add(f);
      return () => void all.delete(f);
    },
  };
};
export const TrimLine: React.FC<{ store: TrimLineStore; clock: LaneClock }> = ({ store, clock }) => {
  const line = useSyncExternalStore(store.subscribe, store.get);
  if (!line || !clock.onScreen(Math.min(line.at, line.from) - 0.1, Math.max(line.at, line.from) + 0.1)) return null;
  const [a, b] = [Math.min(line.at, line.from), Math.max(line.at, line.from)];
  return (
    <>
      {b - a > 1e-3 && <span className="absolute inset-y-0 z-[30] bg-amber-300/20 pointer-events-none" style={{ left: `${clock.pct(a)}%`, width: `${clock.pct(b) - clock.pct(a)}%` }} />}
      <span data-trim-line="" className="absolute inset-y-0 z-[31] w-[2px] -ml-px bg-amber-300 pointer-events-none" style={{ left: `${clock.pct(line.at)}%` }}>
        <span className="absolute left-1.5 top-0.5 rounded bg-slate-950/95 px-1.5 text-[11px] leading-[17px] font-mono tabular-nums text-amber-200 whitespace-nowrap">{line.text}</span>
      </span>
    </>
  );
};

const Pane: React.FC<{ pane: TrimPane; t: number; label: string; on: boolean }> = ({ pane, t, label, on }) => {
  const [url, setUrl] = useState<string | null>(typeof pane.source === 'string' ? pane.source : null);
  const video = useRef<HTMLVideoElement>(null);
  const want = useRef(t);
  want.current = t;
  useEffect(() => {
    if (typeof pane.source === 'string') return setUrl(pane.source);
    const made = URL.createObjectURL(playFile(pane.source));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [pane.source]);
  // A seek waits for the one before it, then goes to wherever the cut is by then.
  const seek = () => {
    const v = video.current;
    if (v && v.readyState >= 1 && !v.seeking && Math.abs(v.currentTime - want.current) > 0.012) v.currentTime = onFrame(want.current);
  };
  useEffect(seek, [t, url]);
  return (
    <div data-trim-pane={label} className={`relative flex-1 min-w-0 min-h-0 rounded-[3px] ${on ? 'ring-2 ring-inset ring-amber-300' : ''}`}>
      {url && (pane.still ? <img src={url} alt="" className="absolute inset-0 w-full h-full object-contain" /> : <video ref={video} src={url} muted playsInline preload="auto" disablePictureInPicture onLoadedMetadata={seek} onSeeked={seek} className="absolute inset-0 w-full h-full object-contain" />)}
      {on && <span aria-hidden="true" className="absolute inset-0 rounded-[3px] ring-2 ring-inset ring-amber-300 pointer-events-none" />}
      <span className="absolute left-2 top-2 max-w-[70%] truncate rounded bg-black/80 px-2 py-0.5 text-[11.5px] text-slate-100">
        {label} · {pane.name}
      </span>
      <span className="absolute right-2 bottom-2 rounded bg-black/80 px-2 py-0.5 text-[11.5px] font-mono tabular-nums text-slate-100">{formatTimecode(Math.max(0, t))}</span>
    </div>
  );
};

const SIDES: [TrimSide, string, string][] = [
  ['left', 'Left side', 'The end of the clip before the cut; what follows moves along'],
  ['both', 'Cut', 'The cut itself: one side grows as the other shrinks'],
  ['right', 'Right side', 'The start of the clip after the cut; what follows moves along'],
];

export const TrimMode: React.FC<{
  target: TrimTarget;
  side: TrimSide;
  onSide: (side: TrimSide) => void;
  line: TrimLineStore;
  /** Asked by the window's own key handler first; true when the key was used. */
  keys: React.RefObject<((e: KeyboardEvent) => boolean) | null>;
  playing: boolean;
  /** Plays round the cut, over and over; again stops. */
  onPlayRound: () => void;
  onClose: () => void;
}> = ({ target, side, onSide, line, keys, playing, onPlayRound, onClose }) => {
  const [by, setBy] = useState(0);
  /** How far this side has gone in all, over every run and step since it was picked. */
  const [total, setTotal] = useState(0);
  useEffect(() => setTotal(0), [side]);
  const [run, setRun] = useState(0);
  const [stuck, setStuck] = useState(false);
  /** What was asked of the edge so far this run, and what it really did. */
  const asked = useRef(0);
  const live = useRef({ target, side, by: 0, run: 0 });
  live.current.target = target;
  live.current.side = side;
  const raf = useRef(0);
  const rate = timecodeFps();
  const frames = (d: number) => Math.round(d * rate);
  const text = (d: number) => `${frames(d) > 0 ? '+' : frames(d) < 0 ? '−' : ''}${Math.abs(frames(d))} fr`;

  const show = (d: number) => {
    const l = live.current;
    const got = l.target.attempt(l.side, Math.round(d * rate) / rate);
    l.by = got.by;
    setBy(got.by);
    line.set({ at: got.at, from: l.target.at, text: `${formatTimecode(got.at)} · ${text(got.by)}` });
    return got;
  };
  /** Stops running and keeps where it got to. */
  const stop = () => {
    const l = live.current;
    cancelAnimationFrame(raf.current);
    l.run = 0;
    setRun(0);
    const d = l.by;
    asked.current = 0;
    if (Math.abs(d) > 1e-3) {
      l.target.keep(l.side, d);
      setTotal((sum) => sum + d);
    }
    l.by = 0;
    setBy(0);
  };
  const go = (dir: 1 | -1) => {
    const l = live.current;
    const speed = nextRun(l.run, dir);
    // Turned round: from where it is, still one run.
    const was = l.run;
    l.run = speed;
    setRun(speed);
    setStuck(false);
    if (was !== 0) return;
    asked.current = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (!l.run) return;
      asked.current += l.run * Math.min(0.1, (now - last) / 1000);
      last = now;
      const got = show(asked.current);
      // The file (or the other clip) ends here: it stops there, kept.
      if (Math.abs(asked.current - got.by) > 1.5 / rate) {
        setStuck(true);
        return stop();
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const step = (n: number) => {
    const l = live.current;
    if (l.run) stop();
    const got = l.target.attempt(l.side, n / rate);
    setStuck(Math.abs(got.by - n / rate) > 0.5 / rate);
    if (Math.abs(got.by) > 1e-3) {
      l.target.keep(l.side, got.by);
      setTotal((sum) => sum + got.by);
    }
  };
  // Another cut, or another side of it: what ran is kept first (stop), and it starts from nothing.
  useEffect(() => {
    line.set({ at: target.at, from: target.at, text: target.name });
  }, [target.id, target.at, target.name]);
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      line.set(null);
    },
    []
  );
  const actions = useRef({ go, stop, step });
  actions.current = { go, stop, step };
  const used = (e: KeyboardEvent): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      // Undo and the rest go on as usual, on what was kept.
      if (live.current.run) actions.current.stop();
      return false;
    }
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'l') {
      if (!e.repeat) actions.current.go(k === 'l' ? 1 : -1);
    } else if (k === 'k') actions.current.stop();
    else if (e.key === ',' || e.key === '<') actions.current.step(e.shiftKey ? -10 : -1);
    else if (e.key === '.' || e.key === '>') actions.current.step(e.shiftKey ? 10 : 1);
    else if (k === 'u') {
      actions.current.stop();
      onSide(nextSide(live.current.side));
    } else if (e.key === ' ') {
      if (e.repeat) return true;
      actions.current.stop();
      onPlayRound();
    } else if (e.key === 'Escape' || k === 't') {
      actions.current.stop();
      onClose();
    } else return false;
    return true;
  };
  useEffect(() => {
    keys.current = used;
    return () => {
      keys.current = null;
    };
  });
  const button = (on = false) => `h-7 min-w-7 px-2 rounded-md flex items-center justify-center gap-1 text-[11.5px] whitespace-nowrap cursor-default border ${on ? 'bg-indigo-500 border-indigo-400 text-white' : 'border-[#2a2c32] bg-[#1a1b1f] text-slate-100 hover:bg-slate-800'}`;
  const key = 'font-mono text-[10px] opacity-70';
  return (
    <div data-trim-mode="" className={`absolute inset-0 z-30 flex flex-col ${playing ? 'pointer-events-none justify-end' : 'bg-black'}`}>
      {!playing && (
        <div className="flex-1 min-h-0 flex gap-1 p-1">
          <Pane pane={target.left} t={target.left.t(side, by)} label="Out" on={side !== 'right'} />
          <Pane pane={target.right} t={target.right.t(side, by)} label="In" on={side !== 'left'} />
        </div>
      )}
      <div className="@container shrink-0 pointer-events-auto bg-[#0d0e11] border-t border-white/10">
        <div className="px-2 py-1.5 flex flex-wrap items-center gap-1 text-slate-200">
          <div role="group" aria-label="What is trimmed" className="flex rounded bg-[#0a0b0c] border border-[#2a2c32] p-0.5" title="U: the next one">
            {SIDES.map(([id, label, tip]) => (
              <button key={id} type="button" aria-pressed={side === id} title={tip} onClick={() => { stop(); onSide(id); }} className={`h-6 px-2 rounded text-[11px] whitespace-nowrap cursor-default ${side === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}>
                {label}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          <button type="button" className={button()} onClick={() => step(-10)} title="Ten frames earlier (Shift + ,)">−10</button>
          <button type="button" className={button()} onClick={() => step(-1)} title="A frame earlier (,)">−1</button>
          <button type="button" className={button(run < 0)} aria-label="Run earlier" onClick={() => go(-1)} title="Runs earlier (J); again: twice as fast">
            <kbd className={key}>J</kbd>
            {run < 0 ? `${-run}×` : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
          <button type="button" className={button(run === 0)} aria-label="Stop here" onClick={stop} title="Stops the cut here (K)">
            <kbd className={key}>K</kbd>
            {run !== 0 && <Pause className="w-3 h-3" />}
          </button>
          <button type="button" className={button(run > 0)} aria-label="Run later" onClick={() => go(1)} title="Runs later (L); again: twice as fast">
            {run > 0 ? `${run}×` : <ChevronRight className="w-3.5 h-3.5" />}
            <kbd className={key}>L</kbd>
          </button>
          <button type="button" className={button()} onClick={() => step(1)} title="A frame later (.)">+1</button>
          <button type="button" className={button()} onClick={() => step(10)} title="Ten frames later (Shift + .)">+10</button>
          <span role="status" className={`min-w-[52px] whitespace-nowrap text-right font-mono text-[12px] tabular-nums ${stuck ? 'text-rose-300' : 'text-amber-300'}`} title={stuck ? 'There is no more video that way' : undefined}>
            {stuck ? `${text(total + by)} · the end` : text(total + by)}
          </span>
          <span className="flex-1" />
          <button type="button" aria-pressed={playing} className={button(playing)} onClick={() => { stop(); onPlayRound(); }} title="Plays round the cut, over and over (Space)">
            {playing ? 'Stop' : 'Play'} <kbd className={`hidden @[640px]:inline ${key}`}>Space</kbd>
          </button>
          <button type="button" className={button()} onClick={() => { stop(); onClose(); }} title="Leave Trim mode (Esc or T)">
            Done <kbd className={`hidden @[640px]:inline ${key}`}>Esc</kbd>
          </button>
        </div>
      </div>
    </div>
  );
};

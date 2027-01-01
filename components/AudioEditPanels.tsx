import { flushSync } from 'react-dom';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Captions, Check, ExternalLink, ListVideo, Maximize, Minimize, RefreshCw, SlidersVertical, Video } from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { useLiveFrame } from './useLiveTime';
import { useWindowRows } from './useWindowRows';
import { FLOOR_DB, START_PANELS, lineBegun, lineSaid, meterFill, openingPanels, topHeight, type AudioEditLine, type AudioEditPanelsState } from '../services/audioEditPanels';

/**
 * Audio edit's panels (Mock 1 + Mixer, 2026-12-26, docs/audio-edit-davinci-mock.html): over the timeline the
 * dub's lines beside the video, with narrow meters; the Mixer opens at the timeline's right from its button.
 * Each is shown or put away from the row at the top, as DaVinci's; what is open, and how the height is shared,
 * is kept on this computer.
 */
const PANELS_KEY = 'dhvani.audioEdit.panels.v2';
/** Kept until the list of lines started put away. */
const PANELS_BEFORE_KEY = 'dhvani.audioEdit.panels.v1';
export const useAudioEditPanels = () => {
  const [panels, setPanels] = useState<AudioEditPanelsState>(() => {
    try {
      return openingPanels(localStorage.getItem(PANELS_KEY), localStorage.getItem(PANELS_BEFORE_KEY));
    } catch {
      return { ...START_PANELS };
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PANELS_KEY, JSON.stringify(panels));
    } catch {
      // Still works for the open page.
    }
  }, [panels]);
  const change = useCallback((patch: Partial<AudioEditPanelsState>) => setPanels((was) => ({ ...was, ...patch })), []);
  return { panels, change };
};

/**
 * Ctrl + F in Audio edit, as in Video edit: the video in full screen, and back. Put away, or out in a window of
 * its own, it shows for as long as it is full (`asked`); with no video, Audio edit itself fills the screen.
 */
export const useAudioEditFullscreen = (on: boolean, hasVideo: boolean) => {
  const stageRef = useRef<HTMLElement>(null);
  const [asked, setAsked] = useState(false);
  const [full, setFull] = useState(false);
  const toggle = useCallback(async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      if (hasVideo) flushSync(() => setAsked(true));
      await (hasVideo ? stageRef.current : document.documentElement)?.requestFullscreen();
    } catch {
      setAsked(false);
    }
  }, [hasVideo]);
  useEffect(() => {
    const changed = () => {
      setFull(Boolean(stageRef.current) && document.fullscreenElement === stageRef.current);
      if (!document.fullscreenElement) setAsked(false);
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      const escape = e.key === 'Escape' && Boolean(document.fullscreenElement) && document.fullscreenElement === stageRef.current;
      const shortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
      // A window over the page keeps its own keys: Sync settings finds with Ctrl + F.
      if ((!escape && !shortcut) || (shortcut && document.querySelector('[aria-modal="true"]'))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) void toggle();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on, toggle]);
  return { stageRef, asked, full, toggle };
};

/** The least the page takes, however short the window. */
const MIN_PAGE_PX = 560;

/** The height that fills the window from where `ref` starts, less what follows it on the page; null while off. */
export const useFillWindow = (ref: React.RefObject<HTMLElement | null>, on: boolean) => {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!on) return setHeight(null);
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const main = el.closest('main');
      let below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const gap = el.parentElement ? parseFloat(getComputedStyle(el.parentElement).rowGap) || 0 : 0;
      for (let next = el.nextElementSibling; next; next = next.nextElementSibling) {
        const position = getComputedStyle(next).position;
        if (position !== 'fixed' && position !== 'absolute') below += (next as HTMLElement).offsetHeight + gap;
      }
      setHeight(Math.max(MIN_PAGE_PX, Math.floor(window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - below)));
    };
    measure();
    // Banners over it come and go: measured again whenever the page changes size.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref, on]);
  return height;
};

const PanelToggle: React.FC<{ label: string; hint: string; on: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }> = ({ label, hint, on, onClick, disabled, children }) => (
  <button
    type="button"
    aria-pressed={on}
    disabled={disabled}
    title={hint}
    onClick={onClick}
    className={`h-6 px-2 rounded flex items-center gap-1.5 text-[12px] transition-colors cursor-default disabled:opacity-40 ${
      on ? 'bg-white/[0.08] text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
    }`}
  >
    {children}
    {label}
  </button>
);

/** The row at the top: the panels on either side, the page's name between them, Done at the right. */
export const AudioEditHeader: React.FC<{
  panels: AudioEditPanelsState;
  onChange: (patch: Partial<AudioEditPanelsState>) => void;
  /** Null without a video: Add video stands in the toggle's place. */
  hasVideo: boolean;
  /** The video is in a window of its own now. */
  videoOut: boolean;
  onAddVideo: () => void;
  onVideoBack: () => void;
  /** No mixer before there is something to mix. */
  hasMixer: boolean;
  onDone: () => void;
}> = ({ panels, onChange, hasVideo, videoOut, onAddVideo, onVideoBack, hasMixer, onDone }) => {
  const videoOn = hasVideo && !videoOut && panels.video;
  return (
    <div className="h-[34px] shrink-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-2 border-b border-black/50 bg-slate-900" role="group" aria-label="Panels">
      <span className="flex items-center gap-1">
        <PanelToggle label="Lines" hint={panels.lines ? 'Put the list of lines away' : 'Show every line: the original beside the dub'} on={panels.lines} onClick={() => onChange({ lines: !panels.lines })}>
          <ListVideo className="w-3.5 h-3.5" />
        </PanelToggle>
        <PanelToggle
          label="Meters"
          hint={panels.lines || videoOn ? (panels.meters ? 'Put the meters away' : 'Show how loud the original and the dub are playing') : 'The meters stand beside the lines or the video: show one of them first'}
          on={panels.meters && (panels.lines || videoOn)}
          disabled={!panels.lines && !videoOn}
          onClick={() => onChange({ meters: !panels.meters })}
        >
          <AudioLines className="w-3.5 h-3.5" />
        </PanelToggle>
      </span>
      <h3 className="text-[12px] font-medium text-slate-300 whitespace-nowrap">Audio edit</h3>
      <span className="flex items-center justify-end gap-1">
        {hasVideo ? (
          <PanelToggle
            label="Video"
            hint={videoOut ? 'Bring the video back from its window' : videoOn ? 'Put the video away' : 'Show the video beside the lines'}
            on={videoOn}
            onClick={() => (videoOut ? onVideoBack() : onChange({ video: !panels.video }))}
          >
            <Video className="w-3.5 h-3.5" />
          </PanelToggle>
        ) : (
          <PanelToggle label="Add video" hint="Watch a local video while the dub plays. It stays silent and is kept with the project until you remove it." on={false} onClick={onAddVideo}>
            <Video className="w-3.5 h-3.5" />
          </PanelToggle>
        )}
        {hasMixer && (
          <PanelToggle label="Mixer" hint={panels.mixer ? 'Put the mixer away' : 'Show a fader and a meter for every track'} on={panels.mixer} onClick={() => onChange({ mixer: !panels.mixer })}>
            <SlidersVertical className="w-3.5 h-3.5" />
          </PanelToggle>
        )}
        <button
          type="button"
          onClick={onDone}
          title="Done: back to the dub"
          className="ml-1.5 h-6 px-2.5 rounded bg-indigo-500 hover:bg-indigo-400 text-[12px] font-medium text-white flex items-center gap-1.5 cursor-default"
        >
          <Check className="w-3.5 h-3.5" /> Done
        </button>
      </span>
    </div>
  );
};

/** The bar between the two parts: drag it, or ↑ ↓ with it in focus; a double-click puts it back. */
export const AudioEditSplit: React.FC<{ page: number; top: number; onShare: (share: number | null) => void }> = ({ page, top, onShare }) => {
  const set = (px: number) => onShare(Math.max(0.05, Math.min(0.95, topHeight(page, px / page) / page)));
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Height of the lines and the video"
      aria-valuenow={Math.round((top / page) * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      title="Drag to share the height · double-click: as it was"
      className="h-[5px] shrink-0 bg-[#0b0b0d] hover:bg-[#3a3b42] focus-visible:bg-indigo-500 focus:outline-none cursor-row-resize touch-none"
      onDoubleClick={() => onShare(null)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        set(top + (e.key === 'ArrowUp' ? -16 : 16));
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const el = e.currentTarget;
        const from = e.clientY;
        const move = (ev: PointerEvent) => set(top + ev.clientY - from);
        const up = () => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
      }}
    />
  );
};

// ---- The lines ----

/** m:ss.t, as the list's times. */
const clock = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')}.${tenths % 10}`;
};

/** The words of a line as it plays: said, being said (underlined) and to come, spread evenly over it. */
const PlayingWords: React.FC<{ text: string; from: number; to: number; time: ReviewClock; hue: string; bright?: boolean }> = ({ text, from, to, time, hue, bright = false }) => {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [at, setAt] = useState(-1);
  useLiveFrame(time.currentTime, time.isPlaying, time.getLiveTime, (t) => {
    const next = t < from || t > to || to <= from ? -1 : Math.min(words.length - 1, Math.floor(((t - from) / (to - from)) * words.length));
    setAt((was) => (was === next ? was : next));
  });
  if (at < 0) return <>{text}</>;
  return (
    <>
      {words.map((word, i) => (
        <React.Fragment key={i}>
          {i > 0 && ' '}
          <span
            className={i === at ? `underline decoration-2 underline-offset-4 ${bright ? 'text-white' : 'text-slate-200'}` : i > at ? 'text-slate-500' : undefined}
            style={i === at ? { textDecorationColor: hue } : undefined}
          >
            {word}
          </span>
        </React.Fragment>
      ))}
    </>
  );
};

const LineRow = React.memo<{
  line: AudioEditLine;
  current: boolean;
  /** The clock, only for the line playing. */
  time: ReviewClock | null;
  cols: string;
  onGo: (key: string) => void;
  onPlay: (key: string) => void;
}>(({ line, current, time, cols, onGo, onPlay }) => {
  const hue = line.hue ?? '#8b8df5';
  return (
    <button
      type="button"
      // The keys stay the timeline's: a press here picks the line there and does not take them.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onGo(line.key)}
      onDoubleClick={() => onPlay(line.key)}
      aria-current={current || undefined}
      title="Click: go to this line and pick it · double-click: play it"
      className={`relative w-full grid items-start gap-3 px-3 py-[7px] border-b border-black/40 text-left cursor-default ${current ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'}`}
      style={{ gridTemplateColumns: cols }}
    >
      {current && <span aria-hidden="true" className="absolute left-0 inset-y-0 w-[2px] bg-indigo-400" />}
      <span
        className={`justify-self-start min-w-[24px] text-center rounded px-1 font-mono text-[11px] leading-[18px] font-semibold ${line.hue ? 'text-slate-950' : 'bg-slate-800 text-slate-300'}`}
        style={line.hue ? { background: line.hue } : undefined}
      >
        {line.number}
      </span>
      <span className="min-w-0 flex flex-col text-[11px] leading-[18px] text-slate-400">
        <span className="font-mono tabular-nums">{line.start === null ? '–' : clock(line.start)}</span>
        {line.speaker && (
          <span className="flex items-center gap-1 min-w-0">
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-sm shrink-0" style={{ background: line.speakerColor ?? '#818cf8' }} />
            <span className="truncate">{line.speaker}</span>
          </span>
        )}
      </span>
      <span className="text-[12px] leading-[19px] text-slate-400 line-clamp-3">
        {time ? <PlayingWords text={line.source} from={line.srcStart} to={line.srcEnd} time={time} hue={hue} /> : line.source || '–'}
      </span>
      {/* 14 px on a 21 px line, so Devanagari and Bangla matras are not cut */}
      <span className={`text-[14px] leading-[21px] line-clamp-3 ${current ? 'text-white' : 'text-slate-200'}`}>
        {time && line.start !== null && line.end !== null ? <PlayingWords text={line.dub} from={line.start} to={line.end} time={time} hue={hue} bright /> : line.dub || '–'}
      </span>
    </button>
  );
});

/** Every line, the original beside the dub: it follows what plays, and a click goes to a line and picks it on the timeline. */
export const AudioEditLines: React.FC<{
  lines: AudioEditLine[];
  language: string;
  pickedKey: string | null;
  time: ReviewClock;
  onGo: (key: string) => void;
  onPlay: (key: string) => void;
}> = ({ lines, language, pickedKey, time, onGo, onPlay }) => {
  const box = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState(-1);
  const [begun, setBegun] = useState(-1);
  useLiveFrame(time.currentTime, time.isPlaying, time.getLiveTime, (t) => {
    const next = lineSaid(lines, t);
    setSaid((was) => (was === next ? was : next));
    const last = next >= 0 ? next : lineBegun(lines, t);
    setBegun((was) => (was === last ? was : last));
  });
  const picked = pickedKey ? lines.findIndex((line) => line.key === pickedKey) : -1;
  // While playing, the line being said (or just said); else the one picked, else the one at the playhead.
  const current = time.isPlaying && begun >= 0 ? begun : picked >= 0 ? picked : said;
  const speakers = lines.some((line) => line.speaker);
  const cols = `34px ${speakers ? '92px' : '54px'} minmax(0,1fr) minmax(0,1.2fr)`;
  const rows = useWindowRows({ scroller: box, count: lines.length, estimate: () => 36, keyOf: (i) => lines[i].key, data: lines });
  // It follows the line, but not while someone scrolls the list by hand.
  const byHand = useRef(0);
  const scrollTo = rows.scrollToRow;
  useEffect(() => {
    if (current < 0 || performance.now() - byHand.current < 3000) return;
    scrollTo(current, 'nearest');
  }, [current, scrollTo]);
  const go = useRef({ onGo, onPlay });
  go.current = { onGo, onPlay };
  const onGoStable = useCallback((key: string) => go.current.onGo(key), []);
  const onPlayStable = useCallback((key: string) => go.current.onPlay(key), []);
  return (
    <section aria-label="Lines" className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-950">
      <div className="h-6 shrink-0 grid items-center gap-3 px-3 border-b border-black/50 bg-slate-900 text-[11px] text-slate-400 whitespace-nowrap" style={{ gridTemplateColumns: cols, paddingRight: 20 }}>
        <span>Line</span>
        <span>Starts</span>
        <span>Original</span>
        <span className="truncate">{language}</span>
      </div>
      <div ref={box} onWheel={() => (byHand.current = performance.now())} className="flex-1 min-h-0 ae-list overflow-y-scroll overscroll-contain">
        <div ref={rows.spacerRef} aria-hidden="true" style={{ height: rows.padTop }} />
        {lines.slice(rows.start, rows.end).map((line, k) => {
          const i = rows.start + k;
          return (
            <div key={line.key} ref={rows.rowRef(i)}>
              <LineRow line={line} current={i === current} time={i === said && time.isPlaying ? time : null} cols={cols} onGo={onGoStable} onPlay={onPlayStable} />
            </div>
          );
        })}
        <div aria-hidden="true" style={{ height: rows.padBottom }} />
      </div>
    </section>
  );
};

// ---- The video ----

/** The picture beside the lines, the dub's line on it; it can go to a window of its own. */
export const AudioEditVideo: React.FC<{
  video: ReviewVideo;
  /** The picture's clock (the original's). */
  picture: ReviewClock;
  /** The dub's own clock, for its line. */
  time: ReviewClock;
  lines: AudioEditLine[];
  height: number;
  /** Alone in the row, it takes all of it. */
  alone: boolean;
  words: boolean;
  onWords: (on: boolean) => void;
  onOut: () => void;
  onReplace: () => void;
  onTogglePlay: () => void;
  /** Full screen (useAudioEditFullscreen): the picture's own element, and whether it fills the screen. */
  stageRef: React.RefObject<HTMLElement | null>;
  full: boolean;
  onFull: () => void;
}> = ({ video, picture, time, lines, height, alone, words, onWords, onOut, onReplace, onTogglePlay, stageRef, full, onFull }) => {
  const [aspect, setAspect] = useState(16 / 9);
  const [said, setSaid] = useState(-1);
  useLiveFrame(time.currentTime, time.isPlaying, time.getLiveTime, (t) => {
    const next = lineSaid(lines, t);
    setSaid((was) => (was === next ? was : next));
  });
  const button = 'w-7 h-7 rounded grid place-items-center text-slate-200 hover:text-white hover:bg-white/15 cursor-default';
  const text = words && said >= 0 ? lines[said]?.dub ?? '' : '';
  return (
    <section
      ref={stageRef}
      aria-label="Video"
      className={`group relative min-h-0 bg-black overflow-hidden ${alone ? 'flex-1 min-w-0' : 'shrink-0 max-w-[46%] border-l border-black/60'}`}
      style={alone ? undefined : { width: Math.max(150, Math.round(height * aspect)) }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="absolute inset-0" onClick={onTogglePlay}>
        <ReviewPicture video={video} {...picture} onAspect={setAspect} className="w-full h-full object-contain" />
      </div>
      {text && (
        <p className={`absolute inset-x-3 text-center pointer-events-none ${full ? 'bottom-[6vh]' : 'bottom-2'}`}>
          <span className={`inline-block rounded bg-black/65 text-white line-clamp-3 ${full ? 'max-w-[80%] px-4 py-1 text-[clamp(20px,3.2vh,40px)] leading-[1.5]' : 'max-w-full px-2 py-0.5 text-[14px] leading-[21px]'}`}>{text}</span>
        </p>
      )}
      <div className="absolute right-1.5 top-1.5 flex gap-0.5 rounded-md bg-black/60 p-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <button type="button" aria-pressed={words} onClick={() => onWords(!words)} title={words ? "Take the dub's line off the picture" : "Show the dub's line on the picture"} aria-label="Line on the picture" className={`${button} ${words ? 'bg-white/15' : ''}`}>
          <Captions className="w-4 h-4" />
        </button>
        {/* Choosing a file and a window of its own both open outside the full screen. */}
        {!full && (
          <>
            <button type="button" onClick={onReplace} title="Another video in its place" aria-label="Replace the video" className={button}>
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onOut} title="The video in a window of its own" aria-label="Video in its own window" className={button}>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onFull}
          title={full ? 'Exit full screen (Ctrl + F or Esc)' : 'Full screen (Ctrl + F)'}
          aria-label={full ? 'Exit full screen' : 'Full screen'}
          aria-keyshortcuts="Control+F Meta+F"
          className={button}
        >
          {full ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
      </div>
    </section>
  );
};

// ---- Meters ----

/** One upright meter, drawn each frame while playing without drawing the page; it falls back slowly, so a short peak can be read. */
export const UprightMeter: React.FC<{ getPeak?: () => number; on: boolean; className?: string }> = ({ getPeak, on, className = '' }) => {
  const cover = useRef<HTMLSpanElement>(null);
  const read = useRef(getPeak);
  read.current = getPeak;
  useEffect(() => {
    const draw = (peak: number) => {
      if (cover.current) cover.current.style.height = `${peak > 0 ? (1 - meterFill(peak)) * 100 : 101}%`;
    };
    if (!on) return draw(0);
    let frame = 0;
    let shown = 0;
    const tick = () => {
      shown = Math.max(read.current?.() ?? 0, shown * 0.9);
      draw(shown);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return (
    <span
      aria-hidden="true"
      className={`relative block overflow-hidden rounded-[1px] ${className}`}
      // Green to −12, yellow to −3, red over it.
      style={{ background: 'linear-gradient(0deg, #2fa866 0 75%, #d8b13c 75% 93.75%, #e0453c 93.75%)' }}
    >
      <span ref={cover} className="absolute -inset-x-px top-0 h-full bg-[#141519]" />
    </span>
  );
};

/** The loudest this has been since it was last cleared, in dB; a click clears it. */
const PeakReading: React.FC<{ getPeak?: () => number; on: boolean; label: string }> = ({ getPeak, on, label }) => {
  const el = useRef<HTMLButtonElement>(null);
  const most = useRef(0);
  const read = useRef(getPeak);
  read.current = getPeak;
  const draw = () => {
    if (!el.current) return;
    const db = most.current > 0 ? 20 * Math.log10(most.current) : null;
    el.current.textContent = db === null || db < -60 ? '–' : `${db < -0.05 ? '−' : ''}${Math.abs(db).toFixed(1)}`;
    el.current.style.color = db !== null && db >= -0.05 ? '#ff8a80' : '';
  };
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const tick = () => {
      const now = read.current?.() ?? 0;
      if (now > most.current) {
        most.current = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return (
    <button
      ref={el}
      type="button"
      onClick={() => {
        most.current = 0;
        draw();
      }}
      aria-label={`${label}: loudest so far, dB`}
      title="The loudest so far, in dB. Click to start again"
      className="h-[18px] w-full rounded-sm bg-black/40 font-mono text-[10px] tabular-nums text-slate-300 text-center cursor-default"
    >
      –
    </button>
  );
};

/** The narrow meters beside the video: the original, the dub. */
export const AudioEditMeters: React.FC<{ meters: { label: string; name: string; on: boolean; getPeak?: () => number }[] }> = ({ meters }) => (
  <section aria-label="Meters" className="w-[92px] shrink-0 min-h-0 flex gap-2 px-2 py-2 border-l border-black/60 bg-slate-900">
    <span aria-hidden="true" className="relative w-5 mt-[22px] mb-[18px] font-mono text-[10px] text-slate-500">
      {[0, -6, -12, -24, -36].map((db) => (
        <span key={db} className="absolute right-0 -translate-y-1/2" style={{ top: `${(db / FLOOR_DB) * 100}%` }}>
          {Math.abs(db)}
        </span>
      ))}
    </span>
    {meters.map((m) => (
      <span key={m.label} title={m.name} className="flex-1 min-w-0 flex flex-col items-center gap-1">
        <PeakReading getPeak={m.getPeak} on={m.on} label={m.name} />
        <UprightMeter getPeak={m.getPeak} on={m.on} className="flex-1 w-2.5" />
        <span className="text-[10px] leading-[14px] text-slate-400">{m.label}</span>
      </span>
    ))}
  </section>
);

// ---- The Mixer ----

export interface MixStrip {
  key: string;
  /** SRC, A1…: the same as on the track's head; none for a speaker who shares a track. */
  badge?: string;
  name: string;
  color?: string;
  db: number;
  min: number;
  max: number;
  /** What the fader changes, said on hover. */
  hint: string;
  muted: boolean;
  soloed: boolean;
  heard: boolean;
  onDb: (db: number) => void;
  /** Hears the fader as it moves; without it, the level is set when the fader is let go (it renders the file). */
  live?: boolean;
  onMute: () => void;
  onSolo: () => void;
  getPeak?: () => number;
}

const levelText = (db: number, min: number) => (db <= min && min <= -40 ? '−∞' : `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)}`);

const Fader: React.FC<{ strip: MixStrip }> = ({ strip }) => {
  const { db, min, max, live, onDb } = strip;
  const [held, setHeld] = useState<number | null>(null);
  const shown = held ?? db;
  const rail = useRef<HTMLDivElement>(null);
  const place = (v: number) => (max - v) / (max - min);
  const snap = (v: number) => Math.round(Math.max(min, Math.min(max, v)) * 2) / 2;
  const set = (v: number) => {
    if (snap(v) !== db) onDb(snap(v));
  };
  return (
    <div
      ref={rail}
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`${strip.name} level`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown}
      aria-valuetext={`${levelText(shown, min)} dB`}
      title={`${strip.hint} Double-click for 0 dB.`}
      className={`relative w-6 h-full touch-none cursor-default focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 rounded-sm ${strip.heard ? '' : 'opacity-50'}`}
      onDoubleClick={() => set(0)}
      onKeyDown={(e) => {
        const by = { ArrowUp: 0.5, ArrowDown: -0.5, PageUp: 3, PageDown: -3 }[e.key];
        if (by === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        set(shown + by);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        const height = Math.max(1, el.getBoundingClientRect().height - 14);
        el.setPointerCapture(e.pointerId);
        const fromY = e.clientY;
        const from = db;
        let to = from;
        const move = (ev: PointerEvent) => {
          // Shift: finer.
          to = snap(from - ((ev.clientY - fromY) / height) * (max - min) * (ev.shiftKey ? 0.25 : 1));
          setHeld(to);
          if (live) onDb(to);
        };
        const end = (keep: boolean) => {
          el.removeEventListener('pointermove', move);
          el.removeEventListener('pointerup', up);
          el.removeEventListener('pointercancel', cancel);
          setHeld(null);
          if (!keep && live) onDb(from);
          else if (keep && !live && to !== from) onDb(to);
        };
        const up = () => end(true);
        const cancel = () => end(false);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', cancel);
      }}
    >
      <span aria-hidden="true" className="absolute left-1/2 top-[7px] bottom-[7px] w-[2px] -ml-px rounded bg-black/70" />
      <span aria-hidden="true" className="absolute inset-x-0 top-[7px] bottom-[7px] pointer-events-none">
        <span className="absolute inset-x-1 h-px bg-slate-600" style={{ top: `${place(0) * 100}%` }} />
        <span className="absolute left-0.5 right-0.5 h-[14px] -mt-[7px] rounded-[2px] bg-[#6d6f78] border border-black/60 shadow" style={{ top: `${place(shown) * 100}%` }}>
          <span className="absolute inset-x-0.5 top-1/2 h-px -mt-px bg-white/90" />
        </span>
      </span>
    </div>
  );
};

const msButton = (on: boolean, onClass: string) => `flex-1 h-5 rounded-[3px] text-[11px] font-semibold cursor-default ${on ? onClass : 'bg-[#33343a] text-[#a7a9b0] hover:text-white'}`;

/** A fader and a meter for every track, and what comes out; the same levels as the track heads'. */
export const AudioMixer: React.FC<{ strips: MixStrip[]; isPlaying: boolean; getMain?: () => number }> = ({ strips, isPlaying, getMain }) => (
  <aside aria-label="Mixer" className="shrink-0 max-w-[45%] min-h-0 flex border-l border-black bg-[#212126]" data-mixer="">
    <div className="min-w-0 flex overflow-x-auto overflow-y-hidden">
      {strips.map((s) => (
        <section key={s.key} aria-label={s.name} className="w-[68px] shrink-0 min-h-0 flex flex-col gap-1 px-1.5 py-1.5 border-r border-[#090909]">
          <span className="h-4 flex items-center justify-center gap-1 text-[11px] leading-4 text-slate-300 min-w-0" title={s.badge ? `${s.badge} · ${s.name}` : s.name}>
            {s.color && <span aria-hidden="true" className="w-1.5 h-1.5 shrink-0 rounded-sm" style={{ background: s.color }} />}
            <span className="truncate">{s.badge ?? s.name}</span>
          </span>
          <span className="h-4 text-center font-mono text-[10px] leading-4 tabular-nums text-slate-400">{levelText(s.db, s.min)}</span>
          <span className="flex-1 min-h-[40px] flex justify-center gap-1.5">
            <Fader strip={s} />
            <UprightMeter getPeak={s.getPeak} on={isPlaying && s.heard} className="w-1.5 h-full" />
          </span>
          <span className="flex gap-1">
            <button type="button" aria-pressed={s.soloed} aria-label={`Solo ${s.name}`} title={`Solo: hear only ${s.name}`} onClick={s.onSolo} className={msButton(s.soloed, 'bg-slate-200 text-[#111]')}>
              S
            </button>
            <button type="button" aria-pressed={s.muted} aria-label={`Mute ${s.name}`} title={`Mute ${s.name}`} onClick={s.onMute} className={msButton(s.muted, 'bg-[#e61b1b] text-white')}>
              M
            </button>
          </span>
          {s.badge && <span className="h-4 truncate text-center text-[11px] leading-4 text-slate-400" title={s.name}>{s.name}</span>}
          {!s.badge && <span className="h-4" />}
        </section>
      ))}
    </div>
    <section aria-label="Main" className="w-[58px] shrink-0 min-h-0 flex flex-col gap-1 px-1.5 py-1.5 bg-[#1b1b20]">
      <span className="h-4 text-center text-[11px] leading-4 text-slate-200">Main</span>
      <PeakReading getPeak={getMain} on={isPlaying} label="Main" />
      <span className="flex-1 min-h-[40px] flex justify-center">
        <UprightMeter getPeak={getMain} on={isPlaying} className="w-3.5 h-full" />
      </span>
      <span className="h-4 text-center text-[10px] leading-4 text-slate-500">dB</span>
    </section>
  </aside>
);

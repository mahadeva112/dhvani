import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronsLeft,
  ChevronsRight,
  GripHorizontal,
  Maximize,
  Minimize,
  MoreHorizontal,
  Pause,
  Play,
  Video,
  VolumeX,
  X,
} from 'lucide-react';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { useLiveTime } from './useLiveTime';

type Box = { x: number; y: number; w: number; h: number };
/** `win`: where its own window was last left on the screen (its page area); `cc`: the line playing shown over the picture. */
type Saved = Box & { compact: boolean; win?: Box; cc?: boolean };

const KEY = 'dhvani.reviewVideo.float';
const MARGIN = 8;
const MIN_W = 200;
const MIN_H = 180;
/** How close to a corner of the window a dropped player has to be to settle into it. */
const SNAP = 90;
/** A new box's size; after that it is the size it was left at. */
const START: Box = { x: 0, y: 96, w: 320, h: 380 };
/** The in-app box's title bar; in a window of its own the system's title bar takes its place. */
const HEADER = 36;
/** The speeds the player's speed button steps through, as the Dub page's own speed list. */
const SPEEDS = [0.75, 1, 1.25, 1.5];
/** How long the pointer rests before the controls fade while it plays (ms), as popular players do. */
const IDLE_MS = 2000;
/** A frameless window is moved by its title bar; its buttons stay clickable. */
const DRAG = { WebkitAppRegion: 'drag' } as React.CSSProperties;
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
/** Desktop builds let only windows with this name open blank and stay inside the app. */
const WINDOW_NAME = 'dhvani-review-video';
type Edge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
const HANDLES: { edge: Edge; className: string }[] = [
  { edge: 'n', className: '-top-1 left-3 right-3 h-2 cursor-ns-resize' },
  { edge: 's', className: '-bottom-1 left-3 right-3 h-2 cursor-ns-resize' },
  { edge: 'w', className: '-left-1 top-3 bottom-3 w-2 cursor-ew-resize' },
  { edge: 'e', className: '-right-1 top-3 bottom-3 w-2 cursor-ew-resize' },
  { edge: 'nw', className: '-top-1 -left-1 w-3.5 h-3.5 cursor-nwse-resize' },
  { edge: 'ne', className: '-top-1 -right-1 w-3.5 h-3.5 cursor-nesw-resize' },
  { edge: 'sw', className: '-bottom-1 -left-1 w-3.5 h-3.5 cursor-nesw-resize' },
  { edge: 'se', className: '-bottom-1 -right-1 w-3.5 h-3.5 cursor-nwse-resize' },
];

const formatClock = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

/** The box moved and shrunk so all of it is on screen. */
const clampBox = (b: Box): Box => {
  const w = Math.max(MIN_W, Math.min(b.w, window.innerWidth - 2 * MARGIN));
  const h = Math.max(MIN_H, Math.min(b.h, window.innerHeight - 2 * MARGIN));
  return {
    w,
    h,
    x: Math.max(MARGIN, Math.min(b.x, window.innerWidth - w - MARGIN)),
    y: Math.max(MARGIN, Math.min(b.y, window.innerHeight - h - MARGIN)),
  };
};

/**
 * Where it was left, and its size. "Video only" is never carried over: it
 * always opens with its controls, so a stray double-click can't leave it
 * without them every time after.
 */
const readSaved = (): Saved => {
  const fallback = { ...START, x: window.innerWidth - START.w - 24, compact: false };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && [s.x, s.y, s.w, s.h].every(Number.isFinite) ? { ...fallback, ...s, ...clampBox(s), compact: false } : fallback;
  } catch {
    return fallback;
  }
};

/**
 * The desktop app opens its window with no system frame: it draws the in-app
 * box's own title bar, so it is the same player over the app or outside it.
 * A browser's pop-up always has its own title bar, so there it has none.
 */
const FRAMELESS = navigator.userAgent.includes('Electron');

/** Where the in-app box is on the screen, near enough: its own window opens there. */
const onScreen = (b: Box): Box => ({
  x: Math.round(window.screenX + (window.outerWidth - window.innerWidth) / 2 + b.x),
  y: Math.round(window.screenY + window.outerHeight - window.innerHeight + b.y),
  w: b.w,
  h: FRAMELESS ? b.h : b.h - HEADER,
});

/**
 * A window of its own for the player, styled like the app (its stylesheets
 * are copied in), or null where pop-ups are blocked. The name is new each
 * time, so a window still closing is never handed back.
 */
type OwnWindow = { win: Window; host: HTMLElement };
const openOwnWindow = (box: Box, title: string): OwnWindow | null => {
  const win = window.open('', `${WINDOW_NAME}-${Date.now()}`, `popup,left=${box.x},top=${box.y},width=${box.w},height=${box.h}`);
  if (!win) return null;
  const doc = win.document;
  doc.title = title;
  doc.documentElement.className = document.documentElement.className;
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
    const copy = node.cloneNode(true) as HTMLElement;
    if (node instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = node.href;
    doc.head.appendChild(copy);
  });
  doc.body.style.cssText = 'margin:0;background:#020617;overflow:hidden';
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  // Browsers size a new window by its page, Electron by its frame: once it is
  // up, its page is made the size it was left at, so it never creeps smaller.
  win.requestAnimationFrame(() => {
    if (win.innerWidth !== box.w || win.innerHeight !== box.h) {
      win.resizeTo(box.w + win.outerWidth - win.innerWidth, box.h + win.outerHeight - win.innerHeight);
    }
  });
  return { win, host };
};

/** The desktop app opens a window whenever asked; a browser only straight from a click. */
const IN_BROWSER = !FRAMELESS;
let reserved: OwnWindow | null = null;

/**
 * Called in the click that shows the video (Add video, Show video), and true
 * when it opened the window. The player comes a moment later, when a browser
 * would no longer let it open one, so in a browser its window opens now, in
 * the click, and the player takes it. One click buys only one of a window or
 * a file picker, so for a new video the window opens with a button that
 * picks the file (`choose`, given the window's document) from a click of its
 * own. The desktop app opens windows whenever asked and needs none of this.
 */
export const reserveReviewWindow = (choose?: (doc: Document) => void): boolean => {
  if (!IN_BROWSER) return false;
  if (!reserved || reserved.win.closed) {
    const saved = readSaved();
    reserved = openOwnWindow(saved.win ?? onScreen(saved), 'Review video');
    if (!reserved) return false;
    const { win } = reserved;
    // Not left behind when the app's page goes.
    window.addEventListener('pagehide', () => win.close(), { once: true });
  }
  const { win, host } = reserved;
  win.focus();
  host.replaceChildren();
  if (choose) {
    const button = win.document.createElement('button');
    button.type = 'button';
    button.textContent = 'Choose a video…';
    button.style.cssText =
      'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);padding:8px 14px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#e2e8f0;font:600 13px system-ui,sans-serif;cursor:default';
    button.addEventListener('click', () => choose(win.document));
    host.appendChild(button);
  }
  return true;
};

const takeReserved = (): OwnWindow | null => {
  const taken = reserved && !reserved.win.closed ? reserved : null;
  reserved = null;
  taken?.host.replaceChildren();
  return taken;
};

/**
 * The review video in a window of its own, like REAPER's video window: moved
 * anywhere, onto another screen, sized by the system, and opened again where
 * it was left. Closing it hides the video; Show video opens it again. A reel
 * or a wide video always fits inside it whole, with black bars. It
 * plays nothing itself: its buttons drive the player.
 *
 * Only where a window can't open (a browser blocking pop-ups) does it show as
 * a box over the page instead: moved by its title bar (settling into a corner
 * when dropped near one), sized from any edge or corner; its menu tries the
 * window again.
 */
export const ReviewVideoFloat: React.FC<
  ReviewClock & {
    video: ReviewVideo;
    onTogglePlay: () => void;
    onPrevLine: () => void;
    onNextLine: () => void;
    trackMode: 'source' | 'synth' | 'both';
    onTrackMode: (mode: 'source' | 'synth' | 'both') => void;
    /** Opens the file picker in the given window's document. */
    onReplace: (doc: Document) => void;
    /** Drops the picked video; with `overUpload` the uploaded one plays again. */
    onRemove: () => void;
    /** A picked video plays over an upload that is itself a video. */
    overUpload?: boolean;
    /** Hides the window; the video stays picked. */
    onHide: () => void;
    /** The dub's lines on the video's clock: drawn on the seek bar, and the one playing shown over the picture. */
    lines?: { start: number; end: number; text: string }[];
    /** The video's length on the same clock (s), for the seek bar. */
    length?: number;
    /** Puts the playhead at `t` on the video's clock. */
    onSeek?: (t: number) => void;
    onSpeed?: (rate: number) => void;
  }
> = ({ video, onTogglePlay, onPrevLine, onNextLine, trackMode, onTrackMode, onReplace, onRemove, overUpload = false, onHide, lines = [], length = 0, onSeek, onSpeed, ...clock }) => {
  const [saved, setSaved] = useState<Saved>(readSaved);
  const [snapTo, setSnapTo] = useState<Box | null>(null);
  const [sizing, setSizing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [aspect, setAspect] = useState<number | null>(null);
  const [own, setOwn] = useState<{ win: Window; host: HTMLElement } | null>(null);
  /** The window couldn't open, so it is the box over the page; `attempt` tries again. */
  const [blocked, setBlocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const live = useRef(saved);
  live.current = saved;
  const hideRef = useRef(onHide);
  hideRef.current = onHide;
  const time = useLiveTime(clock.currentTime, clock.isPlaying, clock.getLiveTime, 0.1, own?.win);
  /*
   * As the players everyone knows (2026-12-19, docs/review-player-modern-mock.html): a click on the picture plays
   * or pauses, a double-click goes full screen (on a side: the previous or next line), the controls sit over the
   * picture and fade, with the pointer, 2 s after it rests while it plays.
   */
  const stageRef = useRef<HTMLDivElement>(null);
  const seekRef = useRef<HTMLDivElement>(null);
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<number | null>(null);
  const clickTimer = useRef<number | null>(null);
  const [flash, setFlash] = useState<{ n: number; playing: boolean } | null>(null);
  const [sign, setSign] = useState<{ n: number; side: 'prev' | 'next' } | null>(null);
  const [hoverAt, setHoverAt] = useState<number | null>(null);
  const [full, setFull] = useState(false);
  const seeking = useRef(false);
  const view = (): Window => own?.win ?? window;
  const wake = () => {
    setIdle(false);
    if (idleTimer.current) view().clearTimeout(idleTimer.current);
    idleTimer.current = view().setTimeout(() => setIdle(true), IDLE_MS);
  };
  useEffect(() => () => {
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    if (clickTimer.current) window.clearTimeout(clickTimer.current);
  }, []);
  // Playing starts the count too, so the controls fade even if the pointer never moves after the click.
  useEffect(() => {
    if (clock.isPlaying) wake();
    else setIdle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock.isPlaying]);
  const ccOn = saved.cc !== false;
  const hidden = idle && clock.isPlaying && !menuOpen && hoverAt === null;
  const toggleFull = () => {
    const doc = own?.win.document ?? document;
    if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => {});
    else void (own ? doc.documentElement : stageRef.current)?.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const doc = own?.win.document ?? document;
    const onChange = () => setFull(Boolean(doc.fullscreenElement));
    doc.addEventListener('fullscreenchange', onChange);
    return () => doc.removeEventListener('fullscreenchange', onChange);
  }, [own]);
  const play = () => {
    setFlash({ n: Date.now(), playing: !clock.isPlaying });
    onTogglePlay();
  };
  const jump = (side: 'prev' | 'next') => {
    if (side === 'prev') onPrevLine();
    else onNextLine();
    setSign({ n: Date.now(), side });
  };
  const onOverlay = (e: React.SyntheticEvent) => Boolean((e.target as HTMLElement).closest('[data-overlay]'));
  const onStageClick = (e: React.MouseEvent) => {
    if (onOverlay(e) || clickTimer.current) return;
    clickTimer.current = view().setTimeout(() => {
      clickTimer.current = null;
      play();
    }, 220);
  };
  const onStageDouble = (e: React.MouseEvent<HTMLDivElement>) => {
    if (onOverlay(e)) return;
    if (clickTimer.current) view().clearTimeout(clickTimer.current);
    clickTimer.current = null;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / Math.max(1, r.width);
    if (x < 0.3) jump('prev');
    else if (x > 0.7) jump('next');
    else toggleFull();
  };
  /** Keys pressed over its own window that are the player's own; the rest go on to the app (Space plays). */
  const ownKeys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  ownKeys.current = (e) => {
    const k = e.key.toLowerCase();
    // Ctrl + F is full screen too, as in Video edit and Audio edit.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === 'f') {
      if (!e.repeat) toggleFull();
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === 'f') toggleFull();
    else if (k === 'c') update({ cc: !ccOn });
    else if (k === 'v') update({ compact: !saved.compact });
    else return false;
    return true;
  };
  const pct = (t: number) => `${length > 0 ? Math.max(0, Math.min(100, (t / length) * 100)) : 0}%`;
  const lineAt = (t: number) => lines.find((l) => t >= l.start && t <= l.end);
  const timeAtX = (clientX: number) => {
    const r = seekRef.current?.getBoundingClientRect();
    return r && r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * length : 0;
  };

  const update = (next: Partial<Saved>, keep = true) => {
    const merged = { ...live.current, ...next };
    live.current = merged;
    setSaved(merged);
    if (!keep) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(merged));
    } catch {
      /* Where it was left is a convenience; it just isn't kept. */
    }
  };

  useLayoutEffect(() => {
    const onResize = () => update(clampBox(live.current), false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => setAspect(null), [video.url]);

  useEffect(() => {
    const opened = takeReserved() ?? openOwnWindow(live.current.win ?? onScreen(live.current), video.name);
    setBlocked(!opened);
    if (!opened) return;
    const { win } = opened;
    setOwn(opened);
    /** Kept while it is open: moving a window on screen fires nothing to listen for. */
    const keepPlace = () => {
      if (win.closed) return;
      const b = { x: win.screenX, y: win.screenY, w: win.innerWidth, h: win.innerHeight };
      const was = live.current.win;
      if (!was || was.x !== b.x || was.y !== b.y || was.w !== b.w || was.h !== b.h) update({ win: b });
    };
    const watch = window.setInterval(() => {
      if (!win.closed) return keepPlace();
      window.clearInterval(watch);
      hideRef.current();
    }, 500);
    // Keys pressed over it do what they do over the app: Space plays.
    const forward = (e: KeyboardEvent) => {
      if (ownKeys.current(e)) {
        e.preventDefault();
        return;
      }
      const copy = new KeyboardEvent('keydown', {
        key: e.key,
        code: e.code,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        repeat: e.repeat,
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(copy);
      if (copy.defaultPrevented) e.preventDefault();
    };
    win.addEventListener('keydown', forward);
    const closeWithApp = () => win.close();
    window.addEventListener('pagehide', closeWithApp);
    return () => {
      window.clearInterval(watch);
      window.removeEventListener('pagehide', closeWithApp);
      keepPlace();
      win.close();
      setOwn(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (own) own.win.document.title = video.name;
  }, [own, video.name]);

  useEffect(() => {
    if (!menuOpen) return;
    const doc = menuRef.current?.ownerDocument ?? document;
    const close = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    doc.addEventListener('pointerdown', close);
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('pointerdown', close);
      doc.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const drag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const dx = e.clientX - live.current.x;
    const dy = e.clientY - live.current.y;
    let corner: Box | null = null;
    const move = (ev: PointerEvent) => {
      const b = clampBox({ ...live.current, x: ev.clientX - dx, y: ev.clientY - dy });
      update(b, false);
      const { w, h } = b;
      const corners = [
        { x: 16, y: 16 },
        { x: window.innerWidth - w - 16, y: 16 },
        { x: 16, y: window.innerHeight - h - 16 },
        { x: window.innerWidth - w - 16, y: window.innerHeight - h - 16 },
      ];
      const near = corners.find((c) => Math.hypot(c.x - b.x, c.y - b.y) < SNAP);
      corner = near ? { ...near, w, h } : null;
      setSnapTo(corner);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSnapTo(null);
      update(corner ? { x: corner.x, y: corner.y } : {});
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Any edge or corner: the opposite side stays where it is. */
  const resize = (edge: Edge) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const start = { ...live.current };
    const x0 = e.clientX;
    const y0 = e.clientY;
    setSizing(true);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      let { x, y, w, h } = start;
      if (edge.includes('e')) w = Math.min(window.innerWidth - start.x - MARGIN, start.w + dx);
      if (edge.includes('s')) h = Math.min(window.innerHeight - start.y - MARGIN, start.h + dy);
      if (edge.includes('w')) {
        x = Math.max(MARGIN, Math.min(start.x + start.w - MIN_W, start.x + dx));
        w = start.x + start.w - x;
      }
      if (edge.includes('n')) {
        y = Math.max(MARGIN, Math.min(start.y + start.h - MIN_H, start.y + dy));
        h = start.y + start.h - y;
      }
      update({ x, y, w: Math.max(MIN_W, Math.round(w)), h: Math.max(MIN_H, Math.round(h)) }, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSizing(false);
      update({});
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /**
   * The box made the picture's shape: no bars. At its current width when that
   * fits; a reel too tall for that is made narrower instead, so all of it,
   * controls included, stays on the screen (or in the app's window).
   */
  const fitToPicture = () => {
    if (!aspect) return;
    // The controls sit over the picture, so the window is the picture's own shape.
    const bar = 0;
    if (!own) {
      const h = Math.min(saved.w / aspect + HEADER + bar, window.innerHeight - 2 * MARGIN);
      return update(clampBox({ ...saved, w: Math.round(Math.min(saved.w, (h - HEADER - bar) * aspect)), h: Math.round(h) }));
    }
    const { win } = own;
    const frameW = win.outerWidth - win.innerWidth;
    const frameH = win.outerHeight - win.innerHeight;
    const screen = win.screen as Screen & { availLeft?: number; availTop?: number };
    const left = screen.availLeft ?? 0;
    const top = screen.availTop ?? 0;
    const chrome = bar + (FRAMELESS ? HEADER : 0);
    const h = Math.min(win.innerWidth / aspect + chrome, screen.availHeight - frameH);
    const w = Math.round(Math.min(win.innerWidth, (h - chrome) * aspect));
    win.resizeTo(w + frameW, Math.round(h) + frameH);
    // Moved up or left if the new size would run off the screen.
    const x = Math.min(win.screenX, left + screen.availWidth - w - frameW);
    const y = Math.min(win.screenY, top + screen.availHeight - Math.round(h) - frameH);
    if (x !== win.screenX || y !== win.screenY) win.moveTo(Math.max(left, x), Math.max(top, y));
  };

  /** Clicks on its buttons leave the keyboard to the page, so Space still plays. */
  const press = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn();
  };
  const menuItem = 'w-full text-left px-2 py-1.5 rounded-md hover:bg-slate-800 text-slate-200 cursor-default';

  const iconButton = 'w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-default';

  /** Opens below the title bar, or above the controls in a browser's pop-up (which has no title bar of ours). */
  const menuUp = !!own && !FRAMELESS;
  const menu = (
    <div ref={menuRef} className="relative shrink-0" style={NO_DRAG}>
      <button
        type="button"
        onClick={press(() => setMenuOpen((o) => !o))}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="More"
        className={iconButton}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {menuOpen && (
        <div
          role="menu"
          className={`${
            menuUp
              ? 'fixed right-1 bottom-11 max-w-[calc(100vw-8px)] max-h-[calc(100vh-52px)] overflow-y-auto'
              : own
                ? 'fixed right-1 top-9 max-w-[calc(100vw-8px)] max-h-[calc(100vh-40px)] overflow-y-auto'
                : 'absolute right-0 top-8'
          } z-10 w-52 rounded-lg border border-slate-700 bg-slate-900 p-1 text-[12px] shadow-xl shadow-black/50`}
        >
          <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenuOpen(false); onReplace(own?.win.document ?? document); }}>
            Replace video…
          </button>
          <div className="my-1 border-t border-edge" />
          <button type="button" role="menuitem" className={menuItem} disabled={!aspect} onClick={() => { setMenuOpen(false); fitToPicture(); }}>
            {own ? 'Fit the window to the video' : 'Fit the box to the video'}
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenuOpen(false); update({ compact: !saved.compact }); }}>
            {saved.compact ? 'Show the controls' : 'Video only'}
          </button>
          {!own && (
            <button type="button" role="menuitem" className={menuItem} onClick={() => { setMenuOpen(false); setAttempt((a) => a + 1); }}>
              Open in its own window
            </button>
          )}
          {/* The uploaded video is the project's own file: nothing to remove, ✕ only hides it. */}
          {!video.fromUpload && (
            <>
              <div className="my-1 border-t border-edge" />
              <button
                type="button"
                role="menuitem"
                className={overUpload ? menuItem : 'w-full text-left px-2 py-1.5 rounded-md hover:bg-slate-800 text-rose-300 cursor-default'}
                onClick={() => { setMenuOpen(false); onRemove(); }}
              >
                {overUpload ? 'Back to the uploaded video' : 'Remove video'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );

  const current = lineAt(time);
  const fade = `transition-opacity duration-200 ${hidden ? 'opacity-0 pointer-events-none' : ''}`;
  const overlayButton = 'shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-slate-100 hover:bg-white/10 cursor-default';
  const hoverLine = hoverAt === null ? -1 : lines.findIndex((l) => hoverAt >= l.start && hoverAt <= l.end);
  /** The seek bar: the dub's lines drawn on it, thicker under the pointer, a dot to drag, the time and the line's words over the pointer. */
  const seekBar = (
    <div
      ref={seekRef}
      role="slider"
      aria-label="Position in the video"
      aria-valuemin={0}
      aria-valuemax={Math.round(length)}
      aria-valuenow={Math.round(time)}
      className="group/seek relative h-5 flex items-center cursor-pointer touch-none"
      onPointerMove={(e) => {
        const t = timeAtX(e.clientX);
        setHoverAt(t);
        if (seeking.current) onSeek?.(t);
      }}
      onPointerLeave={() => !seeking.current && setHoverAt(null)}
      onPointerDown={(e) => {
        if (e.button !== 0 || !onSeek || length <= 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        seeking.current = true;
        onSeek(timeAtX(e.clientX));
      }}
      onLostPointerCapture={() => {
        seeking.current = false;
        setHoverAt(null);
      }}
    >
      <div className="relative w-full h-[5px] group-hover/seek:h-[7px] rounded-full bg-white/15 transition-[height] duration-100 overflow-hidden">
        {length > 0 && lines.map((l) => <span key={`s${l.start}`} className="absolute inset-y-0 bg-white/15" style={{ left: pct(l.start), width: pct(Math.max(0, l.end - l.start)) }} />)}
        {hoverAt !== null && <span className="absolute inset-y-0 left-0 bg-white/30" style={{ width: pct(hoverAt) }} />}
        <span className="absolute inset-y-0 left-0 bg-indigo-400" style={{ width: pct(time) }} />
        {length > 0 && lines.map((l) => <span key={`g${l.start}`} className="absolute inset-y-0 w-[2px] bg-black/50" style={{ left: pct(l.start) }} />)}
      </div>
      <span className="absolute top-1/2 w-[13px] h-[13px] -mt-[6.5px] -ml-[6.5px] rounded-full bg-white shadow shadow-black/60 scale-75 group-hover/seek:scale-100 transition-transform duration-100 pointer-events-none" style={{ left: pct(time) }} />
      {hoverAt !== null && length > 0 && (
        <span
          className="absolute bottom-6 -translate-x-1/2 max-w-[80%] truncate rounded-lg border border-white/10 bg-slate-950/95 px-2 py-1 text-[11px] text-slate-100 shadow-lg shadow-black/50 pointer-events-none"
          style={{ left: `clamp(20%, ${pct(hoverAt)}, 80%)` }}
        >
          <span className="font-mono text-indigo-300 mr-1.5">{formatClock(hoverAt)}{hoverLine >= 0 ? ` · Line ${hoverLine + 1}` : ''}</span>
          {lineAt(hoverAt)?.text ?? ''}
        </span>
      )}
    </div>
  );
  /**
   * The picture with everything over it: a click plays or pauses, a double-click goes full screen (on a side: the
   * previous or next line), the line playing as a caption, and the controls on a shade at its foot. In a narrow
   * window the clock goes first, then the line jumps; play, Listen to and the menu always fit.
   */
  const stage = (picture: React.ReactNode, round: boolean, end?: React.ReactNode) => (
    <div
      ref={stageRef}
      className={`@container relative flex-1 min-h-0 flex flex-col bg-black overflow-hidden ${round ? 'rounded-b-xl' : ''} ${hidden ? 'cursor-none' : 'cursor-pointer'}`}
      onPointerMove={wake}
      onPointerLeave={() => setIdle(true)}
      onClick={onStageClick}
      onDoubleClick={onStageDouble}
    >
      {picture}
      {ccOn && current?.text && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-[8%] text-center text-[15px] font-bold leading-snug text-white transition-[bottom] duration-200"
          style={{ bottom: saved.compact || hidden ? 18 : 92, textShadow: '0 1px 3px #000, 0 0 2px #000' }}
        >
          {current.text}
        </div>
      )}
      {flash && (
        <span key={flash.n} aria-hidden="true" className="review-flash pointer-events-none absolute left-1/2 top-1/2 -ml-8 -mt-8 w-16 h-16 rounded-full bg-black/55 flex items-center justify-center text-white">
          {flash.playing ? <Play className="w-7 h-7 fill-current ml-1" /> : <Pause className="w-7 h-7 fill-current" />}
        </span>
      )}
      {sign && (
        <span
          key={sign.n}
          aria-hidden="true"
          className={`review-flash pointer-events-none absolute top-1/2 -mt-7 h-14 px-4 rounded-full bg-black/50 flex items-center text-[12px] font-semibold text-white ${sign.side === 'prev' ? 'left-4' : 'right-4'}`}
        >
          {sign.side === 'prev' ? '◀ Line' : 'Line ▶'}
        </span>
      )}
      {!saved.compact && (
        <>
          {/* Review player (Mock A, 2026-12-20): one floating glass bar over the picture, rounded, the seek bar inside it */}
          <div data-overlay className={`absolute inset-x-2.5 bottom-2.5 px-2.5 pt-1.5 pb-1 rounded-xl border border-white/10 bg-slate-950/70 backdrop-blur-md shadow-lg shadow-black/40 cursor-default ${fade}`}>
            {seekBar}
            <div className="flex items-center gap-0.5 h-9 min-w-0">
              <button type="button" onClick={press(() => jump('prev'))} aria-label="Previous line" title="Previous line" className={`hidden @[17rem]:flex ${overlayButton}`}>
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button type="button" onClick={press(play)} aria-label={clock.isPlaying ? 'Pause' : 'Play'} title={clock.isPlaying ? 'Pause (Space)' : 'Play (Space)'} className="shrink-0 mx-0.5 w-8 h-8 rounded-full flex items-center justify-center bg-slate-100 text-slate-950 hover:bg-white cursor-default">
                {clock.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
              </button>
              <button type="button" onClick={press(() => jump('next'))} aria-label="Next line" title="Next line" className={`hidden @[17rem]:flex ${overlayButton}`}>
                <ChevronsRight className="w-4 h-4" />
              </button>
              <span className="hidden @[20rem]:inline shrink-0 ml-1.5 font-mono text-[11px] text-slate-100 tabular-nums">
                {formatClock(time)}
                {length > 0 && <span className="text-slate-400"> / {formatClock(length)}</span>}
              </span>
              <div role="group" aria-label="Listen to" className="ml-auto shrink-0 flex bg-white/10 rounded-full p-0.5 gap-0.5 text-[10.5px]">
                {([
                  ['source', 'Orig'],
                  ['synth', 'Dub'],
                  ['both', 'Both'],
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={trackMode === mode}
                    onClick={press(() => onTrackMode(mode))}
                    className={`px-2 py-0.5 rounded-full cursor-default ${trackMode === mode ? 'bg-slate-100 text-slate-950 font-semibold' : 'text-slate-200 hover:text-white'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {onSpeed && (
                <button
                  type="button"
                  onClick={press(() => onSpeed(SPEEDS[(SPEEDS.indexOf(clock.playbackRate) + 1) % SPEEDS.length]))}
                  title="Speed: click for the next"
                  aria-label={`Speed ${clock.playbackRate}×`}
                  className="hidden @[15rem]:block shrink-0 h-6 px-1.5 rounded-md font-mono text-[11px] font-semibold text-slate-100 hover:bg-white/15 cursor-default"
                >
                  {clock.playbackRate}×
                </button>
              )}
              <button
                type="button"
                aria-pressed={ccOn}
                onClick={press(() => update({ cc: !ccOn }))}
                aria-label="Captions"
                title={ccOn ? 'Hide the line over the picture (C)' : 'Show the line playing over the picture (C)'}
                className={`hidden @[13rem]:flex shrink-0 h-6 px-1.5 items-center rounded-md text-[10.5px] font-bold cursor-default ${ccOn ? 'bg-indigo-500 text-white' : 'text-slate-200 hover:bg-white/10'}`}
              >
                CC
              </button>
              {end}
              <button type="button" onClick={press(toggleFull)} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen (F)' : 'Full screen (F)'} className={overlayButton}>
                {full ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  /**
   * The same title bar in the app's box and in the desktop app's window: the
   * box is dragged by our own pointer code, the window by the system.
   */
  const titleBar = (inWindow: boolean) => (
    <div
      onPointerDown={inWindow ? undefined : drag}
      onDoubleClick={inWindow ? undefined : (e) => !(e.target as HTMLElement).closest('button') && update({ compact: !saved.compact })}
      title={inWindow ? 'Drag to move' : 'Drag to move · double-click for the video only'}
      style={inWindow ? DRAG : undefined}
      className={`flex items-center gap-1.5 pl-2.5 pr-1.5 h-9 shrink-0 border-b border-edge bg-slate-900 cursor-default touch-none ${inWindow ? '' : 'rounded-t-xl'}`}
    >
      <GripHorizontal className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
      <Video className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-slate-100" title={video.name}>
        {video.name}
      </span>
      {video.fromUpload && (
        <span title="The video you uploaded for this project" className="shrink-0 rounded-full bg-slate-800 px-1.5 py-px text-[10px] font-semibold text-sky-300">
          Uploaded
        </span>
      )}
      <span title="The video is always silent; you hear what Listen to picks">
        <VolumeX className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-label="Muted" />
      </span>
      {menu}
      <button
        type="button"
        onClick={onHide}
        title="Hide (Show video brings it back)"
        aria-label="Hide the video"
        style={NO_DRAG}
        className={iconButton}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  if (own) {
    return createPortal(
      <section aria-label="Review video" className="group h-screen flex flex-col bg-slate-950 select-none">
        {FRAMELESS && titleBar(true)}
        {/* The picture takes the room left over, so a reel fits whole; the controls sit over it. */}
        {stage(<ReviewPicture video={video} {...clock} onAspect={setAspect} view={own.win} className="flex-1 min-h-0" />, false, FRAMELESS ? undefined : menu)}
        {saved.compact && (
          // Video only: the way back shows wherever the pointer is over the window.
          <button
            type="button"
            onClick={press(() => update({ compact: false }))}
            className="fixed bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg border border-slate-600 bg-slate-900/90 text-[12px] font-medium text-slate-100 shadow-lg shadow-black/50 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-default"
          >
            Show the controls
          </button>
        )}
      </section>,
      own.host
    );
  }
  if (!blocked) return null;

  return (
    <>
      {snapTo && (
        <div
          aria-hidden="true"
          className="fixed z-40 rounded-xl border-2 border-dashed border-indigo-400/70 bg-indigo-500/10 pointer-events-none"
          style={{ left: snapTo.x, top: snapTo.y, width: snapTo.w, height: snapTo.h }}
        />
      )}
      <section
        aria-label="Review video"
        className="fixed z-50 flex flex-col rounded-xl border border-slate-600 bg-slate-950 shadow-2xl shadow-black/60 select-none"
        style={{ left: saved.x, top: saved.y, width: saved.w, height: saved.h }}
      >
        {titleBar(false)}
        {stage(<ReviewPicture video={video} {...clock} onAspect={setAspect} className="flex-1 min-h-0" />, true)}
        {HANDLES.map(({ edge, className }) => (
          <div key={edge} aria-hidden="true" onPointerDown={resize(edge)} className={`absolute touch-none ${className}`} />
        ))}
        {sizing && (
          <span className="absolute left-1/2 top-12 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-200 pointer-events-none">
            {saved.w} × {saved.h}
          </span>
        )}
      </section>
    </>
  );
};

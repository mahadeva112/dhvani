import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { makeProxy, proxyHeightFor } from '../services/videoAnalyse';
import { mediaKey, type MediaItem, type VideoInsert } from '../services/videoEdit';
import { getBinCopy, saveBinCopy } from '../services/storageService';

/** Lighter copies of the bin's big videos, as the Media bin's menu offers them. */
export interface PoolOptimize {
  /** Big videos with no copy yet. */
  pending: number;
  /** Videos that have one. */
  ready: number;
  /** The copies play in place of the originals. */
  enabled: boolean;
  running: boolean;
  status: string;
  /** Makes the copies; stops while they are being made. */
  run: () => void;
  toggle: () => void;
}

export function useOptimizedMedia(items: MediaItem[]) {
  const [files, set] = useState(new Map<File, File>()),
    [enabled, enable] = useState(true),
    [status, report] = useState(''),
    [running, setRunning] = useState(false);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);
  useEffect(() => {
    set((old) => {
      const active = new Set(items.map((m) => m.file));
      const next = new Map([...old].filter(([file]) => active.has(file)));
      return old.size === next.size ? old : next;
    });
  }, [items]);
  // Copies made before, in this project or another, are there again.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const m of items) {
      const key = mediaKey(m.file);
      if (m.kind !== 'video' || !proxyHeightFor(m.height ?? 0) || asked.current.has(key)) continue;
      asked.current.add(key);
      void getBinCopy(key)
        .then((copy) => copy && set((prev) => (prev.has(m.file) ? prev : new Map(prev).set(m.file, copy))))
        .catch(() => undefined);
    }
  }, [items]);
  const pending = items.filter((m) => m.kind === 'video' && proxyHeightFor(m.height ?? 0) && !files.has(m.file));
  async function run() {
    if (work.current) {
      work.current.abort();
      return;
    }
    const controller = (work.current = new AbortController());
    setRunning(true);
    try {
      for (const [i, m] of pending.entries()) {
        report('Optimizing ' + (i + 1) + '/' + pending.length);
        const copy = await makeProxy(m.file, m.file.name, proxyHeightFor(m.height!)!, { signal: controller.signal });
        if (controller.signal.aborted) return;
        set((prev) => new Map(prev).set(m.file, copy));
        // Kept for the next time; without room on the disk it lasts until the app closes, as before.
        void saveBinCopy(mediaKey(m.file), copy).catch((err) => console.warn('A light copy could not be kept:', err));
      }
      enable(true);
      report('');
    } catch (e) {
      report(controller.signal.aborted ? '' : String(e));
    } finally {
      work.current = null;
      setRunning(false);
    }
  }
  return {
    playback: (clips: VideoInsert[]) =>
      !enabled || !files.size ? clips : clips.map((c) => (files.has(c.file) ? { ...c, file: files.get(c.file)! } : c)),
    optimize: { pending: pending.length, ready: files.size, enabled, running, status, run: () => void run(), toggle: () => enable(!enabled) } satisfies PoolOptimize,
  };
}

export function useDetachedPanel(name: string) {
  const [win, set] = useState<Window | null>(null);
  useEffect(() => {
    if (!win) return;
    const dock = () => set(null);
    win.addEventListener('pagehide', dock);
    return () => {
      win.removeEventListener('pagehide', dock);
      if (!win.closed) win.close();
    };
  }, [win]);
  function toggle() {
    if (win) {
      set(null);
      return;
    }
    const w = window.open('about:blank', 'dhvani-review-video-panel-' + name, 'popup,width=420,height=760');
    if (!w) return;
    w.document.title = 'Dhvani · ' + name;
    w.document.head.replaceChildren(...Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'), (n) => n.cloneNode(true)));
    w.document.body.className = document.body.className;
    w.document.body.style.cssText = 'margin:0;background:#141518;color:#eee';
    set(w);
  }
  return {
    detached: !!win,
    toggle,
    render: (panel: React.ReactNode) =>
      !win
        ? panel
        : createPortal(
            <div className="ve-pro vs-studio flex flex-col h-screen">
              <div
                className="flex justify-between items-center p-2 bg-slate-900 text-xs"
                style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
              >
                {name}
                <button style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={toggle}>
                  Dock ↙
                </button>
              </div>
              {panel}
            </div>,
            win.document.body,
          ),
  };
}

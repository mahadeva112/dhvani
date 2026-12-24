import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Captions, Film, FolderOutput, ListVideo, Package, Scissors, X } from 'lucide-react';
import { closeExport, setExportSlot, showExport, useExportNav, useExportShares, useExportTabs, useExportView, type ExportKind } from './ExportNav';
import { EXPORT_KINDS, nextTab } from '../services/exportView';
import { queueLeft, useRenderQueue } from '../services/renderQueue';
import { PageScrollLock } from './usePageScrollLock';
import './ExportFrame.css';

/*
 * The Export window itself (Mock A, 2026-12-23): tabs at the top, a page under
 * them, a bar at the foot. It is drawn once and stays while its pages change,
 * so going from one to another never dims, blinks or jumps: the mark slides to
 * the tab, the page slides over, and the window grows or shrinks to it. All of
 * it is CSS transitions, so a click half way turns it round from where it is.
 */

type Icon = React.ComponentType<{ className?: string }>;

/** `width` and `height` are the page's own, in px; the height is measured once it is drawn. */
const TABS: Record<ExportKind, { label: string; title: string; icon: Icon; width: number; height: number }> = {
  video: { label: 'Video', title: 'Video (MP4)', icon: Film, width: 1120, height: 620 },
  davinci: { label: 'DaVinci', title: 'DaVinci Resolve', icon: FolderOutput, width: 1160, height: 640 },
  // As large as the screen lets it: the words and the picture are both read here (2026-12-23).
  srt: { label: 'Subtitles', title: 'Subtitles', icon: Captions, width: 1600, height: 4000 },
  audio: { label: 'Dub audio', title: 'Dub audio', icon: AudioLines, width: 900, height: 460 },
  edl: { label: 'Cut list', title: 'Cut list (EDL)', icon: Scissors, width: 900, height: 170 },
  project: { label: 'Project', title: 'Project and script', icon: Package, width: 940, height: 460 },
  queue: { label: 'Queue', title: 'Render queue', icon: ListVideo, width: 900, height: 300 },
};

const LAYER = 60;
/** How high an element lies: its own z-index, or that of what holds it. */
const layerOf = (el: Element | null): number => {
  for (let at = el; at; at = at.parentElement) {
    const z = Number.parseInt(getComputedStyle(at).zIndex, 10);
    if (Number.isFinite(z)) return z;
  }
  return 0;
};

/** A page's own height, kept as it changes; Subtitles fills what there is instead. */
const usePageHeight = (kind: ExportKind, inner: HTMLElement | null, onHeight: (kind: ExportKind, height: number) => void) => {
  useLayoutEffect(() => {
    if (!inner || kind === 'srt') return;
    const read = () => inner.offsetHeight > 0 && onHeight(kind, inner.offsetHeight);
    const watch = new ResizeObserver(read);
    watch.observe(inner);
    return () => watch.disconnect();
  }, [kind, inner, onHeight]);
};

const Page: React.FC<{ kind: ExportKind; place: 'on' | 'before' | 'after'; height: number; onHeight: (kind: ExportKind, height: number) => void }> = ({ kind, place, height, onHeight }) => {
  const [inner, setInner] = useState<HTMLDivElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  usePageHeight(kind, inner, onHeight);
  const on = place === 'on';
  return (
    <div
      ref={box}
      id={`export-page-${kind}`}
      role="tabpanel"
      aria-labelledby={`export-tab-${kind}`}
      inert={!on}
      className={`xw-page ${place}`}
      style={{ '--pw': `${TABS[kind].width}px`, '--ph': `${height}px` } as React.CSSProperties}
    >
      <div ref={setInner} data-export-page={kind} className={kind === 'srt' ? 'xw-fill' : 'xw-fit'} />
    </div>
  );
};

const Frame: React.FC = () => {
  const view = useExportView();
  const nav = useExportNav();
  const tabs = useExportTabs();
  const shares = useExportShares();
  const { items } = useRenderQueue();
  const waiting = queueLeft(items);
  const kind = view.kind!;
  const at = EXPORT_KINDS.indexOf(kind);

  const frame = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<Partial<Record<ExportKind, number>>>({});
  const onHeight = useCallback((k: ExportKind, h: number) => setHeights((all) => (all[k] === h ? all : { ...all, [k]: h })), []);
  const heightOf = (k: ExportKind) => heights[k] ?? TABS[k].height;

  // Each page's place, before the first paint: the pages draw themselves into these.
  useLayoutEffect(() => {
    for (const k of EXPORT_KINDS) {
      const page = body.current?.querySelector<HTMLElement>(`[data-export-page="${k}"]`);
      const bar = foot.current?.querySelector<HTMLElement>(`[data-export-foot="${k}"]`);
      if (page && bar) setExportSlot(k, { page, foot: bar });
    }
    return () => EXPORT_KINDS.forEach((k) => setExportSlot(k, null));
  }, []);

  // The mark under the picked tab.
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const row = list.current;
    if (!row) return;
    const read = () => {
      const tab = row.querySelector<HTMLElement>('[aria-selected="true"]');
      if (tab) setMark((m) => (m?.left === tab.offsetLeft && m.width === tab.offsetWidth ? m : { left: tab.offsetLeft, width: tab.offsetWidth }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(row);
    return () => watch.disconnect();
  }, [kind, tabs]);

  // It grows out of the Export button and goes back into it.
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    const button = document.querySelector('[data-export-button]')?.getBoundingClientRect();
    const own = frame.current?.getBoundingClientRect();
    // The window is small here already (it opens from there), so only its middle is read.
    if (button?.width && own) setFrom({ x: button.left + button.width / 2 - window.innerWidth / 2, y: button.top + button.height / 2 - (frame.current!.offsetTop + frame.current!.offsetHeight / 2) });
    const next = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(next);
  }, []);
  const out = !shown || view.closing;

  // Focus comes in with the window and goes back where it was.
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    if (!frame.current?.contains(was)) frame.current?.focus({ preventScroll: true });
    return () => was?.isConnected && was.focus({ preventScroll: true });
  }, []);

  const off = nav?.off ?? {};
  const go = (k: ExportKind) => {
    if (off[k]) return;
    if (nav) nav.go(k);
    else if (k === 'queue') showExport(k);
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const me = frame.current;
    if (!me || view.closing) return;
    // A window, list or menu opened over this one (the archive, an error, a dropdown) has the keys.
    if (me.querySelector('[role="menu"]') || [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"]')].some((d) => !me.contains(d) && layerOf(d) >= LAYER)) return;
    if (tabs && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[1-7]$/.test(e.key)) {
      e.preventDefault();
      go(EXPORT_KINDS[Number(e.key) - 1]);
      return;
    }
    const t = e.target as HTMLElement | null;
    if (e.key === 'Escape' && !e.defaultPrevented && !t?.closest('input, textarea, [contenteditable="true"], [role="listbox"]')) closeExport();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const onTabKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = nextTab(kind, step, off);
    go(next);
    list.current?.querySelector<HTMLElement>(`#export-tab-${next}`)?.focus();
  };

  return (
    <div className={`xw fixed inset-0 z-[60] ${out ? 'xw-out' : ''} ${shown ? '' : 'xw-set'}`}>
      <PageScrollLock />
      <div className="xw-veil" onMouseDown={() => closeExport()} />
      <section
        ref={frame}
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        tabIndex={-1}
        className="xw-win"
        style={{ '--w': `${TABS[kind].width}px`, '--h': `${heightOf(kind)}px`, ...(from && { '--from-x': `${from.x}px`, '--from-y': `${from.y}px` }) } as React.CSSProperties}
      >
        <header className="xw-head">
          <div className="xw-name">
            <h2>{tabs ? 'Export' : TABS[kind].title}</h2>
            {(tabs ? nav?.title : 'Videos to make later, from any project') && <p>{tabs ? nav?.title : 'Videos to make later, from any project'}</p>}
          </div>
          {tabs ? (
            <div ref={list} role="tablist" aria-label="Export" className="xw-tabs" onKeyDown={onTabKey}>
              {mark && <span aria-hidden="true" className="xw-mark" style={{ width: mark.width, transform: `translateX(${mark.left}px)` }} />}
              {EXPORT_KINDS.map((k, i) => {
                const { label, title, icon: TabIcon } = TABS[k];
                const on = k === kind;
                const why = on ? undefined : off[k];
                // Its own page shows how far it is; the tab says so only while another page is in view.
                const share = on ? undefined : shares[k];
                const made = share === undefined ? '' : ` · ${Math.round(share * 100)} % made`;
                return (
                  <button
                    key={k}
                    id={`export-tab-${k}`}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls={`export-page-${k}`}
                    aria-disabled={why ? true : undefined}
                    tabIndex={on ? 0 : -1}
                    title={why ?? `${title}${made} (Ctrl + ${i + 1})`}
                    onClick={() => go(k)}
                  >
                    <TabIcon className="w-5 h-5" />
                    {label}
                    {k === 'queue' && waiting > 0 && <span className="xw-count">{waiting}</span>}
                    {share !== undefined && (
                      <span className="xw-line" aria-hidden="true">
                        <i style={{ transform: `scaleX(${share})` }} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <span />
          )}
          <button type="button" className="xw-x" onClick={() => closeExport()} aria-label="Close" title="Close (Esc)">
            <X className="w-4 h-4" />
          </button>
        </header>
        <div ref={body} className="xw-body">
          {EXPORT_KINDS.map((k, i) => (
            <Page key={k} kind={k} place={k === kind ? 'on' : i < at ? 'before' : 'after'} height={heightOf(k)} onHeight={onHeight} />
          ))}
        </div>
        <div ref={foot} className="xw-foot">
          {EXPORT_KINDS.map((k) => (
            <div key={k} data-export-foot={k} inert={k !== kind} className={`xw-bar ${k === kind ? 'on' : ''}`} />
          ))}
        </div>
      </section>
    </div>
  );
};

/** Drawn once, by App. */
export const ExportFrame: React.FC = () => {
  const { kind } = useExportView();
  if (kind === null) return null;
  // Over the editor, and under the Archive window it can open.
  return createPortal(<Frame />, document.getElementById('root') ?? document.body);
};

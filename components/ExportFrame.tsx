import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Captions, Check, ChevronLeft, ChevronRight, FileText, Film, FolderOpen, FolderOutput, ListPlus, ListVideo, Loader2, Package, RotateCcw, Scissors, TriangleAlert, X } from 'lucide-react';
import {
  closeExport,
  flipListed,
  pickedFiles,
  setExportSlot,
  showExport,
  startExport,
  tickedHere,
  useExportNav,
  useExportOffers,
  useExportRun,
  useExportTicks,
  useExportView,
  useExportWithDub,
  useTicksFromLastTime,
  type ExportKind,
  type ListKind,
} from './ExportNav';
import { Tick } from './ExportParts';
import { ArchiveSaveTo } from './ArchiveSaveTo';
import { LIST_KINDS, isListed, nextKind } from '../services/exportView';
import { clearRun, countOf, replaceTaken, shareOfKind, stopRun, tryAgain, type ExportRun } from '../services/exportRun';
import { setExportFolder, setExportName, useExportPlace } from '../services/exportPlace';
import { pickVideoSavePath, splitVideoPath } from '../services/videoExport';
import { reportError } from '../services/errorPopup';
import { queueLeft, useRenderQueue } from '../services/renderQueue';
import { PageScrollLock } from './usePageScrollLock';
import './ExportFrame.css';
import { StableLabel } from './StableLabel';

/*
 * The Export window itself (docs/export-one-page-mock.html, 2026-12-24): what
 * to export at the left, ticked; the settings of the one in view beside it; at
 * the foot one name, one folder and one button for all of it. While the files
 * are made, the list of them takes the settings' place. The large subtitles and
 * the render queue slide in over it and Back slides them out: all of it is CSS
 * transitions, so a click half way turns it round from where it is.
 */

type Icon = React.ComponentType<{ className?: string }>;

const KINDS: Record<ListKind, { label: string; title: string; icon: Icon }> = {
  video: { label: 'Video', title: 'The video with the dub, its captions and its mix', icon: Film },
  srt: { label: 'Subtitles', title: 'Subtitles in the dub language', icon: Captions },
  audio: { label: 'Dub audio', title: "The dub's sound, whole or in parts", icon: AudioLines },
  davinci: { label: 'DaVinci Resolve', title: 'A timeline with every line in its place, and its files', icon: FolderOutput },
  project: { label: 'Project', title: 'The project as one .dhvani file', icon: Package },
  script: { label: 'Script and transcript', title: 'The dub script and what was said in the original', icon: FileText },
  edl: { label: 'Cut list', title: "The picture's cuts, for another editor", icon: Scissors },
};

/** `list`: the window's first page. The others take the whole window; `width` and `height` in px, the height measured once it is drawn. */
type Sheet = 'list' | 'cues' | 'queue';
const SHEETS: Record<Sheet, { title: string; width: number; height: number }> = {
  list: { title: 'Export', width: 1120, height: 518 },
  // As large as the screen lets it: the words and the picture are both read here (2026-12-23).
  cues: { title: 'Subtitles', width: 1600, height: 4000 },
  queue: { title: 'Render queue', width: 900, height: 300 },
};
const SHEET_ORDER: Sheet[] = ['list', 'cues', 'queue'];
const sheetOf = (kind: ExportKind): Sheet => (kind === 'cues' || kind === 'queue' ? kind : 'list');

const LAYER = 60;
/** How high an element lies: its own z-index, or that of what holds it. */
const layerOf = (el: Element | null): number => {
  for (let at = el; at; at = at.parentElement) {
    const z = Number.parseInt(getComputedStyle(at).zIndex, 10);
    if (Number.isFinite(z)) return z;
  }
  return 0;
};

/** One line of the list: its tick, and its name, which shows its settings. */
const ListItem: React.FC<{ kind: ListKind; inView: boolean; run: ExportRun | null }> = ({ kind, inView, run }) => {
  const nav = useExportNav();
  const ticks = useExportTicks();
  const offer = useExportOffers()[kind];
  const { label, title, icon: KindIcon } = KINDS[kind];
  const why = nav?.off[kind];
  const on = !why && ticks.on.includes(kind);
  const share = run && shareOfKind(run, kind);
  const mine = run?.items.filter((item) => item.kind === kind) ?? [];
  const bad = mine.some((item) => item.state === 'failed');
  /** Nothing went wrong: they are there already and were left. */
  const left = bad && mine.every((item) => item.state !== 'failed' || item.replace);
  const saved = mine.length > 0 && mine.every((item) => item.state === 'saved');
  const line = run
    ? mine.length === 0
      ? null
      : saved
        ? 'Saved'
        : bad
          ? left
            ? 'There already'
            : mine.some((item) => item.state === 'saved')
              ? 'Not all saved'
              : 'Not saved'
          : mine.some((item) => item.state === 'stopped')
            ? 'Stopped'
            : mine.some((item) => item.state === 'making')
              ? mine.find((item) => item.state === 'making')!.step ?? 'Saving'
              : 'Waiting'
    : on
      ? offer?.about ?? null
      : null;
  return (
    <div className={`xw-item ${on ? 'on' : ''} ${inView && !run ? 'view' : ''} ${run && mine.length === 0 ? 'rest' : ''}`}>
      <button type="button" className="tick" role="checkbox" aria-checked={on} aria-label={`Export ${label}`} title={why} disabled={Boolean(why) || run !== null} onClick={() => flipListed(kind)}>
        <Tick on={on} state={saved ? 'saved' : bad ? 'bad' : undefined} />
      </button>
      <button
        type="button"
        className="go"
        data-kind={kind}
        aria-current={inView ? 'true' : undefined}
        aria-disabled={why ? true : undefined}
        disabled={run !== null}
        title={why ?? `${title} (Ctrl + ${LIST_KINDS.indexOf(kind) + 1})`}
        onClick={() => !why && showExport(kind)}
      >
        <KindIcon />
        <span className="words">
          <b>{label}</b>
          {line && <small title={line}>{line}</small>}
          {run?.going && share !== null && share > 0 && share < 1 && (
            <span className="bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${share})` }} />
            </span>
          )}
        </span>
      </button>
    </div>
  );
};

/** The files of one press of Export, as they are made. */
const RunView: React.FC<{ run: ExportRun }> = ({ run }) => {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className="xw-group" aria-label="Files">
      <header>
        <h3>{run.going ? 'Making the files' : 'Files'}</h3>
      </header>
      <ul className="xw-box">
        {run.items.map((item, i) => (
          <li key={i}>
            <div className="xw-made">
              <span className="mark">
                {item.state === 'saved' ? <Check className="w-4 h-4 text-emerald-300" /> : item.state === 'making' ? <Loader2 className="w-4 h-4 animate-spin text-indigo-300" /> : item.state === 'failed' ? <TriangleAlert className="w-4 h-4 text-amber-300" /> : null}
              </span>
              <span className="words">
                <b title={item.made?.name ?? item.name}>{item.made?.name ?? item.name}</b>
                {item.error && <small className="text-amber-300 select-text">{item.error}</small>}
                {item.state === 'making' && item.step && <small aria-live="polite">{item.step}</small>}
                {item.state === 'saved' && item.made?.note && <small>{item.made.note}</small>}
              </span>
              {item.state === 'making' && item.share !== null && (
                <span className="xw-track" aria-hidden="true">
                  <i style={{ width: `${Math.round(item.share * 100)}%` }} />
                </span>
              )}
              <span className="state">{item.state === 'saved' ? 'Saved' : item.state === 'making' ? (item.share !== null ? `${Math.round(item.share * 100)} %` : '') : item.replace ? 'Kept' : item.state === 'failed' ? 'Not saved' : item.state === 'stopped' ? 'Stopped' : 'Waiting'}</span>
              {item.state === 'saved' && item.made?.more ? (
                <button type="button" className="xw-i" aria-expanded={open === i} aria-label="What to do with it next" title="What to do with it next" onClick={() => setOpen(open === i ? null : i)}>
                  <ChevronRight className={`w-4 h-4 transition-transform ${open === i ? 'rotate-90' : ''}`} />
                </button>
              ) : null}
            </div>
            {open === i && item.made?.more ? <div className="px-3 pb-3">{item.made.more as React.ReactNode}</div> : null}
          </li>
        ))}
      </ul>
    </section>
  );
};

/** The window's foot on the list: where it goes, and Export. */
const ListFoot: React.FC<{ run: ExportRun | null }> = ({ run }) => {
  const nav = useExportNav();
  const ticks = useExportTicks();
  const offers = useExportOffers();
  const place = useExportPlace();
  const { items: queue } = useRenderQueue();
  const waiting = queueLeft(queue);
  const [picking, setPicking] = useState(false);
  const [queued, setQueued] = useState<string | null>(null);
  useEffect(() => {
    if (!queued) return;
    const t = setTimeout(() => setQueued(null), 4000);
    return () => clearTimeout(t);
  }, [queued]);

  const count = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
  if (run) {
    const { all, saved } = countOf(run);
    const shown = run.items.find((item) => item.made?.reveal)?.made?.reveal;
    return (
      <>
        <span role="status" className="xw-quiet">
          {`${saved === all ? count(all) : `${saved} of ${count(all)}`} saved${run.going ? ' · keep this window open until it is done' : ''}`}
        </span>
        <span className="flex-1" />
        {run.going ? (
          <button type="button" className="xw-b" onClick={stopRun}>
            Stop
          </button>
        ) : (
          <>
            <button type="button" className="xw-b" onClick={clearRun}>
              <ChevronLeft className="w-4 h-4" /> Back
            </button>
            {run.items.some((item) => item.replace) && (
              <button type="button" className="xw-b" onClick={() => void replaceTaken()} title="Writes over the ones that are there already">
                Replace {run.items.filter((item) => item.replace).length}
              </button>
            )}
            {run.items.some((item) => item.state !== 'saved' && !item.replace) && (
              <button type="button" className="xw-b" onClick={() => void tryAgain()}>
                <RotateCcw className="w-4 h-4" /> Try again
              </button>
            )}
            {shown && (
              <button type="button" className="xw-b" onClick={() => shown().catch((err) => reportError(err, { title: 'Could not show the file', safe: 'The files are where they were saved.' }))}>
                <FolderOpen className="w-4 h-4" /> Show in folder
              </button>
            )}
            <button type="button" className="xw-b main" onClick={() => closeExport()}>
              Done
            </button>
          </>
        )}
      </>
    );
  }

  const kinds = tickedHere(ticks, nav);
  const files = kinds.flatMap((kind) => pickedFiles(kind, ticks, offers[kind]));
  const total = files.reduce((n, f) => n + (f.count ?? 1), 0);
  const stuck = kinds.map((kind) => ({ kind, why: offers[kind]?.blocked })).find((k) => k.why);
  const opening = kinds.some((kind) => !offers[kind]);
  /** DaVinci's files keep a folder of their own, so that Resolve finds them again: the name and folder here are not theirs. */
  const ownFolder = kinds.length === 1 && kinds[0] === 'davinci';
  const why = stuck ? `${KINDS[stuck.kind].label}: ${stuck.why}` : !ownFolder && !place.name.trim() ? 'Give the files a name.' : null;
  /** A sheet still reading its file ("Reading the video…") is over in a moment: the name and the folder stay in their place. */
  const reading = Boolean(stuck?.why?.endsWith('…'));
  const videoQueue = kinds.includes('video') ? offers.video?.queue : undefined;
  const pick = async () => {
    setPicking(true);
    try {
      const pickFolder = (window as unknown as { dhvaniFiles?: { pickFolder?: (start?: string) => Promise<string | null> } }).dhvaniFiles?.pickFolder;
      if (pickFolder) {
        const folder = await pickFolder(place.folder);
        if (folder) setExportFolder(folder);
        return;
      }
      // In a browser the Save dialog is the one this computer opens for the page: its folder, and the name typed in it.
      const path = await pickVideoSavePath(place.folder.trim(), place.name.trim() || 'Dhvani');
      if (!path) return;
      const parts = splitVideoPath(path);
      setExportFolder(parts.folder);
      setExportName(parts.name);
    } catch (err) {
      reportError(err, { title: 'The folder could not be picked', safe: 'Type the folder instead.' });
    } finally {
      setPicking(false);
    }
  };
  return (
    <>
      {/* There from the start where a video can be added to it: coming in with the first one, it pushed the name and the folder */}
      {(waiting > 0 || videoQueue) && (
        <button type="button" className="xw-b plain" disabled={waiting === 0} title="Videos to make later, from every project" onClick={() => showExport('queue')}>
          <ListVideo className="w-4 h-4" /> Queue · {waiting}
        </button>
      )}
      {why && !reading ? (
        <span role="status" className="min-w-0 flex-1 flex items-center gap-2 text-[12.5px] text-amber-300" title={why}>
          <TriangleAlert className="w-4 h-4 shrink-0" />
          <span className="line-clamp-2 leading-snug">{why}</span>
        </span>
      ) : null}
      {ownFolder && (!why || reading) && <span className="xw-quiet flex-1">Its files go in the folder set under After export.</span>}
      {/* Without a name there is a box to type one in, beside the reason. */}
      {!ownFolder && (!why || reading || !place.name.trim()) ? (
        <span className="xw-where">
          <label htmlFor="export-name">Name</label>
          <input id="export-name" className="xw-field name" value={place.name} onChange={(e) => setExportName(e.target.value)} spellCheck={false} title="Every file starts with this name. One already in the folder gets a number, never replaced." />
          <label htmlFor="export-folder">Save in</label>
          <input id="export-folder" className="xw-field folder" value={place.folder} onChange={(e) => setExportFolder(e.target.value)} spellCheck={false} placeholder="Documents\DHVANI\Videos" title={place.folder} />
          <button type="button" className="xw-i" onClick={() => void pick()} disabled={picking} title="Pick the folder" aria-label="Pick the folder">
            {picking ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
          </button>
        </span>
      ) : null}
      {videoQueue && (
        <button type="button" className="xw-b" onClick={() => setQueued(videoQueue())} title={queued ?? "Make the video later, with the queue's Render all, in these settings"}>
          {/* Told on the button itself: over the name and the folder it took their place for a moment */}
          <StableLabel at={queued ? 1 : 0} className="gap-2">
            <>
              <ListPlus className="w-4 h-4" /> Add to queue
            </>
            <span role="status" className="flex items-center gap-2 text-emerald-300">
              <Check className="w-4 h-4" /> Added
            </span>
          </StableLabel>
        </button>
      )}
      <button type="button" className="xw-b main" disabled={Boolean(why) || opening || total === 0} title={why ?? undefined} onClick={() => void startExport()}>
        <StableLabel at={kinds.length === 0 ? 0 : opening || reading ? 1 : 2} className="gap-2">
          <>Nothing ticked</>
          <>
            <Loader2 className="w-4 h-4 animate-spin" /> Getting ready
          </>
          <>{`Export ${count(total)}`}</>
        </StableLabel>
      </button>
    </>
  );
};

/** One of the window's sheets, in its place beside the others. */
const SheetBox: React.FC<{ sheet: Sheet; place: 'on' | 'before' | 'after'; height: number; onHeight?: (h: number) => void; children: React.ReactNode }> = ({ sheet, place, height, onHeight, children }) => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const inner = box.current?.firstElementChild as HTMLElement | null;
    if (!inner || !onHeight) return;
    const watch = new ResizeObserver(() => inner.offsetHeight > 0 && onHeight(inner.offsetHeight));
    watch.observe(inner);
    return () => watch.disconnect();
  }, [onHeight]);
  return (
    <div ref={box} inert={place !== 'on'} className={`xw-page ${place}`} style={{ '--pw': `${SHEETS[sheet].width}px`, '--ph': `${height}px` } as React.CSSProperties}>
      {children}
    </div>
  );
};

const Frame: React.FC<{ after?: React.ReactNode }> = ({ after }) => {
  const view = useExportView();
  const nav = useExportNav();
  const withDub = useExportWithDub();
  const lastTime = useTicksFromLastTime();
  const run = useExportRun();
  const kind = view.kind!;
  const sheet = sheetOf(kind);
  const at = SHEET_ORDER.indexOf(sheet);
  /** The settings in view: the list's own, or behind a whole sheet the one it was opened from. */
  const listed: ListKind = isListed(kind) ? kind : view.from ?? 'video';

  const frame = useRef<HTMLElement>(null);
  const [queueHeight, setQueueHeight] = useState(SHEETS.queue.height);
  const onQueueHeight = useCallback((h: number) => setQueueHeight(h), []);
  const heightOf = (s: Sheet) => (s === 'queue' ? queueHeight : SHEETS[s].height);

  // The place of each, before the first paint: they draw themselves into these.
  useLayoutEffect(() => {
    const all: ExportKind[] = [...LIST_KINDS, 'cues', 'queue'];
    for (const k of all) {
      const page = frame.current?.querySelector<HTMLElement>(`[data-export-page="${k}"]`);
      if (page) setExportSlot(k, { page, foot: frame.current!.querySelector<HTMLElement>(`[data-export-foot="${k}"]`) });
    }
    return () => all.forEach((k) => setExportSlot(k, null));
  }, []);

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
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const me = frame.current;
    if (!me || view.closing) return;
    // A window, list or menu opened over this one (the archive, an error, a dropdown) has the keys.
    if (me.querySelector('[role="menu"]') || [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"]')].some((d) => !me.contains(d) && layerOf(d) >= LAYER)) return;
    if (withDub && !run && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[1-7]$/.test(e.key)) {
      e.preventDefault();
      const to = LIST_KINDS[Number(e.key) - 1];
      if (!off[to]) showExport(to);
      return;
    }
    const t = e.target as HTMLElement | null;
    if (e.key === 'Escape' && !e.defaultPrevented && !t?.closest('input, textarea, [contenteditable="true"], [role="listbox"]')) {
      // One step at a time: from the large subtitles back to the list, from the list out.
      if (sheet !== 'list' && view.from) showExport(view.from);
      else closeExport();
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const onListKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step || run) return;
    e.preventDefault();
    const next = nextKind(listed, step, off);
    showExport(next);
    frame.current?.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
  };

  const canGoBack = sheet !== 'list' && view.from !== null;
  return (
    <div className={`xw fixed inset-0 z-[60] ${out ? 'xw-out' : ''} ${shown ? '' : 'xw-set'}`}>
      <PageScrollLock />
      <div className="xw-veil" onMouseDown={() => closeExport()} />
      <section
        ref={frame}
        role="dialog"
        aria-modal="true"
        aria-label={sheet === 'list' ? 'Export' : SHEETS[sheet].title}
        tabIndex={-1}
        className="xw-win"
        style={{ '--w': `${SHEETS[sheet].width}px`, '--h': `${heightOf(sheet)}px`, ...(from && { '--from-x': `${from.x}px`, '--from-y': `${from.y}px` }) } as React.CSSProperties}
      >
        <header className="xw-head">
          <div className="xw-name">
            {canGoBack && (
              <button type="button" className="xw-b small" onClick={() => showExport(view.from!)}>
                <ChevronLeft className="w-4 h-4" /> Export
              </button>
            )}
            <div>
              <h2>{SHEETS[sheet].title}</h2>
              <p>{sheet === 'queue' ? 'Videos to make later, from any project' : nav?.title}</p>
            </div>
          </div>
          <button type="button" className="xw-x" onClick={() => closeExport()} aria-label="Close" title="Close">
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="xw-body">
          <SheetBox sheet="list" place={sheet === 'list' ? 'on' : 'before'} height={SHEETS.list.height}>
            <div className="xw-main">
              <div className="xw-list">
                <header>
                  <h3>What to export</h3>
                  {lastTime && !run && <span>as last time</span>}
                </header>
                <div role="group" aria-label="What to export" onKeyDown={onListKey}>
                  {LIST_KINDS.map((k) => (
                    <ListItem key={k} kind={k} inView={listed === k} run={run} />
                  ))}
                </div>
                <div className="xw-list-foot">{withDub && !run && <ArchiveSaveTo role="output" />}</div>
              </div>
              <div className="xw-panes">
                {LIST_KINDS.map((k) => (
                  <div key={k} data-export-page={k} hidden={k !== listed || run !== null} className="xw-pane" />
                ))}
                {run && (
                  <div className="xw-pane">
                    <RunView run={run} />
                    {/* The files are made: what the project has to ask now. */}
                    {!run.going && run.items.some((item) => item.state === 'saved') && after}
                  </div>
                )}
              </div>
            </div>
          </SheetBox>
          <SheetBox sheet="cues" place={sheet === 'cues' ? 'on' : at < 1 ? 'after' : 'before'} height={SHEETS.cues.height}>
            <div data-export-page="cues" className="xw-fill" />
          </SheetBox>
          <SheetBox sheet="queue" place={sheet === 'queue' ? 'on' : 'after'} height={queueHeight} onHeight={onQueueHeight}>
            <div data-export-page="queue" className="xw-fit" />
          </SheetBox>
        </div>
        <div className="xw-foot">
          <div inert={sheet !== 'list'} className={`xw-bar ${sheet === 'list' ? 'on' : ''}`}>
            {withDub && <ListFoot run={run} />}
          </div>
          {(['cues', 'queue'] as const).map((s) => (
            <div key={s} data-export-foot={s} inert={s !== sheet} className={`xw-bar ${s === sheet ? 'on' : ''}`} />
          ))}
        </div>
      </section>
    </div>
  );
};

/** Drawn once, by App. */
export const ExportFrame: React.FC<{ after?: React.ReactNode }> = ({ after }) => {
  const { kind } = useExportView();
  if (kind === null) return null;
  // Over the editor, and under the Archive window it can open.
  return createPortal(<Frame after={after} />, document.getElementById('root') ?? document.body);
};

import React, { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Clapperboard, Film, Mic, ScrollText, Upload } from 'lucide-react';
import { TURBO_PAGES, loadTurbo, saveTurbo, turboDot, turboLockedWhy, turboNextPage, type TurboPage, type TurboState } from '../../services/turboMode';

/*
 * One Turbo setting for the whole app: the header's Pro | Turbo and the row in
 * Tools and settings both change it, and every part showing it follows at once.
 */
let turboOn = loadTurbo();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const setTurbo = (on: boolean) => {
  if (on === turboOn) return;
  turboOn = on;
  saveTurbo(on);
  listeners.forEach((fn) => fn());
};
export const useTurbo = () => useSyncExternalStore(subscribe, () => turboOn);

/** The bottom bar's height; what sits over the whole window leaves this much room for it. */
export const TURBO_BAR_HEIGHT = 50;

/** The app's header, which stays on screen over Turbo's editor: it is Turbo's header too (project, Pro | Turbo, Projects, Tools). */
export const APP_HEADER_ID = 'app-header';
/** Turbo's one top bar (Mock A, 2026-12-10): the open page puts its panel buttons in the header's middle, and its Export by the header's own buttons. */
export const TURBO_HEADER_MID_ID = 'turbo-header-mid';
export const TURBO_HEADER_END_ID = 'turbo-header-end';

/** Where Turbo's editor starts: under the app's header, followed as the header grows or shrinks. */
export const useTurboTop = (): number => {
  const [top, setTop] = React.useState(() => document.getElementById(APP_HEADER_ID)?.getBoundingClientRect().bottom ?? 0);
  React.useLayoutEffect(() => {
    const el = document.getElementById(APP_HEADER_ID);
    if (!el) return;
    const measure = () => setTop(Math.max(0, Math.round(el.getBoundingClientRect().bottom)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return top;
};

/** Pro | Turbo, in the header. */
export const TurboModeSwitch: React.FC = () => {
  const on = useTurbo();
  return (
    <div role="radiogroup" aria-label="Mode" className="h-8 flex items-center p-[3px] rounded-lg bg-slate-950 border border-edge shrink-0">
      {(['pro', 'turbo'] as const).map((m) => {
        const picked = (m === 'turbo') === on;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={picked}
            onClick={() => setTurbo(m === 'turbo')}
            title={m === 'pro' ? 'Pro: Source & voice, Review, Dub, as always' : 'Turbo: the whole job laid out like DaVinci, pages along the bottom'}
            className={`h-full px-2.5 rounded-md text-[12px] font-medium cursor-default transition-colors ${
              picked ? (m === 'turbo' ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-900') : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {m === 'pro' ? 'Pro' : 'Turbo'}
          </button>
        );
      })}
    </div>
  );
};

const ICONS: Record<TurboPage, React.ComponentType<{ className?: string }>> = {
  media: Film,
  script: ScrollText,
  voices: Mic,
  dub: AudioLines,
  edit: Clapperboard,
  deliver: Upload,
};

/**
 * The pages along the bottom, as DaVinci's: an icon over each name, the page
 * on screen lit, a dot for what is done (green) or running (violet). A page
 * that can't open yet says why on hover. Next, on the right, goes on to the
 * page after this one.
 */
export const TurboPageBar: React.FC<{
  page: TurboPage;
  state: TurboState;
  onPick: (page: TurboPage) => void;
}> = ({ page, state, onPick }) => {
  const next = turboNextPage(page);
  const nextLocked = next ? turboLockedWhy(next, state) : null;
  const nextLabel = next ? TURBO_PAGES.find((p) => p.page === next)!.label : '';
  return createPortal(
    <nav
      aria-label="Turbo pages"
      className="fixed inset-x-0 bottom-0 z-[46] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center px-3 border-t border-black bg-[#131416] select-none"
      style={{ height: TURBO_BAR_HEIGHT }}
    >
      <span className="flex items-center gap-2 text-[12px] font-semibold text-slate-300 min-w-0">
        Dhvani
        <span className="px-1.5 rounded bg-violet-600 text-[10px] leading-4 text-white">Turbo</span>
      </span>
      <div className="flex items-stretch h-full">
        {TURBO_PAGES.map((p) => {
          const Icon = ICONS[p.page];
          const on = p.page === page;
          const why = turboLockedWhy(p.page, state);
          const dot = turboDot(p.page, state);
          return (
            <button
              key={p.page}
              type="button"
              onClick={() => !why && !on && onPick(p.page)}
              aria-disabled={Boolean(why)}
              aria-current={on ? 'page' : undefined}
              title={why ? `${p.label}: ${why}` : p.hint}
              className={`relative w-[86px] flex flex-col items-center justify-center gap-[3px] text-[11px] cursor-default transition-colors ${
                on ? 'bg-[#1d1e21] text-slate-100' : why ? 'text-slate-600' : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className={`w-4 h-4 ${on ? 'text-violet-300' : ''}`} />
              {p.label}
              {dot === 'done' && <span aria-label="done" className="absolute top-2 left-[calc(50%+9px)] w-1.5 h-1.5 rounded-full bg-emerald-400" />}
              {dot === 'run' && <span aria-label="running" className="absolute top-2 left-[calc(50%+9px)] w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" />}
              {on && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-violet-500" />}
            </button>
          );
        })}
      </div>
      <div className="flex justify-end">
        {next && (
          <button
            type="button"
            onClick={() => !nextLocked && onPick(next)}
            aria-disabled={Boolean(nextLocked)}
            title={nextLocked ?? `Go on to ${nextLabel}`}
            className={`h-8 px-3 rounded-lg border text-[12.5px] font-medium flex items-center gap-1.5 cursor-default ${
              nextLocked ? 'border-slate-800 text-slate-600' : 'border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white'
            }`}
          >
            Next: {nextLabel} →
          </button>
        )}
      </div>
    </nav>,
    document.getElementById('root') ?? document.body
  );
};

/** Shown in Tools and settings: what Turbo is set to. */
export const turboSummary = (on: boolean) => (on ? 'On · pages along the bottom' : 'Off · Pro as always');

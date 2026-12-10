import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALargeSmall } from 'lucide-react';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';
import { APP_SPACINGS, appSpacingLabel, loadAppSpacing, onAppSpacing, setAppSpacing, type AppSpacing } from '../services/appSpacing';

/**
 * App size: the whole window zoomed, as a screen's scaling would do it, so
 * words, buttons, gaps and the timeline all shrink or grow together and the
 * waveforms stay sharp. The desktop app keeps it across restarts (and View →
 * Zoom steps through the same sizes); a browser sets it itself with Ctrl − / +.
 */

type DesktopView = {
  getZoom: () => Promise<number>;
  setZoom: (factor: number) => Promise<number | null>;
  onZoom: (callback: (factor: number) => void) => () => void;
};

const desktopView = () => (typeof window !== 'undefined' ? (window as unknown as { dhvaniView?: DesktopView }).dhvaniView : undefined);

/** The sizes offered; View → Zoom In / Out in the desktop app steps through these too. */
const SIZES = [0.75, 0.8, 0.9, 1, 1.1, 1.25];

const OPEN_APP_SIZE_EVENT = 'dhvani:open-app-size';
export const openAppSize = () => window.dispatchEvent(new CustomEvent(OPEN_APP_SIZE_EVENT));

const percent = (factor: number) => `${Math.round(factor * 100)}%`;

/** The size the app is at now, kept up to date when View → Zoom changes it; null in a browser. */
export const useAppSize = () => {
  const [factor, setFactor] = useState<number | null>(null);
  useEffect(() => {
    const view = desktopView();
    if (!view) return;
    let live = true;
    view.getZoom().then((f) => live && setFactor(f)).catch(() => {});
    const stop = view.onZoom((f) => setFactor(f));
    return () => {
      live = false;
      stop();
    };
  }, []);
  return factor;
};

/** The gaps the app uses now, kept up to date wherever they are picked. */
export const useAppSpacing = () => {
  const [spacing, setSpacing] = useState<AppSpacing>(loadAppSpacing);
  useEffect(() => onAppSpacing(setSpacing), []);
  return spacing;
};

/** What Tools and settings shows under App size: the zoom, then the gaps. */
export const appSizeSummary = (factor: number | null, spacing: AppSpacing = loadAppSpacing()) =>
  [factor === null ? (desktopView() ? null : 'Ctrl − / Ctrl +') : percent(factor), appSpacingLabel(spacing)].filter(Boolean).join(' · ');

/** The App size window, opened from Tools and settings. */
export const AppSizeWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const factor = useAppSize();
  const spacing = useAppSpacing();
  const view = desktopView();
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_APP_SIZE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_APP_SIZE_EVENT, onOpen);
  }, []);
  if (!open) return null;
  const close = () => setOpen(false);
  // On the page itself: the header it is mounted in would hold a fixed window inside it.
  return createPortal(
    <ToolWindow
      onClose={close}
      title="App size"
      subtitle="Everything on screen, smaller or bigger together, and how much room the gaps take"
      icon={ALargeSmall}
      tone="slate"
      widthClassName="max-w-[30rem]"
      bodyClassName="px-5 py-4"
      footer={
        <button type="button" onClick={close} className={toolPrimaryButton}>
          Done
        </button>
      }
    >
      <div className="grid gap-2 pb-4 mb-4 border-b border-edge">
        <div className="text-[12px] font-semibold text-slate-300">Spacing</div>
        <div role="radiogroup" aria-label="Spacing" className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-slate-700/70 bg-slate-950/50">
          {APP_SPACINGS.map((s) => {
            const on = spacing === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={on}
                title={s.hint}
                onClick={() => setAppSpacing(s.id)}
                className={`h-8 rounded-lg text-[13px] transition-colors cursor-default ${
                  on ? 'bg-indigo-500/25 text-indigo-50 font-medium ring-1 ring-inset ring-indigo-400/40' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
        <p className="text-[12.5px] leading-relaxed text-slate-400">
          Words stay the same size; only the gaps between things change. Compact fits more lines and bigger panels on one screen.
        </p>
      </div>
      <div className="text-[12px] font-semibold text-slate-300 mb-2">Zoom</div>
      {view ? (
        <div className="grid gap-3">
          <div role="radiogroup" aria-label="App size" className="grid grid-cols-6 gap-1 p-1 rounded-xl border border-slate-700/70 bg-slate-950/50">
            {SIZES.map((size) => {
              const on = factor !== null && Math.abs(factor - size) < 0.005;
              return (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => view.setZoom(size).catch(() => {})}
                  className={`h-8 rounded-lg font-mono text-[13px] tabular-nums transition-colors cursor-default ${
                    on ? 'bg-indigo-500/25 text-indigo-50 font-medium ring-1 ring-inset ring-indigo-400/40' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  {percent(size)}
                </button>
              );
            })}
          </div>
          <p className="text-[12.5px] leading-relaxed text-slate-400">
            It changes at once and is kept for next time. Smaller fits more lines, a bigger video and the timeline on one screen.
            {factor !== null && !SIZES.some((size) => Math.abs(factor - size) < 0.005) && <> Now at {percent(factor)}.</>}
          </p>
          <p className="text-[12px] text-slate-500">
            Keys: <kbd className="font-mono text-[11px] px-1.5 rounded border border-slate-700 text-slate-400">Ctrl −</kbd> smaller,{' '}
            <kbd className="font-mono text-[11px] px-1.5 rounded border border-slate-700 text-slate-400">Ctrl =</kbd> bigger,{' '}
            <kbd className="font-mono text-[11px] px-1.5 rounded border border-slate-700 text-slate-400">Ctrl 0</kbd> back to 100%.
          </p>
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-slate-300">
          In a browser the browser sets the size: <b className="font-semibold">Ctrl −</b> smaller, <b className="font-semibold">Ctrl +</b> bigger,{' '}
          <b className="font-semibold">Ctrl 0</b> back to 100%. It remembers the size for this address.
        </p>
      )}
    </ToolWindow>,
    document.body
  );
};

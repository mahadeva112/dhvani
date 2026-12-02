import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALargeSmall } from 'lucide-react';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';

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

/** What Tools and settings shows under App size. */
export const appSizeSummary = (factor: number | null) => (factor === null ? (desktopView() ? null : 'Ctrl − / Ctrl + in the browser') : percent(factor));

/** The App size window, opened from Tools and settings. */
export const AppSizeWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const factor = useAppSize();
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
      subtitle="Everything on screen, smaller or bigger together"
      icon={ALargeSmall}
      tone="slate"
      widthClassName="max-w-[30rem]"
      footer={
        <button type="button" onClick={close} className={toolPrimaryButton}>
          Done
        </button>
      }
    >
      {view ? (
        <div className="grid gap-3">
          <div role="radiogroup" aria-label="App size" className="grid grid-cols-6 rounded-xl border border-slate-700 overflow-hidden">
            {SIZES.map((size) => {
              const on = factor !== null && Math.abs(factor - size) < 0.005;
              return (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => view.setZoom(size).catch(() => {})}
                  className={`h-10 border-r border-slate-700 last:border-r-0 font-mono text-[13px] tabular-nums transition-colors cursor-default ${
                    on ? 'bg-indigo-500/20 text-indigo-100' : 'text-slate-300 hover:bg-slate-800 hover:text-slate-100'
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

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';
import { setThemeMode, useChosenThemeMode, type ThemeMode } from './themeMode';

/** Appearance: Dark (Graphite) or Light, picked from Tools and settings and kept for next time. */

const OPEN_APPEARANCE_EVENT = 'dhvani:open-appearance';
export const openAppearance = () => window.dispatchEvent(new CustomEvent(OPEN_APPEARANCE_EVENT));

export const appearanceSummary = (mode: ThemeMode) => (mode === 'light' ? 'Light' : 'Dark');

/** A small drawing of the app in each theme, so the choice is seen, not read. */
const Preview: React.FC<{ mode: ThemeMode }> = ({ mode }) => {
  const light = mode === 'light';
  const page = light ? '#ffffff' : '#111214';
  const side = light ? '#fafafa' : '#18191c';
  const edge = light ? '#e8e8eb' : '#27292d';
  const line = light ? '#e4e4e7' : '#34363c';
  const text = light ? '#0b0b0c' : '#ececef';
  const button = light ? '#0c0c0d' : '#5866e0';
  return (
    <div className="h-24 w-full rounded-lg overflow-hidden flex" style={{ background: page, border: `1px solid ${edge}` }}>
      <div className="w-1/4 h-full p-1.5 grid content-start gap-1" style={{ background: side, borderRight: `1px solid ${edge}` }}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="block h-1.5 rounded-full" style={{ background: line, width: `${80 - i * 12}%` }} />
        ))}
      </div>
      <div className="flex-1 p-2 grid content-start gap-1.5">
        <span className="block h-2 w-1/2 rounded-full" style={{ background: text }} />
        <span className="block h-1.5 w-3/4 rounded-full" style={{ background: line }} />
        <div className="mt-1 flex justify-end">
          <span className="block h-3.5 w-10 rounded-full" style={{ background: button }} />
        </div>
        <span className="block h-1.5 w-full rounded-full" style={{ background: line }} />
        <span className="block h-1.5 w-5/6 rounded-full" style={{ background: line }} />
      </div>
    </div>
  );
};

const CHOICES: { mode: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'light', label: 'Light', icon: Sun },
];

/** The Appearance window, opened from Tools and settings. */
export const AppearanceWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const mode = useChosenThemeMode();
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_APPEARANCE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_APPEARANCE_EVENT, onOpen);
  }, []);
  if (!open) return null;
  const close = () => setOpen(false);
  return createPortal(
    <ToolWindow
      onClose={close}
      title="Appearance"
      subtitle="Dark or light, for the whole app"
      icon={mode === 'light' ? Sun : Moon}
      tone="slate"
      widthClassName="max-w-[30rem]"
      footer={
        <button type="button" onClick={close} className={toolPrimaryButton}>
          Done
        </button>
      }
    >
      <div className="grid gap-3 p-5">
        <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-2 gap-3">
          {CHOICES.map(({ mode: m, label, icon: Icon }) => {
            const on = mode === m;
            return (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setThemeMode(m)}
                className={`rounded-xl border p-2 text-left transition-colors cursor-default ${
                  on ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-700 hover:border-slate-600'
                }`}
              >
                <Preview mode={m} />
                <span className={`mt-2 flex items-center gap-1.5 text-[13px] font-medium ${on ? 'text-slate-100' : 'text-slate-300'}`}>
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[12.5px] leading-relaxed text-slate-400">It changes at once and is kept for next time. Videos and the words drawn on them look the same in both. Edit timing and Video edit always stay dark.</p>
      </div>
    </ToolWindow>,
    document.body
  );
};

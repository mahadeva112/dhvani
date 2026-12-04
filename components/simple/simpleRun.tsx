import React from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { SIMPLE_PAGES, UI_MODE_KEY, type SimplePage, type UiMode } from '../../services/simpleMode';

export { UI_MODE_KEY, type UiMode };

/** Where Simple Mode puts its six steps: the header's centre, in place of Pro's three. */
export const SIMPLE_STEPS_SLOT_ID = 'dhvani-simple-steps';

/** Simple | Pro, in the header. */
export const UiModeSwitch: React.FC<{ mode: UiMode; onChange: (mode: UiMode) => void }> = ({ mode, onChange }) => (
  <div role="radiogroup" aria-label="Mode" className="h-8 flex items-center p-[3px] rounded-lg bg-slate-950 border border-edge shrink-0">
    {(['simple', 'pro'] as const).map((m) => (
      <button
        key={m}
        type="button"
        role="radio"
        aria-checked={mode === m}
        onClick={() => onChange(m)}
        title={m === 'simple' ? 'Simple: upload, one button, check, download' : 'Pro: every tool (Review, Edit timing, Video edit…)'}
        className={`h-full px-2.5 rounded-md text-[12px] font-medium cursor-default transition-colors ${
          mode === m ? 'bg-slate-100 text-slate-900' : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        {m === 'simple' ? 'Simple' : 'Pro'}
      </button>
    ))}
  </div>
);

/**
 * The five steps, drawn in the header's centre. Done steps can be clicked
 * back to where that makes sense (`onPick` decides); the rest just show.
 */
export const SimpleSteps: React.FC<{ page: SimplePage; canPick?: (page: SimplePage) => boolean; onPick?: (page: SimplePage) => void }> = ({ page, canPick, onPick }) => {
  const [slot, setSlot] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => setSlot(document.getElementById(SIMPLE_STEPS_SLOT_ID)), []);
  const at = SIMPLE_PAGES.findIndex((p) => p.page === page);
  const steps = (
    <nav aria-label="Simple steps" className="flex items-center gap-1 p-[3px] rounded-full bg-slate-900 border border-edge max-w-full overflow-x-auto [scrollbar-width:none]">
      {SIMPLE_PAGES.map((p, i) => {
        const on = i === at;
        const done = i < at;
        const pickable = !on && Boolean(onPick && canPick?.(p.page));
        return (
          <button
            key={p.page}
            type="button"
            disabled={!pickable}
            onClick={() => pickable && onPick?.(p.page)}
            aria-current={on ? 'step' : undefined}
            title={p.label}
            className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-[12.5px] font-medium whitespace-nowrap cursor-default transition-colors ${
              on ? 'bg-slate-800 text-slate-100' : done ? 'text-emerald-300/90 enabled:hover:text-emerald-200' : 'text-slate-500'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[10.5px] font-mono border ${
                on ? 'bg-indigo-500 border-indigo-500 text-white' : done ? 'bg-emerald-500/15 border-transparent' : 'border-slate-700'
              }`}
            >
              {done ? <Check className="w-3 h-3" /> : i + 1}
            </span>
            {/* Six steps: below wide windows only the step on screen keeps its name; the rest show it on hover. */}
            <span className={on ? 'hidden sm:inline' : 'hidden 2xl:inline'}>{p.label}</span>
          </button>
        );
      })}
    </nav>
  );
  return slot ? createPortal(steps, slot) : null;
};

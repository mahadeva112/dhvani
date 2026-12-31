import React from 'react';
import { Palette, SlidersHorizontal, Type } from 'lucide-react';
import type { Comp, CompControl } from '../services/comp/model';
import { controlValue, withControl, type ControlValue } from '../services/comp/controls';
import { ColorPicker } from './ColorPicker';
import { FontSelect } from './FontSelect';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle } from './InspectorCard';

/*
 * A motion title's own settings in the Inspector (comp.controls, as the Clean
 * lower thirds and My animations carry them): its words, font, size, colours,
 * numbers and what of it shows, changed here without opening Motion. One whose
 * layer was taken away in Motion is left out.
 */
export const CompControlsCard: React.FC<{ comp: Comp; onChange: (comp: Comp, control: CompControl, value: ControlValue) => void; /** Under the words and before the colours: the sizes of its lines. */ children?: React.ReactNode }> = ({ comp, onChange, children }) => {
  const shown = (comp.controls ?? []).flatMap((c) => {
    const value = controlValue(comp, c);
    return value === undefined ? [] : [{ c, value }];
  });
  if (!shown.length) return <>{children}</>;
  const set = (c: CompControl, value: ControlValue) => onChange(withControl(comp, c.id, value), c, value);
  const words = shown.filter(({ c }) => c.kind === 'text');
  const looks = shown.filter(({ c }) => c.kind === 'font' || c.kind === 'size');
  const colors = shown.filter(({ c }) => c.kind === 'color');
  const rest = shown.filter(({ c }) => c.kind === 'number' || c.kind === 'show');
  const said = words.map(({ value }) => value).join(' ');
  return (
    <>
      {(words.length > 0 || looks.length > 0) && (
        <InspectorCard icon={Type} title="Words" foldable={false}>
          {words.map(({ c, value }) => (
            <label key={c.id} className="flex flex-col gap-1">
              <span className="ve-small text-[11px] text-slate-400">{c.label}</span>
              {String(value).includes('\n') ? (
                <textarea
                  value={String(value)}
                  rows={Math.min(4, String(value).split('\n').length)}
                  onChange={(e) => set(c, e.target.value)}
                  aria-label={c.label}
                  className="w-full resize-none rounded-[3px] border border-black bg-[#0c0d0f] px-2 py-1 text-[13px] text-white focus:outline-none focus:border-indigo-400/60"
                />
              ) : (
                <input
                  value={String(value)}
                  onChange={(e) => set(c, e.target.value)}
                  aria-label={c.label}
                  className="w-full h-[28px] rounded-[3px] border border-black bg-[#0c0d0f] px-2 text-[13px] text-white focus:outline-none focus:border-indigo-400/60"
                />
              )}
            </label>
          ))}
          {looks.map(({ c, value }) =>
            c.kind === 'font' ? (
              <InspectorRow key={c.id} label={c.label}>
                <FontSelect value={String(value)} onChange={(font) => set(c, font)} ariaLabel={c.label} className="w-[190px]" sample={said} />
              </InspectorRow>
            ) : (
              <InspectorRange key={c.id} label={c.label} value={Number(value)} min={0.4} max={2.5} step={0.01} def={1} shown={`${Math.round(Number(value) * 100)} %`} onChange={(v) => set(c, v)} />
            )
          )}
        </InspectorCard>
      )}
      {children}
      {colors.length > 0 && (
        <InspectorCard icon={Palette} title="Colours" foldable={false}>
          {colors.map(({ c, value }) => (
            <InspectorRow key={c.id} label={c.label}>
              <ColorPicker value={String(value)} onChange={(hex) => set(c, hex)} label={c.label} />
            </InspectorRow>
          ))}
        </InspectorCard>
      )}
      {rest.length > 0 && (
        <InspectorCard icon={SlidersHorizontal} title="Settings" foldable={false}>
          {rest.map(({ c, value }) => {
            if (c.kind === 'show')
              return (
                <InspectorRow key={c.id} label={c.label}>
                  <InspectorToggle on={Boolean(value)} onChange={(on) => set(c, on)} label={c.label} />
                </InspectorRow>
              );
            const now = Number(value);
            // Made with no slider of its own: from nothing to twice as much.
            const [min, max, step] = c.range ?? (() => { const top = Math.max(1, Math.abs(c.def ?? now) * 2); return [Math.min(0, now, c.def ?? 0) < 0 ? -top : 0, top, top > 20 ? 1 : top / 100]; })();
            return <InspectorRange key={c.id} label={c.label} value={now} min={Math.min(min, now)} max={Math.max(max, now)} step={step} def={c.def ?? now} shown={String(Number(now.toFixed(2)))} onChange={(v) => set(c, v)} />;
          })}
        </InspectorCard>
      )}
    </>
  );
};

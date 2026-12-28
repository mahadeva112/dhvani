import React from 'react';
import { Palette, Type } from 'lucide-react';
import type { Comp, CompControl } from '../services/comp/model';
import { controlValue, withControl } from '../services/comp/controls';
import { ColorPicker } from './ColorPicker';
import { FontSelect } from './FontSelect';
import { InspectorCard, InspectorRange, InspectorRow } from './InspectorCard';

/*
 * A motion title's own settings in the Inspector (comp.controls, as the Clean
 * lower thirds carry them): its words, font, size and colours, changed here
 * without opening Motion. One whose layer was taken away in Motion is left out.
 */
export const CompControlsCard: React.FC<{ comp: Comp; onChange: (comp: Comp, control: CompControl, value: string | number) => void }> = ({ comp, onChange }) => {
  const shown = (comp.controls ?? []).flatMap((c) => {
    const value = controlValue(comp, c);
    return value === undefined ? [] : [{ c, value }];
  });
  if (!shown.length) return null;
  const set = (c: CompControl, value: string | number) => onChange(withControl(comp, c.id, value), c, value);
  const words = shown.filter(({ c }) => c.kind === 'text');
  const looks = shown.filter(({ c }) => c.kind === 'font' || c.kind === 'size');
  const colors = shown.filter(({ c }) => c.kind === 'color');
  const said = words.map(({ value }) => value).join(' ');
  return (
    <>
      {(words.length > 0 || looks.length > 0) && (
        <InspectorCard icon={Type} title="Words" foldable={false}>
          {words.map(({ c, value }) => (
            <label key={c.id} className="flex flex-col gap-1">
              <span className="ve-small text-[11px] text-slate-400">{c.label}</span>
              <input
                value={String(value)}
                onChange={(e) => set(c, e.target.value)}
                aria-label={c.label}
                className="w-full h-[28px] rounded-[3px] border border-black bg-[#0c0d0f] px-2 text-[13px] text-white focus:outline-none focus:border-indigo-400/60"
              />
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
      {colors.length > 0 && (
        <InspectorCard icon={Palette} title="Colours" foldable={false}>
          {colors.map(({ c, value }) => (
            <InspectorRow key={c.id} label={c.label}>
              <ColorPicker value={String(value)} onChange={(hex) => set(c, hex)} label={c.label} />
            </InspectorRow>
          ))}
        </InspectorCard>
      )}
    </>
  );
};

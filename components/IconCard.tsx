import React, { useState } from 'react';
import { Shapes } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import { LookChoice, LookColor, LookRow, LookSlider } from './TextLookSections';
import { Select } from './Select';
import { IconMark, IconPicker, useIcons } from './IconsPage';
import { ICON_SCALE } from '../services/iconItem';
import { libraryIcon, lookOf } from '../services/iconLibrary';
import type { TextEffect, TextItem } from '../services/textOverlay';

/*
 * The Inspector's first tab for an icon on the picture: which icon, lines or
 * filled, how thick, how big, and its colours. Everything else (shadow, glow,
 * plate, place, animation) is on the other tabs, as for a text.
 */

const COLOURS = ['#ffffff', '#000000', '#fde047', '#f97316', '#ef4444', '#ec4899', '#a78bfa', '#38bdf8', '#22c55e'];

type Effect = { id: TextEffect; label: string; color: string; accent: string };

export const IconCard: React.FC<{ item: TextItem; effects: Effect[]; swatch: (e: Effect) => React.ReactNode; onChange: (patch: Partial<TextItem>) => void }> = ({ item, effects, swatch, onChange }) => {
  const [picking, setPicking] = useState(false);
  const icon = item.icon!;
  const { icons } = useIcons(icon.id !== 'own');
  const known = icons?.find((i) => i.id === icon.id);
  const look = lookOf(icon);
  const usesAccent = item.effect !== 'plain' && item.effect !== 'gold';
  return (
    <InspectorCard icon={Shapes} title="Icon" value={icon.name} foldable={false}>
      <LookRow label="Icon">
        <button type="button" onClick={() => setPicking(true)} title="Pick another icon: its size, colours and animation stay" className="flex-1 min-w-0 h-10 rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[11px] text-slate-200 hover:border-slate-500 flex items-center gap-2.5 cursor-default">
          <IconMark icon={icon} className="w-6 h-6 shrink-0" />
          <span className="flex-1 min-w-0 truncate text-left">{icon.name}</span>
          <span className="text-slate-500">Change…</span>
        </button>
      </LookRow>
      {known?.filled && (
        <LookChoice
          label="Look"
          value={look}
          options={[
            ['line', 'Lines'],
            ['filled', 'Filled'],
          ]}
          onChange={(v) => onChange({ icon: { ...libraryIcon(known, v), stroke: icon.stroke } })}
        />
      )}
      {icon.line && <LookSlider label="Line" value={icon.stroke} min={0.5} max={6} step={0.25} digits={2} onChange={(stroke) => onChange({ icon: { ...icon, stroke } })} dirty={icon.stroke !== 2} onReset={() => onChange({ icon: { ...icon, stroke: 2 } })} />}
      <LookSlider label="Size" value={item.size} min={4} max={60} step={0.5} scale={ICON_SCALE} digits={1} unit=" %" onChange={(size) => onChange({ size })} />
      <LookRow label="Effect">
        <span className="flex-1 min-w-0">
          <Select
            value={effects.some((e) => e.id === item.effect) ? item.effect : 'plain'}
            onChange={(v) => {
              const e = effects.find((x) => x.id === v);
              if (e) onChange({ effect: e.id, color: e.color, accent: e.accent });
            }}
            options={effects.map((e) => ({ value: e.id, label: e.id === 'box' ? 'On a plate' : e.label, preview: swatch(e) }))}
            ariaLabel="The icon's effect"
            size="sm"
            searchable={false}
            className="w-full"
          />
        </span>
      </LookRow>
      {item.effect !== 'gold' && <LookColor label="Colour" value={item.color} colors={COLOURS} onChange={(color) => onChange({ color })} />}
      {usesAccent && <LookColor label={item.effect === 'box' ? 'Plate colour' : 'Effect colour'} value={item.accent} colors={COLOURS} onChange={(accent) => onChange({ accent })} />}
      {picking && <IconPicker title="Another icon" current={icon.id} look={look} onPick={(next) => onChange({ icon: { ...next, stroke: next.id === 'own' ? next.stroke : icon.stroke }, text: next.name })} onClose={() => setPicking(false)} />}
    </InspectorCard>
  );
};

import React, { useEffect, useState } from 'react';
import { CircleMinus, Coffee, House, Mic, Radio, type LucideIcon } from 'lucide-react';
import { Select } from './Select';
import { EFFECT_KINDS, KNOWN_EFFECTS, type AudioEffects as Effects, type EffectCatalog, type EffectKind } from '../services/audioEffects';
import { getEffectCatalog } from '../services/effectCatalog';

const ICONS: Record<EffectKind, LucideIcon> = { distance: Mic, filter: Radio, space: House, noise: Coffee };

interface AudioEffectsProps {
  value: Effects | null;
  onChange: (effects: Effects | null) => void;
  /** The kinds that can be added here (a dub takes only distance and filter). */
  kinds: EffectKind[];
  apiKey?: string;
  disabled?: boolean;
  /** Beside Add effect: hearing a line with them. */
  preview?: React.ReactNode;
}

/**
 * ElevenLabs' Audio effects as its own page has them: one row for each effect
 * that is on, with what it is set to and a button to take it off, and Add
 * effect with the kinds left.
 */
export const AudioEffects: React.FC<AudioEffectsProps> = ({ value, onChange, kinds, apiKey, disabled = false, preview }) => {
  const [catalog, setCatalog] = useState<EffectCatalog>(KNOWN_EFFECTS);
  useEffect(() => {
    let gone = false;
    getEffectCatalog(apiKey).then((list) => !gone && setCatalog(list));
    return () => {
      gone = true;
    };
  }, [apiKey]);

  const offered = EFFECT_KINDS.filter((kind) => kinds.includes(kind.id));
  const on = offered.filter((kind) => value?.[kind.id]);
  const left = offered.filter((kind) => !value?.[kind.id]);
  const remove = (kind: EffectKind) => {
    const { [kind]: _gone, ...rest } = value || {};
    onChange(Object.keys(rest).length ? rest : null);
  };

  return (
    <div className="flex flex-col gap-2">
      {on.map(({ id, label, hint }) => {
        const Icon = ICONS[id];
        const picked = value![id]!;
        const options = catalog[id].map((option) => ({ value: option.id, label: option.name, description: option.description }));
        return (
          <div key={id} className="flex items-center gap-2">
            <span className="w-24 shrink-0 flex items-center gap-2 text-[12.5px] text-slate-400" title={hint}>
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {label}
            </span>
            <Select
              ariaLabel={label}
              value={picked}
              disabled={disabled}
              onChange={(next) => onChange({ ...value, [id]: next })}
              className="flex-1"
              options={options.some((option) => option.value === picked) ? options : [{ value: picked, label: picked.replace(/_/g, ' ') }, ...options]}
            />
            <button
              type="button"
              onClick={() => remove(id)}
              disabled={disabled}
              aria-label={`Remove ${label}`}
              title={`Remove ${label}`}
              className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 cursor-default"
            >
              <CircleMinus className="w-4 h-4" />
            </button>
          </div>
        );
      })}
      <div className="flex items-center gap-2">
        {left.length > 0 && (
          <Select
            ariaLabel="Add effect"
            placeholder="Add effect"
            value=""
            disabled={disabled}
            onChange={(kind) => onChange({ ...value, [kind]: EFFECT_KINDS.find((each) => each.id === kind)!.start })}
            className="w-40"
            menuWidth={290}
            options={left.map(({ id, label, hint }) => {
              const Icon = ICONS[id];
              return { value: id, label, description: hint, preview: <Icon className="w-4 h-4 text-slate-400" aria-hidden="true" /> };
            })}
          />
        )}
        {on.length > 0 && preview}
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { hasControls } from '../../services/voiceChangeService';
import { VOICE_EFFECTS } from '../../services/voiceEffects';
import { ResetDefaultsButton } from '../ResetDefaultsButton';
import { Select } from '../Select';
import { DEFAULT_SOUND, type SoundSettings } from './settings';

const ACCENTS = [
  { value: '', label: "The speaker's own" },
  { value: 'voice', label: "The new voice's own" },
  { value: 'indian', label: 'Indian' },
  { value: 'british', label: 'British' },
  { value: 'american', label: 'American' },
  { value: 'australian', label: 'Australian' },
  { value: 'canadian', label: 'Canadian' },
  { value: 'scottish', label: 'Scottish' },
  { value: 'nigerian', label: 'Nigerian' },
  { value: 'south_african', label: 'South African' },
];

const Slide: React.FC<{ label: string; title: string; value: number; onChange: (value: number) => void; disabled: boolean }> = ({ label, title, value, onChange, disabled }) => (
  <label title={title} className={`grid grid-cols-[5.25rem_minmax(0,1fr)_2.125rem] items-center gap-2.5 h-7 text-[12.5px] ${disabled ? 'opacity-50' : ''}`}>
    <span className="truncate">{label}</span>
    <input
      type="range"
      min={0}
      max={1}
      step={0.05}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="voice-slider w-full cursor-default"
      style={{ '--at': `${value * 100}%` } as React.CSSProperties}
    />
    <output className="text-right text-slate-100 tabular-nums">{value.toFixed(2)}</output>
  </label>
);

const Switch: React.FC<{ label: string; title: string; on: boolean; onChange: (on: boolean) => void; disabled: boolean }> = ({ label, title, on, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    title={title}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className="flex items-center justify-between gap-2.5 w-full h-[30px] text-left text-[12.5px] text-slate-300 cursor-default disabled:opacity-50"
  >
    <span className="truncate">{label}</span>
    <span className={`relative w-8 h-[18px] rounded-full shrink-0 transition-colors ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
      <span className={`absolute top-[3px] w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
    </span>
  </button>
);

/** How the changed voice should sound: the same settings for every speaker. */
export const SoundPanel: React.FC<{ sound: SoundSettings; onChange: (next: Partial<SoundSettings>) => void; disabled: boolean }> = ({ sound, onChange, disabled }) => {
  const [more, setMore] = useState(false);
  const { model: _model, effect: _effect, ...defaults } = DEFAULT_SOUND;
  const isDefault = (Object.keys(defaults) as (keyof typeof defaults)[]).every((key) => sound[key] === defaults[key]);
  const v2 = hasControls(sound.model);
  return (
    <section aria-label="Sound" className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between min-h-7">
        <span className="text-[11.5px] font-semibold text-slate-500">Sound</span>
        {!isDefault && <ResetDefaultsButton onClick={() => onChange(defaults)} disabled={disabled} />}
      </div>
      <Slide label="Similarity" title="How close it comes to the new voice" value={sound.similarity} onChange={(similarity) => onChange({ similarity })} disabled={disabled} />
      <Slide label="Stability" title="Higher keeps the reading steadier" value={sound.stability} onChange={(stability) => onChange({ stability })} disabled={disabled} />
      {v2 && <Slide label="Melody" title="0 keeps the ups and downs of the reading; 1 takes on the new voice's own" value={sound.melody} onChange={(melody) => onChange({ melody })} disabled={disabled} />}
      {v2 && (
        <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-2.5 text-[12.5px]">
          <span>Accent</span>
          <Select ariaLabel="Accent" size="sm" value={sound.accent} onChange={(accent) => onChange({ accent })} options={ACCENTS} disabled={disabled} searchable={false} className="w-full" />
        </div>
      )}
      {v2 && sound.accent && <Slide label="Strength" title="How much of the accent" value={sound.accentStrength} onChange={(accentStrength) => onChange({ accentStrength })} disabled={disabled} />}
      <Switch label="Remove background noise" title="Takes hum and room noise out before the voice is changed" on={sound.removeNoise} onChange={(removeNoise) => onChange({ removeNoise })} disabled={disabled} />
      <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="self-start h-7 flex items-center gap-1.5 text-[12px] text-slate-400 hover:text-slate-200 cursor-default">
        More <ChevronDown className={`w-3.5 h-3.5 transition-transform ${more ? 'rotate-180' : ''}`} />
      </button>
      {more && (
        <>
          <Slide label="Style" title="Pushes the voice's own style further; above 0 it can drift" value={sound.style} onChange={(style) => onChange({ style })} disabled={disabled} />
          <Switch label="Speaker boost" title="Sharpens the likeness a little" on={sound.boost} onChange={(boost) => onChange({ boost })} disabled={disabled} />
          <label className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-2.5 text-[12.5px]" title="The same number gives the same take; empty, another one each time">
            Seed
            <input
              type="text"
              inputMode="numeric"
              value={sound.seed}
              disabled={disabled}
              onChange={(e) => onChange({ seed: e.target.value.replace(/\D/g, '').slice(0, 9) })}
              placeholder="Random"
              className="w-full h-7 px-2.5 rounded-lg bg-slate-950/60 border border-slate-700 text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </label>
        </>
      )}
    </section>
  );
};

/** The effects, one on at a time. */
export const EffectList: React.FC<{ sound: SoundSettings; onChange: (next: Partial<SoundSettings>) => void; disabled: boolean }> = ({ sound, onChange, disabled }) => (
  <div role="radiogroup" aria-label="Effect" className="flex flex-col gap-0.5">
    {VOICE_EFFECTS.map((effect) => {
      const on = effect.id === sound.effect;
      return (
        <button
          key={effect.id}
          type="button"
          role="radio"
          aria-checked={on}
          disabled={disabled}
          onClick={() => onChange({ effect: effect.id })}
          className={`h-9 px-3 flex items-center justify-between gap-3 rounded-lg text-left text-[13px] cursor-default disabled:opacity-50 ${on ? 'bg-indigo-950 text-white font-semibold' : 'text-slate-300 hover:bg-white/5'}`}
        >
          {effect.label}
          <span className="text-[11.5px] font-normal text-slate-500 truncate">{effect.hint}</span>
        </button>
      );
    })}
  </div>
);

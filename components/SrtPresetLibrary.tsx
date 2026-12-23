import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Check } from 'lucide-react';
import { openPresetShare } from './PresetShareWindow';
import { PRESETS_IMPORTED_EVENT, importPresets, loadSrtPresets, type SavedSrtPreset } from '../services/presetShare';
import { DEFAULT_SRT_OPTIONS, type SrtOptions } from '../services/srtService';

/** The user's own subtitle presets, kept up to date as they are saved or imported. */
export const useSavedSrtPresets = () => {
  const [presets, setPresets] = useState(loadSrtPresets);
  useEffect(() => {
    const reload = () => setPresets(loadSrtPresets());
    window.addEventListener(PRESETS_IMPORTED_EVENT, reload);
    return () => window.removeEventListener(PRESETS_IMPORTED_EVENT, reload);
  }, []);
  return presets;
};

/** The saved preset these settings are, if one is. */
export const matchingPreset = (presets: SavedSrtPreset[], options: SrtOptions, maxCps: number) => {
  const now: SrtOptions = { ...DEFAULT_SRT_OPTIONS, ...options };
  const keys = Object.keys(DEFAULT_SRT_OPTIONS) as (keyof SrtOptions)[];
  return presets.find((preset) => {
    const its: SrtOptions = { ...DEFAULT_SRT_OPTIONS, ...preset.options };
    return keys.every((key) => its[key] === now[key]) && (preset.maxCps === undefined || preset.maxCps === maxCps);
  });
};

const quietButton = 'h-7 px-2 flex-1 inline-flex items-center justify-center gap-1.5 rounded-md text-[11.5px] text-slate-400 enabled:hover:bg-slate-800 enabled:hover:text-slate-100 disabled:opacity-40 cursor-default';

export const SrtPresetLibrary: React.FC<{
  presets: SavedSrtPreset[];
  /** The one in use. */
  current?: string;
  options: SrtOptions;
  maxCps: number;
  onApply: (preset: SavedSrtPreset) => void;
}> = ({ presets, current, options, maxCps, onApply }) => {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');

  const saveCurrent = () => {
    const label = name.trim();
    if (!label) return;
    if (presets.some((preset) => preset.name.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setMessage('Enter a different preset name.');
      return;
    }
    try {
      const result = importPresets({ srtPresets: [{ name: label, options: { ...DEFAULT_SRT_OPTIONS, ...options }, maxCps }] }).srtPresets;
      if (!result?.added) {
        setMessage('Check the subtitle settings and try saving again.');
        return;
      }
      setName('');
      setMessage(`Saved ${label}.`);
    } catch {
      setMessage('The preset could not be saved on this device.');
    }
  };

  return (
    <div className="rounded-[10px] border border-edge bg-slate-950/40 overflow-hidden">
      {presets.length > 0 && (
        <div className="max-h-[132px] overflow-y-auto custom-scrollbar p-1 border-b border-edge">
          {presets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              aria-pressed={preset.name === current}
              onClick={() => {
                onApply(preset);
                setMessage('');
              }}
              className={`w-full h-7 px-2 flex items-center gap-2 rounded-md text-left text-[12px] cursor-default ${preset.name === current ? 'bg-indigo-500/15 text-indigo-100' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}`}
            >
              <span className="min-w-0 flex-1 truncate" title={preset.name}>{preset.name}</span>
              {preset.name === current && <Check className="w-3.5 h-3.5 shrink-0 text-indigo-300" />}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex gap-1.5 p-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          saveCurrent();
        }}
      >
        <input
          aria-label="New SRT preset name"
          placeholder="Name these settings"
          maxLength={60}
          className="min-w-0 flex-1 h-7 rounded-md border border-edge bg-slate-950 px-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" disabled={!name.trim()} className="h-7 px-3 shrink-0 rounded-md bg-indigo-600 enabled:hover:bg-indigo-500 text-[12px] font-medium text-white disabled:bg-slate-800 disabled:text-slate-500 cursor-default">
          Save
        </button>
      </form>
      {message && (
        <p role="status" className="px-2.5 pb-1.5 text-[11.5px] text-slate-400">
          {message}
        </p>
      )}
      <div className="flex gap-0.5 p-1 border-t border-edge">
        <button type="button" className={quietButton} title="Add presets from a file" onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'import' })}>
          <ArrowDownToLine className="w-3.5 h-3.5" /> Import
        </button>
        <button type="button" className={quietButton} title="Save your presets as a file to share" disabled={!presets.length} onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'export' })}>
          <ArrowUpFromLine className="w-3.5 h-3.5" /> Export
        </button>
      </div>
    </div>
  );
};

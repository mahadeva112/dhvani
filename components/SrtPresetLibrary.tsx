import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { openPresetShare } from './PresetShareWindow';
import { Select } from './Select';
import { PRESETS_IMPORTED_EVENT, importPresets, loadSrtPresets, type SavedSrtPreset } from '../services/presetShare';
import { DEFAULT_SRT_OPTIONS, type SrtOptions } from '../services/srtService';

const buttonClass = 'h-7 px-2 inline-flex items-center gap-1.5 rounded-md border border-edge text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-default';

export const SrtPresetLibrary: React.FC<{
  options: SrtOptions;
  maxCps: number;
  onApply: (preset: SavedSrtPreset) => void;
}> = ({ options, maxCps, onApply }) => {
  const [presets, setPresets] = useState(loadSrtPresets);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const reload = () => setPresets(loadSrtPresets());
    window.addEventListener(PRESETS_IMPORTED_EVENT, reload);
    return () => window.removeEventListener(PRESETS_IMPORTED_EVENT, reload);
  }, []);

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
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-slate-400">Saved SRT presets</span>
      {presets.length > 0 && (
        <Select
          ariaLabel="Apply a saved SRT preset"
          placeholder="Apply a saved preset"
          value=""
          onChange={(value) => {
            const preset = presets.find((item) => item.name === value);
            if (preset) {
              onApply(preset);
              setMessage(`Applied ${preset.name}.`);
            }
          }}
          options={presets.map((preset) => ({ value: preset.name, label: preset.name }))}
        />
      )}
      <form className="flex gap-1.5" onSubmit={(event) => { event.preventDefault(); saveCurrent(); }}>
        <input
          aria-label="New SRT preset name"
          placeholder="Preset name"
          maxLength={60}
          className="min-w-0 flex-1 rounded-md border border-edge bg-slate-950/60 px-2 text-xs text-slate-100"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" disabled={!name.trim()} className={buttonClass}>Save current</button>
      </form>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={buttonClass} onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'import' })}>
          <ArrowDownToLine className="size-3.5" /> Import preset
        </button>
        <button type="button" className={buttonClass} disabled={!presets.length} onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'export' })}>
          <ArrowUpFromLine className="size-3.5" /> Export preset
        </button>
      </div>
      {message && <p role="status" className="text-xs text-slate-400">{message}</p>}
    </div>
  );
};

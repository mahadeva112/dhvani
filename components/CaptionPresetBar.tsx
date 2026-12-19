import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, Save } from 'lucide-react';
import { openPresetShare } from './PresetShareWindow';
import { Select } from './Select';
import { PRESETS_IMPORTED_EVENT, importPresets, loadSrtPresets } from '../services/presetShare';
import { DEFAULT_SRT_OPTIONS, SRT_PRESETS, SUBTITLE_FRAME_RATES, withLineCount, type SrtOptions } from '../services/srtService';
import { DEFAULT_BRIDGE_SECONDS, type CaptionHold } from '../services/videoEdit';

/*
 * Video edit's Captions page, top: the subtitle settings as Resolve keeps them
 * on a subtitle track. A preset (built in, or saved, imported and exported as
 * a .dhvanipreset file), how captions hold between them, and the gap frames.
 * Changing how captions are cut cuts them again from the dub; edits made by
 * hand go only after the user says so.
 */

const button = 'h-6 px-2 inline-flex items-center gap-1 rounded-md border border-edge text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40 cursor-default';
const field = 'h-6 w-14 rounded-md border border-edge bg-slate-950/60 px-1.5 text-[11px] text-slate-100 tabular-nums focus:outline-none focus:border-indigo-400';
const HOLDS: { id: CaptionHold; label: string; hint: string }[] = [
  { id: 'voice', label: 'Voice', hint: 'Each caption ends with its last word: every pause is empty' },
  { id: 'bridge', label: 'Bridge', hint: 'Short gaps are held over; longer pauses stay empty' },
  { id: 'hold', label: 'Hold', hint: 'Each caption stays until the next one starts' },
];

/** The settings that decide how captions are cut: changing any of them cuts the captions again. */
const CUT_KEYS = ['maxWordsPerLine', 'maxLinesPerCue', 'maxCharsPerLine', 'maxDurationSeconds', 'fillLines'] as const;
const cutChanged = (a: SrtOptions, b: SrtOptions) => CUT_KEYS.some((key) => (a[key] ?? DEFAULT_SRT_OPTIONS[key]) !== (b[key] ?? DEFAULT_SRT_OPTIONS[key]));

const presetMatch = (options: SrtOptions, other: Partial<SrtOptions>) => CUT_KEYS.every((key) => other[key] === undefined || other[key] === options[key]);

export const CaptionPresetBar: React.FC<{
  options: SrtOptions;
  hold: CaptionHold;
  maxCps: number;
  /** Captions edited by hand: cutting again drops those edits, so it is asked first. */
  edited: boolean;
  onChange: (options: SrtOptions) => void;
  /** Cuts the captions again from the dub (drops the hand edits). */
  onRecut: () => void;
  /** No box of its own: it sits inside an Inspector section. */
  flat?: boolean;
}> = ({ options, hold, maxCps, edited, onChange, onRecut, flat = false }) => {
  const [presets, setPresets] = useState(loadSrtPresets);
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const reload = () => setPresets(loadSrtPresets());
    window.addEventListener(PRESETS_IMPORTED_EVENT, reload);
    return () => window.removeEventListener(PRESETS_IMPORTED_EVENT, reload);
  }, []);

  /** New settings; when they cut the captions differently and those were edited, only after a yes. */
  const change = (next: SrtOptions, done?: string) => {
    if (cutChanged(options, next) && edited) {
      if (!window.confirm('These settings cut the captions again from the dub. Your edits to the captions are dropped. Go on?')) return;
      onChange(next);
      onRecut();
    } else {
      onChange(next);
    }
    setMessage(done ?? '');
  };

  const saved = presets.find(
    (p) =>
      presetMatch(options, p.options) &&
      (p.options.captionHold ?? hold) === hold &&
      (p.options.minGapFrames ?? 0) === (options.frameRate ? options.minGapFrames ?? 0 : 0) &&
      (hold !== 'bridge' || (p.options.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS) === (options.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS))
  );
  const builtIn = SRT_PRESETS.find((p) => presetMatch(options, p.options));
  const current = saved ? `saved:${saved.name}` : builtIn ? `built:${builtIn.id}` : '';

  const save = () => {
    const label = (naming ?? '').trim();
    if (!label) return;
    if (presets.some((p) => p.name.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      setMessage('A preset has that name: enter a different one.');
      return;
    }
    const result = importPresets({ srtPresets: [{ name: label, options: { ...DEFAULT_SRT_OPTIONS, ...options, captionHold: hold }, maxCps }] }).srtPresets;
    if (!result?.added) {
      setMessage('The preset could not be saved: check the settings.');
      return;
    }
    setPresets(loadSrtPresets());
    setNaming(null);
    setMessage(`Saved ${label}.`);
  };

  const number = (key: 'maxWordsPerLine' | 'maxCharsPerLine' | 'maxDurationSeconds', label: string, min: number, max: number, step = 1) => (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={options[key]}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= min && v <= max) change({ ...options, [key]: step < 1 ? v : Math.round(v) });
        }}
        className={field}
      />
    </label>
  );

  return (
    <div className={flat ? 'grid gap-1.5' : 'grid gap-1.5 rounded-lg border border-edge bg-slate-950/30 px-2.5 py-2'} onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Preset</span>
        <div className="min-w-[150px] flex-1">
          <Select
            ariaLabel="Caption preset"
            className="w-full"
            placeholder="Custom"
            value={current}
            onChange={(value) => {
              if (value.startsWith('saved:')) {
                const preset = presets.find((p) => `saved:${p.name}` === value);
                if (preset) change({ ...DEFAULT_SRT_OPTIONS, ...preset.options }, `Applied ${preset.name}.`);
              } else {
                const preset = SRT_PRESETS.find((p) => `built:${p.id}` === value);
                // A built-in preset sets how captions are cut; the rest stays as it was.
                if (preset) {
                  const { maxWordsPerLine, maxLinesPerCue, maxCharsPerLine, maxDurationSeconds } = { ...DEFAULT_SRT_OPTIONS, ...preset.options };
                  change({ ...options, maxWordsPerLine, maxLinesPerCue, maxCharsPerLine, maxDurationSeconds }, `Applied ${preset.name}.`);
                }
              }
            }}
            options={[
              ...presets.map((p) => ({ value: `saved:${p.name}`, label: `★ ${p.name}` })),
              ...SRT_PRESETS.map((p) => ({ value: `built:${p.id}`, label: p.name })),
            ]}
          />
        </div>
        <button type="button" className={button} title="Save these settings as a preset" onClick={() => setNaming((was) => (was === null ? '' : null))}>
          <Save className="size-3" /> Save
        </button>
        <button type="button" className={button} title="Import presets from a .dhvanipreset file" onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'import' })}>
          <ArrowDownToLine className="size-3" /> Import
        </button>
        <button type="button" className={button} disabled={!presets.length} title="Export your saved presets to a file" onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'export' })}>
          <ArrowUpFromLine className="size-3" /> Export
        </button>
      </div>
      {naming !== null && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            aria-label="Preset name"
            placeholder="Preset name"
            maxLength={60}
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            className="h-6 min-w-0 flex-1 rounded-md border border-edge bg-slate-950/60 px-2 text-[11px] text-slate-100 focus:outline-none focus:border-indigo-400"
          />
          <button type="submit" disabled={!naming.trim()} className={button}>
            Save preset
          </button>
        </form>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Between</span>
        <div role="group" aria-label="Between captions" className="inline-flex rounded-md border border-edge overflow-hidden">
          {HOLDS.map((h) => (
            <button
              key={h.id}
              type="button"
              aria-pressed={hold === h.id}
              title={h.hint}
              onClick={() => change({ ...options, captionHold: h.id })}
              className={`h-6 px-2.5 text-[11px] cursor-default ${hold === h.id ? 'bg-sky-500/20 text-sky-100 font-semibold' : 'text-slate-400 hover:bg-slate-800'}`}
            >
              {h.label}
            </button>
          ))}
        </div>
        {hold === 'bridge' && (
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400" title="Gaps up to this long are held over; longer ones stay empty">
            gaps up to
            <input
              type="number"
              min={0.2}
              max={5}
              step={0.1}
              value={options.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS}
              onChange={(e) => {
                const v = Math.round(Number(e.target.value) * 10) / 10;
                if (v >= 0.2 && v <= 5) change({ ...options, captionHold: 'bridge', bridgeSeconds: v });
              }}
              className={field}
            />
            s
          </label>
        )}
        <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-slate-400" title="Frames left clear before the next caption (Resolve's gap). Needs a frame rate.">
          Gap
          <select
            aria-label="Gap frames"
            value={options.frameRate ? options.minGapFrames ?? 0 : 0}
            onChange={(e) => {
              const frames = Number(e.target.value);
              change({ ...options, minGapFrames: frames, frameRate: frames && !options.frameRate ? 25 : options.frameRate });
            }}
            className="h-6 rounded-md border border-edge bg-slate-950/60 px-1 text-[11px] text-slate-100"
          >
            <option value={0}>0 fr</option>
            <option value={1}>1 fr</option>
            <option value={2}>2 fr</option>
          </select>
          {(options.minGapFrames ?? 0) > 0 && (
            <select
              aria-label="Frame rate"
              value={options.frameRate || 25}
              onChange={(e) => change({ ...options, frameRate: Number(e.target.value) })}
              className="h-6 rounded-md border border-edge bg-slate-950/60 px-1 text-[11px] text-slate-100"
            >
              {SUBTITLE_FRAME_RATES.map((fps) => (
                <option key={fps} value={fps}>
                  {fps} fps
                </option>
              ))}
            </select>
          )}
        </label>
      </div>
      <button type="button" onClick={() => setOpen((was) => !was)} className="justify-self-start inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-300 cursor-default" aria-expanded={open}>
        <ChevronDown className={`size-3 transition-transform ${open ? '' : '-rotate-90'}`} />
        {options.maxLinesPerCue} line{options.maxLinesPerCue === 1 ? '' : 's'} · {options.maxWordsPerLine} words · {options.maxCharsPerLine} chars · {options.maxDurationSeconds} s
      </button>
      {open && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            Lines
            <select
              value={options.maxLinesPerCue}
              onChange={(e) => change(withLineCount(options, Number(e.target.value)))}
              className="h-6 rounded-md border border-edge bg-slate-950/60 px-1 text-[11px] text-slate-100"
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {number('maxWordsPerLine', 'Words / line', 1, 15)}
          {number('maxCharsPerLine', 'Chars / line', 15, 50)}
          {number('maxDurationSeconds', 'Longest s', 1, 10, 0.1)}
        </div>
      )}
      {message && (
        <p role="status" className="text-[11px] text-slate-400">
          {message}
        </p>
      )}
    </div>
  );
};

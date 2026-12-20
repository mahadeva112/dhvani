import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, MoreHorizontal, Save } from 'lucide-react';
import { openPresetShare } from './PresetShareWindow';
import { Select } from './Select';
import { LookChoice, LookRow, NumBox } from './TextLookSections';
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
const iconButton = 'size-6 shrink-0 inline-flex items-center justify-center rounded-md border border-[#2a2c32] text-slate-400 hover:text-slate-100 hover:bg-slate-800 aria-pressed:text-indigo-200 aria-pressed:border-indigo-400/60 disabled:opacity-40 cursor-default';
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
  /** The ⋯ row: save, import and export presets. */
  const [more, setMore] = useState(false);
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
    setMore(false);
    setMessage(`Saved ${label}.`);
  };

  /** One row as every Inspector row is: its name, the control filling the width, and room for a ↺ at the end. */
  const row = (name: string, control: React.ReactNode, tip?: string) => (
    <LookRow label={name} tip={tip}>
      {control}
    </LookRow>
  );
  const number = (key: 'maxWordsPerLine' | 'maxCharsPerLine' | 'maxDurationSeconds', name: string, min: number, max: number, step = 1, unit = '') =>
    row(
      name,
      <NumBox
        label={name}
        value={options[key]}
        min={min}
        max={max}
        step={step}
        digits={step < 1 ? 1 : 0}
        unit={unit}
        onChange={(v) => change({ ...options, [key]: step < 1 ? Math.round(v * 10) / 10 : Math.round(v) })}
      />
    );
  const gapFrames = options.frameRate ? options.minGapFrames ?? 0 : 0;
  const limits = `${options.maxLinesPerCue} line${options.maxLinesPerCue === 1 ? '' : 's'} · ${options.maxWordsPerLine} words · ${options.maxCharsPerLine} chars · ${options.maxDurationSeconds} s`;

  return (
    <div className={flat ? 'grid gap-1.5' : 'grid gap-1.5 rounded-lg border border-edge bg-slate-950/30 px-2.5 py-2'} onKeyDown={(e) => e.stopPropagation()}>
      {row(
        'Preset',
        <>
          <div className="flex-1 min-w-0">
            <Select
              ariaLabel="Caption preset"
              className="w-full"
              size="sm"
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
          <button
            type="button"
            className={iconButton}
            title="Save, import or export presets"
            aria-label="Preset actions"
            aria-pressed={more}
            onClick={() => {
              setMore((was) => !was);
              setNaming(null);
            }}
          >
            <MoreHorizontal className="size-3.5" />
          </button>
        </>
      )}
      {more &&
        naming === null &&
        row(
          '',
          <>
            <button type="button" className={button} title="Save these settings as a preset" onClick={() => setNaming('')}>
              <Save className="size-3" /> Save
            </button>
            <button type="button" className={button} title="Import presets from a .dhvanipreset file" onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'import' })}>
              <ArrowDownToLine className="size-3" /> Import
            </button>
            <button type="button" className={button} disabled={!presets.length} title={presets.length ? 'Export your saved presets to a file' : 'Save a preset first, then export it'} onClick={() => openPresetShare({ kind: 'srtPresets', tab: 'export' })}>
              <ArrowUpFromLine className="size-3" /> Export
            </button>
          </>
        )}
      {naming !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {row(
            'Name',
            <>
              <input
                autoFocus
                aria-label="Preset name"
                placeholder="Preset name"
                maxLength={60}
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
                className="h-6 min-w-0 flex-1 rounded-md border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[11.5px] text-slate-100 focus:outline-none focus:border-indigo-400/70"
              />
              <button type="submit" disabled={!naming.trim()} className={button}>
                Save
              </button>
            </>
          )}
        </form>
      )}
      <LookChoice<CaptionHold> label="Between" value={hold} options={HOLDS.map((h) => [h.id, h.label, h.hint])} onChange={(id) => change({ ...options, captionHold: id })} />
      {hold === 'bridge' &&
        row(
          'Bridge up to',
          <NumBox
            label="Bridge up to"
            value={options.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS}
            min={0.2}
            max={5}
            step={0.1}
            digits={1}
            unit=" s"
            onChange={(v) => change({ ...options, captionHold: 'bridge', bridgeSeconds: Math.round(v * 10) / 10 })}
          />,
          'Gaps up to this long are held over; longer ones stay empty'
        )}
      {row(
        'Gap',
        <>
          <div className="flex-1 min-w-0">
            <Select
              ariaLabel="Gap frames"
              className="w-full"
              size="sm"
              value={String(gapFrames)}
              onChange={(value) => {
                const frames = Number(value);
                change({ ...options, minGapFrames: frames, frameRate: frames && !options.frameRate ? 25 : options.frameRate });
              }}
              options={[
                { value: '0', label: 'None' },
                { value: '1', label: '1 frame' },
                { value: '2', label: '2 frames' },
              ]}
            />
          </div>
          {gapFrames > 0 && (
            <div className="flex-1 min-w-0">
              <Select
                ariaLabel="Frame rate"
                className="w-full"
                size="sm"
                value={String(options.frameRate || 25)}
                onChange={(value) => change({ ...options, frameRate: Number(value) })}
                options={SUBTITLE_FRAME_RATES.map((fps) => ({ value: String(fps), label: `${fps} fps` }))}
              />
            </div>
          )}
        </>,
        "Frames left clear before the next caption (Resolve's gap)"
      )}
      {row(
        'Limits',
        <button
          type="button"
          onClick={() => setOpen((was) => !was)}
          aria-expanded={open}
          title={open ? 'Hide the limits' : 'Set the lines, words, characters and longest time of a caption'}
          className="flex-1 min-w-0 h-6 inline-flex items-center gap-1 rounded-md px-1 text-[11.5px] text-slate-300 hover:bg-slate-800/70 cursor-default"
        >
          <ChevronDown className={`size-3 shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} />
          <span className="truncate">{limits}</span>
        </button>
      )}
      {open && (
        <div className="grid gap-1.5 border-l border-[#2a2c32] ml-[6px] pl-[6px]">
          <LookChoice<number>
            label="Lines"
            value={options.maxLinesPerCue}
            options={[1, 2, 3].map((n) => [n, String(n), `Up to ${n} line${n === 1 ? '' : 's'} a caption`])}
            onChange={(n) => change(withLineCount(options, n))}
          />
          {number('maxWordsPerLine', 'Words a line', 1, 15)}
          {number('maxCharsPerLine', 'Chars a line', 15, 50)}
          {number('maxDurationSeconds', 'Longest', 1, 10, 0.1, ' s')}
        </div>
      )}
      {message && (
        <p role="status" className="text-[11px] text-slate-400 pl-[84px]">
          {message}
        </p>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { Bookmark, Minus, Plus } from 'lucide-react';
import { Select } from './Select';
import { SrtPresetLibrary, matchingPreset, useSavedSrtPresets } from './SrtPresetLibrary';
import { DEFAULT_SRT_OPTIONS, SRT_PRESETS, SUBTITLE_FRAME_RATES, presetIdFor, withLineCount, type SrtOptions, type SubtitleTiming } from '../services/srtService';
import './SubtitleSettings.css';

/*
 * Export subtitles' settings, all in sight at once (2026-12-23): four parts
 * (Preset, Lines, Timing, Text), one thing a row, its name at the left and its
 * control at the right. What a setting does is in its tip, not under it.
 */

/** Short names for the presets, which carry long ones for elsewhere. */
export const PRESET_LABELS: Record<string, string> = {
  shorts_viral: 'Short-form',
  dynamic_5words: 'One line',
  youtube_standard: 'YouTube',
  broadcast_netflix: 'Broadcast',
  three_lines: 'Three lines',
};

/** A preset as a small screen with its lines in it: [the screen's width, each line's width]. */
const PRESET_PICTURES: Record<string, [number, number[]]> = {
  shorts_viral: [13, [7]],
  dynamic_5words: [34, [14]],
  youtube_standard: [34, [18, 12]],
  broadcast_netflix: [34, [26, 20]],
  three_lines: [34, [20, 22, 14]],
};

/** Below this nearly every subtitle is marked as too fast. */
const SLOW_CPS = 10;

const PresetPicture: React.FC<{ id: string }> = ({ id }) => {
  const [width, lines] = PRESET_PICTURES[id] ?? PRESET_PICTURES.dynamic_5words;
  return (
    <svg width="36" height="22" viewBox="0 0 36 22" aria-hidden="true" className="block">
      <rect x={18 - width / 2 + 0.5} y="0.5" width={width - 1} height="21" rx="3" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeOpacity="0.5" />
      {lines.map((w, i) => (
        <rect key={i} x={18 - w / 2} y={17 - (lines.length - 1 - i) * 4} width={w} height="2" rx="1" fill="currentColor" />
      ))}
    </svg>
  );
};

const Part: React.FC<{ title: string; value?: React.ReactNode; children: React.ReactNode }> = ({ title, value, children }) => (
  <section className="px-4 py-3 border-b border-edge last:border-b-0">
    <header className="h-6 mb-1.5 flex items-center justify-between gap-3">
      <h3 className="text-[12.5px] font-semibold text-slate-100">{title}</h3>
      {value && <span className="min-w-0 truncate text-[11.5px] text-slate-500">{value}</span>}
    </header>
    <div className="flex flex-col gap-1">{children}</div>
  </section>
);

const Row: React.FC<{ label: string; tip?: string; children: React.ReactNode }> = ({ label, tip, children }) => (
  <div className="h-8 flex items-center justify-between gap-3" title={tip}>
    <span className="min-w-0 truncate text-[12.5px] text-slate-300">{label}</span>
    {children}
  </div>
);

/** A few choices side by side, one lit. */
const Choice = <T extends string | number | boolean>({
  label,
  value,
  onChange,
  options,
  className = '',
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; tip?: string; disabled?: boolean }[];
  className?: string;
}) => (
  <div role="group" aria-label={label} className={`shrink-0 h-[30px] p-[3px] flex gap-0.5 rounded-[9px] bg-slate-950/70 border border-edge ${className}`}>
    {options.map((o) => (
      <button
        key={String(o.value)}
        type="button"
        aria-pressed={value === o.value}
        disabled={o.disabled}
        title={o.tip}
        onClick={() => onChange(o.value)}
        className={`flex-auto min-w-[30px] px-1.5 rounded-md text-[12px] font-medium whitespace-nowrap transition-colors cursor-default focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:opacity-35 ${
          value === o.value ? 'bg-slate-700/80 text-white shadow-[0_1px_2px_rgba(0,0,0,0.35)]' : 'text-slate-400 enabled:hover:text-slate-100'
        }`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

/** A value to drag, or to type: a click in the number edits it. */
const Slider: React.FC<{
  id: string;
  label: string;
  tip: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** After the number: "s", "cps". */
  unit?: string;
  /** Lit amber, with why. */
  warn?: string | null;
  onChange: (value: number) => void;
}> = ({ id, label, tip, value, min, max, step, unit = '', warn, onChange }) => {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = step < 1 ? value.toFixed(1) : String(value);
  const commit = () => {
    const n = Number((typed ?? '').replace(',', '.').trim());
    if (typed?.trim() && Number.isFinite(n)) {
      const next = Math.min(max, Math.max(min, Math.round(n / step) * step));
      onChange(Number(next.toFixed(2)));
    }
    setTyped(null);
  };
  return (
    <div className="py-1" title={warn ?? tip}>
      <div className="h-6 flex items-center justify-between gap-3">
        <label htmlFor={id} className="min-w-0 truncate text-[12.5px] text-slate-300">
          {label}
        </label>
        <span
          className={`shrink-0 h-[22px] px-1.5 -mr-1.5 flex items-center gap-1 rounded-md border border-transparent text-[12px] tabular-nums hover:border-edge focus-within:border-indigo-500 focus-within:bg-slate-950 ${
            warn ? 'text-amber-300' : 'text-slate-100'
          }`}
        >
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label}, typed`}
            value={typed ?? shown}
            onFocus={(e) => {
              setTyped(shown);
              const el = e.currentTarget;
              requestAnimationFrame(() => el.select());
            }}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commit();
                e.currentTarget.blur();
              }
              if (e.key === 'Escape') {
                // Drops what was typed; the window stays open.
                e.stopPropagation();
                e.preventDefault();
                const el = e.currentTarget;
                setTyped(null);
                requestAnimationFrame(() => el.blur());
              }
            }}
            style={{ width: `${Math.max(2, (typed ?? shown).length)}ch` }}
            className="min-w-0 bg-transparent text-right font-medium focus:outline-none cursor-text"
          />
          {unit && <span className={warn ? 'text-amber-300/70' : 'text-slate-500'}>{unit}</span>}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--at': (value - min) / (max - min) } as React.CSSProperties}
        className="srt-slider"
      />
    </div>
  );
};

const Switch: React.FC<{ label: string; tip: string; on: boolean; onChange: (on: boolean) => void }> = ({ label, tip, on, onChange }) => (
  <button type="button" role="switch" aria-checked={on} title={tip} onClick={() => onChange(!on)} className="group h-8 w-full flex items-center justify-between gap-3 text-left cursor-default rounded-md focus-visible:outline-2 focus-visible:outline-indigo-400">
    <span className="min-w-0 truncate text-[12.5px] text-slate-300 group-hover:text-slate-100">{label}</span>
    <span className={`relative shrink-0 w-[30px] h-[18px] rounded-full transition-colors ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
      <span className={`absolute top-[3px] w-3 h-3 rounded-full bg-white shadow-sm transition-all ${on ? 'left-[15px]' : 'left-[3px]'}`} />
    </span>
  </button>
);

export const SubtitleSettings: React.FC<{
  options: SrtOptions;
  onChange: (options: SrtOptions) => void;
  onPreset: (id: string) => void;
  maxCps: number;
  onMaxCps: (cps: number) => void;
  timing: SubtitleTiming;
  onTiming: (timing: SubtitleTiming) => void;
  hasSynced: boolean;
  hasDub: boolean;
}> = ({ options, onChange, onPreset, maxCps, onMaxCps, timing, onTiming, hasSynced, hasDub }) => {
  const set = (patch: Partial<SrtOptions>) => onChange({ ...options, ...patch });
  const saved = useSavedSrtPresets();
  const [savedOpen, setSavedOpen] = useState(false);
  const mine = matchingPreset(saved, options, maxCps);
  // A preset is how subtitles are cut: a switch or the frame rate changed after it does not take its light away.
  const presetId = presetIdFor(options);
  const lines = options.maxLinesPerCue;
  const tile = (on: boolean, open = false) =>
    `h-[54px] min-w-0 flex flex-col items-center justify-center gap-1.5 rounded-[10px] border text-[11px] font-medium whitespace-nowrap transition-colors cursor-default focus-visible:outline-2 focus-visible:outline-indigo-400 ${
      on
        ? 'border-indigo-400/70 bg-indigo-500/15 text-indigo-100 [&>svg]:text-indigo-300'
        : open
          ? 'border-slate-600 bg-slate-800/70 text-slate-100 [&>svg]:text-slate-300'
          : 'border-edge bg-slate-950/40 text-slate-400 hover:border-slate-600 hover:text-slate-200 [&>svg]:text-slate-500'
    }`;

  return (
    <>
      <Part title="Preset" value={mine?.name ?? (presetId === 'custom' ? 'Custom' : undefined)}>
        <div className="grid grid-cols-3 gap-1.5">
          {SRT_PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={presetId === p.id} title={p.description} onClick={() => onPreset(p.id)} className={tile(presetId === p.id)}>
              <PresetPicture id={p.id} />
              {PRESET_LABELS[p.id] || p.name}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={savedOpen}
            aria-controls="srt-saved-presets"
            title="Your own presets: save these settings, use saved ones, share them as a file"
            onClick={() => setSavedOpen(!savedOpen)}
            className={tile(presetId === 'custom' && Boolean(mine), savedOpen)}
          >
            <Bookmark className="w-[18px] h-[22px]" />
            {saved.length ? `Saved ${saved.length}` : 'Saved'}
          </button>
        </div>
        {savedOpen && (
          <div id="srt-saved-presets" className="mt-1.5">
            <SrtPresetLibrary
              presets={saved}
              current={mine?.name}
              options={options}
              maxCps={maxCps}
              onApply={(preset) => {
                onChange({ ...DEFAULT_SRT_OPTIONS, ...preset.options });
                if (preset.maxCps !== undefined) onMaxCps(preset.maxCps);
              }}
            />
          </div>
        )}
      </Part>

      <Part title="Lines">
        <Row label="Lines per subtitle">
          <Choice label="Lines per subtitle" value={lines} onChange={(n) => onChange(withLineCount(options, n))} options={[1, 2, 3].map((n) => ({ value: n, label: String(n), tip: `Up to ${n} ${n === 1 ? 'line' : 'lines'} a subtitle` }))} />
        </Row>
        {lines > 1 && (
          <Row label="Line breaks" tip="Each clause starts a line of its own">
            <Choice
              label="Line breaks"
              value={options.fillLines !== false}
              onChange={(fillLines) => set({ fillLines })}
              options={[
                { value: true, label: `Use all ${lines}`, tip: `Each subtitle is spread over its ${lines} lines as evenly as its words allow` },
                { value: false, label: 'When full', tip: 'A new line only when the one before is full' },
              ]}
            />
          </Row>
        )}
        <Row label="Words per line">
          <div role="group" aria-label="Words per line" className="shrink-0 w-[104px] h-[30px] p-[3px] flex items-center rounded-[9px] bg-slate-950/70 border border-edge">
            {([-1, 1] as const).map((d) => {
              const next = options.maxWordsPerLine + d;
              const Icon = d < 0 ? Minus : Plus;
              return (
                <React.Fragment key={d}>
                  {d > 0 && <span className="flex-1 text-center text-[12px] font-medium text-slate-100 tabular-nums" aria-live="polite">{options.maxWordsPerLine}</span>}
                  <button
                    type="button"
                    disabled={next < 1 || next > 15}
                    onClick={() => set({ maxWordsPerLine: next })}
                    aria-label={d < 0 ? 'Fewer words per line' : 'More words per line'}
                    className="w-7 h-full grid place-items-center rounded-md text-slate-400 enabled:hover:bg-slate-700/80 enabled:hover:text-white disabled:opacity-35 cursor-default"
                  >
                    <Icon className="w-3 h-3" />
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </Row>
        <Slider id="srt-chars" label="Characters per line" tip="A hard limit. Longer lines move to the next subtitle." value={options.maxCharsPerLine} min={15} max={50} step={1} onChange={(v) => set({ maxCharsPerLine: v })} />
        <Slider
          id="srt-duration"
          label="Longest time on screen"
          tip="A subtitle that would stay longer is split. Moves with Lines per subtitle unless you set it."
          value={options.maxDurationSeconds}
          min={1}
          max={10}
          step={0.1}
          unit="s"
          onChange={(v) => set({ maxDurationSeconds: v })}
        />
        <Slider
          id="srt-cps"
          label="Reading speed limit"
          tip="Characters a second. Faster subtitles are marked when you edit them."
          value={maxCps}
          min={5}
          max={40}
          step={1}
          unit="cps"
          warn={maxCps < SLOW_CPS ? `At ${maxCps} characters a second nearly every subtitle is marked as too fast. 17 to 20 is usual.` : null}
          onChange={onMaxCps}
        />
      </Part>

      <Part title="Timing">
        <Choice
          label="Timed to"
          value={timing}
          onChange={onTiming}
          options={[
            { value: 'original', label: 'Original', tip: 'Timed to the original speech' },
            { value: 'synced', label: 'Synced dub', tip: hasSynced ? 'Where Sync placed each line: matches the synced dub exactly' : 'Available once the dub is synced', disabled: !hasSynced },
            { value: 'dubbed', label: 'The dub', tip: hasDub ? 'Timed to the dub as it was read, before Sync' : 'Available once there is a dub', disabled: !hasDub },
          ]}
          className="mb-0.5"
        />
        <Row label="Frame rate" tip="Match the video's frame rate for DaVinci and Premiere">
          <Select
            size="sm"
            value={String(options.frameRate || 0)}
            onChange={(v) => set({ frameRate: Number(v) })}
            ariaLabel="Frame rate"
            className="shrink-0 w-[104px]"
            menuWidth={260}
            options={[
              { value: '0', label: 'Off', description: 'Times to the millisecond' },
              ...SUBTITLE_FRAME_RATES.map((fps) => ({ value: String(fps), label: `${fps} fps`, description: 'Every start and end on a frame' })),
            ]}
          />
        </Row>
        <Row label="Gap between">
          <Choice
            label="Gap between subtitles"
            value={options.minGapFrames || 0}
            onChange={(n) => set({ minGapFrames: n })}
            options={[
              { value: 0, label: 'None', tip: 'Subtitles said one after another touch' },
              { value: 2, label: '2 frames', tip: 'Two frames clear between subtitles that would touch, as Netflix and broadcasters ask' },
            ]}
          />
        </Row>
      </Part>

      <Part title="Text">
        <Switch
          label="Keep punctuation"
          tip={options.includePunctuation ? 'Keeps punctuation such as । , ? !. Pause ellipses are removed.' : 'Off: no mark at all, । ॥ , ? ! “ ” … included. Marks you type by hand stay.'}
          on={options.includePunctuation}
          onChange={(includePunctuation) => set({ includePunctuation })}
        />
        <Switch label="Hide speaker names" tip="Drops “HOST:” and similar labels" on={Boolean(options.removeSpeakerLabel)} onChange={(removeSpeakerLabel) => set({ removeSpeakerLabel })} />
      </Part>
    </>
  );
};

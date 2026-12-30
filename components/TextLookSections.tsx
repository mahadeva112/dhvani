import { TextDecoSections } from './TextDecoSections';
import { useTextPart } from '../services/textPartPick';
import React, { useEffect, useRef, useState } from 'react';
import { CaseSensitive, Droplet, Layers, PenLine, Ratio, Square, SunMedium, WrapText } from 'lucide-react';
import { Select } from './Select';
import { ColorPicker } from './ColorPicker';
import { FontScriptNote, FontSelect } from './FontSelect';
import { InspectorCard, InspectorToggle } from './InspectorCard';
import { RowTail } from './RowTail';
import { WEIGHTS, type ShadeLayers, type TextShade } from '../services/textShade';
import { filled } from './rangeFill';

/*
 * The fine look of a text or a caption in the Inspector, laid out as
 * MotionCaption's (and Resolve's Text+) Inspector: folding sections with a
 * switch and ↺, rows of a label, a slider, a number you can drag or type,
 * and ↺. Text and captions share it; each passes its own font, size and
 * colour, and the layers as they look now. ↺ on a row puts that one setting
 * back as the look has it; ↺ on a section takes the section's own settings
 * away, so the text is drawn as before them.
 */

/**
 * A number you can drag, as Resolve's: drag left or right to change it (Shift
 * for fine steps), click to type, ↑ ↓ to step it while typing.
 */
export const NumBox: React.FC<{ value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; digits?: number; unit?: string; /** The box of the Inspector's keyed rows, as wide as theirs. */ row?: boolean }> = ({
  value,
  min,
  max,
  step,
  onChange,
  label,
  digits = 0,
  unit = '',
  row = false,
}) => {
  const [txt, setTxt] = useState<string | null>(null);
  const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  const fix = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const show = `${Number(value.toFixed(digits))}${unit}`;
  const commit = (t: string) => {
    const v = Number(t.replace(/[^\d.+-]/g, ''));
    if (t.trim() !== '' && Number.isFinite(v)) onChange(fix(v));
  };
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      spellCheck={false}
      value={txt ?? show}
      title="Drag to change (Shift: finer), click to type"
      className={`${row ? 'w-[58px] h-[22px] rounded-[2px] border-black bg-[#0c0d0f]' : 'w-[52px] h-6 rounded-md border-[#2a2c32] bg-[#0b0c0e]'} shrink-0 border px-1.5 text-right font-mono text-[11.5px] tabular-nums text-slate-100 focus:outline-none focus:border-violet-400/70 ${txt === null ? 'cursor-ew-resize' : 'cursor-text'}`}
      onPointerDown={(e) => {
        if (txt !== null || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, v: value, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        if (!d.moved && Math.abs(dx) < 3) return;
        d.moved = true;
        onChange(fix(d.v + dx * ((max - min) / 250) * (e.shiftKey ? 0.1 : 1)));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        if (d && !d.moved) {
          setTxt(String(Number(value.toFixed(digits))));
          const el = e.currentTarget;
          requestAnimationFrame(() => {
            el.focus();
            el.select();
          });
        }
      }}
      onChange={(e) => {
        setTxt(e.target.value);
        commit(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const v = fix(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1));
          onChange(v);
          setTxt(String(Number(v.toFixed(digits))));
        }
      }}
      onBlur={() => setTxt(null)}
    />
  );
};

/** The row's right edge, as every Inspector row's: room for ◆, then ↺, lit when the setting is changed. */
const RowReset: React.FC<{ on: boolean; onReset?: () => void; label: string }> = ({ on, onReset, label }) => (
  <RowTail label={label} changed={on} onReset={onReset} resetTip={on ? 'Back as the look has it' : 'As the look has it'} />
);

const Label: React.FC<{ children: string }> = ({ children }) => (
  <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate" title={children}>
    {children}
  </span>
);

/** Any control on one line as the sliders are: its name in the same column, the control filling the width, room for ↺. */
export const LookRow: React.FC<{ label: string; children: React.ReactNode; tip?: string }> = ({ label, children, tip }) => (
  <div className="flex items-center gap-1.5 min-w-0" title={tip}>
    <Label>{label}</Label>
    <div className="flex-1 min-w-0 flex items-center gap-1.5">{children}</div>
    <RowTail label={label} />
  </div>
);

/** A slider on one line: label, slider, a number to drag or type, ↺. `scale` turns the stored value into the shown one. */
export const LookSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  scale?: number;
  digits?: number;
  unit?: string;
  dirty?: boolean;
  onReset?: () => void;
}> = ({ label, value, min, max, step, onChange, scale = 1, digits = 0, unit = '', dirty = false, onReset }) => (
  <div className="flex items-center gap-1.5 min-w-0">
    <Label>{label}</Label>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value * scale}
      style={filled(value * scale, min, max)}
      onChange={(e) => onChange(Number(e.target.value) / scale)}
      aria-label={label}
      className="flex-1 min-w-0 accent-violet-500"
    />
    <NumBox label={`${label} value`} value={value * scale} min={min} max={max} step={step} digits={digits} unit={unit} onChange={(v) => onChange(v / scale)} />
    <RowReset on={dirty} onReset={onReset} label={label} />
  </div>
);

/** A row of choices that shares the width by how long each name is; too narrow for all, they go on to a second line and are never cut. */
export function LookChoice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  dirty = false,
  onReset,
}: {
  label: string;
  value: T;
  options: [T, React.ReactNode, string?][];
  onChange: (v: T) => void;
  dirty?: boolean;
  onReset?: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <Label>{label}</Label>
      <span role="group" aria-label={label} className="flex-1 min-w-0 flex flex-wrap rounded-lg border border-[#2a2c32] bg-[#16171b] p-0.5 text-[11px]">
        {options.map(([id, text, tip]) => (
          <button
            key={String(id)}
            type="button"
            aria-pressed={value === id}
            title={tip}
            onClick={() => onChange(id)}
            className={`flex-auto max-w-full truncate px-1 py-0.5 rounded-md cursor-default ${value === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
          >
            {text}
          </button>
        ))}
      </span>
      <RowReset on={dirty} onReset={onReset} label={label} />
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Swatches, any colour, and its hex to type. */
export const LookColor: React.FC<{ label: string; value: string; colors: string[]; onChange: (c: string) => void; dirty?: boolean; onReset?: () => void }> = ({
  label,
  value,
  colors,
  onChange,
  dirty = false,
  onReset,
}) => {
  const [txt, setTxt] = useState(value);
  useEffect(() => setTxt(value), [value]);
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <Label>{label}</Label>
      <span className="flex-1 min-w-0 flex items-center gap-1 flex-wrap" role="group" aria-label={label}>
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value.toLowerCase() === c.toLowerCase()}
            className={`w-[17px] h-[17px] rounded-full border border-white/15 cursor-default ${value.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-violet-400 ring-offset-1 ring-offset-[#0f1013]' : ''}`}
            style={{ background: c }}
          />
        ))}
        <ColorPicker look="more" value={value} onChange={onChange} label={label} rowColors={colors} size={17} />
        <input
          value={txt}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} hex`}
          title="Hex colour, like #ff8800"
          onChange={(e) => {
            setTxt(e.target.value);
            if (HEX.test(e.target.value)) onChange(e.target.value.toLowerCase());
          }}
          onBlur={() => setTxt(value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="w-[64px] h-6 rounded-md border border-[#2a2c32] bg-[#0b0c0e] px-1.5 font-mono text-[11px] text-slate-200 focus:outline-none focus:border-violet-400/70"
        />
      </span>
      <RowReset on={dirty} onReset={onReset} label={label} />
    </div>
  );
};

/** A switch on one line. */
const LookSwitch: React.FC<{ label: string; text: string; on: boolean; onChange: (on: boolean) => void; dirty?: boolean; onReset?: () => void }> = ({ label, text, on, onChange, dirty = false, onReset }) => (
  <div className="flex items-center gap-1.5 min-w-0">
    <Label>{label}</Label>
    <span className="flex-1 min-w-0 flex items-center gap-2 text-[11.5px] text-slate-400">
      <InspectorToggle label={label} on={on} onChange={onChange} />
      <span className="truncate">{text}</span>
    </span>
    <RowReset on={dirty} onReset={onReset} label={label} />
  </div>
);

const SWATCH = ['#ffffff', '#000000', '#fde047', '#f97316', '#ef4444', '#ec4899', '#a78bfa', '#38bdf8', '#22c55e'];

type LayerKey = 'gradient' | 'stroke' | 'shadow' | 'glow' | 'box';

export const TextLookSections: React.FC<{
  shade: TextShade | undefined;
  onShade: (next: TextShade | undefined) => void;
  /** The layers as they draw now, and as the look draws them without its own settings (what ↺ goes back to). */
  layers: ShadeLayers;
  baseLayers: ShadeLayers;
  /** What weight, line height and width the look has without its own settings. */
  base: { weight: number; lineHeight: number; maxWidth: number };
  font: string;
  onFont: (font: string) => void;
  sample: string;
  size: number;
  sizeRange: [number, number];
  onSize: (size: number) => void;
  sizeDirty?: boolean;
  onSizeReset?: () => void;
  /** A text with a box, shapes or a picture: their own size, and the letters and them sized together. */
  shapes?: { size: number; onSize: (size: number) => void; dirty: boolean; onReset: () => void; onAll: (size: number) => void; /** The row's name: Shape size, or Effect size when the letters' effect is all there is. */ label?: string };
  color: string;
  onColor: (color: string) => void;
  colorDirty?: boolean;
  onColorReset?: () => void;
  /** A text's effect colour (the glow, the box, the depth), under Fill. */
  accent?: { label: string; value: string; onChange: (c: string) => void };
  /** What a box can cover: a caption can also be a band across the picture. */
  boxCovers?: ('line' | 'block' | 'strip')[];
  /** Only the letters (font, size, line breaks), or only how they look (fill to decoration); both when left out. */
  only?: 'letters' | 'look';
  /** The text these are for (a text on the picture): a part of it picked on the Viewer opens its rows here. */
  partOf?: string;
}> = ({ shade, onShade, layers, baseLayers, base, font, onFont, sample, size, sizeRange, onSize, sizeDirty, onSizeReset, shapes, color, onColor, colorDirty, onColorReset, accent, boxCovers = ['line', 'block', 'strip'], partOf, only }) => {
  const pickedPart = useTextPart(partOf);
  const s = shade ?? {};
  const put = (patch: Partial<TextShade>) => {
    const next: Record<string, unknown> = { ...s, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    onShade(Object.keys(next).length ? (next as TextShade) : undefined);
  };
  const drop = (...keys: (keyof TextShade)[]) => put(Object.fromEntries(keys.map((k) => [k, undefined])) as Partial<TextShade>);
  /** A top-level setting's ↺. */
  const top = <K extends keyof TextShade>(k: K) => ({ dirty: s[k] !== undefined, onReset: () => drop(k) });
  /** Changes one setting of a layer, starting from the layer as it draws now. */
  const setLayer = <K extends LayerKey>(k: K, patch: Partial<ShadeLayers[K]>) => put({ [k]: { ...layers[k], ...patch } } as Partial<TextShade>);
  /** A layer setting's ↺: back to how the look draws it. */
  const sub = <K extends LayerKey>(k: K, f: keyof ShadeLayers[K]) => ({
    dirty: s[k] !== undefined && JSON.stringify(layers[k][f]) !== JSON.stringify(baseLayers[k][f]),
    onReset: () => setLayer(k, { [f]: baseLayers[k][f] } as Partial<ShadeLayers[K]>),
  });
  const sectionReset = (keys: (keyof TextShade)[], tip: string) => ({
    onReset: () => drop(...keys),
    resetDisabled: keys.every((k) => s[k] === undefined),
    resetTip: tip,
  });
  const L = layers;
  const weight = s.weight ?? base.weight;
  const weightName = WEIGHTS.find(([w]) => w === weight)?.[1] ?? String(weight);

  return (
    <>
      {only !== 'look' && (
      <>
      <InspectorCard icon={CaseSensitive} title="Font" value={`${font} · ${weightName}${s.italic ? ' · italic' : ''}`} {...sectionReset(['weight', 'italic', 'underline', 'textCase', 'align'], 'Weight, style, case and alignment as the look has them')}>
        <div className="flex items-center gap-1.5 min-w-0">
          <Label>Family</Label>
          <span className="flex-1 min-w-0">
            <FontSelect value={font} onChange={onFont} ariaLabel="Font" className="w-full" sample={sample} />
          </span>
          <span className="w-4 shrink-0" />
        </div>
        <FontScriptNote font={font} sample={sample} />
        <div className="flex items-center gap-1.5 min-w-0">
          <Label>Weight</Label>
          <span className="flex-1 min-w-0">
            <Select
              value={String(weight)}
              onChange={(v) => put({ weight: Number(v) })}
              options={WEIGHTS.map(([w, name]) => ({ value: String(w), label: name, hint: String(w) }))}
              ariaLabel="Weight"
              className="w-full"
            />
          </span>
          <RowReset on={s.weight !== undefined} onReset={() => drop('weight')} label="Weight" />
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <Label>Style</Label>
          <span className="flex-1 min-w-0 flex items-center gap-1.5">
            {(
              [
                ['italic', <i key="i">Italic</i>],
                ['underline', <u key="u">Underline</u>],
              ] as const
            ).map(([k, text]) => (
              <button
                key={k}
                type="button"
                aria-pressed={Boolean(s[k])}
                onClick={() => put({ [k]: s[k] ? undefined : true })}
                className={`h-6 px-2.5 rounded-md border text-[11.5px] cursor-default ${s[k] ? 'border-violet-400/60 bg-violet-500/15 text-violet-100' : 'border-[#2a2c32] bg-[#16171b] text-slate-400 hover:text-slate-200'}`}
              >
                {text}
              </button>
            ))}
          </span>
          <span className="w-4 shrink-0" />
        </div>
        <LookChoice
          label="Case"
          value={s.textCase ?? 'as'}
          options={[
            ['as', 'As typed'],
            ['upper', 'AA', 'All capitals'],
            ['lower', 'aa', 'All small'],
            ['title', 'Aa', 'Each word starts with a capital'],
          ]}
          onChange={(textCase) => put({ textCase: textCase === 'as' ? undefined : textCase })}
          {...top('textCase')}
        />
        <LookChoice
          label="Align"
          value={s.align ?? 'center'}
          options={[
            ['left', 'Left'],
            ['center', 'Centre'],
            ['right', 'Right'],
          ]}
          onChange={(align) => put({ align: align === 'center' ? undefined : align })}
          {...top('align')}
        />
      </InspectorCard>

      <InspectorCard icon={Ratio} title="Size and spacing" value={`${size.toFixed(1)} % · line ${(s.lineHeight ?? base.lineHeight).toFixed(2)}`} {...sectionReset(['tracking', 'lineHeight', 'wordSpacing'], 'Spacing as the look has it')}>
        <LookSlider label={shapes ? 'Text size' : 'Size'} value={size} min={sizeRange[0]} max={sizeRange[1]} step={0.1} digits={1} onChange={onSize} dirty={sizeDirty} onReset={onSizeReset} />
        {shapes && (
          <>
            <LookSlider label={shapes.label ?? 'Shape size'} value={shapes.size} min={1} max={60} step={0.1} digits={1} onChange={shapes.onSize} dirty={shapes.dirty} onReset={shapes.onReset} />
            <LookSlider label="All" value={size} min={sizeRange[0]} max={sizeRange[1]} step={0.1} digits={1} onChange={shapes.onAll} />
          </>
        )}
        <LookSlider label="Letter space" value={s.tracking ?? 0} min={-10} max={60} step={1} scale={100} onChange={(tracking) => put({ tracking })} {...top('tracking')} />
        <LookSlider label="Line height" value={s.lineHeight ?? base.lineHeight} min={0.6} max={2.5} step={0.05} digits={2} onChange={(lineHeight) => put({ lineHeight })} {...top('lineHeight')} />
        <LookSlider label="Word space" value={s.wordSpacing ?? 0} min={-30} max={150} step={1} scale={100} onChange={(wordSpacing) => put({ wordSpacing })} {...top('wordSpacing')} />
      </InspectorCard>

      <InspectorCard
        icon={WrapText}
        title="Line breaks"
        value={{ keep: 'as typed', '1': 'one line', '2': 'up to two', auto: 'as needed' }[s.lines ?? 'keep']}
        {...sectionReset(['lines', 'maxWidth'], 'Line breaks as typed')}
      >
        <LookChoice
          label="Lines"
          value={s.lines ?? 'keep'}
          options={[
            ['keep', 'Keep', 'The line breaks as typed'],
            ['1', '1', 'Never break the line'],
            ['2', '2 even', 'Up to two lines of about the same width'],
            ['auto', 'Auto', 'As many lines as the width needs'],
          ]}
          onChange={(lines) => put({ lines: lines === 'keep' ? undefined : lines })}
          {...top('lines')}
        />
        <LookSlider label="Max width" value={s.maxWidth ?? base.maxWidth} min={20} max={100} step={1} scale={100} unit=" %" onChange={(maxWidth) => put({ maxWidth })} {...top('maxWidth')} />
      </InspectorCard>

      </>
      )}

      {only !== 'letters' && (
      <>
      <InspectorCard icon={Droplet} title="Fill" value={L.gradient.on ? 'gradient' : color} {...sectionReset(['opacity', 'gradient'], 'Opacity and gradient as the look has them')}>
        <LookColor label="Colour" value={color} colors={SWATCH} onChange={onColor} dirty={colorDirty} onReset={onColorReset} />
        {accent && <LookColor label={accent.label} value={accent.value} colors={['#7c3aed', '#d946ef', '#0ea5e9', '#b45309', '#000000', '#ffffff']} onChange={accent.onChange} />}
        <LookSlider label="Opacity" value={s.opacity ?? 1} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => put({ opacity: opacity >= 1 ? undefined : opacity })} {...top('opacity')} />
        <LookSwitch label="Gradient" text="To a second colour" on={L.gradient.on} onChange={(on) => setLayer('gradient', { on })} {...sub('gradient', 'on')} />
        {L.gradient.on && (
          <>
            <LookColor label="To colour" value={L.gradient.color} colors={SWATCH} onChange={(c) => setLayer('gradient', { color: c })} {...sub('gradient', 'color')} />
            <LookSlider label="Angle" value={L.gradient.angle} min={0} max={360} step={5} unit="°" onChange={(angle) => setLayer('gradient', { angle })} {...sub('gradient', 'angle')} />
          </>
        )}
      </InspectorCard>

      <InspectorCard icon={PenLine} title="Stroke" value={L.stroke.on ? `${Math.round(L.stroke.width * 100)}${L.stroke.second ? ' + 2nd' : ''}` : 'off'} on={L.stroke.on} onToggle={(on) => setLayer('stroke', { on })} {...sectionReset(['stroke'], 'The stroke as the look has it')}>
        <LookSlider label="Width" value={L.stroke.width} min={1} max={40} step={0.5} scale={100} digits={1} onChange={(width) => setLayer('stroke', { width })} {...sub('stroke', 'width')} />
        <LookColor label="Colour" value={L.stroke.color} colors={SWATCH} onChange={(c) => setLayer('stroke', { color: c })} {...sub('stroke', 'color')} />
        <LookSwitch label="Outside only" text="Letters keep their weight" on={L.stroke.outside} onChange={(outside) => setLayer('stroke', { outside })} {...sub('stroke', 'outside')} />
        <LookSlider label="Opacity" value={L.stroke.opacity} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => setLayer('stroke', { opacity })} {...sub('stroke', 'opacity')} />
        <LookSlider label="Softness" value={L.stroke.soft} min={0} max={100} step={1} scale={100} onChange={(soft) => setLayer('stroke', { soft })} {...sub('stroke', 'soft')} />
        <LookSwitch label="Second line" text="Round the first" on={L.stroke.second} onChange={(second) => setLayer('stroke', { second })} {...sub('stroke', 'second')} />
        {L.stroke.second && (
          <>
            <LookSlider label="Width 2" value={L.stroke.width2} min={1} max={40} step={0.5} scale={100} digits={1} onChange={(width2) => setLayer('stroke', { width2 })} {...sub('stroke', 'width2')} />
            <LookColor label="Colour 2" value={L.stroke.color2} colors={SWATCH} onChange={(c) => setLayer('stroke', { color2: c })} {...sub('stroke', 'color2')} />
          </>
        )}
      </InspectorCard>

      <InspectorCard icon={Layers} title="Shadow" value={L.shadow.on ? `blur ${Math.round(L.shadow.blur * 100)} · ${Math.round(L.shadow.opacity * 100)} %` : 'off'} on={L.shadow.on} onToggle={(on) => setLayer('shadow', { on })} {...sectionReset(['shadow'], 'The shadow as the look has it')}>
        <LookSlider label="Blur" value={L.shadow.blur} min={0} max={150} step={1} scale={100} onChange={(blur) => setLayer('shadow', { blur })} {...sub('shadow', 'blur')} />
        <LookSlider label="Distance" value={L.shadow.distance} min={0} max={60} step={0.5} scale={100} digits={1} onChange={(distance) => setLayer('shadow', { distance })} {...sub('shadow', 'distance')} />
        <LookSlider label="Angle" value={L.shadow.angle} min={0} max={360} step={5} unit="°" onChange={(angle) => setLayer('shadow', { angle })} {...sub('shadow', 'angle')} />
        <LookSlider label="Opacity" value={L.shadow.opacity} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => setLayer('shadow', { opacity })} {...sub('shadow', 'opacity')} />
        <LookColor label="Colour" value={L.shadow.color} colors={SWATCH} onChange={(c) => setLayer('shadow', { color: c })} {...sub('shadow', 'color')} />
      </InspectorCard>

      <InspectorCard icon={SunMedium} title="Glow" value={L.glow.on ? `${Math.round(L.glow.size * 100)} · ${Math.round(L.glow.strength * 100)} %` : 'off'} on={L.glow.on} onToggle={(on) => setLayer('glow', { on })} {...sectionReset(['glow'], 'The glow as the look has it')}>
        <LookSlider label="Size" value={L.glow.size} min={2} max={200} step={1} scale={100} onChange={(size) => setLayer('glow', { size })} {...sub('glow', 'size')} />
        <LookSlider label="Strength" value={L.glow.strength} min={0} max={100} step={1} scale={100} unit=" %" onChange={(strength) => setLayer('glow', { strength })} {...sub('glow', 'strength')} />
        <LookColor label="Colour" value={L.glow.color} colors={SWATCH} onChange={(c) => setLayer('glow', { color: c })} {...sub('glow', 'color')} />
      </InspectorCard>

      <InspectorCard
        icon={Square}
        title="Box behind text"
        focusKey={pickedPart?.part === 'box' ? pickedPart.n : 0}
        value={L.box.on ? { line: 'each line', block: 'whole text', strip: 'full width' }[L.box.cover] : 'off'}
        on={L.box.on}
        onToggle={(on) => setLayer('box', { on })}
        {...sectionReset(['box'], 'The box as the look has it')}
      >
        <LookColor label="Colour" value={L.box.color} colors={['#000000', '#111827', '#ffffff', '#b91c1c', '#1d4ed8', '#fde047']} onChange={(c) => setLayer('box', { color: c })} {...sub('box', 'color')} />
        <LookSlider label="Opacity" value={L.box.opacity} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => setLayer('box', { opacity })} {...sub('box', 'opacity')} />
        <LookChoice
          label="Covers"
          value={L.box.cover}
          options={(
            [
              ['line', 'Each line', 'One box round each line'],
              ['block', 'Whole text', 'One box round all the lines'],
              ['strip', 'Full width', 'A band across the whole picture'],
            ] as ['line' | 'block' | 'strip', string, string][]
          ).filter(([id]) => boxCovers.includes(id))}
          onChange={(cover) => setLayer('box', { cover })}
          {...sub('box', 'cover')}
        />
        {L.box.cover !== 'strip' && <LookSlider label="Corners" value={L.box.round} min={0} max={100} step={1} scale={100} onChange={(round) => setLayer('box', { round })} {...sub('box', 'round')} />}
        {L.box.cover !== 'strip' && <LookSlider label="Side room" value={L.box.padX} min={-20} max={200} step={1} scale={100} onChange={(padX) => setLayer('box', { padX })} {...sub('box', 'padX')} />}
        <LookSlider label="Height" value={L.box.padY} min={-20} max={150} step={1} scale={100} onChange={(padY) => setLayer('box', { padY })} {...sub('box', 'padY')} />
        <LookSlider label="Border" value={L.box.border} min={0} max={20} step={0.5} scale={100} digits={1} onChange={(border) => setLayer('box', { border })} {...sub('box', 'border')} />
        {L.box.border > 0 && <LookColor label="Border colour" value={L.box.borderColor} colors={SWATCH} onChange={(c) => setLayer('box', { borderColor: c })} {...sub('box', 'borderColor')} />}
      </InspectorCard>

      <TextDecoSections shade={s} put={put} color={color} partOf={partOf} />
      </>
      )}
    </>
  );
};

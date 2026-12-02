import React, { useEffect, useRef } from 'react';
import { CaseSensitive, Clock, Copy, MapPin, Minus, Plus, Trash2, Type, Waves } from 'lucide-react';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Segmented, Swatches } from './InspectorCard';
import { Select } from './Select';
import { CAPTION_FONTS } from '../services/captionStyle';
import { TEXT_EFFECTS, TEXT_INS, drawTextItem, newTextItem, type TextItem } from '../services/textOverlay';

/*
 * Video edit's Text tab: titles, names and words of its own over the picture,
 * each with an effect, a place and its own coming in and going. The effect
 * tiles are drawn with the same drawing as the preview and the MP4.
 */

/** 62.5 -> "1:02.5" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** One frame at 25 fps. */
const FRAME = 0.04;

const EffectTile: React.FC<{ effect: TextItem['effect']; label: string; on: boolean; onPick: () => void; color: string; accent: string; font: string }> = ({
  effect,
  label,
  on,
  onPick,
  color,
  accent,
  font,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = 120 * ratio;
    canvas.height = 48 * ratio;
    // A plain dark card, a little lighter at the top: the effect alone, crisp.
    const g = ctx.createRadialGradient(canvas.width / 2, 0, 0, canvas.width / 2, 0, canvas.width * 1.1);
    g.addColorStop(0, '#2a2c33');
    g.addColorStop(0.6, '#17181c');
    g.addColorStop(1, '#121316');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawTextItem(
      ctx,
      { ...newTextItem(0, 3, 'tile'), text: 'Aa ध्या', effect, color, accent, font, size: 40, x: 0.5, y: 0.52, animIn: 'none', animOut: 'none' },
      canvas.width,
      canvas.height
    );
  }, [effect, color, accent, font]);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      className={`rounded-lg border overflow-hidden text-left cursor-default ${on ? 'border-violet-400 ring-2 ring-violet-400/40' : 'border-edge hover:border-slate-500'}`}
    >
      <canvas ref={ref} className="block w-full h-[48px]" aria-hidden="true" />
      <span className={`block py-1 text-center text-[10.5px] bg-[#121316] ${on ? 'text-violet-100' : 'text-slate-400'}`}>{label}</span>
    </button>
  );
};


export const TextPanel: React.FC<{
  texts: TextItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (texts: TextItem[]) => void;
  playhead: number;
  total: number;
  onSeek: (t: number) => void;
}> = ({ texts, selectedId, onSelect, onChange, playhead, total, onSeek }) => {
  const item = texts.find((t) => t.id === selectedId) ?? null;
  const update = (patch: Partial<TextItem>) => item && onChange(texts.map((t) => (t.id === item.id ? { ...t, ...patch } : t)));
  const add = () => {
    const made = newTextItem(playhead, total);
    onChange([...texts, made].sort((a, b) => a.start - b.start));
    onSelect(made.id);
  };
  const nudgeTime = (edge: 'start' | 'end', delta: number) => {
    if (!item) return;
    if (edge === 'start') update({ start: Math.max(0, Math.min(item.end - 0.2, item.start + delta)) });
    else update({ end: Math.min(total || Infinity, Math.max(item.start + 0.2, item.end + delta)) });
  };

  const timeBox = (edge: 'start' | 'end') =>
    item && (
      <div className="rounded-lg border border-edge bg-[#16171b] p-2 flex flex-col gap-1">
        <span className="text-[10.5px] text-slate-500">{edge === 'start' ? 'Shows from' : 'Until'}</span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => nudgeTime(edge, -FRAME)}
            title="One frame earlier"
            aria-label={`${edge === 'start' ? 'Show' : 'End'} one frame earlier`}
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-default"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="flex-1 text-center font-mono text-[12.5px] tabular-nums text-slate-100">{clock(item[edge])}</span>
          <button
            type="button"
            onClick={() => nudgeTime(edge, FRAME)}
            title="One frame later"
            aria-label={`${edge === 'start' ? 'Show' : 'End'} one frame later`}
            className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 flex items-center justify-center cursor-default"
          >
            <Plus className="w-3 h-3" />
          </button>
        </span>
        <button type="button" onClick={() => nudgeTime(edge, playhead - item[edge])} className="text-[11px] text-violet-300 hover:text-violet-200 cursor-default">
          To the playhead
        </button>
      </div>
    );
  const inLabel = item ? TEXT_INS.find((m) => m.id === item.animIn)?.label ?? '' : '';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 pr-0.5 [&>*]:shrink-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={add}
          title="Add a text at the playhead"
          className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default"
        >
          <Plus className="w-4 h-4" /> Add text
        </button>
        <span className="text-[11px] text-slate-500">
          at the playhead <span className="font-mono text-slate-300">{clock(playhead)}</span>
        </span>
      </div>

      {texts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-5 text-center flex flex-col items-center gap-2">
          <Type className="w-5 h-5 text-slate-500" aria-hidden="true" />
          <span className="text-[12.5px] text-slate-300">No text yet</span>
          <span className="text-[11.5px] text-slate-500">Titles, names and words of your own, over the picture in the preview and the MP4. Move the playhead where one should appear, then Add text.</span>
        </div>
      ) : (
        <ul className="rounded-xl border border-edge bg-[#0f1013] overflow-hidden">
          {texts.map((t, n) => {
            const on = t.id === selectedId;
            return (
              <li key={t.id} className={`group relative ${n ? 'border-t border-edge' : ''}`}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(t.id);
                    onSeek(t.start);
                  }}
                  className={`w-full flex items-center gap-3 px-3 h-11 text-left text-[12px] cursor-default ${on ? 'bg-fuchsia-500/10' : 'hover:bg-slate-800/50'}`}
                >
                  <span className={`w-1 self-stretch my-2 rounded-full ${on ? 'bg-fuchsia-400' : 'bg-fuchsia-400/30'}`} />
                  <span className={`flex-1 min-w-0 truncate ${on ? 'text-white' : 'text-slate-300'}`}>{t.text || 'Empty'}</span>
                  <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#16171b] text-slate-400">{TEXT_EFFECTS.find((e) => e.id === t.effect)?.label}</span>
                  <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                    {clock(t.start)} – {clock(t.end)}
                  </span>
                  <span className="w-7 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(texts.filter((x) => x.id !== t.id));
                    if (t.id === selectedId) onSelect(null);
                  }}
                  aria-label={`Delete ${t.text || 'this text'}`}
                  title="Delete this text (or pick it and press Delete)"
                  className={`absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-rose-300 hover:bg-slate-800 cursor-default ${on ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {item && (
        <>
          <div className="rounded-xl border border-fuchsia-400/30 p-3 flex flex-col gap-3 bg-[linear-gradient(180deg,rgba(217,70,239,.08),#0f1013_50%)]">
            <textarea
              value={item.text}
              onChange={(e) => update({ text: e.target.value })}
              rows={2}
              aria-label="The text"
              className="w-full resize-none rounded-lg border border-edge bg-[#0b0c0e] px-3 py-2 text-[14.5px] text-white focus:outline-none focus:border-violet-400/60"
            />
            <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Effect</span>
            <div className="grid grid-cols-4 gap-2">
              {TEXT_EFFECTS.map((e) => (
                <EffectTile
                  key={e.id}
                  effect={e.id}
                  label={e.label}
                  on={item.effect === e.id}
                  color={e.color}
                  accent={e.accent}
                  font={item.font}
                  onPick={() => update({ effect: e.id, color: e.color, accent: e.accent })}
                />
              ))}
            </div>
          </div>

          <InspectorCard icon={CaseSensitive} title="Font and colour" value={`${item.font} · ${item.bold ? 'bold' : 'regular'} · ${item.size.toFixed(1)} %`}>
            <InspectorRow label="Font">
              <Select value={item.font} onChange={(font) => update({ font })} ariaLabel="Text font" size="sm" className="w-[210px]" options={CAPTION_FONTS.map((f) => ({ value: f, label: f }))} />
            </InspectorRow>
            <InspectorRow label="Bold">
              <InspectorToggle label="Bold" on={item.bold} onChange={(bold) => update({ bold })} />
            </InspectorRow>
            <InspectorRange label="Size" value={item.size} min={2} max={24} step={0.5} shown={`${item.size.toFixed(1)} %`} onChange={(size) => update({ size })} />
            <InspectorRow label="Colour">
              <Swatches label="Text colour" value={item.color} colors={['#ffffff', '#fde047', '#f472b6', '#38bdf8', '#111111']} onChange={(color) => update({ color })} />
            </InspectorRow>
            <InspectorRow label="Effect colour">
              <Swatches label="Effect colour" value={item.accent} colors={['#7c3aed', '#d946ef', '#0ea5e9', '#b45309', '#000000']} onChange={(accent) => update({ accent })} />
            </InspectorRow>
          </InspectorCard>

          <InspectorCard icon={MapPin} title="Place" value={`${Math.round(item.x * 100)} % across · ${Math.round(item.y * 100)} % down`}>
            <div className="flex gap-3 items-center">
              <div className="grid grid-cols-3 gap-1 p-1.5 rounded-lg bg-[#16171b] border border-edge shrink-0" role="group" aria-label="Quick place">
                {[0.15, 0.5, 0.85].flatMap((y) =>
                  [0.2, 0.5, 0.8].map((x) => {
                    const on = Math.abs(item.x - x) < 0.02 && Math.abs(item.y - y) < 0.02;
                    return (
                      <button
                        key={`${x}-${y}`}
                        type="button"
                        onClick={() => update({ x, y })}
                        aria-label={`Place at ${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down`}
                        className={`w-7 h-[18px] rounded-sm cursor-default ${on ? 'bg-violet-400' : 'bg-slate-700 hover:bg-slate-600'}`}
                      />
                    );
                  })
                )}
              </div>
              <div className="flex-1 flex flex-col gap-2">
                <InspectorRange label="Across" value={item.x} min={0} max={1} step={0.005} shown={`${Math.round(item.x * 100)} %`} onChange={(x) => update({ x })} />
                <InspectorRange label="Down" value={item.y} min={0} max={1} step={0.005} shown={`${Math.round(item.y * 100)} %`} onChange={(y) => update({ y })} />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">Or drag the text on the picture.</p>
          </InspectorCard>

          <InspectorCard icon={Waves} title="Coming in and going" value={`${inLabel} · ${item.animOut === 'fade' ? 'fades out' : 'goes at once'}`}>
            <div className="grid grid-cols-5 gap-1.5">
              {TEXT_INS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={item.animIn === m.id}
                  onClick={() => update({ animIn: m.id })}
                  className={`rounded-lg border py-2 flex flex-col items-center gap-0.5 text-[10.5px] cursor-default ${
                    item.animIn === m.id ? 'border-violet-400/70 bg-violet-500/15 text-violet-100' : 'border-edge bg-[#121316] text-slate-400 hover:border-slate-500'
                  }`}
                >
                  <b className={`text-[12px] motion-tile motion-${m.id === 'typewriter' ? 'words' : m.id}`}>Aa</b>
                  {m.label}
                </button>
              ))}
            </div>
            <InspectorRow label="Going">
              <Segmented
                label="Going"
                value={item.animOut}
                options={[
                  ['none', 'At once'],
                  ['fade', 'Fade out'],
                ]}
                onChange={(animOut) => update({ animOut })}
              />
            </InspectorRow>
            {(item.animIn !== 'none' || item.animOut === 'fade') && (
              <InspectorRange label="Takes" value={item.animSeconds} min={0.1} max={1.5} step={0.05} shown={`${item.animSeconds.toFixed(2)} s`} onChange={(animSeconds) => update({ animSeconds })} />
            )}
          </InspectorCard>

          <InspectorCard icon={Clock} title="When" value={`${clock(item.start)} – ${clock(item.end)}`}>
            <div className="grid grid-cols-2 gap-2">
              {timeBox('start')}
              {timeBox('end')}
            </div>
          </InspectorCard>

          <div className="flex gap-2 pb-2">
            <button
              type="button"
              onClick={() => {
                const copy = { ...item, id: `${item.id}c${Date.now().toString(36)}`, start: item.end, end: item.end + (item.end - item.start) };
                onChange([...texts, copy].sort((a, b) => a.start - b.start));
                onSelect(copy.id);
              }}
              className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-slate-200 hover:border-slate-500 flex items-center gap-1.5 cursor-default"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate after
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => {
                onChange(texts.filter((t) => t.id !== item.id));
                onSelect(null);
              }}
              title="Delete this text (Delete key)"
              className="h-8 px-3 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[12px] text-rose-300 hover:border-rose-400/60 hover:text-rose-200 flex items-center gap-1.5 cursor-default"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        </>
      )}
    </div>
  );
};

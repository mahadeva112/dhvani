import React, { useMemo, useState } from 'react';
import { ListOrdered } from 'lucide-react';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Swatches } from './InspectorCard';
import { FontSelect } from './FontSelect';
import { Select } from './Select';
import { FONT_KINDS, faceFor, type FontKind } from '../services/fontKinds';
import { TEXT_INS, textKeyAt, textKinetic, type TextIn, type TextItem, type TextKey, type TextWordLook, type WordKeyParam, type WordKeys } from '../services/textOverlay';
import { KeyedRange, type KeyControl } from './KeyedRange';

/** A word's keyframe rows: what each moves, its range and how it reads. */
const WORD_ROWS: { p: WordKeyParam; label: string; min: number; max: number; step: number; base: number; shown: (v: number) => string }[] = [
  { p: 'dx', label: 'Across', min: -6, max: 6, step: 0.02, base: 0, shown: (v) => `${v.toFixed(2)} em` },
  { p: 'dy', label: 'Down', min: -6, max: 6, step: 0.02, base: 0, shown: (v) => `${v.toFixed(2)} em` },
  { p: 'scale', label: 'Size', min: 0, max: 4, step: 0.01, base: 1, shown: (v) => `${Math.round(v * 100)} %` },
  { p: 'rotation', label: 'Turn', min: -360, max: 360, step: 1, base: 0, shown: (v) => `${Math.round(v)}°` },
  { p: 'opacity', label: 'Shows', min: 0, max: 1, step: 0.01, base: 1, shown: (v) => `${Math.round(v * 100)} %` },
  { p: 'blur', label: 'Softness', min: 0, max: 1, step: 0.01, base: 0, shown: (v) => `${Math.round(v * 100)} %` },
  { p: 'glow', label: 'Glow', min: 0, max: 3, step: 0.05, base: 0, shown: (v) => `${Math.round(v * 100)} %` },
];

/** Keys with `p` set to `v` at `t` (one there already changes); null takes the one there away. */
const setWordKey = (keys: WordKeys | undefined, p: WordKeyParam, t: number, v: number | null): WordKeys | undefined => {
  const list = (keys?.[p] ?? []).filter((k) => Math.abs(k.t - t) > 0.02);
  const next: TextKey[] = v === null ? list : [...list, { t, v, e: 'inOut' as const }].sort((a, b) => a.t - b.t);
  const out = { ...(keys ?? {}), [p]: next.length ? next : undefined };
  for (const k of Object.keys(out) as WordKeyParam[]) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : undefined;
};

const COLORS = ['#ffffff', '#ffd60a', '#ff9a3c', '#ff4d6d', '#4cc9f0', '#80ed99', '#111111'];
const GLOWS = ['#ffffff', '#ff7a1a', '#ffd60a', '#4cc9f0', '#f72585'];

/**
 * A text's words, each with a look and a time of its own (kinetic type): pick
 * a word, give it a face (by kind, in a font that draws its letters), slant,
 * weight, width, size, colour and glow, and when and how it comes in. "One by
 * one" spreads the words over the first part of the text; "All at once" takes
 * the timing away. Keyframes of a word (set by AI apps) are kept and counted.
 */
export const WordMotionCard: React.FC<{
  item: TextItem;
  /** Seconds into the text where the playhead is (for "At playhead"). */
  at: number;
  onChange: (words: TextItem['words']) => void;
  /** Moves the playhead (‹ › between a word's keyframes), timeline seconds. */
  onSeek?: (t: number) => void;
}> = ({ item, at, onChange, onSeek }) => {
  const words = useMemo(() => item.text.split(/\s+/).filter(Boolean), [item.text]);
  const [picked, setPicked] = useState(0);
  const index = Math.min(picked, Math.max(0, words.length - 1));
  const looks = item.words ?? {};
  const look: TextWordLook = looks[String(index)] ?? {};
  const set = (patch: Partial<TextWordLook>) => {
    const next: TextWordLook = { ...look, ...patch };
    for (const k of Object.keys(next) as (keyof TextWordLook)[]) if (next[k] === undefined) delete next[k];
    const all = { ...looks, [String(index)]: next };
    if (!Object.keys(next).length) delete all[String(index)];
    onChange(Object.keys(all).length ? all : undefined);
  };
  const length = item.end - item.start;
  const timed = textKinetic(item);
  const moves = Object.values(looks).filter((l) => l.keys).length;
  const spread = () => {
    // Over the first 70 % of the text, by each word's length, so the last word still has time to be read.
    const total = words.reduce((n, w) => n + [...w].length, 0) || 1;
    let t = 0;
    const all: Record<string, TextWordLook> = { ...looks };
    words.forEach((w, n) => {
      all[String(n)] = { ...(all[String(n)] ?? {}), at: Math.round(t * 1000) / 1000, in: all[String(n)]?.in ?? 'blurrise', inSeconds: all[String(n)]?.inSeconds ?? 0.22 };
      t += (length * 0.7 * [...w].length) / total;
    });
    onChange(all);
  };
  const together = () => {
    const all: Record<string, TextWordLook> = {};
    for (const [k, l] of Object.entries(looks)) {
      const { at: _at, in: _in, inSeconds: _s, keys: _k, ...rest } = l;
      if (Object.keys(rest).length) all[k] = rest;
    }
    onChange(Object.keys(all).length ? all : undefined);
  };
  const kindOf = (kind: FontKind) => {
    const face = faceFor(kind, words[index] ?? item.text);
    set({ font: face.font, italic: face.italic, weight: face.weight, wide: face.wide });
  };
  if (!words.length) return null;
  return (
    <InspectorCard
      icon={ListOrdered}
      title="Word by word"
      value={timed ? `${words.length} words come in one at a time${moves ? ` · ${moves} with moves` : ''}` : Object.keys(looks).length ? `${Object.keys(looks).length} words with their own look` : 'all alike'}
      onReset={() => onChange(undefined)}
      resetDisabled={!Object.keys(looks).length}
      resetTip="Every word as the text"
    >
      <div className="flex flex-wrap gap-1">
        {words.map((w, n) => (
          <button
            key={`${n}-${w}`}
            type="button"
            onClick={() => setPicked(n)}
            title={looks[String(n)]?.at !== undefined ? `Comes in ${looks[String(n)]!.at!.toFixed(2)} s after the text starts` : 'Comes in with the text'}
            className={`h-7 px-2 rounded-md border text-[12px] cursor-default max-w-[140px] truncate ${n === index ? 'border-violet-400 bg-violet-500/20 text-white' : looks[String(n)] ? 'border-violet-400/40 text-violet-100' : 'border-edge text-slate-300 hover:bg-white/5'}`}
          >
            {w}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={spread} title="Each word comes in after the one before, over the first part of the text" className="h-7 px-2.5 rounded-lg border border-violet-400/60 text-[11.5px] text-violet-100 hover:bg-violet-500/15 cursor-default">
          One by one
        </button>
        <button type="button" onClick={together} disabled={!timed} title="Every word shows with the text again (their looks stay)" className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-default">
          All at once
        </button>
      </div>

      <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">“{words[index]}”: face</span>
      <div className="grid grid-cols-3 gap-1">
        {FONT_KINDS.map((k) => (
          <button key={k.id} type="button" onClick={() => kindOf(k.id)} title={`${k.hint} In ${faceFor(k.id, words[index]).font} here.`} className="h-7 px-1.5 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 truncate cursor-default">
            {k.label}
          </button>
        ))}
      </div>
      <InspectorRow label="Font">
        <FontSelect value={look.font ?? ''} onChange={(font) => set({ font: font || undefined })} ariaLabel={`Font of “${words[index]}”`} sample={words[index]} className="flex-1 min-w-0" />
      </InspectorRow>
      <InspectorRow label="Slanted">
        <InspectorToggle on={Boolean(look.italic)} onChange={(italic) => set({ italic: italic || undefined })} label="Slanted" />
      </InspectorRow>
      <InspectorRange label="Weight" value={look.weight ?? 800} min={100} max={900} step={100} shown={look.weight ? String(look.weight) : '—'} onChange={(weight) => set({ weight })} />
      <InspectorRange label="Width" value={look.wide ?? 1} min={0.5} max={1.5} step={0.01} shown={`${Math.round((look.wide ?? 1) * 100)} %`} onChange={(wide) => set({ wide: Math.abs(wide - 1) < 0.005 ? undefined : wide })} def={1} />
      <InspectorRange label="Size" value={look.scale ?? 1} min={0.3} max={3} step={0.05} shown={`${Math.round((look.scale ?? 1) * 100)} %`} onChange={(scale) => set({ scale: Math.abs(scale - 1) < 0.005 ? undefined : scale })} def={1} />
      <InspectorRow label="Colour">
        <Swatches label="Colour" value={look.color ?? item.color} colors={COLORS} onChange={(color) => set({ color: color === item.color ? undefined : color })} />
      </InspectorRow>
      <InspectorRow label={look.glow ? 'Glow (click again: none)' : 'Glow'}>
        <Swatches label="Glow" value={look.glow ?? ''} colors={GLOWS} onChange={(glow) => set({ glow: glow === look.glow ? undefined : glow })} />
      </InspectorRow>
      {look.glow && <InspectorRange label="Glow size" value={look.glowSize ?? 0.6} min={0.1} max={2} step={0.05} shown={`${Math.round((look.glowSize ?? 0.6) * 100)} %`} onChange={(glowSize) => set({ glowSize })} def={0.6} />}

      <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Comes in</span>
      <InspectorRow label="At">
        <div className="flex items-center gap-2 min-w-0">
          <input
            type="number"
            min={0}
            max={length}
            step={0.05}
            value={look.at ?? ''}
            placeholder="with the text"
            onChange={(e) => set({ at: e.target.value === '' ? undefined : Math.max(0, Math.min(length, Number(e.target.value))) })}
            aria-label={`When “${words[index]}” comes in, seconds after the text starts`}
            className="w-[92px] h-7 rounded-md border border-edge bg-[#0b0c0e] px-2 text-[12px] text-white focus:outline-none focus:border-violet-400/60"
          />
          <button type="button" onClick={() => set({ at: Math.round(Math.max(0, Math.min(length, at)) * 1000) / 1000 })} className="h-7 px-2 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 cursor-default">
            At playhead
          </button>
        </div>
      </InspectorRow>
      <InspectorRow label="How">
        <Select
          size="sm"
          value={look.in ?? 'none'}
          onChange={(v) => set({ in: v === 'none' ? undefined : (v as TextIn) })}
          options={TEXT_INS.map((m) => ({ value: m.id, label: m.id === 'none' ? 'As it is' : m.label, group: m.family }))}
          ariaLabel={`How “${words[index]}” comes in`}
        />
      </InspectorRow>
      {look.in && look.in !== 'none' && (
        <InspectorRange label="Takes" value={look.inSeconds ?? 0.25} min={0.05} max={1.5} step={0.01} shown={`${(look.inSeconds ?? 0.25).toFixed(2)} s`} onChange={(inSeconds) => set({ inSeconds })} def={0.25} />
      )}
      <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Its own keyframes</span>
      {(() => {
        // Seconds from when this word comes in: where the playhead is on its own clock.
        const wt = Math.round(Math.max(0, at - (look.at ?? 0)) * 1000) / 1000;
        return WORD_ROWS.map((r) => {
          const list = look.keys?.[r.p] ?? [];
          const here = list.find((k) => Math.abs(k.t - wt) <= 0.02);
          const value = textKeyAt(list.length ? list : undefined, wt, r.base);
          const before = [...list].reverse().find((k) => k.t < wt - 0.02);
          const after = list.find((k) => k.t > wt + 0.02);
          const keyed: KeyControl = {
            state: list.length === 0 ? 'none' : here ? 'on' : 'off',
            onToggle: () => set({ keys: setWordKey(look.keys, r.p, wt, here ? null : value) }),
            onPrev: before ? () => onSeek?.(item.start + (look.at ?? 0) + before.t) : null,
            onNext: after ? () => onSeek?.(item.start + (look.at ?? 0) + after.t) : null,
            blocked: at < (look.at ?? 0) ? 'Move the playhead to after this word comes in' : null,
          };
          return <KeyedRange key={r.p} label={r.label} value={value} min={r.min} max={r.max} step={r.step} shown={r.shown(value)} onChange={(v) => set({ keys: setWordKey(look.keys, r.p, wt, v) })} keyed={keyed} />;
        });
      })()}
      {look.keys && (
        <button type="button" onClick={() => set({ keys: undefined })} className="self-start text-[11px] text-slate-300 hover:text-white cursor-default">
          Take this word's keyframes off
        </button>
      )}
    </InspectorCard>
  );
};

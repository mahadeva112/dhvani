import React, { useEffect, useState } from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { ColorPicker } from './ColorPicker';
import { InspectorCard, InspectorRow, InspectorToggle, differs } from './InspectorCard';
import { effectName, nice, rangeOf } from './MotionParts';
import { RowTail, type KeyControl } from './RowTail';
import { Select } from './Select';
import { loadEffects, useEffects } from '../services/effectStore';
import { paramsOf } from '../services/comp/effects';
import type { Effect, Key, Prop } from '../services/comp/model';
import { isExpr, isKeyed, propAt, sortKeys } from '../services/comp/value';
import { MOST_EFFECTS, VIDEO_EFFECTS, effectUnit, newEffect } from '../services/videoEffects';
import { filled } from './rangeFill';

/*
 * Motion's effects on the video itself, in the Inspector: a clip's, or a
 * stretch of V1's. Each is listed with its settings; a setting is changed for
 * the whole of it, or, once its diamond is on, at the playhead.
 */

/** What a setting's list has, for the ones that are a choice. */
const CHOICES: Record<string, string[]> = { dimensions: ['both', 'horizontal', 'vertical'], type: ['zoom', 'spin'], shape: ['linear', 'radial'] };
const DIRECTIONS = ['cw', 'ccw'];
/** Half a frame or so: a key this near is the one at the playhead. */
const NEAR = 0.02;

interface Setting {
  name: string;
  label: string;
  def: unknown;
  range: [number, number, number];
  switch?: boolean;
}

const settingsOf = (e: Effect, wide: [number, number]): Setting[] =>
  Object.entries(paramsOf(e)).map(([name, def]) => {
    const own = e.made?.settings[name];
    const point = Array.isArray(def);
    const [min, max] = own ? [own.min, own.max] : [undefined, undefined];
    const span = min !== undefined && max !== undefined && max > min ? max - min : 0;
    return {
      name,
      label: own?.label ?? nice(name),
      def,
      range: point ? (own ? [0, 1, 0.01] : [0, Math.max(...wide), 1]) : span ? [min!, max!, span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1] : (rangeOf(name, e.type) ?? [0, 100, 1]),
      ...(own?.kind === 'switch' && { switch: true }),
    };
  });

/** A setting with `v` at `t`: a key there once it is keyed, else for all of it. */
const withValue = (raw: Prop<unknown> | undefined, v: unknown, t: number | null): unknown => {
  if (!isKeyed(raw) || t === null) return isKeyed(raw) ? raw : v;
  const at = raw.k.find((k) => Math.abs(k.t - t) < NEAR);
  return { k: sortKeys(at ? raw.k.map((k) => (k === at ? { ...k, v } : k)) : [...raw.k, { t: Math.round(t * 1000) / 1000, v }]) };
};

const Slider: React.FC<{ label: string; value: number; range: [number, number, number]; changed: boolean; onChange: (v: number) => void; tail?: React.ReactNode }> = ({ label, value, range: [min, max, step], changed, onChange, tail }) => (
  <div className="flex items-center gap-1.5 h-[26px] min-w-0" data-changed={String(changed)}>
    <label className="flex-1 min-w-0 flex items-center gap-2">
      <span className={`ve-small w-[84px] shrink min-w-[52px] text-right text-[11px] truncate ${changed ? 'text-white' : 'text-slate-400'}`} title={label}>
        {label}
      </span>
      <input type="range" style={filled(value, Math.min(min, value), Math.max(max, value))} min={Math.min(min, value)} max={Math.max(max, value)} step={step} value={value} onChange={(e) => onChange(Number(e.currentTarget.value))} aria-label={label} className={`flex-1 min-w-[24px] h-[14px] ${changed ? 'accent-indigo-400' : 'accent-slate-400'}`} />
      <span className="w-[58px] h-[22px] shrink-0 px-1.5 rounded-[2px] border border-black bg-[#0c0d0f] text-right font-mono text-[13px] leading-[20px] tabular-nums truncate text-slate-300">{Math.round(value * 100) / 100}</span>
    </label>
    {tail}
  </div>
);

const SettingRow: React.FC<{ s: Setting; raw: Prop<unknown> | undefined; start: unknown; t: number | null; onChange: (v: unknown) => void; onSeek?: (t: number) => void }> = ({ s, raw, start, t, onChange, onSeek }) => {
  if (isExpr(raw)) return <InspectorRow label={s.label}><span className="text-[11px] text-slate-500">moves by an expression</span></InspectorRow>;
  const keyed = isKeyed(raw);
  const value = propAt(raw, s.def, { t: t ?? 0 });
  const set = (v: unknown) => onChange(withValue(raw, v, t));
  const keys: Key<unknown>[] = keyed ? sortKeys(raw.k) : [];
  const here = t === null ? undefined : keys.find((k) => Math.abs(k.t - t) < NEAR);
  const before = t === null ? undefined : [...keys].reverse().find((k) => k.t < t - NEAR);
  const after = t === null ? undefined : keys.find((k) => k.t > t + NEAR);
  const reset = () => onChange(start);
  const keyRow: KeyControl | undefined =
    t === null
      ? undefined
      : {
          state: !keyed ? 'none' : here ? 'on' : 'off',
          onToggle: () => {
            if (!here) return onChange({ k: sortKeys([...keys, { t: Math.round(t * 1000) / 1000, v: value }]) });
            const left = keys.filter((k) => k !== here);
            onChange(left.length ? { k: left } : value);
          },
          onPrev: before && onSeek ? () => onSeek(before.t) : null,
          onNext: after && onSeek ? () => onSeek(after.t) : null,
        };
  const changed = keyed || (raw !== undefined && JSON.stringify(value) !== JSON.stringify(start ?? s.def));
  const tail = <RowTail label={s.label} changed={changed} onReset={reset} keyed={keyRow} />;
  if (s.switch) return <InspectorToggle on={Boolean(value)} onChange={(on) => onChange(on ? 1 : 0)} label={s.label} />;
  if (Array.isArray(s.def)) {
    const point = Array.isArray(value) ? (value as number[]) : (s.def as number[]);
    return (
      <>
        <Slider label={`${s.label} across`} value={Number(point[0]) || 0} range={s.range} changed={changed} onChange={(v) => set([v, point[1] ?? 0])} tail={tail} />
        <Slider label={`${s.label} down`} value={Number(point[1]) || 0} range={s.range} changed={changed} onChange={(v) => set([point[0] ?? 0, v])} />
      </>
    );
  }
  if (typeof s.def === 'number') return <Slider label={s.label} value={Number(value) || 0} range={s.range} changed={changed} onChange={set} tail={tail} />;
  const list = s.name === 'direction' ? DIRECTIONS : CHOICES[s.name];
  return (
    <InspectorRow label={s.label}>
      {list ? (
        <Select size="sm" value={String(value)} onChange={onChange} options={list.map((v) => ({ value: v, label: v === 'cw' ? 'Clockwise' : v === 'ccw' ? 'The other way' : nice(v) }))} ariaLabel={s.label} />
      ) : (
        <ColorPicker look="more" value={String(value) || '#ffffff'} onChange={set} label={s.label} rowColors={[]} size={22} />
      )}
    </InspectorRow>
  );
};

export const VideoEffectsCard: React.FC<{
  effects?: Effect[];
  onChange: (effects: Effect[] | undefined) => void;
  /** The playhead on the effects' own clock; null when it is not over them. */
  time: number | null;
  /** Moves the playhead to a time of that clock. */
  onSeek?: (t: number) => void;
  /** The picture they go on, for where its middle is. */
  aspect: number;
  /** The part of the video these are on, when it is not all that is picked. */
  where?: string;
  focusKey?: number;
}> = ({ effects = [], onChange, time, onSeek, aspect, where, focusKey }) => {
  const made = useEffects();
  useEffect(() => void loadEffects().catch(() => undefined), []);
  const [adding, setAdding] = useState('');
  const wide: [number, number] = aspect >= 1 ? [1080 * aspect, 1080] : [1080, 1080 / aspect];
  const s = effectUnit(...wide);
  const put = (n: number, e: Effect | null) => {
    const next = e ? effects.map((was, k) => (k === n ? e : was)) : effects.filter((_, k) => k !== n);
    onChange(next.length ? next : undefined);
  };
  const add = (code: string) => {
    setAdding('');
    const own = code.startsWith('made:') ? made.find((m) => m.id === code.slice(5)) : undefined;
    const type = VIDEO_EFFECTS.find((t) => t === code && t !== 'custom');
    const fresh: Effect | null = own ? { type: 'custom', name: own.name, made: own, p: {} } : type ? { type, p: {} } : null;
    if (fresh) onChange([...effects, newEffect(fresh, wide[0] * s, wide[1] * s)]);
  };
  const full = effects.length >= MOST_EFFECTS;
  return (
    <InspectorCard icon={Sparkles} title="Motion effects" focusKey={focusKey} value={[effects.length ? String(effects.filter((e) => e.enabled !== false).length) : 'none', where].filter(Boolean).join(' · ')}>
      {effects.map((e, n) => (
        <InspectorCard key={n} icon={Sparkles} title={effectName(e)} on={e.enabled !== false} onToggle={(on) => put(n, on ? (({ enabled: _off, ...rest }) => rest)(e) : { ...e, enabled: false })}>
          {settingsOf(e, wide).map((x) => (
            <SettingRow
              key={x.name}
              s={x}
              raw={e.p?.[x.name] as Prop<unknown> | undefined}
              start={newEffect({ type: e.type, made: e.made, p: {} }, wide[0], wide[1]).p?.[x.name]}
              t={time}
              onSeek={onSeek}
              onChange={(v) => {
                const { [x.name]: _was, ...rest } = e.p ?? {};
                put(n, { ...e, p: v === undefined ? rest : { ...rest, [x.name]: v as never } });
              }}
            />
          ))}
          <button type="button" onClick={() => put(n, null)} className="self-start h-6 px-2 inline-flex items-center gap-1.5 rounded text-[11px] text-slate-400 hover:text-red-300 hover:bg-white/5 cursor-default">
            <Trash2 className="w-3 h-3" /> Remove {effectName(e)}
          </button>
        </InspectorCard>
      ))}
      <Select
        size="sm"
        value={adding}
        disabled={full}
        onChange={add}
        placeholder={full ? `${MOST_EFFECTS} are the most` : '+ Effect'}
        ariaLabel="Add an effect"
        options={[
          ...made.map((m) => ({ value: `made:${m.id}`, label: m.name, group: 'Made with AI', ...(m.about && { description: m.about }) })),
          ...VIDEO_EFFECTS.filter((t) => t !== 'custom').map((t) => ({ value: t as string, label: nice(t), group: "Dhvani's own" })),
        ]}
      />
    </InspectorCard>
  );
};

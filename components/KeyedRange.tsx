import React from 'react';
import { KEY_SNAP, easeAt, keyIndexAt, withEase, withKey, withoutKey, type ClipKeys, type KeyParam } from '../services/videoEdit';
import { differs } from './InspectorCard';
import { NumBox } from './TextLookSections';
import { RowTail, type KeyControl } from './RowTail';
import { filled } from './rangeFill';

export { EASES, KeyEaseMenu, type KeyControl } from './RowTail';

/*
 * A setting's slider with Resolve's keyframe buttons: the diamond adds a
 * keyframe at the playhead (or takes away the one there), the arrows go to
 * the keyframe before or after. Once a setting has keyframes, moving its
 * slider changes the keyframe at the playhead, or adds one there.
 */

/**
 * `param`'s keyframe buttons at `t` (keyframes' own clock). `current` is its
 * value there; `apply` saves new keyframes and, when the last one goes, the
 * value to keep; `seek` takes the playhead to a keyframe's time.
 */
export const keyControl = (
  keys: ClipKeys | null | undefined,
  param: KeyParam,
  t: number,
  current: number,
  apply: (keys: ClipKeys | null, plain?: number) => void,
  seek: (t: number) => void,
  blocked: string | null = null
): KeyControl => {
  const list = keys?.[param] ?? [];
  const at = keyIndexAt(keys, param, t);
  const before = [...list].reverse().find((k) => k.t < t - KEY_SNAP);
  const after = list.find((k) => k.t > t + KEY_SNAP);
  return {
    state: list.length === 0 ? 'none' : at >= 0 ? 'on' : 'off',
    onToggle: () => {
      if (at < 0) return apply(withKey(keys, param, t, current));
      const next = withoutKey(keys, param, t);
      // The last keyframe gone: the setting stays where it is now.
      apply(next, next?.[param]?.length ? undefined : current);
    },
    onPrev: before ? () => seek(before.t) : null,
    onNext: after ? () => seek(after.t) : null,
    blocked,
    ease: at >= 0 ? easeAt(keys, t, [param]) : null,
    onEase: at >= 0 ? (e) => apply(withEase(keys, t, e, [param])) : null,
  };
};

/**
 * One diamond for several settings (a section's head): a keyframe of each at
 * the playhead, or, when each has one there, all of them away.
 */
export const keyAllControl = (
  keys: ClipKeys | null | undefined,
  settings: [KeyParam, number][],
  t: number,
  apply: (keys: ClipKeys | null, plain?: Partial<Record<KeyParam, number>>) => void,
  seek: (t: number) => void,
  blocked: string | null = null
): KeyControl => {
  const params = settings.map(([p]) => p);
  const here = settings.filter(([p]) => keyIndexAt(keys, p, t) >= 0);
  const times = params.flatMap((p) => (keys?.[p] ?? []).map((k) => k.t));
  const before = Math.max(...times.filter((x) => x < t - KEY_SNAP));
  const after = Math.min(...times.filter((x) => x > t + KEY_SNAP));
  return {
    state: times.length === 0 ? 'none' : here.length === settings.length ? 'on' : 'off',
    onToggle: () => {
      let next: ClipKeys | null = keys ?? null;
      if (here.length < settings.length) {
        for (const [p, v] of settings) if (keyIndexAt(keys, p, t) < 0) next = withKey(next, p, t, v);
        return apply(next);
      }
      const plain: Partial<Record<KeyParam, number>> = {};
      for (const [p, v] of settings) {
        next = withoutKey(next, p, t);
        if (!next?.[p]?.length) plain[p] = v;
      }
      apply(next, plain);
    },
    onPrev: Number.isFinite(before) ? () => seek(before) : null,
    onNext: Number.isFinite(after) ? () => seek(after) : null,
    blocked,
    ease: here.length ? easeAt(keys, t, params) : null,
    onEase: here.length ? (e) => apply(withEase(keys, t, e, params)) : null,
  };
};

/** A slider on one line, as Resolve's: its label, the slider, the value, then its keyframe buttons. */
export const KeyedRange: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  shown: string;
  onChange: (v: number) => void;
  keyed: KeyControl;
  /** How it starts: a changed value (with no keyframes) lights and gets its own ↺. */
  def?: number;
  /** The box can be typed in: what the value is times, its unit and its decimals there. */
  box?: { scale: number; unit: string; digits?: number };
}> = ({ label, value, min, max, step, shown, onChange, keyed, def, box }) => {
  // With keyframes the value moves over time: its keyframes say so, in amber, not "changed".
  const changed = keyed.state === 'none' && differs(value, def, step);
  return (
  // The one slider row of the Inspector (2026-12-19): label set right, slider, value box, then Resolve's two columns, ◆ and ↺ (RowTail).
  <div className="flex items-center gap-1.5 h-[26px] min-w-0" data-changed={def !== undefined ? String(changed) : undefined}>
    <span className={`ve-small w-[84px] shrink min-w-[52px] text-right text-[11px] truncate ${keyed.state !== 'none' ? 'text-amber-200/90' : changed ? 'text-white' : 'text-slate-400'}`} title={label}>
      {label}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      style={filled(value, min, max)}
      onChange={(e) => onChange(Number(e.target.value))}
      // Keyed and the playhead off the clip: there is no frame to key.
      disabled={Boolean(keyed.blocked) && keyed.state !== 'none'}
      title={Boolean(keyed.blocked) && keyed.state !== 'none' ? keyed.blocked ?? undefined : undefined}
      aria-label={label}
      className={`flex-1 min-w-[24px] h-[14px] ${keyed.state !== 'none' ? 'accent-amber-400' : changed ? 'accent-indigo-400' : 'accent-slate-300'}`}
    />
    {box ? (
      <NumBox row label={`${label} value`} value={value * box.scale} min={min * box.scale} max={max * box.scale} step={step * box.scale} digits={box.digits ?? 0} unit={box.unit} onChange={(v) => onChange(v / box.scale)} />
    ) : (
      <span className={`w-[58px] h-[22px] shrink-0 px-1.5 rounded-[2px] border border-black bg-[#0c0d0f] text-right font-mono text-[13px] leading-[20px] tabular-nums truncate ${changed ? 'text-indigo-300' : 'text-slate-100'}`}>{shown}</span>
    )}
    <RowTail
      label={label}
      keyed={keyed}
      changed={changed || (keyed.state !== 'none' && Boolean(keyed.onClear))}
      onReset={keyed.state !== 'none' && keyed.onClear ? keyed.onClear : def !== undefined ? () => onChange(def) : undefined}
      resetTip={keyed.state !== 'none' ? `${label} back to how it starts, with no keyframes` : undefined}
    />
  </div>
  );
};

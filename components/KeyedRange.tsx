import React from 'react';
import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react';
import { KEY_SNAP, keyIndexAt, withKey, withoutKey, type ClipKeys, type KeyParam } from '../services/videoEdit';

/*
 * A setting's slider with Resolve's keyframe buttons: the diamond adds a
 * keyframe at the playhead (or takes away the one there), the arrows go to
 * the keyframe before or after. Once a setting has keyframes, moving its
 * slider changes the keyframe at the playhead, or adds one there.
 */

export interface KeyControl {
  /** none: no keyframes; on: one at the playhead; off: keyframes, none here. */
  state: 'none' | 'on' | 'off';
  onToggle: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  /** Why the diamond can't be used now (the playhead is off the clip). */
  blocked?: string | null;
}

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
  };
};

const tip = (label: string, key: KeyControl) =>
  key.blocked
    ? key.blocked
    : key.state === 'on'
      ? `Take away this keyframe of ${label}`
      : key.state === 'off'
        ? `Add a keyframe of ${label} here (moving the slider adds one too)`
        : `Add a keyframe of ${label} at the playhead, so it can change over time`;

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
}> = ({ label, value, min, max, step, shown, onChange, keyed }) => (
  <div className="flex items-center gap-1.5 min-w-0 text-[12px]">
    <span className={`w-[76px] shrink-0 truncate ${keyed.state === 'none' ? 'text-slate-400' : 'text-amber-200/90'}`} title={label}>
      {label}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      // Keyed and the playhead off the clip: there is no frame to key.
      disabled={Boolean(keyed.blocked) && keyed.state !== 'none'}
      title={Boolean(keyed.blocked) && keyed.state !== 'none' ? keyed.blocked ?? undefined : undefined}
      aria-label={label}
      className={`flex-1 min-w-0 ${keyed.state === 'none' ? 'accent-violet-500' : 'accent-amber-400'}`}
    />
    <span className="w-[50px] shrink-0 text-right font-mono text-slate-100 tabular-nums truncate">{shown}</span>
    {/* The arrows keep their room, so the sliders line up whether a setting has keyframes or not. */}
    <button
      type="button"
      onClick={keyed.onPrev ?? undefined}
      disabled={!keyed.onPrev}
      title={`The keyframe of ${label} before`}
      aria-label={`Previous keyframe of ${label}`}
      className={`w-3.5 h-5 shrink-0 rounded text-slate-400 hover:text-slate-100 disabled:opacity-25 grid place-items-center cursor-default ${keyed.state === 'none' ? 'invisible' : ''}`}
    >
      <ChevronLeft className="w-3 h-3" />
    </button>
    <button
      type="button"
      onClick={keyed.onToggle}
      disabled={Boolean(keyed.blocked)}
      aria-pressed={keyed.state === 'on'}
      title={tip(label, keyed)}
      aria-label={keyed.state === 'on' ? `Remove keyframe of ${label}` : `Add keyframe of ${label}`}
      className={`w-5 h-5 shrink-0 rounded grid place-items-center cursor-default disabled:opacity-30 ${
        keyed.state === 'none' ? 'text-slate-500 hover:text-slate-200' : 'text-amber-300 hover:text-amber-200'
      }`}
    >
      <Diamond className={`w-3 h-3 ${keyed.state === 'on' ? 'fill-current' : ''}`} />
    </button>
    <button
      type="button"
      onClick={keyed.onNext ?? undefined}
      disabled={!keyed.onNext}
      title={`The keyframe of ${label} after`}
      aria-label={`Next keyframe of ${label}`}
      className={`w-3.5 h-5 shrink-0 rounded text-slate-400 hover:text-slate-100 disabled:opacity-25 grid place-items-center cursor-default ${keyed.state === 'none' ? 'invisible' : ''}`}
    >
      <ChevronRight className="w-3 h-3" />
    </button>
  </div>
);

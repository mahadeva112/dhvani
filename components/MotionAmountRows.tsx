import React from 'react';
import { InspectorRange } from './InspectorCard';
import { MOTION_AMOUNT_RANGE, type MotionAmount, type MotionAmountKey } from '../services/textOverlay';

/*
 * The numbers of one motion (a way in, a way out, a loop, a MotionCaption
 * animation): how far it travels and which way, how much it grows, turns,
 * turns in depth, blurs, spreads and glows, and the gap between its letters.
 * Each lights when changed and has its own ↺, as the rest of the Inspector.
 */

const ROWS: Record<MotionAmountKey, { label: string; percent: boolean; step: number }> = {
  move: { label: 'Distance', percent: true, step: 0.05 },
  angle: { label: 'Direction', percent: false, step: 5 },
  size: { label: 'Grow', percent: true, step: 0.05 },
  turn: { label: 'Turn', percent: true, step: 0.05 },
  depth: { label: '3D turn', percent: true, step: 0.05 },
  blur: { label: 'Blur', percent: true, step: 0.05 },
  spread: { label: 'Spread', percent: true, step: 0.05 },
  glow: { label: 'Glow', percent: true, step: 0.05 },
  split: { label: 'Colour split', percent: true, step: 0.05 },
  step: { label: 'Letter gap', percent: true, step: 0.05 },
};

export const MotionAmountRows: React.FC<{ keys: MotionAmountKey[]; value: MotionAmount | undefined; onChange: (next: MotionAmount | undefined) => void }> = ({ keys, value, onChange }) => {
  if (!keys.length) return null;
  const v = value ?? {};
  const set = (k: MotionAmountKey, n: number) => {
    const next: MotionAmount = { ...v, [k]: n };
    if (Math.abs(n - MOTION_AMOUNT_RANGE[k].def) < 1e-4) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <div className="flex flex-col" role="group" aria-label="How much it moves">
      {keys.map((k) => {
        const row = ROWS[k];
        const r = MOTION_AMOUNT_RANGE[k];
        const now = v[k] ?? r.def;
        return (
          <InspectorRange
            key={k}
            label={row.label}
            value={now}
            min={r.min}
            max={r.max}
            step={row.step}
            def={r.def}
            shown={row.percent ? `${Math.round(now * 100)} %` : `${Math.round(now)}°`}
            onChange={(n) => set(k, n)}
          />
        );
      })}
    </div>
  );
};

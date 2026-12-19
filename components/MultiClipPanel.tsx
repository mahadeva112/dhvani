import React from 'react';
import { Move, SunDim, Waves } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { clipOpacity, clipTransform, type ClipTransform, type KeyParam, type VideoInsert } from '../services/videoEdit';

/*
 * Several clips picked (2026-12-19, docs/library-inspector-polish-mock.html): one set of settings for all
 * of them, as Resolve's Inspector does. A value they share shows; different ones show "—" and the slider
 * starts from the first clip's. Moving a slider sets that value on every one of them. A setting a clip has
 * keyframes for is left alone on that clip (its keyframes say how it changes over time).
 */

type Row = {
  param: KeyParam | 'fadeIn' | 'fadeOut';
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  read: (c: VideoInsert) => number;
  shown: (v: number) => string;
};

const pct = (v: number) => `${Math.round(v * 100)} %`;
const t = (c: VideoInsert) => clipTransform(c);

const TRANSFORM: Row[] = [
  { param: 'zoom', label: 'Zoom', min: 0.05, max: 4, step: 0.01, def: 1, read: (c) => t(c).zoom, shown: pct },
  { param: 'x', label: 'Position X', min: -1, max: 1, step: 0.005, def: 0, read: (c) => t(c).x, shown: pct },
  { param: 'y', label: 'Position Y', min: -1, max: 1, step: 0.005, def: 0, read: (c) => t(c).y, shown: pct },
  { param: 'rotation', label: 'Rotation', min: -180, max: 180, step: 0.5, def: 0, read: (c) => t(c).rotation, shown: (v) => `${v.toFixed(1)}°` },
];
const OPACITY: Row = { param: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01, def: 1, read: (c) => clipOpacity(c), shown: pct };
const FADES: Row[] = [
  { param: 'fadeIn', label: 'Fade in', min: 0, max: 5, step: 0.05, def: 0, read: (c) => c.fadeIn ?? 0, shown: (v) => `${v.toFixed(2)} s` },
  { param: 'fadeOut', label: 'Fade out', min: 0, max: 5, step: 0.05, def: 0, read: (c) => c.fadeOut ?? 0, shown: (v) => `${v.toFixed(2)} s` },
];

/** One clip with `row` set to `v`: left as it is when it has keyframes for it. */
const setOn = (clip: VideoInsert, row: Row, v: number): VideoInsert => {
  if (row.param === 'fadeIn') return { ...clip, fadeIn: v > 0 ? v : undefined };
  if (row.param === 'fadeOut') return { ...clip, fadeOut: v > 0 ? v : undefined };
  if (clip.keys?.[row.param]?.length) return clip;
  if (row.param === 'opacity') return { ...clip, opacity: v >= 0.999 ? undefined : v };
  const next: ClipTransform = { ...clipTransform(clip), [row.param]: v };
  const plain = next.zoom === 1 && next.x === 0 && next.y === 0 && next.rotation === 0;
  return { ...clip, transform: plain ? undefined : next };
};

export const MultiClipPanel: React.FC<{ clips: VideoInsert[]; onChange: (clips: VideoInsert[]) => void }> = ({ clips, onChange }) => {
  const row = (r: Row) => {
    const values = clips.map(r.read);
    const same = values.every((v) => Math.abs(v - values[0]) < r.step / 2);
    const keyed = r.param !== 'fadeIn' && r.param !== 'fadeOut' ? clips.filter((c) => c.keys?.[r.param as KeyParam]?.length).length : 0;
    return (
      <div key={r.param} title={keyed ? `${keyed} of these have keyframes for ${r.label}: they keep them` : undefined}>
        <InspectorRange
          label={r.label}
          value={values[0]}
          min={r.min}
          max={r.max}
          step={r.step}
          shown={same ? r.shown(values[0]) : '—'}
          def={same ? r.def : undefined}
          onChange={(v) => onChange(clips.map((c) => setOn(c, r, v)))}
        />
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <InspectorCard icon={Move} title="Transform" value={`${clips.length} clips`} foldable={false}>
        {TRANSFORM.map(row)}
      </InspectorCard>
      <InspectorCard icon={SunDim} title="Opacity" foldable={false}>
        {row(OPACITY)}
      </InspectorCard>
      <InspectorCard icon={Waves} title="Fades" foldable={false}>
        {FADES.map(row)}
      </InspectorCard>
    </div>
  );
};

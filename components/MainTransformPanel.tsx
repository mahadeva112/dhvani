import React from 'react';
import { Move } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import { KeyedRange, keyAllControl, keyControl } from './KeyedRange';
import { DynamicZoomRow } from './DynamicZoomRow';
import { dynamicZoomKeys, hasKeys, isMoved, transformAt, withKey, withoutParams, type ClipKeys, type ClipTransform, type KeyParam } from '../services/videoEdit';

/*
 * Video edit's V1 inspector: the main video's size, place and turn in the
 * frame (V1 Transform), for the whole video or changing over time with
 * keyframes (the diamonds; times on the dub's clock). Black shows where it
 * no longer covers the frame. The preview and the MP4 move it the same way;
 * DaVinci exports leave it out.
 */

const IDENTITY: ClipTransform = { zoom: 1, x: 0, y: 0, rotation: 0 };

export const MainTransformPanel: React.FC<{
  transform: ClipTransform;
  keys?: ClipKeys | null;
  playhead: number;
  onChange: (t: ClipTransform, keys: ClipKeys | null) => void;
  onSeek: (t: number) => void;
  /** The V1 piece under the playhead (the whole video when it has no cuts): where a dynamic zoom goes. */
  span?: { start: number; end: number } | null;
}> = ({ transform: t, keys = null, playhead, onChange, onSeek, span = null }) => {
  const keyed = hasKeys(keys);
  const now = transformAt(t, keys, playhead);
  const control = (param: KeyParam, current: number) => ({
    ...keyControl(keys, param, playhead, current, (next, plain) => onChange(plain === undefined ? t : { ...t, [param]: plain }, next), onSeek),
    onClear: () => onChange({ ...t, [param]: param === 'zoom' ? 1 : 0 }, withoutParams(keys, [param]) ?? null),
  });
  const set = (param: KeyParam, v: number) => {
    if (keys?.[param]?.length) onChange(t, withKey(keys, param, playhead, v));
    else onChange({ ...t, [param]: v }, keys);
  };
  return (
    <>
      <InspectorCard
        icon={Move}
        title="Transform"
        value={keyed ? 'Keyframed' : isMoved(t) ? `${Math.round(t.zoom * 100)} %` : 'Fill'}
        foldable={false}
        onReset={() => onChange({ ...IDENTITY, ...(t.fx && { fx: t.fx }), ...(t.fades && { fades: t.fades }), ...(t.hdr && { hdr: t.hdr }), ...(t.rendered && { rendered: t.rendered }) }, null)}
        resetDisabled={!isMoved(t) && !keyed}
        resetTip="Fill the frame again, with no keyframes"
        keyed={keyAllControl(keys, [['zoom', now.zoom], ['x', now.x], ['y', now.y], ['rotation', now.rotation]], playhead, (next, plain = {}) => onChange({ ...t, ...plain }, next), onSeek)}
      >
        <KeyedRange label="Zoom" value={now.zoom} min={0.1} max={4} step={0.01} shown={`${Math.round(now.zoom * 100)} %`} onChange={(v) => set('zoom', v)} keyed={control('zoom', now.zoom)} def={1} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Position X" value={now.x} min={-1} max={1} step={0.005} shown={`${Math.round(now.x * 100)} %`} onChange={(v) => set('x', v)} keyed={control('x', now.x)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Position Y" value={now.y} min={-1} max={1} step={0.005} shown={`${Math.round(now.y * 100)} %`} onChange={(v) => set('y', v)} keyed={control('y', now.y)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange
          label="Rotation"
          value={now.rotation}
          min={-180}
          max={180}
          step={0.5}
          shown={`${now.rotation.toFixed(1)}°`}
          onChange={(v) => set('rotation', v)}
          keyed={control('rotation', now.rotation)}
          def={0} box={{ scale: 1, unit: '°', digits: 1 }} />
        <DynamicZoomRow
          what="this V1 piece"
          disabled={span ? null : 'Put the playhead on the video first'}
          onPick={(kind) => span && onChange(t, dynamicZoomKeys(keys, transformAt(t, keys, span.start), span.start, span.end, kind))}
        />
      </InspectorCard>
      <p className="text-[11.5px] text-slate-500 leading-snug">
        Zoom, move and turn the video in the frame; black shows where it no longer covers it. Click a diamond to add a keyframe at the playhead, go somewhere else and change the value: it glides from one keyframe to the next. Clips on V2 and up, captions and texts stay where they are. The MP4 has it; DaVinci exports leave it out.
      </p>
    </>
  );
};

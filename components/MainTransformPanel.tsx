import React, { useState } from 'react';
import { Move } from 'lucide-react';
import { Select } from './Select';
import { SHAKE_KINDS, shakeKeys } from '../server/lib/clipFx.js';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { KeyedRange, keyControl } from './KeyedRange';
import { DynamicZoomRow } from './DynamicZoomRow';
import { cleanKeys, dynamicZoomKeys, hasKeys, isMoved, transformAt, withKey, type ClipKeys, type ClipTransform, type KeyParam } from '../services/videoEdit';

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
  const control = (param: KeyParam, current: number) =>
    keyControl(keys, param, playhead, current, (next, plain) => onChange(plain === undefined ? t : { ...t, [param]: plain }, next), onSeek);
  const set = (param: KeyParam, v: number) => {
    if (keys?.[param]?.length) onChange(t, withKey(keys, param, playhead, v));
    else onChange({ ...t, [param]: v }, keys);
  };
  const [shake, setShake] = useState(SHAKE_KINDS[0].id);
  /** Camera shake as Position and Rotation keyframes over this piece (or half a second from the playhead), zoomed in a touch so no edge shows. */
  const addShake = (whole: boolean) => {
    const t0 = whole && span ? span.start : playhead;
    const t1 = whole && span ? span.end : playhead + 0.6;
    const at = transformAt(t, keys, t0);
    const k = shakeKeys(shake, t0, t1, 1, Math.round(t0 * 1000) % 9973, { x: at.x, y: at.y, rotation: at.rotation }) as Record<'x' | 'y' | 'rotation', { t: number; v: number; e?: 'inOut' }[]>;
    const next: ClipKeys = { ...(keys ?? {}) };
    for (const p of ['x', 'y', 'rotation'] as const) next[p] = [...(next[p] ?? []).filter((q) => q.t < t0 - 0.01 || q.t > t1 + 0.01), ...k[p]].sort((a, b) => a.t - b.t).slice(0, 200);
    onChange({ ...t, zoom: Math.max(t.zoom, 1.06) }, cleanKeys(next));
  };
  return (
    <>
      <InspectorCard
        icon={Move}
        title="Transform"
        value={keyed ? 'Keyframed' : isMoved(t) ? `${Math.round(t.zoom * 100)} %` : 'Fill'}
        foldable={false}
        onReset={() => onChange(IDENTITY, null)}
        resetDisabled={!isMoved(t) && !keyed}
        resetTip="Fill the frame again, with no keyframes"
      >
        <KeyedRange label="Zoom" value={now.zoom} min={0.1} max={4} step={0.01} shown={`${Math.round(now.zoom * 100)} %`} onChange={(v) => set('zoom', v)} keyed={control('zoom', now.zoom)} />
        <KeyedRange label="Position X" value={now.x} min={-1} max={1} step={0.005} shown={`${Math.round(now.x * 100)} %`} onChange={(v) => set('x', v)} keyed={control('x', now.x)} />
        <KeyedRange label="Position Y" value={now.y} min={-1} max={1} step={0.005} shown={`${Math.round(now.y * 100)} %`} onChange={(v) => set('y', v)} keyed={control('y', now.y)} />
        <KeyedRange
          label="Rotation"
          value={now.rotation}
          min={-180}
          max={180}
          step={0.5}
          shown={`${now.rotation.toFixed(1)}°`}
          onChange={(v) => set('rotation', v)}
          keyed={control('rotation', now.rotation)}
        />
        <DynamicZoomRow
          what="this V1 piece"
          disabled={span ? null : 'Put the playhead on the video first'}
          onPick={(kind) => span && onChange(t, dynamicZoomKeys(keys, transformAt(t, keys, span.start), span.start, span.end, kind))}
        />
        <InspectorRange
          label="Motion blur"
          value={t.motionBlur ?? 0}
          min={0}
          max={1}
          step={0.05}
          shown={t.motionBlur ? `${Math.round(t.motionBlur * 100)} % · in the MP4` : 'Off'}
          onChange={(v) => onChange({ ...t, motionBlur: v > 0.001 ? v : undefined }, keys)}
          def={0}
        />
        <div className="flex items-center gap-1.5 text-[12px]">
          <span className="w-[76px] shrink-0 text-slate-400">Shake</span>
          <Select size="sm" value={shake} onChange={setShake} options={SHAKE_KINDS.map((k) => ({ value: k.id, label: k.label, description: k.hint }))} ariaLabel="Kind of camera shake" className="flex-1 min-w-0" />
          <button type="button" disabled={!span} onClick={() => addShake(true)} title="Over this V1 piece" className="h-7 px-2 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-default">
            Piece
          </button>
          <button type="button" onClick={() => addShake(false)} title="Half a second from the playhead" className="h-7 px-2 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 cursor-default">
            Here
          </button>
        </div>
      </InspectorCard>
      <p className="text-[11.5px] text-slate-500 leading-snug">
        Zoom, move and turn the video in the frame; black shows where it no longer covers it. Click a diamond to add a keyframe at the playhead, go somewhere else and change the value: it glides from one keyframe to the next. Clips on V2 and up, captions and texts stay where they are. The MP4 has it; DaVinci exports leave it out.
      </p>
    </>
  );
};

import React from 'react';
import { Move, RotateCcw } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { isMoved, type ClipTransform } from '../services/videoEdit';

/*
 * Video edit's V1 inspector: the main video's size, place and turn in the
 * frame (V1 Transform). Black shows where it no longer covers the frame. The
 * preview and the MP4 move it the same way; DaVinci exports leave it out.
 */

const IDENTITY: ClipTransform = { zoom: 1, x: 0, y: 0, rotation: 0 };

export const MainTransformPanel: React.FC<{ transform: ClipTransform; onChange: (t: ClipTransform) => void }> = ({ transform: t, onChange }) => (
  <>
    <InspectorCard icon={Move} title="Transform" value={isMoved(t) ? `${Math.round(t.zoom * 100)} %` : 'Fill'} foldable={false}>
      <InspectorRange label="Zoom" value={t.zoom} min={0.1} max={4} step={0.01} shown={`${Math.round(t.zoom * 100)} %`} onChange={(zoom) => onChange({ ...t, zoom })} />
      <InspectorRange label="Position X" value={t.x} min={-1} max={1} step={0.005} shown={`${Math.round(t.x * 100)} %`} onChange={(x) => onChange({ ...t, x })} />
      <InspectorRange label="Position Y" value={t.y} min={-1} max={1} step={0.005} shown={`${Math.round(t.y * 100)} %`} onChange={(y) => onChange({ ...t, y })} />
      <InspectorRange label="Rotation" value={t.rotation} min={-180} max={180} step={0.5} shown={`${t.rotation.toFixed(1)}°`} onChange={(rotation) => onChange({ ...t, rotation })} />
      <button
        type="button"
        disabled={!isMoved(t)}
        onClick={() => onChange(IDENTITY)}
        title="Fill the frame again"
        className="h-8 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
      >
        <RotateCcw className="w-3.5 h-3.5" /> Reset
      </button>
    </InspectorCard>
    <p className="text-[11.5px] text-slate-500 leading-snug">
      Zoom, move and turn the video in the frame, for the whole video; black shows where it no longer covers it. Clips on V2 and up, captions and texts stay where they are. The MP4 has it; DaVinci exports leave it out.
    </p>
  </>
);

import React from 'react';
import { MoveLeft, MoveRight, ZoomIn, ZoomOut } from 'lucide-react';
import { DYNAMIC_ZOOM, type DynamicZoom } from '../services/videoEdit';

/*
 * Resolve's Dynamic Zoom in one click: a slow push in or pull out, or a pan
 * across at a little zoom, over the whole clip (or V1 piece), easing in and
 * out. It writes ordinary zoom and place keyframes at its two ends, so the
 * diamonds change it afterwards like any other.
 */

const KINDS: { kind: DynamicZoom; label: string; icon: React.ComponentType<{ className?: string }>; hint: string }[] = [
  { kind: 'in', label: 'Push in', icon: ZoomIn, hint: `Zooms slowly in to ${Math.round(DYNAMIC_ZOOM * 100)} % from start to end` },
  { kind: 'out', label: 'Pull out', icon: ZoomOut, hint: `Starts at ${Math.round(DYNAMIC_ZOOM * 100)} % and zooms slowly out to the end` },
  { kind: 'panLeft', label: 'Pan', icon: MoveLeft, hint: 'Moves slowly to the left, a little zoomed in so no edge shows' },
  { kind: 'panRight', label: 'Pan', icon: MoveRight, hint: 'Moves slowly to the right, a little zoomed in so no edge shows' },
];

export const DynamicZoomRow: React.FC<{ onPick: (kind: DynamicZoom) => void; what: string; disabled?: string | null }> = ({ onPick, what, disabled = null }) => (
  <div className="flex items-center gap-1.5 min-w-0 text-[12px]" role="group" aria-label="Dynamic zoom">
    <span className="w-[76px] shrink-0 truncate text-slate-400" title={`Dynamic zoom over ${what}: keyframes at its start and end, easing in and out; it replaces its zoom and place keyframes`}>
      Dynamic zoom
    </span>
    <div className="flex-1 min-w-0 grid grid-cols-4 gap-1">
      {KINDS.map(({ kind, label, icon: Icon, hint }) => (
        <button
          key={kind}
          type="button"
          onClick={() => onPick(kind)}
          disabled={Boolean(disabled)}
          aria-label={`Dynamic zoom: ${label}${kind === 'panLeft' ? ' left' : kind === 'panRight' ? ' right' : ''}`}
          title={disabled ?? `${label}${kind === 'panLeft' ? ' left' : kind === 'panRight' ? ' right' : ''}: ${hint.charAt(0).toLowerCase()}${hint.slice(1)} over ${what}. Replaces its zoom and place keyframes; Ctrl + Z takes it back.`}
          className="h-6 rounded-md bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40 grid place-items-center cursor-default min-w-0"
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}
    </div>
  </div>
);

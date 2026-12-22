import React from 'react';
import { Activity, Columns2, Droplets, Gauge, Layers, Scan, Vibrate, Video, Wind, Zap } from 'lucide-react';
import { startCardDrag } from './LibraryMarks';
import { shakeClip } from './ClipFxCards';
import { RAMP_PRESETS, SHAKE_KINDS, cleanRamp } from '../server/lib/clipFx.js';
import { videoInsertEnd, type VideoInsert } from '../services/videoEdit';

/*
 * The Library's Effects › For clips: what can be put on a clip of V2 and up.
 * A click (or a drop) turns it on, or, where it needs a choice first, opens
 * its card in the Inspector. The settings themselves are the clip's own
 * (ClipPanel, ClipFxCards).
 */

export type ClipFxId = 'chroma' | 'glitch' | 'motionBlur' | 'blur' | 'shake' | 'follow' | 'stabilise' | 'ramp' | 'split' | 'mask';
type Icon = React.ComponentType<{ className?: string }>;

export const CLIP_FX: { id: ClipFxId; label: string; group: string; icon: Icon; hint: string; /** The Inspector's tab and card that set it. */ tab: 'effects' | 'video'; card: string }[] = [
  { id: 'chroma', label: 'Green screen', group: 'On the picture', icon: Scan, hint: 'One colour goes see-through', tab: 'effects', card: 'Green screen' },
  { id: 'glitch', label: 'Glitch', group: 'On the picture', icon: Zap, hint: 'Short digital breaks', tab: 'effects', card: 'Glitch' },
  { id: 'motionBlur', label: 'Motion blur', group: 'On the picture', icon: Wind, hint: 'Fast moves smear', tab: 'effects', card: 'Motion blur' },
  { id: 'blur', label: 'Blur box', group: 'On the picture', icon: Droplets, hint: 'Hides a face or a number under it', tab: 'video', card: 'Blur box' },
  { id: 'shake', label: 'Camera shake', group: 'Movement', icon: Vibrate, hint: 'As a camera held by hand', tab: 'effects', card: 'Camera shake' },
  { id: 'follow', label: 'Follow a thing', group: 'Movement', icon: Activity, hint: 'The clip moves with a thing in the video', tab: 'effects', card: 'Follow a thing' },
  { id: 'stabilise', label: 'Stabilise', group: 'Movement', icon: Video, hint: 'Steadies a shaky shot in the MP4', tab: 'video', card: 'Stabilise' },
  { id: 'ramp', label: 'Speed ramp', group: 'Movement', icon: Gauge, hint: 'Slows in the middle, then on', tab: 'video', card: 'Speed ramp' },
  { id: 'split', label: 'Split screen', group: 'Layout', icon: Columns2, hint: 'Fills one part of the frame', tab: 'video', card: 'Split screen' },
  { id: 'mask', label: 'Mask', group: 'Layout', icon: Layers, hint: 'Only a shape of the clip shows', tab: 'video', card: 'Mask' },
];

export const findClipFx = (query: string) => {
  const q = query.trim().toLowerCase();
  return CLIP_FX.filter((f) => !q || f.label.toLowerCase().includes(q)).map((f) => f.id);
};

/** What V1, the video itself, can have too (V1FxPanel): the rest need a clip over it. */
export const V1_FX: ClipFxId[] = ['chroma', 'glitch', 'motionBlur', 'shake', 'stabilise', 'ramp'];

/** The clip with the effect on, as a first click sets it; null when it needs a choice in its card first, or cannot go on this clip. */
export const withClipFx = (clip: VideoInsert, id: ClipFxId, limit: number): VideoInsert | null => {
  const moving = !clip.still && !clip.freeze;
  switch (id) {
    case 'chroma':
      return clip.chroma ? null : { ...clip, chroma: { color: '#00ff00', strength: 0.5, spill: 0.5 } };
    case 'glitch':
      return clip.glitch ? null : { ...clip, glitch: { amount: 0.5, every: 1.2, seed: Math.round(clip.start * 1000) % 1e5 } };
    case 'motionBlur':
      return clip.motionBlur ? null : { ...clip, motionBlur: 0.5 };
    case 'stabilise':
      return clip.stabilise || clip.still ? null : { ...clip, stabilise: true };
    case 'ramp':
      return clip.ramp || !moving ? null : { ...clip, ramp: cleanRamp(RAMP_PRESETS[0].points(Math.max(0.05, videoInsertEnd(clip, limit) - clip.start))) };
    case 'shake':
      return shakeClip(clip, limit, SHAKE_KINDS[0].id, 1);
    default:
      return null;
  }
};

export const ClipFxPage: React.FC<{
  /** What a click puts it on: a clip's name, or null with no clip there. */
  target: string | null;
  onAdd: (id: ClipFxId) => void;
  onPreview?: (id: ClipFxId | null) => void;
  /** It goes on V1: only what V1 can have is on. */
  onV1?: boolean;
  /** The Effects Library's one search. */
  query?: string;
}> = ({ target, onAdd, onPreview, onV1 = false, query }) => {
  const found = findClipFx(query ?? '');
  const groups = [...new Set(CLIP_FX.map((f) => f.group))];
  return (
    <div className="flex flex-col gap-3">
      {query === undefined && (
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-400 border-b border-edge pb-1.5">
          <span className="shrink-0">Adds to</span>
          <span className="min-w-0 truncate font-semibold text-slate-100">{target ?? 'a clip on V2 or above: put the playhead over one'}</span>
        </div>
      )}
      {groups.map((group) => {
        const shown = CLIP_FX.filter((f) => f.group === group && found.includes(f.id));
        if (shown.length === 0) return null;
        return (
          <section key={group} aria-label={group} className="flex flex-col gap-1.5">
            {query === undefined && <h4 className="text-[11px] font-semibold text-slate-400">{group}</h4>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-1.5">
              {shown.map(({ id, label, icon: FxIcon, hint }) => {
                // A blur box is a clip of its own: it needs no clip under the playhead.
                const off = id !== 'blur' && (!target || (onV1 && !V1_FX.includes(id)));
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={off}
                    onClick={() => {
                      onPreview?.(null);
                      onAdd(id);
                    }}
                    onPointerEnter={() => onPreview?.(id)}
                    onPointerLeave={() => onPreview?.(null)}
                    onFocus={() => onPreview?.(id)}
                    onBlur={() => onPreview?.(null)}
                    title={onV1 && off ? `${label}: for a clip on V2 or above, not the video itself` : `${label}: ${hint}`}
                    data-lib-card={`clipfx:${id}`}
                    draggable={!off || undefined}
                    onDragStart={(e) => startCardDrag(e, `clipfx:${id}`)}
                    className="group flex flex-col gap-1 p-2.5 min-w-0 rounded-md bg-slate-800 text-left hover:bg-slate-700 disabled:opacity-45 disabled:hover:bg-slate-800 cursor-default"
                  >
                    <FxIcon className="w-4 h-4 text-slate-300 group-hover:text-white" />
                    <span className="max-w-full truncate text-[12px] text-slate-100">{label}</span>
                    <span className="text-[10px] leading-[14px] text-slate-400 whitespace-normal">{hint}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
};

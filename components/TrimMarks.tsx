import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { edgeDoer, edgeLetsGo, edgePick, pickEdge, subscribeEdgePick, type EdgeDoer, type EdgeOwner } from '../services/edgePick';
import { formatFrames, timecodeFps } from '../services/timecode';

/*
 * What a trim looks like on every track, as in DaVinci Resolve (user's recording, 2027-01-01): the picked edge lit
 * green with a glow at its foot, white lines as far as it can still go out, and beside the pointer how many frames it
 * moved over the length the clip has now.
 */

const GREEN = '#22dd1a';

/** An edge that is picked or held, inside the clip's own box. */
export const EdgeLight: React.FC<{ side: 'start' | 'end' }> = ({ side }) => {
  const at = side === 'start' ? 'left' : 'right';
  const fade = `linear-gradient(to ${side === 'start' ? 'right' : 'left'}, ${GREEN}, transparent)`;
  return (
    <span aria-hidden="true" data-edge-light={side} className="absolute inset-y-0 z-[14] w-[10px] pointer-events-none" style={{ [at]: 0 }}>
      <span className="absolute inset-y-0 w-[2px]" style={{ [at]: 0, background: GREEN }} />
      <span className="absolute inset-x-0 top-0 h-px" style={{ background: fade }} />
      <span className="absolute inset-x-0 bottom-0 h-[18px] max-h-[40%]" style={{ background: fade }} />
    </span>
  );
};

/** How far a held edge can go, as white lines over and under its track. */
export const TrimReach: React.FC<{ className?: string; style: React.CSSProperties }> = ({ className = 'inset-y-0', style }) => (
  <span aria-hidden="true" data-trim-reach="" className={`absolute z-[13] border-y border-white/85 pointer-events-none ${className}`} style={style} />
);

export interface TrimTold {
  /** The pointer, on the window. */
  x: number;
  y: number;
  side: 'start' | 'end' | 'cut';
  /** How far the edge moved, seconds: later is more. */
  by: number;
  /** How long the clip is now; not told for a cut, where two change. */
  length?: number;
  /** What it landed on, or what holds it there. */
  note?: string | null;
  stuck?: boolean;
}
const TIP_ROOM = 150;
/** Beside the pointer, over everything: clear of the edge, so an end is told on its left and a start on its right. */
export const TrimTip: React.FC<TrimTold> = ({ x, y, side, by, length, note, stuck }) => {
  const onLeft = side === 'end' ? x > TIP_ROOM : x > window.innerWidth - TIP_ROOM;
  const top = Math.min(side === 'cut' ? y + 14 : y - 18, window.innerHeight - 76);
  const fps = timecodeFps();
  return createPortal(
    <div
      data-trim-tip=""
      role="status"
      className="fixed z-[1000] px-4 py-1.5 bg-black/80 text-center font-semibold tabular-nums whitespace-nowrap pointer-events-none text-[13px] leading-[18px]"
      style={{ top, ...(onLeft ? { right: window.innerWidth - x + 12 } : { left: x + 14 }) }}
    >
      <div className="text-[#f1f1f1]">{formatFrames(by, fps, true)}</div>
      {length !== undefined && <div className="text-[#9b9b9b]">{formatFrames(length, fps)}</div>}
      {note && <div className={`font-normal text-[11px] leading-[15px] ${stuck ? 'text-[#fca5a5]' : 'text-[#a5f3fc]'}`}>{note}</div>}
    </div>,
    document.body
  );
};

/** The edge picked now, and what this lane does with its own. */
export const useEdgePick = (owner: EdgeOwner, doer: EdgeDoer) => {
  const live = useRef(doer);
  live.current = doer;
  useEffect(() => edgeDoer(owner, { step: (pick, frames) => live.current.step(pick, frames), join: (pick) => live.current.join(pick) }), [owner]);
  // A press anywhere lets it go, before anything else hears it: one on an edge then picks that. Keys that go elsewhere too.
  useEffect(() => {
    const press = () => pickEdge(null);
    const key = (e: KeyboardEvent) => edgeLetsGo(e) && pickEdge(null);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('keydown', key, true);
    };
  }, []);
  const pick = useSyncExternalStore(subscribeEdgePick, edgePick);
  return pick?.owner === owner ? pick : null;
};

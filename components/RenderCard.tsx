import React from 'react';
import { Zap } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import type { RenderState } from '../services/rendered';

/** Render in place, in the Inspector: a clip's, or a stretch of V1's. */
export const RenderCard: React.FC<{ state: RenderState; heavy: boolean; share: number | null; onStart: () => void; onStop: () => void; onOff: () => void; disabled?: boolean }> = ({ state, heavy, share, onStart, onStop, onOff, disabled }) => {
  const button = 'h-7 px-2.5 rounded-md bg-white/5 hover:bg-white/10 disabled:opacity-40 text-[11.5px] text-slate-200 whitespace-nowrap cursor-default';
  return (
    <InspectorCard icon={Zap} title="Render in place" value={share !== null ? `${Math.round(share * 100)} %` : state === 'ready' ? 'on' : state === 'old' ? 'out of date' : heavy ? 'heavy to play' : 'off'} foldable={false}>
      {share !== null && (
        <span role="progressbar" aria-valuenow={Math.round(share * 100)} className="block h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <span className="block h-full bg-emerald-400" style={{ width: `${share * 100}%` }} />
        </span>
      )}
      <div className="flex flex-wrap gap-1.5">
        {share !== null ? (
          <button type="button" className={button} onClick={onStop}>Stop</button>
        ) : (
          <>
            {state !== 'ready' && (
              <button type="button" disabled={disabled} className={heavy || state === 'old' ? `${button} !bg-indigo-500 hover:!bg-indigo-400 !text-white` : button} onClick={onStart}>
                {state === 'old' ? 'Render again' : 'Render in place'}
              </button>
            )}
            {state !== 'none' && (
              <button type="button" className={button} onClick={onOff} title="Its own file and settings play again; the render is thrown away">Back to the original</button>
            )}
          </>
        )}
      </div>
      <p className="text-[11px] leading-snug text-slate-500">
        {state === 'ready' ? 'One ready-made file plays here. The MP4 is still made from the original.' : state === 'old' ? 'Changed since it was rendered, so it plays as it is.' : 'Makes its effects into one file, so it plays smoothly here. The MP4 is always made from the original.'}
      </p>
    </InspectorCard>
  );
};

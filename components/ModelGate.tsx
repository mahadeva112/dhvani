import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { NO_GRAPHICS, fetchModel, hasGraphics, modelState, stopModel, type ModelSet, type ModelState } from '../services/aiModel';

/*
 * What stands before a tool whose AI part is not on this computer yet: what it
 * is for, how big it is, and the download, begun only by the user's press.
 */

export const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
export const gateButton = 'h-7 px-2.5 shrink-0 rounded-md border border-[#2a2c32] bg-[#1b1d21] hover:bg-[#24262b] disabled:opacity-40 text-[11.5px] text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-default';

export interface ModelGateState {
  part: ModelState | null;
  /** Whether this computer can run it; true until known. */
  able: boolean;
  ready: boolean;
  trouble: string | null;
  get: () => Promise<void>;
  stop: () => void;
}
export const useModel = (set: ModelSet): ModelGateState => {
  const [part, setPart] = useState<ModelState | null>(null);
  const [able, setAble] = useState(true);
  const [trouble, setTrouble] = useState<string | null>(null);
  const get = async () => {
    setTrouble(null);
    try {
      await fetchModel(set, setPart);
    } catch (err) {
      setPart(await modelState(set).catch(() => null));
      if ((err as Error).name !== 'AbortError') setTrouble((err as Error).message);
    }
  };
  useEffect(() => {
    let gone = false;
    void hasGraphics().then((yes) => !gone && setAble(yes));
    void modelState(set).then(
      (s) => {
        if (gone) return;
        setPart(s);
        // It was coming already, from another window or before this was closed.
        if (s.going) void get();
      },
      () => undefined
    );
    return () => {
      gone = true;
    };
  }, [set]);
  return { part, able, ready: Boolean(part?.ready) && able, trouble, get, stop: () => void stopModel(set).then(setPart) };
};

/** Shown until the part is ready; nothing once it is. `why`: what it is for, in a sentence. */
export const ModelGate: React.FC<{ model: ModelGateState; why: React.ReactNode }> = ({ model, why }) => {
  const { part, able, trouble, get, stop } = model;
  if (!able) return <p className="text-[11.5px] text-slate-500">{NO_GRAPHICS}</p>;
  if (!part || part.ready) return null;
  return (
    <div className="flex flex-col gap-2">
      {part.going ? (
        <div className="flex items-center gap-2">
          <div role="progressbar" aria-label="Downloading" aria-valuenow={Math.round((100 * part.have) / part.bytes)} aria-valuemin={0} aria-valuemax={100} className="flex-1 h-1 rounded-full bg-[#2a2c32] overflow-hidden">
            <div className="h-full bg-indigo-400" style={{ width: `${(100 * part.have) / part.bytes}%` }} />
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
            {mb(part.have)} of {mb(part.bytes)}
          </span>
          <button type="button" onClick={stop} aria-label="Stop the download" title="Stop the download" className="w-6 h-6 shrink-0 rounded grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 cursor-default">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <>
          <p className="text-[11.5px] text-slate-400">{why}</p>
          <button type="button" onClick={() => void get()} className={`${gateButton} self-start`} title={`${part.name}, ${part.license}, from Hugging Face`}>
            <Download className="w-3.5 h-3.5" /> Download · {mb(part.bytes)}
          </button>
        </>
      )}
      {trouble && <p role="alert" className="text-[11.5px] text-amber-300">{trouble}</p>}
    </div>
  );
};

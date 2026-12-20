import React, { useEffect, useState } from 'react';
import { Cpu, Film, Lock, Minimize2 } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import {
  formatBytes,
  smallerBytesGuess,
  smallerMinutesGuess,
  SMALLER_ASK_BYTES,
  SMALLER_HEIGHTS,
  type SmallerHeight,
} from '../services/smallerVideo';
import { canLink } from '../services/fileLinks';

export type AddVideoChoice = SmallerHeight | 'keep';

const NOTES: Record<SmallerHeight, string> = {
  720: 'Clear',
  480: 'Enough for review',
  360: 'Smallest · soft',
};

/**
 * Mock 2: the window a big video opens when it is added (and Make video
 * smaller in Projects opens for an old project). Each choice shows its size
 * as a bar against the original's, so how much smaller is seen at a glance.
 * Nothing is saved until a choice is made; Cancel adds nothing.
 */
export const AddVideoWindow: React.FC<{
  file: File;
  /** The video's length and picture size, when the page could read them. */
  info: { duration: number; width: number; height: number } | null;
  /** The encoder a copy would use ("NVIDIA", "Processor"), or null while asked or unknown. */
  encoder: string | null;
  /** 'adding': a video being added (Keep original, the same-from-now-on box); 'existing': an old project's video. */
  mode: 'adding' | 'existing';
  onChoose: (choice: AddVideoChoice, always: boolean) => void;
  onCancel: () => void;
}> = ({ file, info, encoder, mode, onChoose, onCancel }) => {
  const sourceHeight = info?.height ?? null;
  // Only heights below the video's own are offered.
  const usable = SMALLER_HEIGHTS.filter((h) => sourceHeight === null || h < sourceHeight);
  const [choice, setChoice] = useState<AddVideoChoice>(usable.includes(480) ? 480 : (usable[0] ?? 'keep'));
  const [always, setAlways] = useState(false);
  // The window opens before the video's size is read: once it is, a height no smaller than the video's own is not kept.
  useEffect(() => {
    if (choice !== 'keep' && !usable.includes(choice)) setChoice(usable.includes(480) ? 480 : (usable[0] ?? 'keep'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceHeight]);
  const seconds = info?.duration ?? 0;
  const sizeOf = (h: SmallerHeight) => (seconds > 0 ? smallerBytesGuess(seconds, h, file.size) : null);

  const row = (id: AddVideoChoice, label: string, sub: string, bytes: number | null, disabled = false) => {
    const on = choice === id;
    const share = bytes === null ? 0 : Math.max(0.03, Math.min(1, bytes / file.size));
    return (
      <button
        key={String(id)}
        type="button"
        role="radio"
        aria-checked={on}
        disabled={disabled}
        onClick={() => setChoice(id)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-default disabled:opacity-40 disabled:pointer-events-none ${
          on ? 'border-indigo-400/70 bg-indigo-500/10' : 'border-edge bg-slate-950/60 hover:bg-slate-800/50'
        }`}
      >
        <span className={`w-4 h-4 shrink-0 rounded-full border-[1.5px] flex items-center justify-center ${on ? 'border-indigo-400' : 'border-slate-600'}`}>
          {on && <span className="w-2 h-2 rounded-full bg-indigo-400" />}
        </span>
        <span className="w-36 shrink-0 min-w-0">
          <span className="block text-[13px] font-semibold text-slate-100">{label}</span>
          <span className="block text-[11px] text-slate-500 truncate">{sub}</span>
        </span>
        <span className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
          <span className={`block h-full rounded-full ${id === 'keep' ? 'bg-slate-500' : 'bg-indigo-400'}`} style={{ width: `${share * 100}%` }} />
        </span>
        <span className="w-16 shrink-0 text-right font-mono text-[12px] tabular-nums text-slate-200">
          {bytes === null ? <span className="text-slate-600">…</span> : id === 'keep' ? formatBytes(bytes) : `~${formatBytes(bytes)}`}
        </span>
      </button>
    );
  };

  const picked = choice === 'keep' ? null : choice;
  const minutes = picked && seconds > 0 ? smallerMinutesGuess(seconds, encoder) : null;

  return (
    <ToolWindow
      onClose={onCancel}
      title={mode === 'adding' ? 'Add video' : 'Make video smaller'}
      subtitle={mode === 'adding' ? 'A smaller copy keeps Dhvani light' : 'Frees space taken by this project'}
      icon={Film}
      tone="indigo"
      widthClassName="max-w-[36rem]"
      bodyClassName="px-5 py-4"
      footer={
        <>
          <span className="flex-1 text-[11.5px] text-slate-500">Your file on this computer is never changed.</span>
          <button type="button" onClick={onCancel} className={toolSecondaryButton}>
            Cancel
          </button>
          <button type="button" onClick={() => onChoose(choice, mode === 'adding' && always)} className={toolPrimaryButton} disabled={mode === 'existing' && !picked}>
            {picked ? (
              <>
                <Minimize2 className="w-4 h-4" />
                {mode === 'adding' ? `Add ${picked}p copy` : `Make ${picked}p copy`}
              </>
            ) : (
              'Add original'
            )}
          </button>
        </>
      }
    >
      <div className="flex items-center gap-3 mb-3">
        <span className="w-16 h-10 rounded-lg bg-gradient-to-br from-slate-700 to-slate-800 grid place-items-center text-slate-400 shrink-0">
          <Film className="w-5 h-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-slate-100 truncate" title={file.name}>
            {file.name}
          </span>
          <span className="block font-mono text-[11.5px] tabular-nums text-slate-400">
            {info ? `${info.width}×${info.height} · ` : ''}
            {seconds > 0 ? `${new Date(seconds * 1000).toISOString().slice(seconds >= 3600 ? 11 : 14, 19)} · ` : ''}
            <span className="text-amber-300">{formatBytes(file.size)}</span>
          </span>
        </span>
      </div>
      <p className="text-[12.5px] text-slate-400 leading-relaxed mb-3">
        {mode === 'adding'
          ? `${
              file.size <= SMALLER_ASK_BYTES && sourceHeight !== null
                ? `This video is ${Math.min(info?.width ?? sourceHeight, sourceHeight)}p: playing it at full size is heavy on a slower computer.`
                : 'This video is big.'
            } Add a smaller copy to keep Dhvani light? Only the picture gets smaller; the sound stays exactly the same.`
          : 'Dhvani keeps a smaller copy in place of this video. Only the picture gets smaller; the sound stays exactly the same.'}
      </p>
      <div role="radiogroup" aria-label="Video size" className="flex flex-col gap-1.5">
        {SMALLER_HEIGHTS.map((h) =>
          row(h, `${h}p`, usable.includes(h) ? NOTES[h] : 'Not smaller than this video', sizeOf(h), !usable.includes(h))
        )}
        {mode === 'adding' && row('keep', 'Keep original', 'Full size, as today', file.size)}
      </div>
      {choice === 'keep' && (
        <p className="mt-2 text-[11.5px] text-amber-300/90 leading-relaxed">
          {canLink()
            ? `Dhvani keeps a link to it, not a copy, but plays all ${formatBytes(file.size)} at full size. On a slower computer it can freeze while it does.`
            : `Dhvani saves and plays all ${formatBytes(file.size)} of the original. On a slower computer it can freeze while it does.`}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
        {encoder && (
          <span className="inline-flex items-center gap-1 text-slate-400">
            <Cpu className="w-3.5 h-3.5" />
            {encoder === 'Processor' ? 'Made on the processor' : `${encoder} encoder · fast`}
          </span>
        )}
        <span className="inline-flex items-center gap-1 text-emerald-300/90">
          <Lock className="w-3.5 h-3.5" />
          Sound copied as it is
        </span>
        {minutes !== null && (
          <span className="text-slate-500">
            About {minutes} min{mode === 'adding' ? ' · you can transcribe meanwhile' : ''}
          </span>
        )}
      </div>
      {mode === 'adding' && (
        <label className="mt-3 flex items-center gap-2 text-[12.5px] text-slate-300 cursor-default select-none">
          <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} className="w-4 h-4 accent-indigo-500" />
          Do the same for big videos from now on, without asking
        </label>
      )}
    </ToolWindow>
  );
};

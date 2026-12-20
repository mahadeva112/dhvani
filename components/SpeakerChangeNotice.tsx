import React from 'react';
import { Mic, RefreshCw, X } from 'lucide-react';

/** "4, 6, 7", or the first few and how many more. */
const lineList = (numbers: number[], shown = 8) =>
  numbers.length <= shown ? numbers.join(', ') : `${numbers.slice(0, shown).join(', ')} and ${numbers.length - shown} more`;

/**
 * Review, once dubbed: lines given to another speaker since the dub
 * (services/speakerChange.ts). Their dub is still in the old voice; Retake
 * voices only them, in the new speaker's voice, in the same words.
 */
export const SpeakerChangeNotice: React.FC<{
  /** Lines a retake can voice in their new speaker's voice, by their first cue's number. */
  retakeLines: number[];
  /** New speakers of those lines who have no voice of their own yet. */
  noVoice: string[];
  /** Lines only Sync again can voice: their cues are now said by more than one speaker, or they changed otherwise too. */
  syncLines: number[];
  /** Roughly what the retakes cost, in ElevenLabs credits. */
  credits: number;
  running: { done: number; of: number } | null;
  /** Something else is voicing (a take, a sync): the retake waits. */
  busy?: boolean;
  onRetake: () => void;
  onStop: () => void;
  onPickVoice: (speaker: string) => void;
}> = ({ retakeLines, noVoice, syncLines, credits, running, busy, onRetake, onStop, onPickVoice }) => {
  if (!retakeLines.length && !syncLines.length && !running) return null;
  const n = retakeLines.length;
  return (
    <div role="status" className="flex flex-col gap-1.5 bg-slate-900/90 border border-amber-500/40 rounded-2xl px-3 py-2 text-[13px]">
      {running ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <RefreshCw className="w-4 h-4 text-amber-300 animate-spin shrink-0" />
          <span className="text-slate-100 flex-1">
            Retaking in the new voice: <span className="tabular-nums">{Math.min(running.done + 1, running.of)} of {running.of}</span>
          </span>
          <button
            type="button"
            onClick={onStop}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-600 hover:bg-slate-800 text-[12.5px] font-medium text-slate-100 cursor-default"
            title="Stop after the line being voiced now. Lines already retaken keep their new take."
          >
            <X className="w-3.5 h-3.5" /> Stop
          </button>
        </div>
      ) : (
        n > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Mic className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-slate-100 flex-1 min-w-[16rem]">
              {n === 1 ? 'Line' : 'Lines'} {lineList(retakeLines)} {n === 1 ? 'has' : 'have'} another speaker now; the dub still plays {n === 1 ? 'it' : 'them'} in the old voice.
              {noVoice.length > 0 && <span className="text-amber-300"> {noVoice.join(', ')} {noVoice.length === 1 ? 'needs' : 'need'} a voice first.</span>}
            </span>
            {noVoice.map((speaker) => (
              <button
                key={speaker}
                type="button"
                onClick={() => onPickVoice(speaker)}
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-amber-500/60 text-amber-200 hover:bg-amber-500/10 text-[12.5px] font-medium cursor-default"
              >
                Pick a voice for {speaker}
              </button>
            ))}
            <button
              type="button"
              onClick={onRetake}
              disabled={noVoice.length > 0 || busy}
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:hover:bg-indigo-500 text-[12.5px] font-medium text-white cursor-default"
              title={
                noVoice.length > 0
                  ? 'Give the new speaker a voice first.'
                  : `Voices only ${n === 1 ? 'this line' : `these ${n} lines`} again, in the same words, and puts each new take where the line is. About ${credits} credits.`
              }
            >
              Retake {n} {n === 1 ? 'line' : 'lines'} <span className="font-normal opacity-80">· about {credits} credits</span>
            </button>
          </div>
        )
      )}
      {syncLines.length > 0 && (
        <p className="text-[12px] text-slate-400">
          {syncLines.length === 1 ? 'Line' : 'Lines'} {lineList(syncLines)} changed speaker and more (a line now said by two speakers, or cut, joined or retimed): Sync again voices {syncLines.length === 1 ? 'it' : 'them'}.
        </p>
      )}
    </div>
  );
};

/** On a line's speaker chip: its dub is still in the voice of the speaker it had. */
export const OldVoiceMark: React.FC<{ from: string }> = ({ from }) => (
  <span
    className="ml-1 inline-flex items-center h-[18px] px-1.5 rounded-full bg-amber-400/12 text-amber-300 text-[10.5px] font-medium align-middle whitespace-nowrap"
    title={`The dub still plays this line in ${from}'s voice. Retake voices it in the new speaker's.`}
  >
    Old voice
  </span>
);

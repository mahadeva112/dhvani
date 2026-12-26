import React from 'react';
import type { VoiceRate } from '../services/voiceRate';
import { QUICK_RATE } from '../services/linePlaces';

export interface FitToVoiceProps {
  /** Translation sizes each cue for the voice's speaking rate. */
  fitToVoice?: boolean;
  /** Omitted hides the switch. */
  onFitToVoiceChange?: (on: boolean) => void;
  /** The dub voice's measured speaking rate, or null before its sample is read. */
  voiceRate?: VoiceRate | null;
  voiceName?: string;
  /** How many speakers' own voices have been measured too; their cues are sized for those. */
  ownVoiceRates?: number;
}

/** "Fit to the voice's speed": one setting, on the Translate card and in the Re-translate window. */
export const FitToVoiceSwitch: React.FC<FitToVoiceProps & { targetLanguage: string; disabled?: boolean }> = ({
  fitToVoice = true,
  onFitToVoiceChange,
  voiceRate = null,
  voiceName = '',
  ownVoiceRates = 0,
  targetLanguage,
  disabled,
}) =>
  onFitToVoiceChange ? (
    <button
      type="button"
      role="switch"
      aria-checked={fitToVoice}
      disabled={disabled}
      onClick={() => onFitToVoiceChange(!fitToVoice)}
      title={`Each line is translated to about the syllables its voice can say in the time the speaker took, without dropping meaning.${
        ownVoiceRates > 0 ? ` ${ownVoiceRates} speaker${ownVoiceRates > 1 ? 's have their' : ' has their'} own voice measured too.` : ''
      }`}
      className="flex items-start gap-2.5 text-left disabled:opacity-60 cursor-default"
    >
      <span
        className={`relative w-[30px] h-[17px] mt-0.5 rounded-full shrink-0 transition-colors ${fitToVoice ? 'bg-indigo-500' : 'bg-slate-700'}`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-[2px] w-[13px] h-[13px] rounded-full bg-slate-100 transition-[left] ${fitToVoice ? 'left-[15px]' : 'left-[2px]'}`}
        />
      </span>
      {/* Said in full: buttons keep to one line everywhere else (index.css). */}
      <span className="min-w-0 flex-1 whitespace-normal">
        <span className="block text-[12.5px] font-medium text-slate-100">Fit to the voice's speed</span>
        <span className="block text-[11px] text-slate-500 leading-snug">
          {!fitToVoice
            ? 'Lines keep their natural length. Some may run long in the dub.'
            : `${
                voiceRate
                  ? `${voiceName || 'Your voice'} speaks ${targetLanguage} at ${voiceRate.syllablesPerSecond.toFixed(1)} syllables/s`
                  : `${voiceName ? `${voiceName} is not measured yet` : 'No voice picked yet'}, so the usual ${targetLanguage} speed is used`
              }. A line still too long is read up to ${QUICK_RATE}× faster.`}
        </span>
      </span>
    </button>
  ) : null;

import React, { useState } from 'react';
import { AnchoredPopover } from '../AnchoredPopover';
import { commaGapsOf } from '../../services/voiceCommas';

/**
 * Voice commas on Review's open line (mock, 2026-12-30): how many commas only
 * the voice gets, and the card that shows where. The words in the script are
 * never touched: a comma is put in or taken out between two words here, and
 * the line's share of the original's time follows.
 */

const count = (n: number) => (n === 0 ? 'No voice commas' : `${n} voice comma${n === 1 ? '' : 's'}`);
const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

export interface VoiceCommasProps {
  /** The cue's dub line. */
  text: string;
  /** Its commas, as letters of the cue said before each. */
  at: number[];
  /** The app's own choice for it. */
  auto: number[];
  /** Letters of the cue at which the original pauses. */
  pauses: number[];
  /** The whole line's share of the original's time, once placed: without commas and with them; null while it isn't known. */
  fills: { plain: number; now: number } | null;
  /** The voice has read this line already: a change means it is read again at the next Sync. */
  voiced: boolean;
  /** A comma can stand after its last word: the line goes on in the next cue. */
  goesOn: boolean;
  onChange: (at: number[]) => void;
}

export const VoiceCommasChip: React.FC<VoiceCommasProps & { open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange, ...card }) => {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const n = card.at.length;
  return (
    <>
      <button
        ref={setButton}
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        title="Commas only the voice hears. The script has none of them."
        className={`h-[22px] px-2 rounded-md text-[12px] whitespace-nowrap cursor-default ${
          open ? 'bg-indigo-500/30 text-white' : n > 0 ? 'bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/30 hover:text-white' : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
        }`}
      >
        {count(n)}
      </button>
      {open && (
        <AnchoredPopover anchor={button} onClose={() => onOpenChange(false)} width={560} height={260} fitContent spill label="Voice commas">
          <VoiceCommasCard {...card} />
        </AnchoredPopover>
      )}
    </>
  );
};

export const VoiceCommasCard: React.FC<VoiceCommasProps> = ({ text, at, auto, pauses, fills, voiced, goesOn, onChange }) => {
  const gaps = commaGapsOf(text);
  const here = new Set(at);
  const paused = new Set(pauses);
  const last = gaps.length - 1;
  const toggle = (letters: number) => onChange((here.has(letters) ? at.filter((n) => n !== letters) : [...at, letters]).sort((a, b) => a - b));
  const now = fills ? Math.round(fills.now * 100) : null;
  const plain = fills ? Math.round(fills.plain * 100) : null;
  const tone = now === null ? null : now > 103 ? 'long' : now >= 85 ? 'good' : 'short';
  const button = 'h-7 px-3 rounded-lg border border-slate-700 text-[12.5px] text-slate-200 whitespace-nowrap cursor-default hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent';
  return (
    <div className="p-3 text-slate-200">
      <h3 className="text-[13px] font-semibold text-slate-50">Voice commas</h3>
      <p className="mt-0.5 text-[12px] text-slate-400">Click between two words to add or remove one. Your script and subtitles stay as they are.</p>
      <div className="my-2.5 flex flex-wrap items-center text-[17px] leading-[30px] text-slate-50">
        {gaps.map((gap, k) => (
          <React.Fragment key={k}>
            <span>{gap.word}</span>
            {(k < last || goesOn) &&
              (gap.marked ? (
                <span className="w-[7px]" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggle(gap.letters)}
                  aria-pressed={here.has(gap.letters)}
                  aria-label={`Comma after ${gap.word}`}
                  title={paused.has(gap.letters) ? 'The original pauses here' : undefined}
                  className={`relative inline-flex h-[24px] items-end justify-center rounded-[5px] pb-[9px] text-[20px] font-bold leading-[8px] cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 ${
                    here.has(gap.letters) ? 'mx-1 w-[16px] bg-indigo-500 text-white' : 'w-[16px] text-transparent hover:bg-slate-700 hover:text-slate-300'
                  }`}
                >
                  ,{paused.has(gap.letters) && <span className="absolute -bottom-[5px] left-[3px] right-[3px] h-[2px] rounded-full bg-slate-400" />}
                </button>
              ))}
          </React.Fragment>
        ))}
      </div>
      {now !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-700">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ${tone === 'good' ? 'bg-emerald-400' : tone === 'long' ? 'bg-rose-400' : 'bg-amber-400'}`}
            style={{ width: `${Math.min(100, now)}%` }}
          />
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <span className={`mr-auto text-[12.5px] tabular-nums ${tone === 'good' ? 'text-emerald-300' : tone === 'long' ? 'text-rose-300' : 'text-amber-300'}`}>
          {now !== null && `Fills about ${plain !== null && plain !== now ? `${plain}% → ` : ''}${now}% of the original${tone === 'long' ? ', too long' : tone === 'short' ? ', still short' : ''}`}
        </span>
        <button type="button" className={button} disabled={same(at, auto)} onClick={() => onChange(auto)}>
          Auto
        </button>
        <button type="button" className={button} disabled={at.length === 0} onClick={() => onChange([])}>
          None
        </button>
      </div>
      {(pauses.length > 0 || voiced) && (
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-slate-400">
          {pauses.length > 0 && (
            <>
              <span className="h-[2px] w-3 rounded-full bg-slate-400" />
              The original pauses here
            </>
          )}
          {voiced && <span className={pauses.length > 0 ? 'ml-auto' : ''}>A change is voiced at the next Sync.</span>}
        </p>
      )}
    </div>
  );
};

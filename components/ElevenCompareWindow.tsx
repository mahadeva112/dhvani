import React, { useMemo } from 'react';
import { Check, Columns2, Play } from 'lucide-react';
import type { AudioSegment, ElevenTranslation } from '../types';
import { ToolWindow } from './ToolWindow';
import { ElevenMark } from './ElevenTranslationCard';

const stamp = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const textOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';

/**
 * Compare (Pro): Dhvani's and ElevenLabs' translations side by side, one row
 * per line with the original on top. Use puts that side's line in the script
 * (one Undo step each); the two buttons above take one side for every line.
 * Dhvani's line is in use until the user picks otherwise.
 */
export const ElevenCompareWindow: React.FC<{
  segments: AudioSegment[];
  run: ElevenTranslation;
  onPick: (cueIds: string[], which: 'eleven' | 'dhvani') => void;
  onHear?: (start: number, end: number) => void;
  onClose: () => void;
}> = ({ segments, run, onPick, onHear, onClose }) => {
  const rows = useMemo(
    () =>
      segments.map((seg) => {
        const id = String(seg.id);
        const eleven = run.lines?.[id] || '';
        const now = textOf(seg);
        const usingEleven = Boolean(eleven) && now === eleven;
        const dhvani = usingEleven ? run.picked?.[id]?.text ?? '' : now;
        return { seg, id, eleven, dhvani, usingEleven, flag: run.flags?.[id] };
      }),
    [segments, run]
  );
  const onEleven = rows.filter((r) => r.usingEleven).length;
  const ids = rows.map((r) => r.id);

  const side = (
    who: 'dhvani' | 'eleven',
    text: string,
    using: boolean,
    row: (typeof rows)[number]
  ) => {
    const empty = !text.trim();
    const canBack = who === 'dhvani' && row.usingEleven && Boolean(run.picked?.[row.id]);
    const canUse = who === 'eleven' ? !empty && !using : canBack;
    return (
      <div
        className={`min-w-0 rounded-lg border px-3 py-2 flex flex-col gap-1.5 ${
          using ? 'border-indigo-500/70 bg-indigo-500/[0.07]' : 'border-edge bg-slate-950/40'
        }`}
      >
        <div className="flex items-center gap-2">
          {who === 'eleven' ? <ElevenMark className="w-4 h-4 text-[7.5px] rounded" /> : null}
          <span className="text-[10.5px] font-semibold text-slate-400">{who === 'eleven' ? 'ElevenLabs' : 'Dhvani'}</span>
          {who === 'eleven' && row.flag === 'split' && (
            <span className="text-[10px] text-slate-500" title="ElevenLabs said this in one longer line; it was cut between words here.">
              · cut from a longer line
            </span>
          )}
          <span className="ml-auto" />
          {using ? (
            <span className="h-6 px-2 rounded-md bg-indigo-600/90 text-[11px] font-semibold text-white flex items-center gap-1">
              <Check className="w-3 h-3" /> Using
            </span>
          ) : (
            <button
              type="button"
              disabled={!canUse}
              onClick={() => onPick([row.id], who)}
              className="h-6 px-2.5 rounded-md border border-slate-600 hover:bg-slate-800 text-[11px] font-medium text-slate-200 disabled:opacity-30 cursor-default"
              title={!canUse && who === 'dhvani' && row.usingEleven ? 'Edited by hand since; edit it in Review' : undefined}
            >
              Use
            </button>
          )}
        </div>
        <p lang="" className={`text-[13px] leading-snug ${empty ? 'text-slate-600 italic' : using ? 'text-slate-100' : 'text-slate-300'}`}>
          {empty ? (who === 'eleven' ? 'ElevenLabs has no words here.' : 'No line yet.') : text}
        </p>
      </div>
    );
  };

  return (
    <ToolWindow
      onClose={onClose}
      title="Compare translations"
      subtitle={`Both translations are ready · ${rows.length} ${rows.length === 1 ? 'line' : 'lines'}`}
      icon={Columns2}
      tone="indigo"
      widthClassName="max-w-[64rem]"
      heightClassName="h-[86vh]"
      headerExtra={
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPick(ids, 'dhvani')}
            className="h-8 px-3 rounded-lg border border-slate-600 hover:bg-slate-800 text-[12px] font-medium text-slate-100 cursor-default"
          >
            Take all Dhvani
          </button>
          <button
            type="button"
            onClick={() => onPick(ids, 'eleven')}
            className="h-8 px-3 rounded-lg border border-slate-600 hover:bg-slate-800 text-[12px] font-medium text-slate-100 cursor-default"
          >
            Take all ElevenLabs
          </button>
        </span>
      }
      footer={
        <div className="flex items-center gap-3 w-full">
          <span className="text-[12px] text-slate-400">
            ElevenLabs on {onEleven} of {rows.length} lines. Every pick is one Undo step; edit any line later in Review.
          </span>
          <span className="ml-auto" />
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold cursor-default">
            Done
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        {rows.map((row) => (
          <div key={row.id} className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 min-w-0">
              {onHear && (
                <button
                  type="button"
                  onClick={() => onHear(row.seg.startTime, row.seg.endTime)}
                  aria-label="Hear the original"
                  title="Hear the original"
                  className="w-6 h-6 rounded-full border border-edge hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-default"
                >
                  <Play className="w-2.5 h-2.5 ml-px text-slate-300" />
                </button>
              )}
              <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                {stamp(row.seg.startTime)} – {stamp(row.seg.endTime)}
              </span>
              <span className="text-[12.5px] text-slate-400 truncate">{row.seg.textSource || row.seg.originalText || ''}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {side('dhvani', row.dhvani, !row.usingEleven, row)}
              {side('eleven', row.eleven, row.usingEleven, row)}
            </div>
          </div>
        ))}
      </div>
    </ToolWindow>
  );
};

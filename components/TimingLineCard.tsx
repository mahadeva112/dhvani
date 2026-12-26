import React from 'react';
import { Mic } from 'lucide-react';
import type { SyncUnitReport as SyncUnit } from '../services/syncService';
import { hueOf } from './lineColors';

/**
 * Edit timing's line card (Mock A, 2026-12-10): under the lanes, the line at the playhead while
 * playing, else the one picked on the lanes, else the next one along (so it is never empty): its number in the line's colour, who says it and when,
 * the original's sentence small above and the dub's large below. While playing, the dub's
 * words light up as they go by (spread evenly over the line, a guide rather than a measure).
 * Always one height, so the buttons under it never jump between short and long lines:
 * each sentence shows at most two lines, all of it in the tooltip.
 * `flat` (Mock C, 2026-12-11): no card of its own, a band of the Edit timing panel whose left
 * column lines up with the track heads.
 * `bar` (Mock B, 2026-12-19, docs/edit-timing-video-edit-timeline-mocks.html): one 52 px row inside Edit timing,
 * as Video edit's: who and when, the two sentences one line each, then the picked line's lock, speed, gain and
 * fades (`fields`, from the timeline), the offset and Takes.
 */
export const TimingLineCard: React.FC<{
  unit: SyncUnit | null;
  source: string;
  dub: string;
  currentTime: number;
  isPlaying: boolean;
  onTakes?: () => void;
  flat?: boolean;
  /** The line was picked on the lanes (not just the one at or after the playhead). */
  picked?: boolean;
  /** One row inside Edit timing (Mock B). */
  bar?: boolean;
  /** With `bar`: the picked part's name ("12b") and its clips' colour, for the chip. */
  label?: string | null;
  hue?: string | null;
  /** With `bar`: the picked line's fields, after its words. */
  fields?: React.ReactNode;
  /** With `bar`: the page's list of lines is open and has the words, so this row leaves them out and is lower. */
  wordless?: boolean;
}> = ({ unit, source, dub, currentTime, isPlaying, onTakes, flat = false, picked = false, bar = false, label = null, hue: chipHue = null, fields = null, wordless = false }) => {
  if (bar && !unit) return null;
  const box = flat ? 'h-[96px] bg-slate-900' : 'h-[112px] rounded-xl border border-edge bg-slate-950';
  const edge = flat ? 'border-black/50' : 'border-edge';
  if (!unit) {
    return (
      <div className={`${box} flex items-center px-4 text-xs text-slate-500`}>
        Press play, or click a line.
      </div>
    );
  }
  const hue = hueOf(unit.index);
  const start = unit.placedStart;
  const end = unit.placedEnd;
  const inside = start !== null && end !== null && currentTime >= start && currentTime <= end;
  const frac = isPlaying && inside && end! > start! ? (currentTime - start!) / (end! - start!) : null;
  const srcFrac =
    isPlaying && currentTime >= unit.srcStart && currentTime <= unit.srcEnd && unit.srcEnd > unit.srcStart
      ? (currentTime - unit.srcStart) / (unit.srcEnd - unit.srcStart)
      : null;
  const words = (text: string, at: number | null, said: string, now: string, ahead: string) => {
    const list = (text || '—').split(/\s+/).filter(Boolean);
    if (at === null) return <span className={said}>{list.join(' ')}</span>;
    const k = Math.min(list.length - 1, Math.floor(at * list.length));
    return list.map((w, j) => (
      <React.Fragment key={j}>
        {j > 0 && ' '}
        <span
          className={j < k ? said : j === k ? now : ahead}
          style={j === k ? { textDecorationColor: hue } : undefined}
        >
          {w}
        </span>
      </React.Fragment>
    ));
  };
  const offset = unit.offset;
  const fit = offset === null ? null : `${offset >= 0 ? '+' : '−'}${Math.abs(offset).toFixed(2)} s`;
  if (bar) {
    const state = isPlaying ? 'Playing' : picked ? 'Picked' : inside ? 'At the playhead' : start !== null && start > currentTime ? 'Next' : 'Line';
    return (
      <section
        aria-label="Line"
        aria-live="polite"
        className={`${wordless ? 'min-h-[40px]' : 'min-h-[52px]'} shrink-0 flex flex-wrap items-center gap-x-3.5 gap-y-1 px-3 py-1 border-t border-black/50 bg-slate-900 min-w-0`}
        title={[source, dub].filter(Boolean).join('\n')}
      >
        <div className={`shrink-0 flex ${wordless ? 'items-center gap-3' : 'w-[9.5rem] flex-col gap-1'}`} title={state}>
          <span className="flex items-center gap-2 min-w-0">
            {isPlaying && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" aria-label="Playing" />}
            <span className="rounded px-1.5 font-mono text-[11px] font-semibold leading-[18px] text-slate-950 whitespace-nowrap" style={{ background: chipHue ?? hue }}>
              {picked && label ? label : unit.index + 1}
            </span>
            {unit.speaker && <span className="text-[11px] text-slate-300 truncate">{unit.speaker}</span>}
          </span>
          {start !== null && end !== null && (
            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
              {clock(start)} – {clock(end)}
            </span>
          )}
        </div>
        {!wordless && <div className="flex-1 min-w-[12rem] flex flex-col pl-3.5 border-l border-edge">
          <span className="text-[11px] leading-[16px] text-slate-400 truncate">{words(source, srcFrac, 'text-slate-400', 'text-slate-300', 'text-slate-500')}</span>
          {/* 14 px with a 21 px line, so Devanagari and Bangla matras are not cut */}
          <span className="text-[14px] leading-[21px] font-medium truncate">
            {words(dub, frac, 'text-slate-100', 'text-white underline decoration-2 underline-offset-[5px]', 'text-slate-500')}
          </span>
        </div>}
        {picked && fields && <div className="pl-3.5 border-l border-edge">{fields}</div>}
        {wordless && <span className="flex-1" />}
        {fit && (
          <span className={`font-mono text-[11px] tabular-nums ${unit.inSync ? 'text-emerald-300' : 'text-amber-300'}`} title="Where the dub starts against the original: + is late">
            {fit}
          </span>
        )}
        {onTakes && (
          <button
            type="button"
            onClick={onTakes}
            title="Voice new takes of this line (T)"
            className="h-7 px-2.5 rounded-md border border-edge bg-slate-950 hover:bg-slate-800 text-[11px] text-slate-200 flex items-center gap-1.5 cursor-default"
          >
            <Mic className="w-3.5 h-3.5" /> Takes
          </button>
        )}
      </section>
    );
  }
  return (
    <div
      aria-live="polite"
      className={`${box} grid ${flat ? 'grid-cols-[12.5rem_minmax(0,1fr)_auto]' : 'grid-cols-[auto_minmax(0,1fr)_auto]'} overflow-hidden`}
      title={[source, dub].filter(Boolean).join('\n')}
    >
      <div className={`flex flex-col justify-center gap-1.5 px-3.5 py-2.5 border-r ${edge} min-w-[140px]`}>
        <span className={`text-[10px] uppercase tracking-wider ${isPlaying ? 'text-rose-300' : 'text-slate-500'}`}>
          {isPlaying ? '● Playing' : picked ? 'Picked' : inside ? 'At the playhead' : start !== null && start > currentTime ? 'Next' : 'Line'}
        </span>
        <span className="w-max rounded-md px-2 py-0.5 font-mono text-[12px] font-semibold text-slate-950" style={{ background: hue }}>
          Line {unit.index + 1}
        </span>
        {unit.speaker && <span className="text-[11.5px] text-slate-300 truncate max-w-[160px]">{unit.speaker}</span>}
        {start !== null && end !== null && (
          <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
            {clock(start)} – {clock(end)}
          </span>
        )}
      </div>
      <div className="flex flex-col justify-center gap-1.5 px-4 py-2.5 min-w-0">
        <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-2.5">
          <span className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
            <span className="w-[7px] h-[7px] rounded-sm bg-cyan-400" /> Original
          </span>
          <span className="text-[12.5px] leading-normal break-words line-clamp-2">
            {words(source, srcFrac, 'text-slate-300', 'text-slate-300', 'text-slate-500')}
          </span>
        </div>
        <div className="grid grid-cols-[64px_minmax(0,1fr)] items-baseline gap-2.5">
          <span className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
            <span className="w-[7px] h-[7px] rounded-sm" style={{ background: hue }} /> Dub
          </span>
          <span className="text-[16px] font-medium leading-normal break-words line-clamp-2">
            {words(dub, frac, 'text-slate-100', 'text-white underline decoration-2 underline-offset-[5px]', 'text-slate-500')}
          </span>
        </div>
      </div>
      <div className={`flex flex-col justify-center items-end gap-2 px-3.5 py-2.5 border-l ${edge}`}>
        {fit && (
          <span
            className={`font-mono text-[11px] tabular-nums ${unit.inSync ? 'text-emerald-300' : 'text-amber-300'}`}
            title="Where the dub starts against the original: + is late"
          >
            {fit}
          </span>
        )}
        {onTakes && (
          <button
            type="button"
            onClick={onTakes}
            title="Voice new takes of this line (T)"
            className="h-7 px-2.5 rounded-lg border border-edge bg-slate-900 hover:bg-slate-800 text-[11.5px] text-slate-200 flex items-center gap-1.5 cursor-default"
          >
            <Mic className="w-3.5 h-3.5" /> Takes
          </button>
        )}
      </div>
    </div>
  );
};

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

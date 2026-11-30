import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Tag } from 'lucide-react';
import type { AudioSegment } from '../../types';
import { Select, type SelectOption } from '../Select';
import { ToolTip, toolIcon } from './ReviewMenus';
import { LONG_PAUSE, PACE_LABEL, paceCounts, type LinePace, type LinePaceInfo, type PaceEdit } from '../../services/linePace';
import { tagsInLine } from '../../services/expressionTags';

/**
 * Match the original's pace and pauses on Review (final mock, 2026-11-30):
 * off unless turned on for the project. The Tags window only shows each
 * line's pace, delivery tags and pause; they change on the open line, after
 * its words, as two small chips. None of it is ever part of the script.
 */

export interface PaceView {
  /** Turned on for this project. */
  on: boolean;
  /** Every voice performs a pace tag (Eleven v3 or v4); else the match waits for one. */
  voiced: boolean;
  /** Each line's pace and pause, by cue id. */
  lines: Map<string, LinePaceInfo>;
  onSwitch: (on: boolean) => void;
  onEdit: (segment: AudioSegment, edit: PaceEdit | null) => void;
}

export const PACE_COLOR: Record<LinePace, string> = { slow: '#38bdf8', natural: '#94a3b8', brisk: '#f59e0b' };
const PAUSE_COLOR = '#a5b4fc';
const PAUSE_CHOICES = [0, 0.3, 0.5, 0.8, 1, 1.5, 2];

export const NOT_VOICED_NOTE = 'Only Eleven v3 and v4 read a pace: pick one of them as the model, or it is not heard.';

const pauseLabel = (seconds: number) => (seconds > 0 ? `‖ ${seconds.toFixed(1)}s` : 'No pause');

const PaceSwitch: React.FC<{ on: boolean; onChange: (on: boolean) => void }> = ({ on, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label="Match the original's pace and pauses"
    onClick={() => onChange(!on)}
    className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
  >
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

/** Why a line has its pace, for the chip's tip. */
const paceWhy = (info: LinePaceInfo) =>
  info.rate !== null && info.usualRate
    ? `The original says this line at ${info.rate.toFixed(1)} syllables a second; the speaker's usual is ${info.usualRate.toFixed(1)}.`
    : 'Too short to measure: read at its natural pace.';

/**
 * The open line's pace and pause, after its words on the same line: each a
 * small chip that opens a short list. The one the original measured is
 * marked; picking it puts the line back.
 */
export const PaceChips: React.FC<{ segment: AudioSegment; info: LinePaceInfo; onEdit: PaceView['onEdit'] }> = ({ segment, info, onEdit }) => {
  const paceOptions: SelectOption[] = (['slow', 'natural', 'brisk'] as LinePace[]).map((pace) => ({
    value: pace,
    label: PACE_LABEL[pace],
    short: PACE_LABEL[pace],
    color: PACE_COLOR[pace],
    ...(pace === info.measuredPace && { hint: 'original' }),
  }));
  const pauses = [...new Set([...PAUSE_CHOICES, info.measuredPause, info.pause])].sort((a, b) => a - b);
  const pauseOptions: SelectOption[] = pauses.map((seconds) => ({
    value: seconds.toFixed(1),
    label: seconds > 0 ? `${seconds.toFixed(1)} s${seconds >= LONG_PAUSE ? ' · long' : ''}` : 'No pause',
    short: pauseLabel(seconds),
    color: seconds > 0 ? PAUSE_COLOR : '#64748b',
    ...(seconds === info.measuredPause && { hint: 'original' }),
  }));
  return (
    <span className="shrink-0 inline-flex items-center gap-1.5" data-pace-chips>
      <Select
        chip
        value={info.pace}
        options={paceOptions}
        onChange={(pace) => onEdit(segment, { pace: pace as LinePace })}
        ariaLabel="Pace of this line"
        title={`Pace: ${PACE_LABEL[info.pace]}${info.mine && info.pace !== info.measuredPace ? ' (yours)' : ''}. ${paceWhy(info)}`}
        menuWidth={210}
      />
      <Select
        chip
        value={info.pause.toFixed(1)}
        options={pauseOptions}
        onChange={(seconds) => onEdit(segment, { pause: Number(seconds) })}
        ariaLabel="Pause after this line"
        title={`Pause after the line: ${info.pause > 0 ? `${info.pause.toFixed(1)} s` : 'none'}. The original leaves ${info.measuredPause > 0 ? `${info.measuredPause.toFixed(1)} s` : 'none'} before the speaker goes on.`}
        menuWidth={200}
      />
      {info.mine && (
        <button
          type="button"
          onClick={() => onEdit(segment, null)}
          className="w-1.5 h-1.5 rounded-full bg-slate-200 hover:bg-white cursor-default"
          aria-label="Changed by hand: put back the original's pace and pause"
          title="Changed by hand. Click to put back the original's pace and pause."
        />
      )}
    </span>
  );
};

/** The Tags button in Review's toolbar: lit while its window is open. */
export const TagsButton: React.FC<{ on: boolean; open: boolean; onOpen: () => void }> = ({ on, open, onOpen }) => (
  <div className="group relative">
    <button type="button" onClick={onOpen} aria-label="Tags" className={toolIcon(open)}>
      <Tag className="w-4 h-4" />
    </button>
    <ToolTip title="Tags" detail={on ? 'Pace, delivery and pauses of every line' : "Off · match the original's pace and pauses"} />
  </div>
);

type Filter = 'all' | LinePace | 'pauses' | 'mine';

const smallChip = 'inline-flex items-center gap-1 h-[18px] px-1.5 rounded-md border text-[10.5px] font-semibold whitespace-nowrap';
const chipStyle = (color: string) => ({ color, borderColor: `${color}55`, backgroundColor: `${color}1a` });

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/**
 * What the Tags window holds. Off: the switch and what turning it on does.
 * On: how many lines are Slow, Brisk, Natural, have a pause or were changed
 * by hand (each a filter), the whole video's rhythm in one strip, and every
 * line with its pace, delivery tags and pause. It follows the open line; a
 * click on a line opens it in Review.
 */
export const TagsWindowBody: React.FC<{
  pace: PaceView;
  segments: AudioSegment[];
  /** A line's Natural delivery text with its tags, when Natural is on and the line was heard. */
  deliveryOf?: (segment: AudioSegment) => string | null;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
}> = ({ pace, segments, deliveryOf, openId, onPick }) => {
  const [filter, setFilter] = useState<Filter>('all');
  const listRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(
    () =>
      segments
        .map((segment, index) => ({ segment, index, info: pace.lines.get(String(segment.id)), text: String(segment.textTarget || segment.targetText || '').trim() }))
        .filter((line): line is { segment: AudioSegment; index: number; info: LinePaceInfo; text: string } => Boolean(line.info && line.text)),
    [segments, pace.lines]
  );
  const counts = useMemo(() => paceCounts(lines.map((line) => line.info)), [lines]);
  const shown = lines.filter(({ info }) =>
    filter === 'all' ? true : filter === 'pauses' ? info.pause > 0 : filter === 'mine' ? info.mine : info.pace === filter
  );
  const end = Math.max(1, ...segments.map((s) => s.endTime || 0));
  const openLine = lines.find((line) => String(line.segment.id) === openId);

  // The open line stays in view as the player moves on.
  useEffect(() => {
    if (!openId || !pace.on) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-tags-line="${CSS.escape(openId)}"]`);
    if (row && listRef.current) {
      const box = listRef.current.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) listRef.current.scrollTop += r.top - box.top - box.height / 2 + r.height / 2;
    }
  }, [openId, pace.on, filter]);

  if (!pace.on) {
    return (
      <div className="w-[26rem] max-w-full p-4 grid gap-3.5 text-[12.5px] text-slate-400 leading-relaxed">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <div className="text-[13.5px] font-semibold text-slate-100">Match the original's pace and pauses</div>
            <p>Off: each line is read the voice's own way. No pace or pause goes to the voice.</p>
          </div>
          <PaceSwitch on={false} onChange={pace.onSwitch} />
        </div>
        <p>
          Turn it on when a dub needs it. Each line's pace and the pause after it are measured from the original's timing (no AI), shown here, and voiced on the
          next Dub &amp; sync or Retake. The words never change; the script and subtitles get no tags.
        </p>
        {!pace.voiced && (
          <p className="flex items-start gap-1.5 text-amber-300/90">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            {NOT_VOICED_NOTE}
          </p>
        )}
        <button
          type="button"
          onClick={() => pace.onSwitch(true)}
          className="justify-self-start h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold cursor-default"
        >
          Turn on for this project
        </button>
        <p className="text-slate-500">The same switch is in Dub settings. Turned off again, lines you changed by hand are kept for next time.</p>
      </div>
    );
  }

  const filterChip = (id: Filter, label: string, n: number, color: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setFilter(filter === id ? 'all' : id)}
      aria-pressed={filter === id}
      className={`${smallChip} cursor-default ${filter === id ? 'ring-2 ring-indigo-500/40' : 'hover:brightness-125'}`}
      style={chipStyle(color)}
      title={filter === id ? 'Show every line' : `Show only these lines`}
    >
      {label} {n}
    </button>
  );

  return (
    <div className="w-[28rem] max-w-full flex flex-col" style={{ maxHeight: 'min(70vh, 640px)' }}>
      <div className="px-4 pt-3 pb-2.5 grid gap-2.5 border-b border-edge">
        <div className="flex items-center gap-2.5 text-[12.5px] text-slate-300">
          <PaceSwitch on onChange={pace.onSwitch} />
          Match the original's pace and pauses
        </div>
        {!pace.voiced && (
          <p className="flex items-start gap-1.5 text-[11.5px] text-amber-300/90 leading-snug">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
            {NOT_VOICED_NOTE}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {filterChip('slow', 'Slow', counts.slow, PACE_COLOR.slow)}
          {filterChip('brisk', 'Brisk', counts.brisk, PACE_COLOR.brisk)}
          {filterChip('natural', 'Natural', counts.natural, '#94a3b8')}
          {filterChip('pauses', '‖ Pauses', counts.pauses, PAUSE_COLOR)}
          {counts.mine > 0 && filterChip('mine', 'By hand', counts.mine, '#e2e8f0')}
        </div>
        {/* The whole video: each line by its pace, pauses as ticks, the open line in red. A click opens the line there. */}
        <div
          className="relative h-[18px] rounded-md bg-slate-950 border border-edge overflow-hidden cursor-default"
          title="The whole video: blue Slow, amber Brisk, grey Natural; violet ticks are pauses. Click to open the line there."
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const t = ((e.clientX - box.left) / box.width) * end;
            const near = lines.reduce<(typeof lines)[number] | null>(
              (best, line) => (!best || Math.abs(line.segment.startTime - t) < Math.abs(best.segment.startTime - t) ? line : best),
              null
            );
            if (near) onPick(near.segment);
          }}
        >
          {lines.map(({ segment, info }) => (
            <React.Fragment key={String(segment.id)}>
              <i
                className="absolute top-[3px] bottom-[3px] rounded-[2px]"
                style={{
                  left: `${(segment.startTime / end) * 100}%`,
                  width: `max(1px, ${((segment.endTime - segment.startTime) / end) * 100}%)`,
                  backgroundColor: info.pace === 'natural' ? '#334155' : PACE_COLOR[info.pace],
                }}
              />
              {info.pause > 0 && <b className="absolute top-0 bottom-0 w-px bg-indigo-400" style={{ left: `${(segment.endTime / end) * 100}%` }} />}
            </React.Fragment>
          ))}
          {openLine && <span className="absolute top-0 bottom-0 w-0.5 bg-rose-500" style={{ left: `${(openLine.segment.startTime / end) * 100}%` }} />}
        </div>
      </div>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar">
        {shown.length === 0 && <p className="px-4 py-6 text-center text-[12px] text-slate-500">No line here.</p>}
        {shown.map(({ segment, index, info, text }) => {
          const open = String(segment.id) === openId;
          const delivery = deliveryOf?.(segment);
          const tags = delivery
            ? tagsInLine(delivery)
                .flatMap((t) => t.tag.split(','))
                .map((t) => t.trim())
                .filter((t) => t && !/^(slow|fast|normal pace)$/i.test(t))
            : [];
          return (
            <button
              key={String(segment.id)}
              type="button"
              data-tags-line={String(segment.id)}
              onClick={() => onPick(segment)}
              className={`w-full text-left px-4 py-2 grid gap-1 border-b border-edge/70 cursor-default ${open ? 'bg-slate-800/60 shadow-[inset_2px_0_0_#f43f5e]' : 'hover:bg-slate-800/30'}`}
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="w-[4.5rem] shrink-0 font-mono text-[10.5px] text-slate-500 tabular-nums">
                  #{index + 1} {clock(segment.startTime)}
                </span>
                <span className={smallChip} style={chipStyle(PACE_COLOR[info.pace])} title={paceWhy(info)}>
                  {PACE_LABEL[info.pace]}
                </span>
                {tags.map((tag, k) => (
                  <span key={k} className="h-[18px] px-1.5 rounded-md bg-indigo-500/15 text-indigo-200 font-mono text-[10.5px] leading-[18px]">
                    {tag}
                  </span>
                ))}
                {info.pause > 0 && (
                  <span className={smallChip} style={chipStyle(PAUSE_COLOR)}>
                    {pauseLabel(info.pause)}
                  </span>
                )}
                {info.mine && <span className="w-1.5 h-1.5 rounded-full bg-slate-200" title="Changed by hand" />}
              </span>
              <span className={`pl-[4.875rem] truncate text-[13px] ${open ? 'text-slate-100' : 'text-slate-400'}`}>{text}</span>
            </button>
          );
        })}
      </div>
      <div className="px-4 py-2 border-t border-edge text-[11.5px] text-slate-500">Click a line to open it in Review. Its pace and pause change there.</div>
    </div>
  );
};

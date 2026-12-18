import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Tag } from 'lucide-react';
import type { AudioSegment } from '../../types';
import { Select, type SelectOption } from '../Select';
import { ToolTip, toolIcon } from './ReviewMenus';
import { LONG_PAUSE, PACE_LABEL, paceCounts, type LinePace, type LinePaceInfo, type PaceEdit } from '../../services/linePace';
import { tagsInLine } from '../../services/expressionTags';
import { scriptPieces, taggedScript, taggedScriptText, type TaggedLine } from '../../services/taggedScript';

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
    <button type="button" onClick={onOpen} aria-label="Tags" data-tags-button="" className={toolIcon(open)}>
      <Tag className="w-4 h-4" />
    </button>
    <ToolTip title="Tags" detail={on ? 'The script as the voice reads it, and each line\'s pace and pause' : 'The script as the voice reads it, with its tags'} />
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
const PaceBody: React.FC<{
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
      <div className="w-full p-4 grid gap-3.5 text-[12.5px] text-slate-400 leading-relaxed">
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
    <div className="flex flex-col min-h-0 flex-1">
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

/* ---------- Script: the whole dub as the voice reads it (Mock A, docs/tagged-script-view-mocks.html) ---------- */

type ScriptLayout = 'lines' | 'paragraph';
type TagsTab = 'script' | 'pace';

const readStored = <T extends string>(key: string, allowed: T[], fallback: T): T => {
  try {
    const saved = localStorage.getItem(key) as T | null;
    return saved && allowed.includes(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
};
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

/** One line's words with its tags as small chips where the voice gets them. */
const ScriptText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {scriptPieces(text).map((piece, i) =>
      piece.kind === 'words' ? (
        <React.Fragment key={i}>{piece.text}</React.Fragment>
      ) : piece.kind === 'dots' ? (
        <span key={i} className="text-slate-500">
          {piece.text}
        </span>
      ) : (
        <span
          key={i}
          className={`inline-block align-[2px] mx-0.5 px-1 rounded-[5px] border font-mono text-[10.5px] leading-[16px] whitespace-nowrap ${
            piece.kind === 'pause' ? 'bg-amber-500/10 text-amber-200 border-amber-500/30' : 'bg-indigo-500/15 text-indigo-200 border-indigo-500/30'
          }`}
        >
          {piece.text}
        </span>
      )
    )}
  </>
);

const ScriptBody: React.FC<{
  pace: PaceView;
  segments: AudioSegment[];
  deliveryOf?: (segment: AudioSegment) => string | null;
  oldDeliveryOf?: (segment: AudioSegment) => string | null;
  /** Expression is Natural; else `onNatural`, when given, turns it on. */
  natural: boolean;
  onNatural?: () => void;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
}> = ({ pace, segments, deliveryOf, oldDeliveryOf, natural, onNatural, openId, onPick }) => {
  const [layout, setLayout] = useState<ScriptLayout>(() => readStored('dhvani.tagsWindow.layout', ['lines', 'paragraph'], 'lines'));
  const [copied, setCopied] = useState(false);
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  // Worked out each time: the tags come from functions the parent makes anew, and it is quick.
  const lines: TaggedLine[] = taggedScript(segments, { deliveryOf, oldDeliveryOf, pace: pace.on ? pace.lines : null });
  const tagCount = lines.reduce((n, line) => n + line.tags, 0);
  const most = Math.max(1, ...lines.map((line) => line.tags));
  const end = Math.max(1, ...segments.map((s) => s.endTime || 0));
  // The search: lines whose words or tags have it (a line's tags are in its text, in brackets).
  const needle = query.trim().toLowerCase();
  const shown = needle ? lines.filter((line) => line.text.toLowerCase().includes(needle)) : lines;

  useEffect(() => {
    if (!openId) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-script-line="${CSS.escape(openId)}"]`);
    if (row && listRef.current) {
      const box = listRef.current.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (r.top < box.top || r.bottom > box.bottom) listRef.current.scrollTop += r.top - box.top - box.height / 2 + r.height / 2;
    }
  }, [openId, layout]);

  if (!natural && !pace.on && tagCount === 0) {
    return (
      <div className="p-4 grid gap-3 text-[12.5px] text-slate-400 leading-relaxed">
        <div className="text-[13.5px] font-semibold text-slate-100">No tags yet</div>
        <p>
          Expression is not Natural, so the lines are read as written. Natural hears the original speaker and tags each line with how it was said; the words never
          change, and the script and subtitles get no tags.
        </p>
        {onNatural && (
          <button
            type="button"
            onClick={onNatural}
            className="justify-self-start h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold cursor-default"
          >
            Use Natural
          </button>
        )}
        <p className="text-slate-500">Pace and pauses has its own tab here.</p>
      </div>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(taggedScriptText(lines));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {}
  };
  const pickLayout = (next: ScriptLayout) => {
    setLayout(next);
    store('dhvani.tagsWindow.layout', next);
  };
  const oldTip = 'Heard with the old tag rules: replaced when this line is heard again.';

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-3 py-2 flex items-center gap-2 border-b border-edge">
        <div className="inline-flex rounded-lg border border-edge overflow-hidden text-[11.5px]" role="radiogroup" aria-label="Script layout">
          {(['lines', 'paragraph'] as ScriptLayout[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={layout === id}
              onClick={() => pickLayout(id)}
              className={`px-2.5 h-6 cursor-default ${layout === id ? 'bg-slate-800 text-slate-100 font-semibold' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {id === 'lines' ? 'Lines' : 'Paragraph'}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <span className="text-[11px] text-slate-500 tabular-nums">
          {tagCount} {tagCount === 1 ? 'tag' : 'tags'} · {lines.length} lines
        </span>
        <button
          type="button"
          onClick={copy}
          className="h-6 px-2 inline-flex items-center gap-1 rounded-md border border-edge text-[11.5px] text-slate-300 hover:text-slate-100 hover:border-slate-500 cursor-default"
          title="Copy the script as the voice reads it: one line each, tags in brackets, ready to paste into ElevenLabs."
        >
          {copied ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="px-3 pt-2 pb-1">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Esc clears the search here, and does not close the window.
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              setQuery('');
            }
          }}
          placeholder="Search lines or tags, e.g. laughs"
          aria-label="Search lines and tags"
          className="w-full h-7 rounded-md border border-edge bg-slate-950 px-2 text-[12px] text-slate-200 outline-none focus:border-indigo-500"
        />
      </div>
      {/* Tags per line along the whole video: where they gather. A click opens the line. */}
      <div className="relative h-[22px] mx-3 mt-2 mb-1" title="Tags per line along the video. Click to open the line there.">
        {lines.map((line) => (
          <button
            key={String(line.segment.id)}
            type="button"
            onClick={() => onPick(line.segment)}
            aria-label={`Line ${line.index + 1}: ${line.tags} tags`}
            className="absolute bottom-0 rounded-[2px] cursor-default"
            style={{
              left: `${(line.segment.startTime / end) * 100}%`,
              width: `max(2px, calc(${((line.segment.endTime - line.segment.startTime) / end) * 100}% - 1px))`,
              height: `${Math.max(12, (line.tags / most) * 100)}%`,
              backgroundColor: String(line.segment.id) === openId ? '#f43f5e' : line.tags ? '#818cf8' : '#334155',
              opacity: line.old ? 0.5 : 1,
            }}
          />
        ))}
      </div>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar text-[13.5px] text-slate-200 leading-[1.95]">
        {needle && shown.length === 0 && <div className="px-3 py-3 text-[12px] text-slate-500">No line or tag matches "{query.trim()}".</div>}
        {layout === 'lines' ? (
          shown.map((line) => {
            const open = String(line.segment.id) === openId;
            return (
              <button
                key={String(line.segment.id)}
                type="button"
                data-script-line={String(line.segment.id)}
                onClick={() => onPick(line.segment)}
                title={line.old ? oldTip : undefined}
                className={`w-full text-left px-3 py-1 flex gap-2 border-b border-edge/60 cursor-default ${open ? 'bg-slate-800/60 shadow-[inset_2px_0_0_#f43f5e]' : 'hover:bg-slate-800/30'} ${line.old ? 'opacity-50' : ''}`}
              >
                <span className="w-[3.25rem] shrink-0 pt-[3px] font-mono text-[10.5px] leading-[1.6] text-slate-500 tabular-nums">
                  {line.index + 1} {clock(line.segment.startTime)}
                </span>
                <span className="min-w-0">
                  <ScriptText text={line.text} />
                </span>
                {needle && <span className="ml-auto shrink-0 self-start text-[11px] text-indigo-300">+ Tag</span>}
              </button>
            );
          })
        ) : (
          <p className="px-4 py-2">
            {shown.map((line) => {
              const open = String(line.segment.id) === openId;
              return (
                <span
                  key={String(line.segment.id)}
                  data-script-line={String(line.segment.id)}
                  onClick={() => onPick(line.segment)}
                  title={line.old ? oldTip : undefined}
                  className={`rounded cursor-default ${open ? 'bg-slate-700/60 shadow-[0_0_0_2px_rgba(51,65,85,0.6)]' : 'hover:bg-slate-800/50'} ${line.old ? 'opacity-50' : ''}`}
                >
                  <ScriptText text={line.text} />{' '}
                </span>
              );
            })}
          </p>
        )}
      </div>
      <div className="px-4 py-2 border-t border-edge text-[11.5px] text-slate-500">
        What the voice reads{pace.on ? ', pace and pauses included' : ''}. Click a line to open it in Review; its tags change there.
      </div>
    </div>
  );
};

/**
 * The Tags window: Script (the whole dub as the voice reads it, to look over
 * and copy) and Pace (Match the original's pace and pauses). The tab picked
 * is kept.
 */
export const TagsWindowBody: React.FC<{
  pace: PaceView;
  segments: AudioSegment[];
  /** A line's Natural delivery text with its tags, when Natural is on and the line was heard. */
  deliveryOf?: (segment: AudioSegment) => string | null;
  /** A line's Natural text heard with older tag rules (heard again soon). */
  oldDeliveryOf?: (segment: AudioSegment) => string | null;
  natural?: boolean;
  onNatural?: () => void;
  /** Tags off: no tag reaches the voice (Natural's, the user's own, pace and pauses); they are kept. */
  tagsOff?: boolean;
  onTagsOff?: (off: boolean) => void;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
}> = ({ pace, segments, deliveryOf, oldDeliveryOf, natural = false, onNatural, tagsOff = false, onTagsOff, openId, onPick }) => {
  const [tab, setTab] = useState<TagsTab>(() => readStored('dhvani.tagsWindow.tab', ['script', 'pace'], 'script'));
  const pick = (next: TagsTab) => {
    setTab(next);
    store('dhvani.tagsWindow.tab', next);
  };
  return (
    <div className="w-full flex flex-col max-h-[min(70vh,640px)] group-data-[sized]/fw:max-h-none group-data-[sized]/fw:h-full">
      {onTagsOff && (
        <div className={`flex items-center gap-2 px-3 py-1.5 border-b border-edge text-[11.5px] ${tagsOff ? 'bg-amber-500/[0.06]' : ''}`}>
          <span className="text-slate-300 font-semibold">Tags</span>
          <span className="inline-flex rounded-md border border-edge overflow-hidden" role="radiogroup" aria-label="Tags on or off">
            {[false, true].map((off) => (
              <button
                key={String(off)}
                type="button"
                role="radio"
                aria-checked={tagsOff === off}
                onClick={() => onTagsOff(off)}
                className={`px-2.5 h-6 cursor-default ${tagsOff === off ? (off ? 'bg-amber-500/20 text-amber-200 font-semibold' : 'bg-slate-800 text-slate-100 font-semibold') : 'text-slate-400 hover:text-slate-200'}`}
                title={
                  off
                    ? 'Off: the voice reads the plain script. No tag is voiced, not Natural, yours or pace and pauses; all are kept for when you turn them on.'
                    : 'On: the tags below are voiced (on Eleven v3/v4 or Sonic 3).'
                }
              >
                {off ? 'Off' : 'On'}
              </button>
            ))}
          </span>
          <span className={tagsOff ? 'text-amber-200/90' : 'text-slate-500'}>
            {tagsOff ? 'Tags off: the voice reads the plain script' : 'The voice reads these tags'}
          </span>
        </div>
      )}
      {onTagsOff && tagsOff && (
        <div className="mx-3 mt-2.5 mb-1 grid gap-2 rounded-lg border border-amber-400/30 bg-amber-500/[0.06] px-3 py-2.5 text-[12px] leading-relaxed text-amber-200/90">
          <p>No tag is placed or voiced in this project: not Natural's, yours, or pace and pauses. Turn them on when a dub needs them.</p>
          <button
            type="button"
            onClick={() => onTagsOff(false)}
            className="justify-self-start h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold cursor-default"
          >
            Turn on tags
          </button>
        </div>
      )}
      <div className="flex gap-1 px-2 border-b border-edge text-[12px]" role="tablist" aria-label="Tags">
        {(['script', 'pace'] as TagsTab[]).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => pick(id)}
            className={`px-2.5 py-1.5 -mb-px border-b-2 cursor-default ${tab === id ? 'border-indigo-500 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            {id === 'script' ? 'Script' : 'Pace'}
          </button>
        ))}
      </div>
      <div className={`flex flex-col min-h-0 flex-1 ${tagsOff ? 'opacity-50' : ''}`}>
      {tab === 'script' ? (
        <ScriptBody
          pace={pace}
          segments={segments}
          deliveryOf={deliveryOf}
          oldDeliveryOf={oldDeliveryOf}
          natural={natural}
          onNatural={onNatural}
          openId={openId}
          onPick={onPick}
        />
      ) : (
        <PaceBody pace={pace} segments={segments} deliveryOf={deliveryOf} openId={openId} onPick={onPick} />
      )}
      </div>
    </div>
  );
};

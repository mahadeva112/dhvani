import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Ear, ShieldCheck, Tag, X } from 'lucide-react';
import type { ExpressionPrepView } from '../ExpressionPrep';
import type { VoiceExpression } from '../../services/elevenLabsService';
import { expressionNote } from '../DubSettingsCard';
import type { AudioSegment } from '../../types';
import { Select, type SelectOption } from '../Select';
import { ToolTip, toolIcon } from './ReviewMenus';
import { LONG_PAUSE, PACE_LABEL, paceCounts, type LinePace, type LinePaceInfo, type PaceEdit } from '../../services/linePace';
import { tagsInLine } from '../../services/expressionTags';
import { scriptPieces, taggedScript, taggedScriptText, type TaggedLine } from '../../services/taggedScript';
import { dropRepeats, dropTagPart, issueTitle, issueWhy, keepFirstTags, MANY_TAGS, tagIssues, tagParts, type TagIssue } from '../../services/tagCheck';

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

/**
 * The Tags panel beside Review's list, like the Grammar panel: it stays in
 * place (never moves), with its name, what it does now, and a close button.
 */
export const TagsPanel: React.FC<{
  status: React.ReactNode;
  onClose: () => void;
  /** Off where a tab above already names it (beside the video): only what it does now and the close button. */
  titled?: boolean;
  children: React.ReactNode;
}> = ({ status, onClose, titled = true, children }) => (
  <div className="absolute inset-0 z-20 flex flex-col bg-slate-900" aria-label="Tags">
    <div className={`flex items-center gap-2 border-b border-edge ${titled ? 'px-4 sm:px-5 pt-4 pb-3' : 'px-3 py-1.5'}`}>
      {titled && <Tag className="w-4 h-4 text-slate-400" aria-hidden="true" />}
      <div className="flex-1 min-w-0">
        {titled && <h2 className="text-[15px] font-semibold text-slate-100">Tags</h2>}
        <p className="text-[11.5px] text-slate-400 truncate">{status}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="w-7 h-7 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
        title="Close the Tags panel. Nothing changes."
        aria-label="Close the Tags panel"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    <div className="flex-1 min-h-0 flex flex-col">{children}</div>
  </div>
);

/** The Tags button in Review's toolbar: lit while its panel is open. */
export const TagsButton: React.FC<{ on: boolean; open: boolean; onOpen: () => void }> = ({ on, open, onOpen }) => (
  <div className="group relative">
    <button type="button" onClick={onOpen} aria-label="Tags" data-tags-button="" className={toolIcon(open)}>
      <Tag className="w-4 h-4" />
    </button>
    {!open && <ToolTip title="Tags" detail={on ? 'The script as the voice reads it, and each line\'s pace and pause' : 'The script as the voice reads it, with its tags'} />}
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
type TagsTab = 'script' | 'pace' | 'check';

/** Each line's delivery tags for the filters and Check: heard or yours, never pace (it has its own tab). */
interface LineTagInfo {
  segment: AudioSegment;
  index: number;
  /** The line with its delivery tags, or null with none heard or placed. */
  delivery: string | null;
  tags: number;
  mine: boolean;
  issues: TagIssue[];
}

type TagFilter = 'all' | 'auto' | 'mine' | 'none' | 'problems';

const matchesFilter = (info: LineTagInfo | undefined, filter: TagFilter) =>
  filter === 'all'
    ? true
    : !info
      ? filter === 'none'
      : filter === 'auto'
        ? info.tags > 0 && !info.mine
        : filter === 'mine'
          ? info.mine
          : filter === 'none'
            ? info.tags === 0 && !info.mine
            : info.issues.length > 0;

const tagLinesOf = (segments: AudioSegment[], deliveryOf?: (segment: AudioSegment) => string | null, mineOf?: (segment: AudioSegment) => boolean) =>
  new Map(
    segments.flatMap((segment, index): [string, LineTagInfo][] => {
      if (!String(segment.textTarget || segment.targetText || '').trim()) return [];
      const delivery = deliveryOf?.(segment)?.trim() || null;
      const tags = delivery ? new Set(tagParts(delivery)).size : 0;
      return [[String(segment.id), { segment, index, delivery, tags, mine: Boolean(mineOf?.(segment)), issues: delivery ? tagIssues(delivery) : [] }]];
    })
  );

/**
 * Check (docs/tags-advanced-panel-mock.html): what would go wrong in the dub
 * before it is voiced, found without AI: the voice can't read tags or pace,
 * tags that pull opposite ways, a tag twice, too many in one line. Each line's
 * fix only moves its tags (the words never change), and makes them yours.
 */
const CheckBody: React.FC<{
  pace: PaceView;
  lines: Map<string, LineTagInfo>;
  takesTags: boolean;
  onLineChange?: (segment: AudioSegment, tagged: string) => void;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
}> = ({ pace, lines, takesTags, onLineChange, openId, onPick }) => {
  const all = [...lines.values()];
  const withIssues = all.filter((line) => line.issues.length > 0);
  const tagged = all.filter((line) => line.tags > 0).length;
  // Repeats and too many have one answer each: fixed together in one go.
  const oneAnswer = withIssues.filter((line) => line.issues.some((issue) => issue.kind !== 'clash'));
  const fixOneAnswer = () => {
    if (!onLineChange) return;
    for (const line of oneAnswer) {
      const fixed = keepFirstTags(dropRepeats(line.delivery!), MANY_TAGS);
      if (fixed !== line.delivery) onLineChange(line.segment, fixed);
    }
  };
  const fixButton = (line: LineTagInfo, label: string, fixed: string, tip: string) => (
    <button
      key={label}
      type="button"
      disabled={!onLineChange}
      onClick={(e) => {
        e.stopPropagation();
        onLineChange?.(line.segment, fixed);
      }}
      className="h-6 px-2 rounded-md border border-edge text-[11.5px] text-slate-200 hover:border-slate-500 hover:bg-slate-800 disabled:opacity-40 cursor-default font-mono"
      title={`${tip} The words stay; the line's tags become yours.`}
    >
      {label}
    </button>
  );
  const warnings = [
    !takesTags && tagged > 0 && {
      key: 'voice',
      text: `${tagged} ${tagged === 1 ? 'line has' : 'lines have'} tags, but the voice model doesn't read tags: they are left out. Pick Eleven v3/v4 or Sonic 3 to hear them.`,
    },
    pace.on && !pace.voiced && { key: 'pace', text: NOT_VOICED_NOTE },
  ].filter(Boolean) as { key: string; text: string }[];

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-3 py-2 flex items-center gap-2 border-b border-edge text-[11.5px]">
        <span className={withIssues.length ? 'text-rose-200' : 'text-slate-400'}>
          {withIssues.length ? `${withIssues.length} ${withIssues.length === 1 ? 'line needs' : 'lines need'} a look` : 'Nothing to fix'}
          <span className="text-slate-500"> · {tagged} tagged of {all.length}</span>
        </span>
        <span className="flex-1" />
        {oneAnswer.length > 0 && (
          <button
            type="button"
            disabled={!onLineChange}
            onClick={fixOneAnswer}
            className="h-6 px-2 rounded-md border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-40 cursor-default"
            title={`Remove repeated tags and keep the first ${MANY_TAGS} in long lines, on ${oneAnswer.length} ${oneAnswer.length === 1 ? 'line' : 'lines'}. Clashes are left for you. The words never change.`}
          >
            Fix repeats and long lines ({oneAnswer.length})
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar">
        {warnings.map((warning) => (
          <p key={warning.key} className="mx-3 mt-2.5 flex items-start gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/[0.06] px-3 py-2 text-[12px] leading-relaxed text-amber-200/90">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            {warning.text}
          </p>
        ))}
        {withIssues.length === 0 && (
          <div className="px-4 py-6 grid gap-2 justify-items-center text-center text-[12px] text-slate-500">
            <ShieldCheck className="w-6 h-6 text-emerald-400/70" />
            <div className="text-[13px] text-slate-300">No tag problems{tagged ? '' : ': no line has tags yet'}</div>
            <p className="max-w-[22rem] leading-relaxed">Checked for tags that pull opposite ways, the same tag twice, and more than {MANY_TAGS} in one line. No AI; nothing is sent.</p>
          </div>
        )}
        {withIssues.map((line) => {
          const open = String(line.segment.id) === openId;
          const text = line.delivery!;
          return (
            <div
              key={String(line.segment.id)}
              onClick={() => onPick(line.segment)}
              className={`px-3 py-2.5 grid gap-1.5 border-b border-edge/70 cursor-default ${open ? 'bg-slate-800/60 shadow-[inset_2px_0_0_#f43f5e]' : 'hover:bg-slate-800/30'}`}
            >
              <div className="flex items-baseline gap-2">
                <span className="w-[3.25rem] shrink-0 font-mono text-[10.5px] text-slate-500 tabular-nums">
                  {line.index + 1} {clock(line.segment.startTime)}
                </span>
                <span className="min-w-0 text-[13px] text-slate-200 leading-[1.9]">
                  <ScriptText text={text} />
                </span>
              </div>
              {line.issues.map((issue, k) => (
                <div key={k} className="pl-[3.75rem] grid gap-1">
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-200">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${issue.kind === 'clash' ? 'bg-rose-400' : 'bg-amber-400'}`} />
                    {issueTitle(issue)}
                  </div>
                  <p className="text-[11.5px] text-slate-400 leading-snug">{issueWhy(issue)}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {issue.kind === 'clash' && [
                      fixButton(line, `Keep [${issue.a}]`, dropTagPart(text, issue.b), `Removes [${issue.b}].`),
                      fixButton(line, `Keep [${issue.b}]`, dropTagPart(text, issue.a), `Removes [${issue.a}].`),
                    ]}
                    {issue.kind === 'repeat' && fixButton(line, 'Remove the repeat', dropRepeats(text), `Keeps [${issue.tag}] only the first time.`)}
                    {issue.kind === 'many' && fixButton(line, `Keep the first ${MANY_TAGS}`, keepFirstTags(text), `Keeps the first ${MANY_TAGS} tags; pauses stay.`)}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="px-4 py-2 border-t border-edge text-[11.5px] text-slate-500">Click a line to open it in Review. A fix changes only tags, never words.</div>
    </div>
  );
};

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

/**
 * Natural's hearing, at the top of the Script tab: nothing is heard by itself.
 * Lines not heard yet and a Start; while hearing, the count and Stop; a stop or
 * failure, why and Start again. Hidden once every line is heard.
 */
const HearBar: React.FC<{ prep: ExpressionPrepView }> = ({ prep }) => {
  // Shown once, it keeps its place to the end: the lines under it stay where they are when the last is heard.
  const [shown, setShown] = useState(false);
  const quiet = prep.state === 'ready' || prep.state === 'no-audio';
  useEffect(() => {
    if (!quiet) setShown(true);
  }, [quiet]);
  if (prep.state === 'no-audio' || (quiet && !shown)) return null;
  if (quiet)
    return (
      <div className="mx-3 mt-2.5 min-h-[54px] flex items-center gap-2 rounded-lg border border-edge bg-slate-950/60 px-3 py-2 text-[12px] text-slate-300" role="status">
        <Check className="w-3.5 h-3.5 shrink-0 text-emerald-300" /> Tags ready
      </div>
    );
  const heard = prep.lines - prep.linesLeft;
  const pct = prep.lines ? Math.round((heard / prep.lines) * 100) : 0;
  if (prep.state === 'listening') {
    return (
      <div className="mx-3 mt-2.5 min-h-[54px] grid content-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/[0.07] px-3 py-2 text-[12px] text-indigo-100" role="status">
        <div className="flex items-center gap-2">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-400/30 border-t-indigo-300 animate-spin" aria-hidden="true" />
          <span className="flex-1">Hearing the original · <span className="font-mono tabular-nums">{heard}/{prep.lines}</span> lines</span>
          <button type="button" onClick={prep.onCancel} className="h-6 px-2 rounded-md border border-edge text-slate-300 hover:bg-slate-800 cursor-default" title="Stop. What is heard so far is kept.">
            Stop
          </button>
        </div>
        <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full bg-indigo-400 transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  const updatingOnly = Boolean(prep.updating) && prep.updating === prep.linesLeft;
  const note =
    prep.state === 'failed'
      ? `Stopped: ${prep.error || 'a part of the original could not be heard.'}`
      : prep.state === 'stopped'
        ? `Stopped · ${prep.linesLeft} ${prep.linesLeft === 1 ? 'line' : 'lines'} not heard yet`
        : updatingOnly
          ? `Tag rules updated · ${prep.linesLeft} ${prep.linesLeft === 1 ? 'line' : 'lines'} to hear again`
          : `${prep.linesLeft} ${prep.linesLeft === 1 ? 'line' : 'lines'} not heard yet${prep.someHeard ? ' (changed since)' : ''}`;
  return (
    <div className={`mx-3 mt-2.5 min-h-[54px] flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] ${prep.state === 'failed' ? 'border-rose-500/30 bg-rose-500/[0.06] text-rose-200' : 'border-edge bg-slate-950/60 text-slate-300'}`}>
      <Ear className="w-3.5 h-3.5 shrink-0 text-indigo-300" />
      <span className="flex-1 min-w-0">
        {note}
        <span className="block text-[11px] text-slate-500">Nothing is sent until you press Start; Dub hears what is left. Words never change.</span>
      </span>
      <button type="button" onClick={prep.onStart} className="h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold cursor-default">
        {prep.state === 'waiting' ? 'Start' : 'Start again'}
      </button>
    </div>
  );
};

const ScriptBody: React.FC<{
  pace: PaceView;
  segments: AudioSegment[];
  deliveryOf?: (segment: AudioSegment) => string | null;
  oldDeliveryOf?: (segment: AudioSegment) => string | null;
  /** Expression is Natural; else `onNatural`, when given, turns it on. */
  natural: boolean;
  onNatural?: () => void;
  /** Natural's hearing, for its Start. */
  prep?: ExpressionPrepView | null;
  /** Each line's delivery tags, for the filters. */
  tagLines: Map<string, LineTagInfo>;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
}> = ({ pace, segments, deliveryOf, oldDeliveryOf, natural, onNatural, prep, tagLines, openId, onPick }) => {
  const [layout, setLayout] = useState<ScriptLayout>(() => readStored('dhvani.tagsWindow.layout', ['lines', 'paragraph'], 'lines'));
  const [copied, setCopied] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TagFilter>('all');
  const listRef = useRef<HTMLDivElement>(null);
  // Worked out each time: the tags come from functions the parent makes anew, and it is quick.
  const lines: TaggedLine[] = taggedScript(segments, { deliveryOf, oldDeliveryOf, pace: pace.on ? pace.lines : null });
  const tagCount = lines.reduce((n, line) => n + line.tags, 0);
  const most = Math.max(1, ...lines.map((line) => line.tags));
  const end = Math.max(1, ...segments.map((s) => s.endTime || 0));
  // The search: lines whose words or tags have it (a line's tags are in its text, in brackets).
  const needle = query.trim().toLowerCase();
  const shown = lines.filter((line) => (!needle || line.text.toLowerCase().includes(needle)) && matchesFilter(tagLines.get(String(line.segment.id)), filter));
  const infos = [...tagLines.values()];
  const counts = {
    auto: infos.filter((info) => matchesFilter(info, 'auto')).length,
    mine: infos.filter((info) => info.mine).length,
    none: infos.filter((info) => matchesFilter(info, 'none')).length,
    problems: infos.filter((info) => info.issues.length > 0).length,
  };
  const filterChip = (id: TagFilter, label: string, n: number, color: string, tip: string) => (
    <button
      key={id}
      type="button"
      onClick={() => setFilter(filter === id ? 'all' : id)}
      aria-pressed={filter === id}
      title={filter === id ? 'Show every line' : tip}
      className={`h-6 px-2 inline-flex items-center gap-1.5 rounded-md border text-[11.5px] tabular-nums cursor-default ${
        filter === id ? 'border-indigo-500 bg-indigo-500/15 text-indigo-100' : 'border-edge text-slate-400 hover:text-slate-200 hover:border-slate-600'
      }`}
    >
      <i className="w-[7px] h-[7px] rounded-[2px]" style={{ backgroundColor: color }} />
      {label} {n}
    </button>
  );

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
      {natural && prep && <HearBar prep={prep} />}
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
      {/* Which lines: heard (auto), yours, none, or with a problem Check found. */}
      {(natural || counts.auto + counts.mine > 0) && (
        <div className="px-3 pt-1 flex flex-wrap gap-1.5" role="group" aria-label="Show lines">
          {filterChip('auto', 'Auto', counts.auto, '#818cf8', 'Lines tagged from the original (Natural)')}
          {filterChip('mine', 'Yours', counts.mine, '#34d399', 'Lines whose tags you set by hand')}
          {filterChip('none', 'No tag', counts.none, '#475569', 'Lines with no delivery tag (pace and pauses not counted)')}
          {counts.problems > 0 && filterChip('problems', '⚠ Problems', counts.problems, '#fb7185', 'Lines Check found a problem in')}
        </div>
      )}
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
        {shown.length === 0 && (
          <div className="px-3 py-3 text-[12px] text-slate-500">{needle ? `No line or tag matches "${query.trim()}"${filter === 'all' ? '' : ' here'}.` : 'No line here.'}</div>
        )}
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
        What the voice reads{pace.on ? ', pace and pauses included' : ''}. Click a line to open it in Review; the tag button at its end changes its tags.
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
  /** Natural's hearing, for its Start in the Script tab. */
  prep?: ExpressionPrepView | null;
  /** Whether a line's tags were set by hand, for the Yours filter. */
  mineOf?: (segment: AudioSegment) => boolean;
  /** Puts a line's tags as given (Check's fixes); they become the user's. */
  onLineChange?: (segment: AudioSegment, tagged: string) => void;
  /** Every voice reads tags (Eleven v3/v4, Sonic 3). */
  takesTags?: boolean;
  /**
   * Expression, here and not in Dub settings (2026-12-20): Off, Neutral or
   * Natural, for every dub on this computer. `onChange` absent: shown only.
   */
  expression?: { value: VoiceExpression; onChange?: (value: VoiceExpression) => void; cartesia: boolean; notTagged: string };
  /** Tags off: no tag reaches the voice (Natural's, the user's own, pace and pauses); they are kept. */
  tagsOff?: boolean;
  onTagsOff?: (off: boolean) => void;
  openId: string | null;
  onPick: (segment: AudioSegment) => void;
  /** Fills the panel it sits in (Review's Tags panel) instead of keeping its own height. */
  fill?: boolean;
}> = ({
  pace,
  segments,
  deliveryOf,
  oldDeliveryOf,
  natural = false,
  onNatural,
  prep,
  mineOf,
  onLineChange,
  takesTags = true,
  expression,
  tagsOff = false,
  onTagsOff,
  openId,
  onPick,
  fill = false,
}) => {
  const [tab, setTab] = useState<TagsTab>(() => readStored('dhvani.tagsWindow.tab', ['script', 'pace', 'check'], 'script'));
  // Worked out each time, as the Script tab's lines: the sources are functions the parent makes anew.
  const tagLines = tagLinesOf(segments, deliveryOf, mineOf);
  const problems = [...tagLines.values()].filter((line) => line.issues.length > 0).length;
  const pick = (next: TagsTab) => {
    setTab(next);
    store('dhvani.tagsWindow.tab', next);
  };
  return (
    <div className={`w-full flex flex-col ${fill ? 'flex-1 min-h-0' : 'max-h-[min(70vh,640px)]'}`}>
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
      {expression && !tagsOff && (
        <div className="px-3 py-1.5 border-b border-edge grid gap-1 text-[11.5px]">
          <div className="flex items-center gap-2">
            <span className="text-slate-300 font-semibold">Expression</span>
            <span className="inline-flex rounded-md border border-edge overflow-hidden" role="radiogroup" aria-label="Expression">
              {(['off', 'neutral', 'natural'] as VoiceExpression[]).map((id) => {
                // Natural needs every voice on a model that performs tags.
                const blocked = id === 'natural' && !takesTags;
                const shown: VoiceExpression = takesTags || expression.value === 'off' ? expression.value : 'neutral';
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={shown === id}
                    disabled={!expression.onChange || blocked}
                    onClick={() => expression.onChange?.(id)}
                    title={blocked ? expression.notTagged : undefined}
                    className={`px-2.5 h-6 cursor-default disabled:cursor-not-allowed ${
                      shown === id ? 'bg-slate-800 text-slate-100 font-semibold' : blocked ? 'text-slate-600' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {id === 'off' ? 'Off' : id === 'neutral' ? 'Neutral' : 'Natural'}
                  </button>
                );
              })}
            </span>
          </div>
          <p className="text-slate-500 leading-snug">
            {expressionNote(takesTags || expression.value === 'off' ? expression.value : 'neutral', takesTags, expression.cartesia, expression.notTagged)}
          </p>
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
        {(['script', 'pace', 'check'] as TagsTab[]).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => pick(id)}
            className={`px-2.5 py-1.5 -mb-px border-b-2 inline-flex items-center gap-1.5 cursor-default ${tab === id ? 'border-indigo-500 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
            title={id === 'check' ? 'Tag problems to fix before Dub: opposite tags, repeats, too many, a voice that can’t read them' : undefined}
          >
            {id === 'script' ? 'Script' : id === 'pace' ? 'Pace' : 'Check'}
            {id === 'check' && problems > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500/20 text-rose-200 text-[10.5px] font-semibold tabular-nums flex items-center justify-center">{problems}</span>
            )}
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
          prep={tagsOff ? null : prep}
          tagLines={tagLines}
          openId={openId}
          onPick={onPick}
        />
      ) : tab === 'pace' ? (
        <PaceBody pace={pace} segments={segments} deliveryOf={deliveryOf} openId={openId} onPick={onPick} />
      ) : (
        <CheckBody pace={pace} lines={tagLines} takesTags={takesTags} onLineChange={tagsOff ? undefined : onLineChange} openId={openId} onPick={onPick} />
      )}
      </div>
    </div>
  );
};

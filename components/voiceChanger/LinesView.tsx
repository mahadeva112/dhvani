import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Minus, Play, Square } from 'lucide-react';
import { takeSamples } from '../../services/autoRetake';
import type { LineProgress, VoiceLine } from '../../services/voiceChangeService';
import { effectLabel } from '../../services/voiceEffects';
import { useWindowRows } from '../useWindowRows';
import { usePlayer, Wave, type Side, type Which } from './player';

export type LineFilter = 'all' | 'todo' | 'check' | 'changed';

/** "1:05" */
export const clock = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds));
  const h = Math.floor(t / 3600);
  return `${h > 0 ? `${h}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}` : Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const nameOf = (line: VoiceLine) => [line.voice?.name, line.effect && effectLabel(line.effect)].filter(Boolean).join(' · ');

/** Why a changed line is worth a listen. */
export const checkText = (check: NonNullable<VoiceLine['check']>) =>
  check.missing
    ? check.word
      ? `Missing: ${check.word}`
      : `Silent at ${check.missing[0].toFixed(1)} s`
    : `${Math.round(Math.abs(check.change ?? 0) * 100)}% ${(check.change ?? 0) > 0 ? 'longer' : 'shorter'}`;

const inFilter = (line: VoiceLine, progress: LineProgress | undefined, filter: LineFilter) => {
  if (filter === 'todo') return !line.after;
  if (filter === 'check') return Boolean(line.check) || progress?.state === 'error';
  if (filter === 'changed') return Boolean(line.after);
  return true;
};

const small = 'h-[26px] px-2.5 rounded-[7px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-[12px] text-slate-100 cursor-default disabled:opacity-50';

const Tick: React.FC<{ state: boolean | 'mixed'; label: string; disabled: boolean; title?: string; onClick: (e: React.MouseEvent) => void }> = ({ state, label, disabled, title, onClick }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={state}
    aria-label={label}
    title={title}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onClick(e);
    }}
    className={`w-[17px] h-[17px] rounded-[5px] border grid place-items-center text-white cursor-default disabled:opacity-35 ${state ? 'bg-indigo-500 border-indigo-500' : 'border-slate-600'}`}
  >
    {state === 'mixed' ? <Minus className="w-3 h-3" /> : state ? <Check className="w-3 h-3" strokeWidth={3} /> : null}
  </button>
);

/** Every line of the dub: what it is changed into, which are picked, and the current one before and after. */
export const LinesView: React.FC<{
  lines: VoiceLine[];
  colorOf: (speaker: string) => string;
  /** The name of the voice each speaker has in the dub. */
  dubVoiceName: (speaker: string) => string;
  progress: Record<string, LineProgress>;
  running: boolean;
  picked: Set<string>;
  onPick: (keys: string[], on: boolean) => void;
  /** A line can be changed: its speaker has a voice to change into, or an effect is on. */
  canChange: (line: VoiceLine) => boolean;
  current: string | null;
  onCurrent: (key: string) => void;
  which: Which;
  onWhich: (which: Which) => void;
  onAgain: (key: string) => void;
  onBack: (key: string) => void;
  onKeep: (key: string) => void;
  bankBlob: Blob;
  sampleRate: number;
  float: boolean;
}> = ({ lines, colorOf, dubVoiceName, progress, running, picked, onPick, canChange, current, onCurrent, which, onWhich, onAgain, onBack, onKeep, bankBlob, sampleRate, float }) => {
  const [filter, setFilter] = useState<LineFilter>('all');
  const counts = useMemo(() => {
    const count = (f: LineFilter) => lines.filter((line) => inFilter(line, progress[line.key], f)).length;
    return { all: lines.length, todo: count('todo'), check: count('check'), changed: count('changed') };
  }, [lines, progress]);
  const shown = useMemo(() => lines.filter((line) => inFilter(line, progress[line.key], filter)), [lines, progress, filter]);
  const line = lines.find((l) => l.key === current) ?? null;

  const scroller = useRef<HTMLDivElement>(null);
  const rows = useWindowRows({ scroller, count: shown.length, estimate: () => 44, keyOf: (n) => shown[n]?.key ?? '', data: shown });

  /* The current line's two takes. */
  const [sides, setSides] = useState<{ key: string; before: Side | null; after: Side | null }>({ key: '', before: null, after: null });
  const beforeAt = line ? `${line.before.bankStart}:${line.before.length}:${line.before.gain}` : '';
  const afterAt = line?.after ? `${line.after.bankStart}:${line.after.length}:${line.after.gain}` : '';
  useEffect(() => {
    let gone = false;
    if (!line) return setSides({ key: '', before: null, after: null });
    const side = async (take: { bankStart: number; length: number; gain: number } | null): Promise<Side | null> => (take ? { samples: await takeSamples(bankBlob, take, float), rate: sampleRate, gain: take.gain } : null);
    Promise.all([side(line.before), side(line.after)]).then(
      ([before, after]) => !gone && setSides({ key: line.key, before, after }),
      () => !gone && setSides({ key: line.key, before: null, after: null })
    );
    return () => {
      gone = true;
    };
    // The takes' place names their samples; the bank's file grows after them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line?.key, beforeAt, afterAt, sampleRate, float]);
  const ready = sides.key === current;
  const heard: Which = which === 'after' && sides.after ? 'after' : 'before';
  const player = usePlayer(ready ? sides.before : null, ready ? sides.after : null, heard);

  const step = (by: number) => {
    const n = shown.findIndex((l) => l.key === current);
    const next = shown[Math.max(0, Math.min(shown.length - 1, n + by))];
    if (!next) return;
    onCurrent(next.key);
    rows.scrollToRow(shown.indexOf(next), 'nearest');
  };
  const latest = useRef({ step, player, sides, heard });
  latest.current = { step, player, sides, heard };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      // Another window over this one, a list or a field has the keys.
      if (e.ctrlKey || e.metaKey || e.altKey || target.closest?.('input, textarea, select, [role="listbox"], [role="option"]')) return;
      if (document.querySelectorAll('[role="dialog"]').length > 1) return;
      const now = latest.current;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') now.step(e.key === 'ArrowDown' ? 1 : -1);
      else if (e.key === ' ' && !target.closest?.('button')) now.player.toggle();
      else if (e.key.toLowerCase() === 'b' && now.sides.after) onWhich(now.heard === 'after' ? 'before' : 'after');
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onWhich]);

  /* Shift + click ticks everything from the last tick to here. */
  const lastTick = useRef<string | null>(null);
  const tick = (key: string, shift: boolean) => {
    const on = !picked.has(key);
    const from = shift && lastTick.current ? shown.findIndex((l) => l.key === lastTick.current) : -1;
    const to = shown.findIndex((l) => l.key === key);
    const range = from >= 0 ? shown.slice(Math.min(from, to), Math.max(from, to) + 1) : [shown[to]];
    onPick(range.filter(canChange).map((l) => l.key), on);
    lastTick.current = key;
  };
  const able = shown.filter(canChange);
  const ticked = able.filter((l) => picked.has(l.key)).length;

  const status = (l: VoiceLine) => {
    const now = progress[l.key];
    if (now?.state === 'waiting') return { text: 'Waiting', tone: 'text-slate-500', busy: true };
    if (now?.state === 'changing') return { text: 'Changing…', tone: 'text-indigo-300', busy: true };
    if (now?.state === 'error') return { text: now.message || 'Not changed', tone: 'text-rose-300', busy: false };
    if (now?.state === 'silent') return { text: 'Came back silent, old voice kept', tone: 'text-amber-300', busy: false };
    if (l.check) return { text: checkText(l.check), tone: 'text-amber-300', busy: false };
    if (l.after) return { text: nameOf(l), tone: 'text-emerald-300', busy: false };
    if (now?.state === 'done' || now?.state === 'flag') return { text: 'Changed', tone: 'text-emerald-300', busy: true };
    return { text: canChange(l) ? '' : 'Kept as is', tone: 'text-slate-500', busy: false };
  };

  return (
    <div className="grid grid-rows-[auto_minmax(0,1fr)_auto] min-w-0 min-h-0">
      <div className="flex items-center gap-3 px-[18px] py-2.5 border-b border-edge">
        <Tick
          state={ticked === 0 ? false : ticked === able.length ? true : 'mixed'}
          label="All lines"
          disabled={running || able.length === 0}
          title={able.length === 0 ? 'Pick a voice to change into first' : undefined}
          onClick={() => onPick(able.map((l) => l.key), ticked < able.length)}
        />
        <div role="radiogroup" aria-label="Show" className="flex p-0.5 gap-0.5 rounded-lg bg-slate-950 border border-edge">
          {(
            [
              ['all', 'All'],
              ['todo', 'Not changed'],
              ['check', 'To check'],
              ['changed', 'Changed'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={filter === id}
              onClick={() => setFilter(id)}
              className={`h-[26px] px-2.5 rounded-md text-[12px] cursor-default ${filter === id ? 'bg-slate-800 text-slate-100 font-semibold' : 'text-slate-400 hover:text-slate-100'}`}
            >
              {label}
              <span className={`ml-1.5 font-normal tabular-nums ${id === 'check' && counts.check > 0 ? 'text-amber-300' : 'text-slate-500'}`}>{counts[id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div ref={scroller} className="overflow-y-auto overscroll-contain [scrollbar-width:thin] px-2 py-1.5" role="list" aria-label="Lines">
        <div ref={rows.spacerRef} style={{ height: rows.padTop }} />
        {shown.slice(rows.start, rows.end).map((l, i) => {
          const n = rows.start + i;
          const can = canChange(l);
          const now = status(l);
          const isCurrent = l.key === current;
          const failed = progress[l.key]?.state === 'error';
          const acts = !running && !now.busy && (l.after || failed);
          return (
            <div
              key={l.key}
              ref={rows.rowRef(n)}
              role="listitem"
              aria-current={isCurrent || undefined}
              onClick={() => onCurrent(l.key)}
              className={`group h-11 px-2.5 grid items-center gap-3 rounded-[9px] grid-cols-[17px_2rem_2.75rem_4.5rem_minmax(0,1fr)_3rem_minmax(6.5rem,max-content)] xl:grid-cols-[17px_2rem_3rem_7rem_minmax(0,1fr)_3rem_minmax(11rem,max-content)] ${isCurrent ? 'bg-indigo-950' : 'hover:bg-white/[0.03]'}`}
            >
              <Tick state={can && picked.has(l.key)} label={`Line ${l.number}`} disabled={!can || running} title={can ? undefined : `Pick a voice for ${l.speaker} first`} onClick={(e) => tick(l.key, e.shiftKey)} />
              <span className="text-[12px] text-slate-500 tabular-nums">{l.number}</span>
              <span className="text-[12px] text-slate-500 tabular-nums">{clock(l.start)}</span>
              <span className="flex items-center gap-2 min-w-0 text-[12px]">
                <span className="w-[9px] h-[9px] rounded-full shrink-0" style={{ background: colorOf(l.speaker) }} />
                <span className="truncate" title={l.speaker}>{l.speaker}</span>
              </span>
              <span className={`truncate text-[14px] leading-6 ${can || l.after ? 'text-slate-100' : 'text-slate-500'}`}>{l.text}</span>
              <span className="text-right text-[12px] text-slate-500 tabular-nums whitespace-nowrap">{l.seconds.toFixed(1)} s</span>
              <span className="min-w-0 flex justify-end">
                <span title={now.text} className={`truncate max-w-[13rem] text-[12px] ${now.tone} ${acts ? (isCurrent ? 'hidden' : 'group-hover:hidden group-focus-within:hidden') : ''}`}>
                  {now.text}
                </span>
                {acts && (
                  <span className={`gap-1.5 ${isCurrent ? 'flex' : 'hidden group-hover:flex group-focus-within:flex'}`} onClick={(e) => e.stopPropagation()}>
                    {l.check && !failed && (
                      <button type="button" className={small} onClick={() => onKeep(l.key)} title="It sounds right: take it off To check">
                        Keep
                      </button>
                    )}
                    <button type="button" className={small} onClick={() => onAgain(l.key)}>
                      {failed ? 'Try again' : 'Again'}
                    </button>
                    {l.after && (
                      <button type="button" className={small} onClick={() => onBack(l.key)}>
                        Old voice
                      </button>
                    )}
                  </span>
                )}
              </span>
            </div>
          );
        })}
        <div style={{ height: rows.padBottom }} />
        {shown.length === 0 && <p className="py-14 text-center text-[13px] text-slate-500">No lines here</p>}
      </div>

      <div className="border-t border-edge px-[18px] py-3 grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-2">
        <button
          type="button"
          onClick={player.toggle}
          disabled={!ready || !sides.before}
          aria-label={player.playing ? 'Stop' : 'Play the line'}
          title={player.playing ? 'Stop (Space)' : 'Play the line (Space)'}
          className={`w-[30px] h-[30px] rounded-full grid place-items-center cursor-default disabled:opacity-40 ${player.playing ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-100 hover:bg-slate-700'}`}
        >
          {player.playing ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
        </button>
        <div role="radiogroup" aria-label="Compare" title="Change between them while it plays (B)" className="flex p-0.5 gap-0.5 rounded-lg bg-slate-950 border border-edge">
          {(['before', 'after'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={heard === id}
              disabled={id === 'after' && !line?.after}
              onClick={() => onWhich(id)}
              className={`h-[26px] px-3 rounded-md text-[12px] cursor-default disabled:opacity-45 ${heard === id ? 'bg-slate-800 text-slate-100 font-semibold' : 'text-slate-400 enabled:hover:text-slate-100'}`}
            >
              {id === 'before' ? 'Before' : 'After'}
            </button>
          ))}
        </div>
        <Wave side={ready ? sides[heard] : null} at={player.at} seconds={player.seconds} tone={heard} onSeek={player.seek} label="Place in the line" className="h-11" />
        <span className="text-[12px] text-slate-400 tabular-nums whitespace-nowrap">
          {player.at.toFixed(1)} / {(line?.seconds ?? 0).toFixed(1)} s
        </span>
        <p className="col-span-full min-h-6 max-h-12 overflow-hidden text-[12.5px] leading-6 text-slate-400">
          {line ? (
            <>
              <b className="font-semibold text-slate-100">Line {line.number}</b>
              <span className={`mx-2.5 ${heard === 'after' && line.check ? 'text-amber-300' : ''}`}>
                {heard === 'after' ? [nameOf(line), line.check && checkText(line.check)].filter(Boolean).join(' · ') : [line.before.voice, line.before.effect && effectLabel(line.before.effect)].filter(Boolean).join(' · ') || dubVoiceName(line.speaker)}
              </span>
              <span className="text-[14px] text-slate-200">{line.text}</span>
            </>
          ) : (
            'Click a line to hear it'
          )}
        </p>
      </div>
    </div>
  );
};

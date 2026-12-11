import React, { useEffect, useState } from 'react';
import { AudioLines, Gauge, Lock, LockOpen, Mic, Play, RotateCcw, SunDim, Volume2 } from 'lucide-react';
import { InspectorCard, InspectorTabs } from './InspectorCard';
import { SpeakerName } from './SpeakerName';
import { MAX_EDIT_RATE, MIN_EDIT_RATE } from '../services/syncEditModel';
import type { DubLineActions, PickedDubLine } from './SyncEditTimeline';

/*
 * Video edit's Inspector for a line of the dub picked on the timeline, as
 * Resolve's Inspector has an audio clip: Audio (volume, speed, fades) and
 * Line (its words, whether it is in sync, a new take). Mock B (2026-12-11): no row of
 * actions under it; Play, Takes and Lock sit by the Inspector's title (DubLineHeadActions),
 * the rest is the line's right-click menu and its keys (S, G, M, A, Delete).
 */

const GAIN_MIN = -24;
const GAIN_MAX = 12;
/** 62.5 -> "1:02.50" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(2).padStart(5, '0')}`;

/** A slider that saves once, when let go: each save is a step in the project's history and renders the dub. */
const SaveOnRelease: React.FC<{ label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onSave: (v: number) => void; disabled?: boolean }> = ({
  label,
  value,
  min,
  max,
  step,
  show,
  onSave,
  disabled,
}) => {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [value]);
  const now = draft ?? value;
  const save = () => {
    if (draft !== null && Math.abs(draft - value) > 1e-9) onSave(draft);
    else setDraft(null);
  };
  return (
    <label className="flex items-center gap-2 min-w-0 text-[12px]">
      <span className="w-[84px] shrink-0 text-slate-400 truncate">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={now}
        disabled={disabled}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={save}
        onKeyUp={save}
        onBlur={save}
        aria-label={label}
        className="flex-1 min-w-0 accent-violet-500 disabled:opacity-40"
      />
      <span className="w-[58px] shrink-0 text-right font-mono text-slate-100 tabular-nums truncate">{show(now)}</span>
    </label>
  );
};

const ActionButton: React.FC<{ label: string; keyName?: string; onClick: () => void; danger?: boolean; pressed?: boolean; children: React.ReactNode }> = ({ label, keyName, onClick, danger, pressed, children }) => (
  <button
    type="button"
    onClick={onClick}
    title={keyName ? `${label} (${keyName})` : label}
    aria-label={label}
    aria-pressed={pressed}
    className={`w-7 h-7 rounded-md flex items-center justify-center cursor-default ${
      pressed ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/60' : danger ? 'text-slate-400 hover:text-rose-300 hover:bg-slate-800' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
    }`}
  >
    {children}
  </button>
);

export const DubLineInspector: React.FC<{ line: PickedDubLine; actions: { current: DubLineActions | null }; onSeek: (t: number) => void }> = ({ line, actions: ref, onSeek }) => {
  // Read when clicked: the timeline fills it in on each draw.
  const actions = {
    split: () => ref.current?.split(),
    align: () => ref.current?.align(),
    playFrom: () => ref.current?.playFrom(),
    reset: () => ref.current?.reset(),
    join: () => ref.current?.join(),
    mute: () => ref.current?.mute(),
    lock: () => ref.current?.lock(),
    remove: () => ref.current?.remove(),
    retake: () => ref.current?.retake(),
    set: (patch: Parameters<DubLineActions['set']>[0]) => ref.current?.set(patch),
  };
  const [tab, setTab] = useState<'audio' | 'line'>('audio');
  const many = line.count > 1;
  const isLine = line.clip === null;
  const set = actions.set;
  return (
    <>
      <InspectorTabs<'audio' | 'line'>
        label="Audio or line"
        value={tab}
        onChange={setTab}
        className="-mx-3 -mt-3"
        tabs={[
          { id: 'audio', label: 'Audio', icon: Volume2, hint: 'Volume, speed and fades' },
          { id: 'line', label: 'Line', icon: AudioLines, hint: 'Its words, whether it is in sync, a new take' },
        ]}
      />
      {many && <p className="text-[11px] text-slate-400">{line.count} parts picked: what you set here goes to all of them.</p>}

      {tab === 'audio' ? (
        <>
          <InspectorCard
            icon={Volume2}
            title="Volume"
            value={line.muted ? 'Muted' : `${line.gainDb > 0 ? '+' : ''}${line.gainDb.toFixed(1)} dB`}
            foldable={false}
            onReset={() => set({ gainDb: 0 })}
            resetDisabled={line.gainDb === 0}
            resetTip="0 dB again"
          >
            <SaveOnRelease label="Gain" value={line.gainDb} min={GAIN_MIN} max={GAIN_MAX} step={0.5} show={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} onSave={(gainDb) => set({ gainDb })} />
          </InspectorCard>
          <InspectorCard
            icon={Gauge}
            title="Speed"
            value={`${Math.round(line.rate * 100)} %`}
            foldable={false}
            onReset={isLine || many ? () => set({ rate: 1 }) : undefined}
            resetDisabled={Math.abs(line.rate - 1) < 0.001}
            resetTip="100 % again"
          >
            <SaveOnRelease
              label="Speed"
              value={line.rate}
              min={MIN_EDIT_RATE}
              max={MAX_EDIT_RATE}
              step={0.01}
              show={(v) => `${Math.round(v * 100)} %`}
              onSave={(rate) => set({ rate })}
              disabled={!isLine && !many}
            />
            <p className="text-[11px] text-slate-500">{isLine || many ? 'Pitch stays the same. It keeps its start; slower stops at the next line.' : 'A clip keeps its own speed.'}</p>
          </InspectorCard>
          <InspectorCard
            icon={SunDim}
            title="Fades"
            value={`${Math.round(line.fadeIn * 1000)} · ${Math.round(line.fadeOut * 1000)} ms`}
            foldable={false}
            onReset={() => set({ fadeIn: 0, fadeOut: 0 })}
            resetDisabled={line.fadeIn === 0 && line.fadeOut === 0}
            resetTip="No fades"
          >
            <SaveOnRelease label="In" value={line.fadeIn} min={0} max={1} step={0.01} show={(v) => `${Math.round(v * 1000)} ms`} onSave={(fadeIn) => set({ fadeIn })} />
            <SaveOnRelease label="Out" value={line.fadeOut} min={0} max={1} step={0.01} show={(v) => `${Math.round(v * 1000)} ms`} onSave={(fadeOut) => set({ fadeOut })} />
          </InspectorCard>
        </>
      ) : (
        <InspectorCard icon={AudioLines} title={line.clip ? 'Clip' : `Line ${line.label}`} value={line.speaker ? <SpeakerName name={line.speaker} /> : undefined} foldable={false}>
          {line.clip ? (
            <p className="text-[12px] text-slate-300">{line.clip === 'Original' ? 'A clip of the original voice.' : `A clip of ${line.clip}.`}</p>
          ) : (
            <p className="text-[15px] leading-6 text-slate-100">{line.text || <span className="text-slate-500">No words</span>}</p>
          )}
          <button type="button" onClick={() => onSeek(line.start)} className="self-start font-mono text-[11px] text-slate-400 hover:text-slate-100 tabular-nums cursor-default" title="Go there">
            {clock(line.start)} – {clock(line.end)}
          </button>
          {isLine && (line.problem ? <p className="text-[11.5px] text-amber-300">{line.problem}</p> : <p className="text-[11.5px] text-emerald-300">In sync</p>)}
          {isLine && (
            <button
              type="button"
              onClick={() => actions.retake()}
              title="New readings of this line to pick from (T)"
              className="h-8 px-3 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-default"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Retake this line
            </button>
          )}
        </InspectorCard>
      )}

      <p className="text-[11px] text-slate-500">More: right-click the line on the timeline.</p>
    </>
  );
};

/** Play, Takes and Lock for the picked line of the dub, by the Inspector's title (Mock B, 2026-12-11). */
export const DubLineHeadActions: React.FC<{ line: PickedDubLine; actions: { current: DubLineActions | null } }> = ({ line, actions }) => {
  const isLine = line.clip === null;
  return (
    <span className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Line actions">
      <ActionButton label="Play from here" keyName="/" onClick={() => actions.current?.playFrom()}>
        <Play className="w-3.5 h-3.5" />
      </ActionButton>
      {isLine && (
        <ActionButton label="Takes" keyName="T" onClick={() => actions.current?.retake()}>
          <Mic className="w-3.5 h-3.5" />
        </ActionButton>
      )}
      {isLine && (
        <ActionButton label={line.locked ? 'Unlock: Sync may move it again' : 'Lock: Sync again leaves it where it is'} keyName="L" pressed={line.locked} onClick={() => actions.current?.lock()}>
          {line.locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
        </ActionButton>
      )}
    </span>
  );
};

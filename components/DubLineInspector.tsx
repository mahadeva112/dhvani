import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, FolderOpen, Gauge, Lock, LockOpen, Mic, Play, RotateCcw, SunDim, Volume2 } from 'lucide-react';
import { InspectorCard, InspectorTabs } from './InspectorCard';
import { SpeakerName } from './SpeakerName';
import { PhoneticSmartTextarea } from './PhoneticSmartTextarea';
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

/**
 * A slider that saves once, when let go: each save is a step in the project's history and renders the dub.
 * Its number works as Resolve's: drag it left or right to change it (Shift: finer), double-click it to type
 * one (in what it shows: dB, %, ms; `scale` turns that into the value), Enter keeps it, Esc puts it back.
 */
const SaveOnRelease: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  onSave: (v: number) => void;
  disabled?: boolean;
  /** What the number shows is the value times this (100 for %, 1000 for ms). */
  scale?: number;
}> = ({ label, value, min, max, step, show, onSave, disabled, scale = 1 }) => {
  const [draft, setDraft] = useState<number | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  useEffect(() => setDraft(null), [value]);
  const now = draft ?? value;
  const fix = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const keep = (v: number | null) => {
    if (v !== null && Math.abs(v - value) > 1e-9) onSave(v);
    else setDraft(null);
  };
  const save = () => keep(draft);
  const typed = (t: string) => {
    const n = Number(t.replace(/[^\d.+-]/g, ''));
    return t.trim() !== '' && Number.isFinite(n) ? fix(n / scale) : null;
  };
  return (
    <div className="flex items-center gap-2 min-w-0 text-[12px]">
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
      {typing !== null ? (
        <input
          autoFocus
          aria-label={`${label}, typed`}
          inputMode="decimal"
          spellCheck={false}
          value={typing}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setTyping(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const v = typed(typing);
              setTyping(null);
              keep(v);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setTyping(null);
            }
          }}
          onBlur={() => {
            const v = typed(typing);
            setTyping(null);
            keep(v);
          }}
          className="w-[58px] shrink-0 h-6 rounded-md border border-violet-400/70 bg-[#0b0c0e] px-1.5 text-right font-mono text-[11.5px] tabular-nums text-slate-100 focus:outline-none"
        />
      ) : (
        <span
          role="spinbutton"
          aria-label={label}
          aria-valuenow={now}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-disabled={disabled}
          title={disabled ? undefined : 'Drag left or right to change (Shift: finer) · double-click to type'}
          onPointerDown={(e) => {
            if (disabled || e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, v: now, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const dx = e.clientX - d.x;
            if (!d.moved && Math.abs(dx) < 3) return;
            d.moved = true;
            setDraft(fix(d.v + dx * ((max - min) / 250) * (e.shiftKey ? 0.1 : 1)));
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
            if (d?.moved) save();
          }}
          onPointerCancel={() => {
            drag.current = null;
            setDraft(null);
          }}
          onDoubleClick={() => {
            if (disabled) return;
            setTyping(String(Number((now * scale).toFixed(scale === 1 ? 1 : 0))));
          }}
          className={`w-[58px] shrink-0 h-6 rounded-md border border-transparent px-1.5 flex items-center justify-end font-mono text-slate-100 tabular-nums truncate select-none ${
            disabled ? 'opacity-40' : 'cursor-ew-resize hover:border-[#2a2c32] hover:bg-[#0b0c0e]'
          }`}
        >
          {show(now)}
        </span>
      )}
    </div>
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

export const DubLineInspector: React.FC<{
  line: PickedDubLine;
  actions: { current: DubLineActions | null };
  onSeek: (t: number) => void;
  /** The dub language, typed in as on Review (phonetic typing). */
  language: string;
  /** The script's words of each cue the line was voiced from. */
  texts: { id: string; text: string }[];
  /** A cue's words typed here, saved as Review saves them; the line then waits for a retake in its new words. */
  onTextChange?: (id: string, text: string) => void;
  /** Opens another project: the one a pasted line's words and voice are in. */
  onOpenProject?: (id: string) => void;
}> = ({ line, actions: ref, onSeek, language, texts, onTextChange, onOpenProject }) => {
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
              scale={100}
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
            <SaveOnRelease label="In" value={line.fadeIn} min={0} max={1} step={0.01} show={(v) => `${Math.round(v * 1000)} ms`} scale={1000} onSave={(fadeIn) => set({ fadeIn })} />
            <SaveOnRelease label="Out" value={line.fadeOut} min={0} max={1} step={0.01} show={(v) => `${Math.round(v * 1000)} ms`} scale={1000} onSave={(fadeOut) => set({ fadeOut })} />
          </InspectorCard>
        </>
      ) : (
        <InspectorCard icon={AudioLines} title={line.clip ? 'Clip' : `Line ${line.label}`} value={line.speaker ? <SpeakerName name={line.speaker} /> : undefined} foldable={false}>
          {line.clip ? (
            line.lineOf ? (
              <>
                <p className="text-[12px] text-slate-300">A line of “{line.lineOf.name}”, as a sound. Its words and voice are there: retake it there, then copy it over again.</p>
                {onOpenProject && (
                  <button
                    type="button"
                    onClick={() => onOpenProject(line.lineOf!.project)}
                    className="h-8 px-3 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-default"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Open that project
                  </button>
                )}
              </>
            ) : (
              <p className="text-[12px] text-slate-300">{line.clip === 'Original' ? 'A clip of the original voice.' : `A clip of ${line.clip}.`}</p>
            )
          ) : (
            texts.length > 0 && onTextChange ? (
              <div className="flex flex-col gap-1.5" title={`Type to change the ${language} words: the line then waits for a retake in them`}>
                {texts.map((cue) => (
                  <PhoneticSmartTextarea
                    key={cue.id}
                    showQuickSymbols={false}
                    value={cue.text}
                    language={language}
                    onChange={(text) => onTextChange(cue.id, text)}
                    rows={1}
                    autoGrow
                    placeholder={`${language} line`}
                    bare
                    quiet="line"
                    fontSize={15}
                  />
                ))}
              </div>
            ) : (
              <p className="text-[15px] leading-6 text-slate-100">{line.text || <span className="text-slate-500">No words</span>}</p>
            )
          )}
          <button type="button" onClick={() => onSeek(line.start)} className="self-start font-mono text-[11px] text-slate-400 hover:text-slate-100 tabular-nums cursor-default" title="Go there">
            {clock(line.start)} – {clock(line.end)}
          </button>
          {isLine && (line.problem ? <p className="text-[11.5px] text-amber-300">{line.problem}</p> : <p className="text-[11.5px] text-emerald-300">In sync</p>)}
          {isLine && (
            <button
              type="button"
              onClick={() => actions.retake()}
              title={/\D/.test(line.label) ? 'New readings of this part to pick from; the other parts stay as they are (T)' : 'New readings of this line to pick from (T)'}
              className="h-8 px-3 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-default"
            >
              <RotateCcw className="w-3.5 h-3.5" /> {/\D/.test(line.label) ? `Retake ${line.label}` : 'Retake this line'}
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

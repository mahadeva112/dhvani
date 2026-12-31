import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsLeft, ChevronsRight, ClipboardCheck, Download, Mic, Pause, Play, Search, Timer, Video, X } from 'lucide-react';
import { CenteredPanel } from './CenteredPanel';
import { PhoneticSmartTextarea } from './PhoneticSmartTextarea';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { speakerShortName } from './SpeakerName';
import { useLiveTime } from './useLiveTime';
import type { AudioSegment } from '../types';
import type { SyncReport, SyncUnitReport } from '../services/syncService';
import { lineNote } from '../services/davinciExport';
import { findIndicLanguageConfig } from '../services/indicTransliteration';

/**
 * Check the dub (Mock C, 2026-12-18): after a sync, every line of the dub with
 * the original beside it, the video on the right playing the dub. It is the
 * Dub page's own player seen in a window: play, the track heard and the
 * playhead are the page's. The dub's words are edited in place (a box only
 * while typing, as in Review's rows); a new take is the line's retake window
 * (Takes), so nothing is voiced from here.
 */

type Fit = { label: string; tone: string };

/** Whether the fit pills show; off by default, the user opens them (2026-12-18). */
const FIT_KEY = 'dhvani.dubCheck.fit.v1';
const readShowFit = () => {
  try {
    return localStorage.getItem(FIT_KEY) === '1';
  } catch {
    return false;
  }
};

/** How a placed line went, in a few words, on the Dub page's own "to check" rule. */
const fitOf = (unit: SyncUnitReport): Fit => {
  if (unit.silent) return { label: 'No audio', tone: 'bg-rose-500/15 text-rose-300' };
  if (unit.exceeded) return { label: `Too long +${(unit.exceededBy || 0).toFixed(1)} s`, tone: 'bg-amber-500/15 text-amber-300' };
  if (unit.short) return { label: `Ends early −${(unit.shortBy || 0).toFixed(1)} s`, tone: 'bg-sky-500/15 text-sky-300' };
  if (!unit.inSync) {
    const off = unit.offset !== null && Number.isFinite(unit.offset) ? unit.offset : null;
    return { label: off === null ? 'Off timing' : `${off > 0 ? 'Late' : 'Early'} ${Math.abs(off).toFixed(1)} s`, tone: 'bg-amber-500/15 text-amber-300' };
  }
  return { label: 'In sync', tone: 'bg-emerald-500/10 text-emerald-300' };
};

const clock = (t: number) => {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  const r = Math.floor(s - m * 60);
  return `${m}:${String(r).padStart(2, '0')}`;
};

const nameOf = (language: string) => {
  const native = findIndicLanguageConfig(language)?.nativeName;
  return native && native !== language ? `${native} · ${language}` : language;
};

const FitPill: React.FC<{ unit: SyncUnitReport }> = ({ unit }) => {
  const fit = fitOf(unit);
  return <span className={`inline-flex items-center h-5 px-1.5 rounded-[5px] text-[11px] font-medium whitespace-nowrap ${fit.tone}`}>{fit.label}</span>;
};

export const DubCheckWindow: React.FC<
  ReviewClock & {
    open: boolean;
    onClose: () => void;
    report: SyncReport;
    segments: AudioSegment[];
    sourceLanguage: string;
    targetLanguage: string;
    speakerColorOf: Map<string, string>;
    /** Lines whose words changed since the sync: voiced again by Sync again → changed only. */
    pendingKeys: string[];
    /** Lines given to another speaker since the dub, by key: who the dub still plays them as (services/speakerChange.ts). */
    oldVoice?: Record<string, string>;
    video: ReviewVideo | null;
    onAddVideo: () => void;
    /** The track the player plays. */
    trackMode: 'source' | 'synth' | 'both';
    onTrackMode: (mode: 'source' | 'synth') => void;
    onTogglePlay: () => void;
    /** Moves the player to a time on the original's clock. */
    onSeek: (t: number) => void;
    /** Plays a line on the track heard and stops at its end. */
    onPlayLine: (start: number, end: number) => void;
    onUpdateText: (cueId: string | number, text: string) => void;
    /** Opens the line's retake window, or undefined when it can't be. */
    onTakes?: (key: string) => void;
    onSave: () => void;
  }
> = ({
  open,
  onClose,
  report,
  segments,
  sourceLanguage,
  targetLanguage,
  speakerColorOf,
  pendingKeys,
  oldVoice = {},
  video,
  onAddVideo,
  trackMode,
  onTrackMode,
  onTogglePlay,
  onSeek,
  onPlayLine,
  onUpdateText,
  onTakes,
  onSave,
  ...playClock
}) => {
  const { currentTime, isPlaying, getLiveTime } = playClock;
  const units = report.units;
  const cueById = useMemo(() => new Map(segments.map((seg) => [String(seg.id), seg])), [segments]);
  // A line still in the voice of the speaker it had is one to check too.
  const needsCheck = (u: SyncUnitReport) => lineNote(u) !== null || u.key in oldVoice;
  const oldVoiceCount = Object.keys(oldVoice).length;
  const toCheck = useMemo(() => units.filter(needsCheck), [units, oldVoice]); // eslint-disable-line react-hooks/exhaustive-deps
  const speakers = useMemo(() => [...new Set(units.map((u) => u.speaker || '').filter(Boolean))], [units]);

  const [query, setQuery] = useState('');
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [onlyCheck, setOnlyCheck] = useState(false);
  const [follow, setFollow] = useState(true);
  /** The fit pills (In sync, Too long…): hidden until the Fit button shows them. */
  const [showFit, setShowFit] = useState(readShowFit);
  const toggleFit = () =>
    setShowFit((on) => {
      try {
        localStorage.setItem(FIT_KEY, on ? '0' : '1');
      } catch {
        /* kept for this window only */
      }
      return !on;
    });
  const [picked, setPicked] = useState<string | null>(null);

  // Each time it opens: the lines to check first when there are any, the line playing picked.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSpeaker(null);
    setOnlyCheck(toCheck.length > 0);
    setPicked(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return units.filter((u) => {
      if (onlyCheck && !needsCheck(u)) return false;
      if (speaker && (u.speaker || '') !== speaker) return false;
      if (!q) return true;
      const words = [u.sourceText, ...u.cueIds.map((id) => cueById.get(String(id))?.textTarget || '')].join(' ').toLowerCase();
      return words.includes(q) || String(u.index + 1) === q;
    });
  }, [units, onlyCheck, speaker, query, cueById]);

  const now = useLiveTime(currentTime, isPlaying && open, getLiveTime, 0.1);
  /** The line under the playhead, on the original's clock. */
  const playingKey = useMemo(() => {
    let hit: SyncUnitReport | null = null;
    for (const u of units) {
      if (u.srcStart <= now + 0.05) hit = u;
      else break;
    }
    return hit && now < hit.srcEnd + 0.75 ? hit.key : null;
  }, [units, now]);

  const listRef = useRef<HTMLDivElement>(null);
  const editing = useRef(false);
  // Follow the video: the line playing becomes the picked one and comes into view; never while typing.
  useEffect(() => {
    if (!open || !follow || !isPlaying || !playingKey || editing.current) return;
    setPicked(playingKey);
    const row = listRef.current?.querySelector<HTMLElement>(`[data-check-key="${CSS.escape(playingKey)}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open, follow, isPlaying, playingKey]);

  const pickedUnit = units.find((u) => u.key === (picked ?? playingKey)) ?? shown[0] ?? null;
  const pickedIndex = pickedUnit ? units.indexOf(pickedUnit) : -1;
  const goLine = (step: number) => {
    const next = units[Math.min(units.length - 1, Math.max(0, pickedIndex + step))];
    if (!next) return;
    setPicked(next.key);
    onSeek(next.srcStart);
    listRef.current?.querySelector<HTMLElement>(`[data-check-key="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  const sourceName = sourceLanguage || 'Original';
  const chip = (on: boolean) =>
    `h-7 px-2.5 inline-flex items-center gap-1.5 rounded-full border text-[12px] cursor-default transition-colors ${
      on ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-200' : 'border-edge text-slate-400 hover:text-slate-200 hover:bg-slate-800'
    }`;
  const smallBtn = 'h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 cursor-default disabled:opacity-40';

  return (
    <CenteredPanel
      open={open}
      onClose={onClose}
      label="Check the dub"
      // Under the retake window (z-50), so Takes opens over it and the list stays where it was.
      layerClassName="z-[47]"
      className="max-w-[1240px] h-[min(820px,100%)] !overflow-hidden"
    >
      <header className="flex items-center gap-3 px-5 pt-4 pb-3 border-b border-edge shrink-0">
        <span className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 bg-indigo-500/15 text-indigo-300">
          <ClipboardCheck className="w-[18px] h-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-100">Check the dub</h2>
          <p className="text-[12px] text-slate-400 truncate">
            {nameOf(targetLanguage)} · {units.length} line{units.length === 1 ? '' : 's'} ·{' '}
            {toCheck.length > 0 ? `${toCheck.length} to check` : 'all in sync'}
          </p>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* The lines */}
        <div className="order-2 lg:order-1 flex-1 min-w-0 min-h-0 flex flex-col lg:border-r border-edge">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-edge shrink-0">
            <label className="h-8 w-44 flex items-center gap-2 px-2.5 rounded-lg border border-slate-700 bg-slate-950 text-slate-500 focus-within:border-indigo-400">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search the lines"
                className="min-w-0 flex-1 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 outline-none"
              />
            </label>
            {speakers.length > 1 && (
              <>
                <button type="button" onClick={() => setSpeaker(null)} className={chip(speaker === null)}>
                  Everyone
                </button>
                {speakers.map((name) => (
                  <button key={name} type="button" onClick={() => setSpeaker(speaker === name ? null : name)} className={chip(speaker === name)} title={name}>
                    <span className="w-[7px] h-[7px] rounded-full" style={{ background: speakerColorOf.get(name) || '#818cf8' }} />
                    {speakerShortName(name)}
                  </button>
                ))}
              </>
            )}
            {toCheck.length > 0 && (
              <button
                type="button"
                onClick={() => setOnlyCheck((v) => !v)}
                aria-pressed={onlyCheck}
                title="Only the lines that are too long, end early, are off their timing or came back silent"
                className={onlyCheck ? chip(true) : `${chip(false)} !text-amber-300 !border-amber-500/30`}
              >
                To check <span className="text-[11px] opacity-70 font-mono">{toCheck.length}</span>
              </button>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={toggleFit}
              aria-pressed={showFit}
              title={showFit ? 'Hide how each line fits its time' : 'Show how each line fits its time: in sync, too long, ends early, no audio'}
              className={chip(showFit)}
            >
              <Timer className="w-3.5 h-3.5" /> Fit
            </button>
            <label className="inline-flex items-center gap-2 text-[12px] text-slate-400 cursor-default select-none">
              Follow the video
              <button
                type="button"
                role="switch"
                aria-checked={follow}
                onClick={() => setFollow((v) => !v)}
                className={`relative w-8 h-[18px] rounded-full transition-colors cursor-default ${follow ? 'bg-indigo-600' : 'bg-slate-700'}`}
              >
                <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all ${follow ? 'left-[16px]' : 'left-[2px]'}`} />
              </button>
            </label>
          </div>

          <div className="hidden md:grid grid-cols-[2rem_1fr_1.25fr_7.5rem] gap-3 px-5 py-1.5 border-b border-edge text-[11px] uppercase tracking-wider text-slate-500 shrink-0">
            <span />
            <span className="truncate">{sourceName}</span>
            <span className="truncate">{targetLanguage}</span>
            <span className="text-right">{showFit ? 'Time · fit' : 'Time'}</span>
          </div>

          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-2">
            {shown.length === 0 && (
              <p className="px-3 py-8 text-center text-[13px] text-slate-500">
                {onlyCheck && !query && !speaker ? 'Every line is in sync.' : 'No line matches.'}
              </p>
            )}
            {shown.map((unit) => {
              const isPicked = pickedUnit?.key === unit.key;
              const isPlayingLine = playingKey === unit.key;
              const cues = unit.cueIds.map((id) => cueById.get(String(id))).filter((c): c is AudioSegment => Boolean(c));
              const original = cues.map((c) => c.textSource || '').join(' ').trim() || unit.sourceText;
              const changed = pendingKeys.includes(unit.key);
              return (
                <div
                  key={unit.key}
                  data-check-key={unit.key}
                  onMouseDown={() => {
                    if (!isPicked) {
                      setPicked(unit.key);
                      onSeek(unit.srcStart);
                    }
                  }}
                  className={`relative grid grid-cols-[2rem_1fr] md:grid-cols-[2rem_1fr_1.25fr_7.5rem] gap-x-3 gap-y-1 px-2.5 py-2 mb-0.5 rounded-[10px] border cursor-default ${
                    isPicked ? 'bg-indigo-500/[0.08] border-indigo-400/35' : 'border-transparent hover:bg-slate-800/50'
                  }`}
                >
                  {isPicked && <span aria-hidden="true" className="absolute -left-px top-2.5 bottom-2.5 w-[3px] rounded-full bg-indigo-500" />}
                  <span
                    className={`mt-0.5 h-5 min-w-[22px] px-1 inline-flex items-center justify-center rounded-[5px] font-mono text-[11px] font-medium ${
                      isPlayingLine && isPlaying ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {unit.index + 1}
                  </span>
                  <div className="min-w-0 text-[12.5px] leading-[1.55] text-slate-400">
                    {speakers.length > 1 && unit.speaker && (
                      <span className="inline-flex items-center gap-1 mr-1.5 text-[11px] text-slate-500 align-[1px]">
                        <span className="w-[6px] h-[6px] rounded-full" style={{ background: speakerColorOf.get(unit.speaker) || '#818cf8' }} />
                        {speakerShortName(unit.speaker)}
                      </span>
                    )}
                    {original}
                  </div>
                  <div className="col-start-2 md:col-start-auto min-w-0 flex flex-col gap-0.5" onFocusCapture={() => (editing.current = true)} onBlurCapture={() => (editing.current = false)}>
                    {cues.map((cue) => (
                      <PhoneticSmartTextarea
                        key={String(cue.id)}
                        showQuickSymbols={false}
                        value={cue.textTarget || ''}
                        language={targetLanguage}
                        onChange={(text) => onUpdateText(cue.id, text)}
                        rows={1}
                        autoGrow
                        placeholder={`${targetLanguage} line`}
                        bare
                        quiet="line"
                        fontSize={14.5}
                      />
                    ))}
                    {changed && <span className="text-[11px] text-indigo-300">Changed · voiced again by Sync again</span>}
                    {unit.key in oldVoice && (
                      <span className="text-[11px] text-amber-300" title="Its speaker changed since the dub. Takes → Retake voices it in the new speaker's voice, in the same words.">
                        Old voice · still {oldVoice[unit.key]}'s · retake it
                      </span>
                    )}
                  </div>
                  <div className="col-start-2 md:col-start-auto flex md:flex-col items-center md:items-end gap-1.5 text-[11.5px] text-slate-500">
                    <span className="font-mono">
                      {clock(unit.srcStart)} – {clock(unit.srcEnd)}
                    </span>
                    {showFit && <FitPill unit={unit} />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* The video and the picked line */}
        <div className="order-1 lg:order-2 w-full lg:w-[420px] shrink-0 flex flex-col gap-3 p-4 border-b lg:border-b-0 border-edge">
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-slate-500">Playing</span>
            <span role="group" aria-label="Track heard" className="inline-flex p-[2px] rounded-[9px] border border-edge bg-slate-950">
              {(['source', 'synth'] as const).map((mode) => {
                const on = mode === 'source' ? trackMode === 'source' : trackMode !== 'source';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onTrackMode(mode)}
                    aria-pressed={on}
                    className={`h-7 px-3 inline-flex items-center gap-1.5 rounded-[7px] text-[12.5px] cursor-default ${on ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    <span className={`w-[7px] h-[7px] rounded-full ${on ? 'bg-indigo-400' : 'bg-slate-600'}`} />
                    {mode === 'source' ? 'Original' : 'Dub'}
                  </button>
                );
              })}
            </span>
          </div>

          <div className="relative w-full aspect-video rounded-[10px] overflow-hidden bg-black">
            {video ? (
              <>
                <div className="absolute inset-0">
                  <ReviewPicture video={video} {...playClock} className="w-full h-full" />
                </div>
                <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} className="absolute inset-0 cursor-default" />
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-6">
                <Video className="w-6 h-6 text-slate-600" />
                <p className="text-[12px] text-slate-500">No video with this project. The dub plays on its own.</p>
                <button type="button" onClick={onAddVideo} className={smallBtn}>
                  <Video className="w-3.5 h-3.5" /> Add video
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button type="button" onClick={() => goLine(-1)} disabled={pickedIndex <= 0} title="Previous line" aria-label="Previous line" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 cursor-default">
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button type="button" onClick={onTogglePlay} title={isPlaying ? 'Pause' : 'Play'} aria-label={isPlaying ? 'Pause' : 'Play'} className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-100 hover:bg-slate-800 cursor-default">
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            </button>
            <button type="button" onClick={() => goLine(1)} disabled={pickedIndex >= units.length - 1} title="Next line" aria-label="Next line" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 cursor-default">
              <ChevronsRight className="w-4 h-4" />
            </button>
            <span className="ml-2 font-mono text-[12px] text-slate-400">{clock(now)}</span>
          </div>

          {pickedUnit && (
            <div className="rounded-[10px] border border-edge bg-slate-950/60 px-3 py-2.5 flex flex-col gap-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Line {pickedUnit.index + 1}
                {pickedUnit.speaker ? ` · ${pickedUnit.speaker}` : ''}
              </div>
              <div className="flex items-center gap-2 font-mono text-[12px] text-slate-300">
                <span title="How long the original line runs">Slot {(pickedUnit.srcEnd - pickedUnit.srcStart).toFixed(1)} s</span>
                <span className="text-slate-600">·</span>
                <span title="How long the dub line runs, as placed">
                  Dub{' '}
                  {pickedUnit.placedStart !== null && pickedUnit.placedEnd !== null ? `${(pickedUnit.placedEnd - pickedUnit.placedStart).toFixed(1)} s` : '—'}
                </span>
                <span className="flex-1" />
                {showFit && <FitPill unit={pickedUnit} />}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => onPlayLine(pickedUnit.srcStart, pickedUnit.srcEnd)} className={smallBtn}>
                  <Play className="w-3.5 h-3.5 fill-current" /> Play line
                </button>
                {onTakes && (
                  <button type="button" onClick={() => onTakes(pickedUnit.key)} title="Open this line's retake window: new takes, new words, tags" className={smallBtn}>
                    <Mic className="w-3.5 h-3.5" /> Takes
                  </button>
                )}
              </div>
              {/* Under the buttons, with a row always kept: following the video, the picked line changes by itself */}
              {showFit && (
                <p className="min-h-[18px] text-[12px] text-slate-400">
                  {lineNote(pickedUnit) && `${lineNote(pickedUnit)!.replace(/^Line \d+:\s*/, '').replace(/^./, (c) => c.toUpperCase())}.`}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="flex items-center gap-2 px-5 py-3 border-t border-edge shrink-0">
        <p className="flex-1 min-w-0 text-[12px] text-slate-400">
          {oldVoiceCount > 0
            ? `${oldVoiceCount} line${oldVoiceCount === 1 ? '' : 's'} still in the old voice since ${oldVoiceCount === 1 ? 'its' : 'their'} speaker changed: retake ${oldVoiceCount === 1 ? 'it' : 'them'} (Takes, or Retake on Review) before saving.`
            : pendingKeys.length > 0
            ? `${pendingKeys.length} changed line${pendingKeys.length === 1 ? '' : 's'}: Sync again → changed only voices ${pendingKeys.length === 1 ? 'it' : 'them'} again.`
            : 'Words changed here show on the Dub page at once.'}
        </p>
        <button type="button" onClick={onClose} className="h-9 px-4 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 cursor-default">
          Close
        </button>
        <button
          type="button"
          onClick={onSave}
          className="h-9 px-4 flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold whitespace-nowrap cursor-default active:translate-y-px"
        >
          <Download className="w-4 h-4" /> Save the dub…
        </button>
      </footer>
    </CenteredPanel>
  );
};

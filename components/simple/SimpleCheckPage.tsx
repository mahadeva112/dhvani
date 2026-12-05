import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, Ear, Languages, Loader2, Lock, Pause, Play, Redo2, RefreshCw, Repeat, RotateCcw, Settings2, Undo2, Unlock, VolumeX, Volume2 } from 'lucide-react';
import type { AudioSegment, BatchJob } from '../../types';
import type { SyncUnitReport } from '../../services/syncService';
import { clockLabel, linesToLook } from '../../services/simpleMode';
import { speakerOf } from '../../services/speakers';
import { LINE_GAIN_MAX, LINE_GAIN_MIN } from '../../services/simpleLineEdits';
import { ReviewVideoDock } from '../review/ReviewVideoDock';
import type { ReviewDockLine } from '../review/ReviewVideoDock';
import { PhoneticTextarea } from '../review/PhoneticTextarea';
import { useLiveTime } from '../useLiveTime';
import { scrollWithin } from '../scrollWithin';
import { SimpleLanguages } from './SimpleLanguages';
import { SimpleBackgroundWindow, useBackgroundPlayback, useDecodedBackground } from './SimpleBackground';
import { sourceCharacters } from '../../services/languageFamily';
import { SimpleTimeline, type SimpleTimelineBank, type SimpleTimelineSpeaker } from './SimpleTimeline';
import { partsOf, type SyncEditPart } from '../../services/syncEditModel';
import { readWaveAudio } from '../../services/audioService';
import { computePeaks, type WaveAudio } from '../../services/waveform';
import { useFillHeight } from './useFillHeight';
import { MAX_DB, MIN_DB, type MixerTrack } from '../useTrackMixer';
import type { SimpleModeProps } from './SimpleMode';

const targetOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
const sourceOf = (seg: AudioSegment) => seg.textSource || seg.originalText || '';
const EMPTY_KEYS = new Set<string>();
const EMPTY_GAINS: Record<string, number> = {};
/** Speakers the project has no colour for get these, in order. */
const PALETTE = ['#a78bfa', '#f472b6', '#38bdf8', '#34d399', '#fbbf24', '#fb7185'];

/** A slider, tick box or button has no typing: keys there still work the timeline. */
const NOT_TYPED = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);
const isTyping = (el: EventTarget | null) => {
  const node = el as HTMLElement | null;
  if (node?.tagName === 'INPUT' && NOT_TYPED.has((node as HTMLInputElement).type)) return false;
  return Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable));
};
const dbLabel = (db: number) => `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Simple Mode's Check page, laid out as ElevenLabs' Dubbing Studio (Mock C,
 * 2026-12-04): Undo / Redo over the line cards (original → dub, side by
 * side), the picture on the right, the timeline below with a pair of lanes
 * per speaker and the picked line's panel (its volume, voice, Loop, download,
 * take out), and a bottom row with the credits left, the language, "Voice
 * changed lines" and Download. Right-click any line for its menu.
 */
export const SimpleCheckPage: React.FC<SimpleModeProps & { job: BatchJob; onDownload: () => void }> = (props) => {
  const {
    job,
    segments,
    units,
    player,
    video,
    onUpdateSegment,
    onRedoLine,
    busyLineKey,
    lockedKeys,
    onToggleLock,
    onTrimLine,
    onEditLines,
    snap,
    onSnapChange,
    speakerLevels,
    onRetranslateCues,
    onHearOriginal,
    lineClips,
    onSplitLine,
    onJoinClips,
    trimmedKeys,
    onRegenerateTrim,
    onOpenPro,
    onDownload,
    history,
    pendingWordKeys,
    lineGains,
    mutedKeys,
    onSetLineGain,
    onSetLineMuted,
    onDownloadLine,
    loadCredits,
    speakers,
    renderSpeakerVoicePicker,
    targetLanguage,
    background,
    onKeepBackground,
    onSetBackground,
    onRemoveBackground,
    onDownloadBackground,
  } = props;
  // The loop that voices changed lines one after another calls the handlers of the latest render: each works on the project as the one before it left it.
  const latest = useRef(props);
  latest.current = props;
  const { currentTime, isPlaying, getLiveTime, playbackRate, duration, onSeek, onTogglePlay, trackMode, onTrackModeChange } = player;
  const hearingDub = trackMode !== 'source';
  const trimmed = trimmedKeys ?? EMPTY_KEYS;
  const stale = pendingWordKeys ?? EMPTY_KEYS;
  const muted = mutedKeys ?? EMPTY_KEYS;
  const gains = lineGains ?? EMPTY_GAINS;

  const cues = useMemo(() => segments.filter((s) => targetOf(s).trim() || sourceOf(s).trim()), [segments]);
  const unitOfCue = useMemo(() => {
    const map = new Map<string, SyncUnitReport>();
    for (const unit of units) for (const id of unit.cueIds) map.set(String(id), unit);
    return map;
  }, [units]);
  const cueById = useMemo(() => new Map(cues.map((c) => [String(c.id), c])), [cues]);
  /** One row per dub line, its cues together as ElevenLabs lists a dub; a cue in no dub line is a row of its own. Keyed by its first cue. */
  const rows = useMemo(() => {
    const out: { id: string; cues: AudioSegment[]; unit: SyncUnitReport | null }[] = [];
    const seen = new Set<string>();
    for (const cue of cues) {
      const id = String(cue.id);
      if (seen.has(id)) continue;
      const unit = unitOfCue.get(id) ?? null;
      const ids = new Set(unit ? unit.cueIds.map(String) : [id]);
      const members = cues.filter((c) => ids.has(String(c.id)) && !seen.has(String(c.id)));
      for (const c of members) seen.add(String(c.id));
      out.push({ id, cues: members.length ? members : [cue], unit });
    }
    return out;
  }, [cues, unitOfCue]);
  const rowOf = useMemo(() => new Map(rows.flatMap((row) => row.cues.map((c) => [String(c.id), row.id] as const))), [rows]);
  const speakerOfUnit = useCallback((unit: SyncUnitReport) => {
    const first = cueById.get(String(unit.cueIds[0]));
    return first ? speakerOf(first) : (unit.speaker || '').trim() || 'Speaker';
  }, [cueById]);
  /** Who speaks, in the order they are first heard, each with a colour. */
  const laneSpeakers = useMemo((): SimpleTimelineSpeaker[] => {
    const named = new Map(speakers.map((s) => [s.name, s.color]));
    const out: SimpleTimelineSpeaker[] = [];
    for (const cue of cues) {
      const name = speakerOf(cue);
      if (out.some((s) => s.name === name)) continue;
      const color = named.get(name);
      out.push({ name, color: color && /^#[0-9a-f]{6}$/i.test(color) ? color : PALETTE[out.length % PALETTE.length] });
    }
    return out;
  }, [cues, speakers]);
  const colorOf = (name: string) => laneSpeakers.find((s) => s.name === name)?.color ?? PALETTE[0];

  const look = useMemo(() => {
    const starts = units.map((u) => u.srcStart);
    return linesToLook(units, (key) => {
      const n = units.findIndex((u) => u.key === key);
      return n >= 0 && n + 1 < starts.length ? starts[n + 1] : null;
    });
  }, [units]);
  const lookKeys = useMemo(() => new Set(look.map((l) => l.key)), [look]);

  // The take bank's sound, read once per bank, for the dub lines' waves on the timeline.
  const [bankAudio, setBankAudio] = useState<WaveAudio | null>(null);
  const bankBlob = job.syncBankBlob;
  useEffect(() => {
    setBankAudio(null);
    if (!bankBlob) return;
    let live = true;
    readWaveAudio(bankBlob)
      .then((audio) => live && setBankAudio(audio))
      .catch((err) => console.warn('Could not draw the dub lines:', err));
    return () => {
      live = false;
    };
  }, [bankBlob]);
  const bankRate = job.syncBank?.sampleRate ?? 0;
  const timelineBank = useMemo((): SimpleTimelineBank | null => {
    if (!bankRate) return null;
    let peaks = null;
    try {
      peaks = bankAudio ? computePeaks(bankAudio) : null;
    } catch {
      peaks = null;
    }
    return { peaks, sampleRate: bankRate };
  }, [bankAudio, bankRate]);
  /** Each dub line's parts as edited, and where its take is in the bank. */
  const lineParts = useMemo(() => {
    const out = new Map<string, { parts: SyncEditPart[]; bankStart: number; length: number }>();
    const bank = job.syncBank;
    if (!bank) return out;
    for (const line of bank.lines) out.set(line.key, { parts: partsOf(job.syncEdits, line, bank.sampleRate), bankStart: line.bankStart, length: line.length });
    return out;
  }, [job.syncBank, job.syncEdits]);

  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The page fills the window down to its bottom edge: the timeline and the
  // bottom row sit there and the cards take every row above, scrolling inside.
  const { ref: pageRef, height: pageHeight } = useFillHeight<HTMLDivElement>();
  const now = useLiveTime(currentTime, isPlaying, getLiveTime, 0.1);
  const playingId = useMemo(() => {
    for (let i = cues.length - 1; i >= 0; i--) if (cues[i].startTime <= now + 0.05) return now <= cues[i].endTime + 0.4 ? String(cues[i].id) : null;
    return null;
  }, [cues, now]);

  // While playing, the line being heard stays in view.
  useEffect(() => {
    if (!isPlaying || !playingId || picked) return;
    // Inside the list only: scrollIntoView would move the whole page, the picture with it.
    scrollWithin(listRef.current?.querySelector(`[data-row="${CSS.escape(rowOf.get(playingId) ?? playingId)}"]`), 'nearest', true);
  }, [isPlaying, playingId, picked, rowOf]);

  const pickedCue = picked ? cueById.get(picked) ?? null : null;
  const pickedUnit = picked ? unitOfCue.get(picked) ?? null : null;

  /** Cues whose original words were changed here since they were translated: each line offers Translate again (never on its own). */
  const [sourceChanged, setSourceChanged] = useState<Set<string>>(() => new Set());
  /** The line being translated again, and how to stop it; a failure stays on the line. */
  const [translating, setTranslating] = useState<{ rowId: string; controller: AbortController } | null>(null);
  const [translateFailed, setTranslateFailed] = useState<{ rowId: string; message: string } | null>(null);
  useEffect(() => {
    setSourceChanged(new Set());
    setTranslateFailed(null);
    setTranslating((t) => {
      t?.controller.abort();
      return null;
    });
  }, [job.id]);

  /** The original's words of a cue changed by hand: saved, and the line offers Translate again when it has a translation. */
  const saveSource = (cue: AudioSegment, text: string) => {
    onUpdateSegment(cue.id, { textSource: text, originalText: text });
    if (onRetranslateCues && targetOf(cue).trim()) setSourceChanged((all) => new Set(all).add(String(cue.id)));
  };

  /** Translates a line's cues again from their original words as they are now; Cancel stops it and nothing changes. */
  const translateAgain = async (rowId: string, rowCues: AudioSegment[]) => {
    if (!onRetranslateCues || translating) return;
    const controller = new AbortController();
    setTranslating({ rowId, controller });
    setTranslateFailed(null);
    try {
      const now = rowCues.map((c) => latest.current.segments.find((s) => String(s.id) === String(c.id)) ?? c);
      const done = await onRetranslateCues(now, controller.signal);
      if (controller.signal.aborted) return;
      for (const seg of done) {
        const text = targetOf(seg).trim();
        if (text) latest.current.onUpdateSegment(seg.id, { textTarget: text, targetText: text, pausedTarget: undefined, pauseGuess: undefined });
      }
      setSourceChanged((all) => {
        const next = new Set(all);
        for (const c of rowCues) next.delete(String(c.id));
        return next;
      });
    } catch (err) {
      if (!controller.signal.aborted) setTranslateFailed({ rowId, message: (err as Error)?.message || 'The translation did not come back.' });
    } finally {
      setTranslating((t) => (t?.controller === controller ? null : t));
    }
  };

  /** The last words saved, so a blur and the focus that follows it (both before React draws again) save them once: one Undo step. */
  const saved = useRef<string | null>(null);
  /** Esc pressed: the typing is dropped, not saved by the blur it causes. */
  const cancelled = useRef(false);
  // Once the saved words are in (or Undo takes them back), the same words may be saved again.
  useEffect(() => {
    saved.current = null;
  }, [segments]);
  const commit = useCallback(() => {
    if (!pickedCue || draft === null || cancelled.current) return;
    const text = draft.replace(/\s*\n\s*/g, ' ').trim();
    const mark = `${pickedCue.id}|${text}`;
    if (text && text !== targetOf(pickedCue).trim() && saved.current !== mark) {
      saved.current = mark;
      onUpdateSegment(pickedCue.id, { textTarget: text, targetText: text });
    }
    setDraft(null);
  }, [pickedCue, draft, onUpdateSegment]);

  const pick = (id: string, seek = true) => {
    if (picked && picked !== id) commit();
    setPicked(id);
    setDraft(null);
    const cue = cueById.get(id);
    if (cue && seek) onSeek(cue.startTime);
    // In view in the list, as a click on the timeline would want.
    requestAnimationFrame(() => scrollWithin(listRef.current?.querySelector(`[data-row="${CSS.escape(rowOf.get(id) ?? id)}"]`), 'nearest', true));
  };

  /** A line's words as written now (the picked cue's unsaved typing in). */
  const textOf = (unit: SyncUnitReport, from: AudioSegment[] = segments) => {
    const ids = unit.cueIds.map(String);
    return from
      .filter((s) => ids.includes(String(s.id)))
      .map((s) => (String(s.id) === picked && draft !== null ? draft.replace(/\s*\n\s*/g, ' ').trim() : targetOf(s).trim()))
      .filter(Boolean)
      .join(' ');
  };

  const redo = (unit: SyncUnitReport | null = pickedUnit) => {
    if (!unit) return;
    const text = textOf(unit);
    commit();
    // A trimmed line is voiced again to fit its new length.
    if (onRegenerateTrim && trimmed.has(unit.key)) void onRegenerateTrim(unit, text || undefined);
    else if (onRedoLine && text) void onRedoLine(unit, text);
  };

  /** Lines whose voice is behind: new words, or a new length. Locked and taken-out lines wait. */
  const changed = units.filter((u) => (stale.has(u.key) || trimmed.has(u.key)) && !lockedKeys.has(u.key) && !muted.has(u.key));
  const [voicing, setVoicing] = useState<{ done: number; total: number } | null>(null);
  const voiceChanged = async () => {
    if (voicing || busyLineKey) return;
    commit();
    const keys = changed.map((u) => u.key);
    setVoicing({ done: 0, total: keys.length });
    try {
      for (let i = 0; i < keys.length; i++) {
        // The project as the last line left it: wait for its take to be in, then use this render's handlers.
        for (let t = 0; t < 100 && latest.current.busyLineKey; t++) await wait(50);
        await wait(30);
        const now = latest.current;
        const unit = now.units.find((u) => u.key === keys[i]);
        if (unit && !now.lockedKeys.has(unit.key)) {
          const text = textOf(unit, now.segments);
          if (now.onRegenerateTrim && now.trimmedKeys?.has(unit.key)) await now.onRegenerateTrim(unit, text || undefined);
          else if (now.onRedoLine && text) await now.onRedoLine(unit, text);
        }
        setVoicing({ done: i + 1, total: keys.length });
      }
    } finally {
      setVoicing(null);
    }
  };

  // Credits left on ElevenLabs: read when the page opens and again after each voicing.
  const [credits, setCredits] = useState<{ used: number; limit: number } | null>(null);
  const working = Boolean(busyLineKey) || Boolean(voicing);
  useEffect(() => {
    if (working || !loadCredits) return;
    let live = true;
    loadCredits()
      .then((c) => live && setCredits(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [working, loadCredits]);

  // Keep background: its lane and window, and its sound under the dub while the dub plays alone.
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const backgroundSound = useDecodedBackground(background?.blob);
  useBackgroundPlayback(backgroundSound, {
    on: trackMode === 'synth' && Boolean(background && !background.muted),
    gainDb: background?.gainDb ?? 0,
    isPlaying,
    playbackRate,
    getTime: () => getLiveTime?.() ?? currentTime,
  });

  // Loop the picked line: back to its start each time it ends, on whichever clock (original or dub) is later.
  const [loop, setLoop] = useState(false);
  const loopRange = useMemo(() => {
    if (pickedUnit) {
      const start = Math.min(pickedUnit.srcStart, pickedUnit.placedStart ?? Infinity);
      const end = Math.max(pickedUnit.srcEnd, pickedUnit.placedEnd ?? -Infinity);
      return { start, end };
    }
    return pickedCue ? { start: pickedCue.startTime, end: pickedCue.endTime } : null;
  }, [pickedUnit, pickedCue]);
  useEffect(() => {
    if (loop && isPlaying && loopRange && now > loopRange.end + 0.15) onSeek(loopRange.start);
  }, [loop, isPlaying, loopRange, now, onSeek]);
  const toggleLoop = () => {
    const on = !loop;
    setLoop(on);
    if (on && loopRange) {
      onSeek(loopRange.start);
      if (!isPlaying) onTogglePlay();
    }
  };

  // The picked line's volume while its slider is held; set when let go (one Undo step).
  const [gainDraft, setGainDraft] = useState<number | null>(null);
  useEffect(() => setGainDraft(null), [picked]);
  const setGain = (db: number) => {
    setGainDraft(null);
    if (pickedUnit && onSetLineGain && db !== (gains[pickedUnit.key] ?? 0)) onSetLineGain(pickedUnit.key, db);
  };

  const [menu, setMenu] = useState<{ cueId: string; x: number; y: number } | null>(null);
  const [voicePick, setVoicePick] = useState<{ speaker: string; anchor: HTMLElement } | null>(null);
  const multiSpeaker = speakers.length > 1;

  /** The red line now (live while playing). */
  const redLine = () => getLiveTime?.() ?? currentTime;
  /** The red line is inside `unit`'s dub, with room to cut. */
  const canSplit = (unit: SyncUnitReport) =>
    Boolean(onSplitLine) && unit.placedStart !== null && unit.placedEnd !== null && redLine() > unit.placedStart + 0.05 && redLine() < unit.placedEnd - 0.05;
  /** `unit`'s seam nearest the red line that can be joined: its left clip's id. */
  const joinNear = (unit: SyncUnitReport) => {
    const clips = lineClips?.[unit.key];
    if (!onJoinClips || !clips) return null;
    const t = redLine();
    let best: string | null = null;
    let distance = Infinity;
    clips.forEach((clip, i) => {
      if (!clip.joinNext) return;
      const d = Math.abs((clip.end + clips[i + 1].start) / 2 - t);
      if (d < distance) {
        distance = d;
        best = clip.id;
      }
    });
    return best;
  };

  // L loops the picked line, Delete takes it out of the dub (Undo or Put back brings it back), S cuts it at the red line, M joins its clips back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.key === 'l' || e.key === 'L') {
        if (!loopRange) return;
        e.preventDefault();
        toggleLoop();
      } else if (e.key === 'Delete' && pickedUnit && onSetLineMuted && !muted.has(pickedUnit.key)) {
        e.preventDefault();
        onSetLineMuted(pickedUnit.key, true);
      } else if ((e.key === 'o' || e.key === 'O') && pickedCue && onHearOriginal) {
        e.preventDefault();
        const row = rows.find((r) => r.cues.some((c) => String(c.id) === String(pickedCue.id)));
        if (row) onHearOriginal(row.cues[0].startTime, row.cues[row.cues.length - 1].endTime);
      } else if ((e.key === 's' || e.key === 'S') && pickedUnit && onSplitLine && canSplit(pickedUnit)) {
        e.preventDefault();
        onSplitLine(pickedUnit.key, redLine());
      } else if ((e.key === 'm' || e.key === 'M') && pickedUnit && onJoinClips) {
        const seam = joinNear(pickedUnit);
        if (!seam) return;
        e.preventDefault();
        onJoinClips(pickedUnit.key, seam);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const dockLines = useMemo(
    (): ReviewDockLine[] => cues.map((seg) => ({ id: String(seg.id), start: seg.startTime, end: seg.endTime, text: targetOf(seg), source: sourceOf(seg) })),
    [cues]
  );
  const firstLook = look[0] ? unitOfCue.get(look[0].key) ?? units.find((u) => u.key === look[0].key) : null;
  const lineNumber = (id: string) => rows.findIndex((row) => row.cues.some((c) => String(c.id) === id)) + 1;

  const iconButton = 'w-8 h-8 rounded-lg border border-edge text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40 flex items-center justify-center cursor-default';
  const smallButton = 'h-7 px-2.5 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1.5 cursor-default';

  const inspector = pickedUnit && pickedCue ? (() => {
    const key = pickedUnit.key;
    const name = speakerOfUnit(pickedUnit);
    const gain = gainDraft ?? gains[key] ?? 0;
    const out = muted.has(key);
    const voice = speakers.find((s) => s.name === name);
    return (
      <>
        <div className="text-[12.5px] leading-tight">
          <span className="font-semibold text-slate-100">Line {lineNumber(picked!)}</span>
          <span className="text-slate-500"> · </span>
          <span style={{ color: colorOf(name) }}>{name}</span>
          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
            {clockLabel(pickedUnit.placedStart ?? pickedUnit.srcStart)} – {clockLabel(pickedUnit.placedEnd ?? pickedUnit.srcEnd)}
          </div>
        </div>
        {onSetLineGain && (
          <label className="flex flex-col gap-1">
            <span className="flex items-center text-[11.5px] text-slate-400">
              Volume of this line
              <span className="ml-auto font-mono text-slate-300">{dbLabel(gain)}</span>
            </span>
            <input
              type="range"
              min={LINE_GAIN_MIN}
              max={LINE_GAIN_MAX}
              step={0.5}
              value={gain}
              disabled={out}
              onChange={(e) => setGainDraft(Number(e.target.value))}
              onPointerUp={(e) => setGain(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => setGain(Number((e.target as HTMLInputElement).value))}
              onDoubleClick={() => setGain(0)}
              title="Drag to set · double-click for 0 dB"
              className="w-full accent-indigo-400 disabled:opacity-40"
            />
          </label>
        )}
        {(() => {
          const own = (lineParts.get(key)?.parts ?? []).filter((p) => !p.copy).sort((a, b) => a.start - b.start);
          if (own.length === 0) return null;
          const fadeIn = own[0].fadeIn;
          const fadeOut = own[own.length - 1].fadeOut;
          return (
            <div className="flex flex-col gap-0.5 text-[11.5px] text-slate-400" title="Drag the round knobs on the line's top corners · double-click a knob for no fade">
              <span className="flex items-center">
                Fade in<span className="ml-auto font-mono text-slate-300">{fadeIn.toFixed(2)} s</span>
              </span>
              <span className="flex items-center">
                Fade out<span className="ml-auto font-mono text-slate-300">{fadeOut.toFixed(2)} s</span>
              </span>
              {own.length > 1 && <span className="text-[11px] text-slate-500">{own.length} parts</span>}
            </div>
          );
        })()}
        {multiSpeaker && voice && (
          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] text-slate-400">Voice</span>
            <button type="button" onClick={(e) => setVoicePick({ speaker: name, anchor: e.currentTarget })} className={`${smallButton} justify-between`} title={`Voice for ${name}: lines voiced from now on use it`}>
              <span className="truncate">{voice.voiceName}</span>
              <Settings2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={toggleLoop} aria-pressed={loop} title="Play this line over and over (L)" className={`${smallButton} ${loop ? '!border-indigo-400/70 bg-indigo-500/15 text-indigo-100' : ''}`}>
            <Repeat className="w-3.5 h-3.5" /> Loop
          </button>
          {onDownloadLine && (
            <button type="button" onClick={() => void onDownloadLine(pickedUnit)} disabled={pickedUnit.placedStart === null} title="Save this line of the dub as a WAV file" className={smallButton}>
              <Download className="w-3.5 h-3.5" /> This line
            </button>
          )}
          {onSetLineMuted && (
            <button
              type="button"
              onClick={() => onSetLineMuted(key, !out)}
              title={out ? 'Put this line back in the dub' : 'Take this line out of the dub: it stays here, silent, until put back (Delete)'}
              className={`${smallButton} ${out ? '!border-sky-500/60 text-sky-200' : ''}`}
            >
              {out ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {out ? 'Put back' : 'Take out'}
            </button>
          )}
        </div>
      </>
    );
  })() : (
    <p className="text-[12px] text-slate-500 leading-relaxed">Pick a line to set its volume, loop it, or save it on its own. Right-click a line for more.</p>
  );

  const menuUnit = menu ? unitOfCue.get(menu.cueId) ?? null : null;

  return (
    <div ref={pageRef} className="w-full min-h-0 flex flex-col gap-3" style={pageHeight ? { height: pageHeight } : undefined}>
      <div className="flex items-center gap-1.5 flex-wrap">
        {history && (
          <>
            <button type="button" onClick={history.onUndo} disabled={!history.undoLabel} aria-label="Undo" title={history.undoLabel ? `Undo ${history.undoLabel} · Ctrl+Z` : 'Nothing to undo'} className={iconButton}>
              <Undo2 className="w-4 h-4" />
            </button>
            <button type="button" onClick={history.onRedo} disabled={!history.redoLabel} aria-label="Redo" title={history.redoLabel ? `Redo ${history.redoLabel} · Ctrl+Shift+Z` : 'Nothing to redo'} className={iconButton}>
              <Redo2 className="w-4 h-4" />
            </button>
          </>
        )}
        {look.length > 0 && (
          <button
            type="button"
            onClick={() => firstLook && pick(String(firstLook.cueIds[0]))}
            title="Lines that run past their room, or could not meet their timing. Click to open the first."
            className="ml-1.5 h-8 px-2.5 rounded-lg border border-amber-600/60 bg-amber-500/10 text-amber-200 text-[12px] cursor-default"
          >
            {look.length} to look at
          </button>
        )}
        <HearControls player={player} />
        <span className="ml-auto" />
        <button type="button" onClick={onOpenPro} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 cursor-default">
          Open in Pro
        </button>
      </div>

      {/* Cards on the left, the picture on the right as big as half the page allows. */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(26rem,1.15fr)_minmax(0,1fr)] gap-3">
        {video ? (
          <ReviewVideoDock
            video={video}
            currentTime={currentTime}
            isPlaying={isPlaying}
            getLiveTime={getLiveTime}
            playbackRate={playbackRate}
            duration={duration}
            lines={dockLines}
            onSeek={onSeek}
            onTogglePlay={onTogglePlay}
            loop={loop}
            onLoopChange={toggleLoop}
            onPlaybackRateChange={player.onPlaybackRateChange}
            lineUnder={false}
            className="lg:order-2"
            track={{ dub: hearingDub, onChange: (dub) => onTrackModeChange(dub ? 'synth' : 'source', { play: isPlaying }) }}
          />
        ) : (
          <div className="lg:order-2 bg-slate-950 border border-edge rounded-2xl flex flex-col items-center justify-center gap-3 p-6">
            <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} className="w-14 h-14 rounded-full bg-slate-100 text-slate-900 flex items-center justify-center cursor-default">
              {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
            </button>
            <span className="font-mono text-[12.5px] text-slate-400">
              {clockLabel(now).slice(0, -1)} / {clockLabel(duration).slice(0, -3)}
            </span>
          </div>
        )}

        {/* One row per dub line, as ElevenLabs lists a dub: its time over it, who says it on the left, the dub big with the original under it, the speaker's colour down the right. */}
        <div ref={listRef} className="bg-slate-900/90 border border-edge rounded-2xl overflow-y-auto min-h-0 py-1.5" role="list" aria-label="Lines">
          {rows.map((row, n) => {
            const id = row.id;
            const unit = row.unit;
            const first = row.cues[0];
            const last = row.cues[row.cues.length - 1];
            const on = row.cues.some((c) => String(c.id) === picked);
            const playing = !on && row.cues.some((c) => String(c.id) === playingId);
            const name = speakerOf(first);
            const flagged = unit ? lookKeys.has(unit.key) : false;
            const locked = unit ? lockedKeys.has(unit.key) : false;
            const busy = unit ? busyLineKey === unit.key : false;
            const isStale = unit ? stale.has(unit.key) : false;
            const isTrimmed = unit ? trimmed.has(unit.key) : false;
            const out = unit ? muted.has(unit.key) : false;
            const tag = 'px-1.5 rounded-md font-sans text-[10.5px] font-medium';
            return (
              <div
                key={id}
                data-row={id}
                role="listitem"
                aria-label={`Line ${n + 1}`}
                onClick={() => {
                  const lastId = String(last.id);
                  // Heard from the line's start; the caret goes to the end of its words.
                  if (!on) pick(id);
                  requestAnimationFrame(() => {
                    const box = listRef.current?.querySelector<HTMLTextAreaElement>(`[data-edit="${CSS.escape(lastId)}"]`);
                    if (!box || document.activeElement === box) return;
                    box.focus();
                    box.setSelectionRange(box.value.length, box.value.length);
                  });
                }}
                onContextMenu={(e) => {
                  if (!unit) return;
                  e.preventDefault();
                  if (!on) pick(id, false);
                  setMenu({ cueId: id, x: e.clientX, y: e.clientY });
                }}
                className={`group/row grid grid-cols-[6.5rem_minmax(0,1fr)_3px] gap-x-4 px-4 pt-2.5 pb-3 cursor-default ${
                  on ? 'bg-indigo-500/[0.08]' : playing ? 'bg-slate-800/45' : 'hover:bg-slate-800/25'
                } ${out ? 'opacity-55' : ''}`}
              >
                <span />
                {/* The line's time, what is to be done about it, and its Lock and Redo, all on one row (shown on hover or when picked). */}
                <div className="flex items-center gap-1.5 mb-1 h-5 font-mono text-[11.5px] text-slate-500 min-w-0" onClick={(e) => e.stopPropagation()}>
                  <span className="shrink-0">
                    {clockLabel(first.startTime)} – {clockLabel(last.endTime)}
                  </span>
                  {isStale &&
                    (unit && onRedoLine && !isTrimmed ? (
                      <button
                        type="button"
                        onClick={() => redo(unit)}
                        disabled={busy || locked || Boolean(voicing)}
                        title={locked ? 'New words, old voice. Unlock the line to voice them.' : 'New words, old voice: click to voice the new words. Nothing else moves.'}
                        className={`${tag} h-5 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 disabled:opacity-60 flex items-center gap-1 cursor-default`}
                      >
                        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                        new words · old voice
                      </button>
                    ) : (
                      <span className={`${tag} bg-sky-500/15 text-sky-300`}>new words · old voice</span>
                    ))}
                  {isTrimmed &&
                    (unit && onRegenerateTrim ? (
                      <button
                        type="button"
                        onClick={() => redo(unit)}
                        disabled={busy || locked || Boolean(voicing)}
                        title={locked ? 'New length. Unlock the line to voice it again.' : 'New length: click to voice this line again, fitted to the length you trimmed it to. Words as written now.'}
                        className={`${tag} h-5 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 disabled:opacity-60 flex items-center gap-1 cursor-default`}
                      >
                        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        new length · regenerate
                      </button>
                    ) : (
                      <span className={`${tag} bg-sky-500/15 text-sky-300`}>new length</span>
                    ))}
                  {onRetranslateCues &&
                    (translating?.rowId === id ? (
                      <span className={`${tag} h-5 bg-sky-500/15 text-sky-300 flex items-center gap-1`}>
                        <Loader2 className="w-3 h-3 animate-spin" /> translating
                        <button type="button" onClick={() => translating.controller.abort()} className="ml-1 underline underline-offset-2 hover:text-sky-100 cursor-default">
                          Cancel
                        </button>
                      </span>
                    ) : row.cues.some((c) => sourceChanged.has(String(c.id))) || translateFailed?.rowId === id ? (
                      <button
                        type="button"
                        onClick={() => void translateAgain(id, row.cues)}
                        disabled={Boolean(translating)}
                        title={
                          translateFailed?.rowId === id
                            ? `${translateFailed.message} Click to try again.`
                            : 'The original words changed: click to translate this line again from them. The rest of the script stays as it is.'
                        }
                        className={`${tag} h-5 ${translateFailed?.rowId === id ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25' : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'} disabled:opacity-60 flex items-center gap-1 cursor-default`}
                      >
                        <Languages className="w-3 h-3" />
                        {translateFailed?.rowId === id ? 'translation failed · try again' : 'new original · translate again'}
                      </button>
                    ) : null)}
                  {flagged && <span className={`${tag} bg-amber-500/15 text-amber-300`}>may run long</span>}
                  {out && <span className={`${tag} bg-slate-700/60 text-slate-300`}>taken out</span>}
                  {unit && (
                    <span className="ml-auto flex items-center gap-0.5 font-sans">
                      {onHearOriginal && (
                        <button
                          type="button"
                          onClick={() => onHearOriginal(first.startTime, last.endTime)}
                          title="Listen again: the original of this line (O)"
                          aria-label="Listen to the original"
                          className={`w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default ${
                            on ? '' : 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'
                          }`}
                        >
                          <Ear className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onRedoLine && !isStale && !isTrimmed && (
                        <button
                          type="button"
                          onClick={() => redo(unit)}
                          disabled={busy || locked || Boolean(voicing)}
                          title={locked ? 'Unlock the line to voice it again' : 'Redo line: voice this line again, in its words as written now. Nothing else moves.'}
                          aria-label="Redo line"
                          className={`w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center cursor-default ${
                            on || busy ? '' : 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'
                          }`}
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        </button>
                      )}
                      {onToggleLock ? (
                        <button
                          type="button"
                          onClick={() => onToggleLock(unit.key)}
                          title={locked ? 'Unlock: a new dub may change this line again' : 'Lock: a new dub leaves this line as it is'}
                          aria-label={locked ? 'Unlock line' : 'Lock line'}
                          aria-pressed={locked}
                          className={`w-6 h-6 rounded-md flex items-center justify-center cursor-default hover:bg-slate-800 ${
                            locked ? 'text-amber-300' : `text-slate-400 hover:text-slate-100 ${on ? '' : 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100'}`
                          }`}
                        >
                          {locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                      ) : (
                        locked && <Lock className="w-3 h-3 text-slate-400" aria-label="Locked" />
                      )}
                    </span>
                  )}
                </div>
                <span />

                <div className="pt-[3px] text-[13px] text-slate-300 text-center truncate" title={name}>
                  {name}
                </div>
                <div className="min-w-0">
                  {/* The dub's words are edited where they stand, as on ElevenLabs: click into them and type; nothing grows or moves. One part per cue. */}
                  {row.cues.map((c) => {
                    const cid = String(c.id);
                    const editing = cid === picked;
                    return (
                      <PhoneticTextarea
                        key={cid}
                        data-edit={cid}
                        rows={1}
                        value={editing && draft !== null ? draft : targetOf(c)}
                        onChange={(text) => {
                          // Typed back to the saved words: nothing to save, and Ctrl+Z is the project's again.
                          if (editing) setDraft(text === targetOf(c) ? null : text);
                        }}
                        // Nothing typed (just clicked in): Ctrl+Z / Ctrl+Shift+Z step the project's history, as on the timeline.
                        data-review-text={editing && draft !== null ? undefined : ''}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={() => {
                          // Clicked into another line's words: heard from that part; within the open line, the playhead stays.
                          if (!editing) pick(cid, !on);
                        }}
                        onBlur={() => editing && commit()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            commit();
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            // The words go back as they were: the blur that follows saves nothing.
                            cancelled.current = true;
                            setDraft(null);
                            e.currentTarget.blur();
                            cancelled.current = false;
                          }
                        }}
                        title={row.cues.length > 1 ? `${clockLabel(c.startTime)} – ${clockLabel(c.endTime)}` : undefined}
                        placeholder="—"
                        className="block w-full resize-none bg-transparent p-0 m-0 border-0 text-[15px] leading-relaxed text-slate-100 focus:text-slate-50 placeholder:text-slate-600 outline-none caret-indigo-300 cursor-text [field-sizing:content]"
                      />
                    );
                  })}
                  <div className="mt-1.5">
                    {row.cues.map((c) => (
                      <SourceText key={String(c.id)} cue={c} onSave={(text) => saveSource(c, text)} onFocus={() => picked !== String(c.id) && pick(String(c.id), !on)} />
                    ))}
                  </div>
                </div>
                <span aria-hidden="true" className="my-1 rounded-full" style={{ background: colorOf(name), opacity: on || playing ? 0.95 : 0.6 }} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3 px-1 text-[11.5px] text-slate-500 shrink-0">
        <span>Space play</span>
        <span>L loop the line</span>
        <span>Delete take the line out</span>
        <span>Hold S: see the cut, let go: cut · B blade · M join</span>
        <span>O hear the original</span>
        <span>Ctrl+Z undo · Ctrl+Shift+Z redo</span>
        <span>Ctrl+click or drag a box: pick several · Ctrl+A all · Ctrl+C/V/D</span>
        <span>+ − zoom · Ctrl + scroll at the pointer</span>
        <span>N snap</span>
        <span className="ml-auto">Alt + drag copies · Alt + edge stretches to fit · right-click for more</span>
      </div>

      <SimpleTimeline
        duration={duration}
        cues={cues.map((c) => ({ id: String(c.id), speaker: speakerOf(c), start: c.startTime, end: c.endTime }))}
        dubs={units
          .filter((u) => u.placedStart !== null && u.placedEnd !== null)
          .map((u) => ({
            key: u.key,
            cueIds: u.cueIds.map(String),
            speaker: speakerOfUnit(u),
            start: u.placedStart!,
            end: u.placedEnd!,
            roomEnd: u.srcEnd,
            long: lookKeys.has(u.key),
            trimmed: trimmed.has(u.key),
            stale: stale.has(u.key),
            muted: muted.has(u.key),
            text: textOf(u),
            ...(lineParts.get(u.key) ?? {}),
          }))}
        speakers={laneSpeakers}
        wave={job.audioBuffer ?? null}
        bank={timelineBank}
        pickedCueId={picked}
        pickedKey={pickedUnit?.key ?? null}
        currentTime={currentTime}
        isPlaying={isPlaying}
        getLiveTime={getLiveTime}
        targetLanguage={targetLanguage}
        onSeek={onSeek}
        onPick={(id) => pick(id, false)}
        onEditLines={
          onEditLines
            ? (changes, action, key) => {
                const unit = units.find((u) => u.key === key);
                const n = unit ? lineNumber(String(unit.cueIds[0])) : 0;
                onEditLines(changes, action.replace('{n}', String(n || '')).replace(/\s+/g, ' ').trim());
              }
            : undefined
        }
        onTrimDub={onTrimLine}
        onSplitAt={onSplitLine}
        onJoinClips={onJoinClips}
        snap={snap}
        onSnapChange={onSnapChange}
        speakerLevels={speakerLevels}
        onLineMenu={(cueId, x, y) => setMenu({ cueId, x, y })}
        onVoice={multiSpeaker ? (speaker, anchor) => setVoicePick({ speaker, anchor }) : undefined}
        inspector={inspector}
        background={onKeepBackground ? (background ? { audio: backgroundSound, muted: background.muted, gainDb: background.gainDb } : null) : undefined}
        onBackground={() => setBackgroundOpen(true)}
      />
      {backgroundOpen && onKeepBackground && (
        <SimpleBackgroundWindow
          background={background ?? null}
          seconds={job.audioBuffer?.duration || duration}
          credits={credits}
          onKeep={async (signal) => {
            const done = await onKeepBackground(signal);
            if (loadCredits) void loadCredits().then(setCredits).catch(() => {});
            return done;
          }}
          onChange={(patch) => onSetBackground?.(patch)}
          onRemove={() => {
            onRemoveBackground?.();
            setBackgroundOpen(false);
          }}
          onDownload={() => void onDownloadBackground?.()}
          onClose={() => setBackgroundOpen(false)}
        />
      )}

      <div className="flex items-center gap-3 shrink-0 border-t border-edge pt-3">
        {credits && (
          <span className="text-[12px] text-slate-400" title={`${credits.used.toLocaleString()} of ${credits.limit.toLocaleString()} used this period`}>
            ElevenLabs <b className="font-semibold text-slate-200">{Math.max(0, credits.limit - credits.used).toLocaleString()}</b> credits left
          </span>
        )}
        <SimpleLanguages
          current={targetLanguage}
          family={props.languageFamily ?? []}
          languages={props.languages}
          sourceLanguage={job.detectedLanguage || job.sourceLanguage}
          characters={sourceCharacters(segments)}
          credits={credits}
          onOpen={props.onOpenProject}
          onAdd={props.onAddLanguage}
        />
        <span className="ml-auto" />
        {(changed.length > 0 || voicing) && (onRedoLine || onRegenerateTrim) && (
          <button
            type="button"
            onClick={voiceChanged}
            disabled={Boolean(voicing) || Boolean(busyLineKey)}
            title="Voice again every line whose words or length changed, one after another. Locked and taken-out lines are left as they are."
            className="h-9 px-3.5 rounded-lg border border-sky-500/50 bg-sky-500/10 text-sky-200 text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-60 cursor-default"
          >
            {voicing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {voicing ? `Voicing ${Math.min(voicing.done + 1, voicing.total)} of ${voicing.total}` : `Voice changed lines · ${changed.length}`}
          </button>
        )}
        <button type="button" onClick={onDownload} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-default">
          Download <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {menu && menuUnit && (
        <LineMenu
          x={menu.x}
          y={menu.y}
          title={`Line ${lineNumber(menu.cueId)}`}
          onClose={() => setMenu(null)}
          items={[
            { label: loop ? 'Stop looping' : 'Loop this line', keys: 'L', run: toggleLoop },
            ...(onHearOriginal
              ? [
                  {
                    label: 'Listen to the original',
                    keys: 'O',
                    run: () => {
                      const row = rows.find((r) => r.cues.some((c) => String(c.id) === menu.cueId));
                      if (row) onHearOriginal(row.cues[0].startTime, row.cues[row.cues.length - 1].endTime);
                    },
                  },
                ]
              : []),
            ...(onSplitLine ? [{ label: 'Cut at the red line', keys: 'S', run: () => onSplitLine(menuUnit.key, redLine()), disabled: !canSplit(menuUnit) }] : []),
            ...(onJoinClips && (lineClips?.[menuUnit.key]?.length ?? 0) > 1
              ? [
                  {
                    label: 'Join clips',
                    keys: 'M',
                    run: () => {
                      const seam = joinNear(menuUnit);
                      if (seam) onJoinClips(menuUnit.key, seam);
                    },
                    disabled: !joinNear(menuUnit),
                  },
                ]
              : []),
            ...(onDownloadLine ? [{ label: 'Download this line', run: () => void onDownloadLine(menuUnit), disabled: menuUnit.placedStart === null }] : []),
            ...((onRedoLine || onRegenerateTrim) && !lockedKeys.has(menuUnit.key)
              ? [{ label: trimmed.has(menuUnit.key) ? 'Regenerate to the new length' : 'Redo line', run: () => redo(menuUnit), disabled: Boolean(busyLineKey) || Boolean(voicing) }]
              : []),
            ...(onToggleLock ? [{ label: lockedKeys.has(menuUnit.key) ? 'Unlock' : 'Lock', run: () => onToggleLock(menuUnit.key) }] : []),
            ...(onSetLineMuted
              ? [
                  'rule' as const,
                  muted.has(menuUnit.key)
                    ? { label: 'Put back in the dub', run: () => onSetLineMuted(menuUnit.key, false) }
                    : { label: 'Take out of the dub', keys: 'Del', danger: true, run: () => onSetLineMuted(menuUnit.key, true) },
                ]
              : []),
          ]}
        />
      )}
      {voicePick && renderSpeakerVoicePicker(voicePick.speaker, voicePick.anchor, () => setVoicePick(null))}
    </div>
  );
};

/**
 * What is heard on the Check page: the dub, both together, or the original,
 * and each track's mute and volume, as on Pro's Dub step (the same levels,
 * kept for both modes). For listening only: no file changes.
 */
const HearControls: React.FC<{ player: SimpleModeProps['player'] }> = ({ player }) => {
  const { trackMode, onTrackModeChange, isPlaying, levels, onLevelChange } = player;
  const modes = [
    ['synth', 'Dub', 'Hear the dub alone'],
    ['both', 'Both', 'Hear the dub and the original together'],
    ['source', 'Original', 'Hear the original alone'],
  ] as const;
  const track = (id: MixerTrack, label: string) => {
    if (!levels || !onLevelChange) return null;
    const level = levels[id];
    const heard = trackMode === 'both' || trackMode === id;
    const silent = level.muted || level.db <= MIN_DB;
    const db = level.db <= MIN_DB ? '−∞' : `${level.db > 0 ? '+' : level.db < 0 ? '−' : ''}${Math.abs(level.db).toFixed(1)} dB`;
    return (
      <div className={`h-8 flex items-center gap-1.5 pl-1 pr-2 rounded-lg border border-edge ${heard ? '' : 'opacity-55'}`} title={heard ? undefined : `${label} is not heard now: pick ${label} or Both`}>
        <button
          type="button"
          onClick={() => onLevelChange(id, { muted: !level.muted })}
          aria-pressed={level.muted}
          aria-label={level.muted ? `Unmute the ${label.toLowerCase()}` : `Mute the ${label.toLowerCase()}`}
          title={level.muted ? `Unmute the ${label.toLowerCase()}` : `Mute the ${label.toLowerCase()}`}
          className={`w-6 h-6 rounded-md flex items-center justify-center cursor-default hover:bg-slate-800 ${level.muted ? 'text-amber-300' : 'text-slate-300 hover:text-slate-100'}`}
        >
          {silent ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
        <span className="text-[12px] text-slate-300">{label}</span>
        <input
          type="range"
          min={MIN_DB}
          max={MAX_DB}
          step={0.5}
          value={level.db}
          onChange={(e) => onLevelChange(id, { db: Number(e.target.value), ...(level.muted && { muted: false }) })}
          onDoubleClick={() => onLevelChange(id, { db: 0 })}
          aria-label={`Volume of the ${label.toLowerCase()}`}
          title={`Volume of the ${label.toLowerCase()}: ${db} · double-click for 0 dB. For listening only; the downloads stay as they are.`}
          className="w-20 accent-indigo-400"
        />
        <span className="w-12 text-right font-mono text-[10.5px] text-slate-500">{level.muted ? 'muted' : db}</span>
      </div>
    );
  };
  return (
    <>
      <div role="radiogroup" aria-label="Hear" className="ml-1.5 h-8 flex items-center p-[3px] rounded-lg bg-slate-950 border border-edge">
        {modes.map(([mode, label, tip]) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={trackMode === mode}
            title={tip}
            onClick={() => onTrackModeChange(mode, { play: isPlaying })}
            className={`h-full px-2.5 rounded-md text-[12px] cursor-default ${trackMode === mode ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {track('source', 'Original')}
      {track('synth', 'Dub')}
    </>
  );
};

type MenuItem = { label: string; keys?: string; run: () => void; disabled?: boolean; danger?: boolean } | 'rule';

/** A line's right-click menu, at the pointer, kept inside the window. */
const LineMenu: React.FC<{ x: number; y: number; title: string; items: MenuItem[]; onClose: () => void }> = ({ x, y, title, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  useEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (box) setAt({ left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
  }, [x, y]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  return (
    <div ref={ref} role="menu" aria-label={`${title} menu`} className="fixed z-50 min-w-[13rem] py-1 rounded-xl border border-edge bg-slate-900 shadow-2xl text-[12.5px]" style={at}>
      <div className="px-3 pt-1 pb-1.5 text-[11px] font-semibold text-slate-500">{title}</div>
      {items.map((item, i) =>
        item === 'rule' ? (
          <div key={`rule${i}`} className="my-1 border-t border-edge" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.run();
            }}
            className={`w-full h-8 px-3 flex items-center gap-3 text-left hover:bg-slate-800 disabled:opacity-40 cursor-default ${item.danger ? 'text-rose-300' : 'text-slate-200'}`}
          >
            <span className="flex-1">{item.label}</span>
            {item.keys && <kbd className="font-mono text-[10.5px] text-slate-500">{item.keys}</kbd>}
          </button>
        )
      )}
    </div>
  );
};

/**
 * A cue's original words under its dub, edited where they stand as the dub's
 * are: click in and type, Enter or a click away saves, Esc puts them back.
 * Saving never translates: the line then offers Translate again.
 */
const SourceText: React.FC<{ cue: AudioSegment; onSave: (text: string) => void; onFocus: () => void }> = ({ cue, onSave, onFocus }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const text = sourceOf(cue);
  return (
    <textarea
      data-source={String(cue.id)}
      rows={1}
      value={draft ?? text}
      onChange={(e) => setDraft(e.target.value === text ? null : e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onFocus={onFocus}
      // Nothing typed: Ctrl+Z / Ctrl+Shift+Z step the project's history.
      data-review-text={draft === null ? '' : undefined}
      onBlur={() => {
        const next = (draft ?? text).replace(/\s*\n\s*/g, ' ').trim();
        if (!cancelled.current && next && next !== text.trim()) onSave(next);
        cancelled.current = false;
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      spellCheck={false}
      placeholder="—"
      title="The original's words: click to correct them. The dub changes only when you translate the line again."
      className="block w-full resize-none bg-transparent p-0 m-0 border-0 text-[12.5px] leading-relaxed text-slate-500 hover:text-slate-400 focus:text-slate-200 placeholder:text-slate-700 outline-none caret-indigo-300 cursor-text [field-sizing:content]"
    />
  );
};

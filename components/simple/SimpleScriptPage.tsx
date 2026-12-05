import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronsRightLeft, Loader2, Pause, Play, Undo2, X } from 'lucide-react';
import type { AudioSegment, BatchJob } from '../../types';
import type { SyncPreviewUnit } from '../../services/syncService';
import { clockLabel, type SimpleRun } from '../../services/simpleMode';
import { splitCueAtDub } from '../../services/cueEdit';
import { ReviewVideoDock, type ReviewDockLine } from '../review/ReviewVideoDock';
import type { ReviewVideo } from '../ReviewVideoPanel';
import { PhoneticTextarea } from '../review/PhoneticTextarea';
import { useLiveTime } from '../useLiveTime';
import { scrollWithin } from '../scrollWithin';
import type { SimplePlayer } from './SimpleMode';
import type { SimpleSpeaker } from './SimpleVoicesCard';
import { useFillHeight } from './useFillHeight';

const targetOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
const sourceOf = (seg: AudioSegment) => seg.textSource || seg.originalText || '';

/** Why a line is worth a look before the dub: it may run past its time, or it has no words. */
type ScriptFlag = { kind: 'long'; ratio: number } | { kind: 'empty' };

/** A shorter wording offered for a line, while it is asked for and once it is here. */
interface Proposal {
  key: string;
  text: string | null;
  loading: boolean;
  error: string | null;
  tried: string[];
  /** The meaning check: running, passed, or what it found changed. */
  check: 'checking' | 'ok' | { issues: string[] } | null;
}

/** Where in a line's text a click landed, as a caret offset; null off the text. */
const caretFromClick = (e: React.MouseEvent): number | null => {
  const text = (e.target as HTMLElement).closest('[data-line-text]');
  if (!text) return null;
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const at = doc.caretPositionFromPoint?.(e.clientX, e.clientY);
  const range = at ? null : doc.caretRangeFromPoint?.(e.clientX, e.clientY);
  const node = at?.offsetNode ?? range?.startContainer ?? null;
  if (!node || node.nodeType !== Node.TEXT_NODE || !text.contains(node)) return null;
  return at?.offset ?? range?.startOffset ?? null;
};

const iconButton = 'w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center cursor-default';

/**
 * Simple Mode's Script step (Mock B of docs/simple-script-review-mocks.html):
 * the script is made and nothing is dubbed yet. The video on the left, the
 * lines on the right; a click plays that place and opens the line for typing
 * (phonetic) where the click was, in place, like a subtitle editor: Enter
 * splits the line at the caret. Lines that may run past their time or have no words are marked
 * and can be listed alone. With several speakers, their voices are picked in
 * the row above. Dub it starts the dub.
 */
export const SimpleScriptPage: React.FC<{
  job: BatchJob;
  run: SimpleRun;
  segments: AudioSegment[];
  targetLanguage: string;
  player: SimplePlayer;
  video: ReviewVideo | null;
  speakers: SimpleSpeaker[];
  renderSpeakerVoicePicker: (speaker: string, anchor: HTMLElement, close: () => void) => React.ReactNode;
  /** How each line is thought to fit its time (the Review estimate); null while it is worked out. */
  scriptUnits: SyncPreviewUnit[] | null;
  onUpdateSegment: (id: string | number, updates: Partial<AudioSegment>) => void;
  /** Puts the two halves of a split line in its place; absent, Enter only keeps what was typed. */
  onSplitSegment?: (id: string | number, halves: [AudioSegment, AudioSegment]) => void;
  /** A shorter wording of a line with the same meaning, avoiding the ones given; null when none came. */
  onShorter?: (unit: SyncPreviewUnit, avoid: string[]) => Promise<string | null>;
  /** Whether a wording keeps the line's meaning; it runs while the wording is already shown. */
  onCheckWording?: (unit: SyncPreviewUnit, text: string) => Promise<{ ok: boolean; issues: string[] }>;
  /** Puts a wording in the line's cues; returns their texts before, for Undo. */
  onUseWording?: (unit: SyncPreviewUnit, text: string) => Record<string, string>;
  onRestoreTexts?: (before: Record<string, string>) => void;
  onDub: () => void;
  onOpenPro: () => void;
}> = ({
  job,
  run,
  segments,
  targetLanguage,
  player,
  video,
  speakers,
  renderSpeakerVoicePicker,
  scriptUnits,
  onUpdateSegment,
  onSplitSegment,
  onShorter,
  onCheckWording,
  onUseWording,
  onRestoreTexts,
  onDub,
  onOpenPro,
}) => {
  const { currentTime, isPlaying, getLiveTime, playbackRate, duration, onSeek, onTogglePlay, onTrackModeChange } = player;
  const cues = useMemo(() => segments.filter((s) => targetOf(s).trim() || sourceOf(s).trim()), [segments]);
  const unitOfCue = useMemo(() => {
    const map = new Map<string, SyncPreviewUnit>();
    for (const unit of scriptUnits ?? []) for (const id of unit.cueIds) map.set(String(id), unit);
    return map;
  }, [scriptUnits]);
  const flags = useMemo(() => {
    const map = new Map<string, ScriptFlag>();
    for (const seg of cues) {
      const id = String(seg.id);
      if (!targetOf(seg).trim()) {
        map.set(id, { kind: 'empty' });
        continue;
      }
      const unit = unitOfCue.get(id);
      if (unit?.status === 'long') map.set(id, { kind: 'long', ratio: unit.estimate / Math.max(0.1, unit.slot) });
    }
    return map;
  }, [cues, unitOfCue]);
  const colorOf = useMemo(() => new Map(speakers.map((s) => [s.name, s.color])), [speakers]);

  const [onlyLook, setOnlyLook] = useState(false);
  const shown = onlyLook ? cues.filter((c) => flags.has(String(c.id))) : cues;
  useEffect(() => {
    if (onlyLook && flags.size === 0) setOnlyLook(false);
  }, [onlyLook, flags.size]);

  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  /** What a line said before a wording from here replaced it, for its Undo. */
  const [undo, setUndo] = useState<Record<string, Record<string, string>>>({});
  const [voicePick, setVoicePick] = useState<{ speaker: string; anchor: HTMLElement } | null>(null);
  const [loop, setLoop] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const { ref: pageRef, height } = useFillHeight<HTMLDivElement>();

  const now = useLiveTime(currentTime, isPlaying, getLiveTime, 0.1);
  const playingId = useMemo(() => {
    for (let i = cues.length - 1; i >= 0; i--) if (cues[i].startTime <= now + 0.05) return now <= cues[i].endTime + 0.4 ? String(cues[i].id) : null;
    return null;
  }, [cues, now]);
  useEffect(() => {
    if (!isPlaying || !playingId || picked) return;
    // Inside the list only: scrollIntoView would move the whole page, the picture with it.
    scrollWithin(listRef.current?.querySelector(`[data-cue="${CSS.escape(playingId)}"]`), 'nearest', true);
  }, [isPlaying, playingId, picked]);

  // Nothing is dubbed yet: what plays here is the original.
  useEffect(() => {
    if (player.trackMode !== 'source') onTrackModeChange('source', { play: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pickedCue = picked ? cues.find((c) => String(c.id) === picked) ?? null : null;
  const pickedUnit = picked ? unitOfCue.get(picked) ?? null : null;

  const save = useCallback(
    (cue: AudioSegment, value: string) => {
      const text = value.replace(/\s*\n\s*/g, ' ').trim();
      if (text !== targetOf(cue).trim()) onUpdateSegment(cue.id, { textTarget: text, targetText: text, pausedTarget: undefined });
    },
    [onUpdateSegment]
  );
  const commit = useCallback(() => {
    if (!pickedCue || draft === null) return;
    save(pickedCue, draft);
    setDraft(null);
  }, [pickedCue, draft, save]);

  /** Where the caret goes when the picked line's box opens: the click's place, else the end. */
  const caretAt = useRef<number | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const at = Math.min(caretAt.current ?? el.value.length, el.value.length);
    el.setSelectionRange(at, at);
    caretAt.current = null;
  }, [picked, Boolean(pickedCue)]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (id: string, caret: number | null = null) => {
    if (picked === id) return;
    commit();
    caretAt.current = caret;
    setPicked(id);
    setDraft(null);
    setProposal(null);
    const cue = cues.find((c) => String(c.id) === id);
    if (cue) onSeek(cue.startTime);
  };

  /** Enter: the line is cut at the caret, as in a subtitle editor, and the second half is typed in next. */
  const splitAt = (cue: AudioSegment, value: string, caret: number) => {
    const result = onSplitSegment ? splitCueAtDub(cue, value.slice(0, caret), value.slice(caret), `${cue.id}-${Date.now().toString(36)}`) : null;
    if (!result || !onSplitSegment) {
      // At the start or the end there is nothing to cut: Enter keeps what was typed.
      save(cue, value);
      setDraft(null);
      return;
    }
    onSplitSegment(cue.id, [result.first, result.second]);
    caretAt.current = 0;
    setPicked(String(result.second.id));
    setDraft(null);
    setProposal(null);
    onSeek(result.second.startTime);
  };

  const hear = (seg: AudioSegment) => onTrackModeChange('source', { seek: seg.startTime, play: true });

  const askShorter = async (unit: SyncPreviewUnit, tried: string[]) => {
    if (!onShorter) return;
    commit();
    setProposal({ key: unit.key, text: null, loading: true, error: null, tried, check: null });
    try {
      const text = await onShorter(unit, tried);
      const same = (p: Proposal | null) => p?.key === unit.key && p.text === text;
      setProposal((p) =>
        p?.key === unit.key
          ? { ...p, loading: false, text, error: text ? null : 'No shorter wording came back. Change it by hand, or try again.', check: text && onCheckWording ? 'checking' : null }
          : p
      );
      // Shown at once; its meaning is checked behind it.
      if (text && onCheckWording)
        onCheckWording(unit, text)
          .then((r) => setProposal((p) => (same(p) ? { ...p!, check: r.ok ? 'ok' : { issues: r.issues } } : p)))
          .catch(() => setProposal((p) => (same(p) ? { ...p!, check: null } : p)));
    } catch (err) {
      setProposal((p) => (p?.key === unit.key ? { ...p, loading: false, error: err instanceof Error ? err.message : 'Could not get a shorter wording.' } : p));
    }
  };
  const useProposal = (unit: SyncPreviewUnit, text: string) => {
    if (!onUseWording) return;
    const before = onUseWording(unit, text);
    setUndo((all) => ({ ...all, [unit.key]: all[unit.key] ?? before }));
    setProposal(null);
  };
  const undoLine = (key: string) => {
    const before = undo[key];
    if (!before || !onRestoreTexts) return;
    onRestoreTexts(before);
    setUndo(({ [key]: _gone, ...rest }) => rest);
  };

  const dockLines = useMemo(
    (): ReviewDockLine[] => cues.map((seg) => ({ id: String(seg.id), start: seg.startTime, end: seg.endTime, text: targetOf(seg), source: sourceOf(seg) })),
    [cues]
  );

  const empty = [...flags.values()].filter((f) => f.kind === 'empty').length;
  const by = run.translator === 'eleven' ? "translated by ElevenLabs" : run.script === 'own' || job.targetSource === 'custom' ? 'your script' : 'translated by Dhvani (Natural)';
  const dub = () => {
    commit();
    onDub();
  };

  return (
    <div ref={pageRef} className="w-full min-h-0 flex flex-col gap-3" style={height ? { height } : undefined}>
      <div className="flex items-center gap-2.5 flex-wrap">
        <h2 className="text-[15px] font-semibold text-slate-100">Read the {targetLanguage} script</h2>
        <span className="text-[12px] text-slate-400">
          {cues.length} lines · {by}. Nothing is dubbed yet.
        </span>
        <span className="ml-auto" />
        <button type="button" onClick={onOpenPro} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 cursor-default">
          Open in Pro
        </button>
        <button
          type="button"
          onClick={dub}
          title={empty ? `${empty} line${empty === 1 ? ' has' : 's have'} no words and will stay silent.` : 'Voice the script and fit it to the video'}
          className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold flex items-center gap-1.5 cursor-default"
        >
          Dub it <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {speakers.length > 1 && (
        <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-edge bg-slate-900/90 flex-wrap">
          <span className="text-[11.5px] text-slate-500 mr-0.5">Voices</span>
          {speakers.map((s) => {
            const open = voicePick?.speaker === s.name;
            return (
              <button
                key={s.name}
                type="button"
                onClick={(e) => setVoicePick(open ? null : { speaker: s.name, anchor: e.currentTarget })}
                aria-haspopup="dialog"
                aria-expanded={open}
                title={`Pick a voice for ${s.name}`}
                className={`h-8 pl-2 pr-2 rounded-lg border bg-slate-950 text-[12px] flex items-center gap-1.5 cursor-default ${open ? 'border-indigo-500' : 'border-edge hover:border-slate-600'}`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                <span className="text-slate-100">{s.name}</span>
                <span className="text-slate-400">· {s.voiceName}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>
            );
          })}
          {voicePick && renderSpeakerVoicePicker(voicePick.speaker, voicePick.anchor, () => setVoicePick(null))}
        </div>
      )}

      {/* Lines on the left, the picture on the right as big as half the page allows (ElevenLabs' layout). */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(22rem,1fr)_minmax(0,1fr)] gap-3">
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
            onLoopChange={setLoop}
            onPlaybackRateChange={player.onPlaybackRateChange}
            lineUnder={false}
            className="lg:order-2"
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

        <div className="bg-slate-900/90 border border-edge rounded-2xl min-h-0 flex flex-col overflow-hidden">
          <div className="flex items-center gap-1.5 px-3 py-2 border-b border-edge">
            <button
              type="button"
              onClick={() => setOnlyLook(false)}
              aria-pressed={!onlyLook}
              className={`h-7 px-2.5 rounded-full border text-[12px] cursor-default ${!onlyLook ? 'border-indigo-400 bg-indigo-500/15 text-slate-100' : 'border-edge text-slate-400 hover:text-slate-200'}`}
            >
              All {cues.length}
            </button>
            {flags.size > 0 && (
              <button
                type="button"
                onClick={() => setOnlyLook(true)}
                aria-pressed={onlyLook}
                title="Lines that may run past their time, or have no words"
                className={`h-7 px-2.5 rounded-full border text-[12px] cursor-default ${
                  onlyLook ? 'border-amber-400 bg-amber-500/15 text-amber-100' : 'border-amber-600/60 text-amber-300 hover:text-amber-200'
                }`}
              >
                Look at · {flags.size}
              </button>
            )}
            {!scriptUnits && <Loader2 className="w-3.5 h-3.5 text-slate-500 animate-spin ml-1" aria-label="Working out how each line fits" />}
            <span className="ml-auto text-[11.5px] text-slate-500 hidden sm:inline">Click a line to change it · Enter splits it</span>
          </div>

          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto" role="list" aria-label="Script lines">
            {shown.map((seg) => {
              const id = String(seg.id);
              const on = picked === id;
              const flag = flags.get(id);
              const unit = unitOfCue.get(id);
              const playing = !on && playingId === id;
              const color = seg.speaker ? colorOf.get(seg.speaker) : undefined;
              const offer = on && unit && proposal?.key === unit.key ? proposal : null;
              return (
                <div
                  key={id}
                  data-cue={id}
                  role="listitem"
                  onClick={(e) => pick(id, caretFromClick(e))}
                  className={`grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-3 px-3.5 py-2.5 border-b border-edge/60 cursor-default ${
                    on ? 'bg-indigo-500/[0.07] shadow-[inset_3px_0_0_rgb(129_140_248)]' : playing ? 'bg-slate-800/50' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="text-[11px] font-mono text-slate-500 pt-0.5">
                    {clockLabel(seg.startTime).slice(0, -1)}
                    {seg.speaker && speakers.length > 1 && (
                      <span className="block font-sans mt-0.5" style={{ color }}>
                        ● {seg.speaker}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    {on ? (
                      // Same size and place as the text it replaces: opening it moves nothing.
                      <PhoneticTextarea
                        ref={textRef}
                        rows={1}
                        value={draft ?? targetOf(seg)}
                        onChange={setDraft}
                        onBlur={commit}
                        onEnter={(value, caret) => splitAt(seg, value, caret)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.preventDefault();
                          else if (e.key === 'Escape') setDraft(null);
                        }}
                        aria-label="Line text. Enter splits it at the caret."
                        // Nothing typed yet (just opened, or just split): Ctrl+Z takes back the last change to the script.
                        data-review-text={draft === null ? '' : undefined}
                        className="block w-full resize-none overflow-hidden bg-transparent p-0 m-0 border-0 text-[14.5px] leading-snug text-slate-50 rounded-[3px] outline outline-[1.5px] outline-indigo-400 outline-offset-[3px] [field-sizing:content]"
                      />
                    ) : (
                      <div data-line-text className="text-[14.5px] leading-snug text-slate-100">
                        {targetOf(seg) || <span className="text-slate-500 italic text-[13px]">No {targetLanguage} line</span>}
                      </div>
                    )}
                    <div className="text-[12px] text-slate-500 mt-0.5">{sourceOf(seg)}</div>

                    {offer && unit && (
                      <div className="mt-2 rounded-lg border border-indigo-500/40 bg-slate-950/60 px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        {offer.loading ? (
                          <div className="flex items-center gap-2 text-[12px] text-slate-400">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing it shorter…
                          </div>
                        ) : offer.text ? (
                          <>
                            <div className="text-[10.5px] text-slate-500 mb-0.5">Shorter</div>
                            <div className="text-[14px] leading-snug text-slate-100">{offer.text}</div>
                            {offer.check === 'checking' && (
                              <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-500">
                                <Loader2 className="w-3 h-3 animate-spin" /> Checking it means the same…
                              </div>
                            )}
                            {offer.check === 'ok' && <div className="mt-1 text-[11px] text-emerald-300">Same meaning</div>}
                            {offer.check && typeof offer.check === 'object' && (
                              <div className="mt-1 text-[11px] text-amber-300">May change the meaning{offer.check.issues[0] ? `: ${offer.check.issues[0]}` : ''}</div>
                            )}
                            <div className="flex items-center gap-1.5 mt-2">
                              <button
                                type="button"
                                onClick={() => useProposal(unit, offer.text!)}
                                className="h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11.5px] font-semibold cursor-default"
                              >
                                Use it
                              </button>
                              <button
                                type="button"
                                onClick={() => void askShorter(unit, [...offer.tried, offer.text!])}
                                className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-300 hover:bg-slate-800 cursor-default"
                              >
                                Another
                              </button>
                              <button type="button" onClick={() => setProposal(null)} aria-label="Keep mine" title="Keep mine" className="ml-auto w-7 h-7 rounded-lg text-slate-500 hover:text-slate-200 flex items-center justify-center cursor-default">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center gap-2 text-[12px] text-rose-300">
                            {offer.error}
                            <button type="button" onClick={() => setProposal(null)} aria-label="Close" className="ml-auto text-slate-500 hover:text-slate-200 cursor-default">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="pt-0.5 flex flex-col items-end gap-1">
                    {flag?.kind === 'long' && (
                      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 whitespace-nowrap" title="The voice may need more time than the speaker took. Shorter can help.">
                        may be long · {flag.ratio.toFixed(1)}×
                      </span>
                    )}
                    {flag?.kind === 'empty' && (
                      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 whitespace-nowrap" title="No words: this line stays silent in the dub unless you type one.">
                        no words
                      </span>
                    )}
                    {on && (
                      <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={() => hear(seg)} aria-label="Hear original" title="Hear original" className={iconButton}>
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        {unit && onShorter && onUseWording && targetOf(seg).trim() && (
                          <button
                            type="button"
                            onClick={() => void askShorter(unit, [])}
                            disabled={offer?.loading}
                            aria-label="Shorter"
                            title="Shorter: a shorter wording with the same meaning, for the whole line"
                            className={iconButton}
                          >
                            <ChevronsRightLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {unit && undo[unit.key] && onRestoreTexts && (
                          <button
                            type="button"
                            onClick={() => undoLine(unit.key)}
                            aria-label="Undo"
                            title="Undo: put back the line's words from before the shorter wording"
                            className={iconButton}
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

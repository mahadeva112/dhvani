import React, { useEffect, useMemo, useRef, useState } from 'react';
import { effectLabel } from '../services/voiceEffects';
import { AlertTriangle, Check, Headphones, Keyboard, Loader2, Lock, Mic, Pause, Pencil, Play, RotateCcw, Tag, Trash2 } from 'lucide-react';
import type { LineSuggestion, SyncUnitReport } from '../services/syncService';
import type { RewriteDirection } from './SyncPreviewPanel';
import { reportError } from '../services/errorPopup';
import { dotsToPauses, PAUSE_MARK, pauseSeconds, stripPauses } from '../server/lib/linePauses.js';
import { stripTags, TAG_MARK, tagProblems, tagsOf } from '../server/lib/lineTags.js';
import { useTagPrefs } from '../services/tagPrefs';
import { TagTextarea, type TagTextareaHandle } from './TagTextarea';
import { usePhoneticTyping } from './review/usePhoneticTyping';
import { getIndicLanguageConfig } from '../services/indicTransliteration';
import type { TakeWord } from '../services/takeRange';
import { takeIsIn } from '../services/voiceChangeService';
import type { RetakeVoiceProgress } from '../services/changedVoices';
import { readRetakePlacement, writeRetakePlacement } from '../services/retakePlacement';
import { SpeakerPicker } from './SpeakerPanel';
import { StableLabel } from './StableLabel';
import type { SpeakerSummary } from '../services/speakers';
import { takeDiff } from '../services/takeDiff';
import { tokenTimes, wordsOfPart, type LinePart } from '../services/takeParts';
import { drawnSpan, TakeWave, usePeaks } from './TakeWave';
import {
  knownWords,
  phraseLine,
  phraseOf,
  SYNC_TAKE_ID,
  TAKE_COUNTS,
  TAKE_DIRECTIONS,
  TAKE_STABILITIES,
  takeFit,
  takeWav,
  wordsOf,
  type LineTakes,
  type SyncTake,
  type TakeAsk,
  type TakeDirection,
  type TakeFit,
} from '../services/syncTakesService';

const directionLabel = (direction?: TakeDirection) => TAKE_DIRECTIONS.find((d) => d.id === direction)?.label ?? 'Same';

/** A typed tag as a chip, as the take list and the wordings show it. */
const TagChip: React.FC<{ tag: string }> = ({ tag }) => (
  <span className="mx-0.5 inline-flex items-center rounded px-1 font-mono text-[10.5px] bg-indigo-500/20 text-indigo-200 align-middle" title="A tag: read by the voice, kept out of the script">
    [{tag}]
  </span>
);

/** A wording with its pause marks and typed tags shown as chips, as the voice will hear them. */
const WithPauses: React.FC<{ text: string }> = ({ text }) => {
  const parts: React.ReactNode[] = [];
  let at = 0;
  const marks = [...text.matchAll(PAUSE_MARK), ...text.matchAll(TAG_MARK)].sort((a, b) => a.index! - b.index!);
  for (const m of marks) {
    if (m.index! < at) continue;
    if (m.index! > at) parts.push(text.slice(at, m.index));
    parts.push(
      /^\[pause/i.test(m[0]) ? (
        <span key={m.index} className="mx-0.5 inline-flex items-center gap-0.5 rounded px-1 text-[10.5px] font-semibold tabular-nums bg-indigo-500/20 text-indigo-200 align-middle" title="A pause">
          <Pause className="w-2.5 h-2.5" /> {Number(m[1]).toFixed(1)} s
        </span>
      ) : (
        <TagChip key={m.index} tag={m[1]} />
      )
    );
    at = m.index! + m[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
};

/* The window's own few shapes: a quiet button, a filled one, a labelled row, a note. */
const ghostShape = 'h-7 px-2 rounded-md flex items-center gap-1.5 whitespace-nowrap text-[12px] cursor-default disabled:opacity-40';
const ghost = `${ghostShape} text-slate-400 hover:bg-slate-800 hover:text-slate-100`;
const ghostOn = `${ghostShape} text-indigo-300 hover:bg-slate-800`;
const soft = 'px-2 rounded-md whitespace-nowrap text-[12px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-default disabled:opacity-40 disabled:hover:bg-slate-800';
const rows = 'grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 items-center';
const notice = 'mb-3 rounded-lg px-3 py-2 leading-normal';
/** Play, name, wave, fit, Use: the same columns in every row, so the waves share one time scale. */
const takeGrid = 'grid grid-cols-[34px_92px_minmax(0,1fr)_64px_84px] gap-x-3 items-center px-4';

/** One choice of a few, side by side: the picked one stands out by its fill. */
const Seg = <T extends string | number | null>({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; hint?: string; off?: boolean }[];
  onChange: (value: T) => void;
  className?: string;
}) => (
  <div role="group" aria-label={label} className={`flex h-[30px] p-0.5 rounded-lg border border-edge bg-slate-900 ${className}`}>
    {options.map((option) => (
      <button
        key={String(option.value)}
        type="button"
        onClick={() => onChange(option.value)}
        aria-pressed={value === option.value}
        disabled={option.off}
        title={option.hint}
        className={`flex-auto min-w-0 truncate px-1.5 @[600px]:px-2.5 rounded-md text-[12px] cursor-default disabled:text-slate-600 ${
          value === option.value ? 'bg-slate-700 text-slate-50 font-medium' : 'text-slate-400 hover:text-slate-100'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

/** Where the slot ends, down the whole height of a row: one line through every take. */
const SlotLine: React.FC<{ at: number; className?: string }> = ({ at, className = 'inset-y-0' }) => (
  <span aria-hidden="true" className={`absolute w-px bg-slate-600 pointer-events-none ${className}`} style={{ left: `${at}%` }} />
);

/** What is wrong with the tags typed, under the words they are in. */
const TagWarnings: React.FC<{ problems: ReturnType<typeof tagProblems>; tags: number; voiceTags: VoiceTags; example: string }> = ({ problems, tags, voiceTags, example }) => {
  const foreign = problems.foreign.length > 0 ? `Tags work in English: [${problems.foreign[0]}] may be read aloud. Write it as an English tag, such as [${example}].` : '';
  return (
  <>
    {/* Its line is always there: one shows at every [ typed and goes at its ], and must not move what is under it. */}
    <p role="status" className={`mt-1 min-h-[1lh] truncate ${problems.unclosed ? 'text-rose-300' : 'text-amber-300'}`} title={foreign || undefined}>
      {problems.unclosed ? 'A tag is not closed: add ] so the voice does not read it aloud.' : foreign}
    </p>
    {tags > 0 && !voiceTags.on && (
      <p className="mt-1 flex items-start gap-1.5 text-amber-300">
        <AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" /> {voiceTags.note} The tags are left out of these takes.
      </p>
    )}
  </>
  );
};

/** How a take fits, short enough for its column; the whole of it is in the tooltip. */
const fitWord = (fit: TakeFit, best: boolean) =>
  fit.tone === 'over'
    ? { text: `+${fit.over.toFixed(1)} s`, tone: 'text-amber-300' }
    : fit.tone === 'cut'
      ? { text: 'Cut off', tone: 'text-rose-300' }
      : fit.tone === 'short'
        ? { text: 'Ends early', tone: 'text-sky-300' }
        : best
          ? { text: 'Best fit', tone: 'text-emerald-300 font-medium' }
          : { text: 'Fits', tone: 'text-slate-300' };

/** One take: heard, seen against the slot, and used. Under it, only what sets it apart from the line as it is. */
const TakeRow: React.FC<{
  take: SyncTake;
  name: string;
  active: boolean;
  best: boolean;
  fit: TakeFit | undefined;
  lineNow: string;
  /** How much of the lane it is long, and where in the lane the slot ends (%). */
  share: number;
  slotAt: number;
  bankBlob: Blob | null | undefined;
  sampleRate: number;
  float: boolean;
  /** The sound playing it, while it plays. */
  playing: React.RefObject<HTMLAudioElement | null> | null;
  onPlay: () => void;
  useOff: boolean;
  useHint: string;
  onUse: () => void;
  /** The voice it can be changed into, when it is not in it yet. */
  changeTo: string | null;
  changeOff: boolean;
  onChange: () => void;
}> = ({ take, name, active, best, fit, lineNow, share, slotAt, bankBlob, sampleRate, float, playing, onPlay, useOff, useHint, onUse, changeTo, changeOff, onChange }) => {
  const span = drawnSpan(take, sampleRate, true);
  const peaks = usePeaks(bankBlob, span, float);
  const clock = () => {
    const heard = ((playing?.current?.currentTime ?? 0) * sampleRate - (span.start - take.bankStart)) / span.length;
    return Math.min(1, Math.max(0, heard));
  };
  const diff = useMemo(() => takeDiff(lineNow, take.text), [lineNow, take.text]);
  const tags = take.spoken ? tagsOf(take.spoken) : [];
  const changed = [take.voice && `Voice changed · ${take.voice}`, take.effect && effectLabel(take.effect)].filter(Boolean).join(' · ');
  const word = fit && fitWord(fit, best);
  return (
    <li className={`${takeGrid} relative py-2.5 border-t border-edge ${active ? 'bg-[#191b29]' : 'bg-slate-950'}`}>
      <button
        type="button"
        onClick={onPlay}
        disabled={!bankBlob}
        aria-label={`${playing ? 'Stop' : 'Play'} ${name}`}
        className={`w-[34px] h-[34px] rounded-full flex items-center justify-center text-slate-50 cursor-default disabled:opacity-40 ${active ? 'bg-indigo-500 hover:brightness-110' : 'bg-slate-800 hover:bg-slate-700'}`}
      >
        {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
      </button>
      <span className="min-w-0 leading-snug">
        <span className="block truncate text-[13px] font-medium text-slate-50">{name}</span>
        <span className="block truncate text-slate-500">{take.id === SYNC_TAKE_ID ? 'As synced' : directionLabel(take.direction)}</span>
      </span>
      <span
        className="relative h-[38px]"
        role="img"
        aria-label={`${take.speech.toFixed(2)} seconds of speech`}
      >
        <TakeWave peaks={peaks} share={share} tone={active ? 'dub' : 'quiet'} clock={playing ? clock : null} />
      </span>
      <span className="text-right leading-snug whitespace-nowrap tabular-nums" title={fit?.label}>
        {word && <span className={`block ${word.tone}`}>{word.text}</span>}
        <span className="block text-slate-500">{take.speech.toFixed(2)} s</span>
      </span>
      {active ? (
        <span className="justify-self-end flex items-center gap-1 whitespace-nowrap font-medium text-indigo-300">
          <Check className="w-3.5 h-3.5" /> In the dub
        </span>
      ) : (
        <button type="button" onClick={onUse} disabled={useOff} aria-label={`Use ${name}`} title={useHint} className={`${soft} h-[30px]`}>
          Use
        </button>
      )}
      {(diff || tags.length > 0 || take.phrase || take.continuous || changed || changeTo) && (
        <div className={`relative z-10 col-start-3 col-end-6 justify-self-start max-w-full mt-1 pr-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 leading-relaxed ${active ? 'bg-[#191b29]' : 'bg-slate-950'}`}>
          {diff && (
            <span
              className="min-w-0 text-[13px] text-slate-400"
              title={`Says: ${stripTags(take.spoken ?? take.text)}\n\nOther words than the line has now: using this take puts them in the script.`}
            >
              {diff.map((part, i) => (
                <React.Fragment key={i}>
                  {i > 0 && ' '}
                  {part.kind === 'new' ? (
                    <mark className="rounded px-1 bg-slate-700 text-slate-50">{part.text}</mark>
                  ) : part.kind === 'gone' ? (
                    <del className="text-slate-500">{part.text}</del>
                  ) : (
                    part.text
                  )}
                </React.Fragment>
              ))}
            </span>
          )}
          {take.phrase && <span className="min-w-0 truncate text-slate-400">only “{take.phrase}”</span>}
          {take.continuous && <span title="Cut from one read of this line with the lines around it">Continuous</span>}
          {tags.map((tag, i) => (
            <TagChip key={i} tag={tag} />
          ))}
          {changed && <span>{changed}</span>}
          {changeTo && (
            <button
              type="button"
              onClick={onChange}
              disabled={changeOff}
              title={
                active
                  ? `Puts this take through the voice changer into ${changeTo}, at its own length: the dub plays it where it is, edits kept.`
                  : `Puts this take through the voice changer into ${changeTo}, at its own length, as a new take.`
              }
              className={`${soft} h-6`}
            >
              Change to {short(changeTo, 18)}
            </button>
          )}
        </div>
      )}
      {/* Behind the words under the wave, through both of the row's lines */}
      <span className={`${takeGrid} absolute inset-0 pointer-events-none`} aria-hidden="true">
        <span className="relative self-stretch col-start-3">
          <SlotLine at={slotAt} />
        </span>
      </span>
    </li>
  );
};

/** Who says the line, and in which voice, to change from the retake window's title. */
export interface TakesSpeakerPick {
  value: string;
  speakers: SpeakerSummary[];
  newSpeaker: string;
  onChange: (speaker: string) => void;
  /** Null: they have no voice yet. */
  voiceName: string | null;
  /** A voice can be picked here: a speaker new since the dub. Others' voices are in Voice and delivery. */
  canPickVoice: boolean;
}

/** The retake window's title: the line, how long the original says it, who says it, and its lock. */
export const TakesTitle: React.FC<{
  unit: SyncUnitReport;
  lineNumber: number;
  /** Only an Alt + drag copy of the line is retaken. */
  copy: boolean;
  locked: boolean;
  /** Changed here (+ New speaker included), a retake reads the line in that speaker's voice. */
  speakerPick: TakesSpeakerPick | null;
  onPickVoice?: () => void;
}> = ({ unit, lineNumber, copy, locked, speakerPick, onPickVoice }) => (
  <>
    <span className="shrink-0">Retake line {String(lineNumber).padStart(2, '0')}</span>
    {copy && <span className="shrink-0 font-normal text-slate-400">the copy only</span>}
    <span className="min-w-0 truncate text-[12px] font-normal text-slate-500 tabular-nums">original speech {Math.max(0, unit.srcEnd - unit.srcStart).toFixed(1)} s</span>
    <span className="ml-auto shrink-0 flex items-center gap-1.5 text-[12px] font-normal">
      {locked && (
        <span className="flex items-center gap-1 text-amber-300" title="Retaking does not unlock it: the take you use stays locked">
          <Lock className="w-3.5 h-3.5" /> Locked
        </span>
      )}
      {speakerPick && (
        <>
          <SpeakerPicker value={speakerPick.value} speakers={speakerPick.speakers} onChange={speakerPick.onChange} newSpeaker={speakerPick.newSpeaker} chip />
          <span className={`max-w-32 truncate ${speakerPick.voiceName ? 'text-slate-300' : 'text-amber-300'}`} title="The voice a retake reads this line in">
            {speakerPick.voiceName ?? 'no voice yet'}
          </span>
          {speakerPick.canPickVoice && onPickVoice && (
            <button type="button" onClick={onPickVoice} className={ghost}>
              {speakerPick.voiceName ? 'Change voice' : 'Pick a voice'}
            </button>
          )}
        </>
      )}
    </span>
  </>
);

/** Whether the voice of a line reads typed tags, and why not when it doesn't. */
export interface VoiceTags {
  on: boolean;
  note: string;
}

/** The line as it reaches the voice: tags kept where the voice reads them, pauses as it performs them. */
const sentText = (text: string, tags: boolean) =>
  (tags ? text : stripTags(text)).replace(PAUSE_MARK, tags ? '… ' : ' ').replace(/\s{2,}/g, ' ').trim();

/** What asking for wordings of a line can be: not asked, on its way, back, or failed. */
type Wordings = { kind: 'idle' } | { kind: 'working' } | { kind: 'ready'; options: LineSuggestion[] } | { kind: 'error'; message: string };

/** A request for wordings of a retake, made by the panel from its line's time. */
export interface WordingRequest {
  /** The words as they are in the panel now, pause marks and all. */
  text: string;
  direction: RewriteDirection;
  targetChars: number;
  /** Seconds the slot has to spare once the words are said: what the pauses may take. */
  pauseBudget: number;
  avoid: string[];
}

/** A take's name in the list: Sync's own, or its number among the takes asked for. */
const takeName = (take: SyncTake, index: number) => (take.id === SYNC_TAKE_ID ? "Sync's take" : `Take ${index}`);

/** Shortened for a button. */
const short = (text: string, max = 24) => (text.length > max ? `${text.slice(0, max - 2)}…` : text);

/** Below this share of the original speech, a line's wordings are asked for fuller. */
const LONGER_BELOW = 0.8;

const WORDING_LABEL: Record<RewriteDirection, string> = { shorter: 'shorter', longer: 'longer', same: 'same length' };

/**
 * The takes of one synced line: every take of it heard side by side, Sync's
 * own among them, and the one the dub plays picked from them. New takes are
 * voiced at once, of the whole line or of only some of its words, read the
 * same or a little differently; none changes a word. A picked take is in the
 * dub within seconds, and every take stays to go back to. Fills a bare
 * FloatingWindow, with TakesTitle as its title.
 */
export const TakesPanel: React.FC<{
  unit: SyncUnitReport;
  lineNumber: number;
  lineTakes: LineTakes;
  /** The lines a continuous retake reads with this one: the nearest either side, by the same speaker when there are several. */
  around?: { before: { number: number; text: string } | null; after: { number: number; text: string } | null };
  /** Where the line's first word is now, where a picked take's first word goes. */
  firstWord: number;
  nextStart: number | null;
  tolerance: number;
  bankBlob: Blob | null | undefined;
  sampleRate: number;
  float: boolean;
  /** This line's takes are being voiced. */
  busy: boolean;
  /** Takes of some line are being voiced: one request at a time. */
  anyBusy: boolean;
  /** The line changed since Sync: takes would read the old words, or go where it no longer is. */
  pending: boolean;
  /**
   * The line's words in the script now, when they are all that changed since
   * Sync (syncPending.ts): the whole line is retaken in them where it is, and
   * a take in them puts it back in step, with no Sync again.
   */
  scriptText?: string | null;
  /** Locked in Edit timing: it can still be retaken, and a take used keeps the lock. */
  locked?: boolean;
  /**
   * The line was given to another speaker since the dub (services/speakerChange.ts): the dub
   * plays it as `from`, a retake reads it as `to`, in `voiceName` (null: `to` has no voice yet).
   */
  newSpeaker?: { from: string; to: string; voiceName: string | null } | null;
  /** Opens the voice picker for the new speaker. */
  onPickVoice?: () => void;
  initialPhrase?: { from: number; to: number } | null;
  /** The line's own parts when it is cut in several (services/takeParts.ts): shown on the wave, each picked with a click. */
  parts?: LinePart[];
  /** The parts picked on the timeline: the window opens with their words picked. */
  openOn?: string[] | null;
  /** With `text`, the whole line is voiced in those words; the script takes them only when one of the takes is used. */
  onVoice: (options: TakeAsk) => void;
  /** Whether this line's voice reads tags typed in its words. */
  voiceTags?: VoiceTags;
  /** The dub's language: phonetic typing in the words turns Roman letters into its script. */
  language?: string;
  /** Wordings of the line from the text model, asked for only when the user presses Suggest wording. */
  onSuggestWording?: (request: WordingRequest) => Promise<LineSuggestion[]>;
  onUse: (takeId: string) => void;
  /** Drops the line's takes but Sync's own and the one in the dub. */
  onClearTakes?: () => void;
  onListenInDub: () => void;
  /** Whether the words were edited and not yet voiced: what closing would lose. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The dub was placed by Chunk sync: a take used can also be cut and placed as Sync places a line (App.tsx placeUsedTake). */
  canPlaceLikeSync?: boolean;
  /** Where each word is in the take in the dub, by forced alignment: asked only when the user drags across its wave. */
  onAlignWords?: () => Promise<TakeWord[]>;
  /** The voice the voice changer changed this line's speaker into: new takes come back in it. */
  changedVoice?: { voiceId: string; name: string } | null;
  dubVoiceName?: string;
  retakeStage?: RetakeVoiceProgress['stage'];
  /** Puts a take through the voice changer into `changedVoice`, as a new take; the one in the dub is replaced where it is. */
  onChangeVoice?: (takeId: string) => void;
  /** Stops changing this speaker's takes into `changedVoice`. */
  onForgetChangedVoice?: () => void;
}> = ({
  unit,
  lineNumber,
  lineTakes,
  around,
  firstWord,
  nextStart,
  tolerance,
  bankBlob,
  sampleRate,
  float,
  busy,
  anyBusy,
  pending,
  scriptText = null,
  locked = false,
  newSpeaker = null,
  onPickVoice,
  initialPhrase,
  parts = [],
  openOn = null,
  onVoice,
  onSuggestWording,
  onUse,
  onClearTakes,
  onListenInDub,
  onDirtyChange,
  canPlaceLikeSync = false,
  voiceTags = { on: false, note: 'This voice reads no tags.' },
  language = '',
  onAlignWords,
  changedVoice = null,
  dubVoiceName,
  retakeStage,
  onChangeVoice,
  onForgetChangedVoice,
}) => {
  const words = useMemo(() => wordsOf(unit.text), [unit.text]);
  const [direction, setDirection] = useState<TakeDirection>('same');
  // Line by line (the line on its own) unless Continuous is picked for this line: read with the lines around it.
  const [voicing, setVoicing] = useState<'lines' | 'continuous'>('lines');
  const canReadAround = Boolean(around?.before || around?.after);
  const pad = (n: number) => String(n).padStart(2, '0');
  const aroundNames = [around?.before, around?.after]
    .filter((l): l is { number: number; text: string } => Boolean(l))
    .map((l) => pad(l.number))
    .join(' and ');
  const aroundRange = `${pad(around?.before?.number ?? lineNumber)}–${pad(around?.after?.number ?? lineNumber)}`;
  // Words picked to retake on their own: the first clicked, and the one shift-clicked to.
  const [pick, setPick] = useState<{ from: number; to: number } | null>(null);
  // The whole line in the words of the box, or only some words of the take in the dub.
  const [mode, setModeState] = useState<'line' | 'pick'>(initialPhrase ? 'pick' : 'line');
  // The take in the dub, and its words where they are known already: no alignment is asked for them.
  const inDub = lineTakes.takes.find((take) => take.id === lineTakes.active) ?? lineTakes.takes[0];
  const known = useMemo(() => tokenTimes(unit.text, inDub && knownWords(inDub, unit, sampleRate)), [unit, inDub, sampleRate]);
  // Picked words can be voiced only while the line is as Sync left it, in the voice it has.
  const partly = parts.length > 1 && !pending && !newSpeaker;
  const nameOf = (part: LinePart) => `${lineNumber}${part.letter}`;
  /** The words of a run of parts, the parts between them included. */
  const wordsOfParts = (ids: string[], times: TakeWord[]) => {
    const said = parts.filter((part) => ids.includes(part.id)).flatMap((part) => wordsOfPart(part, times, words.length) ?? []);
    return said.length > 0 ? { from: Math.min(...said.map((s) => s.from)), to: Math.max(...said.map((s) => s.to)) } : null;
  };
  /** Opened on parts of the line: their words, or the first of them when others lie between. */
  const openKey = partly && openOn?.length ? openOn.join() : '';
  useEffect(() => {
    const at = openKey ? parts.flatMap((part, i) => (openOn!.includes(part.id) ? [i] : [])) : [];
    const run = at.filter((i, n) => i === at[0] + n).map((i) => parts[i].id);
    const onParts = run.length > 0 && known ? wordsOfParts(run, known) : null;
    setPick(initialPhrase ?? onParts);
    setModeState(initialPhrase || run.length > 0 ? 'pick' : 'line');
  }, [unit.key, unit.text, initialPhrase, openKey]);
  const phrase = pick ? phraseOf(unit.text, pick.from, pick.to) : null;
  const wholeLine = !phrase || (!phrase.before && !phrase.after);
  // Esc lets go of the words picked before it closes the window.
  useEffect(() => {
    if (mode !== 'pick' || !pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      e.stopImmediatePropagation();
      setPick(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, pick]);

  // Other words to say in place of the picked ones, typed where they are picked: the picked words until changed.
  const sayEditor = useRef<TagTextareaHandle>(null);
  const [say, setSay] = useState('');
  useEffect(() => setSay(phrase && !wholeLine ? phrase.words : ''), [phrase?.words, wholeLine]);
  const sayMarked = dotsToPauses(say.trim());
  const saySaid = stripTags(stripPauses(sayMarked));
  const resay = Boolean(phrase && !wholeLine && sayMarked && sayMarked !== phrase.words);
  // Other words, not only tags or pauses added to the same ones: the picked words are replaced.
  const replaced = resay && saySaid !== phrase?.words;
  const sayProblems = tagProblems(sayMarked);
  const sayTags = tagsOf(sayMarked);

  // The take in the dub, drawn from its samples; its words where forced alignment finds them, asked only on a drag (it may use credits).
  const takeSeconds = inDub ? inDub.length / sampleRate : 0;
  const peaks = usePeaks(bankBlob, inDub ? drawnSpan(inDub, sampleRate, false) : null, float);
  const [takeWords, setTakeWords] = useState<TakeWord[] | null>(known);
  const [aligning, setAligning] = useState(false);
  const aligned = useRef(0);
  useEffect(() => {
    setTakeWords(known);
    setAligning(false);
    aligned.current += 1;
  }, [unit.key, unit.text, inDub?.bankStart]);
  /** Each part's words, and the parts whose words are picked whole. */
  const partWords = useMemo(
    () => (partly && takeWords ? parts.map((part) => wordsOfPart(part, takeWords, words.length)) : parts.map(() => null)),
    [partly, takeWords, words, parts.map((part) => `${part.id}:${part.from}:${part.to}`).join()]
  );
  const range = pick && { from: Math.min(pick.from, pick.to), to: Math.max(pick.from, pick.to) };
  const pickedParts = parts.filter((_, i) => range && partWords[i] && partWords[i]!.from >= range.from && partWords[i]!.to <= range.to);
  /** "5b", or "5a–5b", when just whole parts are picked. */
  const pickedName = (() => {
    const said = partWords.filter((_, i) => pickedParts.includes(parts[i]));
    if (!range || said.length === 0 || Math.min(...said.map((s) => s!.from)) !== range.from || Math.max(...said.map((s) => s!.to)) !== range.to) return null;
    const last = pickedParts[pickedParts.length - 1];
    return pickedParts.length === 1 ? nameOf(last) : `${nameOf(pickedParts[0])}–${nameOf(last)}`;
  })();
  const wave = useRef<HTMLDivElement>(null);
  // A drag across the wave, as shares of its width: kept while its words are looked for.
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  // The drag as the pointer has it now, before it is drawn.
  const dragging = useRef<{ a: number; b: number } | null>(null);
  const shareAt = (clientX: number) => {
    const box = wave.current?.getBoundingClientRect();
    return box && box.width > 0 ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0;
  };
  /** Picks the words a drag crossed, or the one nearest a click. */
  const pickFromWave = (words: TakeWord[], { a, b }: { a: number; b: number }, extend: boolean) => {
    if (!words.length) return;
    // A click on a part of a cut line picks all of it; Shift + click, up to it.
    const part = partly && Math.abs(a - b) * (wave.current?.clientWidth ?? 0) < 4 && parts.find((p) => b * takeSeconds >= p.from && b * takeSeconds <= p.to);
    const said = part && wordsOfParts([part.id], words);
    if (said) return setPick(extend && range ? { from: Math.min(range.from, said.from), to: Math.max(range.to, said.to) } : said);
    const lo = Math.min(a, b) * takeSeconds;
    const hi = Math.max(a, b) * takeSeconds;
    let crossed = words.filter((w) => w.end > lo && w.start < hi);
    if (!crossed.length) {
      const gap = (w: TakeWord) => (lo < w.start ? w.start - lo : lo > w.end ? lo - w.end : 0);
      crossed = [words.reduce((best, w) => (gap(w) < gap(best) ? w : best))];
    }
    setPick({ from: crossed[0].index, to: crossed[crossed.length - 1].index });
  };
  const endDrag = async (across: { a: number; b: number }, extend = false) => {
    if (takeWords) {
      setDrag(null);
      return pickFromWave(takeWords, across, extend);
    }
    if (!onAlignWords) return setDrag(null);
    const id = ++aligned.current;
    setAligning(true);
    try {
      const words = await onAlignWords();
      if (aligned.current !== id) return;
      setTakeWords(words);
      pickFromWave(words, across, extend);
    } catch (err) {
      if (aligned.current !== id) return;
      reportError(err, { title: 'The words could not be found in the take', safe: 'Nothing was voiced, and the take is as it was.' });
    } finally {
      if (aligned.current === id) {
        setAligning(false);
        setDrag(null);
      }
    }
  };
  // Where the picked words are in the take, once their times are known.
  const pickedSpan =
    takeWords && pick && !wholeLine
      ? (() => {
          const first = takeWords.find((w) => w.index === Math.min(pick.from, pick.to));
          const last = takeWords.find((w) => w.index === Math.max(pick.from, pick.to));
          return first && last ? { start: first.start, end: last.end } : null;
        })()
      : null;

  // Only the words changed since Sync: the line can be retaken whole, in the words the script has now.
  const rewordedSince = pending && scriptText !== null && scriptText.trim() !== '';
  // A new speaker with no voice: a retake would be read by the main voice, likely someone else's in the dub.
  const noVoice = Boolean(newSpeaker && !newSpeaker.voiceName);
  const blocked = (pending && !rewordedSince) || noVoice;
  // What the line says now: the script's new words, or Sync's.
  const lineNow = rewordedSince ? stripTags(stripPauses(scriptText!.trim())) : unit.text;
  const startText = rewordedSince ? scriptText!.trim() : unit.text;

  // The line's words, to edit before a retake. Nothing is voiced, and the script is not changed, until the user asks.
  const [draft, setDraft] = useState(startText);
  const [wordings, setWordings] = useState<Wordings>({ kind: 'idle' });
  const offered = useRef<string[]>([]);
  const asking = useRef(0);
  useEffect(() => {
    setDraft(startText);
    setWordings({ kind: 'idle' });
    offered.current = [];
    asking.current += 1;
  }, [unit.key, unit.text, startText]);
  const reworded = draft.trim() !== '' && draft.trim() !== unit.text.trim();
  // Edited words not yet voiced in any take are what closing would lose.
  const dirty =
    (reworded && draft.trim() !== startText.trim() && !lineTakes.takes.some((take) => (take.spoken ?? take.text).trim() === dotsToPauses(draft.trim()))) ||
    (resay && !lineTakes.takes.some((take) => take.phrase === sayMarked));
  useEffect(() => onDirtyChange?.(dirty), [dirty]);
  useEffect(() => () => onDirtyChange?.(false), []);
  // Some words picked, of the take in the dub: those are what a retake voices.
  const some = mode === 'pick' && !wholeLine && phrase ? phrase : null;
  // The box's words count only while it is what is retaken.
  const lineReworded = mode === 'line' && reworded;
  // An ellipsis typed between words is a pause: timed, voiced and kept out of the script as one.
  const marked = dotsToPauses(draft.trim());
  // The words said: no pause marks, and no tags, which are not read as words.
  const said = stripTags(stripPauses(marked));
  const typedTags = tagsOf(marked);
  const problems = tagProblems(marked);
  // What each take costs: tags are characters to the voice too.
  const billed = stripPauses(marked).length;
  const editor = useRef<TagTextareaHandle>(null);
  // Whether the box's tags are offered now: the Tags button shows pressed, and a second press closes them.
  const [tagsOpen, setTagsOpen] = useState(false);
  const setMode = (next: 'line' | 'pick') => {
    setTagsOpen(false);
    setModeState(next);
  };
  const phonetic = usePhoneticTyping(language);
  const langName = getIndicLanguageConfig(language).nativeName;
  const { prefs, addOwn } = useTagPrefs();
  const [count, setCount] = useState<number>(TAKE_COUNTS[0]);
  // How many were asked for last: what the list waits for.
  const [asked, setAsked] = useState(1);
  const [stability, setStability] = useState<number | null>(null);
  const takeCount = count;
  // Picked words are always read with the words around them: Continuous is for a whole-line retake.
  const continuous = mode === 'line' && voicing === 'continuous' && canReadAround;
  const aroundChars = continuous ? (around?.before?.text.length ?? 0) + (around?.after?.text.length ?? 0) : 0;
  const ask = (options: TakeAsk) =>
    onVoice({ ...options, ...(continuous && !options.phrase && { continuous: true }), count, ...(stability !== null && voiceTags.on && { stability }) });
  // The line's own voice rate, from its take in the dub, to say how long other words would take.
  const perChar = unit.text.trim().length > 0 ? unit.speech / unit.text.trim().length : 0;
  const slot = nextStart !== null ? Math.max(0, nextStart - firstWord) : Math.max(0, unit.srcEnd - unit.srcStart);
  const secondsOf = (text: string) => stripTags(stripPauses(dotsToPauses(text))).length * perChar + pauseSeconds(dotsToPauses(text));
  const draftSeconds = secondsOf(draft);
  const draftFits = draftSeconds <= slot + tolerance;

  // One way only, as the line needs it: shorter past its slot, fuller well short of the original speech, else as long.
  const spoken = Math.max(0.1, said.length * perChar);
  const original = Math.max(0, unit.srcEnd - unit.srcStart);
  const wordingDirection: RewriteDirection = spoken > slot ? 'shorter' : perChar > 0 && spoken < Math.min(slot, original) * LONGER_BELOW ? 'longer' : 'same';

  const suggest = async () => {
    if (!onSuggestWording) return;
    const id = ++asking.current;
    const targetChars =
      wordingDirection === 'shorter'
        ? Math.max(1, Math.floor((said.length * slot * 0.92) / spoken))
        : wordingDirection === 'longer'
          ? Math.max(said.length + 1, Math.floor((said.length * Math.min(slot, original) * 0.95) / spoken))
          : Math.max(said.length, Math.floor((said.length * slot * 0.95) / spoken));
    setWordings({ kind: 'working' });
    try {
      const options = await onSuggestWording({
        // Wordings are asked for the words alone; tags go back on by hand.
        text: stripTags(marked),
        direction: wordingDirection,
        targetChars,
        // What the slot has left once the words are said, less a breath at the end.
        pauseBudget: Math.max(0, Math.round((slot - Math.min(spoken, targetChars * perChar) - 0.1) * 10) / 10),
        avoid: offered.current,
      });
      if (asking.current !== id) return;
      offered.current = [...offered.current, ...options.map((o) => o.text)].slice(-30);
      setWordings(options.length ? { kind: 'ready', options } : { kind: 'error', message: 'No usable wording came back. Try again, or edit it yourself.' });
    } catch (err: any) {
      if (asking.current !== id) return;
      setWordings({ kind: 'idle' });
      reportError(err, { title: 'No new wordings', safe: 'The line is unchanged — you can still edit it yourself.' });
    }
  };

  const chars = (some ? (resay ? stripPauses(sayMarked).length : some.words.length) : unit.text.length) * takeCount;
  // The line with the new words in place of the picked ones, and about how long it would take.
  const resaidSeconds = some && resay && pick ? secondsOf(phraseLine(unit.text, pick.from, pick.to, sayMarked)) : null;

  const clickWord = (index: number, extend: boolean) => {
    if (extend && pick) setPick({ from: pick.from, to: index });
    else if (pick && pick.from === index && pick.to === index) setPick(null);
    else setPick({ from: index, to: index });
  };
  const inPick = (index: number) => pick !== null && index >= Math.min(pick.from, pick.to) && index <= Math.max(pick.from, pick.to);

  const fits = useMemo(
    () => new Map(lineTakes.takes.map((take) => [take.id, takeFit(take, unit, firstWord, nextStart, tolerance)])),
    [lineTakes.takes, unit, firstWord, nextStart, tolerance]
  );
  // The take that fits best, among more than one: what Sync would have kept.
  const best = useMemo(() => {
    if (lineTakes.takes.length < 2) return null;
    let top: SyncTake | null = null;
    for (const take of lineTakes.takes) if (!top || (fits.get(take.id)?.score ?? Infinity) < (fits.get(top.id)?.score ?? Infinity)) top = take;
    return top;
  }, [lineTakes.takes, fits]);

  // One take plays at a time, on its own, from its samples in the bank.
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => {
    const el = audio.current;
    if (el) {
      el.pause();
      URL.revokeObjectURL(el.src);
    }
    audio.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);
  useEffect(() => { stop(); }, [unit.key, lineTakes.active]);
  const play = (take: SyncTake) => {
    if (playing === take.id) return stop();
    stop();
    if (!bankBlob) return;
    const el = new Audio(URL.createObjectURL(takeWav(bankBlob, take, { sampleRate, float })));
    el.onended = stop;
    audio.current = el;
    setPlaying(take.id);
    el.play().catch(stop);
  };

  const numbered = lineTakes.takes.filter((take) => take.id !== SYNC_TAKE_ID);
  // What Clear takes drops: every take but Sync's own and the one in the dub. Asked twice, as they cost voicings.
  const clearable = lineTakes.takes.filter((take) => take.id !== SYNC_TAKE_ID && take.id !== lineTakes.active).length;
  const [confirmClear, setConfirmClear] = useState(false);
  const [chosenPlacement, setPlacement] = useState(readRetakePlacement);
  // Like Sync needs a dub Chunk sync placed.
  const placement = canPlaceLikeSync ? chosenPlacement : 'old';
  useEffect(() => setConfirmClear(false), [unit.key, clearable]);

  const retakeStatus = retakeStage ? {
    dubbing: 'Step 1 of 2 · Dubbing…',
    changing: 'Step 2 of 2 · Changing voice…',
    ready: 'Final take ready',
    dubFailed: 'Dubbing failed',
    changeIncomplete: 'Voice change incomplete · check the takes below',
  }[retakeStage] : '';
  const busyLabel = retakeStage === 'changing' ? 'Changing voice…' : 'Voicing takes…';
  const plural = (n: number) => `${n} take${n === 1 ? '' : 's'}`;

  // One time scale for every take, so one line through them all is where the slot ends.
  const slotName = nextStart === null ? 'original' : 'slot';
  const scale = Math.max(slot, ...lineTakes.takes.map((take) => take.speech), 0.01) * 1.08;
  const slotAt = (slot / scale) * 100;

  // Takes on their way, shown at the foot of the list while they are voiced.
  const onTheWay = busy && retakeStage !== 'changing' ? asked : 0;
  const wayRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (onTheWay > 0) wayRow.current?.scrollIntoView({ block: 'nearest' });
  }, [onTheWay]);

  const phrasePicked = mode === 'pick' && Boolean(some);
  const nothingPicked = mode === 'pick' && !pick;
  const lineChars = ((lineReworded ? billed : unit.text.length) + aroundChars) * takeCount;
  /** What the button does, in a word: the takes and characters stand beside it. */
  const action = some
    ? resay
      ? `Retake as “${short(saySaid || sayMarked)}”`
      : `Retake ${pickedName ?? `“${short(some.words)}”`} only`
    : nothingPicked
      ? 'Pick words to retake'
      : lineReworded
        ? said === unit.text.trim()
          ? 'Retake with your tags'
          : 'Retake in your words'
        : `Retake line ${pad(lineNumber)}`;
  const actionOff = some
    ? anyBusy || pending || Boolean(newSpeaker) || !saySaid || sayProblems.unclosed
    : anyBusy || blocked || nothingPicked || !said || (lineReworded && problems.unclosed);
  const actionHint = some
    ? newSpeaker
      ? `This line is ${newSpeaker.to}'s now: retake the whole line, so all of it is in one voice`
      : pending
        ? "This line's words changed since Sync: Sync again, then take it again"
        : !saySaid
          ? 'Type the words to say in place of the picked ones'
          : sayProblems.unclosed
            ? 'Close the tag with ] first'
            : `Voices ${plural(takeCount)} of ${resay ? 'your words' : 'the picked words'} now, read with the words around them, and puts them in place of the picked ones; the rest of the take stays as it is, sample for sample${partly ? ', and the other parts stay where they are' : ''}. Nothing changes in the dub until you use one. Characters are an estimate; finding the words also uses forced alignment.`
    : noVoice
      ? `Pick a voice for ${newSpeaker!.to} first`
      : blocked
        ? 'This line was cut, joined or retimed since Sync, or waits for a retake asked in Review: Sync again, then take it again'
        : nothingPicked
          ? 'Drag across the wave, or click a word and Shift + click another'
          : lineReworded && problems.unclosed
            ? 'Close the tag with ] first'
            : lineReworded
              ? `Voices ${plural(takeCount)} in your words. The script takes them only when you use one, without the tags. Characters are an estimate.`
              : `Voices ${plural(takeCount)} of the whole line now${continuous ? `, each read with lines ${aroundRange} in one go and only this line kept; the lines around it stay as they are` : ''}. Nothing changes in the dub until you use one. Characters are an estimate.`;
  const retake = () => {
    setAsked(takeCount);
    if (some && pick) ask({ direction, phrase: { from: pick.from, to: pick.to, ...(resay && { say: sayMarked }) } });
    else ask(lineReworded ? { direction, text: marked } : { direction });
  };

  const phraseTime = resaidSeconds !== null && perChar > 0 ? { seconds: resaidSeconds, fits: resaidSeconds <= slot + tolerance } : null;
  const sentNow = mode === 'pick' ? (some ? sayMarked : unit.text) : marked;

  return (
    <section aria-label={`Takes for line ${lineNumber}`} className="flex-1 min-h-0 flex flex-col text-[12px] text-slate-400">
      {/* A window made wide enough has the takes beside the words, to hear each retake as it comes. */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain @[860px]:grid @[860px]:grid-cols-2">
        <div className="min-w-0 px-4 pt-3 pb-4">
          {blocked && !noVoice && (
            <p className={`${notice} text-amber-200 bg-amber-400/10`}>The line was cut, joined or retimed since Sync, or waits for a retake asked in Review: Sync again first.</p>
          )}
          {rewordedSince && (
            <p className={`${notice} text-slate-200 bg-slate-800`}>
              The words changed since Sync: takes are voiced in the new words and go where the line is. The lines around it stay where they are.
            </p>
          )}
          {newSpeaker && (
            <div className={`${notice} flex items-center gap-3 text-amber-100 bg-amber-400/10`}>
              <span className="min-w-0 flex-1">
                {newSpeaker.voiceName
                  ? `The dub plays this line in ${newSpeaker.from}'s voice. A retake reads it as ${newSpeaker.to}, in ${newSpeaker.voiceName}, the same words; picked words alone can't be retaken, so the line stays in one voice.`
                  : `This line is ${newSpeaker.to}'s now, and the dub still plays it in ${newSpeaker.from}'s voice. ${newSpeaker.to} has no voice yet: pick one, then retake.`}
              </span>
              {!newSpeaker.voiceName && onPickVoice && (
                <button type="button" onClick={onPickVoice} className={`${soft} h-7 shrink-0`}>
                  Pick a voice
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-1">
            <Seg
              label="What to retake"
              value={mode}
              onChange={setMode}
              className="min-w-0"
              options={[
                { value: 'line', label: 'Whole line', hint: "The line's words, to change or keep, and voice whole" },
                {
                  value: 'pick',
                  label: 'Picked words',
                  hint: pending ? "This line changed since Sync: its words can't be picked in the take" : 'Only some words of the take in the dub, said again or in other words',
                  off: pending,
                },
              ]}
            />
            <span className="ml-auto -mr-2 flex items-center">
              {language && (
                <button
                  type="button"
                  onClick={phonetic.toggle}
                  aria-pressed={phonetic.enabled}
                  title={`Type Roman letters and get ${langName} as you go (Ctrl+G). Tags in [ ] stay English.`}
                  className={phonetic.enabled ? ghostOn : ghost}
                >
                  <Keyboard className="w-3.5 h-3.5" /> Phonetic {phonetic.enabled ? langName : 'off'}
                </button>
              )}
              {(mode === 'line' || (some && voiceTags.on)) && (
                <button
                  type="button"
                  // The press keeps the caret in the words, so the tags open where it was.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => (mode === 'pick' ? sayEditor : editor).current?.toggleTags()}
                  aria-pressed={tagsOpen}
                  aria-expanded={tagsOpen}
                  title={tagsOpen ? 'Close the tags' : 'Put a tag where the caret is (before the words selected). Typing [ does the same.'}
                  className={tagsOpen ? `${ghostOn} bg-slate-800` : ghost}
                >
                  <Tag className="w-3.5 h-3.5" /> Tags
                </button>
              )}
            </span>
          </div>

          {mode === 'line' ? (
            <div className="mt-2">
              <label htmlFor={`take-words-${unit.key}`} className="sr-only">
                Words of the line
              </label>
              <TagTextarea
                ref={editor}
                id={`take-words-${unit.key}`}
                value={draft}
                onChange={setDraft}
                onBlur={() => reworded && marked !== draft.trim() && setDraft(marked)}
                ownTags={prefs.own}
                onNewTag={addOwn}
                large
                phonetic={language ? phonetic : undefined}
                lang={language}
                onTagsOpenChange={setTagsOpen}
              />
              {/* How much of the slot the words fill */}
              <div className="mt-2 h-0.5 bg-slate-800" aria-hidden="true">
                {perChar > 0 && slot > 0 && (
                  <div className={`h-full ${draftFits ? 'bg-slate-400' : 'bg-amber-300'}`} style={{ width: `${Math.min(100, (draftSeconds / slot) * 100)}%` }} />
                )}
              </div>
              <div className="mt-1 min-h-8 flex flex-wrap items-center gap-x-3.5 tabular-nums text-slate-500">
                <span className="whitespace-nowrap" title="Estimated from how fast this voice said the line, against the time the line has">
                  {perChar > 0 && <span className={`font-medium ${draftFits ? 'text-emerald-300' : 'text-amber-300'}`}>about {draftSeconds.toFixed(1)} s</span>}
                  {perChar > 0 ? ' of ' : 'slot '}
                  {slot.toFixed(1)} s
                </span>
                <span className="whitespace-nowrap" title="Characters now, and in the dub">
                  {said.length} / {unit.text.length}
                </span>
                {pauseSeconds(marked) > 0 && <span className="whitespace-nowrap text-indigo-300">pauses {pauseSeconds(marked).toFixed(1)} s</span>}
                {typedTags.length > 0 && (
                  <span className="whitespace-nowrap text-indigo-300" title="Tags change how it is read. They are not counted in the time, and stay out of the script and the subtitles.">
                    {typedTags.length} tag{typedTags.length === 1 ? '' : 's'}
                  </span>
                )}
                <span className="ml-auto -mr-2 flex items-center">
                  {/* Its place is kept: it shows at the first letter typed. */}
                  <button type="button" onClick={() => setDraft(unit.text)} className={`${ghost} ${reworded ? '' : 'invisible'}`}>
                    <RotateCcw className="w-3.5 h-3.5" /> Undo edit
                  </button>
                  {onSuggestWording && (
                    <button
                      type="button"
                      onClick={suggest}
                      disabled={wordings.kind === 'working' || !said}
                      // Two or three words on hover, as Review's wording buttons say it (user asked, 2026-12-06).
                      title={wordingDirection === 'shorter' ? 'Shorter wording' : wordingDirection === 'longer' ? 'Longer wording' : 'Same length wording'}
                      className={ghost}
                    >
                      {wordings.kind === 'working' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                      <StableLabel at={wordings.kind === 'ready' ? 1 : 0} align="end">
                        {['Suggest wording', 'Suggest others']}
                      </StableLabel>
                      ·
                      <StableLabel at={wordingDirection === 'shorter' ? 0 : wordingDirection === 'longer' ? 1 : 2} align="start">
                        {[WORDING_LABEL.shorter, WORDING_LABEL.longer, WORDING_LABEL.same]}
                      </StableLabel>
                    </button>
                  )}
                </span>
              </div>
              <TagWarnings problems={problems} tags={typedTags.length} voiceTags={voiceTags} example="angry" />
              {wordings.kind === 'error' && <p className="mt-1 text-rose-300">{wordings.message}</p>}
              {wordings.kind === 'ready' && (
                <ul className="mt-1 mb-3 rounded-lg bg-slate-900" aria-label="Suggested wordings" title={`Pauses placed by meaning, sized to the ${slot.toFixed(1)} s slot`}>
                  {wordings.options.map((option) => {
                    const seconds = secondsOf(option.text);
                    const chosen = option.text === draft.trim();
                    return (
                      <li key={option.text} className="flex items-start gap-3 px-3 py-2 border-t border-edge first:border-0">
                        <span className="flex-1 min-w-0 text-[14px] leading-relaxed text-slate-100">
                          <WithPauses text={option.text} />
                          {option.backTranslation && <span className="block text-[12px] text-slate-500">Says: {option.backTranslation}</span>}
                          {option.issues && <span className="block text-[12px] text-amber-300">Check the meaning: {option.issues.join('; ')}</span>}
                        </span>
                        <span className={`shrink-0 leading-7 tabular-nums ${seconds <= slot + tolerance ? 'text-slate-400' : 'text-amber-300'}`}>≈{seconds.toFixed(1)} s</span>
                        {chosen ? (
                          <span className="shrink-0 w-12 leading-7 text-center text-indigo-300" title="These are the words above">
                            <Check className="inline w-3.5 h-3.5" aria-label="In use" />
                          </span>
                        ) : (
                          <button type="button" onClick={() => setDraft(option.text)} className={`${soft} h-7 w-12 shrink-0`}>
                            Use
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : (
            <div className="mt-2.5">
              {peaks && takeSeconds > 0 && (
                <div
                  ref={wave}
                  className={`relative select-none touch-none ${partly ? 'h-[82px]' : 'h-16'}`}
                  title={
                    onAlignWords
                      ? takeWords
                        ? partly
                          ? 'Click a part to pick its words · Shift + click to pick up to it · drag across words for just those'
                          : 'Drag across words to pick them; picks snap to whole words'
                        : 'Drag across words to pick them. The first drag finds the words with ElevenLabs forced alignment; it may use alignment credits. No voice is made until you retake.'
                      : undefined
                  }
                  onPointerDown={(e) => {
                    if (!onAlignWords || aligning || e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const at = shareAt(e.clientX);
                    dragging.current = { a: at, b: at };
                    setDrag(dragging.current);
                  }}
                  onPointerMove={(e) => {
                    if (!dragging.current) return;
                    dragging.current = { ...dragging.current, b: shareAt(e.clientX) };
                    setDrag(dragging.current);
                  }}
                  onPointerUp={(e) => {
                    const drawn = dragging.current;
                    if (!drawn) return;
                    dragging.current = null;
                    void endDrag({ ...drawn, b: shareAt(e.clientX) }, e.shiftKey);
                  }}
                >
                  {partly &&
                    parts.map((part) => (
                      <span
                        key={part.id}
                        className={`absolute inset-y-0 rounded-md pl-1.5 pt-0.5 overflow-hidden text-[12px] tabular-nums pointer-events-none ${
                          pickedParts.includes(part) ? 'bg-indigo-500/25 text-white' : 'bg-slate-900 text-slate-400'
                        }`}
                        style={{ left: `${(part.from / takeSeconds) * 100}%`, width: `calc(${((part.to - part.from) / takeSeconds) * 100}% - 2px)` }}
                      >
                        {nameOf(part)}
                      </span>
                    ))}
                  <span className={`absolute inset-x-0 bottom-0 ${partly ? 'top-5' : 'top-0'}`}>
                    <TakeWave
                      peaks={peaks}
                      tone={pickedSpan ? 'dim' : 'quiet'}
                      hot={pickedSpan && { from: pickedSpan.start / takeSeconds, to: pickedSpan.end / takeSeconds }}
                    />
                  </span>
                  {drag && (
                    <div
                      className="absolute inset-y-0 bg-indigo-400/20 pointer-events-none"
                      style={{ left: `${Math.min(drag.a, drag.b) * 100}%`, width: `${Math.max(0.2, Math.abs(drag.b - drag.a) * 100)}%` }}
                    />
                  )}
                  {aligning && (
                    <span className="absolute inset-0 flex items-center justify-center gap-1.5 bg-slate-950/70 text-slate-200">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Finding the words…
                    </span>
                  )}
                </div>
              )}
              <p className="mt-2 -mx-[3px] text-[17px] leading-[1.9]" lang={language || undefined}>
                {words.map((word, index) => {
                  const on = inPick(index);
                  return (
                    <React.Fragment key={index}>
                      {partly && index > 0 && partWords.some((said) => said?.from === index) && (
                        <span aria-hidden="true" className="inline-block w-px h-[17px] mx-1.5 bg-slate-600 align-[-3px]" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => clickWord(index, e.shiftKey)}
                        aria-pressed={on}
                        title="Click to pick · Shift + click to pick up to here"
                        className={`px-[3px] cursor-default ${
                          on
                            ? `bg-indigo-500/30 ${replaced ? 'text-indigo-300/80 line-through decoration-rose-400/70' : 'text-white'} ${inPick(index - 1) ? '' : 'rounded-l-md'} ${inPick(index + 1) ? '' : 'rounded-r-md'}`
                            : 'rounded-md text-slate-200 hover:bg-slate-800'
                        }`}
                      >
                        {word}
                      </button>
                      <wbr />
                    </React.Fragment>
                  );
                })}
              </p>
              {!pick && <p className="mt-2 text-slate-500">{partly && onAlignWords ? 'Click a part, drag across the wave, or click a word and Shift + click another.' : onAlignWords ? 'Drag across the wave, or click a word and Shift + click another.' : 'Click a word, then Shift + click another.'}</p>}
              {pick && wholeLine && <p className="mt-2 text-slate-500">Every word is picked: the whole line is voiced again.</p>}
              {some && (
                <>
                  <div className={`${rows} mt-2.5`}>
                    <label htmlFor={`take-say-${unit.key}`} className="text-slate-500">
                      Say instead
                    </label>
                    <div className="flex items-center gap-1">
                      <div className="flex-1 min-w-0" title="Leave it as it is to voice the same words again">
                        <TagTextarea
                          ref={sayEditor}
                          id={`take-say-${unit.key}`}
                          value={say}
                          onChange={setSay}
                          onBlur={() => resay && sayMarked !== say.trim() && setSay(sayMarked)}
                          ownTags={prefs.own}
                          onNewTag={addOwn}
                          phonetic={language ? phonetic : undefined}
                          lang={language}
                          onTagsOpenChange={setTagsOpen}
                        />
                      </div>
                      <button type="button" onClick={() => setPick(null)} title="Let go of the picked words (Esc)" className={`${ghost} -mr-2`}>
                        Clear
                      </button>
                    </div>
                    {(phraseTime || sayTags.length > 0) && (
                      <p className="col-start-2 flex flex-wrap gap-x-3.5 tabular-nums">
                        {phraseTime && (
                          <span className={`font-medium ${phraseTime.fits ? 'text-emerald-300' : 'text-amber-300'}`} title="Estimated from how fast this voice said the line">
                            The line about {phraseTime.seconds.toFixed(1)} s of {slot.toFixed(1)} s
                          </span>
                        )}
                        {sayTags.length > 0 && voiceTags.on && <span className="text-indigo-300">{sayTags.length} tag{sayTags.length === 1 ? '' : 's'} · not in the script</span>}
                      </p>
                    )}
                  </div>
                  <TagWarnings problems={sayProblems} tags={sayTags.length} voiceTags={voiceTags} example="softly" />
                </>
              )}
            </div>
          )}

          <div className={`${rows} mt-1.5 items-start! leading-[1.65]`}>
            <span className="text-slate-500">Sent to voice</span>
            <p
              className="min-w-0 break-words text-slate-300"
              lang={language || undefined}
              title={voiceTags.on ? 'Tags are read as you typed them; pauses go as …. Tags stay out of the script and the subtitles.' : `${voiceTags.note} Tags are left out.`}
            >
              {continuous && around?.before && <span className="text-slate-500" title={`Line ${pad(around.before.number)}: read for the flow only`}>{around.before.text} · </span>}
              {sentText(sentNow, voiceTags.on) || <span className="text-slate-500">No words yet</span>}
              {continuous && around?.after && <span className="text-slate-500" title={`Line ${pad(around.after.number)}: read for the flow only`}> · {around.after.text}</span>}
            </p>
          </div>

          <div className={`${rows} mt-4 gap-y-2 text-slate-500`}>
            {voiceTags.on && (
              <>
                <span>Stability</span>
                <Seg<number | null>
                  label="Stability"
                  value={stability}
                  onChange={setStability}
                  options={[{ value: null, label: 'As synced', hint: 'The settings the line was synced with' }, ...TAKE_STABILITIES]}
                />
              </>
            )}
            <span>Read</span>
            <Seg<TakeDirection> label="Read" value={direction} onChange={setDirection} options={TAKE_DIRECTIONS.map((d) => ({ value: d.id, label: d.label, hint: d.hint }))} />
            <span>Voice</span>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_7rem] @[600px]:grid-cols-[minmax(0,1fr)_auto_9.5rem] gap-3 items-center">
              <Seg<'lines' | 'continuous'>
                label="How to voice"
                value={continuous ? 'continuous' : 'lines'}
                onChange={setVoicing}
                options={[
                  { value: 'lines', label: 'Line by line', hint: 'This line on its own, for its slot' },
                  {
                    value: 'continuous',
                    label: 'Continuous',
                    hint: !canReadAround
                      ? 'No line by the same speaker either side to read it with'
                      : mode === 'pick'
                        ? 'Picked words are always read with the words around them'
                        : `Read with ${aroundNames} (same speaker) in one go, then only this line is cut out`,
                    off: !canReadAround || mode === 'pick',
                  },
                ]}
              />
              <span>Takes</span>
              <Seg<number> label="Takes to voice" value={count} onChange={setCount} options={TAKE_COUNTS.map((n) => ({ value: n, label: String(n), hint: `Voice ${plural(n)} at once` }))} />
            </div>
            {changedVoice && (
              <>
                <span>Then</span>
                <div className="min-w-0 min-h-7 flex flex-wrap items-center gap-x-3 gap-y-1" title={`New takes come back in ${changedVoice.name}: each is voiced, then put through the voice changer (one more voice change per take).`}>
                  <ol className="min-w-0 flex flex-wrap items-center gap-x-2 text-slate-300">
                    {[
                      { label: 'Dub in', voice: dubVoiceName || 'original voice', active: retakeStage === 'dubbing', done: retakeStage === 'changing' || retakeStage === 'changeIncomplete' || retakeStage === 'ready' },
                      { label: 'Change to', voice: changedVoice.name, active: retakeStage === 'changing', done: retakeStage === 'ready' },
                    ].map(({ label, voice, active, done }, i) => (
                      <li key={label} aria-current={active ? 'step' : undefined} className={`flex min-w-0 items-center gap-1.5 ${active ? 'text-white' : ''}`}>
                        {i === 1 && <span aria-hidden="true" className="text-slate-500">→</span>}
                        {done && <Check className="w-3.5 h-3.5 text-emerald-300" aria-label="Done" />}
                        <span className="min-w-0 break-words">
                          {label} <span className="font-medium text-slate-100">{voice}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  <span role="status" className={retakeStage === 'dubFailed' || retakeStage === 'changeIncomplete' ? 'text-amber-300' : 'text-slate-500'}>{retakeStatus}</span>
                  {onForgetChangedVoice && (
                    <button
                      type="button"
                      onClick={onForgetChangedVoice}
                      disabled={anyBusy}
                      title="New takes of this speaker stay in the dub voice. Lines already changed stay changed."
                      className={`${ghost} ml-auto -mr-2`}
                    >
                      Keep the dub voice
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* The takes: beside the words in a wide window, under them otherwise */}
        <div className="min-w-0 pb-4 border-t border-edge @[860px]:border-t-0 @[860px]:border-l">
          <div className={`${takeGrid} h-10`}>
            <h3 className="col-span-2 font-medium text-slate-400">Takes</h3>
            {confirmClear ? (
              <span className="col-start-3 col-end-6 -mr-2 flex items-center justify-end gap-1">
                <button type="button" onClick={() => setConfirmClear(false)} className={ghost}>
                  Keep them
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stop();
                    setConfirmClear(false);
                    onClearTakes?.();
                  }}
                  disabled={anyBusy}
                  title="Sync's take and the one in the dub stay."
                  className={`${ghostShape} text-rose-300 hover:bg-rose-500/15`}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear {plural(clearable)}
                </button>
              </span>
            ) : (
              <>
                <div className="relative h-full text-[11px] text-slate-500 tabular-nums">
                  <span
                    className={`absolute bottom-1 whitespace-nowrap ${slotAt > 40 ? '-translate-x-full pr-1.5' : 'pl-1.5'}`}
                    style={{ left: `${slotAt}%` }}
                    title={nextStart === null ? 'How long the original speaks: no line comes after' : 'The time the line has before the next one starts'}
                  >
                    {slotName} {slot.toFixed(1)} s
                  </span>
                  <SlotLine at={slotAt} />
                </div>
                {onClearTakes && clearable > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    disabled={anyBusy}
                    title="Removes the other takes from this list. Sync's take and the one in the dub stay."
                    className={`${ghost} col-start-4 col-end-6 justify-self-end -mr-2`}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear takes
                  </button>
                )}
              </>
            )}
          </div>

          <ul aria-label="Takes">
            {lineTakes.takes.map((take) => {
              const active = lineTakes.active === take.id;
              const oldWords = rewordedSince && take.text === unit.text && unit.text !== lineNow;
              return (
                <TakeRow
                  key={take.id}
                  take={take}
                  name={takeName(take, numbered.indexOf(take) + 1)}
                  active={active}
                  best={best?.id === take.id}
                  fit={fits.get(take.id)}
                  lineNow={lineNow}
                  share={take.speech / scale}
                  slotAt={slotAt}
                  bankBlob={bankBlob}
                  sampleRate={sampleRate}
                  float={float}
                  playing={playing === take.id ? audio : null}
                  onPlay={() => play(take)}
                  useOff={anyBusy || (pending && !rewordedSince) || oldWords}
                  useHint={`${
                    oldWords
                      ? 'This take says the words from before your change. Retake the line to voice the new words'
                      : take.text !== lineNow
                        ? 'Put this take in the dub, and its words in the script'
                        : 'Put this take in the dub, where the line is now'
                  }${take.kind === 'phrase' && parts.length > 1 ? '; the other parts of the line stay as they are' : take.kind === 'sync' ? '' : placement === 'old' ? ', then cut where the old parts were' : ', then cut and placed as Sync places a line'}`}
                  onUse={() => {
                    stop();
                    onUse(take.id);
                  }}
                  changeTo={changedVoice && onChangeVoice && !takeIsIn(take, changedVoice) ? changedVoice.name : null}
                  changeOff={anyBusy || pending || !bankBlob}
                  onChange={() => {
                    stop();
                    onChangeVoice?.(take.id);
                  }}
                />
              );
            })}
          </ul>
          {onTheWay > 0 && (
            <div ref={wayRow} role="status" aria-label={`${plural(onTheWay)} being voiced`}>
              {Array.from({ length: onTheWay }, (_, i) => (
                <div key={i} className={`${takeGrid} py-2.5 border-t border-edge`}>
                  <span className="w-[34px] h-[34px] flex items-center justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
                  </span>
                  <span className="leading-snug">
                    <span className="block text-[13px] font-medium text-slate-300">Take {numbered.length + i + 1}</span>
                    <span className="text-slate-500">Voicing…</span>
                  </span>
                  <span className="relative self-stretch">
                    <span className="absolute inset-x-0 top-1/2 h-px bg-slate-700" />
                    <SlotLine at={slotAt} className="-inset-y-2.5" />
                  </span>
                </div>
              ))}
            </div>
          )}

          {canPlaceLikeSync && (
            <div className="mt-3 px-4 grid grid-cols-[auto_minmax(0,1fr)] gap-3 items-center text-slate-500">
              <span title="At its own speed; Undo puts it back whole. Sync again keeps the take in the dub and starts the takes afresh.">Place a used take</span>
              <Seg
                label="Place a used take"
                value={placement}
                onChange={(id) => {
                  setPlacement(id);
                  writeRetakePlacement(id);
                }}
                options={[
                  { value: 'old', label: 'Where the old parts were', hint: "Cut at the same words as the parts the line has now, never inside a word, and each part's first word where the old part's was, gain and fades kept. A line in one part stays whole." },
                  { value: 'sync', label: 'Like Sync', hint: "Cut where it goes quiet and at the original's pauses, and each part placed on the original, as Sync places a line." },
                ]}
              />
            </div>
          )}
        </div>
      </div>

      {/* Always in view, whatever is scrolled */}
      <footer className="shrink-0 h-14 pl-2 pr-5 flex items-center gap-2 border-t border-edge bg-slate-900">
        <button type="button" onClick={onListenInDub} className={ghost}>
          <Headphones className="w-4 h-4" /> Listen in the dub
        </button>
        <button
          type="button"
          onClick={retake}
          disabled={actionOff}
          title={actionHint}
          className="ml-auto min-w-0 h-9 px-4 rounded-lg flex items-center gap-2.5 bg-indigo-500 hover:brightness-110 text-white text-[13px] font-semibold disabled:bg-slate-800 disabled:text-slate-500 disabled:brightness-100 cursor-default"
        >
          {busy ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <Mic className="w-4 h-4 shrink-0" />}
          <span className="truncate">{busy ? busyLabel : action}</span>
          {!busy && !nothingPicked && (
            <span className={`shrink-0 pl-2.5 border-l text-[12px] font-normal tabular-nums ${actionOff ? 'border-slate-700' : 'border-white/30 text-indigo-50'}`}>
              {plural(takeCount)} · {(phrasePicked ? chars : lineChars).toLocaleString()} chars
            </span>
          )}
        </button>
      </footer>
    </section>
  );
};

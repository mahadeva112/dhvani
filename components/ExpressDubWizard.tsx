import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useStepHeaderSlot } from './stepHeaderSlot';
import { splitCueAtDub } from '../services/cueEdit';
import {
  Play,
  Pause,
  CheckCircle2,
  ArrowRight,
  Loader2,
  RotateCcw,
  Download,
  Check,
  AlertCircle,
  Edit3,
  Globe,
  Mic,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Layers,
  Sliders,
  SlidersHorizontal,
  RefreshCw,
  Clock,
  Music,
  Table,
  Search,
  Filter,
  Copy,
  AlertTriangle,
  Languages,
  ChevronsDown,
  ChevronsUp,
  Share2,
  
  AudioWaveform,
  ShieldCheck,
  X,
  ChevronDown,
  Pencil,
  FileText,
  Video,
  Ear,
  FileOutput,
  Users,
  Rows3,
  Tag,
  Film,
  AudioLines,
} from 'lucide-react';
import { AudioSegment, BatchJob, EditedSubtitle, MixPeakMode, ProcessingStatus, SpeakerProfile, SpeakerVoice, SubtitleEdit, TargetSource, TrackSwitchOptions } from '../types';
import { hasTranscript } from '../services/steps';
import { stuckPassages } from '../services/scriptShare';
import { alignCustomScriptWithGemini } from '../services/geminiService';
import { projectFileStem, projectName } from '../services/projects';
import { useVoiceMatches } from '../services/useVoiceMatches';
import { listSpeakers, likelySlips, overlapsBefore, speakerOf, isMultiSpeaker, newSpeakerName, ownSettingsOf, speakerGenderMatters, SPEAKER_COLORS } from '../services/speakers';
import type { SpeakerSlip } from '../services/speakers';
import { SpeakerBar, SpeakerStrip, CueSelectionBar, SpeakerPicker, SpeakerCueNotes, SpeakerChip, CastCard, MixPeakChoice, StemDownloads, mixWarnings, speakerShortName, SpeakerName } from './SpeakerPanel';
import { retranslateCues, translationFraction, type RetranslateProgress } from '../services/subtitleService';
import { TargetScriptChoice } from './TargetScriptChoice';
import { TranslationModeSelect, type TranslationMode } from './TranslationModeSelect';
import { scrollWithin } from './scrollWithin';
import type { TranscriptExportResult, TranscriptFormat } from './TranscriptExportMenu';
import {
  Voice,
  DubProgress,
  ElevenLabsModel,
  ElevenLabsVoiceSettings,
  DEFAULT_VOICE_SETTINGS,
  getVoiceSettings,
  performsAudioTags,
  isElevenLabsDefault,
  modelTakesSpeed,
  MIN_VOICE_SPEED,
  MAX_VOICE_SPEED,
  type VoiceExpression,
} from '../services/elevenLabsService';
import { cartesiaTakesControls, isCartesiaVoice, MIN_CARTESIA_SPEED, MAX_CARTESIA_SPEED, type CartesiaVoicePrefs } from '../services/cartesiaService';
import { SpeakerCastCard, SavedCastMenu, genderShort, type OwnSettingControl, type HeardState } from './SpeakerCastCard';
import { hearSpeakerVoice, pickDistinctVoices, suggestSpeakerVoices } from '../services/speakerVoice';
import { samplePassage } from '../services/samplePassages';
import { VoiceTryLine } from './VoiceTryLine';
import { ResetDefaultsButton } from './ResetDefaultsButton';
import { audioBufferToWav, audioFileExtension, decodeAudioBlobUrl } from '../services/audioService';
import {
  generateTargetLanguageScript,
  downloadFile,
  TargetScriptFormat,
  SrtOptions,
  loadSrtOptions,
  adjustSegmentsForDubbedTimeline,
  SubtitleExportChoice,
  loadSubtitleExportChoice,
  saveSubtitleExportChoice,
  resolveSubtitleTiming,
  buildSubtitleSegments,
  generateSrtContent,
  measuredSubtitleWords,
  frameTiming,
} from '../services/srtService';
import { cuesForExport, editedSrt, fingerprint, subtitleEditKey } from '../services/subtitleEdits';
import { reportError } from '../services/errorPopup';
import { DavinciExportWindow } from './DavinciExportWindow';
import { davinciInserts } from '../services/davinciExport';
import { timelineMapper } from '../services/playbackTimeline';
import { ReviewWaveformPlayer } from './ReviewWaveformPlayer';
import { GrammarCheckButton, GrammarPanel, type GrammarScope } from './review/GrammarPanel';
import { PaceChips, TagsButton, TagsWindowBody, type PaceView } from './review/PaceTags';
import { ReviewKeysHints, ReviewViewMenu, ShowLinesMenu, ToolCount, ToolDot, ToolTip, toolIcon, menuRow } from './review/ReviewMenus';
import { CenteredPanel } from './CenteredPanel';
import { ReviewTranslationPanel } from './review/ReviewTranslationPanel';
import { checkGrammar as checkGrammarLines, type GrammarFix, type GrammarState } from '../services/grammarCheck';
import { needsPauseMarks, requestPauseMarks, withPauseMarks } from '../services/pauseMarks';
import { AnchoredPopover } from './AnchoredPopover';
import { VoiceSelectorCard, SelectedVoiceSummary, POPULAR_ELEVENLABS_VOICES, VoiceEngine } from './VoiceSelectorCard';
import { ProjectsStrip } from './ProjectsStrip';
import { MediaStrip } from './MediaStrip';
import { FloatingWindow } from './FloatingWindow';
import { useProjectReviewVideo } from './ReviewVideoPanel';
import { Select, languageOptions } from './Select';
import { getReviewVideo } from '../services/storageService';
import { ReviewVideoFloat, reserveReviewWindow } from './ReviewVideoFloat';
import { ReviewVideoDock, type ReviewDockLine } from './review/ReviewVideoDock';
import { useLiveTime } from './useLiveTime';
import { TrackStrip } from './TrackStrip';
import type { MixerLevels, MixerTrack, TrackLevel } from './useTrackMixer';
import { useFavoriteVoices } from '../services/favoriteVoicesService';
import { PhoneticSmartTextarea } from './PhoneticSmartTextarea';
import { SrtExportModal } from './SrtExportModal';
import { CustomScriptAlignModal, type ScriptHandOff } from './CustomScriptAlignModal';
import { TranslationPromptModal } from './TranslationPromptModal';
import { FastTranslationPreview } from './FastTranslationPreview';
import { QaCockpit } from './QaCockpit';
import { SyncResultsPanel, SyncSettingsDialog, SyncSettingsPanel, SyncStatusBar, useSyncOptions } from './SyncPanel';
import { DubSettingsCard, dubSettingsChanges, dubSettingsChips } from './DubSettingsCard';
import { SyncProgressPage, useSyncPageView, useSyncRun } from './SyncProgressPage';
import { SyncAlignmentView } from './SyncAlignmentView';
import { LinePair } from './LinePair';
import { TimingLineCard } from './TimingLineCard';
import { describeChange, joinPresetLabel, pickLengthByHand, presetName } from './SyncJoinSettings';
import { presetSuggestion, type SyncJoinPreset } from '../services/syncPresets';
import { lineTextNow } from '../services/syncPending';
import {
  distributeLineText,
  expertPreview,
  withLiveText,
  ALLOWED_OVERFLOW,
  PACE_DIRECTION,
  PACE_SHARE,
  measureSpeechSeconds,
  scriptCharacterCount,
  speakingRate,
  syncedSpeakingRate,
  syncedPlacedShare,
  syncedSpeakerRates,
  suggestShorterLine,
  suggestLongerLine,
  suggestRewordedLine,
  checkWording,
  syncedSegments,
  TYPICAL_CHARS_PER_SECOND,
  withLineTargets,
  fitJoinSettings,
  previewSync,
  type LineSuggestion,
} from '../services/syncService';
import { autoFitForSync, canUndoAutoFit, refitRequestFor, undoAutoFit, withRefit, type AutoFitOutcome } from '../services/syncAutoFit';
import { AutoFitPanel } from './AutoFitPanel';
import { DEFAULT_DUB_AUDIO_QUALITY, DUB_AUDIO_QUALITIES, type DubAudioQuality } from '../services/dubAudioQuality';
import type { EstimateMethod, LineContext, SpeakerFitRates, SyncOptions, SyncPreviewUnit, SyncProgress, SyncReport, SyncUnitReport } from '../services/syncService';
import { syllableFit, syllableRate, timeLine } from '../services/speechTiming';
import { learnedPace, learnPaceFromSync, voicePaceKey, type LearnedPace } from '../services/voicePace';
import { useSyncPreview, useLineFixes, LineFixControls, WordingButtons, isShort, EstimateSwitch, estimateBasis, directionFor, RATE_BASIS_NOTE, LINE_OPTIONS, DubEstimateLane, SourceLineLane, LaneViewSwitch, useLaneView, PauseTicksLane, LineFitRow, LineFitWordings, type PlaceDrag, type StretchDraft } from './SyncPreviewPanel';
import { SyncFitPills, SyncFitStrip, hasSyncFitPills } from './SyncFitStrip';
import { ExpressionLineHearing, ExpressionPrepChip, ExpressionPrepNote, ExpressionTagChips, type ExpressionPrepView } from './ExpressionPrep';
import { tagsInLine, type ExpressionLine } from '../services/expressionPrep';
import { placeOf, withCut, withLinePlaces, withLineRate, withLineRates, withPartStart, withPauseSkip } from '../services/linePlaces';
import type { WordingRequest } from './TakesPanel';
import type { ChangedVoice, RetakeVoiceProgress } from '../services/changedVoices';
import { stripPauses } from '../server/lib/linePauses.js';
import type { RateBasis, VoiceRateState } from '../services/voiceRate';
import { VoiceRateCard } from './VoiceRateCard';
import type { SpeakerMonitor } from '../services/speakerLevels';
import type { RewriteDirection } from './SyncPreviewPanel';
import { FitBar, FitMenuFooter, fitBarParts, needsFix, pauseAdvice } from './FinalScriptFit';
import { SaveScriptMenu, type ScriptScope } from './SaveScriptMenu';
import { DOCX_MIME, buildScriptDocx, scriptDocxFileName, scriptDocxRows } from '../services/scriptDocx';
import { saveFileAs } from '../services/saveFile';
import { hueOf, lineIndexByCue } from './lineColors';
import { DEFAULT_PROMPT_PRESET_ID } from '../services/translationPromptPresets';
import { promptStyleName } from '../services/savedTranslationPrompts';
import { runQa, useQaConfig } from '../services/qaService';
import { useGlossaryTerms } from '../services/glossaryService';
import { choicesFor, rememberChoice } from '../services/wordingChoices';
import { useSignoff } from '../services/signoffService';
import { ScriptTableView, type LinePacing } from './review/ScriptTableView';
import { findIndicLanguageConfig } from '../services/indicTransliteration';
import { CueEditButtons, CueEditNotice, PickableWords, useCueEditing, useReviewUndoKeys, type ReviewUndo } from './review/CueEditBar';
import { reviewHistoryLabels } from '../services/reviewHistory';
import type { ProjectHistoryView } from './HistoryMenu';
import { SyncEditTimeline, type AudioTrackLanes, type ExtraLane, type SyncEditStatus, type TrackView, type VideoTimelineBridge } from './SyncEditTimeline';
import { VideoEditWindow } from './VideoEditWindow';
import type { ChangeVideoInserts } from '../services/videoInsertAudio';
import { VideoExportWindow } from './VideoExportWindow';
import { SimpleMode } from './simple/SimpleMode';
import { SimpleVideoExport } from './simple/SimpleVideoExport';
import { ProBackgroundWindow } from './ProBackgroundWindow';
import type { UiMode } from './simple/simpleRun';
import { lockLines, moveLine, releaseLines } from '../services/syncAgainGuard';
import { trimLineTo, trimmedKeys } from '../services/lineTrim';
import { lineGainDb, mutedLineKeys, setLineGain, setLineMuted } from '../services/simpleLineEdits';
import { joinAt, lineClips, moveClip, splitLine } from '../services/simpleLineParts';
import { fileSafe, sliceSeconds, zipFiles } from '../services/simpleDownloads';
import { partSpan } from '../services/dubPart';
import { apiPostBlobAudio } from '../services/apiClient';
import {
  backgroundOf,
  bufferChannels,
  changeBackground,
  dropBackground,
  floatWav,
  keepBackground,
  mixBackground,
  saveStemCost,
  separateBackground,
} from '../services/backgroundStems';
import { captionsFromSrt, isMoved, mainKeys, mainTransform, normalizeVideoMix } from '../services/videoEdit';
import { normalizeTextItems } from '../services/textOverlay';
import type { ScriptPair } from '../services/screenText';
import { screenStills } from '../services/screenTextStills';
import { normalizeFrame } from '../services/videoFrame';
import { normalizeLooks } from '../services/videoLooks';
import { needsSaying, normalizeCaptionStyle } from '../services/captionStyle';
import { useDubWordTimings } from '../services/dubSubtitleTiming';
import { isClip, partLine, spokenSpan, type AudioTrack, type SyncEdits } from '../services/syncEditService';
import { alignTakeWords, firstWordAt, readNeighbours, takesOf, type TakeAsk } from '../services/syncTakesService';
import { TakesPanel } from './TakesPanel';
import { PageScrollLock } from './usePageScrollLock';
import { TURBO_BAR_HEIGHT, TurboPageBar, useTurbo } from './turbo/TurboMode';
import { turboPageOf, type TurboPage, type TurboState } from '../services/turboMode';
import type { TurboLineToolsPlace, TurboPane, TurboScriptLayout, TurboScriptLine } from './turbo/TurboScriptPanel';
import { captionsReshaped, followDubEdits } from '../services/captionFollow';
import { TurboPrepEditor, type TurboPrepLine, type TurboPrepPane } from './turbo/TurboPrepEditor';
import { smallerVideoParts, type SmallerRun } from './SmallerVideoStatus';

type ReviewMode = 'table' | 'script' | 'qa';

/** Review's edit keys, in the player's ? hints (they were a sentence in a bar of their own). */
const REVIEW_EDIT_HINTS: [string[], string][] = [
  [['S'], 'split the cue at the playhead (or before a word clicked in Original)'],
  [['M'], 'join a cue with the next'],
  [['Ctrl', 'Z'], 'undo · Ctrl + Shift + Z redo'],
];

const REVIEW_VIEWS: { id: ReviewMode; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'table', label: 'Cues', Icon: Table },
  { id: 'script', label: 'Script', Icon: FileText },
  { id: 'qa', label: 'QA', Icon: ShieldCheck },
];

/** The Show icon's fit bar in greys (Mock B, 2026-11-27): too long the lightest, colour stays in the menu. */
const GREY_FIT: Record<string, string> = { 'bg-emerald-400': 'bg-slate-600', 'bg-amber-400': 'bg-slate-500', 'bg-rose-400': 'bg-slate-300', 'bg-sky-400': 'bg-slate-500' };
const greyFitParts = (parts: { n: number; color: string }[]) => parts.map((p) => ({ ...p, color: GREY_FIT[p.color] ?? p.color }));

/** Review text size: the reviewer scales the script with − and +, remembered per machine. */
const REVIEW_FONT_KEY = 'dhvani_review_font_px';
const SCRIPT_SCOPE_KEY = 'dhvani_script_scope';
/** Quick or Expert: how the Sync preview times the dub lines. */
const ESTIMATE_METHOD_KEY = 'dhvani_estimate_method';
/** A speaker's rate from a sync is used once that many of their lines were voiced, as Fit to this video asks. */
const MIN_SPEAKER_SYNC_LINES = 5;
const REVIEW_FONT_MIN = 12;
const REVIEW_FONT_MAX = 22;
const REVIEW_FONT_DEFAULT = 17;
/** Review's line details, Simple or Detailed, kept on this computer. */
const REVIEW_DETAILS_KEY = 'dhvani_review_details';
/**
 * Cues view rows: stacked (default) or one line. A new key since stacked became the default (2026-12-06),
 * so every computer opens stacked once after the update, whatever was picked before; a pick made after it is kept.
 */
const CUE_ROWS_KEY = 'dhvani_review_cue_rows_v2';

/** `own`: the cue's syllables; the rest are for its whole sync line, which spans `cues` when it is more than this one. */
type SyllableFitInfo = ReturnType<typeof syllableFit> & { own: number; cues: string | null };

/**
 * A cue's characters and syllables in one faint run, beside the words so the
 * row never grows for them (2026-11-29). Shown only on the picked row or the
 * one under the pointer (Mock A of docs/row-counts-calm-mocks.html); hidden,
 * it keeps its place so the words never move. Always grey: a long line is
 * flagged by its red edge and chip. The whole count and the slot are in its tooltip.
 */
const CueCounts: React.FC<{ text: string; fit?: SyllableFitInfo; show?: boolean; style?: React.CSSProperties; className?: string }> = ({ text, fit, show = false, style, className = '' }) => {
  const syl = fit ? fit.own : timeLine(text, 1).syllables;
  if (!text.trim()) return null;
  const tip = fit
    ? `${text.length} characters · ${syl} syllables${fit.cues ? `. Cues ${fit.cues} as one line: ${fit.syllables} syllables` : ''}${
        fit.holds > 0 ? `, the slot holds about ${fit.holds}` : ''
      }${fit.cut > 0 ? `, ${fit.cut} fewer to fit` : fit.room > 0 ? `, room for ${fit.room} more` : ''}.`
    : `${text.length} characters · ${syl} syllables`;
  return (
    <span
      className={`font-mono text-[11px] tabular-nums whitespace-nowrap cursor-default text-slate-500 ${show ? '' : 'invisible group-hover:visible'} ${className}`}
      style={style}
      title={tip}
    >
      {text.length} ch · {syl} syl
    </span>
  );
};

/**
 * How comfortably a translated line fits its time slot, in characters per
 * second: up to 14 reads naturally, up to 18 is tight, beyond that the voice rushes.
 */
const getPace = (text: string, duration: number) => {
  const cps = duration > 0 ? text.length / duration : 0;
  const level: 'natural' | 'tight' | 'fast' = cps > 18 ? 'fast' : cps > 14 ? 'tight' : 'natural';
  return {
    cps,
    level,
    meter: Math.min(100, (cps / 24) * 100),
    label: level === 'fast' ? 'Too fast' : level === 'tight' ? 'Tight' : 'Natural',
    pillClass:
      level === 'fast'
        ? 'bg-rose-500/15 text-rose-300'
        : level === 'tight'
          ? 'bg-amber-500/15 text-amber-300'
          : 'bg-emerald-500/15 text-emerald-300',
    barClass: level === 'fast' ? 'bg-rose-400' : level === 'tight' ? 'bg-amber-400' : 'bg-emerald-400',
  };
};

/** Review judges whether a line ends early at the top of a natural pace (see getPace). */
const REVIEW_CPS = 14;
/** Past this a line is too fast (see getPace); a shorter wording has to come in under it. */
const REVIEW_FAST_CPS = 18;
/** A new wording aims a little under its time, and a fuller one close to all of it, as Sync's suggestions do (server/lib/syncDub.js). */
const REVIEW_SHORTER_MARGIN = 0.92;
const REVIEW_FULLER_FILL = 0.95;
/** Dub lines either side of one being reworded that the text model reads it with. */
const LINE_CONTEXT = 2;

/**
 * One cue as a line to reword on the Review step, in the shape the Final
 * dub's rewording works on, with the rate its speech is measured at. Too fast
 * (see getPace) is a line to shorten, measured at the too-fast limit so a
 * wording that fits is no longer too fast: aiming lower would ask a short line
 * to lose so much that no wording keeps its meaning. A line that at a natural
 * pace ends well before the original speaker stops is one to make fuller. The
 * cue's own time is both its slot and its speech.
 */
const reviewLineOf = (seg: AudioSegment, text: string, sourceText: string): SyncPreviewUnit & { cps: number } => {
  const duration = Math.max(0, seg.duration || seg.endTime - seg.startTime);
  const length = text.trim().length;
  const level = getPace(text, duration).level;
  const short = level === 'natural' && length > 0 && isShort(length / REVIEW_CPS, duration);
  const cps = short ? REVIEW_CPS : REVIEW_FAST_CPS;
  const estimate = length / cps;
  return {
    cps,
    index: 0,
    key: String(seg.id),
    cueIds: [seg.id],
    text,
    sourceText,
    srcStart: seg.startTime,
    srcEnd: seg.endTime,
    nextStart: null,
    slot: duration,
    spoken: duration,
    read: estimate,
    estimate,
    overflow: Math.max(0, estimate - duration),
    underflow: short ? duration - estimate : 0,
    status: level === 'fast' ? 'long' : level === 'tight' ? 'tight' : short ? 'short' : 'fits',
    targetChars: short
      ? Math.max(length + 1, Math.floor(REVIEW_CPS * duration * REVIEW_FULLER_FILL))
      : Math.max(1, Math.floor(REVIEW_FAST_CPS * duration * REVIEW_SHORTER_MARGIN)),
  };
};

/** The share of a slot a line that fits may grow into when reworded, as the server leaves for Sync's own suggestions. */
const SLOT_MARGIN = 0.92;

/**
 * How much shorter or longer a wording aims to be when the user picks a way
 * the line's fit does not point: a fifth either side of the line as it is.
 */
const PICKED_SHORTER = 0.8;
const PICKED_LONGER = 1.2;

/**
 * Shorter, Longer and Same length for a line that already fits: shown when the
 * row is hovered or focused, so the list stays quiet until the user wants one.
 */
const hoverWordings = 'mt-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity';

/** True when a cue's line ends well before the original speaker stops: one to make fuller. */
const endsEarly = (seg: AudioSegment, text: string) => reviewLineOf(seg, text, '').status === 'short';

/** A line's pace for the Script view's marks: its speed, and how early it ends when it does. */
const linePacingOf = (seg: AudioSegment, text: string): LinePacing => {
  const pace = getPace(text, seg.duration);
  const line = reviewLineOf(seg, text, '');
  return { level: pace.level, cps: pace.cps, endsEarlyBy: line.status === 'short' ? line.underflow : null };
};


/** 125.4 -> "2:05", 3725 -> "1:02:05" */
const formatClock = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

interface LiveTimeProps {
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
}

/** Whole seconds, so it re-renders once a second. */
const LiveClock: React.FC<LiveTimeProps> = ({ currentTime, isPlaying, getLiveTime }) => (
  <>{formatClock(useLiveTime(currentTime, isPlaying, getLiveTime, 1))}</>
);

const railButton =
  'flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border border-edge bg-slate-950/60 hover:bg-slate-800 text-xs font-medium text-slate-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default';

/**
 * The step a job has got to: source until it is transcribed, review until
 * there is a dub, then Dub.
 */
export const stepForJob = (job: BatchJob | null): number =>
  !job || !hasTranscript(job.segments)
    ? 1
    : job.syncedAudioUrl || job.synthesizedAudioUrl || job.synthAudioBuffer
      ? 3
      : 2;

/** A heading over one part of the Voice and delivery panel. */
const voiceSection = 'text-[10.5px] uppercase tracking-wider font-semibold text-slate-500';

/** One setting of the Voice and delivery panel: its name and what the picked choice does on the left, the control on the right. */
const VoiceRow: React.FC<{ label: React.ReactNode; hint?: React.ReactNode; warn?: React.ReactNode; children: React.ReactNode }> = ({
  label,
  hint,
  warn,
  children,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
    <div className="min-w-[10rem] flex-1">
      <span className="block text-[12.5px] font-medium text-slate-200">{label}</span>
      {hint && <span className="block text-[11px] text-slate-500 leading-snug">{hint}</span>}
      {warn && (
        <span role="status" className="block text-[11px] text-amber-300/90 leading-snug">
          {warn}
        </span>
      )}
    </div>
    <div className="shrink-0 max-w-full">{children}</div>
  </div>
);

/** Choices side by side, one picked. */
const VoiceSeg = <T extends string>({
  label,
  value,
  choices,
  onPick,
  disabled,
}: {
  label: string;
  value: T;
  choices: { id: T; label: string; off?: boolean; title?: string }[];
  onPick: (id: T) => void;
  disabled?: boolean;
}) => (
  <div role="radiogroup" aria-label={label} className="flex bg-slate-950 border border-edge rounded-xl p-0.5 gap-0.5">
    {choices.map((c) => (
      <button
        key={c.id}
        type="button"
        role="radio"
        aria-checked={value === c.id}
        onClick={() => onPick(c.id)}
        disabled={disabled || c.off}
        title={c.title}
        className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-default ${
          value === c.id ? 'bg-slate-800 text-slate-100' : c.off ? 'text-slate-600' : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        {c.label}
      </button>
    ))}
  </div>
);

/** An on/off switch. */
const VoiceSwitch: React.FC<{ label: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }> = ({ label, on, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default disabled:opacity-60 ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
  >
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

interface ExpressDubWizardProps {
  /** The step on screen, owned by App so the header can show and change it. */
  /** Simple shows Simple Mode's five pages on this project instead of Pro's steps. */
  uiMode?: UiMode;
  onUiModeChange?: (mode: UiMode) => void;
  /** The projects dubbing this one's video into other languages, itself included (Simple's language tabs). */
  languageFamily?: { id: string; language: string }[];
  onOpenProject?: (id: string) => void;
  /** Every saved project, for the Projects strip under Pro's drop area (count, last one). */
  projects?: BatchJob[];
  /** Opens Your projects, the full window (rename, export, delete). */
  onOpenProjects?: () => void;
  /** Simple's Add a language: this video dubbed into `language` as a project of its own, opened at once. */
  onAddLanguage?: (language: string) => Promise<void>;
  activeStep: number;
  onStepChange: (step: number) => void;
  activeJob: BatchJob | null;
  onFileSelect: (files: FileList | File[]) => void;
  onLoadSampleSession: () => void;
  targetLanguage: string;
  onTargetLanguageChange: (lang: string) => void;
  /** Source language for transcription; '' means ElevenLabs auto-detect. */
  sourceLanguage?: string;
  onSourceLanguageChange?: (lang: string) => void;
  languages: { code: string; label: string }[] | string[];
  /** Live stage message from the transcription/translation pipeline. */
  pipelineStatus?: string;
  elVoiceId: string;
  onElVoiceIdChange: (v: string) => void;
  /** Voices of the engine that is on; the other engine's voices are not offered. */
  availableVoices: Voice[];
  /** The voice library has not arrived yet; the picker shows placeholders. */
  voicesLoading?: boolean;
  /** Which engine speaks the dub. Omitting the change handler hides the switch (no Cartesia key). */
  voiceEngine?: VoiceEngine;
  onVoiceEngineChange?: (engine: VoiceEngine) => void;
  onOpenPhoneticKeyboard?: (segment?: AudioSegment) => void;
  /** Transcribes the file; true once there is a transcript, false when it failed or was cancelled. */
  onAutoTranscribe: () => Promise<boolean>;
  isTranscribing: boolean;
  /** Stops the transcription in flight, on the server too. */
  onCancelTranscription?: () => void;
  /** The open project's smaller video copy being made (Add video window), as far as it has got. */
  smallerRun?: SmallerRun | null;
  /** Stops the smaller copy: the original is kept (added, when it was being added). */
  onStopSmaller?: () => void;
  /** Closes the line under the file row about a smaller copy. */
  onSmallerSeen?: () => void;
  /** Asks again for big videos, after "the same from now on". */
  onSmallerAskAgain?: () => void;
  /** While the open project's sound is read: how much of the file has gone to the server. */
  reading?: { sent: number; total: number; startedAt: number } | null;
  /** The last step that may be opened, and why each later one is locked (services/steps.ts openSteps). */
  openUpTo?: number;
  lockedWhy?: Record<number, string>;
  /** The last transcription of this project was cancelled by the user. */
  transcriptionCancelled?: boolean;
  /** Display name of the ElevenLabs model the dub is generated with. */
  ttsModelName?: string;
  /** The ElevenLabs model the dub is voiced with, and the models to choose from. */
  elModelId?: string;
  onElModelIdChange?: (modelId: string) => void;
  elModels?: ElevenLabsModel[];
  /** How much expression the dub is voiced with: Neutral, Natural (from the source audio) or Expressive. */
  voiceExpression?: VoiceExpression;
  onVoiceExpressionChange?: (expression: VoiceExpression) => void;
  /** Natural heard ahead of Dub: the chip on Review and the note under Expression; null when Natural isn't in use. */
  expressionPrep?: ExpressionPrepView | null;
  /** A line's Natural tags, if heard for it as it is now. */
  expressionOfLine?: (segment: AudioSegment) => ExpressionLine | null;
  /** A line's tags changed by hand on Review. */
  onExpressionLineChange?: (segment: AudioSegment, tagged: string) => void;
  /** Match the original's pace and pauses: the Tags window, and the chips on Review's open line while it is on. */
  pace?: PaceView | null;
  /** What Expression did for the Dub & sync running now, for its progress page. */
  syncExpressionNote?: string | null;
  /** The Cartesia model a Cartesia dub is voiced with: Natural and Expressive need a sonic-3 one. */
  cartesiaModelId?: string;
  /** How a Cartesia voice is voiced (model, speed, emotion), for the voice's read of a line on Source & voice. */
  cartesiaVoice?: CartesiaVoicePrefs;
  /** Brings a dub's lines (or, with several speakers, each speaker) to one loudness; off keeps each at the level it was voiced at. */
  dubMatchLoudness?: boolean;
  onDubMatchLoudnessChange?: (enabled: boolean) => void;
  /** The format the dub is voiced in; a plan that refuses it gets the next one down, and `dubQualityNotice` says why. */
  dubAudioQuality?: DubAudioQuality;
  onDubAudioQualityChange?: (quality: DubAudioQuality) => void;
  dubQualityNotice?: string | null;
  /** Used to load the voice's own ElevenLabs settings, which the sliders start from. */
  elApiKey?: string;
  /** Null means the voice's own ElevenLabs settings are used. */
  elVoiceSettings?: ElevenLabsVoiceSettings | null;
  onElVoiceSettingsChange?: (settings: ElevenLabsVoiceSettings | null) => void;
  /** Dub & sync: the dub, voiced line by line and placed on the original's phrases. */
  onSyncDub?: (options: SyncOptions) => void;
  /** Sync from scratch: every line voiced anew, nothing kept from the dub before (asks first). */
  onSyncFromScratch?: (options: SyncOptions) => void;
  /** Syncs only the lines changed since the last Sync, every other line held where it is. */
  onSyncChangedOnly?: (options: SyncOptions) => void;
  /** The Dub step's sync settings changed, for the project they belong to. */
  onSyncOptionsChange?: (projectId: string, options: SyncOptions) => void;
  /** Raised by Sync settings in the header's menu: each new value opens the Sync settings window. */
  syncSettingsRequest?: number;
  /** Edit timing: the synced dub's lines changed by hand, with a name for the change. Omitted hides Edit timing. */
  /** With `captions`: the subtitles timed to the dub, moved, cut or joined with it, saved in the same step. */
  onSyncEditsChange?: (edits: SyncEdits, label: string, tracks?: AudioTrack[], captions?: { subtitleEdits: Record<string, SubtitleEdit> | null }) => void;
  onVideoInsertsChange: ChangeVideoInserts;
  /** Edit timing's tracks of outside audio: their files, and mute and solo for listening. */
  syncAudio?: AudioTrackLanes;
  /** Saves the dub with its tracks mixed in, as WAV or MP3. */
  onDownloadWithTracks?: (format: 'wav' | 'mp3') => Promise<void>;
  /** Each track of outside audio alone, at its level, for Video edit's MP4 (none without tracks). */
  renderTrackStems?: () => Promise<Blob[]>;
  /** Puts back the synced dub from before a whole-file voice change, so its timing can be edited again. */
  onUndoVoiceChange?: () => void;
  /** Whether the synced dub has caught up with the edits. */
  syncEditStatus?: SyncEditStatus;
  /** Edit timing's dub is playing live from its lines, so edits are heard at once. */
  syncEditLive?: boolean;
  /** Edit timing's lines, decoded, while it is open; null once it closes. */
  onEditTimingAudio?: (buffer: import('../services/waveform').WaveAudio | null) => void;
  /** Edit timing's edits while a drag lasts, for the live dub; null when it ends with nothing changed. */
  onSyncEditDraft?: (edits: SyncEdits | null) => void;
  /** With several speakers, Edit timing's lanes: mute and solo for listening, and each speaker's level for the file. */
  speakerMonitor?: Record<string, SpeakerMonitor>;
  onSpeakerLevelChange?: (speaker: string, db: number) => void;
  onSpeakerMonitorChange?: (speaker: string, patch: Partial<SpeakerMonitor>) => void;
  onRetrySyncEditRender?: () => void;
  isSyncing?: boolean;
  /** Set while this project's dub waits for another project's to finish: that project's name. `isSyncing` is true meanwhile. */
  syncWaitingFor?: string | null;
  syncProgress?: SyncProgress | null;
  /** One continuous read: its progress while the script is voiced in one take, before Sync places the lines. */
  readProgress?: DubProgress | null;
  isCancellingSync?: boolean;
  onCancelSync?: () => void;
  /** Keys of synced lines reworded or retaken since the last sync. */
  syncPendingLines?: string[];
  /** Of those, the lines whose words are all that changed: retaken in the new words where they are. */
  syncPendingWords?: string[];
  onApplySyncLine?: (unit: SyncUnitReport, text: string) => void | Promise<void>;
  /** The ElevenLabs credits used this period and the plan's limit; null when they cannot be read. */
  loadElevenCredits?: () => Promise<{ used: number; limit: number } | null>;
  /** Simple Mode's Regenerate for a trimmed line: voices it again and fits the take to its trim box. */
  onRegenerateTrim?: (unit: SyncUnitReport, text?: string) => Promise<void>;
  /** Asks for a new take of each of these synced lines. */
  onRetakeSyncLines?: (units: SyncUnitReport[], takes: number) => void;
  /** Uses, or turns down, the take Sync offered for a line that ran long. */
  onUseOfferedTake?: (unit: SyncUnitReport) => void;
  onKeepOfferedTake?: (unit: SyncUnitReport) => void;
  /** Voices new takes of a synced line now, of the whole line or of some of its words (TakesPanel). */
  onVoiceSyncTakes?: (unit: SyncUnitReport, options: TakeAsk) => void;
  /** Puts one of a line's takes in the dub. */
  /** `copy`: put the take on that Alt + drag copy of the line only; the line keeps its take. */
  onUseSyncTake?: (key: string, takeId: string, copy?: string) => void;
  /** Drops a line's takes but Sync's own and the one in the dub. */
  onClearSyncTakes?: (key: string) => void;
  /** The voice a speaker was changed into by the voice changer, while their retakes are changed into it; null otherwise. */
  changedVoiceOf?: (speaker: string) => ChangedVoice | null;
  /** Puts one take of a line through the voice changer into its speaker's changed voice. */
  onChangeSyncTakeVoice?: (key: string, takeId: string) => void;
  /** Stops changing a speaker's retakes into their changed voice. */
  onForgetChangedVoice?: (speaker: string) => void;
  /** The line whose takes are being voiced. */
  syncTakesBusy?: string | null;
  retakeProgress?: RetakeVoiceProgress;
  onUpdateSegment: (id: string | number, updates: Partial<AudioSegment>) => void;
  /** Replaces every segment in one write, for changes that touch many cues. */
  onReplaceSegments: (segments: AudioSegment[]) => void;
  onPlaySegmentSolo: (segment: AudioSegment) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  /** The playing track's exact position, for a playhead that moves every frame. */
  getLiveTime?: () => number | null;
  duration: number;
  onSeek: (time: number) => void;
  trackMode: 'source' | 'synth' | 'both';
  /** Switches what is heard as one action; see TrackSwitchOptions. */
  onTrackModeChange: (mode: 'source' | 'synth' | 'both', options?: TrackSwitchOptions) => void;
  /** The listening level of each track in the Dub step's player; solo is `trackMode`. */
  mixerLevels?: MixerLevels;
  onMixerLevelChange?: (track: MixerTrack, patch: Partial<TrackLevel>) => void;
  /** A track's peak level right now, 0 to 1, for its meter. */
  getTrackPeak?: (track: MixerTrack) => number;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  onResetSession?: () => void;
  onDownloadWav: () => void;
  /** Saves the synced dub as MP3. */
  onDownloadMp3?: () => Promise<void>;
  onDownloadSrt: () => void;
  /** Saves the script; `lines` replaces the cues when the script follows the synced dub. */
  onDownloadScript?: (format?: TargetScriptFormat, lines?: AudioSegment[]) => void;
  /** Saves the project's subtitle edits and Edit timing markers. */
  onUpdateJobFields?: (patch: Partial<Pick<BatchJob, 'subtitleEdits' | 'syncMarkers' | 'syncTakeChoices' | 'syncTrackHeights' | 'syncSnapOff' | 'captionStyle' | 'videoTrim' | 'videoMix' | 'videoTexts' | 'screenText' | 'videoFrame' | 'videoLooks' | 'videoTransform' | 'videoTracks' | 'videoMedia' | 'simpleRun' | 'cast' | 'dubPart'>>) => void;
  isCompact?: boolean;
  customPrompt?: string;
  promptPresetId?: string;
  onUpdateTranslationPrompt?: (prompt: string, presetId: string) => void;
  onRetranslateSegments?: (prompt: string, options?: { fast?: boolean; natural?: boolean }) => Promise<void>;
  onRetranscribeAudio?: (prompt: string) => Promise<void>;
  /** The transcript's explicit "Translate" choice; the only path that translates a waiting transcript. */
  onTranslateTranscript?: (options?: { fast?: boolean; natural?: boolean }) => Promise<void>;
  /** ElevenLabs' translation card for the script choice (Pro). */
  elevenTranslationCard?: React.ReactNode;
  /** Simple: credits ElevenLabs' translation is thought to take (null hides the choice), and its start and stop. */
  elevenEstimate?: number | null;
  onElevenTranslate?: () => void;
  onCancelEleven?: () => void;
  /** Saves the transcript as Dhvani JSON, paragraph text or subtitles; never transcribes or translates. */
  onExportTranscript?: (format: TranscriptFormat) => Promise<TranscriptExportResult>;
  /** Puts a cut made on the transcript screen on the project, keeping the cut as transcribed for Reset. */
  onApplyTranscriptSegments?: (segments: AudioSegment[], label?: string) => void;
  /** The dub voice's speaking rate, measured from a sample read when it is picked (services/voiceRate.ts). */
  voiceRate?: VoiceRateState;
  /** With several speakers: the rate of each speaker's own voice from the cast, by speaker name. */
  speakerVoiceRates?: Record<string, VoiceRateState>;
  /** Translation sizes each cue for the voice's rate. */
  fitTranslationToVoice?: boolean;
  onFitTranslationToVoiceChange?: (on: boolean) => void;
  /** Records where the target lines came from, e.g. 'custom' once a pasted script is applied. */
  onTargetSourceChange?: (source: TargetSource) => void;
  /** Steps the script's history: back, forward, or back to where it starts. */
  onReviewHistory?: (action: 'undo' | 'redo' | 'base') => void;
  /** The project's one history (script and dub): Undo, Redo and the History lists in Review and Edit timing. */
  projectHistory?: ProjectHistoryView;
  /** Where translation runs, for the choice panel. */
  translationSummary?: string | null;
  /** False when no translation engine is set up. */
  translationReady?: boolean;
  translationProgress?: RetranslateProgress | null;
  isTranslatingLanguage?: boolean;
  /** Stops the running translation; nothing it did is applied. */
  onCancelTranslation?: () => void;
  onOpenPromptModal?: () => void;
  onOpenVoiceChanger?: () => void;
  /** Opens the standalone text-to-speech studio. */
  onOpenTextToSpeech?: () => void;
  analysisSensitivity?: number;
  onSensitivityChange?: (sensitivity: number) => void;
  /** Gives a speaker their own voice; null hands them back to the main voice. */
  onCastChange?: (speaker: string, voiceId: string | null) => void;
  /** One speaker's gender or own settings; null clears their own settings and keeps the gender. */
  onSpeakerProfileChange?: (speaker: string, patch: Partial<SpeakerProfile> | null) => void;
  /** A saved cast put on the speakers of the same name. */
  onApplySavedCast?: (next: { cast: Record<string, SpeakerVoice>; speakerProfiles: Record<string, SpeakerProfile> }) => void;
  /** Renames a speaker on every cue; a name already in use merges the two. */
  onRenameSpeaker?: (from: string, to: string) => void;
  /** How a mix of several voices above full scale is written. */
  mixPeak?: MixPeakMode;
  onMixPeakChange?: (mode: MixPeakMode) => void;
  onDownloadStem?: (speaker: string) => void;
}

export const ExpressDubWizard: React.FC<ExpressDubWizardProps> = ({
  uiMode = 'pro',
  onUiModeChange,
  languageFamily,
  onOpenProject,
  projects = [],
  onOpenProjects,
  onAddLanguage,
  activeStep,
  onStepChange,
  activeJob,
  onFileSelect,
  onLoadSampleSession,
  targetLanguage,
  onTargetLanguageChange,
  sourceLanguage = '',
  onSourceLanguageChange,
  languages,
  pipelineStatus = '',
  elVoiceId,
  onElVoiceIdChange,
  availableVoices,
  voicesLoading = false,
  voiceEngine = 'elevenlabs',
  onVoiceEngineChange,
  onOpenPhoneticKeyboard,
  onAutoTranscribe,
  isTranscribing,
  onCancelTranscription,
  smallerRun = null,
  onStopSmaller,
  onSmallerSeen,
  onSmallerAskAgain,
  reading = null,
  openUpTo = 4,
  lockedWhy = {},
  transcriptionCancelled = false,
  ttsModelName = 'ElevenLabs',
  elModelId,
  voiceExpression = 'off',
  onVoiceExpressionChange,
  expressionPrep = null,
  expressionOfLine,
  onExpressionLineChange,
  pace: paceView = null,
  syncExpressionNote = null,
  cartesiaModelId,
  cartesiaVoice,
  dubMatchLoudness = false,
  onDubMatchLoudnessChange,
  dubAudioQuality = DEFAULT_DUB_AUDIO_QUALITY,
  onDubAudioQualityChange,
  dubQualityNotice = null,
  onElModelIdChange,
  elModels = [],
  elApiKey = '',
  elVoiceSettings = null,
  onElVoiceSettingsChange,
  onSyncDub,
  onSyncFromScratch,
  onSyncChangedOnly,
  onSyncOptionsChange,
  syncSettingsRequest = 0,
  onSyncEditsChange,
  onVideoInsertsChange,
  syncAudio,
  onDownloadWithTracks,
  renderTrackStems,
  onUndoVoiceChange,
  syncEditStatus = { state: 'ready' },
  syncEditLive = false,
  onEditTimingAudio,
  onSyncEditDraft,
  speakerMonitor,
  onSpeakerLevelChange,
  onSpeakerMonitorChange,
  onRetrySyncEditRender,
  isSyncing = false,
  syncWaitingFor = null,
  syncProgress = null,
  readProgress = null,
  isCancellingSync = false,
  onCancelSync,
  syncPendingLines = [],
  syncPendingWords = [],
  onApplySyncLine,
  loadElevenCredits,
  onRegenerateTrim,
  onRetakeSyncLines,
  onUseOfferedTake,
  onKeepOfferedTake,
  onVoiceSyncTakes,
  onUseSyncTake,
  onClearSyncTakes,
  changedVoiceOf,
  onChangeSyncTakeVoice,
  onForgetChangedVoice,
  syncTakesBusy = null,
  retakeProgress,
  onUpdateSegment,
  onReplaceSegments,
  onPlaySegmentSolo,
  isPlaying,
  onTogglePlay,
  currentTime,
  getLiveTime,
  duration,
  onSeek,
  trackMode,
  onTrackModeChange,
  mixerLevels,
  onMixerLevelChange,
  getTrackPeak,
  playbackRate = 1.0,
  onPlaybackRateChange,
  onResetSession,
  onDownloadWav,
  onDownloadMp3,
  onDownloadSrt,
  onDownloadScript,
  onUpdateJobFields,
  isCompact = true,
  customPrompt,
  promptPresetId,
  onUpdateTranslationPrompt,
  onRetranslateSegments,
  onRetranscribeAudio,
  onTranslateTranscript,
  elevenTranslationCard,
  elevenEstimate = null,
  onElevenTranslate,
  onCancelEleven,
  voiceRate,
  speakerVoiceRates,
  fitTranslationToVoice = true,
  onFitTranslationToVoiceChange,
  onTargetSourceChange,
  onReviewHistory,
  projectHistory,
  onExportTranscript,
  onApplyTranscriptSegments,
  translationSummary = null,
  translationReady = true,
  translationProgress = null,
  isTranslatingLanguage,
  onCancelTranslation,
  onOpenPromptModal,
  onOpenVoiceChanger,
  onOpenTextToSpeech,
  analysisSensitivity = 50,
  onSensitivityChange,
  onCastChange,
  onSpeakerProfileChange,
  onApplySavedCast,
  onRenameSpeaker,
  mixPeak = 'float',
  onMixPeakChange,
  onDownloadStem,
}) => {
  const [playingSegmentId, setPlayingSegmentId] = useState<string | number | null>(null);
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);
  const [isLocalPromptModalOpen, setIsLocalPromptModalOpen] = useState(false);

  // Pro Review Suite Mode & Controls
  const [reviewMode, setReviewMode] = useState<ReviewMode>('table');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pacingFilter, setPacingFilter] = useState<'all' | 'risk' | 'tight' | 'short' | 'fix'>('all');
  // Review's Find: a search icon until it is clicked or Ctrl+F is pressed; open while it holds text.
  const [findOpen, setFindOpen] = useState(false);
  // Several speakers: whose cues the review shows (none: everyone), and labels to check.
  const [speakerFilter, setSpeakerFilter] = useState<string[]>([]);
  const [slipsOnly, setSlipsOnly] = useState(false);
  const [keptSlips, setKeptSlips] = useState<Set<string>>(() => new Set());
  // The speaker whose voice the library picks, or null for the main voice.
  const [castPickFor, setCastPickFor] = useState<string | null>(null);
  /** The script as the synced dub has it (lines removed in Edit timing left out, its times), or every cue. */
  const [scriptScope, setScriptScopeState] = useState<ScriptScope>(() => {
    try {
      return localStorage.getItem(SCRIPT_SCOPE_KEY) === 'full' ? 'full' : 'heard';
    } catch {
      return 'heard';
    }
  });
  const setScriptScope = (scope: ScriptScope) => {
    setScriptScopeState(scope);
    try {
      localStorage.setItem(SCRIPT_SCOPE_KEY, scope);
    } catch {}
  };
  const [isVoicePickerOpen, setIsVoicePickerOpen] = useState(false);
  const { favorites: favoriteVoices } = useFavoriteVoices();
  const [reviewFontPx, setReviewFontPx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(REVIEW_FONT_KEY));
      if (saved >= REVIEW_FONT_MIN && saved <= REVIEW_FONT_MAX) return saved;
    } catch {}
    return REVIEW_FONT_DEFAULT;
  });
  useEffect(() => {
    try {
      localStorage.setItem(REVIEW_FONT_KEY, String(reviewFontPx));
    } catch {}
  }, [reviewFontPx]);
  const reviewTextStyle: React.CSSProperties = { fontSize: `${reviewFontPx}px` };
  /** The original sits a step smaller than the dub line, so the dub reads first. */
  const reviewSourceStyle: React.CSSProperties = { fontSize: `${Math.max(REVIEW_FONT_MIN, reviewFontPx - 2)}px` };
  // One line of the dub as a cue row shows it (leading-relaxed, 2 px padding and a border each side): the row's other cells match it.
  const lineBox = Math.round(reviewFontPx * 1.625) + 6;
  /** The cue being worked on: only its row shows counts, the fit meter and the wording buttons. */
  const [openCueId, setOpenCueId] = useState<string | null>(null);
  /** The Tags window (Match the original's pace and pauses), open over Review. */
  const [tagsOpen, setTagsOpen] = useState(false);
  /** Detailed: every row shows its counts and fit, as the list did before. */
  const [reviewDetailed, setReviewDetailedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REVIEW_DETAILS_KEY) === 'detailed';
    } catch {
      return false;
    }
  });
  const setReviewDetailed = (on: boolean) => {
    setReviewDetailedState(on);
    try {
      localStorage.setItem(REVIEW_DETAILS_KEY, on ? 'detailed' : 'simple');
    } catch {}
  };
  /** Stacked cue rows (2026-12-06): speaker left; time, dub line and original under each other. Stacked is the default. */
  const [cuesStacked, setCuesStackedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CUE_ROWS_KEY) !== 'line';
    } catch {
      return true;
    }
  });
  const setCuesStacked = (on: boolean) => {
    setCuesStackedState(on);
    try {
      localStorage.setItem(CUE_ROWS_KEY, on ? 'stacked' : 'line');
    } catch {}
  };
  /** Review's setup windows, opened from the bar above the player. */
  const [reviewWindow, setReviewWindow] = useState<'translation' | 'speakers' | null>(null);
  const stepHeaderSlot = useStepHeaderSlot();
  /** The dub language's name, as the language list shows it. */
  const languageLabel = (() => {
    const hit = languages.find((lang) => (typeof lang === 'string' ? lang : lang.code) === targetLanguage);
    return hit ? (typeof hit === 'string' ? hit : hit.label) : targetLanguage;
  })();
  const [copiedCueId, setCopiedCueId] = useState<string | number | null>(null);
  const [isSrtModalOpen, setIsSrtModalOpen] = useState<boolean>(false);
  /** Export for DaVinci Resolve, from the Dub page's bottom row once the dub is synced. */
  const [davinciOpen, setDavinciOpen] = useState(false);
  // The subtitle preview plays its own audio; the project's playback stops so the two never overlap.
  useEffect(() => {
    if (isSrtModalOpen && isPlaying) onTogglePlay();
  }, [isSrtModalOpen]);
  const [isAlignModalOpen, setIsAlignModalOpen] = useState<boolean>(false);
  /** A script pasted or dropped on the script choice, for the paste window to start from. */
  const [alignHandOff, setAlignHandOff] = useState<ScriptHandOff | null>(null);
  /** Dub step: the player's lanes are the Edit timing timeline. */
  const [editingTiming, setEditingTiming] = useState(false);
  /** The dub line picked on Edit timing's lanes, shown in the line card under them. */
  const [timingPickedKey, setTimingPickedKey] = useState<string | null>(null);
  /** Video edit: the video, Edit timing and the captions in one window. It holds Edit timing open while it is. */
  const [videoEditOpen, setVideoEditOpen] = useState(false);
  /** Export MP4, over Video edit. */
  const [videoExportOpen, setVideoExportOpen] = useState(false);
  /** A local video to watch the dub against; it is only looked at, never part of the project. */
  const reviewVideo = useProjectReviewVideo(activeJob?.id, activeJob?.file);
  // After the transcript's Edit is saved, a short notice with Undo: the transcript screens have no Undo of their own.
  const [transcriptSaved, setTranscriptSaved] = useState(0);
  useEffect(() => {
    setTranscriptSaved(0);
  }, [activeJob?.id]);
  /** Saves the transcript's Edit as one Undo step. */
  const applyTranscriptEdit = onApplyTranscriptSegments
    ? (next: AudioSegment[]) => {
        onApplyTranscriptSegments(next, 'Edit transcript');
        setTranscriptSaved(Date.now());
      }
    : undefined;
  useEffect(() => {
    if (!transcriptSaved) return;
    const timer = window.setTimeout(() => setTranscriptSaved(0), 10000);
    return () => window.clearTimeout(timer);
  }, [transcriptSaved]);
  /**
   * The video's window is open on the Dub page. It never opens by itself when a
   * project opens: only Add video or Show video opens it. Leaving the Dub page
   * and coming back opens it again; ✕, or closing or switching the project, shuts it.
   */
  const [reviewVideoShown, setReviewVideoShown] = useState(false);
  useEffect(() => setReviewVideoShown(false), [activeJob?.id]);
  /** Dub step, once synced: the Voice and delivery window, from the Voice button on the player's row. */
  const [voiceOpen, setVoiceOpen] = useState(false);
  /** The line whose retake window is open: from Edit timing, or from the line picked in the synced player. */
  const [timingTakesKey, setTimingTakesKey] = useState<string | null>(null);
  const [timingTakesPhrase, setTimingTakesPhrase] = useState<{ from: number; to: number } | null>(null);
  /** The Alt + drag copy of that line being retaken on its own, or null for the line itself. */
  const [timingTakesCopy, setTimingTakesCopy] = useState<string | null>(null);
  /** The retake window holds edited words not yet voiced. */
  const [timingTakesDirty, setTimingTakesDirty] = useState(false);
  useEffect(() => {
    if (!editingTiming) setTimingTakesKey(null);
    // Edit timing closing (Done, a new sync) closes Video edit with it.
    if (!editingTiming) {
      setVideoEditOpen(false);
      setVideoExportOpen(false);
    }
  }, [editingTiming]);
  // Another project, or leaving the Dub step, closes it too.
  useEffect(() => {
    setVideoEditOpen(false);
    setVideoExportOpen(false);
  }, [activeJob?.id, activeStep]);
  const [srtOptions, setSrtOptions] = useState<SrtOptions>(() => loadSrtOptions());
  /** The language and timing last chosen in Export subtitles, shown on the Export subtitles button. */
  const [subtitleChoice, setSubtitleChoice] = useState<SubtitleExportChoice>(loadSubtitleExportChoice);
  const [exportSuccessMessage, setExportSuccessMessage] = useState<string | null>(null);
  // Offered in the toast right after a pasted script replaces every cue.
  const [toastUndo, setToastUndo] = useState<(() => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scriptScrollRef = useRef<HTMLDivElement>(null);

  // Pagination State for Long Scripts (30m to 1h) compatibility
  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = 35; // Ideal density for buttery smooth React rendering and DOM performance

  // Reset page to 1 when search or filter options change
  // The voice's own ElevenLabs settings: what a dub uses until a slider is moved.
  const [voiceOwnSettings, setVoiceOwnSettings] = useState<ElevenLabsVoiceSettings | null>(null);
  const showVoiceSliders = voiceEngine === 'elevenlabs' && Boolean(onElVoiceSettingsChange);
  useEffect(() => {
    setVoiceOwnSettings(null);
    if (!showVoiceSliders || !elVoiceId) return;
    let cancelled = false;
    getVoiceSettings(elApiKey, elVoiceId)
      .then((settings) => {
        if (!cancelled) setVoiceOwnSettings(settings);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showVoiceSliders, elApiKey, elVoiceId]);
  const shownVoiceSettings: ElevenLabsVoiceSettings = {
    ...DEFAULT_VOICE_SETTINGS,
    ...(elVoiceSettings || voiceOwnSettings || {}),
  };
  // The settings a speaker can have of their own in the Cast, each starting at the main voice's.
  const ownSettingControls: OwnSettingControl[] =
    voiceEngine === 'cartesia'
      ? [
          {
            key: 'speed',
            label: 'Speed',
            main: cartesiaVoice?.speed ?? 1,
            min: MIN_CARTESIA_SPEED,
            max: MAX_CARTESIA_SPEED,
            step: 0.01,
            format: (v) => `${v.toFixed(2)}×`,
            ...(!cartesiaTakesControls(cartesiaModelId) && { ignored: 'This Cartesia model ignores speed. Pick a Sonic 3 model to use it.' }),
          },
        ]
      : [
          {
            key: 'speed',
            label: 'Speed',
            main: shownVoiceSettings.speed ?? 1,
            min: MIN_VOICE_SPEED,
            max: MAX_VOICE_SPEED,
            step: 0.01,
            format: (v) => `${v.toFixed(2)}×`,
            ...(!modelTakesSpeed(elModelId || '') && { ignored: 'This model ignores speed (Eleven v3 and v4 set their pace themselves).' }),
          },
          { key: 'stability', label: 'Stability', main: shownVoiceSettings.stability, min: 0, max: 1, step: 0.01, format: (v) => v.toFixed(2) },
          { key: 'style', label: 'Style', main: shownVoiceSettings.style ?? 0, min: 0, max: 1, step: 0.01, format: (v) => v.toFixed(2) },
        ];
  const genderMatters = speakerGenderMatters(targetLanguage);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, pacingFilter, reviewMode]);

  // All cues change in one write: onUpdateSegment in a loop would keep only
  // the last cue, since every call starts from the same render's segments.
  const handleApplyAlignedSegments = (alignedItems: { id: string | number; textTarget: string }[]) => {
    if (!segments || segments.length === 0) return;
    const before = new Map(segments.map((seg) => [String(seg.id), { textTarget: seg.textTarget, targetText: seg.targetText }]));
    const byId = new Map(alignedItems.map((item) => [String(item.id), item.textTarget]));
    const sourceBefore: TargetSource = activeJob?.targetSource ?? 'translated';
    onReplaceSegments(
      segments.map((seg) => {
        const text = byId.get(String(seg.id));
        return text === undefined ? seg : { ...seg, textTarget: text, targetText: text };
      })
    );
    onTargetSourceChange?.('custom');

    if (toastTimer.current) clearTimeout(toastTimer.current);
    setExportSuccessMessage(`Your script is now in ${alignedItems.length} ${alignedItems.length === 1 ? 'cue' : 'cues'}`);
    setToastUndo(() => () => {
      // Only the text goes back; anything else changed since then stays.
      onReplaceSegments(
        latestSegments.current.map((seg) => {
          const previous = before.get(String(seg.id));
          return previous ? { ...seg, ...previous } : seg;
        })
      );
      // A transcript that was waiting for its script waits again.
      onTargetSourceChange?.(sourceBefore);
      setToastUndo(null);
      setExportSuccessMessage('The cues have their previous lines back');
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setExportSuccessMessage(null), 3000);
    });
    toastTimer.current = setTimeout(() => {
      setExportSuccessMessage(null);
      setToastUndo(null);
    }, 10000);
  };

  // The Script view saves a passage's lines together; onUpdateSegment in a loop would keep only the last one.
  const handleUpdateLines = (lines: { id: string | number; text: string }[]) => {
    const byId = new Map(lines.map((l) => [String(l.id), l.text]));
    onReplaceSegments(
      latestSegments.current.map((seg) => {
        const text = byId.get(String(seg.id));
        return text === undefined ? seg : { ...seg, textTarget: text, targetText: text };
      })
    );
  };

  const scrollToTop = () => {
    if (scriptScrollRef.current) {
      scriptScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const scrollToBottom = () => {
    if (scriptScrollRef.current) {
      scriptScrollRef.current.scrollTo({
        top: scriptScrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  };

  // Pinned to the bottom of the cue list, so paging is in reach however far down a long page is scrolled.
  const renderPaginationControls = (inset = '') => {
    if (totalPages <= 1) return null;
    return (
      <div className={`sticky bottom-0 z-20 py-2 bg-slate-900/95 backdrop-blur-sm ${inset}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 px-3 bg-slate-950 rounded-xl border border-edge text-[11px] shadow-md">
        <div className="text-slate-400 font-medium">
          Cues <span className="text-indigo-400 font-bold">{(currentPage - 1) * itemsPerPage + 1} - {Math.min(filteredSegments.length, currentPage * itemsPerPage)}</span> of <span className="text-white font-bold">{filteredSegments.length}</span>
        </div>
        
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={currentPage === 1}
            onClick={() => goToPage(1)}
            className="p-1 rounded-lg border border-edge text-slate-400 hover:text-white hover:bg-slate-900 disabled:opacity-20 disabled:pointer-events-none transition-all cursor-default"
            title="First Page"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          
          <button
            type="button"
            disabled={currentPage === 1}
            onClick={() => goToPage(currentPage - 1)}
            className="px-2 py-1 rounded-lg border border-edge text-slate-300 hover:text-white hover:bg-slate-900 disabled:opacity-20 disabled:pointer-events-none transition-all flex items-center gap-1 font-semibold cursor-default"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Previous</span>
          </button>
          
          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-slate-900 border border-edge font-medium">
            <span className="text-slate-400">Page</span>
            <input
              type="number"
              min={1}
              max={totalPages}
              value={currentPage}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (val >= 1 && val <= totalPages) {
                  goToPage(val);
                }
              }}
              className="w-8 bg-slate-950 border border-edge text-center rounded text-white font-bold text-xs focus:outline-none focus:border-indigo-500 py-0.5"
            />
            <span className="text-slate-500">of {totalPages}</span>
          </div>
          
          <button
            type="button"
            disabled={currentPage === totalPages}
            onClick={() => goToPage(currentPage + 1)}
            className="px-2 py-1 rounded-lg border border-edge text-slate-300 hover:text-white hover:bg-slate-900 disabled:opacity-20 disabled:pointer-events-none transition-all flex items-center gap-1 font-semibold cursor-default"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          
          <button
            type="button"
            disabled={currentPage === totalPages}
            onClick={() => goToPage(totalPages)}
            className="p-1 rounded-lg border border-edge text-slate-400 hover:text-white hover:bg-slate-900 disabled:opacity-20 disabled:pointer-events-none transition-all cursor-default"
            title="Last Page"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      </div>
    );
  };

  // The header shows and switches steps, so the step lives in App.
  const setStepOverride = onStepChange;
  // The Dub step's sync settings, shared by its rail and the "Sync again" in its results.
  const [syncOptions, setSyncOptions] = useSyncOptions(activeJob?.id, activeJob?.syncOptions, onSyncOptionsChange);
  // What Sync's own Fit to this video did on the last press, for this project only (AutoFitPanel).
  const [autoFit, setAutoFit] = useState<{
    jobId: string;
    outcome: AutoFitOutcome;
    undone?: boolean;
    groupingUsed?: boolean;
    hidden?: boolean;
    /** The report from before the press, so the sync's own report is told from it. */
    reportBefore?: unknown;
    /** The sync's report has been read for what it changed after voicing. */
    merged?: boolean;
  } | null>(null);
  const [autoFitting, setAutoFitting] = useState(false);
  const hasSegments = Boolean(activeJob && activeJob.segments.length > 0);

  const getSourceText = (seg: AudioSegment) => seg.textSource || seg.originalText || '';
  const getTargetText = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
  // The phonetic switch in Review's More menu names the dub's script; none where it has no phonetic typing.
  const phoneticName = findIndicLanguageConfig(targetLanguage)?.nativeName;
  // Save script…, from Review's More menu: the same window as the Dub step's Script button.
  const [saveScriptOpen, setSaveScriptOpen] = useState(false);

  const formatSeconds = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 10);
    return `${m}:${s < 10 ? '0' : ''}${s}.${ms}`;
  };
  /** A stacked cue's start or end, to the hundredth: 0:01.60. */
  const cueClock = (sec: number) => {
    const cs = Math.round(Math.max(0, sec) * 100);
    const m = Math.floor(cs / 6000);
    const s = Math.floor((cs % 6000) / 100);
    return `${m}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
  };

  const segments = activeJob?.segments || [];
  // Video edit's Screen page: each script line as said and as translated, for its replacements.
  const scriptPairs = useMemo<ScriptPair[]>(
    () =>
      segments.map((seg, n) => ({
        line: n + 1,
        source: seg.textSource ?? '',
        target: seg.textTarget ?? '',
        start: seg.startTime,
        end: seg.endTime,
      })),
    [segments]
  );
  /** The Screen page's replacements, for DaVinci: a still each on a track over the clips. */
  const davinciStills = useMemo(() => (activeJob ? screenStills(activeJob.videoTexts, projectFileStem(activeJob)) : []), [activeJob]);

  // Several speakers: who they are, labels that look like slips, and where two talk at once.
  const speakers = useMemo(() => listSpeakers(segments), [segments]);
  const multiSpeaker = useMemo(() => isMultiSpeaker(segments), [segments]);
  /*
   * Natural and Expressive need every voice that speaks on a model that takes
   * tags: the main voice's engine, and with several speakers each voice of
   * their own (a Cartesia voice reads on the Cartesia model, any other on the
   * ElevenLabs one).
   */
  const takesTagsOn = (cartesia: boolean) => (cartesia ? cartesiaTakesControls(cartesiaModelId) : Boolean(elModelId && performsAudioTags(elModelId)));
  const castVoiceIds = multiSpeaker ? Object.values(activeJob?.cast || {}).map((each) => each?.voiceId).filter((id): id is string => Boolean(id)) : [];
  const takesCues = takesTagsOn(voiceEngine === 'cartesia') && castVoiceIds.every((id) => takesTagsOn(isCartesiaVoice(id)));
  const notTagged = multiSpeaker
    ? "Natural and Expressive need every speaker's voice on Eleven v3 or v4 (or Sonic 3 for a Cartesia voice)."
    : voiceEngine === 'cartesia'
      ? 'Natural and Expressive need a Sonic 3 model.'
      : 'Natural and Expressive need Eleven v3 or v4.';
  const speakerColorOf = useMemo(() => new Map(speakers.map((sp) => [sp.name, sp.color])), [speakers]);
  // Sync settings from the header's menu: the Dub step's rail opens its own window, with Fit and Sync; any other step opens it on its own.
  const onDubStep = activeStep === 3 && Boolean(activeJob);
  const [syncSettingsAlone, setSyncSettingsAlone] = useState(false);
  const seenSyncSettingsRequest = useRef(syncSettingsRequest);
  useEffect(() => {
    if (syncSettingsRequest === seenSyncSettingsRequest.current) return;
    seenSyncSettingsRequest.current = syncSettingsRequest;
    if (!onDubStep) setSyncSettingsAlone(true);
  }, [syncSettingsRequest, onDubStep]);
  // All sync settings on the Dub settings card: opens the same window as the header's menu.
  const [cardSettingsRequest, setCardSettingsRequest] = useState(0);
  // The Dub settings window: from the settings button beside Dub & sync, on Review and on the Dub step.
  const [dubSettingsOpen, setDubSettingsOpen] = useState(false);
  const speakerSlips = useMemo(() => {
    if (!multiSpeaker) return new Map<string, SpeakerSlip>();
    const slips = likelySlips(segments);
    for (const id of keptSlips) slips.delete(id);
    return slips;
  }, [segments, multiSpeaker, keptSlips]);
  const voiceReading = useVoiceMatches(activeJob?.audioBuffer, segments, multiSpeaker && activeStep === 2);
  const voiceMatches = voiceReading.matches;
  /** Cues that sound like another speaker, by cue id: who they sound like and how well they fit their own label. */
  const voiceFlags = useMemo(() => {
    const flags = new Map<string, { match: number; suggested: string }>();
    const names = new Set(segments.map(speakerOf));
    for (const seg of segments) {
      const id = String(seg.id);
      const found = voiceReading.cues.get(id);
      if (found?.suggested && names.has(found.suggested) && found.suggested !== speakerOf(seg) && !keptSlips.has(id)) {
        flags.set(id, { match: found.match, suggested: found.suggested });
      }
    }
    return flags;
  }, [segments, voiceReading.cues, keptSlips]);
  const [voiceOnly, setVoiceOnly] = useState(false);
  useEffect(() => {
    if (voiceFlags.size === 0) setVoiceOnly(false);
  }, [voiceFlags.size]);
  // Ticked cues, to hand to one speaker at once. Shift-click ticks everything between two cues.
  const [selectedCues, setSelectedCues] = useState<Set<string>>(() => new Set());
  const lastTicked = useRef<string | null>(null);
  useEffect(() => setSelectedCues(new Set()), [activeJob?.id]);
  useEffect(() => {
    // A cue that was split, joined or removed is no longer ticked.
    setSelectedCues((prev) => {
      const live = new Set(segments.map((s) => String(s.id)));
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [segments]);
  const assignSpeaker = useCallback(
    (ids: Set<string>, speaker: string) => {
      if (ids.size === 0) return;
      onReplaceSegments(latestSegments.current.map((seg) => (ids.has(String(seg.id)) && speakerOf(seg) !== speaker ? { ...seg, speaker } : seg)));
    },
    [onReplaceSegments]
  );
  /** Plays a speaker's longest cue, so a suggested merge can be heard first. */
  const hearSpeaker = useCallback(
    (name: string) => {
      const cue = segments.filter((seg) => speakerOf(seg) === name).sort((a, b) => b.endTime - b.startTime - (a.endTime - a.startTime))[0];
      if (cue) onPlaySegmentSolo(cue);
    },
    [segments, onPlaySegmentSolo]
  );
  // "Man or woman?": what the model heard in each speaker's voice, a suggestion only.
  const [heardVoices, setHeardVoices] = useState<Record<string, HeardState>>({});
  const listenAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    setHeardVoices({});
    listenAbort.current?.abort();
  }, [activeJob?.id]);
  useEffect(() => () => listenAbort.current?.abort(), []);
  const listenToSpeakers = useCallback(
    async (names: string[]) => {
      const buffer = activeJob?.audioBuffer;
      if (!buffer || names.length === 0) return;
      listenAbort.current?.abort();
      const controller = new AbortController();
      listenAbort.current = controller;
      setHeardVoices((prev) => ({ ...prev, ...Object.fromEntries(names.map((n) => [n, { state: 'listening' } as HeardState])) }));
      const queue = [...names];
      const worker = async () => {
        for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
          const speaker = name;
          let result: HeardState;
          try {
            const heard = await hearSpeakerVoice(buffer, latestSegments.current, speaker, controller.signal);
            result = heard ? { state: 'heard', ...heard } : { state: 'short' };
          } catch (err) {
            if (controller.signal.aborted) return;
            result = { state: 'failed', message: err instanceof Error ? err.message : String(err) };
          }
          if (controller.signal.aborted) return;
          setHeardVoices((prev) => ({ ...prev, [speaker]: result }));
        }
      };
      // A few speakers at a time: quick, without a burst of calls on a big cast.
      await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
    },
    [activeJob?.audioBuffer]
  );
  const speakerOverlaps = useMemo(() => (multiSpeaker ? overlapsBefore(segments) : new Map<string, { speaker: string; seconds: number }>()), [segments, multiSpeaker]);
  const overlapIds = useMemo(() => new Set(speakerOverlaps.keys()), [speakerOverlaps]);
  const speakerByName = useMemo(() => new Map(speakers.map((s) => [s.name, s])), [speakers]);
  // What a speaker split off from another is called: the first free "Speaker N".
  const nextSpeakerName = useMemo(() => newSpeakerName(segments), [segments]);
  // Who says a line can always be changed: ElevenLabs may hear alike voices as one (no Speakers setting since 2026-12-10).
  const speakersEditable = true;

  // Source & voice: whose voice the library picks, the main voice (null) or one speaker's.
  const [setupPickFor, setSetupPickFor] = useState<string | null>(null);
  // The voice list open under a voice button: the main voice's (null) or a speaker's.
  const [voicePop, setVoicePop] = useState<{ speaker: string | null; anchor: HTMLElement } | null>(null);
  const pickFor = multiSpeaker && setupPickFor && speakerByName.has(setupPickFor) ? setupPickFor : null;
  // The file's wave in each speaker's colour; with a speaker picked, the others fade.
  const setupWaveSpans = useMemo(() => {
    if (!multiSpeaker) return undefined;
    return segments.map((seg) => {
      const s = speakerByName.get(speakerOf(seg));
      const color = s?.color || SPEAKER_COLORS[0];
      return { from: seg.startTime, to: seg.endTime, color: pickFor && s?.name !== pickFor ? `${color}40` : color };
    });
  }, [multiSpeaker, segments, speakerByName, pickFor]);
  // Listed first in the voice library: the main voice and every speaker's own.
  const setupPinnedVoices = useMemo(
    () => [...new Set([elVoiceId, ...Object.values(activeJob?.cast || {}).map((c) => c.voiceId)].filter(Boolean))],
    [elVoiceId, activeJob?.cast],
  );
  const cueIndexById = useMemo(() => new Map(segments.map((seg, i) => [String(seg.id), i])), [segments]);
  // A filter on a speaker who was renamed or merged away no longer applies.
  useEffect(() => {
    setSpeakerFilter((filter) => {
      const next = filter.filter((name) => speakerByName.has(name));
      return next.length === filter.length ? filter : next;
    });
    if (speakerSlips.size === 0) setSlipsOnly(false);
  }, [speakerByName, speakerSlips.size]);
  const latestSegments = useRef(segments);
  latestSegments.current = segments;
  const transcribed = hasTranscript(segments);
  // Transcribed, but translate-or-your-script has not been chosen yet.
  const awaitingScript = activeJob?.targetSource === 'pending';
  /**
   * Review's video, docked right of the line list (Mock C): shown until
   * hidden; Show video (or Add video) brings it back. Kept per computer. A
   * project with only sound gets the same box, with a place to drop a video
   * (Mock A, 2026-12-07).
   */
  const [reviewVideoDocked, setReviewVideoDocked] = useState(() => {
    try {
      return localStorage.getItem('dhvani.reviewVideoDock.v1') !== '0';
    } catch {
      return true;
    }
  });
  /** Loop the current cue: one switch for the player at the bottom and the video's controls. */
  const [reviewLoop, setReviewLoop] = useState(false);
  /** The end of the list toolbar: Split, Undo, History and the Timeline switch come here while the video holds play (Mock A, 2026-12-02). */
  const [reviewToolsSlot, setReviewToolsSlot] = useState<HTMLDivElement | null>(null);
  /** Split, Undo, Redo and History, in Review's ⋯ (2026-12-07). */
  const [reviewEditSlot, setReviewEditSlot] = useState<HTMLDivElement | null>(null);
  /** Review's video is docked beside the list: play, loop and the playing line are on it, not on the player. */
  const reviewPlayOnVideo = activeStep === 2 && !awaitingScript && reviewVideoDocked;
  const dockReviewVideo = (on: boolean) => {
    setReviewVideoDocked(on);
    try {
      localStorage.setItem('dhvani.reviewVideoDock.v1', on ? '1' : '0');
    } catch {
      /* this session only */
    }
  };
  /**
   * On a wide window Review fills the window and no more: the list and the
   * video take what the player at the bottom leaves, so the page never scrolls
   * and the player is always in reach. Measured from where the step starts.
   */
  const reviewFitRef = useRef<HTMLDivElement>(null);
  const [reviewFitHeight, setReviewFitHeight] = useState<number | null>(null);
  useEffect(() => {
    if (activeStep !== 2 || awaitingScript) return setReviewFitHeight(null);
    const measure = () => {
      const el = reviewFitRef.current;
      if (!el || window.innerWidth < 1024) return setReviewFitHeight(null);
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The page's own padding under the step stays, so the window has nothing left to scroll.
      const main = el.closest('main');
      const below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16;
      setReviewFitHeight(Math.max(600, Math.floor(window.innerHeight - top - below)));
    };
    measure();
    // Banners above the step come and go: the room is measured again whenever the page changes size.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [activeStep, awaitingScript]);
  const scriptIsCustom = activeJob?.targetSource === 'custom';

  const retranslateFromReview = (mode: TranslationMode) => {
    if (!onRetranslateSegments || isTranslatingLanguage || segments.length === 0) return;
    if (
      scriptIsCustom &&
      !window.confirm(
        `Replace your script with an automatic ${targetLanguage} translation? This uses translation credits. You can paste your script again afterwards.`
      )
    ) {
      return;
    }
    setReviewWindow(null);
    void onRetranslateSegments(customPrompt || '', { fast: mode === 'fast', natural: mode === 'natural' }).catch(() => {
      // The failure is shown in the job's warning banner.
    });
  };

  /*
   * The sync preview: Review's line fit and suggestions, and the Dub step's
   * before the first sync. The voice's speaking rate comes from the last sync
   * (each line's characters over the seconds its words took), else from a dub
   * made before Dub and Sync were one step, else a typical rate, and each
   * place says which.
   */
  const dubSpeechSeconds = useMemo(
    () => (activeJob?.synthAudioBuffer ? measureSpeechSeconds(activeJob.synthAudioBuffer) : 0),
    [activeJob?.synthAudioBuffer]
  );
  const scriptCharacters = useMemo(() => scriptCharacterCount(segments), [segments]);
  // Counted when the dub was made, so editing lines afterwards doesn't shift the rate. Older dubs didn't save it.
  const rateCharacters = activeJob?.dubScriptCharacters ?? scriptCharacters;
  const syncRate = useMemo(() => syncedSpeakingRate(activeJob?.syncReport), [activeJob?.syncReport]);
  // How much the last sync closed its lines up once placed: the preview judges each line at that length.
  const placedShare = useMemo(() => {
    const share = syncedPlacedShare(activeJob?.syncReport);
    // Rounded, as the rate is, so it refetches the preview only when it really moves.
    return share === null ? undefined : Math.round(share * 100) / 100;
  }, [activeJob?.syncReport]);
  const fitSpeakerRates = useMemo(() => syncedSpeakerRates(activeJob?.syncReport,
    Object.fromEntries(Object.entries(activeJob?.cast || {}).map(([speaker, voice]) => [speaker, voice.voiceId])), elVoiceId, targetLanguage),
    [activeJob?.syncReport, activeJob?.cast, elVoiceId, targetLanguage]);
  const measuredRate = syncRate ?? (activeJob?.synthesizedAudioUrl ? speakingRate(rateCharacters, dubSpeechSeconds) : null);
  // Before the first sync: the voice's own rate, from the sample it read when it was picked.
  const sampleRate = voiceRate?.rate ?? null;
  const rateBasis: RateBasis = measuredRate !== null ? 'sync' : sampleRate ? 'sample' : 'typical';
  // Rounded so small script edits don't move every estimate and refetch the preview.
  const previewRate = Math.round((measuredRate ?? sampleRate?.charsPerSecond ?? TYPICAL_CHARS_PER_SECOND) * 10) / 10;
  /*
   * With several speakers, each speaker whose voice speaks at a rate of its
   * own: from the last sync's lines of that voice when there are enough,
   * else from the sample read of their own voice. Everyone else is estimated
   * at the rate above.
   */
  const speakerRateTable = useMemo(() => {
    const table: Record<string, { charsPerSecond: number; syllablesPerSecond: number; sample: boolean }> = {};
    if (!multiSpeaker) return table;
    for (const { name } of speakers) {
      const synced = fitSpeakerRates[name];
      if (synced && synced.lines >= MIN_SPEAKER_SYNC_LINES && synced.charsPerSecond > 0) {
        const texts = segments.filter((seg) => (seg.speaker || 'Speaker') === name).map(getTargetText);
        table[name] = { charsPerSecond: synced.charsPerSecond, syllablesPerSecond: syllableRate(texts, synced.charsPerSecond), sample: false };
        continue;
      }
      const own = speakerVoiceRates?.[name]?.rate;
      if (own) table[name] = { charsPerSecond: own.charsPerSecond, syllablesPerSecond: own.syllablesPerSecond, sample: true };
    }
    return table;
  }, [multiSpeaker, speakers, fitSpeakerRates, speakerVoiceRates, segments]);
  // Fit to this video: a speaker's sync rate when there is one, else the sample read of their own voice.
  const fitRates = useMemo<SpeakerFitRates>(
    () =>
      multiSpeaker
        ? Object.fromEntries(
            Object.entries(speakerRateTable).map(([name, rate]) => [name, rate.sample ? { charsPerSecond: rate.charsPerSecond, lines: 0, sample: true } : fitSpeakerRates[name]])
          )
        : fitSpeakerRates,
    [multiSpeaker, speakerRateTable, fitSpeakerRates]
  );
  const previewSpeakerRates = useMemo(
    () => Object.fromEntries(Object.entries(speakerRateTable).map(([name, rate]) => [name, Math.round(rate.charsPerSecond * 10) / 10])),
    [speakerRateTable]
  );
  // What Fit to this video measures from: the Fit card in Sync settings and Sync's own fit read the same.
  const fitSource = useMemo(
    () => ({
      segments,
      charsPerSecond: multiSpeaker ? TYPICAL_CHARS_PER_SECOND : previewRate,
      rateMeasured: !multiSpeaker && rateBasis !== 'typical',
      rateSample: !multiSpeaker && rateBasis === 'sample',
      speakerRates: fitRates,
    }),
    [segments, multiSpeaker, previewRate, rateBasis, fitRates]
  );
  /**
   * Sync, as pressed: Fit to this video first (unless turned off), then the
   * sync with what it settled on. The fit is arithmetic on the cues on the
   * local backend: no voice and no credit (services/syncAutoFit.ts).
   */
  const syncWithFit = async (base: SyncOptions, go: (options: SyncOptions) => void, { fresh = false } = {}) => {
    const job = activeJob;
    if (!job || autoFitting) return;
    if (base.fitOnSync === false) {
      setAutoFit(null);
      return go(base);
    }
    setAutoFitting(true);
    let result: Awaited<ReturnType<typeof autoFitForSync>> = null;
    let refit: SyncOptions['refit'] = null;
    try {
      const { segments: _cues, ...source } = fitSource;
      result = await autoFitForSync({
        options: base,
        segments,
        source,
        // Lines voiced by a sync before: their grouping stays, or a sync would voice them again.
        voicedBefore: Boolean(job.syncReport || job.syncBank || job.syncedAudioUrl),
        fresh,
        fit: (body) => fitJoinSettings(body),
        preview: (join) =>
          previewSync({
            segments,
            precision: base.precision,
            join,
            charsPerSecond: previewRate,
            speakerRates: previewSpeakerRates,
            placedShare,
            sourceDuration: job.audioBuffer?.duration || 0,
          }),
      });
      // Once the lines are voiced, Sync measures how long they really run and may swap these settings (syncRefit.js).
      if (result) refit = await refitRequestFor(result.options, { segments, source, fit: (body) => fitJoinSettings(body) });
    } finally {
      setAutoFitting(false);
    }
    if (!result) return go(base);
    setAutoFit({ jobId: job.id, outcome: result.outcome, reportBefore: job.syncReport ?? null });
    const next = result.options;
    if (next !== base) setSyncOptions((o) => ({ ...o, preset: next.preset, join: next.join, fitted: next.fitted, fitUndone: next.fitUndone }));
    // Sent with this Sync only, never kept with the settings.
    go(refit ? { ...next, refit } : next);
  };
  // The sync's report: what Sync changed once the lines were voiced joins the What changed panel, once.
  useEffect(() => {
    const report = activeJob?.syncReport;
    if (!autoFit || autoFit.merged || autoFit.jobId !== activeJob?.id || isSyncing || !report || report === autoFit.reportBefore) return;
    setAutoFit({ ...autoFit, outcome: withRefit(autoFit.outcome, report), merged: true });
  }, [autoFit, activeJob?.id, activeJob?.syncReport, isSyncing]);
  const hasSyncReport = Boolean(activeJob?.syncedAudioUrl && activeJob?.syncReport);
  // Dub & sync on the Dub step: the progress page while it runs, then its result until Open the dub.
  // Sync's own fit runs first, before the dub starts: the progress page shows from the press, not after it.
  const dubRunning = isSyncing || autoFitting;
  const syncRun = useSyncRun(dubRunning, syncProgress, syncWaitingFor ?? null, syncExpressionNote);
  // Leaving the Dub step or the project drops the result: it is for the moment after.
  const turbo = useTurbo();
  const syncPage = useSyncPageView(dubRunning, activeJob?.id ?? null, hasSyncReport ? activeJob?.syncReport ?? null : null, activeStep === 3 || turbo);
  // Before the first dub the Dub step shows only Dub & sync's progress. Left empty, as when a dub stops
  // before it is made, it hands back to Review; the pause covers the moment between the fit and the dub.
  const emptyDubStep = activeStep === 3 && !hasSyncReport && !syncPage.show;
  useEffect(() => {
    if (!emptyDubStep) return;
    const timer = window.setTimeout(() => setStepOverride(2), 1500);
    return () => window.clearTimeout(timer);
    // setStepOverride is the parent's step change, steady for this purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyDubStep]);
  /*
   * The second track is the synced dub once there is one (App picks the same
   * file), else a dub made before Dub and Sync were one step.
   */
  const onSyncedTrack = hasSyncReport;
  /** The cues where Sync placed them, for subtitles that match the synced dub. */
  const syncedCues = useMemo(
    () => (hasSyncReport && activeJob?.syncReport ? syncedSegments(segments, activeJob.syncReport) : undefined),
    [hasSyncReport, activeJob?.syncReport, segments]
  );
  /** Cues the synced dub no longer says: their whole line was removed or muted in Edit timing. */
  const removedCueIds = useMemo(() => {
    const ids = new Set<string>();
    if (!hasSyncReport) return ids;
    for (const unit of activeJob?.syncReport?.units || []) {
      if (unit.placedStart === null || unit.placedEnd === null) for (const id of unit.cueIds) ids.add(String(id));
    }
    return ids;
  }, [hasSyncReport, activeJob?.syncReport]);
  /** A speaker's colour, for the DaVinci export's lanes. */
  const davinciColorOf = useCallback((name: string) => speakers.find((sp) => sp.name === name)?.color, [speakers]);
  /** The subtitles timed to the synced dub, for the DaVinci export: the hand-edited list if there is one. */
  const buildDavinciSrt = useCallback((): string | null => {
    const edit = activeJob?.subtitleEdits?.[subtitleEditKey('target', 'synced')];
    if (edit) return editedSrt(cuesForExport(edit.cues, srtOptions.includePunctuation !== false, frameTiming(srtOptions))) || null;
    if (!syncedCues?.length) return null;
    const cues = buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options: srtOptions });
    return cues.length ? generateSrtContent(cues, srtOptions) : null;
  }, [activeJob?.subtitleEdits, syncedCues, segments, srtOptions]);
  /*
   * Video edit's captions: the subtitles timed to the synced dub, the same
   * list Export subtitles edits and the DaVinci export reads. Until the first
   * edit there, they are the automatic cuts; the first edit starts the list.
   */
  const captionEditKey = subtitleEditKey('target', 'synced');
  const captionEdit = activeJob?.subtitleEdits?.[captionEditKey] ?? null;
  const videoEditAuto = useMemo(() => {
    if (!videoEditOpen || !syncedCues?.length) return { srt: '', words: [] as ReturnType<typeof measuredSubtitleWords> };
    const cues = buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options: srtOptions });
    return { srt: cues.length ? generateSrtContent(cues, srtOptions) : '', words: measuredSubtitleWords(cues, srtOptions) };
  }, [videoEditOpen, syncedCues, segments, srtOptions]);
  /** How the captions look, and the dub's measured words for lighting the word being said (measured only while that is on). */
  const captionStyle = useMemo(() => normalizeCaptionStyle(activeJob?.captionStyle), [activeJob?.captionStyle]);
  /** How the MP4 mixes its sound, set in Video edit's Mix tab. */
  const videoMix = useMemo(() => normalizeVideoMix(activeJob?.videoMix), [activeJob?.videoMix]);
  /** Video edit's own text over the picture. */
  const videoTexts = useMemo(() => normalizeTextItems(activeJob?.videoTexts), [activeJob?.videoTexts]);
  /** Video edit's Frame: the MP4's shape and its window. */
  const videoFrame = useMemo(() => normalizeFrame(activeJob?.videoFrame), [activeJob?.videoFrame]);
  /** Video edit's Looks: colour grades on the Look lane. */
  const videoLooks = useMemo(() => normalizeLooks(activeJob?.videoLooks), [activeJob?.videoLooks]);
  /** Video edit's V1 Transform. */
  const videoTransform = useMemo(() => mainTransform(activeJob?.videoTransform), [activeJob?.videoTransform]);
  const videoTransformKeys = useMemo(() => mainKeys(activeJob?.videoTransform), [activeJob?.videoTransform]);
  const captionTiming = useDubWordTimings(activeJob?.syncedAudioUrl, syncedCues ?? [], videoEditOpen && needsSaying(captionStyle));
  const videoEditSaidWords = useMemo(() => {
    if (!videoEditOpen) return [];
    const words = captionTiming.timings && syncedCues?.length
      ? measuredSubtitleWords(
          buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options: srtOptions, dubWordTimings: captionTiming.timings }),
          srtOptions
        )
      : videoEditAuto.words;
    return [...words].sort((a, b) => a.start - b.start);
  }, [videoEditOpen, captionTiming.timings, syncedCues, segments, srtOptions, videoEditAuto.words]);
  const videoEditCaptions = useMemo(
    () => (!videoEditOpen ? [] : captionEdit ? captionEdit.cues : captionsFromSrt(videoEditAuto.srt).map((cue) => ({ ...cue, auto: cue.text }))),
    [videoEditOpen, captionEdit, videoEditAuto.srt]
  );
  /** The dub as a drag in Edit timing has it, while it lasts: the captions go with it frame by frame. */
  const [dragEdits, setDragEdits] = useState<SyncEdits | null>(null);
  const captionLimits = {
    maxChars: Math.max(10, srtOptions.maxCharsPerLine || 25),
    maxLines: Math.max(1, srtOptions.maxLinesPerCue || 1),
    fill: srtOptions.fillLines !== false,
  };
  /** Video edit's captions as shown: where the drag is taking them, else as saved. */
  const shownVideoEditCaptions = useMemo(() => {
    const bank = activeJob?.syncBank;
    if (!dragEdits || !bank || videoEditCaptions.length === 0) return videoEditCaptions;
    try {
      return followDubEdits(videoEditCaptions, bank, activeJob?.syncEdits, dragEdits, captionLimits) ?? videoEditCaptions;
    } catch {
      return videoEditCaptions;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragEdits, videoEditCaptions, activeJob?.syncBank, activeJob?.syncEdits, srtOptions.maxCharsPerLine, srtOptions.maxLinesPerCue, srtOptions.fillLines]);
  /** Saves Video edit's captions as the edited list, or drops it (null) for the automatic cuts again. */
  const saveVideoEditCaptions = (cues: EditedSubtitle[] | null) => {
    if (!onUpdateJobFields) return;
    const next = { ...(activeJob?.subtitleEdits || {}) };
    if (cues) next[captionEditKey] = captionEdit ? { ...captionEdit, cues } : { cues, basis: fingerprint(videoEditAuto.srt) };
    else delete next[captionEditKey];
    onUpdateJobFields({ subtitleEdits: Object.keys(next).length > 0 ? next : null });
  };
  /**
   * Edit timing changed the dub: the captions go with it (services/captionFollow).
   * A hand-edited list always follows; the automatic one follows by itself
   * until a cut or a join changes its shape, which starts the edited list.
   */
  const onTimingEditsChange = (edits: SyncEdits, label: string, tracks?: AudioTrack[]) => {
    if (!onSyncEditsChange) return;
    const list = captionEdit ? captionEdit.cues : videoEditOpen ? videoEditCaptions : null;
    const bank = activeJob?.syncBank;
    let captions: { subtitleEdits: Record<string, SubtitleEdit> | null } | undefined;
    if (list?.length && bank) {
      const next = followDubEdits(list, bank, activeJob?.syncEdits, edits, {
        maxChars: Math.max(10, srtOptions.maxCharsPerLine || 25),
        maxLines: Math.max(1, srtOptions.maxLinesPerCue || 1),
        fill: srtOptions.fillLines !== false,
      });
      if (next && (captionEdit || captionsReshaped(list, next))) {
        const kept = { ...(activeJob?.subtitleEdits || {}) };
        kept[captionEditKey] = captionEdit ? { ...captionEdit, cues: next } : { cues: next, basis: fingerprint(videoEditAuto.srt) };
        captions = { subtitleEdits: kept };
      }
    }
    onSyncEditsChange(edits, label, tracks, captions);
  };
  const scriptFollowsDub = scriptScope === 'heard' && Boolean(syncedCues);
  /** Each cue's start in the synced dub, for the script's times as heard. */
  const syncedStartOf = useMemo(() => new Map((syncedCues || []).map((cue) => [String(cue.id), cue.startTime])), [syncedCues]);
  /*
   * Each track's own clock. The original's cues are the segments. The dub's
   * are where Sync placed them, which is the original's clock; before a sync
   * they are where the lines fall in the dub as voiced, estimated from line
   * lengths over its duration. While the unsynced dub is heard its clock
   * differs from the original's, so cue times are mapped between the two:
   * every playhead, caption, highlight and jump uses the clock being heard.
   */
  const dubBuffer = (onSyncedTrack ? activeJob?.syncedAudioBuffer : activeJob?.synthAudioBuffer) ?? null;
  const dubCues = useMemo(
    () =>
      (onSyncedTrack ? syncedCues : undefined) ??
      (dubBuffer ? adjustSegmentsForDubbedTimeline(segments, dubBuffer.duration) : segments),
    [onSyncedTrack, syncedCues, dubBuffer, segments]
  );
  const hasDubAudio = onSyncedTrack || Boolean(activeJob?.synthesizedAudioUrl);
  const hearingDub = trackMode === 'synth' && hasDubAudio;
  const dubToSource = useMemo(() => timelineMapper(dubCues, segments), [dubCues, segments]);
  const sourceToDub = useMemo(() => timelineMapper(segments, dubCues), [segments, dubCues]);
  const dubClockDiffers = hearingDub && !onSyncedTrack;
  /** A time on the heard clock as a time on the original's. */
  const toSourceClock = useCallback((t: number) => (dubClockDiffers ? dubToSource(t) : t), [dubClockDiffers, dubToSource]);
  /** A time on the original's clock as a time on the heard one. */
  const toHeardClock = useCallback((t: number) => (dubClockDiffers ? sourceToDub(t) : t), [dubClockDiffers, sourceToDub]);
  const sourceClockTime = toSourceClock(currentTime);
  const getSourceLiveTime = useMemo(
    () =>
      getLiveTime
        ? () => {
            const t = getLiveTime();
            return t === null ? null : toSourceClock(t);
          }
        : undefined,
    [getLiveTime, toSourceClock]
  );
  /** Seeks to a time on the original's clock, wherever that is on the heard track. */
  const seekSource = useCallback((t: number) => onSeek(toHeardClock(t)), [onSeek, toHeardClock]);

  /*
    A passage played from the Script view stops at its end, on the original's
    clock. Seeking or playing elsewhere drops the stop, so it never pauses later playback.
  */
  const passageStopRef = useRef<{ start: number; end: number; armedAt: number } | null>(null);
  const sourceClockTimeRef = useRef(sourceClockTime);
  sourceClockTimeRef.current = sourceClockTime;
  const handlePlayPassage = (start: number, end: number) => {
    passageStopRef.current = { start, end, armedAt: performance.now() };
    seekSource(start);
    if (!isPlaying) onTogglePlay();
  };
  useEffect(() => {
    if (!isPlaying) {
      passageStopRef.current = null;
      return;
    }
    let frame = 0;
    const watch = () => {
      const stop = passageStopRef.current;
      // The clock can still read the old place for a moment after the seek.
      if (stop && performance.now() - stop.armedAt > 300) {
        const t = getSourceLiveTime?.() ?? sourceClockTimeRef.current;
        if (t >= stop.end && t < stop.end + 1) {
          passageStopRef.current = null;
          onTogglePlay();
          return;
        }
        if (t < stop.start - 1 || t >= stop.end + 1) passageStopRef.current = null;
      }
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, getSourceLiveTime, onTogglePlay]);
  const heardCues = hearingDub ? dubCues : segments;

  // Split and join by hand, on the original's clock.
  const reviewEditing = activeStep === 2 && Boolean(activeJob) && !awaitingScript;
  const historyLabels = reviewHistoryLabels(activeJob?.reviewHistory);
  const reviewUndo: ReviewUndo = {
    undoLabel: onReviewHistory ? (projectHistory?.labels.undo ?? null) : null,
    redoLabel: onReviewHistory ? (projectHistory?.labels.redo ?? null) : null,
    baseLabel: onReviewHistory ? historyLabels.base : null,
    history: projectHistory,
    undo: () => onReviewHistory?.('undo'),
    redo: () => onReviewHistory?.('redo'),
    backToBase: () => onReviewHistory?.('base'),
  };
  // Ctrl+Z on the Dub step too; Edit timing, while open, has its own keys for the same history.
  // Simple Mode's Check page has the same keys (Mock C).
  const simpleChecking = uiMode === 'simple' && hasSyncReport && Boolean(activeJob) && Boolean(projectHistory);
  // Keep background takes minutes: what it adds goes on the project as it is when it ends.
  const latestSimple = useRef({ job: activeJob, onSyncEditsChange, syncAudio });
  latestSimple.current = { job: activeJob, onSyncEditsChange, syncAudio };
  // And on its Script page, where Enter splits lines.
  const simpleScriptUndo = uiMode === 'simple' && Boolean(activeJob?.simpleRun && !activeJob.simpleRun.scriptOk) && Boolean(projectHistory);
  useReviewUndoKeys(reviewEditing || simpleChecking || simpleScriptUndo || (activeStep === 3 && Boolean(activeJob) && !editingTiming && Boolean(projectHistory)), reviewUndo);
  /**
   * Puts the caret in a cue's dub line once its row is on screen: at its start after an Enter split,
   * at its end when the line is opened to edit it in place.
   */
  const focusCueText = (id: string | number, at: 'start' | 'end' = 'start', tries = 10) => {
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>(`#cue-card-${CSS.escape(String(id))} [data-review-text] textarea`);
      if (!box) {
        if (tries > 0) focusCueText(id, at, tries - 1);
        return;
      }
      box.focus({ preventScroll: true });
      const caret = at === 'end' ? box.value.length : 0;
      box.setSelectionRange(caret, caret);
      scrollWithin(box.closest('[id^="cue-card-"]'), 'nearest');
    });
  };
  const cueEditing = useCueEditing({
    enabled: reviewEditing,
    segments,
    onReplaceSegments,
    getPlayhead: () => getSourceLiveTime?.() ?? sourceClockTime,
    onHear: (start, end) => onPlaySegmentSolo({ id: 'cut', startTime: start, endTime: end, duration: end - start }),
    retranslate: (cues) =>
      retranslateCues(cues, {
        sourceLanguage: activeJob?.detectedLanguage || sourceLanguage || '',
        targetLanguage,
        customPrompt: activeJob?.customPrompt || customPrompt || '',
      }),
  });
  const heardBuffer = hearingDub ? dubBuffer : activeJob?.audioBuffer ?? null;
  const heardDuration = hearingDub ? dubBuffer?.duration || 0 : duration || activeJob?.audioBuffer?.duration || 0;

  /*
   * Switching between the original and an unsynced dub keeps the same moment
   * of speech, not the same second. Synced, the two share a clock.
   */
  const switchTrack = useCallback(
    (mode: 'source' | 'synth' | 'both', options: TrackSwitchOptions = {}) => {
      let seek = options.seek;
      const fromDub = trackMode === 'synth' && hasDubAudio;
      const toDub = mode === 'synth' && hasDubAudio;
      if (seek === undefined && !onSyncedTrack && fromDub !== toDub) {
        const now = getLiveTime?.() ?? currentTime;
        seek = fromDub ? dubToSource(now) : sourceToDub(now);
      }
      onTrackModeChange(mode, { ...options, seek });
    },
    [trackMode, hasDubAudio, onSyncedTrack, getLiveTime, currentTime, dubToSource, sourceToDub, onTrackModeChange]
  );
  /*
   * Review checks the script against the original, so it plays the original;
   * leaving it gives the Dub step back the track it had.
   */
  const trackBeforeReviewRef = useRef<'source' | 'synth' | 'both' | null>(null);
  useEffect(() => {
    if (activeStep === 2) {
      if (trackMode !== 'source') {
        trackBeforeReviewRef.current = trackMode;
        switchTrack('source', { play: false });
      }
    } else if (trackBeforeReviewRef.current) {
      switchTrack(trackBeforeReviewRef.current, { play: false });
      trackBeforeReviewRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep]);
  /*
   * Turbo: its pages along the bottom drive the same steps and windows as Pro.
   * Edit and Deliver are Video edit on the Dub step (Deliver with Export MP4
   * over it). Asked for from another step they open once the Dub step is on
   * screen, as leaving a step closes Video edit.
   */
  const [turboPick, setTurboPick] = useState<TurboPage | null>(null);
  const [turboWant, setTurboWant] = useState<'edit' | null>(null);
  /** Inside Video edit: the left panel Turbo asks for, and the one on screen (Media Pool, Effects, Script, or none). */
  const [turboPaneAsk, setTurboPaneAsk] = useState<{ pane: TurboPane; at: number } | null>(null);
  const [editorPane, setEditorPane] = useState<TurboPane | null>(null);
  /** Turbo's own editor (until Video edit can open): the panel it shows. */
  const [prepPane, setPrepPane] = useState<TurboPrepPane | null>('media');
  /** Dub & sync started from Turbo's editor: Video edit opens when the dub is made. */
  const [turboAfterDub, setTurboAfterDub] = useState(false);
  useEffect(() => {
    if (!turboAfterDub || !hasSyncReport || isSyncing) return;
    setTurboAfterDub(false);
    if (turbo && reviewVideo.video) {
      setTurboPick('edit');
      setTurboWant('edit');
      if (activeStep !== 3) setStepOverride(3);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turboAfterDub, hasSyncReport, isSyncing]);
  useEffect(() => {
    if (!turboWant || activeStep !== 3) return;
    setTurboWant(null);
    if (!hasSyncReport) return;
    if (trackMode === 'source') switchTrack('synth');
    setEditingTiming(true);
    setVideoEditOpen(true);
    setVideoExportOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turboWant, activeStep]);
  const turboState: TurboState = {
    hasProject: Boolean(activeJob),
    transcribed,
    transcribing: isTranscribing,
    scriptReady: transcribed && !awaitingScript && openUpTo >= 3,
    synced: hasSyncReport,
    dubbing: dubRunning,
    canEditVideo: Boolean(hasSyncReport && reviewVideo.video && activeJob?.syncBank && activeJob?.syncBaseReport && onSyncEditsChange),
    // Sound only: Edit is the timing editor, with no picture.
    canEditSound: Boolean(turbo && hasSyncReport && !reviewVideo.video && activeJob?.syncBank && activeJob?.syncBaseReport && onSyncEditsChange),
    openUpTo,
  };
  /*
   * Turbo is its own screen: Pro's pages never show in it. Until Video edit
   * can open (a synced dub and its video), Turbo's own editor holds the
   * Media, Script, Voices and Dub panels; after that every page opens inside
   * Video edit. While Dub & sync runs, the Dub step's page hides Video edit,
   * so Turbo's editor shows the progress on its Dub panel meanwhile.
   */
  const turboVeShown = Boolean(turbo && activeStep === 3 && videoEditOpen && editingTiming && turboState.canEditVideo && !syncPage.show);
  const prepShown = turbo && !turboVeShown;
  const turboTranslated = useMemo(() => segments.some((seg) => getTargetText(seg).trim()), [segments]);
  const prepLines = useMemo<TurboPrepLine[]>(
    () =>
      prepShown
        ? segments.map((seg) => {
            const target = getTargetText(seg).trim();
            return {
              key: String(seg.id),
              start: seg.startTime,
              end: seg.endTime,
              target: target ? target : getSourceText(seg),
              source: target ? getSourceText(seg) : '',
              speaker: seg.speaker,
              color: seg.speaker ? speakerByName.get(seg.speaker)?.color : undefined,
            };
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prepShown, segments, speakerByName]
  );
  /** Turbo's Script panel in Video edit: the lines where Sync placed them. */
  const turboScriptLines = useMemo<TurboScriptLine[]>(() => {
    if (!turbo || !videoEditOpen) return [];
    // The original's words come from the script line each dub line was voiced from.
    const scriptLine = new Map(segments.map((seg) => [String(seg.id), seg]));
    return (syncedCues ?? []).map((seg) => {
      const line = scriptLine.get(String(seg.id));
      return {
        key: String(seg.id),
        start: seg.startTime,
        end: seg.endTime,
        target: seg.targetText ?? '',
        source: (line ? getSourceText(line) : '') || seg.originalText || '',
        speaker: seg.speaker,
      };
    });
  }, [turbo, videoEditOpen, syncedCues, segments]); // eslint-disable-line react-hooks/exhaustive-deps
  const turboPage: TurboPage = prepShown ? prepPane ?? turboPick ?? 'media' : turboPageOf(activeStep, videoEditOpen, videoExportOpen, turboPick, editorPane);
  const turboGo = (page: TurboPage) => {
    setTurboPick(page);
    // Until Video edit can open, every page is a panel of Turbo's own editor; Edit and Deliver wait for the dub and its video.
    if (!turboState.canEditVideo) {
      if (page === 'edit' && turboState.canEditSound) {
        // No video: Edit is Edit timing in Turbo's own editor, the panels folded away.
        setPrepPane(null);
        setEditingTiming(true);
        if (trackMode === 'source') switchTrack('synth');
        return;
      }
      if (page === 'edit' || page === 'deliver') return;
      setPrepPane(page);
      if (!hasSyncReport && trackMode !== 'source') switchTrack('source', { play: false });
      return;
    }
    // Deliver is a panel of Video edit listing every file to make; the MP4 window opens from its row.
    const pane: TurboPane = page === 'edit' ? 'effects' : page;
    setTurboPaneAsk({ pane, at: Date.now() });
    if (activeStep === 3 && videoEditOpen) setVideoExportOpen(false);
    else {
      setTurboWant('edit');
      if (activeStep !== 3) setStepOverride(3);
    }
  };
  // Turbo opens Video edit by itself once it can (a project opened with its dub, a dub just made), on the page last picked.
  useEffect(() => {
    if (!turbo || !turboState.canEditVideo || syncPage.show || turboWant) return;
    if (activeStep === 3 && videoEditOpen && editingTiming) return;
    turboGo(turboPick ?? 'edit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, turboState.canEditVideo, syncPage.show, videoEditOpen, editingTiming, activeStep]);
  // A sync that ends in Turbo goes straight on to Video edit when there is a video; without one its result shows on the Dub panel.
  useEffect(() => {
    if (turbo && syncPage.done && turboState.canEditVideo) syncPage.open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, syncPage.done, turboState.canEditVideo]);
  // Sound only: the dub just made opens Edit by itself, as Video edit does with a video.
  useEffect(() => {
    if (!turbo || !syncPage.done || !turboState.canEditSound) return;
    syncPage.open();
    setTurboAfterDub(false);
    turboGo('edit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, syncPage.done, turboState.canEditSound]);
  // A sound-only project opened with its dub already made goes to Edit once, too; after that the pages are the user's to pick.
  const soundEditOpenedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!turbo || !turboState.canEditSound || syncPage.show || !activeJob) return;
    if (soundEditOpenedFor.current === activeJob.id) return;
    soundEditOpenedFor.current = activeJob.id;
    turboGo('edit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, turboState.canEditSound, syncPage.show, activeJob?.id]);
  // Edit timing stays open under Turbo's Edit timeline (its undo and takes follow it).
  useEffect(() => {
    if (turbo && turboState.canEditSound && !syncPage.show && !editingTiming) setEditingTiming(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, turboState.canEditSound, syncPage.show, editingTiming]);
  // Dub & sync running: its progress is on the Dub panel.
  useEffect(() => {
    if (turbo && dubRunning) {
      setPrepPane('dub');
      setTurboPick('dub');
    }
  }, [turbo, dubRunning]);
  // Transcribed: on to the Script panel, as Pro goes on to Review.
  const wasTranscribing = useRef(isTranscribing);
  useEffect(() => {
    const ended = wasTranscribing.current && !isTranscribing;
    wasTranscribing.current = isTranscribing;
    if (turbo && ended && transcribed) {
      setPrepPane('script');
      setTurboPick('script');
    }
  }, [turbo, isTranscribing, transcribed]);
  // With a dub made, the Dub step holds its tools (Sync again, Save): Turbo keeps it as the step under its editor.
  useEffect(() => {
    if (turbo && hasSyncReport && !dubRunning && activeStep !== 3) setStepOverride(3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turbo, hasSyncReport, dubRunning, activeStep]);
  // Turbo's editor sits under the app's header: the page goes back to its top.
  useEffect(() => {
    if (turbo) window.scrollTo(0, 0);
  }, [turbo]);
  /** How Turbo's Translate translates: Natural, Fast or Full, as on Review. */
  const [turboTranslateMode, setTurboTranslateMode] = useState<TranslationMode>('natural');
  /** The Dub step's tools once synced (Sync again, Save the dub), for Turbo's Dub panel when there is no video to open Video edit with. */
  const turboDubTools = useRef<{ sync: React.ReactNode; save: React.ReactNode }>({ sync: null, save: null });
  /** The Edit timing editor made on the Dub step, for Turbo's editor of a sound-only project (no video to open Video edit with). */
  const turboSoundTimeline = useRef<React.ReactNode>(null);
  /** Plays from a time on the original's clock on the track picked in Listen to. */
  const listenHere = useCallback(
    (t: number) => switchTrack(trackMode, { seek: toHeardClock(t), play: true }),
    [switchTrack, trackMode, toHeardClock]
  );
  const listenOriginal = useCallback((t: number) => switchTrack('source', { seek: t, play: true }), [switchTrack]);

  /** Simple's Script step: the script is made and waits to be read, so each line's fit is worked out for it. */
  const simpleReading = uiMode === 'simple' && Boolean(activeJob?.simpleRun && !activeJob.simpleRun.scriptOk) && !awaitingScript && !hasSyncReport;
  const syncPreview = useSyncPreview({
    enabled:
      ((activeStep === 2 && !awaitingScript) || (activeStep === 3 && !hasSyncReport) || simpleReading) && !isSyncing && segments.length > 0,
    segments,
    precision: syncOptions.precision,
    join: syncOptions.join,
    charsPerSecond: previewRate,
    speakerRates: previewSpeakerRates,
    placedShare,
    sourceDuration: activeJob?.audioBuffer?.duration || 0,
  });

  /** Puts a wording of a preview line into the script, spread over its cues; returns their texts before. */
  const applyPreviewLine = (unit: SyncPreviewUnit, text: string) => {
    const ids = unit.cueIds.map(String);
    const cues = segments.filter((seg) => ids.includes(String(seg.id)));
    const before = Object.fromEntries(cues.map((cue) => [String(cue.id), getTargetText(cue)]));
    const texts = distributeLineText(text, cues.map(getTargetText));
    const byId = new Map(cues.map((cue, n) => [String(cue.id), texts[n] ?? '']));
    onReplaceSegments(
      segments.map((seg) => {
        const next = byId.get(String(seg.id));
        return next === undefined ? seg : { ...seg, textTarget: next, targetText: next };
      })
    );
    return before;
  };
  const restoreCueTexts = (before: Record<string, string>) =>
    onReplaceSegments(
      segments.map((seg) => {
        const text = before[String(seg.id)];
        return text === undefined ? seg : { ...seg, textTarget: text, targetText: text };
      })
    );
  /**
   * The dub lines either side of a line's cues, and who says it, so the text
   * model reads the line in context: what it answers, what "he" or "this"
   * points to, a sentence that runs on.
   */
  const lineContextOf = (cueIds: (string | number)[], speaker?: string | null): LineContext | undefined => {
    const ids = new Set(cueIds.map(String));
    const first = segments.findIndex((seg) => ids.has(String(seg.id)));
    if (first < 0) return undefined;
    let last = first;
    while (last + 1 < segments.length && ids.has(String(segments[last + 1].id))) last++;
    const textsOf = (list: AudioSegment[]) => list.map((seg) => getTargetText(seg).trim()).filter(Boolean);
    return {
      before: textsOf(segments.slice(Math.max(0, first - LINE_CONTEXT), first)),
      after: textsOf(segments.slice(last + 1, last + 1 + LINE_CONTEXT)),
      speaker: (speaker ?? segments[first].speaker) || undefined,
    };
  };
  /**
   * Shorter, fuller or same-length wordings of a line, from the text model: the
   * way the user pressed. The way the line's fit points aims at its slot (targetChars);
   * the other way aims a fifth shorter or longer than the line is now.
   */
  const suggestLine = (unit: SyncPreviewUnit, avoid: string[], direction: RewriteDirection, count: number) =>
    (direction === 'longer' ? suggestLongerLine : direction === 'same' ? suggestRewordedLine : suggestShorterLine)({
      text: unit.text,
      sourceText: unit.sourceText,
      language: targetLanguage,
      // A line that fits may take up to what its slot holds, at its own estimated rate.
      targetChars:
        direction === 'same'
          ? Math.max(unit.text.length, Math.floor((unit.text.length * unit.slot * SLOT_MARGIN) / Math.max(0.1, unit.estimate)))
          : direction === directionFor(unit)
            ? unit.targetChars
            : direction === 'shorter'
              ? Math.max(1, Math.floor(unit.text.length * PICKED_SHORTER))
              : Math.max(unit.text.length + 1, Math.ceil(unit.text.length * PICKED_LONGER)),
      avoid,
      count,
      // One wording from one fast call; its meaning is checked behind it (checkLine).
      quick: true,
      context: lineContextOf(unit.cueIds),
      examples: choicesFor(activeJob?.id, unit.text),
    }).then((options) => options.map((o) => (o.issues ? o : { ...o, checking: true })));
  /** The meaning check of a quick wording, run while the user already reads it. */
  const checkLine = (unit: SyncPreviewUnit, option: LineSuggestion, direction: RewriteDirection) =>
    checkWording({ text: unit.text, sourceText: unit.sourceText, candidate: option.text, language: targetLanguage, direction });
  /**
   * Wordings of a synced line for its retake, asked for from the Takes panel:
   * shorter when the words run past the slot, otherwise reworded, with pauses
   * marked where the meaning wants them in the time the slot has to spare.
   */
  const suggestTakeWording = (unit: SyncUnitReport) => (request: WordingRequest) =>
    (request.direction === 'shorter' ? suggestShorterLine : request.direction === 'longer' ? suggestLongerLine : suggestRewordedLine)({
      text: request.text,
      sourceText: unit.sourceText,
      language: targetLanguage,
      targetChars: request.targetChars,
      avoid: request.avoid,
      count: LINE_OPTIONS,
      context: lineContextOf(unit.cueIds, unit.speaker),
      examples: choicesFor(activeJob?.id, stripPauses(request.text)),
      pauseBudget: request.pauseBudget,
    });
  /** A wording put into the script, remembered for this project so later suggestions follow the user's style. */
  const useLine = (unit: SyncPreviewUnit, text: string) => {
    rememberChoice(activeJob?.id, { from: unit.text, to: text });
    return applyPreviewLine(unit, text);
  };
  /** Review's rewording of a sync line, the one place a line is reworded before it is voiced. */
  const lineFixes = useLineFixes({ onSuggest: suggestLine, onCheck: checkLine, onUseLine: useLine, onRestore: restoreCueTexts });
  /** Review's rewording of one cue, while the line fit is still being worked out. */
  const reviewFixes = useLineFixes({ onSuggest: suggestLine, onCheck: checkLine, onUseLine: useLine, onRestore: restoreCueTexts });
  /** The preview with the lengths the user trimmed lines to on the timeline; both steps use it. */
  /** Quick or Expert, the user's pick, kept across restarts; both steps' previews follow it. */
  const [estimateMethod, setEstimateMethod] = useState<EstimateMethod>(() => {
    try {
      // Expert unless the user picked Quick: syllables time Indic lines far closer than characters do.
      return localStorage.getItem(ESTIMATE_METHOD_KEY) === 'quick' ? 'quick' : 'expert';
    } catch {
      return 'expert';
    }
  });
  const changeEstimateMethod = (method: EstimateMethod) => {
    setEstimateMethod(method);
    try {
      localStorage.setItem(ESTIMATE_METHOD_KEY, method);
    } catch {
      /* Storage off: the pick lasts until the app closes. */
    }
  };
  /*
   * Each voice's pace as learned from every Sync of it (services/voicePace.ts):
   * syllables a second while it speaks, and its pauses at a comma, a full stop
   * and between words. A Sync report teaches it as soon as it is here; the
   * Expert estimate then reads lines at it. Free: Sync already timed the words.
   */
  const paceModel = voiceEngine === 'cartesia' ? cartesiaModelId : elModelId;
  const [paceVersion, setPaceVersion] = useState(0);
  useEffect(() => {
    const report = activeJob?.syncReport;
    if (!activeJob?.id || !report || (report.language && report.language !== targetLanguage)) return;
    if (learnPaceFromSync(activeJob.id, report, (voiceId) => voicePaceKey(voiceId, paceModel, targetLanguage))) setPaceVersion((v) => v + 1);
    // Learned once per report: a model or language picked later doesn't make an old report teach again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob?.id, activeJob?.syncReport]);
  const mainPace = useMemo(
    () => (elVoiceId ? learnedPace(voicePaceKey(elVoiceId, paceModel, targetLanguage)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [elVoiceId, paceModel, targetLanguage, paceVersion]
  );
  /** With several speakers, the learned pace of each speaker with a voice of their own; null while it has said too little. */
  const speakerPaces = useMemo(() => {
    const out: Record<string, LearnedPace | null> = {};
    for (const [name, voice] of Object.entries(activeJob?.cast || {})) {
      if (multiSpeaker && voice?.voiceId && voice.voiceId !== elVoiceId) out[name] = learnedPace(voicePaceKey(voice.voiceId, paceModel, targetLanguage));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob?.cast, multiSpeaker, elVoiceId, paceModel, targetLanguage, paceVersion]);
  // The voice's rate in syllables: learned from its Syncs, else as the sample read measured it, else from the same rate in characters.
  const scriptSyllableRate = useMemo(() => syllableRate(segments.map(getTargetText), previewRate), [segments, previewRate]);
  const syllablesPerSecond = mainPace?.syllablesPerSecond ?? (rateBasis === 'sample' && sampleRate ? sampleRate.syllablesPerSecond : scriptSyllableRate);
  /** The syllables a second of whoever says a line: their own voice's, else the main voice's. */
  const syllableRateOf = useCallback(
    (speaker?: string | null) => {
      const name = speaker || 'Speaker';
      if (name in speakerPaces) return speakerPaces[name]?.syllablesPerSecond ?? speakerRateTable[name]?.syllablesPerSecond ?? syllablesPerSecond;
      return speakerRateTable[name]?.syllablesPerSecond ?? syllablesPerSecond;
    },
    [speakerPaces, speakerRateTable, syllablesPerSecond]
  );
  /** The pauses whoever says a line makes, once learned: their own voice's, else the main voice's. */
  const pausesOf = useCallback(
    (speaker?: string | null) => {
      const name = speaker || 'Speaker';
      return name in speakerPaces ? speakerPaces[name]?.pauses : mainPace?.pauses;
    },
    [speakerPaces, mainPace]
  );
  /** Where the Expert estimate's pace comes from, as Review says it. */
  const expertBasis: RateBasis = mainPace ? 'learned' : rateBasis;
  /** A part of a dub line being dragged on Review's dub lane: the fit follows it before it is let go. */
  const [placeDrag, setPlaceDrag] = useState<PlaceDrag | null>(null);
  /** A line being stretched by an edge on Review's dub lane: the fit follows its speed before it is let go. */
  const [stretchDraft, setStretchDraft] = useState<StretchDraft | null>(null);
  const linePreview = useMemo(() => {
    // The script as typed now, not as the server last saw it: the fit follows each key.
    const base = withLiveText(syncPreview.preview, segments);
    const targeted = withLineTargets(base && estimateMethod === 'expert' ? expertPreview(base, segments, syllablesPerSecond, syllableRateOf, pausesOf) : base, segments);
    // Judged where the user placed each line, and the one being dragged where it is now;
    // with Cut at the original's pauses, each line cut there as Sync will cut it.
    const { join } = syncOptions;
    const pauseCuts = join.chunkSync && join.cutAtSourcePauses ? { minPause: join.sourceCutMinPause, maxInsert: join.sourceCutMaxInsert } : null;
    // Each stretched line read at its speed first; a left edge being dragged moves the line's first word too.
    const rated = withLineRates(targeted, segments, stretchDraft);
    const draft = placeDrag ?? (stretchDraft && stretchDraft.start !== undefined ? { key: stretchDraft.key, part: 0, start: stretchDraft.start ?? null } : null);
    return withLinePlaces(rated, segments, draft, pauseCuts);
  }, [syncPreview.preview, segments, estimateMethod, syllablesPerSecond, syllableRateOf, pausesOf, placeDrag, stretchDraft, syncOptions]);
  /** The dub bar picked on the Dub step's preview timeline, for trimming. */
  const [selectedLineKey, setSelectedLineKey] = useState<string | null>(null);
  /** Pro's Background window (Keep background), from Save the dub or a track's menu in Edit timing. */
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  /** A trim being dragged on Review's dub lane, and whether that lane shows bars or words. */
  const [laneDrag, setLaneDrag] = useState<{ key: string; seconds: number } | null>(null);
  const [laneView, setLaneView] = useLaneView();
  const selectedLine = linePreview?.units.find((u) => u.key === selectedLineKey) || null;
  /**
   * The line being heard, by the lane's own rule (its start to the next
   * phrase). The play row shows the picked line, so the pick follows the
   * playhead into each line: what you hear is what you see fixed. A line whose
   * wordings are open stays until they are used or closed; a pick made on the
   * lane (or a stretch) stays until the playhead reaches another line.
   */
  const heardLineKey = useMemo(
    () => linePreview?.units.find((u) => sourceClockTime >= u.srcStart && sourceClockTime < Math.max(u.nextStart ?? -Infinity, u.srcEnd))?.key ?? null,
    [linePreview, sourceClockTime]
  );
  useEffect(() => {
    if (!heardLineKey || heardLineKey === selectedLineKey) return;
    if (selectedLine && lineFixes.stateOf(selectedLine).kind !== 'idle') return;
    setSelectedLineKey(heardLineKey);
  }, [heardLineKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A line's cues as the list numbers them: "8" or "8–10". */
  const cueRangeOf = (unit: SyncPreviewUnit) => {
    const numbers = unit.cueIds.map((id) => segments.findIndex((seg) => String(seg.id) === String(id)) + 1).filter((n) => n > 0);
    if (!numbers.length) return undefined;
    const lo = Math.min(...numbers);
    const hi = Math.max(...numbers);
    return lo === hi ? String(lo) : `${lo}–${hi}`;
  };
  /** A line's original words, its cues' joined, for under its own in the play row. */
  const lineSourceOf = (unit: SyncPreviewUnit) =>
    unit.cueIds
      .map((id) => segments.find((seg) => String(seg.id) === String(id)))
      .map((seg) => (seg ? getSourceText(seg) : ''))
      .filter(Boolean)
      .join(' ');
  /**
   * A cue's colour: its line's (lineColors.ts), so a line keeps one colour here,
   * in the sync preview and in the sync report. Until the preview has grouped
   * the cues into lines each cue takes its own; a cue in no line (no words) has none.
   */
  // Once synced, the report's lines: they are the ones the synced dub was built from.
  const cueLines = useMemo(
    () => lineIndexByCue(hasSyncReport ? activeJob?.syncReport?.units : linePreview?.units),
    [hasSyncReport, activeJob?.syncReport, linePreview]
  );
  const cueColor = useCallback(
    (seg: AudioSegment, index: number): string | null => {
      if (cueLines.size === 0) return hueOf(index);
      const line = cueLines.get(String(seg.id));
      return line === undefined ? null : hueOf(line);
    },
    [cueLines]
  );
  /** Each track's meter reading, kept between renders so the meters don't restart. */
  const trackPeaks = useMemo(
    () => ({
      source: getTrackPeak ? () => getTrackPeak('source') : undefined,
      synth: getTrackPeak ? () => getTrackPeak('synth') : undefined,
    }),
    [getTrackPeak]
  );
  /**
   * Saves a line's trimmed length on its first cue, or clears it with null.
   * The line's work starts over, so its direction is decided from the new length.
   */
  const trimLine = (unit: SyncPreviewUnit, seconds: number | null) => {
    const first = String(unit.cueIds[0]);
    onReplaceSegments(
      segments.map((seg) => {
        if (String(seg.id) !== first) return seg;
        const { dubTargetSeconds: _old, ...rest } = seg;
        return seconds === null ? rest : { ...rest, dubTargetSeconds: seconds };
      })
    );
    lineFixes.reset(unit);
  };
  /** Sets where a line is placed and cut, on its first cue (DubPlace); null puts it back where Sync puts it. */
  const setLinePlace = (unit: SyncPreviewUnit, change: (place: ReturnType<typeof placeOf>) => ReturnType<typeof placeOf>) => {
    const first = String(unit.cueIds[0]);
    onReplaceSegments(
      segments.map((seg) => {
        if (String(seg.id) !== first) return seg;
        const { dubPlace, ...rest } = seg;
        const next = change(dubPlace ?? null);
        return next ? { ...rest, dubPlace: next } : rest;
      })
    );
  };
  const placeLine = (unit: SyncPreviewUnit, letters: number, start: number | null) => setLinePlace(unit, (place) => withPartStart(place, unit, letters, start));
  const cutLine = (unit: SyncPreviewUnit, letters: number, on: boolean) => setLinePlace(unit, (place) => withCut(place, unit, letters, on));
  /** Where the rest of a line would go if cut after `letters` letters: placed as the preview places a cut line, nothing saved. */
  const cutGhost = useCallback(
    (unit: SyncPreviewUnit, letters: number) => {
      if (!linePreview) return null;
      const first = String(unit.cueIds[0]);
      const cutSegments = segments.map((seg) => {
        if (String(seg.id) !== first) return seg;
        const { dubPlace, ...rest } = seg;
        const next = withCut(dubPlace ?? null, unit, letters, true);
        return next ? { ...rest, dubPlace: next } : rest;
      });
      const { join } = syncOptions;
      const pauseCuts = join.chunkSync && join.cutAtSourcePauses ? { minPause: join.sourceCutMinPause, maxInsert: join.sourceCutMaxInsert } : null;
      const part = withLinePlaces({ ...linePreview, units: [unit] }, cutSegments, null, pauseCuts)?.units[0]?.parts?.find((q) => q.letters === letters);
      return part ? { start: part.start, end: part.start + (part.to - part.from) } : null;
    },
    [linePreview, segments, syncOptions]
  );
  /** Stretches a line to `rate` (1 takes the stretch off); a left edge dragged also puts its first word at `start`. */
  const stretchLine = (unit: SyncPreviewUnit, rate: number, start?: number | null) => {
    // The line stretched is the one picked, so the card shows it (without moving the page).
    setSelectedLineKey(unit.key);
    setLinePlace(unit, (place) => {
      const rated = withLineRate(place, unit, rate);
      return start === undefined ? rated : withPartStart(rated, unit, 0, start);
    });
  };
  /** Turns a line's cut at the original's pause off, or back on. */
  const skipPauseCut = (unit: SyncPreviewUnit, letters: number, skip: boolean) => setLinePlace(unit, (place) => withPauseSkip(place, unit, letters, skip));
  /** Where the original's words start, for a dragged dub line to snap to. */
  const sourceWordStarts = useMemo(
    () => segments.flatMap((seg) => (seg.words || []).filter((w) => /[\p{L}\p{N}]/u.test(String(w.text ?? '')) && Number.isFinite(w.start)).map((w) => w.start)),
    [segments]
  );
  /** Each cue's sync line, for Review to show a line's fit and rewording once, under its last cue. */
  const unitOfCue = useMemo(() => {
    const map = new Map<string, SyncPreviewUnit>();
    for (const unit of linePreview?.units || []) for (const id of unit.cueIds) map.set(String(id), unit);
    return map;
  }, [linePreview]);
  /** Each line's stretch of the original, in its colour, for the Review player to draw the speech in. */
  const reviewLineSpans = useMemo(
    () => (linePreview && !hearingDub && !awaitingScript ? linePreview.units.map((u) => ({ from: u.srcStart, to: u.srcEnd, color: hueOf(u.index) })) : undefined),
    [linePreview, hearingDub, awaitingScript]
  );
  /**
   * How a cue sits, everywhere Review marks it (its row, the filters, the
   * the Script view, the player): the Sync fit of the line it is in,
   * so every mark agrees with the fit. A cue in no line yet, or before the fit
   * is worked out, is judged on its own by characters a second, as before.
   */
  const cuePace = useCallback(
    (seg: AudioSegment, text = getTargetText(seg)) => {
      const own = getPace(text, seg.duration);
      const unit = unitOfCue.get(String(seg.id));
      if (!unit) return { ...own, endsEarly: endsEarly(seg, text), underflow: 0, lineKey: undefined as string | undefined };
      const level: 'natural' | 'tight' | 'fast' = unit.status === 'long' ? 'fast' : unit.status === 'tight' ? 'tight' : 'natural';
      return {
        cps: own.cps,
        level,
        meter: Math.min(100, (unit.estimate / Math.max(0.1, unit.slot)) * 80),
        label: unit.status === 'long' ? 'Too long' : unit.status === 'tight' ? 'Tight' : unit.status === 'short' ? 'Ends early' : 'Fits',
        pillClass: own.pillClass,
        barClass: level === 'fast' ? 'bg-rose-400' : level === 'tight' ? 'bg-amber-400' : unit.status === 'short' ? 'bg-sky-400' : 'bg-emerald-400',
        endsEarly: unit.status === 'short',
        underflow: unit.underflow,
        lineKey: unit.key as string | undefined,
      };
    },
    [unitOfCue]
  );
  /**
   * A cue's dub line in syllables against its slot, from the live text. A cue
   * in a sync line of several cues is judged with that whole line, in its slot.
   */
  const syllableFitOf = (seg: AudioSegment): SyllableFitInfo => {
    const unit = unitOfCue.get(String(seg.id));
    const own = timeLine(getTargetText(seg), 1).syllables;
    if (!unit) return { ...syllableFit(getTargetText(seg), seg.duration, syllableRateOf(seg.speaker)), own, cues: null };
    const text = unit.cueIds.map((id) => getTargetText(segments[cueIndexById.get(String(id)) ?? -1] ?? seg)).join(' ');
    const first = cueIndexById.get(String(unit.cueIds[0]));
    const last = cueIndexById.get(String(unit.cueIds[unit.cueIds.length - 1]));
    const cues = unit.cueIds.length > 1 && first !== undefined && last !== undefined ? `${first + 1}–${last + 1}` : null;
    // The slot holds as many syllables as Sync's closing up lets in: the slot at the read's length.
    return { ...syllableFit(text, unit.slot / (linePreview?.placedShare || 1), syllableRateOf(unit.speaker ?? seg.speaker)), own, cues };
  };
  /** Lines with no suggestion asked for yet, for Review's Suggest for all. */
  const linesToFix = (linePreview?.units || []).filter((u) => needsFix(u) && lineFixes.notStarted(u));
  // A line stays under Lines to fix once it has been worked on, even when it now fits. A key, so the filter reruns only when they change.
  const fixCueKey = (linePreview?.units || [])
    .filter((u) => needsFix(u) || lineFixes.worked(u))
    .flatMap((u) => u.cueIds.map(String))
    .join(' ');
  const fixCueIds = useMemo(() => new Set(fixCueKey.split(' ')), [fixCueKey]);
  const linesToFixCount = (linePreview?.units || []).filter(needsFix).length;

  const filteredSegments = useMemo(() => {
    return segments.filter((seg) => {
      const srcText = getSourceText(seg).toLowerCase();
      const tgtText = getTargetText(seg).toLowerCase();
      const speaker = (seg.speaker || '').toLowerCase();
      const q = searchQuery.trim().toLowerCase();

      if (speakerFilter.length > 0 && !speakerFilter.includes(speakerOf(seg))) return false;
      if (slipsOnly && !speakerSlips.has(String(seg.id))) return false;
      if (voiceOnly && !voiceFlags.has(String(seg.id))) return false;

      if (q && !srcText.includes(q) && !tgtText.includes(q) && !speaker.includes(q)) {
        return false;
      }

      const pace = cuePace(seg);
      if (pacingFilter === 'risk') return pace.level === 'fast';
      if (pacingFilter === 'tight') return pace.level === 'tight';
      if (pacingFilter === 'short') return pace.endsEarly;
      if (pacingFilter === 'fix') return fixCueIds.has(String(seg.id));
      return true;
    });
  }, [segments, searchQuery, pacingFilter, speakerFilter, slipsOnly, speakerSlips, voiceOnly, voiceFlags, fixCueIds, cuePace]);
  const filteredIds = useMemo(() => new Set(filteredSegments.map((seg) => String(seg.id))), [filteredSegments]);

  /*
    Grammar check: only when the user presses Check grammar, on the lines they
    picked. Fixes show in the Grammar panel; the script changes only on Accept.
  */
  const [grammar, setGrammar] = useState<{
    running: boolean;
    error: string | null;
    checked: number;
    unread: number;
    fixes: GrammarFix[];
    states: Record<string, GrammarState>;
  } | null>(null);
  const grammarAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    grammarAbort.current?.abort();
    setGrammar(null);
  }, [activeJob?.id]);
  const startGrammarCheck = async (scope: GrammarScope) => {
    const list =
      scope === 'picked' ? segments.filter((seg) => selectedCues.has(String(seg.id))) : scope === 'shown' ? filteredSegments : segments;
    const lines = list
      .map((seg) => {
        // Who says it, as set in the Cast: a woman's words about herself are checked in the feminine.
        const gender = activeJob?.speakerProfiles?.[speakerOf(seg)]?.gender;
        return { id: String(seg.id), text: getTargetText(seg), sourceText: getSourceText(seg), ...(gender && { speaker: gender }) };
      })
      .filter((l) => l.text.trim());
    grammarAbort.current?.abort();
    const abort = new AbortController();
    grammarAbort.current = abort;
    setGrammar({ running: true, error: null, checked: lines.length, unread: 0, fixes: [], states: {} });
    try {
      const { fixes, unread } = await checkGrammarLines(lines, targetLanguage, { signal: abort.signal });
      if (abort.signal.aborted) return;
      setGrammar((g) => g && { ...g, running: false, fixes, unread });
    } catch (err) {
      if (abort.signal.aborted) return;
      setGrammar((g) => g && { ...g, running: false, error: err instanceof Error ? err.message : 'The grammar check failed.' });
    }
  };
  const stopGrammarCheck = () => {
    grammarAbort.current?.abort();
    setGrammar((g) => g && { ...g, running: false, error: 'Stopped. Nothing was changed.' });
  };
  const closeGrammarCheck = () => {
    grammarAbort.current?.abort();
    setGrammar(null);
  };
  const markGrammar = (ids: string[], state: GrammarState) =>
    setGrammar((g) => g && { ...g, states: { ...g.states, ...Object.fromEntries(ids.map((id) => [id, state])) } });
  const acceptGrammarFixes = (fixes: GrammarFix[]) => {
    const now = new Map(latestSegments.current.map((seg) => [String(seg.id), getTargetText(seg)]));
    // A line edited since the check keeps the user's edit.
    const usable = fixes.filter((f) => now.get(f.id) === f.text);
    if (!usable.length) return;
    handleUpdateLines(usable.map((f) => ({ id: f.id, text: f.fixed })));
    markGrammar(usable.map((f) => f.id), 'accepted');
  };
  const undoGrammarFix = (fix: GrammarFix) => {
    if (grammar?.states[fix.id] === 'accepted') {
      const seg = latestSegments.current.find((s) => String(s.id) === fix.id);
      // Put back only while the line still reads as the fix left it.
      if (seg && getTargetText(seg) === fix.fixed) handleUpdateLines([{ id: fix.id, text: fix.text }]);
    }
    markGrammar([fix.id], 'open');
  };
  /*
    Mark pauses: the original's pauses put into lines that have no marks for
    them, words unchanged, so the positions can be reviewed before Sync.
  */
  const [pauseMarking, setPauseMarking] = useState<ReadonlySet<string>>(() => new Set());
  const [noPlaceForMarks, setNoPlaceForMarks] = useState<ReadonlySet<string>>(() => new Set());
  const pauseMarkAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    pauseMarkAbort.current?.abort();
    setPauseMarking(new Set());
    setNoPlaceForMarks(new Set());
  }, [activeJob?.id]);
  /** The preview lines with a cue that has no marks for its original's pauses. */
  const unmarkedLines = useMemo(() => {
    if (!linePreview) return [];
    const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
    return linePreview.units.filter((u) => u.cueIds.some((id) => {
      const seg = byId.get(String(id));
      return seg ? needsPauseMarks(seg) : false;
    }));
  }, [linePreview, segments]);
  const markPausesOf = async (units: SyncPreviewUnit[]) => {
    const keys = units.map((u) => u.key).filter((key) => !pauseMarking.has(key));
    if (!keys.length) return;
    const ids = new Set(units.filter((u) => keys.includes(u.key)).flatMap((u) => u.cueIds.map(String)));
    const cues = segments.filter((seg) => ids.has(String(seg.id)));
    const abort = pauseMarkAbort.current && !pauseMarkAbort.current.signal.aborted ? pauseMarkAbort.current : new AbortController();
    pauseMarkAbort.current = abort;
    setPauseMarking((now) => new Set([...now, ...keys]));
    try {
      const { marked, missed } = await requestPauseMarks(cues, targetLanguage, { signal: abort.signal, retryMissed: true });
      if (abort.signal.aborted) return;
      const next = withPauseMarks(latestSegments.current, marked);
      if (next) onReplaceSegments(next);
      // Lines none of whose cues took marks: their word order has no place for them.
      const missedIds = new Set(missed);
      const none = units.filter((u) => keys.includes(u.key) && u.cueIds.some((id) => missedIds.has(String(id))) && !u.cueIds.some((id) => marked.some((m) => m.id === String(id))));
      if (none.length) setNoPlaceForMarks((now) => new Set([...now, ...none.map((u) => u.key)]));
    } catch (err) {
      if (abort.signal.aborted) return;
      reportError(err, { title: 'Mark pauses failed', safe: 'No line was changed.' });
    } finally {
      setPauseMarking((now) => new Set([...now].filter((key) => !keys.includes(key))));
    }
  };
  const stopPauseMarks = () => {
    pauseMarkAbort.current?.abort();
    setPauseMarking(new Set());
  };
  /*
    Spread a stuck passage: a cue holding the words of the empty cues next to
    it (a paragraph pasted as one line) has its words placed over those cues by
    meaning, as Paste script's By meaning does, and only those cues change. The
    words are checked letter for letter on the server; a run it can mostly only
    guess is left as it is. One Undo step, and Undo in the toast.
  */
  const stuckRuns = useMemo(() => new Map(stuckPassages(segments).map((run) => [String(segments[run.cue].id), run])), [segments]);
  const [spreadingId, setSpreadingId] = useState<string | null>(null);
  // Spread all: how far it has got, and a Stop that keeps what was placed so far.
  const [spreadAllProgress, setSpreadAllProgress] = useState<{ done: number; total: number } | null>(null);
  const stopSpreadAll = useRef(false);
  const showNote = (message: string, ms = 6000) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastUndo(null);
    setExportSuccessMessage(message);
    toastTimer.current = setTimeout(() => setExportSuccessMessage(null), ms);
  };
  /** One Undo (toast) for every cue in `before`, back to how it was. */
  const offerSpreadUndo = (before: Map<string, AudioSegment>, message: string, undone: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setExportSuccessMessage(message);
    setToastUndo(() => () => {
      onReplaceSegments(latestSegments.current.map((seg) => before.get(String(seg.id)) ?? seg));
      setToastUndo(null);
      setExportSuccessMessage(undone);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setExportSuccessMessage(null), 3000);
    });
    toastTimer.current = setTimeout(() => {
      setExportSuccessMessage(null);
      setToastUndo(null);
    }, 10000);
  };
  /**
   * The words of one stuck passage placed over its cues by meaning: each cue's
   * new line by id, or 'guess' when it could mostly only be guessed. Changes
   * nothing itself.
   */
  const placeStuckRun = async (cues: AudioSegment[], holderId: string, text: string) => {
    const { cues: placed } = await alignCustomScriptWithGemini(cues, text, targetLanguage, { coverage: { firstCue: 1, lastCue: cues.length } });
    const speech = cues.map((c, k) => (String(c.textSource || c.originalText || '').trim() ? k : -1)).filter((k) => k >= 0);
    const guessed = speech.filter((k) => placed[k]?.estimated).length;
    if (!placed.length || guessed > speech.length / 2) return { status: 'guess' as const };
    return {
      status: 'ok' as const,
      texts: new Map(placed.map((p) => [String(p.id), p.targetText.trim()])),
      ids: new Set(cues.map((c) => String(c.id))),
      holderId,
      text,
    };
  };
  /** Whether the cues still hold what was sent: the passage in its cue, the others empty. */
  const stillStuck = (now: AudioSegment[], ids: Set<string>, holderId: string, text: string) =>
    now.every((seg) => !ids.has(String(seg.id)) || (String(seg.id) === holderId ? getTargetText(seg).trim() === text : !getTargetText(seg).trim()));
  /** New lines in; Sync works out their pause cuts from the new wording. */
  const withSpread = (now: AudioSegment[], textOf: Map<string, string>) =>
    now.map((seg) => {
      const next = textOf.get(String(seg.id));
      if (next === undefined) return seg;
      const { pausedTarget: _paused, pauseGuess: _guess, cutEveryPause: _cut, ...rest } = seg;
      return { ...rest, textTarget: next, targetText: next };
    });
  const spreadStuck = async (run: { from: number; to: number; cue: number }) => {
    const cues = segments.slice(run.from, run.to);
    const holder = segments[run.cue];
    const text = getTargetText(holder).trim();
    if (!text || spreadingId || spreadAllProgress) return;
    setSpreadingId(String(holder.id));
    const first = run.from + 1;
    const last = run.to;
    try {
      const result = await placeStuckRun(cues, String(holder.id), text);
      if (result.status === 'guess') {
        showNote(`Cues ${first}–${last} couldn't be placed by meaning, so nothing changed`);
        return;
      }
      // Typed in while waiting: the words placed are no longer the cues' words.
      const now = latestSegments.current;
      if (!stillStuck(now, result.ids, result.holderId, result.text)) {
        showNote(`Cues ${first}–${last} were changed while they were being placed, so nothing changed`);
        return;
      }
      const before = new Map(now.filter((seg) => result.ids.has(String(seg.id))).map((seg) => [String(seg.id), seg]));
      onReplaceSegments(withSpread(now, result.texts));
      offerSpreadUndo(before, `Spread over cues ${first}–${last} by meaning`, `Cues ${first}–${last} have their previous lines back`);
    } catch (err) {
      reportError(err, { title: 'Spread failed', safe: 'No line was changed.' });
    } finally {
      setSpreadingId(null);
    }
  };
  /*
    Spread all: every stuck passage, one after another, as Spread does for one.
    Nothing changes until the end; then everything placed goes in as one step
    with one Undo. A passage mostly guessed, or typed in meanwhile, stays as it
    was and keeps its row chip. Stop keeps what was placed before it.
  */
  const spreadAll = async () => {
    const runs = [...stuckRuns.values()].sort((a, b) => a.cue - b.cue);
    if (!runs.length || spreadingId || spreadAllProgress) return;
    stopSpreadAll.current = false;
    const jobs = runs.map((run) => ({
      cues: segments.slice(run.from, run.to),
      holderId: String(segments[run.cue].id),
      text: getTargetText(segments[run.cue]).trim(),
    }));
    type Placed = Extract<Awaited<ReturnType<typeof placeStuckRun>>, { status: 'ok' }>;
    const placedRuns: Placed[] = [];
    const leftIds: string[] = [];
    let firstError: unknown = null;
    let errors = 0;
    setSpreadAllProgress({ done: 0, total: jobs.length });
    try {
      for (const [k, job] of jobs.entries()) {
        if (stopSpreadAll.current) break;
        setSpreadAllProgress({ done: k, total: jobs.length });
        try {
          const result = job.text ? await placeStuckRun(job.cues, job.holderId, job.text) : ({ status: 'guess' } as const);
          if (result.status === 'ok') placedRuns.push(result);
          else leftIds.push(job.holderId);
        } catch (err) {
          errors += 1;
          firstError ??= err;
          leftIds.push(job.holderId);
        }
      }
    } finally {
      setSpreadAllProgress(null);
    }
    const stopped = stopSpreadAll.current;
    if (errors > 0 && errors === leftIds.length && !placedRuns.length) {
      reportError(firstError, { title: 'Spread all failed', safe: 'No line was changed.' });
      return;
    }
    const now = latestSegments.current;
    const textOf = new Map<string, string>();
    const before = new Map<string, AudioSegment>();
    let spread = 0;
    for (const run of placedRuns) {
      if (!stillStuck(now, run.ids, run.holderId, run.text)) {
        leftIds.push(run.holderId);
        continue;
      }
      run.texts.forEach((value, id) => textOf.set(id, value));
      now.forEach((seg) => run.ids.has(String(seg.id)) && before.set(String(seg.id), seg));
      spread += 1;
    }
    const left = leftIds
      .map((id) => now.findIndex((seg) => String(seg.id) === id) + 1)
      .filter((n) => n > 0)
      .sort((a, b) => a - b);
    const leftNote = left.length
      ? ` ${left.length === 1 ? `Cue ${left[0]} couldn't be placed by meaning, so it stays` : `Cues ${left.join(', ')} couldn't be placed by meaning, so they stay`} as before.`
      : '';
    const stopNote = stopped ? ' Stopped before the rest.' : '';
    if (!spread) {
      showNote(`Nothing was spread.${leftNote}${stopNote}`, 8000);
      return;
    }
    onReplaceSegments(withSpread(now, textOf));
    offerSpreadUndo(
      before,
      `Spread ${spread} ${spread === 1 ? 'passage' : 'passages'} over ${before.size} cues by meaning.${leftNote}${stopNote}`,
      `${before.size} cues have their previous lines back`
    );
  };
  /**
   * Lines whose unmarked pauses Mark pauses can't help with: found to have no
   * place for them, or marked already where the word order had a place (the
   * rest have none), so they show why instead of a button that does nothing.
   */
  const noMarkButton = useMemo(() => {
    if (!linePreview) return noPlaceForMarks;
    const canTry = new Set(unmarkedLines.map((u) => u.key));
    return new Set([...noPlaceForMarks, ...linePreview.units.filter((u) => !canTry.has(u.key)).map((u) => u.key)]);
  }, [linePreview, unmarkedLines, noPlaceForMarks]);

  const grammarOpenIds = useMemo(
    () => new Set(grammar && !grammar.running ? grammar.fixes.filter((f) => (grammar.states[f.id] ?? 'open') === 'open').map((f) => f.id) : []),
    [grammar]
  );


  const activeSegmentId = useMemo(() => {
    return segments.find((s) => sourceClockTime >= s.startTime && sourceClockTime <= s.endTime)?.id || null;
  }, [segments, sourceClockTime]);

  /*
    Follow the playhead: when it moves into another cue, open that cue's page.
    Only a change of cue moves the view, so Prev / Next and
    edits made while the playhead rests inside a cue stay where the reviewer put them.
  */
  const followedCueId = useRef<string | number | null>(null);
  useEffect(() => {
    if (activeSegmentId === followedCueId.current) return;
    followedCueId.current = activeSegmentId;
    if (!activeSegmentId) return;
    const idx = filteredSegments.findIndex((s) => s.id === activeSegmentId);
    if (idx === -1) return;
    setCurrentPage(Math.floor(idx / itemsPerPage) + 1);
  }, [activeSegmentId, filteredSegments]);

  const riskCuesCount = useMemo(() => {
    return segments.filter((seg) => {
      const cps = seg.duration > 0 ? getTargetText(seg).length / seg.duration : 0;
      return cps > 18;
    }).length;
  }, [segments]);

  /*
    The same report the QA cockpit shows, computed here so the ribbon badge and
    the step footer can warn about blocking issues without the reviewer having
    to open the cockpit to find out they exist.
  */
  const { terms: glossaryTerms } = useGlossaryTerms();
  const [qaConfig] = useQaConfig();
  const { signoff: qaSignoff } = useSignoff(activeJob?.id ?? null, targetLanguage);
  const qaReport = useMemo(
    () => runQa(segments, { language: targetLanguage, glossary: glossaryTerms, config: qaConfig }),
    [segments, targetLanguage, glossaryTerms, qaConfig]
  );
  /** What ElevenLabs is asked to voice, which is what a dub is billed on. */
  const dubCharacterCount = useMemo(
    () => segments.reduce((sum, seg) => sum + getTargetText(seg).length, 0),
    [segments]
  );

  /** Who voices a speaker, and how fast: shown on their lane in Edit timing. */
  const speakerCaption = (speaker: string) => {
    const own = activeJob?.cast?.[speaker]?.voiceId;
    const full = availableVoices?.find((v) => v.voice_id === (own || elVoiceId))?.name || '';
    const name = full.trim().split(/\s+[-–—|]\s+/)[0] || (own ? 'Own voice' : 'Main voice');
    const rate = (own ? speakerVoiceRates?.[speaker] : voiceRate)?.rate;
    return [name, rate && `${rate.syllablesPerSecond.toFixed(1)} syllables/s`].filter(Boolean).join(' · ');
  };

  /** "Aaditya" out of "Aaditya - Rich, Deep and Suspenseful", for button labels. */
  const voiceShortName = useMemo(() => {
    const full =
      availableVoices?.find((v) => v.voice_id === elVoiceId)?.name ||
      POPULAR_ELEVENLABS_VOICES.find((v) => v.id === elVoiceId)?.name ||
      '';
    return full.trim().split(/\s+[-–—|]\s+/)[0];
  }, [availableVoices, elVoiceId]);

  // With the Sync fit, lines are counted, as its card counts them; without it, cues.
  const pacingCounts = useMemo(() => {
    const counts = { natural: 0, tight: 0, fast: 0, short: 0 };
    if (linePreview) {
      for (const u of linePreview.units) {
        if (u.status === 'long') counts.fast++;
        else if (u.status === 'tight') counts.tight++;
        else counts.natural++;
        if (u.status === 'short') counts.short++;
      }
      return counts;
    }
    segments.forEach((seg) => {
      counts[getPace(getTargetText(seg), seg.duration).level]++;
      if (endsEarly(seg, getTargetText(seg))) counts.short++;
    });
    return counts;
  }, [segments, linePreview]);

  /**
   * Read faster: Eleven v3 and v4 ignore the speed setting, so a line too long
   * can be read with a pace direction instead (server/lib/syncDub.js), chosen
   * here before the sync as Review's offered takes are after one. The next
   * sync voices it so; it lapses once the line's words change.
   */
  const canReadFaster = voiceEngine === 'elevenlabs' && /^eleven_v[34]/.test(elModelId || '') && Boolean(onUpdateJobFields);
  const readsFaster = (unit: SyncPreviewUnit) => {
    const choice = activeJob?.syncTakeChoices?.[unit.key];
    return Boolean(choice?.pace && choice.text === unit.text);
  };
  const setReadsFaster = (unit: SyncPreviewUnit, on: boolean) => {
    if (!activeJob || !onUpdateJobFields) return;
    const { [unit.key]: _old, ...choices } = activeJob.syncTakeChoices || {};
    const seed = activeJob.syncSeed;
    onUpdateJobFields({
      syncTakeChoices: on ? { ...choices, [unit.key]: { ...(Number.isInteger(seed) && { seed: seed as number }), pace: PACE_DIRECTION, text: unit.text } } : choices,
    });
  };

  /** A line picked on Review's dub lane: the player goes to it, and its last cue (where its fit sits) opens ready to type. */
  const pickReviewLine = (unit: SyncPreviewUnit) => {
    setSelectedLineKey(unit.key);
    onSeek(unit.srcStart);
    const last = unit.cueIds[unit.cueIds.length - 1];
    setOpenCueId(String(last));
    requestAnimationFrame(() => {
      const card = document.getElementById(`cue-card-${last}`);
      scrollWithin(card, 'center', true);
      card?.querySelector('textarea')?.focus({ preventScroll: true });
    });
  };
  /*
   * Review keys for the lines to fix: Alt + ↓ / ↑ goes to the next or previous
   * one; Alt + 1 / 2 puts that wording of the line being edited into the script.
   */
  const reviewKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  reviewKeys.current = (e: KeyboardEvent) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || !linePreview) return;
    const units = linePreview.units;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const toFix = units.filter(needsFix);
      if (toFix.length === 0) return;
      e.preventDefault();
      const at = units.findIndex((u) => u.key === selectedLineKey);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      for (let k = 1; k <= units.length; k++) {
        const u = units[(((at < 0 ? (step > 0 ? -1 : 0) : at) + step * k) % units.length + units.length) % units.length];
        if (needsFix(u)) return pickReviewLine(u);
      }
    }
    if (e.key === '1' || e.key === '2') {
      const card = (document.activeElement as HTMLElement | null)?.closest('[id^="cue-card-"]');
      const unit = card ? unitOfCue.get(card.id.slice('cue-card-'.length)) : selectedLine;
      if (!unit) return;
      const state = lineFixes.stateOf(unit);
      const option = state.kind === 'draft' ? state.options?.[Number(e.key) - 1] : undefined;
      if (!option) return;
      e.preventDefault();
      lineFixes.controlsFor(unit).onUse(option.text);
    }
  };
  useEffect(() => {
    if (activeStep !== 2) return;
    const listener = (e: KeyboardEvent) => reviewKeys.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [activeStep]);

  /*
   * "See tags" under Expression on the Dub page: Review opens on the first line
   * Natural put a tag in (else the first heard line), its chips showing. The
   * scroll waits for Review's list to be on screen.
   */
  const tagsCueToShow = useRef<string | null>(null);
  const seeExpressionTags = () => {
    const segs = activeJob?.segments ?? [];
    const heard = expressionOfLine ? segs.filter((seg) => expressionOfLine(seg)) : [];
    const first = heard.find((seg) => tagsInLine(expressionOfLine!(seg)!.text).length > 0) ?? heard[0] ?? segs[0];
    setVoiceOpen(false);
    setReviewMode('table');
    setPacingFilter('all');
    setStepOverride(2);
    if (!first) return;
    setOpenCueId(String(first.id));
    onSeek(first.startTime);
    tagsCueToShow.current = String(first.id);
  };
  useEffect(() => {
    const id = tagsCueToShow.current;
    if (activeStep !== 2 || !id) return;
    const timer = window.setTimeout(() => {
      tagsCueToShow.current = null;
      scrollWithin(document.getElementById(`cue-card-${id}`), 'center', true);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeStep, openCueId]);

  const qaBlockingCount = useMemo(() => {
    const waived = qaSignoff?.overrides || {};
    return qaReport.findings.filter((f) => f.severity === 'block' && !waived[f.id]).length;
  }, [qaReport.findings, qaSignoff]);

  const handleJumpToCue = (seg: AudioSegment) => {
    seekSource(seg.startTime);
    // The Script view shows the cue's paragraph when no filter hides it: its dub sentence opens for typing.
    const line =
      reviewMode === 'script'
        ? scriptScrollRef.current?.querySelector<HTMLElement>(`[data-dub-cue="${CSS.escape(String(seg.id))}"]`)
        : null;
    if (line) {
      line.scrollIntoView({ block: 'center', behavior: 'smooth' });
      line.focus({ preventScroll: true });
      return;
    }
    setReviewMode('table');

    /*
      A search or pacing filter can be hiding the very cue the reviewer asked
      to open, so clear whatever would exclude it and jump straight to its page.
    */
    let listed = filteredSegments;
    if (!listed.some((s) => s.id === seg.id)) {
      setSearchQuery('');
      setPacingFilter('all');
      listed = segments;
    }
    const position = listed.findIndex((s) => s.id === seg.id);
    if (position !== -1) setCurrentPage(Math.floor(position / itemsPerPage) + 1);
    // The card only exists once the grid has rendered on the right page.
    window.setTimeout(() => {
      document.getElementById(`cue-card-${seg.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 120);
  };

  const totalPages = useMemo(() => {
    return Math.ceil(filteredSegments.length / itemsPerPage);
  }, [filteredSegments.length]);

  // A speaker filter can shrink the list under the page the reviewer is on.
  useEffect(() => {
    if (totalPages > 0 && currentPage > totalPages) setCurrentPage(totalPages);
  }, [totalPages, currentPage]);

  // Paging opens the new page at its first cue, not wherever the last one was scrolled to.
  const goToPage = (page: number) => {
    setCurrentPage(Math.min(Math.max(1, page), Math.max(1, totalPages)));
    scriptScrollRef.current?.scrollTo({ top: 0 });
  };

  const paginatedSegments = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredSegments.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredSegments, currentPage]);

  const handleCopyText = (id: string | number, text: string) => {
    try {
      navigator.clipboard.writeText(text);
      setCopiedCueId(id);
      setTimeout(() => setCopiedCueId(null), 1500);
    } catch (e) {
      console.warn('Clipboard write failed:', e);
    }
  };

  /**
   * The cues a script is made from. As heard: the synced dub's, so a line
   * removed or muted in Edit timing is left out and each keeps its time in
   * the dub. The script file stays whole: Paste script puts it back on cues.
   */
  const scriptLinesFor = (format: TargetScriptFormat) =>
    scriptFollowsDub && format !== 'json' && syncedCues ? syncedCues : segments;

  const handleExportTargetScript = (format: TargetScriptFormat = 'dialogue') => {
    if (format === 'docx') {
      void (async () => {
        const build = async () =>
          new Blob(
            [
              await buildScriptDocx({
                title: activeJob?.file?.name || `${targetLanguage || 'Dub'} script`,
                sourceLanguage: activeJob?.detectedLanguage || activeJob?.sourceLanguage || sourceLanguage,
                targetLanguage,
                rows: scriptDocxRows(scriptLinesFor(format), getSourceText, getTargetText),
              }),
            ],
            { type: DOCX_MIME }
          );
        let message: string;
        try {
          // The dialog opens first, while the click still counts; the file is built after.
          const outcome = await saveFileAs(build, scriptDocxFileName(activeJob ? projectFileStem(activeJob) : 'Untitled dub'), { description: 'Word document', mime: DOCX_MIME, extension: '.docx' });
          if (outcome.status === 'cancelled') return;
          message = outcome.downloaded ? `Saved ${outcome.name} to your Downloads folder` : `Saved the ${targetLanguage} script as Word`;
        } catch (err) {
          console.warn('Saving the Word script failed:', err);
          message = `Couldn't save the Word file: ${err instanceof Error ? err.message : String(err)}`;
        }
        setExportSuccessMessage(message);
        setTimeout(() => setExportSuccessMessage(null), 5000);
      })();
      return;
    }
    if (onDownloadScript) {
      onDownloadScript(format, scriptLinesFor(format));
      setExportSuccessMessage(`Saved the ${targetLanguage} script`);
      setTimeout(() => setExportSuccessMessage(null), 3000);
      return;
    }

    if (!activeJob || !segments || segments.length === 0) return;
    const scriptContent = generateTargetLanguageScript(
      scriptLinesFor(format),
      targetLanguage,
      format,
      activeJob.file?.name ? `Dhvani Studio - ${activeJob.file.name}` : undefined,
      {
        sourceLanguage: activeJob.detectedLanguage || sourceLanguage || undefined,
        fileName: activeJob.file?.name,
        audioDuration: activeJob.audioBuffer?.duration,
      }
    );
    const name = projectFileStem(activeJob);
    const extension = format === 'json' ? 'json' : format === 'csv' ? 'csv' : 'txt';
    const mimeType =
      format === 'json'
        ? 'application/json'
        : format === 'csv'
        ? 'text/csv'
        : 'text/plain;charset=utf-8';
    const fileName = format === 'json' ? `${name} - script.json` : `${name} - script ${format}.${extension}`;

    downloadFile(scriptContent, fileName, mimeType);
    setExportSuccessMessage(`Saved the ${targetLanguage} script`);
    setTimeout(() => setExportSuccessMessage(null), 3000);
  };

  const handleCopyFullTargetScript = (format: TargetScriptFormat = 'dialogue') => {
    if (!segments || segments.length === 0) return;
    const scriptContent = generateTargetLanguageScript(scriptLinesFor(format), targetLanguage, format);
    try {
      navigator.clipboard.writeText(scriptContent);
      setExportSuccessMessage(`Copied the ${targetLanguage} script`);
      setTimeout(() => setExportSuccessMessage(null), 3000);
    } catch (e) {
      console.warn('Clipboard write failed:', e);
    }
  };

  const hasSubtitleDub = Boolean(activeJob?.synthesizedAudioUrl);
  const subtitleTiming = resolveSubtitleTiming(subtitleChoice.timing, Boolean(syncedCues?.length), hasSubtitleDub);
  const subtitleLanguage = targetLanguage || 'Captions';
  const subtitleTimingLabel = { synced: 'the synced dub', dubbed: 'the dub', original: 'the original speech' }[subtitleTiming];

  /** A lane's header: the track's name, and its mute, solo, fader and meter when the player has a mixer. */
  const renderTrackHead = (track: MixerTrack, label: string, dot: string, badge?: React.ReactNode) => {
    if (!mixerLevels || !onMixerLevelChange || !hasDubAudio) {
      return (
        <span className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
          <span className={`w-2 h-2 rounded-sm shrink-0 ${dot}`} />
          {label}
          {badge}
        </span>
      );
    }
    const level = mixerLevels[track];
    const soloed = trackMode === track;
    return (
      <TrackStrip
        label={label}
        dot={dot}
        level={level}
        soloed={soloed}
        heard={!level.muted && (trackMode === 'both' || soloed)}
        onLevelChange={(patch) => onMixerLevelChange(track, patch)}
        // Two tracks: soloing one plays only it, and a second press plays both again.
        onSolo={() => switchTrack(soloed ? 'both' : track)}
        getPeak={trackPeaks[track]}
        isPlaying={isPlaying}
        badge={badge}
      />
    );
  };

  // Source & voice's Speakers row, and its cast.
  const setupSpeakers = [...speakers].sort((a, b) => b.share - a.share);
  // The one who speaks most carries the main voice in the Cast; anyone without a voice of their own speaks like them.
  const leadSpeaker = setupSpeakers[0]?.name ?? null;
  // An older project may have given the lead a voice of their own: then the others still borrow the main voice.
  const leadOwnVoice = Boolean(multiSpeaker && leadSpeaker && activeJob?.cast?.[leadSpeaker]?.voiceId);
  const borrowedFrom = leadSpeaker && !leadOwnVoice ? leadSpeaker : null;
  const voiceOfSpeaker = (name: string) => activeJob?.cast?.[name]?.voiceId || elVoiceId;
  const sharedVoices = [...new Set(setupSpeakers.map((s) => voiceOfSpeaker(s.name)))]
    .map((voiceId) => setupSpeakers.filter((s) => voiceOfSpeaker(s.name) === voiceId))
    .filter((group) => group.length > 1)
    .map((group) => ({ voiceId: voiceOfSpeaker(group[0].name), least: group[group.length - 1], others: group.slice(0, -1).map((s) => s.name) }));
  // Man or woman, heard: who is still to be heard, and suggestions waiting to be accepted.
  const heardOf = (name: string) => heardVoices[name];
  const heardGender = (name: string) => {
    const h = heardOf(name);
    return h?.state === 'heard' ? h.voice : null;
  };
  const listening = setupSpeakers.filter((s) => heardOf(s.name)?.state === 'listening').length;
  const unheard = setupSpeakers.filter((s) => !activeJob?.speakerProfiles?.[s.name]?.gender && !heardOf(s.name)).map((s) => s.name);
  const heardToUse = setupSpeakers.filter((s) => !activeJob?.speakerProfiles?.[s.name]?.gender && heardGender(s.name));
  const useAllHeard = () => {
    if (!activeJob || !onApplySavedCast) return;
    const speakerProfiles = { ...(activeJob.speakerProfiles || {}) };
    for (const s of heardToUse) speakerProfiles[s.name] = { ...speakerProfiles[s.name], gender: heardGender(s.name)! };
    onApplySavedCast({ cast: activeJob.cast || {}, speakerProfiles });
  };
  // Voices for a speaker of the gender set or heard: not the main voice, not another speaker's.
  const voiceIdeasFor = (name: string) => {
    const gender = activeJob?.speakerProfiles?.[name]?.gender || heardGender(name);
    if (!gender) return { gender: null, voices: [] as Voice[] };
    const taken = [elVoiceId, ...Object.entries(activeJob?.cast || {}).filter(([who]) => who !== name).map(([, c]) => c.voiceId)];
    return { gender, voices: suggestSpeakerVoices(availableVoices, gender, { language: targetLanguage, engine: voiceEngine, taken }) };
  };
  // A voice row's read of a line of the dub and its speed: a speaker's own voice
  // (their first translated line), or the main voice (anyone's line), else a sample.
  const tryFor = (speaker: string | null) => {
    const voiceId = speaker ? voiceOfSpeaker(speaker) : elVoiceId;
    const cueIndex = segments.findIndex((seg) => seg.textTarget?.trim() && (!speaker || speakerOf(seg) === speaker));
    const text = cueIndex >= 0 ? segments[cueIndex].textTarget!.trim() : samplePassage(targetLanguage);
    const voice = availableVoices.find((v) => v.voice_id === voiceId);
    const fullName = (voice?.name || POPULAR_ELEVENLABS_VOICES.find((v) => v.id === voiceId)?.name || '').trim();
    const name = fullName.split(/\s+[-–—|]\s+/)[0] || 'the voice';
    const rate = speaker ? (activeJob?.cast?.[speaker]?.voiceId ? speakerVoiceRates?.[speaker] : undefined) : voiceRate;
    return { voiceId, cueIndex, text, name, rate };
  };
  // Beside a voice button: hear it read a line, and its speaking rate (a small chip; an amber mark if not measured).
  const tryControls = (speaker: string | null) => {
    const t = tryFor(speaker);
    return (
      <>
        {t.voiceId && t.text && (
          <VoiceTryLine
            compact
            apiKey={elApiKey}
            voiceId={t.voiceId}
            modelId={elModelId}
            // The main voice's settings are the dub's; a speaker's own voice is read with its saved ones.
            voiceSettings={t.voiceId === elVoiceId ? elVoiceSettings : null}
            cartesia={voiceEngine === 'cartesia' ? cartesiaVoice : undefined}
            text={t.text}
            title={t.cueIndex >= 0 ? `Hear ${t.name} on your script` : `Hear ${t.name} in ${targetLanguage}`}
            label={t.cueIndex >= 0 ? `Line ${t.cueIndex + 1}` : targetLanguage}
          />
        )}
        {t.rate && <VoiceRateCard compact voiceRate={t.rate} language={targetLanguage} />}
      </>
    );
  };
  // A voice as a button: the main voice's or a speaker's. It opens the voice list under it.
  const voiceButton = (speaker: string | null) => {
    const voiceId = speaker ? activeJob?.cast?.[speaker]?.voiceId : elVoiceId;
    const open = voicePop?.speaker === speaker;
    return (
      <button
        type="button"
        onClick={(e) => setVoicePop(open ? null : { speaker, anchor: e.currentTarget })}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={speaker ? `Pick a voice for ${speaker}` : 'Pick the voice'}
        className={`${speaker ? 'h-8 w-full max-w-[19rem] rounded-lg' : 'h-10 max-w-[20rem] rounded-xl'} min-w-0 px-2 flex items-center gap-2 border bg-slate-950 text-left cursor-default transition-colors ${
          open ? 'border-indigo-500' : 'border-edge hover:border-slate-600'
        }`}
      >
        {voiceId ? (
          <span className="min-w-0 flex-1">
            <SelectedVoiceSummary voiceId={voiceId} availableVoices={availableVoices} compact />
          </span>
        ) : (
          // No voice of their own: the lead speaker's (the main voice), dimmed, so it reads as borrowed.
          <span className="min-w-0 flex-1 flex items-center gap-1.5 opacity-60">
            <span className="shrink-0 text-[11px] text-slate-400" title={borrowedFrom ? `Speaks like ${borrowedFrom}` : undefined}>
              {borrowedFrom ? <SpeakerName name={borrowedFrom} /> : 'Main'} ·
            </span>
            <SelectedVoiceSummary voiceId={elVoiceId} availableVoices={availableVoices} compact />
          </span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      </button>
    );
  };

  // Ctrl+F on Review opens Find, unless a window is open over the page.
  useEffect(() => {
    if (activeStep !== 2 || reviewMode === 'qa') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setFindOpen(true);
      requestAnimationFrame(() => (document.getElementById('express-step2-search') as HTMLInputElement | null)?.focus());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeStep, reviewMode]);
  /** Dub & sync from any step: Sync's fit first, then the dub. One Even out loudness, on the voice panel, for every dub. */
  const startDub = () => {
    if (onSyncDub) void syncWithFit({ ...syncOptions, matchLoudness: dubMatchLoudness }, onSyncDub);
  };
  const dubBlockedReason = !onSyncDub ? 'Dubbing is not available.' : segments.length === 0 ? 'There are no cues to dub yet.' : null;
  /** Speakers sharing one voice sound alike: said on the Voice button and before Dub & sync. */
  const voiceWarn =
    multiSpeaker && new Set(speakers.map((sp) => activeJob?.cast?.[sp.name]?.voiceId || elVoiceId)).size < speakers.length
      ? 'Some speakers share one voice, so they will sound alike. Open Voice to give each their own.'
      : null;
  /** What Dub & sync will use, in brief: on Review's Dub & sync card and the Dub step before the first sync. */
  const dubChips = dubSettingsChips({
    options: syncOptions,
    voiceName: voiceShortName || null,
    modelName: ttsModelName ?? '',
    expression: onVoiceExpressionChange ? (takesCues || voiceExpression === 'off' ? voiceExpression : 'neutral') : null,
    quality: onDubAudioQualityChange ? dubAudioQuality : null,
  });
  /** How many Dub settings differ from their defaults: an amber dot on the Dub step's settings button. */
  const dubChanged = dubSettingsChanges({
    options: syncOptions,
    expression: onVoiceExpressionChange ? (takesCues || voiceExpression === 'off' ? voiceExpression : 'neutral') : null,
    voiceSettings: showVoiceSliders && onElVoiceSettingsChange ? { custom: Boolean(elVoiceSettings), shown: shownVoiceSettings } : null,
    loudnessOn: onDubMatchLoudnessChange ? dubMatchLoudness : null,
  }).total;
  const closeDubSettings = () => setDubSettingsOpen(false);
  /** Beside Dub & sync, on Review and on the Dub step before the first sync: the Dub settings window. */
  const dubSettingsButton = (
    <button
      type="button"
      onClick={() => setDubSettingsOpen(true)}
      disabled={isSyncing}
      aria-haspopup="dialog"
      aria-label="Dub settings"
      title={`Dub settings: ${dubChips.map(([name, value]) => `${name} ${value}`).join(' · ')}${dubChanged > 0 ? ` · ${dubChanged} changed from the defaults` : ''}`}
      className="relative w-9 h-9 shrink-0 flex items-center justify-center rounded-xl border border-slate-700 text-slate-300 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 cursor-default"
    >
      <SlidersHorizontal className="w-4 h-4" />
      {dubChanged > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400" />}
    </button>
  );
  // Before a sync, the preset the estimate suits: the lines as read against the original's.
  const prepSuggestion = linePreview
    ? presetSuggestion(linePreview.units.map((u) => ({ speech: u.read, srcStart: u.srcStart, srcEnd: u.srcEnd })))
    : null;
  /** Every setting Dub & sync uses: a window, from Review's Dub & sync and from the Dub step before the first sync. */
  const dubSettingsCard = activeJob ? (
          <DubSettingsCard
            disabled={isSyncing}
            multiSpeaker={multiSpeaker}
            cast={
              multiSpeaker && onCastChange ? (
                <CastCard
                  speakers={speakers}
                  cast={activeJob!.cast}
                  mainVoiceId={elVoiceId}
                  availableVoices={availableVoices}
                  disabled={isSyncing}
                  onPick={(speaker) => {
                    setCastPickFor(speaker);
                    setIsVoicePickerOpen(true);
                  }}
                  onUseMain={(speaker) => onCastChange(speaker, null)}
                  rates={speakerVoiceRates}
                  mainRate={voiceRate}
                />
              ) : undefined
            }
            voiceId={elVoiceId}
            availableVoices={availableVoices}
            voiceRateNote={!multiSpeaker && rateBasis === 'sample' && sampleRate ? `Reads ${sampleRate.syllablesPerSecond.toFixed(1)} syllables/s` : null}
            onChangeVoice={() => {
              setCastPickFor(null);
              setIsVoicePickerOpen(true);
            }}
            favourites={favoriteVoices}
            onPickVoice={onElVoiceIdChange}
            modelId={voiceEngine === 'elevenlabs' ? elModelId : undefined}
            models={elModels}
            onModelChange={onElModelIdChange}
            modelName={ttsModelName}
            expression={
              onVoiceExpressionChange && {
                value: voiceExpression,
                onChange: onVoiceExpressionChange,
                takesCues,
                cartesia: voiceEngine === 'cartesia',
                prep: expressionPrep && voiceExpression === 'natural' ? <ExpressionPrepNote view={expressionPrep} onSeeTags={seeExpressionTags} /> : null,
                notTagged,
              }
            }
            paceMatch={paceView ? { on: paceView.on, onChange: paceView.onSwitch, voiced: paceView.voiced } : undefined}
            voiceSettings={
              showVoiceSliders && onElVoiceSettingsChange
                ? {
                    shown: shownVoiceSettings,
                    custom: Boolean(elVoiceSettings),
                    isDefault: isElevenLabsDefault(shownVoiceSettings),
                    stabilityEnds: elModelId && performsAudioTags(elModelId) ? ['Creative', 'Robust'] : ['More variable', 'More stable'],
                    onChange: onElVoiceSettingsChange,
                    onDefaults: () => onElVoiceSettingsChange({ ...DEFAULT_VOICE_SETTINGS }),
                  }
                : undefined
            }
            loudness={onDubMatchLoudnessChange && { value: dubMatchLoudness, onChange: onDubMatchLoudnessChange }}
            quality={onDubAudioQualityChange && { value: dubAudioQuality, onChange: onDubAudioQualityChange, notice: dubQualityNotice }}
            mixPeak={multiSpeaker && onMixPeakChange ? <MixPeakChoice value={mixPeak} onChange={onMixPeakChange} disabled={isSyncing} /> : undefined}
            options={syncOptions}
            onOptionsChange={setSyncOptions}
            suggestion={prepSuggestion}
            suggestionEstimated
            paceDirection={voiceEngine === 'elevenlabs' && Boolean(elModelId && performsAudioTags(elModelId))}
            onOpenAllSettings={() => {
              // All sync settings: on the Dub step its own window; elsewhere the one the header's menu opens.
              setDubSettingsOpen(false);
              if (onDubStep) setCardSettingsRequest((n) => n + 1);
              else setSyncSettingsAlone(true);
            }}
            onClose={closeDubSettings}
          />
        ) : null;


  // A smaller video copy being made, or what came of it, on the file row (Add video window, Mock 2).
  const smallerParts = smallerVideoParts({
    job: activeJob ?? null,
    run: smallerRun,
    onStop: onStopSmaller,
    onSeen: onSmallerSeen,
    onAskAgain: onSmallerAskAgain,
  });

  // Keep background and the line downloads: Simple's Check and Pro's Save the dub / Edit timing use the same handlers.
  const background = backgroundOf(activeJob ?? null);
  const decodeBlob = async (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    try {
      return await decodeAudioBlobUrl(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const changeKeptBackground = (next: { edits: SyncEdits; tracks: AudioTrack[] } | null, label: string) => {
    const { onSyncEditsChange: change } = latestSimple.current;
    if (next && change) change(next.edits, label, next.tracks);
  };
  /** Keep background: ElevenLabs Stem Separation on the original, its voices left out, kept as the track `background`. Paid: only on the user's click. */
  const runKeepBackground =
    activeJob?.syncBank && onSyncEditsChange && syncAudio && activeJob.file
      ? async (signal: AbortSignal) => {
          const before = loadElevenCredits ? await loadElevenCredits().catch(() => null) : null;
          const source = activeJob.file!;
          const { background: sound, format } = await separateBackground(source, source.name || 'source', {
            apiKey: elApiKey || undefined,
            signal,
            decode: (data) => decodeBlob(new Blob([data])),
          });
          if (signal.aborted) throw new Error('Cancelled.');
          const after = loadElevenCredits ? await loadElevenCredits().catch(() => null) : null;
          const credits = before && after ? Math.max(0, after.used - before.used) : null;
          if (credits) saveStemCost(credits, sound.duration);
          const latest = latestSimple.current;
          const [info] = (await latest.syncAudio?.onImport([new File([floatWav(bufferChannels(sound), sound.sampleRate)], 'Background.wav', { type: 'audio/wav' })])) ?? [];
          if (!info) throw new Error('The background came back but could not be kept.');
          const now = latestSimple.current;
          const kept = keepBackground(now.job?.syncEdits, now.job?.syncAudioTracks, info);
          now.onSyncEditsChange?.(kept.edits, 'Keep background', kept.tracks);
          return { credits, format };
        }
      : undefined;
  const setKeptBackground = (patch: { gainDb?: number; muted?: boolean }) => {
    const now = latestSimple.current.job;
    changeKeptBackground(
      changeBackground(now?.syncEdits, now?.syncAudioTracks, patch),
      patch.muted !== undefined ? (patch.muted ? 'Mute background' : 'Unmute background') : 'Background volume'
    );
  };
  const removeKeptBackground = () => {
    const now = latestSimple.current.job;
    changeKeptBackground(dropBackground(now?.syncEdits, now?.syncAudioTracks), 'Remove background');
  };
  /** Music & effects: the background as separated, at its own rate (the user's volume is for the mix, not for M&E). */
  const downloadKeptBackground =
    background && activeJob
      ? async () => {
          const job = activeJob;
          try {
            await saveFileAs(
              async () => {
                let sound = await decodeBlob(background.blob);
                if (job.dubPart) {
                  const span = partSpan(job.segments, job.dubPart);
                  sound = sliceSeconds(sound, span.start, span.end);
                }
                return floatWav(bufferChannels(sound), sound.sampleRate);
              },
              `${projectFileStem(job)} - music and effects.wav`,
              { description: 'WAV audio', mime: 'audio/wav', extension: '.wav' }
            );
          } catch (err) {
            reportError(err, { title: 'Saving music & effects failed', safe: 'The background is unchanged.' });
          }
        }
      : undefined;
  /** One line as the dub plays it now (its volume, trims and moves in), cut from the rendered dub. */
  const downloadLine = activeJob?.syncedAudioUrl
    ? async (unit: SyncUnitReport) => {
        const job = activeJob;
        if (unit.placedStart === null || unit.placedEnd === null) return;
        const from = unit.placedStart;
        const to = unit.placedEnd;
        const number = segments.findIndex((seg) => String(seg.id) === unit.key) + 1;
        const url = job.syncedAudioUrl!;
        try {
          await saveFileAs(
            async () => audioBufferToWav(sliceSeconds(await decodeAudioBlobUrl(url), from, to)),
            `${projectFileStem(job)} - ${targetLanguage} - line ${number}.wav`,
            { description: 'WAV audio', mime: 'audio/wav', extension: '.wav' }
          );
        } catch (err) {
          reportError(err, { title: 'Download line failed', safe: 'The dub is unchanged.' });
        }
      }
    : undefined;
  /** Every placed line as the dub plays it now, numbered in order, one WAV each in a zip. */
  const placedLines = hasSyncReport ? (activeJob?.syncReport?.units ?? []).filter((unit) => unit.placedStart !== null && unit.placedEnd !== null) : [];
  const downloadLines = activeJob?.syncedAudioUrl
    ? async () => {
        const job = activeJob;
        const url = job.syncedAudioUrl!;
        const placed = placedLines;
        try {
          await saveFileAs(
            async () => {
              const whole = await decodeAudioBlobUrl(url);
              const width = String(placed.length).length;
              return zipFiles(
                placed.map((unit, i) => ({
                  name: `${String(i + 1).padStart(width, '0')} - ${fileSafe(unit.speaker || 'line')}.wav`,
                  blob: audioBufferToWav(sliceSeconds(whole, unit.placedStart!, unit.placedEnd!)),
                }))
              );
            },
            `${projectFileStem(job)} - ${targetLanguage} - lines.zip`,
            { description: 'Zip file', mime: 'application/zip', extension: '.zip' }
          );
        } catch (err) {
          reportError(err, { title: 'Download lines failed', safe: 'The dub is unchanged.' });
        }
      }
    : undefined;
  const backgroundWindow =
    backgroundOpen && runKeepBackground ? (
      <ProBackgroundWindow
        background={background ?? null}
        seconds={activeJob?.audioBuffer?.duration || duration}
        loadCredits={loadElevenCredits}
        onKeep={runKeepBackground}
        onChange={setKeptBackground}
        onRemove={removeKeptBackground}
        onDownload={() => void downloadKeptBackground?.()}
        onClose={() => setBackgroundOpen(false)}
      />
    ) : null;

  // Simple Mode: the same project through five pages, run by the same handlers Pro's buttons use.
  if (uiMode === 'simple') {
    const job = activeJob ?? null;
    const units = hasSyncReport ? job?.syncReport?.units ?? [] : [];
    const bank = job?.syncBank ?? null;
    const lockedKeys = new Set(Object.entries(job?.syncEdits ?? {}).filter(([, edit]) => edit?.locked).map(([key]) => key));
    /** The dub as it plays now with the background under it at its level, cut to the part dubbed; 32-bit float WAV. */
    const dubWithBackground = async (): Promise<Blob> => {
      const now = latestSimple.current.job;
      const kept = backgroundOf(now);
      if (!now?.syncedBlob || !kept) throw new Error('There is no dub or no background to mix.');
      let mixed = await mixBackground(await decodeBlob(now.syncedBlob), await decodeBlob(kept.blob), kept.gainDb);
      if (now.dubPart) {
        const span = partSpan(now.segments, now.dubPart);
        mixed = sliceSeconds(mixed, span.start, span.end);
      }
      return floatWav(bufferChannels(mixed), mixed.sampleRate);
    };
    const backgroundAudible = Boolean(background && !background.muted && job?.syncedBlob);
    const saveWithBackground = async (mp3: boolean) => {
      if (!job) return;
      try {
        await saveFileAs(
          async () => {
            const wav = await dubWithBackground();
            return mp3 ? apiPostBlobAudio('/audio/mp3', wav) : wav;
          },
          `${projectFileStem(job)} - ${targetLanguage} - with background.${mp3 ? 'mp3' : 'wav'}`,
          mp3 ? { description: 'MP3 audio', mime: 'audio/mpeg', extension: '.mp3' } : { description: 'WAV audio', mime: 'audio/wav', extension: '.wav' }
        );
      } catch (err) {
        reportError(err, { title: 'Saving the dub with its background failed', safe: 'The dub and the background are unchanged; Dub only still saves the dub alone.' });
      }
    };
    const voiceName =
      availableVoices.find((voice) => voice.voice_id === elVoiceId)?.name ?? POPULAR_ELEVENLABS_VOICES.find((voice) => voice.id === elVoiceId)?.name ?? null;
    return (
      <SimpleMode
        job={job}
        segments={segments}
        uploadArea={<MediaStrip hero file={null} audioBuffer={null} onFileSelect={onFileSelect} onLoadSample={onLoadSampleSession} reading={reading} />}
        languages={languages}
        sourceLanguage={sourceLanguage}
        targetLanguage={targetLanguage}
        onSourceLanguageChange={onSourceLanguageChange}
        onTargetLanguageChange={onTargetLanguageChange}
        multiSpeakerInput
        voiceName={voiceName}
        speakers={
          transcribed && multiSpeaker
            ? setupSpeakers.map((sp) => {
                const first = segments.filter((seg) => speakerOf(seg) === sp.name).sort((a, b) => a.startTime - b.startTime)[0];
                const voiceId = voiceOfSpeaker(sp.name);
                const full = (availableVoices.find((v) => v.voice_id === voiceId)?.name || POPULAR_ELEVENLABS_VOICES.find((v) => v.id === voiceId)?.name || 'Voice').trim();
                return {
                  name: sp.name,
                  color: sp.color,
                  cues: sp.cues,
                  seconds: sp.seconds,
                  voiceName: full.split(/\s+[-–—|]\s+/)[0] || full,
                  firstLine: first ? { start: first.startTime, end: first.endTime, text: (first.textSource || first.originalText || '').trim() } : null,
                };
              })
            : []
        }
        renderSpeakerVoicePicker={(speaker, anchor, close) => (
          <AnchoredPopover anchor={anchor} onClose={close} width={620} height={560} label={`Voice for ${speaker}`}>
            <VoiceSelectorCard
              elVoiceId={voiceOfSpeaker(speaker)}
              // The main voice picked for a speaker leaves them on it, as the Cast does.
              onElVoiceIdChange={(id) => {
                onCastChange?.(speaker, id === elVoiceId ? null : id);
                close();
              }}
              heading={`Voice for ${speaker}`}
              shortlist
              layout="list"
              compact
              pinnedVoiceIds={setupPinnedVoices}
              availableVoices={availableVoices}
              loading={voicesLoading}
              targetLanguage={targetLanguage}
              voiceEngine={voiceEngine}
              onVoiceEngineChange={onVoiceEngineChange}
              className="h-full"
            />
          </AnchoredPopover>
        )}
        renderSpeakerVoiceTry={(speaker) => tryControls(speaker)}
        scriptUnits={simpleReading ? linePreview?.units ?? null : null}
        onShorter={async (unit, avoid) => (await suggestLine(unit, avoid, 'shorter', 1))[0]?.text ?? null}
        onCheckWording={(unit, text) => checkLine(unit, { text }, 'shorter')}
        onUseWording={(unit, text) => useLine(unit, text)}
        onRestoreTexts={restoreCueTexts}
        onAutoCast={
          availableVoices.length > 0 && onUpdateJobFields
            ? (run) => {
                // The speaker heard most keeps the main voice; everyone else without one of their own gets a different voice.
                const cast = { ...(activeJob?.cast || {}) };
                const need = setupSpeakers.slice(1).filter((sp) => !cast[sp.name]?.voiceId);
                const picked = pickDistinctVoices(availableVoices, need.length, {
                  language: targetLanguage,
                  engine: voiceEngine,
                  taken: [elVoiceId, ...Object.values(cast).map((c) => c.voiceId)],
                });
                need.forEach((sp, i) => {
                  if (picked[i]) cast[sp.name] = { voiceId: picked[i].voice_id };
                });
                onUpdateJobFields({ cast, simpleRun: { ...run, voicesAuto: true } });
              }
            : undefined
        }
        renderVoicePicker={(anchor, close) => (
          <AnchoredPopover anchor={anchor} onClose={close} width={620} height={560} label="Voice">
            <VoiceSelectorCard
              elVoiceId={elVoiceId}
              onElVoiceIdChange={(id) => {
                onElVoiceIdChange(id);
                close();
              }}
              shortlist
              layout="list"
              compact
              pinnedVoiceIds={setupPinnedVoices}
              availableVoices={availableVoices}
              loading={voicesLoading}
              targetLanguage={targetLanguage}
              voiceEngine={voiceEngine}
              onVoiceEngineChange={onVoiceEngineChange}
              className="h-full"
            />
          </AnchoredPopover>
        )}
        transcribed={transcribed}
        scriptPending={awaitingScript}
        hasDub={hasSyncReport}
        isTranscribing={isTranscribing}
        isTranslating={Boolean(isTranslatingLanguage)}
        dubRunning={dubRunning}
        transcribeStatus={pipelineStatus}
        translationProgress={translationProgress}
        syncProgress={syncProgress}
        onSetRun={(run) => onUpdateJobFields?.({ simpleRun: run })}
        onSetDubPart={(part) => onUpdateJobFields?.({ dubPart: part })}
        onRetranslateCues={(cues, signal) =>
          retranslateCues(cues, {
            sourceLanguage: job?.detectedLanguage || sourceLanguage || '',
            targetLanguage,
            customPrompt: job?.customPrompt || customPrompt || '',
            signal,
          }).then((result) => result.segments)
        }
        onHearOriginal={(start, end) => onPlaySegmentSolo({ id: 'listen-again', startTime: start, endTime: end, duration: end - start })}
        onTranscribe={onAutoTranscribe}
        // Simple translates with Natural: whole sentences in spoken language, checked lightly; about half Full's time.
        onTranslate={() => (onTranslateTranscript ? onTranslateTranscript({ natural: true }) : Promise.reject(new Error('Translation is not available.')))}
        elevenEstimate={elevenEstimate}
        onElevenTranslate={onElevenTranslate}
        onCancelEleven={onCancelEleven}
        onStartDub={startDub}
        onCancelTranscription={onCancelTranscription}
        onCancelTranslation={onCancelTranslation}
        onCancelSync={onCancelSync}
        renderScriptPaste={(open, onClose) => (
          <CustomScriptAlignModal
            isOpen={open}
            onClose={onClose}
            segments={segments}
            targetLanguage={targetLanguage}
            audioDuration={job?.audioBuffer?.duration}
            onApplyAlignedScript={(items) => {
              handleApplyAlignedSegments(items);
              onClose();
            }}
          />
        )}
        units={units}
        player={{
          currentTime,
          isPlaying,
          getLiveTime,
          playbackRate,
          duration: duration || job?.audioBuffer?.duration || 0,
          onSeek,
          onTogglePlay,
          onPlaybackRateChange,
          trackMode,
          onTrackModeChange,
          levels: mixerLevels,
          onLevelChange: onMixerLevelChange,
        }}
        video={reviewVideo.video}
        onUpdateSegment={onUpdateSegment}
        onSplitSegment={(id, halves) =>
          onReplaceSegments(latestSegments.current.flatMap((seg) => (String(seg.id) === String(id) ? halves : [seg])))
        }
        onRedoLine={onApplySyncLine}
        busyLineKey={syncTakesBusy}
        lockedKeys={lockedKeys}
        onToggleLock={
          bank && onSyncEditsChange
            ? (key) => {
                const edits = job?.syncEdits ?? null;
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (lockedKeys.has(key)) onSyncEditsChange(releaseLines(edits, [key], bank) ?? {}, `Unlock line ${number}`);
                else onSyncEditsChange(lockLines(edits, [key], bank), `Lock line ${number}`);
              }
            : undefined
        }
        onMoveLine={
          bank && onSyncEditsChange
            ? (key, delta) => {
                const next = Math.abs(delta) >= 0.005 ? moveLine(job?.syncEdits, key, delta, bank) : null;
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Move line ${number}`);
              }
            : undefined
        }
        onTrimLine={
          bank && onSyncEditsChange
            ? (key, box) => {
                const next = trimLineTo(job?.syncEdits, key, box, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Trim line ${number}`);
              }
            : undefined
        }
        onEditLines={
          bank && onSyncEditsChange
            ? (changes, label) => {
                // As Edit timing writes them: the lines' parts replaced, each line's lock as it was.
                const edits = job?.syncEdits ?? {};
                const next = { ...edits };
                for (const [key, parts] of Object.entries(changes)) next[key] = { ...edits[key], parts, locked: edits[key]?.locked ?? false };
                onSyncEditsChange(next, label);
              }
            : undefined
        }
        snap={onUpdateJobFields ? !job?.syncSnapOff : undefined}
        onSnapChange={onUpdateJobFields && ((on) => onUpdateJobFields({ syncSnapOff: on ? null : true }))}
        speakerLevels={
          job?.syncBaseReport?.mix && onSpeakerLevelChange && onSpeakerMonitorChange
            ? { levels: job.syncSpeakerLevels || {}, monitor: speakerMonitor || {}, onLevel: onSpeakerLevelChange, onMonitor: onSpeakerMonitorChange }
            : undefined
        }
        trimmedKeys={new Set(trimmedKeys(job?.syncEdits))}
        lineClips={
          bank
            ? Object.fromEntries(
                Object.keys(job?.syncEdits ?? {})
                  .map((key) => [key, lineClips(job?.syncEdits, key, bank)] as const)
                  .filter(([, clips]) => clips.length > 1)
              )
            : undefined
        }
        onSplitLine={
          bank && onSyncEditsChange
            ? (key, t) => {
                const next = splitLine(job?.syncEdits, key, t, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Cut line ${number}`);
              }
            : undefined
        }
        onJoinClips={
          bank && onSyncEditsChange
            ? (key, clipId) => {
                const next = joinAt(job?.syncEdits, key, clipId, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Join line ${number}`);
              }
            : undefined
        }
        onMoveClip={
          bank && onSyncEditsChange
            ? (key, clipId, delta) => {
                const next = moveClip(job?.syncEdits, key, clipId, delta, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Move part of line ${number}`);
              }
            : undefined
        }
        onRegenerateTrim={onRegenerateTrim}
        history={onReviewHistory ? { undoLabel: reviewUndo.undoLabel, redoLabel: reviewUndo.redoLabel, onUndo: reviewUndo.undo, onRedo: reviewUndo.redo } : undefined}
        pendingWordKeys={new Set(syncPendingWords)}
        lineGains={Object.fromEntries(units.map((unit) => [unit.key, lineGainDb(job?.syncEdits, unit.key)]))}
        mutedKeys={new Set(mutedLineKeys(job?.syncEdits))}
        onSetLineGain={
          bank && onSyncEditsChange
            ? (key, db) => {
                const next = setLineGain(job?.syncEdits, key, db, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, `Line ${number} volume`);
              }
            : undefined
        }
        onSetLineMuted={
          bank && onSyncEditsChange
            ? (key, muted) => {
                const next = setLineMuted(job?.syncEdits, key, muted, bank);
                const number = segments.findIndex((seg) => String(seg.id) === key) + 1;
                if (next) onSyncEditsChange(next, muted ? `Take out line ${number}` : `Put back line ${number}`);
              }
            : undefined
        }
        onDownloadLine={downloadLine}
        loadCredits={loadElevenCredits}
        onDownloadMp3={hasSyncReport ? (backgroundAudible ? () => saveWithBackground(true) : onDownloadMp3) : undefined}
        onDownloadSpeakers={
          job && (job.syncedStems?.length ?? 0) > 1
            ? async () => {
                const stems = job.syncedStems ?? [];
                try {
                  await saveFileAs(
                    () =>
                      zipFiles(
                        stems.map((stem) => ({
                          name: `${projectFileStem(job)} - ${targetLanguage} - ${fileSafe(stem.speaker)}.${audioFileExtension(stem.blob)}`,
                          blob: stem.blob,
                        }))
                      ),
                    `${projectFileStem(job)} - ${targetLanguage} - speakers.zip`,
                    { description: 'Zip file', mime: 'application/zip', extension: '.zip' }
                  );
                } catch (err) {
                  reportError(err, { title: 'Download speakers failed', safe: 'The dub is unchanged.' });
                }
              }
            : undefined
        }
        onDownloadLines={downloadLines}
        onDownloadScriptCsv={() => handleExportTargetScript('csv')}
        background={background}
        onKeepBackground={runKeepBackground}
        onSetBackground={setKeptBackground}
        onRemoveBackground={removeKeptBackground}
        onDownloadBackground={downloadKeptBackground}
        onDownloadDubOnly={onDownloadWav}
        languageFamily={languageFamily}
        onOpenProject={onOpenProject}
        onAddLanguage={onAddLanguage}
        onOpenPro={() => {
          onUiModeChange?.('pro');
          if (hasSyncReport) setStepOverride(3);
        }}
        onDownloadWav={backgroundAudible ? () => void saveWithBackground(false) : onDownloadWav}
        onDownloadSrt={onDownloadSrt}
        renderVideoExport={
          reviewVideo.video && job
            ? (onClose) => (
                <SimpleVideoExport
                  video={reviewVideo.video!}
                  dub={job.syncedBlob ?? null}
                  mixDub={backgroundAudible ? dubWithBackground : undefined}
                  audioReady={!syncEditStatus || syncEditStatus.state === 'ready'}
                  length={duration || job.audioBuffer?.duration || 0}
                  style={captionStyle}
                  mix={videoMix}
                  name={`${projectFileStem(job)} - ${targetLanguage}`}
                  trim={job.dubPart ? partSpan(job.segments, job.dubPart) : null}
                  onClose={onClose}
                  onError={(err) => reportError(err, { title: 'Export MP4 failed', safe: 'The dub and the video are unchanged.' })}
                />
              )
            : null
        }
        onNewDub={onResetSession}
      />
    );
  }

  /** The cast, one row per speaker: on Source & voice, and narrow (rows wrap) in Turbo's Voices panel in Video edit. */
  // After the transcript, even with one speaker: the Cast is where every voice is picked.
  const renderCast = (narrow: boolean) =>
    transcribed && activeJob && setupSpeakers.length > 0 ? (
            <section aria-label="Cast" className="bg-slate-900/90 border border-edge rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 flex flex-wrap items-center gap-2 border-b border-edge">
                <span className="text-[13px] font-semibold text-slate-100">Cast</span>
                <span className="text-[11.5px] text-slate-500">
                  {multiSpeaker
                    ? `${setupSpeakers.length} speakers · anyone without their own voice speaks like ${borrowedFrom ?? 'the main voice'}`
                    : // Transcribe always listens closer; a voice it still missed is given by hand.
                      '1 speaker heard · someone else speaks too? Give their lines to Speaker 2 in the transcript’s Edit'}
                </span>
                <span className="ml-auto flex items-center gap-1.5">
                  {onApplySavedCast && listening > 0 ? (
                    <span className="text-[11px] text-slate-400 flex items-center gap-1" role="status">
                      <Ear className="w-3 h-3 animate-pulse" /> Listening to {listening} speaker{listening === 1 ? '' : 's'}…
                    </span>
                  ) : onApplySavedCast && heardToUse.length > 0 && genderMatters ? (
                    <button
                      type="button"
                      onClick={useAllHeard}
                      title={heardToUse.map((s) => `${s.name}: ${genderShort(heardGender(s.name)!)}`).join(', ')}
                      className="h-7 px-2.5 rounded-lg bg-indigo-500 text-white text-[11.5px] font-medium hover:bg-indigo-400 flex items-center gap-1 cursor-default"
                    >
                      <Check className="w-3 h-3" /> Use what was heard ({heardToUse.length})
                    </button>
                  ) : null}
                  {onApplySavedCast && unheard.length > 0 && listening === 0 && activeJob.audioBuffer && (
                    <button
                      type="button"
                      onClick={() => listenToSpeakers(unheard)}
                      title="Listen to each speaker in the original and suggest man or woman, and voices to match. Nothing changes until you accept."
                      className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-300 hover:bg-slate-800 flex items-center gap-1 cursor-default"
                    >
                      <Ear className="w-3 h-3" /> Man or woman?
                    </button>
                  )}
                  {onApplySavedCast && (
                    <SavedCastMenu
                      speakers={setupSpeakers.map((s) => s.name)}
                      cast={activeJob.cast}
                      profiles={activeJob.speakerProfiles}
                      onApply={onApplySavedCast}
                    />
                  )}
                </span>
              </div>

              <div role="list">
                {setupSpeakers.map((s, i) => {
                  // The lead's row is the main voice itself (unless an older project gave them their own).
                  const isMain = s.name === leadSpeaker && !leadOwnVoice;
                  const own = isMain ? undefined : activeJob.cast?.[s.name]?.voiceId;
                  const on = pickFor === s.name;
                  const profile = activeJob.speakerProfiles?.[s.name];
                  const ownSettings = Boolean(ownSettingsOf(profile));
                  const heard = heardGender(s.name);
                  const alike = sharedVoices.find((g) => g.least.name === s.name);
                  return (
                    <div key={s.name} role="listitem" className={`${i > 0 ? 'border-t border-edge' : ''} ${on ? 'bg-indigo-500/[0.04]' : ''}`}>
                      <div className={`px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 ${narrow ? '' : 'md:grid md:grid-cols-[minmax(9rem,1fr)_auto_minmax(14rem,1.4fr)_auto]'}`}>
                        {/* Who: colour, name, how much they say */}
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="w-3 h-3 rounded-full shrink-0 ring-2 ring-black/30" style={{ backgroundColor: s.color }} />
                          <div className="min-w-0">
                            <div className="truncate text-[13.5px] font-semibold text-slate-100" title={s.name}>
                              <SpeakerName name={s.name} />
                            </div>
                            <div className="flex items-center gap-1.5" title={`${s.name} says ${Math.round(s.share * 100)}% of the speech`}>
                              <span className="w-14 h-1 rounded-full bg-slate-800 overflow-hidden">
                                <span className="block h-full rounded-full" style={{ width: `${Math.round(s.share * 100)}%`, backgroundColor: s.color }} />
                              </span>
                              <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">{Math.round(s.share * 100)}%</span>
                            </div>
                          </div>
                        </div>

                        {/* Man or woman: only where the dub language shows it */}
                        {genderMatters && onSpeakerProfileChange ? (
                          <div role="radiogroup" aria-label={`${s.name} speaks as`} className="h-8 flex items-center bg-slate-950 border border-edge rounded-lg p-0.5 gap-0.5">
                            {(['man', 'woman'] as const).map((g) => {
                              const set = profile?.gender === g;
                              const suggested = !profile?.gender && heard === g;
                              return (
                                <button
                                  key={g}
                                  type="button"
                                  role="radio"
                                  aria-checked={set}
                                  onClick={() => onSpeakerProfileChange(s.name, { gender: set ? undefined : g })}
                                  title={
                                    set
                                      ? 'Click again to clear'
                                      : suggested
                                        ? `Heard as ${genderShort(g).toLowerCase()} in the original. Click to set it.`
                                        : `The ${targetLanguage} translation says ${s.name}'s words about themself as a ${genderShort(g).toLowerCase()}`
                                  }
                                  className={`h-full px-2.5 rounded-md text-[12px] font-medium cursor-default transition-colors ${
                                    set
                                      ? 'bg-slate-800 text-slate-100'
                                      : suggested
                                        ? 'text-indigo-200 outline-1 outline-dashed outline-indigo-400/60 -outline-offset-2'
                                        : 'text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  {genderShort(g)}
                                  {suggested && '?'}
                                </button>
                              );
                            })}
                          </div>
                        ) : narrow ? null : (
                          <span className="hidden md:block" />
                        )}

                        {/* Their voice: the main voice (the lead), their own, or borrowed from the lead */}
                        <div className="min-w-0 flex items-center gap-1.5">
                          {voiceButton(isMain ? null : s.name)}
                          {own && onCastChange && (
                            <button
                              type="button"
                              onClick={() => onCastChange(s.name, null)}
                              title={borrowedFrom ? `Voice this speaker like ${borrowedFrom}` : 'Voice this speaker with the main voice'}
                              aria-label={borrowedFrom ? `Voice ${s.name} like ${borrowedFrom}` : `Voice ${s.name} with the main voice`}
                              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {alike && (
                            <span
                              className="shrink-0 flex items-center gap-1 text-[11px] text-amber-300"
                              title={`${s.name} (${alike.least.cues} line${alike.least.cues === 1 ? '' : 's'}) shares a voice with ${alike.others.join(', ')}, so they will sound alike. Give ${s.name} their own voice.`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" /> Same as {alike.others[0]}
                            </span>
                          )}
                        </div>

                        {/* Hear: the original, the dub voice on a line; then the details */}
                        <div className={`flex items-center gap-1.5 ${narrow ? '' : 'md:justify-end'}`}>
                          <button
                            type="button"
                            onClick={() => hearSpeaker(s.name)}
                            title={`Play ${s.name}'s longest line in the original`}
                            className="h-8 px-2.5 rounded-lg border border-edge bg-slate-950/60 hover:bg-slate-800 text-[12px] font-medium text-slate-300 flex items-center gap-1.5 shrink-0 cursor-default"
                          >
                            <Ear className="w-3.5 h-3.5" /> Original
                          </button>
                          {tryControls(isMain ? null : s.name)}
                          <button
                            type="button"
                            onClick={() => setSetupPickFor(on ? null : s.name)}
                            aria-expanded={on}
                            title={on ? 'Close the details' : `${s.name}'s details: voices to match, own speed, stability and style`}
                            aria-label={`${s.name}'s details`}
                            className={`relative w-8 h-8 flex items-center justify-center rounded-lg border shrink-0 cursor-default transition-colors ${
                              on ? 'border-indigo-500/70 bg-indigo-500/15 text-indigo-200' : 'border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                            }`}
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            {ownSettings && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-500" title="Own voice settings" />}
                          </button>
                        </div>
                      </div>

                      {on && onSpeakerProfileChange && (
                        <div className={`px-4 pb-3.5 pt-1 ${narrow ? '' : 'md:pl-[2.6rem]'}`}>
                          <div className="rounded-xl border border-edge bg-slate-950/60 px-4 py-3">
                            <SpeakerCastCard
                              inRow
                              speaker={s.name}
                              profile={profile}
                              showGender={genderMatters}
                              targetLanguage={targetLanguage}
                              controls={ownSettingControls}
                              onHear={() => hearSpeaker(s.name)}
                              onChange={(patch) => onSpeakerProfileChange(s.name, patch)}
                              heard={heardOf(s.name)}
                              onListen={activeJob.audioBuffer ? () => listenToSpeakers([s.name]) : undefined}
                              voiceIdeas={isMain || onCastChange ? voiceIdeasFor(s.name) : undefined}
                              currentVoiceId={isMain ? elVoiceId : own}
                              onPickVoice={isMain ? onElVoiceIdChange : onCastChange ? (id) => onCastChange(s.name, id) : undefined}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
    ) : null;
  /** The voice list, under the voice button that opened it (the main voice, or a speaker's). */
  const voicePopover = voicePop ? (
            <AnchoredPopover
              anchor={voicePop.anchor}
              onClose={() => setVoicePop(null)}
              width={620}
              height={560}
              label={voicePop.speaker ? `Voice for ${voicePop.speaker}` : 'Voice'}
            >
              <VoiceSelectorCard
                elVoiceId={voicePop.speaker ? activeJob?.cast?.[voicePop.speaker]?.voiceId || elVoiceId : elVoiceId}
                // Picking the main voice for a speaker leaves them on it, so they follow it if it changes.
                onElVoiceIdChange={(id) => {
                  const who = voicePop.speaker;
                  if (who && onCastChange) onCastChange(who, id === elVoiceId ? null : id);
                  else onElVoiceIdChange(id);
                  setVoicePop(null);
                  voicePop.anchor.focus();
                }}
                heading={
                  voicePop.speaker || borrowedFrom ? (
                    // The main voice is the lead speaker's row in the Cast.
                    <>
                      Voice for{' '}
                      <SpeakerChip
                        speaker={speakerByName.get((voicePop.speaker || borrowedFrom)!)}
                        name={(voicePop.speaker || borrowedFrom)!}
                      />
                    </>
                  ) : (
                    'Main voice'
                  )
                }
                shortlist
                layout="list"
                compact
                pinnedVoiceIds={setupPinnedVoices}
                availableVoices={availableVoices}
                loading={voicesLoading}
                targetLanguage={targetLanguage}
                voiceEngine={voiceEngine}
                onVoiceEngineChange={onVoiceEngineChange}
                className="h-full"
              />
            </AnchoredPopover>
  ) : null;

  /** Turbo's Voices panel: the cast (the lead's row is the main voice); before the dub, and in Video edit after it. */
  const turboVoicesPanel = (afterDub: boolean) => (
    <>
      {renderCast(true)}
      {voicePopover}
      <p className="text-[11.5px] text-slate-500 leading-snug">
        {!transcribed
          ? 'Voices are picked after the transcript: each speaker found gets a row here. Transcribe on the Media panel.'
          : afterDub
            ? 'The dub made already keeps the voices it was made with. Dub & sync again, on the Dub panel, voices the lines with the ones here.'
            : 'Dub & sync, on the Dub panel, voices each line with the voices here.'}
      </p>
    </>
  );
  /** Turbo's Dub panel before the dub: what Dub & sync will use, and starting it. Video edit opens when it is made. */
  const turboPrepDubPanel = () => {
    const blocked = openUpTo < 3 ? lockedWhy[3] ?? 'Translate or paste the script first' : dubBlockedReason;
    return (
      <>
        <div className="rounded-xl border border-edge p-3 flex flex-col gap-2 min-w-0">
          <span className="text-xs text-slate-400">Dub &amp; sync will use</span>
          <div className="flex flex-wrap gap-1.5">
            {dubChips.map(([name, value]) => (
              <span key={name} className="px-2 h-6 rounded-md bg-white/5 border border-edge text-[11.5px] text-slate-300 flex items-center gap-1">
                <span className="text-slate-500">{name}</span> {value}
              </span>
            ))}
          </div>
          {linePreview && (
            <p className="text-[11.5px] text-slate-500 leading-snug">
              {linePreview.summary.long > 0 || linePreview.summary.short > 0
                ? `Estimated: ${linePreview.summary.long} line${linePreview.summary.long === 1 ? '' : 's'} may run long, ${linePreview.summary.short} short.`
                : 'Estimated: every line fits its room.'}
            </p>
          )}
          {voiceWarn && <p className="text-[11.5px] text-amber-300 leading-snug">{voiceWarn}</p>}
        </div>
        <div className="flex items-center gap-2">
          {dubSettingsButton}
          <button
            type="button"
            disabled={Boolean(blocked) || autoFitting}
            title={blocked ?? 'Voice every line and fit it to the original; Video edit opens here when the dub is made'}
            onClick={() => {
              startDub();
              setTurboAfterDub(true);
              setTurboPick('dub');
            }}
            className="flex-1 h-9 rounded-xl bg-indigo-500 text-white text-[13px] font-semibold hover:bg-indigo-400 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
          >
            <AudioLines className="w-4 h-4" />
            {autoFitting ? 'Getting ready…' : 'Dub & sync'}
          </button>
        </div>
        {blocked && <p className="text-[11.5px] text-slate-500 leading-snug">{blocked}</p>}
      </>
    );
  };
  /** Turbo's Media panel: the file (or a drop area), its picture, the languages and speakers, and Transcribe. */
  const turboMediaPanel = () => {
    const field = 'flex flex-col gap-1.5 min-w-0';
    return (
      <>
        {activeJob ? (
          <MediaStrip
            file={activeJob.file ?? null}
            audioBuffer={activeJob.audioBuffer ?? null}
            onFileSelect={onFileSelect}
            onLoadSample={onLoadSampleSession}
            spans={setupWaveSpans}
            reading={reading}
          />
        ) : (
          <MediaStrip hero file={null} audioBuffer={null} onFileSelect={onFileSelect} onLoadSample={onLoadSampleSession} reading={reading} />
        )}
        {activeJob && !reviewVideo.video && (
          <div className="rounded-xl border border-edge p-3 flex flex-col gap-2 min-w-0">
            <span className="text-xs text-slate-400">Picture</span>
            <p className="text-[11.5px] text-slate-500 leading-snug">
              Sound only. Add the video to see it here and to edit the dub in Video edit; it stays silent and is kept with the project.
            </p>
            <button
              type="button"
              onClick={() => reviewVideo.pick()}
              className="self-start h-8 px-3 rounded-lg border border-edge text-[12.5px] text-slate-200 hover:bg-white/5 hover:text-white flex items-center gap-1.5 cursor-default"
            >
              <Film className="w-3.5 h-3.5" /> Add the video
            </button>
          </div>
        )}
        <section aria-label="Spoken language and Transcribe" className="rounded-xl border border-edge p-3 flex flex-col gap-3 min-w-0">
          {/* Only what Transcribe needs: the dub language is picked at Translate, on the Script panel. */}
          <div className={field}>
              <label htmlFor="turbo-source-lang" className="text-xs text-slate-400" title="Auto detect works for most talks. Set the language when speakers mix languages.">
                Spoken in
              </label>
              <Select
                id="turbo-source-lang"
                value={sourceLanguage}
                onChange={(v) => onSourceLanguageChange?.(v)}
                disabled={!onSourceLanguageChange}
                className="w-full"
                rememberAs="spoken-language"
                options={[{ value: '', label: 'Auto detect' }, { value: 'English', label: 'English' }, ...languageOptions(languages)]}
              />
          </div>
          {activeJob &&
            (isTranscribing ? (
              <div className="flex items-center gap-2">
                <span role="status" className="flex-1 flex items-center gap-2 text-[13px] text-slate-300">
                  <RefreshCw className="w-4 h-4 animate-spin text-indigo-300" />
                  Transcribing…
                </span>
                {onCancelTranscription && (
                  <button
                    type="button"
                    onClick={onCancelTranscription}
                    className="h-9 px-3 flex items-center gap-1.5 rounded-xl border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 cursor-default"
                  >
                    <X className="w-4 h-4" /> Cancel
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  // Transcribing again replaces the cues, and with them any script on them.
                  if (
                    transcribed &&
                    !awaitingScript &&
                    !window.confirm(
                      scriptIsCustom
                        ? 'Transcribe again? The new transcript replaces the current cues and your aligned script. You can paste the script again afterwards.'
                        : 'Transcribe again? The new transcript replaces the current cues and their translation.'
                    )
                  ) {
                    return;
                  }
                  await onAutoTranscribe();
                }}
                title={transcribed ? undefined : 'Nothing is sent to ElevenLabs until you press this.'}
                className={`h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-default active:translate-y-px ${
                  transcribed ? 'border border-edge text-slate-200 hover:bg-white/5' : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                <Mic className="w-4 h-4" />
                {transcribed ? 'Transcribe again' : 'Transcribe'}
              </button>
            ))}
          {transcribed && !isTranscribing && (
            <p className="text-[11.5px] text-slate-500 leading-snug">
              {segments.length} lines{multiSpeaker ? ` · ${speakers.length} speakers` : ''}. The Script panel has them.
            </p>
          )}
          {transcriptionCancelled && !isTranscribing && (
            <p className="text-[11.5px] text-amber-300" role="status">
              Transcription cancelled. {transcribed ? 'The transcript you had is kept.' : 'Press Transcribe to start again.'}
            </p>
          )}
        </section>
      </>
    );
  };

  const turboTranslate = async () => {
    const options = { fast: turboTranslateMode === 'fast', natural: turboTranslateMode === 'natural' };
    if (turboTranslated) {
      retranslateFromReview(turboTranslateMode);
      return;
    }
    try {
      if (onTranslateTranscript) await onTranslateTranscript(options);
      else if (onRetranslateSegments) await onRetranslateSegments(customPrompt || '', options);
    } catch {
      // The failure is shown in the job's warning banner.
    }
  };
  /** Over Turbo's Script panel: how to translate and Translate (or Translate again), Style, and Paste script. */
  const turboScriptToolbar = (
    <>
      {/* The dub language lives with Translate: Transcribe doesn't need it. */}
      <span className="w-[8.5rem] shrink-0" title="Dub into">
        <Select
          id="turbo-dub-lang"
          value={targetLanguage}
          onChange={onTargetLanguageChange}
          disabled={Boolean(isTranslatingLanguage)}
          ariaLabel="Dub into"
          size="sm"
          className="w-full"
          rememberAs="dub-language"
          options={languageOptions(languages)}
        />
      </span>
      <TranslationModeSelect id="turbo-translation-mode" value={turboTranslateMode} onChange={setTurboTranslateMode} disabled={Boolean(isTranslatingLanguage)} className="w-[7.5rem]" />
      {isTranslatingLanguage ? (
        <>
          <span role="status" className="flex items-center gap-1.5 text-[12px] text-slate-300 min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300 shrink-0" />
            <span className="truncate">
              Translating{translationProgress && translationProgress.total > 0 ? ` · ${translationProgress.done} of ${translationProgress.total}` : '…'}
            </span>
          </span>
          {onCancelTranslation && (
            <button type="button" onClick={onCancelTranslation} className="h-8 px-2.5 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-white/5 flex items-center gap-1 cursor-default">
              <X className="w-3.5 h-3.5" /> Stop
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => void turboTranslate()}
          disabled={segments.length === 0 || (!onTranslateTranscript && !onRetranslateSegments)}
          title={
            turboTranslated
              ? `Translate every line again into ${targetLanguage}. This uses translation credits and replaces the wording here.`
              : `Translate the lines into ${targetLanguage}. This uses translation credits.`
          }
          className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-default ${
            turboTranslated ? 'border border-edge text-slate-200 hover:bg-white/5' : 'bg-indigo-600 hover:bg-indigo-500 text-white'
          }`}
        >
          <Languages className="w-3.5 h-3.5" />
          {turboTranslated ? 'Translate again' : 'Translate'}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          if (onOpenPromptModal) onOpenPromptModal();
          else setIsLocalPromptModalOpen(true);
        }}
        title={`Translation style: ${promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID)}`}
        className="h-8 px-2.5 rounded-lg border border-edge text-[12px] text-slate-300 hover:bg-white/5 hover:text-white flex items-center gap-1.5 cursor-default"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" /> Style
      </button>
      <button
        type="button"
        onClick={() => {
          setAlignHandOff(null);
          setIsAlignModalOpen(true);
        }}
        disabled={segments.length === 0}
        title="Use your own script: paste it and it is placed on the lines"
        className="h-8 px-2.5 rounded-lg border border-edge text-[12px] text-slate-300 hover:bg-white/5 hover:text-white disabled:opacity-40 flex items-center gap-1.5 cursor-default"
      >
        <FileText className="w-3.5 h-3.5" /> Paste script
      </button>
    </>
  );
  const segmentOf = (key: string) => latestSegments.current.find((seg) => String(seg.id) === key) ?? null;
  /** A line's words typed in Turbo's Script panel: the dub's words, as Review's text box saves them. */
  const turboLineText = (key: string, text: string) => {
    const seg = segmentOf(key);
    if (seg) onUpdateSegment(seg.id, { textTarget: text, targetText: text });
  };
  /** Enter in a line: cut at the caret, the original and its time cut at the matching word gap (as Review's Enter). */
  const turboSplitLine = (key: string, value: string, caret: number): string | null => {
    const seg = segmentOf(key);
    if (!seg) return null;
    const result = splitCueAtDub(seg, value.slice(0, caret), value.slice(caret), `${seg.id}-${Date.now().toString(36)}`);
    if (!result) return null;
    onReplaceSegments(latestSegments.current.flatMap((s) => (String(s.id) === key ? [result.first, result.second] : [s])));
    return String(result.second.id);
  };
  /** Under the open line: Shorter, Longer, Same length, and the wordings they bring, as on Review. */
  /** The line typed in on Script: Shorter, Longer and Same length as small icons beside it; the wordings asked for under it. */
  const turboLineTools = (key: string, place: TurboLineToolsPlace) => {
    const seg = segmentOf(key);
    if (!seg) return null;
    const { cps, ...line } = reviewLineOf(seg, getTargetText(seg), getSourceText(seg));
    const fix = { ...reviewFixes.controlsFor(line), onEdit: () => document.querySelector<HTMLTextAreaElement>('[data-turbo-line-text]')?.focus() };
    if (fix.state.kind === 'idle') return place === 'side' ? <WordingButtons unit={line} onSuggest={fix.onSuggest} icons tiny /> : null;
    return place === 'below' ? <LineFixControls unit={line} cps={cps} {...fix} icons /> : null;
  };
  /** Turbo Script's Script view: Review's own, long paragraphs with the original beside the dub, narrowed by the panel's find words. */
  const turboScriptView = (layout: TurboScriptLayout, query: string, fontPx: number) => {
    const needle = query.trim().toLowerCase();
    const ids = new Set(
      segments
        .filter((seg) => !needle || `${getTargetText(seg)} ${getSourceText(seg)} ${seg.speaker ?? ''}`.toLowerCase().includes(needle))
        .map((seg) => String(seg.id))
    );
    if (ids.size === 0) return <p className="p-4 text-[12px] text-slate-500">No line has that.</p>;
    return (
      <ScriptTableView
        segments={segments}
        visibleIds={ids}
        sourceLanguage={activeJob?.detectedLanguage || activeJob?.sourceLanguage || sourceLanguage}
        targetLanguage={targetLanguage}
        getSourceText={getSourceText}
        getTargetText={getTargetText}
        onUpdateLines={handleUpdateLines}
        getPacing={(seg, text) => {
          const pace = cuePace(seg, text);
          return pace.lineKey ? { level: pace.level, cps: pace.cps, endsEarlyBy: pace.endsEarly ? pace.underflow : null, lineKey: pace.lineKey } : linePacingOf(seg, text);
        }}
        fastLabel={linePreview ? 'too long' : 'too fast'}
        activeSegmentId={activeSegmentId}
        isPlaying={isPlaying}
        onSeek={seekSource}
        onPlayPassage={handlePlayPassage}
        onTogglePlay={onTogglePlay}
        fontSize={fontPx}
        narrow={layout === 'panel'}
        onOpenKeyboard={onOpenPhoneticKeyboard}
      />
    );
  };
  /** Who says a line, changed right on Turbo's Script panel (Review's picker): the next Dub & sync voices it with that speaker's voice. */
  const turboSpeaker = (key: string) => {
    if (!speakersEditable) return null;
    const seg = segmentOf(key);
    if (!seg) return null;
    return (
      <SpeakerPicker
        value={speakerOf(seg)}
        speakers={speakers}
        onChange={(speaker) => onUpdateSegment(seg.id, { speaker })}
        newSpeaker={nextSpeakerName}
        chip
      />
    );
  };
  const turboPrepScriptProps = {
    toolbar: turboScriptToolbar,
    renderSpeaker: turboSpeaker,
    onEdit: undefined,
    onLineText: turboTranslated ? turboLineText : undefined,
    onSplitLine: turboTranslated ? turboSplitLine : undefined,
    renderLineTools: turboTranslated ? turboLineTools : undefined,
    renderScriptView: turboTranslated ? turboScriptView : undefined,
  };
  /** In Video edit the words can still be changed (the next Sync voices the lines changed); cutting a line waits for Sync again. */
  const turboEditScriptProps = { onEdit: undefined, onLineText: turboLineText, renderSpeaker: turboSpeaker, renderScriptView: turboScriptView };
  /** Turbo's Dub panel: Dub & sync's progress while it runs; once synced with no video, Sync again and Save; before, what it will use and starting it. */
  const turboDubPanel = () => {
    if (syncPage.show)
      return (
        <SyncProgressPage
          run={syncRun}
          progress={syncProgress}
          reading={readProgress}
          waitingFor={syncWaitingFor}
          isCancelling={isCancellingSync}
          onCancel={() => onCancelSync?.()}
          done={syncPage.done}
          onOpen={syncPage.open}
          characters={dubCharacterCount}
          about={[voiceShortName, ttsModelName, multiSpeaker && `${speakers.length} speakers`, syncOptions.voicing === 'continuous' ? 'one continuous read' : 'line by line']
            .filter(Boolean)
            .join(' · ')}
          suggesting={syncOptions.suggest || syncOptions.suggestLonger}
        />
      );
    if (hasSyncReport && (turboDubTools.current.sync || turboDubTools.current.save))
      return (
        <>
          <div className="rounded-xl border border-edge p-3 flex flex-wrap items-center gap-2 min-w-0">{turboDubTools.current.sync}</div>
          <div className="rounded-xl border border-edge p-3 flex flex-wrap items-center gap-2 min-w-0">{turboDubTools.current.save}</div>
          {!reviewVideo.video && <p className="text-[11.5px] text-slate-500 leading-snug">Add the video on Media to edit the dub in Video edit: each line, captions, texts and the mix.</p>}
        </>
      );
    return turboPrepDubPanel();
  };
  return (
    <div className="w-full flex-1 flex flex-col space-y-4 sm:space-y-5">
      {/* ========================================================================= */}
      {/* STEP 1: MEDIA, LANGUAGES & VOICE */}
      {/* ========================================================================= */}
      {activeStep === 1 && !turbo && (
        // One centred column from the top, the same before and after a file is added.
        <div className="w-full max-w-[68rem] mx-auto flex-1 flex flex-col gap-4 animate-in fade-in duration-200">
          <MediaStrip
            // Before a file: the drop area is the page's main thing (Mock A).
            hero={!activeJob}
            heroLarge
            file={activeJob?.file ?? null}
            audioBuffer={activeJob?.audioBuffer ?? null}
            onFileSelect={onFileSelect}
            onLoadSample={onLoadSampleSession}
            spans={setupWaveSpans}
            meta={smallerParts.meta}
            extra={smallerParts.extra}
            reading={reading}
            // The step's main button sits on the file's row, so it never scrolls away however long the setup gets.
            action={
              activeJob ? (
                isTranscribing ? (
                  <>
                    <span role="status" className="flex items-center gap-2 text-[13px] text-slate-300">
                      <RefreshCw className="w-4 h-4 animate-spin text-indigo-300" />
                      Transcribing…
                    </span>
                    {onCancelTranscription && (
                      <button
                        type="button"
                        onClick={onCancelTranscription}
                        className="h-10 px-3 flex items-center gap-1.5 rounded-xl border border-slate-700 text-[13px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 hover:border-rose-500/50 transition-colors cursor-default"
                      >
                        <X className="w-4 h-4" />
                        Cancel
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {/* The language ElevenLabs listens for: the one thing Transcribe needs. The dub language is picked at Translate. */}
                    <span className="w-36 shrink-0" title="Spoken in. Auto detect works for most talks. Set the language when speakers mix languages.">
                      <Select
                        id="express-wizard-source-lang-select"
                        value={sourceLanguage}
                        onChange={(v) => onSourceLanguageChange?.(v)}
                        disabled={!onSourceLanguageChange}
                        ariaLabel="Spoken in"
                        className="w-full"
                        rememberAs="spoken-language"
                        options={[{ value: '', label: 'Auto detect' }, { value: 'English', label: 'English' }, ...languageOptions(languages)]}
                      />
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        // Transcribing again replaces the cues, and with them any script on them.
                        if (
                          transcribed &&
                          !awaitingScript &&
                          !window.confirm(
                            scriptIsCustom
                              ? 'Transcribe again? The new transcript replaces the current cues and your aligned script. You can paste the script again afterwards.'
                              : 'Transcribe again? The new transcript replaces the current cues and their translation.'
                          )
                        ) {
                          return;
                        }
                        // Once transcribed, the app opens Review itself.
                        await onAutoTranscribe();
                      }}
                      title={transcribed ? undefined : 'Nothing is sent to ElevenLabs until you press this.'}
                      className="h-10 px-5 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors cursor-default active:translate-y-px"
                    >
                      <Mic className="w-4 h-4" />
                      <span>{transcribed ? 'Transcribe again' : 'Transcribe audio'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                )
              ) : undefined
            }
          />
          {smallerParts.below}
          {/* No file yet: the header's Projects button sits here as a strip under the drop area, its width (Mock C). */}
          {!activeJob && onOpenProjects && (
            <ProjectsStrip projects={projects} onOpenProject={onOpenProject} onOpenAll={onOpenProjects} />
          )}
          {transcriptionCancelled && !isTranscribing && (
            <p className="-mt-2 px-1 text-xs text-amber-300" role="status">
              Transcription cancelled. {transcribed ? 'The transcript you had is kept.' : 'Press Transcribe audio to start again.'}
            </p>
          )}

          {/* The cast: one row per speaker (who, man or woman, their voice, hear it). Settings opens the speaker's details under the row. */}
          {renderCast(false)}

          {voicePopover}
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 2: PRO REVIEW & TRANSLATION POLISH */}
      {/* ========================================================================= */}
      {activeStep === 2 && activeJob && !turbo && (
        <div
          ref={reviewFitRef}
          className={`flex-1 flex flex-col gap-4 animate-in fade-in duration-200 ${reviewFitHeight ? 'min-h-0' : ''}`}
          style={reviewFitHeight ? { height: reviewFitHeight, flex: 'none' } : undefined}
        >
          {/*
            Review's setup, out of the editor's way: back a step, and the script
            and its translation in a window in the middle. They
            sit in the app bar, so they take no row above the player.
          */}
          {!awaitingScript &&
            (() => {
              const inBar = Boolean(stepHeaderSlot);
              const button = inBar
                ? 'h-[34px] min-w-0 px-3 rounded-full border border-edge hover:bg-slate-800/60 text-[12.5px] text-slate-200 flex items-center gap-1.5 whitespace-nowrap cursor-default'
                : 'h-9 px-3 rounded-xl border border-edge bg-slate-900 hover:bg-slate-800 text-[13px] text-slate-200 flex items-center gap-2 cursor-default';
              const setup = (
                <>
                  {/* In the app bar the steps already go back to Source & voice, so only the window row has its own Back */}
                  {!inBar && (
                    <button
                      type="button"
                      onClick={() => setStepOverride(1)}
                      className={`group ${button} pl-2 gap-1.5`}
                      title="Back to step 1: the source, speakers and voices"
                    >
                      <ChevronLeft className="w-4 h-4 text-slate-400 transition-transform group-hover:-translate-x-0.5" />
                      <span className="text-slate-400">Back to</span> Source &amp; voice
                    </button>
                  )}
                  {!inBar && <span className="flex-1" />}
                  <button
                    type="button"
                    onClick={() => setReviewWindow('translation')}
                    className={button}
                    title={`Translation: ${languageLabel} · ${scriptIsCustom ? 'Your script' : promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID)}. Style, the dub language, Re-translate, Paste script`}
                  >
                    <Languages className="w-4 h-4 text-slate-400 shrink-0" />
                    {inBar ? (
                      // In the app bar: the icon and the language only; "Translation" and the style are in the tooltip.
                      <span className="truncate max-w-[12rem]">{targetLanguage}</span>
                    ) : (
                      <>
                        Translation
                        <span className="text-slate-400 truncate max-w-[14rem]">
                          · {languageLabel} · {scriptIsCustom ? 'Your script' : promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID)}
                        </span>
                      </>
                    )}
                  </button>
                  {inBar && <span className="w-px h-6 bg-slate-800 mx-0.5" aria-hidden="true" />}
                </>
              );
              return stepHeaderSlot ? createPortal(setup, stepHeaderSlot) : <div className="flex flex-wrap items-center gap-2">{setup}</div>;
            })()}

          <ReviewTranslationPanel
            key={activeJob?.id}
            open={reviewWindow === 'translation'}
            onClose={() => setReviewWindow(null)}
            scriptIsCustom={scriptIsCustom}
            translationStyleName={promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID)}
            onChangeStyle={() => {
              setReviewWindow(null);
              if (onOpenPromptModal) onOpenPromptModal();
              else setIsLocalPromptModalOpen(true);
            }}
            targetLanguage={targetLanguage}
            languages={languages}
            onTargetLanguageChange={onTargetLanguageChange}
            hasSegments={segments.length > 0}
            isTranslating={Boolean(isTranslatingLanguage)}
            onCancelTranslation={onCancelTranslation}
            onRetranslate={onRetranslateSegments ? retranslateFromReview : undefined}
            onPasteScript={() => {
              setReviewWindow(null);
              setIsAlignModalOpen(true);
            }}
          />


          {/* Interactive Audio Waveform & Pro Audition Player */}
          {/*
            The waveform, cues and clock of the track being heard. Once there is a
            script it sits at the bottom, under the list and the video, like a
            video editor's timeline, and its lanes can be put away (Mock C).
          */}
          <div className={awaitingScript ? 'contents' : 'order-last shrink-0'}>
          <ReviewWaveformPlayer
            timelineOptional={!awaitingScript}
            docked={!awaitingScript}
            barEnd={
              awaitingScript || reviewVideoDocked ? undefined : !reviewVideo.video ? (
                <button
                  type="button"
                  onClick={() => {
                    dockReviewVideo(true);
                    reviewVideo.pick();
                  }}
                  className="h-[30px] px-2.5 flex items-center gap-1.5 rounded-lg text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800 whitespace-nowrap cursor-default"
                  title="Watch the video beside the lines while they play. It stays silent and is kept with the project."
                >
                  <Film className="w-3.5 h-3.5" /> Add video
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => dockReviewVideo(true)}
                  className="h-[30px] px-2.5 flex items-center gap-1.5 rounded-lg text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800 whitespace-nowrap cursor-default"
                  title="Show the video beside the lines"
                >
                  <Film className="w-3.5 h-3.5" /> Show video
                </button>
              )
            }
            audioBuffer={heardBuffer}
            segments={heardCues}
            currentTime={currentTime}
            getLiveTime={getLiveTime}
            duration={heardDuration}
            isPlaying={isPlaying}
            onTogglePlay={onTogglePlay}
            onSeek={onSeek}
            onSelectSegment={(seg) => {
              // The cue list scrolls to the card; the page, and with it the player, stays put.
              scrollWithin(document.getElementById(`cue-card-${seg.id}`), 'center', true);
            }}
            targetLanguage={targetLanguage}
            playbackRate={playbackRate}
            onPlaybackRateChange={onPlaybackRateChange}
            loop={reviewLoop}
            onLoopChange={setReviewLoop}
            transportElsewhere={reviewPlayOnVideo}
            toolsSlot={reviewPlayOnVideo ? reviewToolsSlot : null}
            editSlot={reviewPlayOnVideo ? reviewEditSlot : null}
            sensitivity={analysisSensitivity}
            onSensitivityChange={onSensitivityChange}
            onDragCut={!hearingDub && !awaitingScript ? cueEditing.dragCut : undefined}
            selectedCutId={hearingDub ? null : cueEditing.boundaryId}
            // Each line as Sync will place it, on the original's clock: picked here, it opens in the list below.
            belowWave={
              linePreview && !hearingDub && !awaitingScript
                ? ({ start, span, time, layers }) => (
                    <DubEstimateLane
                      units={linePreview.units}
                      windowStart={start}
                      windowSeconds={span}
                      selectedKey={selectedLineKey}
                      currentKey={linePreview.units.find((u) => time >= u.srcStart && time < Math.max(u.nextStart ?? -Infinity, u.srcEnd))?.key}
                      onSelect={pickReviewLine}
                      look={laneView}
                      drag={laneDrag}
                      setDrag={setLaneDrag}
                      onPlace={placeLine}
                      onCut={cutLine}
                      cutGhost={cutGhost}
                      // Bars: words typed in a line's bar go into the script, spread over its cues as a wording is.
                      onEditLine={(u, text) => applyPreviewLine(u, text)}
                      onSkipPause={skipPauseCut}
                      placeDrag={placeDrag}
                      setPlaceDrag={setPlaceDrag}
                      snapTimes={sourceWordStarts}
                      onStretch={stretchLine}
                      stretchDraft={stretchDraft}
                      setStretchDraft={setStretchDraft}
                      layers={layers}
                      rateMarks="drag"
                      segments={segments}
                      onMarkPauses={(u) => markPausesOf([u])}
                      marking={pauseMarking}
                      unmarkable={noMarkButton}
                    />
                  )
                : undefined
            }
            // The lines' pauses in a row of their own, so they never cover a line.
            cuePace={linePreview && !hearingDub ? (seg) => cuePace(seg) : undefined}
            fastLabel={linePreview && !hearingDub ? 'Too long' : 'Too fast'}
            lineSpans={reviewLineSpans}
            pausesRow={
              linePreview && !hearingDub && !awaitingScript
                ? ({ start, span }) => <PauseTicksLane units={linePreview.units} segments={segments} windowStart={start} windowSeconds={span} />
                : undefined
            }
            // Blocks: the original's words in the waveform's place, coloured like their dub below.
            sourceLane={
              linePreview && !hearingDub && !awaitingScript && laneView === 'blocks'
                ? ({ start, span, layers }) => (
                    <SourceLineLane units={linePreview.units} segments={segments} windowStart={start} windowSeconds={span} look="blocks" numbers={layers.numbers} />
                  )
                : undefined
            }
            // Bars: under the waveform, the original in chunks split at every pause its speaker makes, each as long as its words.
            sourceRow={
              linePreview && !hearingDub && !awaitingScript && laneView === 'bars'
                ? ({ start, span, layers }) => (
                    <SourceLineLane units={linePreview.units} segments={segments} windowStart={start} windowSeconds={span} look="bars" numbers={layers.numbers} />
                  )
                : undefined
            }
            // In the timeline's View menu: Wave, Blocks or Bars, right where the lanes change.
            laneSwitch={linePreview && !hearingDub && !awaitingScript ? <LaneViewSwitch view={laneView} onChange={setLaneView} /> : undefined}
            // In the play row, where the caption was: the picked line, its fit against its room and what fixes it, and its speed.
            caption={
              linePreview && !hearingDub && !awaitingScript && selectedLine ? (
                <LineFitRow
                  unit={selectedLine}
                  source={lineSourceOf(selectedLine)}
                  cues={cueRangeOf(selectedLine)}
                  fix={lineFixes.controlsFor(selectedLine)}
                  onStretch={(unit, rate) => stretchLine(unit, rate)}
                  onOpen={pickReviewLine}
                />
              ) : undefined
            }
            // Under the play row, once asked for: the picked line's wordings.
            footer={
              linePreview && !hearingDub && !awaitingScript ? (
                <LineFitWordings unit={selectedLine} cps={linePreview.charsPerSecond} fix={selectedLine ? lineFixes.controlsFor(selectedLine) : null} />
              ) : undefined
            }
            // Split, Undo and History in the player's top bar, not a bar of their own.
            headerStart={!awaitingScript && !hearingDub ? <CueEditButtons editing={cueEditing} history={reviewUndo} tiles={reviewPlayOnVideo} /> : undefined}
            extraHints={!awaitingScript && !hearingDub ? REVIEW_EDIT_HINTS : undefined}
            // Who speaks when, as a thin line under the waveform; the rest of Speakers is in its window.
            speakerRow={
              multiSpeaker && !hearingDub
                ? ({ start, span }) => <SpeakerStrip segments={segments} colorOf={speakerColorOf} filter={speakerFilter} overlapIds={overlapIds} windowStart={start} windowSeconds={span} />
                : undefined
            }
          />
          </div>

          {!awaitingScript && (
            <CueEditNotice editing={cueEditing} segments={segments} cueNumber={(id) => (cueIndexById.get(String(id)) ?? 0) + 1} />
          )}

          {/* A translation running from Review: how far it is, and Cancel. The lines change only once it finishes. */}
          {!awaitingScript && isTranslatingLanguage && (
            <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-slate-900/90 border border-indigo-500/40 rounded-2xl px-3 py-2 text-[13px]">
              <RefreshCw className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
              <span className="text-slate-100">
                {translationProgress?.step === 'check' ? 'Checking meaning and length' : `Translating to ${targetLanguage}`}
                {(() => {
                  const fraction = translationFraction(translationProgress);
                  return fraction === null ? '…' : ` · ${Math.round(fraction * 100)}%`;
                })()}
              </span>
              <span className="text-slate-400 flex-1 min-w-[12rem]">Your lines stay as they are until it finishes.</span>
              {onCancelTranslation && (
                <button
                  type="button"
                  onClick={onCancelTranslation}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-600 hover:bg-slate-800 text-[12.5px] font-medium text-slate-100 cursor-default"
                  title="Stop the translation. Nothing it did is applied."
                >
                  <X className="w-3.5 h-3.5" /> Cancel
                </button>
              )}
              <FastTranslationPreview text={translationProgress?.preview} />
            </div>
          )}

          {/* Speakers: who speaks, their filter, names and merges, in a window from the list's Speakers button */}
          {multiSpeaker && (
            <CenteredPanel open={reviewWindow === 'speakers'} onClose={() => setReviewWindow(null)} label="Speakers" className="max-w-[46rem] w-full">
            <SpeakerBar
              bare
              speakers={speakers}
              segments={segments}
              duration={activeJob.audioBuffer?.duration || duration}
              currentTime={sourceClockTime}
              onSeek={seekSource}
              filter={speakerFilter}
              onFilterChange={(filter) => {
                setSpeakerFilter(filter);
                setCurrentPage(1);
              }}
              slipCount={speakerSlips.size}
              slipsShown={slipsOnly}
              onShowSlips={() => {
                setSlipsOnly((on) => !on);
                setReviewMode('table');
                setCurrentPage(1);
              }}
              onRenameSpeaker={onRenameSpeaker}
              overlapIds={overlapIds}
              voiceMatches={voiceMatches}
              onHearSpeaker={!hearingDub ? hearSpeaker : undefined}
              voiceFlagCount={voiceFlags.size}
              voiceShown={voiceOnly}
              onShowVoice={() => {
                setVoiceOnly((on) => !on);
                setReviewMode('table');
                setCurrentPage(1);
              }}
              onFixByVoice={() => {
                const target = new Map([...voiceFlags].map(([id, flag]) => [id, flag.suggested]));
                onReplaceSegments(latestSegments.current.map((seg) => (target.has(String(seg.id)) ? { ...seg, speaker: target.get(String(seg.id)) } : seg)));
              }}
            />
            </CenteredPanel>
          )}

          {speakersEditable && selectedCues.size > 0 && (
            <CueSelectionBar
              count={selectedCues.size}
              speakers={speakers}
              shownCount={filteredSegments.length}
              onAssign={(speaker) => {
                assignSpeaker(selectedCues, speaker);
                setSelectedCues(new Set());
              }}
              onSelectShown={() => setSelectedCues(new Set(filteredSegments.map((seg) => String(seg.id))))}
              onClear={() => setSelectedCues(new Set())}
              newSpeaker={nextSpeakerName}
            />
          )}

          {/*
            Transcribed but no script yet: the user chooses automatic
            translation or their own script before the editor opens.
          */}
          {awaitingScript ? (
            <>
            <TargetScriptChoice
              key={activeJob.id}
              segments={segments}
              spokenLanguage={activeJob.detectedLanguage || activeJob.sourceLanguage || ''}
              targetLanguage={targetLanguage}
              languages={languages}
              onTargetLanguageChange={onTargetLanguageChange}
              isTranscribing={isTranscribing}
              pipelineStatus={pipelineStatus}
              isTranslating={Boolean(isTranslatingLanguage)}
              translationProgress={translationProgress}
              onCancelTranslation={onCancelTranslation}
              translationStyleName={promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID)}
              translationSummary={translationSummary}
              translationReady={translationReady}
              onOpenPromptModal={() => {
                if (onOpenPromptModal) onOpenPromptModal();
                else setIsLocalPromptModalOpen(true);
              }}
              voiceRate={voiceRate?.rate ?? null}
              voiceName={voiceShortName}
              ownVoiceRates={multiSpeaker ? Object.values(speakerVoiceRates || {}).filter((state) => state.rate).length : 0}
              fitToVoice={fitTranslationToVoice}
              onFitToVoiceChange={onFitTranslationToVoiceChange}
              onTranslate={async (mode) => {
                const options = { fast: mode === 'fast', natural: mode === 'natural' };
                if (onTranslateTranscript) await onTranslateTranscript(options);
                else if (onRetranslateSegments) await onRetranslateSegments(customPrompt || '', options);
              }}
              onUseOwnScript={(script) => {
                setAlignHandOff(script ? { ...script, n: Date.now() } : null);
                setIsAlignModalOpen(true);
              }}
              onSeek={seekSource}
              activeSegmentId={activeSegmentId}
              onExport={onExportTranscript}
              onApplySegments={applyTranscriptEdit}
              transcriptCuts={activeJob.transcriptCuts}
              onHear={(start, end) => onPlaySegmentSolo({ id: 'cut', startTime: start, endTime: end, duration: end - start })}
              getPlayhead={() => getSourceLiveTime?.() ?? sourceClockTime}
              elevenCard={elevenTranslationCard}
            />
          </>
          ) : (
          /* Workspace: cue editor and review panel share one height, so neither leaves a gap */
          <div
            className={`grid grid-cols-1 lg:grid-cols-[var(--review-cols)] gap-4 ${reviewFitHeight ? 'flex-1 min-h-0' : 'lg:h-[calc(100vh-7rem)] lg:min-h-[600px]'}`}
            style={
              {
                // The list, the docked video beside it, and the Grammar panel while a check is open.
                '--review-cols': ['minmax(0,1fr)', reviewVideoDocked ? 'clamp(24rem,40vw,52rem)' : null, grammar ? 'clamp(21rem,18vw,25rem)' : null]
                  .filter(Boolean)
                  .join(' '),
              } as React.CSSProperties
            }
          >
            <section
              aria-label="Translation cues"
              className="flex flex-col min-h-0 h-[78vh] lg:h-auto bg-slate-900/90 border border-edge rounded-2xl overflow-hidden"
            >
              {/* Toolbar */}
              <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3 border-b border-edge">
                {/* Views: a line under the one open, quiet counts (a red count only for QA blockers) */}
                <div role="group" aria-label="View" className="flex items-center gap-4 max-w-full overflow-x-auto [scrollbar-width:none]">
                  {REVIEW_VIEWS.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={reviewMode === id}
                      onClick={() => setReviewMode(id)}
                      className={`flex items-center gap-1.5 h-8 border-b-2 text-xs font-medium whitespace-nowrap transition-colors cursor-default ${
                        reviewMode === id ? 'border-slate-400 text-slate-100' : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                      {id === 'qa' &&
                        (qaBlockingCount > 0 ? (
                          <span className="px-1.5 rounded-md bg-rose-600 text-white text-[10px] font-mono font-semibold leading-4">
                            {qaBlockingCount}
                          </span>
                        ) : qaReport.warningCount > 0 ? (
                          <span className="flex items-center gap-1 text-[11px] font-mono text-slate-400 tabular-nums" title={`${qaReport.warningCount} warnings`}>
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500/80" />
                            {qaReport.warningCount}
                          </span>
                        ) : (
                          <Check className="w-3 h-3 text-slate-400" />
                        ))}
                    </button>
                  ))}
                </div>

                {/* Cues holding other cues' words: the count goes to the first, Spread all spreads every one. */}
                {reviewMode !== 'qa' && spreadAllProgress && (
                  <div className="flex items-center">
                    <div className="h-8 pl-2.5 pr-3 flex items-center gap-2 rounded-l-xl border border-amber-700/70 bg-amber-950/60 text-xs font-medium text-amber-300 whitespace-nowrap">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Spreading {Math.min(spreadAllProgress.done + 1, spreadAllProgress.total)} of {spreadAllProgress.total}
                      <span className="w-20 h-1 rounded-full bg-amber-950 overflow-hidden">
                        <span className="block h-full bg-amber-500 transition-all" style={{ width: `${(spreadAllProgress.done / spreadAllProgress.total) * 100}%` }} />
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        stopSpreadAll.current = true;
                      }}
                      title="Stop after the passage being placed. Passages placed so far go in; the rest stay as they are."
                      className="h-8 px-2.5 rounded-r-xl border border-l-0 border-slate-600 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition-colors cursor-default"
                    >
                      Stop
                    </button>
                  </div>
                )}
                {reviewMode !== 'qa' && !spreadAllProgress && stuckRuns.size > 0 && (
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => {
                        const first = segments[Math.min(...[...stuckRuns.values()].map((run) => run.cue))];
                        if (first) handleJumpToCue(first);
                      }}
                      title="A paragraph pasted as one line sits in one cue, and the cues next to it are empty. Go to the first one."
                      className="h-8 px-2.5 flex items-center gap-1.5 rounded-l-xl border border-amber-700/70 bg-amber-950/60 text-xs font-medium text-amber-300 hover:bg-amber-900/70 transition-colors cursor-default whitespace-nowrap"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {stuckRuns.size} {stuckRuns.size === 1 ? "cue holds" : "cues hold"} other cues' words
                    </button>
                    <button
                      type="button"
                      onClick={spreadAll}
                      disabled={spreadingId !== null}
                      title="Place every stuck passage over the cues it says, by meaning, each cue the words of its English. No word changes; a passage that can only be guessed stays as it is. One Undo."
                      className="h-8 px-2.5 flex items-center gap-1.5 rounded-r-xl border border-l-0 border-amber-600 bg-amber-600 text-xs font-medium text-white hover:bg-amber-500 disabled:opacity-60 transition-colors cursor-default whitespace-nowrap"
                    >
                      <Rows3 className="w-3.5 h-3.5" />
                      Spread all
                    </button>
                  </div>
                )}

                {reviewMode !== 'qa' && pauseMarking.size > 0 && (
                  <button
                    type="button"
                    onClick={stopPauseMarks}
                    title="Stop marking. Lines already marked keep their marks; Undo takes them off."
                    className="h-8 px-2.5 flex items-center gap-1.5 rounded-xl border border-indigo-600 bg-indigo-950 text-xs font-medium text-indigo-300 hover:bg-indigo-600 hover:text-white transition-colors cursor-default whitespace-nowrap"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Marking {pauseMarking.size} · Stop
                  </button>
                )}

                {/* Icons only (Mock B, 2026-11-27): Find, Show, Speakers, Grammar, More, each named in its hover tip */}
                <div className="ml-auto flex items-center gap-0.5 rounded-xl border border-edge p-0.5">
                  {reviewMode !== 'qa' && (
                    <>
                      {/* Find opens here in the bar; its icon is in the ⋯ (2026-12-07) */}
                      {(findOpen || searchQuery) && (
                        <div className="relative w-56 max-w-[40vw]">
                          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="express-step2-search"
                            type="text"
                            autoFocus
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onBlur={() => !searchQuery && setFindOpen(false)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Escape') return;
                              e.stopPropagation();
                              setSearchQuery('');
                              setFindOpen(false);
                            }}
                            placeholder={reviewMode === 'script' ? 'Find in script' : 'Find in cues'}
                            className="w-full h-7 bg-slate-950 border border-edge rounded-[9px] pl-8 pr-7 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                setFindOpen(false);
                              }}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-200 cursor-default"
                              aria-label="Clear search"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}

                      <GrammarCheckButton
                        picked={selectedCues.size}
                        shown={filteredSegments.length}
                        total={segments.length}
                        busy={Boolean(grammar?.running)}
                        onStart={startGrammarCheck}
                      />

                      {paceView && <TagsButton on={paceView.on} open={tagsOpen} onOpen={() => setTagsOpen((open) => !open)} />}

                      <span className="w-px h-4 bg-edge mx-0.5" aria-hidden="true" />
                    </>
                  )}

                  {/* How the list looks: line details, text size, estimate, lanes, phonetic, Word */}
                  <ReviewViewMenu
                    detailed={reviewDetailed}
                    onDetailed={setReviewDetailed}
                    stacked={cuesStacked}
                    onStacked={reviewMode === 'table' ? setCuesStacked : undefined}
                    fontPx={reviewFontPx}
                    fontMin={REVIEW_FONT_MIN}
                    fontMax={REVIEW_FONT_MAX}
                    fontDefault={REVIEW_FONT_DEFAULT}
                    onFontPx={setReviewFontPx}
                    estimate={<EstimateSwitch method={estimateMethod} onChange={changeEstimateMethod} />}
                    onOpenKeyboard={onOpenPhoneticKeyboard ? () => onOpenPhoneticKeyboard() : undefined}
                    phoneticName={phoneticName}
                    onSaveScript={reviewMode !== 'qa' ? () => setSaveScriptOpen(true) : undefined}
                    top={
                      reviewMode === 'qa' ? undefined : (
                        <>
                          {/* Find opens its box in the bar, where the list it narrows is */}
                          {!(findOpen || searchQuery) && (
                            <button
                              type="button"
                              data-menu-close
                              onClick={() => setFindOpen(true)}
                              className="mb-1 h-8 px-2.5 flex items-center gap-2 rounded-[9px] border border-edge bg-slate-950 text-[12.5px] text-slate-500 hover:border-slate-600 hover:text-slate-300 cursor-text"
                            >
                              <Search className="w-3.5 h-3.5" />
                              {reviewMode === 'script' ? 'Find in script' : 'Find in cues'}
                              <span className="ml-auto font-mono text-[10.5px] text-slate-500 border border-slate-700 rounded px-1">Ctrl F</span>
                            </button>
                          )}

                      {/* One filter, its counts in lines once the Sync fit is worked out (as the strip counts them), else in cues */}
                      <ShowLinesMenu
                        row
                        value={pacingFilter}
                        onChange={(id) => setPacingFilter(id)}
                        bar={
                          !awaitingScript && linePreview ? (
                            <span className="flex w-[18px] h-1 rounded overflow-hidden">
                              <FitBar className="w-full" parts={greyFitParts(fitBarParts(linePreview))} />
                            </span>
                          ) : undefined
                        }
                        loading={!awaitingScript && !linePreview && syncPreview.loading}
                        footer={
                          awaitingScript ? undefined : (
                            <FitMenuFooter
                              preview={linePreview}
                              error={syncPreview.error}
                              rateBasis={rateBasis}
                              basis={
                                linePreview
                                  ? `${estimateBasis(linePreview, rateBasis, expertBasis, mainPace?.lines)}${
                                      linePreview.placedShare < 1 ? `, each line at ${Math.round(linePreview.placedShare * 100)}% of its read once placed` : ''
                                    }.`
                                  : undefined
                              }
                              toFix={{
                                shorter: linesToFix.filter((u) => lineFixes.directionOf(u) === 'shorter').length,
                                longer: linesToFix.filter((u) => lineFixes.directionOf(u) === 'longer').length,
                              }}
                              onFixAll={() => {
                                lineFixes.suggestAll(linesToFix);
                                setReviewMode('table');
                                setPacingFilter('fix');
                              }}
                            />
                          )
                        }
                        options={[
                          { id: 'all' as const, label: linePreview ? 'All lines' : 'All cues', count: linePreview ? linePreview.units.length : segments.length },
                          ...(linePreview ? [{ id: 'fix' as const, label: 'Lines to fix', count: linesToFixCount, dot: 'bg-indigo-400' }] : []),
                          { id: 'risk' as const, label: linePreview ? 'Too long' : 'Too fast', count: pacingCounts.fast, dot: 'bg-rose-400', divided: true },
                          { id: 'tight' as const, label: 'Tight', count: pacingCounts.tight, dot: 'bg-amber-400' },
                          { id: 'short' as const, label: 'Ends early', count: pacingCounts.short, dot: 'bg-sky-400' },
                        ]}
                      />

                      {/* Speakers: who is filtered, labels to check, names and merges, in a window */}
                      {multiSpeaker && (
                        <button
                          type="button"
                          data-menu-close
                          onClick={() => setReviewWindow('speakers')}
                          title="Show only some speakers, rename or merge them"
                          className={menuRow}
                        >
                          <span className="flex items-center gap-2">
                            <Users className="w-4 h-4 text-slate-400" /> Speakers
                          </span>
                          <span className="flex items-center gap-1.5 text-[12px]">
                            {speakerSlips.size + voiceFlags.size > 0 && (
                              <span className="text-amber-300">
                                {speakerSlips.size + voiceFlags.size} to check
                              </span>
                            )}
                            <span className={speakerFilter.length > 0 ? 'text-slate-100' : 'text-slate-400'}>
                              {speakerFilter.length > 0 ? `Showing ${speakerFilter.length} of ${speakers.length}` : `All ${speakers.length}`}
                            </span>
                          </span>
                        </button>
                      )}
                        </>
                      )
                    }
                    edit={
                      // Split, Undo, Redo, History and Back to the AI translation, from the player, while the video holds play
                      reviewPlayOnVideo && !awaitingScript && !hearingDub ? <div ref={setReviewEditSlot} /> : undefined
                    }
                    shortcuts={<ReviewKeysHints playing={reviewPlayOnVideo} label />}
                    dot={reviewMode !== 'qa' && (pacingFilter !== 'all' || speakerFilter.length > 0)}
                  />
                  <SaveScriptMenu
                    open={saveScriptOpen}
                    onClose={() => setSaveScriptOpen(false)}
                    title={`${targetLanguage} script`}
                    onSave={handleExportTargetScript}
                    disabled={segments.length === 0}
                    scope={syncedCues ? scriptScope : undefined}
                    onScopeChange={setScriptScope}
                    removedCount={removedCueIds.size}
                    footer={
                      !hasSyncReport && activeJob.synthesizedAudioUrl && (onDownloadWav || (multiSpeaker && activeJob.dubStems?.length && onDownloadStem)) ? (
                        <>
                          {onDownloadWav && (
                            <button
                              type="button"
                              onClick={onDownloadWav}
                              className={`${railButton} w-full`}
                              title="The script read in one take, before its lines are placed on the original"
                            >
                              <Download className="w-3.5 h-3.5" /> Continuous read, not synced (WAV)
                            </button>
                          )}
                          {multiSpeaker && activeJob.dubStems && activeJob.dubStems.length > 0 && onDownloadStem && (
                            <StemDownloads stems={activeJob.dubStems} speakers={speakers} onDownload={onDownloadStem} />
                          )}
                        </>
                      ) : null
                    }
                  />
                  {/* The Timeline switch, from the player, while the video holds play */}
                  <div ref={setReviewToolsSlot} className="contents" />
                </div>
              </div>




              {/* Active view */}
              <div ref={scriptScrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar">
                <div
                  className={
                    reviewMode === 'qa' ? 'p-3 sm:p-4 space-y-4' : ''
                  }
                >
          {/* ========================================================================= */}
          {/* OPTION 5: QA & SIGN-OFF COCKPIT */}
          {/* ========================================================================= */}
          {reviewMode === 'qa' && (
            <QaCockpit
              jobId={activeJob.id}
              fileName={activeJob.file?.name}
              segments={segments}
              targetLanguage={targetLanguage}
              onUpdateSegment={onUpdateSegment}
              onJumpToCue={handleJumpToCue}
            />
          )}

          {/* ========================================================================= */}
          {/* SCRIPT: long paragraphs, each dub sentence typed in where it stands     */}
          {/* ========================================================================= */}
          {reviewMode === 'script' && filteredSegments.length > 0 && (
            <ScriptTableView
              segments={segments}
              visibleIds={filteredIds}
              sourceLanguage={activeJob.detectedLanguage || activeJob.sourceLanguage || sourceLanguage}
              targetLanguage={targetLanguage}
              getSourceText={getSourceText}
              getTargetText={getTargetText}
              onUpdateLines={handleUpdateLines}
              getPacing={(seg, text) => {
                const pace = cuePace(seg, text);
                return pace.lineKey
                  ? { level: pace.level, cps: pace.cps, endsEarlyBy: pace.endsEarly ? pace.underflow : null, lineKey: pace.lineKey }
                  : linePacingOf(seg, text);
              }}
              fastLabel={linePreview ? 'too long' : 'too fast'}
              activeSegmentId={activeSegmentId}
              isPlaying={isPlaying}
              onSeek={seekSource}
              onPlayPassage={handlePlayPassage}
              onTogglePlay={onTogglePlay}
              fontSize={reviewFontPx}
              onOpenKeyboard={onOpenPhoneticKeyboard}
            />
          )}

          {/* Empty Filter State */}
          {reviewMode !== 'qa' && filteredSegments.length === 0 && (
            <div className="m-3 p-8 rounded-2xl bg-slate-950/60 border border-dashed border-edge text-center space-y-2">
              <p className="text-sm font-semibold text-slate-300">No dialogue cues matched your filter</p>
              <p className="text-xs text-slate-500">Try changing your search query or pacing filter.</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setPacingFilter('all');
                }}
                className="mt-2 text-xs text-indigo-400 hover:underline font-semibold"
              >
                Reset Search & Filters
              </button>
            </div>
          )}

          {/* ========================================================================= */}
          {/* OPTION 2: CUES (default): one row per cue, English beside the editable translation */}
          {/* ========================================================================= */}
          {reviewMode === 'table' && filteredSegments.length > 0 && (
            <div>
              <div className={`${cuesStacked ? 'hidden' : 'hidden md:grid'} grid-cols-[4.6rem_6.6rem_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-3.5 px-4 py-1.5 sticky top-0 z-10 bg-slate-900 border-b border-edge text-[12px] font-medium text-slate-400`}>
                <span>#</span>
                <span>Time</span>
                <span>Original</span>
                <span>{languageLabel}</span>
              </div>

              {paginatedSegments.map((seg, index) => {
                const srcText = getSourceText(seg);
                const tgtText = getTargetText(seg);
                const isCuePlaying = playingSegmentId === seg.id;
                const isCueActive = (sourceClockTime >= seg.startTime && sourceClockTime <= seg.endTime) || isCuePlaying;
                const pace = cuePace(seg, tgtText);
                // The cue's own number, so a filtered list still names cues as everywhere else.
                const cueNumber = (cueIndexById.get(String(seg.id)) ?? (currentPage - 1) * itemsPerPage + index) + 1;

                // The row being worked on shows its counts, fit and wording buttons; the rest stay quiet.
                const isOpen = openCueId === String(seg.id);
                const showDetail = isOpen || reviewDetailed;
                // A line to fix gets a coloured edge on every cue it spans: red too long, blue ends early.
                const unitHere = linePreview ? unitOfCue.get(String(seg.id)) : undefined;
                const fixEdge = unitHere
                  ? needsFix(unitHere)
                    ? unitHere.status === 'short'
                      ? 'bg-sky-400'
                      : 'bg-rose-400'
                    : ''
                  : pace.level === 'fast'
                    ? 'bg-rose-400'
                    : pace.endsEarly
                      ? 'bg-sky-400'
                      : '';
                // A sync line can span several cues: its fit and rewording sit once, under its last cue; its pills beside the words.
                const lineFit = (() => {
                  if (!linePreview) return null;
                  const unit = unitOfCue.get(String(seg.id));
                  if (!unit || String(unit.cueIds[unit.cueIds.length - 1]) !== String(seg.id)) return null;
                  const fix = lineFixes.controlsFor(unit);
                  // Every line carries its fit in one row (Mock A): state, meter, seconds, what to change, wording buttons; the advice opens under it.
                  const moved = unit.parts?.filter((part) => part.placed) ?? [];
                  // Cuts at the original's pauses are Sync's: only the user's own cuts and moves are noted.
                  const ownCuts = unit.parts?.filter((part) => part.index > 0 && !part.byPause).length ?? 0;
                  const skippedPauses = unit.pauseMarks?.filter((mark) => mark.state === 'skipped').length ?? 0;
                  const placed =
                    unit.parts && (moved.length > 0 || ownCuts > 0 || skippedPauses > 0)
                      ? {
                          label: ownCuts > 0 ? `Cut in ${ownCuts + 1}` : moved.length > 0 ? 'Placed' : `${skippedPauses} pause cut${skippedPauses === 1 ? '' : 's'} off`,
                          // The pill on the fit row: a cut line shows the scissors and its parts, a placed one only an arrow.
                          short: ownCuts > 0 ? { kind: 'cut' as const, text: String(ownCuts + 1) } : moved.length > 0 ? { kind: 'moved' as const, text: '' } : { kind: 'pauses' as const, text: `${skippedPauses} off` },
                          detail: `${ownCuts > 0 ? `Cut by you in ${ownCuts + 1} parts` : moved.length > 0 ? 'Placed by you' : `${skippedPauses} cut at a pause turned off`}${
                            moved.length > 0
                              ? `, ${moved
                                  .map((part) => `${unit.parts!.length > 1 ? `part ${part.index + 1} ` : ''}${part.start - part.auto > 0 ? '+' : '−'}${Math.abs(part.start - part.auto).toFixed(1)} s`)
                                  .join(', ')} from where Sync puts it`
                              : ''
                          }. Sync places it there.`,
                          onReset: () => setLinePlace(unit, () => null),
                        }
                      : null;
                  const fasterOn = readsFaster(unit);
                  const fasterSeconds = unit.estimate * PACE_SHARE;
                  const faster =
                    canReadFaster && (unit.status === 'long' || fasterOn)
                      ? {
                          on: fasterOn,
                          seconds: fasterSeconds,
                          fits: fasterSeconds - unit.slot <= ALLOWED_OVERFLOW[syncOptions.precision],
                          model: elModelId?.startsWith('eleven_v4') ? 'Eleven v4' : 'Eleven v3',
                          onToggle: (on: boolean) => setReadsFaster(unit, on),
                        }
                      : null;
                  const firstCue = cueIndexById.get(String(unit.cueIds[0]));
                  return {
                    unit,
                    cps: linePreview.charsPerSecond,
                    fix,
                    open: unit.cueIds.some((id) => String(id) === openCueId),
                    cuesLabel: unit.cueIds.length > 1 && firstCue !== undefined ? `Cues ${firstCue + 1}–${cueNumber}` : undefined,
                    pauses: pauseAdvice(unit),
                    faster,
                    placed,
                    onResetTrim: () => trimLine(unit, null),
                    lips: syncOptions.screen === 'camera',
                  };
                })();

                // The original's cell: beside the dub line, or stacked, right under it.
                const originalCell = (
                  <div
                    className={cuesStacked ? 'mt-0.5 text-slate-500 leading-snug' : 'col-span-2 md:col-span-1 text-slate-400 leading-relaxed'}
                    style={cuesStacked ? { fontSize: `${Math.max(REVIEW_FONT_MIN - 1, reviewFontPx - 3)}px` } : { ...reviewSourceStyle, paddingTop: 5 }}
                  >
                    {cuesStacked ? null : speakersEditable ? (
                      <span className="inline-flex align-middle -mt-0.5 mr-1.5">
                        <SpeakerPicker
                          value={speakerOf(seg)}
                          speakers={speakers}
                          onChange={(speaker) => onUpdateSegment(seg.id, { speaker })}
                          newSpeaker={nextSpeakerName}
                          chip
                        />
                      </span>
                    ) : (
                      seg.speaker && (
                        <span className="mr-1.5 text-[11px] font-semibold text-slate-500" title={seg.speaker}>
                          {speakerShortName(seg.speaker)}
                        </span>
                      )
                    )}
                    {srcText ? (
                      <PickableWords
                        segment={seg}
                        text={srcText}
                        caretK={cueEditing.caret && String(cueEditing.caret.id) === String(seg.id) ? cueEditing.caret.k : null}
                        onPick={(k, start) => {
                          cueEditing.pickWord(seg.id, k);
                          seekSource(start);
                        }}
                      />
                    ) : (
                      <span className="text-slate-600 italic">No original text</span>
                    )}
                    {/* After the words, never on a line of its own, so picking the row doesn't make it taller. */}
                    {srcText && <CueCounts text={srcText} show={isOpen} className="ml-2" />}
                    {multiSpeaker && (
                      <SpeakerCueNotes
                        current={speakerOf(seg)}
                        slip={speakerSlips.get(String(seg.id))}
                        voice={voiceFlags.get(String(seg.id))}
                        overlap={speakerOverlaps.get(String(seg.id))}
                        onHear={() => {
                          setPlayingSegmentId(seg.id);
                          onPlaySegmentSolo(seg);
                          setTimeout(() => setPlayingSegmentId(null), seg.duration * 1000 + 500);
                        }}
                        onAccept={(speaker) => onUpdateSegment(seg.id, { speaker })}
                        onKeep={() => setKeptSlips((kept) => new Set(kept).add(String(seg.id)))}
                      />
                    )}
                  </div>
                );

                return (
                  <React.Fragment key={seg.id}>
                  <div
                    id={`cue-card-${seg.id}`}
                    onMouseDown={() => setOpenCueId(String(seg.id))}
                    onFocusCapture={() => setOpenCueId(String(seg.id))}
                    className={`group relative grid ${
                      cuesStacked
                        ? 'grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-0.5 px-4 py-2.5'
                        : 'grid-cols-[auto_minmax(0,1fr)] md:grid-cols-[4.6rem_6.6rem_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-3.5 gap-y-1 px-4 py-1'
                    } border-b transition-colors ${
                      String(cueEditing.boundaryId) === String(seg.id) ? 'border-b-indigo-400' : 'border-edge'
                    } ${
                      isCueActive ? 'bg-indigo-950/40' : isOpen ? 'bg-slate-800/40' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    {fixEdge ? (
                      <span className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r ${fixEdge}`} />
                    ) : (
                      (isCueActive || isOpen) && <span className={`absolute left-0 top-0 bottom-0 w-0.5 ${isCueActive ? 'bg-indigo-400' : 'bg-slate-500'}`} />
                    )}

                    {/* Number and audition, as tall as one line of the dub so the row stays one line (Mock A, 2026-11-27) */}
                    {/* Stacked: the speaker heads the left column, the number and audition under it. */}
                    <div
                      className={cuesStacked ? 'col-start-1 row-start-1 row-span-3 self-center min-w-0 flex flex-col items-start gap-1.5' : 'contents'}
                    >
                    {cuesStacked &&
                      (speakersEditable ? (
                        <SpeakerPicker
                          value={speakerOf(seg)}
                          speakers={speakers}
                          onChange={(speaker) => onUpdateSegment(seg.id, { speaker })}
                          newSpeaker={nextSpeakerName}
                          chip
                        />
                      ) : (
                        seg.speaker && (
                          <span className="max-w-full truncate text-[13px] text-slate-300" title={seg.speaker}>
                            <SpeakerName name={seg.speaker} />
                          </span>
                        )
                      ))}
                    <div className="flex items-center gap-2" style={cuesStacked ? undefined : { height: lineBox }}>
                      {speakersEditable && (
                        <input
                          type="checkbox"
                          checked={selectedCues.has(String(seg.id))}
                          onChange={() => undefined}
                          onClick={(e) => {
                            const id = String(seg.id);
                            const turnOn = !selectedCues.has(id);
                            const from = e.shiftKey && lastTicked.current ? filteredSegments.findIndex((s) => String(s.id) === lastTicked.current) : -1;
                            const to = filteredSegments.findIndex((s) => String(s.id) === id);
                            const ids = from >= 0 && to >= 0 ? filteredSegments.slice(Math.min(from, to), Math.max(from, to) + 1).map((s) => String(s.id)) : [id];
                            setSelectedCues((prev) => {
                              const next = new Set(prev);
                              for (const one of ids) {
                                if (turnOn) next.add(one);
                                else next.delete(one);
                              }
                              return next;
                            });
                            lastTicked.current = id;
                          }}
                          aria-label={`Select cue ${cueNumber}. Shift-click selects a range.`}
                          title="Select. Shift-click to select a range."
                          className="w-3.5 h-3.5 accent-indigo-500 cursor-default shrink-0"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPlayingSegmentId(seg.id);
                          onPlaySegmentSolo(seg);
                          setTimeout(() => setPlayingSegmentId(null), seg.duration * 1000 + 500);
                        }}
                        className={`w-[22px] h-[22px] rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-default ${
                          isCuePlaying
                            ? 'bg-indigo-500 border-indigo-500 text-white'
                            : 'border-slate-700 text-slate-300 hover:border-indigo-400 hover:text-indigo-300'
                        }`}
                        title="Listen to the original line"
                        aria-label={`Listen to cue ${cueNumber}`}
                      >
                        {isCuePlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 ml-px" />}
                      </button>
                      <span className="font-mono text-[12px] text-slate-400 tabular-nums">
                        {String(cueNumber).padStart(2, '0')}
                        {grammarOpenIds.has(String(seg.id)) && (
                          <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-amber-400 align-middle" title="Grammar fix waiting in the Grammar panel" />
                        )}
                      </span>
                    </div>
                    </div>

                    {/* Time: click to jump the player here */}
                    {cuesStacked ? (
                      // Stacked: start – end above the dub line, as a subtitle editor shows it.
                      <button
                        type="button"
                        onClick={() => seekSource(seg.startTime)}
                        className="col-start-2 row-start-1 justify-self-start text-left font-mono text-[11.5px] text-slate-500 hover:text-indigo-300 tabular-nums whitespace-nowrap cursor-default"
                        title="Jump the player to this cue"
                      >
                        {cueClock(seg.startTime)} – {cueClock(seg.endTime)}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => seekSource(seg.startTime)}
                        className="self-start flex items-center text-left font-mono text-[12px] text-slate-300 hover:text-indigo-300 tabular-nums whitespace-nowrap cursor-default"
                        style={{ height: lineBox }}
                        title="Jump the player to this cue"
                      >
                        {formatSeconds(seg.startTime)}
                        <span className="text-slate-500 ml-1.5">{seg.duration.toFixed(1)}s</span>
                      </button>
                    )}

                    {/* Original */}
                    {/* The speaker is a small chip at the start of the line, not a row of its own (Mock A, 2026-11-27); stacked, it is in the left column. */}
                    {!cuesStacked && originalCell}

                    {/* Translation */}
                    {/* No box around the words until the row is open or typed in; a cut or placed pill sits at the line's end (Mock A, 2026-11-27) */}
                    <div className={`relative min-w-0 ${cuesStacked ? 'col-start-2 row-start-2' : 'col-span-2 md:col-span-1'}`} data-review-text>
                      <div className="flex items-start gap-3">
                        <div className="flex-1 min-w-0">
                          <PhoneticSmartTextarea
                            showQuickSymbols={false}
                            value={tgtText}
                            language={targetLanguage}
                            onChange={(newVal) =>
                              onUpdateSegment(seg.id, {
                                textTarget: newVal,
                                targetText: newVal,
                              })
                            }
                            rows={1}
                            autoGrow
                            placeholder={`${targetLanguage} line`}
                            bare
                            quiet="line"
                            fontSize={reviewFontPx}
                            // Enter splits the cue at the cursor, as in a subtitle editor; typing goes on in the second half.
                            onEnter={
                              reviewEditing
                                ? (value, caret) => {
                                    const second = cueEditing.splitAtDub(seg.id, value, caret);
                                    if (second === null) {
                                      if (value !== tgtText) onUpdateSegment(seg.id, { textTarget: value, targetText: value });
                                      return;
                                    }
                                    setOpenCueId(String(second));
                                    focusCueText(second);
                                  }
                                : undefined
                            }
                          />
                        </div>
                        {/* The dub line's counts at its end, on the picked or hovered row, the same height as one line of words. */}
                        <CueCounts text={tgtText} fit={syllableFitOf(seg)} show={isOpen} className="shrink-0 flex items-center ml-2.5" style={{ height: lineBox }} />
                        {/* Its pace and the pause after it, on the open line only, after the words: the row never grows. */}
                        {isOpen && paceView?.on && tgtText.trim() && paceView.lines.get(String(seg.id)) && (
                          <span className="shrink-0 flex items-center" style={{ height: lineBox }}>
                            <PaceChips segment={seg} info={paceView.lines.get(String(seg.id))!} onEdit={paceView.onEdit} />
                          </span>
                        )}
                        {lineFit && hasSyncFitPills(lineFit) && (
                          <span className="shrink-0 flex items-center" style={{ height: lineBox }}>
                            <SyncFitPills unit={lineFit.unit} cuesLabel={lineFit.cuesLabel} placed={lineFit.placed} onResetTrim={lineFit.onResetTrim} />
                          </span>
                        )}
                      </div>
                      {cuesStacked && originalCell}
                      {/* A passage stuck in this cue: the words of the empty cues next to it, spread over them on a click. */}
                      {(() => {
                        const run = stuckRuns.get(String(seg.id));
                        if (!run) return null;
                        const range = `${run.from + 1}–${run.to}`;
                        const busy = spreadingId === String(seg.id);
                        return (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span
                              className="inline-flex items-center gap-1 rounded-md border border-amber-700/60 bg-amber-950/60 px-1.5 py-0.5 text-[11px] text-amber-300"
                              title="This cue holds far more words than its English says, and the cues next to it have English but no line: it is likely a paragraph pasted as one line."
                            >
                              <AlertTriangle className="w-3 h-3" />
                              Holds the words of {run.to - run.from} cues ({range})
                            </span>
                            <button
                              type="button"
                              disabled={busy || spreadingId !== null || spreadAllProgress !== null}
                              onClick={() => spreadStuck(run)}
                              title={`Place these words over cues ${range} by meaning, each cue the words of its English. No word changes; one Undo step.`}
                              className="h-6 px-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-600/70 text-[11px] font-medium text-amber-200 hover:bg-amber-600 hover:text-white disabled:opacity-60 transition-colors cursor-default"
                            >
                              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Rows3 className="w-3 h-3" />}
                              {busy ? 'Spreading…' : `Spread over ${range}`}
                            </button>
                          </div>
                        );
                      })()}
                      {isOpen && expressionPrep && expressionOfLine && onExpressionLineChange && (
                        <ExpressionTagChips
                          text={tgtText}
                          entry={expressionOfLine(seg)}
                          listening={expressionPrep.state === 'listening'}
                          onChange={(tagged) => onExpressionLineChange(seg, tagged)}
                        />
                      )}
                      {/* Every other line still being heard says so while its tags come. */}
                      {!isOpen && expressionPrep?.state === 'listening' && expressionOfLine && tgtText.trim() && !expressionOfLine(seg) && (
                        <div className="mt-1">
                          <ExpressionLineHearing />
                        </div>
                      )}
                      {(() => {
                        if (linePreview) return lineFit ? <SyncFitStrip {...lineFit} pillsBeside /> : null;
                        // Until the line fit is worked out, each cue is judged on its own.
                        const { cps: lineCps, ...line } = reviewLineOf(seg, tgtText, srcText);
                        // Edit it myself edits the line where it is, in its own words: no box opens under it.
                        const fix = { ...reviewFixes.controlsFor(line), onEdit: () => focusCueText(seg.id, 'end') };
                        const flagged = line.status === 'long' || line.status === 'short';
                        if (!flagged && fix.state.kind === 'idle')
                          return isOpen || reviewDetailed ? <WordingButtons unit={line} onSuggest={fix.onSuggest} icons className={isOpen ? 'mt-1.5' : hoverWordings} /> : null;
                        const started = fix.state.kind !== 'idle' && fix.state.kind !== 'error';
                        return (
                          <>
                            {!started && line.status === 'long' && (
                              <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-rose-300 leading-snug">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                                <span>Too long for {seg.duration.toFixed(1)}s. Shorten it so the voice doesn't rush.</span>
                              </p>
                            )}
                            {!started && line.status === 'short' && (
                              <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-sky-300 leading-snug">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                                <span>
                                  Ends about {line.underflow.toFixed(1)}s before the original speaker stops. A fuller line fills the gap.
                                </span>
                              </p>
                            )}
                            {(showDetail || fix.state.kind !== 'idle') && <LineFixControls unit={line} cps={lineCps} {...fix} icons />}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  </React.Fragment>
                );
              })}

              {renderPaginationControls('px-3')}
            </div>
          )}

                </div>
              </div>

              {/*
                The list's end: what it shows, Top and Bottom, and Continue. Continuing only
                moves on to the Dub step. Dubbing spends ElevenLabs credits, so it starts
                there once the voice is set. A dub can still be run with QA issues
                outstanding, but not without being told.
              */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-t border-edge text-[12.5px] text-slate-400">
                <span className="tabular-nums">
                  {reviewMode === 'qa'
                    ? `${segments.length} cues`
                    : `Showing ${filteredSegments.length} of ${segments.length} cues${
                        linePreview && filteredSegments.length < segments.length
                          ? ` (${new Set(filteredSegments.map((seg) => unitOfCue.get(String(seg.id))?.key ?? String(seg.id))).size} lines)`
                          : ''
                      }`}
                </span>
                <span className="hidden sm:flex items-center gap-3">
                  <button type="button" onClick={scrollToTop} className="flex items-center gap-1 hover:text-slate-200 cursor-default">
                    <ChevronsUp className="w-3.5 h-3.5" /> Top
                  </button>
                  <button type="button" onClick={scrollToBottom} className="flex items-center gap-1 hover:text-slate-200 cursor-default">
                    <ChevronsDown className="w-3.5 h-3.5" /> Bottom
                  </button>
                </span>
                {/* Expression's tags being heard, or just ready: here, not in the app bar, which has no room on a laptop. */}
                {expressionPrep && <ExpressionPrepChip view={expressionPrep} />}
                <span className="ml-auto flex items-center gap-3">
                  {qaBlockingCount > 0 && (
                    <span className="text-right leading-tight text-rose-300">
                      {`${qaBlockingCount} blocking ${qaBlockingCount === 1 ? 'issue' : 'issues'} open. You can still dub.`}
                    </span>
                  )}
                  {/* Speakers sharing one voice, before the first dub: a short note that opens the Dub settings, where the cast is. */}
                  {!isSyncing && !hasSyncReport && voiceWarn && (
                    <button
                      type="button"
                      onClick={() => setDubSettingsOpen(true)}
                      title="Some speakers share one voice, so they will sound alike. Click to give each their own."
                      className="flex items-center gap-1 px-1 py-0.5 rounded-md text-[11.5px] text-amber-400 hover:text-amber-200 hover:bg-amber-400/10 cursor-default"
                    >
                      <AlertTriangle className="w-3 h-3" /> Same voice
                    </button>
                  )}
                  {/* Before the first dub: the settings, then Dub & sync, which starts the dub. Once dubbed, or while dubbing: on to the Dub step. */}
                  {!isSyncing && !hasSyncReport && dubSettingsButton}
                  <button
                    type="button"
                    onClick={() => {
                      if (!isSyncing && !hasSyncReport) startDub();
                      setStepOverride(3);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    disabled={activeJob.segments.length === 0 || openUpTo < 3 || (!isSyncing && !hasSyncReport && (Boolean(dubBlockedReason) || autoFitting))}
                    title={
                      openUpTo < 3
                        ? lockedWhy[3]
                        : isSyncing || hasSyncReport
                          ? undefined
                          : (dubBlockedReason ??
                            [
                              activeJob.syncInterrupted
                                ? 'Voices only the lines the last dub did not reach.'
                                : 'Voices every line and places it on the original.',
                              `Uses about ${dubCharacterCount.toLocaleString()} ElevenLabs characters.`,
                              voiceWarn && 'Some speakers share one voice, so they will sound alike: give each their own in Dub settings.',
                            ]
                              .filter(Boolean)
                              .join(' '))
                    }
                    className="h-9 px-4 flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold transition-colors disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default active:translate-y-px"
                  >
                    {isSyncing ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> {syncWaitingFor ? 'Waiting to dub, view it' : 'Dubbing in progress, view it'}
                      </>
                    ) : hasSyncReport ? (
                      <>
                        Open the dub <ArrowRight className="w-4 h-4" />
                      </>
                    ) : (
                      <>
                        {activeJob.syncInterrupted ? <RefreshCw className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                        {activeJob.syncInterrupted ? 'Resume dub' : 'Dub & sync'}
                      </>
                    )}
                  </button>
                </span>
              </div>
            </section>

            {/* The video, beside the lines, on the original's clock */}
            {reviewVideoDocked && (
              <ReviewVideoDock
                video={reviewVideo.video}
                currentTime={sourceClockTime}
                isPlaying={isPlaying}
                getLiveTime={getSourceLiveTime}
                playbackRate={playbackRate}
                duration={duration || activeJob?.audioBuffer?.duration || 0}
                lines={segments.map((seg): ReviewDockLine => {
                  const text = getTargetText(seg);
                  const pace = text.trim() ? cuePace(seg, text) : null;
                  return {
                    id: String(seg.id),
                    start: seg.startTime,
                    end: seg.endTime,
                    text,
                    source: getSourceText(seg),
                    fit: pace && {
                      label: pace.label,
                      tone: pace.level === 'fast' ? 'long' : pace.level === 'tight' ? 'tight' : pace.endsEarly ? 'short' : 'ok',
                    },
                  };
                })}
                onSeek={seekSource}
                onTogglePlay={onTogglePlay}
                loop={reviewLoop}
                onLoopChange={setReviewLoop}
                onPlaybackRateChange={onPlaybackRateChange}
                track={hasDubAudio ? { dub: hearingDub, onChange: (dub) => switchTrack(dub ? 'synth' : 'source', { play: isPlaying }) } : null}
                onHide={() => dockReviewVideo(false)}
                onReplace={() => reviewVideo.pick()}
                onAdd={() => reviewVideo.pick()}
                onDropFile={reviewVideo.add}
              />
            )}

            {/* Tags: each line's pace, delivery and pause, to look over; they change on the open line. */}
            {paceView && tagsOpen && (
              <FloatingWindow
                title={
                  <>
                    <Tag className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
                    Tags
                    <span className="text-slate-500 font-normal">· {paceView.on ? 'matched to the original' : 'off'}</span>
                  </>
                }
                width={448}
                storageKey="dhvani.tagsWindow.position"
                onClose={() => setTagsOpen(false)}
              >
                <TagsWindowBody
                  pace={paceView}
                  segments={segments}
                  deliveryOf={expressionOfLine ? (seg) => expressionOfLine(seg)?.text ?? null : undefined}
                  openId={openCueId}
                  onPick={(seg) => {
                    setOpenCueId(String(seg.id));
                    onSeek(seg.startTime);
                    requestAnimationFrame(() => scrollWithin(document.getElementById(`cue-card-${seg.id}`), 'center', true));
                  }}
                />
              </FloatingWindow>
            )}

            {/* The Grammar panel, beside the list only while a check is open */}
            {grammar && (
              <aside aria-label="Grammar" className="relative flex flex-col min-h-[28rem] lg:min-h-0 bg-slate-900/90 border border-edge rounded-2xl overflow-clip">
                <GrammarPanel
                  running={grammar.running}
                  error={grammar.error}
                  checked={grammar.checked}
                  unread={grammar.unread}
                  fixes={grammar.fixes}
                  states={grammar.states}
                  currentText={(id) => {
                    const seg = segments.find((s) => String(s.id) === id);
                    return seg ? getTargetText(seg) : null;
                  }}
                  cueLabel={(id) => `#${String((cueIndexById.get(id) ?? 0) + 1).padStart(2, '0')}`}
                  fontSize={Math.max(13, reviewFontPx - 2)}
                  onAccept={acceptGrammarFixes}
                  onSkip={(ids) => markGrammar(ids, 'skipped')}
                  onUndo={undoGrammarFix}
                  onJump={(id) => {
                    const seg = segments.find((s) => String(s.id) === id);
                    if (seg) handleJumpToCue(seg);
                  }}
                  onStop={stopGrammarCheck}
                  onClose={closeGrammarCheck}
                />
              </aside>
            )}
          </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 3: DUB (voice the script, sync it to the original, then edit it) */}
      {/* ========================================================================= */}
      {activeStep === 3 && activeJob && (() => {
        // Before the first sync the player plays a dub made before Dub and Sync were one step, if there is one; after it, the synced dub.
        const hasDub = hasDubAudio;
        const report = hasSyncReport ? activeJob.syncReport || null : null;
        const sourceBuffer = activeJob.audioBuffer;
        const totalLength = duration || dubBuffer?.duration || sourceBuffer?.duration || 0;
        const sourceLength = sourceBuffer?.duration || activeJob.audioMetadata?.duration || duration || 0;
        const syncedLength = dubBuffer?.duration || sourceLength;
        const laneSpan = Math.max(sourceLength, syncedLength);
        const openVideoEdit = () => {
          if (trackMode === 'source') switchTrack('synth');
          setEditingTiming(true);
          setVideoEditOpen(true);
        };
        const activeCue = segments.find((s) => s.id === activeSegmentId) || null;
        const activeCueIndex = activeCue ? segments.indexOf(activeCue) : -1;
        const blockedReason = dubBlockedReason;
        const runSync = startDub;
        // Changed lines only: no fit on top, as the lines held stay as they were placed.
        const runSyncChangedOnly = onSyncChangedOnly ? () => onSyncChangedOnly({ ...syncOptions, matchLoudness: dubMatchLoudness }) : undefined;
        const runSyncFromScratch = onSyncFromScratch
          ? () => void syncWithFit({ ...syncOptions, matchLoudness: dubMatchLoudness }, onSyncFromScratch, { fresh: true })
          : undefined;
        // What Sync's own Fit to this video did on the last press, with Undo.
        const fitShown = autoFit && autoFit.jobId === activeJob.id && !autoFit.hidden ? autoFit : null;
        const autoFitPanel = fitShown && (
          <AutoFitPanel
            outcome={fitShown.outcome}
            canUndo={canUndoAutoFit(syncOptions, fitShown.outcome)}
            undone={fitShown.undone}
            onUndo={() => {
              setSyncOptions((o) => undoAutoFit(o, fitShown.outcome));
              setAutoFit({ ...fitShown, undone: true });
            }}
            onUseGrouping={
              fitShown.outcome.grouping
                ? () => {
                    const grouped = fitShown.outcome.grouping!.options;
                    setSyncOptions((o) => ({ ...o, preset: grouped.preset, join: grouped.join, fitted: grouped.fitted, fitUndone: undefined }));
                    setAutoFit({ ...fitShown, groupingUsed: true });
                  }
                : undefined
            }
            groupingUsed={fitShown.groupingUsed}
            onTurnOff={syncOptions.fitOnSync !== false ? () => setSyncOptions((o) => ({ ...o, fitOnSync: false })) : undefined}
            onDismiss={() => setAutoFit({ ...fitShown, hidden: true })}
          />
        );
        // The length preset this dub's lines suit, from the last sync; picking it syncs again with it.
        const lengthSuggestion = presetSuggestion(report?.units);
        const syncWithPreset = (preset: Exclude<SyncJoinPreset, 'custom'>) => {
          // A preset picked by hand is the user's choice: Sync runs with it as it is, no fit on top.
          const next = pickLengthByHand(syncOptions, preset);
          setAutoFit(null);
          setSyncOptions(next);
          onSyncDub?.({ ...next, matchLoudness: dubMatchLoudness });
        };
        const canEditTiming = Boolean(onSyncEditsChange);
        // Clips of the original put on the dub are hand edits too, but not lines.
        const editedLineCount = Object.keys(activeJob.syncEdits || {}).filter((key) => !isClip(key)).length;
        const hasEditedTiming = editedLineCount > 0;
        const legacyDub = !report && Boolean(activeJob.synthesizedAudioUrl);

        /** Whether a retake reads the tags typed in its words: Eleven v3 and v4, for a dub in one voice. */
        const takesVoiceTags =
          voiceEngine !== 'elevenlabs'
            ? { on: false, note: 'This voice is not an ElevenLabs voice, which reads no typed tags.' }
            : multiSpeaker
              ? { on: false, note: 'Tags are for a dub in one voice.' }
              : !elModelId || !performsAudioTags(elModelId)
                ? { on: false, note: `This voice is on ${ttsModelName}, which reads no tags. Tags work on Eleven v3 and v4.` }
                : { on: true, note: '' };

        /** A synced line's takes, voiced and picked from at once (TakesPanel). */
        const takesBank = activeJob.syncBank;
        const takesBase = activeJob.syncBaseReport;
        const renderTakes =
          onVoiceSyncTakes && onUseSyncTake && takesBank && takesBase
            ? (
                unit: SyncUnitReport,
                close: () => void,
                initialPhrase?: { from: number; to: number } | null,
                inWindow?: { onDirtyChange: (dirty: boolean) => void; pro?: boolean; copy?: string | null }
              ) => {
                const line = takesBank.lines.find((l) => l.key === unit.key);
                const n = takesBase.units.findIndex((u) => u.key === unit.key);
                if (!line || n === -1) {
                  return <p className="text-[12px] text-slate-400">This line has no take in the dub. Sync again to voice it.</p>;
                }
                // An Alt + drag copy retaken on its own: the take it plays is the one in the dub here, and a take used goes on it alone.
                const copyPart = inWindow?.copy ? activeJob.syncEdits?.[unit.key]?.parts.find((part) => part.copy && part.id === inWindow.copy) ?? null : null;
                const listed = takesOf(activeJob.syncTakes, line, takesBase.units[n]);
                const lineTakes = copyPart?.audio ? { ...listed, active: listed.takes.find((t) => t.bankStart === copyPart.audio!.bankStart)?.id ?? '' } : listed;
                const playedLine = copyPart ? partLine(line, copyPart) : line;
                const changedVoice = changedVoiceOf?.(line.speaker);
                const sourceId = changedVoice?.over;
                const dubVoiceName = sourceId && (
                  availableVoices.find(v => v.voice_id === sourceId)?.name ||
                  POPULAR_ELEVENLABS_VOICES.find(v => v.id === sourceId)?.name || sourceId
                );
                const retakeStage = retakeProgress?.key === unit.key && retakeProgress.bankId === takesBank.bankId &&
                  retakeProgress.targetId === changedVoice?.voiceId ? retakeProgress.stage : undefined;
                // The lines a continuous retake reads with this one, as the retake window shows them.
                const near = readNeighbours(takesBase.units, n, multiSpeaker);
                const aroundLine = (j: number | null) =>
                  j === null ? null : { number: segments.findIndex((seg) => String(seg.id) === takesBase.units[j].key) + 1, text: takesBase.units[j].text };
                return (
                  <TakesPanel
                    key={`${activeJob.id}:${unit.key}:${copyPart?.id ?? ''}`}
                    unit={unit}
                    initialPhrase={initialPhrase}
                    locked={Boolean(activeJob.syncEdits?.[unit.key]?.locked ?? line.locked)}
                    lineNumber={segments.findIndex((seg) => String(seg.id) === unit.key) + 1}
                    lineTakes={lineTakes}
                    around={{ before: aroundLine(near.before), after: aroundLine(near.after) }}
                    firstWord={
                      copyPart
                        ? spokenSpan(line, [copyPart])?.start ?? copyPart.start
                        : firstWordAt(line, activeJob.syncEdits, takesBank.sampleRate)
                    }
                    nextStart={takesBase.units[n + 1]?.srcStart ?? null}
                    tolerance={takesBase.tolerance}
                    bankBlob={activeJob.syncBankBlob}
                    sampleRate={takesBank.sampleRate}
                    float={takesBank.float}
                    busy={syncTakesBusy === unit.key}
                    anyBusy={Boolean(syncTakesBusy)}
                    pending={syncPendingLines.includes(unit.key)}
                    scriptText={
                      syncPendingLines.includes(unit.key) && syncPendingWords.includes(unit.key) ? lineTextNow(segments, unit.cueIds) || null : null
                    }
                    onVoice={(options) => onVoiceSyncTakes(unit, options)}
                    onSuggestWording={suggestTakeWording(unit)}
                    onUse={(takeId) => {
                      onUseSyncTake(unit.key, takeId, copyPart?.id);
                      // In the retake window, using a take is the end of it: the take is in the timeline.
                      if (inWindow) close();
                    }}
                    onClearTakes={onClearSyncTakes && (() => onClearSyncTakes(unit.key))}
                    onListenInDub={() => listenHere(Math.max(0, unit.srcStart - 0.6))}
                    onClose={close}
                    inWindow={Boolean(inWindow)}
                    onDirtyChange={inWindow?.onDirtyChange}
                    canPlaceLikeSync={Boolean(takesBase.join?.chunkSync)}
                    voiceTags={takesVoiceTags}
                    pro={Boolean(inWindow?.pro)}
                    language={targetLanguage}
                    changedVoice={changedVoice}
                    dubVoiceName={dubVoiceName}
                    retakeStage={retakeStage}
                    onChangeVoice={onChangeSyncTakeVoice && ((takeId) => onChangeSyncTakeVoice(unit.key, takeId))}
                    onForgetChangedVoice={onForgetChangedVoice && (() => onForgetChangedVoice(line.speaker))}
                    onAlignWords={
                      activeJob.syncBankBlob && !syncPendingLines.includes(unit.key)
                        ? () => alignTakeWords(takesBank, activeJob.syncBankBlob!, playedLine, unit.text, { apiKey: elApiKey || undefined })
                        : undefined
                    }
                  />
                );
              }
            : undefined;
        const timingTakesUnit = timingTakesKey ? report?.units.find((unit) => unit.key === timingTakesKey) ?? null : null;

        /** A dub from before Sync: the continuous read, and its speakers' tracks. */
        const legacySaves =
          legacyDub && (onDownloadWav || (multiSpeaker && activeJob.dubStems?.length && onDownloadStem)) ? (
            <>
              {onDownloadWav && (
                <button
                  type="button"
                  onClick={onDownloadWav}
                  className={`${railButton} w-full`}
                  title="The script read in one take, before its lines are placed on the original"
                >
                  <Download className="w-3.5 h-3.5" /> Continuous read, not synced (WAV)
                </button>
              )}
              {multiSpeaker && activeJob.dubStems && activeJob.dubStems.length > 0 && onDownloadStem && (
                <StemDownloads stems={activeJob.dubStems} speakers={speakers} onDownload={onDownloadStem} />
              )}
            </>
          ) : null;

        /** Files under the settings: the script, and a dub from before. Text to speech and New dub are in the app bar. */
        const dubExtras = (
          <>
            <SaveScriptMenu
              title={`${targetLanguage} script`}
              onSave={handleExportTargetScript}
              disabled={segments.length === 0}
              scope={syncedCues ? scriptScope : undefined}
              onScopeChange={setScriptScope}
              removedCount={removedCueIds.size}
            />
            {legacySaves}
            {!report && onOpenVoiceChanger && (
              <button type="button" onClick={onOpenVoiceChanger} className={`${railButton} w-full`}>
                <AudioWaveform className="w-3.5 h-3.5" /> Voice changer
              </button>
            )}
          </>
        );

        /** Ready to dub and the button: a row under the Dub settings before the first sync, the rail after. */
        const syncPanel = (
          <SyncSettingsPanel
            variant="bar"
            options={syncOptions}
            onOptionsChange={setSyncOptions}
            multiSpeaker={multiSpeaker}
            synced={Boolean(report)}
            hasDub={hasDub}
            isSyncing={isSyncing}
            waitingFor={syncWaitingFor}
            isCancelling={isCancellingSync}
            interrupted={Boolean(activeJob?.syncInterrupted)}
            blockedReason={blockedReason}
            pendingCount={syncPendingLines.length}
            previewShown={!report && Boolean(linePreview)}
            previewLongCount={linePreview?.summary.long ?? 0}
            previewShortCount={linePreview?.summary.short ?? 0}
            lineCount={report ? report.units.length : syncPreview.preview?.summary.lines}
            presetSuggestion={lengthSuggestion}
            onSync={runSync}
            onSyncFromScratch={runSyncFromScratch}
            onSyncChangedOnly={runSyncChangedOnly}
            onCancel={() => onCancelSync?.()}
            onBack={() => {
              setStepOverride(2);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            costNote={`Uses about ${dubCharacterCount.toLocaleString()} ElevenLabs characters.`}
            extras={dubExtras}
            settingsButton={!report && dubSettingsButton}
            onDownloadWav={report ? onDownloadWav : undefined}
            onDownloadMp3={report ? onDownloadMp3 : undefined}
            onDownloadWithTracks={report && activeJob.syncAudioTracks?.length ? onDownloadWithTracks : undefined}
            stems={
              report && multiSpeaker && activeJob.syncedStems
                ? activeJob.syncedStems.map((stem) => ({ speaker: stem.speaker, color: speakers.find((sp) => sp.name === stem.speaker)?.color }))
                : undefined
            }
            onDownloadStem={report ? onDownloadStem : undefined}
            onDownloadLines={report ? downloadLines : undefined}
            placedLineCount={placedLines.length}
            onOpenBackground={report && runKeepBackground ? () => setBackgroundOpen(true) : undefined}
            backgroundKept={Boolean(background)}
            onDownloadBackground={downloadKeptBackground && (() => void downloadKeptBackground())}
            onOpenVoiceChanger={report ? onOpenVoiceChanger : undefined}
            openRequest={syncSettingsRequest + cardSettingsRequest}
            fitSource={fitSource}
            subtitles={
              report && syncedCues && syncedCues.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsSrtModalOpen(true)}
                  disabled={isSyncing}
                  title="Export subtitles: .srt or .vtt, timed to the dub or the original"
                  className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 whitespace-nowrap transition-colors disabled:opacity-40 cursor-default"
                >
                  <Sliders className="w-3.5 h-3.5" /> Subtitles
                </button>
              )
            }
          />
        );

        /** Once synced, on the player's row: Voice, the Sync settings, Sync again. */
        const syncActions = report
          ? React.cloneElement(syncPanel, { variant: 'sync', onOpenVoice: () => setVoiceOpen(true), voiceWarn })
          : null;
        /** Once synced, in the status bar: Subtitles, Script, Save the dub. */
        const saveActions = report
          ? React.cloneElement(syncPanel, {
              variant: 'save',
              openRequest: 0,
              saveExtras: legacySaves,
              onExportVideo: canEditTiming
                ? () => {
                    openVideoEdit();
                    setVideoExportOpen(true);
                  }
                : undefined,
              exportVideoBlocked: !activeJob.syncBank ? 'Sync again to make a video of this dub.' : !reviewVideo.video ? 'Add the video first (Add video, by the player).' : null,
              extras: (
                <>
                <button
                  type="button"
                  onClick={() => setDavinciOpen(true)}
                  disabled={isSyncing}
                  aria-haspopup="dialog"
                  title="Export for DaVinci Resolve: a timeline with each line in place, the dub and the subtitles. Works in the free version."
                  className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 whitespace-nowrap transition-colors disabled:opacity-40 cursor-default"
                >
                  <FileOutput className="w-3.5 h-3.5" /> DaVinci
                </button>
                <SaveScriptMenu
                  compact
                  title={`${targetLanguage} script`}
                  onSave={handleExportTargetScript}
                  disabled={segments.length === 0}
                  scope={syncedCues ? scriptScope : undefined}
                  onScopeChange={setScriptScope}
                  removedCount={removedCueIds.size}
                />
                </>
              ),
            })
          : null;
        /** Turbo's Deliver panel: every file the dub can be made into, in place. */
        const deliverActions = report
          ? React.cloneElement(saveActions as React.ReactElement<Record<string, unknown>>, {
              variant: 'deliver',
              // The MP4 window opens over Video edit; the panel stays beside it.
              onExportVideo: () => setVideoExportOpen(true),
            })
          : null;
        turboDubTools.current = { sync: syncActions, save: saveActions };

        // The review video floats over the page, so it stays in view wherever the page is scrolled.
        const reviewClock = { currentTime: sourceClockTime, isPlaying, getLiveTime: getSourceLiveTime, playbackRate };
        const prevCue = () => activeCueIndex > 0 && seekSource(segments[activeCueIndex - 1].startTime);
        const nextCue = () => {
          const next = segments.find((s) => s.startTime > sourceClockTime + 0.05);
          if (next) seekSource(next.startTime);
        };
        /** Edit timing is open in the player, in place of the synced lanes. */
        // Turbo without a video edits in its own editor (turboSoundTimeline): the page under it doesn't make a second timeline.
        const timingOpen = Boolean(report && editingTiming && activeJob.syncBank && activeJob.syncBaseReport && onSyncEditsChange && !(turbo && !reviewVideo.video));
        /** Once synced, the player is the zoomable sync timeline, with the mixer on its lanes and its own transport. */
        const syncedPlayer = Boolean(report) && !timingOpen;
        /** Speed and the review video, on whichever transport the player shows. */
        const playerExtras = (
          <>
            <Select
              value={String(playbackRate)}
              onChange={(v) => onPlaybackRateChange(Number(v))}
              ariaLabel="Playback speed"
              size="sm"
              className="w-[4.5rem] font-mono"
              options={[0.75, 1, 1.25, 1.5].map((r) => ({ value: String(r), label: `${r}×` }))}
            />
            {!reviewVideo.video && (
              <button
                type="button"
                onClick={() => {
                  setReviewVideoShown(true);
                  // In a browser the video's window opens now and picks the file itself.
                  if (!hasDub || !reserveReviewWindow((doc) => reviewVideo.pick(doc))) reviewVideo.pick();
                }}
                title="Watch a local video while the dub plays. It stays silent and is kept with the project until you remove it."
                className="h-8 px-2.5 rounded-lg border border-edge text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1.5 cursor-default"
              >
                <Video className="w-3.5 h-3.5" /> Add video
              </button>
            )}
            {reviewVideo.video && !reviewVideoShown && (
              <button
                type="button"
                onClick={() => {
                  if (hasDub) reserveReviewWindow();
                  setReviewVideoShown(true);
                }}
                title={reviewVideo.video.fromUpload ? 'Watch the video you uploaded while the dub plays. It stays silent.' : undefined}
                className="h-8 px-2.5 rounded-lg border border-edge text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1.5 cursor-default"
              >
                <Video className="w-3.5 h-3.5" /> Show video
              </button>
            )}
          </>
        );

        /**
         * Edit timing's play row, in its own bar (Mock B, 2026-12-10): the row under the lanes goes, the waves get its height.
         * No clock here since Mock C (2026-12-11): the playhead's timecode stands large at the bar's left.
         */
        const timingTransport = (
          <span className="flex flex-wrap items-center gap-2">
            <span role="group" aria-label="Play" className="vgroup flex items-center gap-px rounded-[9px] border border-edge bg-slate-950 p-[2px]">
              <button type="button" onClick={prevCue} title="Previous line" aria-label="Previous cue" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-default">
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button type="button" onClick={onTogglePlay} title={isPlaying ? 'Pause (Space)' : 'Play (Space)'} aria-label={isPlaying ? 'Pause' : 'Play'} className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-100 hover:text-white hover:bg-slate-800 cursor-default">
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
              </button>
              <button type="button" onClick={nextCue} title="Next line" aria-label="Next cue" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-default">
                <ChevronsRight className="w-4 h-4" />
              </button>
            </span>
            {playerExtras}
          </span>
        );

        // While Dub & sync runs, and right after it finishes: what it is doing, with no settings.
        if (syncPage.show) {
          return (
            <SyncProgressPage
              run={syncRun}
              progress={syncProgress}
              reading={readProgress}
              waitingFor={syncWaitingFor}
              isCancelling={isCancellingSync}
              onCancel={() => onCancelSync?.()}
              done={syncPage.done}
              onOpen={syncPage.open}
              characters={dubCharacterCount}
              about={[
                voiceShortName,
                ttsModelName,
                multiSpeaker && `${speakers.length} speakers`,
                syncOptions.voicing === 'continuous' ? (multiSpeaker ? 'one read per speaker' : 'one continuous read') : 'line by line',
              ]
                .filter(Boolean)
                .join(' · ')}
              suggesting={syncOptions.suggest || syncOptions.suggestLonger}
              fitNote={autoFitPanel}
            />
          );
        }

        /** Once synced, on the row over the timeline, at its right: Edit (opens Edit timing). Undo stays on Ctrl + Z here; the history list lives in Edit timing. */
        const syncTools = canEditTiming ? (
          <>
            {!activeJob.syncBank && activeJob.syncBeforeVoiceChange && onUndoVoiceChange && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Undo the voice change? The dub goes back to the voice it had before, with its timing edits, and the new voice is thrown away.')) onUndoVoiceChange();
                }}
                title="Put back the dub from before the voice change, so its timing can be edited again"
                className="h-8 px-3 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 cursor-default flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Undo voice change
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditingTiming(true)}
              disabled={!activeJob.syncBank}
              title={
                activeJob.syncBank
                  ? 'Move, trim, split and stretch the synced lines by hand'
                  : activeJob.syncBeforeVoiceChange
                    ? 'The voice change replaced the whole file: undo it, or Sync again, to edit the timing'
                    : 'Sync again to edit the timing of this dub'
              }
              className={`h-8 px-3 rounded-lg border border-slate-700 text-xs font-medium text-slate-200 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default flex items-center gap-1.5`}
            >
              <Pencil className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={openVideoEdit}
              disabled={!activeJob.syncBank || !reviewVideo.video}
              title={
                !activeJob.syncBank
                  ? 'Sync again to edit this dub with its video'
                  : !reviewVideo.video
                    ? 'Add the video first (Add video, under the player), then edit the dub with it'
                    : 'Edit the dub with its video: the picture, the audio and the captions on one timeline'
              }
              className="h-8 px-3 rounded-lg border border-violet-400/50 bg-violet-500/10 text-xs font-medium text-violet-100 hover:text-white hover:bg-violet-500/20 disabled:opacity-40 disabled:hover:bg-violet-500/10 cursor-default flex items-center gap-1.5"
            >
              <Film className="w-3.5 h-3.5" /> Video edit
            </button>
          </>
        ) : null;

        /** Edit timing: in the player, or with `extraLanes` (the video, the captions) inside Video edit. */
        const renderTimingEditor = (extraLanes?: ExtraLane[], onDropVideo?: (files: File[], time: number, track?: number) => void, extraTools?: React.ReactNode, transport?: React.ReactNode, trackView?: { value: TrackView; onChange: (view: TrackView) => void }, videoBridge?: VideoTimelineBridge) => {
          if (!report || !activeJob.syncBank || !activeJob.syncBaseReport || !onSyncEditsChange) return null;
          return (
                <SyncEditTimeline
                  onDownloadLine={
                    downloadLine &&
                    ((key) => {
                      const unit = latestSimple.current.job?.syncReport?.units.find((u) => u.key === key);
                      if (unit) void downloadLine(unit);
                    })
                  }
                  onOpenBackground={runKeepBackground ? () => setBackgroundOpen(true) : undefined}
                  backgroundKept={Boolean(background)}
                  bank={activeJob.syncBank}
                  bankBlob={activeJob.syncBankBlob}
                  baseReport={activeJob.syncBaseReport}
                  edits={activeJob.syncEdits}
                  onChange={onTimingEditsChange}
                  audio={syncAudio}
                  projectHistory={projectHistory}
                  status={syncEditStatus}
                  live={syncEditLive}
                  onBankAudio={onEditTimingAudio}
                  onDraft={onSyncEditDraft}
                  // Only Video edit shows captions that follow a drag: in Edit timing this state drew the whole Dub page again on every frame of a drag, which froze it (2026-12-11).
                  onDragEdits={videoEditOpen ? setDragEdits : undefined}
                  onRetry={() => onRetrySyncEditRender?.()}
                  sourceBuffer={activeJob.audioBuffer}
                  total={sourceLength || syncedLength}
                  targetLanguage={targetLanguage}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  getLiveTime={getLiveTime}
                  onSeek={onSeek}
                  onPlayFrom={(t) => {
                    onSeek(t);
                    if (!isPlaying) onTogglePlay();
                  }}
                  onClose={() => setEditingTiming(false)}
                  onPickLine={extraLanes ? undefined : setTimingPickedKey}
                  extraLanes={extraLanes}
                  onDropVideo={onDropVideo}
                  extraTools={extraTools}
                  transport={transport}
                  trackView={trackView}
                  videoBridge={videoBridge}
                  syncTools={turbo}
                  title={extraLanes ? 'Timeline' : undefined}
                  renderTrackHead={mixerLevels ? renderTrackHead : undefined}
                  speakerLanes={
                    activeJob.syncBaseReport.mix && onSpeakerLevelChange && onSpeakerMonitorChange
                      ? {
                          colors: Object.fromEntries(speakers.map((s) => [s.name, s.color])),
                          captions: Object.fromEntries(speakers.map((s) => [s.name, speakerCaption(s.name)])),
                          levels: activeJob.syncSpeakerLevels || {},
                          monitor: speakerMonitor || {},
                          onLevel: onSpeakerLevelChange,
                          onMonitor: onSpeakerMonitorChange,
                        }
                      : undefined
                  }
                  elApiKey={elApiKey}
                  takesUnavailableKeys={syncPendingLines}
                  markers={activeJob.syncMarkers || []}
                  onMarkersChange={onUpdateJobFields && ((markers) => onUpdateJobFields({ syncMarkers: markers.length > 0 ? markers : null }))}
                  trackHeights={activeJob.syncTrackHeights}
                  onTrackHeightsChange={onUpdateJobFields && ((heights) => onUpdateJobFields({ syncTrackHeights: Object.keys(heights).length > 0 ? heights : null }))}
                  snap={onUpdateJobFields ? !activeJob.syncSnapOff : undefined}
                  onSnapChange={onUpdateJobFields && ((on) => onUpdateJobFields({ syncSnapOff: on ? null : true }))}
                  onOpenTakes={
                    renderTakes
                      ? (key, phrase, follow, copy) => {
                          // Following the picked line moves an open window only; it never opens one.
                          if (follow && timingTakesKey === null) return;
                          // Nor does it leave edited words that are not voiced yet.
                          if (follow && ((key === timingTakesKey && (copy ?? null) === timingTakesCopy) || timingTakesDirty)) return;
                          setTimingTakesKey(key);
                          setTimingTakesCopy(copy ?? null);
                          setTimingTakesPhrase(phrase ?? null);
                        }
                      : undefined
                  }
                />
          );
        };

        turboSoundTimeline.current = turbo && !reviewVideo.video ? renderTimingEditor(undefined, undefined, undefined, timingTransport) : null;

        return (
        <div className="flex-1 flex flex-col gap-4 animate-in fade-in duration-200">
          {report && !isSyncing && (
            <SyncStatusBar
              report={report}
              handEdits={editedLineCount}
              presetNow={joinPresetLabel(syncOptions)}
              presetSuggestion={lengthSuggestion}
              onUsePreset={syncWithPreset}
              onGoTo={seekSource}
              mixWarnings={multiSpeaker && activeJob.syncMix ? mixWarnings(activeJob.syncMix) : undefined}
              // How the sync went, in a bar of its own over the player; while Edit timing is open, only what needs saying.
              part={timingOpen ? 'notices' : undefined}
            />
          )}
          {report && !isSyncing && autoFitPanel}
          {/* Transport: the lines worth a listen play through it; once synced, the original over the synced dub */}
          {hasDub && (
            <section
              aria-label="Player"
              data-menu-bounds=""
              // Edit timing (Mock C): the timeline, the line card and the dock as one DaVinci panel, split by dark lines, not cards.
              className={timingOpen && !videoEditOpen ? 'flex-1 bg-slate-900 border border-black/50 rounded-lg flex flex-col overflow-hidden' : 'bg-slate-900/90 border border-edge rounded-2xl px-4 py-3 flex flex-col gap-3'}
            >
              {timingOpen && !videoEditOpen && renderTimingEditor(undefined, undefined, undefined, timingTransport)}
              {report && renderTakes && timingTakesUnit && (
                <FloatingWindow
                  title={
                    <>
                      <Mic className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
                      Retake · line {String(segments.findIndex((seg) => String(seg.id) === timingTakesUnit.key) + 1).padStart(2, '0')}
                      {timingTakesCopy && <span className="text-slate-400 font-normal">· the copy only</span>}
                    </>
                  }
                  // One view: the words open, stability and more takes; dragged to any size, the takes go beside the words when wide. Tags are typed with [ or the Tags button.
                  width={680}
                  storageKey="dhvani.retakeWindow.position"
                  resizable
                  confirmClose={timingTakesDirty ? 'Your edited words have not been voiced yet. Close and lose them?' : null}
                  onClose={() => {
                    setTimingTakesKey(null);
                    setTimingTakesDirty(false);
                  }}
                >
                  {renderTakes(timingTakesUnit, () => { setTimingTakesKey(null); setTimingTakesDirty(false); }, timingTakesPhrase, { onDirtyChange: setTimingTakesDirty, pro: true, copy: timingTakesCopy })}
                </FloatingWindow>
              )}
              {report && syncedPlayer && (
                <SyncAlignmentView
                  report={report}
                  reportedTime={sourceClockTime}
                  getLiveTime={getSourceLiveTime}
                  onSeek={seekSource}
                  isPlaying={isPlaying}
                  onTogglePlay={onTogglePlay}
                  sourceBuffer={activeJob.audioBuffer}
                  dubBuffer={activeJob.syncedAudioBuffer || dubBuffer}
                  trackHead={
                    mixerLevels && hasDubAudio
                      ? (track) => (track === 'source' ? renderTrackHead('source', 'Original', 'bg-cyan-400') : renderTrackHead('synth', 'Synced', 'bg-indigo-400'))
                      : undefined
                  }
                  silent={{
                    source: trackMode === 'synth' || Boolean(mixerLevels?.source.muted),
                    synth: trackMode === 'source' || Boolean(mixerLevels?.synth.muted),
                  }}
                  onPrevLine={prevCue}
                  onNextLine={nextCue}
                  transportExtras={playerExtras}
                  toolbar={syncTools}
                  onSeekTrack={(track, t) => {
                    // A lane not being heard starts being heard there; a lane being heard just moves.
                    const leftOut = track === 'source' ? trackMode === 'synth' : trackMode === 'source';
                    if (leftOut) switchTrack(track, { seek: t });
                    else seekSource(t);
                  }}
                />
              )}
              {!syncedPlayer && (
              <div className={timingOpen && !videoEditOpen ? 'flex flex-wrap items-center border-t border-black/50' : 'flex flex-wrap items-center gap-3'}>
              {/* With Edit timing open, play and the clock sit in its own bar (Mock B); the line's two sentences stay here. */}
              {!(timingOpen && !videoEditOpen) && (
              <>
              <button
                type="button"
                onClick={prevCue}
                className="w-8 h-8 rounded-full border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                aria-label="Previous cue"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center cursor-default"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={nextCue}
                className="w-8 h-8 rounded-full border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                aria-label="Next cue"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
              <span className="font-mono text-sm text-slate-100 tabular-nums">
                <LiveClock currentTime={currentTime} isPlaying={isPlaying} getLiveTime={getLiveTime} />{' '}
                <span className="text-slate-500">/ {formatClock((trackMode === 'both' && laneSpan) || heardDuration || totalLength)}</span>
              </span>
              </>
              )}
              {timingOpen && !videoEditOpen && report ? (
                (() => {
                  // Edit timing's line card: while playing, the line under the playhead; else the line picked on the lanes;
                  // else the one at or after the playhead, so the card is never empty (2026-12-11).
                  const byTime = report.units.find((u) => u.placedStart !== null && u.placedEnd !== null && currentTime >= u.placedStart && currentTime <= u.placedEnd);
                  const picked = timingPickedKey ? report.units.find((u) => u.key === timingPickedKey) : undefined;
                  const placed = report.units.filter((u) => u.placedStart !== null && u.placedEnd !== null);
                  const near = placed.find((u) => u.placedEnd! >= currentTime) ?? placed[placed.length - 1];
                  const unit =
                    (isPlaying ? byTime : undefined) ??
                    picked ??
                    byTime ??
                    (activeCue ? report.units.find((u) => u.cueIds.some((id) => String(id) === String(activeCue.id))) : undefined) ??
                    near ??
                    null;
                  const cues = unit ? segments.filter((seg) => unit.cueIds.some((id) => String(id) === String(seg.id))) : [];
                  return (
                    <div className="flex-1 min-w-0">
                      <TimingLineCard
                        flat
                        unit={unit}
                        picked={Boolean(picked) && unit === picked && !isPlaying}
                        source={cues.length ? cues.map(getSourceText).join(' ') : unit?.sourceText ?? ''}
                        dub={cues.length ? cues.map(getTargetText).join(' ') : unit?.text ?? ''}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        onTakes={renderTakes && unit ? () => { setTimingTakesKey(unit.key); setTimingTakesCopy(null); setTimingTakesPhrase(null); } : undefined}
                      />
                    </div>
                  );
                })()
              ) : (
              /* Always the same height, so the row (and the page under it) never jumps between lines. */
              <span aria-live="polite" className="flex-1 min-w-[12rem] h-[70px] flex items-center">
                {activeCue ? (
                  <LinePair fixed source={getSourceText(activeCue)} dub={getTargetText(activeCue)} />
                ) : (
                  <span className="text-xs text-slate-500">Press play.</span>
                )}
              </span>
              )}
              {!report && (
                // Before the first sync there are no lanes, so no track strips: pick the track here.
                <div role="group" aria-label="Listen to" className="flex bg-slate-950 border border-edge rounded-xl p-0.5 gap-0.5">
                  {[
                    { id: 'source' as const, label: 'Original', dot: 'bg-cyan-400' },
                    { id: 'synth' as const, label: 'Dub', dot: 'bg-indigo-400' },
                    { id: 'both' as const, label: 'Both', dot: '' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={trackMode === m.id}
                      onClick={() => switchTrack(m.id)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-default ${
                        trackMode === m.id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m.dot && <span className={`w-2 h-2 rounded-sm ${m.dot}`} />}
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
              {!(timingOpen && !videoEditOpen) && playerExtras}
              </div>
              )}
              {/* The dock, once synced: what the next Sync uses on the left, what the dub is saved as on the right. */}
              {report && !isSyncing && (
                <div className={timingOpen && !videoEditOpen ? 'flex flex-wrap items-center gap-2 px-3 py-2 border-t border-black/50 bg-slate-900' : 'flex flex-wrap items-center gap-2 pt-3 border-t border-edge'}>
                  {syncActions}
                  <span className="flex-1 min-w-[1rem]" />
                  {saveActions}
                </div>
              )}
            </section>
          )}
          {videoEditOpen && timingOpen && reviewVideo.video && (
            <VideoEditWindow
              key={activeJob.id}
              turbo={turbo}
              turboPane={turboPaneAsk}
              onTurboPaneChange={setEditorPane}
              scriptLines={turboScriptLines}
              scriptProps={turboEditScriptProps}
              renderTurboPanel={(pane) =>
                pane === 'voices' ? (
                  turboVoicesPanel(true)
                ) : pane === 'deliver' ? (
                  deliverActions
                ) : (
                  <>
                    {/* What the next Sync uses, and Sync again; then what the dub is saved as. */}
                    <div className="rounded-xl border border-edge p-3 flex flex-wrap items-center gap-2 min-w-0">{syncActions}</div>
                    <div className="rounded-xl border border-edge p-3 flex flex-wrap items-center gap-2 min-w-0">{saveActions}</div>
                  </>
                )
              }
              video={reviewVideo.video}
              inserts={activeJob.videoInserts ?? []}
              onInsertsChange={onVideoInsertsChange}
              videoTracks={activeJob.videoTracks}
              onVideoTracksChange={(videoTracks) => onUpdateJobFields?.({ videoTracks })}
              fullscreenBlocked={videoExportOpen || davinciOpen}
              clock={reviewClock}
              projectName={projectName(activeJob)}
              targetLanguage={targetLanguage}
              captions={shownVideoEditCaptions}
              captionsEdited={Boolean(captionEdit)}
              onCaptionsChange={saveVideoEditCaptions}
              onCaptionsReset={() => saveVideoEditCaptions(null)}
              onUndo={reviewUndo.undo}
              onRedo={reviewUndo.redo}
              captionLimits={{ maxChars: srtOptions.maxCharsPerLine, maxLines: srtOptions.maxLinesPerCue }}
              captionWords={videoEditSaidWords}
              captionStyle={captionStyle}
              onCaptionStyleChange={(style) => onUpdateJobFields?.({ captionStyle: style })}
              captionSaidWords={videoEditSaidWords}
              wordTiming={{ status: captionTiming.status, retry: captionTiming.retry }}
              onSeek={seekSource}
              onTogglePlay={onTogglePlay}
              total={sourceLength || syncedLength}
              snap={!activeJob.syncSnapOff}
              playbackRate={playbackRate}
              onPlaybackRateChange={onPlaybackRateChange}
              renderTimeline={renderTimingEditor}
              audioTracks={(activeJob.syncAudioTracks ?? []).map((track) => ({ name: track.name, gainDb: track.gainDb, color: track.color }))}
              mix={videoMix}
              onMixChange={(mix) => onUpdateJobFields?.({ videoMix: mix })}
              texts={videoTexts}
              onTextsChange={(texts) => onUpdateJobFields?.({ videoTexts: texts.length > 0 ? texts : null })}
              screenText={activeJob.screenText}
              onScreenTextChange={(screenText) => onUpdateJobFields?.({ screenText })}
              scriptPairs={scriptPairs}
              frame={videoFrame}
              onFrameChange={(frame) => onUpdateJobFields?.({ videoFrame: frame })}
              looks={videoLooks}
              onLooksChange={(looks) => onUpdateJobFields?.({ videoLooks: looks.length > 0 ? looks : null })}
              mainTransform={videoTransform}
              mainKeys={videoTransformKeys}
              markers={activeJob.syncMarkers || []}
              onMarkersChange={onUpdateJobFields && ((markers) => onUpdateJobFields({ syncMarkers: markers.length > 0 ? markers : null }))}
              onMainTransformChange={(t, keys) => onUpdateJobFields?.({ videoTransform: isMoved(t) || keys ? { ...t, ...(keys && { keys }) } : null })}
              media={activeJob.videoMedia ?? []}
              onMediaChange={(items) => onUpdateJobFields?.({ videoMedia: items.length > 0 ? items : null })}
              saveState={!syncEditStatus || syncEditStatus.state === 'ready' ? 'saved' : syncEditStatus.state === 'error' ? 'error' : 'saving'}
              trim={activeJob.videoTrim ?? null}
              onTrimChange={(videoTrim) => onUpdateJobFields?.({ videoTrim })}
              renderExport={(info) => (
                <>
                  <button
                    type="button"
                    onClick={() => setDavinciOpen(true)}
                    title={info.trim ? 'Export for DaVinci Resolve. Resolve gets the whole timeline: the trim cuts only the MP4.' : 'Export for DaVinci Resolve: the dub, the captions and the video on a timeline'}
                    className="h-8 px-3 rounded-lg border border-edge text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 flex items-center gap-1.5 cursor-default"
                  >
                    <FileOutput className="w-3.5 h-3.5" /> DaVinci
                  </button>
                  <button
                    type="button"
                    onClick={() => setVideoExportOpen(true)}
                    title="Make an MP4: the video with the dub and the captions"
                    className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default"
                  >
                    <Film className="w-3.5 h-3.5" /> Export MP4
                  </button>
                  {videoExportOpen && reviewVideo.video && (
                    <VideoExportWindow
                      onClose={() => setVideoExportOpen(false)}
                      loadVideo={async () => (await fetch(reviewVideo.video!.url)).blob()}
                      videoName={reviewVideo.video.name}
                      inserts={activeJob.videoInserts}
                      videoTracks={activeJob.videoTracks}
                      insertLimit={info.insertLimit}
                      dub={activeJob.syncedBlob ?? null}
                      audioReady={!syncEditStatus || syncEditStatus.state === 'ready'}
                      captions={info.captions}
                      words={videoEditSaidWords}
                      style={captionStyle}
                      trim={info.trim}
                      length={info.length}
                      videoSize={info.videoSize}
                      defaultName={`${projectFileStem(activeJob)} - ${targetLanguage}`}
                      mix={videoMix}
                      texts={videoTexts}
                      looks={videoLooks}
                      transform={videoTransform}
                      transformKeys={videoTransformKeys}
                      frame={videoFrame}
                      trackCount={renderTrackStems ? activeJob.syncAudioTracks?.filter((track) => !track.muted).length ?? 0 : 0}
                      loadTracks={renderTrackStems}
                      onError={(err) => reportError(err, { title: 'Export MP4 failed', safe: 'The dub, the video and the captions are unchanged.' })}
                    />
                  )}
                </>
              )}
              onClose={() => {
                setVideoEditOpen(false);
                setEditingTiming(false);
              }}
            />
          )}
          {hasDub && reviewVideo.video && reviewVideoShown && !videoEditOpen && (
            <ReviewVideoFloat
              video={reviewVideo.video}
              {...reviewClock}
              onTogglePlay={onTogglePlay}
              onPrevLine={() => activeCueIndex > 0 && seekSource(segments[activeCueIndex - 1].startTime)}
              onNextLine={() => {
                const next = segments.find((s) => s.startTime > sourceClockTime + 0.05);
                if (next) seekSource(next.startTime);
              }}
              trackMode={trackMode}
              onTrackMode={(mode) => switchTrack(mode)}
              onReplace={reviewVideo.pick}
              onRemove={reviewVideo.clear}
              overUpload={reviewVideo.overUpload}
              onHide={() => setReviewVideoShown(false)}
            />
          )}

          {/* Once synced: what is left to act on, then voice and Sync side by side. Before the first dub this step is only passed through on the way to the progress page. */}
          <div className="grid grid-cols-1 gap-4 items-start">
            <div className="flex flex-col gap-4 min-w-0 min-h-0">
              {report && (
                <SyncResultsPanel
                  report={report}
                  handEdits={editedLineCount}
                  progress={syncProgress}
                  reading={readProgress}
                  isSyncing={isSyncing}
                  waitingFor={syncWaitingFor}
                  isCancelling={isCancellingSync}
                  lineCount={segments.length}
                  duration={totalLength}
                  blockedReason={blockedReason}
                  onSync={runSync}
                  presetNow={joinPresetLabel(syncOptions)}
                  presetSuggestion={lengthSuggestion}
                  onUsePreset={syncWithPreset}
                    currentTime={sourceClockTime}
                  isPlaying={isPlaying}
                  onTogglePlay={onTogglePlay}
                  getLiveTime={getSourceLiveTime}
                  onSeek={seekSource}
                  onListen={listenHere}
                  sourceBuffer={activeJob.audioBuffer}
                  dubBuffer={report ? activeJob.syncedAudioBuffer : null}
                  pendingLines={syncPendingLines}
                  onSyncChangedOnly={runSyncChangedOnly}
                  onUseTake={onUseOfferedTake}
                  onKeepTake={onKeepOfferedTake}
                />
              )}
              {!report && <p className="py-16 text-center text-[13px] text-slate-400">Starting the dub…</p>}
            </div>

            {/* Voice, once synced: a window from the Voice button on the player's row. Before the first sync it is on the Dub settings card. */}
            {report && (
              <CenteredPanel open={voiceOpen} onClose={() => !isVoicePickerOpen && setVoiceOpen(false)} label="Voice and delivery" className="max-w-[44rem]" layerClassName="z-40">
                <div className="flex items-center gap-3 px-4 sm:px-5 pt-4 pb-3">
                  <span className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-semibold text-slate-100">Voice and delivery</h2>
                    <p className="text-[12px] text-slate-400">A change applies the next time you sync.</p>
                  </span>
                  <button
                    type="button"
                    onClick={() => setVoiceOpen(false)}
                    aria-label="Close"
                    className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Who speaks: the cast, then the main voice on a line like theirs. */}
                <div className="px-4 sm:px-5 py-3.5 border-t border-edge flex flex-col gap-2">
                  <span className={voiceSection}>{multiSpeaker ? 'Voices' : 'Voice'}</span>
                  {multiSpeaker && onCastChange && (
                    <CastCard
                      speakers={speakers}
                      cast={activeJob.cast}
                      mainVoiceId={elVoiceId}
                      availableVoices={availableVoices}
                      disabled={isSyncing}
                      onPick={(speaker) => {
                        setCastPickFor(speaker);
                        setIsVoicePickerOpen(true);
                      }}
                      onUseMain={(speaker) => onCastChange(speaker, null)}
                      rates={speakerVoiceRates}
                      mainRate={voiceRate}
                    />
                  )}
                  <div
                    className="flex items-center gap-2 py-1"
                    title={multiSpeaker ? 'The main voice speaks for anyone in the cast without a voice of their own.' : undefined}
                  >
                    {multiSpeaker && (
                      <>
                        <span className="w-2 h-2 rounded-full shrink-0 border border-slate-500" />
                        <span className="w-28 shrink-0 text-[13px] text-slate-200">Main voice</span>
                      </>
                    )}
                    <div className="flex-1 min-w-0">
                      <SelectedVoiceSummary voiceId={elVoiceId} availableVoices={availableVoices} compact />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCastPickFor(null);
                        setIsVoicePickerOpen(true);
                      }}
                      className="px-2.5 py-0.5 rounded-lg border border-edge bg-slate-950/60 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-default shrink-0"
                    >
                      Change
                    </button>
                  </div>
                  {favoriteVoices.length > 0 && (
                    <div role="group" aria-label="Favourite voices" className="flex flex-wrap gap-1.5">
                      {favoriteVoices.slice(0, 4).map((fav) => {
                        const on = fav.id === elVoiceId;
                        const name = (fav.name || fav.id).split(/\s+[-–—|]\s+/)[0];
                        return (
                          <button
                            key={fav.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => onElVoiceIdChange(fav.id)}
                            className={`flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full border text-xs transition-colors cursor-default ${
                              on ? 'border-indigo-500 bg-indigo-950/40 text-slate-100' : 'border-edge text-slate-300 hover:bg-slate-800/60'
                            }`}
                            title={fav.name}
                          >
                            <span className="w-5 h-5 rounded-full bg-slate-700 text-white text-[10px] font-semibold flex items-center justify-center">
                              {name.charAt(0).toUpperCase()}
                            </span>
                            <span className="truncate max-w-[7rem]">{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* How it is voiced and written out: every setting one row, the name left and the control right. */}
                <div className="px-4 sm:px-5 py-3.5 border-t border-edge flex flex-col gap-3">
                  <span className={voiceSection}>Delivery</span>
                  <VoiceRow label="Model">
                    {voiceEngine === 'elevenlabs' && elModelId && onElModelIdChange && elModels.length > 0 ? (
                      <Select
                        id="dub-el-model"
                        ariaLabel="Model"
                        value={elModelId}
                        onChange={onElModelIdChange}
                        disabled={isSyncing}
                        size="sm"
                        className="w-[14rem]"
                        menuWidth={340}
                        options={[
                          ...(!elModels.some((m) => m.model_id === elModelId) ? [{ value: elModelId, label: ttsModelName }] : []),
                          ...elModels.map((m) => ({
                            value: m.model_id,
                            label: m.name,
                            hint: m.token_cost_factor && m.token_cost_factor !== 1 ? `${m.token_cost_factor}× credits` : undefined,
                            description: m.description ? m.description.split(/(?<=\.)\s/)[0] : undefined,
                          })),
                        ]}
                      />
                    ) : (
                      <span className="text-xs font-medium text-slate-200">{ttsModelName}</span>
                    )}
                  </VoiceRow>
                  {onVoiceExpressionChange && (() => {
                    // Tags are written for one continuous read on a model that performs them; anything else is Neutral (or Off).
                    const cartesia = voiceEngine === 'cartesia';
                    const current: VoiceExpression = takesCues || voiceExpression === 'off' ? voiceExpression : 'neutral';
                    return (
                      <VoiceRow
                        label="Expression"
                        warn={current === 'natural' && expressionPrep ? <span className="block text-[11px]"><ExpressionPrepNote view={expressionPrep} onSeeTags={seeExpressionTags} /></span> : undefined}
                        hint={
                          current === 'off'
                            ? "The script as written, in the voice's own settings. Nothing added."
                            : current === 'natural'
                              ? cartesia
                                ? 'Follows how the original speaker spoke: each line gets one mild emotion, like calm or curious.'
                                : 'Follows how the original speaker spoke: their pace and pauses, with calm tags only.'
                              : current === 'expressive'
                                ? cartesia
                                  ? 'The voice takes its emotion from the words. Can sound dramatic.'
                                  : 'Adds emotion tags guessed from the script. Can sound dramatic.'
                                : takesCues
                                  ? "Calm and steady in the speaker's own voice. No tags, one tone throughout."
                                  : `Calm and steady in the speaker's own voice. ${notTagged}`
                        }
                      >
                        <VoiceSeg<VoiceExpression>
                          label="Expression"
                          value={current}
                          onPick={onVoiceExpressionChange}
                          disabled={isSyncing}
                          choices={[
                            { id: 'off', label: 'Off' },
                            { id: 'neutral', label: 'Neutral' },
                            { id: 'natural', label: 'Natural', off: !takesCues, title: takesCues ? undefined : notTagged },
                            { id: 'expressive', label: 'Expressive', off: !takesCues, title: takesCues ? undefined : notTagged },
                          ]}
                        />
                      </VoiceRow>
                    );
                  })()}
                  {onDubMatchLoudnessChange && (
                    <VoiceRow
                      label={multiSpeaker ? 'Even out speakers' : 'Even out loudness'}
                      hint={
                        dubMatchLoudness
                          ? multiSpeaker
                            ? 'One gain per speaker: every voice at one level, its own dynamics kept.'
                            : 'Every line is brought to one level.'
                          : multiSpeaker
                            ? 'Every line exactly as voiced.'
                            : 'Each line keeps exactly the level it was voiced at.'
                      }
                    >
                      <VoiceSwitch
                        label={multiSpeaker ? 'Even out speakers' : 'Even out loudness'}
                        on={dubMatchLoudness}
                        onChange={onDubMatchLoudnessChange}
                        disabled={isSyncing}
                      />
                    </VoiceRow>
                  )}
                  {onDubAudioQualityChange && (
                    <VoiceRow label="Audio quality" hint={DUB_AUDIO_QUALITIES.find((q) => q.id === dubAudioQuality)?.hint} warn={dubQualityNotice}>
                      <VoiceSeg
                        label="Audio quality"
                        value={dubAudioQuality}
                        onPick={onDubAudioQualityChange}
                        disabled={isSyncing}
                        choices={DUB_AUDIO_QUALITIES.map((q) => ({
                          id: q.id,
                          label: q.id === 'pcm_48000' ? 'WAV 48 kHz' : q.id === 'mp3_44100_192' ? 'MP3 192' : 'MP3 128',
                          title: `${q.label}. ${q.hint}`,
                        }))}
                      />
                    </VoiceRow>
                  )}
                  {multiSpeaker && onMixPeakChange && <MixPeakChoice value={mixPeak} onChange={onMixPeakChange} disabled={isSyncing} />}
                </div>

                {/* The voice's own sliders, two by two. */}
                {showVoiceSliders && (
                  <div className="px-4 sm:px-5 py-3.5 border-t border-edge flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className={voiceSection}>Voice settings</span>
                      <span className="flex-1 min-w-0 text-[11px] text-slate-500 truncate">
                        {elVoiceSettings ? 'Yours' : "The voice's own"}
                      </span>
                      {elVoiceSettings && (
                        <button
                          type="button"
                          onClick={() => onElVoiceSettingsChange?.(null)}
                          disabled={isSyncing}
                          title="Back to the voice's own ElevenLabs settings"
                          className="shrink-0 text-[11px] text-indigo-400 hover:text-indigo-300 cursor-default"
                        >
                          Use the voice's own
                        </button>
                      )}
                      <ResetDefaultsButton
                        onClick={() => onElVoiceSettingsChange?.({ ...DEFAULT_VOICE_SETTINGS })}
                        disabled={isSyncing || isElevenLabsDefault(shownVoiceSettings)}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                      {[
                        {
                          key: 'stability' as const,
                          label: 'Stability',
                          full: 'Stability',
                          ends: elModelId && performsAudioTags(elModelId) ? ['Creative', 'Robust'] : ['More variable', 'More stable'],
                        },
                        { key: 'similarity_boost' as const, label: 'Similarity', full: 'Similarity', ends: ['Low', 'High'] },
                        { key: 'style' as const, label: 'Style', full: 'Style exaggeration', ends: ['None', 'Exaggerated'] },
                      ].map((s) => (
                        // One line a setting: its name, the slider, the value. What the two ends mean is on hover.
                        <label key={s.key} className="flex items-center gap-2.5 min-w-0" title={`${s.full}: ${s.ends[0]} (0) to ${s.ends[1]} (1)`}>
                          <span className="w-[4.25rem] shrink-0 text-[12.5px] font-medium text-slate-200">{s.label}</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={shownVoiceSettings[s.key] ?? 0}
                            disabled={isSyncing}
                            onChange={(e) => onElVoiceSettingsChange?.({ ...shownVoiceSettings, [s.key]: parseFloat(e.target.value) })}
                            aria-label={s.full}
                            className="flex-1 min-w-0 accent-indigo-500 cursor-default disabled:opacity-60"
                          />
                          <span className="w-8 shrink-0 text-right font-mono text-xs text-slate-300 tabular-nums">
                            {(shownVoiceSettings[s.key] ?? 0).toFixed(2)}
                          </span>
                        </label>
                      ))}
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex-1 min-w-0 text-[12.5px] font-medium text-slate-200">Speaker boost</span>
                        <VoiceSwitch
                          label="Speaker boost"
                          on={shownVoiceSettings.use_speaker_boost !== false}
                          onChange={(on) => onElVoiceSettingsChange?.({ ...shownVoiceSettings, use_speaker_boost: on })}
                          disabled={isSyncing}
                        />
                      </div>
                    </div>
                  </div>
                )}
                {onOpenVoiceChanger && (
                  <div className="px-4 sm:px-5 py-3.5 border-t border-edge">
                    <button
                      type="button"
                      onClick={() => {
                        setVoiceOpen(false);
                        onOpenVoiceChanger();
                      }}
                      disabled={isSyncing}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-edge bg-slate-950/60 hover:bg-slate-800 text-left text-slate-200 transition-colors disabled:opacity-40 cursor-default"
                    >
                      <AudioWaveform className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px]">Change the voice of this dub</span>
                        <span className="block text-[11.5px] text-slate-500 truncate">Keeps the timing, without syncing again</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    </button>
                  </div>
                )}
              </CenteredPanel>
            )}
          </div>

          {/* Full voice library, opened from Change */}
        </div>
        );
      })()}

      <CenteredPanel open={dubSettingsOpen && Boolean(activeJob)} onClose={closeDubSettings} label="Dub settings" className="max-w-[100rem] h-full">
        {dubSettingsCard}
      </CenteredPanel>
      {syncSettingsAlone && !onDubStep && (
        <SyncSettingsDialog
          options={syncOptions}
          onOptionsChange={setSyncOptions}
          multiSpeaker={multiSpeaker}
          isSyncing={isSyncing}
          onClose={() => setSyncSettingsAlone(false)}
        />
      )}

      {/* The voice library over any step: the main voice, or one speaker's from the cast.
          On <body> so it opens in front of the window it was opened from (Voice and delivery, Speakers),
          which are on <body> too; under the error popup (z-80). */}
      {isVoicePickerOpen && createPortal(
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a voice"
          onClick={(e) => e.target === e.currentTarget && setIsVoicePickerOpen(false)}
          onKeyDown={(e) => e.key === 'Escape' && setIsVoicePickerOpen(false)}
        >
          <PageScrollLock />
          <div className="w-full max-w-5xl flex flex-col gap-3">
            <div className="flex items-center justify-end gap-3">
              {castPickFor && (
                <span className="mr-auto text-sm text-slate-200">
                  Voice for <SpeakerChip speaker={speakerByName.get(castPickFor)} name={castPickFor} />
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsVoicePickerOpen(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-default"
              >
                <X className="w-3.5 h-3.5" /> Done
              </button>
            </div>
            <VoiceSelectorCard
              elVoiceId={castPickFor ? activeJob?.cast?.[castPickFor]?.voiceId || elVoiceId : elVoiceId}
              onElVoiceIdChange={castPickFor && onCastChange ? (id) => onCastChange(castPickFor, id) : onElVoiceIdChange}
              shortlist
              layout="list"
              pinnedVoiceIds={setupPinnedVoices}
              availableVoices={availableVoices}
              loading={voicesLoading}
              targetLanguage={targetLanguage}
              voiceEngine={voiceEngine}
              onVoiceEngineChange={onVoiceEngineChange}
              className="h-[78vh]"
            />
          </div>
        </div>,
        document.body,
      )}

      {/* Floating Export Toast Notification */}
      {exportSuccessMessage && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-slate-100 text-slate-950 text-[12.5px] font-medium shadow-2xl animate-in fade-in slide-in-from-bottom-2"
        >
          <Check className="w-3.5 h-3.5 shrink-0" />
          {exportSuccessMessage}
          {toastUndo && (
            <button
              type="button"
              onClick={toastUndo}
              className="ml-1.5 -mr-1.5 px-2.5 py-0.5 rounded-full bg-slate-950 text-slate-100 text-[12px] font-semibold hover:bg-slate-800 cursor-default"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Custom SRT Export Settings & Live Preview Modal */}
      {activeJob?.syncReport && hasSyncReport && (
        <DavinciExportWindow
          open={davinciOpen}
          onClose={() => setDavinciOpen(false)}
          title={projectFileStem(activeJob)}
          fileStem={projectFileStem(activeJob)}
          report={activeJob.syncReport}
          dub={activeJob.syncedBlob ?? null}
          stems={multiSpeaker ? activeJob.syncedStems : null}
          colorOf={davinciColorOf}
          subtitleLanguage={targetLanguage}
          pendingCount={syncPendingLines.length}
          hasSubtitles={Boolean(activeJob.subtitleEdits?.[subtitleEditKey('target', 'synced')]?.cues?.length || syncedCues?.length)}
          source={activeJob.file?.size ? activeJob.file : null}
          reviewVideoName={reviewVideo.video?.name ?? null}
          loadReviewVideo={() => getReviewVideo(activeJob.id)}
          inserts={davinciInserts({
            fileStem: projectFileStem(activeJob),
            inserts: activeJob.videoInserts,
            videoTracks: activeJob.videoTracks,
            limit: activeJob.audioBuffer?.duration || activeJob.audioMetadata?.duration || activeJob.syncReport.duration || 0,
            edits: activeJob.syncEdits,
            audioTracks: activeJob.syncAudioTracks,
            audioFiles: activeJob.syncAudioFiles,
          })}
          screenStills={davinciStills}
          edits={activeJob.syncEdits}
          buildSrt={buildDavinciSrt}
          onError={(err) => reportError(err, { title: 'Export for DaVinci failed', safe: 'The dub and its files are unchanged.' })}
        />
      )}
      <SrtExportModal
        isOpen={isSrtModalOpen}
        onClose={() => setIsSrtModalOpen(false)}
        segments={segments}
        targetLanguage={targetLanguage}
        fileStem={activeJob ? projectFileStem(activeJob) : undefined}
        initialOptions={srtOptions}
        onOptionsChange={(newOpts) => setSrtOptions(newOpts)}
        synthAudioDuration={activeJob?.synthAudioBuffer?.duration}
        hasSynthAudio={!!activeJob?.synthesizedAudioUrl}
        syncedSegments={syncedCues}
        audio={{ original: activeJob?.file, synced: activeJob?.syncedAudioUrl, dubbed: activeJob?.synthesizedAudioUrl }}
        syncStale={syncPendingLines.length > 0}
        video={reviewVideo.video}
        subtitleEdits={activeJob?.subtitleEdits}
        onSubtitleEditChange={
          onUpdateJobFields &&
          ((key, edit) => {
            const next = { ...(activeJob?.subtitleEdits || {}) };
            if (edit) next[key] = edit;
            else delete next[key];
            onUpdateJobFields({ subtitleEdits: Object.keys(next).length > 0 ? next : null });
          })
        }
        exportChoice={subtitleChoice}
        onExportChoiceChange={(choice) => {
          setSubtitleChoice(choice);
          saveSubtitleExportChoice(choice);
        }}
      />

      {/* The transcript's Edit was saved: Undo for a while */}
      {transcriptSaved > 0 && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 pl-4 pr-2 py-2 rounded-xl bg-slate-800 border border-slate-700 shadow-2xl shadow-black/60 text-[12.5px] text-slate-200">
          Transcript changes saved.
          {onReviewHistory && (
            <button
              type="button"
              onClick={() => {
                onReviewHistory('undo');
                setTranscriptSaved(0);
              }}
              className="h-7 px-2.5 rounded-lg hover:bg-slate-700 text-indigo-300 hover:text-indigo-200 font-medium cursor-default"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Custom Script Paste & Alignment Modal */}
      <CustomScriptAlignModal
        isOpen={isAlignModalOpen}
        onClose={() => {
          setIsAlignModalOpen(false);
          setAlignHandOff(null);
        }}
        incoming={alignHandOff}
        segments={segments}
        targetLanguage={targetLanguage}
        audioDuration={activeJob?.audioBuffer?.duration}
        onApplyAlignedScript={handleApplyAlignedSegments}
      />

      {/* Translation Custom Prompt Modal (Local Fallback) */}
      <TranslationPromptModal
        isOpen={isLocalPromptModalOpen}
        onClose={() => setIsLocalPromptModalOpen(false)}
        currentPrompt={customPrompt || ''}
        currentPresetId={promptPresetId || DEFAULT_PROMPT_PRESET_ID}
        targetLanguage={targetLanguage}
        hasActiveSegments={segments.length > 0}
        hasAudioFile={!!activeJob?.file}
        onSavePrompt={(p, id) => {
          if (onUpdateTranslationPrompt) onUpdateTranslationPrompt(p, id);
        }}
        onRetranslateSegments={onRetranslateSegments}
        onRetranscribeAudio={onRetranscribeAudio}
        isTranslating={isTranslatingLanguage}
        translationPreview={translationProgress?.preview}
        segmentCount={segments.length}
        audioDuration={activeJob?.audioBuffer?.duration || 0}
      />
      {backgroundWindow}
      {turbo && (
        <>
          {/* Room at the foot of the page, so the bar never covers its last row. */}
          <div aria-hidden="true" className="shrink-0" style={{ height: TURBO_BAR_HEIGHT }} />
          {prepShown && (
            <TurboPrepEditor
              pane={prepPane}
              onPaneChange={(pane) => {
                setPrepPane(pane);
                if (pane) setTurboPick(pane);
                else if (turboState.canEditSound) setTurboPick('edit');
              }}
              editTimeline={turboState.canEditSound && !syncPage.show ? turboSoundTimeline.current : null}
              targetLanguage={targetLanguage}
              hasMedia={Boolean(activeJob)}
              video={activeJob ? reviewVideo.video : null}
              currentTime={currentTime}
              isPlaying={isPlaying}
              getLiveTime={getLiveTime}
              onSeek={onSeek}
              onTogglePlay={onTogglePlay}
              total={activeJob?.audioBuffer?.duration || activeJob?.audioMetadata?.duration || 0}
              buffer={activeJob?.audioBuffer ?? null}
              dub={hasSyncReport && !turboState.canEditVideo ? dubBuffer ?? null : null}
              lines={prepLines}
              renderPanel={(pane) => (pane === 'media' ? turboMediaPanel() : pane === 'voices' ? turboVoicesPanel(hasSyncReport) : turboDubPanel())}
              scriptProps={turboPrepScriptProps}
            />
          )}
          <TurboPageBar page={turboPage} state={turboState} onPick={turboGo} />
        </>
      )}
    </div>
  );
};

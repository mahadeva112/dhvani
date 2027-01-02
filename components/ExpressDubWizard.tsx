import React, { useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback, useContext, useSyncExternalStore } from 'react';
import { updateQueueItem } from '../services/renderQueue';
import type { ExportSettings } from '../services/exportPresets';
import { useVideoTimecodeFps } from './useVideoTimecodeFps';
import { AiMarksContext } from './AiEditChip';
import { settleAiExport } from '../services/appBridge';
import { aiWork, wholeShare } from '../services/aiWork';
import { useAiBefore } from './AiWorkParts';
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
  Upload,
  AudioLines,
  ClipboardCheck,
  Timer,
} from 'lucide-react';
import { DubCheckWindow } from './DubCheckWindow';
import type { ScriptCheck, ScriptFinding } from '../types';
import { AudioSegment, BatchJob, EditedSubtitle, MixPeakMode, ProcessingStatus, SpeakerProfile, SpeakerVoice, SubtitleEdit, TargetSource, TrackSwitchOptions, type TranslationDoubt } from '../types';
import { MeaningDoubt } from './review/MeaningDoubt';
import { hasTranscript } from '../services/steps';
import { isEditOnly } from '../services/editOnly';
import { normalizeCutFx } from '../services/cutFx';
import { projectFades } from '../services/v1Fades';
import { runsEnd, soundRuns, sourceAt, timelineAt, type TimeMap } from '../services/v1Runs';
import type { ArrangeHow } from '../services/v1Arrange';
import { V1RunsContext } from './ReviewVideoPanel';
import { stuckPassages } from '../services/scriptShare';
import { alignCustomScriptWithGemini } from '../services/geminiService';
import { projectFileStem, projectName } from '../services/projects';
import { copySourceOf, pasteInto, pastedNote, stretchesOf, type Pasted } from '../services/projectClipboard';
import { noteAudioEdit, wasInAudioEdit } from '../services/openProjects';
import type { CopyDesk } from './copyDesk';
import { apiPutBlob } from '../services/apiClient';
import { useVoiceMatches } from '../services/useVoiceMatches';
import { listSpeakers, likelySlips, overlapsBefore, speakerOf, isMultiSpeaker, newSpeakerName, ownSettingsOf, speakerGenderMatters, SPEAKER_COLORS } from '../services/speakers';
import type { SpeakerSlip } from '../services/speakers';
import { SpeakerBar, SpeakerStrip, CueSelectionBar, SpeakerPicker, SpeakerCueNotes, CastCard, MixPeakChoice, StemDownloads, mixWarnings, speakerShortName, SpeakerName } from './SpeakerPanel';
import { retranslateCues, translationFraction, type RetranslateProgress } from '../services/subtitleService';
import { TargetScriptChoice } from './TargetScriptChoice';
import type { FitToVoiceProps } from './FitToVoiceSwitch';
import { TranslationModeSelect, translationModeOptions, type TranslationMode, type TranslationModeOptions } from './TranslationModeSelect';
import { ThreeStepWindow, type ThreeStepTab } from './ThreeStepWindow';
import { useStyles } from './style/parts';
import { openStyleWindow, styleLine } from '../services/ownStyles';
import { wordsToSend } from '../services/styleChoice';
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
import { autoCastPlan, hearSpeakerVoice, isSadhguruVoice, needVoices, speakerIsSadhguru, suggestSpeakerVoices, type AutoCastSpeaker } from '../services/speakerVoice';
import { samplePassage } from '../services/samplePassages';
import { VoiceTryLine } from './VoiceTryLine';
import { AudioEffects } from './AudioEffects';
import { DUB_EFFECT_KINDS, effectsLabel, type AudioEffects as AudioEffectsOn } from '../services/audioEffects';
import { ResetDefaultsButton } from './ResetDefaultsButton';
import { audioBufferToWav, decodeAudioBlobUrl } from '../services/audioService';
import {
  generateTargetLanguageScript,
  downloadFile,
  TargetScriptFormat,
  SrtOptions,
  loadSrtOptions,
  saveSrtOptions,
  cuesOf,
  withCues,
  adjustSegmentsForDubbedTimeline,
  SubtitleExportChoice,
  loadSubtitleExportChoice,
  saveSubtitleExportChoice,
  resolveSubtitleTiming,
  buildSubtitleSegments,
  generateSrtContent,
  retimeSrt,
  measuredSubtitleWords,
  frameTiming,
  srtToVtt,
  SRT_PRESETS,
  withLineCount,
  SUBTITLE_FRAME_RATES,
} from '../services/srtService';
import { aiSrtOptions, srtStats, type AiSrtAsk } from '../services/aiSubtitles';
import { cuesForExport, editedSrt, fingerprint, subtitleEditKey } from '../services/subtitleEdits';
import { captionFaults, captionsMeant, endedWithShots, joinCaptions, overChanges, recutCaptions, splitCaptionAfter, withOwnLook } from '../services/agentCaptions';
import { reportError } from '../services/errorPopup';
import { DavinciExportWindow } from './DavinciExportWindow';
import { davinciInserts, davinciLeftOut } from '../services/davinciExport';
import { timelineMapper } from '../services/playbackTimeline';
import { ReviewWaveformPlayer } from './ReviewWaveformPlayer';
import { GrammarCheckButton, GrammarPanel, type GrammarScope } from './review/GrammarPanel';
import { VoiceCommasChip } from './review/VoiceCommas';
import { COMMA_SECONDS, autoCommasOf, voiceCommasOf, withCommasIn, type CommaPace } from '../services/voiceCommas';
import { PaceChips, TagsButton, TagsPanel, TagsWindowBody, type PaceView } from './review/PaceTags';
import { ReviewKeysHints, ReviewViewMenu, ShowLinesMenu, ToolCount, ToolDot, ToolTip, toolIcon, menuRow } from './review/ReviewMenus';
import { CenteredPanel } from './CenteredPanel';
import { ReviewTranslationPanel } from './review/ReviewTranslationPanel';
import { ScriptCheckButton, ScriptCheckPanel, type ScriptCheckScope } from './review/ScriptCheckPanel';
import { allFindings, checkableLines, checkedLines, chosenWords, pauseFindings, runScriptCheck, withDismissed, withMovedWords } from '../services/scriptCheck';
import { checkGrammar as checkGrammarLines, type GrammarFix, type GrammarState } from '../services/grammarCheck';
import { needsPauseMarks, pauseAnswersVersion, pauseAskOf, requestPauseMarks, watchPauseAnswers, withPauseMarks } from '../services/pauseMarks';
import { SelectedVoiceSummary, POPULAR_ELEVENLABS_VOICES, VoiceEngine } from './VoiceSelectorCard';
import { CastWindow, type CastWindowSpeaker } from './CastWindow';
import { ProjectsStrip } from './ProjectsStrip';
import { BatchDubStrip } from './BatchDubWindow';
import { ClickupTasks } from './ClickupTasks';
import type { ClickupTask } from '../services/clickup';
import { MediaStrip } from './MediaStrip';
import { FloatingWindow } from './FloatingWindow';
import { useProjectReviewVideo } from './ReviewVideoPanel';
import { useLightCopiesOf } from './useLightCopy';
import { Select, languageOptions } from './Select';
import { getReviewVideo } from '../services/storageService';
import { isVideoFile } from '../services/smallerVideo';
import type { MediaItem } from '../services/videoEdit';
import { ReviewVideoFloat, reserveReviewWindow } from './ReviewVideoFloat';
import { ReviewVideoDock, type ReviewDockLine } from './review/ReviewVideoDock';
import { useLiveTime } from './useLiveTime';
import { makeDubDragFeed } from './useDubDrag';
import { TrackStrip } from './TrackStrip';
import { MAX_DB, MIN_DB, type MixerLevels, type MixerTrack, type TrackLevel } from './useTrackMixer';
import { useFavoriteVoices } from '../services/favoriteVoicesService';
import { PhoneticSmartTextarea } from './PhoneticSmartTextarea';
import { SrtExportModal } from './SrtExportModal';
import { CustomScriptAlignModal, type ScriptHandOff } from './CustomScriptAlignModal';
import { PASTE_SCRIPT_EVENT } from '../services/clickup';
import { FastTranslationPreview } from './FastTranslationPreview';
import { QaCockpit } from './QaCockpit';
import { SyncResultsPanel, SyncSettingsDialog, SyncSettingsPanel, SyncStatusBar, useSyncOptions } from './SyncPanel';
import { DubSettingsCard, dubSettingsChanges, dubSettingsChips } from './DubSettingsCard';
import { SyncProgressPage, useSyncPageView, useSyncRun } from './SyncProgressPage';
import { SyncAlignmentView } from './SyncAlignmentView';
import { LinePair } from './LinePair';
import { TimingLineCard } from './TimingLineCard';
import type { PlayedControl } from './PlayedBack';
import { AudioEditHeader, AudioEditLines, AudioEditMeters, AudioEditSplit, AudioEditVideo, useAudioEditFullscreen, useAudioEditPanels, useFillWindow } from './AudioEditPanels';
import { topHeight, type AudioEditLine } from '../services/audioEditPanels';
import { describeChange, joinPresetLabel, pickLengthByHand, presetName } from './SyncJoinSettings';
import { presetSuggestion, type SyncJoinPreset } from '../services/syncPresets';
import { lineTextNow } from '../services/syncPending';
import { canVoiceAs, lineSpeakerNow, speakerChangedLines, type SpeakerChange } from '../services/speakerChange';
import { SpeakerChangeChip, OldVoiceMark } from './SpeakerChangeNotice';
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
import { AutoFixButton, type AutoDirectorPanelProps } from './AutoDirectorPanel';
import { autoFixLimitsOf, lineBadness, type AutoFixLimits, type AutoFixOutcome } from '../services/autoDirector';
import { autoRetakeLimitsOf, creditsFor, type AutoRetakeLimits } from '../services/autoRetake';
import { DEFAULT_DUB_AUDIO_QUALITY, DUB_AUDIO_QUALITIES, type DubAudioQuality } from '../services/dubAudioQuality';
import type { EstimateMethod, LineContext, SpeakerFitRates, SyncOptions, SyncPreviewUnit, SyncProgress, SyncReport, SyncUnitReport } from '../services/syncService';
import { syllableFit, syllableRate, timeLine } from '../services/speechTiming';
import { learnedPace, learnPaceFromSync, voicePaceKey, type LearnedPace } from '../services/voicePace';
import { withRealLengths } from '../services/realLengths';
import { useSyncPreview, useLineFixes, LineFixControls, WordingButtons, isShort, EstimateSwitch, estimateBasis, directionFor, RATE_BASIS_NOTE, LINE_OPTIONS, DubEstimateLane, LineFitRow, LineFitWordings, type PlaceDrag, type StretchDraft } from './SyncPreviewPanel';
import { SyncFitPills, SyncFitStrip, hasSyncFitPills } from './SyncFitStrip';
import { ExpressionPrepChip, ExpressionPrepNote, type ExpressionPrepView } from './ExpressionPrep';
import { LineTagsButton } from './review/LineTagEditor';
import { BulkTagBar } from './review/BulkTagBar';
import { tagsInLine, type ExpressionLine } from '../services/expressionPrep';
import { letterCount, partEnd, pauseCutsOf, placeOf, withCut, withLinePlaces, withLineRate, withLineRates, withPartStart, withPauseChoice, type PauseChoice } from '../services/linePlaces';
import type { WordingRequest } from './TakesPanel';
import type { ChangedVoice, RetakeVoiceProgress } from '../services/changedVoices';
import { stripPauses } from '../server/lib/linePauses.js';
import type { RateBasis, VoiceRateState } from '../services/voiceRate';
import { VoiceRateCard } from './VoiceRateCard';
import type { SpeakerMonitor } from '../services/speakerLevels';
import type { RewriteDirection } from './SyncPreviewPanel';
import { LineColumns, SourceLineLane, SourcePauses } from './review/LineColumns';
import { FitBar, FitMenuFooter, fitBarParts, needsFix, pauseAdvice } from './FinalScriptFit';
import { SaveScriptMenu, type ScriptScope } from './SaveScriptMenu';
import { DOCX_MIME, buildScriptDocx, scriptDocxFileName, scriptDocxRows } from '../services/scriptDocx';
import { saveFileAs } from '../services/saveFile';
import { pictureEdl } from '../services/editWorkspace';
import type { StoryDesk } from './StoryPanel';
import type { Style } from '../services/myStyle';
import { SRT_OPTIONS_EVENT } from './useAppMemory';
import { addTimeline, freeName, removeTimeline, renameTimeline, switchTimeline, timelinesOf } from '../services/timelines';
import { fieldsFor, flattenNests, nestAgain, nestPicked, oldNests, openNested, outerOf, takeApart } from '../services/nested';
import type { NestControls } from './TimelineName';
import type { VideoInsert } from '../services/videoEdit';
import { timecodeFps } from '../services/timecode';
import { dropExport, leaveExport, openExportBehind, setExportNav, showExport, showExportAgain, useExportView, type ExportKind } from './ExportNav';
import { CutListPage, DubAudioPage, ProjectPage, ScriptPage } from './ExportExtras';
import type { ExportMakers, MadeFile } from '../services/exportPlace';
import { hueOf, lineIndexByCue } from './lineColors';
import { DEFAULT_PROMPT_PRESET_ID } from '../services/translationPromptPresets';
import { promptStyleName } from '../services/savedTranslationPrompts';
import { runQa, useQaConfig } from '../services/qaService';
import { useGlossaryTerms } from '../services/glossaryService';
import { choicesFor, rememberChoice } from '../services/wordingChoices';
import { useSignoff } from '../services/signoffService';
import { ScriptTableView } from './review/ScriptTableView';
import { FIT_DOT, lineFitOf, type LineFit } from './review/lineFit';
import { openScriptLine } from './review/scriptDoc';
import { findIndicLanguageConfig } from '../services/indicTransliteration';
import { CueEditButtons, CueEditNotice, CueEditToast, PickableWords, useCueEditing, useReviewUndoKeys, type ReviewUndo } from './review/CueEditBar';
import { reviewHistoryLabels } from '../services/reviewHistory';
import type { ProjectHistoryView } from './HistoryMenu';
import { LIST_END_ROOM, ListNotes } from './FloatingNotes';
import { StableLabel } from './StableLabel';
import { SyncEditTimeline, type AudioTrackLanes, type ExtraLane, type SyncEditStatus, type TrackView, type VideoTimelineBridge } from './SyncEditTimeline';
import { VideoEditWindow } from './VideoEditWindow';
import type { ChangeVideoInserts } from '../services/videoInsertAudio';
import { VideoExportWindow } from './VideoExportWindow';
import { AiFrames, type FramesAsk } from './AiFrames';
import { ProBackgroundWindow } from './ProBackgroundWindow';
import { fileSafe, sliceSeconds, zipFiles } from '../services/audioDownloads';
import { partSpan } from '../services/dubPart';
import {
  backgroundOf,
  bufferChannels,
  changeBackground,
  dropBackground,
  floatWav,
  keepBackground,
  saveStemCost,
  separateBackground,
} from '../services/backgroundStems';
import { CrashGuard } from './CrashGuard';
import { listenToTrack } from '../services/soundListen';
import { roomOf, stripAudio } from '../services/roomListen';
import { audioParts } from '../services/syncEditModel';
import { captionsFromSrt, clampTrim, DEFAULT_BRIDGE_SECONDS, dragCaption, fitCaptionsToVoice, holdCaptionGaps, insertTrack, isMoved, mainKeys, mainTransform, normalizeVideoMix } from '../services/videoEdit';
import { normalizeTextItems } from '../services/textOverlay';
import type { ScriptPair } from '../services/screenText';
import { scriptLinesOf } from '../services/scriptCuts';
import { projectSound } from '../services/compSound';
import { followsSound, tuneTexts } from '../services/comp/heard';
import { screenStills } from '../services/screenTextStills';
import { normalizeFrame } from '../services/videoFrame';
import { normalizeLooks } from '../services/videoLooks';
import { masksOn } from '../services/clipMasks';
import { v1SourceTime } from '../services/v1Fx';
import { normalizeCaptionStyle } from '../services/captionStyle';
import { useVoiceWords } from '../services/useVoiceWords';
import { isAutoEdit, isClip, partLine, partsOf, spokenSpan, type AudioTrack, type SyncEdits } from '../services/syncEditService';
import { linePartsOf } from '../services/takeParts';
import { alignTakeWords, firstWordAt, readNeighbours, takesOf, type TakeAsk } from '../services/syncTakesService';
import { TakesPanel, TakesTitle } from './TakesPanel';
import { PageScrollLock } from './usePageScrollLock';
import { lineVoices } from '../services/lineVoice';
import { anchorCaptions, backOnVoice, captionsOverChangedLines, captionsReshaped, followDubEdits, voiceOffset } from '../services/captionFollow';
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
/** Review's Fit button: whether the lines are marked by how they fit their time. Off until asked for. */
const REVIEW_FIT_KEY = 'dhvani.review.fit.v1';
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


/** 125.4 -> "2:05", 3725 -> "1:02:05" */
const formatClock = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** The Cast window is closed: nothing to work out for it. */
const NO_CAST_SPEAKERS: CastWindowSpeaker[] = [];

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

/** How long a video is, read from its file; 0 when it cannot be read. */
const videoSeconds = (url: string) =>
  new Promise<number>((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => resolve(Number.isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => resolve(0);
    v.src = url;
  });

interface ExpressDubWizardProps {
  /** The step on screen, owned by App so the header can show and change it. */
  onOpenProject?: (id: string) => void;
  /** Every saved project, for the Projects strip under Pro's drop area (count, last one). */
  projects?: BatchJob[];
  /** Opens Your projects, the full window (rename, export, delete). */
  onOpenProjects?: () => void;
  /** Opens a ClickUp task (Upload's From ClickUp list). */
  onOpenClickupTask?: (task: ClickupTask) => void;
  activeStep: number;
  onStepChange: (step: number) => void;
  activeJob: BatchJob | null;
  onFileSelect: (files: FileList | File[]) => void;
  /** The project's own video could no longer be read (changed or moved on disk): the copy kept of it, to put in its place. */
  onVideoFileBack?: (projectId: string, file: File) => void;
  /** A YouTube or Drive link's file, downloaded on the first page, and whether to transcribe it at once. */
  onLinkFile?: (file: File, transcribe: boolean) => void;
  onLoadSampleSession: () => void;
  targetLanguage: string;
  onTargetLanguageChange: (lang: string) => void;
  languages: { code: string; label: string }[] | string[];
  /** Live stage message from the transcription/translation pipeline. */
  pipelineStatus?: string;
  elVoiceId: string;
  /** The user picked the main voice: this project keeps it. */
  /** A main voice picked by hand; `forSadhguru` when the one who speaks in it is him. */
  onElVoiceIdChange: (v: string, forSadhguru?: boolean) => void;
  /** Auto cast gave the lead a voice: it may change again. */
  onAutoMainVoice: (v: string, waits?: boolean) => void;
  /** The main voice a new project starts from: the user's last pick. */
  usualVoiceId: string;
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
  /** Edit video only: straight to Video edit with no transcript and no dub (a video not yet dubbed). */
  onEditOnly?: () => void;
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
  /** How much expression the dub is voiced with: Off, Neutral or Natural (from the source audio). */
  voiceExpression?: VoiceExpression;
  onVoiceExpressionChange?: (expression: VoiceExpression) => void;
  /** Natural heard ahead of Dub: the chip on Review and the note under Expression; null when Natural isn't in use. */
  expressionPrep?: ExpressionPrepView | null;
  /** A line's Natural tags, if heard for it as it is now. */
  expressionOfLine?: (segment: AudioSegment) => ExpressionLine | null;
  /** A line's tags heard with older tag rules, shown faded while it is heard again. */
  oldExpressionOfLine?: (segment: AudioSegment) => ExpressionLine | null;
  /** A line's tags changed by hand on Review. */
  onExpressionLineChange?: (segment: AudioSegment, tagged: string) => void;
  /** Drops a line's own tags. */
  onExpressionLineReset?: (segment: AudioSegment) => void;
  /** Tags off for this project: no tag reaches the voice; they are kept. */
  tagsOff?: boolean;
  onTagsOffChange?: (off: boolean) => void;
  /** The line as heard from the original, offered where the speaker did it. */
  heardOfLine?: (segment: AudioSegment) => string | null;
  /** Hears one line's part of the original now (Review's Hear the original); absent without the source audio. */
  onHearLine?: (segment: AudioSegment) => void;
  /** The line being heard that way, or its error. */
  hearingLine?: { id: string; error?: string } | null;
  /** Match the original's pace and pauses: the Tags window, and the chips on Review's open line while it is on. */
  pace?: PaceView | null;
  /** What Expression did for the Dub & sync running now, for its progress page. */
  syncExpressionNote?: string | null;
  /** The Cartesia model a Cartesia dub is voiced with: Natural needs a sonic-3 one. */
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
  /** ElevenLabs' audio effects on the dub (distance, filter); null with none. */
  dubEffects?: AudioEffectsOn | null;
  onDubEffectsChange?: (effects: AudioEffectsOn | null) => void;
  /** Dub & sync: the dub, voiced line by line and placed on the original's phrases. */
  onSyncDub?: (options: SyncOptions) => void;
  /** Gives each speaker without a voice one before the dub starts; what it did in words, or null. */
  /** Puts on the voices the user keeps, and says who still has none: the dub waits for them. */
  onCastBeforeDub?: (jobId: string) => Promise<{ did: string | null; waiting: string[] }>;
  /** The voices of the user's other dubs in this language, latest first: Auto cast takes from these first. */
  usedVoices?: () => string[];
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
  /** V1's pieces rearranged in Video edit, with what goes along (services/v1Arrange.ts). */
  onArrangeV1?: (map: TimeMap, how: ArrangeHow, label: string) => void;
  /** An edit of the whole timeline (services/wholeTimeline.ts), as one step. */
  onWholeEdit?: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void;
  onSyncEditsChange?: (edits: SyncEdits, label: string, tracks?: AudioTrack[], captions?: { subtitleEdits: Record<string, SubtitleEdit> | null }) => void;
  onVideoInsertsChange: ChangeVideoInserts;
  /** Edit timing's tracks of outside audio: their files, and mute and solo for listening. */
  syncAudio?: AudioTrackLanes;
  /** Saves the dub with its tracks mixed in, as WAV or MP3. */
  /** What the Export window's files are made by. */
  fileMakers: ExportMakers;
  /** Each track of outside audio alone, at its level, for Video edit's MP4 (none without tracks). */
  renderTrackStems?: () => Promise<import('../services/videoExport').TrackStem[]>;
  /** Puts back the synced dub from before a whole-file voice change, so its timing can be edited again. */
  onUndoVoiceChange?: () => void;
  /** Whether the synced dub has caught up with the edits. */
  syncEditStatus?: SyncEditStatus;
  /** The project once its dub's file has every edit in it (App's dubReady). */
  onDubReady?: (jobId: string) => Promise<BatchJob>;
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
  /** Asks for a new take of each of these synced lines. */
  onRetakeSyncLines?: (units: SyncUnitReport[], takes: number) => void;
  /** Uses, or turns down, the take Sync offered for a line that ran long. */
  onUseOfferedTake?: (unit: SyncUnitReport) => void;
  onKeepOfferedTake?: (unit: SyncUnitReport) => void;
  /** Voices new takes of a synced line now, of the whole line or of some of its words (TakesPanel). */
  onVoiceSyncTakes?: (unit: SyncUnitReport, options: TakeAsk) => void;
  /** Retakes lines given to another speaker since the dub, each in the new speaker's voice, and uses the new takes (services/speakerChange.ts). */
  onRetakeSpeakerLines?: (keys: string[]) => void;
  /** How far that retake is, while it runs. */
  speakerRetake?: { done: number; of: number } | null;
  onStopSpeakerRetake?: () => void;
  /** Puts one of a line's takes in the dub. */
  /** `copy`: put the take on that Alt + drag copy of the line only; the line keeps its take. */
  onUseSyncTake?: (key: string, takeId: string, copy?: string) => void;
  /** Auto-fix's last run on this dub (services/autoDirector.ts), or null before any. */
  autoFix?: {
    outcome: AutoFixOutcome;
    undone?: boolean;
    retake?: { state: 'running' | 'done' | 'stopped'; done: number; of: number; credits: number; current?: string; held?: number; rejected?: number };
  } | null;
  /** What Auto-fix's retakes would be with these limits: lines and credits, about; null when no line needs one. */
  autoFixRetakeOffer?: (limits: AutoRetakeLimits) => { lines: number; least: number; most: number; ceiling: number } | null;
  onAutoFixRetake?: (fix: AutoFixLimits, retake: AutoRetakeLimits) => void;
  onAutoFixStopRetake?: () => void;
  autoFixCanUndo?: boolean;
  autoFixCanPutBack?: (key: string) => boolean;
  onAutoFixRun?: (limits: AutoFixLimits) => void;
  /** Auto-fix is working out this dub's lines now. */
  autoFixWorking?: boolean;
  onAutoFixUndo?: () => void;
  onAutoFixPutBack?: (key: string) => void;
  /** Drops a line's takes but Sync's own and the one in the dub. */
  onClearSyncTakes?: (key: string) => void;
  /** The voice a speaker was changed into by the voice changer, while their retakes are changed into it; null otherwise. */
  changedVoiceOf?: (speaker: string, key?: string) => ChangedVoice | null;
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
  /** Where the user was listening on the timeline, to go back to (Audio edit, Video edit). */
  played?: PlayedControl;
  trackMode: 'source' | 'synth' | 'both';
  /** Switches what is heard as one action; see TrackSwitchOptions. */
  onTrackModeChange: (mode: 'source' | 'synth' | 'both', options?: TrackSwitchOptions) => void;
  /** The listening level of each track in the Dub step's player; solo is `trackMode`. */
  mixerLevels?: MixerLevels;
  onMixerLevelChange?: (track: MixerTrack, patch: Partial<TrackLevel>) => void;
  /** A track's peak level right now, 0 to 1, for its meter. */
  getTrackPeak?: (track: MixerTrack) => number;
  /** What comes out right now, 0 to 1: the original, the dub and the music together. */
  getMainPeak?: () => number;
  onReviewMute?: (muted: boolean) => void;
  /** Video edit open over the Dub step: the bar's fourth step, held by the app. */
  videoEditStep: boolean;
  onVideoEditStep: (open: boolean) => void;
  /** Why Video edit cannot open now, for the bar; null when it can. */
  onVideoEditLocked: (why: string | null) => void;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  onResetSession?: () => void;
  onDownloadWav: () => void;
  onDownloadSrt: () => void;
  /** Saves the script; `lines` replaces the cues when the script follows the synced dub. */
  onDownloadScript?: (format?: TargetScriptFormat, lines?: AudioSegment[]) => void;
  /** Files for a project's Media bin, added to what it holds by then: they may take minutes to come (services/binWork.ts). */
  onAddToMedia?: (id: string, added: MediaItem[]) => void;
  /** Saves the project's subtitle edits and Edit timing markers. */
  onUpdateJobFields?: (patch: Partial<Pick<BatchJob, 'subtitleEdits' | 'syncMarkers' | 'syncTakeChoices' | 'syncTrackHeights' | 'syncSnapOff' | 'syncAudioTracks' | 'syncLockedLanes' | 'captionLinkOff' | 'voiceWords' | 'leadIn' | 'captionStyle' | 'captionCues' | 'videoTrim' | 'videoMix' | 'videoTexts' | 'screenText' | 'videoGenerations' | 'videoStory' | 'videoFrame' | 'videoLooks' | 'videoCutFx' | 'videoTransform' | 'videoTracks' | 'videoMedia' | 'cast' | 'dubPart' | 'translationDoubts' | 'scriptCheck' | 'threeStepRun'>>) => void;
  isCompact?: boolean;
  customPrompt?: string;
  promptPresetId?: string;
  onRetranslateSegments?: (prompt: string, options?: TranslationModeOptions) => Promise<void>;
  /** The transcript's explicit "Translate" choice; the only path that translates a waiting transcript. */
  onTranslateTranscript?: (options?: TranslationModeOptions) => Promise<void>;
  /** ElevenLabs' translation card for the script choice (Pro). */
  elevenTranslationCard?: React.ReactNode;
  /** Saves the transcript as Dhvani JSON, paragraph text or subtitles; never transcribes or translates. */
  onExportTranscript?: (format: TranscriptFormat) => Promise<TranscriptExportResult>;
  /** Puts a cut made on the transcript screen on the project, keeping the cut as transcribed for Reset. */
  onApplyTranscriptSegments?: (segments: AudioSegment[], label?: string) => void;
  /** The dub voice's speaking rate, measured from a sample read when it is picked (services/voiceRate.ts). */
  voiceRate?: VoiceRateState;
  /** By voice id, what sets each dub voice's pace now (voiceRateKey): a line read otherwise is estimated again. */
  voiceReadAs?: Record<string, string>;
  /** How fast each speaker's voice reads, for the commas only it gets (services/voiceCommas.ts), as Sync works them out. */
  commaPacesFor?: (language: string, cast: BatchJob['cast'] | undefined, segments: AudioSegment[]) => (speaker?: string | null) => CommaPace | null;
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
  onOpenVoiceChanger?: () => void;
  onChangeVoiceOf?: (file: File, onDone: (file: File) => void) => void;
  /** Switches, adds or removes Video edit's timelines: one step of Undo. */
  /** `buffers`: sounds the change brings, decoded already. */
  onChangeTimelines?: (change: (job: BatchJob) => Partial<BatchJob>, label: string, buffers?: Record<string, AudioBuffer>) => void;
  /** Opens the standalone text-to-speech studio. */
  onOpenTextToSpeech?: () => void;
  analysisSensitivity?: number;
  onSensitivityChange?: (sensitivity: number) => void;
  /** Gives a speaker their own voice; null hands them back to the main voice. */
  onCastChange?: (speaker: string, voiceId: string | null, forSadhguru?: boolean) => void;
  /** One speaker's gender or own settings; null clears their own settings and keeps the gender. */
  onSpeakerProfileChange?: (speaker: string, patch: Partial<SpeakerProfile> | null) => void;
  /** A saved cast put on the speakers of the same name. */
  /** The memory's voices, by speaker in small letters, for Auto cast; and its looks for Story, in a wide or a tall film. */
  rememberedVoices?: Record<string, string>;
  memoryStyle?: (tall: boolean) => Style;
  onApplySavedCast?: (next: { cast: Record<string, SpeakerVoice>; speakerProfiles: Record<string, SpeakerProfile> }) => void;
  /** Renames a speaker on every cue; a name already in use merges the two. */
  onRenameSpeaker?: (from: string, to: string) => void;
  /** How a mix of several voices above full scale is written. */
  mixPeak?: MixPeakMode;
  onMixPeakChange?: (mode: MixPeakMode) => void;
  onDownloadStem?: (speaker: string) => void;
}

export const ExpressDubWizard: React.FC<ExpressDubWizardProps> = ({
  onOpenProject,
  projects = [],
  onOpenProjects,
  onOpenClickupTask,
  activeStep,
  onStepChange,
  activeJob,
  onFileSelect,
  onVideoFileBack,
  onLinkFile,
  onLoadSampleSession,
  targetLanguage,
  onTargetLanguageChange,
  languages,
  pipelineStatus = '',
  elVoiceId,
  onElVoiceIdChange,
  onAutoMainVoice,
  usualVoiceId,
  availableVoices,
  voicesLoading = false,
  voiceEngine = 'elevenlabs',
  onVoiceEngineChange,
  onOpenPhoneticKeyboard,
  onAutoTranscribe,
  onEditOnly,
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
  oldExpressionOfLine,
  onExpressionLineChange,
  onExpressionLineReset,
  tagsOff = false,
  onTagsOffChange,
  heardOfLine,
  onHearLine,
  hearingLine,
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
  dubEffects = null,
  onDubEffectsChange,
  onSyncDub,
  onCastBeforeDub,
  usedVoices,
  onSyncFromScratch,
  onSyncChangedOnly,
  onSyncOptionsChange,
  syncSettingsRequest = 0,
  onSyncEditsChange,
  onArrangeV1,
  onWholeEdit,
  onVideoInsertsChange,
  syncAudio,
  fileMakers,
  renderTrackStems,
  onUndoVoiceChange,
  syncEditStatus = { state: 'ready' },
  onDubReady,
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
  onRetakeSyncLines,
  onUseOfferedTake,
  onKeepOfferedTake,
  onVoiceSyncTakes,
  onRetakeSpeakerLines,
  speakerRetake = null,
  onStopSpeakerRetake,
  onUseSyncTake,
  autoFix,
  autoFixCanUndo = false,
  autoFixCanPutBack,
  onAutoFixRun,
  autoFixWorking = false,
  onAutoFixUndo,
  onAutoFixPutBack,
  autoFixRetakeOffer,
  onAutoFixRetake,
  onAutoFixStopRetake,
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
  played,
  trackMode,
  onTrackModeChange,
  mixerLevels,
  onMixerLevelChange,
  getTrackPeak,
  getMainPeak,
  onReviewMute,
  videoEditStep: videoEditOpen,
  onVideoEditStep: setVideoEditOpen,
  onVideoEditLocked,
  playbackRate = 1.0,
  onPlaybackRateChange,
  onResetSession,
  onDownloadWav,
  onDownloadSrt,
  onDownloadScript,
  onUpdateJobFields: updateJobFields,
  onAddToMedia,
  isCompact = true,
  customPrompt,
  promptPresetId,
  onRetranslateSegments,
  onTranslateTranscript,
  elevenTranslationCard,
  voiceRate,
  voiceReadAs,
  commaPacesFor,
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
  onOpenVoiceChanger,
  onChangeVoiceOf,
  onChangeTimelines,
  onOpenTextToSpeech,
  analysisSensitivity = 50,
  onSensitivityChange,
  onCastChange,
  onSpeakerProfileChange,
  rememberedVoices,
  memoryStyle,
  onApplySavedCast,
  onRenameSpeaker,
  mixPeak = 'float',
  onMixPeakChange,
  onDownloadStem,
}) => {
  // While the user holds Before (an AI app's bar), what is on screen is not the project: nothing drawn from it may be saved.
  const onUpdateJobFields = useMemo<typeof updateJobFields>(() => updateJobFields && ((patch) => { if (!aiWork.get().before) updateJobFields(patch); }), [updateJobFields]);
  const changeInserts = useCallback<ChangeVideoInserts>((...given) => (aiWork.get().before ? undefined : onVideoInsertsChange(...given)), [onVideoInsertsChange]);
  const aiMarks = useContext(AiMarksContext);
  const [playingSegmentId, setPlayingSegmentId] = useState<string | number | null>(null);
  const [showApiKeyInput, setShowApiKeyInput] = useState(false);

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
  /** The line whose tags are open, from the tag button at its end. */
  const [tagLineId, setTagLineId] = useState<string | null>(null);
  /** The cue whose Voice commas card is open. */
  const [commaLineId, setCommaLineId] = useState<string | null>(null);
  /** The Tags window (Match the original's pace and pauses), open over Review. */
  const [tagsOpen, setTagsOpen] = useState(false);
  /** Which tab the column beside Review's list shows while the video is docked and Tags or Grammar is open. */
  const [sideTab, setSideTab] = useState<'video' | 'grammar' | 'script'>('video');
  /** The Tags button and its dropdown: a click outside it closes the dropdown. */
  const tagsBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tagsOpen) return;
    const away = (e: MouseEvent) => {
      if (tagsBox.current && !tagsBox.current.contains(e.target as Node)) setTagsOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setTagsOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [tagsOpen]);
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
  /** Fit (2026-12-26): too long, tight and ends early, told by a dot after the line in Cues and a thin line under it in Script. Off by default, as in Check the dub. */
  const [reviewFitShown, setReviewFitShown] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REVIEW_FIT_KEY) === 'on';
    } catch {
      return false;
    }
  });
  const toggleReviewFit = () => {
    const on = !reviewFitShown;
    setReviewFitShown(on);
    try {
      localStorage.setItem(REVIEW_FIT_KEY, on ? 'on' : 'off');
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
  /** The Export window (components/ExportFrame.tsx): what is in view, and all that was opened since it was, which stays. */
  const exportView = useExportView();
  const exportOpened = (kind: ExportKind) => exportView.opened.includes(kind);
  const subtitlesInView = exportView.kind === 'cues';
  // The subtitle preview plays its own audio; the project's playback stops so the two never overlap.
  useEffect(() => {
    if (subtitlesInView && isPlaying) onTogglePlay();
  }, [subtitlesInView]);
  const [isAlignModalOpen, setIsAlignModalOpen] = useState<boolean>(false);
  /** A script pasted or dropped on the script choice, for the paste window to start from. */
  const [alignHandOff, setAlignHandOff] = useState<ScriptHandOff | null>(null);
  // A script from elsewhere (a ClickUp task's) opens Paste script with it.
  useEffect(() => {
    const open = (e: Event) => {
      const file = (e as CustomEvent<{ file?: File; text?: string }>).detail;
      if (!file?.file && !file?.text) return;
      setAlignHandOff({ n: Date.now(), file: file.file, text: file.text });
      setIsAlignModalOpen(true);
    };
    window.addEventListener(PASTE_SCRIPT_EVENT, open);
    return () => window.removeEventListener(PASTE_SCRIPT_EVENT, open);
  }, []);
  /** Dub step: the player's lanes are the Edit timing timeline. */
  const [timingFor, setTimingFor] = useState<string | null>(null);
  // Each project's own: on the first draw of another project it is shut already, so nothing of the last one's is drawn with this one's lines.
  const editingTiming = Boolean(activeJob) && timingFor === activeJob!.id;
  const timingProject = useRef<string | null>(null);
  timingProject.current = activeJob?.id ?? null;
  const setEditingTiming = useCallback((open: boolean) => setTimingFor(open ? timingProject.current : null), []);
  /** The dub line picked on Edit timing's lanes, shown in the line card under them. */
  const [timingPickedKey, setTimingPickedKey] = useState<string | null>(null);
  /** A local video to watch the dub against; it is only looked at, never part of the project. */
  const reviewVideo = useProjectReviewVideo(activeJob?.id, activeJob?.file, onVideoFileBack);
  useVideoTimecodeFps(reviewVideo.video?.url);
  // Big videos get a light copy by themselves, for every viewer: V1's first, then what is on the tracks and in the Media bin.
  const clipFiles = useMemo(
    () => [...new Set([...(activeJob?.videoInserts ?? []).filter((c) => !c.still), ...(activeJob?.videoMedia ?? []).filter((m) => m.kind === 'video')].map((x) => x.file).filter((f): f is File => f instanceof File))],
    [activeJob?.videoInserts, activeJob?.videoMedia]
  );
  useLightCopiesOf(activeJob?.id, reviewVideo.video?.file, clipFiles);
  /** An MP4 an AI app asked for (dhvani_app_export_video): Video edit opens and its Export window runs by itself. */
  // An export asked for from outside the window: an AI app's, or the render queue's (with its settings and item).
  const [aiExport, setAiExport] = useState<{ requestId: string; jobId: string; name: string; folder: string; quality: 'high' | 'standard' | 'small'; settings?: ExportSettings; autoDialogue?: boolean; queueItemId?: string } | null>(null);
  /** The Export window starts afresh for each asked-for export, and keeps its finished state after one. */
  const exportKey = useRef('own');
  if (aiExport && exportKey.current !== aiExport.requestId) exportKey.current = aiExport.requestId;
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent).detail;
      if (!ask?.requestId) return;
      if (!activeJob || ask.jobId !== activeJob.id) {
        settleAiExport(ask.requestId, { error: 'The project was not open when the MP4 was to start.' });
        return;
      }
      setAiExport(ask);
      if (trackMode === 'source') switchTrack('synth');
      setEditingTiming(true);
      setVideoEditOpen(true);
      // The render queue's own page stays in view while it makes its files here.
      if (ask.queueItemId) openExportBehind('video');
      // An AI app's is made behind, with no window: its bar says how far it is (AiWorkParts), and the user works on.
    };
    window.addEventListener('dhvani:ai-export-mp4', onAsk);
    return () => window.removeEventListener('dhvani:ai-export-mp4', onAsk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob, trackMode]);
  /** An AI app's Copy animation look (dhvani_app_copy_animation, action look): Video edit opens and its Screen page reads the picture. */
  const [aiCopyLook, setAiCopyLook] = useState<{ requestId: string; ref: string; watch: boolean } | null>(null);
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent).detail;
      if (!ask?.requestId) return;
      if (!activeJob || ask.jobId !== activeJob.id) {
        settleAiExport(ask.requestId, { error: 'The project was not open when the looking was to start.' });
        return;
      }
      setAiCopyLook({ requestId: ask.requestId, ref: String(ask.ref ?? ''), watch: ask.watch !== false });
      setEditingTiming(true);
      setVideoEditOpen(true);
    };
    window.addEventListener('dhvani:ai-copy-look', onAsk);
    return () => window.removeEventListener('dhvani:ai-copy-look', onAsk);
  }, [activeJob]);
  /** Frames an AI app asked to see (dhvani_app_frames): Video edit has all they are drawn from. */
  const [aiFrames, setAiFrames] = useState<FramesAsk | null>(null);
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent).detail;
      if (!ask?.requestId) return;
      if (!activeJob || ask.jobId !== activeJob.id) {
        settleAiExport(ask.requestId, { error: 'The project was not open when the frames were to be made.' });
        return;
      }
      setAiFrames(ask);
      setEditingTiming(true);
      setVideoEditOpen(true);
    };
    window.addEventListener('dhvani:ai-frames', onAsk);
    return () => window.removeEventListener('dhvani:ai-frames', onAsk);
  }, [activeJob]);
  useEffect(() => {
    if (!aiFrames || reviewVideo.video) return;
    const timer = window.setTimeout(() => {
      settleAiExport(aiFrames.requestId, { error: 'Video edit has no video to show frames of.' });
      setAiFrames(null);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [aiFrames, reviewVideo.video]);
  // An AI export with no video to make it from never starts: say so.
  useEffect(() => {
    if (!aiExport || reviewVideo.video) return;
    const timer = window.setTimeout(() => {
      settleAiExport(aiExport.requestId, { error: 'Video edit has no video to make the MP4 from.' });
      setAiExport(null);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [aiExport, reviewVideo.video]);
  // The same for an AI app's Copy animation look: no video, no Video edit to read the picture in.
  useEffect(() => {
    if (!aiCopyLook || reviewVideo.video) return;
    const timer = window.setTimeout(() => {
      settleAiExport(aiCopyLook.requestId, { error: 'Video edit has no video to read the texts from.' });
      setAiCopyLook(null);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [aiCopyLook, reviewVideo.video]);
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
  /** Dub step, once synced: Check the dub, from its button before Save the dub. */
  const [checkOpen, setCheckOpen] = useState(false);
  /** Raised by Check the dub's Save the dub…: opens the Save the dub window. */
  const [saveRequest, setSaveRequest] = useState(0);
  const [timingTakesPhrase, setTimingTakesPhrase] = useState<{ from: number; to: number } | null>(null);
  /** The parts of that line picked on the timeline, when it is cut in several: the window opens on their words. */
  const [timingTakesParts, setTimingTakesParts] = useState<string[] | null>(null);
  /** The Alt + drag copy of that line being retaken on its own, or null for the line itself. */
  const [timingTakesCopy, setTimingTakesCopy] = useState<string | null>(null);
  /** The retake window holds edited words not yet voiced. */
  const [timingTakesDirty, setTimingTakesDirty] = useState(false);
  useEffect(() => {
    if (!editingTiming) setTimingTakesKey(null);
    // Edit timing closing (Done, a new sync) closes Video edit with it.
    if (!editingTiming) {
      setVideoEditOpen(false);
      dropExport('video');
    }
  }, [editingTiming]);
  // Video edit holds the lines' own timeline open while it is (from the bar's step, a button or an AI app), and shuts it after.
  const videoEditWas = useRef(false);
  const backInTiming = useRef(false);
  useEffect(() => {
    if (videoEditOpen === videoEditWas.current) return;
    videoEditWas.current = videoEditOpen;
    if (videoEditOpen && trackMode === 'source') switchTrack('synth');
    // Gone from Video edit to a project left in Audio edit: that one's stays open.
    setEditingTiming(videoEditOpen || backInTiming.current);
    backInTiming.current = false;
  }, [videoEditOpen]);
  // Another project, or leaving the Dub step, closes it too.
  useEffect(() => {
    setVideoEditOpen(false);
    leaveExport();
  }, [activeJob?.id, activeStep]);
  // Audio edit is each project's own: open on one gone back to that was left in it, shut on any other.
  const timingOf = useRef<string | undefined>(undefined);
  useEffect(() => {
    const id = activeJob?.id;
    if (timingOf.current !== id) {
      timingOf.current = id;
      backInTiming.current = Boolean(id && wasInAudioEdit(id));
      setEditingTiming(backInTiming.current);
      return;
    }
    backInTiming.current = false;
    if (id) noteAudioEdit(id, editingTiming && !videoEditOpen);
  }, [activeJob?.id, editingTiming, videoEditOpen]);
  const [appSrtOptions, setAppSrtOptions] = useState<SrtOptions>(() => loadSrtOptions());
  // Set by the memory as a project starts.
  useEffect(() => {
    const again = () => setAppSrtOptions(loadSrtOptions());
    window.addEventListener(SRT_OPTIONS_EVENT, again);
    return () => window.removeEventListener(SRT_OPTIONS_EVENT, again);
  }, []);
  /** What this project's captions are cut by: a format gives a project limits of its own. */
  const captionCues = activeJob?.captionCues ?? null;
  const srtOptions = useMemo(() => withCues(appSrtOptions, captionCues), [appSrtOptions, captionCues]);
  const changeSrtOptions = (options: SrtOptions) => {
    const own = captionCues && onUpdateJobFields;
    // The project's own limits stay with it; the rest is the app's, for every project.
    if (own && JSON.stringify(cuesOf(options)) !== JSON.stringify(cuesOf(srtOptions))) own({ captionCues: cuesOf(options) });
    const next = own ? withCues(options, cuesOf(appSrtOptions)) : options;
    setAppSrtOptions(next);
    saveSrtOptions(next);
  };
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

  // Not on Review's opening or a change of view: those go back to where the user was (reviewPlace).
  const lastFilter = useRef(`${pacingFilter}|${searchQuery}`);
  useEffect(() => {
    const filter = `${pacingFilter}|${searchQuery}`;
    if (lastFilter.current === filter) return;
    lastFilter.current = filter;
    setCurrentPage(1);
  }, [searchQuery, pacingFilter]);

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
    // Kept here at once: a cut saves the typing before it first, and the second change must hold the first.
    latestSegments.current = latestSegments.current.map((seg) => {
      const text = byId.get(String(seg.id));
      return text === undefined ? seg : { ...seg, textTarget: text, targetText: text };
    });
    onReplaceSegments(latestSegments.current);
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
  /** The picture's clips, texts and sounds for Resolve: a nested timeline as what is inside it. */
  const flatForResolve = useMemo(() => (activeJob ? flattenNests(activeJob) : { inserts: [], texts: [], edits: {}, tracks: [], changed: [] as string[] }), [activeJob]);

  // Several speakers: who they are, labels that look like slips, and where two talk at once.
  const speakers = useMemo(() => listSpeakers(segments), [segments]);
  const multiSpeaker = useMemo(() => isMultiSpeaker(segments), [segments]);
  // Sync settings, Speakers: rules of their own, only where several speak.
  const speakerNamesForSync = useMemo(() => (multiSpeaker ? speakers.map((s) => s.name) : undefined), [multiSpeaker, speakers]);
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
    ? "Natural needs every speaker's voice on Eleven v3 or v4 (or Sonic 3 for a Cartesia voice)."
    : voiceEngine === 'cartesia'
      ? 'Natural needs a Sonic 3 model.'
      : 'Natural needs Eleven v3 or v4.';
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
      if (!buffer || names.length === 0) return {} as Record<string, HeardState>;
      listenAbort.current?.abort();
      const controller = new AbortController();
      listenAbort.current = controller;
      setHeardVoices((prev) => ({ ...prev, ...Object.fromEntries(names.map((n) => [n, { state: 'listening' } as HeardState])) }));
      const results: Record<string, HeardState> = {};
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
          results[speaker] = result;
          setHeardVoices((prev) => ({ ...prev, [speaker]: result }));
        }
      };
      // A few speakers at a time: quick, without a burst of calls on a big cast.
      await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
      return controller.signal.aborted ? null : results;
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
  /** Lines the translation's meaning check still doubts (App: translationDoubts), by each of their cues. */
  const doubtByCue = useMemo(() => {
    const map = new Map<string, TranslationDoubt>();
    for (const doubt of activeJob?.translationDoubts || []) for (const id of doubt.cueIds) map.set(String(id), doubt);
    return map;
  }, [activeJob?.translationDoubts]);
  /** "Looks right": the user read the line and the doubt goes. */
  const dismissDoubt = (doubt: TranslationDoubt) => {
    const rest = (activeJob?.translationDoubts || []).filter((d) => d !== doubt);
    onUpdateJobFields?.({ translationDoubts: rest.length ? rest : null });
  };
  const cueIndexById = useMemo(() => new Map(segments.map((seg, i) => [String(seg.id), i])), [segments]);
  // Lines given to another speaker since the dub (services/speakerChange.ts): their dub is still in the old voice.
  const syncBankNow = activeJob?.syncBank;
  const syncBaseNow = activeJob?.syncBaseReport;
  const speakerChanges = useMemo(() => speakerChangedLines(segments, syncBankNow, syncBaseNow), [segments, syncBankNow, syncBaseNow]);
  const speakerChangeByCue = useMemo(() => {
    const byCue = new Map<string, SpeakerChange>();
    if (!speakerChanges.length || !syncBaseNow) return byCue;
    const units = new Map(syncBaseNow.units.map((unit) => [unit.key, unit]));
    for (const change of speakerChanges) for (const id of units.get(change.key)?.cueIds ?? []) byCue.set(String(id), change);
    return byCue;
  }, [speakerChanges, syncBaseNow]);
  /** For a line's retake window: who the dub plays it as, who reads a retake, and in which voice (null: none picked yet). */
  const newSpeakerOf = (key: string) => {
    const change = speakerChanges.find((c) => c.key === key);
    if (!change?.to) return null;
    const voiceId = activeJob?.cast?.[change.to]?.voiceId;
    const voiceName = voiceId
      ? availableVoices.find((v) => v.voice_id === voiceId)?.name || 'their voice'
      : canVoiceAs(change.to, activeJob?.cast, syncBankNow)
        ? 'the main voice'
        : null;
    return { from: change.from, to: change.to, voiceName };
  };
  /** Each changed line's key, and who the dub still plays it as (Check the dub). */
  const oldVoiceByKey = useMemo(() => Object.fromEntries(speakerChanges.map((change) => [change.key, change.from])), [speakerChanges]);
  const speakerRetakePlan = useMemo(() => {
    const units = new Map((syncBaseNow?.units ?? []).map((unit) => [unit.key, unit]));
    const firstCue = (key: string) => (cueIndexById.get(String(units.get(key)?.cueIds[0])) ?? 0) + 1;
    // A line changed otherwise too (cut, joined, retimed) is not where its dub is: only Sync again voices it. One only reworded is retaken in its new words.
    const inPlace = (key: string) => !syncPendingLines.includes(key) || syncPendingWords.includes(key);
    const retake = speakerChanges.filter((change) => change.to !== null && inPlace(change.key));
    const sync = speakerChanges.filter((change) => change.to === null || !inPlace(change.key));
    const factor = elModels.find((m) => m.model_id === elModelId)?.token_cost_factor ?? 1;
    const credits = retake.reduce((sum, change) => sum + creditsFor(units.get(change.key)?.pausedText || units.get(change.key)?.text || '', factor), 0);
    // A new speaker has no voice of their own until one is picked; the main voice would read them, likely the voice of someone else in the dub.
    const noVoice = [...new Set(retake.map((change) => change.to as string))].filter((name) => !canVoiceAs(name, activeJob?.cast, syncBankNow));
    return {
      keys: retake.map((change) => change.key),
      retakeLines: retake.map((change) => firstCue(change.key)),
      syncLines: sync.map((change) => firstCue(change.key)),
      credits,
      noVoice,
    };
  }, [speakerChanges, syncBaseNow, syncBankNow, cueIndexById, syncPendingLines, syncPendingWords, elModels, elModelId, activeJob?.cast]);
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

  // 3-Step Script window: the team's three prompts' steps, or their language notes.
  const [threeStepWindow, setThreeStepWindow] = useState<ThreeStepTab | null>(null);
  const openThreeStep = (tab: ThreeStepTab) => {
    setReviewWindow(null);
    setThreeStepWindow(tab);
  };

  // What is in the style the project is written in: rules, a sample, sentences (the Translate card and Review's translation panel).
  const { styles: ownStyles } = useStyles(targetLanguage);
  const styleNote = useMemo(() => {
    if (!ownStyles) return '';
    const own = ownStyles.styles.find((style) => style.id === promptPresetId);
    return styleLine(own ?? ownStyles.common);
  }, [ownStyles, promptPresetId]);
  const openStyle = () => {
    setReviewWindow(null);
    openStyleWindow();
  };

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
    void onRetranslateSegments(customPrompt || '', translationModeOptions(mode)).catch(() => {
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
      if (result) refit = await refitRequestFor(result.options, { segments, source, fit: (body) => fitJoinSettings(body), keepMeasured: !fresh && Boolean(job.syncReport || job.syncBank || job.syncedAudioUrl) });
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
  const syncPage = useSyncPageView(dubRunning, activeJob?.id ?? null, hasSyncReport ? activeJob?.syncReport ?? null : null, activeStep === 3);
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
  /*
   * The synced dub's words where they are heard: each take lined up with its
   * words once and kept with the project, then found wherever its pieces are
   * on the timeline. Captions, the MP4, DaVinci and the .srt are cut on them.
   */
  const voice = useVoiceWords({
    projectId: activeJob?.id,
    bank: hasSyncReport ? activeJob?.syncBank : null,
    bankBlob: activeJob?.syncBankBlob,
    units: activeJob?.syncReport?.units,
    segments,
    edits: activeJob?.syncEdits,
    takes: activeJob?.syncTakes,
    store: activeJob?.voiceWords,
    onStore: (voiceWords) => onUpdateJobFields?.({ voiceWords }),
    enabled: Boolean(hasSyncReport && onUpdateJobFields && activeJob?.syncBankBlob),
    apiKey: elApiKey || undefined,
  });
  const voiceWords = voice.words.size > 0 ? voice.words : null;
  /** Cues the synced dub no longer says: their whole line was removed or muted in Edit timing. */
  const removedCueIds = useMemo(() => {
    const ids = new Set<string>();
    if (!hasSyncReport) return ids;
    for (const unit of activeJob?.syncReport?.units || []) {
      if (unit.placedStart === null || unit.placedEnd === null) for (const id of unit.cueIds) ids.add(String(id));
    }
    return ids;
  }, [hasSyncReport, activeJob?.syncReport]);
  /*
   * Export: one window for every way the dub leaves the app, ticked in one
   * list (components/ExportFrame.tsx).
   */
  const videoEditLocked = !hasSyncReport
    ? 'Make the dub first'
    : isSyncing
      ? 'The dub is being made'
      : !activeJob?.syncBank
        ? 'Sync again to edit this dub with its video'
        : !reviewVideo.video
          ? 'Add the video first (Add video, on the Dub step)'
          : null;
  useEffect(() => onVideoEditLocked(videoEditLocked), [videoEditLocked]);
  const exportReady = activeStep === 3 && hasSyncReport && !isSyncing;
  // The MP4 is made from Video edit: its captions, cuts and picture are there. Opened for the export, it closes with it.
  const videoExportOpen = exportOpened('video');
  // These work from the dub's file: an edit still waiting to be rendered into it is rendered now.
  const dubFileInUse = videoExportOpen || exportOpened('audio') || exportOpened('davinci') || checkOpen || Boolean(aiExport);
  useEffect(() => {
    if (dubFileInUse && activeJob && syncEditStatus.state === 'pending') void onDubReady?.(activeJob.id).catch(() => {});
  }, [dubFileInUse, activeJob?.id, syncEditStatus.state]);
  const videoEditForExport = useRef(false);
  useEffect(() => {
    if (videoExportOpen && !videoEditOpen) {
      videoEditForExport.current = true;
      setVideoEditOpen(true);
    } else if (exportView.kind === null && videoEditForExport.current) {
      videoEditForExport.current = false;
      setVideoEditOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoExportOpen, exportView.kind]);
  const noSubtitles = !syncedCues?.length;
  const noDubAudio = isEditOnly(activeJob);
  const noVideo = !reviewVideo.video;
  const exportTitle = activeJob ? `${projectName(activeJob)} · ${targetLanguage}` : '';
  const exportName = activeJob ? `${projectFileStem(activeJob)} - ${targetLanguage}` : '';
  useEffect(() => {
    if (!exportReady) return;
    setExportNav({
      title: exportTitle,
      name: exportName,
      off: {
        ...(videoEditLocked && { video: videoEditLocked }),
        ...(noSubtitles && { srt: 'The dub has no lines to subtitle' }),
        ...(noDubAudio && { audio: 'This project has no dub: only its video is edited' }),
        ...(noVideo && { edl: 'Add the video first (Add video, on the Dub step)' }),
      },
    });
    return () => setExportNav(null);
  }, [exportReady, exportTitle, exportName, videoEditLocked, noSubtitles, noDubAudio, noVideo]);
  const firstTimeline = `${targetLanguage} dub`;
  /** How long the timeline is, for what is put on it; set once it is known. */
  const nestLimit = useRef(0);
  const videoTimelines = useMemo(() => {
    if (!activeJob || !onChangeTimelines) return undefined;
    const { current, list } = timelinesOf(activeJob, firstTimeline);
    const open = list.find((t) => t.id === current)!;
    return {
      current,
      list: list.map(({ id, name, nest }) => ({ id, name, nest })),
      outer: (() => {
        const outer = outerOf(activeJob);
        return outer && { name: outer.name, onBack: () => onChangeTimelines((job) => switchTimeline(job, firstTimeline, outer.id), `Back to ${outer.name}`) };
      })(),
      nests: {
        fields: (clipIds: ReadonlySet<string>, textIds: ReadonlySet<string>) => fieldsFor(activeJob, clipIds, textIds),
        old: oldNests(activeJob).map(({ clip, slot }) => ({ clip, name: slot.name, fields: slot.held! })),
        files: Object.fromEntries((activeJob.syncAudioFiles ?? []).map((f) => [f.id, f])),
        load: async (id: string) => {
          const ready = syncAudio?.buffers?.[id];
          if (ready) return ready;
          const record = activeJob.syncAudioFiles?.find((f) => f.id === id);
          if (!record) return null;
          const url = URL.createObjectURL(record.blob);
          return decodeAudioBlobUrl(url).finally(() => URL.revokeObjectURL(url));
        },
        has: (clip: VideoInsert) => Boolean(clip.nest && list.some((t) => t.id === clip.nest!.id && t.held)),
        freeName: () => (list.some((t) => t.name === 'Intro') ? freeName(list, 'Intro') : 'Intro'),
        onNest: ({ name, clipId, clipIds, textIds }, { audio, ...made }) => {
          const id = crypto.randomUUID();
          onChangeTimelines((job) => nestPicked(job, firstTimeline, nestLimit.current, { id, name, clipId, clipIds, textIds, made }), `New timeline: ${name}`, audio ? { [clipId]: audio.buffer } : undefined);
        },
        onAgain: (clipId, freshId, { audio, ...made }) => onChangeTimelines((job) => nestAgain(job, clipId, freshId, nestLimit.current, made), 'Nested timeline changed', audio ? { [freshId]: audio.buffer } : undefined),
        onOpen: (clipId) => onChangeTimelines((job) => openNested(job, firstTimeline, clipId), 'Open the nested timeline'),
        onApart: (clipId) => {
          const can = takeApart(activeJob, clipId, nestLimit.current, () => crypto.randomUUID());
          if (!can) return false;
          onChangeTimelines((job) => takeApart(job, clipId, nestLimit.current, () => crypto.randomUUID()) ?? {}, 'Take the timeline apart');
          return true;
        },
      } satisfies NestControls,
      onSwitch: (id: string) => onChangeTimelines((job) => switchTimeline(job, firstTimeline, id), `Timeline: ${list.find((t) => t.id === id)?.name ?? ''}`),
      onAdd: (copy: boolean) => onChangeTimelines((job) => addTimeline(job, firstTimeline, { id: crypto.randomUUID(), name: freeName(list, copy ? open.name : 'Timeline'), copy }), copy ? 'Duplicate the timeline' : 'New timeline'),
      onRename: (name: string) => onChangeTimelines((job) => renameTimeline(job, firstTimeline, current, name), 'Rename the timeline'),
      onRemove: () => onChangeTimelines((job) => removeTimeline(job, firstTimeline), `Delete ${open.name}`),
      onBringIn: (name: string, videoInserts: NonNullable<BatchJob['videoInserts']>) => onChangeTimelines((job) => addTimeline(job, firstTimeline, { id: crypto.randomUUID(), name: list.some((t) => t.name === name) ? freeName(list, name) : name, fields: { videoInserts } }), `Bring in ${name}`),
    };
  }, [activeJob, onChangeTimelines, firstTimeline, syncAudio?.buffers]);
  /** What Story (Video edit's AI tools) needs of the project. */
  const storyDesk = useMemo<StoryDesk | undefined>(
    () =>
      activeJob && onChangeTimelines && onUpdateJobFields
        ? {
            project: activeJob,
            first: firstTimeline,
            dubbed: !isEditOnly(activeJob),
            apply: onChangeTimelines,
            save: (videoStory) => onUpdateJobFields({ videoStory }),
            memoryStyle,
            words: () => {
              const said = (activeJob.segments ?? []).flatMap((s) => (s.words ?? []).map((w) => ({ text: w.text, start: w.start, end: w.end })));
              return said.length > 0 ? { words: said, language: activeJob.detectedLanguage || activeJob.sourceLanguage || '' } : null;
            },
          }
        : undefined,
    [activeJob, onChangeTimelines, onUpdateJobFields, firstTimeline, memoryStyle]
  );
  /** V1's cuts, or a clip track's, as a CMX 3600 list: as Video edit has them now. */
  const makeCutList = async (track: number): Promise<MadeFile> => {
    if (!activeJob || !reviewVideo.video) throw new Error('The project has no video.');
    const seconds = await videoSeconds(reviewVideo.video.url);
    const length = Math.max(seconds, activeJob.audioBuffer?.duration || activeJob.audioMetadata?.duration || activeJob.syncReport?.duration || 0, runsEnd(activeJob.videoRuns ?? []), syncAudio?.timelineEnd ?? 0);
    const text = pictureEdl(projectName(activeJob), reviewVideo.video.name, clampTrim(activeJob.videoTrim ?? null, length), activeJob.videoInserts ?? [], track, timecodeFps(), activeJob.videoRuns);
    return { blob: new Blob([text], { type: 'text/plain' }), ext: '.edl' };
  };
  /** A speaker's colour, for the DaVinci export's lanes. */
  const davinciColorOf = useCallback((name: string) => speakers.find((sp) => sp.name === name)?.color, [speakers]);
  /** The subtitles timed to the synced dub, cut with `options`: the hand-edited list if there is one. */
  const syncedSrtWith = useCallback((options: SrtOptions): string | null => {
    const edit = activeJob?.subtitleEdits?.[subtitleEditKey('target', 'synced')];
    // Only Video edit's cut of the video, after the lead-in, as the timeline's video and dub are.
    const lead = activeJob?.leadIn ?? 0;
    const cut = activeJob?.videoTrim ?? null;
    if (edit) return retimeSrt(editedSrt(cuesForExport(edit.cues, options.includePunctuation !== false, frameTiming(options))), cut, lead) || null;
    if (!syncedCues?.length) return null;
    const cues = buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options, voiceWords });
    return cues.length ? retimeSrt(generateSrtContent(cues, options), cut, lead) || null : null;
  }, [activeJob?.subtitleEdits, activeJob?.leadIn, activeJob?.videoTrim, syncedCues, segments, voiceWords]);
  /** The same, for the DaVinci export, with the subtitle settings picked. */
  const buildDavinciSrt = useCallback((): string | null => syncedSrtWith(srtOptions), [syncedSrtWith, srtOptions]);
  /*
   * Subtitles an AI app asked for (dhvani_app_export_srt): the size it gives
   * becomes the subtitle setting, so Video edit's captions and the MP4 are cut
   * the same, and the .srt (or .vtt) goes into the folder it names.
   */
  const aiSrtRef = useRef<(ask: AiSrtAsk) => Promise<unknown>>(async () => null);
  /** A DaVinci export an AI app asked for (dhvani_app_export_davinci): the window opens and runs by itself. */
  const [aiDavinci, setAiDavinci] = useState<{ requestId: string; jobId: string; folder?: string } | null>(null);
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent<{ requestId?: string; jobId: string; folder?: string }>).detail;
      if (!ask?.requestId) return;
      if (!activeJob || ask.jobId !== activeJob.id) {
        settleAiExport(ask.requestId, { error: 'The project was not open when the DaVinci export was to start.' });
        return;
      }
      setAiDavinci({ requestId: ask.requestId, jobId: ask.jobId, ...(ask.folder ? { folder: ask.folder } : {}) });
      showExport('davinci', { only: true });
    };
    window.addEventListener('dhvani:ai-export-davinci', onAsk);
    return () => window.removeEventListener('dhvani:ai-export-davinci', onAsk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob]);
  /** An AI app's caption change, run by the 'dhvani:ai-captions' event (App's captions command). */
  const aiCaptionsRef = useRef<(ask: { jobId: string; args: Record<string, unknown> }) => Promise<unknown>>(async () => null);
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent<{ requestId?: string; jobId: string; args: Record<string, unknown> }>).detail;
      if (!ask?.requestId) return;
      const requestId = ask.requestId;
      aiCaptionsRef.current(ask).then(
        (result) => settleAiExport(requestId, { result }),
        (err) => settleAiExport(requestId, { error: err instanceof Error ? err.message : String(err) })
      );
    };
    window.addEventListener('dhvani:ai-captions', onAsk);
    return () => window.removeEventListener('dhvani:ai-captions', onAsk);
  }, []);
  aiSrtRef.current = async ({ jobId, args }) => {
    if (!activeJob || activeJob.id !== jobId) throw new Error('The project was not open when the subtitles were to be cut.');
    const options = aiSrtOptions(srtOptions, args, { presets: SRT_PRESETS, withLineCount, frameRates: SUBTITLE_FRAME_RATES });
    if (JSON.stringify(options) !== JSON.stringify(srtOptions)) {
      changeSrtOptions(options);
    }
    const srt = syncedSrtWith(options);
    if (!srt) throw new Error('This project has no synced dub lines to cut subtitles from. Run dhvani_app_dub_sync first.');
    const vtt = args.format === 'vtt';
    const query = new URLSearchParams({
      name: typeof args.name === 'string' && args.name.trim() ? args.name.trim() : projectFileStem(activeJob),
      kind: vtt ? 'vtt' : 'srt',
      ...(typeof args.folder === 'string' && args.folder ? { folder: args.folder } : {}),
    });
    const saved = await apiPutBlob(`/agent/app/subtitles?${query}`, new Blob([vtt ? srtToVtt(srt) : srt], { type: 'application/octet-stream' }));
    const handEdited = Boolean(activeJob.subtitleEdits?.[subtitleEditKey('target', 'synced')]);
    return {
      ...(saved as object),
      ...srtStats(srt, options),
      settings: options,
      handEdited,
      note: handEdited
        ? 'The captions were edited by hand in Dhvani, so they are kept as edited: the size settings only change frame timing. Lines over the size are listed in tooLong.'
        : 'Video edit\'s captions and the MP4 use these settings too.',
    };
  };
  useEffect(() => {
    const onAsk = (event: Event) => {
      const ask = (event as CustomEvent<AiSrtAsk & { requestId?: string }>).detail;
      if (!ask?.requestId) return;
      const requestId = ask.requestId;
      aiSrtRef.current(ask).then(
        (result) => settleAiExport(requestId, { result }),
        (err) => settleAiExport(requestId, { error: err instanceof Error ? err.message : String(err) })
      );
    };
    window.addEventListener('dhvani:ai-export-srt', onAsk);
    return () => window.removeEventListener('dhvani:ai-export-srt', onAsk);
  }, []);
  /*
   * Video edit's captions: the subtitles timed to the synced dub, the same
   * list Export subtitles edits and the DaVinci export reads. Until the first
   * edit there, they are the automatic cuts; the first edit starts the list.
   */
  const captionEditKey = subtitleEditKey('target', 'synced');
  const captionEdit = activeJob?.subtitleEdits?.[captionEditKey] ?? null;
  const videoEditAuto = useMemo(() => {
    if (!videoEditOpen || !syncedCues?.length) return { srt: '', words: [] as ReturnType<typeof measuredSubtitleWords> };
    const cues = buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options: srtOptions, voiceWords });
    return { srt: cues.length ? generateSrtContent(cues, srtOptions) : '', words: measuredSubtitleWords(cues, srtOptions) };
  }, [videoEditOpen, syncedCues, segments, srtOptions, voiceWords]);
  /** How the captions look, and the dub's measured words for lighting the word being said (measured only while that is on). */
  // What the picture is drawn from: the project, or while the user holds Before in an AI app's bar, the project before its work.
  const aiBefore = useAiBefore(activeJob);
  const pictureJob = aiBefore && activeJob ? { ...activeJob, ...aiBefore } : activeJob;
  const captionStyle = useMemo(() => normalizeCaptionStyle(pictureJob?.captionStyle), [pictureJob?.captionStyle]);
  /** How the MP4 mixes its sound, set in Video edit's Mix tab. */
  const videoMix = useMemo(() => normalizeVideoMix(activeJob?.videoMix), [activeJob?.videoMix]);
  /** Video edit's own text over the picture. */
  const keptTexts = useMemo(() => normalizeTextItems(pictureJob?.videoTexts), [pictureJob?.videoTexts]);
  /** Video edit's Frame: the MP4's shape and its window. */
  const videoFrame = useMemo(() => normalizeFrame(pictureJob?.videoFrame), [pictureJob?.videoFrame]);
  /** Video edit's Looks: colour grades on the Look lane. */
  const videoLooks = useMemo(() => normalizeLooks(pictureJob?.videoLooks), [pictureJob?.videoLooks]);
  const videoCutFx = useMemo(() => normalizeCutFx(pictureJob?.videoCutFx), [pictureJob?.videoCutFx]);
  /** Video edit's V1 Transform. */
  const videoTransform = useMemo(() => mainTransform(pictureJob?.videoTransform), [pictureJob?.videoTransform]);
  /** V1's masked stretches go to Resolve made, over V1; through a Frame's window they would lie elsewhere than it. */
  const v1MasksGo = Boolean(videoTransform.fx?.some((e) => masksOn(e.masks))) && normalizeFrame(activeJob?.videoFrame).ratio === 'source';
  const videoTransformKeys = useMemo(() => mainKeys(pictureJob?.videoTransform), [pictureJob?.videoTransform]);
  /** V1's own settings for Resolve, its fades placed on its pieces. */
  const davinciTransform = useMemo(() => {
    if (!activeJob?.videoTransform) return null;
    const placed = projectFades(activeJob, activeJob.audioBuffer?.duration || activeJob.audioMetadata?.duration || 0);
    return { ...activeJob.videoTransform, ...(placed.length > 0 && { placed: placed.map((f) => ({ ...f, until: Math.min(f.until, 360000) })) }) };
  }, [activeJob]);
  /** The dub's words as the captions are cut on them, for lighting the word being said. */
  const videoEditSaidWords = useMemo(
    () => (videoEditOpen ? [...videoEditAuto.words].sort((a, b) => a.start - b.start) : []),
    [videoEditOpen, videoEditAuto.words]
  );
  const videoEditCaptions = useMemo(
    () => (!videoEditOpen ? [] : captionEdit ? captionEdit.cues : captionsFromSrt(videoEditAuto.srt).map((cue) => ({ ...cue, auto: cue.text }))),
    [videoEditOpen, captionEdit, videoEditAuto.srt]
  );
  /** Video edit's Script panel: every line with the words of both voices where they are heard. */
  const editOnlyScript = isEditOnly(activeJob);
  const videoEditScript = useMemo(
    () =>
      videoEditOpen
        ? {
            lines: scriptLinesOf(segments, { ...(!editOnlyScript && { dubWords: voiceWords, synced: syncedCues }), speakers: multiSpeaker, runs: activeJob?.videoRuns }),
            language: activeJob?.detectedLanguage || activeJob?.sourceLanguage || '',
            dubbed: !editOnlyScript,
          }
        : undefined,
    [activeJob?.videoRuns, videoEditOpen, segments, editOnlyScript, voiceWords, syncedCues, multiSpeaker, activeJob?.detectedLanguage, activeJob?.sourceLanguage]
  );
  /** What the project sounds like, for motion titles that move with the music or come in on a word; read only while there can be one. */
  const compSoundOn = videoEditOpen || flatForResolve.texts.some((t) => t.comp && followsSound(t.comp));
  const compSound = useMemo(() => {
    if (!compSoundOn || !activeJob) return null;
    const dubbed = Boolean(syncedCues) && !editOnlyScript;
    return projectSound(activeJob, {
      lines: scriptLinesOf(segments, { ...(dubbed && { dubWords: voiceWords, synced: syncedCues }), runs: activeJob.videoRuns }),
      dubbed,
      files: syncAudio?.files,
      buffers: syncAudio?.buffers,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compSoundOn, segments, editOnlyScript, voiceWords, syncedCues, activeJob?.videoRuns, activeJob?.syncEdits, activeJob?.syncAudioTracks, activeJob?.syncedAudioBuffer, activeJob?.audioBuffer, syncAudio?.files, syncAudio?.buffers]);
  /** The texts with those titles where their words are said now, and moving with the sound as it lies now. */
  const videoTexts = useMemo(() => tuneTexts(keptTexts, compSound), [keptTexts, compSound]);
  const davinciStills = useMemo(() => (activeJob ? screenStills(tuneTexts(flatForResolve.texts, compSound), projectFileStem(activeJob)) : []), [activeJob, flatForResolve, compSound]);
  /** Where the dub's lines say their words: a caption cut with its line is cut between the words said on either side. */
  const dubVoices = useMemo(() => {
    const now = lineVoices({
      bank: activeJob?.syncBank,
      units: activeJob?.syncBaseReport?.units ?? activeJob?.syncReport?.units,
      takes: activeJob?.syncTakes,
      segments,
      store: activeJob?.voiceWords,
    });
    return { was: now, now };
  }, [activeJob?.syncBank, activeJob?.syncBaseReport, activeJob?.syncReport, activeJob?.syncTakes, segments, activeJob?.voiceWords]);
  /** A drag of the dub in Video edit, frame by frame: Video edit alone reads it, so the Dub page is not drawn again on every frame. */
  const dubDrag = useMemo(makeDubDragFeed, []);
  /** Video edit's captions where a drag of the dub is taking them; null when they stay as they are. */
  const followDubDrag = (cues: EditedSubtitle[], edits: SyncEdits): EditedSubtitle[] | null => {
    const bank = activeJob?.syncBank;
    // Link off: the captions stay where they are while the dub is dragged.
    if (!bank || cues.length === 0 || activeJob?.captionLinkOff) return null;
    try {
      return followDubEdits(cues, bank, activeJob?.syncEdits, edits, {
        maxChars: Math.max(10, srtOptions.maxCharsPerLine || 25),
        maxLines: Math.max(1, srtOptions.maxLinesPerCue || 1),
        fill: srtOptions.fillLines !== false,
      }, bank, null, dubVoices);
    } catch {
      return null;
    }
  };
  /** Captions Video edit moved with their dub lines, for the dub's next change (onTimingEditsChange) to save with it. */
  const captionsWithDub = useRef<EditedSubtitle[] | null>(null);
  /** Saves Video edit's captions as the edited list, or drops it (null) for the automatic cuts again. */
  const saveVideoEditCaptions = (cues: EditedSubtitle[] | null) => {
    if (!onUpdateJobFields) return;
    const next = { ...(activeJob?.subtitleEdits || {}) };
    if (cues) next[captionEditKey] = captionEdit ? { ...captionEdit, cues } : { cues, basis: fingerprint(videoEditAuto.srt) };
    else delete next[captionEditKey];
    onUpdateJobFields({ subtitleEdits: Object.keys(next).length > 0 ? next : null });
  };
  /** The automatic captions, cut from the dub as Video edit shows them, whether it is open or not. */
  const autoCaptionsNow = (): { srt: string; cues: EditedSubtitle[]; words: { start: number; end: number }[] } => {
    let srt = videoEditAuto.srt;
    let words: { start: number; end: number }[] = videoEditSaidWords;
    if (!videoEditOpen) {
      const cut = syncedCues?.length ? buildSubtitleSegments({ segments, syncedSegments: syncedCues, timing: 'synced', options: srtOptions, voiceWords }) : [];
      srt = cut.length ? generateSrtContent(cut, srtOptions) : '';
      words = [...measuredSubtitleWords(cut, srtOptions)].sort((a, b) => a.start - b.start);
    }
    return { srt, words, cues: captionsFromSrt(srt).map((cue) => ({ ...cue, auto: cue.text })) };
  };
  /*
   * An AI app's caption change (dhvani_app_captions): read them, move or trim
   * one as Video edit's drag does (dragCaption, landing on the dub's words),
   * cut, join or split them in the same words, give some a place and look of
   * their own (services/agentCaptions.ts), change one's words, or go back to
   * the automatic cuts. Only the captions change: the dub stays where it is.
   */
  aiCaptionsRef.current = async ({ jobId, args }) => {
    if (!activeJob || activeJob.id !== jobId) throw new Error('The project was not open when the captions were to change.');
    const auto = autoCaptionsNow();
    const cues: EditedSubtitle[] = captionEdit?.cues ?? auto.cues;
    const list = (c: EditedSubtitle[]) => c.map((cue, i) => ({ index: i + 1, start: cue.start, end: cue.end, text: cue.text, ...(cue.off && { off: true }) }));
    const action = String(args.action || 'read');
    if (action === 'read') return { handEdited: Boolean(captionEdit), captions: list(cues) };
    const save = (next: EditedSubtitle[] | null) => {
      const all = { ...(activeJob.subtitleEdits || {}) };
      if (next) all[captionEditKey] = captionEdit ? { ...captionEdit, cues: next } : { cues: next, basis: fingerprint(auto.srt) };
      else delete all[captionEditKey];
      onUpdateJobFields?.({ subtitleEdits: Object.keys(all).length > 0 ? all : null });
    };
    if (action === 'reset') {
      save(null);
      return { note: 'The captions are the automatic cuts from the dub again.' };
    }
    const limits = { maxChars: Math.max(10, srtOptions.maxCharsPerLine || 25), maxLines: Math.max(1, srtOptions.maxLinesPerCue || 1), maxCps: 0, fill: srtOptions.fillLines !== false };
    if (action === 'cut' || action === 'join' || action === 'split') {
      const cutAgain =
        action === 'cut'
          ? recutCaptions(cues, Array.isArray(args.texts) ? args.texts.map(String) : [], auto.words, limits, args.from, args.to)
          : action === 'join'
            ? joinCaptions(cues, auto.words, limits, args.index, args.to)
            : splitCaptionAfter(cues, auto.words, limits, args.index, args.words);
      save(cutAgain);
      return { count: cutAgain.length, ...captionFaults(cutAgain, limits), captions: list(cutAgain), note: 'The same words, timed on the dub; the numbers may have moved.' };
    }
    if (action === 'look') {
      if (args.trim === true && !(Array.isArray(args.spans) && args.spans.length)) throw new Error('trim needs spans: the stretches between shot changes the captions are to end with.');
      if (args.look === undefined && args.trim !== true) throw new Error('Give look (a place, a size…), or null to take their own look off; or trim true to end them with their shots.');
      // As Video edit shows them: on their words, and held over the silence after them.
      const shown = (c: EditedSubtitle[]) => holdCaptionGaps(fitCaptionsToVoice(c, auto.words), { mode: srtOptions.captionHold ?? 'hold', bridgeSeconds: srtOptions.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS, gapSeconds: 0 });
      const fitted = args.trim === true ? fitCaptionsToVoice(cues, auto.words) : cues;
      const which = captionsMeant(fitted, args);
      if (!which.length && args.trim !== true) return { changed: [], note: 'No caption is there.' };
      const trimmed = args.trim === true ? endedWithShots(fitted, args.spans) : fitted;
      const looked = args.look === undefined ? trimmed : withOwnLook(trimmed, which, args.look);
      const over = Array.isArray(args.spans) && args.spans.length ? overChanges(shown(looked), args.spans) : [];
      save(looked);
      return {
        changed: which.map((i) => i + 1),
        ...(args.trim === true && { trimmed: looked.flatMap((c, i) => (c.start !== fitted[i].start || c.end !== fitted[i].end ? [i + 1] : [])) }),
        ...(over.length && { overAShotChange: over, overNote: `These show on both sides of a change of shot. Look there with dhvani_app_frames; ${args.trim === true ? 'they cannot be trimmed without becoming too short, so cut them elsewhere (split, join or cut).' : 'trim true ends them with their shots.'}` }),
        note: 'The look is on these captions only; the others keep the style for all.',
      };
    }
    const index = Number(args.index) - 1;
    const cue = cues[index];
    if (!cue) throw new Error(`No caption ${args.index}; there are ${cues.length}.`);
    let next: EditedSubtitle[];
    if (action === 'text') {
      if (typeof args.text !== 'string' || !args.text.trim()) throw new Error('Give the caption\'s new words (text).');
      next = cues.map((c, i) => (i === index ? { ...c, text: args.text as string } : c));
    } else if (action === 'move' || action === 'trim') {
      const zone = action === 'move' ? 'move' : args.edge === 'start' ? 'start' : 'end';
      const dt = action === 'move' ? Number(args.by) : Number(args.at) - (zone === 'start' ? cue.start : cue.end);
      if (!Number.isFinite(dt) || dt === 0) throw new Error(action === 'move' ? 'Give by: seconds to move it (+ later).' : 'Give edge and at: the new time of that edge.');
      const total = Math.max(activeJob.audioMetadata?.duration ?? 0, ...cues.map((c) => c.end)) + 30;
      next = dragCaption(cues, index, zone, dt, { total, words: args.exact === true ? [] : auto.words });
      if (next === cues) throw new Error('It could not move there (a neighbour or the start is in the way).');
      // Moved by itself, it stays there, as in Video edit's own window; one moved off its voice with Link off does already.
      if (action === 'move') next = next.map((c, i) => (i === index && !c.voice ? { ...c, placed: true } : c));
      // Set to the moment: it is not put back on its words' edges.
      if (args.exact === true) next = next.map((c, i) => (i === index && zone !== 'move' ? { ...c, placed: true, ...(zone === 'end' && { endHeld: true }) } : c));
    } else throw new Error('action is read, cut, join, split, look, move, trim, text or reset.');
    save(next);
    return { captions: list(next).slice(Math.max(0, index - 1), index + 2), note: 'Only the captions changed; the dub stays where it is.' };
  };
  /** Link off: the captions over the lines that changed stay where they are, each keeping where it belongs on the voice. */
  const captionsLeftBehind = (edits: SyncEdits): { subtitleEdits: Record<string, SubtitleEdit> | null } | undefined => {
    const bank = activeJob?.syncBank;
    if (!bank) return undefined;
    const auto = autoCaptionsNow();
    // As Video edit shows them: each starting on its first word and ending on its last.
    const list = fitCaptionsToVoice(captionEdit ? captionEdit.cues : auto.cues, auto.words);
    if (list.length === 0) return undefined;
    const moved = captionsOverChangedLines(list, bank, activeJob?.syncEdits, edits);
    if (moved.length === 0) return undefined;
    // The automatic captions would go with the dub: they become the edited list, where they are now.
    const cues = anchorCaptions(list, moved, bank, activeJob?.syncEdits);
    const kept = { ...(activeJob?.subtitleEdits || {}) };
    kept[captionEditKey] = captionEdit ? { ...captionEdit, cues } : { cues, basis: fingerprint(auto.srt) };
    return { subtitleEdits: kept };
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
    // Captions moved in Video edit took their dub with them: the captions are where they were put, in the same step.
    const placed = captionsWithDub.current;
    captionsWithDub.current = null;
    if (activeJob?.captionLinkOff && !placed) {
      onSyncEditsChange(edits, label, tracks, captionsLeftBehind(edits));
      return;
    }
    if (placed) {
      const kept = { ...(activeJob?.subtitleEdits || {}) };
      kept[captionEditKey] = captionEdit ? { ...captionEdit, cues: placed } : { cues: placed, basis: fingerprint(videoEditAuto.srt) };
      captions = { subtitleEdits: kept };
    } else if (list?.length && bank) {
      const next = followDubEdits(list, bank, activeJob?.syncEdits, edits, {
        maxChars: Math.max(10, srtOptions.maxCharsPerLine || 25),
        maxLines: Math.max(1, srtOptions.maxLinesPerCue || 1),
        fill: srtOptions.fillLines !== false,
      }, bank, null, dubVoices);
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
  // Keep background takes minutes: what it adds goes on the project as it is when it ends.
  /** Copy here, paste in another project (services/projectClipboard.ts). */
  const wholeEdit = useRef(onWholeEdit);
  wholeEdit.current = onWholeEdit;
  const copyTimeline = activeJob?.videoTimelines?.current ?? 'main';
  const copyDesk = useMemo<CopyDesk | undefined>(
    () =>
      activeJob?.id
        ? {
            project: activeJob.id,
            timeline: copyTimeline,
            from: () => {
              const job = latestJob.current.job;
              return job ? { id: job.id, name: projectName(job), job: copySourceOf(job) } : null;
            },
            paste: async (copied, at) => {
              const edit = wholeEdit.current;
              if (!edit || !copied.from || aiWork.get().before) return null;
              const name = copied.from.name;
              try {
                const stretches = await stretchesOf(copied);
                let made: Pasted | null = null;
                // The project it was pasted on, also when another was opened meanwhile.
                edit((job) => {
                  made = pasteInto(job, copied, at, stretches);
                  return { updates: made.updates, render: false };
                }, `Paste from “${name}”`);
                const done = made as Pasted | null;
                return done && { picks: done.picks, parts: done.parts, note: pastedNote(done, name) };
              } catch (err) {
                reportError(err, { title: 'It could not be pasted', safe: 'Nothing was changed.' });
                return null;
              }
            },
            open: onOpenProject,
          }
        : undefined,
    [activeJob?.id, copyTimeline, onOpenProject]
  );
  const latestJob = useRef({ job: activeJob, onSyncEditsChange, syncAudio });
  latestJob.current = { job: activeJob, onSyncEditsChange, syncAudio };
  useReviewUndoKeys(reviewEditing || (activeStep === 3 && Boolean(activeJob) && !editingTiming && Boolean(projectHistory)), reviewUndo);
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
        sourceLanguage: activeJob?.detectedLanguage || activeJob?.sourceLanguage || '',
        targetLanguage,
        customPrompt: wordsToSend(promptPresetId || '', targetLanguage, customPrompt || ''),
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
   * Edit only: the Dub step has no lines to show, so Video edit opens by
   * itself once per visit (closing it leaves the Dub page, as usual).
   */
  const editOnlyOpenedRef = useRef<string | null>(null);
  const editOnlyHere = isEditOnly(activeJob);
  useEffect(() => {
    if (!editOnlyHere || activeStep !== 3 || !activeJob) {
      editOnlyOpenedRef.current = null;
      return;
    }
    if (editOnlyOpenedRef.current === activeJob.id) return;
    // After the step's own effects (which close Video edit on arriving), so it stays open.
    const timer = window.setTimeout(() => {
      editOnlyOpenedRef.current = activeJob.id;
      // Both tracks: the silent dub alone (its solo) would play nothing; the video's own sound is the soundtrack.
      if (trackMode !== 'both') switchTrack('both');
      setEditingTiming(true);
      setVideoEditOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editOnlyHere, activeStep, activeJob?.id]);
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
   * The dub page opens the moment a sync ends (2026-12-13): no "Dubbed" result
   * page in between, as the dub page's badge says the same. A short toast says
   * how it went. A sync that ends while the user is elsewhere leaves them there
   * (useSyncPageView only reports it done on the Dub step).
   */
  useEffect(() => {
    const report = syncPage.done;
    if (!report) return;
    const { inSync, lines, exceeded, short } = report.summary;
    const off = [exceeded && `${exceeded} long`, short && `${short} early`].filter(Boolean).join(' · ');
    const jobId = activeJob?.id;
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastUndo(null);
    // A moment later, once Auto-fix has had its go at the lines that didn't fit: it says how the dub is now.
    toastTimer.current = setTimeout(() => {
      const job = latestJob.current.job;
      if (job?.id !== jobId) return;
      const now = job?.syncReport?.summary.inSync ?? inSync;
      setExportSuccessMessage(
        now > inSync ? `Dubbed · ${now} of ${lines} lines in sync · ${now - inSync} by Auto-fix` : `Dubbed · ${inSync} of ${lines} lines in sync${off ? ` · ${off}` : ''}`
      );
      toastTimer.current = setTimeout(() => setExportSuccessMessage(null), 3500);
    }, 400);
    syncPage.open();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncPage.done]);
  /** Plays from a time on the original's clock on the track picked in Listen to. */
  const listenHere = useCallback(
    (t: number) => switchTrack(trackMode, { seek: toHeardClock(t), play: true }),
    [switchTrack, trackMode, toHeardClock]
  );
  const listenOriginal = useCallback((t: number) => switchTrack('source', { seek: t, play: true }), [switchTrack]);

  const syncPreview = useSyncPreview({
    enabled:
      ((activeStep === 2 && !awaitingScript) || (activeStep === 3 && !hasSyncReport)) && !isSyncing && segments.length > 0,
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
  /** The last Sync as Sync placed it (hand edits aside), for the lines it has already voiced. */
  const realReport = useMemo(() => {
    const report = activeJob?.syncBaseReport ?? activeJob?.syncReport;
    return report && (!report.language || report.language === targetLanguage) ? report : null;
  }, [activeJob?.syncBaseReport, activeJob?.syncReport, targetLanguage]);
  /** The voice a speaker is dubbed in now, and what sets its pace. */
  const voiceNowOf = useCallback(
    (speaker?: string | null) => {
      const voiceId = (multiSpeaker && activeJob?.cast?.[speaker || 'Speaker']?.voiceId) || elVoiceId;
      return { voiceId, readAs: voiceId ? voiceReadAs?.[voiceId] : undefined };
    },
    [multiSpeaker, activeJob?.cast, elVoiceId, voiceReadAs]
  );
  /*
   * Commas only the voice gets, before anything is voiced (services/voiceCommas.ts):
   * the ones Sync will send, and the app's own choice for Auto to put back.
   * Worked out here, with no model and no wait.
   */
  const commaPace = useMemo(
    () => commaPacesFor?.(targetLanguage, activeJob?.cast, segments) ?? null,
    // The learned pace changes with each Sync (paceVersion).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commaPacesFor, targetLanguage, activeJob?.cast, multiSpeaker, paceVersion]
  );
  const commaInputs = useMemo(
    () => (commaPace && !awaitingScript ? { segments, join: syncOptions.join, language: targetLanguage, paceOf: commaPace, voiceOf: voiceNowOf } : null),
    [commaPace, awaitingScript, segments, syncOptions.join, targetLanguage, voiceNowOf]
  );
  const voiceCommas = useMemo(
    () => (commaInputs ? voiceCommasOf({ ...commaInputs, auto: syncOptions.voiceCommas !== false, report: realReport }) : new Map<string, number[]>()),
    [commaInputs, syncOptions.voiceCommas, realReport]
  );
  /** Where the Expert estimate's pace comes from, as Review says it. */
  const expertBasis: RateBasis = mainPace ? 'learned' : rateBasis;
  /** A part of a dub line being dragged on Review's dub lane: the fit follows it before it is let go. */
  const [placeDrag, setPlaceDrag] = useState<PlaceDrag | null>(null);
  /** A line being stretched by an edge on Review's dub lane: the fit follows its speed before it is let go. */
  const [stretchDraft, setStretchDraft] = useState<StretchDraft | null>(null);
  /** A server preview judged as Review shows it: at the voice's learned pace, each line at its own speed and place. */
  const judgeLines = (preview: typeof syncPreview.preview, join: SyncOptions['join'], placeDrag: PlaceDrag | null = null, stretchDraft: StretchDraft | null = null) => {
    // The script as typed now, not as the server last saw it: the fit follows each key.
    // Each line as the voice gets it, with the commas only it hears.
    const base = withCommasIn(withLiveText(preview, segments), segments, voiceCommas);
    const timed = base && estimateMethod === 'expert' ? expertPreview(base, segments, syllablesPerSecond, syllableRateOf, pausesOf) : base;
    // A line the voice has read, unchanged since, is as long as it was, not as long as guessed.
    const targeted = withLineTargets(withRealLengths(timed, realReport, voiceNowOf), segments);
    // Judged where the user placed each line, and the one being dragged where it is now;
    // with Cut at the original's pauses, each line cut there as Sync will cut it.
    const pauseCuts = join.chunkSync && join.cutAtSourcePauses ? { minPause: join.sourceCutMinPause, maxInsert: join.sourceCutMaxInsert, early: join.spreadPauses ? { under: join.fillUnder, maxInsert: join.spreadMax } : null } : null;
    // Each stretched line read at its speed first; a left edge being dragged moves the line's first word too.
    const rated = withLineRates(targeted, segments, stretchDraft);
    const draft = placeDrag ?? (stretchDraft && stretchDraft.start !== undefined ? { key: stretchDraft.key, part: 0, start: stretchDraft.start ?? null } : null);
    return withLinePlaces(rated, segments, draft, pauseCuts);
  };
  const linePreview = useMemo(() => judgeLines(syncPreview.preview, syncOptions.join, placeDrag, stretchDraft), [syncPreview.preview, segments, estimateMethod, syllablesPerSecond, syllableRateOf, pausesOf, realReport, voiceNowOf, placeDrag, stretchDraft, syncOptions, voiceCommas]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Lines whose real length is known, for how the estimate was made. */
  const realLines = linePreview?.units.filter((unit) => unit.real).length ?? 0;
  /** The fit is still being worked out: nothing is said about any line yet, rather than a guess that goes a moment later. */
  const fitPending = !linePreview && !syncPreview.error && !isSyncing;
  /** The dub bar picked on the Dub step's preview timeline, for trimming. */
  const [selectedLineKey, setSelectedLineKey] = useState<string | null>(null);
  /** Pro's Background window (Keep background), from Save the dub or a track's menu in Edit timing. */
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  /** A trim being dragged on Review's dub lane, and whether that lane shows bars or words. */
  const [laneDrag, setLaneDrag] = useState<{ key: string; seconds: number } | null>(null);
  const selectedLine = linePreview?.units.find((u) => u.key === selectedLineKey) || null;
  /**
   * The line being heard, by the lane's own rule (its start to the next
   * phrase). The play row shows the picked line, so the pick follows the
   * playhead into each line: what you hear is what you see fixed. A line whose
   * wordings are open stays until they are used or closed; a pick made on the
   * lane (or a stretch) stays until the playhead reaches another line.
   */
  /** The line heard at `t`, by its key: from its start to the next phrase. */
  const lineHeardAt = (t: number) => linePreview?.units.find((u) => t >= u.srcStart && t < Math.max(u.nextStart ?? -Infinity, u.srcEnd))?.key ?? null;
  /** The same for the lanes, whose clock counts whole tenths: a line just started is lit at once, not the one before it for the rest of that tenth. */
  const lineLitAt = (time: number) => lineHeardAt(time + 0.099);
  const heardLineKey = useMemo(() => lineHeardAt(sourceClockTime), [linePreview, sourceClockTime]); // eslint-disable-line react-hooks/exhaustive-deps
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
  /*
   * Audio edit's panels (Mock 1 + Mixer, 2026-12-26): the lines, the video and the meters over the timeline, the
   * Mixer beside it. The page fills the window, so the timeline is always in sight under them.
   */
  const { panels: editPanels, change: changeEditPanels } = useAudioEditPanels();
  const audioEditRef = useRef<HTMLElement>(null);
  const audioEditHeight = useFillWindow(audioEditRef, activeStep === 3 && editingTiming && !videoEditOpen && hasDubAudio);
  const videoFull = useAudioEditFullscreen(activeStep === 3 && editingTiming && !videoEditOpen && hasDubAudio, Boolean(reviewVideo.video));
  /** A line clicked in the list, for the timeline to pick and go to. */
  const [linePick, setLinePick] = useState<{ key: string; n: number; play?: boolean } | null>(null);
  const askLine = (key: string, play = false) => setLinePick((was) => ({ key, play, n: (was?.n ?? 0) + 1 }));
  const [clipsByLine, setClipsByLine] = useState(false);
  const [tracksHeight, setTracksHeight] = useState<number | undefined>(undefined);
  const editReport = editingTiming ? activeJob?.syncReport : undefined;
  const editLines = useMemo<AudioEditLine[]>(() => {
    if (!editReport) return [];
    const cueById = new Map(segments.map((seg) => [String(seg.id), seg]));
    const colorOf = new Map(speakers.map((s) => [s.name, s.color]));
    return editReport.units.map((unit) => {
      const cues = unit.cueIds.flatMap((id) => cueById.get(String(id)) ?? []);
      return {
        key: unit.key,
        number: unit.index + 1,
        hue: clipsByLine ? hueOf(unit.index) : null,
        start: unit.placedStart,
        end: unit.placedEnd,
        srcStart: unit.srcStart,
        srcEnd: unit.srcEnd,
        source: cues.length ? cues.map(getSourceText).join(' ') : unit.sourceText ?? '',
        dub: cues.length ? cues.map(getTargetText).join(' ') : unit.text ?? '',
        ...(multiSpeaker && unit.speaker && { speaker: unit.speaker, speakerColor: colorOf.get(unit.speaker) }),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editReport, segments, clipsByLine, multiSpeaker, speakers]);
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
  const stretchLine = (unit: SyncPreviewUnit, rate: number, start?: number | null) => {
    // The line stretched is the one picked, so the card shows it (without moving the page).
    setSelectedLineKey(unit.key);
    setLinePlace(unit, (place) => {
      const rated = withLineRate(place, unit, rate);
      return start === undefined ? rated : withPartStart(rated, unit, 0, start);
    });
  };
  /** At one of the original's pauses: Sync's own judgement, always a cut, or none. */
  const choosePause = (unit: SyncPreviewUnit, letters: number, choice: PauseChoice, start: number | null) => setLinePlace(unit, (place) => withPauseChoice(place, unit, letters, choice, start));
  /** Where the original's words start, for a dragged dub line to snap to. */
  const sourceWordStarts = useMemo(
    () => segments.flatMap((seg) => (seg.words || []).filter((w) => /[\p{L}\p{N}]/u.test(String(w.text ?? '')) && Number.isFinite(w.start)).map((w) => w.start)),
    [segments]
  );
  /** Sets a cue's own commas for the voice; the app's own choice puts it back to that. */
  const setCueCommas = (seg: AudioSegment, at: number[], auto: number[]) => {
    const id = String(seg.id);
    onReplaceSegments(
      segments.map((s) => {
        if (String(s.id) !== id) return s;
        const { voiceCommas: _own, ...rest } = s;
        const plain = voiceCommasOf({ ...commaInputs!, segments: segments.map((o) => (String(o.id) === id ? rest : o)), auto: syncOptions.voiceCommas !== false, report: realReport }).get(id) ?? [];
        // What it would have without a choice of the user's is no choice of theirs.
        return at.join() === auto.join() && plain.join() === at.join() ? rest : { ...rest, voiceCommas: { text: getTargetText(s).trim(), at } };
      })
    );
  };
  /** The open line's Voice commas, for its chip: null where the app can't tell how long the voice takes. */
  const commasOfCue = (seg: AudioSegment) => {
    const unit = unitOfCue.get(String(seg.id));
    const text = getTargetText(seg).trim();
    if (!commaInputs || !unit || !text) return null;
    const byId = new Map(segments.map((s) => [String(s.id), s]));
    const cues = unit.cueIds.map((id) => byId.get(String(id))).filter((s): s is AudioSegment => Boolean(s));
    const auto = autoCommasOf({ ...commaInputs, segments: cues }).get(String(seg.id)) ?? [];
    let before = 0;
    for (const cue of cues) {
      if (cue.id === seg.id) break;
      before += letterCount(getTargetText(cue));
    }
    const letters = letterCount(text);
    const pauses = pauseCutsOf(cues, unit.text, syncOptions.join.sourceCutMinPause)
      .map((cut) => cut.letters - before)
      .filter((n) => n > 0 && n <= letters);
    // The line as written, timed as the estimate shown is.
    const written = (unit.expert ? timeLine(unit.text, unit.expert.rate, unit.expert.pauses).seconds : unit.read - (unit.voiceCommas?.length ?? 0) * COMMA_SECONDS) * (syncPreview.preview?.placedShare || 1);
    const last = unit.parts?.[unit.parts.length - 1];
    const end = last ? partEnd(last) - (unit.parts![0].start ?? unit.srcStart) : unit.estimate;
    const spoken = Math.max(0.1, unit.spoken);
    return {
      text,
      at: voiceCommas.get(String(seg.id)) ?? [],
      auto,
      pauses,
      fills: { plain: unit.voiceCommas?.length ? written / spoken : end / spoken, now: end / spoken },
      voiced: Boolean(realReport?.units.some((u) => u.cueIds.some((id) => String(id) === String(seg.id)))),
      goesOn: cues[cues.length - 1]?.id !== seg.id,
    };
  };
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
   * How a cue is marked in Cues and Script while Fit is on: its
   * line's Sync fit, so every cue of a long line has it. Nothing while the fit
   * is being worked out, or for a line the user kept as it is; with no fit to
   * be had, the cue is judged on its own.
   */
  const fitShownOf = (seg: AudioSegment, text: string): LineFit | null => {
    if (!reviewFitShown || fitPending) return null;
    const unit = unitOfCue.get(String(seg.id));
    if (unit) return lineFixes.stateOf(unit).kind === 'kept' ? null : lineFitOf(unit);
    if (linePreview) return null;
    const line = reviewLineOf(seg, text, '');
    return reviewFixes.stateOf(line).kind === 'kept' ? null : lineFitOf(line);
  };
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
    setSideTab('grammar');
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
    Check meaning & flow: reads the dub against the original, whoever wrote it.
    Only when the user asks; what it finds stays with the project, and the
    script changes only on Accept (services/scriptCheck.ts).
  */
  const scriptCheck = activeJob?.scriptCheck ?? null;
  const [scriptPanel, setScriptPanel] = useState<{ running: { done: number; of: number } | null; error: string | null; handled: ScriptFinding[] } | null>(null);
  const scriptAbort = useRef<AbortController | null>(null);
  /** The check as it is while parts still come in, ahead of the next render. */
  const latestCheck = useRef<ScriptCheck | null>(scriptCheck);
  latestCheck.current = scriptCheck;
  useEffect(() => {
    // Another project: what was read so far is on the one it belongs to already.
    scriptAbort.current?.abort();
    setScriptPanel(null);
  }, [activeJob?.id]);
  const checkable = useMemo(() => checkableLines(segments), [segments]);
  const uncheckedIds = useMemo(() => {
    const read = checkedLines(scriptCheck, segments, targetLanguage);
    return new Set(checkable.map((seg) => String(seg.id)).filter((id) => !read.has(id)));
  }, [scriptCheck, segments, checkable, targetLanguage]);
  const saveScriptCheck = (check: ScriptCheck) => {
    latestCheck.current = check;
    onUpdateJobFields?.({ scriptCheck: check });
  };
  const showScriptPanel = () => {
    setScriptPanel((p) => p ?? { running: null, error: null, handled: [] });
    setSideTab('script');
  };
  const startScriptCheck = async (scope: ScriptCheckScope) => {
    const ids =
      scope === 'unchecked'
        ? uncheckedIds
        : new Set((scope === 'picked' ? segments.filter((seg) => selectedCues.has(String(seg.id))) : scope === 'shown' ? filteredSegments : segments).map((seg) => String(seg.id)));
    scriptAbort.current?.abort();
    const abort = new AbortController();
    scriptAbort.current = abort;
    setScriptPanel({ running: { done: 0, of: [...ids].length }, error: null, handled: [] });
    setSideTab('script');
    try {
      const { lines, unread } = await runScriptCheck(latestSegments.current, ids, {
        language: targetLanguage,
        sourceLanguage: activeJob?.detectedLanguage || activeJob?.sourceLanguage || '',
        keep: chosenWords(glossaryTerms, targetLanguage),
        from: latestCheck.current,
        genderOf: (seg) => activeJob?.speakerProfiles?.[speakerOf(seg)]?.gender,
        signal: abort.signal,
        onPart: (check, progress) => {
          if (abort.signal.aborted) return;
          // "Looks right" pressed while parts come in stays.
          const right = new Set((latestCheck.current?.findings ?? []).filter((f) => f.dismissed).map((f) => f.id));
          saveScriptCheck({ ...check, pausesRight: latestCheck.current?.pausesRight, findings: check.findings.map((f) => (right.has(f.id) ? { ...f, dismissed: true } : f)) });
          setScriptPanel((p) => p && { ...p, running: { done: progress.done, of: progress.of } });
        },
      });
      if (abort.signal.aborted) return;
      setScriptPanel((p) => p && {
        ...p,
        running: null,
        error: lines === 0 ? 'There are no lines with words on both sides to check.' : unread > 0 ? `${unread} line${unread === 1 ? ' was' : 's were'} not read: the text model left ${unread === 1 ? 'it' : 'them'} out. Check again to try ${unread === 1 ? 'it' : 'them'}.` : null,
      });
    } catch (err) {
      if (abort.signal.aborted) return;
      setScriptPanel((p) => p && { ...p, running: null, error: `${(err instanceof Error ? err.message : 'The check failed').trim().replace(/[.\s]+$/, '')}. What was read before it stopped is kept.` });
    }
  };
  const stopScriptCheck = () => {
    scriptAbort.current?.abort();
    setScriptPanel((p) => p && { ...p, running: null, error: 'Stopped. What was read so far is kept.' });
  };
  const closeScriptPanel = () => {
    scriptAbort.current?.abort();
    setScriptPanel(null);
  };
  const acceptFindings = (findings: ScriptFinding[]) => {
    const now = new Map(latestSegments.current.map((seg) => [String(seg.id), getTargetText(seg).trim()]));
    const done: ScriptFinding[] = [];
    const changes: { id: string; text: string }[] = [];
    for (const f of findings) {
      // A line edited since, or changed by a fix just before this one, keeps what it says.
      if (!f.lines.every((l) => now.get(l.id) === l.before.trim())) continue;
      for (const l of f.lines) {
        if (l.after === undefined || l.after === l.before) continue;
        changes.push({ id: l.id, text: l.after });
        now.set(l.id, l.after.trim());
      }
      done.push(f);
    }
    if (!changes.length) return;
    const before = latestSegments.current;
    handleUpdateLines(changes);
    const moved = withMovedWords(latestCheck.current, before, latestSegments.current, targetLanguage);
    if (moved && moved !== latestCheck.current) saveScriptCheck(moved);
    setScriptPanel((p) => p && { ...p, handled: [...done, ...p.handled] });
  };
  const dismissFinding = (finding: ScriptFinding) => {
    saveScriptCheck(withDismissed(latestCheck.current, finding, targetLanguage));
    setScriptPanel((p) => p && { ...p, handled: [finding, ...p.handled] });
  };
  const undoFinding = (finding: ScriptFinding) => {
    const now = new Map(latestSegments.current.map((seg) => [String(seg.id), getTargetText(seg).trim()]));
    if (finding.lines.some((l) => l.after !== undefined && l.after !== l.before) && finding.lines.every((l) => now.get(l.id) === (l.after ?? l.before).trim())) {
      handleUpdateLines(finding.lines.filter((l) => l.after !== undefined).map((l) => ({ id: l.id, text: l.before })));
    } else saveScriptCheck(withDismissed(latestCheck.current, finding, targetLanguage, false));
    setScriptPanel((p) => p && { ...p, handled: p.handled.filter((f) => f.id !== finding.id) });
  };
  /*
    Mark pauses: the original's pauses put into lines that have no marks for
    them, words unchanged, so the positions can be reviewed before Sync. The
    app does it by itself (App.tsx); the button is for a line that took none,
    and for one already voiced, where new marks mean another Sync.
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
  /** Of those: being asked about by the app now, asked with no place found, and left out as only a search for a word. */
  const pauseAnswers = useSyncExternalStore(watchPauseAnswers, pauseAnswersVersion);
  const [askedLines, noPlaceLines, searchedLines] = useMemo(() => {
    const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
    const keysOf = (state: 'asking' | 'no-place' | 'searching') =>
      new Set(unmarkedLines.filter((u) => u.cueIds.some((id) => { const seg = byId.get(String(id)); return seg ? pauseAskOf(seg, targetLanguage) === state : false; })).map((u) => u.key));
    return [keysOf('asking'), keysOf('no-place'), keysOf('searching')];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unmarkedLines, segments, targetLanguage, pauseAnswers]);
  const markingLines = useMemo(() => (askedLines.size ? new Set([...pauseMarking, ...askedLines]) : pauseMarking), [pauseMarking, askedLines]);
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

  /** A side panel beside Review's list: Tags, Grammar, or both (one above the other). */
  const sidePanelOpen = Boolean(grammar || scriptPanel);
  /** With the video docked, Tags and Grammar are tabs in its column; the tab picked, or the next one still open. */
  const sideTabs = reviewVideoDocked && sidePanelOpen;
  const shownTab: 'video' | 'grammar' | 'script' =
    !sideTabs || sideTab === 'video' ? 'video' : sideTab === 'script' ? (scriptPanel ? 'script' : 'grammar') : grammar ? 'grammar' : 'script';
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

  /*
   * Review comes back to where the user was, not to its first line (user,
   * 2026-12-29). Back from another step or view with the playhead where it
   * was: the list is scrolled as it was left. Opened anew, or played elsewhere
   * meanwhile: the line at the playhead is in the middle.
   */
  const reviewPlace = useRef<{ jobId: string | null; views: Map<string, { page: number; top: number; at: number; count: number }> }>({ jobId: null, views: new Map() });
  /** The view on screen, and whether it is still to be brought to its place. */
  const reviewShown = useRef<{ view: string | null; waiting: boolean }>({ view: null, waiting: false });
  useLayoutEffect(() => {
    const box = scriptScrollRef.current;
    const shown = reviewShown.current;
    if (activeStep !== 2 || !activeJob || !box) {
      reviewShown.current = { view: null, waiting: false };
      return;
    }
    const place = reviewPlace.current;
    if (place.jobId !== activeJob.id) {
      reviewPlace.current = { jobId: activeJob.id, views: new Map() };
      shown.view = null;
    }
    const views = reviewPlace.current.views;
    if (shown.view !== reviewMode) {
      shown.view = reviewMode;
      shown.waiting = true;
      box.scrollTop = 0;
    }
    const count = filteredSegments.length;
    if (shown.waiting) {
      const was = views.get(reviewMode);
      if (was && was.count === count && Math.abs(was.at - sourceClockTime) < 0.5) {
        if (reviewMode === 'table' && was.page !== currentPage) return setCurrentPage(was.page);
        box.scrollTop = was.top;
      } else if (reviewMode !== 'qa') {
        // At the very start there is nowhere to go yet: a project just opened gets its playhead a moment later.
        if (sourceClockTime < 0.5 || count === 0) return;
        let index = 0;
        while (index + 1 < count && filteredSegments[index + 1].startTime <= sourceClockTime) index++;
        const page = Math.floor(index / itemsPerPage) + 1;
        if (reviewMode === 'table' && page !== currentPage) return setCurrentPage(page);
        const id = String(filteredSegments[index].id);
        scrollWithin(reviewMode === 'script' ? box.querySelector(`[data-dub-cue="${CSS.escape(id)}"]`) : document.getElementById(`cue-card-${id}`), 'center');
      }
      shown.waiting = false;
    }
    views.set(reviewMode, { page: currentPage, top: box.scrollTop, at: sourceClockTime, count });
  });
  /** The list scrolled: its place from now on. */
  const noteReviewScroll = () => {
    const top = scriptScrollRef.current?.scrollTop ?? 0;
    // Scrolled before it had a place to go to (the Bottom button): it stays there.
    if (top > 0) reviewShown.current.waiting = false;
    if (!reviewShown.current.waiting) reviewPlace.current.views.set(reviewMode, { page: currentPage, top, at: sourceClockTime, count: filteredSegments.length });
  };
  /** The user is at work in the list already: it is not moved under them. */
  const reviewTouched = () => {
    reviewShown.current.waiting = false;
  };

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
    () => runQa(segments, { language: targetLanguage, glossary: glossaryTerms, config: qaConfig, scriptCheck, doubts: activeJob?.translationDoubts }),
    [segments, targetLanguage, glossaryTerms, qaConfig, scriptCheck, activeJob?.translationDoubts]
  );
  const scriptFindings = useMemo(() => allFindings(scriptCheck, segments, targetLanguage, { maxCps: qaConfig.maxCps }), [scriptCheck, segments, targetLanguage, qaConfig.maxCps]);
  const codePauses = useMemo(() => pauseFindings(segments, targetLanguage).length, [segments, targetLanguage]);
  const scriptOpenIds = useMemo(() => new Set(scriptPanel ? scriptFindings.flatMap((f) => f.lines.map((l) => l.id)) : []), [scriptPanel, scriptFindings]);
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
  /** The "Fit to the voice's speed" switch, the same on the Translate card and in the Re-translate window. */
  const fitToVoice: FitToVoiceProps = {
    fitToVoice: fitTranslationToVoice,
    onFitToVoiceChange: onFitTranslationToVoiceChange,
    voiceRate: voiceRate?.rate ?? null,
    voiceName: voiceShortName,
    ownVoiceRates: multiSpeaker ? Object.values(speakerVoiceRates || {}).filter((state) => state.rate).length : 0,
  };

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
   * Natural put a tag in (else the first heard line), its tags open. The
   * scroll waits for Review's list to be on screen.
   */
  const tagsCueToShow = useRef<string | null>(null);
  /** Review with its Tags panel open, where Expression and the original's pace are set (2026-12-20). */
  const openTagsPanel = () => {
    setVoiceOpen(false);
    setStepOverride(2);
    setTagsOpen(true);
  };
  const seeExpressionTags = () => {
    const segs = activeJob?.segments ?? [];
    const heard = expressionOfLine ? segs.filter((seg) => expressionOfLine(seg)) : [];
    const first = heard.find((seg) => tagsInLine(expressionOfLine!(seg)!.text).length > 0) ?? heard[0] ?? segs[0];
    setVoiceOpen(false);
    setDubSettingsOpen(false);
    setReviewMode('table');
    setPacingFilter('all');
    setStepOverride(2);
    if (!first) return;
    setOpenCueId(String(first.id));
    setTagLineId(String(first.id));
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
      openScriptLine(line);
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

  /** The script as a Word file. */
  const buildWordScript = async () =>
    new Blob(
      [
        await buildScriptDocx({
          title: activeJob?.file?.name || `${targetLanguage || 'Dub'} script`,
          sourceLanguage: activeJob?.detectedLanguage || activeJob?.sourceLanguage || '',
          targetLanguage,
          rows: scriptDocxRows(scriptLinesFor('docx'), getSourceText, getTargetText),
        }),
      ],
      { type: DOCX_MIME }
    );
  /** The script in one of its formats, for the Export window. */
  const makeTargetScript = async (format: TargetScriptFormat): Promise<MadeFile> =>
    format === 'docx' ? { blob: await buildWordScript(), ext: '.docx', role: 'script' } : fileMakers.script(format, scriptLinesFor(format));

  const handleExportTargetScript = (format: TargetScriptFormat = 'dialogue') => {
    if (format === 'docx') {
      void (async () => {
        let message: string;
        try {
          // The dialog opens first, while the click still counts; the file is built after.
          const outcome = await saveFileAs(buildWordScript, scriptDocxFileName(activeJob ? projectFileStem(activeJob) : 'Untitled dub'), { description: 'Word document', mime: DOCX_MIME, extension: '.docx', archive: 'script' });
          if (outcome.status === 'cancelled') return;
          message = outcome.archived ? `Saved ${outcome.name} to the archive` : outcome.downloaded ? `Saved ${outcome.name} to your Downloads folder` : `Saved the ${targetLanguage} script as Word`;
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
        sourceLanguage: activeJob.detectedLanguage || activeJob.sourceLanguage || undefined,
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
  /** Who still needs a voice, for the user to pick or Auto cast to give: Dub & sync waits for them. */
  const voicesWaiting = useMemo(() => {
    if (!activeJob) return [];
    const byId = (id?: string) => availableVoices.find((v) => v.voice_id === id) ?? null;
    return needVoices(activeJob, { mainVoice: byId(elVoiceId), language: targetLanguage, his: byId(rememberedVoices?.sadhguru) }).waiting;
  }, [activeJob, availableVoices, elVoiceId, targetLanguage, rememberedVoices]);
  // The one who speaks most carries the main voice in the Cast; anyone handed back to it speaks like them.
  const leadSpeaker = setupSpeakers[0]?.name ?? null;
  // An older project may have given the lead a voice of their own: then the others still borrow the main voice.
  const leadOwnVoice = Boolean(multiSpeaker && leadSpeaker && activeJob?.cast?.[leadSpeaker]?.voiceId);
  const borrowedFrom = leadSpeaker && !leadOwnVoice ? leadSpeaker : null;
  const voiceOfSpeaker = (name: string) => activeJob?.cast?.[name]?.voiceId || elVoiceId;
  const speaking = setupSpeakers.filter((s) => s.name === leadSpeaker || activeJob?.cast?.[s.name]?.voiceId || !voicesWaiting.includes(s.name));
  const sharedVoices = [...new Set(speaking.map((s) => voiceOfSpeaker(s.name)))]
    .map((voiceId) => speaking.filter((s) => voiceOfSpeaker(s.name) === voiceId))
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
  // Auto cast: Sadhguru always gets the Sadhguru voice; everyone else a voice of who they are
  // (a man's, a woman's, a child's, a crowd's), heard in the original. A voice picked by hand stays, Sadhguru's too.
  // Only its button picks voices; a new project by itself gets the voices the user keeps, and nothing else (`onlyKept`).
  const [autoCasting, setAutoCasting] = useState(false);
  const [autoCastNote, setAutoCastNote] = useState<string | null>(null);
  useEffect(() => setAutoCastNote(null), [activeJob?.id]);
  const applyAutoCast = (heardNow: Record<string, HeardState>, onlyKept: boolean) => {
    if (!activeJob || !onApplySavedCast) return;
    const heardVoice = (name: string) => {
      const h = heardNow[name];
      return h?.state === 'heard' ? h : null;
    };
    // A project with no main voice of its own yet starts from the user's last pick, not from what another project was cast with.
    const mainNow = activeJob.mainVoicePicked || activeJob.mainVoiceAuto ? elVoiceId : usualVoiceId;
    const list: AutoCastSpeaker[] = setupSpeakers.map((s) => {
      const isMain = s.name === leadSpeaker && !leadOwnVoice;
      const own = activeJob.cast?.[s.name]?.voiceId;
      return {
        name: s.name,
        heard: heardVoice(s.name),
        gender: activeJob.speakerProfiles?.[s.name]?.gender,
        voiceId: isMain ? mainNow : own,
        usual: isMain,
        // Chosen by the user, the main voice included, or handed back to it: it stays.
        byHand: isMain
          ? Boolean(elVoiceId) && activeJob.mainVoicePicked === elVoiceId
          : own ? !activeJob.cast?.[s.name]?.auto : Boolean(activeJob.speakerProfiles?.[s.name]?.likeMain),
        // One Dhvani picked for another dub language is picked anew.
        picked: !isMain && Boolean(own) && !(activeJob.cast?.[s.name]?.auto && activeJob.cast[s.name].auto !== targetLanguage),
      };
    });
    const plan = autoCastPlan(list, availableVoices, { language: targetLanguage, engine: voiceEngine, used: usedVoices?.(), remembered: rememberedVoices, onlyKept });
    const cast = { ...(activeJob.cast || {}) };
    for (const [name, voiceId] of Object.entries(plan.voices)) {
      if (name !== leadSpeaker || leadOwnVoice) cast[name] = { voiceId, auto: targetLanguage };
    }
    // Kept with the project, changed or not: opened again later, it still has this one.
    if (leadSpeaker && !leadOwnVoice) onAutoMainVoice(plan.voices[leadSpeaker] ?? mainNow, plan.waiting.includes(leadSpeaker) || plan.missing.some((m) => m.name === leadSpeaker));
    // The gender heard goes to the translation too, where none was set.
    const speakerProfiles = { ...(activeJob.speakerProfiles || {}) };
    for (const s of list) {
      if (!speakerProfiles[s.name]?.gender && s.heard?.voice) speakerProfiles[s.name] = { ...speakerProfiles[s.name], gender: s.heard.voice };
    }
    onApplySavedCast({ cast, speakerProfiles });
    const unsure = plan.sadhguru.filter((n) => !speakerIsSadhguru(n, heardVoice(n)));
    if (onlyKept) {
      const without = plan.missing.map((m) => m.name);
      const his = plan.sadhguru.filter((n) => !without.includes(n));
      const others = Object.keys(plan.voices).filter((n) => !plan.sadhguru.includes(n));
      const said = [
        his.length && rememberedVoices?.sadhguru ? `${his.join(', ')}: the voice you last picked for Sadhguru in ${targetLanguage}` : '',
        others.length ? `${others.join(', ')}: from Memory` : '',
        without.length ? `No voice is kept for Sadhguru in ${targetLanguage} yet: pick one, and every new file has it` : '',
        his.some((n) => unsure.includes(n)) ? 'Not surely heard as him: if it is someone else, pick a voice or press Auto cast' : '',
        plan.waiting.length ? `${plan.waiting.join(', ')}: pick a voice, or press Auto cast` : '',
      ].filter(Boolean);
      return setAutoCastNote(said.length ? said.join(' · ') : null);
    }
    const kindWord = { sadhguru: 'Sadhguru', man: "man's", woman: "woman's", child: "child's", crowd: 'crowd' } as const;
    const parts = [
      plan.sadhguru.length ? `Sadhguru voice for ${plan.sadhguru.join(', ')}` : '',
      ...unsure.map((n) => `${n} was not surely heard as him: pick another voice if it is someone else`),
      Object.keys(plan.voices).filter((n) => !plan.sadhguru.includes(n)).length
        ? `${Object.keys(plan.voices).filter((n) => !plan.sadhguru.includes(n)).length} voice${Object.keys(plan.voices).length === 1 ? '' : 's'} picked by who speaks`
        : '',
      ...plan.missing.map((m) => `no ${kindWord[m.kind]} voice in your library for ${m.name}`),
      ...list.filter((s) => !s.heard?.kind && !s.gender && !plan.sadhguru.includes(s.name)).map((s) => `${s.name} not heard clearly, left as is`),
    ].filter(Boolean);
    setAutoCastNote(`Auto cast: ${parts.length ? parts.join(' · ') : 'every voice already fits'}`);
  };
  /** A voice picked by hand, for a speaker or (null) as the main voice: the one picked for Sadhguru is kept for him in the dub language. */
  const pickVoice = (speaker: string | null, voiceId: string) => {
    // What was said of the voices before is answered.
    setAutoCastNote(null);
    const isMain = !speaker || (speaker === leadSpeaker && !leadOwnVoice);
    const who = speaker || (leadOwnVoice ? null : leadSpeaker);
    const h = who ? heardOf(who) : null;
    const his = Boolean(who && speakerIsSadhguru(who, h?.state === 'heard' ? h : null));
    if (isMain) onElVoiceIdChange(voiceId, his);
    // The main voice for a speaker leaves them on it, so they follow it if it changes.
    else onCastChange?.(speaker, voiceId === elVoiceId ? null : voiceId, his);
  };
  const autoCastRef = useRef(applyAutoCast);
  autoCastRef.current = applyAutoCast;
  const runAutoCast = useCallback(
    async (names: string[], onlyKept = false) => {
      setAutoCasting(true);
      try {
        const known = Object.fromEntries(Object.entries(heardVoices).filter(([, h]) => h.state === 'heard'));
        const fresh = await listenToSpeakers(names.filter((n) => !known[n]));
        if (fresh) autoCastRef.current({ ...known, ...fresh }, onlyKept);
      } finally {
        setAutoCasting(false);
      }
    },
    [heardVoices, listenToSpeakers]
  );
  // Once a file is transcribed here: who speaks is heard (the translation needs it too), and the voices the user keeps are put on.
  const wasTranscribed = useRef<{ job: string | undefined; done: boolean }>({ job: undefined, done: false });
  useEffect(() => {
    const jobId = activeJob?.id;
    const before = wasTranscribed.current;
    wasTranscribed.current = { job: jobId, done: transcribed };
    if (before.job !== jobId || before.done || !transcribed) return;
    if (!activeJob?.audioBuffer || !onApplySavedCast || setupSpeakers.length === 0) return;
    void runAutoCast(setupSpeakers.map((s) => s.name), true);
  }, [activeJob?.id, transcribed]); // eslint-disable-line react-hooks/exhaustive-deps
  // Dubbed into another language than it began with: the voice kept for Sadhguru there, in place of the one kept here.
  const castLanguage = useRef<{ job: string | undefined; language: string }>({ job: undefined, language: '' });
  useEffect(() => {
    const before = castLanguage.current;
    castLanguage.current = { job: activeJob?.id, language: targetLanguage };
    if (!activeJob || before.job !== activeJob.id || before.language === targetLanguage) return;
    // It was said of the other language.
    setAutoCastNote(null);
    if (activeJob.mainVoicePicked || !activeJob.mainVoiceAuto || activeJob.syncBank || leadOwnVoice) return;
    const now = availableVoices.find((v) => v.voice_id === elVoiceId);
    const kept = availableVoices.find((v) => v.voice_id === rememberedVoices?.sadhguru);
    if (now && isSadhguruVoice(now) && kept && kept !== now) onAutoMainVoice(kept.voice_id);
  }, [activeJob?.id, targetLanguage]); // eslint-disable-line react-hooks/exhaustive-deps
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
            audioEffects={dubEffects}
            text={t.text}
            title={t.cueIndex >= 0 ? `Hear ${t.name} on your script` : `Hear ${t.name} in ${targetLanguage}`}
            label={t.cueIndex >= 0 ? `Line ${t.cueIndex + 1}` : targetLanguage}
          />
        )}
        {t.rate && <VoiceRateCard compact voiceRate={t.rate} language={targetLanguage} />}
      </>
    );
  };
  // Under the dub's audio effects: a line of the dub read with them, by the first speaker's voice or the main one.
  const effectsPreview = () => {
    const t = tryFor(multiSpeaker ? speakers.find((s) => activeJob?.cast?.[s.name]?.voiceId)?.name ?? null : null);
    if (!t.voiceId || !t.text) return null;
    return (
      <VoiceTryLine
        compact
        apiKey={elApiKey}
        voiceId={t.voiceId}
        modelId={elModelId}
        voiceSettings={t.voiceId === elVoiceId ? elVoiceSettings : null}
        audioEffects={dubEffects}
        text={t.text}
        title={`Hear ${t.name} with these effects`}
        label="Preview"
      />
    );
  };
  /** The dub's audio effects, in Dub settings and in Voice and delivery: an ElevenLabs voice only. */
  const dubEffectsControls = () =>
    voiceEngine === 'elevenlabs' && onDubEffectsChange ? (
      <AudioEffects value={dubEffects} onChange={onDubEffectsChange} kinds={DUB_EFFECT_KINDS} apiKey={elApiKey} disabled={isSyncing} preview={effectsPreview()} />
    ) : null;
  // A voice as a button: the main voice's or a speaker's. It opens the Cast window on them.
  const voiceButton = (speaker: string | null) => {
    const voiceId = speaker ? activeJob?.cast?.[speaker]?.voiceId : elVoiceId;
    const open = isVoicePickerOpen && castPickFor === speaker;
    return (
      <button
        type="button"
        onClick={() => openCastWindow(speaker)}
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
        ) : speaker && voicesWaiting.includes(speaker) ? (
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-amber-300">Pick a voice</span>
        ) : (
          // Handed back to the main voice: the lead speaker's, dimmed, so it reads as borrowed.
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
  const fitThenDub = () => {
    if (!onSyncDub) return;
    void syncWithFit({ ...syncOptions, matchLoudness: dubMatchLoudness }, onSyncDub);
  };
  const fitThenDubRef = useRef(fitThenDub);
  fitThenDubRef.current = fitThenDub;
  const openJobRef = useRef(activeJob?.id);
  openJobRef.current = activeJob?.id;
  const [pickingVoices, setPickingVoices] = useState(false);
  /** Dub & sync pressed while someone has no voice: it has not started, and the Cast window says who. */
  const [dubHeld, setDubHeld] = useState(false);
  useEffect(() => setDubHeld(false), [activeJob?.id]);
  /** Dub & sync pressed: nobody is read in someone else's voice for want of one, and none is picked unasked. The user is told who has none. */
  const startDub = async () => {
    if (!onSyncDub || !activeJob || pickingVoices) return;
    const jobId = activeJob.id;
    let waiting = voicesWaiting;
    setPickingVoices(true);
    try {
      const cast = await onCastBeforeDub?.(jobId);
      if (cast) waiting = cast.waiting;
      if (cast?.did) {
        setAutoCastNote(cast.did);
        setExportSuccessMessage(cast.did);
        setTimeout(() => setExportSuccessMessage(null), 8000);
      }
    } catch (err) {
      console.warn('The voices could not be checked before the dub:', err);
    } finally {
      setPickingVoices(false);
    }
    // Another project was opened meanwhile: its dub was not asked for.
    if (openJobRef.current !== jobId) return;
    if (waiting.length > 0) {
      setDubHeld(true);
      setCastPickFor(waiting[0]);
      setIsVoicePickerOpen(true);
      return;
    }
    fitThenDubRef.current();
    setStepOverride(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const dubBlockedReason = !onSyncDub ? 'Dubbing is not available.' : segments.length === 0 ? 'There are no cues to dub yet.' : null;
  /** Who has no voice yet, or else speakers sharing one, who sound alike: said on the Voice button and before Dub & sync. */
  const voiceWarn =
    voicesWaiting.length > 0
      ? `No voice is picked for ${voicesWaiting.join(', ')}. Dub & sync starts once everyone has one.`
      : multiSpeaker && new Set(speakers.map((sp) => activeJob?.cast?.[sp.name]?.voiceId || elVoiceId)).size < speakers.length
        ? 'Some speakers share one voice, so they will sound alike. Open Voice to give each their own.'
        : null;
  /** What Dub & sync will use, in brief: on Review's Dub & sync card and the Dub step before the first sync. */
  const dubChips = dubSettingsChips({
    options: syncOptions,
    voiceName: voiceShortName || null,
    modelName: ttsModelName ?? '',
    expression: onVoiceExpressionChange ? (takesCues || voiceExpression === 'off' ? voiceExpression : 'neutral') : null,
    quality: onDubAudioQualityChange ? dubAudioQuality : null,
    effects: voiceEngine === 'elevenlabs' ? effectsLabel(dubEffects) : '',
  });
  /** How many Dub settings differ from their defaults: an amber dot on the Dub step's settings button. */
  const dubChanged = dubSettingsChanges({
    options: syncOptions,
    expression: onVoiceExpressionChange ? (takesCues || voiceExpression === 'off' ? voiceExpression : 'neutral') : null,
    voiceSettings: showVoiceSliders && onElVoiceSettingsChange ? { custom: Boolean(elVoiceSettings), shown: shownVoiceSettings } : null,
    loudnessOn: onDubMatchLoudnessChange ? dubMatchLoudness : null,
    effectsOn: voiceEngine === 'elevenlabs' && Boolean(dubEffects),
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
                  waiting={voicesWaiting}
                />
              ) : undefined
            }
            voiceId={elVoiceId}
            availableVoices={availableVoices}
            voiceRateNote={multiSpeaker ? undefined : rateBasis === 'sample' && sampleRate ? `Reads ${sampleRate.syllablesPerSecond.toFixed(1)} syllables/s` : null}
            onChangeVoice={() => {
              setCastPickFor(null);
              setIsVoicePickerOpen(true);
            }}
            favourites={favoriteVoices}
            onPickVoice={(id) => pickVoice(null, id)}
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
            onOpenTags={
              paceView && !awaitingScript
                ? () => {
                    closeDubSettings();
                    openTagsPanel();
                  }
                : undefined
            }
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
            effects={
              voiceEngine === 'elevenlabs' && onDubEffectsChange
                ? {
                    on: Boolean(dubEffects),
                    label: effectsLabel(dubEffects),
                    onReset: () => onDubEffectsChange(null),
                    controls: dubEffectsControls(),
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

  // Keep background and the line downloads: Save the dub and Edit timing use these handlers.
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
    const { onSyncEditsChange: change } = latestJob.current;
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
          const latest = latestJob.current;
          const [info] = (await latest.syncAudio?.onImport([new File([floatWav(bufferChannels(sound), sound.sampleRate)], 'Background.wav', { type: 'audio/wav' })])) ?? [];
          if (!info) throw new Error('The background came back but could not be kept.');
          const now = latestJob.current;
          const kept = keepBackground(now.job?.syncEdits, now.job?.syncAudioTracks, info, soundRuns(now.job?.videoRuns));
          now.onSyncEditsChange?.(kept.edits, 'Keep background', kept.tracks);
          return { credits, format };
        }
      : undefined;
  const setKeptBackground = (patch: { gainDb?: number; muted?: boolean }) => {
    const now = latestJob.current.job;
    changeKeptBackground(
      changeBackground(now?.syncEdits, now?.syncAudioTracks, patch),
      patch.muted !== undefined ? (patch.muted ? 'Mute background' : 'Unmute background') : 'Background volume'
    );
  };
  const removeKeptBackground = () => {
    const now = latestJob.current.job;
    changeKeptBackground(dropBackground(now?.syncEdits, now?.syncAudioTracks), 'Remove background');
  };
  /** Music & effects: the background as separated, at its own rate (the user's volume is for the mix, not for M&E). */
  const makeKeptBackground =
    background && activeJob
      ? async (): Promise<MadeFile> => {
          const job = activeJob;
          let sound = await decodeBlob(background.blob);
          if (job.dubPart) {
            const span = partSpan(job.segments, job.dubPart);
            sound = sliceSeconds(sound, span.start, span.end);
          }
          // After the lead-in, lined up with the dub.
          const pad = Math.round(Math.max(0, job.leadIn ?? 0) * sound.sampleRate);
          const channels = bufferChannels(sound).map((ch) => {
            if (pad === 0) return ch;
            const out = new Float32Array(pad + ch.length);
            out.set(ch, pad);
            return out;
          });
          return { blob: floatWav(channels, sound.sampleRate), ext: '.wav' };
        }
      : undefined;
  const downloadKeptBackground =
    makeKeptBackground && activeJob
      ? async () => {
          try {
            await saveFileAs(async () => (await makeKeptBackground()).blob, `${projectFileStem(activeJob)} - music and effects.wav`, { description: 'WAV audio', mime: 'audio/wav', extension: '.wav' });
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
        try {
          await saveFileAs(
            async () => {
              const url = (onDubReady ? await onDubReady(job.id) : job).syncedAudioUrl!;
              return audioBufferToWav(sliceSeconds(await decodeAudioBlobUrl(url), from, to));
            },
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
  const makeLines = async (): Promise<MadeFile> => {
    const url = (activeJob && onDubReady ? await onDubReady(activeJob.id) : activeJob)?.syncedAudioUrl;
    if (!url) throw new Error('The synced dub is not loaded yet.');
    const placed = placedLines;
    const whole = await decodeAudioBlobUrl(url);
    const width = String(placed.length).length;
    const blob = await zipFiles(
      placed.map((unit, i) => ({
        name: `${String(i + 1).padStart(width, '0')} - ${fileSafe(unit.speaker || 'line')}.wav`,
        blob: audioBufferToWav(sliceSeconds(whole, unit.placedStart!, unit.placedEnd!)),
      }))
    );
    return { blob, ext: '.zip' };
  };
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

  /** The cast, one row per speaker, on Source & voice. */
  // After the transcript, even with one speaker: the Cast is where every voice is picked.
  const renderCast = (narrow: boolean) =>
    transcribed && activeJob && setupSpeakers.length > 0 ? (
            <section aria-label="Cast" className="bg-slate-900/90 border border-edge rounded-2xl overflow-hidden">
              <div className="px-4 py-2.5 flex flex-wrap items-center gap-2 border-b border-edge">
                <span className="text-[13px] font-semibold text-slate-100">Cast</span>
                {/* One line for all it has to say: who it listens to and what Auto cast did come here, not in rows of their own */}
                <span role="status" className="min-w-0 flex-[1_1_12rem] truncate text-[11.5px] text-slate-500" title={listening > 0 ? undefined : autoCastNote ?? undefined}>
                  {onApplySavedCast && listening > 0 ? (
                    <span className="text-slate-300"><Ear className="inline w-3 h-3 -mt-0.5 animate-pulse" /> Listening to {listening} speaker{listening === 1 ? '' : 's'}…</span>
                  ) : autoCastNote ? (
                    <>
                      <span className="text-slate-300">{autoCastNote}</span>
                      {voicesWaiting.length > 0 && ` · Dub & sync waits for a voice for ${voicesWaiting.join(', ')}`}
                    </>
                  ) : multiSpeaker
                    ? `${setupSpeakers.length} speakers${voicesWaiting.length ? ` · Dub & sync waits for a voice for ${voicesWaiting.join(', ')}` : ''}`
                    : // Transcribe always listens closer; a voice it still missed is given by hand.
                      '1 speaker heard · someone else speaks too? Give their lines to Speaker 2 in the transcript’s Edit'}
                </span>
                <span className="ml-auto flex items-center gap-1.5">
                  {onApplySavedCast && listening === 0 && heardToUse.length > 0 && genderMatters ? (
                    <button
                      type="button"
                      onClick={useAllHeard}
                      title={heardToUse.map((s) => `${s.name}: ${genderShort(heardGender(s.name)!)}`).join(', ')}
                      className="h-7 px-2.5 rounded-lg bg-indigo-500 text-white text-[11.5px] font-medium hover:bg-indigo-400 flex items-center gap-1 cursor-default"
                    >
                      <Check className="w-3 h-3" /> Use what was heard ({heardToUse.length})
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openCastWindow(null)}
                    title="Every voice of yours and of ElevenLabs' library, for each speaker in one window"
                    className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-300 hover:bg-slate-800 flex items-center cursor-default"
                  >
                    All voices
                  </button>
                  {onApplySavedCast && activeJob.audioBuffer && (
                    <button
                      type="button"
                      onClick={() => void runAutoCast(setupSpeakers.map((s) => s.name))}
                      disabled={autoCasting || listening > 0}
                      title="Listen to each speaker and give them a voice of who they are: Sadhguru the Sadhguru voice, a man a man's, a woman a woman's, a child a child's, a crowd a crowd's. Voices you picked stay."
                      className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-300 hover:bg-slate-800 flex items-center gap-1 cursor-default disabled:opacity-50"
                    >
                      <Users className="w-3 h-3" /> Auto cast
                    </button>
                  )}
                  {onApplySavedCast && activeJob.audioBuffer && (
                    <button
                      type="button"
                      onClick={() => listenToSpeakers(unheard)}
                      disabled={listening > 0 || unheard.length === 0}
                      title="Listen to each speaker in the original and suggest man or woman, and voices to match. Nothing changes until you accept."
                      className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-300 hover:bg-slate-800 flex items-center gap-1 cursor-default disabled:opacity-50"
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
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate text-[13.5px] font-semibold text-slate-100" title={s.name}>
                                <SpeakerName name={s.name} />
                              </span>
                              {(() => {
                                const h = heardOf(s.name);
                                const heardNow = h?.state === 'heard' ? h : null;
                                const label = speakerIsSadhguru(s.name, heardNow) ? 'Sadhguru' : heardNow?.kind === 'child' ? 'Child' : heardNow?.kind === 'crowd' ? 'Crowd' : null;
                                return label ? (
                                  <span className="shrink-0 px-1.5 rounded bg-slate-800 text-[10.5px] text-slate-300" title={`Heard as ${label.toLowerCase()} in the original`}>
                                    {label}
                                  </span>
                                ) : null;
                              })()}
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
                          {voicesWaiting.includes(s.name) && (isMain || own) && (
                            <span
                              className="shrink-0 flex items-center gap-1 text-[11px] text-amber-300"
                              title={`Nobody picked this voice for ${s.name}. Pick one, keep it in the voice window, or press Auto cast: Dub & sync waits for it.`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" /> Not picked for them
                            </span>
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
                              onPickVoice={isMain || onCastChange ? (id) => pickVoice(s.name, id) : undefined}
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
  /** The Cast window, for one speaker (null: the main voice). */
  const openCastWindow = (speaker: string | null) => {
    setCastPickFor(speaker);
    setIsVoicePickerOpen(true);
  };
  const closeCastWindow = () => {
    setIsVoicePickerOpen(false);
    setDubHeld(false);
    // A line of the original still playing was started from the window.
    if (isPlaying) onTogglePlay();
  };
  const castWindowSpeakers: CastWindowSpeaker[] = !isVoicePickerOpen
    ? NO_CAST_SPEAKERS
    : [
        // The main voice has a row of its own when no speaker's row is it.
        ...(leadOwnVoice || setupSpeakers.length === 0
          ? [{ name: '', label: 'Main voice', color: '#8b8e98', share: null, who: '', voiceId: elVoiceId || null, canKeep: Boolean(activeJob && elVoiceId) && activeJob?.mainVoicePicked !== elVoiceId }]
          : []),
        ...setupSpeakers.map((s): CastWindowSpeaker => {
          const isMain = s.name === leadSpeaker && !leadOwnVoice;
          const own = isMain ? undefined : activeJob?.cast?.[s.name];
          const profile = activeJob?.speakerProfiles?.[s.name];
          const h = heardOf(s.name);
          const heard = h?.state === 'heard' ? h : null;
          const gender = profile?.gender ?? heard?.voice ?? null;
          const sadhguru = speakerIsSadhguru(s.name, heard);
          const kind = sadhguru ? 'Sadhguru' : heard?.kind === 'child' ? 'Child' : heard?.kind === 'crowd' ? 'Crowd' : gender ? genderShort(gender) : '';
          const voiceId = isMain ? elVoiceId || null : own?.voiceId ?? null;
          // The line Original plays: their longest.
          const cue = segments.filter((seg) => speakerOf(seg) === s.name).sort((a, b) => b.endTime - b.startTime - (a.endTime - a.startTime))[0];
          return {
            name: s.name,
            label: s.name,
            color: s.color,
            share: multiSpeaker ? s.share : null,
            who: [kind, `${s.cues} line${s.cues === 1 ? '' : 's'}`].filter(Boolean).join(', '),
            gender,
            sadhguru,
            voiceId,
            auto: Boolean(own?.auto),
            waits: voicesWaiting.includes(s.name),
            canKeep: isMain ? Boolean(elVoiceId) && activeJob?.mainVoicePicked !== elVoiceId : Boolean(own?.auto),
            like: !voiceId && profile?.likeMain ? borrowedFrom ?? 'the main voice' : null,
            sameAs: voiceId ? sharedVoices.find((g) => g.least.name === s.name)?.others[0] ?? null : null,
            onLikeLead: own?.voiceId && onCastChange ? () => onCastChange(s.name, null) : undefined,
            line: cue ? { source: cue.textSource, target: cue.textTarget?.trim() || '', time: formatClock(cue.startTime) } : null,
          };
        }),
      ];
  return (
    <div className="w-full flex-1 flex flex-col space-y-4 sm:space-y-5">
      {/* ========================================================================= */}
      {/* STEP 1: MEDIA, LANGUAGES & VOICE */}
      {/* ========================================================================= */}
      {activeStep === 1 && (
        // One centred column from the top, the same before and after a file is added.
        <div className="w-full max-w-[68rem] mx-auto flex-1 flex flex-col gap-4 animate-in fade-in duration-200">
          <MediaStrip
            // Before a file: the drop area is the page's main thing (Mock A).
            hero={!activeJob}
            heroLarge
            file={activeJob?.file ?? null}
            audioBuffer={activeJob?.audioBuffer ?? null}
            onFileSelect={onFileSelect}
            onLinkFile={onLinkFile}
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
                    {onEditOnly && !transcribed && (
                      <button
                        type="button"
                        onClick={onEditOnly}
                        title="No transcript, no dub: open Video edit for texts, clips, transitions and looks, with the video's own sound"
                        className="h-10 px-4 flex items-center justify-center gap-2 rounded-xl border border-slate-700 text-slate-200 hover:text-white hover:bg-slate-800 text-sm font-medium transition-colors cursor-default active:translate-y-px"
                      >
                        <Film className="w-4 h-4" />
                        <span>Edit video only</span>
                      </button>
                    )}
                  </>
                )
              ) : undefined
            }
          />
          {smallerParts.below}
          {/* Several files or languages at once (Dub many). */}
          {!activeJob && <BatchDubStrip />}
          {/* No file yet: the header's Projects button sits here as a strip under the drop area, its width (Mock C). */}
          {!activeJob && onOpenProjects && (
            <ProjectsStrip projects={projects} onOpenProject={onOpenProject} onOpenAll={onOpenProjects} />
          )}
          {/* The team's ClickUp tasks still to dub (Mock A): Open brings in the video and the archive name. */}
          {!activeJob && onOpenClickupTask && <ClickupTasks onOpenTask={onOpenClickupTask} projects={projects} onOpenProject={onOpenProject} />}
          {transcriptionCancelled && !isTranscribing && (
            <p className="-mt-2 px-1 text-xs text-amber-300" role="status">
              Transcription cancelled. {transcribed ? 'The transcript you had is kept.' : 'Press Transcribe audio to start again.'}
            </p>
          )}

          {/* The cast: one row per speaker (who, man or woman, their voice, hear it). Settings opens the speaker's details under the row. */}
          {renderCast(false)}

        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 2: PRO REVIEW & TRANSLATION POLISH */}
      {/* ========================================================================= */}
      {activeStep === 2 && activeJob && (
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
                ? 'h-[30px] min-w-0 px-2.5 rounded-[7px] hover:bg-white/[0.05] text-[12.5px] text-slate-300 hover:text-slate-100 flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-default'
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
                    title={`Translation: ${languageLabel} · ${scriptIsCustom ? 'Your script' : promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID, targetLanguage)}. Style, the dub language, Re-translate, Paste script`}
                  >
                    <Languages className="w-4 h-4 text-slate-400 shrink-0" />
                    {inBar ? (
                      // In the app bar: the icon and the language only; "Translation" and the style are in the tooltip.
                      <span className="truncate max-w-[12rem]">{targetLanguage}</span>
                    ) : (
                      <>
                        Translation
                        <span className="text-slate-400 truncate max-w-[14rem]">
                          · {languageLabel} · {scriptIsCustom ? 'Your script' : promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID, targetLanguage)}
                        </span>
                      </>
                    )}
                  </button>
                  
                </>
              );
              return stepHeaderSlot ? createPortal(setup, stepHeaderSlot) : <div className="flex flex-wrap items-center gap-2">{setup}</div>;
            })()}

          <ReviewTranslationPanel
            key={activeJob?.id}
            open={reviewWindow === 'translation'}
            onClose={() => setReviewWindow(null)}
            scriptIsCustom={scriptIsCustom}
            translationStyleName={promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID, targetLanguage)}
            styleNote={styleNote}
            onOpenStyle={openStyle}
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
            onOpenThreeStep={openThreeStep}
            hasThreeStepRun={Boolean(activeJob?.threeStepRun?.parts.length)}
            fit={fitToVoice}
          />


          {/* Interactive Audio Waveform & Pro Audition Player */}
          {/*
            The waveform, cues and clock of the track being heard. Once there is a
            script it sits at the bottom, under the list and the video, like a
            video editor's timeline, and its lanes can be put away (Mock C).
          */}
          <div className={awaitingScript ? (reviewVideo.video ? 'hidden' : 'contents') : 'order-last shrink-0'}>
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
            // Keep cue-loop timing and keyboard shortcuts mounted without decoding hidden peaks.
            audioBuffer={awaitingScript && reviewVideo.video ? null : heardBuffer}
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
            // Their room from the start, while the fit is worked out: they came a moment later and took it from the list.
            lanesComing={fitPending && !hearingDub && !awaitingScript && segments.some((seg) => getTargetText(seg).trim())}
            // Each line as Sync will place it, on the original's clock: picked here, it opens in the list below.
            belowWave={
              linePreview && !hearingDub && !awaitingScript
                ? ({ start, span, time, layers }) => (
                    <DubEstimateLane
                      units={linePreview.units}
                      windowStart={start}
                      windowSeconds={span}
                      selectedKey={selectedLineKey}
                      currentKey={lineLitAt(time)}
                      onSelect={pickReviewLine}
                      drag={laneDrag}
                      setDrag={setLaneDrag}
                      onPlace={placeLine}
                      onCut={cutLine}
                      // Words typed in a line's bar go into the script, spread over its cues as a wording is.
                      onEditLine={(u, text) => applyPreviewLine(u, text)}
                      onPauseChoice={choosePause}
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
                      marking={markingLines}
                      noPlace={noPlaceLines}
                      searched={searchedLines}
                      unmarkable={noMarkButton}
                    />
                  )
                : undefined
            }
            // The lines' pauses in a row of their own, so they never cover a line.
            cuePace={linePreview && !hearingDub ? (seg) => cuePace(seg) : undefined}
            fastLabel={linePreview && !hearingDub ? 'Too long' : 'Too fast'}
            lineSpans={reviewLineSpans}
            // Each line's column behind all the rows, with its number and, pointed at or picked, its seconds.
            columns={
              linePreview && !hearingDub && !awaitingScript
                ? ({ start, span, time, layers }) => (
                    <>
                    <LineColumns
                      units={linePreview.units}
                      segments={segments}
                      windowStart={start}
                      windowSeconds={span}
                      numbers={layers.numbers}
                      currentKey={lineLitAt(time)}
                      selectedKey={selectedLineKey}
                    />
                    {layers.pauses && <SourcePauses units={linePreview.units} segments={segments} windowStart={start} windowSeconds={span} />}
                    </>
                  )
                : undefined
            }
            // Under the waveform, the original's words, a phrase per stretch between two of its speaker's pauses.
            sourceRow={
              linePreview && !hearingDub && !awaitingScript
                ? ({ start, span, time, layers }) => (
                    <SourceLineLane units={linePreview.units} segments={segments} windowStart={start} windowSeconds={span} currentKey={lineLitAt(time)} />
                  )
                : undefined
            }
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
              // Beside the cues it opens under the line itself, not here as well.
              linePreview && !hearingDub && !awaitingScript && !(reviewMode === 'table' && selectedLine && paginatedSegments.some((seg) => String(seg.id) === String(selectedLine.cueIds[selectedLine.cueIds.length - 1]))) ? (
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
              translationStyleName={promptStyleName(promptPresetId || DEFAULT_PROMPT_PRESET_ID, targetLanguage)}
              translationSummary={translationSummary}
              translationReady={translationReady}
              styleNote={styleNote}
              onOpenStyle={openStyle}
              {...fitToVoice}
              onOpenThreeStepNotes={() => setThreeStepWindow('notes')}
              onTranslate={async (mode) => {
                const options = translationModeOptions(mode);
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
              video={
                // The video, small, on the transcript's clock: only a project that has one.
                reviewVideo.video ? (
                  <ReviewVideoDock
                    compact
                    onPlaybackRateChange={onPlaybackRateChange}
                    video={reviewVideo.video}
                    currentTime={sourceClockTime}
                    isPlaying={isPlaying}
                    getLiveTime={getSourceLiveTime}
                    playbackRate={playbackRate}
                    duration={duration || activeJob?.audioBuffer?.duration || 0}
                    lines={segments.map(
                      (seg): ReviewDockLine => ({
                        id: String(seg.id),
                        start: seg.startTime,
                        end: seg.endTime,
                        text: seg.textSource || seg.originalText || '',
                        source: '',
                      })
                    )}
                    onSeek={seekSource}
                    onTogglePlay={onTogglePlay}
                    loop={reviewLoop}
                    onReviewMute={onReviewMute}
                    onLoopChange={setReviewLoop}
                    onReplace={() => reviewVideo.pick()}
                  />
                ) : undefined
              }
            />
          </>
          ) : (
          /* Workspace: cue editor and review panel share one height, so neither leaves a gap */
          <div
            data-player-grid
            className={`grid grid-cols-1 lg:grid-cols-[var(--review-cols)] gap-4 ${reviewFitHeight ? 'flex-1 min-h-0' : 'lg:h-[calc(100vh-7rem)] lg:min-h-[600px]'}`}
            style={
              {
                // The list and one column beside it: the video (Grammar as a tab in it), or without it the Grammar panel.
                '--review-cols': ['minmax(0,1fr)', reviewVideoDocked ? (reviewVideo.video && shownTab === 'video' ? 'clamp(260px,var(--review-width,var(--review-fit,32vw)),var(--review-max,56vw))' : 'clamp(24rem,40vw,52rem)') : null, sidePanelOpen && !reviewVideoDocked ? 'clamp(22rem,22vw,28rem)' : null]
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

                {/* In what the row has left, shorter where that is little: coming and going, they never wrap it */}
                <div className="@container flex-[1_1_0] min-w-0 h-8 flex items-center gap-2 overflow-hidden">
                {/* Cues holding other cues' words: the count goes to the first, Spread all spreads every one. */}
                {reviewMode !== 'qa' && spreadAllProgress && (
                  <div className="flex items-center">
                    <div className="h-8 pl-2.5 pr-3 flex items-center gap-2 rounded-l-xl border border-amber-700/70 bg-amber-950/60 text-xs font-medium text-amber-300 whitespace-nowrap">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span className="tabular-nums"><span className="hidden @min-[21rem]:inline">Spreading </span>{Math.min(spreadAllProgress.done + 1, spreadAllProgress.total)} of {spreadAllProgress.total}</span>
                      <span className="hidden @min-[21rem]:block w-20 h-1 rounded-full bg-amber-950 overflow-hidden">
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
                      {stuckRuns.size} <span className="hidden @min-[22rem]:inline">{stuckRuns.size === 1 ? "cue holds" : "cues hold"} other cues' words</span>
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
                    <span className="tabular-nums"><span className="hidden @min-[11rem]:inline">Marking </span>{pauseMarking.size} · Stop</span>
                  </button>
                )}
                </div>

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
                      <ScriptCheckButton
                        unchecked={uncheckedIds.size}
                        picked={selectedCues.size}
                        shown={filteredSegments.length}
                        total={checkable.length}
                        pauses={codePauses}
                        language={targetLanguage}
                        busy={Boolean(scriptPanel?.running)}
                        onStart={startScriptCheck}
                        onShow={showScriptPanel}
                      />

                      {/* Fit: how each line fits its time, on the lines themselves, only while this is on. */}
                      <div className="group relative">
                        <button type="button" aria-pressed={reviewFitShown} aria-label="Fit" onClick={toggleReviewFit} className={toolIcon(reviewFitShown)}>
                          {reviewFitShown && fitPending && syncPreview.loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Timer className="w-4 h-4" />}
                        </button>
                        <ToolTip title={reviewFitShown ? 'Hide fit' : 'Show fit'} detail="Red: too long · Amber: just fits · Blue: ends early" />
                      </div>

                      {/* Tags: under its button, as Check grammar's choices open; it stays put and closes on a click outside or Esc. */}
                      {paceView && (
                        <div ref={tagsBox} className="relative">
                          <TagsButton on={paceView.on} open={tagsOpen} onOpen={() => setTagsOpen(!tagsOpen)} />
                          {tagsOpen && (
                            <div
                              role="dialog"
                              aria-label="Tags"
                              className="absolute right-0 top-10 z-40 w-[min(34rem,calc(100vw-2rem))] h-[min(70vh,640px)] rounded-xl border border-slate-700 bg-slate-950 shadow-2xl overflow-hidden"
                            >
                              <TagsPanel
                              status={tagsOff ? <span className="text-amber-300/90">Off: the voice reads the plain script</span> : <>{voiceExpression === 'natural' ? 'Natural' : 'no Natural'}{paceView.on ? ' · pace on' : ''}</>}
                              onClose={() => setTagsOpen(false)}
                            >
                              <TagsWindowBody
                                fill
                                pace={paceView}
                                segments={segments}
                                deliveryOf={expressionOfLine ? (seg) => expressionOfLine(seg)?.text ?? null : undefined}
                                oldDeliveryOf={oldExpressionOfLine ? (seg) => oldExpressionOfLine(seg)?.text ?? null : undefined}
                                natural={voiceExpression === 'natural' && Boolean(expressionPrep)}
                                onNatural={takesCues && onVoiceExpressionChange && !isSyncing ? () => onVoiceExpressionChange('natural') : undefined}
                                prep={isSyncing ? null : expressionPrep}
                                mineOf={expressionOfLine ? (seg) => Boolean(expressionOfLine(seg)?.mine) : undefined}
                                onLineChange={onExpressionLineChange && !isSyncing ? onExpressionLineChange : undefined}
                                takesTags={takesCues}
                                expression={
                                  onVoiceExpressionChange
                                    ? { value: voiceExpression, onChange: isSyncing ? undefined : onVoiceExpressionChange, cartesia: voiceEngine === 'cartesia', notTagged }
                                    : undefined
                                }
                                tagsOff={tagsOff}
                                onTagsOff={onTagsOffChange && !isSyncing ? onTagsOffChange : undefined}
                                openId={openCueId}
                                onPick={(seg) => {
                                  setOpenCueId(String(seg.id));
                                  onSeek(seg.startTime);
                                  requestAnimationFrame(() => scrollWithin(document.getElementById(`cue-card-${seg.id}`), 'center', true));
                                }}
                              />
                            </TagsPanel>
                            </div>
                          )}
                        </div>
                      )}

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
                                    }.${realLines ? ` ${realLines} of ${linePreview.units.length} lines need no estimate: they are as long as the voice read them.` : ''}`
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
              <div
                ref={scriptScrollRef}
                onScroll={noteReviewScroll}
                onWheel={reviewTouched}
                onPointerDown={reviewTouched}
                onKeyDown={reviewTouched}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar"
              >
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
              scriptCheck={scriptCheck}
              doubts={activeJob.translationDoubts}
              onUpdateSegment={onUpdateSegment}
              onUpdateLines={handleUpdateLines}
              onCheckScript={showScriptPanel}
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
              sourceLanguage={activeJob.detectedLanguage || activeJob.sourceLanguage || ''}
              targetLanguage={targetLanguage}
              getSourceText={getSourceText}
              getTargetText={getTargetText}
              onUpdateLines={handleUpdateLines}
              getFit={reviewFitShown ? fitShownOf : undefined}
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
                // With Fit on, how the line fits its time is the small dot after its last word, nothing more.
                const fit = fitShownOf(seg, tgtText);
                // The cue's own number, so a filtered list still names cues as everywhere else.
                const cueNumber = (cueIndexById.get(String(seg.id)) ?? (currentPage - 1) * itemsPerPage + index) + 1;

                // The row being worked on shows its counts, fit and wording buttons; the rest stay quiet.
                const isOpen = openCueId === String(seg.id);
                const showDetail = isOpen || reviewDetailed;
                // Changed by an AI app and not undone (Mock A): a blue edge and an AI mark with the old words.
                const aiMark = aiMarks.get(String(seg.id));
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
                        {speakerChangeByCue.has(String(seg.id)) && <OldVoiceMark from={speakerChangeByCue.get(String(seg.id))!.from} />}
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
                    {doubtByCue.get(String(seg.id)) && (
                      <MeaningDoubt
                        doubt={doubtByCue.get(String(seg.id))!}
                        onDismiss={onUpdateJobFields ? () => dismissDoubt(doubtByCue.get(String(seg.id))!) : undefined}
                      />
                    )}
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
                    {aiMark && !isCueActive && !isOpen ? (
                      <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-indigo-400" />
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
                        <span className="inline-flex items-center max-w-full">
                          <SpeakerPicker
                            value={speakerOf(seg)}
                            speakers={speakers}
                            onChange={(speaker) => onUpdateSegment(seg.id, { speaker })}
                            newSpeaker={nextSpeakerName}
                            chip
                          />
                          {speakerChangeByCue.has(String(seg.id)) && <OldVoiceMark from={speakerChangeByCue.get(String(seg.id))!.from} />}
                        </span>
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
                        {aiMark && (
                          <span
                            className="ml-1 inline-block rounded-full bg-indigo-500/25 px-1.5 text-[9.5px] font-bold leading-[15px] text-indigo-200 align-middle"
                            title={`Changed by ${aiMark.client}. Before: ${aiMark.before || '(empty)'}`}
                          >
                            AI
                          </span>
                        )}
                        {scriptOpenIds.has(String(seg.id)) && (
                          <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-rose-400 align-middle" title="Something to look at in the Meaning and flow panel" />
                        )}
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
                    {/* No box around the words, not even while typing (2026-12-25); a cut or placed pill sits at the line's end (Mock A, 2026-11-27) */}
                    <div className={`relative min-w-0 ${cuesStacked ? 'col-start-2 row-start-2' : 'col-span-2 md:col-span-1'}`} data-review-text>
                      <div className="flex items-start gap-3">
                        <div className="flex-1 min-w-0" title={fit?.words}>
                          <PhoneticSmartTextarea
                            showQuickSymbols={false}
                            value={tgtText}
                            dot={fit ? FIT_DOT[fit.tone] : undefined}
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
                            quiet="plain"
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
                        {/* Commas only the voice gets, on the open line only (2026-12-30). */}
                        {(isOpen || commaLineId === String(seg.id)) && (() => {
                          const commas = commasOfCue(seg);
                          return commas && (
                            <span className="shrink-0 flex items-center" style={{ height: lineBox }}>
                              <VoiceCommasChip {...commas} open={commaLineId === String(seg.id)} onOpenChange={(open) => setCommaLineId(open ? String(seg.id) : null)} onChange={(at) => setCueCommas(seg, at, commas.auto)} />
                            </span>
                          );
                        })()}
                        {lineFit && hasSyncFitPills(lineFit) && (
                          <span className="shrink-0 flex items-center" style={{ height: lineBox }}>
                            <SyncFitPills unit={lineFit.unit} cuesLabel={lineFit.cuesLabel} placed={lineFit.placed} onResetTrim={lineFit.onResetTrim} />
                          </span>
                        )}
                        {/* Its tags, in a window of their own: a click on the line only types, and the row never grows (2026-12-25). */}
                        {expressionOfLine && onExpressionLineChange && tgtText.trim() && (
                          <span className="shrink-0 flex items-center" style={{ height: lineBox }}>
                            <LineTagsButton
                              shown={isOpen}
                              open={tagLineId === String(seg.id)}
                              onOpenChange={(open) => setTagLineId(open ? String(seg.id) : null)}
                              segment={seg}
                              text={tgtText}
                              entry={expressionOfLine(seg)}
                              old={oldExpressionOfLine?.(seg) ?? null}
                              heard={heardOfLine?.(seg) ?? null}
                              listening={expressionPrep?.state === 'listening'}
                              takesTags={takesCues}
                              onChange={(tagged) => onExpressionLineChange(seg, tagged)}
                              onReset={onExpressionLineReset ? () => onExpressionLineReset(seg) : undefined}
                              onHear={onHearLine ? () => onHearLine(seg) : undefined}
                              hearing={hearingLine?.id === String(seg.id) && !hearingLine.error}
                              hearError={hearingLine?.id === String(seg.id) ? hearingLine.error ?? null : null}
                              playing={isCuePlaying}
                              onPlayOriginal={() => {
                                setPlayingSegmentId(seg.id);
                                onPlaySegmentSolo(seg);
                                setTimeout(() => setPlayingSegmentId(null), seg.duration * 1000 + 500);
                              }}
                              expression={voiceExpression}
                              onExpressionChange={takesCues && onVoiceExpressionChange && !isSyncing ? onVoiceExpressionChange : undefined}
                              tagsOff={tagsOff}
                            />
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
                      {/* A line still being heard says so in its tags button, in the room that has: a row of its own moved every line below. */}
                      {(() => {
                        if (linePreview)
                          return lineFit ? <SyncFitStrip {...lineFit} pillsBeside /> : null;
                        // Until the line fit is worked out, each cue is judged on its own.
                        const { cps: lineCps, ...line } = reviewLineOf(seg, tgtText, srcText);
                        // Edit it myself edits the line where it is, in its own words: no box opens under it.
                        const fix = { ...reviewFixes.controlsFor(line), onEdit: () => focusCueText(seg.id, 'end') };
                        // A guess by the cue alone would come up under the lines and go a moment later, once the real fit is in.
                        if (fitPending && fix.state.kind === 'idle') return null;
                        const flagged = reviewFitShown && (line.status === 'long' || line.status === 'short');
                        if (!flagged && fix.state.kind === 'idle')
                          return isOpen || reviewDetailed ? <WordingButtons unit={line} onSuggest={fix.onSuggest} icons className={isOpen ? 'mt-1.5' : hoverWordings} /> : null;
                        return showDetail || fix.state.kind !== 'idle' ? <LineFixControls unit={line} cps={lineCps} {...fix} icons /> : null;
                      })()}
                    </div>
                  </div>
                  </React.Fragment>
                );
              })}

              {renderPaginationControls('px-3')}
              <div aria-hidden="true" className={LIST_END_ROOM} />
            </div>
          )}

                </div>
              </div>

              {/* What comes and goes by itself lies over the list's last rows, so no row moves under the pointer (2026-12-31) */}
              <ListNotes>
                {/* A translation running from Review: how far it is, and Cancel. The lines change only once it finishes. */}
                {isTranslatingLanguage && (
                  <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-slate-900 border border-indigo-500/40 rounded-2xl px-3 py-2 text-[13px]">
                    <RefreshCw className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
                    <span className="text-slate-100 flex-1" title="Your lines stay as they are until it finishes.">
                      {translationProgress?.step === 'check' ? 'Checking' : 'Translating'}
                      {(() => {
                        const fraction = translationFraction(translationProgress);
                        return fraction ? <span className="text-slate-400 tabular-nums"> {Math.round(fraction * 100)}%</span> : '…';
                      })()}
                    </span>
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
                    {/* As tall from the first batch to the last, whatever is in it */}
                    {translationProgress?.preview && <div className="basis-full [&_p]:h-24"><FastTranslationPreview text={translationProgress.preview} /></div>}
                  </div>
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
                  >
                    {/* The same ticked cues' tags, at once: only while tags are on and can be changed. */}
                    {expressionOfLine && onExpressionLineChange && !tagsOff && !isSyncing && (
                      <BulkTagBar
                        lines={segments
                          .filter((seg) => selectedCues.has(String(seg.id)) && getTargetText(seg).trim())
                          .map((seg) => {
                            const entry = expressionOfLine(seg);
                            return { segment: seg, text: entry?.text ?? getTargetText(seg).trim(), mine: Boolean(entry?.mine) };
                          })}
                        onSet={onExpressionLineChange}
                        onReset={onExpressionLineReset}
                      />
                    )}
                  </CueSelectionBar>
                )}

                <CueEditToast editing={cueEditing} cueNumber={(id) => (cueIndexById.get(String(id)) ?? 0) + 1} className="static!" />
              </ListNotes>
              {/*
                The list's end: what it shows, Top and Bottom, and Continue. Continuing only
                moves on to the Dub step. Dubbing spends ElevenLabs credits, so it starts
                there once the voice is set. A dub can still be run with QA issues
                outstanding, but not without being told.
              */}
              <div className="flex items-center gap-x-3 px-4 py-2.5 border-t border-edge text-[12.5px] text-slate-400 whitespace-nowrap">
                <span className="tabular-nums min-w-0 truncate">
                  {reviewMode === 'qa' || filteredSegments.length === segments.length
                    ? `${segments.length} cues`
                    : `Showing ${filteredSegments.length} of ${segments.length} cues${
                        linePreview
                          ? ` (${new Set(filteredSegments.map((seg) => unitOfCue.get(String(seg.id))?.key ?? String(seg.id))).size} lines)`
                          : ''
                      }`}
                </span>
                <span className="hidden sm:flex shrink-0 items-center gap-3">
                  <button type="button" onClick={scrollToTop} className="flex items-center gap-1 hover:text-slate-200 cursor-default">
                    <ChevronsUp className="w-3.5 h-3.5" /> Top
                  </button>
                  <button type="button" onClick={scrollToBottom} className="flex items-center gap-1 hover:text-slate-200 cursor-default">
                    <ChevronsDown className="w-3.5 h-3.5" /> Bottom
                  </button>
                </span>
                {/* Expression's tags being heard, or just ready: here, not in the app bar, which has no room on a laptop. */}
                {/* What the row has left, and never less than the chip at its shortest: it comes and goes in there */}
                <span className={`@container flex-[1_1_0] ${tagsOff ? 'min-w-0' : 'min-w-[8rem]'} flex items-center gap-2`}>
                {expressionPrep && <ExpressionPrepChip view={expressionPrep} />}
                {/* Lines given to another speaker since the dub: retake just them in the new voice. */}
                {onRetakeSpeakerLines && (
                  <SpeakerChangeChip
                    retakeLines={speakerRetakePlan.retakeLines}
                    noVoice={speakerRetakePlan.noVoice}
                    syncLines={speakerRetakePlan.syncLines}
                    credits={speakerRetakePlan.credits}
                    running={speakerRetake}
                    busy={Boolean(isSyncing || syncTakesBusy)}
                    onRetake={() => onRetakeSpeakerLines(speakerRetakePlan.keys)}
                    onStop={() => onStopSpeakerRetake?.()}
                    onPickVoice={(speaker) => {
                      setCastPickFor(speaker);
                      setIsVoicePickerOpen(true);
                    }}
                  />
                )}
                </span>
                {qaBlockingCount > 0 && (
                  <span className="min-w-0 truncate text-rose-300" title={`${qaBlockingCount} blocking ${qaBlockingCount === 1 ? 'issue' : 'issues'} open. You can still dub.`}>
                    {`${qaBlockingCount} blocking ${qaBlockingCount === 1 ? 'issue' : 'issues'} open. You can still dub.`}
                  </span>
                )}
                <span className="shrink-0 flex items-center gap-3">
                  {/* Before the first dub: who has no voice yet, opening the Cast window; or speakers sharing one, opening the Dub settings, where the cast is. */}
                  {!isSyncing && !hasSyncReport && voiceWarn && (
                    <button
                      type="button"
                      onClick={() => (voicesWaiting.length ? openCastWindow(voicesWaiting[0]) : setDubSettingsOpen(true))}
                      title={voiceWarn}
                      className="flex items-center gap-1 px-1 py-0.5 rounded-md text-[11.5px] text-amber-400 hover:text-amber-200 hover:bg-amber-400/10 cursor-default"
                    >
                      <AlertTriangle className="w-3 h-3" /> {voicesWaiting.length ? 'No voice yet' : 'Same voice'}
                    </button>
                  )}
                  {/* Before the first dub: the settings, then Dub & sync, which starts the dub. Once dubbed, or while dubbing: on to the Dub step. */}
                  {!isSyncing && !hasSyncReport && dubSettingsButton}
                  <button
                    type="button"
                    onClick={() => {
                      // The dub opens the Dub step itself, once every speaker has a voice.
                      if (!isSyncing && !hasSyncReport) return void startDub();
                      setStepOverride(3);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    disabled={activeJob.segments.length === 0 || openUpTo < 3 || (!isSyncing && !hasSyncReport && (Boolean(dubBlockedReason) || autoFitting || pickingVoices))}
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
                              voiceWarn,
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
                        {/* As wide while it checks as before: the settings beside it stay under the pointer */}
                        <StableLabel at={pickingVoices ? 1 : autoFitting ? 2 : 0} className="gap-2">
                          {[
                            <React.Fragment key="go">{activeJob.syncInterrupted ? <RefreshCw className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />} {activeJob.syncInterrupted ? 'Resume dub' : 'Dub & sync'}</React.Fragment>,
                            <React.Fragment key="voices"><RefreshCw className="w-4 h-4 animate-spin" /> Checking voices</React.Fragment>,
                            <React.Fragment key="lines"><RefreshCw className="w-4 h-4 animate-spin" /> Checking lines</React.Fragment>,
                          ]}
                        </StableLabel>
                      </>
                    )}
                  </button>
                </span>
              </div>
            </section>

            {/* The right column. With the video docked, Grammar is a tab in its column (Mock C of
                docs/tags-panel-placement-mocks.html): the video stays as a short strip over it, the list keeps its width.
                Without it, Grammar sits beside the list. Tags opens under its own button instead (2026-12-20). */}
            {(() => {
              const grammarAside = grammar && (
                  <aside aria-label="Grammar" className="relative flex-1 flex flex-col min-h-[28rem] lg:min-h-0 bg-slate-900/90 border border-edge rounded-2xl overflow-clip">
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
              );
              const scriptAside = scriptPanel && (
                <aside aria-label="Meaning and flow" className="relative flex-1 flex flex-col min-h-[28rem] lg:min-h-0 bg-slate-900/90 border border-edge rounded-2xl overflow-clip">
                  <ScriptCheckPanel
                    running={scriptPanel.running}
                    error={scriptPanel.error}
                    findings={scriptFindings}
                    handled={scriptPanel.handled}
                    unchecked={uncheckedIds.size}
                    total={checkable.length}
                    textOf={(id) => {
                      const seg = segments.find((s) => String(s.id) === id);
                      return seg ? getTargetText(seg) : null;
                    }}
                    cueLabel={(id) => `#${String((cueIndexById.get(id) ?? 0) + 1).padStart(2, '0')}`}
                    fontSize={Math.max(13, reviewFontPx - 2)}
                    onAccept={acceptFindings}
                    onDismiss={dismissFinding}
                    onUndo={undoFinding}
                    onJump={(id) => {
                      const seg = segments.find((s) => String(s.id) === id);
                      if (seg) handleJumpToCue(seg);
                    }}
                    onCheck={() => startScriptCheck('unchecked')}
                    onStop={stopScriptCheck}
                    onClose={closeScriptPanel}
                  />
                </aside>
              );
              if (!reviewVideoDocked) {
                // One column: the panel opened last.
                return (sideTab === 'script' ? scriptAside || grammarAside : grammarAside || scriptAside) || null;
              }
              const tab = (id: 'video' | 'grammar' | 'script', label: React.ReactNode, title: string) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={shownTab === id}
                  onClick={() => setSideTab(id)}
                  title={title}
                  className={`h-7 px-3 inline-flex items-center gap-1.5 rounded-lg text-[12px] cursor-default ${
                    shownTab === id ? 'bg-slate-800 text-slate-100 font-semibold shadow-[inset_0_-2px_0_#6366f1]' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`}
                >
                  {label}
                </button>
              );
              return (
                <div className="flex flex-col gap-2 min-h-[24rem] lg:min-h-0">
                  {sideTabs && (
                    <div role="tablist" aria-label="Beside the list" className="shrink-0 flex items-center gap-1 px-1">
                      {tab('video', <><Film className="w-3.5 h-3.5" /> Video</>, 'The video, full size')}
                      {grammar &&
                        tab(
                          'grammar',
                          <>
                            Grammar
                            {/* The count's room, whatever is in it: the tab beside it stays put */}
                            <span className="min-w-[18px] h-[18px] flex items-center justify-center">
                            {grammar.running ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              grammarOpenIds.size > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-200 text-[10.5px] font-semibold tabular-nums flex items-center justify-center">{grammarOpenIds.size}</span>
                              )
                            )}
                            </span>
                          </>,
                          'Grammar fixes, with the video small above'
                        )}
                      {scriptPanel &&
                        tab(
                          'script',
                          <>
                            Meaning
                            {/* The count's room, whatever is in it: the tab beside it stays put */}
                            <span className="min-w-[18px] h-[18px] flex items-center justify-center">
                            {scriptPanel.running ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              scriptFindings.length > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500/20 text-amber-200 text-[10.5px] font-semibold tabular-nums flex items-center justify-center">{scriptFindings.length}</span>
                              )
                            )}
                            </span>
                          </>,
                          'Meaning, flow and pauses, with the video small above'
                        )}
                    </div>
                  )}
                  <ReviewVideoDock
                    mini={shownTab !== 'video'}
                    className={shownTab !== 'video' ? 'shrink-0' : 'flex-1'}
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
                    onReviewMute={onReviewMute}
                    onLoopChange={setReviewLoop}
                    onPlaybackRateChange={onPlaybackRateChange}
                    track={hasDubAudio ? { dub: hearingDub, onChange: (dub) => switchTrack(dub ? 'synth' : 'source', { play: isPlaying }) } : null}
                    onHide={() => dockReviewVideo(false)}
                    onReplace={() => reviewVideo.pick()}
                    onAdd={() => reviewVideo.pick()}
                    onDropFile={reviewVideo.add}
                  />
                  {shownTab === 'grammar' && grammarAside}
                  {shownTab === 'script' && scriptAside}
                </div>
              );
            })()}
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
        // V1 in pieces: the timeline is as long as they are, or as the dub's last word when that is later.
        const runs = activeJob.videoRuns ?? null;
        const timelineLength = Math.max(
          runs ? Math.max(runsEnd(runs), ...(report?.units ?? []).map((u) => u.placedEnd ?? 0)) : sourceLength || syncedLength,
          syncAudio?.timelineEnd ?? 0
        );
        nestLimit.current = timelineLength;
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
        // Auto-fix (services/autoDirector.ts): what it did on this dub, or the offer to run it once.
        const autoFixProblems = report ? report.units.filter((unit) => lineBadness(unit, report) > 0.005).length : 0;
        const lineNumbersOf = (cueIds: (string | number)[]) =>
          cueIds.map((id) => segments.findIndex((seg) => String(seg.id) === String(id)) + 1).filter((n) => n > 0);
        const autoFixProps: Omit<AutoDirectorPanelProps, 'onDismiss'> | null = report ? {
          outcome: autoFix?.outcome ?? null,
          undone: autoFix?.undone,
          working: autoFixWorking,
          problems: autoFixProblems,
          canUndo: autoFixCanUndo,
          canPutBack: (key) => autoFixCanPutBack?.(key) ?? false,
          lineNumbers: lineNumbersOf,
          onRun: () => onAutoFixRun?.(autoFixLimitsOf(syncOptions, fitTranslationToVoice)),
          onUndo: () => onAutoFixUndo?.(),
          onPutBack: (key) => onAutoFixPutBack?.(key),
          onGoTo: (cueIds) => {
            const seg = segments.find((s) => String(s.id) === String(cueIds[0]));
            if (seg) handleJumpToCue(seg);
          },
          retakeOffer: autoFixRetakeOffer?.(autoRetakeLimitsOf(syncOptions)) ?? null,
          retake: autoFix?.retake ?? null,
          retakeLine: autoFix?.retake?.current ? lineNumbersOf(report.units.find((u) => u.key === autoFix.retake!.current)?.cueIds ?? []).join('–') : undefined,
          onRetake: onAutoFixRetake ? () => onAutoFixRetake(autoFixLimitsOf(syncOptions, fitTranslationToVoice), autoRetakeLimitsOf(syncOptions)) : undefined,
          onStopRetake: onAutoFixStopRetake,
        } : null;
        // Auto-fix is a button, never a card (Mock A, 2026-12-17): in Edit timing's Edit group only (2026-12-19).
        const autoFixButton = onAutoFixRun && autoFixProps ? <AutoFixButton {...autoFixProps} /> : null;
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
        const editedLineCount = Object.entries(activeJob.syncEdits || {}).filter(([key, edit]) => !isClip(key) && !isAutoEdit(edit)).length;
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

        /** Who says a line being retaken, to change in the retake window's title; null for a line whose cues are said by different speakers, changed cue by cue on Review. */
        const takeSpeakerPick = (unit: SyncUnitReport) => {
          const now = lineSpeakerNow(segments, unit.cueIds);
          if (!now) return null;
          const voiceId = activeJob.cast?.[now]?.voiceId;
          const inDub = Boolean(syncBankNow?.lines.some((l) => (l.speaker || 'Speaker') === now));
          return {
            value: now,
            speakers,
            newSpeaker: nextSpeakerName,
            onChange: (speaker: string) => assignSpeaker(new Set(unit.cueIds.map(String)), speaker),
            voiceName: voiceId
              ? availableVoices.find((v) => v.voice_id === voiceId)?.name || 'their voice'
              : canVoiceAs(now, activeJob.cast, syncBankNow)
                ? 'main voice'
                : null,
            // A speaker already in the dub keeps their voice for every line: that is changed in Voice and delivery.
            canPickVoice: !inDub && Boolean(onCastChange),
          };
        };
        const pickTakeVoice = (unit: SyncUnitReport) => {
          const now = lineSpeakerNow(segments, unit.cueIds);
          if (!now) return;
          setCastPickFor(now);
          setIsVoicePickerOpen(true);
        };

        /** A synced line's takes, voiced and picked from at once (TakesPanel). */
        const takesBank = activeJob.syncBank;
        const takesBase = activeJob.syncBaseReport;
        const renderTakes =
          onVoiceSyncTakes && onUseSyncTake && takesBank && takesBase
            ? (
                unit: SyncUnitReport,
                close: () => void,
                initialPhrase: { from: number; to: number } | null,
                inWindow: { onDirtyChange: (dirty: boolean) => void; copy?: string | null; parts?: string[] | null }
              ) => {
                const line = takesBank.lines.find((l) => l.key === unit.key);
                const n = takesBase.units.findIndex((u) => u.key === unit.key);
                if (!line || n === -1) {
                  return <p className="text-[12px] text-slate-400">This line has no take in the dub. Sync again to voice it.</p>;
                }
                // An Alt + drag copy retaken on its own: the take it plays is the one in the dub here, and a take used goes on it alone.
                const copyPart = inWindow.copy ? activeJob.syncEdits?.[unit.key]?.parts.find((part) => part.copy && part.id === inWindow.copy) ?? null : null;
                const listed = takesOf(activeJob.syncTakes, line, takesBase.units[n]);
                const lineTakes = copyPart?.audio ? { ...listed, active: listed.takes.find((t) => t.bankStart === copyPart.audio!.bankStart)?.id ?? '' } : listed;
                const playedLine = copyPart ? partLine(line, copyPart) : line;
                const changedVoice = changedVoiceOf?.(line.speaker, line.key);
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
                  j === null ? null : { number: takesBase.units[j].index + 1, text: takesBase.units[j].text };
                return (
                  <TakesPanel
                    key={`${activeJob.id}:${unit.key}:${copyPart?.id ?? ''}`}
                    unit={unit}
                    initialPhrase={initialPhrase}
                    parts={copyPart ? undefined : linePartsOf(partsOf(activeJob.syncEdits, line, takesBank.sampleRate))}
                    openOn={inWindow.parts}
                    // The line's number as the line card, the dub lane and the Dub player show it, not its first cue's (2026-12-12).
                    lineNumber={unit.index + 1}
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
                    newSpeaker={newSpeakerOf(unit.key)}
                    onPickVoice={() => pickTakeVoice(unit)}
                    scriptText={
                      syncPendingLines.includes(unit.key) && syncPendingWords.includes(unit.key) ? lineTextNow(segments, unit.cueIds) || null : null
                    }
                    onVoice={(options) => onVoiceSyncTakes(unit, options)}
                    onSuggestWording={suggestTakeWording(unit)}
                    onUse={(takeId) => {
                      onUseSyncTake(unit.key, takeId, copyPart?.id);
                      // In the retake window, using a take is the end of it: the take is in the timeline.
                      close();
                    }}
                    onClearTakes={onClearSyncTakes && (() => onClearSyncTakes(unit.key))}
                    onListenInDub={() => listenHere(Math.max(0, unit.srcStart - 0.6))}
                    onDirtyChange={inWindow.onDirtyChange}
                    canPlaceLikeSync={Boolean(takesBase.join?.chunkSync)}
                    voiceTags={takesVoiceTags}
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
            onOpenVoiceChanger={report ? onOpenVoiceChanger : undefined}
            openRequest={syncSettingsRequest + cardSettingsRequest}
            speakers={speakerNamesForSync}
            fitSource={fitSource}
            subtitles={
              report && syncedCues && syncedCues.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    showExport('srt', { only: true });
                    showExport('cues');
                  }}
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
              saveRequest,
              onSaveShown: () => showExport('audio', { only: true }),
              extras: (
                <>
                <button
                  type="button"
                  onClick={() => showExport('davinci', { only: true })}
                  disabled={isSyncing}
                  aria-haspopup="dialog"
                  title="Export for DaVinci Resolve: a timeline with each line in place, the dub and the subtitles. Works in the free version."
                  className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 whitespace-nowrap transition-colors disabled:opacity-40 cursor-default"
                >
                  <FileOutput className="w-3.5 h-3.5" /> <span className="@max-[800px]:sr-only">DaVinci</span>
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
                <button
                  type="button"
                  onClick={() => setCheckOpen(true)}
                  disabled={isSyncing}
                  aria-haspopup="dialog"
                  title="Check the dub: every line with the original beside it, the video playing the dub"
                  className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12.5px] font-medium text-slate-200 hover:text-white hover:bg-slate-800 whitespace-nowrap transition-colors disabled:opacity-40 cursor-default"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" /> Check
                </button>
                </>
              ),
            })
          : null;

        // The review video floats over the page, so it stays in view wherever the page is scrolled.
        const reviewClock = { currentTime: sourceClockTime, isPlaying, getLiveTime: getSourceLiveTime, playbackRate };
        const prevCue = () => activeCueIndex > 0 && seekSource(segments[activeCueIndex - 1].startTime);
        const nextCue = () => {
          const next = segments.find((s) => s.startTime > sourceClockTime + 0.05);
          if (next) seekSource(next.startTime);
        };
        /** Edit timing is open in the player, in place of the synced lanes. */
        const timingOpen = Boolean(report && editingTiming && activeJob.syncBank && activeJob.syncBaseReport && onSyncEditsChange);
        /** Once synced, the player is the zoomable sync timeline, with the mixer on its lanes and its own transport. */
        const syncedPlayer = Boolean(report) && !timingOpen;
        /** Speed and the review video, on whichever transport the player shows. */
        const speedSelect = (
          <Select
            value={String(playbackRate)}
            onChange={(v) => onPlaybackRateChange(Number(v))}
            ariaLabel="Playback speed"
            size="sm"
            className="w-[4.5rem] font-mono"
            options={[0.75, 1, 1.25, 1.5].map((r) => ({ value: String(r), label: `${r}×` }))}
          />
        );
        const playerExtras = (
          <>
            {speedSelect}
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
            {/* The video is one of the page's panels here (2026-12-26). */}
            {speedSelect}
          </span>
        );
        /** The two faders of the player, as the Mixer's strips: how loud they are heard here; the files stay as they are. */
        const mixStrip = (track: MixerTrack, name: string) => {
          const level = mixerLevels![track];
          const soloed = trackMode === track;
          return {
            key: track,
            name,
            db: level.db,
            min: MIN_DB,
            max: MAX_DB,
            hint: 'How loud you hear it here; no file changes.',
            muted: level.muted,
            soloed,
            heard: !level.muted && (trackMode === 'both' || soloed),
            live: true,
            onDb: (db: number) => onMixerLevelChange?.(track, { db }),
            onMute: () => onMixerLevelChange?.(track, { muted: !level.muted }),
            onSolo: () => switchTrack(soloed ? 'both' : track),
            getPeak: trackPeaks[track],
          };
        };
        const hasMixer = Boolean(mixerLevels && onMixerLevelChange);

        // While Dub & sync runs, and right after it finishes: what it is doing, with no settings.
        if (syncPage.show && !syncPage.done) {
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

        /** Once synced, a quiet button in the dock beside Sync again: what the last sync came to. */
        const syncReport = report && !isSyncing ? (
          <SyncStatusBar
            key={activeJob.id}
            report={report}
            handEdits={editedLineCount}
            presetNow={joinPresetLabel(syncOptions)}
            presetSuggestion={lengthSuggestion}
            onUsePreset={syncWithPreset}
            onGoTo={seekSource}
            mixWarnings={multiSpeaker && activeJob.syncMix ? mixWarnings(activeJob.syncMix) : undefined}
            part="popover"
          />
        ) : null;
        /** Once synced, on the row over the timeline, at its right: Audio edit and Video edit. Undo stays on Ctrl + Z here; the history list lives in Edit timing. */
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
            {/* Auto-fix lives inside Edit timing only, last in its Edit group (user, 2026-12-19): not on the dub page */}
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
              <Pencil className="w-3.5 h-3.5" /> Audio edit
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
        const renderTimingEditor = (extraLanes?: ExtraLane[], onDropVideo?: (files: File[], time: number, track?: number) => void, extraTools?: React.ReactNode, transport?: React.ReactNode, trackView?: { value: TrackView; onChange: (view: TrackView) => void }, videoBridge?: VideoTimelineBridge, onDropTitle?: (id: string, time: number) => void) => {
          if (!report || !activeJob.syncBank || !activeJob.syncBaseReport || !onSyncEditsChange) return null;
          return (
                <SyncEditTimeline
                  key={activeJob.id}
                  copyDesk={copyDesk}
                  onDownloadLine={
                    downloadLine &&
                    ((key) => {
                      const unit = latestJob.current.job?.syncReport?.units.find((u) => u.key === key);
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
                  // Only Video edit shows captions that follow a drag; the feed is not the Dub page's state, so a drag draws only Video edit again (2026-12-11).
                  onDragEdits={videoEditOpen ? dubDrag.set : undefined}
                  onRetry={() => onRetrySyncEditRender?.()}
                  sourceBuffer={activeJob.audioBuffer}
                  runs={runs}
                  total={timelineLength}
                  targetLanguage={targetLanguage}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  getLiveTime={getLiveTime}
                  onSeek={onSeek}
                  played={played}
                  onPlayFrom={(t) => {
                    onSeek(t);
                    if (!isPlaying) onTogglePlay();
                  }}
                  onClose={() => setEditingTiming(false)}
                  onPickLine={extraLanes ? undefined : setTimingPickedKey}
                  extraLanes={extraLanes}
                  onDropVideo={onDropVideo}
                  onDropTitle={onDropTitle}
                  extraTools={extraTools}
                  autoFix={extraLanes ? undefined : autoFixButton}
                  transport={transport}
                  trackView={trackView}
                  videoBridge={videoBridge}
                  lineCard={extraLanes ? undefined : (slot) => {
                    // Edit timing's line bar (Mock B, 2026-12-19): while playing, the line under the playhead; else the line picked on the lanes;
                    // else the one at or after the playhead, so the bar is never empty (as the card was, 2026-12-11).
                    const byTime = report.units.find((u) => u.placedStart !== null && u.placedEnd !== null && currentTime >= u.placedStart && currentTime <= u.placedEnd);
                    const picked = slot.pickedKey ? report.units.find((u) => u.key === slot.pickedKey) : undefined;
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
                    const isPicked = Boolean(picked) && unit === picked;
                    return (
                      <TimingLineCard
                        bar
                        wordless={editPanels.lines}
                        unit={unit}
                        picked={isPicked}
                        label={isPicked ? slot.label : null}
                        hue={isPicked ? slot.hue : slot.idleHue}
                        fields={isPicked ? slot.fields : null}
                        source={cues.length ? cues.map(getSourceText).join(' ') : unit?.sourceText ?? ''}
                        dub={cues.length ? cues.map(getTargetText).join(' ') : unit?.text ?? ''}
                        currentTime={currentTime}
                        isPlaying={isPlaying}
                        onTakes={renderTakes && unit ? () => { setTimingTakesKey(unit.key); setTimingTakesCopy(null); setTimingTakesPhrase(null); setTimingTakesParts(null); } : undefined}
                      />
                    );
                  }}
                  bareBar={!extraLanes}
                  pickRequest={extraLanes ? undefined : linePick}
                  onClipsByLine={extraLanes ? undefined : setClipsByLine}
                  onTracksHeight={extraLanes ? undefined : setTracksHeight}
                  mixer={
                    !extraLanes && hasMixer && editPanels.mixer
                      ? { source: mixStrip('source', 'Original'), synth: mixStrip('synth', `${targetLanguage} dub`), getMain: getMainPeak }
                      : null
                  }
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
                  leadIn={activeJob.leadIn ?? 0}
                  onLeadInChange={onUpdateJobFields && ((seconds) => onUpdateJobFields({ leadIn: seconds > 0.0005 ? Math.round(seconds * 1000) / 1000 : null }))}
                  onSnapChange={onUpdateJobFields && ((on) => onUpdateJobFields({ syncSnapOff: on ? null : true }))}
                  lockedLanes={activeJob.syncLockedLanes}
                  onLockedLanesChange={onUpdateJobFields && ((lanes) => onUpdateJobFields({ syncLockedLanes: lanes.length > 0 ? lanes : null }))}
                  onOpenTakes={
                    renderTakes
                      ? (key, phrase, follow, copy, parts) => {
                          // Following the picked line moves an open window only; it never opens one.
                          if (follow && timingTakesKey === null) return;
                          // Nor does it leave edited words that are not voiced yet.
                          if (follow && ((key === timingTakesKey && (copy ?? null) === timingTakesCopy && parts?.join() === timingTakesParts?.join()) || timingTakesDirty)) return;
                          setTimingTakesKey(key);
                          setTimingTakesCopy(copy ?? null);
                          setTimingTakesPhrase(phrase ?? null);
                          setTimingTakesParts(parts ?? null);
                        }
                      : undefined
                  }
                />
          );
        };

        /** Audio edit's row of panels and what they show, over its timeline. */
        const renderAudioEditTop = () => {
          const dubClock = { currentTime, isPlaying, getLiveTime, playbackRate };
          const page = audioEditHeight ?? 700;
          const height = topHeight(page, editPanels.share, tracksHeight);
          const video = (editPanels.video && !reviewVideoShown) || videoFull.asked ? reviewVideo.video : null;
          return (
            <>
              <AudioEditHeader
                panels={editPanels}
                onChange={changeEditPanels}
                hasVideo={Boolean(reviewVideo.video)}
                videoOut={Boolean(reviewVideo.video) && reviewVideoShown}
                onAddVideo={() => {
                  changeEditPanels({ video: true });
                  reviewVideo.pick();
                }}
                onVideoBack={() => {
                  setReviewVideoShown(false);
                  changeEditPanels({ video: true });
                }}
                hasMixer={hasMixer}
                onDone={() => setEditingTiming(false)}
              />
              {(editPanels.lines || video) && (
                <>
                  <div className="flex min-h-[100px]" style={{ height }}>
                    {editPanels.lines && (
                      <AudioEditLines lines={editLines} language={targetLanguage} pickedKey={timingPickedKey} time={dubClock} onGo={(key) => askLine(key)} onPlay={(key) => askLine(key, true)} />
                    )}
                    {video && (
                      <V1RunsContext.Provider value={runs}>
                        <AudioEditVideo
                          video={video}
                          picture={reviewClock}
                          time={dubClock}
                          lines={editLines}
                          height={height}
                          alone={!editPanels.lines}
                          words={editPanels.words}
                          onWords={(words) => changeEditPanels({ words })}
                          onOut={() => {
                            // The window opens now, inside the click; a browser blocks one opened later.
                            reserveReviewWindow();
                            setReviewVideoShown(true);
                          }}
                          onReplace={() => reviewVideo.pick()}
                          onTogglePlay={onTogglePlay}
                          stageRef={videoFull.stageRef}
                          full={videoFull.full}
                          onFull={() => void videoFull.toggle()}
                        />
                      </V1RunsContext.Provider>
                    )}
                    {editPanels.meters && hasMixer && (
                      <AudioEditMeters
                        meters={(['source', 'synth'] as const).map((track) => ({
                          label: track === 'source' ? 'SRC' : 'Dub',
                          name: track === 'source' ? 'Original' : `${targetLanguage} dub`,
                          on: isPlaying && mixStrip(track, '').heard,
                          getPeak: trackPeaks[track],
                        }))}
                      />
                    )}
                  </div>
                  <AudioEditSplit page={page} top={height} onShare={(share) => changeEditPanels({ share })} />
                </>
              )}
            </>
          );
        };

        return (
        <div className="flex-1 flex flex-col gap-4 animate-in fade-in duration-200">
          {!hasDub && syncReport && <div className="flex justify-end">{syncReport}</div>}
          {report && !isSyncing && autoFitPanel}
          {/* Transport: the lines worth a listen play through it; once synced, the original over the synced dub */}
          {hasDub && (
            <section
              ref={audioEditRef}
              aria-label="Player"
              data-menu-bounds=""
              // Audio edit fills the window and no more (2026-12-26): its own parts scroll, the page does not.
              style={timingOpen && !videoEditOpen && audioEditHeight ? { height: audioEditHeight, flex: 'none' } : undefined}
              // Edit timing (Mock C): the timeline, the line card and the dock as one DaVinci panel, split by dark lines, not cards.
              className={timingOpen && !videoEditOpen ? 'flex-1 bg-slate-900 border border-black/50 rounded-lg flex flex-col overflow-hidden' : 'bg-slate-900/90 border border-edge rounded-2xl px-4 py-3 flex flex-col gap-3'}
            >
              {timingOpen && !videoEditOpen && renderAudioEditTop()}
              {timingOpen && !videoEditOpen && renderTimingEditor(undefined, undefined, undefined, timingTransport)}
              {report && renderTakes && timingTakesUnit && (
                <FloatingWindow
                  title={
                    <TakesTitle
                      unit={timingTakesUnit}
                      lineNumber={timingTakesUnit.index + 1}
                      copy={Boolean(timingTakesCopy)}
                      locked={Boolean(activeJob.syncEdits?.[timingTakesUnit.key]?.locked ?? takesBank?.lines.find((l) => l.key === timingTakesUnit.key)?.locked)}
                      speakerPick={takeSpeakerPick(timingTakesUnit)}
                      onPickVoice={() => pickTakeVoice(timingTakesUnit)}
                    />
                  }
                  // One view: the words open, stability and more takes; dragged to any size, the takes go beside the words when wide. Tags are typed with [ or the Tags button.
                  width={680}
                  storageKey="dhvani.retakeWindow.position"
                  resizable
                  bare
                  confirmClose={timingTakesDirty ? 'Your edited words have not been voiced yet. Close and lose them?' : null}
                  onClose={() => {
                    setTimingTakesKey(null);
                    setTimingTakesDirty(false);
                  }}
                >
                  {renderTakes(timingTakesUnit, () => { setTimingTakesKey(null); setTimingTakesDirty(false); }, timingTakesPhrase, { onDirtyChange: setTimingTakesDirty, copy: timingTakesCopy, parts: timingTakesParts })}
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
                      ? (track) => (track === 'source' ? renderTrackHead('source', 'Original', 'bg-[#7eadbd]') : renderTrackHead('synth', 'Synced', 'bg-[#aaabfb]'))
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
              {!syncedPlayer && !(timingOpen && !videoEditOpen && report) && (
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
              {timingOpen && !videoEditOpen && report ? null : (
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
                <div className={timingOpen && !videoEditOpen ? 'shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-t border-black/50 bg-slate-900' : 'flex flex-wrap items-center gap-2 pt-3 border-t border-edge'}>
                  {syncActions}
                  {syncReport}
                  <span className="flex-1 min-w-[1rem]" />
                  {saveActions}
                </div>
              )}
            </section>
          )}
          {videoEditOpen && timingOpen && reviewVideo.video && (
            <CrashGuard
              name="Video edit"
              size="page"
              resetKey={activeJob.id}
              className="fixed inset-x-0 bottom-0 top-11 z-[45]"
              action={{ label: 'Go to Dub', run: () => setVideoEditOpen(false) }}
            >
            <V1RunsContext.Provider value={runs}>
            <VideoEditWindow
              // Another timeline is another edit: the window starts afresh on it.
              key={`${activeJob.id}:${activeJob.videoTimelines?.current ?? 'main'}`}
              timelines={videoTimelines}
              projectId={activeJob.id}
              copyDesk={copyDesk}
              videoFile={async () => (await getReviewVideo(activeJob.id).catch(() => null)) ?? (activeJob.file && isVideoFile(activeJob.file) ? activeJob.file : null)}
              storyDesk={storyDesk}
              monitor={mixerLevels && onMixerLevelChange && hasDubAudio ? {levels:mixerLevels,set:onMixerLevelChange,solo:trackMode,hear:switchTrack}:undefined}
              aiCopyLook={aiCopyLook}
              onAiCopyLookDone={(requestId, outcome) => {
                settleAiExport(requestId, outcome);
                setAiCopyLook((was) => (was?.requestId === requestId ? null : was));
              }}
              lineTexts={(ids) =>
                ids.flatMap((id) => {
                  const seg = segments.find((s) => String(s.id) === id);
                  return seg ? [{ id, text: getTargetText(seg) }] : [];
                })
              }
              onLineTextChange={(id, text) => {
                const seg = segments.find((s) => String(s.id) === id);
                if (seg) onUpdateSegment(seg.id, { textTarget: text, targetText: text });
              }}
              video={reviewVideo.video}
              aiProject={activeJob}
              inserts={pictureJob?.videoInserts ?? []}
              onInsertsChange={changeInserts}
              videoTracks={pictureJob?.videoTracks}
              onVideoTracksChange={(videoTracks) => onUpdateJobFields?.({ videoTracks })}
              fullscreenBlocked={exportView.kind !== null}
              clock={reviewClock}
              projectName={projectName(activeJob)}
              targetLanguage={targetLanguage}
              captions={videoEditCaptions}
              dubDrag={dubDrag}
              followDubDrag={followDubDrag}
              captionsEdited={Boolean(captionEdit)}
              onCaptionsChange={saveVideoEditCaptions}
              onCaptionsWithDub={(cues) => {
                captionsWithDub.current = cues;
              }}
              onCaptionsReset={() => saveVideoEditCaptions(null)}
              captionsLinked={!activeJob.captionLinkOff}
              onCaptionsLinkedChange={onUpdateJobFields && ((linked) => onUpdateJobFields({ captionLinkOff: linked ? null : true }))}
              captionVoiceOffset={(cue) => voiceOffset(cue, activeJob.syncBank, activeJob.syncEdits)}
              keepCaptionVoice={(before, next, moved) => {
                const bank = activeJob.syncBank;
                if (!bank) return next;
                const anchored = anchorCaptions(before, moved, bank, activeJob.syncEdits);
                return next.map((cue, n) => (!cue.voice && anchored[n]?.voice ? { ...cue, voice: anchored[n].voice } : cue));
              }}
              onCaptionBackOnVoice={(index) => {
                const bank = activeJob.syncBank;
                const cue = videoEditCaptions[index];
                const back = bank && cue ? backOnVoice(cue, bank, activeJob.syncEdits) : null;
                if (back) saveVideoEditCaptions(videoEditCaptions.map((c, n) => (n === index ? back : c)));
              }}
              onUndo={reviewUndo.undo}
              onRedo={reviewUndo.redo}
              captionLimits={{ maxChars: srtOptions.maxCharsPerLine, maxLines: srtOptions.maxLinesPerCue }}
              srtOptions={srtOptions}
              onSrtOptionsChange={changeSrtOptions}
              captionWords={videoEditSaidWords}
              captionStyle={captionStyle}
              onCaptionStyleChange={(style) => onUpdateJobFields?.({ captionStyle: style })}
              captionSaidWords={videoEditSaidWords}
              compSound={compSound}
              wordTiming={{ status: voice.status, retry: voice.retry }}
              onSeek={seekSource}
              onTogglePlay={onTogglePlay}
              total={timelineLength}
              runs={runs}
              // Inside a nested timeline V1 is the one outside: it is cut there.
              onArrangeV1={videoTimelines?.outer ? undefined : onArrangeV1}
              whole={
                !videoTimelines?.outer && onWholeEdit && {
                  project: activeJob,
                  apply: (change, label, captions) =>
                    onWholeEdit((job) => {
                      const { updates, render } = change(job);
                      // Captions cut with the rest, in the same step (as saveVideoEditCaptions keeps them).
                      return captions && !updates.subtitleEdits
                        ? { updates: { ...updates, subtitleEdits: { ...job.subtitleEdits, [captionEditKey]: captionEdit ? { ...captionEdit, cues: captions } : { cues: captions, basis: fingerprint(videoEditAuto.srt) } } }, render }
                        : { updates, render };
                    }, label),
                }
              }
              snap={!activeJob.syncSnapOff}
              leadIn={activeJob.leadIn ?? 0}
              onLeadInChange={(seconds, trim) => onUpdateJobFields?.({ leadIn: seconds > 0.0005 ? Math.round(seconds * 1000) / 1000 : null, ...(trim !== undefined && { videoTrim: trim }) })}
              playbackRate={playbackRate}
              onPlaybackRateChange={onPlaybackRateChange}
              renderTimeline={renderTimingEditor}
              onChangeVoiceOf={onChangeVoiceOf}
              audioTracks={activeJob.syncAudioTracks ?? undefined}
              onAudioTracksChange={(tracks, mix) => onUpdateJobFields?.({ syncAudioTracks: tracks.length > 0 ? tracks : null, ...(mix && { videoMix: mix }) })}
              trackMonitor={syncAudio?.monitor}
              onTrackMonitor={syncAudio?.onMonitor}
              mix={videoMix}
              onMixChange={(mix) => onUpdateJobFields?.({ videoMix: mix })}
              onListenTrack={async (track) => {
                const audio = track === 'dub' ? activeJob.syncedAudioBuffer : track === 'original' ? activeJob.audioBuffer : stripAudio(activeJob, track, (id) => syncAudio?.buffers[id])?.audio;
                return audio ? listenToTrack(audio) : null;
              }}
              onHearRoom={(track, near) => roomOf(activeJob, track, near, (id) => syncAudio?.buffers[id])}
              texts={videoTexts}
              onTextsChange={(texts) => onUpdateJobFields?.({ videoTexts: texts.length > 0 ? texts : null })}
              screenText={activeJob.screenText}
              onScreenTextChange={(screenText) => onUpdateJobFields?.({ screenText })}
              generations={activeJob.videoGenerations}
              onGenerationsChange={(videoGenerations) => onUpdateJobFields?.({ videoGenerations })}
              scriptPairs={scriptPairs}
              script={videoEditScript}
              frame={videoFrame}
              onFrameChange={(frame) => onUpdateJobFields?.({ videoFrame: frame })}
              looks={videoLooks}
              onLooksChange={(looks) => onUpdateJobFields?.({ videoLooks: looks.length > 0 ? looks : null })}
              cutFx={videoCutFx}
              onCutFxChange={(list) => onUpdateJobFields?.({ videoCutFx: list.length > 0 ? list : null })}
              mainTransform={videoTransform}
              mainKeys={videoTransformKeys}
              markers={activeJob.syncMarkers || []}
              onMarkersChange={onUpdateJobFields && ((markers) => onUpdateJobFields({ syncMarkers: markers.length > 0 ? markers : null }))}
              onMainTransformChange={(t, keys) => onUpdateJobFields?.({ videoTransform: isMoved(t) || keys || t.fx?.length || t.fades?.length || t.hdr || t.rendered?.length ? { ...t, ...(keys && { keys }) } : null })}
              media={activeJob.videoMedia ?? []}
              onAddToMedia={onAddToMedia && ((added) => onAddToMedia(activeJob.id, added))}
              onLeft={(text) => {
                if (toastTimer.current) clearTimeout(toastTimer.current);
                setToastUndo(null);
                setExportSuccessMessage(text);
                toastTimer.current = setTimeout(() => setExportSuccessMessage(null), 12000);
              }}
              onMediaChange={(items) => onUpdateJobFields?.({ videoMedia: items.length > 0 ? items : null })}
              saveState={!syncEditStatus || syncEditStatus.state === 'ready' ? 'saved' : syncEditStatus.state === 'error' ? 'error' : 'saving'}
              saveMessage={syncEditStatus?.message}
              onRetrySave={onRetrySyncEditRender}
              saveNotice={syncEditStatus?.notice}
              trim={activeJob.videoTrim ?? null}
              onTrimChange={(videoTrim) => onUpdateJobFields?.({ videoTrim })}
              renderExport={(info) => {
                if (!reviewVideo.video) return null;
                /** What the picture is made of, for the Export window and for an AI app's frames. */
                const picture = {
                  // The file itself: its address may be that of the light copy that stands in for it (services/playFile.ts).
                  loadVideo: async () => reviewVideo.video!.file ?? (await fetch(reviewVideo.video!.url)).blob(),
                  videoName: reviewVideo.video.name,
                  videoUrl: reviewVideo.video.url,
                  inserts: activeJob.videoInserts,
                  videoTracks: activeJob.videoTracks,
                  insertLimit: info.insertLimit,
                  captions: info.captions,
                  words: videoEditSaidWords,
                  style: captionStyle,
                  trim: info.trim,
                  runs,
                  length: info.length,
                  videoSize: info.videoSize,
                  texts: videoTexts,
                  looks: videoLooks,
                  cutFx: videoCutFx,
                  v1Fades: info.v1Fades,
                  transform: videoTransform,
                  transformKeys: videoTransformKeys,
                  frame: videoFrame,
                };
                return (
                <>
                  {aiFrames && aiFrames.jobId === activeJob.id && (
                    <AiFrames
                      key={aiFrames.requestId}
                      {...picture}
                      ask={aiFrames}
                      onDone={(outcome) => {
                        settleAiExport(aiFrames.requestId, outcome);
                        setAiFrames((now) => (now === aiFrames ? null : now));
                      }}
                    />
                  )}
                  {(exportOpened('video') || (aiExport && !aiExport.queueItemId && aiExport.jobId === activeJob.id)) && (
                    <VideoExportWindow
                      key={exportKey.current}
                      queueInfo={{ jobId: activeJob.id, project: `${projectFileStem(activeJob)} · ${targetLanguage}` }}
                      auto={
                        aiExport && aiExport.jobId === activeJob.id
                          ? {
                              name: aiExport.name,
                              folder: aiExport.folder,
                              quality: aiExport.quality,
                              settings: aiExport.settings,
                              autoDialogue: aiExport.autoDialogue,
                              queueItemId: aiExport.queueItemId,
                              onProgress: aiExport.queueItemId
                                ? (p) => updateQueueItem(aiExport.queueItemId!, { phase: p.phase, share: p.share })
                                : (p) => aiWork.taskShare(aiExport.jobId, wholeShare(p.phase, p.share)),
                              onDone: (outcome) => {
                                settleAiExport(aiExport.requestId, outcome);
                                // The queue goes on to the next: this page closes.
                                if (aiExport.queueItemId) dropExport('video');
                                setAiExport(null);
                              },
                            }
                          : null
                      }
                      onClose={() => {
                        if (aiExport) settleAiExport(aiExport.requestId, { error: 'The user closed the Export window.' });
                        setAiExport(null);
                      }}
                      {...picture}
                      dub={activeJob.syncedBlob ?? null}
                      editOnly={isEditOnly(activeJob)}
                      pauseOnly={activeJob.syncReport?.units?.some(u => (u.speedFit ?? 1) > 1 || (u.stretched ?? 1) > 1)}
                      audioReady={!syncEditStatus || syncEditStatus.state === 'ready'}
                      leadIn={activeJob.leadIn ?? 0}
                      defaultName={`${projectFileStem(activeJob)} - ${targetLanguage}`}
                      mix={videoMix}
                      trackCount={renderTrackStems ? activeJob.syncAudioTracks?.filter((track) => !track.muted).length ?? 0 : 0}
                      loadTracks={renderTrackStems}
                      onError={(err) => reportError(err, { title: 'Export MP4 failed', safe: 'The dub, the video and the captions are unchanged.' })}
                    />
                  )}
                </>
                );
              }}
            />
            </V1RunsContext.Provider>
            </CrashGuard>
          )}
          {report && !isSyncing && exportOpened('audio') && (
            <DubAudioPage
              makers={fileMakers}
              withTracks={Boolean(activeJob.syncAudioTracks?.length)}
              speakers={multiSpeaker && activeJob.syncedStems ? activeJob.syncedStems.map((stem) => ({ speaker: stem.speaker, color: speakers.find((sp) => sp.name === stem.speaker)?.color })) : []}
              lines={activeJob.syncedAudioUrl ? { count: placedLines.length, make: makeLines } : undefined}
              background={makeKeptBackground}
              onOpenBackground={runKeepBackground ? () => setBackgroundOpen(true) : undefined}
              oldVoiceLines={[...speakerRetakePlan.retakeLines, ...speakerRetakePlan.syncLines].sort((a, b) => a - b)}
              extras={legacySaves}
            />
          )}
          {report && (
            <V1RunsContext.Provider value={runs}>
            <DubCheckWindow
              open={checkOpen && !isSyncing}
              onClose={() => setCheckOpen(false)}
              report={report}
              segments={segments}
              sourceLanguage={activeJob.detectedLanguage || activeJob.sourceLanguage || ''}
              targetLanguage={targetLanguage}
              speakerColorOf={speakerColorOf}
              pendingKeys={syncPendingLines}
              oldVoice={oldVoiceByKey}
              video={reviewVideo.video}
              onAddVideo={() => reviewVideo.pick()}
              {...reviewClock}
              trackMode={trackMode}
              onTrackMode={(mode) => switchTrack(mode)}
              onTogglePlay={onTogglePlay}
              onSeek={seekSource}
              onPlayLine={handlePlayPassage}
              onUpdateText={(id, text) => onUpdateSegment(id, { textTarget: text, targetText: text })}
              onTakes={
                renderTakes
                  ? (key) => {
                      setTimingTakesKey(key);
                      setTimingTakesCopy(null);
                      setTimingTakesPhrase(null);
                      setTimingTakesParts(null);
                    }
                  : undefined
              }
              onSave={() => {
                setCheckOpen(false);
                setSaveRequest((n) => n + 1);
              }}
            />
            </V1RunsContext.Provider>
          )}
          {hasDub && reviewVideo.video && reviewVideoShown && !videoEditOpen && (
            <V1RunsContext.Provider value={runs}>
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
              lines={segments.map((seg) => ({ start: seg.startTime, end: seg.endTime, text: (seg.textTarget || seg.text || '').trim() }))}
              length={activeJob.audioBuffer?.duration || activeJob.audioMetadata?.duration || duration || 0}
              onSeek={seekSource}
              onSpeed={onPlaybackRateChange}
            />
            </V1RunsContext.Provider>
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
              <CenteredPanel open={voiceOpen} onClose={() => !isVoicePickerOpen && setVoiceOpen(false)} label="Voice and delivery" className="max-w-[44rem]" layerClassName="z-[47]">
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
                      waiting={voicesWaiting}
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
                            onClick={() => pickVoice(null, fav.id)}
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
                              : takesCues
                                  ? "Calm and steady in the speaker's own voice. No tags, one tone throughout."
                                  : `Calm and steady in the speaker's own voice. ${notTagged}`
                        }
                      >
                        {paceView && !awaitingScript ? (
                          // Set in Review's Tags panel: here what is set, and the way there.
                          <span className="inline-flex items-center gap-2">
                            <span className={`text-xs font-semibold ${current === 'off' ? 'text-slate-300' : 'text-indigo-200'}`}>
                              {current === 'off' ? 'Off' : current === 'neutral' ? 'Neutral' : 'Natural'}
                            </span>
                            <button
                              type="button"
                              onClick={openTagsPanel}
                              className="h-6 px-2 rounded-md border border-edge text-[11.5px] text-slate-300 hover:text-slate-100 hover:border-slate-500 hover:bg-slate-800 cursor-default whitespace-nowrap"
                              title="Expression and pace are set in Review's Tags panel, beside the lines they change"
                            >
                              Change in Tags
                            </button>
                          </span>
                        ) : (
                        <VoiceSeg<VoiceExpression>
                          label="Expression"
                          value={current}
                          onPick={onVoiceExpressionChange}
                          disabled={isSyncing}
                          choices={[
                            { id: 'off', label: 'Off' },
                            { id: 'neutral', label: 'Neutral' },
                            { id: 'natural', label: 'Natural', off: !takesCues, title: takesCues ? undefined : notTagged },
                          ]}
                        />
                        )}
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
                {voiceEngine === 'elevenlabs' && onDubEffectsChange && (
                  <div className="px-4 sm:px-5 py-3.5 border-t border-edge flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className={voiceSection}>Audio effects</span>
                      <span className="flex-1 min-w-0 text-[11px] text-slate-500 truncate">On the dub and its retakes, at no extra credits</span>
                    </div>
                    {dubEffectsControls()}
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

      <CenteredPanel open={dubSettingsOpen && Boolean(activeJob)} onClose={() => !isVoicePickerOpen && closeDubSettings()} label="Dub settings" className="max-w-[100rem] h-full">
        {dubSettingsCard}
      </CenteredPanel>
      {syncSettingsAlone && !onDubStep && (
        <SyncSettingsDialog
          options={syncOptions}
          onOptionsChange={setSyncOptions}
          speakers={speakerNamesForSync}
          isSyncing={isSyncing}
          onClose={() => setSyncSettingsAlone(false)}
        />
      )}

      {/* Every voice, for every speaker, over any step. On <body>, so it opens in front of the
          window it was opened from (Voice and delivery, Dub settings); under the error popup (z-80). */}
      <CastWindow
        open={isVoicePickerOpen}
        onClose={closeCastWindow}
        speakers={castWindowSpeakers}
        startWith={castPickFor ?? (leadOwnVoice ? '' : leadSpeaker ?? '')}
        onPick={(name, voiceId) => pickVoice(name || null, voiceId)}
        onHearOriginal={activeJob?.audioBuffer ? hearSpeaker : undefined}
        mediaPlaying={isPlaying}
        onStopMedia={onTogglePlay}
        renderTry={(name, voice) => {
          const t = tryFor(name && !(name === leadSpeaker && !leadOwnVoice) ? name : null);
          if (!t.text) return null;
          const credits = voiceEngine === 'elevenlabs' ? ` · about ${creditsFor(t.text)} credits` : '';
          return (
            <VoiceTryLine
              compact
              apiKey={elApiKey}
              voiceId={voice.voice_id}
              modelId={elModelId}
              voiceSettings={voice.voice_id === elVoiceId ? elVoiceSettings : null}
              cartesia={voiceEngine === 'cartesia' ? cartesiaVoice : undefined}
              audioEffects={dubEffects}
              text={t.text}
              title={t.cueIndex >= 0 ? 'Hear this voice on your script' : `Hear this voice in ${targetLanguage}`}
              label={`${t.cueIndex >= 0 ? `Hear line ${t.cueIndex + 1}` : 'Hear a sample line'}${credits}`}
            />
          );
        }}
        voices={availableVoices}
        loading={voicesLoading}
        dubLanguage={targetLanguage}
        engine={voiceEngine}
        onEngineChange={onVoiceEngineChange}
        onAutoCast={
          transcribed && onApplySavedCast && activeJob?.audioBuffer && setupSpeakers.length > 0
            ? () => void runAutoCast(setupSpeakers.map((s) => s.name))
            : undefined
        }
        autoCasting={autoCasting || listening > 0}
        autoCastNote={autoCastNote}
        held={
          dubHeld
            ? {
                waiting: voicesWaiting,
                onDub: () => {
                  closeCastWindow();
                  void startDub();
                },
              }
            : null
        }
      />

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

      {/* Export: one button in the app's bar for the Dub step and Video edit, last at its right */}
      {exportReady &&
        stepHeaderSlot &&
        createPortal(
          <button
            type="button"
            aria-haspopup="dialog"
            data-export-button
            onClick={() => showExportAgain(!videoEditLocked ? 'video' : noDubAudio ? 'project' : 'audio')}
            title="Export: the video, subtitles, the dub's sound, DaVinci Resolve, the project, the script or the cut list, all at once"
            className="order-last ml-1 h-[30px] px-3 rounded-[7px] bg-indigo-500 hover:bg-indigo-400 text-[12.5px] font-semibold text-white flex shrink-0 items-center gap-1.5 cursor-default"
          >
            <Upload className="w-3.5 h-3.5" /> Export
          </button>,
          stepHeaderSlot
        )}
      {exportReady && activeJob && exportOpened('edl') && (
        <CutListPage tracks={[...new Set([1, ...(activeJob.videoInserts ?? []).map(insertTrack)])].sort((a, b) => a - b)} make={makeCutList} />
      )}
      {exportReady && exportOpened('project') && <ProjectPage makers={fileMakers} />}
      {exportReady && exportOpened('script') && (
        <ScriptPage
          makers={fileMakers}
          title={`${targetLanguage} script`}
          has={segments.length > 0}
          make={makeTargetScript}
          scope={syncedCues ? scriptScope : undefined}
          onScopeChange={setScriptScope}
          removedCount={removedCueIds.size}
        />
      )}

      {/* Custom SRT Export Settings & Live Preview Modal */}
      {activeJob?.syncReport && hasSyncReport && (
        <DavinciExportWindow
          open={exportOpened('davinci')}
          title={projectFileStem(activeJob)}
          fileStem={projectFileStem(activeJob)}
          report={activeJob.syncReport}
          dub={syncEditStatus.state === 'pending' || syncEditStatus.state === 'rendering' ? null : activeJob.syncedBlob ?? null}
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
            // Resolve gets what is inside a nested timeline, clip by clip.
            inserts: flatForResolve.inserts,
            videoTracks: activeJob.videoTracks,
            limit: Math.max(syncAudio?.timelineEnd ?? 0, runsEnd(activeJob.videoRuns ?? []), activeJob.audioBuffer?.duration || activeJob.audioMetadata?.duration || activeJob.syncReport.duration || 0),
            edits: flatForResolve.edits,
            audioTracks: flatForResolve.tracks,
            audioFiles: activeJob.syncAudioFiles,
            v1: v1MasksGo ? { masked: (videoTransform.fx ?? []).filter((e) => masksOn(e.masks)).map(({ start, end }) => ({ start, end })), transform: videoTransform, keys: mainKeys(activeJob.videoTransform) } : null,
          })}
          v1Source={
            v1MasksGo
              ? { name: activeJob.file?.name ?? 'video.mp4', parts: { looks: normalizeLooks(activeJob.videoLooks), fx: videoTransform.fx, cutFx: activeJob.videoCutFx ?? [], source: (t: number) => sourceAt(activeJob.videoRuns, v1SourceTime(videoTransform.fx, t).t), runs: activeJob.videoRuns ?? null, transform: videoTransform } }
              : null
          }
          videoOff={Boolean(activeJob.videoTracks?.v1Off)}
          screenStills={davinciStills}
          leadIn={activeJob.leadIn ?? 0}
          videoTransform={davinciTransform}
          frame={activeJob.videoFrame ? normalizeFrame(activeJob.videoFrame) : null}
          leftOut={davinciLeftOut({ masksGo: v1MasksGo, nests: flatForResolve.changed, v1Fx: videoTransform.fx, v1Fades: videoTransform.fades, looks: activeJob.videoLooks, cutFx: activeJob.videoCutFx, mix: activeJob.videoMix, texts: flatForResolve.texts, captionStyle: activeJob.captionStyle })}
          cut={activeJob.videoTrim ?? null}
          runs={activeJob.videoRuns ?? null}
          edits={activeJob.syncEdits}
          projectKey={activeJob.id}
          onOpenLine={(key) => {
            const unit = linePreview?.units.find((u) => u.key === key);
            setSelectedLineKey(key);
            if (unit) seekSource(unit.srcStart);
          }}
          buildSrt={buildDavinciSrt}
          onError={(err) => reportError(err, { title: 'Export for DaVinci failed', safe: 'The dub and its files are unchanged.' })}
          auto={
            aiDavinci && aiDavinci.jobId === activeJob.id
              ? {
                  requestId: aiDavinci.requestId,
                  folder: aiDavinci.folder,
                  onDone: (outcome) => {
                    settleAiExport(aiDavinci.requestId, outcome);
                    setAiDavinci(null);
                    dropExport('davinci');
                  },
                }
              : null
          }
        />
      )}
      <SrtExportModal
        leadIn={activeJob?.leadIn ?? 0}
        cut={activeJob?.videoTrim ?? null}
        isOpen={exportOpened('srt') || exportOpened('cues')}
        large={exportOpened('cues')}
        segments={segments}
        targetLanguage={targetLanguage}
        fileStem={activeJob ? projectFileStem(activeJob) : undefined}
        initialOptions={srtOptions}
        onOptionsChange={changeSrtOptions}
        synthAudioDuration={activeJob?.synthAudioBuffer?.duration}
        hasSynthAudio={!!activeJob?.synthesizedAudioUrl}
        syncedSegments={syncedCues}
        voice={hasSyncReport ? { words: voiceWords, status: voice.status, error: voice.error, retry: voice.retry } : null}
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

      {/* 3-Step Script: the team's three prompts' steps and language notes (Review and the Translate card open it). */}
      {threeStepWindow && (
        <ThreeStepWindow
          initialTab={threeStepWindow}
          onClose={() => setThreeStepWindow(null)}
          run={activeJob?.threeStepRun ?? null}
          segments={segments}
          targetLanguage={targetLanguage}
          languages={languages}
          onApply={(lines, run) => {
            handleUpdateLines(lines);
            onUpdateJobFields?.({ threeStepRun: run });
          }}
        />
      )}
      {backgroundWindow}
    </div>
  );
};

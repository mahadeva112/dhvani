import React, { useState, useRef, useEffect, useCallback, useMemo, startTransition } from 'react';
import { RefreshCw, AlertTriangle, Languages, X } from 'lucide-react';
import { ProHeader, DEFAULT_LANGUAGES, DEFAULT_TARGET_LANGUAGE, HeaderQuota } from './components/ProHeader';
import { CLOSE_MOTION_EVENT } from './components/stepHeaderSlot';
import { AgentJobsChip } from './components/AgentJobsChip';
import { BatchDubChip, BatchDubWindow } from './components/BatchDubWindow';
import { batchProject, batchProjectOpened } from './services/batchProject';
import type { BatchDub } from './services/batchDub';
import { closeBatchWindow } from './services/batchDub';
import { allFindings, checkableLines, checkedLines, chosenWords, runScriptCheck, withMovedWords } from './services/scriptCheck';
import { AiEditChip, AI_STOPPED, AiMarksContext, type AiMarks } from './components/AiEditChip';
import { AiWorkContext, type AiWorkActions } from './components/AiWorkParts';
import { changesBetween, putBack, spanOfLine, type AiChange } from './services/aiChanges';
import { aiWork, doingOf } from './services/aiWork';
import { effectsForAi, joinForAi, joinsShown } from './services/agentEffects';
import { motionsForAi } from './services/agentMotions';
import { pictureForAi } from './services/agentPicture';
import { loadAiAccess, applyLineEdits, autoFixForAi, busyCueIds, changesProject, glossaryTermFrom, linesOf, linesWithoutDub, projectSummary, qaForAi, scriptCheckForAi, scriptFromLineEdits, settleAiExport, syncForAi, lineTagsForAi, tagEdits, takesForAi, uncheckedNote, waitAiExport, type BridgeCommand, type LineEdit } from './services/appBridge';
import { loadQaConfig, runQa } from './services/qaService';
import { addGlossaryTerm, getGlossaryTerms, removeGlossaryTerm } from './services/glossaryService';
import { alignCustomScriptWithGemini } from './services/geminiService';
import { cleanPastedScript } from './services/scriptAlignService';
import { CAPTION_FONTS, DEFAULT_CAPTION_STYLE, normalizeCaptionStyle } from './services/captionStyle';
import { fontInstalled } from './services/fontScript';
import { TEXT_TITLES, newTextItem, newTitleItem, normalizeTextItems, stickText } from './services/textOverlay';
import type { TextItem } from './services/textOverlay';
import { readStick, stickClipMask, stickTextTo, textSaid } from './services/agentFollow';
import { followsSound } from './services/comp/heard';
import { asksForIcon, changeCaptionStyle, changeText, iconOptions, newAgentText, textOptions, withAgentIcon } from './services/agentText';
import { aspectOfJob } from './services/pictureAspect';
import { withEndSlideFollowing } from './services/endSlide';
import { endSlideAfterDub } from './services/endSlideStore';
import { outerOf } from './services/nested';
import { laidItem } from './services/motionStore';
import { loadIcons } from './services/iconLibrary';
import { kineticTexts, type KineticLine } from './services/kineticText';
import { changeClip, changeTracks, clipsState, cutV1, leadPatch, placeNewClip, type ClipOp } from './services/agentClips';
import { changeTracks as changeSoundTracks, fitAsked, layClips, openTrack, overlapsOn, trackOf, tracksState, type TrackOp } from './services/agentTracks';
import { changeLine, movedLines, notePushed, putOthersBack, type Pushed, changeMarkers, changeTrackLevel, linesState, type LineOp } from './services/agentLines';
import { applyFinds, changeFind, changeLooks, copyAnimations, copyState, lookOptions, refKeyOf, screenState, type LookChange } from './services/agentScreen';
import { readDuration, readInsertAudio } from './components/VideoInsertLane';
import { kindOf as mediaKindOf, readMedia } from './components/MediaBin';
import { loadSaved as loadSavedCaptionLooks, storeSaved as storeSavedCaptionLooks } from './components/StylePanel';
import { stillClip, videoTimelineEnd } from './services/videoEdit';
import { blurBoxFile, solidFile } from './services/stillFiles';
import { generateTimelineClip } from './services/mediaGeneration';
import { CAPTION_PRESETS } from './services/captionStyle';
import { fetchAgentProject, markAgentImported, saveAgentProjectFile } from './services/agentJobs';
import { ExpressDubWizard, stepForJob } from './components/ExpressDubWizard';
import type { TranslationModeOptions } from './components/TranslationModeSelect';
import { activePromptSet, notesToSend, promptsToSend, stepModelsToSend } from './services/threeStep';
import { CrashGuard } from './components/CrashGuard';
import { useTrackMixer } from './components/useTrackMixer';
import { lastUsedOptions, readOptions, syncFraction } from './components/SyncPanel';
import { settled, startsOnAuto } from './services/syncStart';
import { VoiceSettingsModal } from './components/VoiceSettingsModal';
import { BatchQueueModal } from './components/BatchQueueModal';
import { AddVideoWindow, type AddVideoChoice } from './components/AddVideoWindow';
import type { SmallerRun } from './components/SmallerVideoStatus';
import {
  fastestEncoder,
  isVideoFile,
  followSmallerCopy,
  makeSmallerCopy,
  readSmallerAlways,
  stopSmallerCopy,
  type SmallerProgress,
  readVideoInfo,
  saveSmallerAlways,
  SMALLER_ASK_BYTES,
  type SmallerHeight,
} from './services/smallerVideo';
import { PhoneticKeyboardModal } from './components/PhoneticKeyboardModal';
import { TranslationStyleWindow } from './components/TranslationStyleWindow';
import { VoiceChangerModal } from './components/VoiceChangerModal';
import { TextToSpeechModal } from './components/TextToSpeechModal';
import { PauseSensitivityModal } from './components/PauseSensitivityModal';
import { POPULAR_ELEVENLABS_VOICES, type VoiceEngine } from './components/VoiceSelectorCard';
import { isLastingVoice } from './server/lib/endingVoices.js';
import { onVoiceAdded, withAddedVoices } from './services/voiceFinder';
import { getCartesiaUsage, getGatewayUsage, type CartesiaUsage, type GatewayUsage } from './services/usageService';
import { languageFit } from './services/indianVoices';
import {
  TRANSLATION_PRESETS,
  DEFAULT_PROMPT_PRESET_ID,
  currentPromptChoice,
  TranslationPromptPreset,
} from './services/translationPromptPresets';
import { promptStyleName } from './services/savedTranslationPrompts';
import { StyleAsk } from './components/style/StyleAsk';
import { STYLES_CHANGED_EVENT, bookOf, fetchStyles, isOwnStyle, onOpenStyleWindow, ownStyleName, type StyleTab } from './services/ownStyles';
import { keepStyleChoice, styleChoiceFor, wordsToSend } from './services/styleChoice';

import {
  analyzeAudio,
  decodeAudioBlobUrl,
  audioBufferToWav,
  audioFileExtension,
  readStreamedAudioUrl,
  resegmentAudioBuffer,
} from './services/audioService';
import { decodedBuffer, isStreamedAudio, oneWaveOf, type StreamedAudio, type WaveAudio } from './services/waveform';
import { closeOriginal, loadOriginal } from './services/originalAudio';
import { wavWithSilenceBefore } from './services/audioDownloads';
import { backgroundOf, floatWav, keepBackground } from './services/backgroundStems';
import type { AiMoreLive } from './services/agentMore';
import { timelinePatch, videoState, type TimelineChange } from './services/agentVideo';
import { updateVideoInserts, type ChangeVideoInserts } from './services/videoInsertAudio';
import { transcribeOnly } from './services/geminiService';
import { retranslateCues, RetranslateProgress, translationFraction } from './services/subtitleService';
import {
  getBackendHealth,
  getBackendSettings,
  BackendHealth,
  BackendSettings,
  SERVER_MANAGED_KEY,
  DhvaniApiError,
  apiPostBlobAudio,
} from './services/apiClient';
import { apiGetAudio, apiPutBlob } from './services/apiClient';
import { SetupWizard } from './components/SetupWizard';
import { ErrorPopup } from './components/ErrorPopup';
import { ExportFrame } from './components/ExportFrame';
import { openRenderQueue, useExportView } from './components/ExportNav';
import { RenderQueueWindow } from './components/RenderQueueWindow';
import { isQueueRunning, queueItems, setQueueRunning, updateQueueItem } from './services/renderQueue';
import { isOriginalNeedsStep, isStorageFullError, reportError } from './services/errorPopup';
import { isHeavyPicture } from './services/heavyVideo';
import { CODECS, DEFAULT_SETTINGS } from './services/exportPresets';
import { lightCopies } from './services/lightCopiesApp';
import { useLightSound } from './components/useLightCopy';
import { linkFor, onOpenLinked, openLinked, rememberHandle } from './services/fileLinks';
import {
  synthesizeSpeech,
  getDubProgress,
  cancelDub,
  DubProgress,
  getVoices,
  validateApiKey,
  Voice,
  ElevenLabsVoiceSettings,
  ElevenLabsModel,
  ALL_ELEVENLABS_MODELS,
  DEFAULT_ELEVENLABS_MODEL,
  getModels,
  performsAudioTags,
  VoiceExpression,
  savedVoiceExpression,
  type StabilityAdjustment,
  creditsUsedNow,
} from './services/elevenLabsService';
import { useElevenTranslation, elevenEstimate, elevenRateMeasured, sourceSecondsOf } from './components/useElevenTranslation';
import { ElevenTranslationCard } from './components/ElevenTranslationCard';
import { useElevenTranslationEnabled } from './services/elevenTranslationPref';
import { ElevenCompareWindow } from './components/ElevenCompareWindow';
import type { ElevenPlacement } from './services/elevenTranslation';
import { buildSpeechScript } from './services/speechScript';
import { readShare, spokenSeconds } from './services/readProgress';
import { joinReads, speakerReadPlan } from './services/speakerReads';
import { voicingWith } from './services/castService';
import { expressionLineKey, expressionOf, fetchTagRules, tagsOffOf, handTaggedSegments, handTagsOf, hasHandTags, hearExpression, heardOf, keepCurrent, oldExpressionOf, planExpression, taggedSegments, type ExpressionTags } from './services/expressionPrep';
import { pausedVoiceTexts, voicedWithoutPauses } from './services/voicePauses';
import { voiceCommasOf, withVoiceCommas, unitCommas, type CommaPace, type CueCommas } from './services/voiceCommas';
import { keepCurrentEdits, measureLines, pacedVoiceTexts, voiceTextsKey, withPaceEdit, type PaceEdit } from './services/linePace';
import type { PaceView } from './components/review/PaceTags';
import type { ExpressionPrepView } from './components/ExpressionPrep';
import { castForVoicing, isMultiSpeaker, renameCast, renameSpeaker, speakerGendersOf, speakerOf as speakerNameOf } from './services/speakers';
import {
  getCartesiaVoices,
  isCartesiaVoice,
  readCartesiaPrefs,
  saveCartesiaPrefs,
  CARTESIA_MODELS,
  cartesiaTakesControls,
  cartesiaForExpression,
  type CartesiaVoicePrefs,
} from './services/cartesiaService';

/** Renamed from 'elVoiceSettings' so the old forced defaults every install saved are dropped. */
const VOICE_SETTINGS_STORAGE_KEY = 'elVoiceSettingsV2';
/** Which engine speaks the dub, and the last voice picked on each one. */
const VOICE_ENGINE_STORAGE_KEY = 'dhvani_voice_engine';
const LAST_VOICE_STORAGE_KEY = 'dhvani_voice_by_engine';
/** The main voice the user last picked by hand, by engine: a new project starts from it, whatever Auto cast put in another one. */
const PICKED_VOICE_STORAGE_KEY = 'dhvani_picked_voice_by_engine';
// The last voice library fetched, so the picker opens full instead of filling in later.
const VOICE_LIBRARY_CACHE_KEY = 'dhvani_voice_library';
// The API sends far more per voice than the picker reads (a full library runs to
// tens of MB); the cache keeps only what the picker and voice summaries use.
const slimVoice = (v: Voice): Voice => ({
  voice_id: v.voice_id,
  name: v.name,
  category: v.category,
  labels: v.labels,
  preview_url: v.preview_url,
  provider: v.provider,
  used_by: v.used_by,
  created_at_unix: v.created_at_unix,
  in_library: v.in_library,
  // Only the language code is read, and the API repeats it once per model.
  verified_languages: v.verified_languages && [
    ...new Set(v.verified_languages.map((l) => l.language).filter(Boolean)),
  ].map((language) => ({ language })),
});
/** The project that was open, so a restart comes back to it. */
const OPEN_PROJECT_STORAGE_KEY = 'dhvani_open_project';
/** Said under the steps when a project's original could not be opened (isOriginalNeedsStep). */
const ORIGINAL_SAFE = 'Your file on this computer is unchanged, and the project is kept. Its sound opens once the steps above are done.';
/**
 * Not working on a project: its audio, decoded again each time it opens, and
 * the step it is on. Changing these leaves when it was last worked on.
 */
// Sync settings too: opening an older project saves them for the first time, and that isn't working on it. Nor is making a track taller in Edit timing, or turning Snap off.
/** Milliseconds after the last edit before Natural is heard in the background. */
const EXPRESSION_WAIT_MS = 3000;

const VIEW_FIELDS = new Set<string>(['audioBuffer', 'synthAudioBuffer', 'syncedAudioBuffer', 'lastStep', 'syncOptions', 'syncTrackHeights', 'syncSnapOff', 'syncLockedLanes', 'captionLinkOff', 'voiceWords', 'expressionTags', 'translationRun', 'archive', 'clickup', 'memory', 'syncRenderDue', 'endingFound']);

/** A new id for a Sync's bank (syncEpoch), or a bank the server is to be sent. */
const newSyncId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** A project saved before Syncs had ids: its bank is the first one. */
const FIRST_SYNC = 'first';

/** While one of these runs (a transcription, translation, Sync), its own updates are not steps: what it ends with is. */
const WORKING = new Set<ProcessingStatus>([
  ProcessingStatus.QUEUED,
  ProcessingStatus.UPLOADING,
  ProcessingStatus.ANALYZING_AUDIO,
  ProcessingStatus.GENERATING_XML,
  ProcessingStatus.VALIDATING_XML,
  ProcessingStatus.SYNTHESIZING_AUDIO,
]);

/** How long a project that is no longer open keeps its decoded audio. */
const RELEASE_CLOSED_AUDIO_MS = 30_000;

const historyStateOf = (job: BatchJob): HistoryState =>
  Object.fromEntries(HISTORY_FIELDS.map((field) => [field, job[field] ?? null])) as HistoryState;

/** The project's history, or one made from Review's when it has only that, or null. */
const projectHistoryOf = (job: BatchJob): ProjectHistory | null =>
  job.projectHistory ?? (job.reviewHistory && job.reviewHistory.steps.length > 1 ? fromReviewHistory(job.reviewHistory, historyStateOf(job)) : null);

/** The Sync a project's bank belongs to: an old project's dub is the first one; no dub, none. */
const syncIdOf = (job: Pick<BatchJob, 'syncEpoch' | 'syncBank' | 'syncedBlob'>) =>
  job.syncBank || job.syncedBlob ? job.syncEpoch || FIRST_SYNC : null;

/** What a project's Sync leaves to keep when another takes its place: its bank, or the dub file the voice changer made. */
const syncKeepOf = (job: BatchJob) =>
  job.syncBank && job.syncBankBlob
    ? { blob: job.syncBankBlob, kind: 'bank' as const }
    : !job.syncBank && job.syncedBlob
      ? { blob: job.syncedBlob, kind: 'file' as const }
      : null;

/**
 * The project after a change, with the change as a step in its history: what
 * it did, named, after the step it was at. A change that sets the history
 * itself (undo, redo) or is made while the project is being worked on is
 * not one; nor is one that changes nothing a step puts back.
 */
const withHistoryStep = (
  job: BatchJob,
  next: BatchJob,
  updates: Partial<BatchJob>,
  { label, key }: { label?: string; key?: string } = {}
): { job: BatchJob; dropped: string[] } => {
  // The Sync the dub is from goes with it: none once there is no dub.
  const epoch = syncIdOf(next);
  const withEpoch = (next.syncEpoch ?? null) === epoch ? next : { ...next, syncEpoch: epoch };
  // Before there is a script there is nothing to undo to: the history starts at the first script.
  if ('projectHistory' in updates || WORKING.has(withEpoch.status) || !job.segments?.length || !HISTORY_FIELDS.some((field) => field in updates)) {
    return { job: withEpoch, dropped: [] };
  }
  const before = { ...historyStateOf(job), syncEpoch: syncIdOf(job) };
  const after = historyStateOf(withEpoch);
  const change = describeProjectChange(before, after);
  if (!change) return { job: withEpoch, dropped: [] };
  const recorded = recordProjectStep(projectHistoryOf(job), before, after, { label: label ?? change.label, key: label ? key : (key ?? change.key) });
  const { history, dropped } = keepRecentSyncs(recorded, epoch);
  return { job: { ...withEpoch, projectHistory: history }, dropped };
};
/** The project with `patch`, as part of the step it is at: no step of its own to undo. */
const withStepAmended = (job: BatchJob, patch: Partial<BatchJob>): BatchJob => {
  const next = { ...job, ...patch };
  const history = job.projectHistory;
  return history && isAt(history, historyStateOf(job)) ? { ...next, projectHistory: amendProjectStep(history, historyStateOf(next)) } : next;
};
/** Where the project's dub says the words of its lines (services/lineVoice.ts). */
const voicesOf = (job: BatchJob) =>
  lineVoices({ bank: job.syncBank, units: job.syncBaseReport?.units ?? job.syncReport?.units, takes: job.syncTakes, segments: job.segments, store: job.voiceWords });
/**
 * The hand-edited synced subtitles put on their words once a new take's words
 * are timed (settleCaptions); null when none was waiting. Not after an undo,
 * nor while the project is being worked on.
 */
const captionsSettled = (job: BatchJob, updates: Partial<BatchJob>): BatchJob['subtitleEdits'] => {
  const next = { ...job, ...updates };
  const editKey = subtitleEditKey('target', 'synced');
  const edit = next.subtitleEdits?.[editKey];
  if (!next.syncBank || next.captionLinkOff || 'projectHistory' in updates || WORKING.has(next.status) || !edit?.cues.some((cue) => cue.awaits)) return null;
  try {
    const cues = settleCaptions(edit.cues, next.syncBank, next.syncEdits, voicesOf(next));
    return cues ? { ...next.subtitleEdits, [editKey]: { ...edit, cues } } : null;
  } catch (err) {
    console.warn('The subtitles could not be put on the new take:', err);
    return null;
  }
};
/**
 * Any change to the dub (Edit timing, a retake, Sync again, Video edit)
 * takes the hand-edited synced subtitles with it, in the same step: each
 * caption stays on the words it shows. A change that sets the subtitles itself,
 * or the history (undo, redo), is left as it is.
 */
/** The user's own hand is on this change: it runs inside a click, a key or a drop (an answer of the backend is none of these). */
const byHand = () => {
  const event = typeof window === 'undefined' ? undefined : window.event;
  return Boolean((event?.isTrusted || isOwnKey(event)) && /^(pointer|mouse|key|click|dblclick|input|change|drop|drag|paste|cut|contextmenu|submit)/.test(event.type));
};

/** Who makes a change to project `id` now: the AI app at work on it, the user while it works, or nobody to tell of (no AI app there). */
const changedBy = (id: string, label?: string): 'ai' | 'user' | null => {
  const work = aiWork.get().works[id];
  if (!work) return null;
  if (label?.startsWith(`${work.client}: `)) return 'ai';
  if (byHand()) return 'user';
  if (work.doing || work.task?.state === 'running') return 'ai';
  // Just after a click or a key: a change that waited a moment (typing). Else what its call left to finish (a take placed, room made for it).
  if (navigator.userActivation?.isActive) return 'user';
  return Date.now() - work.at < 8000 ? 'ai' : null;
};

const withCaptionsFollowing = (job: BatchJob, updates: Partial<BatchJob>, said?: CaptionTimes | null): Partial<BatchJob> => {
  if (!('syncEdits' in updates || 'syncBank' in updates) || 'subtitleEdits' in updates || 'projectHistory' in updates) return updates;
  // Link off (Video edit): the captions stay where they are put, whatever the dub does.
  if (job.captionLinkOff) return updates;
  const srt = srtOptionsFor(job);
  const after = { ...job, ...updates };
  try {
    const subtitleEdits = followCaptionEdits(
      job.subtitleEdits,
      subtitleEditKey('target', 'synced'),
      { bank: job.syncBank, edits: job.syncEdits },
      { bank: 'syncBank' in updates ? updates.syncBank : job.syncBank, edits: 'syncEdits' in updates ? updates.syncEdits : job.syncEdits },
      { maxChars: Math.max(10, srt.maxCharsPerLine || 25), maxLines: Math.max(1, srt.maxLinesPerCue || 1), fill: srt.fillLines !== false },
      said,
      { was: voicesOf(job), now: voicesOf(after) }
    );
    return subtitleEdits ? { ...updates, subtitleEdits } : updates;
  } catch (err) {
    // The dub's change goes ahead whatever happens to the captions.
    console.warn('The subtitles could not follow the dub:', err);
    return updates;
  }
};
/**
 * `updates` puts a take in other words in the dub (line `key` said `from`,
 * and says `to` now): the hand-edited synced subtitles take the new words too,
 * then go with the dub as for any change. The automatic ones are cut from the
 * script, which has them already.
 */
const withCaptionsReworded = (
  job: BatchJob,
  updates: Partial<BatchJob>,
  key: string,
  wording: { from: string; to: string; said?: { start: number; end: number }[] | null }
): Partial<BatchJob> => {
  const editKey = subtitleEditKey('target', 'synced');
  const edit = job.subtitleEdits?.[editKey];
  if (!edit?.cues?.length || !job.syncBank || wording.from === wording.to) return updates;
  const srt = srtOptionsFor(job);
  try {
    const next = rewordCaptions(edit.cues, job.syncBank, job.syncEdits, key, wording, {
      maxChars: Math.max(10, srt.maxCharsPerLine || 25),
      maxLines: Math.max(1, srt.maxLinesPerCue || 1),
      fill: srt.fillLines !== false,
      punctuation: srt.includePunctuation !== false,
    });
    if (!next) return updates;
    const subtitleEdits = { ...job.subtitleEdits, [editKey]: { ...edit, cues: next.cues } };
    const followed = withCaptionsFollowing({ ...job, subtitleEdits }, updates, next.times);
    return 'subtitleEdits' in followed ? followed : { ...followed, subtitleEdits };
  } catch (err) {
    console.warn('The subtitles could not take the new words:', err);
    return updates;
  }
};
/** `segments` with the cues of one line saying `text` between them, each keeping its words where they are still said. */
const withLineText = (segments: AudioSegment[], cueIds: (string | number)[], text: string): AudioSegment[] => {
  const ids = cueIds.map(String);
  const cues = segments.filter((s) => ids.includes(String(s.id)));
  const texts = rewordRows(cues.map((c) => c.textTarget || c.targetText || ''), text);
  const byId = new Map(cues.map((c, i) => [String(c.id), texts[i] ?? '']));
  return segments.map((s) => (byId.has(String(s.id)) ? { ...s, textTarget: byId.get(String(s.id)), targetText: byId.get(String(s.id)) } : s));
};
const DEFAULT_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM'; // Rachel

const engineOfVoice = (voiceId?: string | null): VoiceEngine =>
  isCartesiaVoice(voiceId) ? 'cartesia' : 'elevenlabs';

const readVoicesByEngine = (key: string): Partial<Record<VoiceEngine, string>> => {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    return {};
  }
};
const readLastVoices = () => readVoicesByEngine(LAST_VOICE_STORAGE_KEY);
import {
  generateSrtContent,
  generateTargetLanguageScript,
  TargetScriptFormat,
  srtOptionsFor,
  SrtOptions,
} from './services/srtService';
import { followCaptionEdits, rewordCaptions, settleCaptions, type CaptionTimes } from './services/captionFollow';
import { lineVoices } from './services/lineVoice';
import { rewordRows, wordingWithCopy, wordTokens } from './services/reword';
import { lineCuesOf } from './services/voiceWords';
import { subtitleEditKey } from './services/subtitleEdits';
import {
  syncDub,
  getSyncProgress,
  cancelSync,
  distributeLineText,
  audioDebugEnabled,
  scriptCharacterCount,
  SyncOptions,
  SyncProgress,
  SyncUnitReport,
} from './services/syncService';
import { refittedOptions, withMeasured } from './services/syncAutoFit';
import { joinForSpeaker } from './server/lib/joinPresets.js';
import { cameOutWorse, changeSyncSettings, driftForAi, findBestSync, measureSettled, needsPlacing, syncSettingsForAi, tuneForAi, voicesAnew } from './services/agentSync';
import { balanceLines, dubLetterRate } from './services/lineBalance';
import { autoFixLimitsOf, fasterOf, type AutoFixChange, type AutoFixLimits, type AutoFixOutcome, type AutoFixResult, type AutoFixState, type AutoFixTry } from './services/autoDirector';
import { autoDirectOffPage, pointerFree } from './services/autoFixRun';
import { autoRetakeLimitsOf, notSameRead, planRetakes, retakeEstimate, takeSamples, type AutoRetakeLimits } from './services/autoRetake';
import { createRenderHold } from './services/renderHold';
import { linesToPause, markPausesAhead, needsPauseMarks, pausesLeftOutOf, pausesLeftToMark, prepareSyncPauseCuts, requestPauseMarks, unvoicedCues, withPauseMarks } from './services/pauseMarks';
import {
  DEFAULT_DUB_AUDIO_QUALITY,
  dubAudioQualityLabel,
  fallbackNotice,
  isDubAudioQuality,
  voiceInAllowedQuality,
  type DubAudioQuality,
} from './services/dubAudioQuality';
import { lineTextNow, notPending, pendingForSync, rewordedOnly, syncPendingAfter } from './services/syncPending';
import { canVoiceAs, lineSpeakerNow, renameVoicedSpeaker, speakerChangedLines } from './services/speakerChange';
import { useAppMemory } from './components/useAppMemory';
import { MemoryCorner } from './components/MemoryCorner';
import { MemoryWindow, OPEN_MEMORY_EVENT } from './components/MemoryWindow';
import { FormatsWindow } from './components/FormatsWindow';
import { OPEN_FORMATS_EVENT, USE_FORMAT_EVENT } from './services/formatStore';
import { autoCastPlan, isSadhguruName, isSadhguruVoice, needVoices, sadhguruVoiceKept, voicesUsedIn } from './services/speakerVoice';
import { BASE_LABELS, backToFirstStep, recordReviewStep, reviewHistoryLabels, startReviewHistory } from './services/reviewHistory';
import {
  amendProjectStep,
  catchUpProject,
  describeProjectChange,
  fromReviewHistory,
  HISTORY_FIELDS,
  historyEntries,
  historyLabels,
  isAt,
  keepRecentSyncs,
  moveTo,
  recordProjectStep,
  undoFloor,
  sourceAtStep,
  stateAt,
  type HistoryState,
  type ProjectHistory,
  isAiStep,
  RUN_KEY,
} from './services/projectHistory';
import { audioParts, hasEdits, isAutoEdit, isClip, lockedLines, measureEdits, moveCopyAudio, originalParts, partLine, spokenSpan, partEnd, partsOf, rebaseEdits, renderSyncEdits, SyncEdits, withoutAudioClips, type AudioFileInfo, type AudioFileRecord, type AudioTrack, type SyncBank, type SyncBankLine, type SyncEditPart } from './services/syncEditService';
import { DUB_LOCK, audioTimelineEnd, newAudioPlacement, isTrackLane, trackOfLane } from './services/syncEditModel';
import { alignTakeWords, carryCopyAudio, carryTakes, firstWordAt, fitTakeToParts, knownWords, takeFit, phraseLine, phraseOf, pickedTakes, readNeighbours, sayWords, placeTakeChunks, placeTakeLikeSync, playedText, playedWords, putTake, SYNC_TAKE_ID, takeOnCopy, takesOf, TAKES_PER_ASK, voiceTakes, wordsOnCopies, type LineTakes, type SyncTake, type TakeAsk } from './services/syncTakesService';
import { changeBetween, putInParts } from './services/takeParts';
import { readRetakePlacement } from './services/retakePlacement';
import { roomForTake } from './services/takeRoom';
import { dotsToPauses, normalizePauses, stripPauses } from './server/lib/linePauses.js';
import { stripTags, tagsOf } from './server/lib/lineTags.js';
import {
  effectOnLines,
  keepCheckedLines,
  keptVoiceTakes,
  lineVoiceIds,
  linesOutOfVoice,
  onlySomeIn,
  putChangedLines,
  putLinesBack,
  takeIsIn,
  voiceChangeLines,
  voiceChangeTakes,
  voiceLines,
  type ChangedLine,
  type ChangedVoice,
  type ChangedVoices,
  type RetakeVoiceProgress,
  type LineProgress,
  type SpeakerVoices,
  type VoiceChangeSettings,
} from './services/voiceChangeService';
import type { VoiceEffect } from './services/voiceEffects';
import { cleanEffects, DUB_EFFECT_KINDS, type AudioEffects } from './services/audioEffects';
import { LiveDubEngine, bedClips, clipsEnd, liveClips, type LiveClip } from './services/liveDubEngine';
import { underTrackLine } from './services/volumeLine';
import { runsEnd, soundRuns, type TimeMap, piecesOf, runsOf } from './services/v1Runs';
import { type ArrangeHow, arrangeV1, heldOnSource, movedBy, placeOnRuns } from './services/v1Arrange';
import { changeOnV1, onV1, ownStretches } from './services/v1Clips';
import { isOwnKey } from './services/ownKeys';
import { cleanSpeakerLevels, silencedSpeakers, withSpeakerLevels, type SpeakerMonitor } from './services/speakerLevels';
import type { SyncEditStatus } from './components/SyncEditTimeline';
import {
  getAllJobsFromStorage,
  saveEditToStorage, saveJobToStorage,
  deleteJobFromStorage,
  deleteHistoryBanks,
  getHistoryBank,
  getHistoryBanks,
  getReviewVideo,
  saveReviewVideo,
  saveHistoryBank,
  clearAllJobsFromStorage,
} from './services/storageService';
import { byNewest, projectFileStem, projectName } from './services/projects';
import { forgetPlace, goingBackTo, leftInAudioEdit, withOpen, type Place } from './services/openProjects';
import { KEEP_MS, forgetLastPlace, keepLastPlace, lastPlaceOf } from './services/lastPlace';
import { isScrubbing, paced, scrubSoundOn } from './services/scrubSound';
import { revive } from './services/mediaRevive';
import { logToBackend } from './services/apiClient';
import { createPlayedPlaces, isQuiet, localPlaces, quietly, type PlayedPlace, type PlayerNow } from './services/playedPlaces';
import type { ProjectState } from './components/ProHeader';
import { cuesInPart, partSpan, shiftToPart } from './services/dubPart';
import {
  exportProject,
  exportProjectJson,
  importProject,
  isProjectJson,
  projectFileName,
  projectJsonFileName,
  readProjectJson,
  type ProjectJsonData,
} from './services/projectArchive';
import { looksTranscribedAgain, mergeScriptUpdate } from './services/scriptUpdate';
import { UpdateScriptPanel, type ScriptUpdatePreview } from './components/UpdateScriptPanel';
import { SyncAgainGuard, type SyncAgainGuardState } from './components/SyncAgainGuard';
import { SyncFromScratchConfirm, type SyncFromScratchState } from './components/SyncFromScratchConfirm';
import { describeLineEdit, linesToHold, lockLines, pickedTakeName, releaseLines, unlockedEdits } from './services/syncAgainGuard';
import { transcriptFileName, transcriptParagraphs, transcriptSrt } from './services/transcriptExport';
import { sameCuts } from './services/transcriptSegments';
import { saveFileAs } from './services/saveFile';
import type { ExportMakers, MadeFile } from './services/exportPlace';
import { describeTimingProblem } from './services/transcriptExport';
import { lastRoot as lastArchiveRoot, newArchive, saveToArchive, setArchiveProject, voiceCount, withCategory, type ArchiveRole, type ProjectArchive } from './services/archive';
import { CLICKUP_CHANGED_EVENT, OPEN_CLICKUP_EXPERT_EVENT, keepTaskScript, projectClickup, type ClickupTask, type ProjectClickup } from './services/clickup';
import { ClickupImportWindow } from './components/ClickupImportWindow';
import { linkFileOpened } from './services/linkImport';
import { ClickupExpertWindow } from './components/ClickupExpertWindow';
import { ArchiveWindow, OPEN_ARCHIVE_EVENT, type ArchiveActions } from './components/ArchiveWindow';
import { saveScriptWord } from './components/review/ScriptTableView';
import { ArchiveNotice } from './components/ArchiveNotice';
import { PageNote, PageNotes } from './components/FloatingNotes';
import { loadPassagePause } from './components/review/passages';
import type { TranscriptExportResult, TranscriptFormat } from './components/TranscriptExportMenu';
import { OpenProjectJsonPanel, type PendingProjectJson } from './components/OpenProjectJsonPanel';
import { addSignoffs, signoffsForJob } from './services/signoffService';
import { readAsOf, speakerSyllableRates, usualVoiceRate, useVoiceRates, type VoiceRateVoice } from './services/voiceRate';
import { fitsToVoice, setFitsToVoice } from './services/fitToVoice';
import { learnedPace, voicePaceKey } from './services/voicePace';
import { currentStep, hasTranscript, openSteps } from './services/steps';
import { dubHasAudioToRender, editOnlyUpdates, isEditOnly } from './services/editOnly';
import { CUT_FX, isCutFxKind, normalizeCutFx, setCutFx, setCutJoin, type CutFx, type CutFxKind } from './services/cutFx';
import { setDubLanguage } from './services/dubLanguage';
import {
  BatchJob,
  SpeakerProfile,
  SpeakerVoice,
  ProcessingStatus,
  AudioSegment,
  AudioTrackMode,
  TargetSource,
  TrackSwitchOptions,
  DubLines,
  DubMixReport,
  MixPeakMode,
  PauseGate,
  SmallerVideo,
  SubtitleEdit,
  type TranslationDoubt,
} from './types';

/**
 * Turns a backend or network failure into something the user can act on.
 *
 * A missing key is a setup problem, not a bug, and should read that way.
 */
const describePipelineError = (err: unknown): string => {
  if (err instanceof DhvaniApiError) {
    switch (err.code) {
      case 'missing_api_key':
        return `This needs your ${err.provider === 'elevenlabs' ? 'ElevenLabs' : 'API'} key. Add it in Tools and settings (Ctrl K), API settings.`;
      case 'invalid_api_key':
        return `${err.message} Check the key in Tools and settings (Ctrl K), API settings.`;
      case 'backend_unreachable':
        return 'The local Dhvani backend is not running. Start it with "npm run dev" and try again.';
      case 'rate_limited':
        return `${err.message} Nothing was lost — retry in a moment.`;
      case 'unsupported_media':
      case 'payload_too_large':
      case 'empty_transcription':
      case 'no_timestamps':
        return err.message;
      default:
        return err.message;
    }
  }
  return `Transcription failed: ${(err as any)?.message || err}`;
};

/** How long Edit timing waits after an edit before rendering the dub again, so a run of edits renders once. */
/** The notice for cues a translation left with their previous text; null when it missed none. */
const untranslatedWarning = (count: number) =>
  count ? `${count} cue(s) kept their previous text. Timestamps are unchanged — translate just those again.` : null;

const SYNC_EDIT_RENDER_DELAY_MS = 600;
/**
 * The same while the dub plays live from its lines: every edit is heard at
 * once without the file, so the file waits for a real pause in the work.
 * Rendering a long dub after each edit kept the engine and the disk busy all
 * the time. What needs the file asks for it (dubReady).
 */
const LIVE_EDIT_RENDER_DELAY_MS = 4000;

/** What an edit render makes the dub from. */
type SyncEditRenderInput = {
  bank: NonNullable<BatchJob['syncBank']>;
  bankBlob: Blob | null | undefined;
  baseReport: NonNullable<BatchJob['syncReport']>;
  edits: SyncEdits | null;
  sourceDuration: number;
  source: WaveAudio | null | undefined;
};

/** The doubts kept from before plus a translation's new ones; null when there are none. */
const keepDoubts = (kept: TranslationDoubt[], fresh: TranslationDoubt[]) => {
  const all = [...kept, ...fresh];
  return all.length ? all : null;
};

/** A new script from a translation: every dub made from the old one is dropped. */
const NEW_SCRIPT_RESET: Partial<BatchJob> = {
  synthesizedAudioUrl: null,
  synthesizedBlob: null,
  synthAudioBuffer: null,
  xmlOutput: '',
  syncedAudioUrl: null,
  syncedBlob: null,
  syncedAudioBuffer: null,
  syncReport: null,
  syncBank: null,
  syncBankBlob: null,
  syncTakes: null,
  syncEdits: null,
  syncRenderDue: false,
  syncBaseReport: null,
  syncBeforeVoiceChange: null,
  syncChangedVoices: null,
  dubStems: null,
  dubMix: null,
  syncedStems: null,
  syncMix: null,
  // Doubts were about the old script's lines.
  translationDoubts: null,
};

/** Why a project could not be saved to this computer, in words a user can act on. */
const saveFailureMessage = (err: unknown): string => {
  const name = (err as { name?: string } | null)?.name;
  // "Failed to write blobs (IOError)" comes as an UnknownError: a full drive, not a store that won't open.
  if (isStorageFullError(err)) return 'This computer has no room left for it. Free some disk space, then save again.';
  if (name === 'InvalidStateError' || name === 'UnknownError') return 'The project store could not be opened. Save again, or restart Dhvani.';
  const message = (err as { message?: string } | null)?.message;
  return message ? `${message}.`.replace(/\.\.$/, '.') : 'The project store refused it.';
};

/** The source's length, which the synced dub is as long as. */
/** Where line `key` plays now, in timeline seconds (its parts that sound, copies left out); null when it doesn't. */
const lineSpanIn = (bank: SyncBank, edits: SyncEdits | null | undefined, key: string | undefined) => {
  const line = key ? bank.lines.find((l) => l.key === key) : null;
  if (!line) return null;
  const parts = partsOf(edits, line, bank.sampleRate).filter((part) => !part.muted && !part.copy);
  if (parts.length === 0) return null;
  return { start: Math.min(...parts.map((part) => part.start)), end: Math.max(...parts.map(partEnd)) };
};

const sourceDurationOf = (job: BatchJob) =>
  job.audioBuffer?.duration || job.audioMetadata?.duration || job.segments[job.segments.length - 1]?.endTime || 0;

/** The voice a dub is voiced with, as it was set when Dub was pressed: a dub waiting its turn keeps it. */
interface DubVoice {
  apiKey: string;
  voiceId: string;
  modelId: string;
  voiceSettings: ElevenLabsVoiceSettings | null;
  /** ElevenLabs' audio effects on the dub (distance, filter); null with none. */
  audioEffects: AudioEffects | null;
  cartesia: CartesiaVoicePrefs;
  expression: VoiceExpression;
  tuneStability: boolean;
  quality: DubAudioQuality;
  mixPeak: MixPeakMode;
  /** The dub language for a project that has none of its own. */
  language: string;
}

/** A Dub pressed while another project's dub ran: it starts once that one ends. */
/** Auto-fix's run on a project: what it did, and the history step that undoes it (null when it changed nothing). */
export interface AutoFixRun {
  outcome: AutoFixOutcome;
  undoKey: string | null;
  undone?: boolean;
  /** Auto-fix's retakes (Phase 2): how far they got and what they cost, about. */
  retake?: AutoRetakeRun;
  /** The Sync it ran on (BatchJob.syncEpoch): a later Sync's dub is not the one it fixed. */
  epoch: string | null;
  /** Each changed line as Sync left it and as Auto-fix left it, so one line can be put back on its own. */
  lines: Record<string, { before: AutoFixLineState; after: AutoFixLineState }>;
}

export interface AutoRetakeRun {
  state: 'running' | 'done' | 'stopped';
  /** Lines done, of those planned. */
  done: number;
  of: number;
  /** Credits spent so far, about (characters read × the model's cost). */
  credits: number;
  /** The line being read now. */
  current?: string;
  /** Lines not read because the next read would have gone over the ceiling. */
  held?: number;
  /** New takes not used because they didn't sound like the line. */
  rejected?: number;
}

/** One line's place in the project: its bank line, its unit in Sync's report, its edit and the take it plays. */
interface AutoFixLineState {
  line: SyncBankLine | null;
  unit: SyncUnitReport | null;
  edit: SyncEdits[string] | null;
  active: string | null;
}

const autoFixLineState = (job: Pick<BatchJob, 'syncBank' | 'syncBaseReport' | 'syncEdits' | 'syncTakes'>, key: string): AutoFixLineState => ({
  line: job.syncBank?.lines.find((l) => l.key === key) ?? null,
  unit: job.syncBaseReport?.units.find((u) => u.key === key) ?? null,
  edit: job.syncEdits?.[key] ?? null,
  active: job.syncTakes?.[key]?.active ?? null,
});

const sameLineState = (a: AutoFixLineState, b: AutoFixLineState) => a.line === b.line && a.active === b.active && JSON.stringify(a.edit) === JSON.stringify(b.edit);

interface QueuedDub {
  jobId: string;
  options: SyncOptions;
  voice: DubVoice;
  /** Sync from scratch: every line voiced anew, nothing kept from the dub before. */
  fresh?: boolean;
}

/** Hands a file to the browser's save. */
const saveAudioFile = (file: Blob, fileName: string) => {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * A project as saved (in IndexedDB or a project file), ready to open: object URLs die with the
 * page, so each saved file gets a new one, and the buffers decode from them.
 */
/** How old a lost translation may be and still be asked for: the backend keeps a finished one 30 minutes after it ends. */
const LOST_TRANSLATION_MS = 2 * 60 * 60_000;
/** A short key for a text (the translation prompt), to tell whether it changed. */
const textKey = (text: string) => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}:${h.toString(36)}`;
};

const reviveSavedJob = (stale: BatchJob): BatchJob => {
  // Saved before Sync kept its own file: the dub's slot holds the synced dub, and the unsynced one is gone.
  const job =
    stale.syncReport && stale.synthesizedBlob && !stale.syncedBlob
      ? { ...stale, syncedBlob: stale.synthesizedBlob, synthesizedBlob: null }
      : stale;
  // A project saved with a style since removed translates with the default from now on.
  const promptChoice = job.promptPresetId ? currentPromptChoice(job.promptPresetId, job.customPrompt) : null;
  return {
    ...job,
    ...(promptChoice && { promptPresetId: promptChoice.presetId, customPrompt: promptChoice.prompt }),
    // Before a transcript this was only the last pick of the old Spoken in menu, not what the file speaks.
    ...(!job.detectedLanguage && !job.segments?.length && { sourceLanguage: '' }),
    synthesizedAudioUrl: job.synthesizedBlob ? URL.createObjectURL(job.synthesizedBlob) : null,
    syncedAudioUrl: job.syncedBlob ? URL.createObjectURL(job.syncedBlob) : null,
    srtUrl: job.srtBlob ? URL.createObjectURL(job.srtBlob) : null,
    // A dub or sync in flight ended with the page; it leaves what there was, as a cancel does,
    // and Dub offers to resume it: the lines it voiced were kept on disk.
    ...(job.status === ProcessingStatus.SYNTHESIZING_AUDIO && { syncInterrupted: true }),
    status:
      job.status === ProcessingStatus.SYNTHESIZING_AUDIO
        ? job.synthesizedBlob || job.syncedBlob
          ? ProcessingStatus.COMPLETED
          : ProcessingStatus.IDLE
        : job.status,
  };
};

/**
 * The cues after an edit, as a step Undo can take back. A cut, join or moved
 * cut changes the synced lines it touches: Sync again places them anew.
 */
const withReviewStep = (job: BatchJob, next: AudioSegment[]): Partial<BatchJob> => {
  const { history, segments } = recordReviewStep(job.reviewHistory, job.segments, next);
  return { segments, reviewHistory: history, ...syncPendingAfter(job, segments) };
};

/** A Dhvani JSON read from disk, as opening it or Update script takes it. */
type ProjectJsonFile = PendingProjectJson & {
  id: string;
  /** The id of the project it was saved from. */
  projectId: string;
  signoffs: ReturnType<typeof readProjectJson>['signoffs'];
};

/** Why a script file can't go on a project, or null when it can. */
const scriptUpdateProblem = (job: BatchJob, project: ProjectJsonData): string | null => {
  if (!hasTranscript(project.segments || [])) return 'This file has no transcript to update the script with.';
  if (project.targetSource === 'pending') {
    return "This script isn't translated yet, so it would empty the dub's lines. Translate it, then save the file again.";
  }
  if (project.language && job.language && project.language !== job.language) {
    return `This script is in ${project.language}, but this project is dubbed in ${job.language}.`;
  }
  if (job.status === ProcessingStatus.SYNTHESIZING_AUDIO) return 'A dub is running on this project. Update the script once it finishes.';
  return null;
};

/** What Update script takes from the file besides the cues: the transcript's own fields, where the file has them. */
const SCRIPT_FIELDS = ['originalSrt', 'translatedSrt', 'targetSource', 'sourceLanguage', 'detectedLanguage', 'transcriptCuts'] as const;

export default function App() {
  // --- STATE ---
  const [queue, setQueue] = useState<BatchJob[]>([]);
  /** The projects as they are now, for work that finishes after the render that started it. */
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const [activeJobId, setOpenJobId] = useState<string | null>(null);
  /** Where the project being left is, noted before another opens (services/openProjects.ts). */
  const leaveProject = useRef<(to: string | null) => void>(() => {});
  const setActiveJobId = useCallback((id: string | null) => {
    leaveProject.current(id);
    setOpenJobId(id);
  }, []);
  /** The projects opened since the app started, the one open before this, and where each was left. */
  const [openProjects, setOpenProjects] = useState<string[]>([]);
  const [previousProject, setPreviousProject] = useState<string | null>(null);
  const [doneWork, setDoneWork] = useState<string[]>([]);
  const places = useRef(new Map<string, Place>());
  /** A project being gone back to, until it is as it was left. */
  const [comingBack, setComingBack] = useState<{ id: string; place: Place } | null>(null);
  /** The Add video window (Mock 2): a big video being added, or a project's video to make smaller. */
  const [addVideo, setAddVideo] = useState<{
    file: File;
    info: { duration: number; width: number; height: number } | null;
    encoder: string | null;
    mode: 'adding' | 'existing';
    attachTo?: string;
    jobId?: string;
  } | null>(null);
  /** Smaller video copies being made, by project, as far as each has got. */
  const [smallerRuns, setSmallerRuns] = useState<Record<string, SmallerRun>>({});
  const smallerControllers = useRef(new Map<string, AbortController>());
  /** Projects whose sound is being read in the background, and how much of the file has gone to the server. */
  const [readings, setReadings] = useState<Record<string, { sent: number; total: number; startedAt: number }>>({});
  /** Projects whose original addProject is reading, so opening them does not read it a second time. */
  const originalLoads = useRef(new Set<string>());
  /**
   * A project's original being read, by id: settles with it once read (null when it could not be).
   * Transcribe waits on it, so a video's sound kept on the server goes in place of the video.
   */
  const originalReading = useRef(new Map<string, Promise<WaveAudio | null>>());
  const noteOriginalReading = (jobId: string, reading: Promise<WaveAudio | null>) => {
    originalReading.current.set(jobId, reading);
    void reading.finally(() => {
      if (originalReading.current.get(jobId) === reading) originalReading.current.delete(jobId);
    });
  };
  /** A Dhvani JSON being opened, waiting for the user to pick its media. */
  const [pendingProjectJson, setPendingProjectJson] = useState<ProjectJsonFile | null>(null);
  /** A Dhvani JSON waiting to go on a project being dubbed (Update script). */
  const [pendingScriptUpdate, setPendingScriptUpdate] = useState<(ProjectJsonFile & { jobId: string }) | null>(null);
  /** The media last read for it, so opening doesn't decode it twice. */
  const pickedMediaRef = useRef<{ file: File; analysis: Awaited<ReturnType<typeof loadOriginal>> } | null>(null);

  // Audio Playback State
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  // What the player plays (and so which track is soloed), kept across restarts.
  const [trackMode, setTrackMode] = useState<AudioTrackMode>(() => {
    try {
      const saved = localStorage.getItem('dhvani_track_mode');
      return saved === 'source' || saved === 'both' ? saved : 'synth';
    } catch {
      return 'synth';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('dhvani_track_mode', trackMode);
    } catch {
      /* Storage off: the mode lasts until the app closes. */
    }
  }, [trackMode]);

  // Modals & Settings
  const [isVoiceSettingsOpen, setIsVoiceSettingsOpen] = useState<boolean>(false);
  const [isQueueModalOpen, setIsQueueModalOpen] = useState<boolean>(false);
  const [isPhoneticKeyboardOpen, setIsPhoneticKeyboardOpen] = useState<boolean>(false);
  const [keyboardActiveSegment, setKeyboardActiveSegment] = useState<AudioSegment | null>(null);

  /*
   * How much expression a dub is voiced with: Off (as written, the voice's own settings), Neutral (calm and
   * even, no tags) or Natural (tagged from the source audio). Off by default. Expressive, saved before it
   * was removed, opens as Natural; so does Enhance emotion from before Expression was one setting.
   */
  const [voiceExpression, setVoiceExpression] = useState<VoiceExpression>(() => {
    try {
      const saved = savedVoiceExpression(localStorage.getItem('dhvani_voice_expression'));
      if (saved) return saved;
      if (localStorage.getItem('dhvani_emotion_enhance') === 'true') return 'natural';
    } catch {}
    return 'off';
  });

  // Whether a dub's passages are brought to one loudness. On by default; off keeps each at the level it was voiced at.
  const [dubMatchLoudness, setDubMatchLoudness] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhvani_dub_match_loudness') !== 'false';
    } catch {
      return true;
    }
  });

  // Whether the backend may steady a long dub's stability on the voice's own settings. On by default.
  const [tuneStability, setTuneStability] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhvani_tune_stability') !== 'false';
    } catch {
      return true;
    }
  });
  const handleTuneStabilityChange = useCallback((enabled: boolean) => {
    setTuneStability(enabled);
    try {
      localStorage.setItem('dhvani_tune_stability', String(enabled));
    } catch {}
  }, []);
  // ElevenLabs' audio effects on the dub, its retakes included: distance and filter, none unless added.
  const [dubEffects, setDubEffects] = useState<AudioEffects | null>(() => {
    try {
      return cleanEffects(JSON.parse(localStorage.getItem('dhvani_dub_audio_effects') || 'null'), DUB_EFFECT_KINDS);
    } catch {
      return null;
    }
  });
  const handleDubEffectsChange = useCallback((effects: AudioEffects | null) => {
    const next = cleanEffects(effects, DUB_EFFECT_KINDS);
    setDubEffects(next);
    try {
      if (next) localStorage.setItem('dhvani_dub_audio_effects', JSON.stringify(next));
      else localStorage.removeItem('dhvani_dub_audio_effects');
    } catch {}
  }, []);
  /** What the last dub or sync changed about the stability, shown in Voice Settings. */
  const [lastStabilityAdjustment, setLastStabilityAdjustment] = useState<StabilityAdjustment | null>(null);

  // How a mix of several voices that peaks above full scale is written: as summed in float, or turned down.
  const [mixPeak, setMixPeak] = useState<MixPeakMode>(() => {
    try {
      return localStorage.getItem('dhvani_mix_peak') === 'lower' ? 'lower' : 'float';
    } catch {
      return 'float';
    }
  });

  const handleMixPeakChange = useCallback((mode: MixPeakMode) => {
    setMixPeak(mode);
    try {
      localStorage.setItem('dhvani_mix_peak', mode);
    } catch {}
  }, []);

  /**
   * What a transcription is asked for: speakers are always told apart (2026-12-10), so a
   * second voice shows in the transcript. There is no Speakers setting to pick first.
   */
  const speakerOptions = useMemo(() => ({ diarize: true }), []);

  const handleDubMatchLoudnessChange = useCallback((enabled: boolean) => {
    setDubMatchLoudness(enabled);
    try {
      localStorage.setItem('dhvani_dub_match_loudness', String(enabled));
    } catch {}
  }, []);

  const handleVoiceExpressionChange = useCallback((expression: VoiceExpression) => {
    setVoiceExpression(expression);
    try {
      localStorage.setItem('dhvani_voice_expression', expression);
    } catch {}
  }, []);

  /*
   * Voice expression Natural heard ahead of Dub (services/expressionPrep.ts):
   * the one run in the background, its count for the chip on Review, the
   * projects whose run the user stopped or that failed (they wait for a
   * press), and the tags heard so far ahead of the saved project, so a dub
   * pressed mid-run uses them at once.
   */
  const expressionRunRef = useRef<{ jobId: string; controller: AbortController; done: Promise<void> } | null>(null);
  const [expressionRun, setExpressionRun] = useState<{ jobId: string; heard: number; total: number; startedAt: number } | null>(null);
  const [expressionHeld, setExpressionHeld] = useState<Record<string, string>>({});
  /** The tag rules the server hears Natural with now; lines heard with older rules are heard again. Undefined until asked. */
  const [expressionRules, setExpressionRules] = useState<string | undefined>(undefined);
  const expressionRulesRef = useRef<string | undefined>(undefined);
  const noteExpressionRules = (rules: string | undefined) => {
    if (!rules || rules === expressionRulesRef.current) return;
    expressionRulesRef.current = rules;
    setExpressionRules(rules);
  };
  /** Asks the server for its tag rules once it is needed; undefined if it can't say. */
  const loadExpressionRules = async () => {
    if (!expressionRulesRef.current) noteExpressionRules(await fetchTagRules());
    return expressionRulesRef.current;
  };
  // The project whose background run just finished, shown as "Tags ready" for a moment.
  const [expressionDone, setExpressionDone] = useState<string | null>(null);
  const expressionLiveRef = useRef<Record<string, ExpressionTags>>({});
  // What Expression did for the Dub & sync running now, for its progress page.
  const [syncExpressionNote, setSyncExpressionNote] = useState<string | null>(null);

  // Whether Roman-to-Indic conversion is on as you type across the app.
  const [isGlobalPhoneticEnabled, setIsGlobalPhoneticEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhvani_global_phonetic') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleGlobalPhonetic = useCallback((enabled: boolean) => {
    setIsGlobalPhoneticEnabled(enabled);
    try {
      localStorage.setItem('dhvani_global_phonetic', String(enabled));
    } catch {
      // ignore storage errors
    }
  }, []);
  /** The Translation style window, on the tab it was opened on. */
  const [styleWindow, setStyleWindow] = useState<StyleTab | null>(null);
  useEffect(() => onOpenStyleWindow(setStyleWindow), []);
  const [isVoiceChangerOpen, setIsVoiceChangerOpen] = useState<boolean>(false);
  /** A voice-over recorded in Video edit, sent to the Voice changer: who takes it back. */
  const [voiceChangeTake, setVoiceChangeTake] = useState<{ file: File; onDone: (file: File) => void } | null>(null);
  const [isTextToSpeechOpen, setIsTextToSpeechOpen] = useState<boolean>(false);
  const [isPauseSensitivityOpen, setIsPauseSensitivityOpen] = useState<boolean>(false);
  /** Bumped by Sync settings in the header's menu; the wizard opens the window on each new value. */
  const [syncSettingsRequest, setSyncSettingsRequest] = useState(0);
  /** API & translation engine dialog, opened from the header's API Settings button. */
  const [isApiSettingsOpen, setIsApiSettingsOpen] = useState<boolean>(false);

  // Translation Prompt & Persona Settings
  // A style saved before it was removed reads as the default, prompt and all.
  const [savedPromptChoice] = useState(() => {
    try {
      return currentPromptChoice(localStorage.getItem('dhvani_prompt_preset_id'), localStorage.getItem('dhvani_custom_prompt'));
    } catch {
      return currentPromptChoice(DEFAULT_PROMPT_PRESET_ID, null);
    }
  });
  const [promptPresetId, setPromptPresetId] = useState<string>(savedPromptChoice.presetId);
  const [customPrompt, setCustomPrompt] = useState<string>(savedPromptChoice.prompt);

  /** The style a new project in `language` starts with: the user's own one last used for it, else the app-wide choice. */
  const newStyle = (language: string) => {
    const choice = styleChoiceFor(language, { presetId: promptPresetId, prompt: customPrompt });
    return { promptPresetId: choice.presetId, customPrompt: choice.prompt };
  };
  /** The style a project is written in. One made by Dub many or an AI app has none set: it takes its language's. */
  const styleOf = (job: BatchJob | null): { promptPresetId: string; customPrompt: string } =>
    job?.promptPresetId ? { promptPresetId: job.promptPresetId, customPrompt: job.customPrompt || customPrompt } : newStyle(job?.language || selectedLanguage);
  const [, setStylePicked] = useState(0);

  // Speech synthesis runs on ElevenLabs; it is the only engine.
  const [elApiKey, setElApiKey] = useState<string>(() => {
    // Clear any key left over from when this modal still edited one locally.
    try {
      localStorage.removeItem('elApiKey');
    } catch {
      // ignore storage errors
    }
    return '';
  });
  const [elVoiceId, setElVoiceId] = useState<string>(() => {
    try {
      return localStorage.getItem('elVoiceId') || '21m00Tcm4TlvDq8ikWAM'; // Rachel default
    } catch {
      return '21m00Tcm4TlvDq8ikWAM';
    }
  });
  /** The main voice last picked by hand, by engine (never one Auto cast put in). */
  const [pickedVoices, setPickedVoices] = useState(() => readVoicesByEngine(PICKED_VOICE_STORAGE_KEY));
  // Only one engine is on at a time: its voices are offered and it speaks the dub.
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>(() => {
    try {
      const saved = localStorage.getItem(VOICE_ENGINE_STORAGE_KEY);
      if (saved === 'cartesia' || saved === 'elevenlabs') return saved;
      return engineOfVoice(localStorage.getItem('elVoiceId'));
    } catch {
      return 'elevenlabs';
    }
  });
  const [elModelId, setElModelId] = useState<string>(() => {
    try {
      return localStorage.getItem('elModelId') || DEFAULT_ELEVENLABS_MODEL;
    } catch {
      return DEFAULT_ELEVENLABS_MODEL;
    }
  });
  const [elModels, setElModels] = useState<ElevenLabsModel[]>(ALL_ELEVENLABS_MODELS);
  // The format a dub is voiced in (Dub step: Audio quality). WAV 48 kHz unless the user picks another.
  const [dubAudioQuality, setDubAudioQuality] = useState<DubAudioQuality>(() => {
    try {
      const saved = localStorage.getItem('dhvani_dub_audio_quality');
      return isDubAudioQuality(saved) ? saved : DEFAULT_DUB_AUDIO_QUALITY;
    } catch {
      return DEFAULT_DUB_AUDIO_QUALITY;
    }
  });
  // Formats the ElevenLabs plan refused, so the next dub starts in one it allows. Picking a quality again tries it again.
  const [refusedQualities, setRefusedQualities] = useState<ReadonlySet<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('dhvani_dub_refused_qualities') || '[]');
      return new Set(Array.isArray(saved) ? saved.filter(isDubAudioQuality) : []);
    } catch {
      return new Set();
    }
  });
  const refuseQuality = useCallback((format: string) => {
    setRefusedQualities((prev) => {
      const next = new Set(prev).add(format);
      try {
        localStorage.setItem('dhvani_dub_refused_qualities', JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }, []);
  const handleDubAudioQualityChange = useCallback((quality: DubAudioQuality) => {
    setDubAudioQuality(quality);
    setRefusedQualities(new Set());
    setDubQualityNotices({});
    try {
      localStorage.setItem('dhvani_dub_audio_quality', quality);
      localStorage.removeItem('dhvani_dub_refused_qualities');
    } catch {}
  }, []);
  // Null means "use the voice's own ElevenLabs settings", as the website does;
  // only a deliberate change in Voice Settings stores an override.
  const [elVoiceSettings, setElVoiceSettings] = useState<ElevenLabsVoiceSettings | null>(() => {
    try {
      const saved = localStorage.getItem(VOICE_SETTINGS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });
  const [availableVoices, setAvailableVoices] = useState<Voice[]>(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(VOICE_LIBRARY_CACHE_KEY) || '[]');
      if (Array.isArray(cached)) return cached;
    } catch {}
    return [];
  });
  const [isLoadingVoices, setIsLoadingVoices] = useState<boolean>(false);
  // False until the first library fetch has finished, or there is nothing to fetch.
  const [voicesSettled, setVoicesSettled] = useState<boolean>(false);

  /*
   * The dub in flight (a sync): one at a time, whichever project is open.
   * Its project, its progress, and what cancelling it needs. A Dub pressed
   * on another project meanwhile waits in `dubQueue` and starts on its own
   * once this one ends, with the voice that was set when it was pressed.
   */
  const [syncingJobId, setSyncingJobId] = useState<string | null>(null);
  const [dubQueue, setDubQueue] = useState<QueuedDub[]>([]);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [isCancellingSync, setIsCancellingSync] = useState(false);
  // Why a project's last dub came out in another format than the one chosen in Audio quality.
  const [dubQualityNotices, setDubQualityNotices] = useState<Record<string, string | null>>({});
  /** The setup problem whose note the user put away; another one shows again. */
  const [hiddenIssue, setHiddenIssue] = useState<string | null>(null);
  /** The last save to this computer that failed, until one succeeds or the user closes the notice. */
  const [saveFailure, setSaveFailure] = useState<{ jobId: string; message: string } | null>(null);
  /** Projects on this computer that could not be read at start: left on disk untouched, the rest opened. */
  const [unreadableProjects, setUnreadableProjects] = useState<string[]>([]);
  /** The synced line whose takes are being voiced (one at a time). */
  const [syncTakesBusy, setSyncTakesBusy] = useState<{ jobId: string; key: string } | null>(null);
  const [retakeProgress, setRetakeProgress] = useState<Record<string, RetakeVoiceProgress | undefined>>({});
  // Sync again asked for on a dub with unlocked hand edits: waits for the user to lock them or let them go.
  const [syncGuard, setSyncGuard] = useState<(SyncAgainGuardState & { jobId: string; options: SyncOptions }) | null>(null);
  // Sync from scratch asked for: waits for the user to confirm what it drops.
  const [scratchConfirm, setScratchConfirm] = useState<(SyncFromScratchState & { jobId: string; options: SyncOptions }) | null>(null);
  // Auto-fix's last run on each project (services/autoDirector.ts), with each changed line as it was, to put back.
  const [autoFixRuns, setAutoFixRuns] = useState<Record<string, AutoFixRun>>({});
  // The same, for work that outlives a render (Auto-fix's retakes).
  const autoFixRunsRef = useRef(autoFixRuns);
  autoFixRunsRef.current = autoFixRuns;
  // Projects Auto-fix is working out now, off the page (services/autoFixRun.ts), and the run each waits on.
  const [autoFixWorking, setAutoFixWorking] = useState<Record<string, boolean>>({});
  const autoFixWorkRef = useRef<Record<string, Promise<unknown>>>({});
  const autoFixSettledRef = useRef<(jobId?: string) => Promise<void>>(async () => undefined);
  // Stop pressed on Auto-fix's retakes, by project: no new read starts.
  const autoRetakeStopRef = useRef<Record<string, boolean>>({});
  // Projects whose Sync just ended with Auto-fix after Sync on: it runs once the synced dub is in the project.
  const autoFixAfterSyncRef = useRef<Map<string, AutoFixLimits>>(new Map());
  /** Projects just dubbed, which the user's end slide goes on by itself (services/endSlideStore.ts). */
  const endSlideAfterSyncRef = useRef<Set<string>>(new Set());
  // `readJobId`: the continuous read in flight before the lines are placed, if the dub is voiced that way.
  const syncRunRef = useRef<{ jobId: string; projectId: string; controller: AbortController; readJobId?: string } | null>(null);
  /** The continuous read's progress, while the script is voiced in one take; null otherwise. */
  const [readProgress, setReadProgress] = useState<DubProgress | null>(null);
  /** One seed per dub session, so a second Sync reuses the lines the first one voiced. */
  const syncSeedRef = useRef<Record<string, number>>({});
  /**
   * Edit timing: whether the synced dub has caught up with the edits. An edit
   * is shown at once and rendered a moment later, once the user stops editing.
   */
  const [syncEditStatuses, setSyncEditStatuses] = useState<Record<string, SyncEditStatus>>({});
  const setSyncEditStatus = useCallback(
    (jobId: string, status: SyncEditStatus) => setSyncEditStatuses((all) => ({ ...all, [jobId]: status })),
    []
  );
  /** Each project's edit render, waiting or running; one project's never stops another's. */
  const syncEditRunsRef = useRef<Record<string, { timer: number | null; controller: AbortController | null; begin: () => Promise<void>; input: SyncEditRenderInput }>>({});
  // A take put in the dub, and a run of retakes, render once at their end (services/renderHold.ts).
  const [renderHoldsEnded, setRenderHoldsEnded] = useState(0);
  const scheduleRenderRef = useRef<(jobId: string, input: SyncEditRenderInput) => void>(() => {});
  const [renderHold] = useState(() =>
    createRenderHold<SyncEditRenderInput>((jobId, input) => {
      if (input) scheduleRenderRef.current(jobId, input);
      // Nothing was kept: a dub left due meanwhile (a Sync stopped halfway) is looked at again.
      else setRenderHoldsEnded((n) => n + 1);
    })
  );
  /** The transcriptions in flight, by project: what cancelling each needs, and its stage message. */
  const transcribeRunsRef = useRef<Record<string, AbortController>>({});
  const [transcriptions, setTranscriptions] = useState<Record<string, string>>({});
  /** The project whose transcription the user just cancelled, for the note in Source & voice. */
  const [cancelledTranscriptionJob, setCancelledTranscriptionJob] = useState<string | null>(null);


  /** What the local backend reports it can do; null until probed, or if offline. */
  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);
  const [backendChecked, setBackendChecked] = useState<boolean>(false);
  const [backendSettings, setBackendSettings] = useState<BackendSettings | null>(null);

  // How a Cartesia voice is voiced: one set for the dub, the Sync tab and the studio.
  const [cartesiaPrefs, setCartesiaPrefs] = useState<CartesiaVoicePrefs>(readCartesiaPrefs);
  /** With the model resolved: the one picked, else the server's, else the newest Sonic. */
  const cartesiaVoice = useMemo<CartesiaVoicePrefs>(
    () => ({
      ...cartesiaPrefs,
      modelId: cartesiaPrefs.modelId || backendSettings?.server?.values.cartesiaTtsModel || CARTESIA_MODELS[0].id,
    }),
    [cartesiaPrefs, backendSettings]
  );
  const cartesiaModelName = CARTESIA_MODELS.find((m) => m.id === cartesiaVoice.modelId)?.name || cartesiaVoice.modelId;
  const handleCartesiaPrefsChange = useCallback((prefs: CartesiaVoicePrefs) => {
    setCartesiaPrefs(prefs);
    saveCartesiaPrefs(prefs);
  }, []);

  /** Set when the user closes the first-run window to work without the missing keys. */
  const [setupDismissed, setSetupDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dhvani_setup_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  // Target Dubbing Language State (Persistent across sessions & new jobs)
  const [selectedLanguage, setSelectedLanguage] = useState<string>(() => {
    try {
      // Bengali used to be the default. An install still on it from before
      // Hindi became the default moves to Hindi once; choosing Bengali again
      // afterwards sticks.
      if (!localStorage.getItem('dhvani_target_language_default_hindi')) {
        localStorage.setItem('dhvani_target_language_default_hindi', '1');
        if (localStorage.getItem('dhvani_target_language') === 'Bengali') {
          localStorage.setItem('dhvani_target_language', DEFAULT_TARGET_LANGUAGE);
        }
      }
      // A language since dropped from the list falls back to the default.
      const saved = localStorage.getItem('dhvani_target_language');
      return saved && DEFAULT_LANGUAGES.some((l) => l.code === saved) ? saved : DEFAULT_TARGET_LANGUAGE;
    } catch {
      return DEFAULT_TARGET_LANGUAGE;
    }
  });
  /** The translations in flight, by project, with each one's progress (null until the first report). */
  const [translations, setTranslations] = useState<Record<string, RetranslateProgress | null>>({});
  /** Each running translation's stop switch, by project: Cancel aborts it, and the backend is told to stop. */
  const translationStops = useRef(new Map<string, AbortController>());
  /** Backend ids of the translations this page started: never rejoined as lost ones. */
  const translationIdsThisPage = useRef(new Set<string>());
  /** Marks a project as translating and returns the signal its translation listens to for Cancel. */
  const startTranslating = useCallback((jobId: string) => {
    translationStops.current.get(jobId)?.abort();
    const stop = new AbortController();
    translationStops.current.set(jobId, stop);
    setTranslations((all) => ({ ...all, [jobId]: null }));
    return stop.signal;
  }, []);
  const stopTranslating = useCallback((jobId: string, signal?: AbortSignal) => {
    // A newer translation of the same project keeps its own switch.
    if (!signal || translationStops.current.get(jobId)?.signal === signal) translationStops.current.delete(jobId);
    setTranslations(({ [jobId]: _done, ...rest }) => rest);
  }, []);
  /** Cancel: the translation stops, nothing it did is applied, the lines stay as they were. */
  const cancelTranslation = useCallback((jobId: string) => {
    translationStops.current.get(jobId)?.abort();
  }, []);
  /** Progress reports for one project's translation; any that land after it ended are dropped. */
  const translationProgressOf = useCallback(
    (jobId: string) => (progress: RetranslateProgress) => setTranslations((all) => (jobId in all ? { ...all, [jobId]: progress } : all)),
    []
  );

  // Audio HTML Elements
  const sourceAudioRef = useRef<HTMLAudioElement | null>(null);
  const synthAudioRef = useRef<HTMLAudioElement | null>(null);
  const [reviewMuted, setReviewMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);

  // Active Job helper
  const activeJob = useMemo(() => queue.find((j) => j.id === activeJobId) || null, [queue, activeJobId]);
  // Text boxes for the dub's words type phonetically in its language without being handed it.
  useEffect(() => setDubLanguage(activeJob?.language || selectedLanguage), [activeJob?.language, selectedLanguage]);
  const activeJobIdRef = useRef(activeJobId);
  activeJobIdRef.current = activeJobId;

  // What runs on the open project: each kind of work is kept by project, so another project's never shows here.
  const isTranscribing = Boolean(activeJob && activeJob.id in transcriptions);
  const pipelineStatus = (activeJob && transcriptions[activeJob.id]) || '';
  const isTranslatingLanguage = Boolean(activeJob && activeJob.id in translations);
  const translationProgress = (activeJob && translations[activeJob.id]) || null;
  const dubbingHere = Boolean(activeJob && syncingJobId === activeJob.id);
  const dubWaitingHere = Boolean(activeJob && dubQueue.some((dub) => dub.jobId === activeJob.id));
  const syncEditStatus: SyncEditStatus = (activeJob && syncEditStatuses[activeJob.id]) || { state: 'ready' };

  /*
   * The dub voices' speaking rates in the dub language, measured from a short
   * sample read as soon as a voice is picked (services/voiceRate.ts): the main
   * voice, and with several speakers each one's own voice from the cast. Review
   * estimates with them before the first sync, and translation sizes each cue
   * for the voice that will say it.
   */
  const rateVoice = useMemo(
    () => (elVoiceId ? { voiceId: elVoiceId, modelId: elModelId, voiceSettings: elVoiceSettings, cartesia: cartesiaVoice } : null),
    [elVoiceId, elModelId, elVoiceSettings, cartesiaVoice]
  );
  const jobSegments = activeJob?.segments;
  const jobCast = activeJob?.cast;
  // Sync voices the cast only when the cues name more than one speaker, so only then are their voices read.
  const castRateVoices = useMemo<Record<string, VoiceRateVoice>>(
    () =>
      jobSegments && isMultiSpeaker(jobSegments)
        ? Object.fromEntries(Object.entries(jobCast || {}).filter(([, voice]) => voice?.voiceId).map(([speaker, voice]) => [speaker, { voiceId: voice.voiceId }]))
        : {},
    [jobSegments, jobCast]
  );
  const voiceRates = useVoiceRates(rateVoice, castRateVoices, activeJob?.language || selectedLanguage, { apiKey: elApiKey });
  const voiceRate = voiceRates.main;
  const voiceReadAs = useMemo(() => readAsOf(rateVoice, jobCast, activeJob?.language || selectedLanguage), [rateVoice, jobCast, activeJob?.language, selectedLanguage]);
  /*
   * The pace a translation sizes its lines for: each voice's pace as learned
   * from every Sync of it (services/voicePace.ts) once it has said enough,
   * else the sample read. A line sized for the voice's real pace is not sent
   * back as "too long" when it fits, so nothing is shortened for no reason.
   * With no voice picked, or none measured yet, the pace usual in the language:
   * without one no line had a length to keep to.
   */
  const translationRates = useCallback(
    (language: string, cast: BatchJob['cast'] | undefined, segments: AudioSegment[] | undefined) => {
      const paceOf = (voiceId: string) => learnedPace(voicePaceKey(voiceId, isCartesiaVoice(voiceId) ? cartesiaVoice.modelId : elModelId, language))?.syllablesPerSecond;
      const main = (elVoiceId && paceOf(elVoiceId)) || voiceRate.rate?.syllablesPerSecond || usualVoiceRate(language);
      const speakers: Record<string, number> = { ...speakerSyllableRates(voiceRates.speakers) };
      if (segments && isMultiSpeaker(segments)) {
        for (const [name, voice] of Object.entries(cast || {})) {
          const learned = voice?.voiceId ? paceOf(voice.voiceId) : undefined;
          if (learned) speakers[name] = learned;
        }
      }
      return { main, speakers };
    },
    [elVoiceId, elModelId, cartesiaVoice.modelId, voiceRate.rate, voiceRates.speakers]
  );
  /** How fast each speaker's voice reads and pauses, for Voice commas (services/voiceCommas.ts): learned, else the sample read, else usual in the language. */
  const commaPacesFor = useCallback(
    (language: string, cast: BatchJob['cast'] | undefined, segments: AudioSegment[]) => {
      const rates = translationRates(language, cast, segments);
      const several = isMultiSpeaker(segments);
      const pausesOf = (voiceId?: string | null) =>
        voiceId ? learnedPace(voicePaceKey(voiceId, isCartesiaVoice(voiceId) ? cartesiaVoice.modelId : elModelId, language))?.pauses : undefined;
      const mainPauses = pausesOf(elVoiceId);
      const main: CommaPace | null = rates.main > 0 ? { rate: rates.main, pauses: mainPauses } : null;
      const own = new Map<string, CommaPace | null>();
      if (several) {
        for (const [name, voice] of Object.entries(cast || {})) {
          if (voice?.voiceId && voice.voiceId !== elVoiceId) own.set(name, rates.speakers[name] > 0 ? { rate: rates.speakers[name], pauses: pausesOf(voice.voiceId) } : main);
        }
      }
      return (speaker?: string | null): CommaPace | null => own.get(speaker || 'Speaker') ?? main;
    },
    [translationRates, elVoiceId, elModelId, cartesiaVoice.modelId]
  );
  /** The voice a speaker of a job is dubbed in now, and what sets its pace: whether a line would be read as it was last time. */
  const voiceNowOf = (job: BatchJob, segments: AudioSegment[], language: string) => {
    const several = isMultiSpeaker(segments);
    const now = readAsOf(rateVoice, job.cast, language);
    return (speaker?: string | null) => {
      const voiceId = (several && job.cast?.[speaker || 'Speaker']?.voiceId) || elVoiceId;
      return { voiceId, readAs: voiceId ? now[voiceId] : undefined };
    };
  };
  /** The commas the voice gets with each cue of a project now. `reuses`: the lines are cut from its last one read again. */
  const voiceCommasFor = (
    job: BatchJob,
    segments: AudioSegment[],
    options: Pick<SyncOptions, 'join' | 'voiceCommas'>,
    language: string,
    { fresh = false, asVoiced = false, reuses = false }: { fresh?: boolean; asVoiced?: boolean; reuses?: boolean } = {}
  ): CueCommas => {
    return voiceCommasOf({
      segments,
      join: options.join,
      language,
      auto: options.voiceCommas !== false,
      paceOf: commaPacesFor(language, job.cast, segments),
      report: job.syncBaseReport ?? job.syncReport,
      dubCues: reuses ? job.dubLines?.cues : null,
      voiceOf: voiceNowOf(job, segments, language),
      fresh,
      asVoiced,
    });
  };
  const [fitTranslationToVoice, setFitTranslationToVoice] = useState<boolean>(fitsToVoice);
  const handleFitTranslationToVoiceChange = useCallback((on: boolean) => {
    setFitTranslationToVoice(on);
    setFitsToVoice(on);
  }, []);

  // The step on screen. Null follows the job: the step the user last picked on
  // it, else as far as it has got. A pick in the header or wizard is kept on
  // the job, so opening it again lands there.
  const [stepOverride, setStepOverride] = useState<number | null>(null);
  // Dubbing and Sync need a script, so a transcript waiting for the choice
  // stays on Review, where the choice is made.
  const editOnlyHere = isEditOnly(activeJob);
  const awaitingScript = activeJob?.targetSource === 'pending' && !editOnlyHere;
  // A step kept from before only counts once there is a transcript to work on (or the project is Edit only).
  const keptStep = activeJob?.lastStep && (activeJob.lastStep === 1 || editOnlyHere || hasTranscript(activeJob.segments)) ? currentStep(activeJob.lastStep) : null;
  const requestedStep = stepOverride ?? keptStep ?? stepForJob(activeJob);
  // Steps open one at a time: a step is reachable only once the one before it
  // is done, and while a step's work runs every step after it is locked.
  const stepGate = useMemo(
    () =>
      openSteps(activeJob, {
        transcribing: isTranscribing,
        translating: isTranslatingLanguage,
      }),
    [activeJob, isTranscribing, isTranslatingLanguage]
  );
  // Before the first dub the Dub step holds only Dub & sync's progress: it opens from Review's Dub & sync, not from the header or a kept step.
  const dubMade = Boolean(activeJob?.syncedAudioUrl && activeJob?.syncReport);
  const dubOnTheWay = dubbingHere || dubWaitingHere;
  const wantedStep = requestedStep >= 3 && !dubMade && !dubOnTheWay && stepOverride !== 3 ? 2 : requestedStep;
  const activeStep = Math.max(1, Math.min(awaitingScript && wantedStep > 2 ? 2 : wantedStep, stepGate.upTo));
  /** The header's steps: Dub stays shut until there is a dub or one is on its way. */
  const headerGate = useMemo(
    () =>
      stepGate.upTo >= 3 && !dubMade && !dubOnTheWay && activeStep !== 3
        ? { upTo: 2, why: { ...stepGate.why, 3: 'Press Dub & sync on Review to start the dub' } }
        : stepGate,
    [stepGate, dubMade, dubOnTheWay, activeStep]
  );
  useEffect(() => {
    setStepOverride(null);
  }, [activeJob?.id]);

  // ElevenLabs character allowance for the header, refreshed after each dub.
  const [elevenLabsQuota, setElevenLabsQuota] = useState<HeaderQuota | null>(null);
  const refreshQuota = useCallback(() => {
    return validateApiKey(elApiKey)
      .then((res) => {
        const sub = res.isValid ? res.user?.subscription : undefined;
        setElevenLabsQuota(
          sub && sub.character_limit > 0
            ? {
                used: sub.character_count,
                limit: sub.character_limit,
                tier: sub.tier,
                resetUnix: sub.next_character_count_reset_unix,
                extraCredit: !!sub.max_credit_limit_extension || Number(sub.current_overage?.amount) > 0,
                overage: sub.current_overage
                  ? { amount: Number(sub.current_overage.amount) || 0, currency: sub.current_overage.currency || 'usd' }
                  : null,
              }
            : null
        );
      })
      .catch(() => setElevenLabsQuota(null));
  }, [elApiKey]);

  // Cartesia credits used and the gateway budget, fetched when the balance popover opens.
  const [cartesiaUsage, setCartesiaUsage] = useState<CartesiaUsage | null>(null);
  const [gatewayUsage, setGatewayUsage] = useState<GatewayUsage | null>(null);
  const [usageUpdatedAt, setUsageUpdatedAt] = useState<number | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const refreshUsage = useCallback(async () => {
    setUsageLoading(true);
    try {
      const [cartesia, gateway] = await Promise.all([
        getCartesiaUsage(),
        getGatewayUsage(),
        backendHealth?.elevenLabsConfigured ? refreshQuota() : null,
      ]);
      setCartesiaUsage(cartesia);
      setGatewayUsage(gateway);
      setUsageUpdatedAt(Date.now());
    } finally {
      setUsageLoading(false);
    }
  }, [refreshQuota, backendHealth?.elevenLabsConfigured]);

  /** One line describing where translation runs, for the API Settings button. */
  const translationSummary = useMemo(() => {
    const translation = backendSettings?.translation;
    if (!translation) return null;

    if (translation.mode === 'vertex') {
      return `Google Vertex AI — ${translation.models?.[0] || ''}`;
    }
    if (translation.mode === 'gateway') {
      return `Your gateway — ${translation.models?.[0] || 'model not set'}`;
    }
    if (translation.mode === 'google') {
      return `Google Gemini — ${translation.models?.[0] || ''}`;
    }
    return 'No translation engine configured';
  }, [backendSettings]);

  /** The one setup problem most worth surfacing, or null when everything is ready. */
  const backendIssue = useMemo(() => {
    if (!backendChecked) return null;

    if (!backendHealth) {
      return {
        title: 'The local Dhvani backend is not running.',
        detail:
          'Start it from the project folder with "npm run dev" (or "npm run server"). ' +
          'The browser talks only to this local server, which holds your API keys.',
      };
    }

    const missing: string[] = [];
    if (!backendHealth.elevenLabsConfigured) missing.push('ElevenLabs (transcription & voice)');
    if (!backendHealth.geminiConfigured) missing.push('a translation engine');

    if (missing.length > 0) {
      return {
        title: `No key yet for ${missing.join(' and ')}.`,
        detail: backendSettings?.canSaveKeys
          ? 'Opening projects, editing and export work without it.'
          : 'This deployment has key setup disabled, so set these as environment variables on ' +
            'the host running Dhvani and restart it.',
      };
    }

    if (!backendHealth.ffmpegAvailable) {
      return {
        title: 'ffmpeg was not found, so audio will not be extracted from video files.',
        detail:
          'Video still works — the file is sent to ElevenLabs as-is — but installing ffmpeg ' +
          '(or running "npm install" so ffmpeg-static is present) makes video uploads smaller and faster.',
      };
    }

    return null;
  }, [backendChecked, backendHealth, backendSettings]);

  // selectedLanguage is the last language the user picked, not the active
  // job's: the UI already shows `activeJob?.language || selectedLanguage`, so
  // switching to (or restoring) an older job must not overwrite it — new jobs
  // should start in the language the user chose most recently.

  // Overall Duration
  const totalDuration = useMemo(() => {
    if (activeJob?.audioBuffer) return activeJob.audioBuffer.duration;
    if (activeJob?.synthAudioBuffer) return activeJob.synthAudioBuffer.duration;
    if (activeJob?.segments && activeJob.segments.length > 0) {
      return Math.max(...activeJob.segments.map((s) => s.endTime));
    }
    return 0;
  }, [activeJob]);

  /*
   * Probe the local backend once on mount.
   *
   * When the backend already holds an ElevenLabs key, the UI switches to a
   * server-managed placeholder so the user is never asked to paste a key into
   * the browser — the key stays in the backend's environment.
   */
  const probeBackend = useCallback(async () => {
    const [health, settings] = await Promise.all([getBackendHealth(), getBackendSettings()]);

    setBackendHealth(health);
    setBackendSettings(settings);
    setBackendChecked(true);

    if (health?.elevenLabsConfigured) {
      setElApiKey((current) =>
        current && current !== SERVER_MANAGED_KEY ? current : SERVER_MANAGED_KEY
      );
    }

    return health;
  }, []);

  useEffect(() => {
    let cancelled = false;
    probeBackend().catch(() => {
      if (!cancelled) setBackendChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [probeBackend]);

  /*
   * Show the first-run setup only when the backend has no keys AND is able to
   * save them. Behind a proxy, or with ALLOW_KEY_SETUP=false, the banner
   * pointing at environment variables is the right guidance instead.
   */
  const needsSetup =
    backendChecked &&
    !setupDismissed &&
    Boolean(backendHealth) &&
    Boolean(backendSettings?.canSaveKeys) &&
    (!backendHealth?.elevenLabsConfigured || !backendHealth?.geminiConfigured);

  useEffect(() => {
    if (backendHealth?.elevenLabsConfigured) refreshQuota();
  }, [backendHealth?.elevenLabsConfigured, refreshQuota]);

  /** The project the running dub belongs to, by name, for the open project's notes about it. */
  const dubbingJob = syncingJobId ? queue.find((job) => job.id === syncingJobId) : undefined;
  const dubbingProjectName = dubbingJob ? projectName(dubbingJob) : null;

  /** What is running on the active job, for the header's status pill and progress line. */
  const headerActivity = useMemo(() => {
    // Sync runs in the Dub step but keeps going on any step, so the header follows it.
    const dubFraction = syncProgress ? Math.min(0.98, syncFraction(syncProgress)) : null;
    // The pill says one short word; the longer story is its hover tip.
    if (dubbingHere) return { label: isCancellingSync ? 'Cancelling' : 'Dubbing', fraction: dubFraction };
    if (isTranscribing) return { label: 'Transcribing', detail: pipelineStatus.replace(/\.+$/, '') || undefined, fraction: null };
    if (isTranslatingLanguage) {
      const checking = translationProgress?.step === 'check';
      return { label: checking ? 'Checking' : 'Translating', detail: checking ? 'Checking meaning and length' : undefined, fraction: translationFraction(translationProgress) };
    }
    if (dubWaitingHere) return { label: 'Waiting', detail: 'Waiting for another dub to finish', fraction: null };
    // Another project's dub, named in the tip so it isn't taken for this one's.
    if (syncingJobId) return { label: 'Dubbing', detail: dubbingProjectName ? `Dubbing “${dubbingProjectName}”` : 'Dubbing another project', fraction: dubFraction };
    return null;
  }, [dubbingHere, dubWaitingHere, syncingJobId, dubbingProjectName, isCancellingSync, syncProgress, isTranscribing, pipelineStatus, isTranslatingLanguage, translationProgress]);

  const handleDismissSetup = useCallback(() => {
    setSetupDismissed(true);
    try {
      localStorage.setItem('dhvani_setup_dismissed', 'true');
    } catch {
      // ignore storage errors
    }
    // One of the two keys may have been saved before closing.
    probeBackend().catch(() => {});
  }, [probeBackend]);

  const handleSetupComplete = useCallback(() => {
    setSetupDismissed(false);
    try {
      localStorage.removeItem('dhvani_setup_dismissed');
    } catch {
      // ignore storage errors
    }
    probeBackend().catch(() => {});
  }, [probeBackend]);

  // Load saved session on initial mount
  useEffect(() => {
    const loadStorage = async () => {
      try {
        const { jobs: stored, unreadable } = await getAllJobsFromStorage();
        if (unreadable.length > 0) setUnreadableProjects(unreadable);
        if (stored.length > 0) {
          const revived = stored.map(reviveSavedJob);
          // Once: projects not dubbed yet that only copied another one's sync settings start on Auto (services/syncStart.ts).
          const onAuto = new Map(startsOnAuto(revived, lastUsedOptions(), readOptions, localStorage).map((p) => [p.id, p.syncOptions]));
          const saved = revived.map((job) => (onAuto.has(job.id) ? { ...job, syncOptions: onAuto.get(job.id) } : job));
          Promise.all(saved.filter((job) => onAuto.has(job.id)).map((job) => saveJobToStorage(job)))
            .then(() => settled(localStorage))
            .catch((err) => console.warn('The sync settings of some projects could not be saved yet:', err));
          saved.sort(byNewest);
          setQueue(saved);
          // Back to the project that was open, else the newest.
          let lastOpen: string | null = null;
          try {
            lastOpen = localStorage.getItem(OPEN_PROJECT_STORAGE_KEY);
          } catch {}
          setActiveJobId(saved.some((j) => j.id === lastOpen) ? lastOpen : saved[0].id);
        }
      } catch (err) {
        console.warn('Could not load stored session:', err);
      }
    };
    loadStorage();
  }, []);

  useEffect(() => {
    if (!activeJobId) return;
    setOpenProjects((open) => withOpen(open, activeJobId));
    setDoneWork((done) => (done.includes(activeJobId) ? done.filter((id) => id !== activeJobId) : done));
    try {
      localStorage.setItem(OPEN_PROJECT_STORAGE_KEY, activeJobId);
    } catch {}
  }, [activeJobId]);

  // Update storage & state helper
  /** Changes a project, worked out from the project as it is now rather than as the last render saw it. */
  const updateJobWith = useCallback((id: string, change: (job: BatchJob) => Partial<BatchJob>, step: { label?: string; key?: string } = {}) => {
    // An AI app at work here: what it changes is shown thing by thing, and what the user changes meanwhile is told to it.
    const who = changedBy(id, step.label);
    let seen: [BatchJob, BatchJob] | null = null;
    const tell = (before: BatchJob, after: BatchJob, updates: Partial<BatchJob>) => {
      // Undo and Redo go through here too: whether a change stands is read from the project itself.
      if (!who || 'projectHistory' in updates || !HISTORY_FIELDS.some((field) => field in updates)) return;
      const first = seen === null;
      seen = [before, after];
      if (!first) return;
      queueMicrotask(() => {
        const work = aiWork.get().works[id];
        if (!seen || !work) return;
        try {
          const changes = changesBetween(seen[0], seen[1], { label: step.label });
          if (who === 'ai') aiWork.changed(id, work.projectName, work.client, changes);
          else aiWork.userChanged(id, changes.map((c) => c.title));
        } catch (err) {
          // Only what is shown of it: the change itself is made.
          console.warn('The AI app\'s change could not be told apart:', err);
        }
      });
    };
    setQueue((prev) =>
      prev.map((job) => {
        if (job.id === id) {
          const asked = withEndSlideFollowing(job, withCaptionsFollowing(job, change(job)));
          // A dub file put in the project is the dub as it is now: no render of it is due any more.
          const followed = 'syncedBlob' in asked && job.syncRenderDue && !('syncRenderDue' in asked) ? { ...asked, syncRenderDue: false } : asked;
          if (Object.keys(followed).length === 0) return job;
          // Captions a new take left waiting for its words: in this change's own step, or in the step before when it makes none.
          const settled = captionsSettled(job, followed);
          const inStep = settled !== null && HISTORY_FIELDS.some((field) => field in followed);
          const updates = inStep ? { ...followed, subtitleEdits: settled } : followed;
          // Opening a project or moving between its steps isn't working on it.
          const worksOnIt = Object.keys(updates).some((k) => !VIEW_FIELDS.has(k));
          const recorded = withHistoryStep(job, { ...job, ...updates, ...(worksOnIt ? { updatedAt: Date.now() } : {}) }, updates, step);
          const updatedJob = settled && !inStep ? withStepAmended(recorded.job, { subtitleEdits: settled }) : recorded.job;
          tell(job, updatedJob, updates);
          // Another Sync's bank takes the place of this one: it is kept apart, for undo to come back to.
          const leaving = syncIdOf(job);
          const kept = leaving && leaving !== updatedJob.syncEpoch ? syncKeepOf(job) : null;
          if (leaving && kept) {
            saveHistoryBank(id, { epoch: leaving, ...kept }).catch((err) => console.warn('The bank before this Sync could not be kept for undo:', err));
          }
          if (recorded.dropped.length > 0) deleteHistoryBanks(id, recorded.dropped).catch(console.warn);
          saveEditToStorage(updatedJob).then(
            () => setSaveFailure((failure) => (failure?.jobId === id ? null : failure)),
            (err) => {
              console.error('Storage Save Error:', err);
              setSaveFailure({ jobId: id, message: saveFailureMessage(err) });
            }
          );
          return updatedJob;
        }
        return job;
      })
    );
  }, []);

  const updateJob = useCallback(
    (id: string, updates: Partial<BatchJob>, step?: { label?: string; key?: string }) => updateJobWith(id, () => updates, step),
    [updateJobWith]
  );

  /** What the app knows of how the user works, at work in the open project (Tools and settings › Memory). */
  // The names of the user's own styles in the project's language: every place that names its style is drawn again when they come.
  const projectStyle = styleOf(activeJob);
  const [, setStyleShown] = useState<string | null>(null);
  useEffect(() => {
    // The name alone: the same one again draws nothing.
    const changed = () => setStyleShown(ownStyleName(projectStyle.promptPresetId, activeJob?.language || selectedLanguage));
    changed();
    window.addEventListener(STYLES_CHANGED_EVENT, changed);
    return () => window.removeEventListener(STYLES_CHANGED_EVENT, changed);
  }, [projectStyle.promptPresetId, activeJob?.language, selectedLanguage]);
  useEffect(() => {
    // An older backend has no own styles: the app works without.
    void fetchStyles(activeJob?.language || selectedLanguage).catch(() => {});
  }, [activeJob?.language, selectedLanguage]);

  const appMemory = useAppMemory({
    job: activeJob,
    style: projectStyle.promptPresetId,
    language: selectedLanguage,
    voices: availableVoices,
    mainVoice: elVoiceId,
    expression: voiceExpression,
    onExpression: handleVoiceExpressionChange,
    updateJob,
    updateJobWith,
  });
  const memoryRef = useRef(appMemory);
  memoryRef.current = appMemory;
  /** A voice picked by hand that is Sadhguru's, by its name or by who it is for: kept for him in the project's dub language. */
  const keepIfSadhguru = (job: BatchJob | null, voiceId: string, forSadhguru = false) => {
    const voice = availableVoices.find((v) => v.voice_id === voiceId);
    if (forSadhguru || (voice && isSadhguruVoice(voice))) appMemory.keepSadhguruVoice(job, voiceId);
  };
  const keepIfSadhguruRef = useRef(keepIfSadhguru);
  keepIfSadhguruRef.current = keepIfSadhguru;
  const [memoryOpen, setMemoryOpen] = useState(false);
  useEffect(() => {
    const open = () => {
      setMemoryOpen(true);
      memoryRef.current.seenStart();
    };
    window.addEventListener(OPEN_MEMORY_EVENT, open);
    return () => window.removeEventListener(OPEN_MEMORY_EVENT, open);
  }, []);

  /** The Formats window (Tools and settings › Formats, Video edit's Format page). */
  const [formatsOpen, setFormatsOpen] = useState<'list' | 'project' | null>(null);
  const toVideoEdit = useRef(() => {});
  useEffect(() => {
    const open = (e: Event) => setFormatsOpen((e as CustomEvent).detail?.start === 'project' ? 'project' : 'list');
    const use = () => toVideoEdit.current();
    window.addEventListener(OPEN_FORMATS_EVENT, open);
    window.addEventListener(USE_FORMAT_EVENT, use);
    return () => {
      window.removeEventListener(OPEN_FORMATS_EVENT, open);
      window.removeEventListener(USE_FORMAT_EVENT, use);
    };
  }, []);

  /** Saves the project whose save failed again, as it is now. */
  const retrySave = useCallback(() => {
    const job = saveFailure && queueRef.current.find((j) => j.id === saveFailure.jobId);
    if (!job) {
      setSaveFailure(null);
      return;
    }
    saveJobToStorage(job).then(
      () => setSaveFailure(null),
      (err) => setSaveFailure({ jobId: job.id, message: saveFailureMessage(err) })
    );
  }, [saveFailure]);

  /** Video edit, the bar's fourth step: the Dub step with its editor open over it. */
  const [videoEditStep, setVideoEditStep] = useState(false);
  /** Why Video edit cannot open now (no video, no synced dub), from the wizard; null when it can. */
  const [videoEditLocked, setVideoEditLocked] = useState<string | null>(null);
  const handleStepChange = useCallback(
    (step: number) => {
      setComingBack(null);
      if (step === 4) {
        if (stepGate.upTo < 3 || videoEditLocked) return;
        // On Video edit already: the lit step closes Motion over it.
        window.dispatchEvent(new Event(CLOSE_MOTION_EVENT));
        if (activeStep === 3) return setVideoEditStep(true);
        setStepOverride(3);
        if (activeJob && activeJob.lastStep !== 3) updateJob(activeJob.id, { lastStep: 3 });
        // After the Dub step's own effects, which shut the editor on arriving.
        window.setTimeout(() => setVideoEditStep(true), 0);
        return;
      }
      setVideoEditStep(false);
      // A locked step can't be opened, from the header or from any button on the page.
      if (step > stepGate.upTo) return;
      setStepOverride(step);
      if (activeJob && activeJob.lastStep !== step) updateJob(activeJob.id, { lastStep: step });
    },
    [activeJob, updateJob, stepGate.upTo, activeStep, videoEditLocked]
  );
  // Asked for by an event, so read as it is then.
  toVideoEdit.current = () => handleStepChange(4);

  /**
   * The dub language picked. It only sets the language: lines already
   * translated are never sent to translation from here (a pick by mistake
   * used to start a full translation and throw the Sync away). They keep
   * their words, and the user is told to Re-translate or paste a script.
   */
  const handleLanguageChange = useCallback(
    (newLang: string) => {
      setSelectedLanguage(newLang);
      try {
        localStorage.setItem('dhvani_target_language', newLang);
      } catch {
        // ignore storage errors
      }
      if (!activeJob) return;
      const previous = activeJob.language || selectedLanguage;
      // An own style is of one language: the project takes the style last used for the new one.
      const wasOwn = isOwnStyle(styleOf(activeJob).promptPresetId);
      const then = newStyle(newLang);
      updateJob(activeJob.id, { language: newLang, ...(previous !== newLang && (wasOwn || isOwnStyle(then.promptPresetId)) && then) });
      // A transcript still waiting for a choice is only retargeted: the user picks translate or their own script after this.
      if (activeJob.targetSource === 'pending' || previous === newLang) return;
      const hasLines = activeJob.segments?.some((seg) => (seg.textTarget || (seg as any).targetText || '').trim());
      if (!hasLines) return;
      updateJob(activeJob.id, {
        translationWarning:
          activeJob.targetSource === 'custom'
            ? `Your script is in ${previous}, and the dub language is now ${newLang}. Paste a ${newLang} script or translate the transcript from the Translation panel.`
            : `The lines are in ${previous}, and the dub language is now ${newLang}. Re-translate from the Translation panel to translate them; nothing has changed yet.`,
      });
    },
    [activeJob, selectedLanguage, updateJob, promptPresetId, customPrompt]
  );

  // Custom Translation Prompt Handlers
  const handleUpdateTranslationPrompt = useCallback(
    (newPrompt: string, newPresetId: string) => {
      keepStyleChoice(activeJob?.language || selectedLanguage, newPresetId);
      setStylePicked((n) => n + 1);
      // An own style is for its language alone: what the other languages use stays.
      if (!isOwnStyle(newPresetId)) {
        setCustomPrompt(newPrompt);
        setPromptPresetId(newPresetId);
        try {
          localStorage.setItem('dhvani_custom_prompt', newPrompt);
          localStorage.setItem('dhvani_prompt_preset_id', newPresetId);
        } catch {}
      }
      if (activeJob) {
        updateJob(activeJob.id, {
          customPrompt: newPrompt,
          promptPresetId: newPresetId,
        });
      }
    },
    [activeJob, updateJob, selectedLanguage]
  );

  // Re-translate all existing dialogue segments with custom prompt
  const handleRetranslateWithPrompt = useCallback(
    async (overridePrompt?: string, { fast = false, natural = false, pausesAfter = false, threeStep = false }: TranslationModeOptions = {}) => {
      if (!activeJob || !activeJob.segments || activeJob.segments.length === 0) return;
      const style = styleOf(activeJob);
      const own = ownStyleName(style.promptPresetId, activeJob.language || selectedLanguage) !== null;
      // Beside an own style only what is asked for on top of it is sent, and the project keeps its own words.
      const promptToUse = wordsToSend(style.promptPresetId, activeJob.language || selectedLanguage, style.customPrompt, overridePrompt);
      const signal = startTranslating(activeJob.id);
      const jobId = activeJob.id;
      let runId: string | null = null;
      try {
        const targetLang = activeJob.language || selectedLanguage;
        // A translation the page lost (reloaded or closed while it ran) with these same settings:
        // its result is asked for instead of paying for it again. Never one started by this page:
        // that one was replaced or stopped. The backend keeps a finished one for 30 minutes.
        const mode = natural ? (pausesAfter ? 'flow' : 'natural') : fast ? 'fast' : threeStep ? 'threeStep' : 'full';
        const promptKey = textKey(own ? `${style.promptPresetId}\n${promptToUse}` : promptToUse);
        // Dub only part: only its cues are translated; the rest keep their words as they are.
        const toTranslate = cuesInPart(activeJob.segments, activeJob.dubPart);
        const lost = activeJob.translationRun;
        const rejoin = Boolean(
          lost &&
            !translationIdsThisPage.current.has(lost.id) &&
            lost.mode === mode &&
            lost.targetLanguage === targetLang &&
            lost.cueCount === toTranslate.length &&
            lost.promptKey === promptKey &&
            Date.now() - lost.startedAt < LOST_TRANSLATION_MS
        );

        const rates = translationRates(targetLang, activeJob.cast, activeJob.segments);
        // The term list of the last translation into this language with this style: the same words again.
        const kept = activeJob.translationTerms;
        const savedTerms = kept && kept.targetLanguage === targetLang && kept.promptKey === promptKey ? { terms: kept.terms, brief: kept.brief, sample: kept.sample } : null;
        // Text-only retranslation against the existing ElevenLabs timestamps.
        const { segments: translatedPart, translatedSrt, untranslatedCueIds, terms, doubts, threeStep: threeStepSteps } =
          await retranslateCues(toTranslate, {
            sourceLanguage: activeJob.detectedLanguage || activeJob.sourceLanguage,
            targetLanguage: targetLang,
            customPrompt: promptToUse,
            ...(fitTranslationToVoice && rates.main && { voiceRate: rates.main }),
            ...(fitTranslationToVoice && { speakerRates: rates.speakers }),
            speakerGenders: speakerGendersOf(activeJob.speakerProfiles),
            savedTerms,
            fast,
            natural,
            pausesAfter,
            threeStep,
            ...(threeStep && { languageNotes: notesToSend(targetLang), stepModels: stepModelsToSend(), threeStepPrompts: promptsToSend() }),
            ...(rejoin && lost && { jobId: lost.id, rejoin: true }),
            onStart: (id) => {
              runId = id;
              translationIdsThisPage.current.add(id);
              updateJob(jobId, { translationRun: { id, mode, targetLanguage: targetLang, cueCount: toTranslate.length, promptKey, startedAt: rejoin && lost ? lost.startedAt : Date.now() } });
            },
            signal,
            onProgress: translationProgressOf(activeJob.id),
          });
        // Cancelled while the last answer was on its way: nothing is applied.
        if (signal.aborted) return;
        const translatedById = new Map(translatedPart.map((s) => [String(s.id), s]));
        const translatedSegments = activeJob.dubPart ? activeJob.segments.map((s) => translatedById.get(String(s.id)) ?? s) : translatedPart;

        const newScript = translatedSegments
          .map((s) => s.textTarget || (s as any).targetText || '')
          .filter(Boolean)
          .join(' ');

        updateJob(activeJob.id, {
          segments: translatedSegments,
          reviewHistory: startReviewHistory(translatedSegments, BASE_LABELS.translation),
          script: newScript,
          ...(own ? style : { customPrompt: promptToUse }),
          targetSource: 'translated',
          translatedSrt,
          translationWarning: untranslatedWarning(untranslatedCueIds.length),
          untranslatedCueIds: untranslatedCueIds.length ? untranslatedCueIds : null,
          ...NEW_SCRIPT_RESET,
          ...(terms && { translationTerms: { targetLanguage: targetLang, promptKey, ...terms } }),
          // Dub only part: the doubts about lines outside it stay.
          // The Steps window reads these; another mode's translation leaves none.
          threeStepRun: threeStep && threeStepSteps ? { targetLanguage: targetLang, talkRate: threeStepSteps.talkRate, parts: threeStepSteps.steps, at: Date.now(), promptSet: activePromptSet()?.name ?? null } : null,
          translationDoubts: keepDoubts(activeJob.dubPart ? (activeJob.translationDoubts || []).filter((d) => !d.cueIds.some((id) => translatedById.has(String(id)))) : [], doubts),
        });
      } catch (err: any) {
        // Cancelled by the user: no error, the lines stay as they were.
        if (signal.aborted) return;
        console.warn('Retranslate with prompt error:', err);
        reportError(err, {
          title: `Translation to ${activeJob.language || selectedLanguage} failed`,
          safe: 'Your transcription and timestamps are intact. You can also use your own script instead.',
          retry: () => void handleRetranslateWithPrompt(overridePrompt, { fast, natural, pausesAfter, threeStep }).catch(() => {}),
        });
        throw err;
      } finally {
        // Ended here (done, failed or stopped): nothing left on the backend to come back for.
        // Only its own record: a newer translation of the project that replaced it keeps its.
        if (runId) updateJobWith(jobId, (job) => (job.translationRun?.id === runId ? { translationRun: null } : {}));
        stopTranslating(activeJob.id, signal);
      }
    },
    [activeJob, customPrompt, promptPresetId, selectedLanguage, updateJob, updateJobWith, fitTranslationToVoice, translationRates]
  );

  /**
   * Translates only the cues the last translation missed. Every other line,
   * any hand edit and the dub stay as they are; a synced line that changes is
   * left for Sync to place again, the same as a hand edit.
   */
  const handleTranslateMissing = useCallback(async () => {
    const ids = new Set(activeJob?.untranslatedCueIds || []);
    if (!activeJob || ids.size === 0) return;
    const jobId = activeJob.id;
    const missing = activeJob.segments.filter((s) => ids.has(String(s.id)));
    if (missing.length === 0) {
      updateJob(jobId, { translationWarning: null, untranslatedCueIds: null });
      return;
    }
    const signal = startTranslating(activeJob.id);
    try {
      const targetLang = activeJob.language || selectedLanguage;
      const style = styleOf(activeJob);
      const own = ownStyleName(style.promptPresetId, targetLang) !== null;
      const promptToUse = wordsToSend(style.promptPresetId, targetLang, style.customPrompt);
      const promptKey = textKey(own ? `${style.promptPresetId}\n${promptToUse}` : promptToUse);
      const rates = translationRates(targetLang, activeJob.cast, activeJob.segments);
      const kept = activeJob.translationTerms;
      const { segments: done, untranslatedCueIds, doubts } = await retranslateCues(missing, {
        sourceLanguage: activeJob.detectedLanguage || activeJob.sourceLanguage,
        targetLanguage: targetLang,
        customPrompt: promptToUse,
        ...(fitTranslationToVoice && rates.main && { voiceRate: rates.main }),
        ...(fitTranslationToVoice && { speakerRates: rates.speakers }),
        partial: true,
        speakerGenders: speakerGendersOf(activeJob.speakerProfiles),
        savedTerms: kept && kept.targetLanguage === targetLang && kept.promptKey === promptKey ? { terms: kept.terms, brief: kept.brief, sample: kept.sample } : null,
        signal,
        onProgress: translationProgressOf(activeJob.id),
      });
      if (signal.aborted) return;
      // Applied to the job as it is now, in case anything changed while it ran.
      const job = queueRef.current.find((j) => j.id === jobId);
      if (!job) return;
      const stillMissing = new Set(untranslatedCueIds.map(String));
      const byId = new Map(done.filter((s) => !stillMissing.has(String(s.id))).map((s) => [String(s.id), s]));
      const segments = job.segments.map((seg) => {
        const fresh = byId.get(String(seg.id));
        if (!fresh) return seg;
        const text = fresh.textTarget || (fresh as any).targetText || '';
        return { ...seg, textTarget: text, targetText: text, pausedTarget: fresh.pausedTarget };
      });
      const step = recordReviewStep(job.reviewHistory, job.segments, segments, { label: 'Translate missing lines' });
      updateJob(jobId, {
        segments: step.segments,
        reviewHistory: step.history,
        script: segments.map((s) => s.textTarget || (s as any).targetText || '').filter(Boolean).join(' '),
        translationWarning: untranslatedWarning(stillMissing.size),
        untranslatedCueIds: stillMissing.size ? [...stillMissing] : null,
        translationDoubts: keepDoubts(job.translationDoubts || [], doubts),
        ...syncPendingAfter(job, segments),
      });
    } catch (err: any) {
      if (signal.aborted) return;
      updateJob(jobId, { translationWarning: untranslatedWarning(ids.size) });
      reportError(err, { title: `Translating ${ids.size} cue(s) failed`, safe: 'Those cues kept their previous text; nothing else changed.' });
    } finally {
      stopTranslating(activeJob.id, signal);
    }
  }, [activeJob, customPrompt, promptPresetId, selectedLanguage, updateJob, fitTranslationToVoice, voiceRate.rate, voiceRates.speakers]);

  /**
   * The transcript's "Translate" choice. The only place a waiting transcript
   * is sent to the translation engine, and only on the user's click. When the
   * transcript is already in the dub language it becomes the script as-is,
   * the same shortcut the pipeline takes, so no credits are spent on it.
   * `fast` is Fast translate: whole sentences with transcript context; `natural` is
   * Natural: whole sentences first, cut back onto the cues.
   */
  const handleTranslateTranscript = useCallback(async ({ fast = false, natural = false, pausesAfter = false, threeStep = false }: TranslationModeOptions = {}) => {
    if (!activeJob || activeJob.segments.length === 0) return;
    const targetLang = activeJob.language || selectedLanguage;
    const spoken = activeJob.detectedLanguage || activeJob.sourceLanguage || '';
    if (spoken && spoken.toLowerCase() === targetLang.toLowerCase()) {
      const segments = activeJob.segments.map((s) => {
        const text = s.textSource || s.originalText || '';
        return { ...s, textTarget: text, targetText: text };
      });
      updateJob(activeJob.id, {
        segments,
        reviewHistory: startReviewHistory(segments, BASE_LABELS.transcript),
        script: segments.map((s) => s.textTarget).filter(Boolean).join(' '),
        targetSource: 'translated',
        translationWarning: null,
        untranslatedCueIds: null,
      });
      return;
    }
    await handleRetranslateWithPrompt(undefined, { fast, natural, pausesAfter, threeStep });
  }, [activeJob, selectedLanguage, updateJob, handleRetranslateWithPrompt]);

  /** ElevenLabs' lines become the script, as a fresh translation; cues it left empty are listed to translate with Dhvani. */
  const applyElevenLines = useCallback((job: BatchJob, placement: ElevenPlacement, srt: string): Partial<BatchJob> => {
    const missing: string[] = [];
    const segments = job.segments.map((seg) => {
      const line = placement.lines[String(seg.id)];
      if (!line) {
        missing.push(String(seg.id));
        return seg;
      }
      return { ...seg, textTarget: line, targetText: line, pausedTarget: undefined, pauseGuess: undefined };
    });
    return {
      segments,
      reviewHistory: startReviewHistory(segments, "ElevenLabs' translation"),
      script: segments.map((s) => s.textTarget || s.targetText || '').filter(Boolean).join(' '),
      targetSource: 'translated',
      translatedSrt: srt,
      translationWarning: missing.length ? `${missing.length} cue(s) got no words from ElevenLabs. Timestamps are unchanged — translate just those with Dhvani.` : null,
      untranslatedCueIds: missing.length ? missing : null,
      ...NEW_SCRIPT_RESET,
    };
  }, []);
  /** A Compare whose two translations are both wanted on screen once they are ready. */
  const [compareWanted, setCompareWanted] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const elevenTranslationOn = useElevenTranslationEnabled();
  const eleven = useElevenTranslation({
    jobs: queue,
    updateJob,
    updateJobWith,
    apiKey: elApiKey,
    applyLines: applyElevenLines,
    onError: (err) =>
      reportError(err, {
        title: "ElevenLabs' translation could not start",
        safe: 'Nothing changed in the project. You can translate with Dhvani or use your own script instead.',
      }),
    onDone: (jobId, run) => {
      if (run.use === 'compare') setCompareWanted(jobId);
    },
  });
  useEffect(() => {
    if (!compareWanted || activeJob?.id !== compareWanted || compareWanted in translations) return;
    setCompareWanted(null);
    setCompareOpen(true);
  }, [compareWanted, activeJob?.id, translations]);
  const startElevenTranslation = useCallback(
    (use: 'apply' | 'compare') => {
      if (!activeJob) return;
      void eleven.start({ ...activeJob, language: activeJob.language || selectedLanguage }, use);
      // Compare: Dhvani's Natural translation runs at the same time.
      if (use === 'compare') void handleTranslateTranscript({ natural: true }).catch(() => {});
    },
    [activeJob, eleven, handleTranslateTranscript, selectedLanguage]
  );
  const loadElevenCredits = useCallback(() => creditsUsedNow(elApiKey), [elApiKey]);

  /** Records where the target lines came from, e.g. once a pasted script is applied. */
  const handleTargetSourceChange = useCallback(
    (targetSource: TargetSource) => {
      if (!activeJob) return;
      updateJobWith(activeJob.id, (job) => ({
        targetSource,
        // A pasted script replaces whatever the translation reported, and undo stops at it.
        ...(targetSource === 'custom'
          ? {
              translationWarning: null,
              untranslatedCueIds: null,
              translatedSrt: '',
              reviewHistory: startReviewHistory(job.segments, BASE_LABELS.script),
            }
          : {}),
      }));
    },
    [activeJob, updateJobWith]
  );

  /**
   * Transcribes a project's file, which only ever starts when the user asks.
   * Returns the transcript, or null when the user cancelled it: then the
   * request is dropped, which stops the server too (ffmpeg, the upload to
   * ElevenLabs, any retry), and the project is left as it was.
   */
  const runTranscription = async (jobId: string, file: File) => {
    // Transcribing a project again replaces its own transcription in flight; another project's runs on.
    transcribeRunsRef.current[jobId]?.abort();
    const controller = new AbortController();
    transcribeRunsRef.current[jobId] = controller;
    setTranscriptions((all) => ({ ...all, [jobId]: '' }));
    setCancelledTranscriptionJob((cancelled) => (cancelled === jobId ? null : cancelled));
    try {
      // A video's sound the server already keeps for the project goes in place of the video, so a
      // big video is not sent again (nor stopped by the upload limit) while its smaller copy is made.
      // Pressed while that sound is still being read, Transcribe waits for it.
      let original = queueRef.current.find((job) => job.id === jobId)?.audioBuffer;
      const reading = originalReading.current.get(jobId);
      if (file.type.startsWith('video/') && !(isStreamedAudio(original) && original.serverOriginal) && reading) {
        setTranscriptions((all) => ({ ...all, [jobId]: 'Reading the sound first...' }));
        const read = await new Promise<WaveAudio | null>((done, fail) => {
          const stop = () => fail(new DOMException('Transcription cancelled', 'AbortError'));
          if (controller.signal.aborted) return stop();
          controller.signal.addEventListener('abort', stop, { once: true });
          void reading.then(done);
        });
        original = read ?? queueRef.current.find((job) => job.id === jobId)?.audioBuffer;
      }
      const originalId = isStreamedAudio(original) ? original.serverOriginal : undefined;
      return await transcribeOnly(
        file,
        (status) => {
          if (transcribeRunsRef.current[jobId] === controller) setTranscriptions((all) => ({ ...all, [jobId]: status }));
        },
        // ElevenLabs hears which language is spoken.
        '',
        { ...speakerOptions, signal: controller.signal, originalId }
      );
    } catch (err) {
      if (controller.signal.aborted) {
        // Not when a new transcription of the project replaced it.
        if (transcribeRunsRef.current[jobId] === controller) setCancelledTranscriptionJob(jobId);
        return null;
      }
      throw err;
    } finally {
      if (transcribeRunsRef.current[jobId] === controller) {
        delete transcribeRunsRef.current[jobId];
        setTranscriptions(({ [jobId]: _done, ...rest }) => rest);
      }
    }
  };

  /** Stops the open project's transcription, here and on the server. */
  const handleCancelTranscription = () => {
    if (activeJob) transcribeRunsRef.current[activeJob.id]?.abort();
  };

  // Transcribe the raw audio again. It stops at the transcript: the user
  // chooses translate or their own script afterwards. A cancel keeps the transcript there was.
  const handleRetranscribeAudio = useCallback(
    async (overridePrompt?: string) => {
      if (!activeJob || !activeJob.file) return;
      const promptToUse = overridePrompt !== undefined ? overridePrompt : styleOf(activeJob).customPrompt;
      try {
        const targetLang = activeJob.language || selectedLanguage;
        const result = await runTranscription(activeJob.id, activeJob.file);
        if (!result) return;

        updateJob(activeJob.id, {
          language: targetLang,
          sourceLanguage: '',
          detectedLanguage: result.detectedLanguage,
          script: '',
          segments: result.segments,
          customPrompt: promptToUse,
          originalSrt: result.originalSrt,
          translatedSrt: '',
          translationWarning: null,
          untranslatedCueIds: null,
          targetSource: 'pending',
          transcriptCuts: null,
          reviewHistory: null,
          errorMsg: null,
          xmlOutput: '',
          validationResult: null,
          synthesizedAudioUrl: null,
          synthesizedBlob: null,
          srtUrl: null,
          srtBlob: null,
          synthAudioBuffer: null,
          syncedAudioUrl: null,
          syncedBlob: null,
          syncedAudioBuffer: null,
          syncReport: null,
          syncBank: null,
          syncBankBlob: null,
          syncTakes: null,
          syncEdits: null,
          syncBaseReport: null,
          syncBeforeVoiceChange: null,
          syncChangedVoices: null,
          dubStems: null,
          dubMix: null,
          syncedStems: null,
          syncMix: null,
        });
      } catch (err: any) {
        updateJob(activeJob.id, { errorMsg: describePipelineError(err) });
        reportError(err, { title: 'Transcription failed', safe: 'Your file and project are unchanged.' });
        throw err;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeJob, customPrompt, selectedLanguage, speakerOptions, updateJob]
  );

  // Audio source & synth URLs
  const sourceFileUrl = useMemo(() => {
    if (!activeJob?.file) return null;
    return URL.createObjectURL(activeJob.file);
  }, [activeJob?.file]);
  /*
   * In a big video a jump in the sound waits for the picture's key frame too:
   * Play and every click on the ruler stood for half a second to two. Its light
   * copy has the same sound, packet for packet, and jumps at once; it takes
   * over when the player stands still.
   */
  const lightSound = useLightSound(activeJob?.file);
  const [soundFrom, setSoundFrom] = useState<string | null>(null);
  useEffect(() => {
    if (soundFrom !== lightSound && !isPlaying) setSoundFrom(lightSound);
  }, [soundFrom, lightSound, isPlaying]);
  const sourceAudioUrl = lightSound && soundFrom === lightSound ? lightSound : sourceFileUrl;

  /*
   * The second track: the synced dub once there is one, else the dub of a
   * project made before Dub and Sync were one step. Each keeps its own file.
   */
  const playsSynced = Boolean(activeJob?.syncedAudioUrl);
  const synthAudioUrl = (playsSynced ? activeJob?.syncedAudioUrl : activeJob?.synthesizedAudioUrl) || null;
  const synthBufferField = playsSynced ? 'syncedAudioBuffer' : 'synthAudioBuffer';
  // Until there is a dub the original is the only thing to hear, whatever mode was last picked.
  const playMode: AudioTrackMode = synthAudioUrl ? trackMode : 'source';
  // The listening faders of the Dub step; every other step hears both tracks at full level.
  const mixerElements = useMemo(() => ({ source: sourceAudioRef, synth: synthAudioRef }), []);
  const mixer = useTrackMixer(mixerElements, activeStep === 3);
  const wakeMixer = mixer.wake;
  /** Part of each <audio>'s key: a dead sound context takes its elements with it (useTrackMixer). */
  const soundGeneration = mixer.generation;

  /*
   * While Edit timing is open, the dub is played live from the sync's lines
   * (liveDubEngine.ts), as a DAW plays its clips: an edit is heard at once and
   * playback never stops for the render, which carries on in the background
   * for the file. The original stays the clock. So at every speed: at 1.25x
   * and the like the file used to play instead, and a line deleted was heard
   * until the next render was in, over a minute on a two-hour dub (user, 2026-12-27).
   */
  // The bank, as Edit timing opened it: its peaks with its file (a long dub) or decoded whole.
  // Closed (`open` false), it plays on until the file has the last edits: the file from before them still has what was deleted.
  const [timelineAudio, setTimelineAudio] = useState<{ audio: WaveAudio; jobId: string; bankId: string; open: boolean } | null>(null);
  const editTimingAudio =
    timelineAudio && timelineAudio.jobId === activeJobId && timelineAudio.bankId === activeJob?.syncBank?.bankId && (timelineAudio.open || activeStep === 3)
      ? timelineAudio.audio
      : null;
  const handleEditTimingAudio = (audio: WaveAudio | null) =>
    setTimelineAudio((now) => (audio && activeJob?.syncBank ? { audio, jobId: activeJob.id, bankId: activeJob.syncBank.bankId, open: true } : now && { ...now, open: false }));
  const timelinePlaying = playsSynced && Boolean(editTimingAudio && activeJob?.syncBank);
  const liveDub = timelinePlaying;
  /** The timeline is open and the dub plays live, or will once a retake's new bank is read: the file can wait for a pause in the work. */
  const timelineOpenRef = useRef(false);
  timelineOpenRef.current = playsSynced && Boolean(timelineAudio?.open && timelineAudio.jobId === activeJobId && activeJob?.syncBank);
  /*
   * V1 in pieces (services/v1Runs.ts): the original plays from them, by the
   * live dub's own engine, and its element runs on unheard as the clock.
   */
  const liveRuns = timelinePlaying ? activeJob?.videoRuns ?? null : null;
  const liveBed = useMemo(() => (liveRuns ? bedClips(soundRuns(liveRuns)) : []), [liveRuns]);
  const liveRunsRef = useRef(liveRuns);
  liveRunsRef.current = liveRuns;
  const timelineModeRef = useRef(timelinePlaying);
  timelineModeRef.current = timelinePlaying;
  const liveDubRef = useRef(liveDub);
  liveDubRef.current = liveDub;
  /*
   * With several speakers each has a lane in Edit timing: a level, which the
   * file is rendered with and the live dub plays with, and a mute and solo,
   * which only the live dub follows. Mute and solo belong to the project open now.
   */
  const [speakerMonitor, setSpeakerMonitor] = useState<Record<string, SpeakerMonitor>>({});
  useEffect(() => setSpeakerMonitor({}), [activeJobId]);
  const liveBank = useMemo(
    () => (activeJob?.syncBank ? withSpeakerLevels(activeJob.syncBank, activeJob.syncSpeakerLevels) : null),
    [activeJob?.syncBank, activeJob?.syncSpeakerLevels]
  );
  const liveSpeakers = useMemo(() => (liveBank ? [...new Set(liveBank.lines.map((line) => line.speaker))] : []), [liveBank]);
  const liveMulti = Boolean(activeJob?.syncBaseReport?.mix);
  /*
   * Tracks of outside audio under the dub in Edit timing: each file decoded
   * once for the open project, to play live and to draw; a track's mute and
   * solo are for listening, as a speaker's.
   */
  const [trackBuffers, setTrackBuffers] = useState<Record<string, AudioBuffer>>({});
  const trackBuffersRef = useRef(trackBuffers);
  trackBuffersRef.current = trackBuffers;
  const [trackListening, setTrackListening] = useState<Record<string, SpeakerMonitor>>({});
  useEffect(() => {
    setTrackBuffers({});
    setTrackListening({});
  }, [activeJobId]);
  const trackMonitor = useMemo(() => {
    const monitor = { ...trackListening };
    for (const track of activeJob?.syncAudioTracks ?? []) {
      if (track.videoInsertId) monitor[track.id] = { solo: Boolean(monitor[track.id]?.solo), muted: Boolean(track.muted) };
    }
    return monitor;
  }, [activeJob?.syncAudioTracks, trackListening]);
  const trackFiles = useMemo(
    () => Object.fromEntries((activeJob?.syncAudioFiles || []).map(({ blob: _blob, ...info }) => [info.id, info as AudioFileInfo])),
    [activeJob?.syncAudioFiles]
  );
  useEffect(() => {
    const missing = (activeJob?.syncAudioFiles || []).filter((file) => !trackBuffersRef.current[file.id]);
    if (missing.length === 0) return;
    let live = true;
    for (const file of missing) {
      const url = URL.createObjectURL(file.blob);
      decodeAudioBlobUrl(url)
        .then((buffer) => live && setTrackBuffers((all) => (all[file.id] ? all : { ...all, [file.id]: buffer })))
        .catch((err) => console.warn(`Could not read ${file.name} for its track:`, err))
        .finally(() => URL.revokeObjectURL(url));
    }
    return () => {
      live = false;
    };
  }, [activeJob?.syncAudioFiles]);
  /*
   * Solo works as in a DAW: once a speaker's lane or a track is soloed, only
   * what is soloed is heard. The other speakers, the other tracks, the clips
   * of the original, and the original itself go quiet (listening only).
   */
  const speakerSoloed = liveMulti && liveSpeakers.some((speaker) => speakerMonitor[speaker]?.solo);
  const trackSoloed = (activeJob?.syncAudioTracks || []).some((track) => trackMonitor[track.id]?.solo);
  const soloing = speakerSoloed || trackSoloed;
  const soloingRef = useRef(soloing);
  soloingRef.current = soloing;
  /** The speakers not heard now: muted, or left out by a solo. With one speaker it has no lane of its own, so only a solo leaves it out. */
  const liveSilenced = useMemo(
    () => (liveMulti ? silencedSpeakers(liveSpeakers, speakerMonitor, trackSoloed) : new Set<string>(trackSoloed ? liveSpeakers : [])),
    [liveMulti, liveSpeakers, speakerMonitor, trackSoloed]
  );
  /** The tracks not heard now: muted, or left out by a solo. */
  const silencedTracks = useMemo(() => {
    const tracks = activeJob?.syncAudioTracks || [];
    return silencedSpeakers(tracks.map((track) => track.id), trackMonitor, speakerSoloed);
  }, [activeJob?.syncAudioTracks, trackMonitor, speakerSoloed]);
  const liveTrackParts = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined, silenced: Set<string>) =>
    audioParts(edits, tracks, trackFiles)
      .filter(({ track }) => !silenced.has(track))
      .map(({ part, file, track }) => {
        const own = tracks?.find((t) => t.id === track);
        return { part: underTrackLine(part, own?.line), file, track, gain: 10 ** ((own?.gainDb ?? 0) / 20) };
      });
  const liveDubClips = useMemo(
    () =>
      liveDub && liveBank
        ? liveClips(
            liveBank,
            activeJob?.syncEdits,
            liveMulti,
            // The clips of the original have no solo of their own: a solo anywhere leaves them out.
            activeJob && !soloing ? originalParts(activeJob.syncEdits, sourceDurationOf(activeJob)) : [],
            liveSilenced,
            liveTrackParts(activeJob?.syncEdits, activeJob?.syncAudioTracks, silencedTracks)
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liveDub, liveBank, activeJob?.syncEdits, activeJob?.syncBaseReport, activeJob?.audioBuffer, liveSilenced, activeJob?.syncAudioTracks, silencedTracks, trackFiles, soloing]
  );
  /** What the track picked in the player leaves of a mix: the original alone, the dub alone, or both. */
  const heardClips = (dub: LiveClip[]): LiveClip[] => {
    if (liveBed.length === 0) return dub;
    const bed = trackMode === 'synth' || soloing ? [] : liveBed;
    return [...(trackMode === 'source' ? [] : dub), ...bed].sort((a, b) => a.start - b.start);
  };
  const livePlays = useMemo(() => heardClips(liveDubClips), [liveDubClips, liveBed, trackMode, soloing]);
  const heardClipsRef = useRef(heardClips);
  heardClipsRef.current = heardClips;
  const liveDubClipsRef = useRef(livePlays);
  liveDubClipsRef.current = livePlays;
  /** Where Edit timing's timeline ends: its last clip, a muted track's too. */
  const liveEnd = useMemo(
    () =>
      Math.max(
        videoTimelineEnd(activeJob?.videoInserts ?? []),
        ...(activeJob?.videoTexts ?? []).map(item => item.end),
        ...(activeJob?.videoLooks ?? []).map(item => item.end),
        clipsEnd(liveDubClips),
        runsEnd(activeJob?.videoRuns ?? []),
        // V1's sound let run on past its last picture.
        runsEnd(soundRuns(activeJob?.videoRuns ?? [])),
        audioTimelineEnd(activeJob?.syncEdits, activeJob?.syncAudioTracks, trackFiles),
        0
      ),
    [liveDubClips, activeJob?.videoRuns, activeJob?.videoInserts, activeJob?.videoTexts, activeJob?.videoLooks, activeJob?.syncEdits, activeJob?.syncAudioTracks, trackFiles]
  );
  const liveEndRef = useRef(liveEnd);
  liveEndRef.current = liveEnd;
  /** The project's lead-in: seconds of black and silence before the original's 0, played on the page clock. */
  const leadInRef = useRef(0);
  leadInRef.current = Math.max(0, activeJob?.leadIn ?? 0);
  const liveEngineRef = useRef<LiveDubEngine | null>(null);
  const liveDubInputRef = useRef<{
    bank: NonNullable<BatchJob['syncBank']>;
    multiSpeaker: boolean;
    sourceDuration: number;
    silenced: Set<string>;
    soloing: boolean;
    trackParts: (edits: SyncEdits) => ReturnType<typeof liveTrackParts>;
  } | null>(null);
  liveDubInputRef.current = activeJob && liveBank
    ? {
        bank: liveBank,
        multiSpeaker: Boolean(activeJob.syncBaseReport?.mix),
        sourceDuration: sourceDurationOf(activeJob),
        silenced: liveSilenced,
        soloing,
        trackParts: (edits) => liveTrackParts(edits, activeJob.syncAudioTracks, silencedTracks),
      }
    : null;
  // The original, which the clips of it on the dub play from.
  const liveOriginal = activeJob?.audioBuffer ?? null;
  const liveOriginalRef = useRef(liveOriginal);
  liveOriginalRef.current = liveOriginal;
  /** A drag in Edit timing, heard while it lasts; null puts the committed edits back. Nothing re-renders for it. */
  const handleSyncEditDraft = useCallback((edits: SyncEdits | null) => {
    const engine = liveEngineRef.current;
    const input = liveDubInputRef.current;
    if (!engine || !input) return;
    engine.setClips(
      edits
        ? heardClipsRef.current(liveClips(input.bank, edits, input.multiSpeaker, input.soloing ? [] : originalParts(edits, input.sourceDuration), input.silenced, input.trackParts(edits)))
        : liveDubClipsRef.current
    );
  }, []);

  // Sync playback rate to audio elements, including ones mounted after the rate was set
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  useEffect(() => {
    if (sourceAudioRef.current) sourceAudioRef.current.playbackRate = playbackRate;
    if (synthAudioRef.current) synthAudioRef.current.playbackRate = playbackRate;
  }, [playbackRate, sourceAudioUrl, synthAudioUrl, soundGeneration]);

  /*
   * The dub URL whose buffer is being decoded, so the effect below and the
   * dub and sync handlers don't decode the same file twice, and the URL the
   * active job plays now, so a decode that lands after a newer dub is dropped.
   */
  const decodingSynthUrlRef = useRef<string | null>(null);
  const currentSynthUrlRef = useRef<string | null>(synthAudioUrl);
  currentSynthUrlRef.current = synthAudioUrl;
  /** A project's synced dub as it is now, open or not, so a decode that lands after a newer one is dropped. */
  const syncedUrlOf = (jobId: string) => queueRef.current.find((job) => job.id === jobId)?.syncedAudioUrl || null;

  // Re-decode audio buffers if needed
  useEffect(() => {
    if (activeJob && !activeJob.audioBuffer && activeJob.file && !originalLoads.current.has(activeJob.id)) {
      const reading = loadOriginal(activeJob.file, { sensitivity: activeJob.analysisSensitivity ?? 50, gate: activeJob.analysisGate, detect: activeJob.segments.length === 0 });
      noteOriginalReading(activeJob.id, reading.then(({ buffer }) => buffer, () => null));
      reading
        .then(({ buffer, segments }) => {
          updateJob(activeJob.id, {
            audioBuffer: buffer,
            ...(activeJob.segments.length > 0 ? {} : { segments }),
          });
        })
        .catch((e) => {
          console.warn('Audio decode notice:', e);
          if (isOriginalNeedsStep(e)) reportError(e, { title: 'The sound of this project could not be opened', safe: ORIGINAL_SAFE });
        });
    }
    if (activeJob && !activeJob[synthBufferField] && synthAudioUrl && decodingSynthUrlRef.current !== synthAudioUrl) {
      const url = synthAudioUrl;
      const field = synthBufferField;
      decodingSynthUrlRef.current = url;
      // The synced dub is held as peaks only (it can run for hours); an older dub is decoded whole.
      (field === 'syncedAudioBuffer' ? readStreamedAudioUrl(url) : decodeAudioBlobUrl(url))
        .then((buffer) => {
          if (currentSynthUrlRef.current === url) updateJob(activeJob.id, { [field]: buffer });
        })
        .catch((e) => console.warn('Synth decode notice:', e))
        .finally(() => {
          if (decodingSynthUrlRef.current === url) decodingSynthUrlRef.current = null;
        });
    }
  }, [activeJob?.id, synthAudioUrl]);

  /*
   * Decoded audio of projects that are not open is let go once nothing runs on
   * them. A 13-minute project holds about 550 MB of it (original, dub, synced
   * dub), and it piled up per project opened: on a 16 GB Mac that ran out of
   * memory and froze the page (2026-11-09). The effect above decodes it again
   * when the project is opened. The pause leaves an edit render that was just
   * scheduled for the project being left time to finish.
   */
  const workingJobIds = queue
    .filter((job) => WORKING.has(job.status))
    .map((job) => job.id)
    .join(',');
  useEffect(() => {
    const timer = setTimeout(() => {
      setQueue((prev) => {
        let changed = false;
        const next = prev.map((job) => {
          if (job.id === activeJobIdRef.current || WORKING.has(job.status)) return job;
          if (!job.audioBuffer && !job.synthAudioBuffer && !job.syncedAudioBuffer) return job;
          changed = true;
          const released = { ...job, audioBuffer: null, synthAudioBuffer: null, syncedAudioBuffer: null };
          // A callback keeps the whole render it was made in, so the queue from when this project
          // was open (and its audio) lives on in callbacks that have not been made again since.
          // Clearing the old object too is what lets the audio go (seen in a heap snapshot).
          job.audioBuffer = null;
          job.synthAudioBuffer = null;
          job.syncedAudioBuffer = null;
          return released;
        });
        return changed ? next : prev;
      });
    }, RELEASE_CLOSED_AUDIO_MS);
    return () => clearTimeout(timer);
  }, [activeJobId, workingJobIds]);

  /*
   * An original read from the server (a long video's audio, kept in the temp
   * folder while its project is open, services/originalAudio.ts) is let go
   * once no project holds it: closed, released above, deleted, or replaced.
   * Leaving the page lets every one go; any the app could not tell the
   * server about are swept when it starts again.
   */
  const openOriginalsRef = useRef(new Set<StreamedAudio>());
  useEffect(() => {
    const held = new Set(queue.map((job) => job.audioBuffer).filter((audio): audio is StreamedAudio => isStreamedAudio(audio) && Boolean(audio.close)));
    for (const audio of openOriginalsRef.current) if (!held.has(audio) && pickedMediaRef.current?.analysis.buffer !== audio) closeOriginal(audio);
    openOriginalsRef.current = held;
  }, [queue]);
  useEffect(() => {
    const leave = () => openOriginalsRef.current.forEach((audio) => closeOriginal(audio));
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  /*
   * What is open, for the desktop app's freeze notes (desktop/main.cjs
   * STATUS_PING asks every 2 s and keeps the last answer): lengths and counts
   * only, never a name or a word of the script.
   */
  useEffect(() => {
    const page = window as unknown as { __dhvaniStatus?: () => Record<string, unknown> };
    const kind = (audio: WaveAudio | null | undefined) => (!audio ? undefined : isStreamedAudio(audio) ? 'as peaks' : 'decoded whole');
    page.__dhvaniStatus = () => {
      const jobs = queueRef.current;
      const job = jobs.find((j) => j.id === activeJobIdRef.current);
      return {
        seconds: job?.audioMetadata?.duration ?? 0,
        lines: job?.segments?.length ?? 0,
        original: kind(job?.audioBuffer),
        dub: kind(job?.syncedAudioBuffer),
        steps: job?.projectHistory?.steps.length ?? 0,
        projects: jobs.length,
        decoded: jobs.filter((j) => kind(j.audioBuffer) === 'decoded whole' || kind(j.syncedAudioBuffer) === 'decoded whole').length,
      };
    };
    return () => {
      delete page.__dhvaniStatus;
    };
  }, []);

  // --- AUDIO SYNCHRONIZATION ENGINE ---
  /*
   * Everything here reads refs, not render-time values, so a handler that
   * switches the track and then plays in the same click sees the new track.
   *
   * The heard clock: the original in 'source' and 'both' (where the dub is
   * locked to it), the dub in 'synth'. In 'both', once the original has ended
   * the dub is all that is left to hear, so it becomes the clock.
   */
  const playModeRef = useRef<AudioTrackMode>(playMode);
  playModeRef.current = playMode;
  const isPlayingRef = useRef(isPlaying);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  /** A position, on the heard clock, where playback stops by itself: the end of a solo cue. */
  const stopAtRef = useRef<number | null>(null);
  /** Playing was cut by a dead sound context: where to play on, and where to stop, once there is a new one. */
  const playOnRef = useRef<{ at: number; stopAt: number | null } | null>(null);
  /*
   * Edit timing runs on past the end of the original, as a DAW's timeline
   * does: music laid past it is reached and heard (user report, 2026-12-07).
   * The original's element is the clock until it ends; past it, this page
   * clock carries the playhead and the live dub on, to where the last clip
   * ends (liveEndRef), or on and on when played from past that.
   */
  // `at` null: stopped there. `stopAt`: where playing stops by itself (the end of the last clip).
  const overrunRef = useRef<{ t0: number; at: number | null; stopAt: number | null } | null>(null);
  const overrunRate = useRef(playbackRate);
  const overrunTime = useCallback(() => {
    const run = overrunRef.current;
    if (!run) return null;
    return run.at === null ? run.t0 : run.t0 + (performance.now() - run.at) * overrunRate.current / 1000;
  }, []);
  const startOverrun = useCallback((t: number) => {
    overrunRate.current = playbackRateRef.current;
    const end = liveEndRef.current;
    // In the lead-in the page clock runs to 0, where the original takes over (see the tick).
    overrunRef.current = { t0: t, at: performance.now(), stopAt: t < 0 ? 0 : t <= end + 0.01 ? end : null };
  }, []);
  useEffect(() => {
    const run = overrunRef.current;
    if (run?.at != null && run.t0 >= 0) {
      const now = overrunTime()!;
      run.t0 = now;
      run.at = performance.now();
      if (run.stopAt !== null) run.stopAt = liveEnd;
    }
    overrunRate.current = playbackRate;
  }, [playbackRate, liveEnd, overrunTime]);
  /** Where the original's element ends, the furthest its clock can go. */
  const sourceEnd = () => {
    const mode = playModeRef.current;
    const source = sourceAudioRef.current?.duration || 0;
    const synth = synthAudioRef.current?.duration || 0;
    const end = liveDubRef.current || mode === 'source' ? source : mode === 'synth' ? synth : Math.max(source, synth);
    return end || Infinity;
  };

  /** Where the user was listening on Audio edit's and Video edit's timeline, to come back to (Alt + ←). */
  const [played] = useState(() => createPlayedPlaces(localPlaces));
  const playerNow = (): PlayerNow => {
    const end = liveRunsRef.current ? liveEndRef.current : Math.max(liveEndRef.current, sourceEnd() === Infinity ? 0 : sourceEnd());
    return { now: Date.now(), playing: isPlayingRef.current, rate: playbackRateRef.current, start: -leadInRef.current, end: end || Infinity };
  };

  const setPlaying = useCallback((playing: boolean) => {
    isPlayingRef.current = playing;
    setIsPlaying(playing);
  }, []);

  const elementsFor = useCallback((mode: AudioTrackMode) => {
    const source = sourceAudioRef.current;
    // The live dub plays in place of the synced dub's element, on the original's clock.
    const synth = liveDubRef.current ? null : synthAudioRef.current?.src ? synthAudioRef.current : null;
    const els = mode === 'source' ? [source] : mode === 'synth' ? [liveDubRef.current ? source : synth] : [source, synth];
    return els.filter((el): el is HTMLAudioElement => Boolean(el));
  }, []);

  const heardElement = useCallback((mode: AudioTrackMode = playModeRef.current) => {
    const source = sourceAudioRef.current;
    const synth = synthAudioRef.current;
    if (liveDubRef.current) return source;
    if (mode === 'synth') return synth;
    if (mode === 'both' && source?.ended && synth && !synth.ended) return synth;
    return source;
  }, []);

  const pauseAll = useCallback(() => {
    stopAtRef.current = null;
    setPlaying(false);
    sourceAudioRef.current?.pause();
    synthAudioRef.current?.pause();
    const past = timelineModeRef.current ? overrunTime() : null;
    if (past !== null) {
      // Stopped past the end of the original: the playhead stays where the page clock was.
      overrunRef.current = { t0: past, at: null, stopAt: null };
      setCurrentTime(past);
      return;
    }
    const heard = heardElement();
    if (heard) setCurrentTime(heard.currentTime);
  }, [heardElement, setPlaying, overrunTime]);

  /** Where the elements were last sent: a jump that fails leaves no trace of it in them. */
  const lastSeekRef = useRef(0);
  /** Puts every element on the same position, so whichever track plays next starts where the playhead is. */
  const seekAll = useCallback((time: number) => {
    if (!isFinite(time)) return;
    // The lead-in is before 0, only on Edit timing's and Video edit's timeline (the live dub).
    const t = Math.max(liveDubRef.current ? -leadInRef.current : 0, time);
    if (timelineModeRef.current) (isQuiet() ? played.shifted : played.moved)(t, playerNow());
    // Edit timing's timeline goes on past the original: the elements stop at their end, the playhead doesn't.
    const end = sourceEnd();
    const past = t > end || (t === end && liveEndRef.current > end);
    overrunRef.current = timelineModeRef.current && (past || t < 0) ? { t0: t, at: null, stopAt: null } : null;
    [sourceAudioRef.current, synthAudioRef.current].forEach((el) => {
      if (el) el.currentTime = Math.max(0, t);
    });
    lastSeekRef.current = t;
    setCurrentTime(t);
  }, []);

  const startPlayback = useCallback(
    (mode: AudioTrackMode, at: number) => {
      const els = elementsFor(mode);
      if (els.length === 0) return;
      seekAll(at);
      setPlaying(true);
      mixer.prepare(els);
      if (overrunRef.current) {
        // Past the end of the original only the live dub plays, on the page clock.
        els.forEach((el) => el.pause());
        startOverrun(overrunRef.current.t0);
        return;
      }
      els.forEach((el) => {
        el.playbackRate = playbackRateRef.current;
        el.play().catch((e) => {
          // A play cut short by a pause or a new source is expected; anything else means nothing is playing.
          if (e?.name === 'AbortError') return;
          console.warn(e);
          if (isPlayingRef.current) pauseAll();
        });
      });
    },
    [elementsFor, seekAll, setPlaying, pauseAll, mixer.prepare, startOverrun]
  );

  /**
   * Puts the player at `time` in an original just opened: again once its sound
   * is read, unless the user moved or played it meanwhile. `play`: it plays on
   * from there. Returns what calls it off.
   */
  const resumeAt = useCallback(
    (time: number, play = false) => {
      const el = sourceAudioRef.current;
      quietly(() => seekAll(time));
      const go = () => {
        if (isPlayingRef.current || Math.abs(currentTimeRef.current - time) > 0.01) return;
        // Another file of the project may be shorter.
        const at = timelineModeRef.current ? time : Math.min(time, sourceEnd());
        quietly(() => (play ? startPlayback(playModeRef.current, at) : seekAll(at)));
      };
      if (!el) return undefined;
      el.addEventListener('loadedmetadata', go, { once: true });
      return () => el.removeEventListener('loadedmetadata', go);
    },
    [seekAll, startPlayback]
  );

  /** The playhead being dragged is heard (services/scrubSound.ts): a moment of the live dub, the original and the music where it is. */
  const hearScrub = useRef<(t: number) => void>(() => undefined);
  const syncPlayback = useCallback(
    (action: 'play' | 'pause' | 'seek', seekTime?: number) => {
      if (action === 'seek') {
        if (seekTime === undefined) return;
        stopAtRef.current = null;
        // Playing, a seek across the end of the original changes which clock runs: start again there.
        if (isPlayingRef.current && timelineModeRef.current && (overrunRef.current || seekTime >= sourceEnd() || seekTime < 0)) {
          startPlayback(playModeRef.current, seekTime);
          return;
        }
        seekAll(seekTime);
        if (isScrubbing() && !isPlayingRef.current) hearScrub.current(seekTime);
        return;
      }
      if (action === 'play') {
        // Resume from where the audio actually is: React's currentTime trails it by up to a quarter-second.
        const heard = heardElement();
        const past = timelineModeRef.current ? overrunTime() : null;
        const at = seekTime ?? past ?? (heard ? heard.currentTime : currentTimeRef.current);
        startPlayback(playModeRef.current, at);
      } else {
        pauseAll();
      }
    },
    [heardElement, seekAll, startPlayback, pauseAll, overrunTime]
  );

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) {
      syncPlayback('pause');
    } else {
      stopAtRef.current = null;
      syncPlayback('play');
    }
  }, [syncPlayback]);

  const handleSeek = useCallback(
    (time: number) => {
      syncPlayback('seek', time);
    },
    [syncPlayback]
  );

  /** Alt + ← and →, or a place of the list: the player goes there, and plays on if it was playing when it was left. */
  const goToPlayed = useCallback(
    (way: 'back' | 'forward' | number, landing: (place: PlayedPlace) => number) => {
      if (!timelineModeRef.current) return null;
      const now = playerNow();
      const stop = way === 'back' ? played.back(now) : way === 'forward' ? played.forward(now) : played.pick(way, now);
      if (!stop) return null;
      const t = stop.passing ? stop.t : landing(stop);
      quietly(() => {
        if (!stop.playing) syncPlayback('pause');
        syncPlayback('seek', t);
        if (stop.playing && !isPlayingRef.current) syncPlayback('play', t);
      });
      played.landed(stop, t, playerNow());
      return stop;
    },
    [played, syncPlayback]
  );
  const playedControl = useMemo(() => ({ subscribe: played.subscribe, get: played.get, go: goToPlayed }), [played, goToPlayed]);
  // Each project has its own; a window closed while listening keeps where it was too.
  useEffect(() => played.open(activeJobId, playerNow()), [played, activeJobId]);
  useEffect(() => {
    if (timelinePlaying) played.arrive(currentTimeRef.current, playerNow());
  }, [played, timelinePlaying, activeJobId]);
  useEffect(() => {
    if (timelinePlaying) played.seen(currentTime, playerNow());
  }, [played, timelinePlaying, currentTime, isPlaying]);
  useEffect(() => {
    const leave = () => played.save(timelineModeRef.current ? playerNow() : undefined);
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [played]);

  /*
   * Switches what is heard as one action: the old track stops, the new one
   * starts at the same position (or `seek`), playing if anything was. The
   * playhead's clock and the audio change together, so they never disagree.
   */
  const changeTrackMode = useCallback(
    (mode: AudioTrackMode, options: TrackSwitchOptions = {}) => {
      const next: AudioTrackMode = currentSynthUrlRef.current ? mode : 'source';
      const heard = heardElement();
      const past = timelineModeRef.current ? overrunTime() : null;
      const at = options.seek ?? past ?? (heard ? heard.currentTime : currentTimeRef.current);
      const play = options.play ?? isPlayingRef.current;
      stopAtRef.current = null;
      if (next === playModeRef.current) {
        // Same track: a seek and a play or pause, without stopping what is already playing.
        setTrackMode(mode);
        if (play && !isPlayingRef.current) startPlayback(next, at);
        else if (!play && isPlayingRef.current) {
          pauseAll();
          seekAll(at);
        } else if (options.seek !== undefined) seekAll(at);
        return;
      }
      playModeRef.current = next;
      setTrackMode(mode);
      sourceAudioRef.current?.pause();
      synthAudioRef.current?.pause();
      if (play) {
        startPlayback(next, at);
      } else {
        setPlaying(false);
        seekAll(at);
      }
    },
    [heardElement, startPlayback, setPlaying, seekAll, pauseAll, overrunTime]
  );

  /*
   * The heard track's position, read every frame by the playheads. An audio element's currentTime moves
   * in uneven steps (9 ms one frame, 20 ms or more the next, as its audio buffers are played out), so a
   * playhead drawn from it straight moves in jerks (user report, 2026-12-06). While playing, the position
   * runs on the page's own clock from where the element last was, and is pulled a tenth of the way back to
   * the element each frame, so it never drifts. A seek, a stall, a pause or a new speed starts it again
   * from the element. It never runs backwards while playing on.
   */
  const liveClockRef = useRef<{ el: HTMLMediaElement; media: number; at: number; rate: number } | null>(null);
  const getLiveTime = useCallback(() => {
    // Past the end of the original the page clock is the time already.
    const past = timelineModeRef.current ? overrunTime() : null;
    if (past !== null) {
      liveClockRef.current = null;
      return past;
    }
    const el = heardElement();
    if (!el) return null;
    const raw = el.currentTime;
    // The time of the frame being drawn, not of this call: a playhead moved by it steps evenly frame to frame.
    const frameTime = document.timeline?.currentTime;
    const now = typeof frameTime === 'number' ? frameTime : performance.now();
    const rate = el.playbackRate;
    const clock = liveClockRef.current;
    // HAVE_FUTURE_DATA: below it the element waits for data and its time stands still.
    if (el.paused || el.seeking || el.readyState < 3) {
      liveClockRef.current = null;
      return raw;
    }
    if (!clock || clock.el !== el || clock.rate !== rate) {
      liveClockRef.current = { el, media: raw, at: now, rate };
      return raw;
    }
    // Several playheads read it on one frame: they all get that frame's position, worked out once.
    if (now - clock.at < 1) return clock.media;
    const predicted = clock.media + ((now - clock.at) / 1000) * rate;
    const drift = raw - predicted;
    // A jump the page's clock can't account for (a seek or a loop back): follow the element at once.
    if (Math.abs(drift) > 0.25) {
      liveClockRef.current = { el, media: raw, at: now, rate };
      return raw;
    }
    const smooth = Math.max(clock.media, predicted + drift * 0.1);
    liveClockRef.current = { el, media: smooth, at: now, rate };
    return smooth;
  }, [heardElement, overrunTime]);

  /*
   * Playing state follows the elements, not just our own calls: a pause from
   * the system or media keys, a track that ends, or a play from outside all
   * land here. Bound to both elements; each event is judged against the
   * tracks the current mode plays.
   */
  useEffect(() => {
    const els = [sourceAudioRef.current, synthAudioRef.current].filter((el): el is HTMLAudioElement => Boolean(el));
    if (els.length === 0) return;
    const inMode = (el: HTMLAudioElement) => elementsFor(playModeRef.current).includes(el);

    const onTimeUpdate = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      // A transition: the re-render this sets off (the whole page, on a long script) yields to the
      // animation frames that move the playheads, instead of blocking them four times a second.
      // Past the end of the original the element sits at its end; the page clock has the time.
      if (el === heardElement() && !(timelineModeRef.current && overrunRef.current)) {
        const t = el.currentTime;
        startTransition(() => setCurrentTime(t));
      }
    };
    const onPause = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      // Our own pauses clear isPlayingRef first; a pause followed by a play in the same task has el.paused false again.
      if (!isPlayingRef.current || !el.paused || el.ended || !inMode(el) || overrunRef.current) return;
      pauseAll();
    };
    const onEnded = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      if (!isPlayingRef.current || !inMode(el) || overrunRef.current) return;
      // Edit timing with clips past the end of the original: the timeline plays on to the last of them.
      if (timelineModeRef.current && elementsFor(playModeRef.current).every(x => x.ended || x.paused) && liveEndRef.current > el.currentTime + 0.001) {
        // From where the live dub is heard, so the music past the end carries on without a skip.
        const heardAt = liveEngineRef.current?.now();
        startOverrun(heardAt !== null && heardAt !== undefined && Math.abs(heardAt - el.currentTime) < 0.25 ? heardAt : el.currentTime);
        return;
      }
      // In 'both' the longer track plays on; playback is over when every track has stopped.
      if (elementsFor(playModeRef.current).every((x) => x.paused)) {
        stopAtRef.current = null;
        setPlaying(false);
        setCurrentTime(el.currentTime);
      }
    };
    const onPlay = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      if (isPlayingRef.current || !inMode(el)) return;
      // Started from outside (media keys): bring the other track in at the same position.
      startPlayback(playModeRef.current, el.currentTime);
    };
    // A jump in the file failed: the element is dead, and with it the clock, until it is loaded again (services/mediaRevive.ts).
    const onError = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      // Not the element's own time: a failed jump may leave it at 0.
      const at = Math.max(0, el.seeking ? lastSeekRef.current : currentTimeRef.current);
      const why = el.error?.message || `error ${el.error?.code ?? 'unknown'}`;
      const playing = isPlayingRef.current && inMode(el);
      if (!revive(el)) {
        if (el.readyState >= 1) logToBackend(`Player: the sound failed again and again and was stopped (${why}).`);
        // It was the light copy's: the video's own plays again.
        const copied = queueRef.current.find((job) => job.id === activeJobIdRef.current)?.file;
        if (copied && lightCopies.of(copied).url === el.getAttribute('src')) void lightCopies.refuse(copied);
        // The button must not say it plays when nothing can.
        if (playing) pauseAll();
        return;
      }
      logToBackend(`Player: the sound failed at a jump and was opened again (${why}).`);
      el.currentTime = at;
      el.playbackRate = playbackRateRef.current;
      if (!playing || overrunRef.current) return;
      el.play().catch((err) => {
        if (err?.name === 'AbortError') return;
        console.warn(err);
        if (isPlayingRef.current) pauseAll();
      });
    };

    els.forEach((el) => {
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('pause', onPause);
      el.addEventListener('ended', onEnded);
      el.addEventListener('play', onPlay);
      el.addEventListener('error', onError);
    });
    return () => {
      els.forEach((el) => {
        // An element replaced by a new file must not play on, unheard by the transport.
        if (!el.isConnected) el.pause();
        el.removeEventListener('timeupdate', onTimeUpdate);
        el.removeEventListener('pause', onPause);
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('play', onPlay);
        el.removeEventListener('error', onError);
      });
    };
    // The URLs too: each <audio> is keyed by its URL (and the sound's generation), so a new file is a new element.
  }, [sourceAudioUrl, synthAudioUrl, soundGeneration, elementsFor, heardElement, pauseAll, setPlaying, startPlayback, startOverrun]);

  /*
   * A new file under a track (a new dub, a sync result, another job) is a
   * new element starting at zero. Playback that used it stops, and the new
   * element is put where the playhead was so the two still agree.
   */
  const lastUrlsRef = useRef({ source: sourceAudioUrl, synth: synthAudioUrl, jobId: activeJobId });
  /** The dub's element as the last file left it: where it was when a new render took its place. */
  const lastSynthElRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const last = lastUrlsRef.current;
    lastUrlsRef.current = { source: sourceAudioUrl, synth: synthAudioUrl, jobId: activeJobId };
    const before = lastSynthElRef.current;
    lastSynthElRef.current = synthAudioRef.current;
    const sourceChanged = last.source !== sourceAudioUrl;
    const synthChanged = last.synth !== synthAudioUrl;
    if (!sourceChanged && !synthChanged) return;
    if (sourceChanged) {
      const at = currentTimeRef.current;
      const playing = isPlayingRef.current;
      if (playing) pauseAll();
      // Another project goes to its own last place (below). The same one with a new file (its smaller copy
      // is ready, its video was found again) stays where it is: Play used to start it from 0:00.
      return last.jobId === activeJobId && sourceAudioUrl ? resumeAt(at, playing) : undefined;
    }
    const el = synthAudioRef.current;
    if (!el) {
      if (isPlayingRef.current && playModeRef.current === 'synth' && !liveDubRef.current) pauseAll();
      return;
    }
    /*
     * A new render of the dub (a line moved, cut or retaken) while it plays
     * from its file: it carries on from the same place in the new file, never
     * stops (user, 2026-12-18: "chunk sorale audio pause hoye jay"). With the
     * original playing too, the original's place is the clock; alone, the old
     * file's last place. The live dub plays on as it always did.
     */
    const carryOn = isPlayingRef.current && playModeRef.current !== 'source' && !liveDubRef.current;
    const at = () => {
      if (playModeRef.current === 'synth') return before && isFinite(before.currentTime) ? before.currentTime : currentTimeRef.current;
      return sourceAudioRef.current?.currentTime ?? currentTimeRef.current;
    };
    const fromHere = carryOn ? at() : currentTimeRef.current;
    const restore = () => {
      if (synthAudioRef.current !== el) return;
      const t = carryOn && isPlayingRef.current ? at() : fromHere;
      el.currentTime = Math.min(t, isFinite(el.duration) ? el.duration : t);
      if (!carryOn || !isPlayingRef.current || liveDubRef.current || playModeRef.current === 'source') return;
      el.playbackRate = playbackRateRef.current;
      mixer.prepare([el]);
      el.play().catch((e) => {
        if (e?.name === 'AbortError') return;
        console.warn(e);
        if (isPlayingRef.current) pauseAll();
      });
    };
    if (el.readyState >= 1) restore();
    else el.addEventListener('loadedmetadata', restore, { once: true });
    return () => el.removeEventListener('loadedmetadata', restore);
  }, [sourceAudioUrl, synthAudioUrl, activeJobId, soundGeneration, pauseAll, mixer.prepare, resumeAt]);

  /*
   * While playing, every frame: stop a solo cue exactly at its end, and in
   * 'both' keep the dub locked to the original. Two <audio> elements run on
   * separate clocks and drift apart; small drift is pulled in by nudging the
   * dub's rate by 1% (preview only, never a render), large drift by a seek.
   */
  useEffect(() => {
    if (!isPlaying) return;
    let frame = 0;
    let lastLock = 0;
    let lastShown = 0;
    const tick = (now: number) => {
      const run = timelineModeRef.current ? overrunRef.current : null;
      if (run && run.at !== null) {
        // Past the end of the original: the page clock moves the playhead, and stops at the last clip.
        const t = overrunTime() as number;
        if (run.stopAt !== null && t >= run.stopAt) {
          if (run.t0 < 0 && run.stopAt === 0) {
            // The lead-in played through: the original's element is the clock again, from its start.
            overrunRef.current = null;
            startPlayback(playModeRef.current, 0);
            frame = requestAnimationFrame(tick);
            return;
          }
          overrunRef.current = { t0: run.stopAt, at: null, stopAt: null };
          pauseAll();
          return;
        }
        if (now - lastShown > 250) {
          lastShown = now;
          startTransition(() => setCurrentTime(t));
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      const heard = heardElement();
      // V1 closed up is shorter than the video its element plays: the timeline ends at its last piece or clip.
      if (liveRunsRef.current && heard && liveEndRef.current > 0 && heard.currentTime >= liveEndRef.current) {
        pauseAll();
        return;
      }
      if (stopAtRef.current !== null && heard && heard.currentTime >= stopAtRef.current) {
        pauseAll();
        return;
      }
      const source = sourceAudioRef.current;
      const synth = synthAudioRef.current;
      if (playModeRef.current === 'both' && !liveDubRef.current && source && synth && now - lastLock > 100) {
        lastLock = now;
        const rate = playbackRateRef.current;
        if (source.paused || synth.paused || source.seeking || synth.seeking) {
          if (synth.playbackRate !== rate) synth.playbackRate = rate;
        } else {
          const drift = synth.currentTime - source.currentTime;
          if (Math.abs(drift) > 0.08) {
            synth.currentTime = source.currentTime;
            synth.playbackRate = rate;
          } else if (Math.abs(drift) > 0.012) {
            synth.playbackRate = rate * (drift > 0 ? 0.99 : 1.01);
          } else if (synth.playbackRate !== rate) {
            synth.playbackRate = rate;
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      if (synthAudioRef.current) synthAudioRef.current.playbackRate = playbackRateRef.current;
    };
  }, [isPlaying, heardElement, pauseAll, overrunTime, startPlayback]);

  /*
   * The audio context stopped under a playing element freezes its time: start
   * it again (useTrackMixer). On a timer, not on the frames above: a window
   * that is minimized or covered draws none, and the sound can die there too.
   */
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      if (!isPlayingRef.current) return;
      const at = (timelineModeRef.current ? overrunTime() : null) ?? heardElement()?.currentTime ?? currentTimeRef.current;
      const stopAt = stopAtRef.current;
      if (!wakeMixer()) return;
      // It was dead and is given up: the new elements play on from here (the effect below).
      playOnRef.current = { at, stopAt };
      pauseAll();
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying, heardElement, pauseAll, overrunTime, wakeMixer]);

  /** New elements after a dead sound context: they start where the old ones stood. */
  useEffect(() => {
    if (!playOnRef.current) return;
    const els = [sourceAudioRef.current, synthAudioRef.current].filter((el): el is HTMLAudioElement => Boolean(el));
    const go = () => {
      const on = playOnRef.current;
      // Their length first: without it every place is past the original's end (sourceEnd).
      if (!on || els.some((el) => el.readyState < 1)) return;
      playOnRef.current = null;
      if (isPlayingRef.current) return;
      startPlayback(playModeRef.current, on.at);
      stopAtRef.current = on.stopAt;
    };
    els.forEach((el) => el.addEventListener('loadedmetadata', go));
    go();
    return () => els.forEach((el) => el.removeEventListener('loadedmetadata', go));
  }, [soundGeneration, startPlayback]);

  /*
   * The live dub: turned on or off while playing, playback carries on from
   * the same place on the other player. While on, it follows the original's
   * clock every few frames, and edits reach it the moment they are made.
   */
  const lastLiveRef = useRef({ liveDub, timelinePlaying });
  useEffect(() => {
    // The original is only the clock with the dub soloed in the player, or with anything soloed in Edit timing.
    mixer.setLive(liveDub, () => playModeRef.current === 'synth' || soloingRef.current, Boolean(liveRuns));
    if (lastLiveRef.current.liveDub === liveDub && lastLiveRef.current.timelinePlaying === timelinePlaying) return;
    lastLiveRef.current = { liveDub, timelinePlaying };
    const past = overrunTime();
    // Edit timing closed: the playhead comes back within the original, where the other players can go.
    if (!timelinePlaying && past !== null) {
      overrunRef.current = null;
      if (!isPlayingRef.current) {
        seekAll(past);
        return;
      }
    }
    // Where the player heard until now is: the original while the live dub was on, else the track the mode plays.
    // With the dub soloed the original sat still at its old place, so it is not the clock to carry on from (2026-12-11).
    const source = sourceAudioRef.current;
    const synth = synthAudioRef.current;
    const mode = playModeRef.current;
    const wasHeard = !liveDub || !synth?.src ? source : mode === 'synth' || (mode === 'both' && source?.ended && !synth.ended) ? synth : source;
    if (!isPlayingRef.current) {
      // Paused: every element goes where the playhead shows, so Play starts there and not where the other player last stopped.
      seekAll(past ?? currentTimeRef.current);
      return;
    }
    const at = past ?? wasHeard?.currentTime ?? currentTimeRef.current;
    pauseAll();
    startPlayback(mode, at);
  }, [liveDub, timelinePlaying, soloing, Boolean(liveRuns), mixer.setLive, pauseAll, startPlayback, overrunTime, seekAll]);

  useEffect(() => {
    if (!liveDub || !editTimingAudio) return;
    let engine: LiveDubEngine | null = null;
    const engineNow = () => {
      if (engine) return engine;
      const out = mixer.liveOutput();
      if (!out) return null;
      engine = new LiveDubEngine(out.ctx, out.input, editTimingAudio, out.track, out.bed);
      engine.setOriginal(liveOriginalRef.current);
      engine.setFiles(trackBuffersRef.current);
      engine.setClips(liveDubClipsRef.current);
      liveEngineRef.current = engine;
      return engine;
    };
    const tick = () => {
      const el = heardElement();
      // Past the end of the original the live dub runs on the page clock.
      const past = timelineModeRef.current && overrunRef.current?.at != null ? overrunTime() : null;
      const on = isPlayingRef.current && (playModeRef.current !== 'source' || liveRunsRef.current !== null) && (past !== null || (el && !el.paused && !el.seeking && el.readyState >= 3));
      if (!on || !el) {
        engine?.stop();
        return;
      }
      const live = engineNow();
      if (!live) return;
      if (past !== null) live.follow(past, overrunRate.current);
      else live.follow(el.currentTime, el.playbackRate);
    };
    tick();
    hearScrub.current = paced((t) => {
      if (isPlayingRef.current || !scrubSoundOn()) return;
      const mode = playModeRef.current;
      const live = engineNow();
      if (!live) return;
      // With V1 in pieces the original is among the live clips already; else its own element plays it, so its samples are given here.
      const length = sourceAudioRef.current?.duration || 0;
      const bed = liveRunsRef.current || mode === 'synth' || soloingRef.current || !length ? [] : bedClips([{ at: 0, from: 0, to: length }]);
      live.grain(t, bed.filter((c) => c.start < t + 1 && c.start > t - 11), mode === 'source' && !liveRunsRef.current);
    });
    const timer = window.setInterval(tick, 40);
    return () => {
      window.clearInterval(timer);
      hearScrub.current = () => undefined;
      engine?.dispose();
      liveEngineRef.current = null;
    };
  }, [liveDub, Boolean(liveRuns), editTimingAudio, heardElement, mixer.liveOutput, soundGeneration, overrunTime]);

  useEffect(() => {
    liveEngineRef.current?.setClips(livePlays);
  }, [livePlays]);

  /*
   * The timeline closed: its audio goes once the dub's file has the last
   * edits and its element can play from where the playhead is.
   */
  const timelineAudioWaits = Boolean(timelineAudio && !timelineAudio.open);
  useEffect(() => {
    if (!timelineAudioWaits || (editTimingAudio && activeJob?.syncRenderDue)) return;
    const letGo = () => setTimelineAudio((now) => (now?.open ? now : null));
    if (!editTimingAudio || !isPlayingRef.current) return letGo();
    const until = Date.now() + 5000;
    const timer = window.setInterval(() => {
      if ((synthAudioRef.current?.readyState ?? 4) < 3 && isPlayingRef.current && Date.now() < until) return;
      window.clearInterval(timer);
      letGo();
    }, 60);
    return () => window.clearInterval(timer);
  }, [timelineAudioWaits, editTimingAudio, activeJob?.syncRenderDue, synthAudioUrl]);
  useEffect(() => {
    liveEngineRef.current?.setFiles(trackBuffersRef.current);
  }, [trackBuffers]);
  useEffect(() => {
    // Read through the ref: a closure that names the buffer keeps it, and with it this whole
    // render's scope, alive in every long-lived callback made in the same render.
    liveEngineRef.current?.setOriginal(liveOriginalRef.current);
  }, [liveOriginal]);

  // Spacebar shortcuts for play/pause
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Space types a space wherever text is typed: boxes, and the Script view's lines typed in place.
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) {
        return;
      }
      // A window over the page (Save subtitles and the rest) doesn't play the timeline hidden behind it;
      // Video edit plays this same timeline, so Space still plays there (2026-12-07).
      if (document.querySelector('[aria-modal="true"]:not([aria-label="Video edit"])')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay]);

  /*
   * Fetch ElevenLabs voices when a key is available.
   *
   * Returns a promise so callers that need the refreshed list — the Voice
   * Changer after cloning a voice, for instance — can await it before they
   * select the new voice ID.
   */
  const cartesiaConfigured = Boolean(backendHealth?.cartesiaConfigured);
  const fetchVoices = useCallback(async () => {
    const useElevenLabs = Boolean(elApiKey) && elApiKey.length > 10;
    if (!useElevenLabs && !cartesiaConfigured) {
      if (backendChecked) setVoicesSettled(true);
      return;
    }
    setIsLoadingVoices(true);
    // One library for both engines; Cartesia voice IDs carry a cartesia: prefix.
    // Each engine's voices land as soon as they arrive, so a slow Cartesia call
    // never holds back the ElevenLabs grid. An empty answer is a failed call
    // (every account has premade voices), so it keeps what is already shown.
    const land = (engine: VoiceEngine, voices: Voice[]) => {
      setAvailableVoices((prev) => {
        if (!voices.length) return prev;
        const next =
          engine === 'elevenlabs'
            ? [...withAddedVoices(voices), ...prev.filter((v) => engineOfVoice(v.voice_id) === 'cartesia')]
            : [...prev.filter((v) => engineOfVoice(v.voice_id) === 'elevenlabs'), ...voices];
        try {
          localStorage.setItem(VOICE_LIBRARY_CACHE_KEY, JSON.stringify(next.map(slimVoice)));
        } catch {}
        return next;
      });
    };
    try {
      await Promise.all([
        useElevenLabs ? getVoices(elApiKey).then((v) => land('elevenlabs', v)) : null,
        cartesiaConfigured ? getCartesiaVoices().then((v) => land('cartesia', v)) : null,
      ]);
    } finally {
      setIsLoadingVoices(false);
      setVoicesSettled(true);
    }
  }, [elApiKey, cartesiaConfigured, backendChecked]);

  useEffect(() => {
    void fetchVoices();
  }, [fetchVoices]);
  // A voice picked from a search of ElevenLabs joins the list at once.
  useEffect(() => onVoiceAdded(() => setAvailableVoices(withAddedVoices)), []);

  // The live model list, so the dub can be voiced with any model the account offers.
  useEffect(() => {
    if (!elApiKey || elApiKey.length <= 10) return;
    let cancelled = false;
    getModels(elApiKey).then((list) => {
      if (!cancelled && list.length) setElModels(list.filter((m) => m.can_do_text_to_speech !== false));
    });
    return () => {
      cancelled = true;
    };
  }, [elApiKey]);

  // Save ElevenLabs settings to local storage
  const handleElVoiceIdChange = (id: string) => {
    // Custom slider values were tuned for the previous voice; a new voice
    // starts from its own ElevenLabs settings.
    if (id !== elVoiceId) handleElVoiceSettingsChange(null);
    setElVoiceId(id);
    try {
      localStorage.setItem('elVoiceId', id);
      // Remembered per engine, so switching back returns to this voice.
      localStorage.setItem(LAST_VOICE_STORAGE_KEY, JSON.stringify({ ...readLastVoices(), [engineOfVoice(id)]: id }));
    } catch {}
  };

  /** The main voice, picked by the user: the open project keeps it, and nothing changes it for another. */
  const handleMainVoicePick = (id: string, forSadhguru = false) => {
    handleElVoiceIdChange(id);
    const picked = { ...pickedVoices, [engineOfVoice(id)]: id };
    setPickedVoices(picked);
    try {
      localStorage.setItem(PICKED_VOICE_STORAGE_KEY, JSON.stringify(picked));
    } catch {}
    if (activeJob && (activeJob.mainVoicePicked !== id || activeJob.mainVoiceWaits)) updateJob(activeJob.id, { mainVoicePicked: id, mainVoiceWaits: undefined });
    keepIfSadhguru(activeJob, id, forSadhguru);
  };
  /**
   * The main voice as the Cast leaves it: the open project has it until the user
   * picks one, and it is no pick for the next project. `waits`: it does not suit
   * who speaks most, who still needs one.
   */
  const handleAutoMainVoice = (id: string, waits = false) => {
    if (id !== elVoiceId) handleElVoiceIdChange(id);
    if (activeJob && !activeJob.mainVoicePicked && (activeJob.mainVoiceAuto !== id || Boolean(activeJob.mainVoiceWaits) !== waits)) {
      updateJob(activeJob.id, { mainVoiceAuto: id, mainVoiceWaits: waits || undefined });
    }
  };

  /*
   * Cartesia can only be on once its key is set up. Until the backend has
   * answered, the saved choice stands, so a reload does not flip it.
   */
  const activeVoiceEngine: VoiceEngine =
    voiceEngine === 'cartesia' && backendChecked && !cartesiaConfigured ? 'elevenlabs' : voiceEngine;

  /** The voice API settings' Try it speaks with: the one the dub uses. */
  const previewVoiceName =
    availableVoices.find((voice) => voice.voice_id === elVoiceId)?.name ??
    POPULAR_ELEVENLABS_VOICES.find((voice) => voice.id === elVoiceId)?.name ??
    null;
  const previewVoice = elVoiceId ? { id: elVoiceId, name: previewVoiceName || 'Your voice', modelId: elModelId, apiKey: elApiKey } : null;

  /** The voices of the engine that is on; the other engine's are switched off. */
  const engineVoices = useMemo(
    () => availableVoices.filter((voice) => engineOfVoice(voice.voice_id) === activeVoiceEngine),
    [availableVoices, activeVoiceEngine]
  );

  /** The voice to use on `engine`: the one last picked there, else the best fit for the dub language. */
  const pickVoiceFor = (engine: VoiceEngine, voices: Voice[]): string | null => {
    const remembered = readLastVoices()[engine];
    if (remembered && (voices.length === 0 || voices.some((voice) => voice.voice_id === remembered))) {
      return remembered;
    }
    if (voices.length === 0) return engine === 'elevenlabs' ? DEFAULT_ELEVENLABS_VOICE_ID : null;
    const language = activeJob?.language || selectedLanguage;
    // One ElevenLabs is taking away only when there is no other.
    const rank = (voice: Voice) => (isLastingVoice(voice.voice_id) ? 10 : 0) + languageFit(voice, language);
    const best = voices.reduce((top, voice) => (rank(voice) > rank(top) ? voice : top));
    return best.voice_id;
  };

  const handleVoiceEngineChange = (engine: VoiceEngine) => {
    setVoiceEngine(engine);
    try {
      localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, engine);
    } catch {}
    if (engineOfVoice(elVoiceId) === engine) return;
    // The voice picked here is on the other engine, which the user has just switched off.
    if (activeJob?.mainVoicePicked || activeJob?.mainVoiceAuto) updateJob(activeJob.id, { mainVoicePicked: undefined, mainVoiceAuto: undefined });
    const next = pickVoiceFor(
      engine,
      availableVoices.filter((voice) => engineOfVoice(voice.voice_id) === engine)
    );
    if (next) handleElVoiceIdChange(next);
  };

  /*
   * The voice picker's switch. Cartesia needs a key first, so choosing it
   * without one opens API settings with Cartesia already selected.
   */
  const [pendingVoiceEngine, setPendingVoiceEngine] = useState<VoiceEngine | null>(null);
  const requestVoiceEngine = (engine: VoiceEngine) => {
    if (engine === 'cartesia' && !cartesiaConfigured) {
      if (backendSettings?.canSaveKeys) {
        setPendingVoiceEngine('cartesia');
        setIsApiSettingsOpen(true);
      }
      return;
    }
    handleVoiceEngineChange(engine);
  };

  // Keep the chosen voice on the engine that is on, e.g. once Cartesia's voices load or its key is removed.
  useEffect(() => {
    if (engineOfVoice(elVoiceId) === activeVoiceEngine) return;
    if (activeVoiceEngine === 'cartesia' && engineVoices.length === 0) return; // still loading
    const next = pickVoiceFor(activeVoiceEngine, engineVoices);
    if (next && next !== elVoiceId) handleElVoiceIdChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVoiceEngine, engineVoices, elVoiceId]);

  /** The main voice a new project starts from: the user's last pick on this engine, else the one there is. */
  const usualVoiceId = useMemo(() => {
    const picked = pickedVoices[activeVoiceEngine];
    return picked && engineVoices.some((voice) => voice.voice_id === picked) ? picked : elVoiceId;
  }, [pickedVoices, activeVoiceEngine, engineVoices, elVoiceId]);

  // The main voice is one for the whole app: a project with its own, picked or cast, brings it back when it is opened.
  const pickedMainVoice = activeJob?.mainVoicePicked ?? activeJob?.mainVoiceAuto;
  useEffect(() => {
    if (!pickedMainVoice || pickedMainVoice === elVoiceId || !availableVoices.some((voice) => voice.voice_id === pickedMainVoice)) return;
    const engine = engineOfVoice(pickedMainVoice);
    if (engine === 'cartesia' && !cartesiaConfigured) return;
    if (engine !== voiceEngine) {
      setVoiceEngine(engine);
      try {
        localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, engine);
      } catch {}
    }
    handleElVoiceIdChange(pickedMainVoice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob?.id, pickedMainVoice, availableVoices, cartesiaConfigured]);

  const handleElModelIdChange = (model: string) => {
    setElModelId(model);
    try {
      localStorage.setItem('elModelId', model);
    } catch {}
  };

  const handleElVoiceSettingsChange = (settings: ElevenLabsVoiceSettings | null) => {
    setElVoiceSettings(settings);
    try {
      if (settings) localStorage.setItem(VOICE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      else localStorage.removeItem(VOICE_SETTINGS_STORAGE_KEY);
    } catch {}
  };

  // Process uploaded files
  /**
   * A picked file. A big video first opens the Add video window (Mock 2), so
   * it can come in as a smaller copy: nothing is saved until a choice is
   * made, and the original is never saved when a copy is chosen. "The same
   * from now on" answers it without asking. A project whose copy was cut
   * short by Dhvani closing takes the video again in place of a new project.
   */
  /**
   * Open video, on a project whose video is kept as a link (Big files): the
   * file is read from the link, asking first where it must, and taken back
   * into the project. Moved, changed or not allowed: the popup says what to do.
   */
  const openLinkedVideo = async (jobId: string) => {
    const job = queueRef.current.find((j) => j.id === jobId);
    if (!job?.fileLink || job.file) return;
    const got = await openLinked(job.fileLink, { ask: true });
    if (got instanceof File) {
      rememberHandle(got, job.fileLink.handle);
      return addProject(got, { attachTo: jobId });
    }
    const why = got === 'denied' ? `Dhvani was not allowed to open ${job.fileLink.name}.` : `${job.fileLink.name} has moved or changed since it was added.`;
    reportError(Object.assign(new Error(why), { name: 'LinkError', code: got === 'denied' ? 'link_denied' : 'link_moved' }), {
      title: 'The video could not be opened',
      safe: 'The project keeps all its work.',
    });
  };
  const openLinkedRef = useRef(openLinkedVideo);
  openLinkedRef.current = openLinkedVideo;
  useEffect(() => onOpenLinked((jobId) => void openLinkedRef.current(jobId)), []);

  const handleFilesUpload = async (files: FileList | File[]) => {
    const file = Array.from(files)[0];
    if (!file) return;
    const current = queueRef.current.find((job) => job.id === activeJobId);
    // A project with no video yet takes this one back: a smaller copy cut short, or a video kept as a link that could not be opened.
    const attachTo = current && !current.file && (current.smallerVideo?.state === 'interrupted' || current.fileLink) ? current.id : undefined;
    if (!isVideoFile(file)) return addProject(file, { attachTo });
    // A smaller video is asked about too when its picture is heavy to play (4K): its header is read first, briefly.
    if (file.size <= SMALLER_ASK_BYTES && !isHeavyPicture(await readVideoInfo(file, 2000))) return addProject(file, { attachTo });

    const always = readSmallerAlways();
    if (always === 'keep') return addProject(file, { attachTo, kept: { auto: true } });
    if (always) {
      const info = await readVideoInfo(file);
      return info && info.height <= always ? addProject(file, { attachTo }) : addProject(file, { attachTo, height: always, auto: true });
    }
    // The window opens at once; the video's length and size fill in as they are read.
    setAddVideo({ file, info: null, encoder: null, mode: 'adding', attachTo });
    void readVideoInfo(file).then((info) => setAddVideo((open) => (open?.file === file ? { ...open, info } : open)));
    void fastestEncoder().then((encoder) => setAddVideo((open) => (open?.file === file ? { ...open, encoder } : open)));
  };

  /**
   * A YouTube or Drive link's file, downloaded on the first page: added as one
   * dropped there, then transcribed when that was asked for beside Download.
   */
  const transcribeOnceIn = useRef(new WeakSet<File>());
  const handleLinkFile = (file: File, transcribe: boolean) => {
    if (transcribe) transcribeOnceIn.current.add(file);
    else transcribeOnceIn.current.delete(file);
    void handleFilesUpload([file]);
  };

  /**
   * A ClickUp task opened as a project (Mock B's Start): its video, the task
   * it came from, its archive name filled in (on when an archive folder is
   * known), the dub language from the task's list, and its script kept for
   * Paste script once the transcript is in.
   */
  const handleOpenFromClickup = async (file: File, task: ClickupTask, script: File | null) => {
    const root = lastArchiveRoot();
    const base = newArchive(null, root);
    const archive: ProjectArchive = {
      ...withCategory(base, task.archive.category),
      on: Boolean(root),
      link: task.link || undefined,
    };
    archive.fields = { ...archive.fields, ...task.archive.fields };
    const language = DEFAULT_LANGUAGES.find((l) => l.code.toLowerCase() === task.language.toLowerCase())?.code;
    const before = new Set(queueRef.current.map((j) => j.id));
    await addProject(file, { extra: { clickup: projectClickup(task), archive, ...(language ? { language } : {}) } });
    const added = queueRef.current.find((j) => !before.has(j.id));
    if (added && script) keepTaskScript(added.id, script);
    return added ?? null;
  };

  /**
   * Adds `file` as a new project (or to `attachTo`), as a smaller copy at
   * `height` when one is asked for. The project shows at once with its name
   * and size; its sound is read in the background, with how much of the file
   * has gone to the server so far, so a big video never looks like nothing
   * happened. A smaller copy is made from that same upload, beside the sound.
   */
  const addProject = async (
    file: File,
    {
      attachTo,
      height,
      auto = false,
      kept,
      extra,
    }: { attachTo?: string; height?: SmallerHeight; auto?: boolean; kept?: { auto: boolean }; extra?: Partial<BatchJob> } = {}
  ) => {
    // A big video kept at full size, with Big files on, is kept as a link to the file instead of a copy (fileLinks.ts).
    // Not one added as a smaller copy: the copy takes its place.
    const fileLink = height ? null : await linkFor(file);
    const smallerVideo: SmallerVideo | undefined = height
      ? { mode: 'adding', state: 'running', height, fromBytes: file.size, auto }
      : kept
        ? { mode: 'adding', state: 'kept', height: 480, fromBytes: file.size, auto: kept.auto, seen: !kept.auto }
        : undefined;
    const jobId = attachTo ?? Math.random().toString(36).substring(2, 9);

    const controller = height ? new AbortController() : null;
    if (controller) {
      smallerControllers.current.get(jobId)?.abort();
      smallerControllers.current.set(jobId, controller);
      setSmallerRuns((runs) => ({ ...runs, [jobId]: { phase: 'upload', share: 0, encoder: null } }));
    }
    originalLoads.current.add(jobId);
    let originalRead: (audio: WaveAudio | null) => void = () => {};
    noteOriginalReading(jobId, new Promise((done) => (originalRead = done)));
    setReadings((all) => ({ ...all, [jobId]: { sent: 0, total: file.size, startedAt: Date.now() } }));

    if (attachTo) {
      // The project keeps its work; only its video comes back.
      updateJob(attachTo, { file, smallerVideo, audioBuffer: null, fileLink });
    } else {
      const newJob: BatchJob = {
        id: jobId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        file,
        status: ProcessingStatus.IDLE,
        script: '',
        language: selectedLanguage,
        sourceLanguage: '',
        manualDuration: '',
        expression: 'Warm, conversational studio tone',
        pronunciations: [],
        ...newStyle(extra?.language || selectedLanguage),
        history: { past: [], future: [] },
        audioMetadata: null,
        audioBuffer: null,
        segments: [],
        xmlOutput: '',
        validationResult: null,
        synthesizedAudioUrl: null,
        synthesizedBlob: null,
        srtUrl: null,
        srtBlob: null,
        synthAudioBuffer: null,
        errorMsg: null,
        // Nothing is translated on upload; the user chooses once the transcript is in.
        targetSource: 'pending',
        // It starts with the settings the memory has for it (components/useAppMemory.ts).
        memory: { off: [] },
        ...(smallerVideo ? { smallerVideo } : {}),
        ...(fileLink ? { fileLink } : {}),
        ...(extra ?? {}),
      };
      // While a smaller copy is made, this saves the project without its video (storageService isAddingSmaller).
      await saveJobToStorage(newJob);
      // A new project goes in beside the others; nothing is deleted until the user deletes it.
      setQueue((prev) => [newJob, ...prev]);
      setActiveJobId(jobId);
      linkFileOpened(file);
    }

    let smallerJob: string | null = null;
    let soundRead = false;
    let lastShown = -1;
    try {
      const { metadata, buffer, segments } = await loadOriginal(file, attachTo ? { detect: false } : undefined, {
        smallerHeight: height,
        onProgress: (sent, total) => {
          // A redraw a percent is plenty.
          const pct = Math.floor((sent / Math.max(1, total)) * 100);
          if (pct === lastShown) return;
          lastShown = pct;
          setReadings((all) => (all[jobId] ? { ...all, [jobId]: { ...all[jobId], sent, total } } : all));
        },
        onSmallerJob: (id) => {
          smallerJob = id;
          if (!controller || controller.signal.aborted) stopSmallerCopy(id);
          else void runSmaller(jobId, controller, (signal, onProgress) => followSmallerCopy(id, file, { signal, onProgress }));
        },
      });
      updateJobWith(jobId, (job) => ({
        audioBuffer: buffer,
        audioMetadata: metadata,
        ...(job.segments.length > 0 ? {} : { segments }),
      }));
      originalRead(buffer);
      soundRead = true;
    } catch (e: any) {
      console.warn('Audio analysis notice:', e);
      if (isOriginalNeedsStep(e)) reportError(e, { title: `The sound of ${file.name} could not be opened`, safe: ORIGINAL_SAFE });
    } finally {
      originalRead(null);
      originalLoads.current.delete(jobId);
      setReadings((all) => {
        const { [jobId]: _done, ...rest } = all;
        return rest;
      });
    }

    // The server could not make the copy from the upload (an older server, a plain WAV): make it on its own.
    if (height && controller && !smallerJob && !controller.signal.aborted) {
      void runSmaller(jobId, controller, (signal, onProgress) => makeSmallerCopy(file, height, { signal, onProgress }));
    }

    // Adding a file only adds it: nothing goes to ElevenLabs until the user
    // presses Transcribe, so the language and speakers can be set first. A
    // link's "Download and transcribe" was that press: it runs once the sound is read.
    if (transcribeOnceIn.current.delete(file) && soundRead) {
      // The next render hands the transcribe its project.
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (activeJobIdRef.current === jobId) void handleAutoTranscribeRef.current();
    }
  };

  /* --------------------------- Smaller video copies --------------------------- */

  /**
   * Runs the work that makes project `jobId`'s smaller copy and puts the copy
   * in place of its video. Stopped or failed, the original stays (and, when it
   * was being added, is saved then). Progress is kept apart from the project,
   * so it is not saved a hundred times.
   */
  const runSmaller = async (
    jobId: string,
    controller: AbortController,
    work: (signal: AbortSignal, onProgress: (progress: SmallerProgress) => void) => Promise<{ file: File; encoder: string | null }>
  ) => {
    smallerControllers.current.set(jobId, controller);
    try {
      const made = await work(controller.signal, (progress) =>
        setSmallerRuns((runs) => ({
          ...runs,
          [jobId]: { ...progress, encodeStartedAt: runs[jobId]?.encodeStartedAt ?? (progress.phase === 'encode' ? Date.now() : undefined) },
        }))
      );
      if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      updateJobWith(jobId, (job) =>
        job.smallerVideo?.state === 'running'
          ? { file: made.file, smallerVideo: { ...job.smallerVideo, state: 'done', toBytes: made.file.size, encoder: made.encoder, seen: false } }
          : {}
      );
    } catch (err: any) {
      const stopped = controller.signal.aborted;
      if (!stopped) console.warn('The smaller copy could not be made:', err);
      updateJobWith(jobId, (job) =>
        job.smallerVideo?.state === 'running'
          ? { smallerVideo: { ...job.smallerVideo, state: stopped ? 'stopped' : 'failed', message: stopped ? undefined : err?.message, seen: false } }
          : {}
      );
    } finally {
      if (smallerControllers.current.get(jobId) === controller) smallerControllers.current.delete(jobId);
      setSmallerRuns((runs) => {
        const { [jobId]: _gone, ...rest } = runs;
        return rest;
      });
    }
  };

  /**
   * Stops project `jobId`'s smaller copy. Said at once on the project, even
   * while the video is still going up and the copy has not started yet.
   */
  const stopSmaller = (jobId: string) => {
    smallerControllers.current.get(jobId)?.abort();
    smallerControllers.current.delete(jobId);
    setSmallerRuns((runs) => {
      const { [jobId]: _gone, ...rest } = runs;
      return rest;
    });
    updateJobWith(jobId, (job) => (job.smallerVideo?.state === 'running' ? { smallerVideo: { ...job.smallerVideo, state: 'stopped', seen: false } } : {}));
  };

  /** Make video smaller, from Projects: the same window, for a project's video that is already in. */
  const openMakeSmaller = async (jobId: string) => {
    const job = queueRef.current.find((j) => j.id === jobId);
    if (!job?.file) return;
    setIsQueueModalOpen(false);
    setAddVideo({ file: job.file, info: null, encoder: null, mode: 'existing', jobId });
    const [info, encoder] = await Promise.all([readVideoInfo(job.file), fastestEncoder()]);
    setAddVideo((open) => (open?.jobId === jobId ? { ...open, info, encoder } : open));
  };

  const chooseAddVideo = (choice: AddVideoChoice, always: boolean) => {
    const open = addVideo;
    setAddVideo(null);
    if (!open) return;
    if (open.mode === 'existing') {
      const job = queueRef.current.find((j) => j.id === open.jobId);
      if (!job?.file || choice === 'keep') return;
      updateJob(job.id, { smallerVideo: { mode: 'existing', state: 'running', height: choice, fromBytes: job.file.size } });
      const controller = new AbortController();
      const file = job.file;
      setSmallerRuns((runs) => ({ ...runs, [job.id]: { phase: 'upload', share: 0, encoder: null } }));
      void runSmaller(job.id, controller, (signal, onProgress) => makeSmallerCopy(file, choice, { signal, onProgress }));
      return;
    }
    if (always) saveSmallerAlways(choice);
    if (choice === 'keep') void addProject(open.file, { attachTo: open.attachTo });
    else void addProject(open.file, { attachTo: open.attachTo, height: choice });
  };

  // A project deleted while its copy is made stops the copy.
  useEffect(() => {
    for (const [jobId, controller] of smallerControllers.current) {
      if (!queue.some((job) => job.id === jobId)) controller.abort();
    }
  }, [queue]);

  // Load the sample: a 29.5-second, two-speaker clip read by real ElevenLabs
  // voices (Jessica = Host, Chris = Guest), public/samples/dhvani-sample.mp4.
  // The line times below are where each voice speaks in that file.
  const handleLoadSampleSession = async () => {
    const segments: AudioSegment[] = [
      {
        id: 'seg-1',
        startTime: 0.2,
        endTime: 6.3,
        duration: 6.1,
        speaker: 'Host',
        originalText: 'Welcome back to the podcast. Today we are exploring the frontiers of artificial intelligence.',
        targetText: 'पॉडकास्ट में फिर स्वागत है। आज बात एआई के नए दौर की।',
        textSource: 'Welcome back to the podcast. Today we are exploring the frontiers of artificial intelligence.',
        textTarget: 'पॉडकास्ट में फिर स्वागत है। आज बात एआई के नए दौर की।',
        emotion: 'conversational',
        speedRate: 1.0,
      },
      {
        id: 'seg-2',
        startTime: 7.0,
        endTime: 12.69,
        duration: 5.69,
        speaker: 'Guest',
        originalText: 'Thank you for having me. The rate of progress over the last six months has been truly unprecedented.',
        targetText: 'शुक्रिया। पिछले छह महीनों में जो तरक्की हुई, वो बेमिसाल है।',
        textSource: 'Thank you for having me. The rate of progress over the last six months has been truly unprecedented.',
        textTarget: 'शुक्रिया। पिछले छह महीनों में जो तरक्की हुई, वो बेमिसाल है।',
        emotion: 'thoughtful',
        speedRate: 1.0,
      },
      {
        id: 'seg-3',
        startTime: 13.29,
        endTime: 17.79,
        duration: 4.5,
        speaker: 'Host',
        originalText: 'Let us dive straight into multimodal models and live speech translation.',
        targetText: 'चलिए, सीधे मल्टीमोडल मॉडल और लाइव अनुवाद पर आएँ।',
        textSource: 'Let us dive straight into multimodal models and live speech translation.',
        textTarget: 'चलिए, सीधे मल्टीमोडल मॉडल और लाइव अनुवाद पर आएँ।',
        emotion: 'enthusiastic',
        speedRate: 1.0,
      },
      {
        id: 'seg-4',
        startTime: 18.49,
        endTime: 24.11,
        duration: 5.62,
        speaker: 'Guest',
        originalText: 'The big change is that a voice can now keep its natural pauses and emotion in another language.',
        targetText: 'सबसे बड़ा बदलाव ये है कि आवाज़ अब दूसरी भाषा में भी अपने ठहराव और भाव रखती है।',
        textSource: 'The big change is that a voice can now keep its natural pauses and emotion in another language.',
        textTarget: 'सबसे बड़ा बदलाव ये है कि आवाज़ अब दूसरी भाषा में भी अपने ठहराव और भाव रखती है।',
        emotion: 'thoughtful',
        speedRate: 1.0,
      },
      {
        id: 'seg-5',
        startTime: 24.71,
        endTime: 29.23,
        duration: 4.52,
        speaker: 'Host',
        originalText: 'So every speaker can be heard by far more people. Let us see how.',
        targetText: 'यानी हर वक्ता को कहीं ज़्यादा लोग सुन सकते हैं। चलिए, देखते हैं कैसे।',
        textSource: 'So every speaker can be heard by far more people. Let us see how.',
        textTarget: 'यानी हर वक्ता को कहीं ज़्यादा लोग सुन सकते हैं। चलिए, देखते हैं कैसे।',
        emotion: 'enthusiastic',
        speedRate: 1.0,
      },
    ];

    const response = await fetch('./samples/dhvani-sample.mp4');
    if (!response.ok) throw new Error(`Could not load the sample (${response.status}).`);
    const bytes = await response.arrayBuffer();
    const file = new File([bytes], 'dhvani_sample.mp4', { type: 'video/mp4' });
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    let buffer: AudioBuffer;
    try {
      buffer = await audioCtx.decodeAudioData(bytes.slice(0));
    } finally {
      void audioCtx.close();
    }

    // The sample's lines are written in Hindi. Any other dub language starts
    // from the transcript and waits for translate or a pasted script, as an
    // upload does; nothing is translated on load.
    const sampleIsInTarget = !selectedLanguage || selectedLanguage === 'Hindi';
    if (!sampleIsInTarget) {
      segments.forEach((s) => {
        s.textTarget = '';
        s.targetText = '';
      });
    }

    const fullScript = sampleIsInTarget ? segments.map((s) => `[${s.speaker}]: ${s.targetText}`).join('\n\n') : '';

    const newJob: BatchJob = {
      id: Math.random().toString(36).substring(2, 9),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      file,
      status: ProcessingStatus.IDLE,
      script: fullScript,
      language: selectedLanguage,
      manualDuration: '0:29.50',
      expression: 'Warm, conversational studio tone',
      pronunciations: [],
      history: { past: [], future: [] },
      audioMetadata: { fileName: file.name, fileType: file.type, duration: buffer.duration },
      audioBuffer: buffer,
      segments,
      xmlOutput: '',
      validationResult: null,
      synthesizedAudioUrl: null,
      synthesizedBlob: null,
      srtUrl: null,
      srtBlob: null,
      synthAudioBuffer: null,
      errorMsg: null,
      detectedLanguage: 'English',
      targetSource: sampleIsInTarget ? 'translated' : 'pending',
    };

    await saveJobToStorage(newJob);
    // A new project goes in beside the others; nothing is deleted until the user deletes it.
    setQueue((prev) => [newJob, ...prev]);
    setActiveJobId(newJob.id);
  };

  /**
   * Transcribes with ElevenLabs and stops at the transcript.
   *
   * ElevenLabs owns the transcript and every timestamp. The user then chooses
   * automatic translation or their own script; neither runs from here.
   */
  /** Transcribe, as pressed in Source & voice. True once there is a transcript; false when it failed or was cancelled. */
  /**
   * Edit only (no dub): the project gets a silent dub with no lines, and
   * opens on Dub, where Video edit is. The video's own sound plays.
   */
  const startEditOnly = useCallback(
    (job: BatchJob): string | null => {
      if (job.syncReport && !isEditOnly(job)) return 'This project already has a dub: open Video edit from the Dub step.';
      const duration = job.audioMetadata?.duration || 0;
      if (!(duration > 0)) return 'The length of this file is not known yet. Wait for it to load and try again.';
      updateJobWith(job.id, (now) => ({ ...editOnlyUpdates(now, duration), lastStep: 3 }), { label: 'Edit video only' });
      if (activeJobIdRef.current === job.id) setStepOverride(3);
      return null;
    },
    [updateJobWith]
  );

  // An AI app's transcribe runs the one Source & voice runs, on the project open by then.
  const handleAutoTranscribeRef = useRef<() => Promise<boolean>>(async () => false);
  const handleAutoTranscribe = async (): Promise<boolean> => {
    if (!activeJob) return false;
    try {
      const targetLang = activeJob.language || selectedLanguage;
      const result = await runTranscription(activeJob.id, activeJob.file);
      if (!result) return false;

      updateJob(activeJob.id, {
        language: targetLang,
        sourceLanguage: '',
        detectedLanguage: result.detectedLanguage,
        script: '',
        segments: result.segments,
        originalSrt: result.originalSrt,
        translatedSrt: '',
        translationWarning: null,
        untranslatedCueIds: null,
        targetSource: 'pending',
        editOnly: false,
        transcriptCuts: null,
        reviewHistory: null,
        errorMsg: null,
        xmlOutput: '',
        validationResult: null,
        synthesizedAudioUrl: null,
        synthesizedBlob: null,
        srtUrl: null,
        srtBlob: null,
        synthAudioBuffer: null,
        syncedAudioUrl: null,
        syncedBlob: null,
        syncedAudioBuffer: null,
        syncReport: null,
        syncBank: null,
        syncBankBlob: null,
        syncTakes: null,
        syncEdits: null,
        syncBaseReport: null,
        syncBeforeVoiceChange: null,
        syncChangedVoices: null,
        dubStems: null,
        dubMix: null,
        syncedStems: null,
        syncMix: null,
        lastStep: 2,
      });
      // The transcript is in, so Review is open: go there, if this project is still the one on screen.
      if (activeJobIdRef.current === activeJob.id) setStepOverride(2);
      return true;
    } catch (err: any) {
      updateJob(activeJob.id, { errorMsg: describePipelineError(err) });
      reportError(err, { title: 'Transcription failed', safe: 'Your file and project are unchanged.' });
      return false;
    }
  };
  handleAutoTranscribeRef.current = handleAutoTranscribe;

  /** A project's Natural tags: those saved with it and those heard since. */
  const expressionTagsOf = (job: BatchJob): ExpressionTags => ({ ...job.expressionTags, ...expressionLiveRef.current[job.id] });

  /** Saves lines' Natural tags with the project; tags of wordings no longer in the script are dropped. */
  const saveExpressionTags = (jobId: string, entries: ExpressionTags, language: string) => {
    expressionLiveRef.current[jobId] = { ...expressionLiveRef.current[jobId], ...entries };
    updateJobWith(jobId, (job) => ({ expressionTags: keepCurrent({ ...job.expressionTags, ...entries }, job.segments, language) }));
  };

  /** Stops the background run, if any, once it has let go. */
  const stopExpressionRun = async () => {
    const run = expressionRunRef.current;
    if (!run) return;
    run.controller.abort();
    await run.done.catch(() => {});
  };

  /** Hears, in the background, the sections of a project's script not heard yet. */
  const startExpressionRun = (job: BatchJob, language: string) => {
    if (expressionRunRef.current || !job.audioBuffer) return;
    const controller = new AbortController();
    const tags = expressionTagsOf(job);
    const rules = expressionRulesRef.current;
    const plan = planExpression(job.segments, language, tags, rules);
    if (plan.toHear.length === 0) return;
    const startedAt = Date.now();
    setExpressionDone(null);
    setExpressionRun({ jobId: job.id, heard: plan.sections.length - plan.toHear.length, total: plan.sections.length, startedAt });
    const done = hearExpression(job.audioBuffer, job.segments, language, tags, {
      signal: controller.signal,
      rules,
      onSection: (entries, heard, total, heardWith) => {
        saveExpressionTags(job.id, entries, language);
        noteExpressionRules(heardWith);
        if (expressionRunRef.current?.controller === controller) setExpressionRun({ jobId: job.id, heard, total, startedAt });
      },
    })
      .then(() => {
        if (!controller.signal.aborted) setExpressionDone(job.id);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setExpressionHeld((held) => ({ ...held, [job.id]: err instanceof Error ? err.message : String(err) }));
      })
      .finally(() => {
        if (expressionRunRef.current?.controller !== controller) return;
        expressionRunRef.current = null;
        setExpressionRun(null);
      });
    expressionRunRef.current = { jobId: job.id, controller, done };
  };

  /**
   * Voice expression Natural: the job's cues tagged from the original speaker's
   * delivery. Lines heard ahead of Dub are used as they are; only sections with
   * a line not heard yet are heard now, and saved with the project. `onListen`
   * hears how many of those sections are done.
   */
  const sourceTaggedSegments = async (job: BatchJob, language: string, signal: AbortSignal, onListen?: (done: number, toHear: number) => void) => {
    // A run in the background stops; what it heard is kept and not heard again.
    await stopExpressionRun();
    let tags = expressionTagsOf(job);
    // Lines heard with older tag rules are heard again first.
    let rules = await loadExpressionRules();
    const plan = planExpression(job.segments, language, tags, rules);
    if (plan.toHear.length > 0) {
      if (!job.audioBuffer) {
        throw new Error('The source audio is not loaded, so it cannot be matched. Reopen the project, or set Expression to Neutral.');
      }
      const before = plan.sections.length - plan.toHear.length;
      onListen?.(0, plan.toHear.length);
      await hearExpression(job.audioBuffer, job.segments, language, tags, {
        signal,
        rules,
        onSection: (entries, heard, _total, heardWith) => {
          saveExpressionTags(job.id, entries, language);
          tags = { ...tags, ...entries };
          if (heardWith) rules = heardWith;
          onListen?.(heard - before, plan.toHear.length);
        },
      });
    }
    return taggedSegments(job.segments, language, tags, rules);
  };

  /**
   * Sync: voices the cues line by line and places each line on its source
   * phrase, so the dub plays in step with the original. The result is the
   * synced dub, its own file beside the dub (which it leaves alone), and is
   * exactly as long as the source.
   */
  /** Stops an edit render that is waiting or running; its edits stay, unrendered. */
  const cancelSyncEditRender = (jobId: string) => {
    renderHold.take(jobId);
    const run = syncEditRunsRef.current[jobId];
    if (!run) return;
    if (run.timer !== null) window.clearTimeout(run.timer);
    run.controller?.abort();
    delete syncEditRunsRef.current[jobId];
  };

  /**
   * Renders the synced dub again with its edits, `delay` ms from now unless
   * another edit comes first, and puts it where the synced dub is: the player,
   * the download and the waveform all follow it. While the project is held
   * (holdingRender) it waits for the end of that, unless `evenHeld`.
   */
  const scheduleSyncEditRender = (
    jobId: string,
    input: SyncEditRenderInput,
    delay = timelineOpenRef.current && jobId === activeJobIdRef.current ? LIVE_EDIT_RENDER_DELAY_MS : SYNC_EDIT_RENDER_DELAY_MS,
    { evenHeld = false } = {}
  ) => {
    cancelSyncEditRender(jobId);
    // No line and no dub edit (Edit only's silent dub): its file is already right, and its empty bank is nothing to render.
    if (!dubHasAudioToRender(input.bank, input.edits)) {
      updateJobWith(jobId, (job) => (job.syncRenderDue ? { syncRenderDue: false } : {}));
      setSyncEditStatus(jobId, { state: 'ready' });
      return;
    }
    // Saved with the project: closed before the render, it is made when the project is next open.
    updateJobWith(jobId, (job) => (job.syncRenderDue ? {} : { syncRenderDue: true }));
    setSyncEditStatus(jobId, { state: 'pending' });
    if (!evenHeld && renderHold.keep(jobId, input)) return;
    const begin = async () => {
      const controller = new AbortController();
      syncEditRunsRef.current[jobId] = { timer: null, controller, begin, input };
      setSyncEditStatus(jobId, { state: 'rendering' });
      try {
        // Each speaker's level from their lane, as the project has it when the render starts.
        const levels = queueRef.current.find((job) => job.id === jobId)?.syncSpeakerLevels;
        const { blob, stems, mix } = await renderSyncEdits(
          { bank: withSpeakerLevels(input.bank, levels), bankBlob: input.bankBlob, edits: input.edits, report: input.baseReport, sourceDuration: input.sourceDuration, source: input.source },
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        const several = Boolean(input.baseReport.mix);
        const previousUrl = syncedUrlOf(jobId);
        updateJob(jobId, {
          syncedAudioUrl: url,
          syncedBlob: blob,
          syncedStems: several ? stems : null,
          // The overlaps kept are the sync's; the peak and gains are the edited mix's.
          syncMix: several ? { ...(input.baseReport.mix as DubMixReport), ...(mix || {}) } : null,
          syncedAudioBuffer: null,
        });
        decodingSynthUrlRef.current = url;
        readStreamedAudioUrl(url)
          .then((buffer) => {
            if (syncedUrlOf(jobId) === url) updateJob(jobId, { syncedAudioBuffer: buffer });
          })
          .catch(console.warn)
          .finally(() => {
            if (decodingSynthUrlRef.current === url) decodingSynthUrlRef.current = null;
          });
        // The file before this render is kept with the project as a Blob until replaced; its URL can go once the player has moved on.
        if (previousUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 5000);
        setSyncEditStatus(jobId, { state: 'ready' });
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        console.error('Edit render error:', err);
        setSyncEditStatus(jobId, { state: 'error', message: 'The edited dub could not be rendered.' });
        reportError(err, { title: 'Your edits could not be rendered', safe: 'Your edits are kept — Try again on the timeline renders them again.' });
      } finally {
        if (syncEditRunsRef.current[jobId]?.controller === controller) delete syncEditRunsRef.current[jobId];
      }
    };
    syncEditRunsRef.current[jobId] = { timer: window.setTimeout(begin, delay), controller: null, begin, input };
  };
  scheduleRenderRef.current = scheduleSyncEditRender;

  /**
   * Holds the dub's renders until the function it returns is called: changes
   * are in the project and heard live at once, and the file is rendered once,
   * when the last hold ends. A render still waiting for a pause waits for that
   * too; one that has started goes on.
   */
  const holdRenders = (jobId: string) => {
    const free = renderHold.hold(jobId);
    const run = syncEditRunsRef.current[jobId];
    if (run && run.timer !== null) {
      window.clearTimeout(run.timer);
      delete syncEditRunsRef.current[jobId];
      renderHold.keep(jobId, run.input);
    }
    return free;
  };

  /** Does `work` with the dub's renders held (holdRenders). */
  const holdingRender = async <T,>(jobId: string, work: () => Promise<T>): Promise<T> => {
    const free = holdRenders(jobId);
    try {
      return await work();
    } finally {
      free();
    }
  };

  /** Starts a render that is still waiting for a pause in the edits. */
  const startWaitingRender = (jobId: string) => {
    const run = syncEditRunsRef.current[jobId];
    if (!run || run.timer === null) return;
    window.clearTimeout(run.timer);
    void run.begin();
  };

  /**
   * The project once its dub's file has every edit in it, for whatever saves
   * or sends that file. Throws when the edits could not be put in it, so an
   * older dub is never handed out as the newest.
   */
  const dubReady = async (jobId: string): Promise<BatchJob> => {
    // What Auto-fix is working out belongs in the file too.
    await autoFixSettledRef.current(jobId);
    const jobNow = () => queueRef.current.find((j) => j.id === jobId);
    // Without its lines the dub is a file, with nothing to render into it.
    const due = () => Boolean(jobNow()?.syncRenderDue && jobNow()?.syncBank);
    // Wanted in the middle of a run of retakes: what it has done so far is rendered now.
    const renderHeld = () => {
      const held = syncEditRunsRef.current[jobId] ? undefined : renderHold.take(jobId);
      if (held) scheduleSyncEditRender(jobId, held, 0, { evenHeld: true });
    };
    renderHeld();
    if (due() && !syncEditRunsRef.current[jobId]) renderDubOf(jobId, 0, { evenHeld: true });
    const until = Date.now() + 10 * 60_000;
    while (syncEditRunsRef.current[jobId] && Date.now() < until) {
      // Another edit meanwhile waits again: it is not waited for a second time.
      startWaitingRender(jobId);
      await new Promise((resolve) => setTimeout(resolve, 50));
      renderHeld();
    }
    // The project as the finished render left it reaches queueRef with the next drawing of the page.
    await waitFor(() => !due());
    const job = jobNow();
    if (!job) throw new Error('That project is not in Dhvani any more.');
    if (due()) throw new Error('Your last edits could not be put into the dub. Press Try again on the timeline, then save it again.');
    return job;
  };

  // The file is wanted soon when the dub no longer plays live, and for the project left behind and the voice changer.
  useEffect(() => {
    for (const id of Object.keys(syncEditRunsRef.current)) {
      if (!timelineOpenRef.current || id !== activeJobId || isVoiceChangerOpen || isQueueModalOpen) startWaitingRender(id);
    }
  }, [liveDub, timelineAudio?.open, activeJobId, isVoiceChangerOpen, isQueueModalOpen, syncEditStatus.state]);

  // Edits the dub's file never got (Dhvani closed first, or a Sync that was then stopped): it is rendered now.
  useEffect(() => {
    if (!activeJob?.syncRenderDue || syncEditRunsRef.current[activeJob.id] || renderHold.isHeld(activeJob.id) || syncEditStatus.state === 'error') return;
    if (WORKING.has(activeJob.status) || syncRunRef.current?.projectId === activeJob.id) return;
    // Clips of the original on the dub are cut from the original: once it is here.
    if (!activeJob.audioBuffer && originalParts(activeJob.syncEdits, sourceDurationOf(activeJob)).length > 0) return;
    renderDubOf(activeJob.id);
  }, [activeJob?.id, activeJob?.syncRenderDue, activeJob?.audioBuffer, activeJob?.status, syncEditStatus.state, renderHoldsEnded]);

  /**
   * Edit timing changed a line, or a track (with `tracks`, the tracks as they
   * are now, in the same step): the report follows at once, the audio once the
   * user pauses. Clips on tracks are not in the synced dub's file, so a change
   * to them alone renders nothing.
   */
  const handleSyncEditsChange = (edits: SyncEdits, label?: string, tracks?: AudioTrack[], captions?: { subtitleEdits: Record<string, SubtitleEdit> | null }) => {
    if (!activeJob?.syncBank || !activeJob.syncBaseReport) return;
    const clean = hasEdits(edits) ? edits : null;
    const dubChanged = JSON.stringify(withoutAudioClips(clean)) !== JSON.stringify(withoutAudioClips(activeJob.syncEdits));
    updateJob(
      activeJob.id,
      {
        syncEdits: clean,
        syncReport: measureEdits(activeJob.syncBaseReport, activeJob.syncBank, clean),
        ...(tracks && { syncAudioTracks: tracks.length > 0 ? tracks : null }),
        // The captions moved, cut or joined with the dub, in the same step.
        ...(captions && { subtitleEdits: captions.subtitleEdits }),
      },
      label ? { label: `Audio edit: ${label}` } : undefined
    );
    if (!dubChanged) return;
    scheduleSyncEditRender(activeJob.id, {
      bank: activeJob.syncBank,
      bankBlob: activeJob.syncBankBlob,
      baseReport: activeJob.syncBaseReport,
      edits: clean,
      sourceDuration: sourceDurationOf(activeJob),
      source: activeJob.audioBuffer,
    });
  };

  /**
   * V1's pieces rearranged in Video edit (services/v1Arrange.ts): what goes
   * along moves with them in one step, and the dub is rendered where its lines
   * are now. Undo puts all of it back.
   */
  const handleArrangeV1 = (map: TimeMap, how: ArrangeHow, label: string) =>
    handleWholeEdit((job) => {
      const updates = arrangeV1(job, map, how);
      // With Link off the dub's file stays as it is.
      return { updates, render: how.link };
    }, label);

  /**
   * An edit of the whole timeline (services/wholeTimeline.ts): one change of
   * the project and one step to undo; the dub is rendered again when it changed.
   */
  const handleWholeEdit = (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => {
    const job = queueRef.current.find((j) => j.id === activeJob?.id);
    if (!job) return;
    const { updates, render } = change(job);
    if (Object.keys(updates).length === 0) return;
    updateJob(job.id, updates, { label });
    const bank = updates.syncBank ?? job.syncBank;
    const baseReport = updates.syncBaseReport ?? job.syncBaseReport;
    if (!bank || !baseReport || !('syncBank' in updates || 'syncEdits' in updates)) return;
    const edits = 'syncEdits' in updates ? updates.syncEdits ?? null : job.syncEdits ?? null;
    if (render === false || (render === undefined && JSON.stringify(withoutAudioClips(edits)) === JSON.stringify(withoutAudioClips(job.syncEdits)) && !updates.syncBank)) return;
    scheduleSyncEditRender(job.id, { bank, bankBlob: job.syncBankBlob, baseReport, edits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer });
  };

  /**
   * What autoDirect makes of a project's dub, worked out off the page, and the
   * project it is for. The user can go on editing meanwhile: a dub changed
   * before the answer came is worked out again as it is then, so no edit is
   * ever written over. Null when the project went, is being dubbed, or was
   * synced again (or that Sync undone): the dub asked about is not there.
   */
  const workOutAutoFix = async (jobId: string, stateOf: (job: BatchJob) => AutoFixState | null, limits: AutoFixLimits): Promise<{ job: BatchJob; result: AutoFixResult } | null> => {
    const projectNow = () => {
      const job = queueRef.current.find((j) => j.id === jobId);
      return !job?.syncBank || !job.syncBaseReport || syncRunRef.current?.projectId === jobId || WORKING.has(job.status) ? null : job;
    };
    const epoch = projectNow()?.syncEpoch ?? null;
    for (;;) {
      const job = projectNow();
      const state = job && (job.syncEpoch ?? null) === epoch ? stateOf(job) : null;
      if (!job || !state) return null;
      const result = await autoDirectOffPage(state, limits);
      // Not under a line being dragged: what the drag changed is then worked out again.
      await pointerFree();
      const now = projectNow();
      const same = now && (['syncBank', 'syncBaseReport', 'syncEdits', 'syncTakes', 'syncPendingLines'] as const).every((field) => now[field] === job[field]);
      if (now && same) return { job: now, result };
    }
  };

  /** One Auto-fix at a time on a project: the next waits for the one before, and the button says it is at work. */
  const whileAutoFixing = async <T,>(jobId: string, work: () => Promise<T>): Promise<T> => {
    const before = autoFixWorkRef.current[jobId];
    const mine = (async () => {
      await before?.catch(() => undefined);
      return work();
    })();
    autoFixWorkRef.current[jobId] = mine;
    setAutoFixWorking((all) => ({ ...all, [jobId]: true }));
    try {
      return await mine;
    } finally {
      if (autoFixWorkRef.current[jobId] === mine) {
        delete autoFixWorkRef.current[jobId];
        setAutoFixWorking(({ [jobId]: _done, ...rest }) => rest);
      }
    }
  };

  /** Once no Auto-fix is at work on the project, or on any. */
  const autoFixSettled = async (jobId?: string) => {
    for (;;) {
      const works = jobId === undefined ? Object.values(autoFixWorkRef.current) : [autoFixWorkRef.current[jobId]].filter(Boolean);
      if (works.length === 0) return;
      await Promise.allSettled(works);
    }
  };

  autoFixSettledRef.current = autoFixSettled;

  /**
   * Auto-fix (services/autoDirector.ts) on a synced project: the lines that
   * don't fit get a better take they already have, or a small move or
   * stretch, all as one step in the history, rendered once. No word changes
   * and no credit: nothing is voiced.
   */
  const runAutoFix = (jobId: string, limits: AutoFixLimits): Promise<AutoFixRun | null> => whileAutoFixing(jobId, async () => {
    const worked = await workOutAutoFix(
      jobId,
      (now) => now.syncBank && now.syncBaseReport ? { syncBank: now.syncBank, syncBaseReport: now.syncBaseReport, syncEdits: now.syncEdits, syncTakes: now.syncTakes, syncPendingLines: now.syncPendingLines } : null,
      limits
    );
    if (!worked) return null;
    const { job, result: { outcome, updates } } = worked;
    const undoKey = updates ? `auto-fix-${outcome.at}` : null;
    const lines: AutoFixRun['lines'] = {};
    if (updates) for (const change of outcome.changes) lines[change.key] = { before: autoFixLineState(job, change.key), after: autoFixLineState(updates, change.key) };
    if (updates && undoKey) {
      const count = outcome.changes.length;
      updateJob(jobId, updates, { label: `Auto-fix: ${count} line${count === 1 ? '' : 's'}`, key: undoKey });
      scheduleSyncEditRender(
        jobId,
        { bank: updates.syncBank, bankBlob: job.syncBankBlob, baseReport: updates.syncBaseReport, edits: updates.syncEdits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer },
        0
      );
    }
    const run: AutoFixRun = { outcome, undoKey, lines, epoch: job.syncEpoch ?? null };
    // Kept in the ref at once too, for an AI app's command that reads it before the next render.
    autoFixRunsRef.current = { ...autoFixRunsRef.current, [jobId]: run };
    setAutoFixRuns((runs) => ({ ...runs, [jobId]: run }));
    return run;
  });

  /** Auto-fix asked for by the button, or after Sync: an error is shown, not thrown. */
  const startAutoFix = (jobId: string, limits: AutoFixLimits) =>
    void runAutoFix(jobId, limits).catch((err) => reportError(err, { title: 'Auto-fix could not run', safe: 'Nothing in the dub was changed.' }));

  /** True while line `key` is still as Auto-fix left it: then it can be put back on its own. */
  const canPutBackAutoFix = (job: BatchJob | null | undefined, key: string) => {
    const run = job ? autoFixRuns[job.id] : undefined;
    const kept = run?.lines[key];
    return Boolean(job && kept && !run?.undone && run?.retake?.state !== 'running' && sameLineState(autoFixLineState(job, key), kept.after));
  };

  /**
   * Lines put back as Sync left them, in one step: each still as Auto-fix left
   * it (a line changed since is the user's and stays). The takes voiced stay
   * with their lines, to pick in the takes panel; only which one plays goes back.
   */
  const putBackAutoFix = (jobId: string, keys: string[], label?: string) => {
    const job = queueRef.current.find((j) => j.id === jobId);
    const run = autoFixRunsRef.current[jobId];
    if (!job?.syncBank || !job.syncBaseReport || !run) return 0;
    const back = keys.filter((key) => run.lines[key] && sameLineState(autoFixLineState(job, key), run.lines[key].after));
    if (back.length === 0) return 0;
    let bank = job.syncBank;
    let units = job.syncBaseReport.units;
    const nextEdits: SyncEdits = { ...(job.syncEdits ?? {}) };
    let takes = job.syncTakes ?? null;
    for (const key of back) {
      const { before } = run.lines[key];
      if (before.line) bank = { ...bank, lines: bank.lines.map((l) => (l.key === key ? before.line! : l)) };
      if (before.unit) units = units.map((u) => (u.key === key ? before.unit! : u));
      if (before.edit) nextEdits[key] = before.edit;
      else delete nextEdits[key];
      const list = takes?.[key];
      if (list && before.active && list.active !== before.active) takes = { ...takes, [key]: { ...list, active: before.active } };
    }
    const base = {
      ...job.syncBaseReport,
      units,
      summary: { ...job.syncBaseReport.summary, exceeded: units.filter((u) => u.exceeded).length, short: units.filter((u) => u.short).length, cutOff: units.filter((u) => u.cutOff).length },
    };
    const edits = hasEdits(nextEdits) ? nextEdits : null;
    const numberOf = (key: string) => job.segments.findIndex((seg) => String(seg.id) === String(run.lines[key].before.unit?.cueIds[0] ?? key)) + 1;
    updateJob(
      jobId,
      { syncBank: bank, syncBaseReport: base, syncEdits: edits, syncTakes: takes, syncReport: measureEdits(base, bank, edits) },
      { label: label ?? (back.length === 1 ? `Auto-fix: line ${numberOf(back[0]) || back[0]} put back` : `Auto-fix: ${back.length} lines put back`) }
    );
    scheduleSyncEditRender(jobId, { bank, bankBlob: job.syncBankBlob, baseReport: base, edits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer }, 0);
    return back.length;
  };

  /** True while any line Auto-fix changed is still as it left it. */
  const canUndoAutoFix = (job: BatchJob | null | undefined) => {
    const run = job ? autoFixRuns[job.id] : undefined;
    return Boolean(run && !run.undone && Object.keys(run.lines).some((key) => canPutBackAutoFix(job, key)));
  };

  /** Everything Auto-fix changed, put back in one step: the lines changed since stay as they are. */
  const undoAutoFix = (jobId: string) => {
    const run = autoFixRunsRef.current[jobId];
    if (!run || run.undone || run.retake?.state === 'running') return;
    if (putBackAutoFix(jobId, Object.keys(run.lines), 'Auto-fix: undone') === 0) return;
    setAutoFixRuns((runs) => (runs[jobId] ? { ...runs, [jobId]: { ...runs[jobId], undone: true } } : runs));
  };

  /** What Auto-fix's retakes would be for the project now: the lines a new read could fix, and the credits, about. */
  const autoRetakeOffer = (job: BatchJob | null | undefined, limits: AutoRetakeLimits, runs = autoFixRuns) => {
    const run = job ? runs[job.id] : undefined;
    if (!job?.syncBaseReport || !run || run.undone || run.retake) return null;
    const factor = elModels.find((m) => m.model_id === elModelId)?.token_cost_factor ?? 1;
    const plans = planRetakes(run.outcome.left, job.syncBaseReport, limits, factor, readOptions(job.syncOptions).commaRetake === false ? null : job.segments);
    return plans.length ? { ...retakeEstimate(plans, limits.ceiling), ceiling: limits.ceiling } : null;
  };

  /**
   * Auto-fix's retakes (Phase 2, services/autoRetake.ts), once the user said
   * yes to what they may cost: each line left that a new read could fix is
   * read again in its own words, one read at a time, until a take fits, its
   * reads run out or the next would pass the credit ceiling. A take that
   * doesn't sound like the line's own is kept with its takes but never played.
   * Then Auto-fix picks among the takes and fits them (autoDirect), as one
   * step; the reads themselves stay with their lines whatever happens.
   */
  const runAutoRetake = async (jobId: string, fixLimits: AutoFixLimits, limits: AutoRetakeLimits) => {
    const job0 = queueRef.current.find((j) => j.id === jobId);
    const run = autoFixRunsRef.current[jobId];
    if (!job0?.syncBank || !job0.syncBaseReport || !run || run.undone || run.retake || jobId !== aiLiveRef.current.activeId) return;
    const factor = elModels.find((m) => m.model_id === elModelId)?.token_cost_factor ?? 1;
    const plans = planRetakes(run.outcome.left, job0.syncBaseReport, limits, factor, readOptions(job0.syncOptions).commaRetake === false ? null : job0.segments);
    if (plans.length === 0) return;
    const setRetake = (patch: Partial<AutoRetakeRun>) =>
      setAutoFixRuns((runs) => (runs[jobId] ? { ...runs, [jobId]: { ...runs[jobId], retake: { ...(runs[jobId].retake ?? { state: 'running', done: 0, of: plans.length, credits: 0 }), ...patch } } } : runs));
    autoRetakeStopRef.current[jobId] = false;
    setRetake({ state: 'running', done: 0, of: plans.length, credits: 0 });

    // The project as the app shows it: no retake in flight, and the handlers' project is the one in the queue.
    const settled = () => {
      const now = queueRef.current.find((j) => j.id === jobId);
      const live = aiLiveRef.current;
      return !live.syncTakesBusy && live.activeId === jobId && live.activeBankId === (now?.syncBank?.bankId ?? null);
    };
    let credits = 0;
    const rejected: string[] = [];
    const held: string[] = [];
    const retaken: Record<string, number> = {};
    const log: AutoFixTry[] = [];
    let stopped = false;
    lines: for (const [i, plan] of plans.entries()) {
      for (const ask of plan.asks) {
        if (autoRetakeStopRef.current[jobId]) {
          stopped = true;
          break lines;
        }
        if (credits + plan.creditsEach > limits.ceiling) {
          if (!retaken[plan.key]) held.push(plan.key);
          break;
        }
        setRetake({ current: plan.key, done: i, credits });
        await waitFor(settled, 15000);
        const before = queueRef.current.find((j) => j.id === jobId);
        if (!before?.syncBank || !before.syncBaseReport || aiLiveRef.current.activeId !== jobId) {
          stopped = true;
          break lines;
        }
        const unit = before.syncBaseReport.units.find((u) => u.key === plan.key);
        const line = before.syncBank.lines.find((l) => l.key === plan.key);
        if (!unit || !line) break;
        const rate = before.syncBank.sampleRate;
        const had = new Set(takesOf(before.syncTakes, line, unit, rate).takes.map((t) => t.id));
        await aiLiveRef.current.handleVoiceSyncTakes(unit, { direction: ask.direction, count: 1, ...(ask.text && { text: ask.text }) }, { use: false });
        await waitFor(settled, 15000);
        const after = queueRef.current.find((j) => j.id === jobId);
        const list = after?.syncTakes?.[plan.key];
        const added = list?.takes.filter((t) => !had.has(t.id)) ?? [];
        if (!after?.syncBank || !list || added.length === 0) {
          log.push({ key: plan.key, text: 'A retake could not be voiced (the app says why); this line is left as it is.', result: 'undone' });
          break;
        }
        credits += plan.creditsEach;
        retaken[plan.key] = (retaken[plan.key] ?? 0) + 1;
        const how = `${ask.direction === 'same' ? 'read again' : `read ${ask.direction}`}${ask.text ? (/\[pause/.test(ask.text) ? ', with a pause after each comma and sentence end' : ', with commas where the original pauses') : ''}`;
        // The same read: as the take it would replace, level and pitch. Level doesn't count when the lines are evened out afterwards.
        const playing = list.takes.find((t) => t.id === list.active);
        const evened = !isMultiSpeaker(after.segments) && after.syncBank.lines.some((l) => l.gain !== 1);
        const was = playing && after.syncBankBlob ? await takeSamples(after.syncBankBlob, playing, after.syncBank.float).catch(() => null) : null;
        for (const take of added) {
          const number = list.takes.indexOf(take) + 1;
          const samples = was && after.syncBankBlob ? await takeSamples(after.syncBankBlob, take, after.syncBank.float).catch(() => null) : null;
          const why = was && samples ? notSameRead(was, samples, rate, { level: !evened }) : null;
          if (why) {
            rejected.push(take.id);
            log.push({ key: plan.key, text: `Take ${number} (${how}) is not used: ${why}`, result: 'undone' });
          } else {
            log.push({ key: plan.key, text: `Take ${number} (${how}): ${take.speech.toFixed(1)} s, sounds like the line.`, result: 'tried' });
          }
        }
        // A take that fits where the line starts now: no more reads for this line.
        const n = after.syncBaseReport?.units.findIndex((u) => u.key === plan.key) ?? -1;
        const nextStart = n >= 0 ? after.syncBaseReport?.units[n + 1]?.srcStart ?? null : null;
        const lineNow = after.syncBank.lines.find((l) => l.key === plan.key);
        const fits = lineNow && after.syncBaseReport
          ? added.some((take) => !rejected.includes(take.id) && takeFit(take, unit, firstWordAt(lineNow, after.syncEdits, rate), nextStart, after.syncBaseReport!.tolerance).tone === 'fits')
          : false;
        if (fits) break;
      }
    }

    // Pick among the takes and fit them, as one step.
    await waitFor(settled, 15000);
    const runNow = autoFixRunsRef.current[jobId] ?? run;
    const worked = await whileAutoFixing(jobId, () => workOutAutoFix(jobId, (now) => {
      if (!now.syncBank || !now.syncBaseReport) return null;
      const rate = now.syncBank.sampleRate;
      const origin: Record<string, SyncEditPart[]> = {};
      for (const [key, kept] of Object.entries(runNow.lines)) {
        const line = now.syncBank.lines.find((l) => l.key === key);
        if (kept.before.line && line && kept.before.line.hash === line.hash) origin[key] = partsOf(kept.before.edit ? { [key]: kept.before.edit } : null, kept.before.line, rate);
      }
      return {
        syncBank: now.syncBank,
        syncBaseReport: now.syncBaseReport,
        syncEdits: now.syncEdits,
        syncTakes: now.syncTakes,
        syncPendingLines: now.syncPendingLines,
        ownEdits: Object.keys(runNow.lines),
        origin,
        rejectedTakes: rejected,
        retaken,
        held,
      };
    }, fixLimits)).catch((err) => {
      reportError(err, { title: 'Auto-fix could not place the retakes', safe: 'The takes are kept with their lines; nothing else changed.' });
      return null;
    });
    if (!worked?.job.syncBank || !worked.job.syncBaseReport) {
      setRetake({ state: 'stopped', credits, current: undefined, held: held.length, rejected: rejected.length });
      return;
    }
    const { job, result } = worked;
    const { updates } = result;
    const lines = { ...runNow.lines };
    if (updates) {
      for (const change of result.outcome.changes) lines[change.key] = { before: runNow.lines[change.key]?.before ?? autoFixLineState(job, change.key), after: autoFixLineState(updates, change.key) };
      const count = result.outcome.changes.length;
      updateJob(jobId, updates, { label: `Auto-fix: retakes, ${count} line${count === 1 ? '' : 's'}`, key: `auto-fix-${result.outcome.at}` });
      scheduleSyncEditRender(
        jobId,
        { bank: updates.syncBank, bankBlob: job.syncBankBlob, baseReport: updates.syncBaseReport, edits: updates.syncEdits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer },
        0
      );
    }
    // One outcome for the whole run: each line's state before Auto-fix first touched it, and now.
    const changes = new Map<string, AutoFixChange>(runNow.outcome.changes.map((c) => [c.key, c]));
    for (const change of result.outcome.changes) changes.set(change.key, { ...change, before: changes.get(change.key)?.before ?? change.before });
    const report = updates?.syncReport ?? measureEdits(job.syncBaseReport!, job.syncBank!, job.syncEdits);
    const outcome: AutoFixOutcome = {
      ...result.outcome,
      // The strip keeps how each line sat before Auto-fix first ran; after is now.
      strip: runNow.outcome.strip?.map((line) => ({ ...line, after: result.outcome.strip?.find((l) => l.key === line.key)?.after ?? line.after })),
      inSyncBefore: runNow.outcome.inSyncBefore,
      badBefore: runNow.outcome.badBefore,
      inSyncAfter: report.summary.inSync,
      changes: [...changes.values()],
      log: [...runNow.outcome.log, ...log, ...result.outcome.log],
    };
    const finished: AutoFixRun = {
      ...runNow,
      outcome,
      lines,
      retake: { state: stopped ? 'stopped' : 'done', done: plans.length, of: plans.length, credits, held: held.length, rejected: rejected.length },
    };
    autoFixRunsRef.current = { ...autoFixRunsRef.current, [jobId]: finished };
    setAutoFixRuns((runs) => ({ ...runs, [jobId]: finished }));
    return finished;
  };

  /** A speaker's level from their lane in Edit timing: kept with the project, and the synced dub rendered with it. */
  const handleSpeakerLevelChange = (speaker: string, db: number) => {
    if (!activeJob?.syncBank || !activeJob.syncBaseReport) return;
    const levels = cleanSpeakerLevels({ ...activeJob.syncSpeakerLevels, [speaker]: db });
    updateJob(activeJob.id, { syncSpeakerLevels: Object.keys(levels).length > 0 ? levels : null });
    scheduleSyncEditRender(activeJob.id, {
      bank: activeJob.syncBank,
      bankBlob: activeJob.syncBankBlob,
      baseReport: activeJob.syncBaseReport,
      edits: activeJob.syncEdits || null,
      sourceDuration: sourceDurationOf(activeJob),
      source: activeJob.audioBuffer,
    });
  };

  /**
   * Audio files dropped on Edit timing, kept with the project as they came and
   * decoded to play and draw. A file that can't be read as audio is named in
   * the error; the others are kept.
   */
  const handleImportTrackAudio = async (files: File[]): Promise<AudioFileInfo[]> => {
    const jobId = activeJob?.id;
    if (!jobId) return [];
    const records: AudioFileRecord[] = [];
    const buffers: Record<string, AudioBuffer> = {};
    const failed: string[] = [];
    for (const file of files) {
      const url = URL.createObjectURL(file);
      try {
        const buffer = await decodeAudioBlobUrl(url);
        const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `file-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
        records.push({ id, name: file.name, blob: file, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels });
        buffers[id] = buffer;
      } catch {
        failed.push(file.name);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (records.length > 0) {
      setTrackBuffers((all) => ({ ...all, ...buffers }));
      updateJobWith(jobId, (job) => ({ syncAudioFiles: [...(job.syncAudioFiles || []), ...records] }));
    }
    if (failed.length > 0) {
      reportError(new Error(`${failed.join(', ')} could not be read as audio.`), {
        title: failed.length === 1 ? 'That file could not be added' : 'Some files could not be added',
        safe: records.length > 0 ? 'The other files were added.' : 'Nothing was changed.',
      });
    }
    return records.map(({ blob: _blob, ...info }) => info);
  };

  const handleVideoInsertsChange: ChangeVideoInserts = (clips, limit, audio = [], change) => {
    if (!activeJob) return;
    if (audio.length > 0) {
      const buffers = Object.fromEntries(audio.map(({ record, buffer }) => [record.id, buffer]));
      setTrackBuffers((all) => ({ ...all, ...buffers }));
    }
    const records = audio.map(({ record }) => record);
    // Put into V1, or closed up on it: the dub goes along, so it is made again when it changed.
    if (change?.v1) return handleWholeEdit((job) => ({ updates: changeOnV1(job, clips, limit, records, change, change.v1!), render: change.v1!.link }), change.v1.open ? 'Insert on V1' : 'Ripple delete on V1');
    updateJobWith(activeJob.id, (job) => updateVideoInserts(job, clips, limit, records, change), { label: 'Edit video clips' });
  };

  /** A video insert's audio mute is saved and follows the track into exports. */
  const handleTrackMonitorChange = (trackId: string, patch: Partial<SpeakerMonitor>) => {
    const track = activeJob?.syncAudioTracks?.find((item) => item.id === trackId);
    if (activeJob && track?.videoInsertId && patch.muted !== undefined) {
      updateJobWith(activeJob.id, (job) => ({
        syncAudioTracks: job.syncAudioTracks?.map((item) => item.id === trackId ? { ...item, muted: patch.muted } : item),
      }), { label: patch.muted ? `Mute ${track.name}` : `Unmute ${track.name}` });
    }
    if (!track?.videoInsertId || patch.solo !== undefined) {
      setTrackListening((all) => ({ ...all, [trackId]: { muted: false, solo: false, ...all[trackId], ...patch } }));
    }
  };

  /** A speaker's lane muted or soloed: heard in the live dub only. */
  const handleSpeakerMonitorChange = (speaker: string, patch: Partial<SpeakerMonitor>) =>
    setSpeakerMonitor((all) => ({ ...all, [speaker]: { muted: false, solo: false, ...all[speaker], ...patch } }));

  /** Renders the edits again after a failed render. */
  const handleRetrySyncEditRender = () => {
    if (!activeJob?.syncBank || !activeJob.syncBaseReport) return;
    scheduleSyncEditRender(
      activeJob.id,
      { bank: activeJob.syncBank, bankBlob: activeJob.syncBankBlob, baseReport: activeJob.syncBaseReport, edits: activeJob.syncEdits || null, sourceDuration: sourceDurationOf(activeJob), source: activeJob.audioBuffer },
      0
    );
  };

  /**
   * One continuous read: the whole script voiced in one take, as a narrator
   * reads it, for Sync to cut each line from. Kept on the job as its dub, with
   * what it says and how it was voiced, so Sync again reuses it until that
   * changes; lines reworded since are voiced on their own.
   */
  /**
   * Whether the dub's voices can take Natural or Expressive: an Eleven v3/v4
   * model, or a Cartesia sonic-3 one. With several speakers, `cast` is theirs:
   * every voice of its own has to take them too (a Cartesia voice in an
   * ElevenLabs cast is read on the Cartesia model, and the other way round).
   */
  const expressionTakesTags = (
    voice: Pick<DubVoice, 'voiceId' | 'modelId' | 'cartesia'> = { voiceId: elVoiceId, modelId: elModelId, cartesia: cartesiaVoice },
    cast?: Record<string, SpeakerVoice>
  ) =>
    [voice.voiceId, ...Object.values(cast || {}).map((each) => each?.voiceId)]
      .filter((id): id is string => Boolean(id))
      .every((id) => (isCartesiaVoice(id) ? cartesiaTakesControls(voice.cartesia.modelId) : performsAudioTags(voice.modelId)));
  /**
   * Match the original's pace and pauses voices a pace tag ([slow], [fast]):
   * only Eleven v3 and v4 perform it, so every voice must be one of them.
   */
  const paceTakesTags = (
    voice: Pick<DubVoice, 'voiceId' | 'modelId'> = { voiceId: elVoiceId, modelId: elModelId },
    cast?: Record<string, SpeakerVoice>
  ) =>
    [voice.voiceId, ...Object.values(cast || {}).map((each) => each?.voiceId)]
      .filter((id): id is string => Boolean(id))
      .every((id) => !isCartesiaVoice(id) && performsAudioTags(voice.modelId));
  /** Whether a job's lines are voiced at the original's pace and pauses: turned on for it, and a voice that performs it. */
  const pacedFor = (job: BatchJob, voice?: Pick<DubVoice, 'voiceId' | 'modelId'>, cast?: Record<string, SpeakerVoice>) =>
    Boolean(job.paceMatch) && !tagsOffOf(job) && paceTakesTags(voice, cast);
  /** The cast Sync voices a job with: only when its cues name more than one speaker. */
  const voicingCast = (job: BatchJob) => (isMultiSpeaker(job.segments) ? job.cast : undefined);

  /** The voice as it is set now, for a dub pressed now. */
  const currentDubVoice = (): DubVoice => ({
    apiKey: elApiKey,
    voiceId: elVoiceId,
    modelId: elModelId,
    voiceSettings: elVoiceSettings,
    audioEffects: dubEffects,
    cartesia: cartesiaVoice,
    expression: voiceExpression,
    tuneStability,
    quality: dubAudioQuality,
    mixPeak,
    language: selectedLanguage,
  });

  /*
   * Natural heard ahead of Dub (Mock A): once there is a script and Natural is
   * picked for one voice that takes tags, the sections not heard yet wait for
   * the user's Start (the chip on Review or the Tags panel); nothing is sent by
   * itself (2026-12-20). The chip shows the run, with Stop. A dub pressed
   * without a Start hears what is left then (see sourceTaggedSegments).
   */
  const expressionLanguage = activeJob ? activeJob.language || selectedLanguage : '';
  const expressionWanted = Boolean(
    activeJob &&
      voiceExpression === 'natural' &&
      !tagsOffOf(activeJob) &&
      expressionTakesTags(undefined, voicingCast(activeJob)) &&
      !awaitingScript &&
      activeStep >= 2 &&
      activeJob.segments.length > 0
  );
  const expressionPlan = useMemo(
    () => (expressionWanted && activeJob ? planExpression(activeJob.segments, expressionLanguage, activeJob.expressionTags, expressionRules) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expressionWanted, activeJob?.segments, activeJob?.expressionTags, expressionLanguage, expressionRules]
  );
  // The server's tag rules, asked once Natural is in use.
  useEffect(() => {
    if (expressionWanted && !expressionRules) void loadExpressionRules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressionWanted, expressionRules]);
  const expressionRunning = Boolean(activeJob && expressionRun?.jobId === activeJob.id);

  // Natural turned off (or Tags off) mid-run: the run stops. It never starts here: only a Start does.
  useEffect(() => {
    if (!expressionWanted && expressionRunning) void stopExpressionRun();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expressionWanted, expressionRunning]);

  /*
   * Pauses marked by themselves: with Cut at the original's pauses on, the
   * marks of lines that have none are asked for a few seconds after the script
   * last changed and put in the lines, so Review shows where the dub will
   * pause before anything is voiced, and Dub & sync starts at once. No step to
   * undo of its own: they are part of the step the script is at. Lines the
   * last Sync voiced are left as they are (unvoicedCues); their marks wait for
   * the next Sync, as before.
   */
  const pauseJoin = activeJob?.syncOptions?.join;
  const pausesAheadWanted = Boolean(
    activeJob &&
      !awaitingScript &&
      activeStep >= 2 &&
      activeJob.segments.length > 0 &&
      activeJob.targetSource !== 'pending' &&
      (!pauseJoin || (pauseJoin.chunkSync && pauseJoin.cutAtSourcePauses))
  );
  useEffect(() => {
    if (!pausesAheadWanted || !activeJob || syncingJobId) return;
    const jobId = activeJob.id;
    const timer = window.setTimeout(() => {
      const job = queueRef.current.find((j) => j.id === jobId);
      const language = job ? job.language || selectedLanguage : '';
      if (!job || !language || WORKING.has(job.status)) return;
      if (pausesLeftToMark(job.segments, language) === 0 && !linesToPause(unvoicedCues(job.segments, job.syncBaseReport ?? job.syncReport), language)) return;
      void markPausesAhead(job.segments, language).then((marked) => {
        if (marked.length === 0) return;
        updateJobWith(jobId, (now) => {
          // A dub started, or another language picked, meanwhile: its own marks come with it.
          if (WORKING.has(now.status) || (now.language || language) !== language) return {};
          const open = new Set(unvoicedCues(now.segments, now.syncBaseReport ?? now.syncReport).map((seg) => String(seg.id)));
          const segments = withPauseMarks(now.segments, marked.filter((mark) => open.has(mark.id)));
          return segments ? { segments, projectHistory: withStepAmended(now, { segments }).projectHistory } : {};
        });
      });
    }, EXPRESSION_WAIT_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pausesAheadWanted, activeJob?.id, activeJob?.segments, activeJob?.language, selectedLanguage, syncingJobId]);

  const expressionPrep: ExpressionPrepView | null =
    activeJob && expressionPlan
      ? (() => {
          const total = expressionPlan.sections.length;
          const toHear = expressionPlan.toHear.length;
          const held = expressionHeld[activeJob.id];
          const jobId = activeJob.id;
          const lineCount = expressionPlan.sections.reduce((n, section) => n + section.indexes.length, 0);
          const linesLeft = expressionPlan.toHear.reduce((n, section) => n + section.indexes.filter((i) => !expressionOf(activeJob.expressionTags, expressionLanguage, activeJob.segments[i], expressionRules)).length, 0);
          const updating = expressionPlan.toHear.reduce((n, section) => n + section.indexes.filter((i) => oldExpressionOf(activeJob.expressionTags, expressionLanguage, activeJob.segments[i], expressionRules)).length, 0);
          return {
            state: expressionRunning ? 'listening' : toHear === 0 ? 'ready' : held === 'cancelled' ? 'stopped' : held ? 'failed' : !activeJob.audioBuffer ? 'no-audio' : 'waiting',
            heard: expressionRunning && expressionRun ? expressionRun.heard : total - toHear,
            total,
            toHear,
            lines: lineCount,
            linesLeft,
            updating,
            startedAt: expressionRunning && expressionRun ? expressionRun.startedAt : undefined,
            justDone: expressionDone === jobId && toHear === 0,
            onDoneSeen: () => setExpressionDone((id) => (id === jobId ? null : id)),
            someHeard: expressionPlan.keys.some((key) => activeJob.expressionTags?.[key]),
            error: held && held !== 'cancelled' ? held : undefined,
            onStart: () => {
              setExpressionHeld(({ [jobId]: _dropped, ...rest }) => rest);
              const job = queueRef.current.find((j) => j.id === jobId);
              if (job) startExpressionRun(job, expressionLanguage);
            },
            onCancel: () => {
              setExpressionHeld((held) => ({ ...held, [jobId]: 'cancelled' }));
              void stopExpressionRun();
            },
          };
        })()
      : null;

  /** A line's Natural tags changed by hand: kept as the user left them, even when its section is heard again. */
  /*
   * Match the original's pace and pauses (off unless turned on for a project):
   * every line's pace and pause, measured from the original's timing, with the
   * user's changes; Review's Tags window shows them, its open line changes them.
   */
  const paceLines = useMemo(() => (activeJob ? measureLines(activeJob.segments, activeJob.paceEdits) : null), [activeJob?.segments, activeJob?.paceEdits]);
  const handlePaceSwitch = (on: boolean) => {
    // Turned on by hand, so this project's tags are on too.
    if (activeJob) updateJob(activeJob.id, on && tagsOffOf(activeJob) ? { paceMatch: on, tagsOff: false } : { paceMatch: on });
  };
  const handlePaceEdit = (segment: AudioSegment, edit: PaceEdit | null) => {
    if (!activeJob) return;
    updateJobWith(activeJob.id, (job) => {
      const info = measureLines(job.segments, job.paceEdits).get(String(segment.id));
      return info ? { paceEdits: keepCurrentEdits(withPaceEdit(job.paceEdits, segment, info, edit), job.segments) } : {};
    });
  };
  const paceView: PaceView | null =
    activeJob && paceLines
      ? { on: Boolean(activeJob.paceMatch), voiced: paceTakesTags(undefined, voicingCast(activeJob)), lines: paceLines, onSwitch: handlePaceSwitch, onEdit: handlePaceEdit }
      : null;

  const handleExpressionLineChange = (segment: AudioSegment, text: string) => {
    if (!activeJob) return;
    // What was heard from the original stays beside the user's tags, to offer again.
    const heard = heardOf(expressionTagsOf(activeJob), expressionLanguage, segment);
    saveExpressionTags(activeJob.id, { [expressionLineKey(expressionLanguage, segment)]: { text, mine: true, ...(heard ? { heard } : {}) } }, expressionLanguage);
  };

  /** Drops a line's own tags: back to what was heard from the original, or to none. */
  const handleExpressionLineReset = (segment: AudioSegment) => {
    if (!activeJob) return;
    const jobId = activeJob.id;
    const key = expressionLineKey(expressionLanguage, segment);
    const entry = expressionTagsOf(activeJob)[key];
    const heard = heardOf(expressionTagsOf(activeJob), expressionLanguage, segment);
    if (heard) {
      saveExpressionTags(jobId, { [key]: { text: heard, ...(entry?.rules ? { rules: entry.rules } : {}) } }, expressionLanguage);
      return;
    }
    const live = { ...expressionLiveRef.current[jobId] };
    delete live[key];
    expressionLiveRef.current[jobId] = live;
    updateJobWith(jobId, (job) => {
      const next = { ...job.expressionTags };
      delete next[key];
      return { expressionTags: next };
    });
  };

  /*
   * Hear the original for one line on Review: its section is heard now, even
   * with Expression not on Natural, so what the speaker did can be offered
   * where they did it. The user's own tags stay.
   */
  const [hearingLine, setHearingLine] = useState<{ jobId: string; id: string; error?: string } | null>(null);
  const handleHearLine = async (segment: AudioSegment) => {
    if (!activeJob?.audioBuffer || (hearingLine?.jobId === activeJob.id && !hearingLine.error)) return;
    const job = activeJob;
    const language = expressionLanguage;
    const index = job.segments.findIndex((s) => s.id === segment.id);
    if (index < 0) return;
    setHearingLine({ jobId: job.id, id: String(segment.id) });
    try {
      const rules = await loadExpressionRules();
      await hearExpression(job.audioBuffer!, job.segments, language, expressionTagsOf(job), {
        signal: new AbortController().signal,
        rules,
        only: index,
        onSection: (entries, _heard, _total, heardWith) => {
          saveExpressionTags(job.id, entries, language);
          noteExpressionRules(heardWith);
        },
      });
      setHearingLine(null);
    } catch (err) {
      setHearingLine({ jobId: job.id, id: String(segment.id), error: err instanceof Error ? err.message : String(err) });
    }
  };

  /**
   * With `cast` (several speakers), each speaker's lines are read in one take
   * by their own voice and the takes joined end to end (services/speakerReads.ts),
   * the cues in that order. Undefined when the takes can't be joined as they
   * are (an MP3 fallback, voices at different sample rates): every line is
   * then voiced on its own.
   */
  const readScript = async (
    job: BatchJob,
    voice: DubVoice,
    language: string,
    readKey: string,
    matchLoudness: boolean,
    outputFormat: string,
    signal: AbortSignal,
    cast?: Record<string, SpeakerVoice>,
    /** Commas only the voice gets, by cue id. */
    commas: CueCommas = new Map()
  ): Promise<{ blob: Blob; lines: DubLines } | undefined> => {
    const newReadId = () =>
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `read-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const several = Boolean(cast);
    // One read per speaker with several, in the order each first speaks; one read of every cue with one voice.
    const plan = several ? speakerReadPlan(job.segments) : [{ speaker: '', segments: job.segments }];
    // Each take's share of the whole, by its script's length, so the progress bar runs once across all of them.
    let lengths: number[] = [];
    // How long the original speaks each take's lines: about how long each read will be.
    const expectedSeconds = plan.map((part) => spokenSeconds(part.segments));
    let take = 0;
    let readJobId = '';
    setReadProgress({ phase: 'preparing', passageCount: 0, passagesDone: 0, totalChars: 0, charsDone: 0, secondsGenerated: 0, streaming: true });
    const poll = window.setInterval(() => {
      const polled = readJobId;
      if (!polled) return;
      getDubProgress(polled)
        .then((progress) => {
          if (syncRunRef.current?.readJobId !== polled) return;
          // By audio streamed in as well as passages finished, so a one-passage read moves from the start.
          const share = readShare(progress, expectedSeconds[take] || 0);
          if (!several) return setReadProgress({ ...progress, charsDone: Math.round(share * progress.totalChars) });
          const total = lengths.reduce((a, b) => a + b, 0);
          const before = lengths.slice(0, take).reduce((a, b) => a + b, 0);
          setReadProgress({ ...progress, totalChars: total, charsDone: Math.round(before + share * (lengths[take] || 0)) });
        })
        // The job is only registered once the request reaches the server; until then, keep waiting.
        .catch(() => {});
    }, 700);
    try {
      // Natural: tag the script from the original speaker's delivery before voicing it.
      const tags = expressionTakesTags(voice, cast);
      const expression: VoiceExpression = tags || voice.expression === 'off' ? voice.expression : 'neutral';
      // Tags off: the voice reads the plain script, whatever the Expression.
      const matchSource = expression === 'natural' && !tagsOffOf(job);
      // Match the original's pace: each line's pace tag; the read's own breaks between lines keep the pauses.
      const paced = pacedFor(job, voice, cast);
      let spoken = new Map(job.segments.map((segment) => [String(segment.id), segment]));
      if (matchSource) {
        const tagged = await sourceTaggedSegments(job, language, signal, (done, toHear) =>
          setReadProgress({ phase: 'listening', passageCount: toHear, passagesDone: done, totalChars: 0, charsDone: 0, secondsGenerated: 0, streaming: true })
        );
        spoken = new Map(tagged.map((segment) => [String(segment.id), segment]));
      }
      // Tags placed by hand on Review are voiced whatever the Expression.
      const handTagged = !matchSource && tags && !tagsOffOf(job) && hasHandTags(job.segments, language, expressionTagsOf(job));
      if (handTagged) spoken = new Map(handTaggedSegments(job.segments, language, expressionTagsOf(job)).map((segment) => [String(segment.id), segment]));
      if (paced) {
        const base = Object.fromEntries([...spoken].map(([id, segment]) => [id, (segment.textTarget || segment.targetText || '').trim()]));
        const texts = pacedVoiceTexts(job.segments, job.paceEdits, matchSource || handTagged ? base : undefined, { pauses: false });
        spoken = new Map([...spoken].map(([id, segment]) => [id, texts[id] ? { ...segment, textTarget: texts[id], targetText: undefined } : segment]));
      }
      if (commas.size > 0) {
        spoken = new Map(
          [...spoken].map(([id, segment]) => [
            id,
            commas.has(id) ? { ...segment, textTarget: withVoiceCommas((segment.textTarget || segment.targetText || '').trim(), commas.get(id)), targetText: undefined } : segment,
          ])
        );
      }
      const scripts = plan.map((part) => buildSpeechScript(part.segments.map((segment) => spoken.get(String(segment.id)) || segment)));
      lengths = scripts.map((script) => script.length);
      const takes: Blob[] = [];
      for (take = 0; take < plan.length; take++) {
        readJobId = newReadId();
        if (syncRunRef.current) syncRunRef.current.readJobId = readJobId;
        // A speaker's own voice and settings over the main voicing; the main voice for anyone without one.
        const own = several ? cast?.[plan[take].speaker] : undefined;
        const voiceId = own?.voiceId || voice.voiceId;
        const voicing = voicingWith({ modelId: voice.modelId, voiceSettings: voice.voiceSettings, cartesia: voice.cartesia }, own?.own);
        takes.push(
          await synthesizeSpeech(voice.apiKey, voiceId, scripts[take], voicing.modelId, outputFormat, voicing.voiceSettings, {
            audioTags: matchSource,
            performanceTags: matchSource || paced,
            steady: expression === 'neutral',
            matchLoudness,
            tuneStability: voice.tuneStability,
            // What the backend changed about the main voice's stability, as Sync reports it.
            ...(voiceId === voice.voiceId && !own?.own && { onStabilityAdjustment: setLastStabilityAdjustment }),
            cartesia: cartesiaForExpression(voicing.cartesia || voice.cartesia, expression),
            audioEffects: voice.audioEffects,
            language,
            jobId: readJobId,
            signal,
          })
        );
      }
      const blob = several ? await joinReads(takes) : takes[0];
      if (!blob) {
        console.info('The speakers’ reads could not be joined as they are (not WAV, or different sample rates); every line is voiced on its own.');
        return undefined;
      }
      const lines: DubLines = {
        dubId: newReadId(),
        voiceId: voice.voiceId,
        modelId: voice.modelId,
        readKey,
        cues: plan
          .flatMap((part) => part.segments)
          .map((segment) => {
            const at = commas.get(String(segment.id));
            return { id: String(segment.id), text: (segment.textTarget || segment.targetText || '').trim(), ...(at && { commas: at }) };
          })
          .filter((cue) => cue.text),
      };
      updateJob(job.id, {
        synthesizedAudioUrl: URL.createObjectURL(blob),
        synthesizedBlob: blob,
        synthAudioBuffer: null,
        dubScriptCharacters: scriptCharacterCount(job.segments),
        dubLines: lines,
        dubStems: null,
        dubMix: null,
      });
      return { blob, lines };
    } finally {
      window.clearInterval(poll);
      if (syncRunRef.current?.readJobId === readJobId) syncRunRef.current.readJobId = undefined;
      setReadProgress(null);
    }
  };

  /**
   * Dub, as pressed on the open project: now, or once the dub running for
   * another project ends. When unlocked lines carry hand edits, which Sync
   * again would drop, or play a take picked in the T window, which it would
   * place afresh, it first asks whether to lock them (SyncAgainGuard).
   */
  const handleSyncDub = (options: SyncOptions, { checked = false } = {}) => {
    const job = activeJob;
    if (!job || job.segments.length === 0 || job.targetSource === 'pending') return;
    if (syncRunRef.current?.projectId === job.id || dubQueue.some((dub) => dub.jobId === job.id)) return;
    if (!checked) {
      const pending = job.syncPendingLines || [];
      const lines = unlockedEdits(job.syncBank, job.syncEdits, pending, job.syncTakes);
      if (lines.length > 0) {
        const numberOf = (key: string) => job.segments.findIndex((seg) => String(seg.id) === key) + 1;
        setSyncGuard({
          jobId: job.id,
          options,
          lines: lines.map((line) => ({ ...line, number: numberOf(line.key) })),
          voicedAgain: pending.filter((key) => job.syncEdits?.[key] || pickedTakeName(job.syncTakes, key)).length,
        });
        return;
      }
    }
    if (syncRunRef.current) {
      setDubQueue((waiting) => [...waiting, { jobId: job.id, options, voice: currentDubVoice() }]);
      return;
    }
    runSyncDub(job.id, options, currentDubVoice());
  };

  /**
   * Sync changed lines only, as pressed: every line but the changed ones is
   * locked where it is for this one Sync (hand edits kept), so only the
   * changed lines are voiced and placed and nothing else moves; the locks it
   * added are let go once it ends, done or not (see runSyncDub).
   */
  const handleSyncChangedOnly = (options: SyncOptions) => {
    const job = activeJob;
    if (!job || job.segments.length === 0 || job.targetSource === 'pending') return;
    if (syncRunRef.current?.projectId === job.id || dubQueue.some((dub) => dub.jobId === job.id)) return;
    const changed = job.syncPendingLines || [];
    const bank = job.syncBank;
    if (!bank || changed.length === 0) return handleSyncDub(options);
    const held = linesToHold(bank, job.syncEdits, changed);
    updateJob(job.id, { syncEdits: lockLines(job.syncEdits, held, bank), syncHeldLines: held });
    // Queued, the sync starts once the locks are in the project it reads.
    setDubQueue((waiting) => [...waiting, { jobId: job.id, options, voice: currentDubVoice() }]);
  };

  /**
   * Sync from scratch, as pressed: first says what it drops (hand edits and
   * locks, picked takes, lines moved on Review's dub lane, retakes) and what
   * it costs, as every line is voiced again.
   */
  const handleSyncFromScratch = (options: SyncOptions) => {
    const job = activeJob;
    if (!job || job.segments.length === 0 || job.targetSource === 'pending') return;
    if (syncRunRef.current?.projectId === job.id || dubQueue.some((dub) => dub.jobId === job.id)) return;
    setScratchConfirm({
      jobId: job.id,
      options,
      lines: job.segments.length,
      characters: job.segments.reduce((sum, seg) => sum + (seg.textTarget || seg.targetText || '').length, 0),
      edited: Object.entries(job.syncEdits || {}).filter(([key, edit]) => !isClip(key) && !isAutoEdit(edit)).length,
      picked: Object.keys(job.syncTakes || {}).filter((key) => pickedTakeName(job.syncTakes, key)).length,
      placed: job.segments.filter((seg) => seg.dubPlace).length,
      retakes: new Set([...Object.keys(job.syncLineSeeds || {}), ...Object.keys(job.syncTakeChoices || {})]).size,
    });
  };

  const answerScratchConfirm = () => {
    const confirm = scratchConfirm;
    setScratchConfirm(null);
    if (!confirm || confirm.jobId !== activeJob?.id) return;
    if (syncRunRef.current) {
      setDubQueue((waiting) => [...waiting, { jobId: confirm.jobId, options: confirm.options, voice: currentDubVoice(), fresh: true }]);
      return;
    }
    runSyncDub(confirm.jobId, confirm.options, currentDubVoice(), { fresh: true });
  };

  /** Sync again's question answered: lock the listed lines first, or let their edits go. */
  const answerSyncGuard = (lock: boolean) => {
    const guard = syncGuard;
    setSyncGuard(null);
    if (!guard || guard.jobId !== activeJob?.id) return;
    if (!lock) return handleSyncDub(guard.options, { checked: true });
    const bank = activeJob.syncBank;
    if (!bank) return;
    updateJob(activeJob.id, { syncEdits: lockLines(activeJob.syncEdits, guard.lines.map((line) => line.key), bank) });
    // Queued, the sync starts once the locks are in the project it reads.
    setDubQueue((waiting) => [...waiting, { jobId: activeJob.id, options: guard.options, voice: currentDubVoice() }]);
  };

  const runSyncDub = async (
    projectId: string,
    { voicing, precision, join, refit, suggest, suggestLonger, matchLoudness, verifyWords, timingProtection, speakerRules, autoFix, autoFixMove, autoFixStretch, voiceCommas: commasOn }: SyncOptions,
    voice: DubVoice,
    // voiceNothing: only the takes the dub has are placed again; a line without one stops the run before anything is paid for.
    { fresh = false, voiceNothing = false }: { fresh?: boolean; voiceNothing?: boolean } = {}
  ) => {
    // The project as it is now: a dub that waited its turn takes the edits made meanwhile.
    const activeJob = queueRef.current.find((job) => job.id === projectId);
    if (!activeJob || activeJob.segments.length === 0 || activeJob.targetSource === 'pending' || syncRunRef.current) return;

    const hadDub = Boolean(activeJob.synthesizedAudioUrl || activeJob.syncedAudioUrl);
    // Kept with the project, so a dub run again after a restart asks for the same reads and finds the lines it already voiced.
    // From scratch, a new seed: no line is found already voiced, so every one is voiced anew.
    const seed = fresh
      ? (syncSeedRef.current[activeJob.id] = Math.floor(Math.random() * 2 ** 31))
      : (syncSeedRef.current[activeJob.id] ??= activeJob.syncSeed ?? Math.floor(Math.random() * 2 ** 31));
    setSyncingJobId(projectId);
    updateJob(activeJob.id, { status: ProcessingStatus.SYNTHESIZING_AUDIO, errorMsg: null, syncSeed: seed, syncInterrupted: false });

    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sync-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const controller = new AbortController();
    syncRunRef.current = { jobId, projectId, controller };
    setSyncProgress(null);
    setSyncExpressionNote(null);
    setIsCancellingSync(false);
    const poll = window.setInterval(() => {
      getSyncProgress(jobId)
        .then((progress) => {
          if (syncRunRef.current?.jobId === jobId) setSyncProgress(progress);
        })
        .catch(() => {});
    }, 700);

    const sourceDuration = sourceDurationOf(activeJob);

    // Locked lines in Edit timing stay where the user put them.
    // From scratch, only clips (of the original, or on a track) stay: no lock, hand edit, picked take or place on Review's dub lane.
    const priorBank = activeJob.syncBank || null;
    const priorEdits = fresh
      ? Object.fromEntries(Object.entries(activeJob.syncEdits || {}).filter(([key]) => isClip(key)))
      : activeJob.syncEdits || null;
    // Sync works on the video's own clock: a line held on a piece of V1 that was moved is held where it is said.
    const locked = fresh ? {} : heldOnSource(lockedLines(priorBank, priorEdits), activeJob.syncBaseReport);
    // Takes picked in the takes panel are kept as they are, unless their words changed since.
    const picked = fresh ? undefined : pickedTakes(priorBank, activeJob.syncTakes, activeJob.syncPendingLines || []);
    // An edit render in flight belongs to the dub this sync replaces.
    cancelSyncEditRender(activeJob.id);

    try {
      const several = isMultiSpeaker(activeJob.segments);
      const language = activeJob.language || voice.language;
      const lockedCueIds = new Set((activeJob.syncBaseReport ?? activeJob.syncReport)?.units
        .filter((unit) => Object.hasOwn(locked, unit.key))
        .flatMap((unit) => unit.cueIds.map(String)));
      const cutSourcePauses = join.chunkSync && join.cutAtSourcePauses;
      const prepared = cutSourcePauses && !voiceNothing
        ? await prepareSyncPauseCuts(activeJob.segments, language, { signal: controller.signal, lockedCueIds })
        : activeJob.segments;
      const syncSegments = fresh ? prepared.map(({ dubPlace: _place, ...seg }) => seg) : prepared;
      // Tags need every voice on a model that performs them; otherwise the dub is voiced as Neutral (or Off).
      const tags = expressionTakesTags(voice, several ? activeJob.cast : undefined);
      const expression: VoiceExpression = tags || voice.expression === 'off' ? voice.expression : 'neutral';
      const cartesiaDub = cartesiaForExpression(voice.cartesia, expression);
      let voiceTexts: Record<string, string> | undefined;
      // Tags off: the voice reads the plain script, whatever the Expression.
      if (expression === 'natural' && !tagsOffOf(activeJob)) {
        let listened = false;
        const tagged = await sourceTaggedSegments(activeJob, language, controller.signal, (done, toHear) => {
          listened = true;
          setSyncExpressionNote(`Hearing the original for Expression: ${done} of ${toHear} part${toHear === 1 ? '' : 's'}`);
        });
        setSyncExpressionNote(listened ? 'Expression heard the parts that were left' : 'Expression was ready before Dub: no listening');
        voiceTexts = Object.fromEntries(tagged.map((segment) => [String(segment.id), segment.textTarget || segment.targetText || '']));
      } else if (tags && !tagsOffOf(activeJob) && hasHandTags(activeJob.segments, language, expressionTagsOf(activeJob))) {
        // Tags placed by hand on Review are voiced whatever the Expression.
        const tagged = handTaggedSegments(activeJob.segments, language, expressionTagsOf(activeJob));
        voiceTexts = Object.fromEntries(tagged.map((segment) => [String(segment.id), segment.textTarget || segment.targetText || '']));
      }
      // Match the original's pace and pauses: each line's pace tag and the pause after it, over its Natural tags.
      const paced = pacedFor(activeJob, voice, several ? activeJob.cast : undefined);
      // The original's measured pauses, in the tagged texts too. Lines already voiced without them keep that read.
      const unpaused = voiceTexts && !fresh ? voicedWithoutPauses(activeJob.segments, activeJob.syncBaseReport ?? activeJob.syncReport, voiceNothing ? undefined : voiceNowOf(activeJob, activeJob.segments, language)) : new Set<string>();
      if (voiceTexts) voiceTexts = pausedVoiceTexts(syncSegments, voiceTexts, { between: !paced, keep: unpaused });
      if (paced) voiceTexts = pacedVoiceTexts(activeJob.segments, activeJob.paceEdits, voiceTexts);
      /*
       * Picked takes are kept from the last bank, and nothing is resampled,
       * so while there are any the dub stays in the format they were made in.
       */
      const keptFormat = picked && priorBank ? priorBank.outputFormat || 'mp3_44100_128' : null;
      // Cartesia has no plan tiers: a Cartesia voice is asked for the chosen format as it is.
      const refused = isCartesiaVoice(voice.voiceId) ? new Set<string>() : refusedQualities;
      /*
       * One continuous read: the script is read in one take (with several
       * speakers, one take per speaker by their own voice), or the last read
       * is reused while it was voiced the same way, and its lines are cut
       * from it rather than voiced again. A dub made before Dub and Sync were
       * one step counts as a read by its voice, with one voice only.
       */
      const readCast = several ? castForVoicing(activeJob.cast, activeJob.speakerProfiles, voice.voiceId) : undefined;
      /** Commas only the voice gets, where a line would end well before the original's (services/voiceCommas.ts). */
      let commas: CueCommas = new Map();
      const commasNow = (reuses: boolean) => voiceCommasFor(activeJob, syncSegments, { join, voiceCommas: commasOn }, language, { fresh, asVoiced: voiceNothing, reuses });
      const voiceDub = async (outputFormat: string) => {
        commas = commasNow(false);
        let dub: { blob: Blob; lines: DubLines } | undefined;
        if (voicing === 'continuous') {
          const readKey = JSON.stringify([
            voice.voiceId,
            voice.modelId,
            voice.voiceSettings ?? null,
            expression,
            matchLoudness,
            cartesiaDub,
            outputFormat,
            ...(several ? [{ speakers: readCast ?? null }] : []),
            // Other effects on the voice are another read.
            ...(voice.audioEffects ? [{ audioEffects: voice.audioEffects }] : []),
            // Read at the original's pace: another pace on a line is another read.
            ...(paced ? [{ pace: voiceTextsKey(pacedVoiceTexts(activeJob.segments, activeJob.paceEdits, undefined, { pauses: false })) }] : []),
          ]);
          const last = activeJob.dubLines;
          const lastFits =
            !fresh &&
            activeJob.synthesizedBlob &&
            last &&
            last.voiceId === voice.voiceId &&
            last.modelId === voice.modelId &&
            // An old dub with no read key was one voice: never the read of several.
            (several ? last.readKey : last.readKey ?? readKey) === readKey;
          commas = lastFits ? commasNow(true) : voiceCommasFor(activeJob, syncSegments, { join, voiceCommas: commasOn }, language, { fresh: true });
          if (voiceNothing && !lastFits) throw new Error('The voice or its settings changed since this dub was read, so its lines would have to be read again.');
          dub =
            lastFits && activeJob.synthesizedBlob && last
              ? { blob: activeJob.synthesizedBlob, lines: last }
              : await readScript(activeJob, voice, language, readKey, matchLoudness, outputFormat, controller.signal, readCast ?? (several ? {} : undefined), commas);
        }
        return syncDub(
          {
            segments: syncSegments,
            sourceDuration,
            voiceId: voice.voiceId,
            modelId: voice.modelId,
            outputFormat,
            voiceSettings: voice.voiceSettings,
            audioEffects: voice.audioEffects,
            language,
            seed,
            precision,
            join,
            ...(refit && { refit }),
            ...(voiceNothing && { voiceNothing }),
            suggest,
            suggestLonger,
            matchLoudness,
            verifyWords,
            timingProtection,
            ...(speakerRules && several && { speakerRules }),
            ...(!fresh && {
              lineSeeds: activeJob.syncLineSeeds || undefined,
              lineTakes: activeJob.syncLineTakes || undefined,
              ...(activeJob.syncTakeChoices && { takeChoices: activeJob.syncTakeChoices }),
              ...(activeJob.syncDeclinedTakes?.length && { declinedTakes: activeJob.syncDeclinedTakes }),
            }),
            debug: audioDebugEnabled(),
            cartesia: cartesiaDub,
            ...(voiceTexts && { voiceTexts }),
            ...(commas.size > 0 && { voiceCommas: commas }),
            ...(expression === 'neutral' && { steady: true }),
            ...(dub && { dub }),
            ...(several && { multiSpeaker: true, cast: castForVoicing(activeJob.cast, activeJob.speakerProfiles, voice.voiceId), peak: voice.mixPeak }),
            ...(Object.keys(locked).length > 0 && { locked }),
            // Sync changed lines only: the lines it holds stay put even where a changed line needs more room.
            ...(!fresh && activeJob.syncHeldLines?.length && { holdLocked: true }),
            ...(picked && { picked, pickedBankBlob: activeJob.syncBankBlob }),
            tuneStability: voice.tuneStability,
          },
          { apiKey: voice.apiKey, jobId, signal: controller.signal }
        );
      };
      const { result: voiced, format: voicedFormat } = keptFormat
        ? { result: await voiceDub(keptFormat), format: keptFormat }
        : await voiceInAllowedQuality(voice.quality, refused, voiceDub, refuseQuality);
      const { blob, stems, report: voicedReport, bank: syncedBank, bankBlob: placedBankBlob } = voiced;
      // The bank remembers its format, so takes voiced for it later come back at its rate.
      const placedBank = { ...syncedBank, outputFormat: voicedFormat };
      setDubQualityNotices((all) => ({
        ...all,
        [activeJob.id]:
          keptFormat && keptFormat !== voice.quality
            ? `This dub stays in ${dubAudioQualityLabel(keptFormat)}, the format its picked takes were voiced in. Take them out and Sync again for ${dubAudioQualityLabel(voice.quality)}.`
            : fallbackNotice(voice.quality, voicedFormat),
      }));
      const rebased = rebaseEdits(priorEdits, priorBank, placedBank);
      // Lines Sync changed lines only held are let go again; one voiced differently was placed afresh.
      const held = fresh ? [] : activeJob.syncHeldLines || [];
      let keptEdits = releaseLines(rebased.edits, held, placedBank) ?? {};
      const heldPlain = (key: string) => {
        const line = priorBank?.lines.find((l) => l.key === key);
        const edit = priorEdits?.[key];
        return Boolean(line && edit && describeLineEdit(line, edit, priorBank!.sampleRate).length === 0);
      };
      const moved = rebased.dropped.filter((key) => held.includes(key) && heldPlain(key));
      const dropped = rebased.dropped.filter((key) => !moved.includes(key));
      if (voicedReport.audioDebug) {
        const { lines, ...format } = voicedReport.audioDebug;
        console.info('[sync audio]', format);
        console.table(lines.map(({ pauseCuts, ...line }) => ({ ...line, pauseCuts: pauseCuts.length })));
      }
      setLastStabilityAdjustment(voicedReport.stabilityAdjustment ?? null);

      const url = URL.createObjectURL(blob);
      // Every line keeps its takes: copied from the last bank to the end of this one, the picked one still playing.
      // From scratch, none are kept. Banks that can't be joined keep only the voice-changed takes playing.
      const carried = fresh
        ? null
        : await carryTakes({
            priorBank,
            priorBankBlob: activeJob.syncBankBlob,
            priorTakes: activeJob.syncTakes,
            bank: placedBank,
            bankBlob: placedBankBlob,
            report: voicedReport,
            bankId:
              typeof crypto !== 'undefined' && 'randomUUID' in crypto
                ? crypto.randomUUID()
                : `bank-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
          }).catch((err) => {
            console.warn('The takes could not be kept with the new sync:', err);
            return null;
          });
      // Copies on locked lines that play samples of their own bring them along too.
      const withCopies = await carryCopyAudio({
        edits: keptEdits,
        priorBank,
        priorBankBlob: activeJob.syncBankBlob,
        bank: carried?.bank ?? placedBank,
        bankBlob: carried?.bankBlob ?? placedBankBlob,
        bankId: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `bank-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
      }).catch((err) => {
        console.warn('The copies could not keep their own takes with the new sync:', err);
        return null;
      });
      keptEdits = withCopies ? withCopies.edits ?? {} : moveCopyAudio(keptEdits, () => null) ?? {};
      const voicedOnto = withCopies?.bank ?? carried?.bank ?? placedBank;
      const bankBlob = withCopies?.bankBlob ?? carried?.bankBlob ?? placedBankBlob;
      // Lines kept as a voice-changed take stay so; a speaker dubbed in another voice since is no longer changed.
      const takesNow = fresh ? null : carried ? carried.takes : keptVoiceTakes(voicedOnto, voicedReport, activeJob.syncTakes);
      // V1 in pieces: Sync placed the lines on the video's own clock, and each goes where its piece is now.
      const runsNow = queueRef.current.find((job) => job.id === activeJob.id)?.videoRuns;
      const onRuns = runsNow ? placeOnRuns({ bank: voicedOnto, base: voicedReport, edits: keptEdits, takes: takesNow }, runsNow) : null;
      const bank = onRuns?.bank ?? voicedOnto;
      // With what set each voice's pace, so Review knows these lines' real lengths while it stays the same.
      const report = { ...(onRuns?.base ?? voicedReport), readAs: readAsOf(voice, activeJob.cast, language), measuredPauses: activeJob.segments.map((seg) => String(seg.id)).filter((id) => !unpaused.has(id)) };
      const keptTakes = onRuns ? onRuns.takes ?? null : takesNow;
      if (onRuns) keptEdits = onRuns.edits ?? {};
      const edited = hasEdits(keptEdits);
      const projectNow = queueRef.current.find((job) => job.id === activeJob.id) || activeJob;
      const changedVoices = changedVoicesStill(activeJob, voice.voiceId);
      // Fit to this video after voicing swapped the settings: they are the project's settings for the next Sync too.
      const refitted = projectNow.syncOptions ? refittedOptions(projectNow.syncOptions, report) : null;
      const preparedByCue = new Map(activeJob.segments.map((seg, i) => [seg, prepared[i]] as const));
      const synced: Partial<BatchJob> = {
        ...(refitted && { syncOptions: refitted }),
        syncedAudioUrl: url,
        syncedBlob: blob,
        syncReport: edited ? measureEdits(report, bank, keptEdits) : report,
        syncBaseReport: report,
        syncBank: bank,
        syncBankBlob: bankBlob,
        // Keep the previous bank for Undo.
        syncEpoch: newSyncId(),
        syncEdits: edited ? keptEdits : null,
        syncTakes: keptTakes,
        syncChangedVoices: changedVoices,
        syncBeforeVoiceChange: null,
        syncHeldLines: null,
        syncedStems: several ? stems : null,
        syncMix: several ? report.mix || null : null,
        // Until the synced dub decodes, show no waveform rather than the previous sync's.
        syncedAudioBuffer: null,
        status: ProcessingStatus.COMPLETED,
        ...(fresh && { syncLineSeeds: null, syncLineTakes: null, syncTakeChoices: null, syncDeclinedTakes: null }),
      };
      updateJobWith(activeJob.id, (job) => {
        // Keep the pause metadata with the result, while leaving cues edited during Sync as they are now.
        let segments = job.segments.map((seg) => preparedByCue.get(seg) ?? seg);
        if (fresh) segments = segments.map(({ dubPlace: _place, ...seg }) => seg);
        const pending = syncPendingAfter({ segments: syncSegments, syncReport: report }, segments);
        return {
          ...synced,
          syncPendingLines: pending.syncPendingLines ?? [],
          syncPendingWords: pending.syncPendingWords ?? [],
          ...(segments.some((seg, i) => seg !== job.segments[i]) && { segments }),
        };
      }, fresh ? { label: 'Sync from scratch' } : undefined);
      // Auto-fix after Sync: once the synced dub is in the project (see the effect after runAutoFix).
      // Not after Sync changed lines only: the lines it held stay where they are.
      if (autoFix !== false && !activeJob.syncHeldLines?.length) autoFixAfterSyncRef.current.set(activeJob.id, autoFixLimitsOf({ autoFixMove, autoFixStretch }, fitsToVoice()));
      if (!isEditOnly(activeJob)) endSlideAfterSyncRef.current.add(activeJob.id);
      const notices = [
        dropped.length > 0 &&
          `${dropped.length === 1 ? 'One line was' : `${dropped.length} lines were`} voiced again, so ${dropped.length === 1 ? 'its' : 'their'} hand edits were dropped.`,
        moved.length > 0 &&
          `${moved.length === 1 ? 'One line that was not changed was' : `${moved.length} lines that were not changed were`} voiced differently (another voice or setting), so ${moved.length === 1 ? 'it was' : 'they were'} placed afresh.`,
      ].filter(Boolean);
      setSyncEditStatus(activeJob.id, notices.length > 0 ? { state: 'ready', notice: notices.join(' ') } : { state: 'ready' });
      // The sync placed the locked lines' blocks; their edits are rendered over them now.
      // The speakers' levels are not in what the sync rendered either, so they are rendered over it too.
      const leveled = several && Object.keys(cleanSpeakerLevels(activeJob.syncSpeakerLevels)).length > 0;
      if (edited || leveled || onRuns) scheduleSyncEditRender(activeJob.id, { bank, bankBlob, baseReport: report, edits: edited ? keptEdits : null, sourceDuration, source: activeJob.audioBuffer }, 0);
      // Lines voiced again of a speaker changed into another voice are changed into it too.
      const outOfVoice = changedVoices ? linesOutOfVoice(bank, report, keptTakes, changedVoices) : [];
      if (changedVoices && outOfVoice.length > 0) {
        const projectIdNow = activeJob.id;
        window.setTimeout(() => {
          void changeSyncLines(projectIdNow, bank, bankBlob, outOfVoice, voicesToChange(changedVoices), { busy: true }).then(({ error }) => {
            if (error) reportError(new Error(error), { title: 'Lines voiced again are still in the dub voice', safe: 'Change voice on each line, or Voice changer, changes them.' });
          });
        }, 0);
      }
      decodingSynthUrlRef.current = url;
      readStreamedAudioUrl(url)
        .then((syncedBuffer) => {
          if (syncedUrlOf(activeJob.id) === url) updateJob(activeJob.id, { syncedAudioBuffer: syncedBuffer });
        })
        .catch(console.warn)
        .finally(() => {
          if (decodingSynthUrlRef.current === url) decodingSynthUrlRef.current = null;
        });

      // Synced, the dub is best judged against the original: on the project open, not one opened since.
      if (activeJobIdRef.current === activeJob.id) setTrackMode('both');
      refreshQuota();
    } catch (err: any) {
      // A failed or cancelled sync leaves the dub and the last synced dub as they were, the lines it held let go again.
      const now = queueRef.current.find((job) => job.id === activeJob.id);
      const held = now?.syncHeldLines || [];
      updateJob(activeJob.id, {
        status: hadDub ? ProcessingStatus.COMPLETED : ProcessingStatus.IDLE,
        ...(held.length > 0 && now?.syncBank && { syncEdits: releaseLines(now.syncEdits, held, now.syncBank), syncHeldLines: null }),
      });
      if (!controller.signal.aborted && err?.code !== 'cancelled') {
        console.error('Sync Error:', err);
        reportError(err, { title: 'Sync failed', safe: 'Lines already voiced are kept, so syncing again voices only the rest.' });
      }
    } finally {
      window.clearInterval(poll);
      if (syncRunRef.current?.jobId === jobId) syncRunRef.current = null;
      setSyncProgress(null);
      setIsCancellingSync(false);
      setSyncingJobId(null);
    }
  };

  /**
   * Puts a new wording of a synced line into the dub (Review's Voice and
   * use): one take is voiced in those words now and put where the line is,
   * as the takes panel does, so nothing waits for Sync again. Where the line
   * can't be voiced on its own (no takes bank, or its words already changed),
   * the wording goes into the script and the next Sync voices it.
   */
  const handleApplySyncLine = async (unit: SyncUnitReport, text: string) => {
    if (!activeJob || !text.trim()) return;
    const job = activeJob;
    const voicesNow =
      Boolean(job.syncBank?.lines.some((line) => line.key === unit.key) && job.syncBankBlob && job.syncBaseReport) &&
      (!job.syncPendingLines?.includes(unit.key) || rewordedOnly(job, unit.key)) &&
      syncTakesBusy?.jobId !== job.id &&
      syncRunRef.current?.projectId !== job.id;
    if (voicesNow) {
      // An ellipsis typed between words is a pause, as in the takes panel.
      return handleVoiceSyncTakes(unit, { direction: 'same', text: dotsToPauses(text.trim()), count: 1 }, { use: true });
    }
    const ids = unit.cueIds.map(String);
    const cues = activeJob.segments.filter((s) => ids.includes(String(s.id)));
    const texts = distributeLineText(text, cues.map((c) => c.textTarget || c.targetText || ''));
    const byId = new Map(cues.map((c, n) => [String(c.id), texts[n] ?? '']));
    const segments = activeJob.segments.map((s) =>
      byId.has(String(s.id)) ? { ...s, textTarget: byId.get(String(s.id)), targetText: byId.get(String(s.id)) } : s
    );
    updateJob(activeJob.id, { segments, ...syncPendingAfter(activeJob, segments) });
  };

  /**
   * Asks for a new take of synced lines: the next Sync voices each again with
   * its own seed, `takes` times, and keeps the take that fits best. A line
   * locked in Edit timing keeps its take and is skipped.
   */
  const handleRetakeSyncLines = (units: SyncUnitReport[], takes: number) => {
    if (!activeJob) return;
    const keys = units.map((unit) => unit.key).filter((key) => !activeJob.syncEdits?.[key]?.locked);
    if (keys.length === 0) return;
    const seeds = { ...activeJob.syncLineSeeds };
    const counts = { ...activeJob.syncLineTakes };
    for (const key of keys) {
      seeds[key] = Math.floor(Math.random() * 2 ** 31);
      counts[key] = takes;
    }
    updateJob(activeJob.id, {
      syncLineSeeds: seeds,
      syncLineTakes: counts,
      ...pendingForSync(activeJob, keys),
    });
  };

  /**
   * Uses the take Sync offered for a line that ran long (Review: Use new):
   * the next sync voices the line with it, from the cache, so it costs
   * nothing more.
   */
  const handleUseOfferedTake = (unit: SyncUnitReport) => {
    if (!activeJob || !unit.takeFit) return;
    updateJob(activeJob.id, {
      syncTakeChoices: { ...activeJob.syncTakeChoices, [unit.key]: { ...unit.takeFit.choice, text: unit.text } },
      syncDeclinedTakes: (activeJob.syncDeclinedTakes || []).filter((key) => key !== unit.key),
      ...pendingForSync(activeJob, [unit.key]),
    });
  };

  /**
   * Keeps a line's take as it was (Review: Keep old, or Use the first take
   * on one Auto put in): it is not voiced again to fit, and a take put in
   * comes out at the next sync.
   */
  const handleKeepOfferedTake = (unit: SyncUnitReport) => {
    if (!activeJob) return;
    const { [unit.key]: _dropped, ...choices } = activeJob.syncTakeChoices || {};
    updateJob(activeJob.id, {
      syncTakeChoices: choices,
      syncDeclinedTakes: [...new Set([...(activeJob.syncDeclinedTakes || []), unit.key])],
      ...((unit.takeFit?.used || unit.takeChosen) && pendingForSync(activeJob, [unit.key])),
    });
  };

  /**
   * Voices new takes of a synced line now (TakesPanel): the whole line, or
   * only the words picked, read as Sync read it or in a direction. With
   * `text`, the whole line is voiced in new words (pause marks and all); the
   * script takes them only when one of those takes is used. They are added to
   * the line's takes; the dub doesn't change until one is used, unless `use`
   * puts the first of them in the dub at once (Review's Voice and use). A
   * locked line can be retaken: using a take keeps its lock.
   */
  /** The last take put in the dub: its line, and when it has its place and room. */
  const takePlacedRef = useRef<{ key: string; done: Promise<void> } | null>(null);
  /** While an AI app retakes lines: the other lines its takes push, as they are pushed (makeRoomForTake). */
  const pushedRef = useRef<{ jobId: string; retaken: Set<string>; pushed: Pushed } | null>(null);
  const handleVoiceSyncTakes = async (
    unit: SyncUnitReport,
    { direction, phrase, text, count, stability, continuous }: TakeAsk,
    { use = false } = {}
  ) => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBankBlob || !job.syncBaseReport || syncTakesBusy?.jobId === job.id) return;
    const bank = job.syncBank;
    const base = job.syncBaseReport;
    const line = bank.lines.find((l) => l.key === unit.key);
    const n = base.units.findIndex((u) => u.key === unit.key);
    if (!line || n === -1) return;
    // A line changed since Sync waits for Sync again, unless only its words changed: then its new words are voiced, whole.
    const reworded = rewordedOnly(job, unit.key);
    if (job.syncPendingLines?.includes(unit.key) && (!reworded || phrase)) return;
    // The script's own words, not typed for the voice: they are read with the line's commas (Voice commas).
    const scripted = !text?.trim();
    if (reworded && scripted) text = lineTextNow(job.segments, unit.cueIds);
    // New words are a new reading of the whole line: no phrase of the old take, no tags matched to the old words.
    const spoken = text?.trim() && text.trim() !== unit.text ? text.trim() : null;
    if (spoken && phrase) return;
    // Other words typed in place of the picked ones: the line says them there once a take of them is used.
    const say = phrase?.say?.trim() && phrase.say.trim() !== phraseOf(unit.text, phrase.from, phrase.to).words ? phrase.say.trim() : null;
    const resaid = say && phrase ? phraseLine(unit.text, phrase.from, phrase.to, say) : null;
    // The script keeps the words alone: no pause marks, and no tags typed for the voice.
    const words = spoken ? stripTags(stripPauses(spoken)) : resaid ? stripTags(stripPauses(resaid)) : unit.text;
    const typedTags = Boolean((spoken && tagsOf(spoken).length > 0) || (say && tagsOf(say).length > 0));
    // Read by whoever says the line now: a line given to another speaker since Sync is retaken in their voice (services/speakerChange.ts).
    const speakerNow = lineSpeakerNow(job.segments, unit.cueIds);
    // Its cues now said by different speakers: only Sync again can split it.
    if (speakerNow === null) return;
    const speaker = speakerNow ?? line.speaker;
    // Some words in the new voice and the rest in the old one would be two voices in one line.
    if (speaker !== line.speaker && phrase) return;
    // A new speaker with no voice of their own would be read by the main voice, likely someone else's in the dub.
    if (speaker !== line.speaker && isMultiSpeaker(job.segments) && !canVoiceAs(speaker, job.cast, bank)) {
      reportError(new Error(`${speaker} has no voice of their own yet.`), {
        title: `Pick a voice for ${speaker} first`,
        safe: 'Nothing was voiced; the line keeps the take it has.',
      });
      return;
    }
    const changedVoice = changedVoiceOf(job, speaker, unit.key);
    const showStage = (stage: RetakeVoiceProgress['stage'], bankId = bank.bankId) => {
      if (changedVoice) setRetakeProgress(previous => ({
        ...previous, [job.id]: { key: unit.key, bankId, targetId: changedVoice.voiceId, stage },
      }));
    };
    showStage('dubbing');
    setSyncTakesBusy({ jobId: job.id, key: unit.key });
    const controller = new AbortController();
    // Retakes done by hand one after another are a run too; where the dub plays from its file, that is not kept waiting.
    const free = timelineOpenRef.current && job.id === activeJobIdRef.current ? holdRenders(job.id) : null;
    try {
      // The voice the dub was synced with, as Sync voices it.
      const several = isMultiSpeaker(job.segments);
      const language = job.language || selectedLanguage;
      const tags = expressionTakesTags(undefined, several ? job.cast : undefined);
      const expression: VoiceExpression = tags || voiceExpression === 'off' ? voiceExpression : 'neutral';
      const paced = !phrase && !spoken && pacedFor(job, undefined, several ? job.cast : undefined);
      // The tagged texts with the original's measured pauses, as Sync voices them.
      const withPauses = (texts: Record<string, string>) => pausedVoiceTexts(job.segments, texts, { between: !paced });
      const lineOf = (texts: Record<string, string>) => normalizePauses(unit.cueIds.map((id) => (texts[String(id)] || '').trim()).filter(Boolean).join(' '));
      let voiceText: string | undefined;
      let naturalTexts: Record<string, string> | undefined;
      if (expression === 'natural' && !tagsOffOf(job) && !phrase && !spoken) {
        const tagged = await sourceTaggedSegments(job, language, controller.signal);
        naturalTexts = withPauses(Object.fromEntries(tagged.map((segment) => [String(segment.id), segment.textTarget || segment.targetText || ''])));
        voiceText = lineOf(naturalTexts);
      } else if (tags && !tagsOffOf(job) && !phrase && !spoken && hasHandTags(job.segments, language, expressionTagsOf(job))) {
        // Tags placed by hand on Review are voiced whatever the Expression.
        const tagged = handTaggedSegments(job.segments, language, expressionTagsOf(job));
        naturalTexts = withPauses(Object.fromEntries(tagged.map((segment) => [String(segment.id), segment.textTarget || segment.targetText || ''])));
        const handText = lineOf(naturalTexts);
        // Only a line with tags of its own is read from them; the rest read as Sync read them.
        if (unit.cueIds.some((id) => job.segments.some((seg) => String(seg.id) === String(id) && handTagsOf(expressionTagsOf(job), language, seg)))) voiceText = handText;
      }
      // Match the original's pace and pauses, as Sync voiced it: the pace tag, and the pauses between the line's cues (none after its end).
      if (paced) voiceText = lineOf(pacedVoiceTexts(job.segments, job.paceEdits, naturalTexts)) || voiceText;
      // Commas only the voice gets, as Sync would read the line now: the user's own, those it was read with, or the app's.
      const commas = phrase || !scripted
        ? []
        : unitCommas(unit.cueIds, new Map(job.segments.map((seg) => [String(seg.id), seg])), voiceCommasFor(job, job.segments, { ...readOptions(job.syncOptions), join: base.join }, language));
      if (voiceText) voiceText = withVoiceCommas(voiceText, commas);
      // A line Sync read with the speaker's pauses is retaken with them too.
      const paused = !spoken && !phrase && !voiceText ? (commas.length ? withVoiceCommas(base.units[n].pausedText || unit.text, commas) : base.units[n].pausedText || null) : null;
      const read = spoken && commas.length ? withVoiceCommas(spoken, commas) : spoken;
      // The lines either side, by the same speaker when there are several, as Sync tells the voice about them.
      const near = readNeighbours(base.units, n, several);
      const neighbour = (step: number) => {
        const j = step < 0 ? near.before : near.after;
        return j === null ? null : base.units[j];
      };
      // A continuous retake reads them with the line, as Sync read them (pauses and all), and keeps only the line.
      const around =
        continuous && !phrase && (neighbour(-1) || neighbour(1))
          ? { before: neighbour(-1)?.pausedText || neighbour(-1)?.text || '', after: neighbour(1)?.pausedText || neighbour(1)?.text || '' }
          : undefined;
      const result = await voiceTakes(
        {
          bank,
          bankBlob: job.syncBankBlob,
          line,
          unit: read ? { ...base.units[n], text: read } : paused ? { ...base.units[n], text: paused } : base.units[n],
          voiceText,
          previousText: neighbour(-1)?.text.slice(-300),
          nextText: neighbour(1)?.text.slice(0, 300),
          readCount: base.units.length,
          around,
          phrase,
          lineWords: (() => {
            const current = takesOf(job.syncTakes, line, base.units[n], bank.sampleRate);
            const playing = current.takes.find((t) => t.id === current.active);
            return playing ? knownWords(playing, base.units[n], bank.sampleRate)?.map((w): [number, number] => [w.start, w.end]) : undefined;
          })(),
          direction,
          count: count ?? TAKES_PER_ASK,
          join: base.join,
          // Loudness was evened out when the sync gave any line a gain.
          matchLoudness: !several && bank.lines.some((l) => l.gain !== 1),
          voiceId: elVoiceId,
          modelId: elModelId,
          // Takes come back in the format the bank was voiced in; nothing is resampled.
          outputFormat: bank.outputFormat || 'mp3_44100_128',
          voiceSettings: elVoiceSettings,
          audioEffects: dubEffects,
          cartesia: cartesiaForExpression(cartesiaVoice, expression),
          language,
          tuneStability,
          steady: expression === 'neutral',
          ownTags: typedTags,
          stability,
          multiSpeaker: several,
          cast: castForVoicing(job.cast, job.speakerProfiles, elVoiceId),
          ...(speaker !== line.speaker && { speaker }),
        },
        { apiKey: elApiKey, signal: controller.signal }
      );
      // A speaker changed into another voice gets the takes in it too, each at its own length.
      let voicedTakes = result;
      let voiceError: unknown = null;
      if (changedVoice) {
        showStage('changing');
        try {
          const changed = await voiceChangeTakes(
            { bank: { ...bank, bankId: result.bankId }, bankBlob: result.bankBlob, takes: result.takes, voice: changedVoice },
            { apiKey: elApiKey, signal: controller.signal }
          );
          voicedTakes = { bankId: changed.bank.bankId, bankBlob: changed.bankBlob, takes: changed.takes };
        } catch (err: any) {
          if (controller.signal.aborted || err?.code === 'cancelled') throw err;
          voiceError = err;
        }
      }
      // A Sync that finished meanwhile made a new bank: these takes belong to the old one.
      const now = queueRef.current.find((j) => j.id === job.id);
      if (!now?.syncBank || now.syncBank.bankId !== bank.bankId) return;
      const nowLine = now.syncBank.lines.find((l) => l.key === unit.key) || line;
      const kept = takesOf(now.syncTakes, nowLine, base.units[n], now.syncBank.sampleRate);
      // A take keeps the words the script takes from it, and what the voice read, pauses and all.
      const added = voicedTakes.takes.map((take: SyncTake) =>
        read ? { ...take, text: words, spoken: read } : resaid ? { ...take, text: words, spoken: resaid } : paused ? { ...take, text: base.units[n].text, spoken: paused } : take
      );
      const voiced: BatchJob = {
        ...now,
        syncBank: { ...now.syncBank, bankId: voicedTakes.bankId },
        syncBankBlob: voicedTakes.bankBlob,
        syncTakes: { ...(now.syncTakes || {}), [unit.key]: { takes: [...kept.takes, ...added], active: kept.active } },
      };
      const put = use && added[0] ? takeInDub(voiced, unit.key, added[0].id) : null;
      updateJob(job.id, {
        syncBank: voiced.syncBank,
        syncBankBlob: voiced.syncBankBlob,
        syncTakes: voiced.syncTakes,
        ...put?.updates,
      });
      if (changedVoice) {
        const allChanged = added.length > 0 && added.every(take => takeIsIn(take, changedVoice));
        showStage(allChanged ? 'ready' : 'changeIncomplete', voicedTakes.bankId);
      }
      if (put) {
        const placed = holdingRender(job.id, () => {
          scheduleSyncEditRender(job.id, put.render, 0);
          return put.placed
            ? makeRoomForTake(job.id, unit.key, added[0].id, (j) => j.syncEdits === put.updates.syncEdits)
            : placeUsedTake({ ...voiced, ...put.updates }, unit.key, added[0].id, now);
        });
        // Whoever asked for the take may wait until it has its room (retake_lines of an AI app).
        takePlacedRef.current = { key: unit.key, done: placed.then(() => {}, () => {}) };
      }
      refreshQuota();
      if (voiceError && changedVoice) {
        reportError(voiceError, {
          title: `The new takes could not be changed into ${changedVoice.name}`,
          safe: 'They are kept in the dub voice. Change voice on a take tries again.',
        });
      }
    } catch (err: any) {
      if (controller.signal.aborted || err?.code === 'cancelled') {
        setRetakeProgress(previous => ({ ...previous, [job.id]: undefined }));
        return;
      }
      console.error('Takes error:', err);
      showStage('dubFailed');
      reportError(err, { title: 'The takes could not be voiced', safe: 'The takes this line already had are kept.' });
    } finally {
      free?.();
      setSyncTakesBusy((busy) => (busy?.jobId === job.id ? null : busy));
    }
  };

  /**
   * Review's "Retake N lines" for lines given to another speaker since Sync
   * (services/speakerChange.ts): one new take each, in the new speaker's
   * voice, used in the dub where the line is. Nothing else is voiced. Stops at
   * the first line no take came back for (the app has said why).
   */
  const [speakerRetake, setSpeakerRetake] = useState<{ jobId: string; done: number; of: number } | null>(null);
  const speakerRetakeStopRef = useRef(false);
  const handleRetakeSpeakerLines = async (keys: string[]) => {
    const jobId = activeJob?.id;
    if (!jobId || keys.length === 0 || speakerRetake) return;
    // As Auto-fix's retakes wait: no take in flight, and the handlers see the project as the queue has it.
    const settled = () => {
      const now = queueRef.current.find((j) => j.id === jobId);
      const live = aiLiveRef.current;
      return !live.syncTakesBusy && live.activeId === jobId && live.activeBankId === (now?.syncBank?.bankId ?? null);
    };
    speakerRetakeStopRef.current = false;
    setSpeakerRetake({ jobId, done: 0, of: keys.length });
    const free = holdRenders(jobId);
    try {
      for (const [i, key] of keys.entries()) {
        if (speakerRetakeStopRef.current) break;
        await waitFor(settled, 15000);
        const job = queueRef.current.find((j) => j.id === jobId);
        const unit = job?.syncBaseReport?.units.find((u) => u.key === key);
        if (!job || !unit || aiLiveRef.current.activeId !== jobId) break;
        const had = job.syncTakes?.[key]?.takes.length ?? 1;
        await aiLiveRef.current.handleVoiceSyncTakes(unit, { direction: 'same', count: 1 }, { use: true });
        await waitFor(settled, 15000);
        const has = queueRef.current.find((j) => j.id === jobId)?.syncTakes?.[key]?.takes.length ?? 1;
        if (has <= had) break;
        setSpeakerRetake({ jobId, done: i + 1, of: keys.length });
      }
    } finally {
      setSpeakerRetake(null);
      free();
    }
  };

  /**
   * Puts one of a line's takes in the dub, where the line is now, and renders
   * the dub with it. A take voiced in other words puts those words in the
   * script and the report too, so the line isn't left waiting for Sync. A
   * locked line stays locked.
   */
  const handleUseSyncTake = (key: string, takeId: string, copy?: string) => {
    const job = activeJob;
    if (!job || syncTakesBusy?.jobId === job.id) return;
    if (copy) {
      void putTakeOnCopy(job, key, takeId, copy);
      return;
    }
    const put = takeInDub(job, key, takeId);
    if (!put) return;
    updateJob(job.id, put.updates);
    void holdingRender(job.id, () => {
      scheduleSyncEditRender(job.id, put.render, 0);
      return put.placed
        ? makeRoomForTake(job.id, key, takeId, (j) => j.syncEdits === put.updates.syncEdits)
        : placeUsedTake({ ...job, ...put.updates }, key, takeId, job);
    });
  };

  /**
   * A take on one Alt + drag copy of a line (Edit timing, the copy picked):
   * only the copy plays it, cut at the words it had, its first word where it
   * was (takeOnCopy); the line keeps its take. Words not known yet are timed
   * by forced alignment first; if that fails the copy plays the whole take.
   * Where only the copy says a word of the line now, the script and the
   * subtitles take the copy's; a copy that repeats the line changes neither.
   */
  const putTakeOnCopy = async (job: BatchJob, key: string, takeId: string, copyId: string) => {
    const bank = job.syncBank;
    const base = job.syncBaseReport;
    if (!bank || !base) return;
    const rate = bank.sampleRate;
    const line = bank.lines.find((l) => l.key === key);
    const n = base.units.findIndex((u) => u.key === key);
    const unit = base.units[n];
    const copy = job.syncEdits?.[key]?.parts.find((part) => part.copy && part.id === copyId);
    if (!line || !unit || !copy) return;
    const list = takesOf(job.syncTakes, line, unit, rate);
    const take = list.takes.find((t) => t.id === takeId);
    if (!take) return;
    const played = partLine(line, copy);
    // What the copy plays now: a take of its own, or the line's.
    const oldTake = list.takes.find((t) => (copy.audio ? t.bankStart === copy.audio.bankStart && t.length === copy.audio.length : t.id === list.active));
    if (copy.audio && oldTake?.id === takeId) return;
    let oldWords = oldTake ? knownWords(oldTake, unit, rate) : null;
    let newWords = knownWords(take, unit, rate);
    const oldText = oldTake?.text ?? unit.text;
    const pairs = sayWords(oldText).length > 0 && sayWords(oldText).length === sayWords(take.text).length;
    if (pairs && (!oldWords || !newWords) && job.syncBankBlob) {
      const spoken = <W extends { text: string }>(words: W[]) => words.filter((w) => /[\p{L}\p{N}]/u.test(w.text));
      try {
        oldWords ??= spoken(await alignTakeWords(bank, job.syncBankBlob, played, oldText, { apiKey: elApiKey }));
        newWords ??= spoken(await alignTakeWords(bank, job.syncBankBlob, { ...line, bankStart: take.bankStart, length: take.length }, take.text, { apiKey: elApiKey }));
      } catch (err: any) {
        if (err?.code === 'cancelled') return;
        console.warn('The words of the copy could not be timed; it plays the whole take:', err);
      }
    }
    const part = takeOnCopy({
      key,
      copy,
      take,
      sampleRate: rate,
      firstWord: spokenSpan(line, [copy])?.start ?? copy.start,
      oldWords: pairs ? oldWords : null,
      newWords: pairs ? newWords : null,
    });
    // Anything done meanwhile stays: the copy must still be there, in the same bank.
    const now = queueRef.current.find((j) => j.id === job.id);
    const parts = now?.syncEdits?.[key]?.parts;
    if (!now?.syncBank || !now.syncBaseReport || now.syncBank.bankId !== bank.bankId || !parts?.some((p) => p.id === copyId)) return;
    const edits: SyncEdits = { ...now.syncEdits, [key]: { ...now.syncEdits![key], parts: parts.map((p) => (p.id === copyId ? part : p)) } };
    const script = lineTextNow(now.segments, unit.cueIds);
    const text = now.syncPendingLines?.includes(key) ? script : scriptWithCopy(now, edits, key, part, take, newWords);
    const updates: Partial<BatchJob> = {
      ...(text !== script && { segments: withLineText(now.segments, unit.cueIds, text) }),
      syncEdits: edits,
      syncReport: measureEdits(now.syncBaseReport, now.syncBank, edits),
    };
    updateJob(job.id, withCaptionsReworded(now, updates, key, { from: script, to: text }), { label: `Line ${n + 1}: copy retaken` });
    scheduleSyncEditRender(
      job.id,
      { bank: now.syncBank, bankBlob: now.syncBankBlob, baseReport: now.syncBaseReport, edits, sourceDuration: sourceDurationOf(now), source: now.audioBuffer },
      0
    );
  };

  /** Line `key`'s script once a copy of it plays `take` as `part`: only words the line's own pieces don't say take the copy's (services/reword.ts). */
  const scriptWithCopy = (job: BatchJob, edits: SyncEdits, key: string, part: SyncEditPart, take: SyncTake, takeWords: { start: number; end: number }[] | null) => {
    const bank = job.syncBank!;
    const rate = bank.sampleRate;
    const unit = job.syncBaseReport!.units.find((u) => u.key === key)!;
    const line = bank.lines.find((l) => l.key === key)!;
    const text = lineTextNow(job.segments, unit.cueIds);
    const own = partsOf(edits, line, rate).filter((p) => !p.copy && !p.muted);
    const says = (parts: SyncEditPart[], word: { start: number; end: number }) => {
      const mid = (word.start + word.end) / 2;
      return parts.some((p) => p.from <= mid && mid <= p.to);
    };
    const tokens = wordTokens(text);
    /** Each word's time where nothing measured it: its share of the speech, by length. */
    const shared = (words: string[], lead: number, speech: number) => {
      const total = words.reduce((sum, w) => sum + w.length + 1, 0) || 1;
      let at = lead;
      return words.map((w) => {
        const start = at;
        at += ((w.length + 1) / total) * speech;
        return { start, end: at };
      });
    };
    // Measured for the subtitles already, or by Sync or the voice; else shared out.
    const list = lineCuesOf(bank, [unit], job.segments);
    const stored = list.length > 0 ? job.voiceWords?.[list[0].key]?.flat() : undefined;
    const spokenOf = (words: string[], known: { start: number; end: number }[] | null | undefined) => {
      const at = words.map((w) => sayWords(w).length > 0);
      if (!known || known.length !== at.filter(Boolean).length) return null;
      let n = 0;
      // A lone mark goes with the word before it.
      return at.map((spoken) => (spoken ? known[n++] : known[Math.max(0, n - 1)]));
    };
    const kept = takesOf(job.syncTakes, line, unit, rate);
    const active = kept.takes.find((t) => t.id === kept.active);
    const times = (stored?.length === tokens.length ? stored : null) ?? spokenOf(tokens, active ? knownWords(active, unit, rate) : null) ?? shared(tokens, line.lead, line.speech);
    const said = wordTokens(take.text);
    const copyTimes = spokenOf(said, takeWords) ?? shared(said, take.lead, take.speech);
    return wordingWithCopy(text, take.text, times.map((word) => says(own, word)), copyTimes.map((word) => says([part], word)));
  };

  /**
   * A take now in its place that would be heard over the next line, or run
   * past the video's end, gets room by itself (services/takeRoom.ts): its own
   * pauses closed up, a little earlier (late lines before it too), a little
   * faster within Auto-fix's stretch limit (not at all with Auto-fix off), then the lines after it a
   * little later. Two lines play at once only where the original's speakers do.
   * One Undo step. A dub that then ends after the video is told.
   */
  const makeRoomForTake = async (jobId: string, key: string, takeId: string, landed: (job: BatchJob) => boolean = () => true) => {
    // The queue has a change a render later: measured before that, the room would be for the take as it was.
    const ready = () => {
      const j = queueRef.current.find((q) => q.id === jobId);
      return Boolean(j && j.syncTakes?.[key]?.active === takeId && landed(j));
    };
    if (!(await waitFor(ready, 3000))) return;
    const now = queueRef.current.find((j) => j.id === jobId);
    if (!now?.syncBank || !now.syncBaseReport) return;
    const base = now.syncBaseReport;
    const n = base.units.findIndex((u) => u.key === key);
    if (n === -1) return;
    const options = readOptions(now.syncOptions);
    const sourceDuration = sourceDurationOf(now);
    const room = roomForTake({
      bank: now.syncBank,
      report: base,
      edits: now.syncEdits,
      key,
      maxStretch: options.autoFix === false ? 0 : fasterOf(autoFixLimitsOf(options, fitsToVoice())),
      endLimit: base.join?.endByVideo && sourceDuration > 0 ? sourceDuration + base.join.endSlack : Infinity,
    });
    if (room.edits) {
      const did = [
        room.closed > 0 && 'pauses closed up',
        room.earlier > 0 && `${room.earlier.toFixed(2)} s earlier`,
        room.pulled.length > 0 && `${room.pulled.length === 1 ? 'the line before' : `${room.pulled.length} lines before`} earlier too`,
        room.rate > 1 && `${room.rate.toFixed(2)}×`,
        room.pushed.length > 0 && `${room.pushed.length === 1 ? 'the next line' : `the next ${room.pushed.length} lines`} up to ${room.later.toFixed(2)} s later${room.pushedByHand > 0 ? `, ${room.pushedByHand} of them placed by hand` : ''}`,
        room.delayed > 0 && `${room.delayed.toFixed(2)} s later, clear of the line before`,
      ].filter(Boolean);
      const noting = pushedRef.current;
      if (noting?.jobId === jobId) {
        const as = { bank: now.syncBank, report: base, sourceSeconds: sourceDuration };
        notePushed(noting.pushed, { ...as, edits: now.syncEdits ?? {} }, { ...as, edits: room.edits }, noting.retaken);
      }
      updateJob(jobId, { syncEdits: room.edits, syncReport: measureEdits(base, now.syncBank, room.edits) }, { label: `Line ${n + 1}: made room for the take (${did.join(', ')})` });
      scheduleSyncEditRender(jobId, { bank: now.syncBank, bankBlob: now.syncBankBlob, baseReport: base, edits: room.edits, sourceDuration, source: now.audioBuffer }, 0);
    }
    if (room.pastEnd > 0)
      reportError(new Error(`With the new take of line ${n + 1}, the dub ends ${(room.pastEnd + (base.join?.endSlack ?? 0)).toFixed(2)} s after the video does.`), {
        title: 'The new take is too long for the video',
        safe: 'No word was cut, and no line plays over another.',
        steps: ['Retake the line a bit faster, or in fewer words.', 'Or press Undo to put the old take back.'],
      });
  };

  /**
   * A take just put in the dub goes in whole first, so it is heard at once,
   * its first word where the line's was. Then, as a step of its own in the
   * history (Undo puts it back whole), as the Retake window says:
   * - Where the old parts were (fitTakeToParts): a line the user had in
   *   parts is cut at the same words, never inside one, and each part plays
   *   its first word where the old part's did, with its gain and fades. Its
   *   words and the old take's are timed by forced alignment.
   * - Like Sync (server/lib/placeTake.js), and where the words don't pair up:
   *   with Chunk sync, cut and placed as Sync places a line.
   * The lines either side stay where they are while it is placed; one too long
   * to fit between them then gets room (makeRoomForTake). `job` is the project
   * with the take just put in (the queue catches up a render later), `before`
   * as it was.
   */
  const placeUsedTake = async (job: BatchJob, key: string, takeId: string, before: BatchJob) => {
    const jobId = job.id;
    const bank = job.syncBank;
    const base = job.syncBaseReport;
    const take = job.syncTakes?.[key]?.takes.find((t) => t.id === takeId);
    if (!bank || !base || !job.syncBankBlob || !take) return;
    if (job.syncPendingLines?.includes(key)) return;
    // Sync's own take has its places already; the lines beside it may have moved since.
    if (take.chunks?.length) {
      await makeRoomForTake(jobId, key, takeId);
      return;
    }
    const n = base.units.findIndex((u) => u.key === key);
    if (n === -1) return;
    // Where the lines either side play now, in timeline seconds.
    const prev = lineSpanIn(bank, job.syncEdits, base.units[n - 1]?.key);
    const next = lineSpanIn(bank, job.syncEdits, base.units[n + 1]?.key);
    /** The project now, while the line still plays that take as it went in: anything done to it meanwhile is the user's. */
    const stillAsPut = () => {
      const now = queueRef.current.find((j) => j.id === jobId);
      return now?.syncBank && now.syncBaseReport && now.syncBank.bankId === bank.bankId && now.syncTakes?.[key]?.active === takeId ? now : null;
    };

    // The old take's parts, and its words: the take before this one, as the line played it.
    const oldLine = before.syncBank?.lines.find((l) => l.key === key) ?? null;
    const oldParts = oldLine && before.syncBank ? partsOf(before.syncEdits, oldLine, before.syncBank.sampleRate).filter((part) => !part.copy) : [];
    const oldKept = before.syncTakes?.[key];
    const oldText = oldKept?.takes.find((t) => t.id === oldKept.active)?.text ?? before.syncBaseReport?.units.find((u) => u.key === key)?.text ?? '';
    const count = (text: string) => sayWords(text).length;
    const pairs = count(oldText) > 0 && count(oldText) === count(take.text);
    // Like Sync needs a dub Chunk sync placed; without one a used take goes where the old parts were.
    const placement = readRetakePlacement() === 'sync' && base.join?.chunkSync ? 'sync' : 'old';
    if (placement === 'old' && oldLine && oldParts.length >= 2 && pairs) {
      try {
        // The old take's samples are still in this bank: a bank only grows.
        // Words already known (kept with a take, or Sync's own alignment) are not aligned again.
        const spoken = <W extends { text: string }>(words: W[]) => words.filter((w) => /[\p{L}\p{N}]/u.test(w.text));
        const oldTake = oldKept?.takes.find((t) => t.id === oldKept.active);
        const oldUnit = before.syncBaseReport?.units.find((u) => u.key === key);
        const oldWords = (oldTake && knownWords(oldTake, oldUnit, bank.sampleRate)) ?? spoken(await alignTakeWords(bank, job.syncBankBlob, oldLine, oldText, { apiKey: elApiKey }));
        const newLine = bank.lines.find((l) => l.key === key);
        if (!newLine) return;
        const newWords = knownWords(take, base.units[n], bank.sampleRate) ?? spoken(await alignTakeWords(bank, job.syncBankBlob, newLine, take.text, { apiKey: elApiKey }));
        const fit = fitTakeToParts({ key, oldParts, oldWords, newWords, takeSeconds: take.length / bank.sampleRate, prevEnd: prev?.end ?? null, nextStart: next?.start ?? null, cuts: take.gaps, elsewhere: wordsOnCopies(before.syncEdits?.[key]?.parts, oldLine, oldWords) });
        const now = stillAsPut();
        if (!fit || !now?.syncBank || !now.syncBaseReport || now.syncEdits?.[key] !== job.syncEdits?.[key]) return;
        // Copies keep what they play (putTake gave them their own samples).
        const copies = now.syncEdits?.[key]?.parts.filter((part) => part.copy) ?? [];
        const edits: SyncEdits = { ...(now.syncEdits ?? {}), [key]: { locked: Boolean(now.syncEdits?.[key]?.locked), parts: [...fit.parts, ...copies] } };
        // The words go with the takes, so neither is aligned again.
        const pairs = (words: { start: number; end: number }[]): [number, number][] => words.map((w) => [w.start, w.end]);
        const nowKept = now.syncTakes?.[key];
        const syncTakes = nowKept
          ? {
              ...now.syncTakes,
              [key]: {
                ...nowKept,
                takes: nowKept.takes.map((t) =>
                  t.id === takeId && !t.words?.length ? { ...t, words: pairs(newWords) } : t.id === oldTake?.id && !t.words?.length ? { ...t, words: pairs(oldWords) } : t
                ),
              },
            }
          : now.syncTakes;
        updateJob(jobId, { syncEdits: edits, syncReport: measureEdits(now.syncBaseReport, now.syncBank, edits), syncTakes }, { label: `Line ${n + 1}: take placed where the old parts were` });
        scheduleSyncEditRender(
          jobId,
          { bank: now.syncBank, bankBlob: now.syncBankBlob, baseReport: now.syncBaseReport, edits, sourceDuration: sourceDurationOf(now), source: now.audioBuffer },
          0
        );
        await makeRoomForTake(jobId, key, takeId, (j) => j.syncEdits === edits);
      } catch (err: any) {
        if (err?.code === 'cancelled') return;
        reportError(err, { title: 'The take could not be cut at the old parts', safe: "It plays whole, its first word where the line's was. Undo puts the old take back." });
      }
      return;
    }
    // A line that was one part stays whole, its first word where it was; Like Sync is for when asked, or the words don't pair up.
    if ((placement === 'old' && pairs) || !base.join?.chunkSync || job.syncEdits?.[key]?.locked) {
      await makeRoomForTake(jobId, key, takeId);
      return;
    }
    try {
      // Its piece of V1 may have been moved: the server places it on the video's own clock.
      const moved = movedBy(base.units[n]);
      const onSource = (span: typeof prev) => (span && moved ? { start: span.start - moved, end: span.end - moved } : span);
      const placed = await placeTakeLikeSync(
        {
          bank,
          bankBlob: job.syncBankBlob,
          key,
          take,
          segments: job.segments,
          join: joinForSpeaker(base.join, base.speakerRules?.[base.units[n].speaker || 'Speaker']) as typeof base.join,
          tolerance: base.tolerance,
          timingProtection: base.timingProtection,
          sourceDuration: sourceDurationOf(job),
          multiSpeaker: isMultiSpeaker(job.segments),
          prev: onSource(prev),
          next: onSource(next),
        },
        { apiKey: elApiKey }
      );
      const now = stillAsPut();
      if (!now?.syncBank || !now.syncBaseReport) return;
      const placedLine = placeTakeChunks({ bank: now.syncBank, edits: now.syncEdits, baseReport: now.syncBaseReport, key, take, chunks: moved ? placed.chunks.map((c) => ({ ...c, startSample: Math.max(0, c.startSample + Math.round(moved * bank.sampleRate)) })) : placed.chunks });
      if (!placedLine) return;
      updateJob(
        jobId,
        { syncBank: placedLine.bank, syncEdits: placedLine.edits, syncBaseReport: placedLine.baseReport, syncReport: measureEdits(placedLine.baseReport, placedLine.bank, placedLine.edits) },
        { label: `Line ${n + 1}: take cut and placed like Sync` }
      );
      scheduleSyncEditRender(
        jobId,
        { bank: placedLine.bank, bankBlob: now.syncBankBlob, baseReport: placedLine.baseReport, edits: placedLine.edits, sourceDuration: sourceDurationOf(now), source: now.audioBuffer },
        0
      );
      await makeRoomForTake(jobId, key, takeId, (j) => j.syncBank === placedLine.bank);
    } catch (err: any) {
      if (err?.code === 'cancelled') return;
      reportError(err, { title: 'The take could not be cut and placed like Sync', safe: 'It plays whole, where the line was. Undo or Sync again as usual.' });
    }
  };

  /**
   * A line in parts whose new take reads only some words anew: the parts it
   * plays in, every other part left alone (services/takeParts.ts). Null for a
   * line in one part, for a take that is a reading of its own, and where the
   * parts can't be told apart.
   */
  const partsAlone = (job: BatchJob, list: LineTakes, take: SyncTake, line: SyncBankLine) => {
    const bank = job.syncBank;
    const units = job.syncBaseReport?.units;
    const oldTake = list.takes.find((t) => t.id === list.active);
    const change = oldTake && changeBetween(list.takes, oldTake, take);
    if (!bank || !units || !oldTake || !change) return null;
    const rate = bank.sampleRate;
    const oldParts = partsOf(job.syncEdits, line, rate).filter((part) => !part.copy);
    if (oldParts.length < 2) return null;
    const n = units.findIndex((u) => u.key === line.key);
    return putInParts({
      key: line.key,
      change,
      oldParts,
      oldWords: knownWords(oldTake, units[n], rate),
      newWords: knownWords(take, units[n], rate),
      takeSeconds: take.length / rate,
      prevEnd: lineSpanIn(bank, job.syncEdits, units[n - 1]?.key)?.end ?? null,
      nextStart: lineSpanIn(bank, job.syncEdits, units[n + 1]?.key)?.start ?? null,
      cuts: take.gaps,
    });
  };

  /**
   * What putting one of a line's takes in the dub changes in `job`, and the
   * render that follows; null when the take can't go in (already in, gone,
   * or the line's words changed since Sync).
   */
  const takeInDub = (job: BatchJob, key: string, takeId: string) => {
    const kept = job.syncTakes?.[key];
    const take = kept?.takes.find((t) => t.id === takeId);
    if (!job.syncBank || !job.syncBaseReport || !kept || !take || kept.active === takeId) return null;
    const line = job.syncBank.lines.find(l => l.key === key);
    const unit = job.syncBaseReport.units.find((u) => u.key === key);
    // A line that changed since Sync takes no take, unless only its words changed: a take puts it back in step.
    const reworded = rewordedOnly(job, key);
    if (!line || !unit || (job.syncPendingLines?.includes(key) && !reworded)) return null;
    const put = putTake({ bank: job.syncBank, edits: job.syncEdits, baseReport: job.syncBaseReport, key, take });
    const { bank } = put;
    let { edits } = put;
    // Where the old parts were, at once, when both takes' words are known: no alignment, one step, one render.
    let placed = false;
    const rate = job.syncBank.sampleRate;
    const oldList = takesOf(job.syncTakes, line, unit, rate);
    const newLine = bank.lines.find((l) => l.key === key)!;
    /** The words the new take is heard saying, when a part taken out of the line stays out. */
    let heard: boolean[] | null = null;
    const oneByOne = partsAlone(job, oldList, take, line);
    if (oneByOne) {
      // Only some words were voiced anew: the parts that say none of them stay exactly as they are.
      const copies = edits?.[key]?.parts.filter((part) => part.copy) ?? [];
      edits = { ...(edits ?? {}), [key]: { locked: Boolean(edits?.[key]?.locked), parts: [...oneByOne.parts, ...copies] } };
      placed = true;
      const words = knownWords(take, unit, rate);
      heard = words && playedWords(words, edits[key].parts, newLine);
    } else if (readRetakePlacement() !== 'sync' || !job.syncBaseReport.join?.chunkSync) {
      const oldTake = oldList.takes.find((t) => t.id === oldList.active);
      const oldParts = partsOf(job.syncEdits, line, rate).filter((part) => !part.copy);
      const oldWords = oldTake ? knownWords(oldTake, unit, rate) : null;
      const newWords = knownWords(take, unit, rate);
      const n = job.syncBaseReport.units.findIndex((u) => u.key === key);
      if (oldParts.length >= 2 && oldWords && newWords) {
        const fit = fitTakeToParts({
          key,
          oldParts,
          oldWords,
          newWords,
          takeSeconds: take.length / rate,
          prevEnd: lineSpanIn(job.syncBank, job.syncEdits, job.syncBaseReport.units[n - 1]?.key)?.end ?? null,
          nextStart: lineSpanIn(job.syncBank, job.syncEdits, job.syncBaseReport.units[n + 1]?.key)?.start ?? null,
          cuts: take.gaps,
          elsewhere: wordsOnCopies(job.syncEdits?.[key]?.parts, line, oldWords),
        });
        if (fit) {
          // Copies keep what they play (putTake gave them their own samples).
          const copies = edits?.[key]?.parts.filter((part) => part.copy) ?? [];
          edits = { ...(edits ?? {}), [key]: { locked: Boolean(edits?.[key]?.locked), parts: [...fit.parts, ...copies] } };
          placed = true;
        }
      }
    }
    const otherWords = take.text !== unit.text;
    const baseReport = otherWords ? { ...put.baseReport, units: put.baseReport.units.map((u) => (u.key === key ? { ...u, text: take.text } : u)) } : put.baseReport;
    let segments = job.segments;
    // The script already says a take voiced in its new words: its cues keep their words as typed.
    if (otherWords && take.text !== lineTextNow(job.segments, unit.cueIds)) segments = withLineText(job.segments, unit.cueIds, take.text);
    // Back in step with the dub: nothing waits for Sync again on this line, not even a retake asked in Review.
    const drop = <T,>(record: Record<string, T> | null | undefined) => {
      if (!record || !(key in record)) return record;
      const { [key]: _gone, ...rest } = record;
      return Object.keys(rest).length > 0 ? rest : null;
    };
    const inStep: Partial<BatchJob> = reworded
      ? {
          ...notPending(job, key),
          syncLineSeeds: drop(job.syncLineSeeds),
          syncLineTakes: drop(job.syncLineTakes),
          syncTakeChoices: drop(job.syncTakeChoices),
          syncDeclinedTakes: job.syncDeclinedTakes?.filter((k) => k !== key) ?? null,
        }
      : {};
    const changed: Partial<BatchJob> = {
      ...(segments !== job.segments && { segments }),
      ...inStep,
      syncBank: bank,
      syncEdits: edits,
      syncBaseReport: baseReport,
      syncReport: measureEdits(baseReport, bank, edits),
      syncTakes: { ...job.syncTakes, [key]: { ...kept, active: takeId } },
    };
    // The subtitles edited by hand say its words too, in the same step.
    // So do they a word whose piece was taken out of the old take: the new one says it again.
    const oldSaid = voicesOf(job)(key);
    const played = oldSaid && playedText(oldSaid.tokens, oldSaid.words, partsOf(job.syncEdits, line, rate), line);
    const newWords = knownWords(take, unit, rate);
    const sayable = sayWords(take.text);
    const partial = heard?.includes(false) && sayable.length === heard.length ? heard : null;
    const says = partial ? sayable.filter((_, i) => partial[i]).join(' ') : take.text;
    const saidThen = partial ? newWords?.filter((_, i) => partial[i]) : newWords;
    const updates = otherWords || played ? withCaptionsReworded(job, changed, key, { from: played ?? unit.text, to: says, said: saidThen }) : changed;
    const render = { bank, bankBlob: job.syncBankBlob, baseReport, edits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer };
    return { updates, render, placed };
  };

  /**
   * Clear takes, in the takes panel: the line keeps Sync's own take and the
   * one in the dub, and the rest leave its list. Their samples stay in the
   * bank, which only grows; the dub is not changed.
   */
  const handleClearSyncTakes = (key: string) => {
    const job = activeJob;
    const kept = job?.syncTakes?.[key];
    if (!job || !kept || syncTakesBusy?.jobId === job.id) return;
    const takes = kept.takes.filter((take) => take.id === SYNC_TAKE_ID || take.id === kept.active);
    if (takes.length === kept.takes.length) return;
    updateJob(job.id, { syncTakes: { ...job.syncTakes, [key]: { ...kept, takes } } });
  };

  /** Cancel, on the open project: its dub stops, or one waiting its turn comes out of the line. */
  const handleCancelSync = () => {
    const projectId = activeJob?.id;
    if (!projectId) return;
    if (dubQueue.some((dub) => dub.jobId === projectId)) {
      setDubQueue((waiting) => waiting.filter((dub) => dub.jobId !== projectId));
      // Sync changed lines only, taken out before it started: the lines it held are let go again.
      const held = activeJob.syncHeldLines || [];
      if (held.length > 0 && activeJob.syncBank) updateJob(projectId, { syncEdits: releaseLines(activeJob.syncEdits, held, activeJob.syncBank), syncHeldLines: null });
      return;
    }
    const run = syncRunRef.current;
    if (!run || run.projectId !== projectId) return;
    setIsCancellingSync(true);
    if (run.readJobId) cancelDub(run.readJobId).catch(() => {});
    cancelSync(run.jobId)
      .catch(() => {})
      .finally(() => run.controller.abort());
  };

  // The next dub waiting starts as soon as none is running; one for a project deleted meanwhile is dropped.
  useEffect(() => {
    if (syncingJobId || syncRunRef.current || dubQueue.length === 0) return;
    const [next, ...rest] = dubQueue;
    setDubQueue(rest);
    runSyncDub(next.jobId, next.options, next.voice, { fresh: next.fresh });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncingJobId, dubQueue]);

  // Segment Text Update Handler
  const handleUpdateSegment = useCallback(
    (id: string | number, updates: Partial<AudioSegment>) => {
      if (!activeJob) return;
      updateJobWith(activeJob.id, (job) =>
        withReviewStep(job, job.segments.map((s) => (s.id === id ? { ...s, ...updates } : s)))
      );
    },
    [activeJob, updateJobWith]
  );

  /*
   * Appends transliterated text to the segment the phonetic keyboard was
   * opened for. The keyboard emits one character or one converted word at a
   * time, so this appends rather than replaces.
   */
  const handleInsertPhoneticText = useCallback(
    (text: string) => {
      const target = keyboardActiveSegment;
      if (!activeJob || !target) return;
      const current = activeJob.segments.find((s) => s.id === target.id);
      const existing = current?.textTarget || current?.targetText || '';
      handleUpdateSegment(target.id, {
        textTarget: existing + text,
        targetText: existing + text,
      });
    },
    [activeJob, keyboardActiveSegment, handleUpdateSegment]
  );

  /** Bulk segment replacement, used by the keyboard's batch transliteration. */
  const handleReplaceSegments = useCallback(
    (segments: AudioSegment[]) => {
      if (!activeJob) return;
      updateJobWith(activeJob.id, (job) => withReviewStep(job, segments));
    },
    [activeJob, updateJobWith]
  );

  /**
   * The project as it was at step `index` of its history: the script, and the
   * dub with its lines, takes, edits and voice changes, rendered again from
   * its bank (nothing is voiced again). A step of another Sync takes that
   * Sync's kept bank; a step whose Sync was let go puts back only the script.
   */
  const goToHistoryStep = async (jobId: string, index: number, { pastDub = false }: { pastDub?: boolean } = {}) => {
    const job = queueRef.current.find((j) => j.id === jobId);
    if (!job) return;
    if (syncRunRef.current?.projectId === jobId || dubQueue.some((dub) => dub.jobId === jobId) || syncTakesBusy?.jobId === jobId || WORKING.has(job.status)) {
      reportError(new Error('Wait for the dub to finish, then undo.'), { title: 'Undo waits for the dub', safe: 'Nothing was changed.' });
      return;
    }
    const current = historyStateOf(job);
    const start = projectHistoryOf(job);
    if (!start) return;
    const history = catchUpProject(start, { ...current, syncEpoch: syncIdOf(job) });
    const want = index === -1 ? history.at - 1 : index === -2 ? history.at + 1 : index;
    // Undo stops at the first dub (or the first script before there is one): it never takes the dub away and the page with it.
    if (index === -1 && !pastDub && want < undoFloor(history, Boolean(syncIdOf(job)))) return;
    const target = moveTo(history, want);
    if (!target) return;
    const { state, scriptOnly } = stateAt(target);
    const scriptBack = (notice?: string) => {
      const segments = (state.segments || []) as AudioSegment[];
      updateJob(jobId, { projectHistory: target, segments, targetSource: sourceAtStep(job.targetSource, segments, Boolean(syncIdOf(job))), ...syncPendingAfter(job, segments) });
      if (notice) reportError(new Error(notice), { title: 'Only the script came back', safe: 'The dub stays as it is now.' });
    };
    if (scriptOnly) return scriptBack();

    // The bank the step's lines play from: this Sync's, or one kept for an earlier one.
    const epoch = state.syncEpoch ?? null;
    const sameSync = epoch === syncIdOf(job);
    let bankBlob = job.syncBankBlob ?? null;
    let bankId = job.syncBank?.bankId ?? newSyncId();
    let file: Blob | null = sameSync && !job.syncBank ? job.syncedBlob ?? null : null;
    if (!sameSync && epoch) {
      const kept = await getHistoryBank(jobId, epoch).catch(() => null);
      if (!kept) return scriptBack('The audio of that Sync is no longer kept, so only the script went back.');
      if (kept.kind === 'bank') {
        bankBlob = kept.blob;
        // The server has another bank under the id now: this one is sent under a new id when it is needed.
        bankId = newSyncId();
      } else file = kept.blob;
    }
    // A change made while the bank was read wins: undo again from there.
    const now = queueRef.current.find((j) => j.id === jobId);
    if (!now || now.projectHistory !== job.projectHistory || now.segments !== job.segments || now.syncBank !== job.syncBank) return;

    cancelSyncEditRender(jobId);
    const bank = state.syncBank ? { ...state.syncBank, bankId } : null;
    const base = state.syncBaseReport ?? null;
    const edits = state.syncEdits && hasEdits(state.syncEdits) ? state.syncEdits : null;
    const previousUrl = now.syncedAudioUrl;
    const fileUrl = !bank && file ? URL.createObjectURL(file) : null;
    updateJob(jobId, {
      ...state,
      projectHistory: target,
      targetSource: sourceAtStep(now.targetSource, (state.segments || []) as AudioSegment[], Boolean(epoch)),
      syncBank: bank,
      syncBankBlob: bank ? bankBlob : null,
      syncReport: bank && base ? (edits ? measureEdits(base, bank, edits) : base) : sameSync ? now.syncReport ?? null : null,
      ...(!bank && {
        // No bank: the dub is the voice changer's file, or there is no dub yet at that step.
        syncedBlob: file,
        syncedAudioUrl: fileUrl,
        syncedAudioBuffer: null,
        ...(!file && { syncedStems: null, syncMix: null }),
      }),
    });
    if (bank && base) {
      // Undo pressed again and again within one Sync is like any other edit; another Sync's dub is rendered at once.
      scheduleSyncEditRender(jobId, { bank, bankBlob, baseReport: base, edits, sourceDuration: sourceDurationOf(now), source: now.audioBuffer }, sameSync ? undefined : 0);
    } else {
      setSyncEditStatus(jobId, { state: 'ready' });
      if (fileUrl && file) {
        readStreamedAudioUrl(fileUrl)
          .then((buffer) => {
            if (syncedUrlOf(jobId) === fileUrl) updateJob(jobId, { syncedAudioBuffer: buffer });
          })
          .catch(console.warn);
      }
      if (previousUrl && previousUrl !== fileUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 5000);
    }
  };

  /** The open project's history as the Undo buttons and History lists show it. */
  const activeHistory = useMemo(
    () => (activeJob ? projectHistoryOf(activeJob) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeJob?.projectHistory, activeJob?.reviewHistory]
  );
  const activeJobIdForHistory = activeJob?.id;
  const activeHasDub = activeJob ? Boolean(syncIdOf(activeJob)) : false;
  const projectHistoryView = useMemo(
    () =>
      activeHistory && activeJobIdForHistory
        ? {
            entries: historyEntries(activeHistory),
            at: activeHistory.at,
            labels: historyLabels(activeHistory, undoFloor(activeHistory, Boolean(activeHasDub))),
            goTo: (index: number) => void goToHistoryStepRef.current(activeJobIdForHistory, index),
          }
        : undefined,
    [activeHistory, activeJobIdForHistory, activeHasDub]
  );

  // Undo from a callback made earlier still runs with what the app has now.
  const goToHistoryStepRef = useRef(goToHistoryStep);
  goToHistoryStepRef.current = goToHistoryStep;

  // Auto-fix after Sync: runs once the Sync that asked for it has put its dub in the project and let go.
  useEffect(() => {
    for (const [id, limits] of [...autoFixAfterSyncRef.current]) {
      const job = queue.find((j) => j.id === id);
      if (!job) {
        autoFixAfterSyncRef.current.delete(id);
        continue;
      }
      if (syncRunRef.current?.projectId === id || syncingJobId === id || !job.syncBank || !job.syncBaseReport || WORKING.has(job.status)) continue;
      autoFixAfterSyncRef.current.delete(id);
      startAutoFix(id, limits);
    }
    // startAutoFix reads the project from queueRef, as it is now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, syncingJobId]);

  // The user's end slide after Sync: over the one the original closes on, once the dub is in the project. A step of its own, to undo.
  const putEndSlideAfterSync = async (id: string) => {
    const now = () => queueRef.current.find((j) => j.id === id);
    const job = now();
    // Inside a nested timeline there is no end to put it on: Media has it, back in the one outside.
    if (job && outerOf(job)) return;
    const video = job && ((await getReviewVideo(id).catch(() => null)) ?? (job.file && isVideoFile(job.file) ? job.file : null));
    if (!job || !video) return;
    const made = await endSlideAfterDub(job, video, () => aspectOfJob(now() ?? job));
    // Another timeline was opened meanwhile, or this Sync undone (a step now would drop it from Redo): it is not the one it was made for.
    const then = now();
    if (!made || !then || then.videoTimelines?.current !== job.videoTimelines?.current || (then.syncEpoch ?? null) !== (job.syncEpoch ?? null) || (then.projectHistory && then.projectHistory.at < then.projectHistory.steps.length - 1)) return;
    // Worked out before the change goes in: one that cannot be made changes nothing.
    const put = made.put?.(then) ?? {};
    updateJobWith(id, () => ({ ...(made.found && { endingFound: made.found }), ...put }), { label: 'End slide' });
  };
  useEffect(() => {
    for (const id of [...endSlideAfterSyncRef.current]) {
      const job = queue.find((j) => j.id === id);
      if (job && (syncRunRef.current?.projectId === id || syncingJobId === id || !job.syncReport || WORKING.has(job.status))) continue;
      endSlideAfterSyncRef.current.delete(id);
      // The dub is made either way; Media › End slide says what was found and puts it on.
      if (job) void putEndSlideAfterSync(id).catch((err) => console.warn('The end slide could not be put on by itself:', err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, syncingJobId]);

  /*
   * Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y, undo and redo the project from
   * anywhere, as in DaVinci Resolve: Video edit's inspector, the Cast, a
   * slider, a page with no Undo button. A screen that does its own undo
   * (Review, Edit timing, a box being typed in) marks the key handled, so it
   * is only looked at once every other handler has had it. A window with an
   * undo of its own (data-own-undo) keeps the keys.
   */
  useEffect(() => {
    const NOT_TYPED = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      const el = e.target as HTMLElement | null;
      const typing =
        el &&
        (el.isContentEditable ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          (el.tagName === 'INPUT' && !NOT_TYPED.has((el as HTMLInputElement).type)));
      if (typing) return;
      const redo = key === 'y' || e.shiftKey;
      window.setTimeout(() => {
        if (e.defaultPrevented || document.querySelector('[data-own-undo]')) return;
        const id = activeJobIdRef.current;
        if (id) void goToHistoryStepRef.current(id, redo ? -2 : -1);
      }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Undo, Redo, or the script back where Review's undo stops, as one step that can be undone too. */
  const handleReviewHistory = useCallback(
    (action: 'undo' | 'redo' | 'base') => {
      if (!activeJob) return;
      if (action === 'undo') return void goToHistoryStepRef.current(activeJob.id, -1);
      if (action === 'redo') return void goToHistoryStepRef.current(activeJob.id, -2);
      const history = activeJob.reviewHistory;
      const label = reviewHistoryLabels(history).base;
      updateJobWith(
        activeJob.id,
        (job) => {
          const result = job.reviewHistory ? backToFirstStep(job.reviewHistory, job.segments) : null;
          if (!result) return {};
          return { segments: result.segments, reviewHistory: result.history, ...syncPendingAfter(job, result.segments) };
        },
        label ? { label: `Back to ${label}` } : {}
      );
    },
    [activeJob, updateJobWith]
  );

  /**
   * Puts a cut made on the transcript screen on the project. The cut as
   * transcribed is kept from the first change, for Reset; once the cut is
   * back to it, there is nothing to keep.
   */
  const handleApplyTranscriptSegments = useCallback(
    (segments: AudioSegment[], label?: string) => {
      if (!activeJob) return;
      const transcribed = activeJob.transcriptCuts ?? activeJob.segments;
      updateJob(
        activeJob.id,
        {
          segments,
          transcriptCuts: sameCuts(transcribed, segments) ? null : transcribed,
          ...syncPendingAfter(activeJob, segments),
        },
        label ? { label } : undefined
      );
    },
    [activeJob, updateJob]
  );

  /** The same, for the Export window, which saves it itself. */
  const makeTranscript = useCallback(
    async (format: TranscriptFormat): Promise<MadeFile> => {
      if (!activeJob) throw new Error('No project is open.');
      if (format === 'txt') return { blob: new Blob([transcriptParagraphs(activeJob.segments, loadPassagePause())], { type: 'text/plain;charset=utf-8' }), ext: '.txt' };
      if (format === 'json') return { blob: new Blob([exportProjectJson(activeJob, signoffsForJob(activeJob.id))], { type: 'application/json' }), ext: '.json' };
      const srt = transcriptSrt(activeJob.segments);
      if (srt.kind === 'blocked') throw new Error(`Fix the timing first: ${describeTimingProblem(srt.problems[0])}${srt.problems.length > 1 ? ` (and ${srt.problems.length - 1} more)` : ''}`);
      return { blob: new Blob([srt.content], { type: 'application/x-subrip;charset=utf-8' }), ext: '.srt' };
    },
    [activeJob]
  );

  /** Saves the open project's transcript as Dhvani JSON, paragraphs or subtitles. Never transcribes or translates. */
  const handleExportTranscript = useCallback(
    async (format: TranscriptFormat): Promise<TranscriptExportResult> => {
      const job = activeJob;
      if (!job) return { status: 'cancelled' };
      const name = projectName(job);
      let outcome;
      if (format === 'srt') {
        const srt = transcriptSrt(job.segments);
        if (srt.kind === 'blocked') return { status: 'blocked', problems: srt.problems };
        outcome = await saveFileAs(new Blob([srt.content], { type: 'application/x-subrip;charset=utf-8' }), transcriptFileName(name, '.srt'), {
          description: 'Subtitles',
          mime: 'application/x-subrip',
          extension: '.srt',
        });
      } else if (format === 'txt') {
        const text = transcriptParagraphs(job.segments, loadPassagePause());
        outcome = await saveFileAs(new Blob([text], { type: 'text/plain;charset=utf-8' }), transcriptFileName(name, '.txt'), {
          description: 'Text',
          mime: 'text/plain',
          extension: '.txt',
        });
      } else {
        const json = exportProjectJson(job, signoffsForJob(job.id));
        outcome = await saveFileAs(new Blob([json], { type: 'application/json' }), projectJsonFileName(name), {
          description: 'Dhvani JSON',
          mime: 'application/json',
          extension: '.json',
        });
      }
      return outcome.status === 'cancelled' ? outcome : { ...outcome, format };
    },
    [activeJob]
  );

  // Play Solo Original Audio for specific segment
  /*
   * Play one cue of the original and stop at its end. It switches to the
   * original so the playhead follows what is heard; the transport loop stops
   * it on the frame the cue ends.
   */
  const handlePlaySoloSegment = useCallback(
    (seg: AudioSegment) => {
      if (!sourceAudioRef.current) return;
      changeTrackMode('source', { seek: seg.startTime, play: true });
      stopAtRef.current = seg.endTime;
    },
    [changeTrackMode]
  );

  /** The dub to save: the synced dub, else a dub made before Dub and Sync were one step. */
  const masterDubFile = useCallback((job: BatchJob | null | undefined = activeJob): { file: Blob; name: string } | null => {
    if (!job) return null;
    const blob = playsSynced ? job.syncedBlob : job.synthesizedBlob;
    const buffer = playsSynced ? job.syncedAudioBuffer : job.synthAudioBuffer;
    const decoded = decodedBuffer(buffer);
    const file = blob || (decoded ? audioBufferToWav(decoded) : null);
    return file && { file, name: projectFileStem(job) };
  }, [activeJob, playsSynced]);
  const dubReadyRef = useRef(dubReady);
  dubReadyRef.current = dubReady;
  /** The same with every edit in it, for a file to save. */
  const readyDubFile = useCallback(
    async () => masterDubFile(activeJob && playsSynced ? await dubReadyRef.current(activeJob.id) : activeJob),
    [masterDubFile, activeJob, playsSynced]
  );

  /** The project's lead-in before a saved sound: its samples kept as they are when it is a WAV, else decoded and written as a float WAV. */
  const withLeadIn = useCallback(
    async (file: Blob): Promise<Blob> => {
      const lead = activeJob?.leadIn ?? 0;
      if (!(lead > 0)) return file;
      const exact = await wavWithSilenceBefore(file, lead);
      if (exact) return exact;
      const url = URL.createObjectURL(file);
      try {
        const whole = await decodeAudioBlobUrl(url);
        const pad = Math.round(lead * whole.sampleRate);
        const channels = Array.from({ length: whole.numberOfChannels }, (_, c) => {
          const out = new Float32Array(pad + whole.length);
          out.set(whole.getChannelData(c), pad);
          return out;
        });
        return floatWav(channels, whole.sampleRate);
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [activeJob?.leadIn]
  );

  /** Dub only part: the dub cut to the part's stretch, as a WAV; the dub as it is otherwise. Either after the lead-in. */
  const dubForDownload = useCallback(
    async (file: Blob): Promise<Blob> => {
      const part = activeJob?.dubPart;
      if (!part) return withLeadIn(file);
      const span = partSpan(activeJob.segments, part);
      const url = URL.createObjectURL(file);
      try {
        const whole = await decodeAudioBlobUrl(url);
        const a = Math.max(0, Math.floor(span.start * whole.sampleRate));
        const b = Math.min(whole.length, Math.max(a + 1, Math.ceil(span.end * whole.sampleRate)));
        const cut = new AudioBuffer({ length: b - a, numberOfChannels: whole.numberOfChannels, sampleRate: whole.sampleRate });
        for (let c = 0; c < whole.numberOfChannels; c++) cut.copyToChannel(whole.getChannelData(c).subarray(a, b), c);
        return withLeadIn(audioBufferToWav(cut));
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [activeJob, withLeadIn]
  );

  /** The dub as Sync made it, for the Export window and the button. */
  const makeMasterWav = useCallback(async (): Promise<MadeFile> => {
    const dub = await readyDubFile();
    if (!dub) throw new Error('The dub is not loaded yet.');
    const plain = !activeJob?.dubPart && !(activeJob?.leadIn && activeJob.leadIn > 0);
    // One voice: the dub is the archive's Voice1 (a dub of several voices is their mix, which the archive has no place for).
    const role: ArchiveRole | null = voiceCount(activeJob) === 1 && audioFileExtension(dub.file) === 'wav' ? 'voice1' : null;
    const blob = plain ? dub.file : await dubForDownload(dub.file);
    return { blob, ext: `.${audioFileExtension(blob)}`, role };
  }, [readyDubFile, dubForDownload, activeJob]);

  // Download Master Lossless WAV
  const handleDownloadMasterWav = useCallback(() => {
    if (!activeJob || !masterDubFile()) return;
    makeMasterWav()
      .then(async ({ blob, ext, role }) => {
        if (await saveToArchive(role, blob)) return;
        saveAudioFile(blob, `${projectFileStem(activeJob)}${ext}`);
      })
      .catch((err) => reportError(err, { title: 'Saving the dub failed', safe: 'The dub is unchanged.' }));
  }, [masterDubFile, makeMasterWav, activeJob]);

  /**
   * The dub with the tracks of outside audio mixed in, rendered now at
   * the dub's own rate as a 32-bit float WAV, so nothing clips and nothing is
   * turned down. The synced dub's own file stays the dub alone. As MP3, that
   * WAV is encoded at 320 kbps, its rate and channels kept.
   */
  const makeWithTracks = useCallback(async (format: 'wav' | 'mp3'): Promise<MadeFile> => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBaseReport || !job.syncAudioTracks?.length) throw new Error('There are no tracks to mix in.');
    const { blob } = await renderSyncEdits({
      bank: withSpeakerLevels(job.syncBank, job.syncSpeakerLevels),
      bankBlob: job.syncBankBlob,
      edits: job.syncEdits || null,
      report: job.syncBaseReport,
      sourceDuration: sourceDurationOf(job),
      source: job.audioBuffer,
      tracks: { tracks: job.syncAudioTracks, files: trackFiles, buffers: trackBuffersRef.current },
    });
    const led = await withLeadIn(blob);
    const file = format === 'mp3' && audioFileExtension(led) !== 'mp3' ? await apiPostBlobAudio('/audio/mp3', led) : led;
    return { blob: file, ext: format === 'mp3' ? '.mp3' : `.${audioFileExtension(file)}` };
  }, [activeJob, trackFiles, withLeadIn]);

  /**
   * Each track of outside audio alone (music, sounds), as long as the dub and
   * at the level set on its lane, for Video edit's MP4 to mix with the dub,
   * and the track it is of. None without tracks.
   */
  const renderTrackStems = useCallback(async (): Promise<import('./services/videoExport').TrackStem[]> => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBaseReport || !job.syncAudioTracks?.length) return [];
    const { stems } = await renderSyncEdits({
      bank: withSpeakerLevels(job.syncBank, job.syncSpeakerLevels),
      bankBlob: job.syncBankBlob,
      edits: job.syncEdits || null,
      report: job.syncBaseReport,
      sourceDuration: sourceDurationOf(job),
      source: job.audioBuffer,
      tracks: { tracks: job.syncAudioTracks, files: trackFiles, buffers: trackBuffersRef.current },
    });
    return stems.filter((stem) => isTrackLane(stem.speaker)).map((stem) => {
      const { id, bus, sound } = job.syncAudioTracks!.find((t) => t.id === trackOfLane(stem.speaker)) ?? { id: '' };
      return { blob: stem.blob, id, bus, sound };
    });
  }, [activeJob, trackFiles]);

  /** The dub as MP3. The dub stays WAV; only the saved copy is encoded. */
  const makeMasterMp3 = useCallback(async (): Promise<MadeFile> => {
    const dub = await readyDubFile();
    if (!dub) throw new Error('The dub is not loaded yet.');
    const file = await dubForDownload(dub.file);
    return { blob: audioFileExtension(file) === 'mp3' ? file : await apiPostBlobAudio('/audio/mp3', file), ext: '.mp3' };
  }, [readyDubFile, dubForDownload]);

  /** Gives one speaker a voice of their own; null hands them back to the main voice. */
  const handleCastChange = useCallback(
    (speaker: string, voiceId: string | null, forSadhguru = false) => {
      if (!activeJob) return;
      if (voiceId || forSadhguru) keepIfSadhguruRef.current(activeJob, voiceId ?? elVoiceId, forSadhguru);
      const cast = { ...(activeJob.cast || {}) };
      if (voiceId) cast[speaker] = { voiceId };
      else delete cast[speaker];
      // Handed back to the main voice by hand: no voice is picked for them before the dub.
      const { likeMain: _was, ...profile } = activeJob.speakerProfiles?.[speaker] || {};
      const speakerProfiles = { ...(activeJob.speakerProfiles || {}), [speaker]: voiceId ? profile : { ...profile, likeMain: true as const } };
      if (Object.keys(speakerProfiles[speaker]).length === 0) delete speakerProfiles[speaker];
      updateJob(activeJob.id, { cast, speakerProfiles });
    },
    [activeJob, updateJob, elVoiceId]
  );

  /**
   * One speaker's gender or own settings from the Cast. A value of undefined
   * hands that setting back to the main voice; null clears all their own
   * settings and keeps the gender.
   */
  const handleSpeakerProfileChange = useCallback(
    (speaker: string, patch: Partial<SpeakerProfile> | null) => {
      if (!activeJob) return;
      const was = activeJob.speakerProfiles?.[speaker] || {};
      const merged: SpeakerProfile = patch === null ? { gender: was.gender, likeMain: was.likeMain } : { ...was, ...patch };
      const clean = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined)) as SpeakerProfile;
      const speakerProfiles = { ...(activeJob.speakerProfiles || {}) };
      if (Object.keys(clean).length > 0) speakerProfiles[speaker] = clean;
      else delete speakerProfiles[speaker];
      updateJob(activeJob.id, { speakerProfiles });
    },
    [activeJob, updateJob]
  );

  /** A saved cast picked in the Cast: its voices and profiles on the speakers of the same name. */
  const handleApplySavedCast = useCallback(
    (next: { cast: BatchJob['cast']; speakerProfiles: BatchJob['speakerProfiles'] }) => {
      if (!activeJob) return;
      updateJob(activeJob.id, { cast: next.cast, speakerProfiles: next.speakerProfiles });
    },
    [activeJob, updateJob]
  );

  /** Renames a speaker on every cue they speak; renaming to a speaker who exists merges the two. */
  const handleRenameSpeaker = useCallback(
    (from: string, to: string) => {
      if (!activeJob || !to.trim() || from === to.trim()) return;
      // A new name only: the dub is voiced as the same person, so it is renamed too. A merge leaves it, so the merged lines show for a retake in the other voice.
      const merges = activeJob.segments.some((seg) => speakerNameOf(seg) === to.trim());
      updateJob(activeJob.id, {
        segments: renameSpeaker(activeJob.segments, from, to),
        cast: renameCast(activeJob.cast, from, to),
        speakerProfiles: renameCast(activeJob.speakerProfiles, from, to),
        ...(!merges && renameVoicedSpeaker(activeJob, from, to.trim())),
      });
    },
    [activeJob, updateJob]
  );

  /** One speaker's track of the dub. */
  const makeStem = useCallback(
    async (speaker: string): Promise<MadeFile> => {
      // The Sync step hands out the synced dub's stems; every other step the dub's.
      const stems = (activeJob && playsSynced ? (await dubReadyRef.current(activeJob.id)).syncedStems : activeJob?.dubStems) ?? [];
      const at = stems.findIndex((s) => s.speaker === speaker);
      if (at < 0) throw new Error(`${speaker} has no track of their own in this dub.`);
      // After the lead-in, so every stem lines up with the dub and the MP4.
      const blob = await withLeadIn(stems[at].blob);
      const ext = audioFileExtension(blob);
      // Each speaker's track is a voice of the archive, in the dub's order.
      return { blob, ext: `.${ext}`, role: ext === 'wav' ? `voice${at + 1}` : null };
    },
    [activeJob, playsSynced, withLeadIn]
  );

  /** Saves one speaker's track of the dub. */
  const handleDownloadStem = useCallback(
    (speaker: string) => {
      makeStem(speaker)
        .then(async ({ blob, ext, role }) => {
          if (await saveToArchive(role, blob)) return;
          saveAudioFile(blob, `${activeJob ? projectFileStem(activeJob) : 'Untitled dub'} - ${speaker.replace(/[^\p{L}\p{N}]+/gu, '_')}${ext}`);
        })
        .catch((err) => reportError(err, { title: 'Saving the stem failed', safe: 'The dub is unchanged.' }));
    },
    [activeJob, makeStem]
  );

  // Download SubRip (.SRT) Subtitles
  const handleDownloadMasterSrt = useCallback(() => {
    if (!activeJob) return;
    const srtOpts = srtOptionsFor(activeJob);
    // Dub only part: the subtitles of the cut video, on its own clock.
    const part = activeJob.dubPart;
    const srtContent = generateSrtContent(part ? shiftToPart(activeJob.segments, partSpan(activeJob.segments, part)) : activeJob.segments, srtOpts);
    const blob = new Blob([srtContent], { type: 'text/srt' });
    saveToArchive('subtitles', blob)
      .then((archived) => {
        if (archived) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${projectFileStem(activeJob)}.srt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      })
      .catch((err) => reportError(err, { title: 'Saving the subtitles failed', safe: 'The project is unchanged.' }));
  }, [activeJob]);

  /** The dub-language script in one of its text formats; the Word file is made on the Dub step. */
  const makeScript = useCallback(
    async (format: TargetScriptFormat, lines?: AudioSegment[]): Promise<MadeFile> => {
      if (!activeJob?.segments?.length) throw new Error('This project has no script yet.');
      const targetLang = activeJob.language || selectedLanguage || 'Target Language';
      const scriptContent = generateTargetLanguageScript(
        lines ?? activeJob.segments,
        targetLang,
        format,
        activeJob.file?.name ? `Dhvani Dub - ${activeJob.file.name}` : undefined,
        {
          sourceLanguage: activeJob.detectedLanguage || activeJob.sourceLanguage || undefined,
          fileName: activeJob.file?.name,
          audioDuration: activeJob.audioBuffer?.duration,
        }
      );
      const type = format === 'json' ? 'application/json' : format === 'csv' ? 'text/csv' : 'text/plain;charset=utf-8';
      return { blob: new Blob([scriptContent], { type }), ext: format === 'json' ? '.json' : format === 'csv' ? '.csv' : '.txt' };
    },
    [activeJob, selectedLanguage]
  );

  // Download Targeted Language Script
  const handleDownloadMasterScript = useCallback(
    (format: TargetScriptFormat = 'dialogue', lines?: AudioSegment[]) => {
      if (!activeJob?.segments?.length) return;
      makeScript(format, lines)
        .then(({ blob, ext }) => saveAudioFile(blob, `${projectFileStem(activeJob)} - script${format === 'json' ? '' : ` ${format}`}${ext}`))
        .catch((err) => reportError(err, { title: 'Saving the script failed', safe: 'The script is unchanged.' }));
    },
    [activeJob, makeScript]
  );

  // Projects: only deleting one, or clearing them all, removes a project's files.
  const handleSelectJob = useCallback(
    (id: string) => {
      // The one that is open already stays where it is.
      if (activeJobIdRef.current === id) return pauseAll();
      const place = places.current.get(id);
      setActiveJobId(id);
      // Shut with the project it was open on, not a moment later over the next one.
      setVideoEditStep(false);
      goingBackTo(place ? id : null);
      setComingBack(place ? { id, place } : null);
      pauseAll();
      seekAll(0);
    },
    [pauseAll, seekAll]
  );
  leaveProject.current = (to) => {
    const id = activeJobIdRef.current;
    if (!id || id === to) return;
    const time = getLiveTime() ?? currentTimeRef.current;
    places.current.set(id, { time, video: videoEditStep && activeStep === 3 });
    if (placedRef.current === id) keepLastPlace(id, time);
    if (to) setPreviousProject(id);
  };
  /** Takes a project out of the open ones, from the name's menu. */
  const handleCloseProject = useCallback((id: string) => {
    setOpenProjects((open) => open.filter((other) => other !== id));
    setPreviousProject((was) => (was === id ? null : was));
    places.current.delete(id);
    forgetPlace(id);
  }, []);
  /*
   * The playhead stays with its project (services/lastPlace.ts): kept as it is
   * moved or stopped, every few seconds while it plays, and as Dhvani closes.
   */
  const placedRef = useRef<string | null>(null);
  const keptAt = useRef(0);
  useEffect(() => {
    // Not before the project just opened is at its own place (the next effect).
    if (!activeJobId || placedRef.current !== activeJobId) return;
    if (isPlaying && Date.now() - keptAt.current < KEEP_MS) return;
    keptAt.current = Date.now();
    keepLastPlace(activeJobId, currentTime);
  }, [activeJobId, currentTime, isPlaying]);
  useEffect(() => {
    const leave = () => {
      const id = activeJobIdRef.current;
      if (id && placedRef.current === id) keepLastPlace(id, getLiveTime() ?? currentTimeRef.current);
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [getLiveTime]);
  // A project opened: its playhead where it was left, today or another day.
  useEffect(() => {
    placedRef.current = activeJobId;
    if (!activeJobId) return;
    return resumeAt(comingBack?.id === activeJobId ? comingBack.place.time : lastPlaceOf(activeJobId));
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId]);
  // And in Video edit when it was left there, once its video is read.
  useEffect(() => {
    if (!comingBack || comingBack.id !== activeJobId || !comingBack.place.video || activeStep !== 3 || videoEditLocked) return;
    // After the Dub step's own effects, which shut the editor on arriving.
    const timer = window.setTimeout(() => {
      setVideoEditStep(true);
      setComingBack(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [comingBack, activeJobId, activeStep, videoEditLocked]);
  /** What the name's menu says of an open project: what runs on it, else where it was left. */
  const projectState = useCallback(
    (id: string): ProjectState => {
      if (syncingJobId === id) {
        const share = syncProgress ? Math.min(0.98, syncFraction(syncProgress)) : null;
        return { text: share === null ? 'Dubbing' : `Dubbing, ${Math.round(share * 100)} %`, work: { share } };
      }
      if (id in transcriptions) return { text: 'Transcribing', work: { share: null } };
      if (id in translations) {
        const share = translationFraction(translations[id]);
        return { text: share === null ? 'Translating' : `Translating, ${Math.round(share * 100)} %`, work: { share } };
      }
      if (dubQueue.some((dub) => dub.jobId === id)) return { text: 'Waiting to dub' };
      if (doneWork.includes(id)) return { text: 'Dub ready', done: true };
      const place = places.current.get(id);
      const step = queueRef.current.find((j) => j.id === id)?.lastStep;
      const page = place?.video ? 'Video edit' : step === 3 ? (leftInAudioEdit(id) ? 'Audio edit' : 'Dub') : step === 2 ? 'Review' : 'Source & voice';
      const t = Math.max(0, Math.floor(place?.time ?? 0));
      return { text: t > 0 && page !== 'Source & voice' ? `${page}, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : page };
    },
    [syncingJobId, syncProgress, transcriptions, translations, dubQueue, doneWork]
  );
  // A dub that ended while another project was open: said in the menu until it is opened.
  const dubbedBefore = useRef<string | null>(null);
  useEffect(() => {
    const was = dubbedBefore.current;
    dubbedBefore.current = syncingJobId;
    if (!was || was === syncingJobId || was === activeJobIdRef.current) return;
    const job = queueRef.current.find((j) => j.id === was);
    if (job?.syncedAudioUrl && job.status !== ProcessingStatus.ERROR) setDoneWork((done) => withOpen(done, was));
  }, [syncingJobId]);

  const handleRenameJob = useCallback((id: string, name: string) => updateJob(id, { name }), [updateJob]);

  /**
   * Saves a project, with its media, edits and takes, as one .dhvani file to
   * open again later or elsewhere. `light`: without the original media, the
   * takes not playing and the undo history.
   */
  const makeProject = useCallback(async (id: string, light: boolean): Promise<MadeFile> => {
    // With its edits in the dub's file; one that could not be rendered goes with the edits still to render, and is when it is opened.
    const ready = await dubReadyRef.current(id).catch(() => null);
    const job = ready ?? queueRef.current.find((j) => j.id === id);
    if (!job) throw new Error('That project is not in Dhvani any more.');
    // The banks of earlier Syncs, so Undo can go back past them in the opened project too.
    const historyBanks = light ? [] : await getHistoryBanks(id).catch(() => []);
    // The review video goes with a full project, not a light one.
    const reviewVideo = light ? null : await getReviewVideo(id).catch(() => null);
    const blob = await exportProject(job, signoffsForJob(id), { light, historyBanks, reviewVideo });
    // The open project, whole: into its archive's Audio Project folder while the archive is on.
    return { blob, ext: '.dhvani', role: !light && id === activeJobIdRef.current ? 'project' : null };
  }, []);
  const handleExportProject = useCallback(async (id: string, { light = false }: { light?: boolean } = {}) => {
    const job = queueRef.current.find((j) => j.id === id);
    if (!job) return;
    try {
      const { blob, role } = await makeProject(id, light);
      if (await saveToArchive(role, blob)) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = projectFileName(light ? `${projectName(job)} (light)` : projectName(job));
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // A large file is still being written when click returns.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      reportError(err, { title: 'Exporting the project failed', safe: 'The project is unchanged.' });
    }
  }, [makeProject]);
  /** What the Export window's files are made by; it puts them where the export goes. */
  const fileMakers = useMemo<ExportMakers>(
    () => ({
      wav: makeMasterWav,
      mp3: makeMasterMp3,
      withTracks: makeWithTracks,
      stem: makeStem,
      script: makeScript,
      transcript: makeTranscript,
      project: (light) => makeProject(activeJobIdRef.current ?? '', light),
    }),
    [makeMasterWav, makeMasterMp3, makeWithTracks, makeStem, makeScript, makeTranscript, makeProject]
  );

  /* Archive (Mock A + C): the open project's archive for the exports, the window and its checklist. */
  const [archiveOpen, setArchiveOpen] = useState(false);
  /** The ClickUp task being opened (Mock B), from Upload's From ClickUp list. */
  const [clickupTask, setClickupTask] = useState<ClickupTask | null>(null);
  /** The ClickUp expert view (Mock A+C): table + task panel, opened from the From ClickUp list. */
  const [clickupExpertOpen, setClickupExpertOpen] = useState(false);
  useEffect(() => {
    const open = () => setClickupExpertOpen(true);
    window.addEventListener(OPEN_CLICKUP_EXPERT_EVENT, open);
    return () => window.removeEventListener(OPEN_CLICKUP_EXPERT_EVENT, open);
  }, []);
  useEffect(() => {
    const changed = (e: Event) => {
      const { jobId, clickup, patch } = (e as CustomEvent<{ jobId: string; clickup?: ProjectClickup; patch?: Partial<BatchJob> }>).detail;
      if (jobId) updateJob(jobId, { ...(clickup ? { clickup } : {}), ...(patch ?? {}) });
    };
    window.addEventListener(CLICKUP_CHANGED_EVENT, changed);
    return () => window.removeEventListener(CLICKUP_CHANGED_EVENT, changed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const open = () => setArchiveOpen(true);
    window.addEventListener(OPEN_ARCHIVE_EVENT, open);
    return () => window.removeEventListener(OPEN_ARCHIVE_EVENT, open);
  }, []);
  useEffect(() => {
    const id = activeJob?.id ?? null;
    setArchiveProject(id, activeJob?.archive, voiceCount(activeJob), (next) => {
      if (id) updateJob(id, { archive: next });
    });
  }, [activeJob, updateJob]);
  const archiveActions = useMemo((): ArchiveActions => {
    const job = activeJob;
    const stems = (playsSynced ? job?.syncedStems : job?.dubStems) ?? [];
    const hasDub = Boolean(masterDubFile());
    return {
      voice: (n: number) =>
        stems.length > 1 ? (stems[n - 1] ? () => handleDownloadStem(stems[n - 1].speaker) : null) : n === 1 && hasDub ? () => handleDownloadMasterWav() : null,
      voiceName: (n: number) => (stems.length > 1 ? stems[n - 1]?.speaker ?? null : null),
      subtitles: job?.segments?.length ? () => handleDownloadMasterSrt() : null,
      script: job?.segments?.length
        ? () =>
            saveScriptWord({
              segments: job.segments,
              sourceLanguage: job.detectedLanguage || job.sourceLanguage || '',
              targetLanguage: job.language || selectedLanguage,
              getSourceText: (seg) => seg.textSource || seg.originalText || '',
              getTargetText: (seg) => seg.textTarget || seg.targetText || '',
              title: job.file?.name,
              fileStem: projectFileStem(job),
            }).catch((err) => reportError(err, { title: 'Saving the script failed', safe: 'The project is unchanged.' }))
        : null,
      project: job ? () => handleExportProject(job.id) : null,
    };
  }, [activeJob, playsSynced, masterDubFile, handleDownloadStem, handleDownloadMasterWav, handleDownloadMasterSrt, handleExportProject, selectedLanguage]);

  /** Reads the media picked for a Dhvani JSON: its length, and the buffer the project plays. */
  const measureProjectMedia = useCallback(async (file: File) => {
    // A media picked before replaces one picked earlier, whose kept original goes.
    if (pickedMediaRef.current) closeOriginal(pickedMediaRef.current.analysis.buffer);
    const analysis = await loadOriginal(file);
    pickedMediaRef.current = { file, analysis };
    return analysis.buffer.duration;
  }, []);

  /** Makes the project from a Dhvani JSON and the media picked for it, and opens it on Review. */
  const openProjectJson = useCallback(
    async (file: File) => {
      const pending = pendingProjectJson;
      if (!pending) return;
      const analysis = pickedMediaRef.current?.file === file ? pickedMediaRef.current.analysis : await loadOriginal(file);
      const { project } = pending;
      // A light project: the project as it was, with the original picked again.
      const job = pending.job
        ? reviveSavedJob({ ...pending.job, id: pending.id, file, audioMetadata: analysis.metadata, audioBuffer: analysis.buffer })
        : reviveSavedJob({
            id: pending.id,
            createdAt: project.createdAt ?? Date.now(),
            updatedAt: Date.now(),
            file,
            status: ProcessingStatus.IDLE,
            script: '',
            language: selectedLanguage,
            manualDuration: '',
            expression: 'Warm, conversational studio tone',
            pronunciations: [],
            history: { past: [], future: [] },
            xmlOutput: '',
            validationResult: null,
            synthesizedAudioUrl: null,
            synthesizedBlob: null,
            srtUrl: null,
            srtBlob: null,
            synthAudioBuffer: null,
            errorMsg: null,
            ...project,
            audioMetadata: analysis.metadata,
            audioBuffer: analysis.buffer,
            segments: project.segments,
            lastStep: hasTranscript(project.segments) ? 2 : 1,
            scriptOrigin: pending.projectId || null,
            scriptBase: project.segments,
          });
      await saveJobToStorage(job);
      addSignoffs(pending.signoffs);
      pickedMediaRef.current = null;
      setPendingProjectJson(null);
      setQueue((prev) => [job, ...prev.filter((j) => j.id !== job.id)].sort(byNewest));
      // First: it notes where the project being left is.
      setActiveJobId(job.id);
      pauseAll();
      seekAll(0);
    },
    [pendingProjectJson, selectedLanguage, pauseAll, seekAll]
  );

  /**
   * A dub an AI app finished through Dhvani's MCP server becomes a project
   * here, beside the others (the one open stays open). Its .dhvani file is
   * written into the dub's folder too, for the AI app to hand over.
   */
  const handleAgentDubDone = useCallback(async (jobId: string): Promise<string | null> => {
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).substring(2, 9);
    const imported = await fetchAgentProject(jobId, id);
    if (!imported) return null;
    const job = reviveSavedJob(imported);
    await saveJobToStorage(job);
    // As its MP4 has it (server/lib/endSlideVideo.js).
    endSlideAfterSyncRef.current.add(id);
    setQueue((prev) => [job, ...prev.filter((j) => j.id !== id)].sort(byNewest));
    await markAgentImported(jobId, id).catch(console.warn);
    void exportProject(job, [], {})
      .then((blob) => saveAgentProjectFile(jobId, blob))
      .catch((err) => console.warn('The AI dub\'s project file could not be written beside its files:', err));
    return id;
  }, []);

  const handleOpenAgentProject = useCallback(
    (id: string) => {
      if (!queueRef.current.some((j) => j.id === id)) return;
      handleSelectJob(id);
    },
    [handleSelectJob]
  );

  /** A dub made by Dub many, opened: made a project here the first time, the same one after that. */
  const handleOpenBatchDub = useCallback(
    async (dub: BatchDub) => {
      try {
        let id = dub.projectId && queueRef.current.some((j) => j.id === dub.projectId) ? dub.projectId : null;
        if (!id) {
          const job = reviveSavedJob(await batchProject(dub.id));
          await saveJobToStorage(job);
          id = job.id;
          // As its MP4 has it (server/lib/endSlideVideo.js).
          endSlideAfterSyncRef.current.add(id);
          setQueue((prev) => [job, ...prev.filter((j) => j.id !== job.id)].sort(byNewest));
          await batchProjectOpened(dub.id, job.id);
        }
        closeBatchWindow();
        handleSelectJob(id);
      } catch (err) {
        reportError(err, { title: 'The dub could not be opened', safe: 'Its files are in its folder, and your projects are unchanged.' });
      }
    },
    [handleSelectJob]
  );

  /** Opens a .dhvani file as a new project, beside the ones here, and switches to it. */
  const handleImportProject = useCallback(
    async (file: File) => {
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : Math.random().toString(36).substring(2, 9);
      try {
        if (await isProjectJson(file)) {
          // No media inside: the user picks the original before the project is made.
          const { project, signoffs, sourceMedia, projectId } = readProjectJson(await file.text(), id);
          const read = { id, fileName: file.name, project, signoffs, sourceMedia, projectId };
          // A newer script for a project opened from this one's file goes on it (Update script), the open one first.
          const jobs = queueRef.current;
          const target = projectId
            ? (jobs.find((j) => j.id === activeJobId && j.scriptOrigin === projectId) ?? jobs.find((j) => j.scriptOrigin === projectId))
            : undefined;
          if (target) setPendingScriptUpdate({ ...read, jobId: target.id });
          else setPendingProjectJson(read);
          return;
        }
        const { job: imported, signoffs, needsMedia, historyBanks, reviewVideo } = await importProject(file, id);
        for (const bank of historyBanks) await saveHistoryBank(id, bank).catch(console.warn);
        if (reviewVideo) await saveReviewVideo(id, reviewVideo).catch(console.warn);
        if (needsMedia) {
          // Light export: the user picks the original before the project is made.
          setPendingProjectJson({ id, fileName: file.name, project: imported, job: imported, signoffs, sourceMedia: needsMedia, projectId: '' });
          return;
        }
        const job = reviveSavedJob(imported);
        await saveJobToStorage(job);
        addSignoffs(signoffs);
        setQueue((prev) => [job, ...prev.filter((j) => j.id !== id)].sort(byNewest));
        // First: it notes where the project being left is.
        setActiveJobId(id);
        pauseAll();
        seekAll(0);
      } catch (err) {
        reportError(err, { title: 'Opening the project failed', safe: 'Your other projects are unchanged.' });
      }
    },
    [activeJobId, pauseAll, seekAll]
  );

  /** What Update script would do to its project, for the panel to show before anything changes. */
  const scriptUpdatePreview = useMemo((): ScriptUpdatePreview | null => {
    const p = pendingScriptUpdate;
    const job = p && queue.find((j) => j.id === p.jobId);
    if (!p || !job) return null;
    const incoming = p.project.segments || [];
    const update = mergeScriptUpdate(job.segments, job.scriptBase, incoming);
    const lookup = new Map([...job.segments, ...incoming].map((s) => [String(s.id), s]));
    const cues = (ids: string[]) => ids.map((id) => lookup.get(id)).filter((s): s is AudioSegment => !!s);
    const pendingNow = job.syncPendingLines?.length ?? 0;
    const pendingAfter = syncPendingAfter(job, update.segments).syncPendingLines?.length ?? pendingNow;
    const here = job.audioMetadata?.duration || job.audioBuffer?.duration || 0;
    const timedOn = p.sourceMedia.duration || 0;
    return {
      fileName: p.fileName,
      projectName: projectName(job),
      changed: update.changed.length,
      added: update.added.length,
      removed: update.removed.length,
      keptHere: update.keptHere.length,
      conflicts: cues(update.conflicts),
      notApplied: cues(update.notApplied),
      linesToVoice: pendingAfter - pendingNow,
      hasDub: !!job.syncReport,
      noBase: update.noBase,
      transcribedAgain: looksTranscribedAgain(update, incoming.length),
      lengthOff: here && timedOn && Math.abs(here - timedOn) > 0.5 ? { here, script: timedOn } : null,
      problem: scriptUpdateProblem(job, p.project),
    };
  }, [pendingScriptUpdate, queue]);

  /**
   * Puts a newer script on the project being dubbed, as one step Undo can take
   * back. The cues it changed are left for the next Sync; nothing is voiced.
   */
  const applyScriptUpdate = useCallback(() => {
    const p = pendingScriptUpdate;
    if (!p) return;
    updateJobWith(p.jobId, (job) => {
      const { project } = p;
      const update = mergeScriptUpdate(job.segments, job.scriptBase, project.segments);
      const step = recordReviewStep(job.reviewHistory, job.segments, update.segments, { label: 'Update script' });
      const fields: Partial<BatchJob> = {};
      for (const key of SCRIPT_FIELDS) if (project[key] !== undefined) Object.assign(fields, { [key]: project[key] });
      return {
        ...fields,
        segments: step.segments,
        reviewHistory: step.history,
        script: step.segments.map((s) => s.textTarget || s.targetText || '').filter(Boolean).join(' '),
        untranslatedCueIds: project.untranslatedCueIds ?? null,
        scriptOrigin: p.projectId || job.scriptOrigin || null,
        scriptBase: project.segments,
        ...syncPendingAfter(job, step.segments),
      };
    });
    setActiveJobId(p.jobId);
    setPendingScriptUpdate(null);
  }, [pendingScriptUpdate, updateJobWith]);

  const handleRemoveJobFromQueue = useCallback(
    async (id: string) => {
      await deleteJobFromStorage(id);
      played.forget(id);
      forgetLastPlace(id);
      // Its dub waiting its turn comes out of the line; one running stops, with nothing left to save to.
      setDubQueue((waiting) => waiting.filter((dub) => dub.jobId !== id));
      const run = syncRunRef.current;
      if (run?.projectId === id) {
        if (run.readJobId) cancelDub(run.readJobId).catch(() => {});
        cancelSync(run.jobId)
          .catch(() => {})
          .finally(() => run.controller.abort());
      }
      if (activeJobId === id) {
        pauseAll();
        seekAll(0);
      }
      setQueue((prev) => {
        const next = prev.filter((j) => j.id !== id);
        if (activeJobId === id) {
          setActiveJobId(next.length > 0 ? next[0].id : null);
        }
        return next;
      });
    },
    [activeJobId, pauseAll, seekAll]
  );

  const handleClearAllQueue = useCallback(async () => {
    const gone = queueRef.current.map((job) => job.id);
    gone.forEach((id) => played.forget(id));
    await clearAllJobsFromStorage();
    setDubQueue([]);
    const run = syncRunRef.current;
    if (run) {
      if (run.readJobId) cancelDub(run.readJobId).catch(() => {});
      cancelSync(run.jobId)
        .catch(() => {})
        .finally(() => run.controller.abort());
    }
    setQueue([]);
    setActiveJobId(null);
    // After it: leaving the open one notes its place.
    gone.forEach((id) => forgetLastPlace(id));
    pauseAll();
    seekAll(0);
  }, [pauseAll, seekAll]);

  const handleAddFilesToQueue = useCallback(
    async (files: FileList | File[]) => {
      const fileList = Array.from(files);
      if (fileList.length === 0) return;

      const newJobs: BatchJob[] = [];

      for (const file of fileList) {
        const newJob: BatchJob = {
          id: Math.random().toString(36).substring(2, 9),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          file,
          status: ProcessingStatus.IDLE,
          script: '',
          language: selectedLanguage,
          manualDuration: '',
          expression: 'Warm, conversational studio tone',
          pronunciations: [],
          history: { past: [], future: [] },
          audioMetadata: null,
          audioBuffer: null,
          segments: [],
          xmlOutput: '',
          validationResult: null,
          synthesizedAudioUrl: null,
          synthesizedBlob: null,
          srtUrl: null,
          srtBlob: null,
          synthAudioBuffer: null,
          errorMsg: null,
          memory: { off: [] },
        };

        try {
          const { metadata, buffer, segments } = await loadOriginal(file);
          newJob.audioMetadata = metadata;
          newJob.audioBuffer = buffer;
          newJob.segments = segments;
        } catch (e) {
          console.warn('Audio analysis notice for queued file:', e);
          if (isOriginalNeedsStep(e)) reportError(e, { title: `The sound of ${file.name} could not be opened`, safe: ORIGINAL_SAFE });
        }

        await saveJobToStorage(newJob);
        newJobs.push(newJob);
      }

      setQueue((prev) => [...newJobs, ...prev]);

      if (!activeJobId && newJobs.length > 0) {
        setActiveJobId(newJobs[0].id);
      }
      return newJobs;
    },
    [selectedLanguage, activeJobId]
  );

  /*
   * AI apps working inside this window (Mock A + C, 2026-12-14): each command
   * the MCP server sends is done here with the app's own code, so a change is
   * one undo step, saved and on screen like a change made by hand. Lines an AI
   * app changed are marked in Review until they are undone.
   */
  const [aiMarks, setAiMarks] = useState<Record<string, Record<string, { before: string; client: string }>>>({});
  const activeAiMarks = useMemo<AiMarks>(() => {
    const marks = activeJob ? aiMarks[activeJob.id] : undefined;
    const shown: AiMarks = new Map();
    if (!marks || !activeJob) return shown;
    for (const seg of activeJob.segments || []) {
      const mark = marks[String(seg.id)];
      if (mark && (seg.textTarget ?? seg.targetText ?? '') !== mark.before) shown.set(String(seg.id), mark);
    }
    return shown;
  }, [aiMarks, activeJob]);

  /*
   * A command can outlive the render it started in (it opens a project, then
   * acts on it): what it calls and reads after waiting comes from here, set
   * afresh on every render, so it always works on the project now open.
   */
  const aiLive = {
    activeId: activeJob?.id ?? null,
    elVoiceId,
    // The bank the handlers below see: once it is the queue's, a change just made has reached them.
    activeBankId: activeJob?.syncBank?.bankId ?? null,
    transcriptions,
    syncGuard,
    dubQueue,
    syncTakesBusy,
    dubMatchLoudness,
    handleSyncDub,
    runSyncDub,
    currentDubVoice,
    handleVoiceSyncTakes,
    handleImportTrackAudio,
    handleSyncEditsChange,
    handleVideoInsertsChange,
    handleSpeakerLevelChange,
    handleTargetSourceChange,
    handleTranslateTranscript,
    handleRetranslateWithPrompt,
    handleUseSyncTake,
  };
  const aiLiveRef = useRef(aiLive);
  aiLiveRef.current = aiLive;
  /** The same for services/agentMore.ts; set below, where its handlers are. */
  const aiMoreLiveRef = useRef<AiMoreLive | null>(null);
  /** Long work an AI app started (dub, retake, script, MP4), by project: how it went, for project_status. */
  const aiTasksRef = useRef<Record<string, { kind: string; state: 'running' | 'done' | 'failed'; startedAt: number; result?: unknown; error?: string }>>({});
  /** Music an AI app brought with a file, kept until the project has a dub to lay it under. */
  const aiPendingMusicRef = useRef<Record<string, File>>({});
  const runAiTask = (jobId: string, kind: string, work: () => Promise<unknown>) => {
    const now = aiTasksRef.current[jobId];
    if (now?.state === 'running') throw new Error(`This project is still busy with ${now.kind}. Ask dhvani_app_project_status until it is done.`);
    const task = { kind, state: 'running' as const, startedAt: Date.now() };
    aiTasksRef.current[jobId] = task;
    aiWork.taskStarted(jobId, kind);
    void work().then(
      (result) => {
        if (aiTasksRef.current[jobId] !== task) return;
        aiTasksRef.current[jobId] = { ...task, state: 'done', result };
        aiWork.taskEnded(jobId, { result });
      },
      (err) => {
        if (aiTasksRef.current[jobId] !== task) return;
        const error = err instanceof Error ? err.message : String(err);
        // What there is to say of work that failed (what it cost, which lines and why).
        const result = (err as { result?: unknown } | null)?.result;
        aiTasksRef.current[jobId] = { ...task, state: 'failed', error, ...(result !== undefined && { result }) };
        aiWork.taskEnded(jobId, { error });
      }
    );
  };

  const waitFor = async (ready: () => boolean, ms = 3000) => {
    const until = Date.now() + ms;
    while (!ready() && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
    return ready();
  };

  /**
   * Before a dub is voiced: the voices the user keeps are put on whoever has
   * none, Sadhguru's in place of another of his that nobody picked here, and
   * those in Memory by a speaker's name. Nothing else is picked for the user:
   * `waiting` says who still has no voice, and the dub must not start before
   * they do. `did` is what was put on, in words, or null.
   */
  const castBeforeDub = async (jobId: string): Promise<{ did: string | null; waiting: string[] }> => {
    const job = queueRef.current.find((j) => j.id === jobId);
    if (!job || job.segments.length === 0) return { did: null, waiting: [] };
    const language = job.language || selectedLanguage;
    const mainId = aiLiveRef.current.elVoiceId;
    const options = { language, engine: activeVoiceEngine, remembered: memoryRef.current.voicesFor(language) };
    const his = sadhguruVoiceKept(availableVoices, options);
    // Opened a moment ago: the project's own voice may not be the main voice yet.
    const own = job.mainVoicePicked ?? job.mainVoiceAuto;
    const ownMain = own && own !== mainId && availableVoices.some((v) => v.voice_id === own && engineOfVoice(v.voice_id) === activeVoiceEngine) ? own : null;
    const need = needVoices(job, { mainVoice: availableVoices.find((v) => v.voice_id === (ownMain ?? mainId)), language, his });
    const newMain = (need.lead && his?.voice_id) || ownMain;
    const plan = autoCastPlan(need.waiting.map((name) => ({ name })), availableVoices, { ...options, onlyKept: true });
    const kept = need.waiting.filter((name) => plan.voices[name]);
    if (kept.length > 0) {
      updateJobWith(
        jobId,
        (now) => ({ cast: { ...(now.cast || {}), ...Object.fromEntries(kept.map((name) => [name, { voiceId: plan.voices[name], auto: language }])) } }),
        { label: 'Voices from Memory for the dub', key: `cast-${Date.now()}` }
      );
    }
    if (newMain && newMain !== mainId) handleElVoiceIdChange(newMain);
    if (newMain && !job.mainVoicePicked) updateJob(jobId, { mainVoiceAuto: newMain });
    // The dub reads both from the next render.
    await waitFor(() => {
      const now = queueRef.current.find((j) => j.id === jobId);
      return (!newMain || aiLiveRef.current.elVoiceId === newMain) && kept.every((name) => now?.cast?.[name]?.voiceId === plan.voices[name]);
    });
    const voiceName = (id: string) => availableVoices.find((v) => v.voice_id === id)?.name ?? 'a voice';
    const did = [
      ...(newMain && newMain !== mainId ? [`Main voice: ${voiceName(newMain)}`] : []),
      ...kept.map((name) => `${name}: ${voiceName(plan.voices[name])}`),
    ].join(' · ');
    return { did: did || null, waiting: need.waiting.filter((name) => !plan.voices[name]) };
  };

  /** How long Video edit's timeline is for clips and V1's cuts: the video's (the source's) length, as Video edit and the DaVinci export take it. */
  /** As long as Video edit has it: V1's pieces may end after the video itself does. */
  const videoLimitOf = (job: BatchJob) => Math.max(
    runsEnd(job.videoRuns ?? []),
    videoTimelineEnd(job.videoInserts ?? [], job.audioBuffer?.duration || job.audioMetadata?.duration || job.syncReport?.duration || 0),
    audioTimelineEnd(job.syncEdits, job.syncAudioTracks, Object.fromEntries((job.syncAudioFiles ?? []).map(file => [file.id, file])))
  );
  const projectFor = (projectId: unknown): BatchJob => {
    const id = typeof projectId === 'string' && projectId ? projectId : activeJobIdRef.current;
    const job = id ? queueRef.current.find((j) => j.id === id) : undefined;
    if (!job) throw new Error(id ? `There is no project ${id} in Dhvani. dhvani_app_projects lists them.` : 'No project is open in Dhvani. Open one with dhvani_app_open_project.');
    return job;
  };

  const summaryOf = (given: BatchJob) => {
    const job = queueRef.current.find((j) => j.id === given.id) ?? given;
    const live = aiLiveRef.current;
    const dubbing = syncRunRef.current?.projectId === job.id || live.dubQueue.some((d) => d.jobId === job.id) || job.status === ProcessingStatus.SYNTHESIZING_AUDIO;
    const task = aiTasksRef.current[job.id];
    return {
      ...projectSummary(job, { open: job.id === activeJobIdRef.current, transcribing: job.id in live.transcriptions ? live.transcriptions[job.id] || 'working' : null }),
      dubbing,
      dubVersion: job.syncEpoch ?? null,
      waitingForUser: live.syncGuard?.jobId === job.id ? 'Dhvani asks the user in the app whether to keep their hand edits before Sync again.' : null,
      retaking: live.syncTakesBusy?.jobId === job.id,
      voices: Object.fromEntries(Object.entries(job.cast || {}).map(([speaker, v]) => [speaker, v.voiceId])),
      hasVideo: Boolean(job.file?.type?.startsWith('video/')) || aiHasVideoRef.current.has(job.id),
      music: backgroundOf(job) ? 'on the background track' : aiPendingMusicRef.current[job.id] ? 'waiting for the dub (dhvani_app_add_music)' : null,
      texts: (job.videoTexts || []).map((t) => ({ id: t.id, text: t.text, start: t.start, end: t.end })),
      captionFont: job.captionStyle?.font ?? DEFAULT_CAPTION_STYLE.font,
      ...(task ? { task: { kind: task.kind, state: task.state, ...(task.error ? { error: task.error } : {}), ...(task.result !== undefined ? { result: task.result } : {}) } } : {}),
    };
  };
  /** Projects given a picture-only video by an AI app (kept apart from the project, in its own store). */
  const aiHasVideoRef = useRef(new Set<string>());

  /** The units of the last Sync holding these line numbers. */
  const unitsForLines = (job: BatchJob, lines: unknown) => {
    const base = job.syncBaseReport;
    if (!job.syncBank || !base) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
    const wanted = (Array.isArray(lines) ? lines : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= job.segments.length);
    if (!wanted.length) throw new Error('Give the line numbers to retake, as dhvani_app_read_lines numbers them.');
    const ids = new Set(wanted.map((n) => String(job.segments[n - 1].id)));
    return base.units.filter((u) => u.cueIds.some((id) => ids.has(String(id))));
  };

  /** Opens a project on screen, as a click on it in Your projects does, and waits until it is. */
  const openForAi = async (job: BatchJob) => {
    if (activeJobIdRef.current !== job.id) handleSelectJob(job.id);
    await waitFor(() => activeJobIdRef.current === job.id);
  };

  /*
   * The render queue (pack 3, 2026-12-17): Render all makes each waiting video in turn, as an AI app's
   * export does: the project opens on its Dub page, Video edit's Export makes the file with the item's
   * settings and answers here. Stop ends the one being made; the rest keep waiting.
   */
  // The queue is a page of the Export window, or the whole of it when no dub is on screen.
  const renderQueueOpen = useExportView().opened.includes('queue');
  useEffect(() => {
    window.addEventListener('dhvani:open-render-queue', openRenderQueue);
    return () => window.removeEventListener('dhvani:open-render-queue', openRenderQueue);
  }, []);
  const queueStopRef = useRef(false);
  const runRenderQueue = async () => {
    if (isQueueRunning()) return;
    queueStopRef.current = false;
    setQueueRunning(true);
    try {
      for (;;) {
        if (queueStopRef.current) break;
        const next = queueItems().find((i) => i.state === 'waiting');
        if (!next) break;
        updateQueueItem(next.id, { state: 'running', phase: undefined, share: 0, error: undefined });
        try {
          const job = queueRef.current.find((j) => j.id === next.jobId);
          if (!job) throw new Error('That project is not in Dhvani any more.');
          if (!job.syncedBlob || !job.syncBank) throw new Error('This project has no dub yet: Sync it first.');
          const hasPicture = Boolean(job.file?.type?.startsWith('video/')) || Boolean(await getReviewVideo(job.id).catch(() => null));
          if (!hasPicture) throw new Error('This project has no video to make the file from.');
          await openForAi(job);
          await waitFor(() => aiLiveRef.current.activeId === job.id);
          await dubReady(job.id);
          handleStepChange(3);
          const requestId = `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          const answer = waitAiExport(requestId);
          window.setTimeout(
            () =>
              window.dispatchEvent(
                new CustomEvent('dhvani:ai-export-mp4', {
                  detail: { requestId, jobId: job.id, name: next.name, folder: next.folder, quality: next.settings.quality, settings: next.settings, autoDialogue: next.autoDialogue, queueItemId: next.id },
                })
              ),
            400
          );
          const made = (await answer) as { path?: string; bytes?: number } | null;
          updateQueueItem(next.id, { state: 'done', path: made?.path, bytes: made?.bytes, phase: undefined, share: undefined });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const stopped = queueStopRef.current || /stopped the MP4|closed the Export window/.test(message);
          updateQueueItem(next.id, { state: stopped ? 'stopped' : 'failed', error: stopped ? undefined : message, phase: undefined, share: undefined });
          if (stopped) break;
        }
      }
    } finally {
      setQueueRunning(false);
    }
  };
  const stopRenderQueue = () => {
    queueStopRef.current = true;
    window.dispatchEvent(new CustomEvent('dhvani:queue-stop'));
  };

  /** The user pressed Pause: a call that changes something waits, for as long as the AI app waits for an answer. */
  const untilGoingOn = async () => {
    const until = Date.now() + 90_000;
    while (aiWork.get().paused && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 200));
    if (aiWork.get().stopped) throw new Error(AI_STOPPED);
    if (aiWork.get().paused) throw new Error('The user paused you in Dhvani. Nothing was changed by this call: wait a while, then make the same call again.');
  };

  /**
   * A call as the user sees it (Mock A, 2026-12-25): what it does shows while
   * it runs, every change it makes is told apart (updateJobWith), and the AI
   * app hears what the user changed or skipped meanwhile.
   */
  const runAiTracked = async (command: BridgeCommand): Promise<unknown> => {
    const { tool, client } = command;
    const args = (command.args ?? {}) as Record<string, unknown>;
    if (tool === 'list_projects' || tool === 'glossary') return runAiCommand(command);
    // A file being opened has no project yet.
    const job = tool === 'import_media' || tool === 'import_link' || tool === 'new_project' ? undefined : queueRef.current.find((j) => j.id === (typeof args.projectId === 'string' && args.projectId ? args.projectId : activeJobIdRef.current));
    const id = job?.id ?? '';
    const name = job ? projectFileStem(job) : 'Dhvani';
    if (tool === 'plan' || tool === 'ask' || tool === 'ask_state') {
      const { id: projectId } = projectFor(args.projectId);
      if (tool === 'ask_state') return aiWork.answerTo(projectId, String(args.askId ?? ''));
      aiWork.begin(projectId, name, client, null);
      if (tool === 'ask') {
        const { id: askId } = aiWork.ask(projectId, { text: args.question, choices: args.choices, at: args.at ?? lineSpanOf(projectId, args)?.start });
        return { askId, state: 'waiting' };
      }
      return planForAi(projectId, args);
    }
    const changing = changesProject(tool, args);
    if (changing) await untilGoingOn();
    if (tool === 'project_status') {
      const status = await runAiCommand(command);
      return withUserDid(id, status);
    }
    aiWork.begin(id, name, client, changing ? doingOf(tool, args) : null, changing ? null : doingOf(tool, args, false));
    try {
      const result = await runAiCommand(command);
      if (tool === 'dub_sync') aiWork.taskStarted(id, 'Dub & sync');
      if (tool === 'transcribe') aiWork.taskStarted(id, 'transcribing');
      aiWork.end(id);
      return withUserDid(id, result);
    } catch (err) {
      aiWork.end(id, changing ? doingOf(tool, args) : null);
      throw err;
    }
  };
  /** What the user changed while the AI app worked, with its next answer, so it leaves that alone. */
  const withUserDid = (projectId: string, result: unknown) => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
    const did = aiWork.takeUserDid(projectId);
    return did.length ? { ...result, userChanged: did, userChangedNote: 'The user changed or put these back by hand while you worked. Leave them as they are unless they ask.' } : result;
  };
  /** Where line `n` is on the timeline: its place in the dub, or in the original before there is one. */
  const lineSpanOf = (projectId: string, { line: n, dubLine }: { line?: unknown; dubLine?: unknown }) => {
    const job = queueRef.current.find((j) => j.id === projectId);
    const said = typeof dubLine === 'number' ? job?.syncBaseReport?.units[dubLine - 1] : undefined;
    if (job && said) return spanOfLine(job, said.key);
    const seg = typeof n === 'number' ? job?.segments[n - 1] : undefined;
    if (!job || !seg) return null;
    const unit = job.syncBaseReport?.units.find((u) => u.cueIds.some((c) => String(c) === String(seg.id)));
    return (unit && spanOfLine(job, unit.key)) || { start: seg.startTime, end: seg.endTime };
  };
  const planForAi = (projectId: string, args: Record<string, unknown>) => {
    const told = (more: object) => {
      const skipped = aiWork.stepsOf(projectId).filter((s) => s.state === 'skipped').map((s) => s.step);
      return withUserDid(projectId, { steps: aiWork.stepsOf(projectId), ...(skipped.length && { skippedByUser: skipped, skipNote: 'The user took these steps out: do not do them.' }), ...more });
    };
    switch (args.action) {
      case 'now': {
        const step = aiWork.step(projectId, Number(args.step), args.why);
        return told(step.state === 'skipped' ? { skip: true, note: `The user took step ${step.id} out. Go on to the next one.` } : { note: 'Shown to the user. Do it now.' });
      }
      case 'done':
        aiWork.finish(projectId, args.summary);
        return told({ note: 'The user can look through every change, put any one back, and press Keep.' });
      case 'read':
        return told({});
      default:
        aiWork.plan(projectId, args.goal, args.steps, (step) => lineSpanOf(projectId, step));
        return told({ note: 'Shown on the timeline; the user can take a step out before you reach it. Before each step call action now with its number.' });
    }
  };

  /**
   * An AI app's changes put back (or done again), those alone, in one step of
   * the history: one the user changed since stays as it is. Returns how many.
   */
  const putBackAi = (projectId: string, ids: string[], to: 'before' | 'after' = 'before'): number => {
    const job = queueRef.current.find((j) => j.id === projectId);
    const work = aiWork.get().works[projectId];
    if (!job || !work) return 0;
    if (syncRunRef.current?.projectId === projectId || aiLiveRef.current.syncTakesBusy?.jobId === projectId || WORKING.has(job.status)) {
      reportError(new Error('A dub or a retake is running on this project. Put it back when that is done.'), { title: 'Not put back yet', safe: 'Nothing was changed.' });
      return 0;
    }
    const chosen = work.changes.filter((c) => ids.includes(c.id));
    const { updates, dub, done } = putBack(job, chosen, to);
    if (done.length === 0) return 0;
    if (updates.segments && !updates.syncPendingLines) Object.assign(updates, syncPendingAfter(job, updates.segments));
    const next = { ...job, ...updates };
    if (dub && next.syncBank && next.syncBaseReport) updates.syncReport = measureEdits(next.syncBaseReport, next.syncBank, next.syncEdits);
    const what = done.length === 1 ? done[0].title : `${done.length} changes`;
    updateJob(projectId, updates, { label: `${what} ${to === 'before' ? 'put back' : 'done again'}`, key: `put-back-${Date.now()}` });
    if (dub && next.syncBank && next.syncBaseReport) {
      scheduleSyncEditRender(projectId, { bank: next.syncBank, bankBlob: job.syncBankBlob, baseReport: next.syncBaseReport, edits: next.syncEdits ?? null, sourceDuration: sourceDurationOf(job), source: job.audioBuffer }, 0);
    }
    return done.length;
  };
  const showAiChange = (projectId: string, change: AiChange) => {
    handleOpenAgentProject(projectId);
    if (!change.cueId) return;
    handleStepChange(2);
    window.setTimeout(() => document.getElementById(`cue-card-${change.cueId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
  };
  const aiActionsRef = useRef<AiWorkActions>({ putBack: putBackAi, show: showAiChange });
  aiActionsRef.current = { putBack: putBackAi, show: showAiChange };
  const aiActions = useMemo<AiWorkActions>(() => ({ putBack: (...a) => aiActionsRef.current.putBack(...a), show: (...a) => aiActionsRef.current.show(...a) }), []);

  // A dub or a transcription an AI app started runs on after its call: how far it is, and when it is over.
  useEffect(() => {
    for (const { projectId, task } of Object.values(aiWork.get().works)) {
      if (task?.state !== 'running') continue;
      if (task.kind === 'Dub & sync') {
        if (syncingJobId === projectId) aiWork.taskShare(projectId, syncProgress ? syncFraction(syncProgress) : null);
        else if (!dubQueue.some((d) => d.jobId === projectId) && syncGuard?.jobId !== projectId) aiWork.taskEnded(projectId);
      } else if (task.kind === 'transcribing' && !(projectId in transcriptions) && hasTranscript(queueRef.current.find((j) => j.id === projectId)?.segments || [])) aiWork.taskEnded(projectId);
    }
  }, [syncingJobId, syncProgress, dubQueue, syncGuard, transcriptions]);

  /** A motion title an AI app gave, put on the words and beats it names, and in words what it names that is not heard. */
  const heardForAi = async (job: BatchJob, item: TextItem): Promise<{ item: TextItem; missing: string[] }> => {
    if (!item.comp || !followsSound(item.comp)) return { item, missing: [] };
    const { hearComp, soundOfJob } = await import('./services/agentSound');
    const { comp, missing } = hearComp(item.comp, item.start, item.end - item.start, soundOfJob(job, trackBuffersRef.current));
    return { item: { ...item, comp }, missing };
  };

  const runAiCommand = async ({ tool, args, client }: BridgeCommand): Promise<unknown> => {
    // Auto-fix at work after a Sync: its lines are about to change, so a command waits to see them as they will be.
    if (tool !== 'list_projects' && tool !== 'project_status') await autoFixSettled();
    switch (tool) {
      case 'list_projects':
        return { projects: queueRef.current.map(summaryOf) };
      case 'project_status':
        return summaryOf(projectFor(args.projectId));
      case 'open_project': {
        const job = projectFor(args.projectId);
        await openForAi(job);
        return summaryOf(job);
      }
      case 'read_lines': {
        const job = projectFor(args.projectId);
        return linesOf(job, Number(args.from) || 1, Number(args.to) || undefined);
      }
      case 'edit_lines': {
        const job = projectFor(args.projectId);
        if (WORKING.has(job.status) || job.id in transcriptions) throw new Error(`${job.name || job.file?.name} is busy (a transcription or dub is running). Try again when it is done.`);
        if (!job.segments?.length) throw new Error('This project has no lines yet. Transcribe it first.');
        let undoKey: string | null = null;
        const { segments, changes, skipped } = applyLineEdits(job.segments, (Array.isArray(args.edits) ? args.edits : []) as LineEdit[], busyCueIds());
        if (changes.length) {
          const label = `${client}: ${changes.length === 1 ? `line ${changes[0].line}` : `${changes.length} lines`}`;
          undoKey = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          // One call is one undo step, whatever else is happening.
          updateJobWith(
            job.id,
            (current) => {
              const made = current.segments === job.segments ? { segments, changes } : applyLineEdits(current.segments, args.edits as LineEdit[], busyCueIds());
              // The first words on a waiting transcript make it a project with a script, in the same step.
              const check = withMovedWords(current.scriptCheck, current.segments, made.segments, current.language || selectedLanguage);
              return { ...withReviewStep(current, made.segments), ...scriptFromLineEdits(current, made.segments, made.changes), ...(check !== current.scriptCheck && { scriptCheck: check }) };
            },
            { label, key: undoKey }
          );
          setAiMarks((all) => {
            const marks = { ...all[job.id] };
            for (const change of changes) if (change.before !== change.after) marks[change.id] = marks[change.id] ?? { before: change.before, client };
            return { ...all, [job.id]: marks };
          });
        }
        return {
          projectId: job.id,
          projectName: job.name || job.file?.name || 'the project',
          undoKey,
          changed: changes.map(({ line, id, before, after, speakerBefore, speakerAfter }) => ({ line, id, before, after, ...(speakerAfter ? { speakerBefore, speakerAfter } : {}) })),
          skipped,
          ...(scriptFromLineEdits(job, segments, changes) && { linesWithoutDubWords: linesWithoutDub(segments) }),
          note: changes.length
            ? 'Changed in Dhvani; the user can undo it there. The dub audio of these lines is not voiced again: a line already dubbed needs a Retake or Dub & sync in the app.'
            : 'Nothing was changed.',
        };
      }
      case 'import_media': {
        const media = args.media as { token: string; name: string; size: number } | undefined;
        if (!media?.token) throw new Error('No file was offered to open.');
        const blob = await apiGetAudio(`/agent/app/media/${encodeURIComponent(media.token)}`);
        const file = new File([blob], media.name, { type: blob.type || '' });
        const fetchOffered = async (offer: { token: string; name: string }) => {
          const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offer.token)}`);
          return new File([data], offer.name, { type: data.type || '' });
        };
        // A picture-only video and a music bed may come with the sound to dub (separate stems).
        const video = args.video ? await fetchOffered(args.video as { token: string; name: string }) : null;
        const music = args.music ? await fetchOffered(args.music as { token: string; name: string }) : null;
        const wasOpen = activeJobIdRef.current;
        const [job] = (await handleAddFilesToQueue([file])) || [];
        if (!job) throw new Error('Dhvani could not open that file.');
        const language = typeof args.dubLanguage === 'string' ? args.dubLanguage.trim() : '';
        updateJob(job.id, { agent: { client, jobId: 'import' }, ...(language ? { language, ...newStyle(language) } : {}) });
        if (video) {
          await saveReviewVideo(job.id, video);
          aiHasVideoRef.current.add(job.id);
          // The video box reads its store when a project opens: open it after the video is in.
          if (!wasOpen) setActiveJobId(null);
          await waitFor(() => activeJobIdRef.current !== job.id, 1000);
        }
        if (music) aiPendingMusicRef.current[job.id] = music;
        await openForAi(job);
        return {
          ...summaryOf(job),
          next: 'Opened in Dhvani. dhvani_app_transcribe makes its transcript.' + (music ? ' The music goes under the dub with dhvani_app_add_music once it is dubbed.' : ''),
        };
      }
      case 'new_project': {
        // The empty video the backend made for it, opened as any file is and set to Edit only: there is nothing to dub.
        const media = args.media as { token: string; name: string } | undefined;
        if (!media?.token) throw new Error('No empty video was made to open.');
        const blob = await apiGetAudio(`/agent/app/media/${encodeURIComponent(media.token)}`);
        const [job] = (await handleAddFilesToQueue([new File([blob], media.name, { type: 'video/mp4' })])) || [];
        if (!job) throw new Error('Dhvani could not open the empty video.');
        updateJob(job.id, { agent: { client, jobId: 'import' } });
        await openForAi(job);
        const now = () => queueRef.current.find((j) => j.id === job.id) ?? job;
        await waitFor(() => (now().audioMetadata?.duration ?? 0) > 0, 15_000);
        const problem = startEditOnly(now());
        if (problem) throw new Error(problem);
        return {
          ...summaryOf(now()),
          editOnly: true,
          width: args.width,
          height: args.height,
          seconds: args.seconds,
          next: 'An empty project, open in Video edit. dhvani_app_add_comp puts motion on it (w and h as here), dhvani_app_add_clip videos, pictures and sound; look with dhvani_app_frames; dhvani_app_export_video makes the MP4.',
        };
      }
      case 'comp_picture': {
        const offered = args.file as { token: string; name: string } | undefined;
        if (!offered) throw new Error('Give the file of the picture.');
        return pictureForAi(offered, args);
      }
      case 'transcribe': {
        const job = projectFor(args.projectId);
        if (job.id in transcriptions) return { ...summaryOf(job), note: 'Already transcribing.' };
        if (hasTranscript(job.segments || [])) throw new Error('This project already has a transcript; transcribing again would replace it, so it is left alone. The user can do it in the app.');
        if (!job.file) throw new Error('This project has no media to transcribe.');
        await openForAi(job);
        await waitFor(() => activeJobIdRef.current === job.id);
        // The next render hands the transcribe its project.
        await new Promise((resolve) => setTimeout(resolve, 100));
        void handleAutoTranscribeRef.current();
        return { ...summaryOf(job), transcribing: true, next: 'Started. Ask dhvani_app_project_status until transcribing is false, then read the lines.' };
      }
      case 'set_voices': {
        const job = projectFor(args.projectId);
        const given = (args.voices && typeof args.voices === 'object' ? args.voices : {}) as Record<string, unknown>;
        const speakers = new Set(job.segments.map((s) => s.speaker).filter(Boolean));
        const unknown = Object.keys(given).filter((s) => !speakers.has(s));
        if (unknown.length) throw new Error(`No speaker ${unknown.join(', ')} in this project. Its speakers: ${[...speakers].join(', ') || 'none yet'}.`);
        const cast = Object.fromEntries(Object.entries(given).filter(([, id]) => typeof id === 'string' && id.trim()).map(([speaker, id]) => [speaker, { voiceId: String(id).trim() }]));
        if (!Object.keys(cast).length) throw new Error('Give a voice id for at least one speaker.');
        updateJobWith(job.id, (j) => ({ cast: { ...(j.cast || {}), ...cast } }), { label: `${client}: voices`, key: `ai-voices-${Date.now()}` });
        // The user's pick, told to the AI app.
        for (const [speaker, { voiceId }] of Object.entries(cast)) keepIfSadhguruRef.current(job, voiceId, isSadhguruName(speaker));
        return { ...summaryOf(job), note: 'Voices set. dhvani_app_dub_sync voices the lines with them.' };
      }
      case 'mark_pauses': {
        const job = projectFor(args.projectId);
        if (!hasTranscript(job.segments || [])) throw new Error('This project has no transcript yet. Run dhvani_app_transcribe first.');
        if (job.targetSource === 'pending' || !job.segments.some((seg) => (seg.textTarget ?? seg.targetText ?? '').trim()))
          throw new Error('This project has no dub script yet: translate it in the app or use dhvani_app_paste_script first.');
        // What a Flow translation left out was read twice and stays out; the user can still ask on a line.
        const asked = job.segments.filter((seg) => needsPauseMarks(seg) && !pausesLeftOutOf(seg));
        const leftOut = job.segments.filter((seg) => pausesLeftOutOf(seg)).length;
        if (!asked.length) return { ...summaryOf(job), marked: 0, note: leftOut ? `No line has a pause to mark. The translation left the pauses of ${leftOut} line(s) out: no place in them keeps the thought whole.` : 'No line has a pause to mark.' };
        runAiTask(job.id, 'marking pauses', async () => {
          const { marked, missed } = await requestPauseMarks(asked, job.language || selectedLanguage, { retryMissed: true });
          updateJobWith(
            job.id,
            (j) => {
              const next = withPauseMarks(j.segments, marked);
              return next ? withReviewStep(j, next) : {};
            },
            { label: `${client}: pause marks`, key: `ai-pauses-${Date.now()}` }
          );
          return { marked: marked.length, missed: missed.length, note: 'Pause marks (‖) are on the dub lines; Sync cuts the dub there.' };
        });
        return { ...summaryOf(job), next: `Marking pauses in ${asked.length} line(s). Ask dhvani_app_project_status until task.state is done.` };
      }
      case 'check_script': {
        const job = projectFor(args.projectId);
        const language = job.language || selectedLanguage;
        const checkable = checkableLines(job.segments || []);
        if (!checkable.length) throw new Error('This project has no lines with both the original and the dub words yet.');
        const read = checkedLines(job.scriptCheck, job.segments, language);
        const numbers = Array.isArray(args.lines) ? new Set(args.lines.map(Number)) : null;
        const openNow = (j: BatchJob) => {
          const done = checkedLines(j.scriptCheck, j.segments, language);
          return scriptCheckForAi(j, allFindings(j.scriptCheck, j.segments, language, { maxCps: loadQaConfig().maxCps }), checkableLines(j.segments).filter((seg) => !done.has(String(seg.id))).length, Number(args.limit) || undefined);
        };
        const nowOf = () => queueRef.current.find((j) => j.id === job.id) ?? job;
        // Only what is known already: free.
        if (args.read === false) return openNow(job);
        const ids = new Set(
          checkable.filter((seg) => (numbers ? numbers.has(job.segments.indexOf(seg) + 1) : args.again === true || !read.has(String(seg.id)))).map((seg) => String(seg.id))
        );
        if (numbers && !ids.size) throw new Error('None of those lines has both the original and the dub words. Give line numbers as dhvani_app_read_lines numbers them.');
        if (!ids.size) return { ...openNow(job), note: 'Every line was checked already as it is now. again: true reads them once more.' };
        runAiTask(job.id, 'checking meaning and flow', async () => {
          const { lines, unread } = await runScriptCheck(job.segments, ids, {
            language,
            sourceLanguage: job.detectedLanguage || job.sourceLanguage || '',
            keep: chosenWords(getGlossaryTerms(), language),
            from: job.scriptCheck,
            genderOf: (seg) => job.speakerProfiles?.[seg.speaker || '']?.gender,
            onPart: (check) =>
              updateJobWith(job.id, (j) => {
                // What the user said is right while this ran stays.
                const right = new Set((j.scriptCheck?.findings ?? []).filter((f) => f.dismissed).map((f) => f.id));
                return { scriptCheck: { ...check, pausesRight: j.scriptCheck?.language === language ? j.scriptCheck.pausesRight : check.pausesRight, findings: check.findings.map((f) => (right.has(f.id) ? { ...f, dismissed: true } : f)) } };
              }),
          });
          await new Promise((resolve) => setTimeout(resolve, 100));
          return { read: lines - unread, ...(unread > 0 && { notRead: unread }), ...openNow(nowOf()) };
        });
        return { ...summaryOf(job), next: `Reading ${ids.size} line(s) against the original. Ask dhvani_app_project_status until task.state is done; what was found is in task.result.` };
      }
      case 'paste_script': {
        const job = projectFor(args.projectId);
        const raw = typeof args.script === 'string' ? args.script : '';
        if (!raw.trim()) throw new Error('Give the proofread script text.');
        if (!job.segments?.length || !hasTranscript(job.segments)) throw new Error('This project has no transcript to place the script on. Transcribe it first.');
        if (syncRunRef.current?.projectId === job.id) throw new Error('A dub is running on this project; wait until it is done.');
        const { text } = cleanPastedScript(raw);
        runAiTask(job.id, 'placing the script', async () => {
          const { cues, unresolved, coverage } = await alignCustomScriptWithGemini(job.segments, text, job.language || selectedLanguage);
          if (!cues.length) throw new Error('The script could not be placed on the lines.');
          const byId = new Map(cues.map((c) => [String(c.id), c.targetText]));
          await openForAi(job);
          await waitFor(() => aiLiveRef.current.activeId === job.id);
          updateJobWith(job.id, (j) =>
            withReviewStep(j, j.segments.map((seg) => (byId.has(String(seg.id)) ? { ...seg, textTarget: byId.get(String(seg.id)) as string, targetText: byId.get(String(seg.id)) as string } : seg))),
            { label: `${client}: script`, key: `ai-script-${Date.now()}` }
          );
          aiLiveRef.current.handleTargetSourceChange('custom');
          const flagged = cues.filter((c) => c.flag || c.fit === 'none').map((c) => job.segments.findIndex((s) => String(s.id) === String(c.id)) + 1);
          return { placed: cues.length, flaggedLines: flagged, unresolved: unresolved.length, coverage };
        });
        return { ...summaryOf(job), next: 'Placing the script on the lines. Ask dhvani_app_project_status until task.state is done, then read the lines.' };
      }
      case 'dub_sync': {
        const job = projectFor(args.projectId);
        if (!hasTranscript(job.segments || [])) throw new Error('This project has no transcript yet. Run dhvani_app_transcribe first.');
        if (job.targetSource === 'pending' || !job.segments.some((seg) => (seg.textTarget ?? seg.targetText ?? '').trim()))
          throw new Error('This project has no dub script yet: translate it in the app or use dhvani_app_paste_script first.');
        if (syncRunRef.current?.projectId === job.id || aiLiveRef.current.dubQueue.some((d) => d.jobId === job.id)) return { ...summaryOf(job), note: 'Already dubbing.' };
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        // As Dub & sync in the app: the voices the user keeps are put on, and it does not start while anyone has none.
        const { did: voicesPicked, waiting } = await castBeforeDub(job.id);
        if (waiting.length) {
          throw new Error(
            `Dub & sync has not started: no voice is picked for ${waiting.join(', ')}. Ask the user which voice each should have (dhvani_voices lists them) and set them with dhvani_app_set_voices, or ask them to press Auto cast in Dhvani; then dub. Never pick one yourself.`
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
        const live = aiLiveRef.current;
        const before = job.syncEpoch ?? null;
        live.handleSyncDub({ ...readOptions(job.syncOptions), matchLoudness: live.dubMatchLoudness });
        await waitFor(() => syncRunRef.current?.projectId === job.id || aiLiveRef.current.dubQueue.some((d) => d.jobId === job.id) || aiLiveRef.current.syncGuard?.jobId === job.id, 2000);
        const now = summaryOf(job);
        if (now.waitingForUser) return { ...now, dubVersionBefore: before, note: 'The user has hand edits; Dhvani asks them in the app first. Tell the user, then follow dhvani_app_project_status.' };
        if (!now.dubbing) throw new Error('Dub & sync did not start. Check the voices (dhvani_app_set_voices) and the keys in Dhvani.');
        const checkedNow = checkedLines(job.scriptCheck, job.segments, job.language || selectedLanguage);
        const meaning = uncheckedNote(checkableLines(job.segments).filter((seg) => !checkedNow.has(String(seg.id))).length);
        return { ...now, ...(voicesPicked && { voicesPicked }), ...(meaning && { meaning }), dubVersionBefore: before, next: 'Dubbing. Ask dhvani_app_project_status every 20-60 s until dubbing is false; a new dubVersion means it worked, the same one means it failed (the app shows why).' };
      }
      case 'retake_lines': {
        const job = projectFor(args.projectId);
        const units = unitsForLines(job, args.lines);
        if (!units.length) throw new Error('Those lines are not in the dub.');
        // Lines given to a new speaker are read in that speaker's voice: one must be picked first.
        const asked = new Set(units.map((u) => u.key));
        const voiceless = [
          ...new Set(
            speakerChangedLines(job.segments, job.syncBank, job.syncBaseReport)
              .filter((c) => asked.has(c.key) && c.to && !canVoiceAs(c.to, job.cast, job.syncBank))
              .map((c) => c.to as string)
          ),
        ];
        if (voiceless.length) throw new Error(`${voiceless.join(', ')} ${voiceless.length === 1 ? 'has' : 'have'} no voice yet: ask the user for one, then dhvani_app_set_voices, then retake.`);
        const direction = (['same', 'faster', 'slower', 'calmer', 'energy'] as const).find((d) => d === args.direction) ?? 'same';
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const pushed: Pushed = new Map();
        runAiTask(job.id, 'retaking lines', () => holdingRender(job.id, async () => {
          // As Auto retake waits between takes: no take in flight, and the handlers see the project as the queue
          // has it. Without this the second line met the first one's busy flag and was skipped, and the count
          // was read before the new take reached the queue.
          const settled = () => {
            const now = queueRef.current.find((j) => j.id === job.id);
            const live = aiLiveRef.current;
            return !live.syncTakesBusy && live.activeId === job.id && live.activeBankId === (now?.syncBank?.bankId ?? null);
          };
          const takesOfKey = (key: string) => queueRef.current.find((j) => j.id === job.id)?.syncTakes?.[key]?.takes.length ?? 0;
          const placesNow = () => {
            const j = queueRef.current.find((q) => q.id === job.id);
            return j?.syncBank && j.syncBaseReport ? { bank: j.syncBank, report: j.syncBaseReport, edits: j.syncEdits ?? {}, sourceSeconds: sourceDurationOf(j) } : null;
          };
          const placesWere = placesNow();
          const taken = new Set(units.map((u) => u.key));
          pushedRef.current = { jobId: job.id, retaken: taken, pushed };
          const done: string[] = [];
          const skipped: string[] = [];
          for (const asked of units) {
            await waitFor(settled, 15000);
            if (aiLiveRef.current.activeId !== job.id) break;
            // The unit as the project has it now (its words may have changed since the call came in).
            const unit = queueRef.current.find((j) => j.id === job.id)?.syncBaseReport?.units.find((u) => u.key === asked.key) ?? asked;
            const takesBefore = takesOfKey(unit.key);
            takePlacedRef.current = null;
            await aiLiveRef.current.handleVoiceSyncTakes(unit, { direction, count: 1 }, { use: true });
            await waitFor(() => settled() && takesOfKey(unit.key) > takesBefore, 15000);
            if (takesOfKey(unit.key) > takesBefore) done.push(unit.key);
            else skipped.push(unit.key);
            // Its place and its room come after the voice: the next take, and where the others are now, wait for them.
            const placing = takePlacedRef.current as { key: string; done: Promise<void> } | null;
            takePlacedRef.current = null;
            if (placing?.key === unit.key) {
              await placing.done;
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
          }
          if (pushedRef.current?.pushed === pushed) pushedRef.current = null;
          const lineNumbers = (keys: string[]) =>
            keys.flatMap((key) => {
              const cueIds = units.find((u) => u.key === key)?.cueIds ?? [];
              return job.segments.flatMap((seg, i) => (cueIds.some((id) => String(id) === String(seg.id)) ? [i + 1] : []));
            });
          // The other lines a longer take pushed aside: back where they were when asked, and named either way.
          const places = placesNow();
          let others: { moved?: { line: number; from: number; to: number }[]; backInPlace?: number[]; placesNote?: string } = {};
          if (placesWere && places && pushed.size) {
            const put = putOthersBack(placesWere, places, taken, pushed);
            const locked = queueRef.current.find((j) => j.id === job.id)?.syncLockedLanes?.includes(DUB_LOCK);
            if (args.keepPlaces !== true || locked || aiLiveRef.current.activeId !== job.id) {
              const notPushed = places.report.units.map((u) => u.key).filter((key) => !pushed.has(key));
              others = { moved: movedLines(placesWere, places, new Set([...taken, ...notPushed])), ...(args.keepPlaces === true && { placesNote: locked ? 'The dub is locked in the app, so they were left there.' : 'Another project was opened meanwhile, so they were left there.' }) };
            } else {
              if (put.back.length) aiLiveRef.current.handleSyncEditsChange(put.edits, `${client}: the other lines back in place`);
              others = { backInPlace: put.back, moved: put.moved };
            }
          }
          return {
            ...others,
            ...(others.moved?.length ? { movedNote: 'The other lines that moved, in seconds, numbered as dhvani_app_dub_lines has them (its move {line, to} puts one back).' } : {}),
            retaken: done.length,
            of: units.length,
            ...(skipped.length ? { notRetakenLines: lineNumbers(skipped) } : {}),
            note: skipped.length
              ? 'Some lines were not retaken (nothing was voiced for them): a line whose cues changed since the dub, or that is now said by more than one speaker, waits for Dub & sync. The app shows why.'
              : 'Each new take is in the dub.',
          };
        }).finally(() => {
          if (pushedRef.current?.pushed === pushed) pushedRef.current = null;
        }));
        return { ...summaryOf(job), next: `Retaking ${units.length} line(s). Ask dhvani_app_project_status until task.state is done.` };
      }
      case 'add_video': {
        const job = projectFor(args.projectId);
        const offered = args.video as { token: string; name: string } | undefined;
        if (!offered) throw new Error('Give the video file (filePath).');
        const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
        await saveReviewVideo(job.id, new File([data], offered.name, { type: data.type || 'video/mp4' }));
        aiHasVideoRef.current.add(job.id);
        // The video box reads its store when a project opens: open it again.
        setActiveJobId(null);
        await waitFor(() => activeJobIdRef.current === null, 1000);
        await openForAi(job);
        return { ...summaryOf(job), note: 'The video is the project\'s picture: shown in Review and Video edit, and used by the MP4. Its own sound is not used.' };
      }
      case 'add_music': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('Music goes under the dub: run dhvani_app_dub_sync first.');
        if (backgroundOf(job)) throw new Error('This project already has a background track. The user can change it in Audio edit.');
        const offered = args.music as { token: string; name: string } | undefined;
        let music = aiPendingMusicRef.current[job.id] ?? null;
        if (offered) {
          const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
          music = new File([data], offered.name, { type: data.type || '' });
        }
        if (!music) throw new Error('Give the music file (filePath).');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        await new Promise((resolve) => setTimeout(resolve, 100));
        const [info] = await aiLiveRef.current.handleImportTrackAudio([music]);
        if (!info) throw new Error('Dhvani could not read that music file.');
        await new Promise((resolve) => setTimeout(resolve, 100));
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        const kept = keepBackground(now.syncEdits, now.syncAudioTracks, info);
        aiLiveRef.current.handleSyncEditsChange(kept.edits, `${client}: music`, kept.tracks);
        delete aiPendingMusicRef.current[job.id];
        return { ...summaryOf(job), note: 'The music is on the background track under the dub, from the start at 0 dB. Its level is set in Audio edit.' };
      }
      case 'video_timeline':
        return videoState(projectFor(args.projectId));
      case 'edit_video_timeline': {
        const job = projectFor(args.projectId);
        if (WORKING.has(job.status) || syncRunRef.current?.projectId === job.id || job.id in transcriptions)
          throw new Error('Wait for the project to finish processing.');
        const edit = args.change as TimelineChange;
        const asked = edit.insert as (TimelineChange['insert'] & { made?: string; p?: unknown }) | undefined;
        const patch = timelinePatch(job, asked?.transition === 'made' ? { ...edit, insert: { ...asked, join: await joinForAi(asked.made, asked.p) } } : edit);
        const undoKey = `ai-video-${crypto.randomUUID()}`;
        updateJobWith(job.id, () => patch, { label: `${client}: video timeline`, key: undoKey });
        return { ...videoState({ ...job, ...patch }), undoKey };
      }
      case 'set_caption_style': {
        const job = projectFor(args.projectId);
        let patch = (args.style && typeof args.style === 'object' ? args.style : {}) as Record<string, unknown>;
        if (asksForIcon(patch)) patch = withAgentIcon(patch, await loadIcons());
        const style = changeCaptionStyle(normalizeCaptionStyle(job.captionStyle ?? DEFAULT_CAPTION_STYLE), patch);
        updateJobWith(job.id, () => ({ captionStyle: style }), { label: `${client}: caption look`, key: `ai-captions-${Date.now()}` });
        return {
          captionStyle: style,
          ...(style.font && !fontInstalled(style.font) ? { warning: `${style.font} is not installed on this computer, so captions fall back to Nirmala UI or Noto until it is.` } : {}),
          fonts: CAPTION_FONTS,
        };
      }
      case 'add_text': {
        const job = projectFor(args.projectId);
        const total = job.audioMetadata?.duration ?? job.segments.at(-1)?.endTime ?? 60;
        const start = Math.max(0, Number(args.start) || 0);
        const base = newAgentText(
          {
            start,
            text: typeof args.text === 'string' ? args.text : undefined,
            sub: typeof args.sub === 'string' ? args.sub : undefined,
            template: typeof args.template === 'string' ? args.template : undefined,
            preset: typeof args.preset === 'string' ? args.preset : undefined,
            behindPreset: typeof args.behindPreset === 'string' ? args.behindPreset : undefined,
          },
          total,
          await aspectOfJob(job)
        );
        // The plain fields, then any finer look (`look`: what dhvani_app_edit_text takes), over the start it was given.
        const plain: Record<string, unknown> = {};
        for (const k of ['end', 'x', 'y', 'size', 'font', 'color', 'bold'] as const) if (args[k] !== undefined && args[k] !== null) plain[k] = args[k];
        if (typeof plain.end === 'number') plain.end = Math.max(start + 0.2, plain.end);
        let look = args.look && typeof args.look === 'object' ? (args.look as Record<string, unknown>) : {};
        if (asksForIcon(look)) look = withAgentIcon(look, await loadIcons());
        // An icon in place of words: plain white in the middle unless the look says otherwise.
        if (look.icon) {
          look = { text: (look.icon as { name: string }).name, effect: 'plain', color: '#ffffff', size: 12, y: 0.5, ...plain, ...look };
        }
        const { item: given, ignored } = changeText(base, { ...plain, ...look });
        const made = args.fitPicture === true && given.comp ? laidItem(given, await aspectOfJob(job)) : given;
        const { item: clean, missing } = await heardForAi(job, made);
        updateJobWith(job.id, (j) => ({ videoTexts: [...(j.videoTexts || []), clean] }), { label: `${client}: text`, key: `ai-text-${Date.now()}` });
        return {
          added: textSaid(clean),
          ...(missing.length ? { missing } : {}),
          ...(ignored.length ? { ignored, hint: 'These were not values the app takes; dhvani_app_text_options lists them.' } : {}),
          note: 'On the picture in Video edit and in the MP4. dhvani_app_edit_text changes it.',
        };
      }
      case 'edit_text': {
        const job = projectFor(args.projectId);
        const id = String(args.textId || '');
        const was = (job.videoTexts || []).find((t) => t.id === id);
        if (!was) throw new Error(`No text ${id}; dhvani_app_project_status lists them.`);
        let change = args.change && typeof args.change === 'object' ? (args.change as Record<string, unknown>) : {};
        // Nothing to change: the text as it is (dhvani_app_edit_comp reads its comp so).
        if (!Object.keys(change).length) return { text: textSaid(was), note: 'Nothing changed: change holds the fields to set.' };
        if (asksForIcon(change)) change = withAgentIcon(change, await loadIcons());
        const { stick, ...plain } = change;
        const { item: given, ignored } = changeText(was, plain);
        const { item: changed, missing } = await heardForAi(job, given);
        // Stuck to a thing in the picture, or let go: the thing is found here, as the Inspector's button does.
        const item = !stick
          ? stick === null ? stickText(changed, undefined, changed.start) : changed
          : await (async () => {
              const ask = readStick(stick);
              const video = (await getReviewVideo(job.id).catch(() => null)) ?? (job.file?.type?.startsWith('video/') ? job.file : null);
              if (!video) throw new Error('This project has no video to follow a thing in.');
              return stickTextTo(job, video as File, videoLimitOf(job), changed, ask);
            })();
        updateJobWith(job.id, (j) => ({ videoTexts: (j.videoTexts || []).map((t) => (t.id === id ? item : t)).sort((a, b) => a.start - b.start) }), {
          label: `${client}: text changed`,
          key: `ai-text-${Date.now()}`,
        });
        return { text: textSaid(item), ...(missing.length ? { missing } : {}), ...(ignored.length ? { ignored, hint: 'These were not values the app takes; dhvani_app_text_options lists them.' } : {}) };
      }
      case 'kinetic_text': {
        const job = projectFor(args.projectId);
        const lines = (Array.isArray(args.lines) ? args.lines : []) as KineticLine[];
        if (!lines.length) throw new Error('Give lines: the words said, with their start and end.');
        const prefix = `kin${Date.now().toString(36)}`;
        const made = kineticTexts(lines, {
          style: typeof args.style === 'string' ? args.style : undefined,
          ...(typeof args.y === 'number' ? { y: args.y } : {}),
          ...(typeof args.size === 'number' ? { size: args.size } : {}),
          behind: args.behind === true,
          idPrefix: prefix,
        });
        if (!made.length) throw new Error('No words to show: every line was empty or had no length.');
        updateJobWith(
          job.id,
          (j) => ({ videoTexts: [...(j.videoTexts || []).filter((t) => !(args.replace === true && t.kinetic)), ...made].sort((a, b) => a.start - b.start) }),
          { label: `${client}: kinetic text`, key: `ai-text-${Date.now()}` }
        );
        return {
          added: made.map((t) => ({ id: t.id, start: t.start, end: t.end, text: t.text })),
          note: 'Each block is a text on the K lanes: its words come in as said (words[i].at), pushed back by keys. dhvani_app_edit_text changes any of them.',
        };
      }
      case 'text_options':
        if (args.list === 'icons') return iconOptions(await loadIcons(), typeof args.search === 'string' ? args.search : undefined);
        return textOptions(typeof args.list === 'string' ? args.list : undefined, typeof args.search === 'string' ? args.search : undefined);
      case 'clips': {
        const job = projectFor(args.projectId);
        const limit = videoLimitOf(job);
        if (!args.change) return clipsState(job, limit);
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        const asked = args.change as { op?: string; clipId?: string; maskId?: string; stick?: unknown };
        if (asked.op === 'stickMask') {
          const clip = (now.videoInserts ?? []).find((c) => c.id === asked.clipId);
          if (!clip) throw new Error(`No clip ${asked.clipId}; dhvani_app_clips without change lists them.`);
          const video = (await getReviewVideo(job.id).catch(() => null)) ?? (now.file?.type?.startsWith('video/') ? now.file : null);
          const made = await stickClipMask(now, video as File | null, limit, clip, String(asked.maskId ?? ''), readStick(asked.stick));
          const next = (queueRef.current.find((j) => j.id === job.id)?.videoInserts ?? []).map((c) => (c.id === clip.id ? { ...c, masks: made.masks } : c));
          aiLiveRef.current.handleVideoInsertsChange(next, limit, [], { linked: true });
          return { clips: clipsState({ ...now, videoInserts: next }, limit).clips };
        }
        const { clips, change, note } = changeClip(now.videoInserts ?? [], args.change as ClipOp, limit, now.videoTracks, () => crypto.randomUUID());
        const op = args.change as ClipOp;
        const gone = op.op === 'delete' && op.ripple ? (now.videoInserts ?? []).find((c) => c.id === op.clipId && onV1(c)) : undefined;
        if (gone) {
          // Off V1 itself: all of V1 closes up, as its own button does.
          const source = sourceDurationOf(now);
          const close = ownStretches([gone], piecesOf(runsOf(now.videoRuns, source), null));
          aiLiveRef.current.handleVideoInsertsChange((now.videoInserts ?? []).filter((c) => c !== gone), limit, [], { linked: true, v1: { source, length: limit, link: true, close } });
          return { clips: clipsState({ ...now, ...(queueRef.current.find((j) => j.id === job.id) ?? {}) }, limit).clips };
        }
        aiLiveRef.current.handleVideoInsertsChange(clips, limit, [], change);
        return { ...(note ? { note } : {}), clips: clipsState({ ...now, videoInserts: clips }, limit).clips };
      }
      case 'add_media': {
        const job = projectFor(args.projectId);
        const offered = args.file as { token: string; name: string } | undefined;
        if (!offered) throw new Error('Give the file (filePath).');
        const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
        const file = new File([data], offered.name, { type: data.type || '' });
        const kind = mediaKindOf(file);
        if (!kind) throw new Error(`${offered.name} is not a video, sound or picture the Media bin takes.`);
        const read = await readMedia(file, kind);
        if (!read) throw new Error(`${offered.name} could not be read here.`);
        const item = { id: crypto.randomUUID(), file, kind, ...read };
        updateJobWith(job.id, (j) => ({ videoMedia: [...(j.videoMedia ?? []), item] }), { label: `${client}: media`, key: `ai-media-${Date.now()}` });
        return { added: { id: item.id, fileName: file.name, kind, duration: read.duration }, note: 'In the Media bin. dhvani_app_add_clip with mediaId puts it on the timeline.' };
      }
      case 'add_clip': {
        const job = projectFor(args.projectId);
        const start = Math.max(0, Number(args.start) || 0);
        const track = Math.max(2, Math.round(Number(args.track) || 2));
        const id = crypto.randomUUID();
        const aspect = await aspectOfJob(job);
        let fresh: NonNullable<BatchJob['videoInserts']>[number];
        let file: File | null = null;
        if (args.still === 'solid' || args.still === 'blur') {
          const color = typeof args.color === 'string' && /^#[0-9a-f]{6}$/i.test(args.color) ? args.color : '#101014';
          const made = args.still === 'solid' ? await solidFile(color, aspect) : await blurBoxFile();
          fresh = stillClip(id, made, start, track, args.still, Number(args.seconds) || undefined, args.still === 'solid' ? { color } : { box: { w: 0.25, h: 0.34 }, blur: 0.5 });
        } else {
          const offered = args.file as { token: string; name: string } | undefined;
          const media = typeof args.mediaId === 'string' ? (job.videoMedia ?? []).find((m) => m.id === args.mediaId) : undefined;
          if (args.mediaId && !media) throw new Error(`No Media bin item ${args.mediaId}.`);
          if (media) file = media.file;
          else if (offered) {
            const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
            file = new File([data], offered.name, { type: data.type || '' });
          } else throw new Error('Give filePath, mediaId, or still "solid" / "blur".');
          const kind = mediaKindOf(file);
          if (kind === 'audio') {
            if (!job.syncBank) throw new Error('Sync the project before adding an audio track.');
            await openForAi(job);
            await waitFor(() => aiLiveRef.current.activeId === job.id);
            const [info] = await aiLiveRef.current.handleImportTrackAudio([file]);
            if (!info) throw new Error('Could not decode the audio file.');
            const { key, track: lane, edit, part } = newAudioPlacement(info, start, id, Number(args.from) || 0, Number(args.length) || info.duration);
            updateJobWith(job.id, current => ({
              syncAudioTracks: [...(current.syncAudioTracks ?? []), lane],
              syncEdits: { ...current.syncEdits, [key]: edit },
            }), { label: 'Add audio clip' });
            return { added: { id: key, trackId: lane.id, name: info.name, start, end: partEnd(part), kind } };
          }
          if (kind === 'image') fresh = stillClip(id, file, start, track, 'image', Number(args.seconds) || undefined);
          else {
            const duration = await readDuration(file, new AbortController().signal);
            if (!duration) throw new Error(`${file.name} could not be read as a video here.`);
            const from = Math.max(0, Math.min(duration - 0.1, Number(args.from) || 0));
            fresh = { id, file, duration, start, track, ...(from ? { from } : {}), ...(Number(args.length) > 0 ? { length: Math.min(Number(args.length), duration - from) } : {}) };
          }
        }
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        const limit = videoTimelineEnd([fresh], videoLimitOf(now));
        const placed = placeNewClip(now.videoInserts ?? [], fresh, limit, now.videoTracks);
        const audio = file && !placed.still ? await readInsertAudio(placed, new AbortController().signal).catch(() => null) : null;
        aiLiveRef.current.handleVideoInsertsChange([...(now.videoInserts ?? []), placed], limit, audio ? [audio] : [], { linked: true });
        return { added: clipsState({ ...now, videoInserts: [placed] }, limit).clips[0], ...(audio ? { sound: 'Its own sound is on a track of its own.' } : {}) };
      }
      case 'v1_cut': {
        const job = projectFor(args.projectId);
        const length = videoLimitOf(job);
        const videoTrim = cutV1(job.videoTrim, String(args.action || ''), Number(args.at), length);
        updateJobWith(job.id, () => ({ videoTrim }), { label: `${client}: V1 cut`, key: `ai-v1-${Date.now()}` });
        return clipsState({ ...job, videoTrim }, length).v1;
      }
      case 'video_tracks': {
        const job = projectFor(args.projectId);
        const videoTracks = changeTracks(job.videoTracks, (args.change ?? {}) as Parameters<typeof changeTracks>[1]);
        updateJobWith(job.id, () => ({ videoTracks }), { label: `${client}: video tracks`, key: `ai-tracks-${Date.now()}` });
        return { tracks: videoTracks ?? {} };
      }
      case 'cut_effects': {
        const job = projectFor(args.projectId);
        const now = normalizeCutFx(job.videoCutFx);
        const cuts = job.videoTrim?.splits ?? [];
        const options = CUT_FX.map(({ kind, label, hint }) => ({ kind, label, hint }));
        const action = String(args.action || 'read');
        const said = (list: CutFx[]) => list.map(({ join, ...fx }) => (join ? { ...fx, kind: 'transition', transition: join.made.name, p: join.p ?? {} } : fx));
        if (action === 'read') return { cutEffects: said(now), v1Cuts: cuts, options, transitions: await joinsShown() };
        const asked = args.kind === null || args.kind === '' || args.kind === 'none' ? null : args.kind;
        const join = typeof args.transition === 'string' && args.transition.trim() ? await joinForAi(args.transition, args.p) : null;
        if (!join && asked === 'made') throw new Error('Give transition: the name of one drawn from both pictures.');
        if (!join && asked !== null && !isCutFxKind(asked)) throw new Error(`No cut effect ${String(args.kind)}. Kinds: ${CUT_FX.map((k) => k.kind).join(', ')}.`);
        const kind = asked as CutFxKind | null;
        const seconds = Number.isFinite(Number(args.seconds)) ? Number(args.seconds) : undefined;
        let next = now;
        if (action === 'all') {
          if (cuts.length === 0) throw new Error('V1 has no cuts: cut it first (dhvani_app_v1_cut, or Scene detect in Video edit).');
          next = cuts.reduce((list, at) => (join ? setCutJoin(list, at, join, seconds) : setCutFx(list, at, kind, seconds)), now);
        } else if (action === 'set') {
          const at = Number(args.at);
          if (!Number.isFinite(at) || at < 0) throw new Error('Give at: the cut, in seconds.');
          next = join ? setCutJoin(now, at, join, seconds) : setCutFx(now, at, kind, seconds);
        } else throw new Error('action is read, set or all.');
        updateJobWith(job.id, () => ({ videoCutFx: next.length ? next : null }), { label: `${client}: cut effects`, key: `ai-cutfx-${Date.now()}` });
        return { cutEffects: said(next), v1Cuts: cuts };
      }
      case 'edit_only': {
        const job = projectFor(args.projectId);
        if (isEditOnly(job)) return { ...summaryOf(job), editOnly: true, next: 'Already Edit only: Video edit is on the Dub step.' };
        const problem = startEditOnly(job);
        if (problem) throw new Error(problem);
        return { ...summaryOf(job), editOnly: true, next: 'Edit only: no transcript, no dub. Texts, clips, transitions, looks and dhvani_app_export_video work as on a dub; the video\'s own sound plays.' };
      }
      case 'lead_in': {
        const job = projectFor(args.projectId);
        const patch = leadPatch(job.videoTrim, videoLimitOf(job), {
          ...(args.leadIn !== undefined ? { leadIn: Number(args.leadIn) } : {}),
          ...(args.cutStart !== undefined ? { cutStart: Number(args.cutStart) } : {}),
        });
        updateJobWith(job.id, () => patch, { label: `${client}: lead-in`, key: `ai-lead-${Date.now()}` });
        return { leadIn: patch.leadIn ?? 0, ...('videoTrim' in patch ? { trim: patch.videoTrim } : {}) };
      }
      case 'looks': {
        const job = projectFor(args.projectId);
        if (!args.change) return { looks: job.videoLooks ?? [], options: lookOptions() };
        const total = job.audioMetadata?.duration ?? job.syncReport?.duration ?? 0;
        const { looks, id } = changeLooks(job.videoLooks ?? [], args.change as LookChange, total);
        updateJobWith(job.id, () => ({ videoLooks: looks.length ? looks : null }), { label: `${client}: looks`, key: `ai-looks-${Date.now()}` });
        return { id, looks };
      }
      case 'generate_clip': {
        const job = projectFor(args.projectId);
        const kind = args.kind === 'video' ? 'video' : 'image';
        const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
        if (!prompt) throw new Error('Say what to make (prompt).');
        const start = Math.max(0, Number(args.start) || 0);
        const seconds = Math.max(0.5, Math.min(30, Number(args.seconds) || 4));
        const track = Math.max(2, Math.round(Number(args.track) || 2));
        runAiTask(job.id, `making a ${kind} clip`, async () => {
          const model = typeof args.model === 'string' && args.model.trim() ? args.model.trim() : undefined;
          const file = await generateTimelineClip({ kind, prompt, seconds, model }, new AbortController().signal, () => {});
          const duration = (await readDuration(file, new AbortController().signal)) || seconds;
          await openForAi(job);
          await waitFor(() => aiLiveRef.current.activeId === job.id);
          const now = queueRef.current.find((j) => j.id === job.id) ?? job;
          const fresh = { id: crypto.randomUUID(), file, duration, start, track, ...(duration > seconds ? { length: seconds } : {}) };
          const limit = videoTimelineEnd([fresh], videoLimitOf(now));
          const placed = placeNewClip(now.videoInserts ?? [], fresh, limit, now.videoTracks);
          const audio = kind === 'video' ? await readInsertAudio(placed, new AbortController().signal).catch(() => null) : null;
          aiLiveRef.current.handleVideoInsertsChange([...(now.videoInserts ?? []), placed], limit, audio ? [audio] : [], { linked: true });
          return clipsState({ ...now, videoInserts: [placed] }, limit).clips[0];
        });
        return { ...summaryOf(job), next: 'Making the clip with your image/video model (as set in API settings). Ask dhvani_app_project_status until task.state is done; task.result is the clip.' };
      }
      case 'screen_text': {
        const job = projectFor(args.projectId);
        const action = String(args.action || 'read');
        if (action === 'read') return screenState(job.screenText);
        if (action === 'set') {
          const screenText = changeFind(job.screenText, String(args.findId || ''), {
            ...(typeof args.replace === 'string' ? { replace: args.replace } : {}),
            ...(typeof args.skip === 'boolean' ? { skip: args.skip } : {}),
          });
          updateJobWith(job.id, () => ({ screenText }), { label: `${client}: screen text`, key: `ai-screen-${Date.now()}` });
          return screenState(screenText);
        }
        if (action === 'apply') {
          const done = applyFinds(job.screenText, job.videoTexts ?? [], Array.isArray(args.findIds) ? (args.findIds as string[]) : undefined, await aspectOfJob(job), () => `t${crypto.randomUUID().slice(0, 8)}`);
          updateJobWith(job.id, () => ({ screenText: done.screenText, videoTexts: done.videoTexts }), { label: `${client}: screen text replaced`, key: `ai-screen-${Date.now()}` });
          return {
            applied: done.applied,
            ...(done.banded ? { note: `${done.banded} would be hidden by a clean plate; here they are hidden by a band of colour. Apply them again in the Screen page for the plate.` } : {}),
          };
        }
        if (action === 'find') {
          const hasPicture = Boolean(job.file?.type?.startsWith('video/')) || Boolean(await getReviewVideo(job.id).catch(() => null));
          if (!hasPicture) throw new Error('This project has no video, so there is no picture to read.');
          await openForAi(job);
          await waitFor(() => aiLiveRef.current.activeId === job.id);
          handleStepChange(3);
          const requestId = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          runAiTask(job.id, 'finding words in the picture', async () => {
            const answer = waitAiExport(requestId);
            window.setTimeout(() => window.dispatchEvent(new CustomEvent('dhvani:ai-copy-look', { detail: { requestId, jobId: job.id, ref: '', watch: false } })), 400);
            const { found } = (await answer) as { found?: number };
            return { found, next: 'action read lists them.' };
          });
          return { started: true, next: 'Ask dhvani_app_project_status until task.state is done, then action read.' };
        }
        throw new Error('action is read, find, set or apply.');
      }
      case 'copy_animation': {
        const job = projectFor(args.projectId);
        const action = String(args.action || 'list');
        const ref = refKeyOf(job.screenText, args.ref);
        if (action === 'list') return copyState(job.screenText, ref);
        if (action === 'copy') {
          const lang = typeof args.lang === 'string' && args.lang.trim() ? args.lang.trim() : job.language || selectedLanguage;
          const items = Array.isArray(args.items) ? (args.items as { findId?: unknown; text?: unknown; match?: unknown }[]) : [];
          if (!items.length) throw new Error('Give items: [{findId, text}] (action list gives the finds).');
          const asks = items.map((i) => ({ findId: String(i.findId ?? ''), text: String(i.text ?? ''), ...(typeof i.match === 'string' && i.match ? { match: i.match } : {}) }));
          const at = typeof args.at === 'number' && Number.isFinite(args.at) ? args.at : 'same';
          const done = copyAnimations(job.screenText, job.videoTexts ?? [], {
            ref,
            lang,
            asks,
            at,
            hide: args.hide === true,
            length: videoLimitOf(job),
            newId: () => `t${crypto.randomUUID().slice(0, 8)}`,
          });
          if (done.made.length) updateJobWith(job.id, () => ({ videoTexts: done.texts }), { label: `${client}: copied animation`, key: `ai-copy-${Date.now()}` });
          return { lang, made: done.made, ...(done.skipped.length ? { skipped: done.skipped } : {}), note: 'Each is an ordinary text on its language\'s lane: dhvani_app_edit_text changes it.' };
        }
        if (action === 'look') {
          const hasPicture = Boolean(job.file?.type?.startsWith('video/')) || Boolean(await getReviewVideo(job.id).catch(() => null));
          if (!hasPicture) throw new Error('This project has no video, so Video edit cannot open to read the picture.');
          await openForAi(job);
          await waitFor(() => aiLiveRef.current.activeId === job.id);
          handleStepChange(3);
          const requestId = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          const refName = typeof args.ref === 'string' ? args.ref.trim() : '';
          runAiTask(job.id, 'looking at texts', async () => {
            const answer = waitAiExport(requestId);
            window.setTimeout(() => window.dispatchEvent(new CustomEvent('dhvani:ai-copy-look', { detail: { requestId, jobId: job.id, ref: refName, watch: args.watch !== false } })), 400);
            return answer;
          });
          return { ...summaryOf(job), next: 'Finding and watching the texts in Video edit. Ask dhvani_app_project_status until task.state is done, then action list.' };
        }
        throw new Error('action is look, list or copy.');
      }
      case 'dub_lines': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        const ctx = { bank: job.syncBank, report: job.syncBaseReport, edits: job.syncEdits ?? {}, sourceSeconds: job.audioMetadata?.duration ?? job.syncBaseReport.duration ?? 0 };
        if (!args.change) {
          const all = linesState(ctx);
          const from = Math.max(1, Number(args.from) || 1);
          return { total: all.length, lines: all.slice(from - 1, from - 1 + 200), tracks: (job.syncAudioTracks ?? []).map(({ id, name, gainDb, muted }) => ({ id, name, gainDb, ...(muted ? { muted } : {}) })), speakerLevels: job.syncSpeakerLevels ?? {} };
        }
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        if (now.syncLockedLanes?.includes(DUB_LOCK)) throw new Error('The dub is locked in the app: ask the user to unlock it (the padlock on its name in the timeline) first.');
        const { edits, label } = changeLine({ ...ctx, edits: now.syncEdits ?? {} }, args.change as LineOp);
        aiLiveRef.current.handleSyncEditsChange(edits, `${client}: ${label}`);
        const n = Number((args.change as { line?: number }).line);
        return { line: linesState({ ...ctx, edits })[n - 1], note: 'The dub is made again with this change in a moment.' };
      }
      case 'track_clips': {
        const job = projectFor(args.projectId);
        const only = { trackId: typeof args.trackId === 'string' ? args.trackId : undefined, from: args.from === undefined ? undefined : Number(args.from), to: args.to === undefined ? undefined : Number(args.to) };
        const ctxOf = (j: BatchJob) => ({
          edits: j.syncEdits ?? {},
          tracks: j.syncAudioTracks ?? [],
          files: Object.fromEntries((j.syncAudioFiles ?? []).map(({ blob: _blob, ...info }) => [info.id, info as AudioFileInfo])),
          locked: (j.syncLockedLanes ?? []).flatMap((lane) => trackOfLane(lane) ?? []),
        });
        const adding = Array.isArray(args.add) ? (args.add as { start: number; from?: number; length?: number; gainDb?: number; file: { token: string; name: string } }[]) : [];
        const ops = Array.isArray(args.changes) ? (args.changes as TrackOp[]) : [];
        if (adding.length === 0 && ops.length === 0) return { tracks: tracksState(ctxOf(job), only) };
        if (adding.length > 0 && ops.length > 0) throw new Error('Give add or changes, not both in one call.');
        if (!job.syncBank) throw new Error('This project has no dub yet, so no sound tracks. Run dhvani_app_dub_sync first.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const latest = () => queueRef.current.find((j) => j.id === job.id) ?? job;
        /** What the tracks hold where something changed, and the clips there that play over each other. */
        const after = (ctx: ReturnType<typeof ctxOf>, touched: string[]) => {
          const over = overlapsOn(ctx, touched);
          return {
            tracks: touched.map((id) => tracksState(ctx, { trackId: id })[0]),
            ...(over.length > 0 ? { overlaps: over.slice(0, 50), overlapNote: `${over.length} place${over.length === 1 ? '' : 's'} where two clips play at once; move or trim them unless that is meant.` } : {}),
          };
        };
        if (adding.length > 0) {
          const trackName = typeof args.trackName === 'string' ? args.trackName : undefined;
          // Refused before any file is read.
          if (only.trackId) openTrack(trackOf(ctxOf(latest()).tracks, only.trackId), ctxOf(latest()).locked);
          const read = new Map<string, AudioFileInfo | null>();
          for (const { file: offered } of adding) {
            if (read.has(offered.token)) continue;
            const data = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
            const file = new File([data], offered.name, { type: data.type || '' });
            const [info] = mediaKindOf(file) === 'audio' ? await aiLiveRef.current.handleImportTrackAudio([file]) : [];
            read.set(offered.token, info ?? null);
          }
          const failed = [...new Set(adding.filter(({ file }) => !read.get(file.token)).map(({ file }) => file.name))];
          const good = adding.flatMap(({ file, start, from, length, gainDb }) => {
            const info = read.get(file.token);
            return info ? [{ file: info, start: Number(start), from, length, gainDb }] : [];
          });
          if (good.length === 0) throw new Error(`${failed.join(', ')} could not be read as audio.`);
          const now = ctxOf(latest());
          const laid = layClips(now, { trackId: only.trackId, trackName }, good);
          aiLiveRef.current.handleSyncEditsChange(laid.edits, `${client}: add ${good.length === 1 ? 'a clip' : `${good.length} clips`} on ${laid.track.name}`, laid.tracks);
          return { added: laid.clipIds, trackId: laid.track.id, ...(failed.length > 0 ? { failed, failedNote: 'These files could not be read as audio; the others are on the track.' } : {}), ...after({ ...now, files: { ...now.files, ...Object.fromEntries(good.map(({ file }) => [file.id, file])) }, edits: laid.edits, tracks: laid.tracks }, [laid.track.id]) };
        }
        const filesReady = () => (latest().syncAudioFiles ?? []).every((file) => trackBuffersRef.current[file.id]);
        if (ops.some((op) => op?.op === 'splitAtPauses')) await waitFor(filesReady, 60_000);
        const now = ctxOf(latest());
        // A song fitted to a length is heard first; what comes before it in the same call is taken into account.
        if (ops.some((op) => op?.op === 'fitMusic')) {
          await waitFor(filesReady, 60_000);
          const { fitBuffer } = await import('./services/musicFit');
          for (const [n, op] of ops.entries()) {
            if (op?.op !== 'fitMusic') continue;
            const ask = fitAsked({ ...now, ...changeSoundTracks(now, ops.slice(0, n)) }, op);
            const buffer = trackBuffersRef.current[ask.file];
            ops[n] = { ...op, fit: (buffer && (await fitBuffer(buffer, ask.range, ask.seconds, ask.take))) || undefined };
          }
        }
        const done = changeSoundTracks(
          {
            ...now,
            samplesOf: (id) => {
              const buffer = trackBuffersRef.current[id];
              return buffer ? { samples: oneWaveOf(buffer), sampleRate: buffer.sampleRate } : null;
            },
          },
          ops
        );
        aiLiveRef.current.handleSyncEditsChange(done.edits, `${client}: ${done.label}`, done.tracks);
        return { done: ops.length, ...after({ ...now, edits: done.edits, tracks: done.tracks }, done.touched) };
      }
      case 'audio_levels': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        if (typeof args.speaker === 'string') {
          const db = Number(args.gainDb);
          if (!Number.isFinite(db)) throw new Error('Give gainDb for the speaker (−24 to 12).');
          aiLiveRef.current.handleSpeakerLevelChange(args.speaker, Math.max(-24, Math.min(12, db)));
          return { speaker: args.speaker, gainDb: Math.max(-24, Math.min(12, db)), note: 'The dub is made again with this level in a moment.' };
        }
        const tracks = changeTrackLevel(now.syncAudioTracks ?? [], String(args.trackId || ''), {
          ...(args.gainDb !== undefined ? { gainDb: Number(args.gainDb) } : {}),
          ...(typeof args.muted === 'boolean' ? { muted: args.muted } : {}),
        });
        if (typeof args.muted === 'boolean') updateJobWith(job.id, () => ({ syncAudioTracks: tracks }), { label: `${client}: track mute`, key: `ai-mute-${Date.now()}` });
        else aiLiveRef.current.handleSyncEditsChange(now.syncEdits ?? {}, `${client}: track level`, tracks);
        return { tracks: tracks.map(({ id, name, gainDb, muted }) => ({ id, name, gainDb, ...(muted ? { muted } : {}) })) };
      }
      case 'captions': {
        const job = projectFor(args.projectId);
        if (typeof args.linked === 'boolean') {
          updateJob(job.id, { captionLinkOff: args.linked ? null : true });
          return { linked: args.linked, note: args.linked ? 'Captions move with their dub lines again.' : 'Captions stay where they are when dub lines move.' };
        }
        if (!job.syncedBlob || !job.syncBank) throw new Error('This project has no dub yet, so no captions. Run dhvani_app_dub_sync first.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const requestId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const answer = waitAiExport(requestId);
        window.dispatchEvent(new CustomEvent('dhvani:ai-captions', { detail: { requestId, jobId: job.id, args } }));
        return Promise.race([answer, new Promise((_, reject) => window.setTimeout(() => reject(new Error('The Dub page did not answer. Open the project in Dhvani and try again.')), 30_000))]);
      }
      case 'caption_looks': {
        const job = projectFor(args.projectId);
        const saved = loadSavedCaptionLooks();
        const action = String(args.action || 'list');
        if (action === 'list') return { saved: saved.map(({ id, label }) => ({ id, label })), builtIn: CAPTION_PRESETS.map(({ id, label }) => ({ id, label })) };
        if (action === 'save') {
          const label = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 40) : `Look ${saved.length + 1}`;
          const style = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, ...(job.captionStyle ?? {}) });
          storeSavedCaptionLooks([...saved, { id: `my${Date.now().toString(36)}`, label, style }]);
          return { saved: label, note: 'The project\'s caption look is kept under that name on this computer.' };
        }
        if (action === 'apply') {
          const name = String(args.name || '').toLowerCase();
          const own = saved.find((p) => p.id === args.name || p.label.toLowerCase() === name);
          const built = CAPTION_PRESETS.find((p) => p.id === args.name || p.label.toLowerCase() === name);
          if (!own && !built) throw new Error(`No caption look ${args.name}. action "list" lists them.`);
          const style = normalizeCaptionStyle(own ? own.style : { ...(job.captionStyle ?? DEFAULT_CAPTION_STYLE), ...built!.style });
          updateJobWith(job.id, () => ({ captionStyle: style }), { label: `${client}: caption look`, key: `ai-captions-${Date.now()}` });
          return { applied: own?.label ?? built!.label };
        }
        throw new Error('action is list, save or apply.');
      }
      case 'markers': {
        const job = projectFor(args.projectId);
        if (!args.change) return { markers: job.syncMarkers ?? [] };
        const markers = changeMarkers(job.syncMarkers ?? [], args.change as Parameters<typeof changeMarkers>[1]);
        updateJob(job.id, { syncMarkers: markers.length ? markers : null });
        return { markers };
      }
      case 'export_davinci': {
        const job = projectFor(args.projectId);
        if (!job.syncedBlob || !job.syncBank) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        await dubReady(job.id);
        const requestId = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const answer = waitAiExport(requestId);
        window.dispatchEvent(new CustomEvent('dhvani:ai-export-davinci', { detail: { requestId, jobId: job.id, ...(typeof args.folder === 'string' && args.folder ? { folder: args.folder } : {}) } }));
        runAiTask(job.id, 'exporting for DaVinci', () => answer);
        return { ...summaryOf(job), next: 'Exporting the timeline, video, dub and subtitles for DaVinci Resolve. Ask dhvani_app_project_status until task.state is done; task.result has the folder and files.' };
      }
      case 'make_smaller': {
        const job = projectFor(args.projectId);
        const height = [720, 480, 360].includes(Number(args.height)) ? (Number(args.height) as 720 | 480 | 360) : 720;
        if (!job.file?.type?.startsWith('video/')) throw new Error('This project\'s file is not a video.');
        if (job.smallerVideo?.state === 'running') throw new Error('A smaller copy is already being made.');
        const file = job.file;
        updateJob(job.id, { smallerVideo: { mode: 'existing', state: 'running', height, fromBytes: file.size } });
        const controller = new AbortController();
        setSmallerRuns((runs) => ({ ...runs, [job.id]: { phase: 'upload', share: 0, encoder: null } }));
        void runSmaller(job.id, controller, (signal, onProgress) => makeSmallerCopy(file, height, { signal, onProgress }));
        return { started: true, height, note: `A ${height}p copy replaces the project's video when done; dhvani_app_project_status shows it (smallerVideo).` };
      }
      case 'remove_text': {
        const job = projectFor(args.projectId);
        const id = String(args.textId || '');
        if (!(job.videoTexts || []).some((t) => t.id === id)) throw new Error(`No text ${id}; dhvani_app_project_status lists them.`);
        updateJobWith(job.id, (j) => ({ videoTexts: (j.videoTexts || []).filter((t) => t.id !== id) }), { label: `${client}: text removed`, key: `ai-text-${Date.now()}` });
        return { removed: id };
      }
      case 'export_project': {
        const job = projectFor(args.projectId);
        const folder = typeof args.folder === 'string' && args.folder ? args.folder : '';
        runAiTask(job.id, 'saving the project file', async () => {
          const now = (await dubReady(job.id).catch(() => null)) ?? queueRef.current.find((j) => j.id === job.id) ?? job;
          const reviewVideo = await getReviewVideo(now.id).catch(() => null);
          const blob = await exportProject(now, signoffsForJob(now.id), { reviewVideo });
          const query = new URLSearchParams({ name: projectFileStem(now), ...(folder ? { folder } : {}) });
          const saved = await apiPutBlob(`/agent/app/project?${query}`, blob);
          return { ...(saved as object), note: 'A copy of the whole project; it opens in Dhvani with Open project.' };
        });
        return { ...summaryOf(job), next: 'Saving the .dhvani file. Ask dhvani_app_project_status until task.state is done; task.result.path is the file.' };
      }
      case 'export_video': {
        const job = projectFor(args.projectId);
        if (!job.syncedBlob || !job.syncBank) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        const hasPicture = Boolean(job.file?.type?.startsWith('video/')) || Boolean(await getReviewVideo(job.id).catch(() => null));
        if (!hasPicture) throw new Error('This project has no video, so there is no MP4 to make. Import a video with it (videoPath).');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        handleStepChange(3);
        const requestId = `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const quality = (['high', 'standard', 'small'] as const).find((q) => q === args.quality) ?? 'standard';
        const codec = CODECS.find((c) => c.value === args.format)?.value;
        if (args.format !== undefined && !codec) throw new Error(`format is one of: ${CODECS.map((c) => c.value).join(', ')}.`);
        runAiTask(job.id, 'making the MP4', async () => {
          await dubReady(job.id);
          const result = waitAiExport(requestId);
          window.setTimeout(
            () => window.dispatchEvent(new CustomEvent('dhvani:ai-export-mp4', { detail: { requestId, jobId: job.id, name: typeof args.name === 'string' ? args.name : '', folder: typeof args.folder === 'string' ? args.folder : '', quality, ...(codec && { settings: { ...DEFAULT_SETTINGS, quality, codec } }) } })),
            400
          );
          return result;
        });
        return { ...summaryOf(job), next: 'Making the MP4 in Video edit, as Export MP4 does. Ask dhvani_app_project_status until task.state is done; task.result.path is the file.' };
      }
      case 'effects':
        return effectsForAi(args);
      case 'my_animations':
        return motionsForAi(args);
      case 'frames': {
        const job = projectFor(args.projectId);
        if (!job.syncedBlob || !job.syncBank) throw new Error('Frames come from Video edit, and this project has no dub yet: run dhvani_app_dub_sync, or dhvani_app_edit_only for a video with no dub.');
        const hasPicture = Boolean(job.file?.type?.startsWith('video/')) || Boolean(await getReviewVideo(job.id).catch(() => null));
        if (!hasPicture) throw new Error('This project has no video to look at.');
        if (loadAiAccess() === 'read' && activeJobIdRef.current !== job.id) throw new Error('Dhvani lets AI apps only look, so another project is not opened in the user\'s place. Ask the user to open it.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        handleStepChange(3);
        const requestId = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const answer = waitAiExport(requestId);
        // The page first shows what the calls before this one changed.
        window.setTimeout(
          () => window.dispatchEvent(new CustomEvent('dhvani:ai-frames', { detail: { requestId, jobId: job.id, times: args.times, side: args.size === 'large' ? 'large' : 'normal' } })),
          200
        );
        // Video edit that never came up must not hold up the calls after this one.
        const made = await Promise.race([
          answer,
          new Promise((_, reject) => window.setTimeout(() => reject(new Error('Video edit did not show the picture in time. Open the project on its Dub page in Dhvani and try again.')), 115_000)),
        ]);
        return { projectId: job.id, ...(made as object), ...(job.leadIn ? { leadIn: job.leadIn } : {}) };
      }
      case 'export_srt': {
        const job = projectFor(args.projectId);
        if (!job.syncedBlob || !job.syncBank) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        // The Dub page cuts them with the same settings its captions and Export subtitles use, and saves the file.
        const requestId = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const answer = waitAiExport(requestId);
        window.dispatchEvent(new CustomEvent('dhvani:ai-export-srt', { detail: { requestId, jobId: job.id, args } }));
        return Promise.race([
          answer,
          new Promise((_, reject) => window.setTimeout(() => reject(new Error('The Dub page did not cut the subtitles. Open the project in Dhvani and try again.')), 60_000)),
        ]);
      }
      case 'qa_report': {
        const job = projectFor(args.projectId);
        if (!job.segments?.length) throw new Error('This project has no lines yet. Transcribe it first.');
        const report = runQa(job.segments, { language: job.language || selectedLanguage, glossary: getGlossaryTerms(), config: loadQaConfig(), scriptCheck: job.scriptCheck, doubts: job.translationDoubts });
        return qaForAi(job, report, Number(args.limit) || undefined);
      }
      case 'sync_report': {
        const job = projectFor(args.projectId);
        return syncForAi(job, { only: args.only === 'all' ? 'all' : 'problems', limit: Number(args.limit) || undefined });
      }
      case 'sync_settings': {
        const job = projectFor(args.projectId);
        const options = readOptions(job.syncOptions);
        if (!args.set) return { projectId: job.id, ...syncSettingsForAi(options), note: 'Used by the next Dub & sync. Give set to change them.' };
        const made = changeSyncSettings(options, args.set as Record<string, unknown>);
        const anew = made.changes.length ? voicesAnew(job.segments || [], options, made.options) : null;
        if (made.changes.length) updateJob(job.id, { syncOptions: made.options });
        return {
          projectId: job.id,
          changed: made.changes,
          ...(made.clamped.length && { broughtIntoRange: made.clamped }),
          ...(anew && { voicedAnewAtNextSync: anew }),
          note: made.changes.length
            ? 'Set in Dhvani; the dub itself changes only at the next Dub & sync. To put them back, set each to its from.' + (anew ? ' These settings join the lines differently, so that Sync voices the lines counted here again: tell the user before it.' : '')
            : 'Nothing changed: they were already so.',
        };
      }
      case 'balance_lines': {
        const job = projectFor(args.projectId);
        if (WORKING.has(job.status) || job.id in transcriptions || syncRunRef.current?.projectId === job.id) throw new Error('This project is busy. Try again when it is done.');
        if (!job.segments?.length) throw new Error('This project has no lines yet. Transcribe it first.');
        const busy = busyCueIds();
        const typing = job.segments.flatMap((seg, i) => (busy.has(String(seg.id)) ? [i + 1] : []));
        const asked = Array.isArray(args.keep) ? args.keep.map(Number) : [];
        const found = balanceLines(job.segments, { rate: dubLetterRate(job.syncBaseReport?.units), language: job.language || selectedLanguage, keep: [...asked, ...typing], ...(Number(args.from) > 0 && { from: Number(args.from) }), ...(Number(args.to) > 0 && { to: Number(args.to) }) });
        const shown = { projectId: job.id, lines: found.edits.length, sentenceEndsInsideLines: { before: found.brokenBefore, after: found.brokenAfter }, edits: found.edits.slice(0, 200) };
        if (args.apply !== true || found.edits.length === 0) {
          return { ...shown, note: found.edits.length ? 'Nothing is changed yet: the same words, divided differently. Show the user some of it, then call again with apply: true.' : 'Every line already ends where it can.' };
        }
        const undoKey = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const before = new Map(found.edits.map((edit) => [edit.line, edit.before]));
        let put = false;
        updateJobWith(
          job.id,
          (current) => {
            // Words given to the next line are only right together: if one of the lines changed meanwhile, none is put in.
            const same = [...before].every(([line, text]) => (current.segments[line - 1]?.textTarget ?? current.segments[line - 1]?.targetText ?? '').trim() === text);
            if (!same) return {};
            const made = applyLineEdits(current.segments, found.edits.map((edit) => ({ line: edit.line, text: edit.after })));
            put = true;
            const check = withMovedWords(current.scriptCheck, current.segments, made.segments, current.language || selectedLanguage);
            return { ...withReviewStep(current, made.segments), ...(check !== current.scriptCheck && { scriptCheck: check }) };
          },
          { label: `${client}: lines balanced`, key: undoKey }
        );
        await waitFor(() => put);
        if (!put) throw new Error('A line changed meanwhile, so none was touched. Call again.');
        return {
          ...shown,
          undoKey,
          note:
            'Divided in Dhvani, word for word the same script; the user can undo it in one step. Pause marks on these lines are gone: dhvani_app_mark_pauses puts them back (the text model, a little). ' +
            (job.syncBank ? 'The dub still plays the old division: these lines need Dub & sync (credits for them).' : 'Dub & sync voices them so.'),
        };
      }
      case 'tune_sync': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('Best sync works on the real voice: this project has no dub yet. Run dhvani_app_dub_sync first.');
        const working = () => syncRunRef.current !== null || aiLiveRef.current.syncTakesBusy?.jobId === job.id;
        if (working()) throw new Error('A dub or retake is running; wait until it is done.');
        const options = readOptions(job.syncOptions);
        const placing = args.apply === true || args.refresh === true;
        /** Placing the dub again would drop these, or need new takes: the user decides, in the app. */
        const refuseToDrop = (job: BatchJob) => {
          if (job.syncPendingLines?.length) throw new Error(`${job.syncPendingLines.length} line(s) changed since the dub, so they would have to be voiced. Dub & sync (or retake) them first; ask the user, it costs credits.`);
          const byHand = unlockedEdits(job.syncBank, job.syncEdits, [], job.syncTakes);
          if (byHand.length) throw new Error(`${byHand.length} line(s) were placed by hand or play a take the user picked, and placing the dub again would undo that. Ask the user to lock them in Edit timing first. Without apply, this only looks.`);
        };
        if (placing) refuseToDrop(job);
        const run = job.syncBaseReport.syncRun;
        if (!run && args.refresh !== true) {
          throw new Error('This dub was made before Best sync, so its lines are not measured inside. Call again with refresh: true: it places the dub again from the takes it has, voicing nothing, but times its words once more with ElevenLabs forced alignment (a small cost: ask the user).');
        }
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        const nowOf = () => queueRef.current.find((j) => j.id === job.id) ?? job;
        /** Places the dub again with `next`, from its own takes; throws, with the settings put back, when it doesn't come out. */
        const place = async (next: typeof options) => {
          const epoch = nowOf().syncEpoch ?? null;
          const was = nowOf().syncOptions;
          updateJob(job.id, { syncOptions: next });
          await waitFor(() => nowOf().syncOptions === next);
          const live = aiLiveRef.current;
          await live.runSyncDub(job.id, { ...next, matchLoudness: live.dubMatchLoudness }, live.currentDubVoice(), { voiceNothing: true });
          await waitFor(() => (nowOf().syncEpoch ?? null) !== epoch, 5000);
          if ((nowOf().syncEpoch ?? null) === epoch) {
            updateJob(job.id, { syncOptions: was });
            throw new Error('The dub could not be placed again from the takes it has (Dhvani shows why), so it and its settings are as they were.');
          }
        };
        runAiTask(job.id, 'best sync', async () => {
          if (args.refresh === true) await place({ ...options, join: job.syncBaseReport!.join, preset: 'custom', fitted: undefined });
          if (!nowOf().syncBaseReport?.syncRun) throw new Error('Dhvani did not measure this dub. Sync once more, then try again.');
          let base = nowOf().syncBaseReport!;
          const same = () => !working() && nowOf().syncBaseReport === base;
          /** Measured with the lines held where they are when it ends: one moved or locked meanwhile, it measures again. */
          const look = () =>
            measureSettled({
              held: () => heldOnSource(lockedLines(nowOf().syncBank ?? null, nowOf().syncEdits ?? null), base),
              look: (locked) => findBestSync({ syncRun: base.syncRun!, join: base.join, also: [options.join], locked, jobId: `tune-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` }),
              stillFree: () => {
                if (!same()) throw new Error('The dub changed while the settings were tried, so nothing was changed. Call again.');
                refuseToDrop(nowOf());
              },
              done: (found) => args.apply !== true || found.changes.length === 0,
            });
          // Placed again only to be measured: the settings are the project's own once more.
          let refreshed = args.refresh === true;
          const putBack = () => {
            if (refreshed) updateJob(job.id, { syncOptions: options });
          };
          let found: Awaited<ReturnType<typeof findBestSync>>;
          try {
            found = await look();
          } catch (err) {
            if (!needsPlacing(err) || refreshed) {
              putBack();
              throw err;
            }
            if (args.apply !== true) throw new Error('Dhvani was restarted since this dub was placed, or a locked line plays another take since. Call again with refresh: true: it places the dub again from its own takes, whose words were timed before, so nothing is voiced; or with apply: true, which does so by itself.');
            // Its takes and their word times are kept on disk: placed as it is, the server knows it again.
            refuseToDrop(nowOf());
            await place({ ...options, join: base.join, preset: 'custom', fitted: undefined });
            refreshed = true;
            base = nowOf().syncBaseReport!;
            try {
              if (!base.syncRun) throw new Error('Dhvani did not measure this dub. Sync once more, then try again.');
              found = await look();
            } catch (again) {
              putBack();
              throw again;
            }
          }
          const answer = tuneForAi(found);
          if (args.apply !== true || found.changes.length === 0) {
            putBack();
            return { ...answer, applied: false, note: found.changes.length ? 'Measured on the real takes; nothing is changed. Call with apply: true to place the dub so; no line is voiced.' : 'No settings place this dub closer: what is left needs new takes, another division of the lines, or other words.' };
          }
          const epochBefore = nowOf().syncEpoch ?? null;
          await place(withMeasured(options, found.join));
          const drift = nowOf().syncBaseReport?.summary.drift;
          if (cameOutWorse(found.before.drift, drift)) {
            // Auto-fix may have made a step of its own over it by now: back until the dub before is there.
            for (let step = 0; step < 4 && (nowOf().syncEpoch ?? null) !== epochBefore; step++) {
              const at = projectHistoryOf(nowOf())?.at;
              await goToHistoryStepRef.current(job.id, -1, { pastDub: true });
              await waitFor(() => projectHistoryOf(nowOf())?.at !== at, 5000);
            }
            if ((nowOf().syncEpoch ?? null) !== epochBefore) throw new Error('The dub came out worse than measured, and Dhvani could not go back to the one before by itself. Undo in the app does.');
            updateJob(job.id, { syncOptions: options });
            return { ...answer, applied: false, note: 'Placed for real, the dub did not come out as measured, so the one before was put back with its settings.' };
          }
          return { ...answer, applied: true, dub: drift && driftForAi(drift), note: 'The dub is placed anew from the same takes; no line was voiced. Auto-fix runs over it now if it is on. Undo in the app brings the old one back.' };
        });
        return { ...summaryOf(job), next: 'Trying settings on the real takes; a long dub takes a few minutes. Ask dhvani_app_project_status until task.state is done.' };
      }
      case 'auto_fix_report': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        const run = autoFixRunsRef.current[job.id];
        const current = run && run.epoch === (job.syncEpoch ?? null) ? run : null;
        return autoFixForAi(job, current, autoRetakeOffer(job, autoRetakeLimitsOf(readOptions(job.syncOptions)), autoFixRunsRef.current));
      }
      case 'auto_fix': {
        const job = projectFor(args.projectId);
        if (!job.syncBank || !job.syncBaseReport) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
        if (syncRunRef.current?.projectId === job.id || aiLiveRef.current.syncTakesBusy?.jobId === job.id) throw new Error('A dub or retake is running on this project; wait until it is done.');
        const options = readOptions(job.syncOptions);
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        if (args.undo === true) {
          const run = autoFixRunsRef.current[job.id];
          if (!run || run.undone) throw new Error('There is no Auto-fix to undo on this dub.');
          undoAutoFix(job.id);
          await waitFor(() => Boolean(autoFixRunsRef.current[job.id]?.undone));
          const now = queueRef.current.find((j) => j.id === job.id) ?? job;
          return { ...autoFixForAi(now, autoFixRunsRef.current[job.id], null), note: 'Every line Auto-fix changed and nobody touched since is back as Sync left it. Takes voiced stay with their lines.' };
        }
        const limits = autoFixLimitsOf({ ...options, ...(args.move !== undefined && { autoFixMove: args.move }), ...(args.stretch !== undefined && { autoFixStretch: args.stretch }) }, fitsToVoice());
        const run = await runAutoFix(job.id, limits);
        if (!run) throw new Error('Auto-fix could not run: the project is busy. Try again when it is done.');
        const now = queueRef.current.find((j) => j.id === job.id) ?? job;
        return autoFixForAi(now, run, autoRetakeOffer(now, autoRetakeLimitsOf(options), autoFixRunsRef.current));
      }
      case 'auto_retake': {
        const job = projectFor(args.projectId);
        const run = autoFixRunsRef.current[job.id];
        if (!run || run.epoch !== (job.syncEpoch ?? null) || run.undone) throw new Error('Run dhvani_app_auto_fix on this dub first: retakes are for the lines it left.');
        if (run.retake) throw new Error('Auto-fix already retook lines on this dub. dhvani_app_auto_fix_report shows how it went.');
        const options = readOptions(job.syncOptions);
        const limits = autoRetakeLimitsOf({ ...options, ...(args.perLine !== undefined && { autoFixRetakes: args.perLine }), ...(args.ceiling !== undefined && { autoFixCredits: args.ceiling }) });
        const offer = autoRetakeOffer(job, limits, autoFixRunsRef.current);
        if (!offer) throw new Error('No line Auto-fix left could be fixed by a new read (only too long, too short, silent or cut-off lines are).');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        runAiTask(job.id, 'auto-fix retakes', async () => {
          const finished = await runAutoRetake(job.id, autoFixLimitsOf(options, fitsToVoice()), limits);
          const now = queueRef.current.find((j) => j.id === job.id) ?? job;
          return autoFixForAi(now, finished ?? autoFixRunsRef.current[job.id], null);
        });
        return { ...summaryOf(job), retakeOffer: offer, next: `Retaking ${offer.lines} line(s). Ask dhvani_app_project_status until task.state is done; task.result is what Auto-fix did.` };
      }
      case 'undo': {
        const job = projectFor(args.projectId);
        const history = projectHistoryOf(job);
        const step = history?.steps[history.at];
        if (!history || !step || history.at <= 0) throw new Error('There is nothing to undo in this project.');
        const wanted = typeof args.undoKey === 'string' && args.undoKey ? args.undoKey : null;
        if (wanted ? step.key !== wanted : !isAiStep(step.key)) {
          throw new Error(
            wanted
              ? `The project was changed after that AI change (its last change is "${step.label}"), so undoing now would take back that later change. The user can go back in the app's undo history.`
              : `The last change in this project ("${step.label}") was not made by an AI app, so it is not undone from here. The user can undo it in the app.`
          );
        }
        const live = aiLiveRef.current;
        if (syncRunRef.current?.projectId === job.id || live.dubQueue.some((d) => d.jobId === job.id) || live.syncTakesBusy?.jobId === job.id || WORKING.has(job.status)) {
          throw new Error('A dub or retake is running on this project. Undo when it is done.');
        }
        // An AI app's own change is taken back even when it was the dub.
        await goToHistoryStepRef.current(job.id, -1, { pastDub: true });
        const moved = await waitFor(() => {
          const now = queueRef.current.find((j) => j.id === job.id);
          return Boolean(now && projectHistoryOf(now)?.at !== history.at);
        });
        if (!moved) throw new Error('Dhvani did not undo it; the app may show why.');
        return { ...summaryOf(job), undone: step.label, note: 'Undone in Dhvani, as the user\'s Undo does. The user can Redo it there.' };
      }
      case 'translate': {
        const job = projectFor(args.projectId);
        if (!hasTranscript(job.segments || [])) throw new Error('This project has no transcript yet. Run dhvani_app_transcribe first.');
        if (job.translationRun) return { ...summaryOf(job), note: 'Already translating.' };
        if (syncRunRef.current?.projectId === job.id || aiLiveRef.current.dubQueue.some((d) => d.jobId === job.id)) throw new Error('A dub is running on this project; wait until it is done.');
        const hasWords = job.segments.some((seg) => (seg.textTarget ?? seg.targetText ?? '').trim());
        if (hasWords && args.replace !== true) {
          throw new Error('This project already has dub words. Translating again replaces every line. Ask the user, then call again with replace: true.');
        }
        const mode = (['full', 'fast', 'natural', 'flow', 'threeStep'] as const).find((m) => m === args.mode) ?? 'full';
        const options = { fast: mode === 'fast', natural: mode === 'natural' || mode === 'flow', pausesAfter: mode === 'flow', threeStep: mode === 'threeStep' };
        const prompt = typeof args.prompt === 'string' && args.prompt.trim() ? args.prompt.trim() : undefined;
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        await new Promise((resolve) => setTimeout(resolve, 100));
        runAiTask(job.id, 'translating', async () => {
          const live = aiLiveRef.current;
          if (prompt) await live.handleRetranslateWithPrompt(prompt, options);
          else await live.handleTranslateTranscript(options);
          const now = queueRef.current.find((j) => j.id === job.id) ?? job;
          const translated = now.segments.filter((seg) => (seg.textTarget ?? seg.targetText ?? '').trim()).length;
          if (!translated) throw new Error('The translation did not finish; Dhvani shows why.');
          return {
            mode,
            translated,
            of: now.segments.length,
            untranslatedLines: (now.untranslatedCueIds || []).map((id) => now.segments.findIndex((seg) => String(seg.id) === String(id)) + 1).filter((n) => n > 0),
            ...(now.translationWarning ? { warning: now.translationWarning } : {}),
            note: 'Read the lines, then dhvani_app_qa_report. The user undoes a translation in the app.',
          };
        });
        return { ...summaryOf(job), next: `Translating (${mode}). Ask dhvani_app_project_status until task.state is done.` };
      }
      case 'glossary': {
        const language = typeof args.language === 'string' ? args.language.trim().toLowerCase() : '';
        const terms = getGlossaryTerms().filter((t) => !language || !t.language || t.language.toLowerCase() === language);
        return { terms, note: 'keep: never translated (target is what must appear, blank = the source as is). prefer: the house rendering (target) instead of the forbidden ones. Used by translation and QA.' };
      }
      case 'glossary_add': {
        const given = Array.isArray(args.terms) ? args.terms : [];
        if (!given.length) throw new Error('Give at least one term.');
        const added: unknown[] = [];
        const skipped: { source: unknown; reason: string }[] = [];
        const have = getGlossaryTerms();
        for (const raw of given) {
          const made = glossaryTermFrom(raw);
          if ('error' in made) {
            skipped.push({ source: (raw as { source?: unknown })?.source ?? null, reason: made.error });
            continue;
          }
          const same = have.find((t) => t.source.toLowerCase() === made.term.source.toLowerCase() && (t.language || '') === (made.term.language || ''));
          if (same) {
            skipped.push({ source: made.term.source, reason: `Already in the glossary (id ${same.id}); remove it first to change it.` });
            continue;
          }
          added.push(addGlossaryTerm(made.term));
        }
        return { added, skipped };
      }
      case 'glossary_remove': {
        const ids = (Array.isArray(args.ids) ? args.ids : []).map(String);
        const have = new Set(getGlossaryTerms().map((t) => t.id));
        const missing = ids.filter((id) => !have.has(id));
        ids.filter((id) => have.has(id)).forEach(removeGlossaryTerm);
        return { removed: ids.length - missing.length, ...(missing.length ? { notFound: missing } : {}) };
      }
      case 'read_line_tags': {
        const job = projectFor(args.projectId);
        const language = job.language || selectedLanguage;
        return lineTagsForAi(job, language, expressionTagsOf(job), Number(args.from) || 1, Number(args.to) || undefined);
      }
      case 'set_line_tags': {
        const job = projectFor(args.projectId);
        if (!job.segments?.length) throw new Error('This project has no lines yet.');
        const language = job.language || selectedLanguage;
        const { entries, changed, skipped } = tagEdits(job, language, expressionTagsOf(job), args.edits);
        if (changed.length) saveExpressionTags(job.id, entries, language);
        return {
          changed,
          skipped,
          note: changed.length
            ? 'Saved as the user\'s own tags; they are voiced at the next Dub & sync or Retake of those lines, when the voice takes tags. The user can reset them in Review.'
            : 'Nothing was changed.',
        };
      }
      case 'list_takes': {
        const job = projectFor(args.projectId);
        return { projectId: job.id, lines: takesForAi(job, args.lines) };
      }
      case 'use_take': {
        const job = projectFor(args.projectId);
        const [found] = takesForAi(job, [Number(args.line)]);
        if (!found) throw new Error(`Line ${args.line} is not in the dub.`);
        const takeId = String(args.takeId || '');
        if (!found.takes.some((t) => t.takeId === takeId)) throw new Error(`Line ${args.line} has no take ${takeId}; dhvani_app_list_takes lists them.`);
        if (found.playing === takeId) return { ...found, note: 'That take is already playing.' };
        if (aiLiveRef.current.syncTakesBusy?.jobId === job.id) throw new Error('A retake is running on this project; wait until it is done.');
        await openForAi(job);
        await waitFor(() => aiLiveRef.current.activeId === job.id);
        await new Promise((resolve) => setTimeout(resolve, 100));
        aiLiveRef.current.handleUseSyncTake(found.key, takeId);
        const placed = await waitFor(() => queueRef.current.find((j) => j.id === job.id)?.syncTakes?.[found.key]?.active === takeId);
        if (!placed) throw new Error('Dhvani did not put that take in the dub; the app may show why.');
        return { ...takesForAi(queueRef.current.find((j) => j.id === job.id) ?? job, [Number(args.line)])[0], note: 'That take plays in the dub now. The user can undo it in the app.' };
      }
      default: {
        const { AI_MORE } = await import('./services/agentMore');
        if (!Object.hasOwn(AI_MORE, tool)) throw new Error(`Dhvani does not know the command ${tool}. Update the Dhvani app.`);
        const now = (id: string) => queueRef.current.find((j) => j.id === id);
        return AI_MORE[tool]({
          args,
          client,
          projectFor,
          now,
          open: async (job) => {
            await openForAi(job);
            if (!(await waitFor(() => aiLiveRef.current.activeId === job.id))) throw new Error('The project did not open in Dhvani.');
            // One more render: the handlers read then are the open project's.
            await new Promise((resolve) => setTimeout(resolve, 100));
            return now(job.id) ?? job;
          },
          update: updateJobWith,
          save: (id, fields) => updateJob(id, fields),
          task: runAiTask,
          buffers: (more) => setTrackBuffers((all) => ({ ...all, ...more })),
          bufferOf: (id) => trackBuffersRef.current[id],
          limitOf: videoLimitOf,
          videoOf: async (job) => (await getReviewVideo(job.id).catch(() => null)) ?? (job.file?.type?.startsWith('video/') ? job.file : null),
          languageOf: (job) => job.language || selectedLanguage,
          pauseOf: loadPassagePause,
          editLines: (projectId, edits) => runAiCommand({ id: '', tool: 'edit_lines', args: { projectId, edits }, client }),
          addFile: async (file, language) => {
            const [job] = (await handleAddFilesToQueue([file])) || [];
            if (!job) throw new Error('Dhvani could not open that file.');
            updateJob(job.id, { agent: { client, jobId: 'import' }, ...(language ? { language } : {}) });
            await openForAi(job);
            return now(job.id) ?? job;
          },
          addTaskVideo: async (file, task) => {
            const job = await handleOpenFromClickup(file, task, null);
            if (!job) throw new Error('Dhvani could not open that file.');
            await openForAi(job);
            return now(job.id) ?? job;
          },
          live: () => {
            if (!aiMoreLiveRef.current) throw new Error('Dhvani is still starting. Try again in a moment.');
            return aiMoreLiveRef.current;
          },
        });
      }
    }
  };

  // New dub: back to an empty start, with every project kept in Your projects.
  const handleResetSession = useCallback(() => {
    setActiveJobId(null);
    pauseAll();
    seekAll(0);
  }, [pauseAll, seekAll]);

  // Voice changer: a changed recording to dub, as a project of its own beside the others.
  const handleProjectFromRecording = useCallback(
    async (newAudioFile: File, newAudioBuffer: AudioBuffer) => {
      const newJob: BatchJob = {
        id: `job_${Date.now()}`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        file: newAudioFile,
        status: ProcessingStatus.READY,
        script: '',
        language: selectedLanguage,
        manualDuration: '',
        expression: 'Warm, conversational studio tone',
        pronunciations: [],
        ...newStyle(selectedLanguage),
        history: { past: [], future: [] },
        audioMetadata: null,
        audioBuffer: newAudioBuffer,
        segments: [],
        xmlOutput: '',
        validationResult: null,
        synthesizedAudioUrl: null,
        synthesizedBlob: null,
        srtUrl: null,
        srtBlob: null,
        synthAudioBuffer: null,
        errorMsg: null,
        memory: { off: [] },
      };
      try {
        const { metadata, segments } = await analyzeAudio(newAudioFile);
        newJob.audioMetadata = metadata;
        newJob.segments = segments;
      } catch {}
      await saveJobToStorage(newJob);
      // A new project goes in beside the others; nothing is deleted until the user deletes it.
      setQueue((prev) => [newJob, ...prev]);
      setActiveJobId(newJob.id);
    },
    [selectedLanguage, customPrompt, promptPresetId]
  );

  // Voice Changer: its result takes the place of the track it worked on, the synced dub or an earlier dub
  const handleSetDubbedMaster = useCallback(
    (masterBlob: Blob, masterBuffer: AudioBuffer) => {
      if (!activeJob) return;
      if (playsSynced) cancelSyncEditRender(activeJob.id);
      const masterUrl = URL.createObjectURL(masterBlob);
      // The editable dub is kept for Undo voice change; a second change keeps the first one's, the last with lines.
      const job = activeJob;
      const before =
        job.syncBank && job.syncBankBlob && job.syncBaseReport && job.syncedBlob
          ? {
              syncedBlob: job.syncedBlob,
              syncReport: job.syncReport ?? null,
              syncBank: job.syncBank,
              syncBankBlob: job.syncBankBlob,
              syncEdits: job.syncEdits ?? null,
              syncBaseReport: job.syncBaseReport,
              syncTakes: job.syncTakes ?? null,
              syncedStems: job.syncedStems ?? null,
              syncMix: job.syncMix ?? null,
            }
          : job.syncBeforeVoiceChange ?? null;
      updateJob(
        activeJob.id,
        playsSynced
          ? {
              syncedAudioBuffer: masterBuffer,
              syncedAudioUrl: masterUrl,
              syncedBlob: masterBlob,
              syncBeforeVoiceChange: before,
              // The dub is a file now, not lines in a bank: a Sync of its own for Undo.
              syncEpoch: newSyncId(),
              syncChangedVoices: null,
              // The bank is the dub before the voice changer: editing it now would undo the change.
              syncBank: null,
              syncBankBlob: null,
              syncTakes: null,
              syncEdits: null,
              syncBaseReport: null,
              status: ProcessingStatus.COMPLETED,
            }
          : { synthAudioBuffer: masterBuffer, synthesizedAudioUrl: masterUrl, synthesizedBlob: masterBlob, status: ProcessingStatus.COMPLETED }
      );
      setTrackMode('synth');
    },
    [activeJob, playsSynced, updateJob]
  );

  /** Undo voice change: the synced dub from before the whole-file change comes back, with its lines and edits. */
  const handleUndoVoiceChange = () => {
    const before = activeJob?.syncBeforeVoiceChange;
    if (!activeJob || !before) return;
    cancelSyncEditRender(activeJob.id);
    const url = URL.createObjectURL(before.syncedBlob);
    const previousUrl = activeJob.syncedAudioUrl;
    updateJob(activeJob.id, {
      ...before,
      syncEpoch: newSyncId(),
      syncedAudioUrl: url,
      syncedAudioBuffer: null,
      syncBeforeVoiceChange: null,
      status: ProcessingStatus.COMPLETED,
    });
    setSyncEditStatus(activeJob.id, { state: 'ready' });
    decodingSynthUrlRef.current = url;
    readStreamedAudioUrl(url)
      .then((buffer) => {
        if (syncedUrlOf(activeJob.id) === url) updateJob(activeJob.id, { syncedAudioBuffer: buffer });
      })
      .catch(console.warn)
      .finally(() => {
        if (decodingSynthUrlRef.current === url) decodingSynthUrlRef.current = null;
      });
    if (previousUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 5000);
  };

  /** The voice a speaker's lines are voiced in now, as Sync and retakes voice them. */
  const dubVoiceOf = (job: BatchJob, speaker: string, mainVoice: string = elVoiceId) =>
    (isMultiSpeaker(job.segments) && job.cast?.[speaker]?.voiceId) || mainVoice;

  /** The speakers whose changed voice still holds: their dub voice is still the one it was changed over. Null when none. */
  const changedVoicesStill = (job: BatchJob, mainVoice: string = elVoiceId): ChangedVoices | null => {
    const kept = Object.entries(job.syncChangedVoices || {}).filter(([speaker, voice]) => voice.over === dubVoiceOf(job, speaker, mainVoice));
    return kept.length > 0 ? Object.fromEntries(kept) : null;
  };

  /** A speaker's changed voice, while it holds: what their retakes are changed into. */
  const changedVoiceOf = (job: BatchJob, speaker: string, key?: string): ChangedVoice | null => {
    const voice = changedVoicesStill(job)?.[speaker] ?? null;
    // Only some of their lines were changed: a line still in the dub voice is retaken in the dub voice.
    if (!voice?.some || !key) return voice;
    const kept = job.syncTakes?.[key];
    return takeIsIn(kept?.takes.find((t) => t.id === kept.active), voice) ? voice : null;
  };

  /** Changed voices as the voice changer takes them, each speaker with their own settings. */
  const voicesToChange = (voices: ChangedVoices): SpeakerVoices =>
    Object.fromEntries(Object.entries(voices).map(([speaker, v]) => [speaker, { voiceId: v.voiceId, name: v.name, settings: v.settings }]));

  /** The dub rendered again as the project has it now. */
  const renderDubOf = (jobId: string, delay = 0, how?: { evenHeld?: boolean }) => {
    const now = queueRef.current.find((j) => j.id === jobId);
    if (!now?.syncBank || !now.syncBankBlob || !now.syncBaseReport) return;
    scheduleSyncEditRender(
      jobId,
      { bank: now.syncBank, bankBlob: now.syncBankBlob, baseReport: now.syncBaseReport, edits: now.syncEdits || null, sourceDuration: sourceDurationOf(now), source: now.audioBuffer },
      delay,
      how
    );
  };

  /** Copies of lines that play the line's old samples as their own play its new ones. */
  const copiesWith = (edits: SyncEdits | null | undefined, was: SyncBank, is: SyncBank) => {
    const moved = new Map<number, { bankStart: number; gain: number }>();
    was.lines.forEach((line, n) => {
      const next = is.lines[n];
      if (next && next.key === line.key && next.bankStart !== line.bankStart) moved.set(line.bankStart, { bankStart: next.bankStart, gain: next.gain });
    });
    return moved.size > 0 ? moveCopyAudio(edits, (bankStart) => moved.get(bankStart) ?? bankStart) : edits || null;
  };

  /**
   * A voice changer run over lines of the synced dub: what is finished goes in
   * the bank as takes of their lines while the run goes on, each as long as
   * before, so every line keeps its place and its edits. All of it is one Undo
   * step; the dub is rendered with it at the end.
   */
  const runInDub = async (
    jobId: string,
    run: (commit: (changed: ChangedLine[]) => Promise<string[]>) => Promise<{ changed: number; failed: number; error: Error | null }>,
    step = { label: 'Voice changer', key: `${RUN_KEY}voice-changer-${newSyncId()}` }
  ): Promise<{ changed: number; error: string | null }> => {
    const jobNow = () => queueRef.current.find((j) => j.id === jobId);
    let bankPut: string | null = null;
    // The queue has a change a render later.
    const settled = () => (bankPut ? waitFor(() => jobNow()?.syncBank?.bankId === bankPut) : Promise.resolve(true));
    const commit = async (changed: ChangedLine[]) => {
      await settled();
      for (let tries = 0; ; tries++) {
        const now = jobNow();
        if (!now?.syncBank || !now.syncBankBlob || !now.syncBaseReport) throw new Error('This dub no longer has its lines, so the changed ones could not be put in it.');
        const put = await putChangedLines({ bank: now.syncBank, bankBlob: now.syncBankBlob, takes: now.syncTakes, report: now.syncBaseReport, changed });
        // A Sync or a take picked while the lines were sent: put in what the dub is now.
        if (jobNow()?.syncBank?.bankId !== now.syncBank.bankId && tries < 3) continue;
        const edits = copiesWith(now.syncEdits, now.syncBank, put.bank);
        updateJob(jobId, { syncBank: put.bank, syncBankBlob: put.bankBlob, syncTakes: put.takes, ...(edits !== (now.syncEdits || null) && { syncEdits: edits }) }, step);
        bankPut = put.bank.bankId;
        setSyncEditStatus(jobId, { state: 'pending' });
        return put.lost;
      }
    };
    const { changed, error } = await run(commit);
    refreshQuota();
    await settled();
    if (bankPut) renderDubOf(jobId);
    return { changed, error: error?.message ?? null };
  };

  /**
   * Changes `lines` of the synced dub into `voices` (runInDub). `remember`
   * keeps the voices as the speakers' changed voices, for their retakes;
   * `busy` marks each line busy while it changes.
   */
  const changeSyncLines = async (
    jobId: string,
    bank: SyncBank,
    bankBlob: Blob,
    lines: SyncBankLine[],
    voices: SpeakerVoices,
    {
      settings,
      remember = false,
      busy = false,
      onLine,
      signal,
      step = { label: 'Voice changer', key: `${RUN_KEY}voice-changer-${newSyncId()}` },
    }: { settings?: VoiceChangeSettings; remember?: boolean; busy?: boolean; onLine?: (key: string, progress: LineProgress) => void; signal?: AbortSignal; step?: { label: string; key: string } } = {}
  ): Promise<{ changed: number; error: string | null }> => {
    const fallback = settings ?? Object.values(voices).find((v) => v.settings)?.settings;
    const job = queueRef.current.find((j) => j.id === jobId);
    if (!fallback || lines.length === 0 || !job?.syncBaseReport) return { changed: 0, error: null };
    const report = job.syncBaseReport;
    const result = await runInDub(jobId, (commit) =>
      voiceChangeLines(
        { bank, bankBlob, lines, takes: job.syncTakes, report, voices, settings: fallback },
        {
          apiKey: elApiKey,
          signal,
          commit,
          onLine: (key, progress) => {
            if (busy && progress.state === 'changing') setSyncTakesBusy({ jobId, key });
            onLine?.(key, progress);
          },
        }
      ),
      step
    );
    if (busy) setSyncTakesBusy((now) => (now?.jobId === jobId ? null : now));
    const now = queueRef.current.find((j) => j.id === jobId);
    if (remember && result.changed > 0 && now?.syncBank && now.syncBaseReport) {
      const playing = lineVoiceIds(now.syncBank, now.syncTakes);
      const linesIn = (speaker: string, voiceId: string) => now.syncBank!.lines.filter((l) => l.speaker === speaker && playing[l.key] === voiceId).length;
      const remembered: ChangedVoices = { ...(now.syncChangedVoices || {}) };
      for (const speaker of new Set(lines.map((l) => l.speaker))) {
        const v = voices[speaker];
        const had = remembered[speaker];
        // One line tried in another voice doesn't take the place of the voice the rest are in.
        if (had && had.voiceId !== v.voiceId && linesIn(speaker, had.voiceId) > linesIn(speaker, v.voiceId)) continue;
        const { some: _some, ...voice } = { voiceId: v.voiceId, name: v.name, settings: v.settings ?? fallback, over: dubVoiceOf(now, speaker), some: false };
        remembered[speaker] = { ...voice, ...(onlySomeIn(now.syncBank, now.syncBaseReport, now.syncTakes, speaker, voice) && { some: true }) };
      }
      updateJob(jobId, { syncChangedVoices: remembered }, step);
    }
    return result;
  };

  /**
   * Voice changer: the lines asked for of the synced dub, changed into their
   * speaker's voice or given an effect, each keeping its place and its edits.
   * The old voice stays in each line's takes. The speakers keep the voice:
   * their retakes are changed into it too.
   */
  const handleVoiceChangerRun = async (
    what: { voices: SpeakerVoices; settings: VoiceChangeSettings } | { effect: VoiceEffect },
    { keys, onLine, signal, step }: { keys: string[]; onLine: (key: string, progress: LineProgress) => void; signal: AbortSignal; step?: { label: string; key: string } }
  ): Promise<{ changed: number; error: string | null }> => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBankBlob || !job.syncBaseReport) return { changed: 0, error: 'This dub has no synced lines to change.' };
    const { syncBank: bank, syncBankBlob: bankBlob, syncBaseReport: report } = job;
    const lines = bank.lines.filter((line) => keys.includes(line.key));
    if ('effect' in what) return runInDub(job.id, (commit) => effectOnLines({ bank, bankBlob, lines, takes: job.syncTakes, report, effect: what.effect }, { commit, onLine, signal }), step);
    return changeSyncLines(job.id, bank, bankBlob, lines.filter((line) => what.voices[line.speaker]), what.voices, { settings: what.settings, remember: true, onLine, signal, step });
  };

  /** Voice changer: lines back in the take they were changed from, where they are, edits kept. */
  const handleVoiceChangerBack = (keys: string[], step: { label: string; key?: string } = { label: 'Old voice back' }) => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBankBlob || !job.syncBaseReport) return;
    const back = putLinesBack(job.syncBank, job.syncTakes, keys);
    const edits = copiesWith(job.syncEdits, job.syncBank, back.bank);
    updateJob(job.id, { syncBank: back.bank, syncTakes: back.takes, ...(edits !== (job.syncEdits || null) && { syncEdits: edits }) }, step);
    scheduleSyncEditRender(job.id, { bank: back.bank, bankBlob: job.syncBankBlob, baseReport: job.syncBaseReport, edits, sourceDuration: sourceDurationOf(job), source: job.audioBuffer }, 0);
  };

  /** Voice changer: lines to check, listened to and kept. */
  const handleVoiceChangerKeep = (keys: string[], step: { label: string; key?: string } = { label: 'Changed line kept' }) => {
    if (activeJob) updateJob(activeJob.id, { syncTakes: keepCheckedLines(activeJob.syncTakes, keys) }, step);
  };

  aiMoreLiveRef.current = {
    handleSyncEditsChange,
    handleArrangeV1,
    handleWholeEdit,
    handleVideoInsertsChange,
    handleVoiceChangerRun,
    handleVoiceChangerBack,
    handleVoiceChangerKeep,
    fileMakers,
    availableVoices,
    refreshVoices: fetchVoices,
    memoryKeep: appMemory.keep,
    memoryAbout: appMemory.about,
    memoryStyle: appMemory.styleFor,
  };

  /**
   * Change voice, on one take of a line (TakesPanel): the take put through
   * the voice changer into the speaker's changed voice, at its own length,
   * as a new take. The take in the dub is replaced where it is, its edits
   * kept; any other stays a take to use.
   */
  const handleChangeTakeVoice = async (key: string, takeId: string) => {
    const job = activeJob;
    if (!job?.syncBank || !job.syncBankBlob || !job.syncBaseReport || syncTakesBusy?.jobId === job.id) return;
    const line = job.syncBank.lines.find((l) => l.key === key);
    const unit = job.syncBaseReport.units.find((u) => u.key === key);
    const voice = line ? changedVoiceOf(job, line.speaker) : null;
    if (!line || !unit || !voice) return;
    const take = takesOf(job.syncTakes, line, unit).takes.find((t) => t.id === takeId);
    if (!take || takeIsIn(take, voice)) return;
    setSyncTakesBusy({ jobId: job.id, key });
    try {
      const changed = await voiceChangeTakes({ bank: job.syncBank, bankBlob: job.syncBankBlob, takes: [take], voice }, { apiKey: elApiKey });
      refreshQuota();
      const next = changed.takes[0];
      if (next === take) throw new Error('The voice changer gave this take back silent.');
      const now = queueRef.current.find((j) => j.id === job.id);
      if (!now?.syncBank || now.syncBank.bankId !== job.syncBank.bankId || !now.syncBaseReport) return;
      const nowLine = now.syncBank.lines.find((l) => l.key === key) || line;
      const kept = takesOf(now.syncTakes, nowLine, unit);
      // The take in the dub, playing its own samples: the line plays the new ones in their place, every edit kept.
      const inPlace = kept.active === takeId && nowLine.bankStart === take.bankStart && nowLine.length === take.length;
      const bank = {
        ...now.syncBank,
        bankId: changed.bank.bankId,
        lines: inPlace ? now.syncBank.lines.map((l) => (l.key === key ? { ...l, bankStart: next.bankStart, gain: next.gain, hash: next.hash } : l)) : now.syncBank.lines,
      };
      const voiced: BatchJob = {
        ...now,
        syncBank: bank,
        syncBankBlob: changed.bankBlob,
        syncTakes: { ...(now.syncTakes || {}), [key]: { takes: [...kept.takes, next], active: inPlace ? next.id : kept.active } },
      };
      // Copies playing this take as their own play it in the new voice.
      const copyEdits = moveCopyAudio(now.syncEdits, (bankStart) => (bankStart === take.bankStart ? { bankStart: next.bankStart, gain: next.gain } : bankStart));
      const copiesMoved = copyEdits !== (now.syncEdits ?? null);
      if (copiesMoved) voiced.syncEdits = copyEdits;
      // The take in the dub but moved since (another take's place): it goes in as a take is used.
      const put = !inPlace && kept.active === takeId ? takeInDub(voiced, key, next.id) : null;
      updateJob(job.id, { syncBank: voiced.syncBank, syncBankBlob: voiced.syncBankBlob, syncTakes: voiced.syncTakes, ...(copiesMoved && { syncEdits: copyEdits }), ...put?.updates });
      if (put) {
        void holdingRender(job.id, () => {
          scheduleSyncEditRender(job.id, put.render, 0);
          return makeRoomForTake(job.id, key, next.id);
        });
      } else if (inPlace || copiesMoved) {
        scheduleSyncEditRender(
          job.id,
          { bank, bankBlob: changed.bankBlob, baseReport: now.syncBaseReport, edits: copyEdits, sourceDuration: sourceDurationOf(now), source: now.audioBuffer },
          0
        );
      }
    } catch (err: any) {
      if (err?.code === 'cancelled') return;
      reportError(err, { title: `This take could not be changed into ${voice.name}`, safe: 'The takes this line had are kept.' });
    } finally {
      setSyncTakesBusy((busy) => (busy?.jobId === job.id ? null : busy));
    }
  };

  /** Stop changing a speaker's retakes into their changed voice: what was changed stays changed. */
  const handleForgetChangedVoice = (speaker: string) => {
    const job = activeJob;
    if (!job?.syncChangedVoices?.[speaker]) return;
    const { [speaker]: _gone, ...rest } = job.syncChangedVoices;
    updateJob(job.id, { syncChangedVoices: Object.keys(rest).length > 0 ? rest : null });
  };

  /** What the voice changer needs to change the synced dub line by line; null for a dub that isn't synced. */
  const voiceChangeLineByLine = useMemo(() => {
    if (!isVoiceChangerOpen || !activeJob?.syncBank || !activeJob.syncBankBlob || !activeJob.syncBaseReport) return null;
    const lines = voiceLines(activeJob.syncBank, activeJob.syncEdits, activeJob.syncTakes, activeJob.syncBaseReport);
    return {
      projectId: activeJob.id,
      lines,
      dubVoices: Object.fromEntries([...new Set(lines.map((line) => line.speaker))].map((speaker) => [speaker, dubVoiceOf(activeJob, speaker)])),
      bankBlob: activeJob.syncBankBlob,
      sampleRate: activeJob.syncBank.sampleRate,
      float: activeJob.syncBank.float,
    };
  }, [isVoiceChangerOpen, activeJob?.syncBank, activeJob?.syncBankBlob, activeJob?.syncBaseReport, activeJob?.syncEdits, activeJob?.cast, activeJob?.syncTakes, elVoiceId]);

  /** The finished dub (the synced one once there is one), which is what the voice changer works on (not the source speech). */
  const voiceChangerBuffer = (playsSynced ? activeJob?.syncedAudioBuffer : activeJob?.synthAudioBuffer) || null;
  // Read through a ref inside the memo, so no closure names the buffer (see liveOriginalRef).
  const voiceChangerBufferRef = useRef(voiceChangerBuffer);
  voiceChangerBufferRef.current = voiceChangerBuffer;
  const voiceChangerBlob = (playsSynced ? activeJob?.syncedBlob : activeJob?.synthesizedBlob) || null;
  const voiceChangerDubFile = useMemo(() => {
    if (!isVoiceChangerOpen || !activeJob) return null;
    const buffer = voiceChangerBufferRef.current;
    const decoded = decodedBuffer(buffer);
    const blob = voiceChangerBlob || (decoded ? audioBufferToWav(decoded) : null);
    if (!blob) return null;
    const name = `dhvani_${activeJob.language || 'dubbed'}_${playsSynced ? 'synced' : 'dub'}.${audioFileExtension(blob)}`;
    return new File([blob], name, { type: blob.type || 'audio/wav' });
  }, [isVoiceChangerOpen, voiceChangerBlob, voiceChangerBuffer, playsSynced, activeJob?.language]);

  /** The dub script, offered as a starting text in the text-to-speech studio. */
  const ttsProjectScript = useMemo(() => {
    if (!isTextToSpeechOpen || !activeJob) return undefined;
    return activeJob.segments?.length ? buildSpeechScript(activeJob.segments) : activeJob.script?.trim();
  }, [isTextToSpeechOpen, activeJob]);

  // Once ElevenLabs cues exist, local VAD re-segmentation would discard their
  // text, so the pause-sensitivity control is only offered before transcription.
  const activeJobHasTranscript = Boolean(
    activeJob?.segments?.some((seg) => (seg.textSource || seg.textTarget || '').trim())
  );

  // Resegment Audio based on Pause Sensitivity Slider. A sensitivity (or a
  // starting point) sets the whole gate again, so it drops any Advanced gate.
  const resegmentActiveJob = useCallback(
    (newSensitivity: number, gate: PauseGate | null) => {
      if (!activeJob) return;
      updateJob(activeJob.id, {
        ...(activeJob.audioBuffer
          ? { segments: resegmentAudioBuffer(activeJob.audioBuffer, newSensitivity, activeJob.segments, gate) }
          : {}),
        analysisSensitivity: newSensitivity,
        analysisGate: gate,
      });
    },
    [activeJob, updateJob]
  );
  const handleSensitivityChange = useCallback(
    (newSensitivity: number) => resegmentActiveJob(newSensitivity, null),
    [resegmentActiveJob]
  );
  const handlePauseGateChange = useCallback(
    (gate: PauseGate | null) => resegmentActiveJob(activeJob?.analysisSensitivity ?? 50, gate),
    [resegmentActiveJob, activeJob?.analysisSensitivity]
  );

  return (
    <div
      className="flex flex-col min-h-screen font-sans selection:bg-indigo-500 selection:text-white bg-slate-950 text-slate-100"
    >
      {/* Hidden Audio Elements for Reference & Synth */}
      {/* Keyed by URL: a new file is a new element, so no stale position or pending play carries over. */}
      {sourceAudioUrl && <audio key={`${soundGeneration}:${sourceAudioUrl}`} ref={sourceAudioRef} muted={activeStep === 2 && reviewMuted} src={sourceAudioUrl} preload="auto" />}
      {synthAudioUrl && <audio key={`${soundGeneration}:${synthAudioUrl}`} ref={synthAudioRef} muted={activeStep === 2 && reviewMuted} src={synthAudioUrl} preload="auto" />}

      <ErrorPopup onAddKey={backendSettings?.canSaveKeys ? () => setIsApiSettingsOpen(true) : undefined} />
      <ArchiveNotice />
      {clickupExpertOpen && (
        <ClickupExpertWindow
          projects={queue}
          paused={Boolean(clickupTask)}
          onOpenTask={setClickupTask}
          onOpenProject={(id) => {
            setClickupExpertOpen(false);
            handleSelectJob(id);
          }}
          onClose={() => setClickupExpertOpen(false)}
        />
      )}
      {clickupTask && (
        <ClickupImportWindow
          task={clickupTask}
          onClose={() => setClickupTask(null)}
          onStart={(file, task, script) => {
            setClickupTask(null);
            setClickupExpertOpen(false);
            void handleOpenFromClickup(file, task, script);
          }}
        />
      )}
      <ExportFrame
        after={
          activeJob?.segments?.length && activeJob.targetSource !== 'pending' ? (
            <StyleAsk
              key={activeJob.id}
              projectId={activeJob.id}
              projectName={projectName(activeJob)}
              language={activeJob.language || selectedLanguage}
              book={bookOf(projectStyle.promptPresetId, activeJob.language || selectedLanguage)}
              styleName={ownStyleName(projectStyle.promptPresetId, activeJob.language || selectedLanguage)}
              job={activeJob}
            />
          ) : null
        }
      />
      <BatchDubWindow
        voices={availableVoices}
        voicesLoading={!voicesSettled}
        mainVoice={activeVoiceEngine === 'elevenlabs' ? usualVoiceId : null}
        modelId={elModelId}
        creditFactor={elModels.find((m) => m.model_id === elModelId)?.token_cost_factor ?? 1}
        creditsLeft={elevenLabsQuota && !elevenLabsQuota.extraCredit ? Math.max(0, elevenLabsQuota.limit - elevenLabsQuota.used) : null}
        usedVoices={(language) => voicesUsedIn(queueRef.current, language)}
        onOpenDub={handleOpenBatchDub}
      />
      {renderQueueOpen && (
        <RenderQueueWindow
          onRenderAll={() => void runRenderQueue()}
          onStop={stopRenderQueue}
          onError={(err) => reportError(err, { title: 'Could not show the file', safe: 'The file and the queue are unchanged.' })}
        />
      )}
      {archiveOpen && (
        <ArchiveWindow
          job={activeJob}
          onClose={() => setArchiveOpen(false)}
          actions={archiveActions}
        />
      )}

      <OpenProjectJsonPanel
        pending={pendingProjectJson}
        measure={measureProjectMedia}
        onOpen={openProjectJson}
        onCancel={() => {
          pickedMediaRef.current = null;
          setPendingProjectJson(null);
        }}
        updateName={activeJob && hasTranscript(activeJob.segments) && !pendingProjectJson?.job ? projectName(activeJob) : null}
        onUpdateInstead={() => {
          if (!pendingProjectJson || !activeJob) return;
          pickedMediaRef.current = null;
          setPendingScriptUpdate({ ...pendingProjectJson, jobId: activeJob.id });
          setPendingProjectJson(null);
        }}
      />
      <SyncAgainGuard guard={syncGuard} onLockAndSync={() => answerSyncGuard(true)} onSyncAnyway={() => answerSyncGuard(false)} onCancel={() => setSyncGuard(null)} />
      <SyncFromScratchConfirm confirm={scratchConfirm} onSync={answerScratchConfirm} onCancel={() => setScratchConfirm(null)} />
      <UpdateScriptPanel
        preview={scriptUpdatePreview}
        onUpdate={applyScriptUpdate}
        onOpenAsNew={() => {
          if (!pendingScriptUpdate) return;
          const { jobId: _target, ...read } = pendingScriptUpdate;
          setPendingScriptUpdate(null);
          setPendingProjectJson(read);
        }}
        onCancel={() => setPendingScriptUpdate(null)}
      />

      {/* What the app has to say comes over the page's corner, never in a row of its own: that moved the whole page (2026-12-31).
          Before the header, so what drops from the header lies over them. */}
      <PageNotes>
      {/*
        Setup banner: a missing key or a stopped backend is a configuration
        problem, so say so up front rather than failing on the first upload.
      */}
      {backendChecked && !needsSetup && backendIssue && hiddenIssue !== backendIssue.title && (
        <PageNote tone="amber">
          <AlertTriangle data-note-mark="" className="w-4 h-4 shrink-0 self-start mt-0.5" />
          <p className="min-w-0 flex-[1_1_80%] text-slate-200 leading-snug">
            <span className="font-semibold">{backendIssue.title}</span>{' '}
            <span className="text-slate-400">{backendIssue.detail}</span>
          </p>
          {backendSettings?.canSaveKeys && backendHealth && (!backendHealth.elevenLabsConfigured || !backendHealth.geminiConfigured) && (
            <button
              type="button"
              onClick={() => setIsApiSettingsOpen(true)}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 text-xs font-semibold cursor-default"
            >
              Add keys
            </button>
          )}
          <button type="button" onClick={() => setHiddenIssue(backendIssue.title)} className="shrink-0 px-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-200 text-xs cursor-default">
            Dismiss
          </button>
        </PageNote>
      )}

      {/* Projects that could not be read at start: still on this computer, nothing deleted; the rest are open as usual. */}
      {unreadableProjects.length > 0 && (
        <PageNote tone="amber">
          <AlertTriangle data-note-mark="" className="w-4 h-4 shrink-0 self-start mt-0.5" />
          <p className="min-w-0 flex-[1_1_80%] text-slate-200 leading-snug">
            <span className="font-semibold">
              {unreadableProjects.length === 1 ? '1 project' : `${unreadableProjects.length} projects`} could not be opened.
            </span>{' '}
            <span className="text-slate-400">
              {unreadableProjects.length === 1 ? 'It is' : 'They are'} still on this computer and nothing was deleted; your other projects are here as usual.
            </span>
          </p>
          <button
            type="button"
            onClick={() => setUnreadableProjects([])}
            className="shrink-0 px-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-200 text-xs cursor-default"
          >
            Dismiss
          </button>
        </PageNote>
      )}

      {/* A save to this computer failed: the work is only in this window until one succeeds. */}
      {saveFailure && (
        <PageNote tone="rose">
          <AlertTriangle data-note-mark="" className="w-4 h-4 shrink-0 self-start mt-0.5" />
          <p className="min-w-0 flex-[1_1_80%] text-slate-200 leading-snug">
            <span className="font-semibold">
              {queue.find((j) => j.id === saveFailure.jobId)?.file?.name || 'This project'} could not be saved.
            </span>{' '}
            <span className="text-slate-400">{saveFailure.message} Until it saves, closing Dhvani loses the latest changes.</span>
          </p>
          <button
            type="button"
            onClick={retrySave}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-400 hover:bg-rose-300 text-rose-950 text-xs font-semibold cursor-default"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Save again
          </button>
          <button
            type="button"
            onClick={() => setSaveFailure(null)}
            className="shrink-0 px-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-200 text-xs cursor-default"
          >
            Dismiss
          </button>
        </PageNote>
      )}

      {/* Transcription/translation job warning that did not lose any work */}
      {activeJob?.translationWarning && (
        <PageNote tone="sky" role="status">
          <AlertTriangle data-note-mark="" className="w-4 h-4 shrink-0 self-start mt-0.5" />
          <p className="min-w-0 flex-[1_1_70%] text-slate-200 leading-snug">{activeJob.translationWarning}</p>
          {(activeJob.untranslatedCueIds?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={handleTranslateMissing}
              disabled={isTranslatingLanguage}
              className="shrink-0 -my-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-medium cursor-default inline-flex items-center gap-1.5"
            >
              <Languages className="w-3.5 h-3.5" />
              {isTranslatingLanguage ? 'Translating…' : `Translate ${activeJob.untranslatedCueIds!.length} missed line(s)`}
            </button>
          )}
          <button
            type="button"
            onClick={() => updateJob(activeJob.id, { translationWarning: null })}
            className="shrink-0 -my-1 w-7 h-7 inline-flex items-center justify-center rounded-lg text-sky-300 hover:text-white hover:bg-sky-900/60 cursor-default"
            aria-label="Hide this note"
            title="Hide this note"
          >
            <X className="w-4 h-4" />
          </button>
        </PageNote>
      )}
      </PageNotes>

      {/* Streamlined Clean Header */}
      <ProHeader
        agentChip={
          <>
            <BatchDubChip />
            <AgentJobsChip onImport={handleAgentDubDone} onOpen={handleOpenAgentProject} />
          </>
        }
        aiChip={
          <AiEditChip
            run={runAiTracked}
            job={(projectId) => queueRef.current.find((j) => j.id === projectId) ?? null}
            actions={aiActions}
          />
        }
        activeJob={activeJob}
        activeStep={videoEditStep && activeStep === 3 ? 4 : activeStep}
        onStepChange={handleStepChange}
        openUpTo={headerGate.upTo}
        lockedWhy={videoEditLocked ? { ...headerGate.why, 4: videoEditLocked } : headerGate.why}
        sourceLanguage={activeJob?.detectedLanguage || activeJob?.sourceLanguage}
        targetLanguage={activeJob?.language || selectedLanguage}
        mediaDuration={activeJob?.audioBuffer?.duration}
        activity={headerActivity}
        syncPendingCount={activeJob?.syncPendingLines?.length ?? 0}
        // ElevenLabs always transcribes, so its allowance matters whichever engine voices the dub.
        quota={elevenLabsQuota}
        cartesiaUsage={cartesiaUsage}
        gatewayUsage={gatewayUsage}
        usageUpdatedAt={usageUpdatedAt}
        usageLoading={usageLoading}
        onRefreshUsage={refreshUsage}
        voiceEngine={activeVoiceEngine}
        cartesiaReady={cartesiaConfigured}
        elevenLabsReady={Boolean(backendHealth?.elevenLabsConfigured)}
        translationReady={Boolean(backendHealth?.geminiConfigured)}
        translationSummary={translationSummary}
        voiceSummary={
          activeVoiceEngine === 'cartesia'
            ? `Cartesia ${cartesiaModelName}`
            : elModels.find((m) => m.model_id === elModelId)?.name || elModelId
        }
        translationStyleName={promptStyleName(projectStyle.promptPresetId, activeJob?.language || selectedLanguage)}
        voiceName={
          availableVoices.find((voice) => voice.voice_id === elVoiceId)?.name ??
          POPULAR_ELEVENLABS_VOICES.find((voice) => voice.id === elVoiceId)?.name ??
          null
        }
        onOpenSettings={() => setIsVoiceSettingsOpen(true)}
        /*
         * Only offered when the backend will actually accept a change. Behind a
         * proxy, or with ALLOW_KEY_SETUP=false, keys come from the environment,
         * so the button is hidden rather than opening a form that cannot save.
         */
        onOpenApiSettings={
          backendSettings?.canSaveKeys ? () => setIsApiSettingsOpen(true) : undefined
        }
        onOpenCustomPrompt={() => setStyleWindow('rules')}
        onOpenCompareTranslations={activeJob?.elevenTranslation?.lines ? () => setCompareOpen(true) : undefined}
        onOpenPhoneticKeyboard={() => {
          setKeyboardActiveSegment(activeJob?.segments?.[0] || null);
          setIsPhoneticKeyboardOpen(true);
        }}
        onOpenQueue={() => setIsQueueModalOpen(true)}
        onOpenVoiceChanger={() => setIsVoiceChangerOpen(true)}
        onOpenTextToSpeech={() => setIsTextToSpeechOpen(true)}
        onOpenPauseSensitivity={() => setIsPauseSensitivityOpen(true)}
        onOpenSyncSettings={() => setSyncSettingsRequest((n) => n + 1)}
        pauseSensitivity={activeJob?.analysisSensitivity ?? 50}
        projects={queue}
        onSelectProject={handleSelectJob}
        openProjects={openProjects}
        previousProject={previousProject !== activeJobId && queue.some((j) => j.id === previousProject) ? previousProject : null}
        projectState={projectState}
        onCloseProject={handleCloseProject}
        onResetSession={handleResetSession}
      />

      {/* First-run setup: keys straight into the machine's config, no terminal. */}
      {needsSetup && backendSettings && (
        <SetupWizard
          keySource={backendSettings.keys}
          configFile={backendSettings.configFile}
          translation={backendSettings.translation}
          server={backendSettings.server}
          ffmpegAvailable={backendHealth?.ffmpegAvailable}
          voiceEngine={activeVoiceEngine}
          dubLanguage={activeJob?.language || selectedLanguage}
          previewVoice={previewVoice}
          elevenLabsQuota={elevenLabsQuota}
          onVoiceEngineChange={handleVoiceEngineChange}
          onComplete={handleSetupComplete}
          onSkip={handleDismissSetup}
        />
      )}

      {/* Same form reopened from the header's API Settings button. */}
      {isApiSettingsOpen && backendSettings && (
        <SetupWizard
          variant="settings"
          keySource={backendSettings.keys}
          configFile={backendSettings.configFile}
          translation={backendSettings.translation}
          server={backendSettings.server}
          ffmpegAvailable={backendHealth?.ffmpegAvailable}
          voiceEngine={activeVoiceEngine}
          dubLanguage={activeJob?.language || selectedLanguage}
          previewVoice={previewVoice}
          elevenLabsQuota={elevenLabsQuota}
          initialEngine={pendingVoiceEngine ?? undefined}
          onVoiceEngineChange={handleVoiceEngineChange}
          onComplete={() => {
            setIsApiSettingsOpen(false);
            setPendingVoiceEngine(null);
            probeBackend().catch(() => {});
          }}
          onSkip={() => {
            setIsApiSettingsOpen(false);
            setPendingVoiceEngine(null);
          }}
        />
      )}

      {/* Main Express Dubbing Studio */}
      <main className="flex-1 flex flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-8 2xl:px-10 w-full mx-auto min-w-0">
        <AiMarksContext.Provider value={activeAiMarks}><AiWorkContext.Provider value={aiActions}>
        <CrashGuard name="This page" size="page" resetKey={`${activeJobId}:${activeStep}`}>
        <ExpressDubWizard
          rememberedVoices={appMemory.voices}
          memoryStyle={appMemory.styleFor}
          activeStep={activeStep}
          onStepChange={handleStepChange}
          videoEditStep={videoEditStep}
          onVideoEditStep={setVideoEditStep}
          onVideoEditLocked={setVideoEditLocked}
          activeJob={activeJob}
          onSyncOptionsChange={(projectId, options) => updateJob(projectId, { syncOptions: options })}
          syncSettingsRequest={syncSettingsRequest}
          onFileSelect={handleFilesUpload}
          onVideoFileBack={(projectId, file) => updateJob(projectId, { file })}
          onLinkFile={handleLinkFile}
          onLoadSampleSession={handleLoadSampleSession}
          targetLanguage={activeJob?.language || selectedLanguage}
          onTargetLanguageChange={handleLanguageChange}
          onOpenProject={handleSelectJob}
          projects={queue}
          onOpenProjects={() => setIsQueueModalOpen(true)}
          onOpenClickupTask={setClickupTask}
          languages={DEFAULT_LANGUAGES}
          pipelineStatus={pipelineStatus}
          elVoiceId={elVoiceId}
          onElVoiceIdChange={handleMainVoicePick}
          onAutoMainVoice={handleAutoMainVoice}
          usualVoiceId={usualVoiceId}
          availableVoices={engineVoices}
          voicesLoading={!voicesSettled}
          voiceEngine={activeVoiceEngine}
          onVoiceEngineChange={cartesiaConfigured || backendSettings?.canSaveKeys ? requestVoiceEngine : undefined}
          onOpenPhoneticKeyboard={(segment) => {
            setKeyboardActiveSegment(segment || activeJob?.segments?.[0] || null);
            setIsPhoneticKeyboardOpen(true);
          }}
          onAutoTranscribe={handleAutoTranscribe}
          onEditOnly={activeJob && !activeJob.syncReport && (activeJob.file?.type?.startsWith('video/') || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(activeJob.file?.name ?? '')) ? () => {
            const problem = startEditOnly(activeJob);
            if (problem) window.alert(problem);
          } : undefined}
          isTranscribing={isTranscribing}
          onCancelTranscription={handleCancelTranscription}
          smallerRun={activeJob ? smallerRuns[activeJob.id] ?? null : null}
          onStopSmaller={activeJob ? () => stopSmaller(activeJob.id) : undefined}
          reading={activeJob ? readings[activeJob.id] ?? null : null}
          onSmallerSeen={
            activeJob?.smallerVideo ? () => updateJob(activeJob.id, { smallerVideo: { ...activeJob.smallerVideo!, seen: true } }) : undefined
          }
          onSmallerAskAgain={
            activeJob?.smallerVideo
              ? () => {
                  saveSmallerAlways(null);
                  updateJob(activeJob.id, { smallerVideo: { ...activeJob.smallerVideo!, auto: false, seen: true } });
                }
              : undefined
          }
          openUpTo={stepGate.upTo}
          lockedWhy={stepGate.why}
          transcriptionCancelled={Boolean(activeJob && cancelledTranscriptionJob === activeJob.id)}
          ttsModelName={
            isCartesiaVoice(elVoiceId)
              ? `Cartesia ${cartesiaModelName}`
              : elModels.find((model) => model.model_id === elModelId)?.name || elModelId
          }
          elModelId={elModelId}
          onElModelIdChange={handleElModelIdChange}
          elModels={elModels}
          elApiKey={elApiKey}
          elVoiceSettings={elVoiceSettings}
          onElVoiceSettingsChange={handleElVoiceSettingsChange}
          dubEffects={dubEffects}
          onDubEffectsChange={handleDubEffectsChange}
          onSyncDub={handleSyncDub}
          onCastBeforeDub={castBeforeDub}
          usedVoices={() => voicesUsedIn(queue, activeJob?.language || selectedLanguage, activeJob?.id)}
          onSyncChangedOnly={handleSyncChangedOnly}
          onSyncFromScratch={handleSyncFromScratch}
          onSyncEditsChange={handleSyncEditsChange}
          onArrangeV1={handleArrangeV1}
          onWholeEdit={handleWholeEdit}
          onVideoInsertsChange={handleVideoInsertsChange}
          syncAudio={
            activeJob?.syncBank
              ? {
                  timelineEnd: liveEnd,
                  tracks: activeJob.syncAudioTracks || [],
                  files: trackFiles,
                  buffers: trackBuffers,
                  monitor: trackMonitor,
                  onMonitor: handleTrackMonitorChange,
                  onImport: handleImportTrackAudio,
                }
              : undefined
          }
          fileMakers={fileMakers}
          renderTrackStems={renderTrackStems}
          onUndoVoiceChange={handleUndoVoiceChange}
          syncEditStatus={syncEditStatus}
          onDubReady={dubReady}
          syncEditLive={liveDub}
          onEditTimingAudio={handleEditTimingAudio}
          onSyncEditDraft={handleSyncEditDraft}
          speakerMonitor={speakerMonitor}
          onSpeakerLevelChange={handleSpeakerLevelChange}
          onSpeakerMonitorChange={handleSpeakerMonitorChange}
          onRetrySyncEditRender={handleRetrySyncEditRender}
          isSyncing={dubbingHere || dubWaitingHere}
          syncWaitingFor={dubWaitingHere ? dubbingProjectName || 'another project' : null}
          syncProgress={dubbingHere ? syncProgress : null}
          readProgress={dubbingHere ? readProgress : null}
          isCancellingSync={dubbingHere && isCancellingSync}
          onCancelSync={handleCancelSync}
          syncPendingLines={activeJob?.syncPendingLines || []}
          syncPendingWords={activeJob?.syncPendingWords || []}
          onApplySyncLine={handleApplySyncLine}
          loadElevenCredits={loadElevenCredits}
          onRetakeSyncLines={handleRetakeSyncLines}
          onUseOfferedTake={handleUseOfferedTake}
          onKeepOfferedTake={handleKeepOfferedTake}
          onVoiceSyncTakes={handleVoiceSyncTakes}
          onRetakeSpeakerLines={handleRetakeSpeakerLines}
          speakerRetake={activeJob && speakerRetake?.jobId === activeJob.id ? speakerRetake : null}
          onStopSpeakerRetake={() => {
            speakerRetakeStopRef.current = true;
          }}
          onUseSyncTake={handleUseSyncTake}
          autoFix={activeJob && autoFixRuns[activeJob.id]?.epoch === (activeJob.syncEpoch ?? null) ? autoFixRuns[activeJob.id] : null}
          autoFixCanUndo={canUndoAutoFix(activeJob)}
          autoFixCanPutBack={(key) => canPutBackAutoFix(activeJob, key)}
          onAutoFixRun={(limits) => activeJob && startAutoFix(activeJob.id, limits)}
          autoFixWorking={Boolean(activeJob && autoFixWorking[activeJob.id])}
          onAutoFixUndo={() => activeJob && void undoAutoFix(activeJob.id)}
          onAutoFixPutBack={(key) => activeJob && putBackAutoFix(activeJob.id, [key])}
          autoFixRetakeOffer={(limits) => autoRetakeOffer(activeJob, limits)}
          onAutoFixRetake={(fix, retake) => activeJob && void runAutoRetake(activeJob.id, fix, retake)}
          onAutoFixStopRetake={() => {
            if (activeJob) autoRetakeStopRef.current[activeJob.id] = true;
          }}
          onClearSyncTakes={handleClearSyncTakes}
          changedVoiceOf={activeJob ? (speaker: string, key?: string) => changedVoiceOf(activeJob, speaker, key) : undefined}
          onChangeSyncTakeVoice={handleChangeTakeVoice}
          onForgetChangedVoice={handleForgetChangedVoice}
          syncTakesBusy={activeJob && syncTakesBusy?.jobId === activeJob.id ? syncTakesBusy.key : null}
          retakeProgress={activeJob ? retakeProgress[activeJob.id] : undefined}
          onUpdateSegment={handleUpdateSegment}
          onReplaceSegments={handleReplaceSegments}
          onApplyTranscriptSegments={handleApplyTranscriptSegments}
          onExportTranscript={handleExportTranscript}
          onPlaySegmentSolo={handlePlaySoloSegment}
          isPlaying={isPlaying}
          onTogglePlay={togglePlay}
          currentTime={currentTime}
          duration={totalDuration}
          onSeek={handleSeek}
          played={playedControl}
          trackMode={playMode}
          onTrackModeChange={changeTrackMode}
          mixerLevels={mixer.levels}
          onMixerLevelChange={mixer.setLevel}
          getTrackPeak={mixer.peakOf}
          getMainPeak={mixer.mainPeak}
          getLiveTime={getLiveTime}
          voiceExpression={voiceExpression}
          onVoiceExpressionChange={(expression: VoiceExpression) => {
            handleVoiceExpressionChange(expression);
            // Natural picked by hand: this project's tags are turned on with it.
            if (expression === 'natural' && activeJob && tagsOffOf(activeJob)) updateJob(activeJob.id, { tagsOff: false });
          }}
          expressionPrep={expressionPrep}
          expressionOfLine={
            activeJob
              ? (segment: AudioSegment) =>
                  expressionPrep ? expressionOf(expressionTagsOf(activeJob), expressionLanguage, segment, expressionRules) : handTagsOf(expressionTagsOf(activeJob), expressionLanguage, segment)
              : undefined
          }
          heardOfLine={activeJob ? (segment: AudioSegment) => heardOf(expressionTagsOf(activeJob), expressionLanguage, segment) : undefined}
          onExpressionLineReset={handleExpressionLineReset}
          tagsOff={Boolean(activeJob && tagsOffOf(activeJob))}
          onTagsOffChange={(off: boolean) => activeJob && updateJob(activeJob.id, { tagsOff: off })}
          onHearLine={activeJob?.audioBuffer ? (segment: AudioSegment) => void handleHearLine(segment) : undefined}
          hearingLine={hearingLine && activeJob && hearingLine.jobId === activeJob.id ? hearingLine : null}
          oldExpressionOfLine={expressionPrep && activeJob ? (segment: AudioSegment) => oldExpressionOf(expressionTagsOf(activeJob), expressionLanguage, segment, expressionRules) : undefined}
          onExpressionLineChange={handleExpressionLineChange}
          pace={paceView}
          syncExpressionNote={dubbingHere ? syncExpressionNote : null}
          cartesiaModelId={cartesiaVoice.modelId}
          cartesiaVoice={cartesiaVoice}
          dubMatchLoudness={dubMatchLoudness}
          onDubMatchLoudnessChange={handleDubMatchLoudnessChange}
          dubAudioQuality={dubAudioQuality}
          onDubAudioQualityChange={handleDubAudioQualityChange}
          dubQualityNotice={(activeJob && dubQualityNotices[activeJob.id]) || null}
          playbackRate={playbackRate}
          onReviewMute={setReviewMuted}
          onPlaybackRateChange={setPlaybackRate}
          onResetSession={handleResetSession}
          onDownloadWav={handleDownloadMasterWav}
          onCastChange={handleCastChange}
          onSpeakerProfileChange={handleSpeakerProfileChange}
          onApplySavedCast={handleApplySavedCast}
          onRenameSpeaker={handleRenameSpeaker}
          mixPeak={mixPeak}
          onMixPeakChange={handleMixPeakChange}
          onDownloadStem={handleDownloadStem}
          onDownloadSrt={handleDownloadMasterSrt}
          onDownloadScript={handleDownloadMasterScript}
          onUpdateJobFields={(patch) => activeJob && updateJob(activeJob.id, patch)}
          customPrompt={projectStyle.customPrompt}
          promptPresetId={projectStyle.promptPresetId}
          onRetranslateSegments={handleRetranslateWithPrompt}
          onTranslateTranscript={handleTranslateTranscript}
          elevenTranslationCard={
            // Off in API settings → the card stays hidden, unless a run on this job already started.
            activeJob && (elevenTranslationOn || activeJob.elevenTranslation) && (activeJob.detectedLanguage || activeJob.sourceLanguage || '').toLowerCase() !== (activeJob.language || '').toLowerCase() ? (
              <ElevenTranslationCard
                run={activeJob.elevenTranslation ?? null}
                targetLanguage={activeJob.language || selectedLanguage}
                seconds={sourceSecondsOf(activeJob)}
                estimate={elevenEstimate(activeJob)}
                measured={elevenRateMeasured()}
                loadCredits={loadElevenCredits}
                disabled={isTranslatingLanguage || !activeJob.file}
                canCompare={Boolean(backendHealth?.geminiConfigured)}
                onStart={startElevenTranslation}
                onCancel={() => eleven.cancel(activeJob.id)}
                onCompare={() => setCompareOpen(true)}
                onDismiss={() => updateJob(activeJob.id, { elevenTranslation: null })}
              />
            ) : undefined
          }
          voiceRate={voiceRate}
          voiceReadAs={voiceReadAs}
          commaPacesFor={commaPacesFor}
          speakerVoiceRates={voiceRates.speakers}
          fitTranslationToVoice={fitTranslationToVoice}
          onFitTranslationToVoiceChange={handleFitTranslationToVoiceChange}
          onTargetSourceChange={handleTargetSourceChange}
          onReviewHistory={handleReviewHistory}
          projectHistory={projectHistoryView}
          translationSummary={translationSummary}
          translationReady={Boolean(backendHealth?.geminiConfigured)}
          translationProgress={translationProgress}
          isTranslatingLanguage={isTranslatingLanguage}
          onCancelTranslation={activeJob ? () => cancelTranslation(activeJob.id) : undefined}
          onOpenVoiceChanger={() => setIsVoiceChangerOpen(true)}
          onChangeTimelines={(change, label, buffers) => {
            if (!activeJob) return;
            if (buffers) setTrackBuffers((all) => ({ ...all, ...buffers }));
            updateJobWith(activeJob.id, change, { label });
          }}
          onChangeVoiceOf={(file, onDone) => {
            setVoiceChangeTake({ file, onDone });
            setIsVoiceChangerOpen(true);
          }}
          onOpenTextToSpeech={() => setIsTextToSpeechOpen(true)}
          analysisSensitivity={activeJob?.analysisSensitivity ?? 50}
          onSensitivityChange={activeJobHasTranscript ? undefined : handleSensitivityChange}
        />
        </CrashGuard>
        </AiWorkContext.Provider></AiMarksContext.Provider>
      </main>

      {/* ElevenLabs still dubbing after the script page was left (Compare: Dhvani's lines came first). */}
      {activeJob?.elevenTranslation &&
        (activeJob.elevenTranslation.status === 'sending' || activeJob.elevenTranslation.status === 'dubbing') &&
        activeJob.segments.some((s) => s.textTarget || s.targetText) && (
          <div role="status" className="fixed bottom-4 right-4 z-40 flex items-center gap-2.5 pl-3 pr-1.5 py-1.5 rounded-full bg-slate-900/95 border border-indigo-500/50 shadow-xl shadow-black/40 text-[12px] text-slate-200">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-300" aria-hidden="true" />
            ElevenLabs is translating — Compare opens when it is ready
            <button
              type="button"
              onClick={() => eleven.cancel(activeJob.id)}
              title="Stop and remove this dub from ElevenLabs. Credits it already took may not come back."
              className="h-6 px-2.5 rounded-full border border-slate-600 hover:bg-slate-800 text-[11px] text-slate-200 cursor-default"
            >
              Stop
            </button>
          </div>
        )}

      {compareOpen && activeJob?.elevenTranslation?.lines && (
        <ElevenCompareWindow
          segments={activeJob.segments}
          run={activeJob.elevenTranslation}
          onPick={(ids, which) => eleven.pick(activeJob.id, ids, which)}
          onHear={(start, end) => handlePlaySoloSegment({ id: 'compare', startTime: start, endTime: end, duration: end - start })}
          onClose={() => setCompareOpen(false)}
        />
      )}

      {formatsOpen && (
        <FormatsWindow
          project={activeJob}
          length={activeJob ? videoLimitOf(activeJob) : 0}
          start={formatsOpen}
          canUse={Boolean(activeJob) && !videoEditLocked && stepGate.upTo >= 3}
          onClose={() => setFormatsOpen(null)}
        />
      )}
      {memoryOpen ? <MemoryWindow memory={appMemory} voices={availableVoices} onClose={() => setMemoryOpen(false)} /> : <MemoryCorner memory={appMemory} />}

      {/* Voice Changer Studio Modal */}
      <VoiceChangerModal
        isOpen={isVoiceChangerOpen}
        onClose={() => {
          setIsVoiceChangerOpen(false);
          setVoiceChangeTake(null);
        }}
        take={voiceChangeTake}
        dubbedAudioFile={voiceChangerDubFile}
        // A synced dub held as peaks only: the voice changer decodes its file when it opens.
        originalAudioFile={activeJob?.file || null}
        originalAudioSeconds={activeJob?.audioBuffer?.duration ?? null}
        elApiKey={elApiKey}
        availableVoices={availableVoices}
        dubVoiceId={elVoiceId}
        onNewProject={handleProjectFromRecording}
        onReplaceDub={handleSetDubbedMaster}
        onRefreshVoices={fetchVoices}
        targetLanguage={activeJob?.language || selectedLanguage}
        cartesiaAvailable={cartesiaConfigured}
        dubLines={voiceChangeLineByLine}
        onChangeLines={handleVoiceChangerRun}
        onLinesBack={handleVoiceChangerBack}
        onKeepLines={handleVoiceChangerKeep}
      />

      {/* Standalone text-to-speech studio, both engines */}
      <TextToSpeechModal
        isOpen={isTextToSpeechOpen}
        onClose={() => setIsTextToSpeechOpen(false)}
        elApiKey={elApiKey}
        availableVoices={availableVoices}
        selectedVoiceId={elVoiceId}
        elModelId={elModelId}
        dubVoiceSettings={elVoiceSettings}
        onDubVoiceSettingsChange={handleElVoiceSettingsChange}
        onDubModelIdChange={handleElModelIdChange}
        tuneStability={tuneStability}
        cartesiaAvailable={cartesiaConfigured}
        cartesiaPrefs={cartesiaVoice}
        onCartesiaPrefsChange={handleCartesiaPrefsChange}
        targetLanguage={activeJob?.language || selectedLanguage}
        projectScript={ttsProjectScript}
        onSetDubbedMaster={activeJob ? handleSetDubbedMaster : undefined}
        onGenerated={refreshQuota}
      />

      {/* How translations are written: styles, samples, and what was learned from the user's scripts */}
      {styleWindow && (
        <TranslationStyleWindow
          key={styleWindow}
          tab={styleWindow}
          onClose={() => setStyleWindow(null)}
          currentPrompt={projectStyle.customPrompt}
          currentPresetId={projectStyle.promptPresetId}
          targetLanguage={activeJob?.language || selectedLanguage}
          languages={DEFAULT_LANGUAGES}
          projects={queue}
          openId={activeJob?.id}
          teaches={activeJob?.segments?.length && activeJob.targetSource !== 'pending' && !isTranslatingLanguage ? activeJob : null}
          projectName={activeJob ? projectName(activeJob) : ''}
          onSavePrompt={handleUpdateTranslationPrompt}
          onRetranslateSegments={handleRetranslateWithPrompt}
          onRetranscribeAudio={activeJob?.file ? handleRetranscribeAudio : undefined}
          isTranslating={isTranslatingLanguage}
          translationPreview={translationProgress?.preview}
          segmentCount={activeJob?.segments?.length || 0}
          audioDuration={activeJob?.audioBuffer?.duration || 0}
        />
      )}

      {/* Indic Phonetic Keyboard Modal */}
      <PhoneticKeyboardModal
        isOpen={isPhoneticKeyboardOpen}
        onClose={() => setIsPhoneticKeyboardOpen(false)}
        targetLanguage={activeJob?.language || selectedLanguage}
        onLanguageChange={handleLanguageChange}
        activeSegmentId={keyboardActiveSegment?.id ?? null}
        segments={activeJob?.segments || []}
        onInsertTextToActiveSegment={handleInsertPhoneticText}
        onUpdateSegments={handleReplaceSegments}
        isGlobalPhoneticEnabled={isGlobalPhoneticEnabled}
        onToggleGlobalPhonetic={handleToggleGlobalPhonetic}
      />

      {/* ElevenLabs & Voice Settings Modal */}
      <VoiceSettingsModal
        isOpen={isVoiceSettingsOpen}
        onClose={() => setIsVoiceSettingsOpen(false)}
        elApiKey={elApiKey}
        elVoiceId={elVoiceId}
        onElVoiceIdChange={handleMainVoicePick}
        elModelId={elModelId}
        onElModelIdChange={handleElModelIdChange}
        elVoiceSettings={elVoiceSettings}
        onElVoiceSettingsChange={handleElVoiceSettingsChange}
        dubEffects={dubEffects}
        onDubEffectsChange={handleDubEffectsChange}
        tuneStability={tuneStability}
        onTuneStabilityChange={handleTuneStabilityChange}
        lastStabilityAdjustment={lastStabilityAdjustment}
        cartesiaReady={cartesiaConfigured}
        cartesiaPrefs={cartesiaVoice}
        onCartesiaPrefsChange={handleCartesiaPrefsChange}
        availableVoices={engineVoices}
        isLoadingVoices={isLoadingVoices}
        onRefreshVoices={fetchVoices}
        targetLanguage={activeJob?.language || selectedLanguage}
        previewText={(() => {
          const seg = activeJob?.segments?.find((s) => (s.textTarget || s.targetText || '').trim());
          return seg ? seg.textTarget || seg.targetText : undefined;
        })()}
        /* The key itself is edited in API Settings; this only links across. */
        onOpenApiSettings={
          backendSettings?.canSaveKeys
            ? () => {
                setIsVoiceSettingsOpen(false);
                setIsApiSettingsOpen(true);
              }
            : undefined
        }
      />

      {/* Your projects: every dub, kept until the user deletes it */}
      {addVideo && (
        <AddVideoWindow
          file={addVideo.file}
          info={addVideo.info}
          encoder={addVideo.encoder}
          mode={addVideo.mode}
          onChoose={chooseAddVideo}
          onCancel={() => setAddVideo(null)}
        />
      )}

      <BatchQueueModal
        isOpen={isQueueModalOpen}
        onClose={() => setIsQueueModalOpen(false)}
        queue={queue}
        activeJobId={activeJobId}
        onSelectJob={handleSelectJob}
        onRemoveJob={handleRemoveJobFromQueue}
        onRenameJob={handleRenameJob}
        onExportJob={handleExportProject}
        onMakeSmaller={(id) => void openMakeSmaller(id)}
        onImportProject={handleImportProject}
        onClearQueue={handleClearAllQueue}
        onNewDub={activeJob ? handleResetSession : undefined}
        onAddFiles={handleAddFilesToQueue}
      />

      {/* Pause Sensitivity / VAD Detection Modal */}
      <PauseSensitivityModal
        isOpen={isPauseSensitivityOpen}
        onClose={() => setIsPauseSensitivityOpen(false)}
        sensitivity={activeJob?.analysisSensitivity ?? 50}
        onSensitivityChange={handleSensitivityChange}
        gate={activeJob?.analysisGate ?? null}
        onGateChange={handlePauseGateChange}
        segmentCount={activeJob?.segments?.length || 0}
        hasAudioBuffer={Boolean(activeJob?.audioBuffer)}
        audioBuffer={activeJob?.audioBuffer || null}
        segments={activeJob?.segments || []}
      />
    </div>
  );
}

import type { AudioEffects } from './audioEffects';
import { apiGet, apiGetAudio, apiJson, apiPutBlob, DhvaniApiError } from './apiClient';
import { sendBankAgain } from './bankUpload';
import { withJobRecovery } from './syncResult.ts';
import { AudioSegment, DubLines, DubMixReport, DubStem, MixPeakMode, SpeakerVoice } from '../types';
import { ElevenLabsVoiceSettings, StabilityAdjustment } from './elevenLabsService';
import { isCartesiaVoice, cartesiaDelivery, type CartesiaVoicePrefs } from './cartesiaService';
import { castPayload, fetchMixed } from './castService';
import { keepTermsFor } from './glossaryService';
import type { lockedLines, SyncBank } from './syncEditService';
import type { AwayLine } from './v1Arrange.ts';
import type { LinePart, PauseMark } from './linePlaces';
import { ALLOWED_OVERFLOW, isShortSpeech, LENGTHEN_FILL, SUGGESTION_MARGIN, TIGHT_SHARE } from './fitThresholds';
import { matchedLips, READ_SPREAD, sourceLipTimes, syllablesHeld, timeLine, type LinePauses, type LineTiming, type TimedWord } from './speechTiming';

/**
 * Sync: a dub voiced line by line and placed on the source's phrases, so it
 * plays in step with the original. The voice is never changed — no speed
 * change, no gain and no fades; lines are only moved and the silent pauses
 * inside them shortened (SyncJoinSettings decides how far; its two fades are
 * off unless asked for). A line too long for its slot is flagged with a
 * suggested shorter wording, and a line that ends well before the original
 * speaker stops with a fuller one; neither is ever applied by itself (see
 * server/lib/syncDub.js).
 * The dub comes back as lossless WAV.
 */

/** How tight the sync must be: lip-sync ±80 ms, phrase ±150 ms, loose ±300 ms. */
export type SyncPrecision = 'lipsync' | 'phrase' | 'loose';

export const SYNC_PRECISION_OPTIONS: { id: SyncPrecision; label: string }[] = [
  { id: 'phrase', label: 'Phrase (±150 ms)' },
  { id: 'lipsync', label: 'Close-up timing (±80 ms)' },
  { id: 'loose', label: 'Loose (±300 ms)' },
];

/**
 * How a synced dub joins its lines. Times are in seconds, shares from 0 to 1;
 * the server keeps every value inside its range (server/lib/syncSettings.js).
 * Breath reduction, `spliceCrossfade` and `edgeFade` change the audio itself.
 */
/** How a line that still runs long is fitted: not at all, offered to choose, or at once. */
export type SyncFitMode = 'off' | 'ask' | 'auto';

export interface SyncJoinSettings {
  /** Chunk sync: each line split where it goes quiet (REAPER Dynamic split) and its chunks placed one by one (Samanvaya). */
  chunkSync: boolean;
  /** The split's gate: opens at this level (dBFS) and closes `gateHysteresisDb` below it. */
  gateOpenDb: number;
  gateHysteresisDb: number;
  /** A slice shorter than this isn't cut out alone; a silence shorter than this doesn't split. */
  minSliceLength: number;
  minSilenceLength: number;
  /** Kept before each chunk's first sound and after its last. */
  leadPad: number;
  trailPad: number;
  /** A pause between chunks may shrink to this share of what the voice left, never below its floor, never needing more than `maxChunkGap`. */
  chunkGapShare: number;
  wordGap: number;
  commaGap: number;
  stopGap: number;
  maxChunkGap: number;
  /** Shrink pauses between words first, then at commas, sentence ends last. */
  punctuationPriority: boolean;
  /** Chunks the original says in one go play back to back, at the least pause their punctuation allows. */
  joinSpokenChunks: boolean;
  /**
   * A line still too long: read faster by the voice (speed, or a calm pace
   * direction on Eleven v3 and v4, up to `maxVoiceSpeed`), and voiced twice
   * more for the take that fits best. Each is off, offered to choose in
   * Review ('ask'), or used at once ('auto'); at most `maxRevoice` lines a sync.
   */
  speedFit: SyncFitMode;
  maxVoiceSpeed: number;
  bestTakes: SyncFitMode;
  maxRevoice: number;
  /** Smallest silence between one line's tail and the next line's first sound. */
  minGap: number;
  /** The same, where the speaker changes. */
  speakerGap: number;
  /** Share of the source pause the dub keeps at least (up to 0.6 s). */
  gapShare: number;
  /** A line's breath before its first word never plays over the line before. */
  breathClear: boolean;
  /** Silence the breaths the voice makes before, between and after its words. Changes the audio. */
  removeBreaths: boolean;
  breathReduction: number;
  /** End a take in its last silence when the voice starts a short sound there and the file stops mid-way. Changes the audio. */
  dropEndBursts: boolean;
  /** Take silence out of the pauses inside a line that runs long. */
  shortenPauses: boolean;
  /** A pause inside a line is never shortened below this. */
  minInnerPause: number;
  /** The most of any one pause that may be taken out. */
  maxPauseTake: number;
  /** Pause only where the original speaker did: other pauses inside a line are cut to `unmatchedPause`, even when it fits. */
  matchSourcePauses: boolean;
  unmatchedPause: number;
  /**
   * Chunk sync: cut a line where the original speaker paused, so the part after the pause starts where the
   * speaker starts again. At the voice's own pause, else only after a comma or sentence end where the sound dips.
   */
  cutAtSourcePauses: boolean;
  /** Pauses of the original shorter than this are left to the voice. */
  sourceCutMinPause: number;
  /** The most silence such a cut adds to what the voice left there. */
  sourceCutMaxInsert: number;
  /** A line still too long once its pauses are shortened loses silence measured against its own room tone. Words are never cut. */
  tightenSilences: boolean;
  /** A pause Tighten silences shortens keeps at least this. */
  tightMinPause: number;
  /** Silence Tighten silences leaves either side of every sound. */
  tightMargin: number;
  /** Time a line's words with forced alignment before Tighten silences cuts it. */
  checkCutWords: boolean;
  /** Equal-power crossfade at each pause cut; 0 is a plain cut inside silence. Changes the audio. */
  spliceCrossfade: number;
  /** A line's tail runs until the audio stays below this level, in dBFS. */
  tailFloorDb: number;
  /** Silence kept after a line's tail. */
  tailHold: number;
  /** Fade for an edge that stops on sound; 0 keeps the 3 ms micro-fade. Changes the audio. */
  edgeFade: number;
  /** A line starting later than this after its source line is flagged. */
  maxLateStart: number;
  /** How much harder a line after a long pause, or by a new speaker, pulls to start on time. */
  anchorWeight: number;
  /** Must end by: the dub's last line ends by the original's end, give or take `endSlack` seconds. */
  endByVideo: boolean;
  endSlack: number;
  /** Cues closer than this, by the same speaker, are voiced as one line. */
  unitGap: number;
  /** A joined line is never longer than this. */
  maxUnit: number;
  /** A join with less than this between the words either side is flagged. */
  flagJoin: number;
  /** An unfinished sentence may stay one line up to this long, past `maxUnit`. */
  maxSentence: number;
  preserveLongPauses: boolean;
  protectedPause: number;
  /** A line may end this far into a protected pause before it is flagged. */
  protectedSlack: number;
  /** A line read in under `fillUnder` of the original's time may pause up to `spreadMax` longer where the original does. */
  spreadPauses: boolean;
  fillUnder: number;
  spreadMax: number;
}

export * from './syncPresets.ts';
import type { SyncJoinPreset, SyncScreen } from './syncPresets.ts';

/** What the user picks before a sync. */
/**
 * How the dub is voiced: each line on its own, timed for its slot ('lines'),
 * or the whole script in one take with each line then cut from it
 * ('continuous'), which keeps the flow of one read; with several speakers,
 * each one's lines are read in one take by their own voice.
 */
export type SyncVoicing = 'lines' | 'continuous';

/** A speaker's own rule: how close their lines have to be, and the length their dub runs at. */
export type SpeakerRules = Record<string, { precision?: SyncPrecision; length?: Exclude<SyncJoinPreset, 'custom'> }>;

export interface SyncOptions {
  verifyWords?: boolean;
  timingProtection?: 'warn' | 'strict';
  voicing: SyncVoicing;
  precision: SyncPrecision;
  /** Which preset `join` came from; 'custom' once any of it is changed. */
  preset: SyncJoinPreset;
  /** What is on screen, which the preset is tuned for on top of the dub's length. */
  screen: SyncScreen;
  join: SyncJoinSettings;
  /** Ask the text model for shorter wordings of lines that run long. */
  suggest: boolean;
  /** Ask the text model for fuller wordings of lines that end well before the original speaker stops. */
  suggestLonger: boolean;
  /** Bring every line to the same loudness. Off: each line keeps the level it was voiced at. */
  matchLoudness: boolean;
  /** Fit to this video when Sync is pressed (services/syncAutoFit.ts). On unless turned off. */
  fitOnSync?: boolean;
  /**
   * Auto-fix after Sync (services/autoDirector.ts): the lines that don't fit
   * get a take they already have, a small move or a small stretch, the words
   * never changed and nothing voiced. On unless turned off; never after Sync
   * changed lines only, which promises no other line moves.
   */
  autoFix?: boolean;
  /** Auto-fix's limits: seconds a line may move (MOVE_CHOICES) and share it may be stretched by (STRETCH_CHOICES). */
  autoFixMove?: number;
  autoFixStretch?: number;
  /** Auto-fix's retakes (services/autoRetake.ts): reads a line may get, and credits one run may spend, at most. Always asked first. */
  autoFixRetakes?: number;
  autoFixCredits?: number;
  /**
   * Dub length on Auto: Sync's fit picks the length preset from the video
   * when pressed. On unless the user picked a length by hand; then Sync
   * keeps that length (Fit may still tune gaps and pauses on it).
   */
  lengthAuto?: boolean;
  /**
   * The join settings Fit to this video left, and the length preset it
   * started from. While `join` still equals them, a Custom preset is Fit's,
   * not the user's own, and the next Sync may fit it again.
   */
  fitted?: {
    preset: Exclude<SyncJoinPreset, 'custom'>;
    join: SyncJoinSettings;
    /** Best sync measured these on the dub's own takes: the next Sync of that dub keeps them rather than estimate again. */
    measured?: boolean;
  };
  /** Speakers with rules of their own, by name; a speaker not in it follows the settings above. */
  speakerRules?: SpeakerRules;
  /** Auto-fix's retakes read a short line with commas at the original's pauses. Asked first, as every retake. On unless turned off. */
  commaRetake?: boolean;
  /** Lines that would end early are read with commas only the voice gets (services/voiceCommas.ts), before anything is voiced. On unless turned off. */
  voiceCommas?: boolean;
  /** The changes a Fit the user undid would make again, so the next Sync doesn't put them straight back. */
  fitUndone?: string;
  /** Sent with one Sync only, never kept: each band's settings for the server to fit again once the lines are voiced. */
  refit?: { from: Exclude<SyncJoinPreset, 'custom'>; candidates: Partial<Record<Exclude<SyncJoinPreset, 'custom'>, SyncJoinSettings>> } | null;
}

/**
 * What the render did to one line, sample by sample, from the server's audio
 * debug mode. Source samples count in the clip as voiced; timeline samples in
 * the synced dub.
 */
export interface SyncAudioDebugLine {
  key: string;
  voicedSamples: number;
  sourceStartSample: number;
  sourceEndSample: number;
  pauseCuts: { sourceStartSample: number; sourceEndSample: number; timelineJoinSample: number; joinStep: number }[];
  droppedBeforeZeroSamples: number;
  /** How much later a line at 0:00 starts, so it can start on a quiet sample. */
  startDelaySamples: number;
  timelineStartSample: number;
  timelineEndSample: number;
  gain: number;
  edgeTrimStartSamples: number;
  edgeTrimEndSamples: number;
  fadeInSamples: number;
  fadeOutSamples: number;
  microFade: boolean;
}

export interface SyncAudioDebug {
  sampleRate: number;
  channels: number;
  resampled: boolean;
  matchLoudness: boolean;
  output: { contentType: string; samples: number; encodes: number };
  lines: SyncAudioDebugLine[];
}

/** Set `localStorage.dhvani_audio_debug = '1'` to get SyncAudioDebug with every sync, logged to the console. */
export const AUDIO_DEBUG_KEY = 'dhvani_audio_debug';

export const audioDebugEnabled = (): boolean => {
  try {
    return localStorage.getItem(AUDIO_DEBUG_KEY) === '1';
  } catch {
    return false;
  }
};

/** One synced line: a group of cues spoken as one phrase. Times are in seconds. */
export interface SyncUnitReport {
  /**
   * Chunk sync: each cue in the line, seconds the dub starts and ends it after the original (+) or before it (-), where the
   * line is now. `from` and `to` are where its words are in the line's own samples; absent in dubs before 2026-12-31.
   */
  cueOffsets?: { id: string; start: number; end: number; from?: number; to?: number }[];
  voiceId?: string;
  /** Why the line could not meet its timing limits (Strict, a protected pause or a lock), or null; the dub is made either way. */
  timingConflict?: string | null;
  wordTiming?: {
    status: 'measured' | 'unavailable';
    reason?: string;
    startError?: number;
    endError?: number;
    boundaryMaxError?: number | null;
    boundaryMismatch?: boolean;
    endMismatch?: boolean;
    anchors?: { cueId: string; startError: number; endError: number }[];
    words?: TimedWord[] | { text: string; start: number; end: number }[];
  };
  index: number;
  /** Names the line for a retake: the id of its first cue. */
  key: string;
  cueIds: (string | number)[];
  /** Who says the line, when the transcript tells speakers apart. */
  speaker?: string | null;
  /** What the dub says: the script as written. */
  text: string;
  /** `text` as the voice read it, with the speaker's pauses kept by the translation; absent when it has none. */
  pausedText?: string;
  /** Commas only the voice was given (services/voiceCommas.ts), as letters of the line said before each. */
  voiceCommas?: number[];
  sourceText: string;
  srcStart: number;
  srcEnd: number;
  /** Seconds the line was moved with its piece of V1 (services/v1Arrange.ts): its original is said that much earlier in the video's own file. */
  moved?: number;
  /** Its original was taken off V1 with its piece: nothing of it plays, and nothing is wrong with it. */
  cutAway?: boolean;
  /** What the line was before V1 was trimmed under it, for when that stretch of the video comes back (services/v1Arrange.ts). */
  away?: AwayLine;
  /** Where the dub's first and last word landed; null if the line came back silent. */
  placedStart: number | null;
  placedEnd: number | null;
  /** Dub start minus source start: positive is late. */
  offset: number | null;
  /** How far the dub line runs into the next source line. */
  overrun: number | null;
  inSync: boolean;
  silent: boolean;
  /** The line is too long for the time the original line had. */
  exceeded: boolean;
  /** Seconds the line runs past its slot, after its pauses were shortened. */
  exceededBy: number;
  /** The line ends well before the original speaker stops: the dub goes quiet while they still talk. */
  short: boolean;
  /** Seconds of the original speech the dub leaves unsaid; 0 unless `short`. */
  shortBy: number;
  /** Seconds the dub line's words take, as voiced. */
  speech: number;
  /** Seconds from its first word to its last as the voice read it, before Sync cut any pause (absent in older reports). */
  read?: number;
  /** Length a new wording should aim for: shorter when `exceeded`, longer when `short`, otherwise null. */
  targetChars: number | null;
  /** A shorter (or, for a short line, fuller) wording to use instead, or null. Never applied automatically. */
  suggestion: string | null;
  /** Syllables a shorter `suggestion` still runs past its target, when no wording fit: offered marked as a little long. */
  suggestionOver?: number | null;
  /** Too long by more than a third: no shorter wording was asked for, since it would lose meaning; its timing should change. */
  deepCut?: boolean;
  /** Seconds taken out of the pauses inside the line. */
  pauseTrimmed: number;
  /** Of that, the pauses the original speaker never made (Match source pauses); null when its words have no timestamps. */
  sourcePauseTrimmed?: number | null;
  /** Chunk sync: the chunks the line was placed as. */
  chunks?: number;
  /**
   * A new take of a line too long with every pause shrunk: a better fitting
   * take ('take', of 3) or one read faster ('faster', by speed or a pace
   * direction), the seconds it wins back, and whether it is in the dub
   * (Auto) or offered beside it (Ask), with its audio to listen to.
   */
  takeFit?: {
    kind: 'take' | 'faster';
    saved: number;
    used: boolean;
    choice: { seed: number; speedScale?: number; pace?: string };
    take?: number;
    speed?: number;
    pace?: string;
    audioId?: string;
  };
  /** Why no new take was used or offered, when every one tried fell short; with the take turned down for how it sounds, to listen to anyway. */
  takeRejected?: string;
  takeRejectedAudioId?: string;
  /** The line is voiced with a take chosen in Review. */
  takeChosen?: boolean;
  /** Fit by voice speed: how much faster than its voice's own speed the line was read to fit. */
  speedFit?: number;
  /** Stretched by the user on Review's dub lane: the speed it was read at, pitch kept. */
  stretched?: number;
  /** Too long, but its voice's model ignores speed (Eleven v3 and v4), so it was not voiced again. */
  speedFitUnsupported?: boolean;
  /** Of `pauseTrimmed`, what Tighten silences took from the line's tail and pauses (absent in older reports). */
  silenceTightened?: number;
  /** Why Tighten silences left the line as it was: its words could not be timed to check the cuts. */
  cutCheckError?: string | null;
  /** The line's first word landed later after its source line than the join settings allow. */
  late: boolean;
  /** Seconds from this line's last word to the next line's first; null for the last line. */
  joinAfter: number | null;
  /** `joinAfter` is under the join settings' review limit. */
  tightJoin: boolean;
  /** Times the line was voiced again because the voice cut it off mid-word (absent in older reports). */
  retakes?: number;
  /** A line the user retook: how many takes were voiced, the one that fits its slot best kept; 0 otherwise. */
  takesCompared?: number;
  /** The line was cut from an earlier dub, not voiced again (absent in older reports). */
  fromDub?: boolean;
  /** The take the user picked in the takes panel, kept as it was (absent in older reports). */
  picked?: boolean;
  /** The take used still ends before its last word died away: the voice cut it off. */
  cutOff?: boolean;
  /** Breaths silenced in the line (absent in older reports). */
  breathsRemoved?: number;
  /** Its words as the voice read them, `[text, start, end]` seconds into its take before placing; absent when it wasn't timed. */
  readWords?: [string, number, number][];
}

/** How far the cues inside the dub's lines are from the original, in seconds (server/lib/syncDrift.js). */
export interface SyncDrift {
  cues: number;
  timed: number;
  untimed: number;
  onTime: number;
  median: number;
  p90: number;
  max: number;
  overHalf: number;
  overOne: number;
  overTwo: number;
  cost: number;
}

export interface SyncReport {
  /** The speakers' own rules the sync ran with. */
  speakerRules?: SpeakerRules;
  /** This sync on the server, for Best sync to place its takes again (POST /api/sync/tune). */
  syncRun?: string;
  language?: string;
  /** By voice id, what set its pace (voiceRateKey) when it read the lines; absent in reports before 2026-12-28. */
  readAs?: Record<string, string>;
  /** Ids of the cues whose voice text could carry the original's measured pauses (services/voicePauses.ts); absent in reports from before tagged lines did. */
  measuredPauses?: string[];
  timingProtection?: 'warn' | 'strict';
  precision: SyncPrecision;
  /** The join settings the sync ran with, as the server kept them. */
  join: SyncJoinSettings;
  /**
   * Fit to this video after voicing (server/lib/syncRefit.js): the band the
   * settings were made for (`from`), the one the voice really read in (`to`),
   * and whether Sync swapped the settings for it ('applied', so `join` is the
   * swapped settings), or not ('same', 'worse', 'unmeasured').
   */
  refit?: { status: 'applied' | 'same' | 'worse' | 'unmeasured'; from: string | null; to: string | null; ratio: number | null; inSync: { before: number; after: number } | null };
  /** What the backend changed about the voice's saved stability, or null when nothing was. */
  stabilityAdjustment?: StabilityAdjustment | null;
  tolerance: number;
  /** Length of the synced dub. */
  duration: number;
  summary: {
    /** Chunk sync: how far each cue is from the original, not only each line's first word. */
    drift?: SyncDrift;
    /** Lines flagged with a timing conflict. */
    timingConflicts?: number;
    wordTimingMeasured?: number;
    wordTimingUnavailable?: number;
    boundaryMismatches?: number;
    endMismatches?: number;
    lines: number;
    inSync: number;
    medianError: number;
    p90Error: number;
    maxError: number;
    overlaps: number;
    /** Lines too long for their slot, and how many of them got a suggestion. */
    exceeded: number;
    /** Lines that end well before the original speaker stops. */
    short: number;
    /** Suggestions asked for, long and short lines together, and how many came back. */
    suggestionsAsked: number;
    suggested: number;
    /** Suggestions held back because every wording the text model offered changed the meaning. */
    meaningRejected: number;
    /** Long lines given no suggestion because fitting them would cut more than a third of them. */
    deepCuts?: number;
    /** Why some or all suggestions are missing: the text model's error, or null. */
    suggestionError: string | null;
    pauseTrimmed: number;
    /** Seconds Match source pauses took out, all lines together. */
    sourcePauseTrimmed?: number;
    /** Lines it could not check, their original having no word timestamps. */
    sourcePausesUnknown?: number;
    /** Chunk sync: on, and how many chunks the lines were placed as. */
    chunkSync?: boolean;
    chunks?: number;
    /** New takes of lines too long: put in the dub (Auto), and offered to choose (Ask). */
    takesUsed?: number;
    takesOffered?: number;
    /** Lines Fit by voice speed read faster, and lines it couldn't help because their voice's model ignores speed. */
    speedFitted?: number;
    speedFitUnsupported?: number;
    /** Lines Tighten silences shortened, and the seconds it took from them all. */
    silenceTightened?: number;
    silenceTightenedSeconds?: number;
    /** Lines Tighten silences left as they were because their words could not be timed. */
    cutChecksFailed?: number;
    /** Lines pushed later than the join settings allow. */
    late: number;
    /** Joins with less silence between the words than the review limit. */
    tightJoins: number;
    silent: number;
    /** Lines voiced again because the voice cut them off, and lines still cut off after that. */
    retaken?: number;
    cutOff?: number;
    /** Lines cut from an earlier dub rather than voiced again. */
    fromDub?: number;
    /** Lines kept as the take the user picked. */
    picked?: number;
    /** Breaths silenced across the dub. */
    breathsRemoved?: number;
  };
  units: SyncUnitReport[];
  /** Only for a dub with several speakers: what the mix did, and the overlaps it kept. */
  mix?: DubMixReport;
  /** Only when the sync ran in audio debug mode. */
  audioDebug?: SyncAudioDebug;
}

/** The steps of a sync, as the server reports them. */
export const SYNC_STEPS = [
  { phase: 'units', label: 'Reading source timings' },
  { phase: 'voicing', label: 'Voicing each line' },
  { phase: 'fitting', label: 'Checking which lines fit' },
  { phase: 'placing', label: 'Placing every line' },
  { phase: 'rendering', label: 'Rendering one file' },
  { phase: 'checking', label: 'Checking the result' },
  { phase: 'suggesting', label: 'Suggesting better-fitting lines' },
] as const;

export interface SyncProgress {
  wordChecksTotal?: number;
  wordChecksDone?: number;
  phase: (typeof SYNC_STEPS)[number]['phase'] | 'done' | 'cancelled' | 'failed';
  /** 1-based step in SYNC_STEPS. */
  step: number;
  unitCount: number;
  unitsVoiced: number;
  unitsToVoice: number;
  suggestionsTotal: number;
  suggestionsDone: number;
}

type SyncCue = AudioSegment & { sourcePauseText?: string };

export interface SyncRequest {
  speakerRules?: SpeakerRules;
  /** Only the takes the dub has: a line without one is an error (`would_voice`), nothing is voiced. */
  voiceNothing?: boolean;
  /** Fit to this video once the lines are voiced (SyncOptions.refit). */
  refit?: SyncOptions['refit'];
  verifyWords?: boolean;
  timingProtection?: 'warn' | 'strict';
  segments: SyncCue[];
  sourceDuration: number;
  voiceId: string;
  modelId: string;
  outputFormat: string;
  voiceSettings: ElevenLabsVoiceSettings | null;
  /** The dub's audio effects (distance, filter), on every ElevenLabs voice. */
  audioEffects?: AudioEffects | null;
  language?: string;
  seed?: number;
  precision: SyncPrecision;
  /** How lines are joined; the server's Natural settings when left out. */
  join?: SyncJoinSettings;
  /** Ask the text model for shorter wordings of lines that run long. */
  suggest: boolean;
  /** Ask the text model for fuller wordings of lines that end early. */
  suggestLonger?: boolean;
  matchLoudness?: boolean;
  /** On the voice's own settings, let the backend steady the stability (see synthesizeSpeech). */
  tuneStability?: boolean;
  /** Retaken lines, by key: each is voiced again with its own seed. */
  lineSeeds?: Record<string, number>;
  /** Takes to voice of each retaken line, by key, the best fitting one kept (3 when left out). */
  lineTakes?: Record<string, number>;
  /** Takes chosen in Review for lines that ran long, by key, and lines whose old take was kept. */
  takeChoices?: Record<string, { seed?: number; speedScale?: number; pace?: string; text: string }>;
  declinedTakes?: string[];
  /** Report what the render did to every line (SyncReport.audioDebug). */
  debug?: boolean;
  /** How a Cartesia voice is voiced; used in place of modelId and voiceSettings for one. */
  cartesia?: CartesiaVoicePrefs;
  /**
   * Several speakers: each is voiced by their own voice from `cast` (the main
   * voice when they have none), overlaps in the original are kept, and the
   * dub comes back with one stem per speaker.
   */
  multiSpeaker?: boolean;
  cast?: Record<string, SpeakerVoice>;
  /** How a mix above full scale is handled, with several speakers. */
  peak?: MixPeakMode;
  /** Lines locked in Edit timing, by key (syncEditService.lockedLines): held where the user put them. */
  locked?: ReturnType<typeof lockedLines>;
  /** Locked lines are never pushed later: a line that needs more room runs into the next one instead, flagged (Sync changed lines only). */
  holdLocked?: boolean;
  /** Voice expression Natural: each cue's text tagged from the source, by cue id; the cues are voiced from these. */
  voiceTexts?: Record<string, string>;
  /** Commas only the voice gets, by cue id (services/voiceCommas.ts). */
  voiceCommas?: Map<string, number[]>;
  /** Voice expression Expressive: delivery cues are added to the lines before they are voiced, as in a dub. */
  expressive?: boolean;
  /** Voice expression Neutral: every ElevenLabs voice is held calm and even. */
  steady?: boolean;
  /**
   * A dub made before Dub and Sync were one step (mono WAV) and what it says: every line that still reads the
   * same is cut from it rather than voiced again, so the sync sounds as the dub did.
   */
  dub?: { blob: Blob; lines: DubLines };
  /**
   * The takes the user picked in the takes panel (syncTakesService.pickedTakes), kept as they are, and
   * the bank they are in, sent again when the server no longer has it.
   */
  picked?: { bankId: string; lines: Record<string, { bankStart: number; length: number; lead: number; speech: number; cutOff: boolean }> };
  pickedBankBlob?: Blob | null;
}

/** Only what the server reads from each cue; source word timings only for word verification, legacy fields stay behind. */
const slimSegment = (segment: SyncCue, voiceTexts?: Record<string, string>, withWords = false, commas?: Map<string, number[]>) => ({
  id: segment.id,
  startTime: segment.startTime,
  endTime: segment.endTime,
  speaker: segment.speaker,
  textTarget: segment.textTarget || segment.targetText || '',
  textSource: segment.textSource || segment.originalText || '',
  // The original's word timestamps: Match source pauses reads its pauses from them, and Verify its words.
  ...(segment.words && segment.words.length > 0 && { words: withWords ? segment.words : segment.words.map(({ start, end, text }) => ({ start, end, text })) }),
  ...(voiceTexts?.[segment.id] && { voiceText: voiceTexts[segment.id] }),
  ...(commas?.has(String(segment.id)) && { voiceCommas: commas.get(String(segment.id)) }),
  // The speaker's pauses, kept by the translation: Sync voices them while the line is unedited.
  ...(segment.pausedTarget && { pausedTarget: segment.pausedTarget }),
  // Cut positions for a line whose lock might be released. They don't affect voicing.
  ...(segment.sourcePauseText && { sourcePauseText: segment.sourcePauseText }),
  // Cut at pauses: every marked pause cut, the voice paused there or not.
  ...(segment.cutEveryPause && { cutEveryPause: true }),
  // Where the user placed the line and cut it on Review's dub lane: Sync places it there.
  ...(segment.dubPlace && { dubPlace: segment.dubPlace }),
});

/**
 * Syncs a dub. Besides the dub it returns its bank, every placed line as the
 * render took it, for Edit timing: `bank` describes the lines and `bankBlob`
 * holds their samples, both kept with the project.
 */
export const syncDub = async (
  request: SyncRequest,
  { apiKey, jobId, signal }: { apiKey?: string; jobId?: string; signal?: AbortSignal } = {}
): Promise<{ blob: Blob; stems: DubStem[]; report: SyncReport; bank: SyncBank; bankBlob: Blob }> => {
  const { cartesia, cast, multiSpeaker, voiceTexts, voiceCommas, dub, picked, pickedBankBlob, ...rest } = request;
  // A Cartesia voice gets the same model and delivery as a Cartesia dub.
  const voice =
    cartesia && isCartesiaVoice(request.voiceId)
      ? { modelId: cartesia.modelId || undefined, voiceSettings: cartesiaDelivery(cartesia) }
      : { voiceSettings: request.voiceSettings || undefined };
  type Synced = {
    audioId: string;
    contentType: string;
    stems: { speaker: string; audioId: string; contentType: string }[];
    report: SyncReport;
    bank: SyncBank & { audioId: string };
  };
  // Picked takes the server can't have (no saved bank to send it) are voiced again instead.
  let keepPicked = Boolean(picked);
  const send = (withDub: boolean) =>
    // The sync is one long request: when its connection drops with the engine still up, the run carries on there.
    withJobRecovery(jobId, signal, () => apiJson<Synced>('/sync', {
      body: {
        ...rest,
        ...(keepPicked && picked && { picked }),
        ...voice,
        segments: request.segments.map((segment) => slimSegment(segment, voiceTexts, request.verifyWords === true, voiceCommas)),
        keep: keepTermsFor(request.language || ''),
        ...(voiceTexts && { performanceTags: true }),
        ...(withDub && dub && { dub: { dubId: dub.lines.dubId, cues: dub.lines.cues } }),
        ...(multiSpeaker && {
          multiSpeaker: true,
          cast: castPayload(cast, { modelId: request.modelId, voiceSettings: request.voiceSettings, cartesia, audioEffects: request.audioEffects }),
        }),
        jobId,
      },
      keys: { elevenLabsKey: apiKey },
      signal,
    }));
  /** Sends a sync again after the server asked for the bank the picked takes are in. */
  const sendWithBank = async (withDub: boolean): Promise<Synced> => {
    try {
      return await send(withDub);
    } catch (err) {
      if (!picked || !(err instanceof DhvaniApiError) || err.code !== 'sync_bank_missing') throw err;
      if (pickedBankBlob) await sendBankAgain(picked.bankId, pickedBankBlob, { signal });
      else keepPicked = false;
      return send(withDub);
    }
  };
  let data: Synced;
  try {
    data = await sendWithBank(Boolean(dub));
  } catch (err) {
    if (!dub || !(err instanceof DhvaniApiError) || err.code !== 'sync_dub_missing') throw err;
    // The server keeps a dub a few hours, and not across a restart: send it again.
    let sent = true;
    try {
      await apiPutBlob(`/sync/dubs/${encodeURIComponent(dub.lines.dubId)}`, dub.blob, { signal });
    } catch (putErr) {
      if (signal?.aborted) throw putErr;
      // A dub the server can't read (not mono WAV) is no reason to fail: every line is voiced instead.
      console.warn('The dub could not be sent for Sync; every line is voiced again.', putErr);
      sent = false;
    }
    data = await sendWithBank(sent);
  }
  // The dub, any stems and the bank are fetched on their own: lossless WAV is too big to ride inside JSON.
  const mixed = await fetchMixed(data, signal);
  const { audioId, ...bank } = data.bank;
  const bankBlob = await apiGetAudio(`/sync/audio/${encodeURIComponent(audioId)}`, { signal });
  return { ...mixed, bank, bankBlob };
};

export const getSyncProgress = (jobId: string): Promise<SyncProgress> =>
  apiGet<SyncProgress>(`/sync/jobs/${encodeURIComponent(jobId)}`, { retry: false });

export const cancelSync = (jobId: string): Promise<{ cancelled: boolean }> =>
  apiJson(`/sync/jobs/${encodeURIComponent(jobId)}/cancel`, { body: {} });

/**
 * Spreads a new wording of a line over the line's cues, in proportion to how
 * long each cue's text was, so the cues (and their subtitle timing) stay as
 * they are. Whole words only; every cue keeps at least one word when there
 * are enough.
 */
export const distributeLineText = (text: string, cueTexts: string[]): string[] => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (cueTexts.length <= 1) return [words.join(' ')];
  const lengths = cueTexts.map((t) => Math.max(1, t.trim().length));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out: string[] = [];
  let used = 0;
  let share = 0;
  lengths.forEach((length, n) => {
    share += length / total;
    const left = cueTexts.length - n - 1;
    const end =
      n === cueTexts.length - 1
        ? words.length
        : Math.min(words.length - Math.min(left, words.length - used - 1), Math.max(used + 1, Math.round(share * words.length)));
    out.push(words.slice(used, Math.max(used, end)).join(' '));
    used = Math.max(used, end);
  });
  return out;
};

/**
 * Cues timed to the synced dub, for its subtitles. Each line's cues share the
 * line's placed span in proportion to their length. Word timings are dropped:
 * they belong to the source audio.
 */
export const syncedSegments = (segments: AudioSegment[], report: SyncReport): AudioSegment[] => {
  // The report names cues as strings; a transcript may number them.
  const byId = new Map(segments.map((segment) => [String(segment.id), segment]));
  const out: AudioSegment[] = [];
  for (const unit of report.units) {
    if (unit.placedStart === null || unit.placedEnd === null) continue;
    const span = Math.max(0.01, unit.placedEnd - unit.placedStart);
    const cues = unit.cueIds.map((id) => byId.get(String(id))).filter((cue): cue is AudioSegment => Boolean(cue));
    if (cues.length === 0) {
      out.push({
        id: cues[0]?.id ?? `sync-${unit.index}`,
        startTime: unit.placedStart,
        endTime: unit.placedEnd,
        duration: span,
        speaker: cues[0]?.speaker,
        textSource: unit.sourceText,
        textTarget: unit.text,
        targetText: unit.text,
        timingSource: 'derived',
      });
      continue;
    }
    const lengths = cues.map((cue) => Math.max(1, (cue.textTarget || cue.targetText || '').length));
    const total = lengths.reduce((a, b) => a + b, 0);
    let at = unit.placedStart;
    cues.forEach((cue, n) => {
      const length = (lengths[n] / total) * span;
      const { words: _words, ...rest } = cue;
      out.push({ ...rest, startTime: at, endTime: at + length, duration: length, timingSource: 'derived' });
      at += length;
    });
  }
  return out;
};

/** One line of a sync preview: its slot, and how long the dub line is estimated to take. */
export interface SyncPreviewUnit {
  index: number;
  /** Same key as the line has in a sync report. */
  key: string;
  cueIds: (string | number)[];
  text: string;
  sourceText: string;
  /** Who says the line, when the cues name speakers. */
  speaker?: string | null;
  srcStart: number;
  srcEnd: number;
  nextStart: number | null;
  /** Seconds the line has: to where the next phrase starts, less a breath. */
  slot: number;
  /** Seconds the original speaker talks for. */
  spoken: number;
  /** The voice read the line in the last Sync, unchanged since: `read` and `estimate` are measured, not guessed; set only client-side, by withRealLengths. */
  real?: boolean;
  /** Estimated seconds the voice takes to say the line. */
  read: number;
  /** Estimated seconds the line lasts once Sync has placed it: `read` closed up as the last sync closed its lines up. */
  estimate: number;
  /** Estimated seconds past the slot, 0 when it fits. */
  overflow: number;
  /** Estimated seconds of the original speech the dub leaves silent; 0 unless the line is short. */
  underflow: number;
  /** 'short': the dub likely ends well before the original speaker stops. */
  status: 'fits' | 'tight' | 'long' | 'short';
  /** Length a new wording should aim for, in characters: shorter for a long line, longer for a short one. */
  targetChars: number;
  /** Seconds the user trimmed the line to on the timeline; set only client-side, by withLineTargets. */
  wantSeconds?: number;
  /** Where the user placed the line's first word, and its parts once cut; set only client-side, by withLinePlaces. */
  dubStart?: number;
  parts?: LinePart[];
  /** The speed the user stretched the line to on Review's dub lane, its estimate already read at it; set only client-side, by withLineRates. */
  rate?: number;
  /** Its cuts at the original's pauses, as Review's dub lane shows them; set only client-side, by withLinePlaces. */
  pauseMarks?: PauseMark[];
  /** Commas only the voice gets, as letters of the line said before each, and the line as it reads it; set only client-side, by withCommasIn. */
  voiceCommas?: number[];
  spokenText?: string;
  /** Set by the Expert estimate (expertPreview): the line timed in syllables, and its lip closures. */
  expert?: ExpertLine;
  /** Marks in the line the voice may pause at where the original speaker talks straight through; `after` is the word before. */
  unpausedMarks?: { mark: string; after: string }[];
}

/** A line as the Expert estimate times it. Seconds in `words` and `dubLips` are from the line's start. */
export interface ExpertLine {
  /** Syllables a second the line was timed at. */
  rate: number;
  /** The pauses between its words it was timed with: the voice's learned ones, when known (voicePace.ts). */
  pauses?: LinePauses;
  syllables: number;
  /** A fast and a slow read of the line, in seconds. */
  low: number;
  high: number;
  words: TimedWord[];
  dubLips: number[];
  /** Where the original speaker's lips close, on the original's clock; empty without word timings. */
  sourceLips: number[];
  lipsMatched: number;
  /** Syllables to take out for the line to fit its slot, or that it has room for; 0 when neither. */
  cut: number;
  room: number;
}

export { TRIM_TOLERANCE, wantsChange } from './fitThresholds';

/** Shortest length a line can be trimmed to. */
export const MIN_TRIM_SECONDS = 0.3;

/**
 * The preview with the user's trims applied: a trimmed line aims for the
 * characters its trimmed length holds at the preview's rate. Status, slot and
 * estimate are left as the server worked them out, so the counts still say
 * how each line sits in its slot.
 */
export const withLineTargets = (preview: SyncPreview | null, segments: AudioSegment[]): SyncPreview | null => {
  if (!preview) return null;
  const want = new Map<string, number>();
  for (const seg of segments) if (seg.dubTargetSeconds && seg.dubTargetSeconds > 0) want.set(String(seg.id), seg.dubTargetSeconds);
  if (want.size === 0) return preview;
  return {
    ...preview,
    units: preview.units.map((unit) => {
      const seconds = want.get(unit.key);
      if (!seconds) return unit;
      // The Expert estimate times each line on its own, so a trim converts at the line's own rate.
      const cps = unit.expert ? unit.text.length / Math.max(0.1, unit.estimate) : preview.charsPerSecond;
      return { ...unit, wantSeconds: seconds, targetChars: Math.max(1, Math.round(seconds * cps)) };
    }),
  };
};

export interface SyncPreview {
  precision: SyncPrecision;
  charsPerSecond: number;
  /** The share of a read that is left once Sync places it, from the last sync (syncedPlacedShare); 1 before any sync. */
  placedShare: number;
  units: SyncPreviewUnit[];
  /** `fits` includes the short lines, which fit their slot; `short` counts them on their own. */
  summary: {
    lines: number;
    fits: number;
    tight: number;
    long: number;
    short: number;
    maxOverflow: number;
    /** Expert only: the original's lip closures, and how many have one in the dub near them. */
    lips?: { matched: number; total: number };
  };
  /** 'quick' (characters at a rate, from the server) unless expertPreview has re-timed it. */
  method?: EstimateMethod;
  /** Expert only: the rate its lines were timed at. */
  syllablesPerSecond?: number;
}

/**
 * How the preview times a dub line. Quick: its characters at the voice's
 * rate. Expert: its syllables at the voice's rate, with pauses, a fast-to-slow
 * range and lip closures.
 */
export type EstimateMethod = 'quick' | 'expert';

// An Expert line is called long, tight or short exactly as a Quick one would be at the same length.
export { ALLOWED_OVERFLOW, isShortSpeech };
/** What Eleven v3 and v4 are asked to perform to read a line faster, as Sync does (server/lib/syncDub.js). */
export const PACE_DIRECTION = '[calm, fast]';
/** About how much of its length a line keeps read with PACE_DIRECTION: 12% faster, measured on one Hindi line. */
export const PACE_SHARE = 0.88;

/**
 * The server's preview with each line's text as the script has it now, timed
 * again here, so the fit follows the user's typing at once instead of after
 * the server's next preview. Slots, grouping and the original's pauses stay as
 * the server worked them out; they change with the timing, not the words. A
 * line is timed at the rate the server gave it (its speaker's own, if any),
 * judged as the server judges it (server/lib/syncPreview.js).
 */
export const withLiveText = (preview: SyncPreview | null, segments: AudioSegment[]): SyncPreview | null => {
  if (!preview) return null;
  const textOf = new Map(segments.map((seg) => [String(seg.id), (seg.textTarget || seg.targetText || '').trim()]));
  const allowed = ALLOWED_OVERFLOW[preview.precision] ?? ALLOWED_OVERFLOW.phrase;
  const share = preview.placedShare > 0 ? preview.placedShare : 1;
  let changed = false;
  const units = preview.units.map((unit): SyncPreviewUnit => {
    const text = unit.cueIds.map((id) => textOf.get(String(id)) ?? '').filter(Boolean).join(' ');
    if (text === unit.text) return unit;
    changed = true;
    const rate = unit.read > 0 && unit.text.length > 0 ? unit.text.length / unit.read : preview.charsPerSecond;
    const read = text.length / rate;
    const estimate = read * share;
    const overflow = estimate - unit.slot;
    const short = isShortSpeech(estimate, unit.spoken);
    const status = overflow > allowed ? 'long' : estimate > unit.slot * TIGHT_SHARE ? 'tight' : short ? 'short' : 'fits';
    const targetChars =
      status === 'short'
        ? Math.max(text.length + 1, Math.floor((rate / share) * Math.min(unit.spoken * LENGTHEN_FILL, unit.slot * SUGGESTION_MARGIN)))
        : Math.max(1, Math.floor(text.length * Math.min(1, unit.slot / Math.max(0.1, estimate)) * SUGGESTION_MARGIN));
    return { ...unit, text, read, estimate, overflow: Math.max(0, overflow), underflow: status === 'short' ? Math.max(0, unit.spoken - estimate) : 0, status, targetChars };
  });
  if (!changed) return preview;
  const count = (status: SyncPreviewUnit['status']) => units.filter((u) => u.status === status).length;
  return {
    ...preview,
    units,
    summary: {
      ...preview.summary,
      fits: count('fits') + count('short'),
      tight: count('tight'),
      long: count('long'),
      short: count('short'),
      maxOverflow: units.reduce((max, u) => (u.status === 'long' ? Math.max(max, u.overflow) : max), 0),
    },
  };
};

/**
 * The server's preview re-timed by the Expert estimate: every line in
 * syllables at `syllablesPerSecond`, its status, overrun and target length
 * worked out again from that, and the lip closures of the original (from the
 * cues' word timings) set against the dub's. Slots stay as the server set them.
 * `rateOf` gives the rate of a speaker whose voice speaks at its own; every
 * other line is timed at `syllablesPerSecond`.
 */
export const expertPreview = (
  preview: SyncPreview,
  segments: AudioSegment[],
  syllablesPerSecond: number,
  rateOf: (speaker?: string | null) => number = () => syllablesPerSecond,
  /** The pauses whoever says a line makes between words, once learned; the defaults otherwise. */
  pausesOf: (speaker?: string | null) => LinePauses | undefined = () => undefined
): SyncPreview => {
  const cueById = new Map(segments.map((seg) => [String(seg.id), seg]));
  const allowed = ALLOWED_OVERFLOW[preview.precision] ?? ALLOWED_OVERFLOW.phrase;
  // Judged as Sync will place it, as the Quick estimate is: the read closed up by the last sync's share.
  const share = preview.placedShare > 0 ? preview.placedShare : 1;
  const units = preview.units.map((unit): SyncPreviewUnit => {
    const rate = rateOf(unit.speaker);
    const pauses = pausesOf(unit.speaker);
    const read = timeLine(unit.spokenText ?? unit.text, rate, pauses);
    const timing = share === 1 ? read : closeUp(read, share);
    const estimate = timing.seconds;
    const overflow = estimate - unit.slot;
    const short = isShortSpeech(estimate, unit.spoken);
    const status = overflow > allowed ? 'long' : estimate > unit.slot * TIGHT_SHARE ? 'tight' : short ? 'short' : 'fits';
    const chars = unit.text.length;
    const targetChars =
      status === 'short'
        ? Math.max(chars + 1, Math.floor((chars / Math.max(0.1, estimate)) * Math.min(unit.spoken * LENGTHEN_FILL, unit.slot * SUGGESTION_MARGIN)))
        : Math.max(1, Math.floor(chars * Math.min(1, unit.slot / Math.max(0.1, estimate)) * SUGGESTION_MARGIN));
    const sourceLips = unit.cueIds
      .flatMap((id) => sourceLipTimes(cueById.get(String(id))?.words))
      .filter((t) => t >= unit.srcStart - 0.05 && t <= unit.srcStart + unit.slot);
    const dubLips = timing.lips;
    const holds = syllablesHeld(read, unit.slot / share, rate, Boolean(pauses?.words));
    return {
      ...unit,
      read: read.seconds,
      estimate,
      overflow: Math.max(0, overflow),
      underflow: status === 'short' ? Math.max(0, unit.spoken - estimate) : 0,
      status,
      targetChars,
      expert: {
        rate,
        ...(pauses && { pauses }),
        syllables: timing.syllables,
        low: estimate * (1 - READ_SPREAD),
        high: estimate * (1 + READ_SPREAD),
        words: timing.words,
        dubLips,
        sourceLips,
        lipsMatched: matchedLips(sourceLips, dubLips.map((t) => unit.srcStart + t)),
        cut: status === 'long' || status === 'tight' ? Math.max(status === 'tight' ? 1 : 0, timing.syllables - holds) : 0,
        room: status === 'long' ? 0 : Math.max(0, holds - timing.syllables),
      },
    };
  });
  const count = (status: SyncPreviewUnit['status']) => units.filter((u) => u.status === status).length;
  return {
    ...preview,
    method: 'expert',
    syllablesPerSecond,
    units,
    summary: {
      lines: units.length,
      fits: count('fits') + count('short'),
      tight: count('tight'),
      long: count('long'),
      short: count('short'),
      maxOverflow: units.reduce((max, u) => (u.status === 'long' ? Math.max(max, u.overflow) : max), 0),
      lips: {
        matched: units.reduce((sum, u) => sum + (u.expert?.lipsMatched ?? 0), 0),
        total: units.reduce((sum, u) => sum + (u.expert?.sourceLips.length ?? 0), 0),
      },
    },
  };
};

/** A line's timing with every second scaled by `share`, as Sync's closing up shortens it. */
const closeUp = (timing: LineTiming, share: number): LineTiming => ({
  ...timing,
  seconds: timing.seconds * share,
  words: timing.words.map((word) => ({ ...word, start: word.start * share, end: word.end * share })),
  lips: timing.lips.map((t) => t * share),
});

/** Which lines are likely to fit, before anything is voiced. No voice or text model is called. */
export const previewSync = (
  request: {
    segments: AudioSegment[];
    precision: SyncPrecision;
    charsPerSecond: number;
    sourceDuration?: number;
    join?: SyncJoinSettings;
    /** Characters a second of the speakers whose voices speak at their own rate. */
    speakerRates?: Record<string, number>;
    /** The share of a read Sync leaves once it places the line (syncedPlacedShare); 1 judges each line as read. */
    placedShare?: number;
  },
  { signal }: { signal?: AbortSignal } = {}
): Promise<SyncPreview> =>
  apiJson<SyncPreview>('/sync/preview', { body: { ...request, segments: request.segments.map((segment) => slimSegment(segment)) }, signal });

/** One join setting Fit to this video would change, and what in the video says so. */
export interface SyncFitChange {
  key: keyof SyncJoinSettings;
  from: number | boolean;
  to: number | boolean;
  reason: string;
}

export interface SyncFit {
  /** The settings sent, with the changes in them. */
  join: SyncJoinSettings;
  changes: SyncFitChange[];
  measured: { lines: number; speakers: number; pauses: number; handovers: number; wordPauses: number; lengthRatio: number | null;
    measuredLines?: number; estimatedLines?: number; rateBasis?: 'measured' | 'mixed' | 'estimated' };
  /** Why nothing could be measured, or null. */
  note: string | null;
}

/** Each speaker's voice rate for Fit to this video: from `lines` lines of a dub, or with `sample` from a sample read of the voice. */
export type SpeakerFitRates = Record<string, { charsPerSecond: number; lines: number; sample?: boolean }>;

/**
 * Join settings measured from this video: the speaker's pauses (from the
 * cues' word timings) and how much longer the dub runs. Nothing is applied.
 */
export const fitJoinSettings = (
  request: { segments: AudioSegment[]; join: SyncJoinSettings; charsPerSecond: number; rateMeasured: boolean; rateSample?: boolean; speakerRates?: SpeakerFitRates },
  { signal }: { signal?: AbortSignal } = {}
): Promise<SyncFit> =>
  apiJson<SyncFit>('/sync/fit', {
    body: { ...request, segments: request.segments.map((segment) => ({ ...slimSegment(segment), words: segment.words })) },
    signal,
  });

/** The lines either side of one being reworded, and who says it, so the text model reads it in context. */
export interface LineContext {
  before: string[];
  after: string[];
  speaker?: string;
}

type LineRequest = {
  text: string;
  sourceText?: string;
  language?: string;
  targetChars: number;
  avoid?: string[];
  /** How many wordings to ask for, 1 to 2; each of a different kind. */
  count?: number;
  context?: LineContext;
  /** Lines this user reworded before in the project, and how: a guide to their style, never to content. */
  examples?: { from: string; to: string }[];
  /** A retake's seconds to spare: its wordings may mark pauses ([pause 0.4s]) where the meaning wants them, within that. */
  pauseBudget?: number;
  /** One wording from one fast call, its meaning not yet checked: ask checkWording for that, behind it. */
  quick?: boolean;
};

/**
 * A new wording of a line. `issues` is set when the meaning check did not
 * pass it: what the check found changed, for the user to judge before using it.
 */
export interface LineSuggestion {
  text: string;
  issues?: string[];
  /** The wording translated literally back into English, without the original line in view: what it actually says. */
  backTranslation?: string;
  /** Syllables a shorter wording still runs past its target: offered only when none fit, to trim by a word. */
  over?: number;
  /** A quick wording whose meaning check is still running. */
  checking?: boolean;
}

/** The meaning check of one quick wording, as /sync/check-wording gives it. */
export const checkWording = async (
  request: { text: string; sourceText?: string; candidate: string; language?: string; direction: 'shorter' | 'longer' | 'same' },
  { signal }: { signal?: AbortSignal } = {}
): Promise<{ ok: boolean; issues: string[]; backTranslation?: string }> => {
  const result = await apiJson<{ ok?: boolean; issues?: string[]; backTranslation?: string | null }>('/sync/check-wording', {
    body: { ...request, keep: keepTermsFor(request.language || '') },
    signal,
  });
  const issues = Array.isArray(result.issues) ? result.issues.filter((i) => typeof i === 'string' && i.trim()) : [];
  return {
    ok: result.ok === true,
    issues: result.ok === true ? [] : issues.length ? issues : ['The meaning may differ from the original line.'],
    ...(typeof result.backTranslation === 'string' && result.backTranslation.trim() && { backTranslation: result.backTranslation.trim() }),
  };
};

/**
 * New wordings from the server, which has checked each means what the source
 * line means, and keeps every glossary term the line uses; those that passed come first. A wording that failed the check
 * still comes back, with `issues`, so pressing the button always gives the
 * user something to judge and edit. Empty when nothing usable came back.
 */
const askForLines = async (path: string, request: LineRequest, signal?: AbortSignal): Promise<LineSuggestion[]> => {
  const { options, line, flagged } = await apiJson<{
    options?: { line: string; issues?: string[]; backTranslation?: string; over?: number }[];
    line: string | null;
    reason?: 'unusable' | 'meaning' | null;
    flagged?: { line: string; issues: string[]; backTranslation?: string; over?: number } | null;
  }>(path, { body: { ...request, keep: keepTermsFor(request.language || '') }, signal });
  const list = Array.isArray(options) ? options : line ? [{ line }] : flagged?.line ? [flagged] : [];
  return list
    .filter((o) => typeof o?.line === 'string' && o.line.trim())
    .map((o) => ({
      text: o.line,
      ...(o.issues && { issues: o.issues.length ? o.issues : ['The meaning may differ from the original line.'] }),
      ...(typeof o.backTranslation === 'string' && o.backTranslation.trim() && { backTranslation: o.backTranslation.trim() }),
      ...(typeof o.over === 'number' && o.over > 0 && { over: Math.round(o.over) }),
    }));
};

/** Shorter wordings of one line from the text model; empty when it had nothing usable. */
export const suggestShorterLine = (request: LineRequest, { signal }: { signal?: AbortSignal } = {}): Promise<LineSuggestion[]> =>
  askForLines('/sync/shorten', request, signal);

/** Fuller wordings of one line that ends too early; empty when it had nothing usable. */
export const suggestLongerLine = (request: LineRequest, { signal }: { signal?: AbortSignal } = {}): Promise<LineSuggestion[]> =>
  askForLines('/sync/lengthen', request, signal);

/**
 * Other wordings of a line that already fits, about as long as it is;
 * `targetChars` is the most its slot holds. Empty when nothing usable came back.
 */
export const suggestRewordedLine = (request: LineRequest, { signal }: { signal?: AbortSignal } = {}): Promise<LineSuggestion[]> =>
  askForLines('/sync/reword', request, signal);

/** A typical dub speaking rate, used when there is no dub to measure one from. */
export const TYPICAL_CHARS_PER_SECOND = 14;

/** Silence shorter than this sits inside a line (a breath, a comma), so it counts as speaking time. */
const LINE_BREAK_SECONDS = 0.35;

/**
 * Seconds of speech in a dub: every stretch above the noise floor, plus the
 * short pauses inside lines. The longer silences between lines are left out,
 * so characters over this is the voice's own rate, as Sync would meet it.
 * Returns 0 when the buffer holds no speech.
 */
export const measureSpeechSeconds = (buffer: AudioBuffer): number => {
  const data = buffer.getChannelData(0);
  const frame = Math.max(1, Math.round(buffer.sampleRate * 0.02));
  const levels: number[] = [];
  for (let at = 0; at + frame <= data.length; at += frame) {
    let sum = 0;
    for (let i = at; i < at + frame; i++) sum += data[i] * data[i];
    levels.push(Math.sqrt(sum / frame));
  }
  if (levels.length === 0) return 0;
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const loud = sorted[Math.floor(sorted.length * 0.95)];
  const threshold = Math.max(0.003, floor * 3, loud * 0.04);
  const frameSeconds = frame / buffer.sampleRate;
  const maxGapFrames = Math.round(LINE_BREAK_SECONDS / frameSeconds);

  let speech = 0;
  let gap = 0;
  let started = false;
  for (const level of levels) {
    if (level >= threshold) {
      if (started && gap <= maxGapFrames) speech += gap;
      speech += 1;
      gap = 0;
      started = true;
    } else if (started) gap += 1;
  }
  return speech * frameSeconds;
};

/**
 * Characters the voice is asked to say, counted as the speaking rate counts
 * them. Saved with each dub, so edits made after it don't change the rate the
 * dub is measured at.
 */
export const scriptCharacterCount = (segments: AudioSegment[]): number =>
  segments.reduce((sum, seg) => sum + (seg.textTarget || seg.targetText || '').trim().length, 0);

/** The voice's rate in characters a second, or null when it can't be believed. */
export const speakingRate = (characters: number, speechSeconds: number): number | null => {
  if (!(speechSeconds > 1) || characters <= 0) return null;
  const rate = characters / speechSeconds;
  return rate >= 5 && rate <= 35 ? rate : null;
};

/** The voice's rate as a sync measured it: each voiced line's characters over the seconds its words took. */
export const syncedSpeakingRate = (report: Pick<SyncReport, 'units'> | null | undefined): number | null => {
  let characters = 0;
  let seconds = 0;
  for (const unit of report?.units || []) {
    if (unit.silent || !(unit.speech > 0)) continue;
    characters += unit.text.trim().length;
    seconds += unit.speech;
  }
  return speakingRate(characters, seconds);
};

/** A sync closing up fewer lines than this, or less speech, doesn't say how much it closes lines up. */
const MIN_PLACED_LINES = 3;
const MIN_PLACED_SECONDS = 3;

/**
 * How much of a line's read the last sync left once it placed it: the seconds
 * from each line's first word to its last as placed, over the seconds its words
 * took as voiced. Sync cuts the pauses the original never made, closes up the
 * chunks said in one go and drops the quiet tail, so this is under 1; the
 * preview judges a line at its read times this. Lines read faster or swapped
 * for another take are left out, since their read is not the voice's own.
 * Null when too little was placed to tell.
 */
export const syncedPlacedShare = (report: Pick<SyncReport, 'units'> | null | undefined): number | null => {
  let placed = 0;
  let speech = 0;
  let lines = 0;
  for (const unit of report?.units || []) {
    if (unit.silent || unit.cutOff || !(unit.speech > 0) || unit.placedStart === null || unit.placedEnd === null) continue;
    if (unit.speedFit || unit.takeFit?.used || unit.takeChosen) continue;
    placed += Math.max(0, unit.placedEnd - unit.placedStart);
    speech += unit.speech;
    lines++;
  }
  if (lines < MIN_PLACED_LINES || speech < MIN_PLACED_SECONDS) return null;
  return Math.min(1, Math.max(0.6, placed / speech));
};

/** Rates of each current speaker's voice from complete lines of the previous dub. */
export const syncedSpeakerRates = (report: SyncReport | null | undefined, voices: Record<string, string>, mainVoice: string, language: string) => {
  const totals = new Map<string, { characters: number; seconds: number; lines: number }>();
  if (report?.language && report.language !== language) return {};
  for (const unit of report?.units || []) {
    const speaker = unit.speaker || 'Speaker';
    if (unit.silent || unit.cutOff || unit.wordTiming?.status === 'unavailable' || !(unit.speech > 0) || unit.voiceId !== (voices[speaker] || mainVoice)) continue;
    const total = totals.get(speaker) || { characters: 0, seconds: 0, lines: 0 };
    total.characters += unit.text.trim().length;
    total.seconds += unit.speech;
    total.lines++;
    totals.set(speaker, total);
  }
  return Object.fromEntries([...totals].map(([speaker, total]) => [speaker, { charsPerSecond: total.characters / total.seconds, lines: total.lines }]));
};

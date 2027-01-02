import type { SyncReport } from './services/syncService';
import type { AudioFileRecord, AudioTrack, SyncBank, SyncEdits } from './services/syncEditService';
import type { SyncTakes } from './services/syncTakes';
import type { ReviewHistory } from './services/reviewHistory';
import type { ProjectHistory } from './services/projectHistory';
import type { ChangedVoices } from './services/voiceChangeService';
import type { FileLink } from './services/fileLinks';

/**
 * One word as measured by ElevenLabs. These are the authoritative timings for
 * the whole app: subtitle cues are cut on these boundaries and never on an
 * estimate.
 */
export interface WordTimestamp {
  text: string;
  start: number; // seconds, from ElevenLabs
  end: number; // seconds, from ElevenLabs
}

/** REAPER-style silence gate for pause detection (server/lib/silenceGate.js). Times in seconds. */
export interface PauseGate {
  openDb: number;
  hysteresisDb: number;
  minSilence: number;
  minSlice: number;
  leadPad: number;
  trailPad: number;
}

/** A cut in a dub line: after this many letters of the line, and where the part after it starts, once the user placed it. */
export interface DubCut {
  letters: number;
  start?: number;
}

/** A dub line as the user placed it (AudioSegment.dubPlace). */
export interface DubPlace {
  /** Seconds where the line's first word is heard; unset, Sync places it. */
  start?: number;
  /** The line's words when it was cut: once they change, the cuts are dropped. */
  text?: string;
  cuts?: DubCut[];
  /** Cuts at the original's pauses (Cut at the original's pauses) the user turned off, by letters, while the line says `text`. */
  skip?: number[];
  /**
   * The line stretched on Review's dub lane: read this many times as fast as
   * it is voiced (pitch kept), while it says `text`. Sync voices the line,
   * then stretches it to this (ffmpeg's atempo). Unset is 1.
   */
  rate?: number;
}

export interface AudioSegment {
  id: number | string;
  startTime: number; // in seconds
  endTime: number; // in seconds
  duration: number; // in seconds
  speaker?: string;
  textSource?: string; // Transcribed source-language text
  textTarget?: string; // Translated text (timings are NOT re-derived from it)
  /**
   * The translation as the voice says it: `textTarget` with a pause mark
   * (`[pause 0.6s]`) where the original speaker paused. Sync voices it only
   * while `textTarget` is still that translation; an edit leaves it unused.
   */
  pausedTarget?: string;
  /**
   * Sync cuts this cue at every pause of the original
   * it has a mark for, and at the pause before it, even where the voice reads
   * straight on, between the two words. Off, a cut is made only where the
   * voice pauses or a comma or full stop dips (sound first).
   */
  cutEveryPause?: boolean;
  /**
   * Commas only the voice gets, as the user set them on Review (Voice commas):
   * `at` the letters of the line said before each, while the line still says
   * `text`. None (`at` empty) keeps the app from putting any in. Without this
   * the app decides (services/voiceCommas.ts). Never part of the script.
   */
  voiceCommas?: { text: string; at: number[] };
  /**
   * The marks of `pausedTarget` Sync placed by estimate, where the
   * line's word order had no place for a pause: `marks` are their indexes in
   * order, while `pausedTarget` is still `paused`. Shown in their own colour.
   */
  pauseGuess?: { paused: string; marks: number[] };
  /**
   * The original pauses in this cue, but its translation (Flow) has no pause
   * while the line still says `text`: no place in it keeps the thought whole,
   * or the speaker was only searching for a word (`searching`). Nothing asks
   * for a place again by itself; Mark pauses on the line does.
   */
  pausesLeftOut?: { text: string; searching?: boolean };
  emotion?: string; // Specific tone or vocal style
  speedRate?: number; // Target speed pacing
  /**
   * Seconds the user trimmed this cue's dub line to on the sync timeline, set
   * on the line's first cue. Suggestions aim for it instead of the length
   * worked out from the slot; Sync still starts the line with its sentence.
   */
  dubTargetSeconds?: number;
  /**
   * Where the user placed this cue's dub line on Review's dub lane, set on the
   * line's first cue: where its first word is heard, and the cuts that split
   * it into parts placed on their own. Sync places the line there.
   */
  dubPlace?: DubPlace;
  /** Word timings from ElevenLabs, used to cut SRT cues exactly. */
  words?: WordTimestamp[];
  /**
   * Where this cue's timing came from. 'elevenlabs' means measured from audio;
   * 'derived' means computed inside a measured cue (e.g. a hand split of a
   * typed cue with no word data).
   */
  timingSource?: 'elevenlabs' | 'derived';

  /*
   * Legacy aliases kept in sync with textSource/textTarget by the components
   * that write them. Older cues and sample sessions still carry these names.
   */
  originalText?: string;
  targetText?: string;
  text?: string;
}

/** The voice one speaker is dubbed with, in a dub with several speakers. */
export interface SpeakerVoice {
  voiceId: string;
  /** The dub language Dhvani picked this voice for; unset once the user picks one. In another language it is picked anew. */
  auto?: string;
  /**
   * The speaker's own settings, on a cast sent to be voiced only (castForVoicing
   * in services/castService.ts); never kept in a project's cast.
   */
  own?: SpeakerOwnSettings;
}

/** Who a speaker is, for the translation: their words about themself agree with it. */
export type SpeakerGender = 'woman' | 'man';

/** Voice settings one speaker has of their own; one left out is the main voice's. */
export interface SpeakerOwnSettings {
  speed?: number;
  stability?: number;
  style?: number;
}

/** What the user set for one speaker in the Cast, besides their voice. */
export interface SpeakerProfile extends SpeakerOwnSettings {
  gender?: SpeakerGender;
  /** The user handed this speaker back to the main voice, so none is picked for them before a dub. */
  likeMain?: true;
}

/**
 * How a mix of several voices that peaks above full scale is handled: kept
 * exactly as summed in a 32-bit float file, or turned down as a whole.
 */
export type MixPeakMode = 'float' | 'lower';

/** What mixing a dub with several speakers did, from the server. */
export interface DubMixReport {
  speakers: string[];
  /** The mix's peak in dBFS (above 0 when speakers talking together sum past full scale), and where. */
  peakDb: number | null;
  peakAt: number;
  overFullScale: boolean;
  peak: MixPeakMode;
  /** How far the whole mix was turned down; 0 unless `peak` is 'lower' and it went over. */
  loweredDb: number;
  /** dB per speaker when speakers were evened out; empty otherwise. */
  gains: Record<string, number>;
  /** Synced dubs: overlaps kept from the original, and lines of one speaker that ran into each other. */
  overlapsKept?: number;
  selfOverlaps?: number;
}

/** One speaker's part of a dub, the same length as the mix. */
export interface DubStem {
  speaker: string;
  blob: Blob;
}

export type AudioTrackMode = 'source' | 'synth' | 'both';
/** How a track switch moves playback: where the new track starts, and whether it plays. */
export interface TrackSwitchOptions {
  /** Position on the new track; defaults to where the heard track is now. */
  seek?: number;
  /** Defaults to whether something is playing now. */
  play?: boolean;
}
export type StudioViewMode = 'express' | 'dual' | 'script' | 'teleprompter';

export enum ProcessingStatus {
  IDLE = 'IDLE',
  READY = 'READY', // Media loaded and analysed, waiting for transcription
  QUEUED = 'QUEUED', // New status for batch
  UPLOADING = 'UPLOADING', // Uploading to Gemini
  ANALYZING_AUDIO = 'ANALYZING_AUDIO',
  GENERATING_XML = 'GENERATING_XML',
  VALIDATING_XML = 'VALIDATING_XML',
  SYNTHESIZING_AUDIO = 'SYNTHESIZING_AUDIO',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR',
}

export interface ProcessingResult {
  xml: string;
  segments: AudioSegment[];
}

export interface AudioMetadata {
  duration: number;
  fileName: string;
  fileType: string;
}

export interface ValidationResult {
  isValid: boolean;
  durationStatus: "Safe" | "Risk of Exceeding" | "Too Short" | "Unknown";
  timingMatch: "Accurate" | "Misaligned" | "Not Applicable";
  issues: string[];
}

export interface SubtitleConfiguration {
  maxCharsPerLine: number;
  maxLinesPerCue: number;
  maxSecondsPerCue: number;
  strategy?: string;
}

export interface PronunciationPair {
  id: string; 
  original: string; 
  replacement: string; 
}

// Undo/Redo State Snapshot
export interface JobSnapshot {
  script: string;
  segments: AudioSegment[];
  pronunciations: PronunciationPair[];
  timestamp: number;
}

export interface JobHistory {
  past: JobSnapshot[];
  future: JobSnapshot[];
}

/**
 * Where a job's target-language lines came from. A transcript waits in
 * 'pending' until the user picks automatic translation or their own script;
 * nothing is translated before that choice. Jobs saved before this field
 * existed have it unset and are treated as already chosen.
 */
export type TargetSource = 'pending' | 'translated' | 'custom';

/** The script a dub was voiced from, for a sync to cut its lines from that dub (see BatchJob.dubLines). */
export interface DubLines {
  /** Names the dub on the server, which the app sends it to before a sync. */
  dubId: string;
  voiceId: string;
  modelId: string;
  /**
   * How a continuous read was voiced (voice settings, emotion, loudness), so
   * Sync again reads the script again only when that changes. Absent on dubs
   * made before Dub and Sync were one step.
   */
  readKey?: string;
  /** The cues as the dub says them, in spoken order. */
  cues: {
    id: string;
    text: string;
    /** Commas the voice was given that the script doesn't have (voiceCommas.ts), as letters said before each. */
    commas?: number[];
  }[];
}

/**
 * A smaller copy of the project's video (the Add video window, or Make video
 * smaller in Projects). Only the picture is made smaller; the sound is copied
 * as it is.
 */
export interface SmallerVideo {
  /**
   * 'adding': the video is being added and only the copy is kept, so the
   * original is never saved while it runs; 'existing': an old project's
   * video, kept until the copy is ready.
   */
  mode: 'adding' | 'existing';
  /**
   * 'interrupted': Dhvani closed before the copy was ready; 'kept': the
   * original was added as it is (asked or by "the same from now on").
   */
  state: 'running' | 'done' | 'stopped' | 'failed' | 'interrupted' | 'kept';
  height: 720 | 480 | 360;
  /** Size of the original, and of the copy once made. */
  fromBytes: number;
  toBytes?: number;
  encoder?: string | null;
  /** Why it failed, in words for the user. */
  message?: string;
  /** Chosen by "Do the same for big videos from now on", not asked. */
  auto?: boolean;
  /** The line under the file row about it was closed. */
  seen?: boolean;
}

// New Interface for Batch Processing
export interface BatchJob {
  id: string;
  /** The project's name as the user set it. Unset means its file's name. */
  name?: string;
  /** When the project was made and last worked on, in ms. Unset on projects saved before these were kept. */
  createdAt?: number;
  updatedAt?: number;
  /** The step the user last picked on this project, so opening it again lands there. */
  lastStep?: number;
  file: File;
  /**
   * A big video kept as a link to the user's file instead of a copy (Big
   * files on; services/fileLinks.ts). Saved in place of `file`, which is
   * opened from it again after a restart.
   */
  fileLink?: FileLink | null;
  /** A smaller copy of the video, being made or made. */
  smallerVideo?: SmallerVideo;
  status: ProcessingStatus;
  
  // Inputs
  script: string;
  /** Target (translation) language. */
  language: string;
  /** Language named for the transcription (an AI app's dub can name one); '' means ElevenLabs heard it by itself. */
  sourceLanguage?: string;
  /** Source language ElevenLabs actually detected. */
  detectedLanguage?: string;
  manualDuration: string;
  expression: string;
  /**
   * Voice expression Natural heard ahead of Dub: each line's dub text with the
   * original speaker's delivery tags, by expressionLineKey (language, times
   * and words), so only edited lines are heard again. Never part of the
   * script or subtitles, and not an undo step. See services/expressionPrep.ts.
   */
  expressionTags?: Record<string, { text: string; mine?: boolean; rules?: string; heard?: string }>;
  /**
   * Match the original's pace and pauses, for this project (off unless turned
   * on): each line voiced at the pace the speaker said it, with the pause
   * they left after it, measured from the original's timing. See services/linePace.ts.
   */
  paceMatch?: boolean;
  /** Tags off (Review's Tags window): no tag reaches the voice, not Natural's, the user's own or pace and pauses; all are kept for when they are on again. */
  tagsOff?: boolean;
  /** Lines whose pace or pause was changed by hand, by paceLineKey (their times). Kept while the match is off. */
  paceEdits?: Record<string, { pace?: 'slow' | 'natural' | 'brisk'; pause?: number }>;
  pronunciations: PronunciationPair[];
  customPrompt?: string;
  promptPresetId?: string;
  
  // History
  history: JobHistory;

  // Analysis Data
  audioMetadata: AudioMetadata | null;
  /**
   * The original as the page holds it: decoded whole, or (a long video, any
   * file once the server can read it) its peaks and levels, its samples read
   * a stretch at a time (services/originalAudio.ts).
   */
  audioBuffer: import('./services/waveform').WaveAudio | null;
  segments: AudioSegment[];
  analysisSensitivity?: number; // 0 to 100 sensitivity threshold for pause detection (default: 50)
  /** Pause detection's gate set by hand (Advanced gate); unset = taken from analysisSensitivity. */
  analysisGate?: PauseGate | null;
  
  // Outputs
  xmlOutput: string;
  validationResult: ValidationResult | null;
  
  // We store Blobs for persistence, URLs for display
  synthesizedAudioUrl: string | null;
  synthesizedBlob: Blob | null; // Added for IndexedDB persistence
  
  synthAudioBuffer: AudioBuffer | null; // Visual waveform data for output
  /**
   * Characters in the script the dub was voiced from. The voice's speaking
   * rate is these over the dub's seconds of speech, so editing the script
   * afterwards doesn't shift the rate every estimate is made at.
   */
  dubScriptCharacters?: number;
  /**
   * What the dub above says, cue by cue, and with which voice: a sync with the
   * same voice cuts every line that still reads the same out of the dub
   * instead of voicing it again. With several speakers, their one-take reads
   * joined end to end (services/speakerReads.ts), the cues in that order.
   */
  dubLines?: DubLines | null;
  
  srtUrl: string | null; // New field for SRT download
  srtBlob: Blob | null; // Added for IndexedDB persistence
  
  /** Original-language SRT built straight from ElevenLabs word timestamps. */
  originalSrt?: string;
  /** Translated SRT carrying the exact same timestamps. */
  translatedSrt?: string;
  /** Automatic translation, the user's own script, or not chosen yet. */
  targetSource?: TargetSource;
  /**
   * The segments as transcribed, kept from the first split or merge on the
   * transcript screen so Reset can put the cuts back. Cleared by transcribing again.
   */
  transcriptCuts?: AudioSegment[] | null;
  /** Undo and Redo for the script, back to the AI translation or a pasted script. */
  reviewHistory?: ReviewHistory | null;
  /** The project's one undo history: the script and the dub, every change (services/projectHistory.ts). */
  projectHistory?: ProjectHistory | null;
  /**
   * Which Sync the bank is from: a new one with every Sync (and when the voice
   * changer makes the whole dub one file). Between two, the bank only grows.
   */
  syncEpoch?: string | null;

  /**
   * The synced dub: Sync's own file, kept beside the dub above (a dub made
   * before Dub and Sync were one step), which it never replaces. Every step
   * plays this one under the original once there is one.
   */
  syncedAudioUrl?: string | null;
  syncedBlob?: Blob | null;
  /**
   * The synced dub as the waves draw it: its peaks, its samples left in
   * `syncedBlob` (StreamedAudio), so a long dub isn't held in memory whole.
   */
  syncedAudioBuffer?: import('./services/waveform').WaveAudio | null;
  /** Set with the synced dub: how each line lined up with the source, with any Edit timing edits measured in. */
  syncReport?: SyncReport | null;
  syncOptions?: import('./services/syncService').SyncOptions;
  /**
   * Edit timing. The bank is every line as Sync placed it (its samples in
   * `syncBankBlob`); `syncEdits` is what the user did to them, and
   * `syncBaseReport` the report as Sync made it, before any edit. The synced
   * dub above is rendered from the bank with the edits.
   */
  syncBank?: SyncBank | null;
  syncBankBlob?: Blob | null;
  syncEdits?: SyncEdits | null;
  /** The synced dub's file does not have the newest edits yet: it is rendered at the next pause, or when the project is next open. */
  syncRenderDue?: boolean;
  /** Tracks of outside audio under the dub in Edit timing; their clips are in `syncEdits` (syncEditModel's AUDIO_CLIP_PREFIX). */
  syncAudioTracks?: AudioTrack[] | null;
  /** The files those clips are cut from, as they were dropped. Kept until the project goes, so undo can bring a clip back. */
  syncAudioFiles?: AudioFileRecord[] | null;
  syncBaseReport?: SyncReport | null;
  /** Retaken lines, by line key: each keeps its own seed, so its new take survives later Syncs and reloads. */
  syncLineSeeds?: Record<string, number> | null;
  /** How many takes each retaken line asked for (1 to 3), by line key; a line missing here had 3. */
  syncLineTakes?: Record<string, number> | null;
  /** The seed every line of this project's dub is read with, kept so a dub run after a restart finds the lines it already voiced. */
  syncSeed?: number | null;
  /** A dub was running when Dhvani closed; Dub offers to resume it. */
  syncInterrupted?: boolean;
  /** Takes chosen in Review for lines that ran long (a better fitting take, or one read faster), by line key. */
  syncTakeChoices?: Record<string, { seed?: number; speedScale?: number; pace?: string; text: string }> | null;
  /** Lines whose offered take the user kept the old take over: not voiced again to fit. */
  syncDeclinedTakes?: string[] | null;
  /** Lines changed since the last Sync (reworded, cut, joined or retaken), by line key: the next Sync re-voices them. */
  syncPendingLines?: string[] | null;
  /** Pending lines whose only change since Sync is their words (syncPending.ts): the takes panel retakes them in the new words where they are, no Sync again. */
  syncPendingWords?: string[] | null;
  /** Lines Sync changed lines only locked for its run (syncAgainGuard.ts linesToHold): let go again once it ends. */
  syncHeldLines?: string[] | null;
  /**
   * Update script: the project whose Dhvani JSON this one was opened from
   * (its id in that file), and the cues as the last such file had them, to
   * tell the script's later changes from the ones made here.
   */
  scriptOrigin?: string | null;
  scriptBase?: AudioSegment[] | null;
  /**
   * Takes asked for after Sync, by line key: every take of the line, Sync's own
   * among them, and the one it plays (see syncTakesService.ts). Their samples
   * are in the bank above; the next Sync keeps the picked ones and starts afresh.
   */
  syncTakes?: SyncTakes | null;
  /**
   * The synced dub as it was before the voice changer replaced the whole file,
   * with its lines and edits: Undo voice change puts it back. Cleared by a new Sync.
   */
  syncBeforeVoiceChange?: {
    syncedBlob: Blob;
    syncReport: SyncReport | null;
    syncBank: SyncBank;
    syncBankBlob: Blob;
    syncEdits: SyncEdits | null;
    syncBaseReport: SyncReport;
    syncTakes: SyncTakes | null;
    syncedStems: DubStem[] | null;
    syncMix: DubMixReport | null;
  } | null;

  /**
   * Speakers changed into another voice by the voice changer, line by line:
   * their retakes, and lines a Sync voices again, are changed into it too
   * (services/voiceChangeService.ts). Cleared with the dub.
   */
  syncChangedVoices?: ChangedVoices | null;

  /** The voice each speaker is dubbed with, by speaker name. A speaker not in it gets the main voice. */
  cast?: Record<string, SpeakerVoice>;
  /** The main voice the user picked in this project: it is never changed for another. Unset, Dhvani may pick one. */
  mainVoicePicked?: string;
  /** The main voice Auto cast left this project with, while the user picked none: brought back when it is opened, whatever voice another project had meanwhile. */
  mainVoiceAuto?: string;
  /** Who speaks most has the main voice only for want of one of their own ("a woman, in Sadhguru's"): Dub & sync waits until the user picks one or asks Auto cast. */
  mainVoiceWaits?: boolean;
  /**
   * Sadhguru's voice as picked in this project before it had any dub words, so
   * its dub language may still change: what was kept for him in `language`
   * before (`was`), to put back if it does (components/useAppMemory.ts).
   */
  sadhguruPick?: { voiceId: string; language: string; was: { id: string; name: string } | null };
  /** Each speaker's gender and own voice settings, by speaker name, as set in the Cast. */
  speakerProfiles?: Record<string, SpeakerProfile>;
  /**
   * Subtitles edited by hand in Export subtitles, by track and timing
   * ("target:synced"): they replace the automatic cuts for that export.
   */
  subtitleEdits?: Record<string, SubtitleEdit> | null;
  /** How Video edit's captions look over the picture and in its MP4 (services/captionStyle.ts); unset is the default look. */
  captionStyle?: Partial<import('./services/captionStyle').CaptionStyle> | null;
  /** The stretch of the video Video edit keeps, in seconds on the dub's clock; unset keeps it all. Only the MP4 is cut. */
  videoTrim?: import('./services/videoEdit').VideoTrim | null;
  /** Video clips placed on V2, V3, … in Video edit; each brings its own sound on a track of its own. */
  videoInserts?: import('./services/videoEdit').VideoInsert[] | null;
  /** Video edit's Generate boxes and the takes of generated clips (every file made for a spot). */
  videoGenerations?: import('./services/videoEdit').VideoGenerations | null;
  /** The app's memory in this project: what is off in it, and the settings it started with (services/memory.ts). */
  memory?: import('./services/memory').ProjectMemory;
  /** The caption limits of this project alone (words a line, lines at once), as a format set them; unset, the app's own hold (srtService srtOptionsFor). */
  captionCues?: import('./services/formats').FormatCues | null;
  /** The format on this video (services/formats.ts): what it put here, and what was there before, until it is kept. */
  videoFormat?: import('./services/formats').PutFormat | null;
  /** The user's own end slide on this video (services/endSlide.ts): the clips it lies on, or that none is wanted here. */
  endSlide?: import('./services/endSlide').EndSlideState | null;
  /** How the original ends, found once in its video (server/lib/endSlideFind.js). Not in the undo history. */
  endingFound?: import('./services/endSlide').EndingFound | null;
  /** Video edit's Story: the raw footage as it was looked through and what was asked for (services/story.ts); the films are timelines. */
  videoStory?: import('./services/story').VideoStory | null;
  /** Video edit's timelines when there are several (services/timelines.ts): the open one's fields are the project's own. */
  videoTimelines?: import('./services/timelines').VideoTimelines | null;
  /** Video edit's Media bin: videos and sound brought in, to drag onto the timeline. */
  videoMedia?: import('./services/videoEdit').MediaItem[] | null;
  /** Projects dubbing the same video into other languages (Simple's Add a language) share this: the first one's id. */
  familyId?: string;
  /**
   * Dub only part of the video (Simple's Setup): only the cues said in it are
   * translated and voiced, the rest of the transcript kept untranslated; the
   * MP4, the audio and the subtitles are cut to it (services/dubPart.ts).
   */
  dubPart?: { start: number; end: number } | null;
  /**
   * Simple Mode's one-button run (Translate & dub): set when pressed, cleared
   * once the dub is made. Kept with the project so an app closed halfway
   * carries on where it stopped. `script: 'own'` waits for a pasted script
   * and never translates.
   */
  simpleRun?: { script: 'translate' | 'own'; startedAt: number; voicesOk?: boolean; voicesAuto?: boolean; translator?: 'eleven'; scriptOk?: boolean } | null;
  /** Video edit's video tracks above V1: how many are shown, which are turned off. */
  videoTracks?: import('./services/videoEdit').VideoTracks | null;
  /** How Video edit's MP4 mixes its sound (tracks, the video's own sound, ducking); unset is the default mix. */
  videoMix?: Partial<import('./services/videoEdit').VideoMix> | null;
  /**
   * Edit only: Video edit with no transcript and no dub (services/editOnly.ts).
   * The project holds a silent dub with no lines; the video's own sound plays.
   */
  editOnly?: boolean;
  /** V1's pieces where the user put them (services/v1Runs.ts); unset, the whole video from 0. Shared by every timeline, as the dub is. */
  videoRuns?: import('./services/v1Runs').V1Runs | null;
  /** Effects on V1's cuts (whip, zoom blur, light leak, flash, dip): services/cutFx.ts. */
  videoCutFx?: import('./services/cutFx').CutFx[] | null;
  /** Video edit's own text over the picture (titles, names), drawn in its preview and MP4. */
  videoTexts?: import('./services/textOverlay').TextItem[] | null;
  /** Video edit's Screen page: words found burned into the video, what replaces each, and how far the looking got. */
  screenText?: import('./services/screenText').ScreenTextState | null;
  /** Video edit's Frame: the MP4's shape (9:16, 1:1, 4:5) and where its window sits over time. */
  videoFrame?: Partial<import('./services/videoFrame').VideoFrame> | null;
  /** Video edit's Looks: colour grades over stretches of the video, drawn in its preview and MP4. */
  videoLooks?: import('./services/videoLooks').VideoLook[] | null;
  /** Video edit's V1 Transform: the main video zoomed, moved and turned in the frame; unset fills it. `keys`: its keyframes on the dub's clock. */
  videoTransform?: (Partial<import('./services/videoEdit').ClipTransform> & { keys?: import('./services/videoEdit').ClipKeys | null }) | null;
  /** The editor's own notes on the Edit timing timeline. Nothing renders or exports them. */
  syncMarkers?: TimelineNote[] | null;
  /** Edit timing's track heights (px) where they were dragged from their own, by lane name. A view setting: not in the undo history. */
  syncTrackHeights?: Record<string, number> | null;
  /** Snap (the magnet) turned off: kept with the project and shared by Edit timing and Video edit. Unset = on. A view setting: not in the undo history. */
  syncSnapOff?: boolean | null;
  /** Locked sound tracks (DUB_LOCK for the dub, else a track's lane): nothing on them changes by hand. A view setting: not in the undo history. */
  syncLockedLanes?: string[] | null;
  /** Link off (Video edit): the dub and its captions move on their own. Unset = linked, each moving the other. A view setting: not in the undo history. */
  captionLinkOff?: boolean | null;
  /** The dub's words on each line's take, lined up once per take for captions on the voice (services/voiceWords.ts). Not in the undo history. */
  voiceWords?: import('./services/voiceWords').VoiceWordStore | null;
  /** Its ILP archive name and folder (services/archive.ts): while on, exports are written there. A setting: not in the undo history. */
  archive?: import('./services/archive').ProjectArchive | null;
  /** The ClickUp task this project was opened from (services/clickup). */
  clickup?: import('./services/clickup').ProjectClickup | null;
  /** Made by an AI app through Dhvani's MCP server (services/agentJobs.ts): which app, and its dub job. */
  agent?: { client: string; jobId: string } | null;
  /** Seconds of black and silence before the original's 0 (Ctrl + A and drag in Video edit, or the Inspector): every track starts that much later in the timeline and the exports. Unset = none. */
  leadIn?: number | null;
  /** Each speaker's level in dB, set on their lane in Edit timing; the synced dub is rendered with it (services/speakerLevels.ts). */
  syncSpeakerLevels?: Record<string, number> | null;
  /** Set when the dub was voiced by several speakers: one track per speaker, and what the mix did. */
  dubStems?: DubStem[] | null;
  dubMix?: DubMixReport | null;
  /** The same for the synced dub. */
  syncedStems?: DubStem[] | null;
  syncMix?: DubMixReport | null;
  
  // Errors
  errorMsg: string | null;
  /**
   * Set when transcription succeeded but translation did not. Transcription
   * data is preserved so the user can retry translation alone.
   */
  translationWarning?: string | null;
  /** The cues the last translation left with their previous text, so only they can be translated again. */
  untranslatedCueIds?: string[] | null;
  /**
   * The translation running on the backend when this was last saved: set when
   * one starts, cleared when it ends. Still set on opening means the page went
   * away mid-translation; translating again with the same settings asks the
   * backend for that one instead of starting (and paying for) another.
   */
  translationRun?: { id: string; mode: 'fast' | 'natural' | 'flow' | 'full' | 'threeStep'; targetLanguage: string; cueCount: number; promptKey: string; startedAt: number } | null;
  /**
   * The key terms and talk brief of the last translation, for its language and
   * style (promptKey): the next translation says the same terms the same way
   * and skips reading the whole talk for them again.
   */
  translationTerms?: { targetLanguage: string; promptKey: string; terms: { english: string; translated: string }[]; brief: Record<string, unknown> | null; sample?: string | null } | null;
  /** Lines the last translation's meaning check still doubts (Review marks them; the user decides). */
  translationDoubts?: TranslationDoubt[] | null;
  /** Check meaning & flow: which lines were read against the original, and what was found (services/scriptCheck.ts). */
  scriptCheck?: ScriptCheck | null;
  /** The last 3-Step Script translation's steps (Steps window); cleared when another mode translates. */
  threeStepRun?: ThreeStepRun | null;
  /**
   * ElevenLabs' translation (borrowed from their Dubbing): one ElevenLabs dub
   * whose translated transcript is placed on these cues. `use` says what the
   * user asked for: 'apply' fills the script; 'compare' keeps it beside
   * Dhvani's for picking line by line. Kept so a reload never pays twice.
   */
  elevenTranslation?: ElevenTranslation | null;
}

export interface ElevenTranslation {
  /** 'sending' until ElevenLabs gave the dub an id; 'dubbing' while it runs. */
  status: 'sending' | 'dubbing' | 'done' | 'failed';
  use: 'apply' | 'compare';
  dubbingId?: string;
  targetLanguage: string;
  /** ElevenLabs' code for the target language (hi, ta, …). */
  targetCode?: string;
  startedAt: number;
  /** Seconds of the source sent. */
  seconds: number;
  /** ElevenLabs' guess of how long the dub takes. */
  expectedSeconds?: number | null;
  cueCount: number;
  error?: string | null;
  /** The ElevenLabs line for each cue (by cue id); '' = none fell on it. */
  lines?: Record<string, string>;
  flags?: Record<string, 'missing' | 'split'>;
  /** Credits used before the start, and how many the dub took (measured, when known). */
  creditsBefore?: number | null;
  creditsUsed?: number | null;
  /** Set once 'apply' wrote the lines into the script. */
  applied?: boolean;
  /** Compare: cues where the ElevenLabs line is used, and the Dhvani line each replaced. */
  picked?: Record<string, { text: string; paused?: string }>;
}

/** One subtitle as edited by hand: its times in seconds, its text (a line break per subtitle line). */
export interface EditedSubtitle {
  start: number;
  end: number;
  text: string;
  /** The text the automatic cut gave it, when editing began; absent for one split or merged by hand. */
  auto?: string;
  /** Its time came from a split with no measured words, shared out by word length. */
  estimated?: boolean;
  /** Turned off by hand on the timeline: not on the picture nor in the MP4. The .srt keeps it. */
  off?: boolean;
  /** Its own MotionCaption animation (Video edit's Motion page), over the one for all. */
  motion?: string;
  /** Its words' own looks, by word index (Video edit's Words). */
  words?: Record<string, import('./services/captionStyle').CaptionWordLook>;
  /** Its own look over the caption style for all (Video edit's Style tab, Apply to: This caption). */
  look?: import('./services/captionStyle').CaptionLookPatch;
  /** Its own Words at a time over the caption style's (Video edit's Words tab, Apply to: This caption). */
  chunk?: import('./services/captionStyle').CaptionChunk;
  /** Its end was trimmed by hand short of the next caption: it does not run on to the next one (Video edit). */
  endHeld?: boolean;
  /** Trimmed, cut or put there by hand in Video edit: it stays at its times, and is not put back on its first and last word (services/videoEdit.ts fitCaptionsToVoice). */
  placed?: boolean;
  /** Half of a caption of one word cut in two: both halves say that word, and joined they say it once. */
  twin?: boolean;
  /**
   * Where on the dub it belongs, kept once it or its line was moved apart
   * from the other with Link off (services/captionFollow.ts voiceAnchor): the
   * line, seconds into the line's take where it starts, and that take's hash.
   */
  voice?: { line: string; at: number; hash: string };
  /**
   * Its line got a new take whose words are not timed yet, so its place is a
   * guess (services/captionFollow.ts settleCaptions): the line, that take's
   * hash, its first and last word among the line's `of` words, and the guess.
   * Gone once the words are timed, or once it is moved by hand.
   */
  awaits?: { line: string; hash: string; words: [number, number]; of: number; start: number; end: number };
}

export interface SubtitleEdit {
  cues: EditedSubtitle[];
  /** A fingerprint of the automatic subtitles they were edited from: when it no longer matches, the dub or the settings changed since. */
  basis: string;
  /** Captions that went when V1 was trimmed under them; the same edge brings them back (services/v1Arrange.ts). */
  away?: AwayCaption[];
}
/** A caption taken off with its stretch of V1: its times on the video's own clock, and the dub line it was said with. */
export interface AwayCaption {
  cue: EditedSubtitle;
  line?: string;
}

/** A marker on the Edit timing timeline: a time and the editor's note, as Resolve's markers. */
export interface TimelineNote {
  id: string;
  time: number;
  note: string;
  /** Resolve's marker name; empty: "Marker N". */
  name?: string;
  /** One of Resolve's marker colours by name; none: Blue, Resolve's own. */
  color?: string;
  /** Seconds a duration marker runs; none or 0: a single point. */
  duration?: number;
}

/** A line the translation's meaning check still doubts after every fix. */
export interface TranslationDoubt {
  cueIds: string[];
  english: string;
  problem: string;
  /** `pause`: the words are right, but the voice falls silent in the middle of a thought. */
  kind?: 'pause';
}

/** What a script check finds: the meaning changed, the sentence follows the original's order, or the voice stops inside a phrase. */
export type ScriptFindingKind = 'meaning' | 'flow' | 'pause';

/** One sentence of the dub script with a problem. */
export interface ScriptFinding {
  id: string;
  /** What its dub words literally say, in English. */
  says?: string;
  problems: { kind: ScriptFindingKind; what: string }[];
  /** The sentence's lines as they were read; `after` on those its fix changes, on none when no safe fix was found. */
  lines: { id: string; before: string; after?: string }[];
  /** The user read it and said the line is right. */
  dismissed?: boolean;
}

/** What Check meaning & flow has read in a project, and found. */
export interface ScriptCheck {
  /** The dub language it was read in; another one starts anew. */
  language: string;
  /** Line id → the line's words when it was read (services/scriptCheck.ts lineKey); several, with spaces between, after words moved over. */
  checked: Record<string, string>;
  findings: ScriptFinding[];
  /** Stops found in code that the user said are right (pauseName). */
  pausesRight?: string[];
  at?: number;
}

/** One part of a 3-Step Script translation: its cues and what each of the team's three prompts answered. */
export interface ThreeStepPart {
  cueIds: string[];
  /** Silence after the part's last cue, as its table said. */
  gapAfter?: number;
  /** Step 1's whole reply (English, then the script for tuning). */
  step1: string;
  /** Step 2's whole reply (English transcript, then the dubbing script). */
  step2: string;
  /** Step 3's script, as placed on the lines. */
  step3: string;
  /** The script was cut onto the lines by time share (the model's cut changed words). */
  placedByTime?: boolean;
  /** The model that wrote each step. */
  models?: { step1: string | null; step2: string | null; step3: string | null };
}

/** The last 3-Step Script translation of a project, for the Steps window. */
export interface ThreeStepRun {
  targetLanguage: string;
  /** The talk's speed in syllables a second, so a part run again reads its table the same way. */
  talkRate: number | null;
  parts: ThreeStepPart[];
  at: number;
  /** The name of the user's own prompts the run used (Prompts tab); none = the team's. */
  promptSet?: string | null;
}

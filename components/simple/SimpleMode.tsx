import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Captions, Check, Download, Film, Loader2, Mic, RotateCcw, Volume2, X } from 'lucide-react';
import type { AudioSegment, BatchJob, TrackSwitchOptions } from '../../types';
import type { SyncProgress, SyncUnitReport } from '../../services/syncService';
import type { RetranslateProgress } from '../../services/subtitleService';
import { clockLabel, nextRunStep, runShare, runStepsFor, simplePage, type RunStep, type SimplePage, type SimpleRun, type SimpleScript } from '../../services/simpleMode';
import { Select, languageOptions } from '../Select';
import type { ReviewVideo } from '../ReviewVideoPanel';
import { MIN_PART, clampPart, cuesInPart, parseClock, partClock } from '../../services/dubPart';
import { SimpleSteps } from './simpleRun';
import { SimpleCheckPage } from './SimpleCheckPage';
import type { SimpleBackgroundState } from './SimpleBackground';
import { SimpleVoicesCard, type SimpleSpeaker } from './SimpleVoicesCard';
import { SimpleScriptPage } from './SimpleScriptPage';
import type { SyncPreviewUnit } from '../../services/syncService';
import type { SyncEditPart } from '../../services/syncEditModel';
import type { SimpleTimelineSpeakerLevels } from './SimpleTimeline';
import type { MixerTrack, MixerLevels, TrackLevel } from '../useTrackMixer';


export interface SimplePlayer {
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  playbackRate: number;
  duration: number;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onPlaybackRateChange?: (rate: number) => void;
  trackMode: 'source' | 'synth' | 'both';
  onTrackModeChange: (mode: 'source' | 'synth' | 'both', options?: TrackSwitchOptions) => void;
  /** The listening level (fader and mute) of the original and the dub, shared with Pro's Dub step; never changes a file. */
  levels?: MixerLevels;
  onLevelChange?: (track: MixerTrack, patch: Partial<TrackLevel>) => void;
}

export interface SimpleModeProps {
  job: BatchJob | null;
  segments: AudioSegment[];
  /** The drop area, as Pro's first page draws it. */
  uploadArea: React.ReactNode;
  // Setup
  languages: { code: string; label: string }[] | string[];
  sourceLanguage: string;
  targetLanguage: string;
  onSourceLanguageChange?: (language: string) => void;
  onTargetLanguageChange: (language: string) => void;
  multiSpeakerInput: boolean;
  onMultiSpeakerInputChange?: (on: boolean) => void;
  onSpeakerCountChange?: (count: number) => void;
  voiceName: string | null;
  /** The voice list, in a popover under the Voice button. */
  renderVoicePicker: (anchor: HTMLElement, close: () => void) => React.ReactNode;
  /** Who speaks, once transcribed: with more than one, the Dubbing page asks for a voice each. */
  speakers: SimpleSpeaker[];
  /** The voice list for one speaker. */
  renderSpeakerVoicePicker: (speaker: string, anchor: HTMLElement, close: () => void) => React.ReactNode;
  /** Hear a speaker's voice read their part of the dub. */
  renderSpeakerVoiceTry: (speaker: string) => React.ReactNode;
  /** Gives speakers without a voice of their own different ones; marks the run so it happens once. Absent until the voice list is loaded. */
  onAutoCast?: (run: SimpleRun) => void;
  // The run
  transcribed: boolean;
  scriptPending: boolean;
  hasDub: boolean;
  isTranscribing: boolean;
  isTranslating: boolean;
  dubRunning: boolean;
  transcribeStatus?: string;
  translationProgress?: RetranslateProgress | null;
  syncProgress?: SyncProgress | null;
  onSetRun: (run: SimpleRun | null) => void;
  onTranscribe: () => Promise<boolean>;
  onTranslate: () => Promise<void>;
  /** Credits ElevenLabs' translation is thought to take; null hides the choice (no file or same language). */
  elevenEstimate?: number | null;
  /** Starts ElevenLabs' translation into the script (the user picked it on Setup). */
  onElevenTranslate?: () => void;
  /** Stops ElevenLabs' translation and removes its dub. */
  onCancelEleven?: () => void;
  onStartDub: () => void;
  onCancelTranscription?: () => void;
  onCancelTranslation?: () => void;
  onCancelSync?: () => void;
  /** Pro's paste-a-script window, open while `open`. */
  renderScriptPaste: (open: boolean, onClose: () => void) => React.ReactNode;
  // Script
  /** How each line is thought to fit its time before the dub (Review's estimate); null while worked out. */
  scriptUnits?: SyncPreviewUnit[] | null;
  /** A shorter wording of a line, avoiding the ones given; null when none came. */
  onShorter?: (unit: SyncPreviewUnit, avoid: string[]) => Promise<string | null>;
  /** Whether a wording keeps the line's meaning, checked while it is already shown. */
  onCheckWording?: (unit: SyncPreviewUnit, text: string) => Promise<{ ok: boolean; issues: string[] }>;
  /** Puts a wording in a line's cues; returns their texts before. */
  onUseWording?: (unit: SyncPreviewUnit, text: string) => Record<string, string>;
  onRestoreTexts?: (before: Record<string, string>) => void;
  // Check
  units: SyncUnitReport[];
  player: SimplePlayer;
  video: ReviewVideo | null;
  onUpdateSegment: (id: string | number, updates: Partial<AudioSegment>) => void;
  /** The Script page's Enter: one line becomes the two given, in its place. */
  onSplitSegment?: (id: string | number, halves: [AudioSegment, AudioSegment]) => void;
  onRedoLine?: (unit: SyncUnitReport, text: string) => void | Promise<void>;
  /** The line whose take is being voiced now. */
  busyLineKey?: string | null;
  lockedKeys: Set<string>;
  onToggleLock?: (key: string) => void;
  /** Moves a dub line by `delta` seconds on the timeline (dragged sideways); nothing is voiced again. */
  onMoveLine?: (key: string, delta: number) => void;
  /** Trims a dub line to a new box (Alt + its edge dragged): stretched at once, marked for Regenerate. */
  onTrimLine?: (key: string, box: { start: number; end: number }) => void;
  /** Dub lines' edit parts changed on the timeline (moved, trimmed, faded, slipped, copied, a cut rolled, volume): each line's new parts by key, and the step's name. */
  onEditLines?: (changes: Record<string, SyncEditPart[]>, label: string) => void;
  /** Snap on the timeline (the project's, shared with Edit timing), and turning it on or off. */
  snap?: boolean;
  onSnapChange?: (on: boolean) => void;
  /** Each speaker's level, mute and solo on their dub lane's head (several speakers). */
  speakerLevels?: SimpleTimelineSpeakerLevels;
  /** Translates cues again from their original words (Simple's Translate again); `signal` stops it. Absent: no Translate again. */
  onRetranslateCues?: (cues: AudioSegment[], signal: AbortSignal) => Promise<AudioSegment[]>;
  /** Plays the original between two times (Listen again). */
  onHearOriginal?: (start: number, end: number) => void;
  /** Lines cut in two or more clips (S), by key: each clip's place, and whether it joins the one after. */
  lineClips?: Record<string, { id: string; start: number; end: number; joinNext: boolean }[]>;
  /** Cuts a dub line in two at timeline second `t` (S); nothing is voiced again. */
  onSplitLine?: (key: string, t: number) => void;
  /** Joins clip `clipId` of a line to the clip after it (M, ›|‹). */
  onJoinClips?: (key: string, clipId: string) => void;
  /** Moves one clip of a cut line by `delta` seconds, alone. */
  onMoveClip?: (key: string, clipId: string, delta: number) => void;
  /** The lines trimmed and not voiced again yet. */
  trimmedKeys?: Set<string>;
  /** Voices a trimmed line again and fits the new take to its box (ElevenLabs' Regenerate). */
  onRegenerateTrim?: (unit: SyncUnitReport, text?: string) => Promise<void>;
  /** Undo and Redo on the project's history, with what each would take back; absent where there is none. */
  history?: { undoLabel: string | null; redoLabel: string | null; onUndo: () => void; onRedo: () => void };
  /** Lines whose words changed since they were voiced ("new words · old voice"). */
  pendingWordKeys?: Set<string>;
  /** Each line's volume as set, dB (0 untouched). */
  lineGains?: Record<string, number>;
  /** Lines taken out of the dub. */
  mutedKeys?: Set<string>;
  onSetLineGain?: (key: string, db: number) => void;
  onSetLineMuted?: (key: string, muted: boolean) => void;
  /** Saves one line of the dub as it plays now, as a WAV file. */
  onDownloadLine?: (unit: SyncUnitReport) => Promise<void>;
  /** ElevenLabs credits used this period and the plan's limit; null when they cannot be read. */
  loadCredits?: () => Promise<{ used: number; limit: number } | null>;
  onOpenPro: () => void;
  // Download
  onDownloadWav: () => void;
  onDownloadSrt: () => void;
  /** The dub as MP3 (smaller to send). */
  onDownloadMp3?: () => Promise<void>;
  /** Each speaker's track as its own file, in one zip; only with more than one speaker. */
  onDownloadSpeakers?: () => Promise<void>;
  /** Every line of the dub as its own WAV, numbered, in one zip. */
  onDownloadLines?: () => Promise<void>;
  /** The script, original and dub side by side with times, as CSV (opens in a spreadsheet). */
  onDownloadScriptCsv?: () => void;
  /** Dub only part of the video (Setup): the stretch, or null for the whole video. */
  onSetDubPart?: (part: { start: number; end: number } | null) => void;
  /** The projects dubbing this video, one per language, this one included (oldest first). */
  languageFamily?: { id: string; language: string }[];
  onOpenProject?: (id: string) => void;
  /** Dubs this video into `language` too, as a project of its own, and opens it. */
  onAddLanguage?: (language: string) => Promise<void>;
  /**
   * Keep background (ElevenLabs Stem Separation): the background kept under
   * the dub, or null; absent, Simple does not offer it.
   */
  background?: SimpleBackgroundState | null;
  /** Separates the original once (paid) and keeps its music under the dub; resolves with the credits it took (null when not measured) and the format. */
  onKeepBackground?: (signal: AbortSignal) => Promise<{ credits: number | null; format: string }>;
  onSetBackground?: (patch: { gainDb?: number; muted?: boolean }) => void;
  onRemoveBackground?: () => void;
  /** Music & effects: the background alone (WAV). */
  onDownloadBackground?: () => Promise<void>;
  /** The dub alone, without its background (WAV), while a background is kept. */
  onDownloadDubOnly?: () => void;
  /** Pro's MP4 window for this dub; null when there is no video. */
  renderVideoExport: ((onClose: () => void) => React.ReactNode) | null;
  onNewDub?: () => void;
}

/** Simple Mode: Upload → Setup → Script → Dubbing → Check → Download, on the same project Pro shows. */
export const SimpleMode: React.FC<SimpleModeProps> = (outer) => {
  // Dub only part: the Script and Check pages list only the lines said in it.
  const partSegments = useMemo(() => cuesInPart(outer.segments, outer.job?.dubPart), [outer.segments, outer.job?.dubPart]);
  const props = partSegments === outer.segments ? outer : { ...outer, segments: partSegments };
  const { job, transcribed, scriptPending, hasDub, isTranscribing, isTranslating, dubRunning } = props;
  const run = (job?.simpleRun as SimpleRun | null | undefined) ?? null;
  const working = isTranscribing || isTranslating || dubRunning;
  const [wantsDownload, setWantsDownload] = useState(false);
  useEffect(() => setWantsDownload(false), [job?.id]);
  const page = simplePage({ hasProject: Boolean(job), transcribed, scriptPending, hasDub, working, run }, wantsDownload);
  // The script is made and waits to be read: the Script page itself; while it is being made, the progress.
  const reading = Boolean(run) && nextRunStep({ transcribed, scriptPending, hasDub, needsRead: !run?.scriptOk }, run?.script ?? 'translate') === 'read';

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 animate-in fade-in duration-200">
      <SimpleSteps
        page={page}
        canPick={(p) => (p === 'check' && page === 'download') || (p === 'download' && page === 'check')}
        onPick={(p) => setWantsDownload(p === 'download')}
      />
      {page === 'upload' && <div className="w-full max-w-[46rem] mx-auto pt-6">{props.uploadArea}</div>}
      {page === 'setup' && job && <SetupPage {...props} job={job} />}
      {page === 'script' && job && run && reading && (
        <SimpleScriptPage
          job={job}
          run={run}
          segments={props.segments}
          targetLanguage={props.targetLanguage}
          player={props.player}
          video={props.video}
          speakers={props.speakers}
          renderSpeakerVoicePicker={props.renderSpeakerVoicePicker}
          scriptUnits={props.scriptUnits ?? null}
          onUpdateSegment={props.onUpdateSegment}
          onSplitSegment={props.onSplitSegment}
          onShorter={props.onShorter}
          onCheckWording={props.onCheckWording}
          onUseWording={props.onUseWording}
          onRestoreTexts={props.onRestoreTexts}
          onDub={() => props.onSetRun({ ...run, scriptOk: true, voicesOk: true })}
          onOpenPro={props.onOpenPro}
        />
      )}
      {(page === 'dubbing' || (page === 'script' && !reading)) && job && <DubbingPage {...props} job={job} run={run} />}
      {page === 'check' && job && <SimpleCheckPage {...props} job={job} onDownload={() => setWantsDownload(true)} />}
      {page === 'download' && job && <DownloadPage {...props} job={job} onBack={() => setWantsDownload(false)} />}
    </div>
  );
};

/* ------------------------------------------------------------------ Setup */

const choiceClass = (on: boolean) =>
  `flex-1 min-w-0 text-left rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 cursor-default transition-colors ${
    on ? 'border-indigo-500 bg-indigo-500/10' : 'border-edge bg-slate-950/40 hover:border-slate-600'
  }`;
const Dot: React.FC<{ on: boolean }> = ({ on }) => (
  <span className={`mt-0.5 w-4 h-4 rounded-full border-[1.5px] shrink-0 ${on ? 'border-indigo-400 bg-indigo-400 shadow-[inset_0_0_0_3px_rgb(15_23_42)]' : 'border-slate-500'}`} aria-hidden="true" />
);

const SetupPage: React.FC<SimpleModeProps & { job: BatchJob }> = ({
  job,
  languages,
  sourceLanguage,
  targetLanguage,
  onSourceLanguageChange,
  onTargetLanguageChange,
  multiSpeakerInput,
  onMultiSpeakerInputChange,
  onSpeakerCountChange,
  voiceName,
  renderVoicePicker,
  onSetRun,
  onSetDubPart,
  elevenEstimate = null,
}) => {
  const [script, setScript] = useState<SimpleScript>('translate');
  const [byEleven, setByEleven] = useState(false);
  const [voiceAnchor, setVoiceAnchor] = useState<HTMLElement | null>(null);
  const length = job.audioBuffer?.duration ?? job.audioMetadata?.duration ?? 0;
  // Dub only part of the video: typed as m:ss, kept inside the video.
  const [wholeVideo, setWholeVideo] = useState(!job.dubPart);
  const [fromText, setFromText] = useState(partClock(job.dubPart?.start ?? 0));
  const [toText, setToText] = useState(partClock(job.dubPart?.end ?? length));
  const typedFrom = parseClock(fromText);
  const typedTo = parseClock(toText);
  const partOk = typedFrom !== null && typedTo !== null && typedTo - typedFrom >= MIN_PART && typedFrom < length;
  const part = !wholeVideo && partOk ? clampPart({ start: typedFrom!, end: typedTo! }, length) : null;
  const sameLanguage = Boolean(sourceLanguage) && sourceLanguage === targetLanguage;
  // ElevenLabs' translation dubs the whole sound: with a part, Dhvani translates.
  const eleven = byEleven && script === 'translate' && !sameLanguage && elevenEstimate != null && wholeVideo;
  const start = () => {
    onSetDubPart?.(part);
    onSetRun({ script, startedAt: Date.now(), ...(eleven && { translator: 'eleven' as const }) });
  };

  return (
    <div className="w-full max-w-[44rem] mx-auto pt-4 flex flex-col gap-3">
      <section className="bg-slate-900/90 border border-edge rounded-2xl px-4 py-3 flex items-center gap-3">
        <span className="w-10 h-10 rounded-lg bg-slate-950 border border-edge flex items-center justify-center text-slate-400 shrink-0">
          <Film className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <div className="text-[13.5px] text-slate-100 truncate">{job.file?.name}</div>
          {length > 0 && <div className="text-[11.5px] text-slate-500 font-mono">{clockLabel(length).replace(/\.\d+$/, '')}</div>}
        </div>
      </section>

      <section aria-label="Setup" className="bg-slate-900/90 border border-edge rounded-2xl p-4 sm:p-5 flex flex-col gap-5">
        <div>
          <div className="text-xs text-slate-400 mb-1.5">Language</div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select
              id="simple-source-language"
              value={sourceLanguage}
              onChange={(v) => onSourceLanguageChange?.(v)}
              disabled={!onSourceLanguageChange}
              className="w-44"
              rememberAs="spoken-language"
              options={[{ value: '', label: 'Auto detect' }, { value: 'English', label: 'English' }, ...languageOptions(languages)]}
            />
            <ArrowRight className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <Select id="simple-dub-language" value={targetLanguage} onChange={onTargetLanguageChange} className="w-44" rememberAs="dub-language" options={languageOptions(languages)} />
          </div>
        </div>

        {onMultiSpeakerInputChange && (
          <div>
            <div className="text-xs text-slate-400 mb-1.5">Speakers</div>
            <div className="flex gap-2">
              <button type="button" className={choiceClass(!multiSpeakerInput)} onClick={() => onMultiSpeakerInputChange(false)} aria-pressed={!multiSpeakerInput}>
                <Dot on={!multiSpeakerInput} />
                <span className="text-[13px] text-slate-100">One person speaks</span>
              </button>
              <button
                type="button"
                className={choiceClass(multiSpeakerInput)}
                onClick={() => {
                  onMultiSpeakerInputChange(true);
                  onSpeakerCountChange?.(0);
                }}
                aria-pressed={multiSpeakerInput}
              >
                <Dot on={multiSpeakerInput} />
                <span>
                  <span className="block text-[13px] text-slate-100">Several people</span>
                  <span className="block text-[11.5px] text-slate-400">You hear each one and pick their voice</span>
                </span>
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="text-xs text-slate-400 mb-1.5">Voice</div>
          <button
            type="button"
            onClick={(e) => setVoiceAnchor(voiceAnchor ? null : e.currentTarget)}
            aria-expanded={Boolean(voiceAnchor)}
            className="h-10 px-3.5 rounded-xl border border-edge bg-slate-950/40 hover:border-slate-600 text-[13px] text-slate-100 flex items-center gap-2 cursor-default"
          >
            <Volume2 className="w-4 h-4 text-slate-400" />
            {voiceName || 'Pick a voice'}
            <span className="text-slate-500">▾</span>
          </button>
          {voiceAnchor && renderVoicePicker(voiceAnchor, () => setVoiceAnchor(null))}
        </div>

        <div>
          <div className="text-xs text-slate-400 mb-1.5">Script</div>
          <div className="flex gap-2">
            <button type="button" className={choiceClass(script === 'translate')} onClick={() => setScript('translate')} aria-pressed={script === 'translate'}>
              <Dot on={script === 'translate'} />
              <span>
                <span className="block text-[13px] text-slate-100">{sameLanguage ? 'Use what is said' : 'Translate it for me'}</span>
                <span className="block text-[11.5px] text-slate-400">{sameLanguage ? 'Same language: the words stay as spoken' : `Into spoken ${targetLanguage}, line by line`}</span>
              </span>
            </button>
            <button type="button" className={choiceClass(script === 'own')} onClick={() => setScript('own')} aria-pressed={script === 'own'}>
              <Dot on={script === 'own'} />
              <span>
                <span className="block text-[13px] text-slate-100">I have the script</span>
                <span className="block text-[11.5px] text-slate-400">Paste it next; nothing is translated</span>
              </span>
            </button>
          </div>
        </div>
        {onSetDubPart && length > 0 && (
          <div>
            <div className="text-xs text-slate-400 mb-1.5">How much</div>
            <div className="flex gap-2">
              <button type="button" className={choiceClass(wholeVideo)} onClick={() => setWholeVideo(true)} aria-pressed={wholeVideo}>
                <Dot on={wholeVideo} />
                <span>
                  <span className="block text-[13px] text-slate-100">The whole video</span>
                  <span className="block text-[11.5px] text-slate-400">{partClock(length)}</span>
                </span>
              </button>
              <button type="button" className={choiceClass(!wholeVideo)} onClick={() => setWholeVideo(false)} aria-pressed={!wholeVideo}>
                <Dot on={!wholeVideo} />
                <span>
                  <span className="block text-[13px] text-slate-100">Part of it</span>
                  <span className="block text-[11.5px] text-slate-400">Only its lines are translated and voiced; the downloads are cut to it</span>
                </span>
              </button>
            </div>
            {!wholeVideo && (
              <div className="mt-2 flex items-center gap-2 text-[12.5px] text-slate-300">
                <label htmlFor="simple-part-from">From</label>
                <input
                  id="simple-part-from"
                  value={fromText}
                  onChange={(e) => setFromText(e.target.value)}
                  onBlur={() => typedFrom !== null && setFromText(partClock(Math.min(typedFrom, length)))}
                  inputMode="numeric"
                  className="w-20 h-8 px-2 rounded-lg bg-slate-950 border border-edge font-mono text-[12.5px] text-slate-100 outline-none focus:border-indigo-500"
                />
                <label htmlFor="simple-part-to">to</label>
                <input
                  id="simple-part-to"
                  value={toText}
                  onChange={(e) => setToText(e.target.value)}
                  onBlur={() => typedTo !== null && setToText(partClock(Math.min(typedTo, length)))}
                  inputMode="numeric"
                  className="w-20 h-8 px-2 rounded-lg bg-slate-950 border border-edge font-mono text-[12.5px] text-slate-100 outline-none focus:border-indigo-500"
                />
                <span className={partOk ? 'text-slate-500' : 'text-amber-300'}>
                  {partOk && part
                    ? `${partClock(part.end - part.start)} of ${partClock(length)} · the edges move out to the lines said there`
                    : partOk
                      ? 'That is the whole video'
                      : `Type times as m:ss, at least ${MIN_PART} s apart, within ${partClock(length)}`}
                </span>
              </div>
            )}
          </div>
        )}
        {script === 'translate' && !sameLanguage && elevenEstimate != null && wholeVideo && (
          <div className="-mt-2.5 flex items-center gap-2.5 flex-wrap">
            <span className="text-xs text-slate-400">Translated by</span>
            <span className="inline-flex p-0.5 rounded-lg bg-slate-950 border border-edge" role="radiogroup" aria-label="Translated by">
              {([false, true] as const).map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  role="radio"
                  aria-checked={byEleven === on}
                  onClick={() => setByEleven(on)}
                  className={`h-7 px-3 rounded-md text-[12px] cursor-default ${byEleven === on ? 'bg-slate-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {on ? 'ElevenLabs' : 'Dhvani'}
                </button>
              ))}
            </span>
            <span className="text-[11.5px] text-slate-500">
              {byEleven
                ? `ElevenLabs Dubbing translates the sound · up to about ${elevenEstimate.toLocaleString('en-US')} ElevenLabs credits`
                : 'Spoken, whole sentences · uses your translation engine'}
            </span>
          </div>
        )}
      </section>

      <div className="flex items-center justify-end gap-3 pt-1">
        <button
          type="button"
          onClick={start}
          disabled={!wholeVideo && !partOk}
          className="h-12 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[15px] font-semibold flex items-center gap-2 cursor-default active:translate-y-px"
        >
          {script === 'translate' && !sameLanguage ? (eleven ? 'Translate with ElevenLabs & dub' : 'Translate & dub') : 'Dub'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

/* ---------------------------------------------------------------- Dubbing */

/**
 * The one-button run: each step starts once the one before it is done, from
 * whatever the project already has, so a run stopped by closing the app
 * picks up where it was. A step that ends without doing its job stops the run
 * with Try again; nothing is retried on its own more than once per opening.
 */
const useSimpleRun = (props: SimpleModeProps & { job: BatchJob; run: SimpleRun | null }) => {
  const { job, run, transcribed, scriptPending, hasDub, isTranscribing, isTranslating, dubRunning, onSetRun } = props;
  const needsVoices = props.speakers.length > 1 && !run?.voicesOk;
  const step: RunStep = run ? nextRunStep({ transcribed, scriptPending, hasDub, needsVoices, needsRead: !run.scriptOk }, run.script) : 'done';
  const [failed, setFailed] = useState<{ step: RunStep; message: string } | null>(null);
  const tried = useRef<{ jobId: string; step: RunStep; at: number; sawRunning: boolean } | null>(null);
  const [, tick] = useState(0);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    setFailed(null);
    tried.current = null;
  }, [job.id]);

  // Done: the dub is made, so the run ends and Check opens.
  useEffect(() => {
    if (run && step === 'done') onSetRun(null);
  }, [run, step, onSetRun]);

  const byEleven = run?.translator === 'eleven';
  const elevenRun = job.elevenTranslation;
  const elevenBusy = elevenRun?.status === 'sending' || elevenRun?.status === 'dubbing';
  /** Try again was pressed: ElevenLabs may be paid for again. Never on its own (a reload, a failed run). */
  const elevenAgain = useRef(false);
  const running = step === 'transcribe' ? isTranscribing : step === 'translate' ? isTranslating || (byEleven && elevenBusy) : step === 'dub' ? dubRunning : false;
  // ElevenLabs' translation ended without lines: the run stops with its reason.
  const elevenFailed = byEleven && step === 'translate' && elevenRun?.status === 'failed' ? elevenRun.error || 'ElevenLabs could not translate this file.' : null;
  useEffect(() => {
    if (!run || failed || !elevenFailed || elevenAgain.current) return;
    setFailed({ step: 'translate', message: elevenFailed });
  }, [run, failed, elevenFailed]);
  useEffect(() => {
    if (!run || failed || step === 'done' || step === 'paste' || step === 'voices' || step === 'read') return;
    if (step === 'translate' && elevenFailed && !elevenAgain.current) return;
    const attempt = tried.current;
    const same = attempt && attempt.jobId === job.id && attempt.step === step;
    if (running) {
      if (same) attempt!.sawRunning = true;
      return;
    }
    if (same) {
      // Asked, and it is not running and not done: it stopped (cancelled or failed). Dub & sync starts after its fit, so give it a moment.
      if (step === 'dub' && !attempt!.sawRunning && Date.now() - attempt!.at < 5000) {
        const timer = window.setTimeout(() => tick((n) => n + 1), 1000);
        return () => window.clearTimeout(timer);
      }
      if (step === 'dub') setFailed({ step, message: 'The dub stopped before it was made.' });
      return;
    }
    tried.current = { jobId: job.id, step, at: Date.now(), sawRunning: false };
    const p = latest.current;
    if (step === 'transcribe') {
      void p.onTranscribe().then((ok) => {
        if (!ok) setFailed({ step, message: 'Listening to the video stopped.' });
      });
    } else if (step === 'translate' && byEleven) {
      elevenAgain.current = false;
      if (p.onElevenTranslate) p.onElevenTranslate();
      else setFailed({ step, message: "ElevenLabs' translation is not available here." });
    } else if (step === 'translate') {
      p.onTranslate().catch((err: unknown) => setFailed({ step, message: err instanceof Error ? err.message : 'The translation stopped.' }));
    } else if (step === 'dub') {
      p.onStartDub();
    }
  }, [run, failed, step, running, job.id, byEleven, elevenFailed]);

  const retry = () => {
    tried.current = null;
    if (byEleven) elevenAgain.current = true;
    setFailed(null);
  };
  /** After ElevenLabs failed: the same run, translated by Dhvani. */
  const useDhvani =
    byEleven && failed?.step === 'translate' && run
      ? () => {
          tried.current = null;
          setFailed(null);
          onSetRun({ ...run, translator: undefined });
        }
      : null;
  return { step, failed, retry, useDhvani, byEleven, elevenBusy };
};

/**
 * The server's long transcription status ("Uploading audio to ElevenLabs for
 * transcription...") cut to one or two words that fit beside the step.
 */
const shortTranscribeStatus = (status?: string): string | null => {
  const s = (status || '').toLowerCase();
  if (!s) return null;
  if (s.includes('upload received') || s.includes('preparing')) return 'Getting ready';
  if (s.includes('extracting')) return 'Taking sound';
  if (s.includes('uploading')) return 'Uploading';
  if (s.includes('building') || s.includes('transcribed') || s.includes('srt')) return 'Making lines';
  return 'Listening';
};

const DubbingPage: React.FC<SimpleModeProps & { job: BatchJob; run: SimpleRun | null }> = (props) => {
  const { job, run, transcribeStatus, translationProgress, syncProgress, onSetRun, isTranscribing, isTranslating, dubRunning } = props;
  const { step, failed, retry, useDhvani, byEleven, elevenBusy } = useSimpleRun(props);
  const [pasteOpen, setPasteOpen] = useState(false);
  const script = run?.script ?? (job.targetSource === 'custom' ? 'own' : 'translate');
  const several = props.speakers.length > 1;
  const steps = runStepsFor(script, several);
  const voicesOk = Boolean(run?.voicesOk);
  // The Voices card: as soon as the speakers are known, while the script is made, until the dub starts.
  const showVoices = Boolean(run) && several && props.transcribed && (step === 'translate' || step === 'paste' || step === 'voices');
  const at = steps.findIndex((s) => s.step === step);
  const dubShare = syncProgress && syncProgress.unitsToVoice > 0 ? syncProgress.unitsVoiced / syncProgress.unitsToVoice : 0;
  const share = runShare(step, dubShare);

  const cancel = () => {
    if (isTranscribing) props.onCancelTranscription?.();
    if (isTranslating) props.onCancelTranslation?.();
    if (byEleven && elevenBusy) props.onCancelEleven?.();
    if (dubRunning) props.onCancelSync?.();
    onSetRun(null);
  };

  const detail = (s: RunStep): string | null => {
    if (s !== step) return null;
    if (s === 'transcribe') return shortTranscribeStatus(transcribeStatus);
    if (s === 'translate' && byEleven) return 'by ElevenLabs · 2–5 min';
    if (s === 'translate' && translationProgress && translationProgress.total > 0) return `${translationProgress.done} of ${translationProgress.total}`;
    if (s === 'dub' && syncProgress && syncProgress.unitsToVoice > 0) return `${syncProgress.unitsVoiced} of ${syncProgress.unitsToVoice} lines`;
    return null;
  };

  return (
    <div className={`w-full ${showVoices ? 'max-w-[48rem]' : 'max-w-[36rem]'} mx-auto pt-8 flex flex-col gap-4`}>
      <div>
        <h2 className="text-[18px] font-semibold text-slate-100">
          Making the {props.targetLanguage} {step === 'transcribe' || step === 'translate' || step === 'paste' ? 'script' : 'dub'}
        </h2>
        <p className="text-[12.5px] text-slate-500 mt-1">
          {showVoices && !voicesOk
            ? `${props.speakers.length} people speak in this file. Pick a voice for each, then the dub goes on.`
            : 'You can close Dhvani: it carries on from here when you open it again.'}
        </p>
      </div>
      <div className="h-2 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-indigo-500 transition-[width] duration-500" style={{ width: `${Math.max(3, share * 100)}%` }} />
      </div>
      <ol className="bg-slate-900/90 border border-edge rounded-2xl px-4 py-2">
        {steps.map((s, i) => {
          const done = at > i || step === 'done' || (s.step === 'voices' && voicesOk);
          const now = at === i;
          const stopped = now && failed;
          // Voices waits for the user, not for work: an amber mark, from the moment the speakers are known.
          const waiting = s.step === 'voices' && !voicesOk && props.transcribed;
          return (
            <li key={s.step} className="flex items-center gap-3 py-2.5 text-[13.5px]">
              {done ? (
                <span className="w-5 h-5 rounded-full bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" />
                </span>
              ) : waiting ? (
                <span className="w-5 h-5 rounded-full border-2 border-amber-500 text-amber-400 flex items-center justify-center shrink-0 text-[11px] font-bold">!</span>
              ) : stopped ? (
                <span className="w-5 h-5 rounded-full bg-rose-500/15 text-rose-300 flex items-center justify-center shrink-0">
                  <X className="w-3 h-3" />
                </span>
              ) : now && s.step !== 'paste' ? (
                <Loader2 className="w-5 h-5 text-indigo-300 animate-spin shrink-0" />
              ) : (
                <span className="w-5 h-5 rounded-full border-2 border-slate-700 shrink-0" />
              )}
              <span className={done || now || waiting ? 'text-slate-100' : 'text-slate-500'}>{s.label}</span>
              {waiting && <span className="text-[12.5px] text-slate-400">waiting for you</span>}
              {detail(s.step) && <span className="ml-auto text-[12.5px] text-slate-300 whitespace-nowrap shrink-0">{detail(s.step)}</span>}
            </li>
          );
        })}
      </ol>

      {showVoices && (
        <SimpleVoicesCard
          speakers={props.speakers}
          player={props.player}
          renderVoicePicker={props.renderSpeakerVoicePicker}
          renderVoiceTry={props.renderSpeakerVoiceTry}
          onAutoCast={run && props.onAutoCast && !voicesOk && !run.voicesAuto ? () => props.onAutoCast!(run) : undefined}
          confirmed={voicesOk}
          onConfirm={() => run && onSetRun({ ...run, voicesOk: true })}
        />
      )}

      {step === 'paste' && (
        <div className="bg-slate-900/90 border border-indigo-500/40 rounded-2xl p-4 flex items-center gap-3">
          <div className="min-w-0">
            <div className="text-[13.5px] text-slate-100">Paste your {props.targetLanguage} script</div>
            <div className="text-[12px] text-slate-400">It is placed on the lines as written. Nothing is translated.</div>
          </div>
          <button type="button" onClick={() => setPasteOpen(true)} className="ml-auto h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold cursor-default shrink-0">
            Paste script
          </button>
        </div>
      )}
      {props.renderScriptPaste(pasteOpen && step === 'paste', () => setPasteOpen(false))}

      {failed && (
        <div role="alert" className="bg-rose-500/10 border border-rose-500/40 rounded-2xl p-4 flex items-center gap-3">
          <div className="min-w-0 text-[13px] text-rose-200">{failed.message}</div>
          {useDhvani && (
            <button type="button" onClick={useDhvani} className="ml-auto h-9 px-3.5 rounded-xl border border-rose-300/40 text-rose-100 hover:bg-rose-500/10 text-[13px] font-medium cursor-default shrink-0">
              Translate with Dhvani
            </button>
          )}
          <button type="button" onClick={retry} className="ml-auto h-9 px-3.5 rounded-xl bg-slate-100 text-slate-900 text-[13px] font-semibold flex items-center gap-1.5 cursor-default shrink-0">
            <RotateCcw className="w-3.5 h-3.5" /> Try again
          </button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <button type="button" onClick={props.onOpenPro} className="h-9 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 cursor-default">
          Open in Pro
        </button>
        <button type="button" onClick={cancel} className="h-9 px-3.5 rounded-xl border border-edge text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default">
          Cancel
        </button>
      </div>
    </div>
  );
};

/* --------------------------------------------------------------- Download */

const DownloadPage: React.FC<SimpleModeProps & { job: BatchJob; onBack: () => void }> = ({
  job,
  segments,
  onDownloadWav,
  onDownloadSrt,
  onDownloadMp3,
  onDownloadSpeakers,
  onDownloadLines,
  onDownloadScriptCsv,
  renderVideoExport,
  onNewDub,
  onBack,
  targetLanguage,
  background,
  onDownloadBackground,
  onDownloadDubOnly,
}) => {
  const withBackground = Boolean(background && !background.muted);
  const [videoOpen, setVideoOpen] = useState(false);
  /** The extra download being made now (a zip of lines takes a moment). */
  const [making, setMaking] = useState<string | null>(null);
  const run = (name: string, go: () => void | Promise<void>) => {
    if (making) return;
    setMaking(name);
    void Promise.resolve()
      .then(go)
      .finally(() => setMaking(null));
  };
  const more = [
    onDownloadMp3 && { name: 'mp3', label: 'Audio MP3', note: 'Smaller, to send', go: onDownloadMp3 },
    onDownloadSpeakers && { name: 'speakers', label: 'Each speaker', note: 'One track per voice (zip)', go: onDownloadSpeakers },
    onDownloadLines && { name: 'lines', label: 'Every line', note: 'One WAV per line (zip)', go: onDownloadLines },
    onDownloadScriptCsv && { name: 'csv', label: 'Script', note: 'Original and dub with times (CSV)', go: onDownloadScriptCsv },
    background && onDownloadBackground && { name: 'me', label: 'Music & effects', note: 'The background alone (WAV)', go: onDownloadBackground },
    withBackground && onDownloadDubOnly && { name: 'dub-only', label: 'Dub only', note: 'Without the background (WAV)', go: onDownloadDubOnly },
  ].filter(Boolean) as { name: string; label: string; note: string; go: () => void | Promise<void> }[];
  const length = job.audioBuffer?.duration ?? 0;
  const card = 'bg-slate-900/90 border border-edge rounded-2xl p-5 flex flex-col gap-2';
  const button = (primary: boolean) =>
    `mt-auto h-10 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-default ${
      primary ? 'bg-indigo-600 hover:bg-indigo-500 text-white' : 'border border-edge text-slate-100 hover:bg-slate-800'
    }`;
  return (
    <div className="w-full max-w-[52rem] mx-auto pt-6 flex flex-col gap-5">
      <div>
        <h2 className="text-[18px] font-semibold text-slate-100">The {targetLanguage} dub is ready</h2>
        <p className="text-[12.5px] text-slate-500 mt-1">
          {length > 0 && `${clockLabel(length).replace(/\.\d+$/, '')} · `}
          {segments.length} lines
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={card}>
          <Film className="w-5 h-5 text-slate-300" />
          <div className="text-[14px] font-medium text-slate-100">Video</div>
          <div className="text-[12px] text-slate-400 mb-3">MP4 with the {targetLanguage} sound</div>
          <button type="button" disabled={!renderVideoExport} onClick={() => setVideoOpen(true)} className={`${button(true)} disabled:opacity-40`} title={renderVideoExport ? undefined : 'This project has no video: download the audio instead'}>
            <Download className="w-4 h-4" /> Download
          </button>
        </div>
        <div className={card}>
          <Mic className="w-5 h-5 text-slate-300" />
          <div className="text-[14px] font-medium text-slate-100">Audio</div>
          <div className="text-[12px] text-slate-400 mb-3">{withBackground ? 'The dub with its background (WAV)' : 'The dub on its own (WAV)'}</div>
          <button type="button" onClick={onDownloadWav} className={button(false)}>
            <Download className="w-4 h-4" /> Download
          </button>
        </div>
        <div className={card}>
          <Captions className="w-5 h-5 text-slate-300" />
          <div className="text-[14px] font-medium text-slate-100">Subtitles</div>
          <div className="text-[12px] text-slate-400 mb-3">{targetLanguage} SRT</div>
          <button type="button" onClick={onDownloadSrt} className={button(false)}>
            <Download className="w-4 h-4" /> Download
          </button>
        </div>
      </div>
      {more.length > 0 && (
        <div>
          <div className="text-[12px] text-slate-500 mb-2">More downloads</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {more.map((item) => (
              <button
                key={item.name}
                type="button"
                onClick={() => run(item.name, item.go)}
                disabled={Boolean(making)}
                className="text-left rounded-xl border border-edge bg-slate-900/60 hover:bg-slate-800 disabled:opacity-60 px-3.5 py-2.5 flex items-center gap-2.5 cursor-default"
              >
                {making === item.name ? <Loader2 className="w-4 h-4 text-slate-300 animate-spin shrink-0" /> : <Download className="w-4 h-4 text-slate-400 shrink-0" />}
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-slate-100">{item.label}</span>
                  <span className="block text-[11.5px] text-slate-500 truncate">{item.note}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="h-9 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 flex items-center gap-1.5 cursor-default">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Check
        </button>
        {onNewDub && (
          <button type="button" onClick={onNewDub} className="ml-auto h-9 px-3.5 rounded-xl border border-edge text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default">
            Dub another video
          </button>
        )}
      </div>
      {videoOpen && renderVideoExport?.(() => setVideoOpen(false))}
    </div>
  );
};

export type { SimplePage };

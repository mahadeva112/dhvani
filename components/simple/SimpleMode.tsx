import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Captions, Check, Download, Film, Loader2, Lock, Mic, Pause, Play, RefreshCw, RotateCcw, Unlock, Volume2, X } from 'lucide-react';
import type { AudioSegment, BatchJob, TrackSwitchOptions } from '../../types';
import type { SyncProgress, SyncUnitReport } from '../../services/syncService';
import type { RetranslateProgress } from '../../services/subtitleService';
import { clockLabel, linesToLook, nextRunStep, runShare, runStepsFor, simplePage, type RunStep, type SimplePage, type SimpleRun, type SimpleScript } from '../../services/simpleMode';
import { Select, languageOptions } from '../Select';
import { ReviewVideoDock } from '../review/ReviewVideoDock';
import type { ReviewDockLine } from '../review/ReviewVideoDock';
import type { ReviewVideo } from '../ReviewVideoPanel';
import { PhoneticTextarea } from '../review/PhoneticTextarea';
import { useLiveTime } from '../useLiveTime';
import { scrollWithin } from '../scrollWithin';
import { SimpleSteps } from './simpleRun';
import { SimpleTimeline } from './SimpleTimeline';
import { SimpleVoicesCard, type SimpleSpeaker } from './SimpleVoicesCard';
import { SimpleScriptPage } from './SimpleScriptPage';
import { useFillHeight } from './useFillHeight';
import type { SyncPreviewUnit } from '../../services/syncService';

const targetOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';
const sourceOf = (seg: AudioSegment) => seg.textSource || seg.originalText || '';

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
  onRedoLine?: (unit: SyncUnitReport, text: string) => void;
  /** The line whose take is being voiced now. */
  busyLineKey?: string | null;
  lockedKeys: Set<string>;
  onToggleLock?: (key: string) => void;
  /** Moves a dub line by `delta` seconds on the timeline (dragged sideways); nothing is voiced again. */
  onMoveLine?: (key: string, delta: number) => void;
  /** Trims a dub line to a new box (its edge dragged): stretched at once, marked for Regenerate. */
  onTrimLine?: (key: string, box: { start: number; end: number }) => void;
  /** The lines trimmed and not voiced again yet. */
  trimmedKeys?: Set<string>;
  /** Voices a trimmed line again and fits the new take to its box (ElevenLabs' Regenerate). */
  onRegenerateTrim?: (unit: SyncUnitReport, text?: string) => Promise<void>;
  onOpenPro: () => void;
  // Download
  onDownloadWav: () => void;
  onDownloadSrt: () => void;
  /** Pro's MP4 window for this dub; null when there is no video. */
  renderVideoExport: ((onClose: () => void) => React.ReactNode) | null;
  onNewDub?: () => void;
}

/** Simple Mode: Upload → Setup → Script → Dubbing → Check → Download, on the same project Pro shows. */
export const SimpleMode: React.FC<SimpleModeProps> = (props) => {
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
          onShorter={props.onShorter}
          onCheckWording={props.onCheckWording}
          onUseWording={props.onUseWording}
          onRestoreTexts={props.onRestoreTexts}
          onDub={() => props.onSetRun({ ...run, scriptOk: true, voicesOk: true })}
          onOpenPro={props.onOpenPro}
        />
      )}
      {(page === 'dubbing' || (page === 'script' && !reading)) && job && <DubbingPage {...props} job={job} run={run} />}
      {page === 'check' && job && <CheckPage {...props} job={job} onDownload={() => setWantsDownload(true)} />}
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
  elevenEstimate = null,
}) => {
  const [script, setScript] = useState<SimpleScript>('translate');
  const [byEleven, setByEleven] = useState(false);
  const [voiceAnchor, setVoiceAnchor] = useState<HTMLElement | null>(null);
  const length = job.audioBuffer?.duration ?? job.audioMetadata?.duration ?? 0;
  const sameLanguage = Boolean(sourceLanguage) && sourceLanguage === targetLanguage;
  const eleven = byEleven && script === 'translate' && !sameLanguage && elevenEstimate != null;
  const start = () => onSetRun({ script, startedAt: Date.now(), ...(eleven && { translator: 'eleven' as const }) });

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
        {script === 'translate' && !sameLanguage && elevenEstimate != null && (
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
          className="h-12 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[15px] font-semibold flex items-center gap-2 cursor-default active:translate-y-px"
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
    if (s === 'transcribe') return transcribeStatus || null;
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
              {detail(s.step) && <span className="ml-auto text-[12px] text-slate-400 font-mono truncate max-w-[50%]">{detail(s.step)}</span>}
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

/* ------------------------------------------------------------------ Check */

const EMPTY_KEYS = new Set<string>();

const CheckPage: React.FC<SimpleModeProps & { job: BatchJob; onDownload: () => void }> = ({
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
  onMoveLine,
  onTrimLine,
  trimmedKeys,
  onRegenerateTrim,
  onOpenPro,
  onDownload,
}) => {
  const { currentTime, isPlaying, getLiveTime, playbackRate, duration, onSeek, onTogglePlay, trackMode, onTrackModeChange } = player;
  const hearingDub = trackMode !== 'source';
  const cues = useMemo(() => segments.filter((s) => targetOf(s).trim() || sourceOf(s).trim()), [segments]);
  const unitOfCue = useMemo(() => {
    const map = new Map<string, SyncUnitReport>();
    for (const unit of units) for (const id of unit.cueIds) map.set(String(id), unit);
    return map;
  }, [units]);
  const look = useMemo(() => {
    const starts = units.map((u) => u.srcStart);
    return linesToLook(units, (key) => {
      const n = units.findIndex((u) => u.key === key);
      return n >= 0 && n + 1 < starts.length ? starts[n + 1] : null;
    });
  }, [units]);
  const lookKeys = useMemo(() => new Set(look.map((l) => l.key)), [look]);
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The page fills the window down to its bottom edge: the timeline sits
  // there and the line list takes every row above it, scrolling inside when
  // the script is long.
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
    scrollWithin(listRef.current?.querySelector(`[data-cue="${CSS.escape(playingId)}"]`), 'nearest', true);
  }, [isPlaying, playingId, picked]);

  const pickedCue = picked ? cues.find((c) => String(c.id) === picked) ?? null : null;
  const pickedUnit = picked ? unitOfCue.get(picked) ?? null : null;

  const commit = useCallback(() => {
    if (!pickedCue || draft === null) return;
    const text = draft.replace(/\s*\n\s*/g, ' ').trim();
    if (text && text !== targetOf(pickedCue).trim()) onUpdateSegment(pickedCue.id, { textTarget: text, targetText: text });
    setDraft(null);
  }, [pickedCue, draft, onUpdateSegment]);

  const pick = (id: string, seek = true) => {
    if (picked && picked !== id) commit();
    setPicked(id);
    setDraft(null);
    const cue = cues.find((c) => String(c.id) === id);
    if (cue && seek) onSeek(cue.startTime);
  };

  const trimmed = trimmedKeys ?? EMPTY_KEYS;
  /** Regenerate all: how far it has got. */
  const [regenAll, setRegenAll] = useState<{ done: number; total: number } | null>(null);
  const regenerateAll = async () => {
    if (!onRegenerateTrim || regenAll) return;
    commit();
    const todo = units.filter((u) => trimmed.has(u.key) && !lockedKeys.has(u.key));
    setRegenAll({ done: 0, total: todo.length });
    try {
      for (let i = 0; i < todo.length; i++) {
        await onRegenerateTrim(todo[i]);
        setRegenAll({ done: i + 1, total: todo.length });
      }
    } finally {
      setRegenAll(null);
    }
  };

  const redo = () => {
    if (!pickedUnit) return;
    // A trimmed line is voiced again to fit its new length.
    if (onRegenerateTrim && trimmed.has(pickedUnit.key)) {
      const ids = pickedUnit.cueIds.map(String);
      const text = segments
        .filter((s) => ids.includes(String(s.id)))
        .map((s) => (String(s.id) === picked && draft !== null ? draft.replace(/\s*\n\s*/g, ' ').trim() : targetOf(s).trim()))
        .filter(Boolean)
        .join(' ');
      commit();
      void onRegenerateTrim(pickedUnit, text || undefined);
      return;
    }
    if (!onRedoLine) return;
    const ids = pickedUnit.cueIds.map(String);
    const text = segments
      .filter((s) => ids.includes(String(s.id)))
      .map((s) => (String(s.id) === picked && draft !== null ? draft.replace(/\s*\n\s*/g, ' ').trim() : targetOf(s).trim()))
      .filter(Boolean)
      .join(' ');
    commit();
    if (text) onRedoLine(pickedUnit, text);
  };

  const dockLines = useMemo(
    (): ReviewDockLine[] => cues.map((seg) => ({ id: String(seg.id), start: seg.startTime, end: seg.endTime, text: targetOf(seg), source: sourceOf(seg) })),
    [cues]
  );
  const [loop, setLoop] = useState(false);
  const firstLook = look[0] ? unitOfCue.get(look[0].key) ?? units.find((u) => u.key === look[0].key) : null;

  return (
    <div ref={pageRef} className="w-full min-h-0 flex flex-col gap-3" style={pageHeight ? { height: pageHeight } : undefined}>
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="text-[14px] font-semibold text-slate-100 mr-1">Check the dub</h2>
        {look.length > 0 && (
          <button
            type="button"
            onClick={() => firstLook && pick(String(firstLook.cueIds[0]))}
            title="Lines that run past their room, or could not meet their timing. Click to open the first."
            className="h-7 px-2.5 rounded-lg border border-amber-600/60 bg-amber-500/10 text-amber-200 text-[12px] cursor-default"
          >
            {look.length} to look at
          </button>
        )}
        <div role="radiogroup" aria-label="Hear" className="ml-2 h-8 flex items-center p-[3px] rounded-lg bg-slate-950 border border-edge">
          {(
            [
              ['synth', 'Dub'],
              ['source', 'Original'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={mode === 'synth' ? hearingDub : !hearingDub}
              onClick={() => onTrackModeChange(mode, { play: isPlaying })}
              className={`h-full px-2.5 rounded-md text-[12px] cursor-default ${(mode === 'synth' ? hearingDub : !hearingDub) ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {onRegenerateTrim && (trimmed.size > 0 || regenAll) && (
          <button
            type="button"
            onClick={regenerateAll}
            disabled={Boolean(regenAll) || Boolean(busyLineKey)}
            title="Voice every trimmed line again, each fitted to its new length"
            className="ml-1 h-8 px-3 rounded-lg border border-sky-500/50 bg-sky-500/10 text-sky-200 text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-60 cursor-default"
          >
            {regenAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {regenAll ? `Regenerating ${Math.min(regenAll.done + 1, regenAll.total)} of ${regenAll.total}` : `Regenerate all · ${trimmed.size}`}
          </button>
        )}
        <span className="ml-auto" />
        <button type="button" onClick={onOpenPro} className="h-8 px-3 rounded-lg text-[12.5px] text-slate-400 hover:text-slate-100 cursor-default">
          Open in Pro
        </button>
        <button type="button" onClick={onDownload} className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-default">
          Download <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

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

        <div ref={listRef} className="bg-slate-900/90 border border-edge rounded-2xl overflow-y-auto min-h-0" role="list" aria-label="Lines">
          {cues.map((seg) => {
            const id = String(seg.id);
            const unit = unitOfCue.get(id);
            const on = picked === id;
            const playing = !on && playingId === id;
            const flagged = unit ? lookKeys.has(unit.key) : false;
            const locked = unit ? lockedKeys.has(unit.key) : false;
            const busy = unit ? busyLineKey === unit.key : false;
            return (
              <div
                key={id}
                data-cue={id}
                role="listitem"
                onClick={() => !on && pick(id)}
                className={`px-4 py-2.5 border-b border-edge/60 cursor-default ${
                  on ? 'bg-indigo-500/[0.07] shadow-[inset_3px_0_0_rgb(129_140_248)]' : flagged ? 'shadow-[inset_3px_0_0_rgb(245_158_11)] hover:bg-slate-800/40' : playing ? 'bg-slate-800/50' : 'hover:bg-slate-800/40'
                }`}
              >
                <div className="text-[11px] font-mono text-slate-500 flex items-center gap-2">
                  {clockLabel(seg.startTime)} – {clockLabel(seg.endTime)}
                  {flagged && <span className="font-sans text-amber-300">· a little fast</span>}
                  {unit && trimmed.has(unit.key) && <span className="font-sans text-sky-300">· new length, regenerate</span>}
                  {locked && <Lock className="w-3 h-3 text-slate-400" aria-label="Locked" />}
                </div>
                {on ? (
                  <PhoneticTextarea
                    autoFocus
                    rows={1}
                    value={draft ?? targetOf(seg)}
                    onChange={setDraft}
                    onBlur={commit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        commit();
                      } else if (e.key === 'Escape') {
                        setDraft(null);
                      }
                    }}
                    className="mt-0.5 w-full resize-none bg-indigo-500/10 rounded-md px-1.5 py-0.5 -mx-1.5 text-[14.5px] leading-snug text-slate-50 outline-none ring-[1.5px] ring-indigo-400 [field-sizing:content]"
                  />
                ) : (
                  <div className="text-[14.5px] leading-snug text-slate-100">{targetOf(seg) || <span className="text-slate-600 italic">—</span>}</div>
                )}
                <div className="text-[12px] text-slate-500 mt-0.5">{sourceOf(seg)}</div>
                {on && unit && (
                  <div className="flex items-center gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
                    {onToggleLock && (
                      <button
                        type="button"
                        onClick={() => onToggleLock(unit.key)}
                        title={locked ? 'Unlock: a new dub may change this line again' : 'Lock: a new dub leaves this line as it is'}
                        aria-label={locked ? 'Unlock line' : 'Lock line'}
                        aria-pressed={locked}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-default ${locked ? 'border-amber-500/60 text-amber-300 bg-amber-500/10' : 'border-edge text-slate-300 hover:bg-slate-800'}`}
                      >
                        {locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    {(onRedoLine || (onRegenerateTrim && trimmed.has(unit.key))) &&
                      (onRegenerateTrim && trimmed.has(unit.key) ? (
                        <button
                          type="button"
                          onClick={redo}
                          disabled={busy || locked || Boolean(regenAll)}
                          title={locked ? 'Unlock the line to voice it again' : 'Regenerate: voice this line again, fitted to the length you trimmed it to. Words as written now.'}
                          className="h-8 px-2.5 rounded-lg border border-sky-500/50 bg-sky-500/10 text-sky-200 text-[12px] font-medium disabled:opacity-40 flex items-center gap-1.5 cursor-default"
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                          Regenerate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={redo}
                          disabled={busy || locked}
                          title={locked ? 'Unlock the line to voice it again' : 'Redo line: voice this line again, in its words as written now. Nothing else moves.'}
                          aria-label="Redo line"
                          className="w-8 h-8 rounded-lg border border-edge text-slate-300 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center cursor-default"
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <SimpleTimeline
        duration={duration}
        cues={cues.map((c) => ({ id: String(c.id), start: c.startTime, end: c.endTime }))}
        dubs={units
          .filter((u) => u.placedStart !== null && u.placedEnd !== null)
          .map((u) => ({ key: u.key, cueIds: u.cueIds.map(String), start: u.placedStart!, end: u.placedEnd!, roomEnd: u.srcEnd, long: lookKeys.has(u.key), trimmed: trimmed.has(u.key) }))}
        pickedCueId={picked}
        pickedKey={pickedUnit?.key ?? null}
        currentTime={currentTime}
        isPlaying={isPlaying}
        getLiveTime={getLiveTime}
        sourceLanguage={job.detectedLanguage || job.sourceLanguage || ''}
        targetLanguage={job.language}
        onSeek={onSeek}
        onPick={(id) => pick(id, false)}
        onMoveDub={onMoveLine}
        onTrimDub={onTrimLine}
      />
    </div>
  );
};

/* --------------------------------------------------------------- Download */

const DownloadPage: React.FC<SimpleModeProps & { job: BatchJob; onBack: () => void }> = ({ job, segments, onDownloadWav, onDownloadSrt, renderVideoExport, onNewDub, onBack, targetLanguage }) => {
  const [videoOpen, setVideoOpen] = useState(false);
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
          <div className="text-[12px] text-slate-400 mb-3">The dub on its own (WAV)</div>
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

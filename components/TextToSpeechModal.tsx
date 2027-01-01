import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Play,
  Square,
  RefreshCw,
  Download,
  Check,
  AlertCircle,
  Film,
  Trash2,
  Speech,
  AudioLines,
  Columns2,
  Dices,
  FileText,
  Lock,
  Unlock,
  ChevronRight,
} from 'lucide-react';
import {
  synthesizeSpeech,
  getModels,
  getVoiceSettings,
  getDubProgress,
  cancelDub,
  Voice,
  ElevenLabsModel,
  ElevenLabsVoiceSettings,
  DubProgress,
  DEFAULT_VOICE_SETTINGS,
  ALL_ELEVENLABS_MODELS,
  MIN_VOICE_SPEED,
  MAX_VOICE_SPEED,
  ELEVEN_V3_AUDIO_TAGS,
  DEFAULT_ELEVENLABS_MODEL,
  performsAudioTags,
  modelTakesSpeed,
  isElevenLabsDefault,
} from '../services/elevenLabsService';
import { ResetDefaultsButton } from './ResetDefaultsButton';
import {
  synthesizeWithCartesia,
  isCartesiaVoice,
  CARTESIA_MODELS,
  CARTESIA_EMOTIONS,
  MIN_CARTESIA_SPEED,
  MAX_CARTESIA_SPEED,
  DEFAULT_CARTESIA_PREFS,
  cartesiaTakesControls,
  cartesiaDelivery,
  type CartesiaVoicePrefs,
} from '../services/cartesiaService';
import { audioFileExtension, createWavBlobFromPcm, decodeAudioBlobUrl } from '../services/audioService';
import { POPULAR_ELEVENLABS_VOICES, VoiceEngine, VOICE_ENGINE_LABELS } from './VoiceSelectorCard';
import { CastWindow } from './CastWindow';
import { MiniWaveform } from './MediaStrip';
import { DEFAULT_LANGUAGES } from './ProHeader';
import { reportError } from '../services/errorPopup';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';
import { Select, SelectOption } from './Select';
import { AudioEffects } from './AudioEffects';
import { VoiceTryLine } from './VoiceTryLine';
import { ALL_EFFECT_KINDS, cleanEffects, effectsLabel, type AudioEffects as AudioEffectsOn } from '../services/audioEffects';

/**
 * Text to speech studio.
 *
 * A standalone place to voice any text with either engine, outside the dub
 * pipeline: pick a voice and model, tune the delivery, and keep every take
 * side by side so ElevenLabs and Cartesia can be compared on the same line.
 */

const DRAFT_KEY = 'dhvani_tts_studio_draft';
const PREFS_KEY = 'dhvani_tts_studio_prefs';
const DEFAULT_ELEVENLABS_VOICE = '21m00Tcm4TlvDq8ikWAM';
/** Takes kept in the list; the oldest finished ones go first. */
const MAX_TAKES = 12;
/** Rough speaking rate, for the length estimate before anything is generated. */
const CHARS_PER_SECOND = 14;

const OUTPUT_FORMATS: { id: string; label: string; hint?: string }[] = [
  { id: 'mp3_44100_128', label: 'MP3 · 44.1 kHz · 128 kbps' },
  { id: 'mp3_44100_192', label: 'MP3 · 44.1 kHz · 192 kbps', hint: 'ElevenLabs Creator plan or above' },
  { id: 'pcm_44100', label: 'WAV · 44.1 kHz', hint: 'ElevenLabs Pro plan or above' },
  { id: 'pcm_24000', label: 'WAV · 24 kHz' },
];

const LANGUAGES = [{ code: 'English', label: 'English' }, ...DEFAULT_LANGUAGES];
// "Hindi (हिन्दी)" → label Hindi, hint हिन्दी: the language's own script sits dimmer after the name.
const LANGUAGE_OPTIONS: SelectOption[] = LANGUAGES.map((l) => {
  const m = /^(.*?) \((.+)\)$/.exec(l.label);
  return m ? { value: l.code, label: m[1], hint: m[2] } : { value: l.code, label: l.label };
});

interface StudioPrefs {
  engine: VoiceEngine;
  language: string;
  outputFormat: string;
  voices: Partial<Record<VoiceEngine, string>>;
  el: {
    /** Use the dub's model and voice settings, so a take sounds like the dub. */
    followDub: boolean;
    modelId: string;
    useOwnSettings: boolean;
    settings: ElevenLabsVoiceSettings;
    expressive: boolean;
    /** ElevenLabs' audio effects on the takes made here; the dub has its own. */
    effects: AudioEffectsOn | null;
    seedLocked: boolean;
    seed: number;
  };
}

type TakeStatus = 'running' | 'done' | 'failed' | 'cancelled';

interface Take {
  id: string;
  engine: VoiceEngine;
  voiceName: string;
  modelLabel: string;
  text: string;
  format: string;
  /** The audio effects it was made with, in words. */
  effects?: string;
  seed?: number;
  status: TakeStatus;
  progress?: DubProgress | null;
  error?: string;
  blob?: Blob;
  url?: string;
  buffer?: AudioBuffer;
  createdAt: number;
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tts-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

/** 125 -> "2:05" */
const formatLength = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

const shortName = (name?: string) => (name || '').trim().split(/\s+[-–—|]\s+/)[0];

const readPrefs = (fallbackModel: string): StudioPrefs => {
  const base: StudioPrefs = {
    engine: 'elevenlabs',
    language: 'Hindi',
    outputFormat: 'mp3_44100_128',
    voices: {},
    el: {
      followDub: true,
      modelId: fallbackModel || DEFAULT_ELEVENLABS_MODEL,
      useOwnSettings: true,
      settings: { ...DEFAULT_VOICE_SETTINGS },
      expressive: false,
      effects: null,
      seedLocked: false,
      seed: randomSeed(),
    },
  };
  try {
    const stored = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!stored) return base;
    // Cartesia settings now live with the dub's (see readCartesiaPrefs).
    const { cartesia: _shared, ...saved } = stored;
    return {
      ...base,
      ...saved,
      el: { ...base.el, ...saved.el, effects: cleanEffects(saved.el?.effects), settings: { ...base.el.settings, ...saved.el?.settings } },
      voices: { ...saved.voices },
    };
  } catch {
    return base;
  }
};

const primaryButton =
  'h-[42px] px-[18px] flex items-center gap-2 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[13.5px] font-semibold whitespace-nowrap transition-colors disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default';

const secondaryButton =
  'h-[42px] px-4 flex items-center gap-2 rounded-[10px] border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-[13px] font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default';

const smallButton =
  'h-7 px-2 flex items-center gap-1.5 rounded-[8px] border border-edge bg-slate-900 hover:bg-slate-800 text-[11.5px] font-medium text-slate-300 transition-colors disabled:opacity-40 cursor-default';

const field =
  'w-full h-10 bg-slate-950/60 border border-slate-700 focus:border-indigo-500 rounded-[10px] px-3 text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none';

interface TextToSpeechModalProps {
  isOpen: boolean;
  onClose: () => void;
  elApiKey: string;
  availableVoices: Voice[];
  /** The dub's voice, used as the starting voice for its engine. */
  selectedVoiceId: string;
  /** The dub's ElevenLabs model, used until the studio has its own. */
  elModelId: string;
  /**
   * The dub's ElevenLabs settings (null: the voice's own).
   * With the setters given, the studio can share them ("Same as the dub").
   */
  dubVoiceSettings?: ElevenLabsVoiceSettings | null;
  onDubVoiceSettingsChange?: (settings: ElevenLabsVoiceSettings | null) => void;
  onDubModelIdChange?: (modelId: string) => void;
  /** The dub's auto-tune stability switch, so a long take is voiced the way a dub is. */
  tuneStability?: boolean;
  /** True when a Cartesia key is set up. */
  cartesiaAvailable?: boolean;
  /** How a Cartesia voice is voiced, shared with the dub and the Sync tab. */
  cartesiaPrefs?: CartesiaVoicePrefs;
  onCartesiaPrefsChange?: (prefs: CartesiaVoicePrefs) => void;
  targetLanguage?: string;
  /** The project's dub script, offered as text to start from. */
  projectScript?: string;
  /** Makes a take the project's finished dub. Absent when no project is open. */
  onSetDubbedMaster?: (audioBlob: Blob, audioBuffer: AudioBuffer) => void;
  /** Called after a take finishes, e.g. to refresh the credit counter. */
  onGenerated?: () => void;
}

export const TextToSpeechModal: React.FC<TextToSpeechModalProps> = ({
  isOpen,
  onClose,
  elApiKey,
  availableVoices,
  selectedVoiceId,
  elModelId,
  dubVoiceSettings = null,
  onDubVoiceSettingsChange,
  onDubModelIdChange,
  tuneStability = true,
  cartesiaAvailable = false,
  cartesiaPrefs,
  onCartesiaPrefsChange,
  targetLanguage = 'Hindi',
  projectScript,
  onSetDubbedMaster,
  onGenerated,
}) => {
  const [prefs, setPrefs] = useState<StudioPrefs>(() => {
    const saved = readPrefs(elModelId);
    const hadPrefs = (() => {
      try {
        return Boolean(localStorage.getItem(PREFS_KEY));
      } catch {
        return false;
      }
    })();
    if (!hadPrefs) saved.language = targetLanguage;
    // The dub's voice seeds its engine until the studio has its own pick.
    const dubEngine: VoiceEngine = isCartesiaVoice(selectedVoiceId) ? 'cartesia' : 'elevenlabs';
    if (selectedVoiceId && !saved.voices[dubEngine]) saved.voices = { ...saved.voices, [dubEngine]: selectedVoiceId };
    if (!hadPrefs) saved.engine = dubEngine;
    return saved;
  });
  const [text, setText] = useState<string>(() => {
    try {
      return localStorage.getItem(DRAFT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [models, setModels] = useState<ElevenLabsModel[]>(ALL_ELEVENLABS_MODELS);
  const [ownSettings, setOwnSettings] = useState<ElevenLabsVoiceSettings | null>(null);
  const [takes, setTakes] = useState<Take[]>([]);
  const [playingTakeId, setPlayingTakeId] = useState<string | null>(null);
  const [auditioning, setAuditioning] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  // The ElevenLabs sliders and speaker boost sit in a fold that starts closed.
  const [isFineTuneOpen, setIsFineTuneOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const playerRef = useRef<HTMLAudioElement | null>(null);
  const auditionRef = useRef<HTMLAudioElement | null>(null);
  /** What cancelling a running take needs, by take id. */
  const runsRef = useRef(new Map<string, { jobId: string; controller: AbortController }>());
  const urlsRef = useRef(new Set<string>());

  // Cartesia falls back to ElevenLabs when its key is removed.
  const engine: VoiceEngine = prefs.engine === 'cartesia' && !cartesiaAvailable ? 'elevenlabs' : prefs.engine;

  const persist = useCallback((next: StudioPrefs) => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {}
  }, []);
  const updatePrefs = useCallback(
    (patch: (p: StudioPrefs) => StudioPrefs) =>
      setPrefs((prev) => {
        const next = patch(prev);
        persist(next);
        return next;
      }),
    [persist]
  );
  const setOwnEl = (patch: Partial<StudioPrefs['el']>) => updatePrefs((p) => ({ ...p, el: { ...p.el, ...patch } }));
  // "Same as the dub": the model and settings are the dub's own, read and written there. Auto delivery cues stay the studio's.
  const canFollowDub = Boolean(onDubVoiceSettingsChange && onDubModelIdChange);
  const followDub = prefs.el.followDub && canFollowDub;
  const el: StudioPrefs['el'] = followDub
    ? {
        ...prefs.el,
        modelId: elModelId || prefs.el.modelId,
        useOwnSettings: !dubVoiceSettings,
        settings: dubVoiceSettings || prefs.el.settings,
      }
    : prefs.el;
  const setEl = (patch: Partial<StudioPrefs['el']>) => {
    if (!followDub) return setOwnEl(patch);
    const { modelId, useOwnSettings, settings, ...rest } = patch;
    if (modelId !== undefined) onDubModelIdChange?.(modelId);
    if (useOwnSettings === true) onDubVoiceSettingsChange?.(null);
    else if (settings !== undefined || useOwnSettings === false) onDubVoiceSettingsChange?.({ ...(settings ?? el.settings) });
    if (Object.keys(rest).length) setOwnEl(rest);
  };
  /** Switches sharing on or off; switched off, the studio starts from the dub's values so nothing jumps. */
  const setFollowDub = (on: boolean) =>
    setOwnEl(
      on
        ? { followDub: true }
        : { followDub: false, modelId: el.modelId, useOwnSettings: el.useOwnSettings, settings: el.settings }
    );
  const cartesia = cartesiaPrefs || { ...DEFAULT_CARTESIA_PREFS, modelId: CARTESIA_MODELS[0].id };
  const setCartesia = (patch: Partial<CartesiaVoicePrefs>) => onCartesiaPrefsChange?.({ ...cartesia, ...patch });

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, text);
    } catch {}
  }, [text]);

  // The live model list, once per opening.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getModels(elApiKey).then((list) => {
      if (!cancelled && list.length) setModels(list.filter((m) => m.can_do_text_to_speech !== false));
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, elApiKey]);

  const engineVoices = useMemo(
    () => availableVoices.filter((v) => (engine === 'cartesia') === isCartesiaVoice(v.voice_id)),
    [availableVoices, engine]
  );

  /** The voice for an engine: the studio's pick, else the first one available. */
  const voiceIdFor = useCallback(
    (e: VoiceEngine): string => {
      const picked = prefs.voices[e];
      if (picked) return picked;
      if (e === 'elevenlabs') return DEFAULT_ELEVENLABS_VOICE;
      return availableVoices.find((v) => isCartesiaVoice(v.voice_id))?.voice_id || '';
    },
    [prefs.voices, availableVoices]
  );
  const voiceId = voiceIdFor(engine);

  const describeVoice = useCallback(
    (id: string) => {
      const live = availableVoices.find((v) => v.voice_id === id);
      const builtIn = POPULAR_ELEVENLABS_VOICES.find((v) => v.id === id);
      const full = (live?.name || builtIn?.name || '').trim();
      const meta = [live?.labels?.accent || builtIn?.accent, live?.labels?.gender || builtIn?.gender]
        .filter(Boolean)
        .map((t) => String(t).replace(/[_-]+/g, ' '))
        .join(' · ');
      return { name: shortName(full) || (id ? 'Unknown voice' : 'Choose a voice'), full, meta, preview: live?.preview_url || builtIn?.previewUrl };
    },
    [availableVoices]
  );
  const voice = describeVoice(voiceId);

  // The voice's own ElevenLabs settings, shown when they are in use and used as the start for custom ones.
  useEffect(() => {
    if (!isOpen || engine !== 'elevenlabs' || !voiceId) return;
    let cancelled = false;
    setOwnSettings(null);
    getVoiceSettings(elApiKey, voiceId)
      .then((s) => !cancelled && setOwnSettings(s))
      .catch(() => !cancelled && setOwnSettings({ ...DEFAULT_VOICE_SETTINGS }));
    return () => {
      cancelled = true;
    };
  }, [isOpen, engine, voiceId, elApiKey]);

  // Stop audio and release object URLs when the studio goes away.
  useEffect(
    () => () => {
      playerRef.current?.pause();
      auditionRef.current?.pause();
      runsRef.current.forEach((run) => run.controller.abort());
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    },
    []
  );

  const elModel = models.find((m) => m.model_id === el.modelId) ||
    ALL_ELEVENLABS_MODELS.find((m) => m.model_id === el.modelId);
  const takesTags = performsAudioTags(el.modelId);
  const isV3 = /^eleven_v3/.test(el.modelId);
  const speedApplies = modelTakesSpeed(el.modelId);
  const cartesiaModel = CARTESIA_MODELS.find((m) => m.id === cartesia.modelId);
  const cartesiaControls = cartesiaTakesControls(cartesia.modelId);

  const chars = text.trim().length;
  const estimatedSeconds = chars / CHARS_PER_SECOND;
  const creditsFor = (e: VoiceEngine) =>
    Math.ceil(chars * (e === 'elevenlabs' ? elModel?.token_cost_factor ?? 1 : 1));

  const running = takes.some((t) => t.status === 'running');

  const updateTake = (id: string, patch: Partial<Take>) =>
    setTakes((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  /** Voices the current text on one engine with that engine's settings, as a new take. */
  const runTake = async (e: VoiceEngine) => {
    const script = text.trim();
    const takeVoiceId = voiceIdFor(e);
    if (!script) {
      setErrorMessage('Type or paste some text to voice first.');
      return;
    }
    if (!takeVoiceId) {
      setErrorMessage(`Choose a ${VOICE_ENGINE_LABELS[e]} voice first.`);
      return;
    }
    setErrorMessage(null);

    const id = newId();
    const jobId = newId();
    const controller = new AbortController();
    runsRef.current.set(id, { jobId, controller });

    const format = prefs.outputFormat;
    const seed = e === 'elevenlabs' ? (el.seedLocked ? el.seed : randomSeed()) : undefined;
    const modelLabel =
      e === 'elevenlabs'
        ? elModel?.name || el.modelId
        : cartesiaModel?.name || cartesia.modelId;

    setTakes((prev) => {
      const next: Take[] = [
        {
          id,
          engine: e,
          voiceName: describeVoice(takeVoiceId).name,
          modelLabel,
          text: script,
          format,
          effects: e === 'elevenlabs' ? effectsLabel(el.effects) : undefined,
          seed,
          status: 'running',
          progress: null,
          createdAt: Date.now(),
        },
        ...prev,
      ];
      // Drop the oldest finished takes past the cap; running ones are never dropped.
      while (next.length > MAX_TAKES) {
        const index = next.map((t) => t.status).lastIndexOf('done');
        const drop = index >= 0 ? index : next.findIndex((t, i) => i > 0 && t.status !== 'running');
        if (drop < 0) break;
        const [removed] = next.splice(drop, 1);
        if (removed.url) {
          URL.revokeObjectURL(removed.url);
          urlsRef.current.delete(removed.url);
        }
      }
      return next;
    });

    const poll = window.setInterval(() => {
      getDubProgress(jobId)
        .then((progress) => updateTake(id, { progress }))
        // The job only exists once the request reaches the server.
        .catch(() => {});
    }, 700);

    try {
      let blob: Blob;
      if (e === 'elevenlabs') {
        const settings = el.useOwnSettings
          ? null
          : { ...el.settings, ...(speedApplies ? {} : { speed: undefined }) };
        blob = await synthesizeSpeech(elApiKey, takeVoiceId, script, el.modelId, format, settings, {
          expressive: el.expressive && takesTags,
          tuneStability,
          audioTags: takesTags,
          audioEffects: el.effects,
          language: prefs.language,
          seed,
          jobId,
          signal: controller.signal,
        });
      } else {
        blob = await synthesizeWithCartesia(takeVoiceId, script, {
          outputFormat: format,
          language: prefs.language,
          modelId: cartesia.modelId,
          // The same delivery a dub of this voice gets.
          ...cartesiaDelivery(cartesia),
          jobId,
          signal: controller.signal,
        });
      }

      // Raw PCM gets a WAV header so it plays, decodes and downloads like any file. A joined script
      // already comes back as WAV; a second header would play as a click at the start.
      const pcmRate = /^pcm_(\d+)$/.exec(format)?.[1];
      if (pcmRate) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const isWav = String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF';
        blob = isWav ? new Blob([bytes], { type: 'audio/wav' }) : createWavBlobFromPcm(bytes, Number(pcmRate), 1);
      }

      const url = URL.createObjectURL(blob);
      urlsRef.current.add(url);
      updateTake(id, { status: 'done', blob, url, progress: null });
      decodeAudioBlobUrl(url)
        .then((buffer) => updateTake(id, { buffer }))
        .catch(() => {});
      onGenerated?.();
    } catch (err: any) {
      if (controller.signal.aborted || err?.code === 'cancelled') {
        updateTake(id, { status: 'cancelled', progress: null });
      } else {
        updateTake(id, { status: 'failed', error: 'Not voiced.', progress: null });
        reportError(err, { title: 'The text could not be voiced', safe: 'Your text and other takes are kept.' });
      }
    } finally {
      window.clearInterval(poll);
      runsRef.current.delete(id);
    }
  };

  const cancelTake = (id: string) => {
    const run = runsRef.current.get(id);
    if (!run) return;
    cancelDub(run.jobId)
      .catch(() => {})
      .finally(() => run.controller.abort());
  };

  const removeTake = (id: string) => {
    cancelTake(id);
    if (playingTakeId === id) {
      playerRef.current?.pause();
      setPlayingTakeId(null);
    }
    setTakes((prev) => {
      const take = prev.find((t) => t.id === id);
      if (take?.url) {
        URL.revokeObjectURL(take.url);
        urlsRef.current.delete(take.url);
      }
      return prev.filter((t) => t.id !== id);
    });
  };

  const togglePlay = (take: Take) => {
    const player = playerRef.current;
    if (!player || !take.url) return;
    if (playingTakeId === take.id) {
      player.pause();
      setPlayingTakeId(null);
      return;
    }
    auditionRef.current?.pause();
    setAuditioning(false);
    player.src = take.url;
    player.onended = () => setPlayingTakeId(null);
    player.play().catch(() => setPlayingTakeId(null));
    setPlayingTakeId(take.id);
  };

  const toggleAudition = () => {
    if (auditioning) {
      auditionRef.current?.pause();
      setAuditioning(false);
      return;
    }
    if (!voice.preview) return;
    playerRef.current?.pause();
    setPlayingTakeId(null);
    if (!auditionRef.current) auditionRef.current = new Audio();
    auditionRef.current.src = voice.preview;
    auditionRef.current.onended = () => setAuditioning(false);
    auditionRef.current.play().catch(() => setAuditioning(false));
    setAuditioning(true);
  };

  const downloadTake = (take: Take) => {
    if (!take.blob) return;
    const ext = audioFileExtension(take.blob);
    const slug = take.voiceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'voice';
    const a = document.createElement('a');
    a.href = take.url || URL.createObjectURL(take.blob);
    a.download = `dhvani_tts_${take.engine}_${slug}_${new Date(take.createdAt).toISOString().replace(/[:.]/g, '-')}.${ext}`;
    a.click();
  };

  const insertTag = (tag: string) => {
    const el = textareaRef.current;
    const insert = `[${tag}] `;
    if (!el) {
      setText((t) => `${t}${insert}`);
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = text.slice(0, start) + insert + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + insert.length, start + insert.length);
    });
  };

  const selectVoice = (id: string) => {
    const e: VoiceEngine = isCartesiaVoice(id) ? 'cartesia' : 'elevenlabs';
    updatePrefs((p) => ({ ...p, voices: { ...p.voices, [e]: id } }));
    auditionRef.current?.pause();
    setAuditioning(false);
  };

  if (!isOpen) return null;

  const canGenerate = chars > 0 && Boolean(voiceId);
  const canCompare = cartesiaAvailable && chars > 0 && Boolean(voiceIdFor('elevenlabs')) && Boolean(voiceIdFor('cartesia'));
  const activeSettings = el.useOwnSettings ? ownSettings : el.settings;
  const formatHint = OUTPUT_FORMATS.find((f) => f.id === prefs.outputFormat)?.hint;
  const boostOn = activeSettings?.use_speaker_boost !== false;
  // The closed fold's summary: stability, similarity, style and speed as the sliders show them.
  const fineTuneSummary = [
    activeSettings?.stability ?? DEFAULT_VOICE_SETTINGS.stability,
    activeSettings?.similarity_boost ?? DEFAULT_VOICE_SETTINGS.similarity_boost,
    activeSettings?.style ?? 0,
  ]
    .map((v) => v.toFixed(2))
    .concat(`${(activeSettings?.speed ?? 1).toFixed(2)}×`)
    .join(' · ');

  const slider = (
    label: string,
    hint: string,
    value: number,
    onChange: (v: number) => void,
    { min = 0, max = 1, step = 0.05, ends, disabled = false, suffix = '' }: {
      min?: number;
      max?: number;
      step?: number;
      ends: [string, string];
      disabled?: boolean;
      suffix?: string;
    }
  ) => (
    <div className={disabled ? 'opacity-45' : ''}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold text-slate-100">{label}</span>
        <span className="font-mono text-xs text-slate-100 tabular-nums">
          {value.toFixed(2)}
          {suffix}
        </span>
      </div>
      <p className="text-[11.5px] text-slate-400 mt-0.5 mb-2">{hint}</p>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(ev) => onChange(parseFloat(ev.target.value))}
        aria-label={label}
        className="w-full accent-indigo-500 cursor-default disabled:cursor-not-allowed"
      />
      <div className="flex justify-between text-[10.5px] text-slate-500 mt-0.5">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );

  const toggle = (label: string, hint: string, on: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <div className={`flex items-center gap-3 ${disabled ? 'opacity-45' : ''}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-slate-100">{label}</span>
        <span className="block text-[11.5px] text-slate-400">{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default disabled:cursor-not-allowed ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
      >
        <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
      </button>
    </div>
  );

  /** What Preview reads: the first sentence of the text, or a stock line before there is any. */
  const previewLine = (/^.{1,140}?[.!?।…](?=\s|$)/su.exec(text.trim())?.[0] || text.trim().slice(0, 100) || 'Hello, this is how your voice will sound.').replace(/\s+/g, ' ');

  const progressOf = (take: Take) => {
    const p = take.progress;
    if (!p) return { fraction: null as number | null, label: 'Sending to ' + VOICE_ENGINE_LABELS[take.engine] + '…' };
    if (p.phase === 'preparing') return { fraction: null, label: 'Preparing the script…' };
    if (p.phase === 'joining') return { fraction: 1, label: 'Joining passages…' };
    const fraction = p.totalChars ? p.charsDone / p.totalChars : null;
    const passages = p.passageCount > 1 ? `Passage ${Math.min(p.passagesDone + 1, p.passageCount)} of ${p.passageCount}` : 'Voicing';
    const seconds = p.secondsGenerated ? ` · ${formatLength(p.secondsGenerated)} of audio` : '';
    return { fraction, label: `${passages}${seconds}` };
  };

  return (
    <>
      {/* Escape closes the studio while focus is in it, unless the voice library is open over it. */}
      <div
        className="contents"
        onKeyDown={(ev) => {
          if (ev.key === 'Escape' && !isPickerOpen) onClose();
        }}
      >
        <ToolWindow
          onClose={onClose}
          title="Text to speech"
          subtitle="Voice any text with ElevenLabs or Cartesia, and compare the takes."
          icon={Speech}
          tone="teal"
          widthClassName="max-w-[68rem]"
          titleId="tts-studio-title"
          headerExtra={
            <div role="radiogroup" aria-label="Engine" className="flex p-[3px] gap-0.5 rounded-[11px] bg-slate-950/60 border border-edge">
              {(['elevenlabs', 'cartesia'] as const).map((e) => {
                const disabled = e === 'cartesia' && !cartesiaAvailable;
                return (
                  <button
                    key={e}
                    type="button"
                    role="radio"
                    aria-checked={engine === e}
                    disabled={disabled}
                    title={disabled ? 'Add a Cartesia key in API settings to use Cartesia.' : undefined}
                    onClick={() => updatePrefs((p) => ({ ...p, engine: e }))}
                    className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-default disabled:opacity-40 disabled:cursor-not-allowed ${
                      engine === e ? 'bg-slate-800 text-slate-100 shadow-sm' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {VOICE_ENGINE_LABELS[e]}
                  </button>
                );
              })}
            </div>
          }
          footer={
            <>
              <span className="flex-1 min-w-0 text-[11.5px] text-slate-500">Takes stay until you close the app.</span>
              <button type="button" onClick={onClose} className={toolPrimaryButton}>
                Done
              </button>
            </>
          }
        >
          <audio ref={playerRef} />

          <div className="min-h-full grid md:grid-cols-[minmax(0,1fr)_23.75rem]">
            <div className="px-5 sm:px-6 py-5 flex flex-col gap-5 min-w-0">
              {/* Voice */}
              <div className="flex flex-col gap-2">
                <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Voice</span>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/60 border border-edge">
                  <span className="w-[38px] h-[38px] rounded-full bg-gradient-to-br from-indigo-600 to-cyan-500 text-white font-semibold flex items-center justify-center shrink-0">
                    {(voice.name.charAt(0) || '?').toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold text-slate-100 truncate" title={voice.full}>
                      {voice.name}
                    </span>
                    <span className="block text-[11.5px] text-slate-400 truncate capitalize">
                      {[VOICE_ENGINE_LABELS[engine], voice.meta].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {voice.preview && (
                    <button type="button" onClick={toggleAudition} className="h-8 px-2.5 flex items-center gap-1.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 shrink-0 cursor-default">
                      {auditioning ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                      Sample
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsPickerOpen(true)}
                    className="h-8 px-2.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 shrink-0 cursor-default"
                  >
                    Change
                  </button>
                </div>
              </div>

              {/* Script */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="tts-text" className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 mr-auto">
                    Text
                  </label>
                  <Select
                    ariaLabel="Language"
                    size="sm"
                    value={prefs.language}
                    onChange={(v) => updatePrefs((p) => ({ ...p, language: v }))}
                    options={LANGUAGE_OPTIONS}
                  />
                  {projectScript?.trim() && (
                    <button type="button" onClick={() => setText(projectScript)} className={smallButton} title="Replace the text with this project's dub script">
                      <FileText className="w-3.5 h-3.5" /> Project script
                    </button>
                  )}
                  <button type="button" onClick={() => setText('')} disabled={!text} className={smallButton}>
                    Clear
                  </button>
                </div>
                <PhoneticTextarea
                  id="tts-text"
                  ref={textareaRef}
                  language={prefs.language}
                  value={text}
                  onChange={setText}
                  onKeyDown={(ev) => {
                    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter' && canGenerate) {
                      ev.preventDefault();
                      void runTake(engine);
                    }
                  }}
                  rows={7}
                  placeholder="Type or paste what should be said. Line breaks become breathing pauses."
                  className="w-full min-h-[10rem] resize-y bg-slate-950/60 border border-slate-700 focus:border-indigo-500 rounded-xl px-3.5 py-3 text-[14px] leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500 font-mono tabular-nums">
                  <span>{chars.toLocaleString()} characters</span>
                  {chars > 0 && <span>≈ {formatLength(estimatedSeconds)} of speech</span>}
                  {chars > 0 && <span>≈ {creditsFor(engine).toLocaleString()} {VOICE_ENGINE_LABELS[engine]} credits</span>}
                  {chars > 10000 && <span className="text-amber-400">Long text is voiced in passages and joined.</span>}
                </div>
                {engine === 'elevenlabs' && takesTags && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">Audio tags</span>
                    {ELEVEN_V3_AUDIO_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => insertTag(tag)}
                        className="px-2 py-0.5 rounded-full border border-edge bg-slate-950/60 hover:border-indigo-500/50 hover:text-indigo-200 text-[11px] font-mono text-slate-400 cursor-default"
                      >
                        [{tag}]
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Model and delivery, per engine */}
              <div className="flex flex-col gap-4 p-4 rounded-xl border border-edge bg-slate-950/30">
                <div className="flex items-center justify-between gap-2 -my-1">
                  <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {VOICE_ENGINE_LABELS[engine]} model &amp; delivery
                  </span>
                  {engine === 'elevenlabs' && (
                    <ResetDefaultsButton
                      onClick={() => setEl({ useOwnSettings: false, settings: { ...DEFAULT_VOICE_SETTINGS } })}
                      disabled={!el.useOwnSettings && isElevenLabsDefault(el.settings)}
                    />
                  )}
                </div>

                {engine === 'elevenlabs' ? (
                  <>
                    <div className="grid sm:grid-cols-2 gap-4 items-start">
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="tts-el-model" className="text-xs text-slate-400">Model</label>
                        <Select
                          id="tts-el-model"
                          value={el.modelId}
                          onChange={(v) => setEl({ modelId: v })}
                          className="w-full"
                          options={[
                            ...(!models.some((m) => m.model_id === el.modelId) ? [{ value: el.modelId, label: el.modelId }] : []),
                            ...models.map((m) => ({
                              value: m.model_id,
                              label: m.name,
                              hint: m.token_cost_factor && m.token_cost_factor !== 1 ? `${m.token_cost_factor}× credits` : undefined,
                              description: m.description,
                            })),
                          ]}
                        />
                        {elModel?.description && <p className="text-[11px] text-slate-500 leading-snug">{elModel.description}</p>}
                      </div>
                      <div className="flex flex-col gap-3 sm:pt-6">
                        {toggle(
                          'Auto delivery cues',
                          takesTags ? 'Adds [calm], [sighs]… so it is performed, not read' : 'Eleven v3 and v4 only',
                          el.expressive && takesTags,
                          (v) => setEl({ expressive: v }),
                          !takesTags
                        )}
                      </div>
                    </div>

                    {canFollowDub &&
                      toggle(
                        'Same as the dub',
                        followDub
                          ? 'Model and settings are shared with the dub; changes here apply to it too'
                          : 'This studio keeps its own model and settings',
                        followDub,
                        setFollowDub
                      )}

                    {toggle(
                      "Use the voice's own settings",
                      'How the voice sounds on the ElevenLabs website',
                      el.useOwnSettings,
                      (v) => setEl(v ? { useOwnSettings: true } : { useOwnSettings: false, settings: { ...DEFAULT_VOICE_SETTINGS, ...(ownSettings || {}) } })
                    )}

                    <div className="flex flex-col gap-2 pt-3 border-t border-edge">
                      <span className="text-[13px] font-semibold text-slate-100">Audio effects</span>
                      <p className="text-[11.5px] text-slate-400 -mt-1.5">On the takes made here, at no extra credits. The dub has its own, in Voice settings.</p>
                      <AudioEffects
                        value={el.effects}
                        onChange={(effects) => setEl({ effects })}
                        kinds={ALL_EFFECT_KINDS}
                        apiKey={elApiKey}
                        preview={
                          voiceId ? (
                            <VoiceTryLine
                              compact
                              apiKey={elApiKey}
                              voiceId={voiceId}
                              modelId={el.modelId}
                              voiceSettings={el.useOwnSettings ? null : el.settings}
                              audioEffects={el.effects}
                              text={previewLine}
                              title={`Hear ${voice.name} with these effects`}
                              label="Preview"
                            />
                          ) : undefined
                        }
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsFineTuneOpen((o) => !o)}
                      aria-expanded={isFineTuneOpen}
                      aria-controls="tts-el-fine-tune"
                      className="w-full flex items-center gap-2 pt-3 -mb-1 border-t border-edge text-left text-[12.5px] font-medium text-slate-300 hover:text-slate-100 transition-colors cursor-default"
                    >
                      <ChevronRight className={`w-3.5 h-3.5 shrink-0 text-slate-500 transition-transform ${isFineTuneOpen ? 'rotate-90' : ''}`} />
                      <span className="min-w-0 truncate">Stability, similarity, style, speed, speaker boost</span>
                      <span className="ml-auto shrink-0 font-mono text-[11.5px] font-normal text-slate-500 tabular-nums">
                        {fineTuneSummary}
                        <span className="hidden sm:inline"> · boost {boostOn ? 'on' : 'off'}</span>
                      </span>
                    </button>
                    {isFineTuneOpen && (
                      <div id="tts-el-fine-tune" className="flex flex-col gap-4">
                        <div className="grid sm:grid-cols-2 gap-4">
                          {slider(
                            'Stability',
                            isV3 ? 'Below 0.5 creative, 0.5 natural, above robust.' : 'Higher is steadier; lower is more emotional.',
                            activeSettings?.stability ?? DEFAULT_VOICE_SETTINGS.stability,
                            (v) => setEl({ settings: { ...el.settings, stability: v } }),
                            { ends: ['Variable', 'Stable'], disabled: el.useOwnSettings }
                          )}
                          {slider(
                            'Similarity',
                            'How closely it keeps to the original voice.',
                            activeSettings?.similarity_boost ?? DEFAULT_VOICE_SETTINGS.similarity_boost,
                            (v) => setEl({ settings: { ...el.settings, similarity_boost: v } }),
                            { ends: ['Looser', 'Closer'], disabled: el.useOwnSettings }
                          )}
                          {slider(
                            'Style exaggeration',
                            'Amplifies the voice’s style. Costs latency; 0 is safest.',
                            activeSettings?.style ?? 0,
                            (v) => setEl({ settings: { ...el.settings, style: v } }),
                            { ends: ['None', 'Strong'], disabled: el.useOwnSettings }
                          )}
                          {slider(
                            'Speed',
                            speedApplies ? 'Speaking rate; 1.0 is natural.' : 'This model ignores speed.',
                            activeSettings?.speed ?? 1,
                            (v) => setEl({ settings: { ...el.settings, speed: v } }),
                            {
                              min: MIN_VOICE_SPEED,
                              max: MAX_VOICE_SPEED,
                              step: 0.01,
                              suffix: '×',
                              ends: ['Slower', 'Faster'],
                              disabled: el.useOwnSettings || !speedApplies,
                            }
                          )}
                        </div>
                        {toggle(
                          'Speaker boost',
                          'Sharpens likeness to the voice, slightly slower',
                          boostOn,
                          (v) => setEl({ settings: { ...el.settings, use_speaker_boost: v } }),
                          el.useOwnSettings
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="grid sm:grid-cols-2 gap-4 items-start">
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="tts-ca-model" className="text-xs text-slate-400">Model</label>
                        <Select
                          id="tts-ca-model"
                          value={cartesia.modelId}
                          onChange={(v) => setCartesia({ modelId: v })}
                          className="w-full"
                          options={CARTESIA_MODELS.map((m) => ({ value: m.id, label: m.name, description: m.description }))}
                        />
                        {cartesiaModel && <p className="text-[11px] text-slate-500 leading-snug">{cartesiaModel.description}</p>}
                      </div>
                      <div className={`flex flex-col gap-1.5 ${cartesiaControls ? '' : 'opacity-45'}`}>
                        <label htmlFor="tts-ca-emotion" className="text-xs text-slate-400">Emotion</label>
                        <Select
                          id="tts-ca-emotion"
                          value={cartesia.emotion}
                          disabled={!cartesiaControls}
                          onChange={(v) => setCartesia({ emotion: v })}
                          className="w-full"
                          options={[
                            { value: '', label: 'Let the model choose' },
                            ...CARTESIA_EMOTIONS.map((emo) => ({ value: emo, label: emo.charAt(0).toUpperCase() + emo.slice(1) })),
                          ]}
                        />
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      {slider('Speed', cartesiaControls ? 'Speaking rate; 1.0 is natural.' : 'Sonic 3 models only.', cartesia.speed, (v) => setCartesia({ speed: v }), {
                        min: MIN_CARTESIA_SPEED,
                        max: MAX_CARTESIA_SPEED,
                        step: 0.01,
                        suffix: '×',
                        ends: ['Slower', 'Faster'],
                        disabled: !cartesiaControls,
                      })}
                      {slider('Volume', cartesiaControls ? 'Loudness of the read; 1.0 is normal.' : 'Sonic 3 models only.', cartesia.volume, (v) => setCartesia({ volume: v }), {
                        min: 0.5,
                        max: 2,
                        step: 0.05,
                        suffix: '×',
                        ends: ['Softer', 'Louder'],
                        disabled: !cartesiaControls,
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCartesia({ speed: 1, volume: 1, emotion: '' })}
                      className={`${smallButton} w-fit`}
                    >
                      Reset delivery
                    </button>
                  </>
                )}
              </div>

              {/* Output */}
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="tts-format" className="text-xs text-slate-400">Output format</label>
                  <Select
                    id="tts-format"
                    value={prefs.outputFormat}
                    onChange={(v) => updatePrefs((p) => ({ ...p, outputFormat: v }))}
                    className="w-full"
                    options={OUTPUT_FORMATS.map((f) => ({ value: f.id, label: f.label, description: f.hint }))}
                  />
                  {formatHint && <p className="text-[11px] text-slate-500">{formatHint}.</p>}
                </div>
                {engine === 'elevenlabs' && (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="tts-seed" className="text-xs text-slate-400">Seed</label>
                    <div className="flex gap-1.5">
                      <input
                        id="tts-seed"
                        type="number"
                        min={0}
                        max={4294967295}
                        value={el.seedLocked ? el.seed : ''}
                        placeholder="Random each take"
                        disabled={!el.seedLocked}
                        onChange={(ev) => {
                          const n = Math.floor(Number(ev.target.value));
                          if (Number.isFinite(n)) setEl({ seed: Math.min(4294967295, Math.max(0, n)) });
                        }}
                        className={`${field} font-mono disabled:opacity-60`}
                      />
                      <button
                        type="button"
                        onClick={() => setEl({ seedLocked: !el.seedLocked })}
                        aria-pressed={el.seedLocked}
                        title={el.seedLocked ? 'Unlock: a new seed each take' : 'Lock the seed to repeat a take'}
                        className={`w-10 h-10 shrink-0 flex items-center justify-center rounded-[10px] border cursor-default ${
                          el.seedLocked ? 'border-indigo-500 bg-indigo-950/40 text-indigo-200' : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {el.seedLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEl({ seed: randomSeed(), seedLocked: true })}
                        title="New random seed"
                        aria-label="New random seed"
                        className="w-10 h-10 shrink-0 flex items-center justify-center rounded-[10px] border border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-100 cursor-default"
                      >
                        <Dices className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500">Same seed, text and settings gives the same take.</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button type="button" onClick={() => void runTake(engine)} disabled={!canGenerate} className={primaryButton}>
                  <AudioLines className="w-4 h-4" /> Generate with {VOICE_ENGINE_LABELS[engine]}
                </button>
                {cartesiaAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      void runTake('elevenlabs');
                      void runTake('cartesia');
                    }}
                    disabled={!canCompare}
                    title={canCompare ? 'Voice the same text on both engines, each with its own voice and settings' : 'Choose a voice on both engines first'}
                    className={secondaryButton}
                  >
                    <Columns2 className="w-4 h-4" /> Generate on both
                  </button>
                )}
                <span className="text-[11.5px] text-slate-500">
                  <kbd className="font-mono">Ctrl</kbd> + <kbd className="font-mono">Enter</kbd> to generate
                </span>
              </div>

              {errorMessage && (
                <p className="flex items-start gap-2 px-3 py-2.5 rounded-[10px] bg-rose-500/10 border border-rose-500/30 text-[12.5px] text-slate-200" role="alert">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-px" /> {errorMessage}
                </p>
              )}
            </div>

            {/* Takes */}
            <aside aria-label="Takes" className="px-5 py-5 border-t md:border-t-0 md:border-l border-edge bg-slate-950/40 flex flex-col gap-3 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">
                  Takes{takes.length ? ` · ${takes.length}` : ''}
                </span>
                {takes.length > 0 && !running && (
                  <button type="button" onClick={() => takes.forEach((t) => removeTake(t.id))} className="text-[11.5px] text-slate-500 hover:text-slate-200 cursor-default">
                    Clear all
                  </button>
                )}
              </div>

              {takes.length === 0 ? (
                <div className="flex-1 min-h-[13.75rem] flex flex-col items-center justify-center gap-2.5 p-6 text-center rounded-xl border-[1.5px] border-dashed border-slate-700 text-[12.5px] text-slate-500">
                  <span className="w-10 h-10 rounded-[11px] bg-slate-900 border border-edge text-slate-400 flex items-center justify-center">
                    <Speech className="w-5 h-5" />
                  </span>
                  <span className="max-w-[16rem]">
                    Each take appears here with its voice and model, so you can compare them and keep the best one.
                  </span>
                </div>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {takes.map((take) => {
                    const prog = take.status === 'running' ? progressOf(take) : null;
                    return (
                      <li
                        key={take.id}
                        className={`flex flex-col gap-2 p-3 rounded-xl bg-slate-900 border ${
                          playingTakeId === take.id ? 'border-indigo-500/60' : 'border-edge'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => togglePlay(take)}
                            disabled={take.status !== 'done'}
                            className="w-[30px] h-[30px] rounded-full border border-slate-700 bg-slate-950/60 text-slate-100 flex items-center justify-center shrink-0 disabled:opacity-30 cursor-default"
                            aria-label={`${playingTakeId === take.id ? 'Stop' : 'Play'} take by ${take.voiceName}`}
                          >
                            {take.status === 'running' ? (
                              <RefreshCw className="w-3 h-3 animate-spin text-indigo-400" />
                            ) : playingTakeId === take.id ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Play className="w-3 h-3 fill-current ml-px" />
                            )}
                          </button>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="text-[12.5px] font-semibold text-slate-100 truncate">{take.voiceName}</span>
                              <span
                                className={`text-[9.5px] uppercase tracking-wider font-semibold px-1.5 py-px rounded ${
                                  take.engine === 'cartesia' ? 'bg-cyan-500/15 text-cyan-300' : 'bg-indigo-500/15 text-indigo-300'
                                }`}
                              >
                                {VOICE_ENGINE_LABELS[take.engine]}
                              </span>
                            </span>
                            <span className="block text-[11px] text-slate-400 truncate font-mono">
                              {[
                                take.modelLabel,
                                take.buffer ? formatLength(take.buffer.duration) : null,
                                take.effects || null,
                                take.seed !== undefined ? `seed ${take.seed}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeTake(take.id)}
                            aria-label={take.status === 'running' ? 'Cancel take' : 'Remove take'}
                            title={take.status === 'running' ? 'Cancel' : 'Remove'}
                            className="p-1 text-slate-500 hover:text-slate-200 cursor-default"
                          >
                            {take.status === 'running' ? <X className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                          </button>
                        </div>

                        <p className="text-[11.5px] text-slate-400 line-clamp-2" title={take.text}>
                          {take.text}
                        </p>

                        {prog && (
                          <div className="h-[30px] flex flex-col justify-center gap-1.5" role="status" aria-live="polite">
                            <div className="shrink-0 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                              {prog.fraction === null ? (
                                <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 animate-[dubsweep_1.4s_ease-in-out_infinite]" />
                              ) : (
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-[width] duration-500"
                                  style={{ width: `${Math.max(4, Math.round(prog.fraction * 100))}%` }}
                                />
                              )}
                            </div>
                            <span className="text-[11px] leading-[14px] text-slate-400 truncate">{prog.label}</span>
                          </div>
                        )}

                        {take.status === 'done' && take.buffer && (
                          <div className="h-[30px]">
                            <MiniWaveform buffer={take.buffer} className={take.engine === 'cartesia' ? 'text-cyan-400/80' : 'text-indigo-400'} />
                          </div>
                        )}

                        {take.status === 'failed' && (
                          <p className="flex items-start gap-1.5 text-[11.5px] text-rose-300">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {take.error}
                          </p>
                        )}
                        {take.status === 'cancelled' && <p className="text-[11.5px] text-slate-500">Cancelled.</p>}

                        {/* There while it is read too, not yet to press: coming in at the end, they pushed the takes below */}
                        {(take.status === 'done' || take.status === 'running') && (
                          <div className={`flex flex-wrap gap-1.5 ${take.status === 'running' ? 'opacity-40 pointer-events-none' : ''}`} inert={take.status === 'running'}>
                            <button type="button" onClick={() => downloadTake(take)} className={smallButton}>
                              <Download className="w-3.5 h-3.5" /> .{take.blob ? audioFileExtension(take.blob) : 'mp3'}
                            </button>
                            {onSetDubbedMaster && (
                              <button
                                type="button"
                                disabled={!take.buffer || !take.blob}
                                onClick={() => take.blob && take.buffer && onSetDubbedMaster(take.blob, take.buffer)}
                                className={smallButton}
                                title="Make this the project's finished dub audio"
                              >
                                <Film className="w-3.5 h-3.5" /> Use as the dub
                              </button>
                            )}
                            {(take.seed !== undefined || (take.status === 'running' && take.engine !== 'cartesia')) && (
                              <button
                                type="button"
                                onClick={() => setEl({ seed: take.seed!, seedLocked: true })}
                                className={smallButton}
                                title="Lock this take's seed to regenerate it with small changes"
                              >
                                <Lock className="w-3.5 h-3.5" /> Reuse seed
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setText(take.text)}
                              disabled={take.text === text.trim()}
                              className={smallButton}
                            >
                              <Check className="w-3.5 h-3.5" /> Load text
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>
          </div>
        </ToolWindow>
      </div>

      {/* Every voice of the engine that is on */}
      <CastWindow
        open={isPickerOpen}
        title="Voice for Text to speech"
        onClose={() => setIsPickerOpen(false)}
        speakers={[{ name: '', label: 'Text to speech', color: '#8b8e98', share: null, who: '', voiceId: voiceId || null }]}
        startWith=""
        onPick={(_, id) => selectVoice(id)}
        voices={engineVoices}
        loading={availableVoices.length === 0}
        dubLanguage={prefs.language}
        engine={engine}
        onEngineChange={cartesiaAvailable ? (e) => updatePrefs((p) => ({ ...p, engine: e })) : undefined}
      />
    </>
  );
};

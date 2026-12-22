import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Mic,
  Upload,
  Play,
  Square,
  RefreshCw,
  Download,
  Check,
  Sliders,
  AudioWaveform,
  Radio,
  UserPlus,
  AlertCircle,
  ArrowLeftRight,
  FileAudio,
  Film,
  ChevronsDown,
  ChevronsUp,
  Wind,
  Bot,
  ChevronDown,
} from 'lucide-react';
import {
  speechToSpeech,
  cloneVoiceFromAudio,
  Voice,
  ElevenLabsVoiceSettings,
  DEFAULT_VOICE_SETTINGS,
} from '../services/elevenLabsService';
import {
  applyVoiceEffectToBuffer,
  audioBufferToWav,
  decodeAudioBlobUrl,
  VoiceEffectPreset,
} from '../services/audioService';
import { POPULAR_ELEVENLABS_VOICES, VoiceSelectorCard } from './VoiceSelectorCard';
import { ResetDefaultsButton } from './ResetDefaultsButton';

/** The voice changer's output formats (mirrors STS_OUTPUT_FORMATS on the server); higher plans unlock the top ones. */
const STS_OUTPUT_FORMATS = [
  { id: 'mp3_22050_32', label: 'MP3 22.05 kHz (32kbps)' },
  { id: 'mp3_44100_64', label: 'MP3 44.1 kHz (64kbps)' },
  { id: 'mp3_44100_96', label: 'MP3 44.1 kHz (96kbps)' },
  { id: 'mp3_44100_128', label: 'MP3 44.1 kHz (128kbps)' },
  { id: 'mp3_44100_192', label: 'MP3 44.1 kHz (192kbps) · Creator+' },
  { id: 'opus_48000_128', label: 'Opus 48 kHz (128kbps)' },
  { id: 'wav_16000', label: 'WAV 16 kHz' },
  { id: 'wav_22050', label: 'WAV 22.05 kHz' },
  { id: 'wav_24000', label: 'WAV 24 kHz' },
  { id: 'wav_44100', label: 'WAV 44.1 kHz · Pro+' },
  { id: 'wav_48000', label: 'WAV 48 kHz · Pro+' },
];

/** File extension for an audio blob, from its MIME type. */
const extensionOf = (blob: Blob) =>
  /mpeg|mp3/.test(blob.type) ? 'mp3' : /opus|ogg/.test(blob.type) ? 'opus' : 'wav';
import { MiniWaveform } from './MediaStrip';
import { useFavoriteVoices } from '../services/favoriteVoicesService';
import { cloneCartesiaVoice, isCartesiaVoice } from '../services/cartesiaService';
import type { LaneClip, LineProgress, SpeakerVoices, VoiceChangeSettings } from '../services/voiceChangeService';
import { EditRenderChip, KEEP, LineLanes, LineRunSummary, SpeakerVoiceRows, type LineRunPhase } from './VoiceChangeLines';
import { reportError } from '../services/errorPopup';
import { PageScrollLock } from './usePageScrollLock';
import { ToolWindow, toolPrimaryButton } from './ToolWindow';
import { Select } from './Select';

/** Formats the whole-file voice change is asked again in when the plan refuses one (as a dub's are). */
const STS_FALLBACK: Record<string, string> = { wav_48000: 'mp3_44100_192', mp3_44100_192: 'mp3_44100_128' };

/** The effects the audio engine offers, in the order shown. */
const EFFECTS: { id: VoiceEffectPreset; label: string; desc: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'studio', label: 'Studio broadcast', desc: 'Clear, close, even', Icon: Mic },
  { id: 'deep', label: 'Deeper', desc: 'Lower pitch, fuller', Icon: ChevronsDown },
  { id: 'high', label: 'Brighter', desc: 'Higher pitch, lighter', Icon: ChevronsUp },
  { id: 'radio', label: 'Vintage radio', desc: 'Warm, narrow, old set', Icon: Radio },
  { id: 'whisper', label: 'Whisper', desc: 'Airy and breathy', Icon: Wind },
  { id: 'robot', label: 'Robot', desc: 'Vocoder, metallic', Icon: Bot },
];

/** 125 -> "2:05", 3725 -> "1:02:05" */
const formatLength = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

const primaryButton =
  'h-[42px] px-[18px] flex items-center gap-2 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[13.5px] font-semibold whitespace-nowrap transition-colors disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default';

const actionButton =
  'w-full flex items-center gap-3 p-2.5 rounded-[11px] border border-edge bg-slate-900 hover:bg-slate-800/70 text-left transition-colors cursor-default';

interface VoiceChangerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The project's finished dub: what the voice changer and effects work on. */
  dubbedAudioFile?: File | null;
  dubbedAudioBuffer?: AudioBuffer | null;
  /** The original speaker's audio, the default sample for cloning their voice. */
  originalAudioFile?: File | null;
  originalAudioBuffer?: import('../services/waveform').WaveAudio | null;
  availableVoices: Voice[];
  selectedVoiceId: string;
  elApiKey: string;
  onSelectVoiceId: (id: string) => void;
  onApplyTransformedAudio: (file: File, buffer: AudioBuffer) => void;
  onSetDubbedMaster?: (audioBlob: Blob, audioBuffer: AudioBuffer) => void;
  onRefreshVoices?: () => Promise<void>;
  /** The dub language, so the voice library suggests voices that speak it. */
  targetLanguage?: string;
  /** True when a Cartesia key is set up, which offers Cartesia for cloning. */
  cartesiaAvailable?: boolean;
  /** A synced dub, which can be changed line by line, every line keeping its place and edits; null otherwise. */
  lineByLine?: {
    speakers: { name: string; lines: number }[];
    clips: LaneClip[];
    duration: number;
    /** The voice each line's take in the dub was changed into already, by line key. */
    lineVoices?: Record<string, string>;
  } | null;
  onChangeLines?: (
    voices: SpeakerVoices,
    settings: VoiceChangeSettings,
    run: { keys: string[]; onLine: (key: string, progress: LineProgress) => void; signal: AbortSignal }
  ) => Promise<{ changed: number; error: string | null }>;
  /** Where the latest Edit timing edits are: the dub is changed once they are rendered. */
  editRender?: 'ready' | 'pending' | 'rendering' | 'error';
  /** A recording from Video edit to work on, and who takes it back in the other voice. */
  take?: { file: File; onDone: (file: File) => void } | null;
}

type ModeTab = 'sts' | 'clone' | 'effects';

export const VoiceChangerModal: React.FC<VoiceChangerModalProps> = ({
  isOpen,
  onClose,
  dubbedAudioFile,
  dubbedAudioBuffer,
  originalAudioFile,
  originalAudioBuffer,
  availableVoices,
  selectedVoiceId,
  elApiKey,
  onSelectVoiceId,
  onApplyTransformedAudio,
  onSetDubbedMaster,
  onRefreshVoices,
  targetLanguage = 'Hindi',
  cartesiaAvailable = false,
  lineByLine = null,
  onChangeLines,
  editRender = 'ready',
  take = null,
}) => {
  const [activeTab, setActiveTab] = useState<ModeTab>('sts');
  // Cartesia retired its voice changer, so only ElevenLabs voices can be changed into.
  const stsVoices = useMemo(
    () => availableVoices.filter((v) => !isCartesiaVoice(v.voice_id)),
    [availableVoices]
  );

  // Input audio: the project's dub unless another file is chosen or recorded
  const [sourceAudioFile, setSourceAudioFile] = useState<File | null>(dubbedAudioFile || null);
  const [sourceAudioUrl, setSourceAudioUrl] = useState<string | null>(null);
  const [sourceAudioBuffer, setSourceAudioBuffer] = useState<AudioBuffer | null>(
    dubbedAudioBuffer || null
  );
  const inputIsProjectDub = Boolean(dubbedAudioFile) && sourceAudioFile === dubbedAudioFile;

  // Target voice state for STS
  const [targetVoiceId, setTargetVoiceId] = useState<string>(selectedVoiceId || 'CwhRBWXzGAHq8TQ4Fs17');
  const [stsModelId, setStsModelId] = useState<string>('eleven_multilingual_sts_v2');
  const [stability, setStability] = useState<number>(0.5);
  const [similarity, setSimilarity] = useState<number>(0.75);
  const [removeBackgroundNoise, setRemoveBackgroundNoise] = useState<boolean>(false);
  const [styleExaggeration, setStyleExaggeration] = useState<number>(0);
  const [speakerBoost, setSpeakerBoost] = useState<boolean>(true);
  const [stsOutputFormat, setStsOutputFormat] = useState<string>('wav_48000');
  const [formatNotice, setFormatNotice] = useState<string | null>(null);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  /** Empty means a fresh take each time. */
  const [stsSeed, setStsSeed] = useState<string>('');

  // Replacing a synced dub: line by line (each line keeps its place and edits) or the whole file
  const [replaceMode, setReplaceMode] = useState<'line' | 'whole'>('line');
  const lineMode = Boolean(lineByLine && onChangeLines && inputIsProjectDub) && replaceMode === 'line';
  const severalSpeakers = (lineByLine?.speakers.length ?? 0) > 1;
  /** Who each speaker is changed into, when there are several; one speaker is changed into the voice chosen above. */
  const [speakerVoices, setSpeakerVoices] = useState<Record<string, string>>({});
  /** The speaker the voice library is open for; null when it is open for the voice above. */
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [lineProgress, setLineProgress] = useState<Record<string, LineProgress>>({});
  const [linesRunning, setLinesRunning] = useState(false);
  /** The lines the running run changes, to tell when they are all back and the dub is taking them in. */
  const [runKeys, setRunKeys] = useState<string[]>([]);
  /** After a run that changed lines: the dub being rendered with them, then done (it plays the new voice). */
  const [afterRun, setAfterRun] = useState<'saved' | 'rendering' | 'done' | null>(null);
  const lineRunRef = useRef<AbortController | null>(null);
  // The dub renders with the changed lines once they are in: follow it to done.
  useEffect(() => {
    if (!afterRun || afterRun === 'done') return;
    if (editRender === 'error') return setAfterRun(null);
    if (editRender !== 'ready') {
      if (afterRun === 'saved') setAfterRun('rendering');
      return;
    }
    if (afterRun === 'rendering') return setAfterRun('done');
    // Rendered before it was ever seen rendering.
    const t = setTimeout(() => setAfterRun((now) => (now === 'saved' ? 'done' : now)), 1500);
    return () => clearTimeout(t);
  }, [afterRun, editRender]);
  // A run stops when the voice changer closes.
  useEffect(() => {
    if (!isOpen) lineRunRef.current?.abort();
    return () => lineRunRef.current?.abort();
  }, [isOpen]);

  // Favourites, shared with the text-to-speech voice picker
  const { favorites } = useFavoriteVoices();

  // Unified & filtered list of voices
  const allAvailableVoices = useMemo<Voice[]>(() => {
    if (availableVoices && availableVoices.length > 0) {
      return availableVoices;
    }
    return POPULAR_ELEVENLABS_VOICES.map((v) => ({
      voice_id: v.id,
      name: v.name,
      category: v.category,
      labels: {
        accent: v.accent,
        gender: v.gender,
        description: v.desc,
        ...v.labels,
      },
      preview_url: v.previewUrl,
    }));
  }, [availableVoices]);

  /** Favourites resolved against the live library, for the quick-pick row. */
  const favoriteVoices = useMemo<Voice[]>(() => {
    return favorites.map((fav) => {
      const live = allAvailableVoices.find((v) => v.voice_id === fav.id);
      if (live) return live;
      return {
        voice_id: fav.id,
        name: fav.name || fav.id,
        category: fav.category,
        labels: { gender: fav.gender, accent: fav.accent },
        preview_url: fav.previewUrl,
      } as Voice;
    });
  }, [favorites, allAvailableVoices]);

  // Voice cloning state
  const [cloneName, setCloneName] = useState<string>('');
  const [cloneDescription, setCloneDescription] = useState<string>('');
  const [cloneGender, setCloneGender] = useState<string>('unspecified');
  const [cloneAccent, setCloneAccent] = useState<string>('Indian');
  const [cloneFiles, setCloneFiles] = useState<File[]>([]);
  const [cloneEngine, setCloneEngine] = useState<'elevenlabs' | 'cartesia'>('elevenlabs');
  const cloneOnCartesia = cartesiaAvailable && cloneEngine === 'cartesia';
  // Total length of the added clone samples, read from each file's metadata.
  const [cloneSampleSeconds, setCloneSampleSeconds] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      cloneFiles.map(
        (file) =>
          new Promise<number>((resolve) => {
            const url = URL.createObjectURL(file);
            const probe = new Audio();
            probe.preload = 'metadata';
            probe.onloadedmetadata = () => {
              URL.revokeObjectURL(url);
              resolve(Number.isFinite(probe.duration) ? probe.duration : 0);
            };
            probe.onerror = () => {
              URL.revokeObjectURL(url);
              resolve(0);
            };
            probe.src = url;
          })
      )
    ).then((lengths) => !cancelled && setCloneSampleSeconds(lengths.reduce((a, b) => a + b, 0)));
    return () => {
      cancelled = true;
    };
  }, [cloneFiles]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  // Who or what the result was made with, for its label.
  const [outputLabel, setOutputLabel] = useState('');

  // DSP effect preset
  const [selectedEffect, setSelectedEffect] = useState<VoiceEffectPreset>('studio');

  // Mic recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordDuration, setRecordDuration] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  // Result output state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputBuffer, setOutputBuffer] = useState<AudioBuffer | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Audio Playback state (A/B comparison)
  const [playingTrack, setPlayingTrack] = useState<'source' | 'output' | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const [auditionVoiceId, setAuditionVoiceId] = useState<string | null>(null);
  const auditionPlayerRef = useRef<HTMLAudioElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cloneFileInputRef = useRef<HTMLInputElement | null>(null);

  // Follow the project's dub whenever it changes
  useEffect(() => {
    if (dubbedAudioFile) {
      setSourceAudioFile(dubbedAudioFile);
      const url = URL.createObjectURL(dubbedAudioFile);
      setSourceAudioUrl(url);
      if (dubbedAudioBuffer) {
        setSourceAudioBuffer(dubbedAudioBuffer);
      } else {
        decodeAudioBlobUrl(url)
          .then((buf) => setSourceAudioBuffer(buf))
          .catch(() => {});
      }
      return () => URL.revokeObjectURL(url);
    }
    // No dub (yet) for this project: don't keep showing another project's.
    setSourceAudioFile(null);
    setSourceAudioUrl(null);
    setSourceAudioBuffer(null);
  }, [dubbedAudioFile, dubbedAudioBuffer]);

  // Sync selected voice
  useEffect(() => {
    if (selectedVoiceId) {
      setTargetVoiceId(selectedVoiceId);
    }
  }, [selectedVoiceId]);

  /** The voice each speaker is changed into: one speaker the voice chosen above, several each their own. */
  const chosenVoices = useMemo<SpeakerVoices>(() => {
    if (!lineByLine) return {};
    const nameOf = (id: string) => (allAvailableVoices.find((v) => v.voice_id === id)?.name || POPULAR_ELEVENLABS_VOICES.find((v) => v.id === id)?.name || 'Chosen voice').trim().split(/\s+[-–—|]\s+/)[0];
    const out: SpeakerVoices = {};
    for (const speaker of lineByLine.speakers) {
      const id = severalSpeakers ? speakerVoices[speaker.name] : targetVoiceId;
      if (id && id !== KEEP && !isCartesiaVoice(id)) out[speaker.name] = { voiceId: id, name: nameOf(id) };
    }
    return out;
  }, [lineByLine, severalSpeakers, speakerVoices, targetVoiceId, allAvailableVoices]);
  /** The lines the run changes: every line of a speaker given a voice, but none already changed into it (this run, or before: a retake changed since is run again). */
  const linesToRun = useMemo(
    () =>
      (lineByLine?.clips ?? [])
        .filter((clip) => chosenVoices[clip.speaker] && lineByLine?.lineVoices?.[clip.key] !== chosenVoices[clip.speaker].voiceId)
        .map((clip) => clip.key)
        .filter((key) => !['done', 'flag', 'silent'].includes(lineProgress[key]?.state ?? '')),
    [lineByLine, chosenVoices, lineProgress]
  );
  // Opened again, the lines start from what they are in the dub now: one retaken since is changed again.
  useEffect(() => {
    if (isOpen && !linesRunning) {
      setLineProgress({});
      setAfterRun(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);
  const chosenKey = JSON.stringify(chosenVoices);
  const lastChosenKey = useRef(chosenKey);
  // Another voice for anyone starts the lines afresh.
  useEffect(() => {
    if (lastChosenKey.current === chosenKey) return;
    lastChosenKey.current = chosenKey;
    if (!linesRunning) {
      setLineProgress({});
      setAfterRun(null);
    }
  }, [chosenKey, linesRunning]);

  const loadTake = useRef<(file: File) => void>(() => {});
  useEffect(() => {
    if (!isOpen || !take) return;
    setActiveTab('sts');
    setOutputUrl(null);
    setOutputBlob(null);
    setOutputBuffer(null);
    loadTake.current(take.file);
  }, [isOpen, take]);

  if (!isOpen) return null;

  // Handle custom file upload for source
  const handleCustomFileUpload = async (file: File) => {
    setErrorMessage(null);
    setSourceAudioFile(file);
    const url = URL.createObjectURL(file);
    setSourceAudioUrl(url);
    try {
      const buf = await decodeAudioBlobUrl(url);
      setSourceAudioBuffer(buf);
    } catch {
      // ignore
    }
  };

  loadTake.current = (file) => void handleCustomFileUpload(file);

  // Handle mic recording
  const startRecording = async () => {
    try {
      setErrorMessage(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      recordedChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(recordedChunksRef.current, { type: 'audio/wav' });
        const recordedFile = new File([audioBlob], `recorded_voice_${Date.now()}.wav`, {
          type: 'audio/wav',
        });
        await handleCustomFileUpload(recordedFile);
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordDuration(0);
      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      reportError(err, { title: 'The microphone could not be opened' });
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
    }
  };

  // Playback control
  const playTrack = (track: 'source' | 'output') => {
    if (playingTrack === track) {
      audioPlayerRef.current?.pause();
      setPlayingTrack(null);
      return;
    }

    const url = track === 'source' ? sourceAudioUrl : outputUrl;
    if (!url) return;

    if (audioPlayerRef.current) {
      audioPlayerRef.current.ontimeupdate = null;
      audioPlayerRef.current.src = url;
      audioPlayerRef.current.play();
      setPlayingTrack(track);
      audioPlayerRef.current.onended = () => setPlayingTrack(null);
    }
  };

  // Audition preview voice
  const handleAuditionVoice = (voice: Voice) => {
    if (auditionVoiceId === voice.voice_id) {
      auditionPlayerRef.current?.pause();
      setAuditionVoiceId(null);
      return;
    }

    if (voice.preview_url) {
      if (!auditionPlayerRef.current) {
        auditionPlayerRef.current = new Audio();
      }
      auditionPlayerRef.current.src = voice.preview_url;
      auditionPlayerRef.current.play();
      setAuditionVoiceId(voice.voice_id);
      auditionPlayerRef.current.onended = () => setAuditionVoiceId(null);
    }
  };

  // EXECUTE: Speech-to-Speech
  const handleRunSpeechToSpeech = async () => {
    if (!sourceAudioFile && !sourceAudioBuffer) {
      setErrorMessage('Generate the dub first, or choose a file to change.');
      return;
    }
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setProcessingStatus('Uploading audio & converting voice with ElevenLabs STS...');

      let audioBlob: Blob;
      if (sourceAudioFile) {
        audioBlob = sourceAudioFile;
      } else {
        audioBlob = audioBufferToWav(sourceAudioBuffer!);
      }

      const settings: ElevenLabsVoiceSettings = {
        stability,
        similarity_boost: similarity,
        style: styleExaggeration,
        use_speaker_boost: speakerBoost,
      };

      const seed = stsSeed.trim() === '' ? undefined : Number(stsSeed);
      // A format the plan refuses is asked again in the next one down, as a dub is.
      let format = stsOutputFormat;
      let resultBlob: Blob;
      setFormatNotice(null);
      for (;;) {
        try {
          resultBlob = await speechToSpeech(elApiKey, targetVoiceId, audioBlob, stsModelId, settings, removeBackgroundNoise, {
            outputFormat: format,
            seed: Number.isInteger(seed) ? seed : undefined,
          });
          break;
        } catch (err: any) {
          const next = STS_FALLBACK[format];
          if (err?.code !== 'output_format_not_allowed' || !next) throw err;
          format = next;
        }
      }
      if (format !== stsOutputFormat) {
        const label = (id: string) => STS_OUTPUT_FORMATS.find((f) => f.id === id)?.label ?? id;
        setFormatNotice(`Your ElevenLabs plan doesn't include ${label(stsOutputFormat)}, so this came back as ${label(format)}.`);
      }

      const url = URL.createObjectURL(resultBlob);
      setOutputBlob(resultBlob);
      setOutputUrl(url);

      const buf = await decodeAudioBlobUrl(url);
      setOutputBuffer(buf);

      setSuccessMessage('Voice converted successfully! Listen to the preview below.');
    } catch (err: any) {
      reportError(err, { title: 'The voice could not be changed', safe: 'Your dub is unchanged.' });
    } finally {
      setIsProcessing(false);
      setProcessingStatus('');
    }
  };

  // EXECUTE: Clone Voice from Audio
  const handleRunVoiceClone = async () => {
    if (!cloneName.trim()) {
      setErrorMessage('Please enter a name for the new cloned voice.');
      return;
    }
    // The original speaker is the natural voice to clone, not the synthetic dub.
    const samples = cloneFiles.length > 0 ? cloneFiles : originalAudioFile ? [originalAudioFile] : [];
    if (samples.length === 0) {
      setErrorMessage('Please upload or select an audio sample to clone.');
      return;
    }
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setProcessingStatus(
        `Extracting vocal timbre and creating clone in ${cloneOnCartesia ? 'Cartesia' : 'ElevenLabs'}...`
      );

      const labels: Record<string, string> = {};
      if (cloneGender !== 'unspecified') labels.gender = cloneGender;
      if (cloneAccent) labels.accent = cloneAccent;

      const result = cloneOnCartesia
        ? await cloneCartesiaVoice(cloneName, samples, {
            description: cloneDescription || 'Cloned in Dhvani Voice Studio',
            language: targetLanguage,
          })
        : await cloneVoiceFromAudio(
            elApiKey,
            cloneName,
            samples,
            cloneDescription || 'Cloned in Dhvani Voice Studio',
            labels
          );

      if (onRefreshVoices) {
        await onRefreshVoices();
      }

      onSelectVoiceId(result.voice_id);
      setTargetVoiceId(result.voice_id);
      setSuccessMessage(`Voice "${result.name}" cloned and activated successfully!`);
    } catch (err: any) {
      reportError(err, { title: 'The voice could not be cloned' });
    } finally {
      setIsProcessing(false);
      setProcessingStatus('');
    }
  };

  // EXECUTE: DSP Voice Modulation
  const handleRunDspEffect = async () => {
    if (!sourceAudioBuffer && !sourceAudioFile) {
      setErrorMessage('Generate the dub first, or choose a file to change.');
      return;
    }

    try {
      setIsProcessing(true);
      setErrorMessage(null);
      setSuccessMessage(null);
      setProcessingStatus(`Applying ${selectedEffect.toUpperCase()} voice modulation...`);

      let buffer = sourceAudioBuffer;
      if (!buffer && sourceAudioFile) {
        const url = URL.createObjectURL(sourceAudioFile);
        buffer = await decodeAudioBlobUrl(url);
        setSourceAudioBuffer(buffer);
      }

      if (!buffer) throw new Error('Could not decode audio buffer.');

      const modulatedBuffer = await applyVoiceEffectToBuffer(buffer, selectedEffect);
      const wavBlob = audioBufferToWav(modulatedBuffer);
      const url = URL.createObjectURL(wavBlob);

      setOutputBuffer(modulatedBuffer);
      setOutputBlob(wavBlob);
      setOutputUrl(url);

      setSuccessMessage(`Applied ${selectedEffect.toUpperCase()} voice modulation successfully!`);
    } catch (err: any) {
      reportError(err, { title: 'The audio effect could not be applied', safe: 'Your dub is unchanged.' });
    } finally {
      setIsProcessing(false);
      setProcessingStatus('');
    }
  };

  // Apply to project
  const handleApplyToProject = () => {
    if (!outputBlob || !outputBuffer) return;
    const fileName = `voice_changed_${Date.now()}.${extensionOf(outputBlob)}`;
    const newFile = new File([outputBlob], fileName, { type: outputBlob.type || 'audio/wav' });
    onApplyTransformedAudio(newFile, outputBuffer);
    onClose();
  };

  const handleSetMasterDub = () => {
    // The host needs the decoded buffer, not a URL: it drives the waveform and
    // the synth track. It mints its own object URL from the blob.
    if (!outputBlob || !outputBuffer || !onSetDubbedMaster) return;
    onSetDubbedMaster(outputBlob, outputBuffer);
    onClose();
  };

  const handleChangeLines = async () => {
    if (!onChangeLines || linesRunning || linesToRun.length === 0 || editRender !== 'ready') return;
    const controller = new AbortController();
    lineRunRef.current = controller;
    const keys = linesToRun;
    setRunKeys(keys);
    setAfterRun(null);
    setLinesRunning(true);
    setErrorMessage(null);
    setLineProgress((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, { state: 'waiting' as const }])) }));
    const seed = stsSeed.trim() === '' ? undefined : Number(stsSeed);
    try {
      const { changed, error } = await onChangeLines(
        chosenVoices,
        {
          modelId: stsModelId,
          voiceSettings: { stability, similarity_boost: similarity, style: styleExaggeration, use_speaker_boost: speakerBoost },
          removeBackgroundNoise,
          ...(Number.isInteger(seed) && { seed }),
        },
        { keys, onLine: (key, progress) => setLineProgress((prev) => ({ ...prev, [key]: progress })), signal: controller.signal }
      );
      if (changed > 0) setAfterRun('saved');
      if (error) reportError(error, { title: 'Some lines could not be changed', safe: 'Lines that were not changed keep their old voice.' });
    } catch (err: any) {
      if (!controller.signal.aborted) reportError(err, { title: 'The lines could not be changed', safe: 'Lines that were not changed keep their old voice.' });
    } finally {
      if (lineRunRef.current === controller) lineRunRef.current = null;
      // Lines a stop never reached, or left half way, are as they were: the next run takes them.
      setLineProgress((prev) =>
        Object.fromEntries(Object.entries(prev).filter(([, progress]) => progress.state !== 'waiting' && progress.state !== 'changing'))
      );
      setLinesRunning(false);
    }
  };

  const handleStopLines = () => lineRunRef.current?.abort();

  /** Where the line-by-line run is, for its summary. */
  const runPhase: LineRunPhase = linesRunning
    ? runKeys.every((key) => !['waiting', 'changing'].includes(lineProgress[key]?.state ?? 'waiting'))
      ? 'saving'
      : 'lines'
    : afterRun === 'saved' || afterRun === 'rendering'
      ? 'rendering'
      : afterRun === 'done'
        ? 'done'
        : 'idle';
  const dubPlayable = runPhase === 'idle' || runPhase === 'done';

  /** Plays the dub from `start` to `end` (a line on the lanes). */
  const playStretch = (start: number, end: number) => {
    const player = audioPlayerRef.current;
    if (!player || !sourceAudioUrl) return;
    const go = () => {
      player.currentTime = Math.max(0, start);
      player.ontimeupdate = () => {
        if (player.currentTime < end) return;
        player.pause();
        player.ontimeupdate = null;
        setPlayingTrack(null);
      };
      player.onended = () => setPlayingTrack(null);
      void player.play();
      setPlayingTrack('source');
    };
    player.pause();
    if (player.src !== sourceAudioUrl) {
      player.src = sourceAudioUrl;
      player.onloadedmetadata = () => {
        player.onloadedmetadata = null;
        go();
      };
    } else go();
  };
  const playLine = (key: string) => {
    const clip = lineByLine?.clips.find((c) => c.key === key);
    if (clip) playStretch(clip.start, clip.end);
  };

  const handleDownloadOutput = () => {
    if (!outputBlob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(outputBlob);
    a.download = `voice_transformed_${Date.now()}.${extensionOf(outputBlob)}`;
    a.click();
  };

  const targetVoice = allAvailableVoices.find((v) => v.voice_id === targetVoiceId) || null;
  // A built-in voice missing from the live library still has a known name.
  const builtIn = POPULAR_ELEVENLABS_VOICES.find((v) => v.id === targetVoiceId);
  const targetFull = (targetVoice?.name || builtIn?.name || 'Choose a voice').trim();
  const targetIsCartesia = isCartesiaVoice(targetVoiceId);
  const hasTarget = Boolean(targetVoice || builtIn) && !targetIsCartesia;
  const [targetName, ...targetTagParts] = targetFull.split(/\s+[-–—|]\s+/);
  const targetMeta = [
    targetTagParts.join(' – ') || targetVoice?.labels?.description || targetVoice?.labels?.use_case,
    targetVoice?.labels?.accent,
    targetVoice?.labels?.gender,
  ]
    .filter(Boolean)
    .map((t) => String(t).replace(/[_-]+/g, ' '))
    .join(' · ');
  const shortName = (name?: string) => (name || '').trim().split(/\s+[-–—|]\s+/)[0];
  const sourceLength = sourceAudioBuffer ? formatLength(sourceAudioBuffer.duration) : null;
  const originalLength = originalAudioBuffer ? formatLength(originalAudioBuffer.duration) : null;
  const sampleSeconds =
    (cloneFiles.length === 0 && originalAudioBuffer ? originalAudioBuffer.duration : 0) + cloneSampleSeconds;
  const effect = EFFECTS.find((e) => e.id === selectedEffect) || EFFECTS[0];

  const runLabel =
    activeTab === 'sts'
      ? `Changing to ${targetName}…`
      : activeTab === 'clone'
        ? `Creating “${cloneName.trim() || 'new voice'}”…`
        : `Applying ${effect.label}…`;

  const tabButton = (id: ModeTab, label: string, Icon: React.ComponentType<{ className?: string }>) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={activeTab === id}
      onClick={() => {
        setActiveTab(id);
        setErrorMessage(null);
      }}
      className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-1.5 sm:px-2.5 py-1 rounded-[7px] text-xs font-medium whitespace-nowrap transition-colors cursor-default ${
        activeTab === id ? 'bg-indigo-500/30 text-white' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      <Icon className="hidden sm:block w-3.5 h-3.5" />
      <span>{label}</span>
    </button>
  );

  const slider = (label: string, hint: string, value: number, onChange: (v: number) => void, ends: [string, string]) => (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold text-slate-100">{label}</span>
        <span className="font-mono text-xs text-slate-100 tabular-nums">{value.toFixed(2)}</span>
      </div>
      <p className="text-[11.5px] text-slate-400 mt-0.5 mb-2">{hint}</p>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        aria-label={label}
        className="w-full accent-indigo-500 cursor-default"
      />
      <div className="flex justify-between text-[10.5px] text-slate-500 mt-0.5">
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </div>
    </div>
  );

  const toggle = (label: string, hint: string, on: boolean, onChange: (v: boolean) => void) => (
    <div className="flex items-center gap-3 min-h-10">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-slate-100">{label}</span>
        <span className="block text-[11.5px] text-slate-400">{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
        className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
      >
        <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
      </button>
    </div>
  );

  const field = 'w-full h-10 bg-slate-950/60 border border-slate-700 focus:border-indigo-500 rounded-[10px] px-3 text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none';

  return (
    <>
      <ToolWindow
        onClose={onClose}
        title="Voice changer"
        subtitle="Keep how it was said, change who says it."
        icon={AudioWaveform}
        tone="pink"
        titleId="voice-changer-title"
        widthClassName="max-w-[62.5rem]"
        heightClassName="sm:h-[min(46rem,100%)]"
        bodyScrolls={false}
        headerExtra={
          // The three modes
          <div
            role="tablist"
            aria-label="Mode"
            className="order-3 sm:order-none w-full sm:w-auto flex p-[2px] gap-0.5 rounded-[9px] bg-slate-950/60 border border-edge"
          >
            {tabButton('sts', 'Change voice', ArrowLeftRight)}
            {tabButton('clone', 'Clone a voice', UserPlus)}
            {tabButton('effects', 'Effects', Sliders)}
          </div>
        }
        footer={
          <>
            <span className={`flex-1 min-w-0 text-[12px] ${linesRunning ? 'text-amber-300' : 'text-slate-500'}`}>
              {lineMode
                ? linesRunning
                  ? 'Closing stops the lines not yet changed; those already changed are kept.'
                  : "The old voice stays in each line's takes."
                : ''}
            </span>
            <button type="button" onClick={onClose} className={toolPrimaryButton}>
              Done
            </button>
          </>
        }
      >
        <audio ref={audioPlayerRef} />

        {/* Input audio (the dub by default), shared by every mode */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-5 py-3 border-b border-edge bg-slate-950/40 shrink-0">
          <span className="hidden sm:block w-14 text-[10.5px] uppercase tracking-wider font-semibold text-slate-500 shrink-0">{inputIsProjectDub || !sourceAudioFile ? 'Dub' : 'Input'}</span>
          <span className="w-[34px] h-[34px] rounded-[9px] bg-cyan-500/10 text-cyan-400 flex items-center justify-center shrink-0">
            {isRecording ? <Mic className="w-4 h-4" /> : <FileAudio className="w-4 h-4" />}
          </span>
          <span className="min-w-0 basis-[calc(100%-46px)] sm:basis-auto sm:w-60">
            <span className="block text-[13px] font-semibold text-slate-100 truncate" title={sourceAudioFile?.name}>
              {isRecording ? 'Recording…' : sourceAudioFile?.name || 'No dubbed audio yet'}
            </span>
            <span className="block text-[11.5px] text-slate-400 font-mono tabular-nums">
              {isRecording
                ? formatLength(recordDuration)
                : sourceAudioFile
                  ? [sourceLength, inputIsProjectDub ? 'dubbed audio' : 'your file'].filter(Boolean).join(' · ')
                  : 'Generate the dub first, or choose a file'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => playTrack('source')}
            disabled={!sourceAudioUrl || isRecording}
            className="w-[30px] h-[30px] rounded-full bg-slate-100 hover:bg-white text-slate-950 flex items-center justify-center shrink-0 disabled:opacity-30 cursor-default"
            aria-label={playingTrack === 'source' ? 'Stop input' : 'Play input'}
          >
            {playingTrack === 'source' ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-px" />}
          </button>
          <div className="order-last sm:order-none basis-full sm:basis-auto flex-1 min-w-0 h-[34px]">
            {sourceAudioBuffer && <MiniWaveform buffer={sourceAudioBuffer} className="text-cyan-400/70" />}
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording}
            className="h-8 px-3 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-[12.5px] font-medium text-slate-200 disabled:opacity-40 shrink-0 cursor-default"
          >
            Other file
          </button>
          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            className={`h-8 px-3 flex items-center gap-2 rounded-[9px] border text-[12.5px] font-medium shrink-0 cursor-default ${
              isRecording ? 'border-rose-500/60 bg-rose-500/15 text-rose-200' : 'border-edge bg-slate-900 hover:bg-slate-800 text-slate-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full bg-rose-400 ${isRecording ? 'animate-pulse' : ''}`} />
            {isRecording ? 'Stop' : 'Record'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleCustomFileUpload(file);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto grid md:grid-cols-[minmax(0,1fr)_23.75rem]">
          {/* Settings for the chosen mode */}
          <div className="px-5 sm:px-6 py-5 flex flex-col gap-4 min-w-0">
            {activeTab === 'sts' && (
              <>
                {lineByLine && onChangeLines && inputIsProjectDub && (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Replace the dub</span>
                      <EditRenderChip state={editRender} />
                    </div>
                    <div role="radiogroup" aria-label="How to replace the dub" className="grid grid-cols-2 p-[3px] gap-[3px] rounded-[11px] bg-slate-950/60 border border-edge">
                      {([
                        ['line', 'Line by line', 'Keeps your edits'],
                        ['whole', 'Whole file', 'One take of everything'],
                      ] as const).map(([id, label, sub]) => (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={replaceMode === id}
                          disabled={linesRunning || isProcessing}
                          onClick={() => setReplaceMode(id)}
                          className={`px-3 py-2 rounded-lg text-left transition-colors cursor-default disabled:cursor-not-allowed ${
                            replaceMode === id ? 'bg-slate-800 text-slate-100 shadow-sm' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span className="block text-[13px] font-semibold">{label}</span>
                          <span className="block text-[11px] opacity-80">{sub}</span>
                        </button>
                      ))}
                    </div>
                    <p className={`text-[12px] ${lineMode ? 'text-slate-400' : 'text-amber-300/90'}`}>
                      {lineMode
                        ? 'Each line is changed on its own and fitted to its old length, so it lands exactly where it was, with every edit you made.'
                        : `${severalSpeakers ? 'Every speaker becomes one voice and overlapping lines blur together. ' : ''}Audio edit is cleared, and lines can drift from where you put them.`}
                    </p>
                  </div>
                )}
                {!lineMode && (
                  <p className="text-[13px] text-slate-400 max-w-[60ch]">
                    The new voice follows the original's timing, pauses and emotion, so it lines up with the video.
                  </p>
                )}
                {lineMode && severalSpeakers && lineByLine ? (
                  <div className="flex flex-col gap-2">
                    <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Change each speaker into</span>
                    <SpeakerVoiceRows
                      speakers={lineByLine.speakers}
                      voices={stsVoices}
                      pinnedIds={[targetVoiceId]}
                      chosen={speakerVoices}
                      onChoose={(speaker, id) => setSpeakerVoices((prev) => ({ ...prev, [speaker]: id }))}
                      onBrowse={(speaker) => {
                        setPickerFor(speaker);
                        setIsPickerOpen(true);
                      }}
                      hasOriginalClips={lineByLine.clips.some((c) => c.speaker === 'Original audio')}
                      disabled={linesRunning}
                    />
                  </div>
                ) : (
                <div className="flex flex-col gap-2">
                  <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Change into</span>
                  <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/60 border border-edge">
                    <span className="w-[38px] h-[38px] rounded-full bg-gradient-to-br from-amber-600 to-orange-400 text-white font-semibold flex items-center justify-center shrink-0">
                      {(targetName.charAt(0) || '?').toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold text-slate-100 truncate" title={targetFull}>{targetName}</span>
                      {targetMeta && <span className="block text-[11.5px] text-slate-400 truncate capitalize">{targetMeta}</span>}
                    </span>
                    {targetVoice?.preview_url && (
                      <button
                        type="button"
                        onClick={() => handleAuditionVoice(targetVoice)}
                        className="h-8 px-2.5 flex items-center gap-1.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 shrink-0 cursor-default"
                      >
                        {auditionVoiceId === targetVoice.voice_id ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                        Sample
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPickerFor(null);
                        setIsPickerOpen(true);
                      }}
                      className="h-8 px-2.5 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 shrink-0 cursor-default"
                    >
                      Change
                    </button>
                  </div>
                  {favoriteVoices.length > 0 && (
                    <div role="group" aria-label="Favourite voices" className="flex flex-wrap gap-1.5">
                      {favoriteVoices.slice(0, 5).map((v) => {
                        const on = v.voice_id === targetVoiceId;
                        const name = shortName(v.name);
                        return (
                          <button
                            key={v.voice_id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setTargetVoiceId(v.voice_id)}
                            className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-xs transition-colors cursor-default ${
                              on ? 'border-indigo-500 bg-indigo-950/40 text-slate-100' : 'border-edge text-slate-300 hover:bg-slate-800/60'
                            }`}
                          >
                            <span className="w-5 h-5 rounded-full bg-slate-700 text-white text-[10px] font-semibold flex items-center justify-center">
                              {(name.charAt(0) || '?').toUpperCase()}
                            </span>
                            <span className="truncate max-w-[7rem]">{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                )}

                <div className="flex items-center justify-between -mb-2">
                  <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Voice settings</span>
                  <ResetDefaultsButton
                    onClick={() => {
                      setStability(DEFAULT_VOICE_SETTINGS.stability);
                      setSimilarity(DEFAULT_VOICE_SETTINGS.similarity_boost);
                      setStyleExaggeration(DEFAULT_VOICE_SETTINGS.style ?? 0);
                      setSpeakerBoost(true);
                    }}
                    disabled={
                      stability === DEFAULT_VOICE_SETTINGS.stability &&
                      similarity === DEFAULT_VOICE_SETTINGS.similarity_boost &&
                      styleExaggeration === (DEFAULT_VOICE_SETTINGS.style ?? 0) &&
                      speakerBoost
                    }
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  {slider('Stability', 'Higher keeps rhythm and pitch closer to the speaker.', stability, setStability, ['More variable', 'More stable'])}
                  {slider(
                    'Similarity',
                    `How strongly it sounds like ${hasTarget ? targetName : 'the chosen voice'}.`,
                    similarity,
                    setSimilarity,
                    ['Low', 'High']
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-4 items-end">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="sts-model" className="text-xs text-slate-400">Model</label>
                    <Select
                      id="sts-model"
                      value={stsModelId}
                      onChange={setStsModelId}
                      className="w-full"
                      options={[
                        { value: 'eleven_multilingual_sts_v2', label: 'Multilingual', hint: '29 languages' },
                        { value: 'eleven_english_sts_v2', label: 'English only' },
                      ]}
                    />
                  </div>
                  {lineMode ? (
                    <p className="text-[11.5px] text-slate-400 pb-2">Each line comes back in the dub's own format and rate; nothing is resampled.</p>
                  ) : (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="sts-output-format" className="text-xs text-slate-400">Output Format</label>
                    <Select
                      id="sts-output-format"
                      value={stsOutputFormat}
                      onChange={setStsOutputFormat}
                      className="w-full"
                      options={STS_OUTPUT_FORMATS.map((f) => {
                        // "WAV 44.1 kHz · Pro+": the plan it needs sits dimmer after the format.
                        const [label, plan] = f.label.split(' · ');
                        return { value: f.id, label, hint: plan };
                      })}
                    />
                  </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                  {toggle('Remove Background Noise', 'Isolates the voice from hum and room noise first', removeBackgroundNoise, setRemoveBackgroundNoise)}
                  {toggle('Speaker boost', 'Sharpens the likeness a little; takes slightly longer', speakerBoost, setSpeakerBoost)}
                </div>

                <div className="flex flex-col gap-3">
                  <button
                    type="button"
                    aria-expanded={isAdvancedOpen}
                    onClick={() => setIsAdvancedOpen((v) => !v)}
                    className="self-start flex items-center gap-1.5 text-[13px] font-medium text-slate-400 hover:text-slate-200 cursor-default"
                  >
                    Style exaggeration, seed
                    <ChevronDown className={`w-4 h-4 transition-transform ${isAdvancedOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isAdvancedOpen && (
                    <div className="grid sm:grid-cols-2 gap-4 items-start">
                      {slider(
                        'Style Exaggeration',
                        "Pushes the voice's own style further. Above zero it can take longer and drift.",
                        styleExaggeration,
                        setStyleExaggeration,
                        ['None', 'Exaggerated']
                      )}
                      <div className="flex flex-col gap-1.5">
                        <label htmlFor="sts-seed" className="text-xs text-slate-400">Seed</label>
                        <input
                          id="sts-seed"
                          type="text"
                          inputMode="numeric"
                          value={stsSeed}
                          onChange={(e) => setStsSeed(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          placeholder="Random"
                          className={field}
                        />
                        <span className="text-[11.5px] text-slate-500">The same seed and settings give the same take. Leave empty for a fresh one.</span>
                      </div>
                    </div>
                  )}
                </div>

                {lineMode ? (
                  <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                    {linesRunning && runPhase === 'saving' ? (
                      <button type="button" disabled className={`${primaryButton} bg-slate-700`}>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Saving into the dub…
                      </button>
                    ) : linesRunning ? (
                      <button type="button" onClick={handleStopLines} className={`${primaryButton} bg-slate-700 hover:bg-slate-600`}>
                        <Square className="w-3.5 h-3.5 fill-current" /> Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleChangeLines}
                        disabled={isRecording || linesToRun.length === 0 || editRender !== 'ready'}
                        className={primaryButton}
                      >
                        <ArrowLeftRight className="w-4 h-4" />
                        {linesToRun.length === 0 && Object.keys(chosenVoices).length > 0
                          ? 'All lines changed'
                          : `Replace ${linesToRun.length} line${linesToRun.length === 1 ? '' : 's'}`}
                      </button>
                    )}
                    <span className="text-[11.5px] text-slate-500">
                      {Object.keys(chosenVoices).length === 0
                        ? severalSpeakers
                          ? 'Pick a voice for at least one speaker.'
                          : 'Choose an ElevenLabs voice to change into.'
                        : editRender !== 'ready'
                          ? 'Waits for your latest edits, so it changes the dub as it is now.'
                          : 'Uses ElevenLabs credits for those lines only.'}
                    </span>
                  </div>
                ) : (
                <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOutputLabel(targetName);
                      handleRunSpeechToSpeech();
                    }}
                    disabled={isProcessing || isRecording || !hasTarget || (!sourceAudioFile && !sourceAudioBuffer) || (inputIsProjectDub && editRender !== 'ready')}
                    className={primaryButton}
                  >
                    <ArrowLeftRight className="w-4 h-4" /> {hasTarget ? `Change to ${targetName}` : 'Change voice'}
                  </button>
                  <span className="text-[11.5px] text-slate-500">
                    {targetIsCartesia
                      ? 'Cartesia no longer offers voice changing. Choose an ElevenLabs voice.'
                      : inputIsProjectDub && editRender !== 'ready'
                        ? 'Waits for your latest edits, so it changes the dub as it is now.'
                        : `Uses ElevenLabs credits${sourceLength ? ` for ${sourceLength} of audio` : ''}.`}
                  </span>
                </div>
                )}
                {formatNotice && !lineMode && <p className="text-[11.5px] text-amber-300/90">{formatNotice}</p>}
              </>
            )}

            {activeTab === 'clone' && (
              <>
                <p className="text-[13px] text-slate-400 max-w-[60ch]">
                  {cloneOnCartesia
                    ? `Make a new Cartesia voice from one clean recording of one speaker. It joins your library and can dub in ${targetLanguage}.`
                    : 'Make a new ElevenLabs voice from clean recordings of one speaker. It joins your library and can dub or change voices.'}
                </p>
                {cartesiaAvailable && (
                  <div role="radiogroup" aria-label="Clone with" className="flex w-fit p-[3px] gap-0.5 bg-slate-950/60 border border-slate-700 rounded-[10px]">
                    {([
                      ['elevenlabs', 'ElevenLabs'],
                      ['cartesia', 'Cartesia'],
                    ] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={cloneEngine === value}
                        onClick={() => setCloneEngine(value)}
                        className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition-colors cursor-default ${
                          cloneEngine === value ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="clone-name" className="text-xs text-slate-400">Name</label>
                    <input id="clone-name" value={cloneName} onChange={(e) => setCloneName(e.target.value)} placeholder="e.g. Hindi narrator" className={field} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-slate-400">Gender</span>
                    <div role="group" aria-label="Gender" className="flex h-10 p-[3px] gap-0.5 bg-slate-950/60 border border-slate-700 rounded-[10px]">
                      {([
                        ['female', 'Female'],
                        ['male', 'Male'],
                        ['unspecified', 'Not set'],
                      ] as const).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={cloneGender === value}
                          onClick={() => setCloneGender(value)}
                          className={`flex-1 rounded-[7px] text-xs font-medium transition-colors cursor-default ${
                            cloneGender === value ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="clone-accent" className="text-xs text-slate-400">Accent</label>
                    <input id="clone-accent" value={cloneAccent} onChange={(e) => setCloneAccent(e.target.value)} placeholder="e.g. Indian" className={field} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="clone-desc" className="flex justify-between text-xs text-slate-400">
                      <span>Description</span>
                      <span className="text-slate-500">optional</span>
                    </label>
                    <input id="clone-desc" value={cloneDescription} onChange={(e) => setCloneDescription(e.target.value)} placeholder="Calm, measured, warm" className={field} />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Samples</span>
                  <div className="flex items-center gap-3 p-3 border-[1.5px] border-dashed border-slate-700 rounded-xl">
                    <span className="w-[34px] h-[34px] rounded-[9px] bg-indigo-500/15 text-indigo-400 flex items-center justify-center shrink-0">
                      <Upload className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-100">Add recordings</span>
                      <span className="block text-[11.5px] text-slate-400">
                        {cloneOnCartesia
                          ? 'Cartesia uses the first file, up to 16 MB. One speaker, no music.'
                          : 'Up to 25 files. One speaker, no music.'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => cloneFileInputRef.current?.click()}
                      className="h-8 px-3 rounded-[9px] border border-edge bg-slate-900 hover:bg-slate-800 text-[12.5px] font-medium text-slate-200 shrink-0 cursor-default"
                    >
                      Browse
                    </button>
                    <input
                      ref={cloneFileInputRef}
                      type="file"
                      accept="audio/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) setCloneFiles((prev) => [...prev, ...Array.from(e.target.files!)].slice(0, 25));
                        e.target.value = '';
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {cloneFiles.length === 0 && originalAudioFile && (
                      <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] bg-slate-950/60 border border-edge text-[12.5px]">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-slate-200">Original speaker ({originalAudioFile.name})</span>
                        {originalLength && <span className="font-mono text-[11.5px] text-slate-500">{originalLength}</span>}
                      </div>
                    )}
                    {cloneFiles.map((f, i) => (
                      <div key={`${f.name}-${i}`} className="flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] bg-slate-950/60 border border-edge text-[12.5px]">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-slate-200">{f.name}</span>
                        <span className="font-mono text-[11.5px] text-slate-500">{(f.size / 1024 / 1024).toFixed(1)} MB</span>
                        <button
                          type="button"
                          onClick={() => setCloneFiles((prev) => prev.filter((_, j) => j !== i))}
                          className="p-0.5 text-slate-500 hover:text-slate-200 cursor-default"
                          aria-label={`Remove ${f.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {sampleSeconds > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="h-[5px] rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.min(100, (sampleSeconds / 180) * 100)}%` }} />
                      </div>
                      <span className="text-[11.5px] text-slate-400">
                        {formatLength(sampleSeconds)} of speech. 1 to 3 minutes is enough for a good clone.
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleRunVoiceClone}
                    disabled={isProcessing || isRecording || !cloneName.trim() || (cloneFiles.length === 0 && !originalAudioFile)}
                    className={primaryButton}
                  >
                    <UserPlus className="w-4 h-4" /> Create voice
                  </button>
                  <span className="text-[11.5px] text-slate-500">Only clone a voice you have permission to use.</span>
                </div>
              </>
            )}

            {activeTab === 'effects' && (
              <>
                <p className="text-[13px] text-slate-400 max-w-[60ch]">
                  Quick sound treatments. They run on this computer and don't touch ElevenLabs.
                </p>
                <div role="radiogroup" aria-label="Effect" className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {EFFECTS.map((fx) => {
                    const on = fx.id === selectedEffect;
                    return (
                      <button
                        key={fx.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setSelectedEffect(fx.id)}
                        className={`flex flex-col items-start gap-2 p-3 rounded-xl border text-left transition-colors cursor-default ${
                          on ? 'border-indigo-500 bg-indigo-950/40 ring-4 ring-indigo-500/10' : 'border-edge hover:bg-slate-800/40'
                        }`}
                      >
                        <span
                          className={`w-[30px] h-[30px] rounded-lg border flex items-center justify-center ${
                            on ? 'text-indigo-300 border-indigo-500/40 bg-slate-950/60' : 'text-slate-400 border-edge bg-slate-950/60'
                          }`}
                        >
                          <fx.Icon className="w-4 h-4" />
                        </span>
                        <span>
                          <span className="block text-[12.5px] font-semibold text-slate-100">{fx.label}</span>
                          <span className="block text-[11px] text-slate-400 leading-snug">{fx.desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOutputLabel(effect.label);
                      handleRunDspEffect();
                    }}
                    disabled={isProcessing || isRecording || (!sourceAudioFile && !sourceAudioBuffer)}
                    className={primaryButton}
                  >
                    Apply {effect.label}
                  </button>
                  <span className="flex items-center gap-1.5 text-xs text-emerald-400">
                    <Check className="w-3.5 h-3.5" /> Free, no credits used
                  </span>
                </div>
              </>
            )}

            {errorMessage && (
              <p className="flex items-start gap-2 px-3 py-2.5 rounded-[10px] bg-rose-500/10 border border-rose-500/30 text-[12.5px] text-slate-200" role="alert">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-px" /> {errorMessage}
              </p>
            )}
          </div>

          {/* Result */}
          <aside aria-label="Result" className="px-5 py-5 border-t md:border-t-0 md:border-l border-edge bg-slate-950/40 flex flex-col gap-3.5 min-w-0">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">{lineMode ? 'Audio edit' : 'Result'}</span>

            {lineMode && lineByLine ? (
              <>
                <p className="text-[11.5px] text-slate-400 -mt-1.5">Every line stays where it is. Changed lines turn green; amber ones are worth a listen.</p>
                <LineLanes
                  speakers={lineByLine.speakers.map((sp) => sp.name)}
                  clips={lineByLine.clips}
                  duration={lineByLine.duration}
                  progress={lineProgress}
                  changing={(speaker) => Boolean(chosenVoices[speaker])}
                  onPlay={dubPlayable && sourceAudioUrl ? (clip) => playStretch(clip.start, clip.end) : undefined}
                />
                {Object.keys(lineProgress).length > 0 ? (
                  <LineRunSummary
                    keys={lineByLine.clips.filter((c) => chosenVoices[c.speaker]).map((c) => c.key)}
                    clips={lineByLine.clips}
                    progress={lineProgress}
                    phase={runPhase}
                    onPlayLine={dubPlayable && sourceAudioUrl ? playLine : undefined}
                    onPlayDub={sourceAudioUrl ? () => playTrack('source') : undefined}
                  />
                ) : (
                  <p className="text-[12px] text-slate-400">
                    {linesToRun.length} line{linesToRun.length === 1 ? '' : 's'} will change
                    {lineByLine.clips.filter((c) => c.speaker !== 'Original audio').length - linesToRun.length > 0
                      ? ` · ${lineByLine.clips.filter((c) => c.speaker !== 'Original audio').length - linesToRun.length} kept as they are`
                      : ''}
                    .
                  </p>
                )}
              </>
            ) : isProcessing ? (
              <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-slate-900 border border-edge" role="status" aria-live="polite">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" /> {runLabel}
                </span>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 animate-[dubsweep_1.4s_ease-in-out_infinite]" />
                </div>
                <span className="text-[11.5px] text-slate-400">{processingStatus || 'Working…'}</span>
              </div>
            ) : successMessage && activeTab === 'clone' && !outputUrl ? (
              <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-emerald-200">
                  <Check className="w-4 h-4" /> Voice created
                </span>
                <span className="text-[12px] text-slate-300 leading-relaxed">
                  {successMessage} It's now selected for dubbing, and you can change into it from the first tab.
                </span>
              </div>
            ) : outputUrl ? (
              <>
                <span className="flex items-center gap-2 text-[12.5px] text-emerald-300">
                  <Check className="w-3.5 h-3.5" /> Ready. Compare, then choose what to do with it.
                </span>
                {[
                  { track: 'source' as const, title: 'Before', sub: inputIsProjectDub ? 'Current dub' : 'Your file', buffer: sourceAudioBuffer, color: 'text-cyan-400/80' },
                  { track: 'output' as const, title: 'Changed', sub: outputLabel, buffer: outputBuffer, color: 'text-indigo-400' },
                ].map((lane) => (
                  <div
                    key={lane.track}
                    className={`flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-900 border ${
                      lane.track === 'output' ? 'border-indigo-500/50' : 'border-edge'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => playTrack(lane.track)}
                      className="w-[30px] h-[30px] rounded-full border border-slate-700 bg-slate-950/60 text-slate-100 flex items-center justify-center shrink-0 cursor-default"
                      aria-label={`${playingTrack === lane.track ? 'Stop' : 'Play'} ${lane.title.toLowerCase()}`}
                    >
                      {playingTrack === lane.track ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-px" />}
                    </button>
                    <span className="w-[4.5rem] shrink-0">
                      <span className="block text-[12.5px] font-semibold text-slate-100">{lane.title}</span>
                      <span className="block text-[11px] text-slate-400 truncate">{lane.sub}</span>
                    </span>
                    <div className="flex-1 min-w-0 h-[30px]">
                      {lane.buffer && <MiniWaveform buffer={lane.buffer} className={lane.color} />}
                    </div>
                  </div>
                ))}

                <span className="mt-1 text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Use it</span>
                <div className="flex flex-col gap-2">
                  {take && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!outputBlob) return;
                        take.onDone(new File([outputBlob], `Voice-over (${outputLabel || 'changed'}).${extensionOf(outputBlob)}`, { type: outputBlob.type || 'audio/wav' }));
                        onClose();
                      }}
                      className={`${actionButton} border-indigo-500/50 bg-indigo-950/30`}
                    >
                      <span className="w-[30px] h-[30px] rounded-lg bg-slate-950/60 border border-edge text-indigo-300 flex items-center justify-center shrink-0">
                        <Mic className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-100">Put it in Video edit</span>
                        <span className="block text-[11.5px] text-slate-400">In place of the recording, where it was said</span>
                      </span>
                    </button>
                  )}
                  {!take && onSetDubbedMaster && (
                    <button type="button" onClick={handleSetMasterDub} className={`${actionButton} border-indigo-500/50 bg-indigo-950/30`}>
                      <span className="w-[30px] h-[30px] rounded-lg bg-slate-950/60 border border-edge text-indigo-300 flex items-center justify-center shrink-0">
                        <Film className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-100">Replace the dub</span>
                        <span className="block text-[11.5px] text-slate-400">Becomes the finished audio in the Dub step</span>
                      </span>
                    </button>
                  )}
                  {!take && !inputIsProjectDub && (
                    <button type="button" onClick={handleApplyToProject} className={actionButton}>
                      <span className="w-[30px] h-[30px] rounded-lg bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center shrink-0">
                        <RefreshCw className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-100">Use as the source audio</span>
                        <span className="block text-[11.5px] text-slate-400">Replaces the project's audio with this</span>
                      </span>
                    </button>
                  )}
                  <button type="button" onClick={handleDownloadOutput} className={actionButton}>
                    <span className="w-[30px] h-[30px] rounded-lg bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-slate-100">Download .wav</span>
                      <span className="block text-[11.5px] text-slate-400 font-mono">
                        {outputBuffer ? `${formatLength(outputBuffer.duration)} · ${(outputBuffer.sampleRate / 1000).toFixed(1)} kHz` : 'Audio file'}
                      </span>
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 min-h-[13.75rem] flex flex-col items-center justify-center gap-2.5 p-6 text-center rounded-xl border-[1.5px] border-dashed border-slate-700 text-[12.5px] text-slate-500">
                <span className="w-10 h-10 rounded-[11px] bg-slate-900 border border-edge text-slate-400 flex items-center justify-center">
                  <AudioWaveform className="w-5 h-5" />
                </span>
                <span className="max-w-[16rem]">Your result appears here, next to the original, so you can compare before using it.</span>
              </div>
            )}
          </aside>
        </div>
      </ToolWindow>

      {/* The full voice library, to pick who to change into */}
      {isPickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a voice to change into"
          onClick={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setIsPickerOpen(false);
          }}
          onKeyDown={(e) => e.key === 'Escape' && setIsPickerOpen(false)}
        >
          <PageScrollLock />
          <div className="w-full max-w-5xl flex flex-col gap-3">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setIsPickerOpen(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-default"
              >
                <X className="w-3.5 h-3.5" /> Done
              </button>
            </div>
            <VoiceSelectorCard
              elVoiceId={pickerFor ? speakerVoices[pickerFor] ?? '' : targetVoiceId}
              onElVoiceIdChange={(id) => (pickerFor ? setSpeakerVoices((prev) => ({ ...prev, [pickerFor]: id })) : setTargetVoiceId(id))}
              availableVoices={stsVoices}
              shortlist
              layout="list"
              pinnedVoiceIds={[targetVoiceId, ...Object.values(speakerVoices).filter((id) => id !== KEEP)]}
              targetLanguage={targetLanguage}
              className="h-[78vh]"
            />
          </div>
        </div>
      )}
    </>
  );
};

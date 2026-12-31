import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioWaveform } from 'lucide-react';
import { speechToSpeech, type Voice } from '../services/elevenLabsService';
import { isCartesiaVoice } from '../services/cartesiaService';
import { decodeAudioBlobUrl } from '../services/audioService';
import { reportError } from '../services/errorPopup';
import { useFavoriteVoices } from '../services/favoriteVoicesService';
import { SPEAKER_COLORS } from '../services/speakers';
import {
  samplesToWav,
  speakersOf,
  VOICE_CHANGER_MODELS,
  voiceChangeCredits,
  withEffect,
  type LineProgress,
  type SpeakerVoices,
  type VoiceChangeSettings,
  type VoiceLine,
} from '../services/voiceChangeService';
import { effectLabel, type VoiceEffect } from '../services/voiceEffects';
import { CastWindow } from './CastWindow';
import { Select, type SelectOption } from './Select';
import { StableLabel } from './StableLabel';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { POPULAR_ELEVENLABS_VOICES, readRecentVoices, rememberVoice } from './VoiceSelectorCard';
import { CloneWindow } from './voiceChanger/CloneWindow';
import { clock, LinesView } from './voiceChanger/LinesView';
import { extensionOf, monoOf, RecordingView, type Recording } from './voiceChanger/RecordingView';
import { changeSettings, useSoundSettings } from './voiceChanger/settings';
import { EffectList, SoundPanel } from './voiceChanger/SoundPanel';
import type { Which } from './voiceChanger/player';

/**
 * The voice changer (Mock A of docs/voice-changer-mocks.html): every line of
 * the dub with its words, each speaker's new voice at the left, the picked
 * lines changed where they are, and any line heard before and after. A
 * recording, or a dub without synced lines, is changed whole.
 */

/** Formats a whole sound is asked for in, best first: a plan that refuses one gives the next. */
const FORMATS = ['wav_48000', 'mp3_44100_192', 'mp3_44100_128'];
const KEEP = '';
const ALL_VOICES = 'all-voices';
const NEW_VOICE = 'new-voice';
/** Voices listed under a speaker besides the chosen one; all of them are a click away. */
const LISTED = 8;

/** Lines of the synced dub, and where their samples are. */
export interface DubLines {
  projectId: string;
  lines: VoiceLine[];
  /** The voice each speaker reads the dub in. */
  dubVoices: Record<string, string>;
  bankBlob: Blob;
  sampleRate: number;
  float: boolean;
}

interface VoiceChangerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The project's finished dub, changed whole when it has no synced lines. */
  dubbedAudioFile?: File | null;
  dubLines?: DubLines | null;
  onChangeLines: (
    what: { voices: SpeakerVoices; settings: VoiceChangeSettings } | { effect: VoiceEffect },
    run: { keys: string[]; onLine: (key: string, progress: LineProgress) => void; signal: AbortSignal }
  ) => Promise<{ changed: number; error: string | null }>;
  onLinesBack: (keys: string[]) => void;
  onKeepLines: (keys: string[]) => void;
  /** The whole dub in the other voice takes its place. */
  onReplaceDub?: (blob: Blob, buffer: AudioBuffer) => void;
  /** A changed recording becomes a project of its own. */
  onNewProject: (file: File, buffer: AudioBuffer) => Promise<void> | void;
  /** The original, offered as a sample for a new voice. */
  originalAudioFile?: File | null;
  originalAudioSeconds?: number | null;
  availableVoices: Voice[];
  /** The voice a dub without speakers is read in. */
  dubVoiceId: string;
  elApiKey: string;
  onRefreshVoices?: () => Promise<void>;
  targetLanguage?: string;
  cartesiaAvailable?: boolean;
  /** A recording from Video edit to work on, and who takes it back in the other voice. */
  take?: { file: File; onDone: (file: File) => void } | null;
}

export const VoiceChangerModal: React.FC<VoiceChangerModalProps> = (props) => {
  // Kept while the window is closed: a changed recording is paid for.
  const [own, setOwn] = useState<Recording | null>(null);
  return props.isOpen ? <VoiceChangerWindow key={props.take ? 'take' : props.dubLines?.projectId ?? 'dub'} {...props} own={own} onOwn={setOwn} /> : null;
};

const shortName = (name?: string) => (name || '').trim().split(/\s+[-–—|]\s+/)[0];

const VoiceChangerWindow: React.FC<VoiceChangerModalProps & { own: Recording | null; onOwn: React.Dispatch<React.SetStateAction<Recording | null>> }> = ({
  onClose,
  dubbedAudioFile = null,
  dubLines = null,
  onChangeLines,
  onLinesBack,
  onKeepLines,
  onReplaceDub,
  onNewProject,
  originalAudioFile = null,
  originalAudioSeconds = null,
  availableVoices,
  dubVoiceId,
  elApiKey,
  onRefreshVoices,
  targetLanguage = 'Hindi',
  cartesiaAvailable = false,
  take = null,
  own,
  onOwn,
}) => {
  const lines = dubLines?.lines ?? [];
  const hasDub = lines.length > 0 || Boolean(dubbedAudioFile);
  const [source, setSource] = useState<'dub' | 'recording'>(take || !hasDub ? 'recording' : 'dub');
  const byLine = source === 'dub' && lines.length > 0;
  const [kind, setKind] = useState<'voice' | 'effect'>('voice');
  const [sound, setSound] = useSoundSettings();

  /* ---------- Voices ---------- */

  // Cartesia retired its voice changer: only ElevenLabs voices can be changed into.
  const voices = useMemo(() => availableVoices.filter((v) => !isCartesiaVoice(v.voice_id)), [availableVoices]);
  const { favorites } = useFavoriteVoices();
  const voiceName = useCallback(
    (id: string) => shortName(availableVoices.find((v) => v.voice_id === id)?.name || POPULAR_ELEVENLABS_VOICES.find((v) => v.id === id)?.name) || 'Chosen voice',
    [availableVoices]
  );
  const speakers = useMemo(() => speakersOf(lines), [lines]);
  const colorOf = useCallback((speaker: string) => SPEAKER_COLORS[Math.max(0, speakers.findIndex((s) => s.name === speaker)) % SPEAKER_COLORS.length], [speakers]);
  /** The voice most of a speaker's lines are in already, when they were changed before. */
  const [into, setInto] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const { name } of speakers) {
      const counts = new Map<string, number>();
      for (const line of lines) if (line.speaker === name && line.voice?.id) counts.set(line.voice.id, (counts.get(line.voice.id) ?? 0) + 1);
      const most = [...counts].sort((a, b) => b[1] - a[1])[0];
      if (most) out[name] = most[0];
    }
    return out;
  });
  /** For a sound changed whole. */
  const [wholeInto, setWholeInto] = useState(KEEP);
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const [cloningFor, setCloningFor] = useState<string | null>(null);
  /** '' is the whole sound; the others are speakers. */
  const chooseVoice = (speaker: string, id: string) => {
    if (id) rememberVoice(id);
    if (!speaker) return setWholeInto(id);
    setInto((now) => ({ ...now, [speaker]: id }));
    const theirs = lines.filter((line) => line.speaker === speaker);
    setPicked((now) => {
      const next = new Set(now);
      for (const line of theirs) {
        if (id && line.voice?.id !== id) next.add(line.key);
        else next.delete(line.key);
      }
      return next;
    });
  };

  const voiceSelect = (speaker: string) => {
    const value = speaker ? into[speaker] ?? KEEP : wholeInto;
    const now = speaker ? dubLines?.dubVoices[speaker] : source === 'dub' ? dubVoiceId : undefined;
    const ids = [...new Set([value, ...favorites.map((f) => f.id), ...readRecentVoices()])].filter((id) => id && !isCartesiaVoice(id) && (id === value || voices.some((v) => v.voice_id === id))).slice(0, LISTED);
    const options: SelectOption[] = [
      { value: KEEP, label: speaker ? 'Keep as is' : 'Pick a voice' },
      ...ids.map((id) => ({ value: id, label: voiceName(id), ...(id === now && { hint: "The dub's voice now", disabled: true }) })),
      { value: ALL_VOICES, label: 'All voices…' },
      { value: NEW_VOICE, label: 'New voice from a recording…' },
    ];
    return (
      <Select
        ariaLabel={speaker ? `Change ${speaker} into` : 'Change into'}
        value={value}
        disabled={running}
        searchable={false}
        menuWidth={280}
        className="w-full"
        options={options}
        onChange={(id) => (id === ALL_VOICES ? setPickingFor(speaker) : id === NEW_VOICE ? setCloningFor(speaker) : chooseVoice(speaker, id))}
      />
    );
  };

  /* ---------- Lines ---------- */

  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [current, setCurrent] = useState<string | null>(lines[0]?.key ?? null);
  const [which, setWhich] = useState<Which>('before');
  const [progress, setProgress] = useState<Record<string, LineProgress>>({});
  const [runKeys, setRunKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const running = busy !== null;
  // Closing stops the run; what is finished is kept.
  useEffect(() => () => controller.current?.abort(), []);

  const canChange = useCallback((line: VoiceLine) => kind === 'effect' || Boolean(into[line.speaker]), [kind, into]);
  const toChange = lines.filter((line) => picked.has(line.key) && canChange(line));
  const currentLine = lines.find((line) => line.key === current) ?? null;

  const run = async (keys: string[]) => {
    if (running || keys.length === 0) return;
    const chosen = lines.filter((line) => keys.includes(line.key));
    const settings = changeSettings(sound);
    const own: SpeakerVoices = {};
    for (const line of chosen) {
      // Again, on a line whose speaker has no voice picked now: the voice it was changed into.
      const id = into[line.speaker] || line.voice?.id;
      if (id) own[line.speaker] = { voiceId: id, name: line.voice?.id === id && !into[line.speaker] ? line.voice.name : voiceName(id) };
    }
    const effect = kind === 'effect' || chosen.every((line) => !own[line.speaker]) ? sound.effect : null;
    const stop = new AbortController();
    controller.current = stop;
    setRunKeys(keys);
    setBusy('lines');
    setProgress(Object.fromEntries(keys.map((key) => [key, { state: 'waiting' as const }])));
    const failed = new Set<string>();
    try {
      const { error } = await onChangeLines(effect ? { effect } : { voices: own, settings }, {
        keys,
        signal: stop.signal,
        onLine: (key, now) => {
          if (now.state === 'error') failed.add(key);
          setProgress((all) => ({ ...all, [key]: now }));
        },
      });
      if (error && !stop.signal.aborted) reportError(new Error(error), { title: failed.size === 1 ? 'One line was not changed' : 'Some lines were not changed', safe: 'Those keep their old voice; the others are in the dub.' });
    } catch (err) {
      if (!stop.signal.aborted) reportError(err, { title: 'The lines could not be changed', safe: 'Lines that were not changed keep their old voice.' });
    } finally {
      if (controller.current === stop) controller.current = null;
      // Those that went wrong say why until the next run; the rest are what the dub has.
      setProgress((all) => Object.fromEntries(Object.entries(all).filter(([, now]) => now.state === 'error' || now.state === 'silent')));
      setBusy(null);
      setRunKeys([]);
    }
  };
  /* A run over: its finished lines are no longer picked, and one of them is ready to hear changed. */
  const last = useRef<{ keys: string[]; before: Map<string, VoiceLine['after']> } | null>(null);
  const startRun = (keys: string[]) => {
    last.current = { keys, before: new Map(lines.map((line) => [line.key, line.after])) };
    void run(keys);
  };
  useEffect(() => {
    const was = last.current;
    if (running || !was) return;
    const made = lines.filter((line) => was.keys.includes(line.key) && line.after && line.after.id !== was.before.get(line.key)?.id);
    if (made.length === 0) return;
    last.current = null;
    setPicked((now) => new Set([...now].filter((key) => !made.some((line) => line.key === key))));
    const show = made.length === 1 ? made[0] : made.find((line) => line.check) ?? made.find((line) => line.key === current) ?? made[0];
    setCurrent(show.key);
    setWhich('after');
  }, [lines, running, current]);

  const doneCount = runKeys.filter((key) => !['waiting', 'changing'].includes(progress[key]?.state ?? 'waiting')).length;

  /* ---------- A sound changed whole ---------- */

  const [taken, setTaken] = useState<Recording | null>(() => (take ? { file: take.file, result: null } : null));
  const [dubWhole, setDubWhole] = useState<Recording | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  // The dub as it is now; what an earlier one was changed into goes with it.
  const wholeDub = dubbedAudioFile ? (dubWhole?.file === dubbedAudioFile ? dubWhole : { file: dubbedAudioFile, result: null }) : null;
  const wholeDubNow = useRef(wholeDub);
  if (wholeDubNow.current?.file !== wholeDub?.file || wholeDubNow.current?.result !== wholeDub?.result) wholeDubNow.current = wholeDub;
  const recording = source === 'dub' ? wholeDubNow.current : take ? taken : own;
  const setRecording = source === 'dub' ? setDubWhole : take ? setTaken : onOwn;

  const runWhole = async () => {
    if (running || !recording) return;
    const { file } = recording;
    const stop = new AbortController();
    controller.current = stop;
    const label = kind === 'effect' ? effectLabel(sound.effect) : voiceName(wholeInto);
    setBusy(kind === 'effect' ? `Putting ${label} on…` : `Changing into ${label}…`);
    try {
      let blob: Blob | null = null;
      if (kind === 'effect') {
        const { samples, rate } = await monoOf(file);
        blob = samplesToWav(await withEffect(samples, rate, sound.effect, stop.signal), rate, false);
      } else {
        const { modelId, voiceSettings, removeBackgroundNoise, seed, controls } = changeSettings(sound);
        for (const [n, outputFormat] of FORMATS.entries()) {
          try {
            blob = await speechToSpeech(elApiKey, wholeInto, file, modelId, voiceSettings, removeBackgroundNoise, { outputFormat, seed, controls, signal: stop.signal });
            break;
          } catch (err: any) {
            if (err?.code !== 'output_format_not_allowed' || n === FORMATS.length - 1) throw err;
          }
        }
      }
      if (!blob || stop.signal.aborted) return;
      const made = blob;
      setRecording((now) => (source === 'dub' || now?.file === file ? { file, result: { blob: made, label } } : now));
    } catch (err) {
      if (!stop.signal.aborted) reportError(err, { title: kind === 'effect' ? 'The effect could not be put on' : 'The voice could not be changed', safe: 'What you had is unchanged.' });
    } finally {
      if (controller.current === stop) controller.current = null;
      setBusy(null);
    }
  };

  const resultFile = () => {
    const result = recording?.result;
    if (!recording || !result) return null;
    return new File([result.blob], `${recording.file.name.replace(/\.[^.]+$/, '')} (${result.label}).${extensionOf(result.blob)}`, { type: result.blob.type || 'audio/wav' });
  };
  const download = () => {
    const file = resultFile();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const withResult = async (use: (file: File, buffer: AudioBuffer) => Promise<void> | void) => {
    const file = resultFile();
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      await use(file, await decodeAudioBlobUrl(url));
      onClose();
    } catch (err) {
      reportError(err, { title: 'It could not be used', safe: 'The changed sound is still here to download.' });
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  /* ---------- The window ---------- */

  const childOpen = pickingFor !== null || cloningFor !== null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A run, or a recording, is not ended by a stray key.
      if (e.key === 'Escape' && !e.defaultPrevented && !childOpen && !running && !isRecording && document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"]').length <= 1) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, childOpen, running, isRecording]);

  const seg = (on: boolean) => `h-[26px] px-3 rounded-md text-[12px] whitespace-nowrap cursor-default disabled:opacity-45 ${on ? 'bg-slate-800 text-slate-100 font-semibold' : 'text-slate-400 enabled:hover:text-slate-100'}`;
  const sum = toChange.reduce((total, line) => total + line.sent, 0);
  const secondsToPay = byLine ? sum : seconds;
  const cost = kind === 'effect' ? 'free' : `about ${voiceChangeCredits(secondsToPay ?? 0).toLocaleString()} credits`;
  const result = recording?.result;

  const footer = byLine ? (
    <>
      <span className="flex-1 min-w-0 text-[12.5px] text-slate-400" role="status">
        {running ? (
          <span className="flex items-center gap-3">
            <span className="tabular-nums whitespace-nowrap">
              <b className="font-semibold text-slate-100">
                {doneCount} of {runKeys.length}
              </b>{' '}
              {doneCount === runKeys.length ? 'changed, going into the dub…' : 'changed'}
            </span>
            <span className="h-1 w-52 rounded-full bg-slate-700 overflow-hidden">
              <span className="block h-full bg-indigo-300 transition-[width]" style={{ width: `${(doneCount / Math.max(1, runKeys.length)) * 100}%` }} />
            </span>
          </span>
        ) : toChange.length > 0 ? (
          <>
            <b className="font-semibold text-slate-100">
              {toChange.length} line{toChange.length === 1 ? '' : 's'}
            </b>
            , {clock(sum)} of speech, {cost}
          </>
        ) : kind === 'voice' && !Object.values(into).some(Boolean) ? (
          'Pick a voice for a speaker'
        ) : (
          'No lines picked'
        )}
      </span>
      {currentLine && (
        <button
          type="button"
          onClick={() => startRun([currentLine.key])}
          disabled={running || !canChange(currentLine)}
          title={canChange(currentLine) ? 'Only this line, to hear it before the rest' : `Pick a voice for ${currentLine.speaker} first`}
          className={toolSecondaryButton}
        >
          {currentLine.after ? `Line ${currentLine.number} again` : `Try line ${currentLine.number}`}
        </button>
      )}
      {/* In one place, as wide: a run that ends by itself moves nothing under the pointer */}
      <StableLabel at={running ? 1 : 0} align="end" className="shrink-0">
        {[
          <button key="change" type="button" onClick={() => startRun(toChange.map((line) => line.key))} disabled={toChange.length === 0} className={`${toolPrimaryButton} min-w-[8.5rem] justify-center`}>
            Change {toChange.length} line{toChange.length === 1 ? '' : 's'}
          </button>,
          <button key="stop" type="button" onClick={() => controller.current?.abort()} title="Lines already changed are kept" className={`${toolSecondaryButton} min-w-[8.5rem] justify-center`}>
            Stop
          </button>,
        ]}
      </StableLabel>
    </>
  ) : (
    <>
      <span className="flex-1 min-w-0 text-[12.5px] text-slate-400">{recording && seconds !== null && !running && !result ? `${clock(seconds)} of sound, ${cost}` : ''}</span>
      {running ? (
        <button type="button" onClick={() => controller.current?.abort()} className={toolSecondaryButton}>
          Stop
        </button>
      ) : (
        <>
          {result && (
            <button type="button" onClick={download} className={toolSecondaryButton}>
              Download
            </button>
          )}
          {result && source === 'recording' && !take && (
            <button type="button" onClick={() => void withResult(onNewProject)} title="Opens it as a new project, beside the others" className={toolSecondaryButton}>
              New project with it
            </button>
          )}
          <button
            type="button"
            onClick={() => void runWhole()}
            disabled={!recording || seconds === null || isRecording || (kind === 'voice' && !wholeInto)}
            className={result && (take || source === 'dub') ? toolSecondaryButton : toolPrimaryButton}
          >
            {result ? 'Change again' : kind === 'effect' ? `Put ${effectLabel(sound.effect)} on` : 'Change voice'}
          </button>
          {result && take && (
            <button
              type="button"
              onClick={() => {
                const file = resultFile();
                if (!file) return;
                take.onDone(file);
                onClose();
              }}
              className={toolPrimaryButton}
            >
              Put it in Video edit
            </button>
          )}
          {result && source === 'dub' && onReplaceDub && (
            <button type="button" onClick={() => void withResult((file, buffer) => onReplaceDub(result.blob, buffer))} className={toolPrimaryButton}>
              Replace the dub
            </button>
          )}
        </>
      )}
    </>
  );

  return (
    <>
      <ToolWindow
        onClose={onClose}
        title="Voice changer"
        icon={AudioWaveform}
        tone="slate"
        titleId="voice-changer-title"
        widthClassName="max-w-[102rem]"
        heightClassName="h-full"
        bodyScrolls={false}
        // A click beside the window never ends a run, or a recording.
        closeOnBackdrop={!running && !isRecording}
        headerExtra={
          <>
            {!take && (
              <div role="radiogroup" aria-label="What to change" className="flex p-0.5 gap-0.5 rounded-lg bg-slate-950 border border-edge">
                <button type="button" role="radio" aria-checked={source === 'dub'} disabled={!hasDub || running || isRecording} title={hasDub ? undefined : 'This project has no dub yet'} onClick={() => setSource('dub')} className={seg(source === 'dub')}>
                  This dub
                </button>
                <button type="button" role="radio" aria-checked={source === 'recording'} disabled={running || isRecording} onClick={() => setSource('recording')} className={seg(source === 'recording')}>
                  A recording
                </button>
              </div>
            )}
            {kind === 'voice' && (
              <Select ariaLabel="Model" size="sm" value={sound.model} onChange={(model) => setSound({ model })} disabled={running} className="w-[13.5rem]" options={VOICE_CHANGER_MODELS.map((m) => ({ value: m.id, label: m.label, hint: m.hint }))} />
            )}
          </>
        }
        footer={footer}
      >
        <div className="flex-1 min-h-0 grid grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[18.25rem_minmax(0,1fr)]">
          <aside className="border-r border-edge p-3.5 overflow-y-auto [scrollbar-width:thin] flex flex-col gap-4">
            <div role="radiogroup" aria-label="Change into" className="grid grid-cols-2 p-0.5 gap-0.5 rounded-lg bg-slate-950 border border-edge">
              {(['voice', 'effect'] as const).map((id) => (
                <button key={id} type="button" role="radio" aria-checked={kind === id} disabled={running} onClick={() => setKind(id)} className={seg(kind === id)}>
                  {id === 'voice' ? 'Voice' : 'Effect'}
                </button>
              ))}
            </div>
            {kind === 'effect' ? (
              <EffectList sound={sound} onChange={setSound} disabled={running} />
            ) : (
              <>
                {byLine ? (
                  <section aria-label="Speakers" className="flex flex-col gap-2">
                    {speakers.map((speaker) => (
                      <div key={speaker.name} className="p-2.5 rounded-[10px] bg-slate-950/60 border border-edge flex flex-col gap-2">
                        <span className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
                          <span className="w-[9px] h-[9px] rounded-full shrink-0" style={{ background: colorOf(speaker.name) }} />
                          <span className="truncate">{speaker.name}</span>
                          <span className="ml-auto pl-2 text-[12px] font-normal text-slate-500 whitespace-nowrap">
                            {speaker.lines} line{speaker.lines === 1 ? '' : 's'}
                          </span>
                        </span>
                        {voiceSelect(speaker.name)}
                      </div>
                    ))}
                  </section>
                ) : (
                  <section aria-label="Change into" className="flex flex-col gap-2">
                    {voiceSelect('')}
                  </section>
                )}
                <SoundPanel sound={sound} onChange={setSound} disabled={running} />
              </>
            )}
          </aside>
          {byLine && dubLines ? (
            <LinesView
              lines={lines}
              colorOf={colorOf}
              dubVoiceName={(speaker) => voiceName(dubLines.dubVoices[speaker] ?? dubVoiceId)}
              progress={progress}
              running={running}
              picked={picked}
              onPick={(keys, on) =>
                setPicked((now) => {
                  const next = new Set(now);
                  for (const key of keys) {
                    if (on) next.add(key);
                    else next.delete(key);
                  }
                  return next;
                })
              }
              canChange={canChange}
              current={current}
              onCurrent={setCurrent}
              which={which}
              onWhich={setWhich}
              onAgain={(key) => startRun([key])}
              onBack={(key) => {
                onLinesBack([key]);
                setWhich('before');
              }}
              onKeep={(key) => onKeepLines([key])}
              bankBlob={dubLines.bankBlob}
              sampleRate={dubLines.sampleRate}
              float={dubLines.float}
            />
          ) : (
            <RecordingView
              key={source}
              recording={recording}
              onFile={source === 'recording' ? (file) => setRecording(file ? { file, result: null } : null) : undefined}
              onSeconds={setSeconds}
              onRecording={setIsRecording}
              busy={busy}
            />
          )}
        </div>
      </ToolWindow>

      <CastWindow
        open={pickingFor !== null}
        title="Change into"
        onClose={() => setPickingFor(null)}
        speakers={
          byLine
            ? speakers.map((speaker) => {
                const id = into[speaker.name];
                return {
                  name: speaker.name,
                  label: speaker.name,
                  color: colorOf(speaker.name),
                  share: null,
                  who: `${speaker.lines} line${speaker.lines === 1 ? '' : 's'}`,
                  voiceId: id || null,
                  note: 'Kept as is',
                  onLikeLead: id ? () => chooseVoice(speaker.name, KEEP) : undefined,
                };
              })
            : [{ name: '', label: 'Change into', color: SPEAKER_COLORS[0], share: null, who: '', voiceId: wholeInto || null }]
        }
        startWith={pickingFor ?? ''}
        onPick={chooseVoice}
        voices={voices}
        loading={availableVoices.length === 0}
        dubLanguage={targetLanguage}
        // Cartesia retired its voice changer.
        engine="elevenlabs"
      />
      <CloneWindow
        open={cloningFor !== null}
        onClose={() => setCloningFor(null)}
        elApiKey={elApiKey}
        cartesiaAvailable={cartesiaAvailable}
        targetLanguage={targetLanguage}
        originalFile={originalAudioFile}
        originalSeconds={originalAudioSeconds}
        onRefreshVoices={onRefreshVoices}
        onMade={(id) => chooseVoice(cloningFor ?? '', id)}
      />
    </>
  );
};

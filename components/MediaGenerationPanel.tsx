import React, { useEffect, useId, useRef, useState } from 'react';
import { Download, LoaderCircle, Sparkles } from 'lucide-react';
import { DhvaniApiError } from '../services/apiClient';
import {
  downloadMediaVideo,
  generateMediaImage,
  getMediaGenerationSettings,
  getMediaVideo,
  saveMediaGenerationSettings,
  startMediaVideo,
  testVideoGenerationSettings,
  type GenerationKind,
  type GenerationProfile,
  type MediaGenerationSettings,
} from '../services/mediaGeneration';
import { saveFileAs } from '../services/saveFile';
import { toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';

const modelFields = [
  ['imageModel', 'Image'],
  ['videoModel', 'Video'],
  ['animationModel', 'Animation'],
] as const;

const fieldClass = 'w-full min-w-0 rounded-lg border border-edge bg-slate-950/50 px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400 disabled:opacity-60';
const labelClass = 'grid gap-1.5 text-[12px] text-slate-300';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The request failed.';

type Result = { file: File; url: string; kind: GenerationKind };
type TimelineTarget = {
  check: () => void;
  place: (file: File, hasAudio: boolean, signal: AbortSignal) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
};

export const MediaGenerationPanel = ({ profile, translationUrl, timeline }: {
  profile: GenerationProfile;
  translationUrl?: string | null;
  timeline?: TimelineTarget;
}) => {
  const videoProfile = profile === 'video';
  const profileName = videoProfile ? 'Video' : 'Image';
  const [saved, setSaved] = useState<MediaGenerationSettings | null>(null);
  const [draft, setDraft] = useState({ url: '', imageModel: '', videoModel: '', animationModel: '' });
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testNotice, setTestNotice] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [showGateway, setShowGateway] = useState(false);
  const [kind, setKind] = useState<GenerationKind>(profile);
  const [clipSeconds, setClipSeconds] = useState('4');
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState<File | null>(null);
  const [referenceError, setReferenceError] = useState('');
  const [progress, setProgress] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [pendingJob, setPendingJob] = useState<{ id: string; kind: 'video' | 'animation' } | null>(null);
  const [running, setRunning] = useState(false);
  const generation = useRef<AbortController | null>(null);
  const connectionTest = useRef<AbortController | null>(null);
  const keyId = useId();
  const editingDisabled = saving || testing;

  const applySaved = ({ hasKey, ...settings }: MediaGenerationSettings) => {
    setSaved({ ...settings, hasKey });
    setDraft({ url: settings.url, imageModel: settings.imageModel || '', videoModel: settings.videoModel || '', animationModel: settings.animationModel || '' });
    setKey('');
    setShowKey(false);
    setClearKey(false);
  };

  useEffect(() => {
    const controller = new AbortController();
    getMediaGenerationSettings(profile, controller.signal).then(applySaved, (error) => {
      if (!controller.signal.aborted) setSettingsError(errorMessage(error));
    });
    return () => controller.abort();
  }, [loadAttempt, profile]);

  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => () => connectionTest.current?.abort(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const changed = saved && (
    Object.entries(draft).some(([field, value]) => value !== (saved[field as keyof typeof draft] ?? '')) || Boolean(key.trim()) || clearKey
  );
  const activeModel = kind === 'image' ? saved?.imageModel : kind === 'video' ? saved?.videoModel : saved?.animationModel || saved?.videoModel;
  const ready = Boolean(saved?.url && activeModel);
  const imageClip = timeline && kind === 'image';
  const seconds = Number(clipSeconds);
  const invalidDuration = Boolean(imageClip && !(seconds >= 0.5 && seconds <= 30));
  const requestPath = URL.canParse(draft.url) ? new URL(draft.url).pathname.replace(/\/+$/, '').replace(/\/videos$/i, '') : '';

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!changed || editingDisabled) return;
    setSaving(true);
    setSettingsError('');
    setSaveNotice('');
    try {
      applySaved(await saveMediaGenerationSettings(profile, draft, clearKey ? null : key));
      setSaveNotice(`${profileName} settings saved.`);
    } catch (error) {
      setSettingsError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    if (editingDisabled || !draft.url.trim()) return;
    const controller = new AbortController();
    connectionTest.current = controller;
    setTesting(true);
    setSettingsError('');
    setSaveNotice('');
    setTestNotice('');
    try {
      const check = await testVideoGenerationSettings(draft, clearKey ? null : key, controller.signal);
      const missing = [
        check.videoModelListed === false ? draft.videoModel.trim() : '',
        check.animationModelListed === false ? draft.animationModel.trim() : '',
      ].filter(Boolean);
      setTestNotice(missing.length
        ? `Gateway reached. Model list is missing ${missing.join(' and ')}.`
        : `Gateway reached. It lists ${check.modelsFound} ${check.modelsFound === 1 ? 'model' : 'models'} available to this key.`);
    } catch (error) {
      if (!controller.signal.aborted) setSettingsError(errorMessage(error));
    } finally {
      connectionTest.current = null;
      setTesting(false);
    }
  };

  const run = async (retryPlacement: Result | null = null) => {
    if (generation.current || (!retryPlacement && !pendingJob && (!prompt.trim() || changed || !ready || invalidDuration))) return;
    try {
      timeline?.check();
    } catch (error) {
      setGenerationError(errorMessage(error));
      return;
    }
    const controller = new AbortController();
    generation.current = controller;
    const { signal } = controller;
    const resultKind = pendingJob?.kind ?? kind;
    setRunning(true);
    timeline?.onBusyChange(true);
    setGenerationError('');
    if (!retryPlacement && timeline) setResult(null);
    let generated: File | null = null;
    try {
      if (timeline && retryPlacement) {
        setProgress('Adding the clip to V2…');
        await timeline.place(retryPlacement.file, videoProfile, signal);
        return;
      }
      setProgress(pendingJob ? 'Checking the video job…' : `Generating ${kind === 'image' ? 'an image' : kind === 'video' ? 'a video' : 'an animation'}…`);
      let blob: Blob;
      if (resultKind === 'image') {
        blob = await generateMediaImage(prompt.trim(), signal, imageClip ? seconds : undefined);
      } else {
        let job = pendingJob
          ? await getMediaVideo(pendingJob.id, signal)
          : await startMediaVideo(resultKind, prompt.trim(), reference, signal);
        setPendingJob({ id: job.id, kind: resultKind });
        const deadline = Date.now() + 10 * 60_000;
        while (job.status === 'queued' || job.status === 'in_progress') {
          if (Date.now() >= deadline) throw new Error('The gateway is still working. Check the video job again to continue.');
          setProgress(job.status === 'queued' ? 'Queued at the media gateway…' : `Rendering video${job.progress === null ? '…' : ` · ${Math.round(job.progress)}%`}`);
          await new Promise((resolve) => window.setTimeout(resolve, 5000));
          signal.throwIfAborted();
          job = await getMediaVideo(job.id, signal);
        }
        if (job.status === 'failed') {
          setPendingJob(null);
          throw new Error(job.error || 'The gateway could not generate the video.');
        }
        setProgress('Downloading the video…');
        blob = await downloadMediaVideo(job.id, signal);
        setPendingJob(null);
      }
      signal.throwIfAborted();
      const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
      generated = new File([blob], `generated-${resultKind}.${extension}`, { type: blob.type });
      if (timeline) {
        setProgress('Adding the clip to V2…');
        await timeline.place(generated, resultKind !== 'image', signal);
      } else {
        setResult({ file: generated, url: URL.createObjectURL(generated), kind: resultKind });
      }
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof DhvaniApiError && error.code === 'media_job_missing') setPendingJob(null);
        if (generated) setResult({ file: generated, url: URL.createObjectURL(generated), kind: resultKind });
        setGenerationError(errorMessage(error));
      }
    } finally {
      generation.current = null;
      if (!signal.aborted) {
        setProgress('');
        setRunning(false);
        timeline?.onBusyChange(false);
      }
    }
  };

  const download = async () => {
    if (!result) return;
    const { file } = result;
    try {
      await saveFileAs(file, file.name, {
        description: timeline ? 'Generated clip' : `Generated ${result.kind}`, mime: file.type, extension: file.name.slice(file.name.lastIndexOf('.')),
      });
    } catch (error) {
      setGenerationError(errorMessage(error));
    }
  };

  if (!saved) return <div className="p-5 text-[13px] text-slate-400">
    {settingsError ? <>
      <p role="alert" className="mb-3 text-rose-300">{settingsError}</p>
      <button type="button" className={toolSecondaryButton} onClick={() => { setSettingsError(''); setLoadAttempt((attempt) => attempt + 1); }}>Reload settings</button>
    </> : <p role="status">Loading {profile} settings…</p>}
  </div>;

  return (
    <div className={`grid gap-5 p-5 ${timeline ? '' : '@3xl:grid-cols-2'}`}>
      {timeline && ready && <button type="button" className={`${toolTextButton} h-auto justify-self-end`} aria-expanded={showGateway} onClick={() => setShowGateway(!showGateway)}>
        {showGateway ? 'Hide gateway settings' : 'Gateway settings'}
      </button>}
      {(!timeline || showGateway || !ready) && <form onSubmit={save} onChange={() => { setTestNotice(''); setSettingsError(''); }} className="grid content-start gap-3 rounded-xl border border-edge p-4">
        <h3 className="text-[14px] font-semibold">{profileName} gateway</h3>
        <label className={labelClass}>{profileName} server address
          <input className={`${fieldClass} font-mono`} value={draft.url} maxLength={2048} disabled={editingDisabled} placeholder="https://gateway.example.com/v1"
            onChange={(event) => setDraft({ ...draft, url: event.target.value })} />
        </label>
        {translationUrl && translationUrl !== draft.url && (
          <button type="button" className={`${toolTextButton} h-auto justify-self-start text-indigo-300`} disabled={editingDisabled}
            onClick={() => { setDraft({ ...draft, url: translationUrl }); setTestNotice(''); setSettingsError(''); }}>Use translation server address</button>
        )}
        <div className={labelClass}>
          <label htmlFor={keyId}>{profileName} API key</label>
          <div className="flex gap-2">
            <input id={keyId} className={fieldClass} type={showKey ? 'text' : 'password'} autoComplete="new-password" value={key} maxLength={4096} disabled={editingDisabled || clearKey}
              placeholder={saved.hasKey ? 'Saved. Paste a new key to replace it' : `Paste your ${profile} API key`}
              onChange={(event) => setKey(event.target.value)} />
            {videoProfile && <button type="button" className={toolSecondaryButton} disabled={clearKey || !key} aria-pressed={showKey} onClick={() => setShowKey(!showKey)}>{showKey ? 'Hide' : 'Show'}</button>}
          </div>
        </div>
        {saved.hasKey && (
          <label className="flex items-center gap-2 text-[12px] text-slate-400">
            <input type="checkbox" checked={clearKey} disabled={editingDisabled} onChange={(event) => setClearKey(event.target.checked)} />Clear key saved in the app
          </label>
        )}
        {modelFields.filter(([field]) => (field === 'imageModel') !== videoProfile).map(([field, label]) => (
          <label key={field} className={labelClass}>{`${label} model ID`}
            <input className={`${fieldClass} font-mono`} value={draft[field]} maxLength={256} disabled={editingDisabled}
              placeholder={field === 'animationModel' ? 'Use the video model' : 'Model ID on your gateway'}
              onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />
          </label>
        ))}
        {videoProfile && <p className="flex flex-wrap gap-x-2 text-[12px] text-slate-400"><span>Video request</span><code className="break-all text-indigo-200">POST {requestPath}/videos</code></p>}
        <div className="flex flex-wrap items-center gap-3">
          {videoProfile && <button type="button" disabled={editingDisabled || !draft.url.trim()} onClick={() => void testConnection()} className={toolSecondaryButton}>{testing ? 'Testing…' : 'Test connection'}</button>}
          <button type="submit" disabled={!changed || editingDisabled} className={toolPrimaryButton}>{saving ? 'Saving…' : `Save ${profile} settings`}</button>
          {!changed && saveNotice && <p role="status" className="text-[12px] text-emerald-300">{saveNotice}</p>}
        </div>
        {testNotice && <p role="status" className="text-[12px] text-slate-300">{testNotice}</p>}
        {settingsError && <p role="alert" className="text-[12px] text-rose-300">{settingsError}</p>}
      </form>}

      <form onSubmit={(event) => { event.preventDefault(); void run(); }} className={`grid min-w-0 content-start gap-3 ${timeline ? '' : 'rounded-xl border border-edge p-4'}`}>
        {!timeline && <h3 className="text-[14px] font-semibold">Generate {profile}</h3>}
        {videoProfile && <label className={labelClass}>Output
          <select className={fieldClass} value={kind} disabled={running || Boolean(pendingJob)} onChange={(event) => setKind(event.target.value as GenerationKind)}>
            <option value="video">Video</option>
            <option value="animation">Animation</option>
          </select>
        </label>}
        <label className={labelClass}>Prompt
          <textarea className={`${fieldClass} min-h-24 resize-y`} value={prompt} maxLength={8000} disabled={running || Boolean(pendingJob)} onChange={(event) => setPrompt(event.target.value)} />
        </label>
        {imageClip && <label className={`${labelClass} w-40`}>Still duration (seconds)
          <input className={fieldClass} type="number" min={0.5} max={30} step={0.1} required value={clipSeconds} disabled={running} onChange={(event) => setClipSeconds(event.target.value)} />
        </label>}
        {kind !== 'image' && (
          <label className={labelClass}>Reference image (optional)
            <input className={fieldClass} type="file" accept="image/png,image/jpeg,image/webp" disabled={running || Boolean(pendingJob)}
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                const tooLarge = file !== null && file.size > 8 * 1024 * 1024;
                if (tooLarge) event.target.value = '';
                setReference(tooLarge ? null : file);
                setReferenceError(tooLarge ? 'Choose a reference image up to 8 MB.' : '');
              }} />
          </label>
        )}
        {kind !== 'image' && referenceError && <p role="alert" className="text-[12px] text-rose-300">{referenceError}</p>}
        {!pendingJob && (changed || !saved.url || !activeModel) && (
          <p className="text-[12px] text-slate-400">{changed ? 'Save the media settings to use these changes.' : 'Set a gateway address and a model for this output.'}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button className={toolPrimaryButton} type="submit" disabled={running || saving || (!pendingJob && (!prompt.trim() || Boolean(changed) || !ready || invalidDuration || (kind !== 'image' && Boolean(referenceError))))}>
            {running ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {running ? 'Working…' : pendingJob ? 'Check video job' : timeline ? 'Generate and add to V2' : 'Generate'}
          </button>
          {pendingJob && !running && <button type="button" className={toolTextButton} onClick={() => { setPendingJob(null); setGenerationError(''); }}>Dismiss job</button>}
          {progress && <p role="status" className="text-[12px] text-slate-300">{progress}</p>}
        </div>
        {generationError && <p role="alert" className="text-[12px] text-rose-300">{generationError}</p>}
        {result && (!timeline || !running) && <div className="grid min-w-0 overflow-hidden rounded-lg border border-edge bg-black/30">
          {result.file.type.startsWith('image/')
            ? <img className="max-h-60 w-full object-contain" src={result.url} alt="Generated image" />
            : <video className="max-h-60 w-full" src={result.url} controls playsInline aria-label="Generated clip" />}
          <div className="flex flex-wrap justify-end gap-3 px-3">
            {timeline && <button type="button" onClick={() => void run(result)} className={toolTextButton}>Retry adding to V2</button>}
            <button type="button" onClick={download} className={toolTextButton}><Download className="w-4 h-4" /> Save {timeline ? 'clip' : result.kind}</button>
          </div>
        </div>}
      </form>
    </div>
  );
};

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle, ArrowRight, CheckCircle2, Download, Eye, EyeOff, FileText, Film, FlaskConical, Image,
  KeyRound, LoaderCircle, Paperclip, Server, Shield, X,
} from 'lucide-react';
import { DhvaniApiError } from '../services/apiClient';
import {
  downloadMediaVideo, generateMediaImage, getMediaVideo, startMediaVideo, type GenerationKind,
} from '../services/mediaGeneration';
import { saveFileAs } from '../services/saveFile';
import { Select } from './Select';
import { agoLabel, FlowEnd, FlowLink, formatLatency, hostOf, ModelPicker, RecheckButton, StepCard } from './ApiSettingsParts';
import { toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';
import { mediaErrorMessage, type MediaGatewaySettings } from './useMediaGatewaySettings';

const fieldClass = 'w-full min-w-0 rounded-lg border bg-slate-950/50 px-3 py-2 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400 disabled:opacity-60';
const neutralField = `${fieldClass} border-edge`;
const labelClass = 'grid min-w-0 gap-1.5 text-xs text-slate-400';
const cardTitle = 'flex items-center gap-2 text-[10.5px] uppercase tracking-wider font-semibold text-slate-400';
const NO_MODELS: string[] = [];
const OUTPUT_OPTIONS = [{ value: 'video', label: 'Video' }, { value: 'animation', label: 'Animation' }];
const modelFields = {
  image: [{ id: 'imageModel', label: 'Image model ID' }],
  video: [{ id: 'videoModel', label: 'Video model ID' }, { id: 'animationModel', label: 'Animation model ID' }],
} as const;

type Result = { file: File; url: string; kind: GenerationKind };
type TimelineTarget = {
  check: () => void;
  place: (file: File, hasAudio: boolean, signal: AbortSignal) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
};

export const MediaGatewayHeader = ({ gateway, now }: { gateway: MediaGatewaySettings; now: number }) => {
  const { check, saved, url, saving } = gateway;
  const connected = check?.state === 'connected';
  const checking = check?.state === 'checking';
  const label = connected ? 'Gateway connected' : checking ? 'Checking…' : check?.state === 'error' ? 'Check failed' : url ? 'Unverified' : 'Gateway not set';
  return (
    <>
      <span
        role="status"
        className={`shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[11.5px] whitespace-nowrap ${connected
          ? 'border-emerald-500/30 bg-emerald-500/[.07] text-emerald-300'
          : check?.state === 'error' ? 'border-amber-500/30 bg-amber-500/[.07] text-amber-300' : 'border-slate-700 bg-slate-800/40 text-slate-300'}`}
      >
        {connected ? <CheckCircle2 className="w-3.5 h-3.5" /> : checking ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
        <span className="font-semibold">{label}</span>
        {check && check.state !== 'checking' && <span className="hidden sm:inline text-slate-500">· checked {agoLabel(check.checkedAt, now)}</span>}
      </span>
      <RecheckButton onCheck={gateway.checkAgain} checking={checking} disabled={!saved || !url || saving} label={`Check the ${gateway.profile} gateway again`} />
    </>
  );
};

export const MediaGenerationPanel = ({ gateway, translationUrl, timeline }: {
  gateway: MediaGatewaySettings;
  translationUrl?: string | null;
  timeline?: TimelineTarget;
}) => {
  const { profile, saved, draft, url, key, clearKey, changed, saving, check, settingsError, savedKeyAvailable } = gateway;
  const videoProfile = profile === 'video';
  const profileName = videoProfile ? 'Video' : 'Image';
  const OutputIcon = videoProfile ? Film : Image;
  const [showKey, setShowKey] = useState(false);
  const [kind, setKind] = useState<GenerationKind>(profile);
  const [showGateway, setShowGateway] = useState(false);
  const [clipSeconds, setClipSeconds] = useState('4');
  const fieldPrefix = useId();
  const [prompt, setPrompt] = useState('');
  const [reference, setReference] = useState<File | null>(null);
  const [referenceError, setReferenceError] = useState('');
  const [progress, setProgress] = useState('');
  const [generationError, setGenerationError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [pendingJob, setPendingJob] = useState<{ id: string; kind: 'video' | 'animation' } | null>(null);
  const [running, setRunning] = useState(false);
  const generation = useRef<AbortController | null>(null);
  const referenceInput = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!key) setShowKey(false); }, [key]);

  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const activeModel = kind === 'image' ? saved?.imageModel : kind === 'video' ? saved?.videoModel : saved?.animationModel || saved?.videoModel;
  const ready = Boolean(saved?.url && activeModel);
  const imageClip = Boolean(timeline && kind === 'image');
  const seconds = Number(clipSeconds);
  const invalidDuration = imageClip && !(seconds >= 0.5 && seconds <= 30);
  const draftModel = kind === 'image' ? draft.imageModel : kind === 'video' ? draft.videoModel : draft.animationModel || draft.videoModel;
  const connected = check?.state === 'connected' ? check.result : null;
  const models = connected?.models ?? NO_MODELS;
  const knownModels = modelFields[profile].map(({ id }) => draft[id].trim()).filter(Boolean);
  const modelMissing = Boolean(connected && knownModels.some((model) => !models.includes(model)));
  const status = check?.state === 'checking' ? 'checking' : check?.state === 'error' ? 'server_issue'
    : modelMissing ? 'model_missing' : connected ? 'ok' : url ? 'unverified' : 'missing';
  const host = hostOf(url, 'Gateway address pending');


  const run = async (retryPlacement: Result | null = null) => {
    if (generation.current || (!retryPlacement && !pendingJob && (!prompt.trim() || changed || !ready || invalidDuration))) return;
    try {
      timeline?.check();
    } catch (error) {
      setGenerationError(mediaErrorMessage(error));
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
        setGenerationError(mediaErrorMessage(error));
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
        description: timeline ? 'Generated clip' : `Generated ${result.kind}`,
        mime: file.type,
        extension: file.name.slice(file.name.lastIndexOf('.')),
      });
    } catch (error) {
      setGenerationError(mediaErrorMessage(error));
    }
  };

  /* The flow row is drawn while the settings load or fail too, so the page keeps the same layout as the other tabs. */
  const flowRow = !timeline && (
    <div aria-label={`${profileName} generation flow`} className="shrink-0 flex items-stretch justify-center px-4 @xl:px-6 py-4 border-b border-edge">
        <FlowEnd Icon={FileText} label="Prompt" />
        <FlowLink label={videoProfile ? 'Prompt + image' : 'Prompt text'} first />
        <div className="min-w-0 flex-1 max-w-[23rem]">
          <StepCard
            view={{
              title: `Generate ${profile}`,
              engine: 'Your gateway',
              Icon: Server,
              tile: 'from-indigo-400 to-indigo-600 text-white',
              model: draftModel.trim(),
              row: connected ?? undefined,
              times: gateway.times,
            }}
            status={saved ? status : settingsError ? 'server_issue' : 'checking'}
            active
            changed={changed}
          />
        </div>
        <FlowLink label={videoProfile ? 'Video file' : 'Image file'} last />
        <FlowEnd Icon={OutputIcon} label={profileName} />
    </div>
  );

  if (!saved) {
    return (
      <>
        {flowRow}
        <div className="p-5 text-[13px] text-slate-400">
          {settingsError ? <>
            <p className="text-rose-300" role="alert">{settingsError}</p>
            <button type="button" className={`${toolSecondaryButton} mt-3`} onClick={gateway.reload}>Reload settings</button>
          </> : <p role="status">Loading {profile} settings…</p>}
        </div>
      </>
    );
  }

  return (
    <>
      {flowRow}

      <div className={timeline ? 'min-w-0' : 'min-w-0 grid content-start @3xl:flex-1 @3xl:min-h-0 @3xl:grid-cols-[18rem_minmax(0,1fr)] @3xl:grid-rows-[minmax(0,1fr)]'}>
        <aside aria-label={timeline ? `Generate ${profile} on V2` : `Try ${profile} generation`}
          className={timeline ? 'min-w-0 grid gap-3 p-5' : 'min-w-0 p-4 grid content-start gap-3 @xl:@max-3xl:grid-cols-2 bg-slate-950/40 border-b @3xl:border-b-0 @3xl:border-r border-edge @3xl:overflow-y-auto overscroll-contain [scrollbar-width:thin]'}>
          {timeline && ready && <button type="button" className={`${toolTextButton} h-auto justify-self-end`} aria-expanded={showGateway} onClick={() => setShowGateway(!showGateway)}>
            {showGateway ? 'Hide gateway settings' : 'Gateway settings'}
          </button>}
          <form onSubmit={(event) => { event.preventDefault(); void run(); }}
            className={`grid min-w-0 content-start gap-2.5 ${timeline ? '' : 'rounded-xl border border-edge bg-gradient-to-b from-slate-800/40 to-slate-800/10 p-3.5'}`}>
            {!timeline && <h3 className={cardTitle}><FlaskConical className="w-3.5 h-3.5" /> Try it</h3>}
            {videoProfile && <div className={labelClass}>
              <span>Output</span>
              <Select value={kind} onChange={(value) => setKind(value as GenerationKind)} options={OUTPUT_OPTIONS}
                ariaLabel="Output" disabled={running || Boolean(pendingJob)} className="w-full" />
            </div>}
            <label className={labelClass}>Prompt
              <textarea className={`${neutralField} min-h-[4.5rem] resize-y`} value={prompt} maxLength={8000} disabled={running || Boolean(pendingJob)}
                placeholder={`Describe the ${kind} to generate`} onChange={(event) => setPrompt(event.target.value)} />
            </label>
            {imageClip && <label className={`${labelClass} w-40`}>Still duration (seconds)
              <input className={neutralField} type="number" min={0.5} max={30} step={0.1} required value={clipSeconds}
                disabled={running} onChange={(event) => setClipSeconds(event.target.value)} />
            </label>}
            {videoProfile && (
              <div className={labelClass}>
                <span>Reference image (optional)</span>
                {/* The browser's own file button does not match the app, so a plain button opens a hidden picker. */}
                <input ref={referenceInput} className="hidden" type="file" accept="image/png,image/jpeg,image/webp" tabIndex={-1} aria-hidden="true"
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    const tooLarge = file !== null && file.size > 8 * 1024 * 1024;
                    event.target.value = '';
                    if (!file) return;
                    setReference(tooLarge ? null : file);
                    setReferenceError(tooLarge ? 'Choose a reference image up to 8 MB.' : '');
                  }} />
                {reference ? (
                  <div className="flex items-center gap-2 min-w-0 h-9 rounded-lg border border-edge bg-slate-950/50 pl-3 pr-1">
                    <Paperclip className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-slate-200" title={reference.name}>{reference.name}</span>
                    <button type="button" aria-label="Remove the reference image" disabled={running || Boolean(pendingJob)}
                      onClick={() => setReference(null)}
                      className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-default">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button type="button" className={`${toolSecondaryButton} w-full h-9 text-[12.5px]`} disabled={running || Boolean(pendingJob)}
                    onClick={() => referenceInput.current?.click()}>
                    <Image className="w-3.5 h-3.5" /> Choose an image
                  </button>
                )}
              </div>
            )}
            {referenceError && <p role="alert" className="text-[12px] text-rose-300">{referenceError}</p>}
            {!pendingJob && (changed || !saved.url || !activeModel) && (
              <p className="text-[11.5px] text-slate-400">{changed ? 'Save changes to try these settings.' : 'Set a gateway address and a model for this output.'}</p>
            )}
            <button
              className="w-full h-8 rounded-lg bg-slate-100 text-slate-900 hover:bg-white disabled:bg-slate-800 disabled:text-slate-500 text-[12.5px] font-semibold flex items-center justify-center gap-2 cursor-default"
              type="submit"
              disabled={running || saving || (!pendingJob && (!prompt.trim() || changed || !ready || invalidDuration || Boolean(referenceError)))}
            >
              {running && <LoaderCircle aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
              {running ? 'Working…' : pendingJob ? 'Check video job' : timeline ? 'Generate and add to V2' : `Generate ${kind}`}
            </button>
            {pendingJob && !running && <button type="button" className={toolTextButton} onClick={() => { setPendingJob(null); setGenerationError(''); }}>Dismiss job</button>}
            <p className="text-[10.5px] text-slate-500">Uses saved settings and may use provider credits.</p>
            {progress && <p role="status" className="text-[12px] text-slate-300">{progress}</p>}
            {generationError && <p role="alert" className="break-words text-[12px] text-rose-300">{generationError}</p>}
            {result && (!timeline || !running) && <div className="grid min-w-0 overflow-hidden rounded-lg border border-edge bg-black/30">
              {result.file.type.startsWith('image/')
                ? <img className="max-h-60 w-full object-contain" src={result.url} alt="Generated image" />
                : <video className="max-h-60 w-full" src={result.url} controls playsInline aria-label={`Generated ${result.kind}`} />}
              <div className="flex flex-wrap justify-end gap-3 px-3">
                {timeline && <button type="button" onClick={() => void run(result)} className={toolTextButton}>Retry adding to V2</button>}
                <button type="button" onClick={download} className={toolTextButton}><Download className="w-4 h-4" /> Save {timeline ? 'clip' : result.kind}</button>
              </div>
            </div>}
          </form>

          {!timeline && <div className="rounded-xl border border-edge p-3.5 min-w-0">
            <h3 className={cardTitle}><Shield className="w-3.5 h-3.5 shrink-0" /> What leaves this computer</h3>
            <div className="mt-2.5 flex items-center gap-2 text-[12px] min-w-0">
              <span className="shrink-0 px-2 py-0.5 rounded-md bg-slate-800 text-slate-200">{videoProfile ? 'Prompt + image*' : 'Prompt text'}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              <span className="min-w-0 truncate font-mono text-[11px] text-slate-300" title={host}>{host}</span>
            </div>
            {videoProfile && <p className="mt-1.5 text-[10.5px] text-slate-500">* If you attach a reference image.</p>}
            <ul className="mt-3 pt-2.5 border-t border-edge space-y-1.5 text-[11.5px]">
              <li className="flex items-start gap-2 min-w-0 text-slate-300">
                <KeyRound className="w-3.5 h-3.5 shrink-0 mt-px text-slate-500" />
                {clearKey ? 'Saved key marked for removal' : key.trim() ? 'Using the key you entered' : savedKeyAvailable ? 'Using this gateway’s saved key' : 'No key entered for this gateway'}
              </li>
              <li role="status" className="flex items-start gap-2 min-w-0">
                {connected ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px text-emerald-400" />
                  : check?.state === 'checking' ? <LoaderCircle className="w-3.5 h-3.5 shrink-0 mt-px animate-spin text-slate-400" />
                  : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px text-slate-500" />}
                <span className={`min-w-0 flex-1 leading-snug break-words ${connected ? 'text-emerald-300' : check?.state === 'error' ? 'text-rose-300' : 'text-slate-400'}`}>
                  {connected ? `${connected.modelsFound} ${connected.modelsFound === 1 ? 'model' : 'models'} listed · ${formatLatency(connected.latencyMs)}`
                    : check?.state === 'error' ? check.message : check?.state === 'checking' ? 'Checking the gateway…' : 'Re-check to test the connection.'}
                </span>
              </li>
            </ul>
          </div>}
        </aside>

        {(!timeline || showGateway || !ready) && <form
          onSubmit={(event) => { event.preventDefault(); void gateway.save(); }}
          className="@container/stage min-w-0 grid content-start gap-3 p-5 @3xl:overflow-y-auto overscroll-contain [scrollbar-width:thin]"
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-100">{profileName} gateway</h3>
          </div>
          <div className="flex items-center gap-2.5 rounded-xl border border-indigo-400/70 bg-indigo-500/10 p-3">
            <span className="w-8 h-8 rounded-[10px] shrink-0 bg-gradient-to-b from-indigo-400 to-indigo-600 flex items-center justify-center text-white">
              <Server className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-slate-100">Your own gateway</p>
              <p className="text-[11.5px] text-slate-400">Use a gateway with the OpenAI-compatible {videoProfile ? 'video' : 'image'} API.</p>
            </div>
            {connected && <span className="font-mono text-[11px] text-emerald-300">{formatLatency(connected.latencyMs)}</span>}
          </div>
          <div className="grid gap-3 @md/stage:grid-cols-2">
            <div className="grid content-start gap-1.5 min-w-0">
              <label className={labelClass}>{profileName} server address
                <input
                  className={`${fieldClass} font-mono ${connected ? 'border-emerald-500/60' : check?.state === 'error' ? 'border-rose-500/50' : 'border-edge'}`}
                  value={draft.url} maxLength={2048} disabled={saving} autoComplete="off" spellCheck={false}
                  placeholder="https://gateway.example.com/v1" onChange={(event) => { setShowKey(false); gateway.editAddress(event.target.value); }}
                />
              </label>
              {translationUrl && translationUrl !== url && (
                <button type="button" className={`${toolTextButton} h-auto px-0 justify-self-start text-indigo-300`} disabled={saving}
                  onClick={() => { setShowKey(false); gateway.editAddress(translationUrl); }}>Use translation server address</button>
              )}
            </div>
            <div className={`${labelClass} content-start`}>
              <label htmlFor={`${fieldPrefix}-gateway-key`} className="flex justify-between gap-2">
                <span>{profileName} API key</span>
                <span className="text-slate-500">optional</span>
              </label>
              <div className="relative">
                <input
                  id={`${fieldPrefix}-gateway-key`} className={`${neutralField} pr-10`} type={showKey ? 'text' : 'password'} autoComplete="new-password"
                  value={key} maxLength={4096} disabled={saving || clearKey}
                  placeholder={savedKeyAvailable ? 'Saved. Paste a new key to replace it' : `Paste your ${profile} API key`}
                  onChange={(event) => gateway.editKey(event.target.value)}
                />
                <button
                  type="button" aria-label={showKey ? 'Hide API key' : 'Show API key'} aria-pressed={showKey} disabled={clearKey || !key || saving}
                  onClick={() => setShowKey(!showKey)}
                  className="absolute inset-y-0 right-0 px-3 text-slate-500 hover:text-slate-200 disabled:opacity-40"
                >
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {savedKeyAvailable && (
                <label className="flex items-center gap-2 min-w-0">
                  <input type="checkbox" checked={clearKey} disabled={saving} onChange={(event) => { setShowKey(false); gateway.editClearKey(event.target.checked); }} />
                  Clear saved key
                </label>
              )}
            </div>
            {modelFields[profile].map(({ id, label }, index) => {
              const fieldId = `${fieldPrefix}-${id}`;
              const value = draft[id].trim();
              const listed = connected && value ? models.includes(value) : null;
              return (
                <div key={id} className={`${labelClass} content-start`}>
                  <label htmlFor={fieldId} className="flex justify-between items-center gap-2">
                    <span>{label}</span>
                    {connected && index === 0 && <span className="font-mono text-[11px] text-slate-500">{connected.modelsFound} found</span>}
                  </label>
                  <fieldset disabled={saving} className="min-w-0">
                    <ModelPicker
                      id={fieldId} value={draft[id]} models={models} onChange={(model) => gateway.editModel(id, model)}
                      className={`${fieldClass} font-mono ${listed === true ? 'border-emerald-500/60' : listed === false ? 'border-amber-500/60' : 'border-edge'}`}
                      placeholder={id === 'animationModel' ? 'Uses video model by default' : 'Choose or enter a model ID'}
                    />
                  </fieldset>
                  {listed === false && <span className="text-[11px] text-amber-300">Absent from the model list. Try a generation to verify this ID.</span>}
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-edge bg-slate-950/40 px-3.5 py-2.5 text-[11.5px] text-slate-400">
            <span>Generation endpoint</span>
            <code className="break-all text-indigo-200">POST {videoProfile ? '/videos' : '/images/generations'}</code>
            <span className="basis-full text-slate-500">Re-check reads the model list. Try it sends a generation request.</span>
          </div>
          {settingsError && <p role="alert" className="break-words text-[12px] text-rose-300">{settingsError}</p>}
          {timeline && <button type="submit" className={`${toolPrimaryButton} justify-self-start`} disabled={!changed || saving || running}>
            {saving ? 'Saving…' : `Save ${profile} settings`}
          </button>}
        </form>}
      </div>
    </>
  );
};

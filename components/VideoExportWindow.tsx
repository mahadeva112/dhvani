import React, { useEffect, useMemo, useRef, useState } from 'react';
import { exportChannelWavs, makeRenderedTimeline, openInResolveFree, openInResolveStudio, resolveStatus, RESOLVE_PAGES, type ResolvePage } from '../services/davinciExport';
import { createPortal } from 'react-dom';
import { Captions, Check, Film, FolderOpen, Image, ListPlus, ListVideo, Loader2, Save, SlidersHorizontal, TriangleAlert, Volume2, X, type LucideIcon } from 'lucide-react';

/** One titled card of the Export window (Mock A): a small heading, a short summary on its right, then its rows. */
const ExportGroup: React.FC<{ icon: LucideIcon; title: string; note?: React.ReactNode; children: React.ReactNode }> = ({ icon: Icon, title, note, children }) => (
  <section aria-label={title} className="rounded-xl border border-edge bg-slate-900/40 px-3 py-2.5 flex flex-col gap-2">
    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      {title}
      {note && <span className="ml-auto min-w-0 truncate normal-case tracking-normal font-normal text-slate-500">{note}</span>}
    </h3>
    {children}
  </section>
);
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { Select } from './Select';
import { ArchiveSaveTo } from './ArchiveSaveTo';
import { joinPath as archiveJoin, loggedToArchive, prepareArchive, readArchiveStatus, useArchive } from '../services/archive';
import { EXPORT_HEIGHTS, defaultVideoFolder, exportSize, exportVideoMp4, pickVideoSavePath, revealExportedVideo, splitVideoPath, type ExportQuality, type VideoExportProgress, type VideoExportResult } from '../services/videoExport';
import { AUDIO_KBPS, BITRATES, BUILT_IN_PRESETS, CODECS, DEFAULT_SETTINGS, FRAME_RATES, LOUDNESS_OPTIONS, cleanSettings, codecExt, describeSettings, readOwnPresets, sameSettings, writeOwnPresets, type ExportLoudness, type ExportPreset, type ExportSettings } from '../services/exportPresets';
import { addToQueue, queueLeft, useRenderQueue } from '../services/renderQueue';
import type { CaptionCue, CaptionStyle } from '../services/captionStyle';
import { keptLength, type SaidWord, type VideoInsert, type VideoMix, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import type { TextItem } from '../services/textOverlay';
import { cropPath, cropSize, type VideoFrame } from '../services/videoFrame';
import type { VideoLook } from '../services/videoLooks';
import type { CutFx } from '../services/cutFx';
import type { ClipKeys, ClipTransform } from '../services/videoEdit';
import { useVideoTools, videoToolsMb } from '../services/videoTools';

/*
 * Export MP4, from Video edit: the video with the synced dub in place of its
 * sound and the captions drawn over it as the preview shows them, cut to the
 * kept stretch, into the folder the user picks (Browse… opens the Save
 * dialog); Documents\DHVANI\Videos until they pick one.
 */

/** The folder the last MP4 was saved in, kept for the next export. */
const FOLDER_KEY = 'dhvani.videoExportFolder';
const readFolder = () => {
  try {
    return localStorage.getItem(FOLDER_KEY) || '';
  } catch {
    return '';
  }
};
const keepFolder = (folder: string) => {
  try {
    localStorage.setItem(FOLDER_KEY, folder);
  } catch {
    /* Not kept: the next export starts in the Videos folder. */
  }
};
const joinPath = (folder: string, name: string, ext = 'mp4') => `${folder.replace(/[\\/]+$/, '')}${folder.includes('/') && !folder.includes('\\') ? '/' : '\\'}${name}.${ext}`;

/** The settings of the last export, for the next one. */
const SETTINGS_KEY = 'dhvani.exportSettings';
const readSettings = (): ExportSettings => {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? cleanSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
};
const keepSettings = (settings: ExportSettings) => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* Not kept. */
  }
};

/** Opens the render queue (App.tsx draws it). */
export const openRenderQueue = () => window.dispatchEvent(new CustomEvent('dhvani:open-render-queue'));

/** 3725 -> "1:02:05", 65 -> "1:05" */
const clock = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);

const PHASE: Record<VideoExportProgress['phase'], string> = {
  captions: 'Drawing the captions',
  upload: 'Reading the video and the dub',
  encode: 'Making the MP4',
};

function RenderedTimeline({ file }: { file: string }) {
  const [made, setMade] = useState<Awaited<ReturnType<typeof makeRenderedTimeline>>>();
  const [wavs, setWavs] = useState<Awaited<ReturnType<typeof exportChannelWavs>>>();
  async function channels() {
    setBusy(true);
    setNote('');
    try {
      if (wavs) await revealExportedVideo(wavs.files[0]);
      else setWavs(await exportChannelWavs(file));
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  }
  const [page, setPage] = useState<ResolvePage>('edit');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function run() {
    setBusy(true);
    setNote('');
    try {
      if (!made) {
        setMade(await makeRenderedTimeline(file));
        return;
      }
      const status = await resolveStatus();
      if (!status.installed) throw new Error('Import the FCPXML in Resolve on the editing computer.');
      const open = status.studio === false ? openInResolveFree : openInResolveStudio;
      const result = await open({ ...made, page, name: splitVideoPath(file).name + ' Master' });
      setNote('Imported into ' + result.project + (result.page === page ? '.' : '. Select ' + page + ' in Resolve.'));
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  }
  if (!/\.(mp4|mov)$/i.test(file)) return null;
  return <div className="flex flex-col gap-2 border-t border-emerald-500/30 mt-2 pt-2 text-xs">
    <p>Resolve master · One clip with the rendered effects and mix. Keep the video beside its FCPXML. For separate tracks use the editable Resolve export.</p>
    {made && <>
      <button type="button" className="break-all text-left text-emerald-300 underline" onClick={() => revealExportedVideo(made.timeline).catch(e => setNote(String(e)))}>{made.timeline}</button>
      <p>Opening a new project can save the current Resolve project.</p>
    </>}
    <div className="flex flex-wrap gap-2">
      {made && <select aria-label="Resolve page" className="bg-slate-900 rounded px-2" disabled={busy} value={page} onChange={e => setPage(e.target.value as ResolvePage)}>
        {RESOLVE_PAGES.map(p => <option key={p} value={p}>{p[0].toUpperCase()+p.slice(1)}</option>)}
      </select>}
      <button type="button" className={toolSecondaryButton} disabled={busy} onClick={() => void run()}>{busy ? 'Working…' : made ? 'Open as new Resolve project' : 'Create master FCPXML'}</button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button className={toolSecondaryButton} type="button" disabled={busy} onClick={() => void channels()}>
        {wavs ? 'Show ' + wavs.files.length + ' channel WAVs' : 'Export channel WAVs'}
      </button>
      <span>48 kHz · 24-bit · one file per channel</span>
    </div>
    {note && <p role="status">{note}</p>}
  </div>;
}

export const VideoExportWindow: React.FC<{
  onClose: () => void;
  /** Reads the video file when the export starts. */
  loadVideo: () => Promise<Blob>;
  videoName: string;
  inserts?: VideoInsert[] | null;
  /** Which video tracks are off: their clips stay out of the MP4. */
  videoTracks?: VideoTracks | null;
  insertLimit: number;
  /** The synced dub, as the Dub step saves it. */
  dub: Blob | null;
  pauseOnly?: boolean;
  /** Edit timing has saved every edit into the dub. */
  audioReady: boolean;
  captions: CaptionCue[];
  words: SaidWord[];
  style: CaptionStyle;
  /** The kept stretch, or null for the whole video. */
  trim: VideoTrim | null;
  /** Seconds of black and silence before it all (the project's lead-in). */
  leadIn?: number;
  /** The video's length, for the whole of it. */
  length: number;
  videoSize: { width: number; height: number } | null;
  defaultName: string;
  /** How the sound is mixed, as set in the Mix tab. */
  mix: VideoMix;
  /** Text over the picture (the Text tab), always drawn in. */
  texts?: TextItem[];
  looks?: VideoLook[];
  /** Effects on V1's cuts. */
  cutFx?: CutFx[];
  transform?: ClipTransform | null;
  /** V1's keyframes, on the dub's clock. */
  transformKeys?: ClipKeys | null;
  /** The MP4's shape and its window (the Frame tab). */
  frame?: VideoFrame;
  /** How many tracks of outside audio (music, sounds) Edit timing has. */
  trackCount?: number;
  /** Each track alone at its level, rendered when the export starts. */
  loadTracks?: () => Promise<Blob[]>;
  onError: (err: unknown) => void;
  /**
   * An AI app asked for this MP4: it starts by itself once it can, with this
   * name, folder and quality, and says how it went (never asking anything).
   */
  auto?: {
    name?: string;
    folder?: string;
    quality?: ExportQuality;
    /** From the render queue: everything the file is made as, and whether lip sync runs. */
    settings?: ExportSettings;
    autoDialogue?: boolean;
    /** The queue's item: Stop in the queue stops this export. */
    queueItemId?: string;
    onProgress?: (progress: VideoExportProgress) => void;
    onDone: (outcome: { result?: unknown; error?: string }) => void;
  } | null;
  /** This project, for "Add to queue". */
  queueInfo?: { jobId: string; project: string } | null;
  /** Edit only: no dub, so no lip sync; the sound is the video's own. */
  editOnly?: boolean;
}> = ({ auto = null, queueInfo = null, editOnly = false, onClose, loadVideo, videoName, inserts, videoTracks, insertLimit, dub, pauseOnly = false, audioReady, captions, words, style, trim, leadIn = 0, length, videoSize, defaultName, mix, texts = [], looks = [], cutFx = [], transform = null, transformKeys = null, frame, trackCount = 0, loadTracks, onError }) => {
  // What the file is made as (pack 3): a preset's settings, or the user's own; the last export's to start with.
  const [settings, setSettings] = useState<ExportSettings>(() => {
    const start = auto?.settings ? cleanSettings(auto.settings) : auto?.quality ? { ...DEFAULT_SETTINGS, quality: auto.quality } : readSettings();
    return { ...start, burn: start.burn && captions.length > 0 };
  });
  const change = (patch: Partial<ExportSettings>) => setSettings((now) => cleanSettings({ ...now, ...patch }));
  const quality = settings.quality;
  const burn = settings.burn && captions.length > 0;
  const ext = codecExt(settings.codec);
  const [ownPresets, setOwnPresets] = useState<ExportPreset[]>(readOwnPresets);
  const presets = useMemo(() => [...BUILT_IN_PRESETS, ...ownPresets], [ownPresets]);
  const activePreset = presets.find((p) => sameSettings({ ...p.settings, burn: p.settings.burn && captions.length > 0 }, settings)) ?? null;
  const [presetName, setPresetName] = useState<string | null>(null);
  const saveOwnPreset = () => {
    const nameNow = presetName?.trim();
    if (!nameNow) return;
    const next = [...ownPresets.filter((p) => p.name !== nameNow), { id: crypto.randomUUID(), name: nameNow, note: describeSettings(settings), settings, own: true }];
    setOwnPresets(next);
    writeOwnPresets(next);
    setPresetName(null);
  };
  const dropOwnPreset = (id: string) => {
    const next = ownPresets.filter((p) => p.id !== id);
    setOwnPresets(next);
    writeOwnPresets(next);
  };
  const height = settings.height === null || !(videoSize && settings.height < videoSize.height) ? 'same' : String(settings.height);
  const [autoDialogueOn, setAutoDialogue] = useState(auto?.autoDialogue ?? true);
  // Edit only has no dub to time to the speaker: lip sync never runs.
  const autoDialogue = autoDialogueOn && !editOnly;
  const { status: tools, install: installTools } = useVideoTools();
  const { items: queue } = useRenderQueue();
  const left = queueLeft(queue);
  const [queued, setQueued] = useState<string | null>(null);
  const [name, setName] = useState(auto?.name?.trim() || defaultName);
  // While the project's archive is on, the MP4's name and folder are the archive's.
  const { plan: archivePlan } = useArchive();
  const archiveOutput = archivePlan.active && archivePlan.target ? archivePlan.files.find((f) => f.role === 'output') : undefined;
  const archived = archiveOutput && archivePlan.target ? { ...archiveOutput, target: archivePlan.target, folderPath: archiveJoin(archivePlan.target, archiveOutput.folder) } : null;
  const [folder, setFolder] = useState(() => auto?.folder?.trim() || readFolder());
  /** The file picked in the Save dialog; exporting to it writes over one already there. */
  const [picked, setPicked] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    if (folder) return;
    let live = true;
    defaultVideoFolder()
      .then((f) => live && setFolder((now) => now || f))
      .catch(() => {});
    return () => {
      live = false;
    };
    // Once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const browse = async () => {
    setBrowsing(true);
    try {
      const path = await pickVideoSavePath(folder.trim(), name.trim() || defaultName, ext);
      if (!path) return;
      const parts = splitVideoPath(path);
      setFolder(parts.folder);
      setName(parts.name);
      setPicked(path);
    } catch (err) {
      onError(err);
    } finally {
      setBrowsing(false);
    }
  };
  // The sound is set in the Mix tab; this window only says what it will be.
  const withTracks = mix.tracks;
  const duck = mix.duck;
  const [mixing, setMixing] = useState(false);
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [done, setDone] = useState<VideoExportResult | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  const kept = trim ?? { start: 0, end: length };
  // With a Frame, the MP4 is the window's shape: sized from the window, not the whole picture.
  const framed = frame && frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : null;
  const size = videoSize ? exportSize(framed ?? videoSize, height === 'same' ? null : Number(height)) : null;
  const heights = useMemo(
    () => EXPORT_HEIGHTS.filter((h): h is NonNullable<typeof h> => h !== null && Boolean(videoSize) && h < (videoSize?.height ?? 0)),
    [videoSize]
  );
  const running = progress !== null && !done && !failed;
  const layoutError = mix.master?.layout === '7.1.4' && settings.codec !== 'prores' ? 'Choose ProRes MOV for 7.1.4 PCM, or change the layout in Mix.' : null;
  const blocked = layoutError ?? (!dub ? 'The synced dub is not here yet: Sync first.' : !audioReady ? 'Edit timing is still saving your last edit into the dub. Export once it says Saved.' : !size ? 'Reading the video…' : null);

  const host=(window as Window & {dhvaniVst?:{choose:()=>Promise<{id:string;name:string}|null>;render:(id:string,data:Uint8Array,wet:number)=>Promise<Uint8Array>}}).dhvaniVst
  const [plugin,selectPlugin]=useState<{id:string;name:string}|null>(null)
  const [wet,setWet]=useState(1)
  const start = async () => {
    if (blocked || !dub || !size) return;
    const abort = new AbortController();
    controller.current = abort;
    setFailed(null);
    setDone(null);
    setProgress({ phase: burn ? 'captions' : 'upload', share: 0, encoder: null });
    try {
      let tracks: Blob[] = [];
      if (withTracks && trackCount > 0 && loadTracks) {
        setMixing(true);
        tracks = await loadTracks();
        setMixing(false);
      }
      // Archive on: the MP4 is the archive's Output, in its Video Output folder; one already there is replaced only when asked.
      let replaceArchived = false;
      if (archived) {
        const there = await readArchiveStatus(archived.target, [archived]).catch(() => null);
        if (there?.files[0]?.exists) {
          if (auto) throw new Error(`${archived.name} is already in the archive's Video Output; it is not replaced without the user.`);
          if (!window.confirm(`${archived.name} is already in Video Output. Replace it?`)) {
            setProgress(null);
            return;
          }
          replaceArchived = true;
        }
        await prepareArchive();
      }
      keepSettings(settings);
      const video = await loadVideo();
      let soundtrack=dub
      if(!auto&&plugin&&host&&wet){
        if(dub.size>268435456)throw Error('The VST3 input limit is 256 MiB.')
        const processed=await host.render(plugin.id,new Uint8Array(await dub.arrayBuffer()),wet)
        abort.signal.throwIfAborted()
        soundtrack=new Blob([new Uint8Array(processed)],{type:'audio/wav'})
      }
      const result = await exportVideoMp4({
        video,
        videoName,
        inserts,
        videoTracks,
        insertLimit,
        dub:soundtrack,
        autoDialogue, pauseOnly,
        captions,
        words,
        style,
        burn,
        trim: kept,
        leadIn,
        size,
        quality,
        format: settings,
        name: archived ? archived.name.replace(/\.(mp4|mov|webm)$/i, '') : name.trim() || defaultName,
        folder: archived ? archived.folderPath : folder.trim() || null,
        replace: archived ? replaceArchived : Boolean(picked) && picked === joinPath(folder.trim(), name.trim() || defaultName, ext),
        tracks,
        texts,
        looks,
        cutFx,
        transform,
        transformKeys,
        crop: framed && frame && videoSize ? { width: framed.width, height: framed.height, path: cropPath(frame, videoSize, framed, kept) } : null,
        duck,
        duckDb: mix.duckDb,
        master:mix.master,
        originalDb: mix.original ? mix.originalDb : null,
        signal: abort.signal,
        onProgress: (p) => {
          setProgress(p);
          auto?.onProgress?.(p);
        },
      });
      setDone(result);
      auto?.onDone({ result });
      if (archived) await loggedToArchive('output', result.path, result.bytes);
      else if (folder.trim()) keepFolder(folder.trim());
    } catch (err) {
      if (abort.signal.aborted) {
        setProgress(null);
        auto?.onDone({ error: 'The user stopped the MP4.' });
        return;
      }
      setFailed(err instanceof Error ? err.message : String(err));
      if (auto) auto.onDone({ error: err instanceof Error ? err.message : String(err) });
      else onError(err);
    } finally {
      controller.current = null;
      setMixing(false);
    }
  };

  // An AI app's export starts once the dub and the video are ready, once.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!auto || autoStarted.current) return;
    if (layoutError) {
      autoStarted.current = true;
      auto.onDone({ error: layoutError });
      return;
    }
    if (blocked) return;
    autoStarted.current = true;
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, blocked, layoutError]);

  const stop = () => {
    controller.current?.abort();
    setProgress(null);
  };
  // Stop in the render queue stops the one it is making.
  useEffect(() => {
    if (!auto?.queueItemId) return;
    const onStop = () => controller.current?.abort();
    window.addEventListener('dhvani:queue-stop', onStop);
    return () => window.removeEventListener('dhvani:queue-stop', onStop);
  }, [auto?.queueItemId]);
  const [batch,setBatch]=useState<string[]>([])
  const queueBatch=()=>{
    if(!queueInfo)return
    const chosen=presets.filter(p=>batch.includes(p.id))
    for(const p of chosen)addToQueue({...queueInfo,presetName:p.name,settings:cleanSettings({...p.settings,burn:p.settings.burn&&captions.length>0}),autoDialogue,name:(name.trim()||defaultName)+' - '+p.id.replace(/[^a-zA-Z0-9_-]/g,'_'),folder:folder.trim()})
    setQueued(chosen.length+' outputs added to the queue.');setBatch([])
  }
  const queueThis = () => {
    if (!queueInfo) return;
    const added = addToQueue({
      jobId: queueInfo.jobId,
      project: queueInfo.project,
      presetName: activePreset?.name ?? 'Custom',
      settings: { ...settings, burn },
      autoDialogue,
      name: name.trim() || defaultName,
      folder: folder.trim(),
    });
    keepSettings(settings);
    setQueued(`${added.name}.${ext} is in the queue.`);
  };

  const label = 'text-[12px] text-slate-400';
  const grid = 'grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5';
  const segment = (on: boolean) =>
    `flex-1 px-2.5 py-1 rounded-md text-[12px] font-medium cursor-default disabled:opacity-40 ${on ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`;

  // The header's backdrop filter bounds fixed descendants to the header.
  // Place export above the editor and below the Archive dialog it can open.
  return createPortal(
    <ToolWindow
      onClose={() => {
        if (running && !window.confirm(`Stop making the ${ext.toUpperCase()}?`)) return;
        stop();
        onClose();
      }}
      title="Deliver · Export video"
      subtitle={mix.master?'Video, captions and dub · Custom master processing enabled':'Video, dub and captions'}
      icon={Film}
      tone="violet"
      widthClassName="max-w-[34rem]"
      layerClassName="z-[49]"
      footer={
        done ? (
          <>
            <button type="button" onClick={() => revealExportedVideo(done.path).catch(onError)} className={toolSecondaryButton}>
              <FolderOpen className="w-4 h-4" /> Show in folder
            </button>
            <button type="button" onClick={onClose} className={toolPrimaryButton}>
              Done
            </button>
          </>
        ) : running ? (
          <button type="button" onClick={stop} className={toolSecondaryButton}>
            Stop
          </button>
        ) : (
          <>
            {queueInfo && !auto && (
              <>
                <button type="button" onClick={openRenderQueue} title="The videos waiting to be made, from every project" className={toolSecondaryButton}>
                  <ListVideo className="w-4 h-4" /> Queue{left > 0 ? ` (${left})` : ''}
                </button>
                <button type="button" onClick={queueThis} disabled={!dub} title="Make it later with the queue's Render all, with these settings" className={toolSecondaryButton}>
                  <ListPlus className="w-4 h-4" /> Add to queue
                </button>
              </>
            )}
            <span className="flex-1" />
            <button type="button" onClick={start} disabled={Boolean(blocked)} title={blocked ?? `Make the ${ext.toUpperCase()} in ${folder || 'Documents\\DHVANI\\Videos'}`} className={toolPrimaryButton}>
              <Film className="w-4 h-4" /> Export {ext.toUpperCase()}
            </button>
          </>
        )
      }
    >
      <div className="px-5 py-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-slate-300">
          <span>
            <span className="text-slate-500">Length </span>
            <span className="font-mono tabular-nums">{clock(keptLength(kept) + leadIn)}</span>
            {trim && (
              <span className="text-amber-300">
                {' · '}
                {trim.removed?.length ? `${trim.removed.length} piece${trim.removed.length === 1 ? '' : 's'} cut out` : 'trimmed'}
              </span>
            )}
          </span>
          {size && (
            <span>
              <span className="text-slate-500">Size </span>
              <span className="font-mono tabular-nums">
                {size.width}×{size.height}
              </span>
            </span>
          )}
          <span>
            <span className="text-slate-500">Sound </span>
            {editOnly
              ? withTracks && trackCount > 0 ? `the video's own and ${trackCount} track${trackCount === 1 ? '' : 's'}` : "the video's own"
              : withTracks && trackCount > 0 ? `the dub and ${trackCount} track${trackCount === 1 ? '' : 's'}` : mix.original ? 'the dub over the original' : 'the dub, as you hear it'}
          </span>
        </div>

        {done ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-col gap-1">
            <span className="flex items-center gap-2 text-[13.5px] font-semibold text-emerald-200">
              <Check className="w-4 h-4" /> {ext.toUpperCase()} ready
            </span>
            <span className="font-mono text-[12px] text-slate-200 break-all">{done.path}</span>
            {done.autoDialogue && done.autoDialogue.state !== 'off' && (
              <span className="text-xs text-slate-300">{done.autoDialogue.reason ||
                ('Lip sync · ' + done.autoDialogue.adjusted + ' of ' + done.autoDialogue.checked +
                 ' phrases adjusted · peak ' + done.autoDialogue.peakSpeedPercent + '%' +
                 (done.autoDialogue.reviewCount ? ' · review ' + done.autoDialogue.reviewCount + ' long phrases' : ''))}</span>
            )}
            <span className="text-[11.5px] text-slate-400">
              {megabytes(done.bytes)} · {clock(done.duration)} · {done.width}×{done.height}{done.format ? ` · ${done.format}` : ''}{done.loudness ? ` · ${done.loudness.target} LUFS (was ${done.loudness.measured.toFixed(1)})` : ''} · {done.encoder === 'Copied' ? 'picture copied as it was' : `made on ${done.encoder === 'Processor' ? 'the processor' : `the ${done.encoder} card`}`}
            </span>
            <RenderedTimeline key={done.path} file={done.path} />
          </div>
        ) : running && progress ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            <span className="flex items-center gap-2 text-[13px] text-slate-200">
              <Loader2 className="w-4 h-4 animate-spin text-violet-300" />
              {mixing ? 'Mixing the tracks' : autoDialogue && progress.phase === 'encode' && !progress.encoder
                ? 'Checking dialogue against the video…' : PHASE[progress.phase]}
              {progress.phase === 'encode' && progress.encoder && progress.encoder !== 'Copied' ? ` on ${progress.encoder === 'Processor' ? 'the processor' : `the ${progress.encoder} card`}` : ''}
              <span className="ml-auto font-mono text-[12px] text-slate-400 tabular-nums">{Math.round(progress.share * 100)} %</span>
            </span>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-violet-500 transition-[width] duration-300" style={{ width: `${Math.round(progress.share * 100)}%` }} />
            </div>
            <span className="text-[11.5px] text-slate-500">Keep this window open until it is done.</span>
          </div>
        ) : (
          <>
            {/* Presets (pack 3): where the file goes, in one click; the user's own after the ready-made ones. */}
            <ExportGroup icon={SlidersHorizontal} title="Preset" note={activePreset ? activePreset.name : 'Custom'}>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Presets">
                {presets.map((p) => {
                  const on = activePreset?.id === p.id;
                  return (
                    <span key={p.id} className={`inline-flex items-center rounded-lg border text-[12px] ${on ? 'border-violet-500 bg-violet-500/15 text-violet-100' : 'border-edge bg-slate-950 text-slate-300 hover:text-white'}`}>
                      <button type="button" aria-pressed={on} title={p.note} onClick={() => setSettings({ ...p.settings, burn: p.settings.burn && captions.length > 0 })} className="h-7 px-2.5 cursor-default">
                        {p.name}
                      </button>
                      {p.own && (
                        <button type="button" onClick={() => dropOwnPreset(p.id)} title={`Delete the preset “${p.name}”`} aria-label={`Delete the preset ${p.name}`} className="h-7 pr-1.5 text-slate-500 hover:text-rose-300 cursor-default">
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
                {presetName === null ? (
                  <button type="button" onClick={() => setPresetName(activePreset ? `${activePreset.name} (mine)` : '')} title="Keep these settings as a preset of your own" className="h-7 px-2 rounded-lg border border-dashed border-slate-700 text-[12px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-default">
                    <Save className="w-3 h-3" /> Save as preset
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <input
                      autoFocus
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') saveOwnPreset();
                        if (e.key === 'Escape') setPresetName(null);
                      }}
                      placeholder="Preset name"
                      aria-label="Preset name"
                      className="h-7 w-36 px-2 rounded-lg bg-slate-950 border border-indigo-500 text-[12px] text-slate-100 focus:outline-none"
                    />
                    <button type="button" onClick={saveOwnPreset} disabled={!presetName.trim()} className="h-7 px-2 rounded-lg bg-violet-600 text-[12px] text-white disabled:opacity-40 cursor-default">
                      Save
                    </button>
                    <button type="button" onClick={() => setPresetName(null)} aria-label="Cancel" className="h-7 px-1.5 text-slate-500 hover:text-white cursor-default">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                )}
              </div>
              <span className="text-[11.5px] text-slate-500">{activePreset ? activePreset.note : `Custom · ${describeSettings({ ...settings, burn })}`}</span>
              {activePreset?.shape === '9:16' && frame?.ratio !== '9:16' && (
                <span className="flex items-start gap-1.5 text-[11.5px] text-amber-300">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                  The picture is {frame && frame.ratio !== 'source' ? frame.ratio : 'the video’s own shape'}: set the Frame to 9:16 (the shape chip over the picture) for a reel.
                </span>
              )}
            </ExportGroup>
            <ExportGroup icon={Image} title="Picture" note={[
              CODECS.find((c) => c.value === settings.codec)?.label.split(' · ')[0],
              height === 'same' ? (framed ?? videoSize ? `${(framed ?? videoSize)!.width}×${(framed ?? videoSize)!.height}` : 'video size') : `${height}p`,
              settings.fps ? `${settings.fps} fps` : null,
              settings.codec === 'prores' ? null : settings.bitrateMbps ? `${settings.bitrateMbps} Mbps` : quality[0].toUpperCase() + quality.slice(1),
            ].filter(Boolean).join(' · ')}>
            <div className={grid}>
              <span className={label}>Format</span>
              <Select
                value={settings.codec}
                onChange={(v) => change({ codec: v as ExportSettings['codec'] })}
                ariaLabel="Format"
                size="sm"
                className="w-full"
                options={CODECS.map((c) => ({ value: c.value, label: `${c.label} · ${c.note}` }))}
              />
              <span className={label}>Size</span>
              <Select
                value={height}
                onChange={(v) => change({ height: v === 'same' ? null : Number(v) })}
                ariaLabel="Size"
                size="sm"
                className="w-full"
                options={[
                  { value: 'same', label: videoSize ? `Same as the video · ${(framed ?? videoSize).width}×${(framed ?? videoSize).height}` : 'Same as the video' },
                  ...heights.map((h) => ({ value: String(h), label: `${h}p` })),
                ]}
              />
              <span className={label}>Frame rate</span>
              <Select
                value={settings.fps === null ? 'same' : String(settings.fps)}
                onChange={(v) => change({ fps: v === 'same' ? null : Number(v) })}
                ariaLabel="Frame rate"
                size="sm"
                className="w-full"
                options={[{ value: 'same', label: 'Same as the video' }, ...FRAME_RATES.map((r) => ({ value: String(r), label: `${r} fps` }))]}
              />
              <span className={label}>Quality</span>
              <span className="flex items-center gap-2 min-w-0">
                <div role="group" aria-label="Quality" className="flex flex-1 bg-slate-950 border border-edge rounded-lg p-0.5 gap-0.5">
                  {(['small', 'standard', 'high'] as ExportQuality[]).map((q) => (
                    <button key={q} type="button" aria-pressed={quality === q} onClick={() => change({ quality: q })} className={`${segment(quality === q)} capitalize`}>
                      {q}
                    </button>
                  ))}
                </div>
                {settings.codec !== 'prores' && (
                  <Select
                    value={settings.bitrateMbps === null ? 'auto' : String(settings.bitrateMbps)}
                    onChange={(v) => change({ bitrateMbps: v === 'auto' ? null : Number(v) })}
                    ariaLabel="Bitrate"
                    size="sm"
                    className="w-32 shrink-0"
                    options={[{ value: 'auto', label: 'Auto bitrate' }, ...BITRATES.map((b) => ({ value: String(b), label: `${b} Mbps` }))]}
                  />
                )}
              </span>
            </div>
            </ExportGroup>
            <ExportGroup icon={Volume2} title={mix.master?.layout ? "Sound · " + mix.master.layout : "Sound"} note={settings.codec === 'prores' ? 'PCM 24-bit · set in Mix' : `${settings.codec === 'vp9' ? 'Opus' : 'AAC'} ${settings.audioKbps}k · set in Mix`}>
            <div className={grid}>
              <span className={label}>Sound</span>
              <span className="text-[12px] text-slate-300 leading-snug" title="Set in the Mix tab">
                {editOnly ? "The video's own sound" : 'The dub'}
                {withTracks && trackCount > 0 ? ` + ${trackCount} track${trackCount === 1 ? '' : 's'}` : ''}
                {mix.original && !editOnly ? ` + the video's own sound at ${mix.originalDb} dB` : ''}
                {duck && ((withTracks && trackCount > 0) || mix.original) ? `, dipping ${mix.duckDb} dB under speech` : ''}
              </span>
              <span className={label}>Audio</span>
              <span className="flex items-center gap-2 min-w-0">
                {settings.codec === 'prores' ? (
                  <span className="flex-1 text-[12px] text-slate-300">PCM 24-bit (no loss)</span>
                ) : (
                  <Select
                    value={String(settings.audioKbps)}
                    onChange={(v) => change({ audioKbps: Number(v) })}
                    ariaLabel="Audio bitrate"
                    size="sm"
                    className="flex-1"
                    options={AUDIO_KBPS.map((k) => ({ value: String(k), label: `${settings.codec === 'vp9' ? 'Opus' : 'AAC'} ${k} kbps` }))}
                  />
                )}
                <Select
                  value={String(settings.codec === 'vp9' || mix.master?.layout === '7.1.4' ? 48000 : settings.sampleRate)}
                  onChange={(v) => change({ sampleRate: Number(v) })}
                  ariaLabel="Sample rate"
                  size="sm"
                  className="w-36 shrink-0"
                  options={mix.master?.layout === '7.1.4' ? [{ value: '48000', label: '48 kHz (PCM)' }] : settings.codec === 'vp9' ? [{ value: '48000', label: '48 kHz (Opus)' }] : [{ value: '0', label: 'Dub’s own rate' }, { value: '48000', label: '48 kHz' }, { value: '44100', label: '44.1 kHz' }]}
                />
              </span>
              <span className={label} title="A loudness target for the file: off unless you pick one">Loudness</span>
              <Select
                value={settings.loudness ?? 'off'}
                onChange={(v) => change({ loudness: v as ExportLoudness })}
                ariaLabel="Loudness"
                size="sm"
                className="w-full"
                options={LOUDNESS_OPTIONS.map((o) => ({ value: o.value, label: o.label, hint: o.hint }))}
              />
            </div>
            </ExportGroup>
            <ExportGroup icon={Captions} title="Captions & lip sync">
            <div className={grid}>
              <span className={label}>Captions</span>
              <div role="group" aria-label="Captions" className="flex bg-slate-950 border border-edge rounded-lg p-0.5 gap-0.5">
                <button type="button" aria-pressed={burn} disabled={captions.length === 0} onClick={() => change({ burn: true })} className={segment(burn)} title="Drawn over the picture, as the Look tab sets them">
                  On the picture
                </button>
                <button type="button" aria-pressed={!burn} onClick={() => change({ burn: false })} className={segment(!burn)}>
                  None
                </button>
              </div>
              {!editOnly && <span className={label}>Lip sync</span>}
              {!editOnly && <label className="flex items-center gap-2 text-xs text-slate-200">
                <input type="checkbox" checked={autoDialogue} onChange={e => setAutoDialogue(e.target.checked)} />
                {pauseOnly ? 'Match pauses only · dialogue already retimed' : 'Auto dialogue sync · 100–110%'}
              </label>}
              {autoDialogue && tools && tools.state !== 'ready' && tools.state !== 'unmanaged' && (
                <>
                  <span />
                  <span className="flex items-center gap-2 text-[12px] text-slate-400 leading-snug">
                    {tools.state === 'downloading' || tools.state === 'installing' ? (
                      <>
                        <Loader2 size={12} className="animate-spin shrink-0" aria-hidden="true" />
                        {tools.state === 'installing'
                          ? 'Setting up the lip sync tools…'
                          : `Downloading the lip sync tools · ${Math.round((tools.progress ?? 0) * 100)}% of ${videoToolsMb(tools)} MB`}
                      </>
                    ) : (
                      <>
                        <span>
                          {tools.state === 'failed'
                            ? tools.error || 'The download failed.'
                            : `Lip sync needs a one-time download · ${videoToolsMb(tools)} MB`}
                        </span>
                        <button type="button" onClick={() => void installTools()} className="h-7 px-2.5 shrink-0 rounded-md border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-[12px] font-medium text-slate-200 transition-colors cursor-default">
                          {tools.state === 'failed' ? 'Retry' : 'Download'}
                        </button>
                      </>
                    )}
                  </span>
                </>
              )}
            </div>
            </ExportGroup>
            <ExportGroup icon={FolderOpen} title="Save">
            <ArchiveSaveTo role="output" />
            {!archived && (
            <div className={grid}>
              {host&&!auto&&<section className="col-span-2 text-xs flex flex-wrap gap-2 items-center">
                <button type="button" disabled={running} className={toolSecondaryButton} onClick={async()=>{try{const p=await host.choose();if(p)selectPlugin(p)}catch(err){onError(err)}}}>{plugin?.name??'Choose VST3'}</button>
                {plugin&&<><label>Wet <input type="range" min={0} max={1} step={.01} value={wet} onChange={e=>setWet(+e.target.value)}/>{Math.round(wet*100)}%</label><button type="button" onClick={()=>selectPlugin(null)}>Remove</button></>}
                <span>Dub only · plugin defaults · direct export only</span></section>}
              {queueInfo&&!auto&&<details className="col-span-2 text-xs p-2 border border-edge rounded">
                <summary className="cursor-pointer">Batch delivery · {batch.length} formats</summary>
                {presets.map(p=><label className="flex gap-2 py-1" key={p.id}><input type="checkbox" checked={batch.includes(p.id)} onChange={e=>setBatch(e.target.checked?[...batch,p.id]:batch.filter(id=>id!==p.id))}/>{p.name}</label>)}
                <button disabled={!dub||!batch.length||running} onClick={queueBatch} type="button" className={toolSecondaryButton}>Queue selected formats</button>
              </details>}
              <label htmlFor="video-export-name"  className={label}>
                File name
              </label>
              <span className="flex items-center gap-1.5">
                <input
                  id="video-export-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-950 border border-edge text-[12.5px] text-slate-100 focus:outline-none focus:border-indigo-500"
                />
                <span className="text-[12px] text-slate-500">.{ext}</span>
              </span>
              <label htmlFor="video-export-folder" className={label}>
                Save in
              </label>
              <span className="flex items-center gap-1.5">
                <input
                  id="video-export-folder"
                  value={folder}
                  onChange={(e) => {
                    setFolder(e.target.value);
                    setPicked(null);
                  }}
                  spellCheck={false}
                  placeholder="Documents\DHVANI\Videos"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-950 border border-edge font-mono text-[11.5px] text-slate-200 focus:outline-none focus:border-indigo-500"
                />
                <button type="button" onClick={browse} disabled={browsing} title="Pick the folder and name in the Save dialog" className="shrink-0 h-8 px-3 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-50 cursor-default inline-flex items-center gap-1.5">
                  {browsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
                  Browse…
                </button>
              </span>
            </div>
            )}
            {!archived && (
            <p className="text-[11.5px] text-slate-500">
              {picked && picked === joinPath(folder.trim(), name.trim() || defaultName, ext) ? 'Saved as you picked it; a file already there is replaced.' : 'A name already in that folder gets a number.'}
            </p>
            )}
            </ExportGroup>
          </>
        )}

        {queued && !running && !done && (
          <p className="flex items-center gap-2 text-[12px] text-emerald-300">
            <Check className="w-4 h-4 shrink-0" /> {queued}
            <button type="button" onClick={openRenderQueue} className="underline underline-offset-2 text-emerald-200 hover:text-white cursor-default">
              Open the queue
            </button>
          </p>
        )}
        {(blocked || failed) && !running && !done && (
          <p role="alert" className="flex items-start gap-2 text-[12px] text-amber-300">
            <TriangleAlert className="w-4 h-4 shrink-0 mt-px" />
            {failed ? `The MP4 was not made: ${failed}` : blocked}
          </p>
        )}
      </div>
    </ToolWindow>,
    document.getElementById('root') ?? document.body
  );
};

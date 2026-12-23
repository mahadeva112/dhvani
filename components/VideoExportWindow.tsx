import { PlainSelect } from './PlainSelect';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { exportChannelWavs, makeRenderedTimeline, openInResolveFree, openInResolveStudio, resolveStatus, RESOLVE_PAGES, type ResolvePage } from '../services/davinciExport';
import { Check, Film, FolderOpen, ListPlus, ListVideo, Loader2, Save, TriangleAlert, X } from 'lucide-react';
import { ExportPage, closeExport, openRenderQueue } from './ExportNav';
import { Choice, Group, Pick, Row, Switch } from './ExportParts';
import { AnchoredPopover } from './AnchoredPopover';
import { ArchiveSaveTo } from './ArchiveSaveTo';
import { joinPath as archiveJoin, loggedToArchive, prepareArchive, readArchiveStatus, useArchive } from '../services/archive';
import { EXPORT_HEIGHTS, defaultVideoFolder, exportSize, exportVideoMp4, pickVideoSavePath, revealExportedVideo, splitVideoPath, type ExportQuality, type VideoExportProgress, type VideoExportResult } from '../services/videoExport';
import { AUDIO_KBPS, BITRATES, BUILT_IN_PRESETS, CODECS, DEFAULT_SETTINGS, FRAME_RATES, LOUDNESS_OPTIONS, cleanSettings, codecExt, describeSettings, keepExportSettings, readExportSettings, readOwnPresets, sameSettings, writeOwnPresets, type ExportLoudness, type ExportPreset, type ExportSettings } from '../services/exportPresets';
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
  return (
    <div className="flex flex-col gap-2">
      <div className="xw-box">
        <Row name="Resolve master" hint="One clip with the rendered effects and mix. Keep the video beside its FCPXML; for separate tracks use the DaVinci tab.">
          {made && (
            <Pick
              label="Resolve page"
              value={page}
              onChange={(v) => setPage(v as ResolvePage)}
              disabled={busy}
              menuWidth={160}
              options={RESOLVE_PAGES.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))}
            />
          )}
          <button type="button" className="xw-b small" disabled={busy} title={made ? 'Opening a new project can save the current Resolve project.' : undefined} onClick={() => void run()}>
            {busy ? 'Working…' : made ? 'Open as new Resolve project' : 'Create master FCPXML'}
          </button>
        </Row>
        <Row name="Channel WAVs" hint="48 kHz, 24-bit, one file per channel">
          <button className="xw-b small" type="button" disabled={busy} onClick={() => void channels()}>
            {wavs ? `Show ${wavs.files.length} channel WAVs` : 'Export channel WAVs'}
          </button>
        </Row>
      </div>
      {made && (
        <button type="button" className="break-all text-left text-[12px] text-emerald-300 underline cursor-default" onClick={() => revealExportedVideo(made.timeline).catch((e) => setNote(String(e)))}>
          {made.timeline}
        </button>
      )}
      {note && (
        <p role="status" className="xw-note">
          {note}
        </p>
      )}
    </div>
  );
}

export const VideoExportWindow: React.FC<{
  onClose: () => void;
  /** Reads the video file when the export starts. */
  loadVideo: () => Promise<Blob>;
  videoName: string;
  /** Where the video plays from, for the small still. */
  videoUrl?: string;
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
}> = ({ auto = null, queueInfo = null, editOnly = false, onClose, loadVideo, videoName, videoUrl, inserts, videoTracks, insertLimit, dub, pauseOnly = false, audioReady, captions, words, style, trim, leadIn = 0, length, videoSize, defaultName, mix, texts = [], looks = [], cutFx = [], transform = null, transformKeys = null, frame, trackCount = 0, loadTracks, onError }) => {
  // What the file is made as (pack 3): a preset's settings, or the user's own; the last export's to start with.
  const [settings, setSettings] = useState<ExportSettings>(() => {
    const start = auto?.settings ? cleanSettings(auto.settings) : auto?.quality ? { ...DEFAULT_SETTINGS, quality: auto.quality } : readExportSettings();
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
  const blocked = layoutError ?? (!dub ? 'The synced dub is not here yet: Sync first.' : !audioReady ? 'Audio edit is still saving your last edit into the dub. Export once it says Saved.' : !size ? 'Reading the video…' : null);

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
      keepExportSettings(settings);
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
        sound: mix.sound,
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
    keepExportSettings(settings);
    setQueued(`${added.name}.${ext} is in the queue.`);
  };

  /** The batch's list of presets, under its button. */
  const [batchAt, setBatchAt] = useState<HTMLButtonElement | null>(null);
  const sound = editOnly
    ? withTracks && trackCount > 0 ? `the video's own and ${trackCount} track${trackCount === 1 ? '' : 's'}` : "the video's own"
    : withTracks && trackCount > 0 ? `the dub and ${trackCount} track${trackCount === 1 ? '' : 's'}` : mix.original ? 'the dub over the original' : 'the dub, as you hear it';
  const mixed =
    (editOnly ? "The video's own sound" : 'The dub') +
    (withTracks && trackCount > 0 ? ` + ${trackCount} track${trackCount === 1 ? '' : 's'}` : '') +
    (mix.original && !editOnly ? ` + the video's own at ${mix.originalDb} dB` : '') +
    (duck && ((withTracks && trackCount > 0) || mix.original) ? `, dipping ${mix.duckDb} dB under speech` : '');
  const pickPreset = (p: ExportPreset) => setSettings({ ...p.settings, burn: p.settings.burn && captions.length > 0 });
  const still = (className: string, style?: React.CSSProperties) =>
    videoUrl ? (
      <span className={`xw-still ${className}`} style={style} aria-hidden="true">
        <video src={`${videoUrl}#t=${Math.min(kept.start + 1, Math.max(kept.start, kept.end - 0.1)).toFixed(2)}`} muted playsInline preload="metadata" tabIndex={-1} />
      </span>
    ) : null;
  const shape = framed ?? videoSize;
  const proRes = settings.codec === 'prores';
  const surround = mix.master?.layout === '7.1.4';

  // Drawn in the Export window (ExportFrame.tsx), which stays while its other pages are looked at: a file being made goes on.
  return (
    <ExportPage
      kind="video"
      confirmClose={running ? `Stop making the ${ext.toUpperCase()}?` : null}
      onClose={() => {
        stop();
        onClose();
      }}
      share={running ? progress!.share : null}
      footer={
        done ? (
          <>
            <span className="flex-1" />
            <button type="button" onClick={() => revealExportedVideo(done.path).catch(onError)} className="xw-b">
              <FolderOpen className="w-4 h-4" /> Show in folder
            </button>
            <button type="button" onClick={() => closeExport()} className="xw-b main">
              Done
            </button>
          </>
        ) : running ? (
          <>
            <span className="xw-quiet">Keep this window open until it is done. Its other tabs can be used meanwhile.</span>
            <span className="flex-1" />
            <button type="button" onClick={stop} className="xw-b">
              Stop
            </button>
          </>
        ) : (
          <>
            {queueInfo && !auto && (
              <>
                <button type="button" onClick={openRenderQueue} title="The videos waiting to be made, from every project" className="xw-b">
                  <ListVideo className="w-4 h-4" /> Queue{left > 0 ? ` (${left})` : ''}
                </button>
                <button type="button" onClick={queueThis} disabled={!dub} title="Make it later with the queue's Render all, with these settings" className="xw-b">
                  <ListPlus className="w-4 h-4" /> Add to queue
                </button>
              </>
            )}
            {blocked || failed ? (
              <span role="alert" className="min-w-0 flex items-center gap-2 text-[12.5px] text-amber-300" title={failed ?? blocked ?? undefined}>
                <TriangleAlert className="w-4 h-4 shrink-0" />
                <span className="line-clamp-2 leading-snug">{failed ? `The ${ext.toUpperCase()} was not made: ${failed}` : blocked}</span>
              </span>
            ) : (
              queued && (
                <span role="status" className="min-w-0 flex items-center gap-2 text-[12.5px] text-emerald-300">
                  <Check className="w-4 h-4 shrink-0" />
                  <span className="truncate">{queued}</span>
                </span>
              )
            )}
            <span className="flex-1" />
            <button type="button" onClick={start} disabled={Boolean(blocked)} title={blocked ?? `Make the ${ext.toUpperCase()} in ${folder || 'Documents\\DHVANI\\Videos'}`} className="xw-b main">
              <Film className="w-4 h-4" /> Export {ext.toUpperCase()}
            </button>
          </>
        )
      }
    >
      {done ? (
        <div className="xw-making">
          <div>
            <div className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-2 text-[17px] font-semibold text-slate-100">
                <Check className="w-5 h-5 text-emerald-400" /> {ext.toUpperCase()} ready
              </h3>
              <span className="font-mono text-[12px] text-slate-200 break-all select-text">{done.path}</span>
              <span className="xw-note">
                {megabytes(done.bytes)} · {clock(done.duration)} · {done.width}×{done.height}{done.format ? ` · ${done.format}` : ''}{done.loudness ? ` · ${done.loudness.target} LUFS (was ${done.loudness.measured.toFixed(1)})` : ''} · {done.encoder === 'Copied' ? 'picture copied as it was' : `made on ${done.encoder === 'Processor' ? 'the processor' : `the ${done.encoder} card`}`}
              </span>
              {done.autoDialogue && done.autoDialogue.state !== 'off' && (
                <span className="xw-note">{done.autoDialogue.reason ||
                  ('Lip sync · ' + done.autoDialogue.adjusted + ' of ' + done.autoDialogue.checked +
                   ' phrases adjusted · peak ' + done.autoDialogue.peakSpeedPercent + '%' +
                   (done.autoDialogue.reviewCount ? ' · review ' + done.autoDialogue.reviewCount + ' long phrases' : ''))}</span>
              )}
            </div>
            <RenderedTimeline key={done.path} file={done.path} />
          </div>
        </div>
      ) : running && progress ? (
        <div className="xw-making">
          <div>
            {still('w-full aspect-[2/1] !rounded-[13px]')}
            <div className="flex flex-col gap-3" aria-live="polite">
              <span className="flex items-center gap-2 text-[15px] font-semibold text-slate-100">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-300" />
                {mixing ? 'Mixing the tracks' : autoDialogue && progress.phase === 'encode' && !progress.encoder
                  ? 'Checking dialogue against the video…' : PHASE[progress.phase]}
                {progress.phase === 'encode' && progress.encoder && progress.encoder !== 'Copied' ? ` on ${progress.encoder === 'Processor' ? 'the processor' : `the ${progress.encoder} card`}` : ''}
                <span className="ml-auto font-mono text-[13px] font-normal text-slate-400 tabular-nums">{Math.round(progress.share * 100)} %</span>
              </span>
              <div className="xw-track">
                <i style={{ width: `${Math.round(progress.share * 100)}%` }} />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="xw-two">
          <div>
            <div className="flex items-center gap-4 pt-1 pb-2">
              {still('w-[172px]', { aspectRatio: shape ? `${shape.width} / ${shape.height}` : '16 / 9', ...(shape && shape.height > shape.width && { width: 72 }) })}
              <dl className="xw-facts">
                <dt>Length</dt>
                <dd>
                  <span className="font-mono tabular-nums">{clock(keptLength(kept) + leadIn)}</span>
                  {trim && (
                    <span className="text-amber-300">
                      {' · '}
                      {trim.removed?.length ? `${trim.removed.length} piece${trim.removed.length === 1 ? '' : 's'} cut out` : 'trimmed'}
                    </span>
                  )}
                </dd>
                {size && (
                  <>
                    <dt>Size</dt>
                    <dd className="font-mono tabular-nums">
                      {size.width}×{size.height}
                    </dd>
                  </>
                )}
                <dt>Sound</dt>
                <dd>{sound}</dd>
              </dl>
            </div>
            {/* Presets (pack 3): where the file goes, in one click; the user's own after the ready-made ones. */}
            <Group
              title="Preset"
              end={
                presetName === null ? (
                  <button type="button" onClick={() => setPresetName(activePreset ? `${activePreset.name} (mine)` : '')} title="Keep these settings as a preset of your own" className="xw-b plain small">
                    <Save className="w-4 h-4" /> Save as preset
                  </button>
                ) : (
                  <>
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
                      className="xw-field w-40"
                    />
                    <button type="button" onClick={saveOwnPreset} disabled={!presetName.trim()} className="xw-b small">
                      Save
                    </button>
                    <button type="button" onClick={() => setPresetName(null)} aria-label="Cancel" className="xw-i">
                      <X className="w-4 h-4" />
                    </button>
                  </>
                )
              }
            >
              <div className="xw-presets" role="group" aria-label="Presets">
                {presets.map((p) => {
                  const on = activePreset?.id === p.id;
                  return (
                    <span key={p.id} className={`xw-preset ${on ? 'on' : ''}`}>
                      <button type="button" aria-pressed={on} title={p.note} onClick={() => pickPreset(p)}>
                        <span className="xw-shape" aria-hidden="true">
                          <i style={p.shape === '9:16' ? { width: 12, height: 21 } : { width: 23, height: 13 }} />
                        </span>
                        <span>{p.name}</span>
                      </button>
                      {p.own && (
                        <button type="button" onClick={() => dropOwnPreset(p.id)} title={`Delete the preset “${p.name}”`} aria-label={`Delete the preset ${p.name}`} className="px-1.5 text-slate-500 hover:text-rose-300 cursor-default">
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              {activePreset?.shape === '9:16' && frame?.ratio !== '9:16' ? (
                <p className="mt-2 flex items-start gap-1.5 text-[12px] text-amber-300">
                  <TriangleAlert className="w-4 h-4 shrink-0" />
                  The picture is {frame && frame.ratio !== 'source' ? frame.ratio : 'the video’s own shape'}: set the Frame to 9:16 (the shape chip over the picture) for a reel.
                </p>
              ) : (
                <p className="xw-note mt-2">{activePreset ? activePreset.note : `Custom · ${describeSettings({ ...settings, burn })}`}</p>
              )}
            </Group>
            <Group title="Save">
              <ArchiveSaveTo role="output" className="mb-2" />
              <div className="xw-box">
                {!archived && (
                  <>
                    <div className="xw-row wide">
                      <label htmlFor="video-export-name" className="name">File name</label>
                      <span className="grow">
                        <input id="video-export-name" value={name} onChange={(e) => setName(e.target.value)} className="xw-field flex-1" />
                        <span className="pr-1.5 text-[12px] text-slate-500">.{ext}</span>
                      </span>
                    </div>
                    <div className="xw-row wide" title={picked && picked === joinPath(folder.trim(), name.trim() || defaultName, ext) ? 'Saved as you picked it; a file already there is replaced.' : 'A name already in that folder gets a number.'}>
                      <label htmlFor="video-export-folder" className="name">Save in</label>
                      <span className="grow">
                        <input
                          id="video-export-folder"
                          value={folder}
                          onChange={(e) => {
                            setFolder(e.target.value);
                            setPicked(null);
                          }}
                          spellCheck={false}
                          placeholder="Documents\DHVANI\Videos"
                          className="xw-field flex-1 font-mono !text-[12px]"
                        />
                        <button type="button" onClick={browse} disabled={browsing} title="Pick the folder and name in the Save dialog" className="xw-b small">
                          {browsing && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Browse…
                        </button>
                      </span>
                    </div>
                  </>
                )}
                {!archived && queueInfo && !auto && (
                  <Row name="Batch delivery" title="The same video in several presets: each goes in the render queue">
                    <button type="button" aria-haspopup="dialog" aria-expanded={batchAt !== null} onClick={(e) => setBatchAt(batchAt ? null : e.currentTarget)} className="xw-b small">
                      {batch.length ? `${batch.length} format${batch.length === 1 ? '' : 's'}` : 'Pick formats'}
                    </button>
                  </Row>
                )}
                {!archived && host && !auto && (
                  <Row name="Sound plug-in (VST3)" hint={plugin ? 'Dub only · plugin defaults · direct export only' : undefined}>
                    {plugin && (
                      <label className="flex items-center gap-2 text-[12px]">
                        Wet <input type="range" min={0} max={1} step={0.01} value={wet} onChange={(e) => setWet(+e.target.value)} className="w-20 accent-indigo-500" />
                        <span className="w-9 text-right tabular-nums">{Math.round(wet * 100)}%</span>
                      </label>
                    )}
                    <button type="button" className="xw-b small" onClick={async()=>{try{const p=await host.choose();if(p)selectPlugin(p)}catch(err){onError(err)}}}>{plugin?.name ?? 'Choose…'}</button>
                    {plugin && <button type="button" className="xw-i" aria-label="Remove the plug-in" title="Remove" onClick={() => selectPlugin(null)}><X className="w-4 h-4" /></button>}
                  </Row>
                )}
              </div>
            </Group>
          </div>
          <div>
            <Group title="Picture">
              <div className="xw-box">
                <Row name="Format">
                  <Pick label="Format" value={settings.codec} onChange={(v) => change({ codec: v as ExportSettings['codec'] })} menuWidth={320} options={CODECS.map((c) => ({ value: c.value, label: c.label, description: c.note }))} />
                </Row>
                <Row name="Size">
                  <Pick
                    label="Size"
                    value={height}
                    onChange={(v) => change({ height: v === 'same' ? null : Number(v) })}
                    options={[{ value: 'same', label: shape ? `Same as the video · ${shape.width}×${shape.height}` : 'Same as the video' }, ...heights.map((h) => ({ value: String(h), label: `${h}p` }))]}
                  />
                </Row>
                <Row name="Frame rate">
                  <Pick label="Frame rate" value={settings.fps === null ? 'same' : String(settings.fps)} onChange={(v) => change({ fps: v === 'same' ? null : Number(v) })} options={[{ value: 'same', label: 'Same as the video' }, ...FRAME_RATES.map((f) => ({ value: String(f), label: `${f} fps` }))]} />
                </Row>
                <Row name="Quality">
                  <Choice label="Quality" value={quality} onChange={(q) => change({ quality: q })} options={[{ value: 'small', label: 'Small' }, { value: 'standard', label: 'Standard' }, { value: 'high', label: 'High' }]} />
                </Row>
                {!proRes && (
                  <Row name="Bitrate">
                    <Pick label="Bitrate" value={settings.bitrateMbps === null ? 'auto' : String(settings.bitrateMbps)} onChange={(v) => change({ bitrateMbps: v === 'auto' ? null : Number(v) })} options={[{ value: 'auto', label: 'Auto, by quality' }, ...BITRATES.map((b) => ({ value: String(b), label: `${b} Mbps` }))]} />
                  </Row>
                )}
              </div>
            </Group>
            <Group title={mix.master?.layout ? `Sound · ${mix.master.layout}` : 'Sound'}>
              <div className="xw-box">
                <Row name="Mix" title="Set in the Audio panel">
                  <span className="value">{mixed}</span>
                </Row>
                <Row name="Audio">
                  {proRes ? (
                    <span className="value">PCM 24-bit, no loss</span>
                  ) : (
                    <Pick label="Audio bitrate" value={String(settings.audioKbps)} onChange={(v) => change({ audioKbps: Number(v) })} options={AUDIO_KBPS.map((k) => ({ value: String(k), label: `${settings.codec === 'vp9' ? 'Opus' : 'AAC'} ${k} kbps` }))} />
                  )}
                </Row>
                <Row name="Sample rate">
                  <Pick
                    label="Sample rate"
                    value={String(settings.codec === 'vp9' || surround ? 48000 : settings.sampleRate)}
                    onChange={(v) => change({ sampleRate: Number(v) })}
                    options={surround ? [{ value: '48000', label: '48 kHz (PCM)' }] : settings.codec === 'vp9' ? [{ value: '48000', label: '48 kHz (Opus)' }] : [{ value: '0', label: 'Dub’s own rate' }, { value: '48000', label: '48 kHz' }, { value: '44100', label: '44.1 kHz' }]}
                  />
                </Row>
                <Row name="Loudness" title="A loudness target for the file: off unless you pick one">
                  <Pick label="Loudness" value={settings.loudness ?? 'off'} onChange={(v) => change({ loudness: v as ExportLoudness })} menuWidth={330} options={LOUDNESS_OPTIONS.map((o) => ({ value: o.value, label: o.label, description: o.hint }))} />
                </Row>
              </div>
            </Group>
            <Group title={editOnly ? 'Captions' : 'Captions and lip sync'}>
              <div className="xw-box">
                <Row name="Captions" title="Drawn over the picture, as the Look tab sets them">
                  <Choice label="Captions" value={burn ? 'on' : 'off'} onChange={(v) => change({ burn: v === 'on' })} options={[{ value: 'on', label: 'On the picture', disabled: captions.length === 0 }, { value: 'off', label: 'None' }]} />
                </Row>
                {!editOnly && (
                  <Row name={pauseOnly ? 'Match pauses only' : 'Auto dialogue sync'} hint={pauseOnly ? 'The dialogue is already retimed' : 'Phrases at 100–110 % to meet the lips'}>
                    <Switch label="Lip sync" on={autoDialogue} onChange={setAutoDialogue} />
                  </Row>
                )}
                {autoDialogue && tools && tools.state !== 'ready' && tools.state !== 'unmanaged' && (
                  <Row
                    name={
                      tools.state === 'installing'
                        ? 'Setting up the lip sync tools…'
                        : tools.state === 'downloading'
                          ? `Downloading the lip sync tools · ${Math.round((tools.progress ?? 0) * 100)}% of ${videoToolsMb(tools)} MB`
                          : tools.state === 'failed'
                            ? tools.error || 'The download failed.'
                            : `Lip sync needs a one-time download · ${videoToolsMb(tools)} MB`
                    }
                  >
                    {tools.state === 'downloading' || tools.state === 'installing' ? (
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin shrink-0" aria-hidden="true" />
                    ) : (
                      <button type="button" onClick={() => void installTools()} className="xw-b small">
                        {tools.state === 'failed' ? 'Retry' : 'Download'}
                      </button>
                    )}
                  </Row>
                )}
              </div>
            </Group>
          </div>
        </div>
      )}
      {batchAt && (
        <AnchoredPopover anchor={batchAt} onClose={() => setBatchAt(null)} width={260} height={400} fitContent label="Batch delivery">
          <div className="p-2 flex flex-col text-[12.5px] text-slate-200">
            {presets.map((p) => (
              <label key={p.id} title={p.note} className="h-8 px-2 shrink-0 flex items-center gap-2.5 rounded-md hover:bg-white/5 cursor-default">
                <input type="checkbox" className="w-4 h-4 accent-indigo-500" checked={batch.includes(p.id)} onChange={(e) => setBatch(e.target.checked ? [...batch, p.id] : batch.filter((id) => id !== p.id))} />
                {p.name}
              </label>
            ))}
            <button
              type="button"
              disabled={!dub || !batch.length || running}
              onClick={() => {
                queueBatch();
                setBatchAt(null);
              }}
              className="xw-b main small m-1 mt-2"
            >
              Queue selected formats
            </button>
          </div>
        </AnchoredPopover>
      )}
    </ExportPage>
  );
};

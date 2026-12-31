import React, { useEffect, useMemo, useRef, useState } from 'react';
import { exportChannelWavs, makeRenderedTimeline, openInResolveFree, openInResolveStudio, resolveStatus, RESOLVE_PAGES, type ResolvePage } from '../services/davinciExport';
import { Check, Loader2, Save, TriangleAlert, X } from 'lucide-react';
import { ExportPage, flipFile, pickFiles, useExportTicks, type ExportFile } from './ExportNav';
import { Choice, Group, More, Pick, Row, Switch, Tick } from './ExportParts';
import { joinPath as archiveJoin, loggedToArchive, prepareArchive, readArchiveStatus, revealInArchive, useArchive } from '../services/archive';
import { exportSize, exportVideoMp4, heightFor, heightsFor, largerBy, revealExportedVideo, splitVideoPath, type ExportQuality, type TrackStem, type VideoExportProgress, type VideoExportResult } from '../services/videoExport';
import { pictureSize } from '../services/followPicture';
import { isMasterCodec, AUDIO_KBPS, BITRATES, BUILT_IN_PRESETS, CODECS, DEFAULT_SETTINGS, FRAME_RATES, LOUDNESS_OPTIONS, cleanSettings, codecExt, describeSettings, keepExportSettings, readExportSettings, readOwnPresets, sameSettings, writeOwnPresets, type ExportLoudness, type ExportPreset, type ExportSettings } from '../services/exportPresets';
import { TakenError, clearRun, startRun, stopRun, type Made } from '../services/exportRun';
import { exportPlace, megabytes, type MakeAt } from '../services/exportPlace';
import { addToQueue } from '../services/renderQueue';
import type { CaptionCue, CaptionStyle } from '../services/captionStyle';
import { duckedTracks, keptLength, type SaidWord, type VideoInsert, type VideoMix, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import type { TextItem } from '../services/textOverlay';
import { cropPath, cropSize, type VideoFrame } from '../services/videoFrame';
import type { VideoLook } from '../services/videoLooks';
import type { CutFx } from '../services/cutFx';
import type { PlacedFade } from '../services/v1Fades';
import type { ClipKeys, ClipTransform } from '../services/videoEdit';
import { useVideoTools, videoToolsMb } from '../services/videoTools';

/*
 * Video in the Export window, from Video edit: the video with the synced dub in
 * place of its sound and the captions drawn over it as the preview shows them,
 * cut to the kept stretch. A preset says where it is going; several ticked make
 * a video each. What is seldom changed (format, bitrate, sample rate…) is under
 * More, and making any change there makes it a Custom one.
 */

/** The settings that are no preset's. */
const CUSTOM = 'custom';

/** 3725 -> "1:02:05", 65 -> "1:05" */
const clock = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const PHASE: Record<VideoExportProgress['phase'], string> = {
  person: 'Cutting out the person',
  captions: 'Drawing the captions',
  upload: 'Reading the video and the dub',
  effects: 'Drawing the effects on the video',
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
        <Row name="Resolve master" hint="One clip with the rendered effects and mix. Keep the video beside its FCPXML; for separate tracks export for DaVinci Resolve.">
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
  /** V1's pieces where the user put them; null while V1 is whole. */
  runs?: import('../services/v1Runs').V1Runs | null;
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
  /** V1's fades, as they play. */
  v1Fades?: PlacedFade[];
  transform?: ClipTransform | null;
  /** V1's keyframes, on the dub's clock. */
  transformKeys?: ClipKeys | null;
  /** The MP4's shape and its window (the Frame tab). */
  frame?: VideoFrame;
  /** How many tracks of outside audio (music, sounds) Edit timing has. */
  trackCount?: number;
  /** Each track alone at its level, rendered when the export starts. */
  loadTracks?: () => Promise<TrackStem[]>;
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
}> = ({ auto = null, queueInfo = null, editOnly = false, onClose, loadVideo, videoName, videoUrl, inserts, videoTracks, insertLimit, dub, pauseOnly = false, audioReady, captions, words, style, trim, runs = null, leadIn = 0, length, videoSize, defaultName, mix, texts = [], looks = [], cutFx = [], v1Fades = [], transform = null, transformKeys = null, frame, trackCount = 0, loadTracks, onError }) => {
  /** What the next export starts with: an AI app's or the queue's own, else the last one's. */
  const startWith = (): ExportSettings => {
    const start = auto?.settings ? cleanSettings(auto.settings) : auto?.quality ? { ...DEFAULT_SETTINGS, quality: auto.quality } : readExportSettings();
    return { ...start, burn: start.burn && captions.length > 0 };
  };
  const [ownPresets, setOwnPresets] = useState<ExportPreset[]>(readOwnPresets);
  const presets = useMemo(() => [...BUILT_IN_PRESETS, ...ownPresets], [ownPresets]);
  // Captions are set on their own row, so a preset stays lit with or without them.
  const presetOf = (s: ExportSettings, list = presets) => list.find((p) => sameSettings({ ...p.settings, burn: s.burn }, s)) ?? null;
  const ownBurn = (s: ExportSettings) => s.burn && captions.length > 0;

  // What the video is made as (pack 3): with one ticked, its settings as they stand here; with several, each preset's own.
  const [settings, setSettings] = useState<ExportSettings>(startWith);
  /** The settings that are no preset's, kept while others are ticked. */
  const [custom, setCustom] = useState<ExportSettings | null>(() => (presetOf(settings) ? null : settings));
  /** Captions with several ticked: as each preset has them, or the same on all. */
  const [captionsOn, setCaptionsOn] = useState<'own' | 'on' | 'off'>('own');
  const ticks = useExportTicks();
  const there = [...presets.map((p) => p.id), CUSTOM];
  const picked = there.filter((id) => ticks.picks.video?.includes(id));
  // Opened, or ticked, with nothing picked yet (or a preset that was deleted): the last export's.
  useEffect(() => {
    if (auto) return;
    const first = startWith();
    const only = picked.length === 1 ? presets.find((p) => p.id === picked[0]) : null;
    const now = only ? { ...only.settings, burn: first.burn } : first;
    setSettings(now);
    if (!presetOf(now)) setCustom(now);
    if (picked.length === 0) pickFiles('video', [presetOf(now)?.id ?? CUSTOM]);
    // Once, and again when an AI app's export is over and the window is the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto === null, picked.length === 0 && ticks.on.includes('video')]);
  const change = (patch: Partial<ExportSettings>) => {
    const next = cleanSettings({ ...settings, ...patch });
    setSettings(next);
    const preset = presetOf(next);
    if (!preset) setCustom(next);
    pickFiles('video', [preset?.id ?? CUSTOM]);
  };
  const flip = (id: string) => {
    const now = ticks.on.includes('video') ? picked : [];
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    // Down to one: its settings are the ones shown and changed.
    if (next.length === 1) {
      const preset = presets.find((p) => p.id === next[0]);
      if (preset) setSettings({ ...preset.settings, burn: ownBurn(preset.settings) });
      else if (custom) setSettings(custom);
    }
    flipFile('video', id, there);
  };
  const several = picked.length > 1;
  const burn = ownBurn(settings);
  /** Every video that is ticked, with what it is made as. */
  const videos = picked.map((id) => {
    const preset = presets.find((p) => p.id === id) ?? null;
    if (!several) return { id, name: preset?.name ?? 'Custom', settings: { ...settings, burn } };
    const own = preset?.settings ?? custom ?? settings;
    return { id, name: preset?.name ?? 'Custom', settings: { ...own, burn: captionsOn === 'own' ? ownBurn(own) : captionsOn === 'on' && captions.length > 0 } };
  });

  const [presetName, setPresetName] = useState<string | null>(null);
  const saveOwnPreset = () => {
    const nameNow = presetName?.trim();
    if (!nameNow) return;
    const mine = { id: crypto.randomUUID(), name: nameNow, note: describeSettings(settings), settings, own: true };
    const next = [...ownPresets.filter((p) => p.name !== nameNow), mine];
    setOwnPresets(next);
    writeOwnPresets(next);
    setPresetName(null);
    pickFiles('video', [presetOf(settings, [...BUILT_IN_PRESETS, ...next])?.id ?? mine.id]);
  };
  const dropOwnPreset = (id: string) => {
    const next = ownPresets.filter((p) => p.id !== id);
    setOwnPresets(next);
    writeOwnPresets(next);
    if (!picked.includes(id)) return;
    // Its settings are still there, as Custom, when it was the only one.
    if (!several) setCustom(settings);
    pickFiles('video', several ? picked.filter((x) => x !== id) : [CUSTOM]);
  };

  const [autoDialogueOn, setAutoDialogue] = useState(auto?.autoDialogue ?? true);
  // Edit only has no dub to time to the speaker: lip sync never runs.
  const autoDialogue = autoDialogueOn && !editOnly;
  const { status: tools, install: installTools } = useVideoTools();
  /** Its row, once shown, stays while the window is open: gone when the download is done, it moved what is under it. */
  const toolsAsked = useRef(false);
  if (tools && tools.state !== 'ready' && tools.state !== 'unmanaged') toolsAsked.current = true;
  // While the project's archive is on, the video's name and folder are the archive's: it has a place for one.
  const { plan: archivePlan } = useArchive();
  const archiveOutput = archivePlan.active && archivePlan.target ? archivePlan.files.find((f) => f.role === 'output') : undefined;
  const archived = archiveOutput && archivePlan.target ? { ...archiveOutput, target: archivePlan.target, folderPath: archiveJoin(archivePlan.target, archiveOutput.folder) } : null;

  // The sound is set in the Mix tab; this window only says what it will be.
  const withTracks = mix.tracks;
  const dips = duckedTracks(mix).filter((t) => (t === 'music' ? withTracks && trackCount > 0 : mix.original));
  const kept = trim ?? { start: 0, end: length };
  // With a Frame, the MP4 is the window's shape: sized from the window, not the whole picture.
  const framed = frame && frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : null;
  /** A stretch of V1 made larger (Fix the picture): the MP4 may be as large. */
  const [larger, setLarger] = useState(1);
  useEffect(() => {
    let gone = false;
    const own = (inserts ?? []).filter((c) => c.track === 1 && !c.still && !c.off);
    void Promise.all(own.map((c) => pictureSize(c.file))).then((sizes) => !gone && setLarger(largerBy(videoSize, sizes)));
    return () => {
      gone = true;
    };
  }, [inserts, videoSize]);
  const heights = useMemo(
    () => heightsFor(videoSize, larger),
    [videoSize, larger]
  );
  /** Lines tall, or null for the video's own (never larger than it). */
  const heightOf = (s: ExportSettings) => heightFor(s.height, videoSize, larger);
  const surround = mix.master?.layout === '7.1.4';
  const layoutError = surround && (auto ? [{ settings }] : videos).some((v) => v.settings.codec !== 'prores') ? 'Choose ProRes MOV for 7.1.4 PCM, or change the layout in Mix.' : null;
  const blocked = layoutError ?? (!dub ? 'The synced dub is not here yet: Sync first.' : !audioReady ? 'Audio edit is still saving your last edit into the dub.' : !videoSize ? 'Reading the video…' : null);

  const host = (window as Window & { dhvaniVst?: { choose: () => Promise<{ id: string; name: string } | null>; render: (id: string, data: Uint8Array, wet: number) => Promise<Uint8Array> } }).dhvaniVst;
  const [plugin, selectPlugin] = useState<{ id: string; name: string } | null>(null);
  const [wet, setWet] = useState(1);

  /** Makes one video. `toArchive`: the one that goes into the project's archive while that is on; one already there is only replaced when the user says so. */
  const makeVideo = async (as: ExportSettings, { name, folder, signal, share, step }: MakeAt, toArchive: boolean, replace = false): Promise<Made & { result: VideoExportResult }> => {
    if (!dub || !videoSize) throw new Error(blocked ?? 'The video is not ready yet.');
    const into = toArchive ? archived : null;
    const report = (p: VideoExportProgress) => {
      share(p.share);
      step(
        autoDialogue && p.phase === 'encode' && !p.encoder
          ? 'Checking dialogue against the video…'
          : `${PHASE[p.phase]}${p.phase === 'encode' && p.encoder && p.encoder !== 'Copied' ? ` on ${p.encoder === 'Processor' ? 'the processor' : `the ${p.encoder} card`}` : ''}`
      );
      auto?.onProgress?.(p);
    };
    // Archive on: the MP4 is the archive's Output, in its Video Output folder. Looked at first, before anything is made.
    if (into) {
      const at = await readArchiveStatus(into.target, [into]).catch(() => null);
      if (at?.files[0]?.exists && !replace)
        throw new TakenError(auto ? `${into.name} is already in the archive's Video Output; it is not replaced without the user.` : 'In the archive already: left as it was', (ctx) =>
          makeVideo(as, { ...ctx, name, folder }, toArchive, true)
        );
      await prepareArchive();
    }
    report({ phase: as.burn ? 'captions' : 'upload', share: 0, encoder: null });
    let tracks: TrackStem[] = [];
    if (withTracks && trackCount > 0 && loadTracks) {
      step('Mixing the tracks');
      tracks = await loadTracks();
      signal.throwIfAborted();
    }
    const video = await loadVideo();
    let soundtrack = dub;
    if (!auto && plugin && host && wet) {
      if (dub.size > 268435456) throw new Error('The VST3 input limit is 256 MiB.');
      step(`Running ${plugin.name}`);
      const processed = await host.render(plugin.id, new Uint8Array(await dub.arrayBuffer()), wet);
      soundtrack = new Blob([new Uint8Array(processed)], { type: 'audio/wav' });
    }
    signal.throwIfAborted();
    const result = await exportVideoMp4({
      video,
      videoName,
      inserts,
      videoTracks,
      insertLimit,
      dub: soundtrack,
      autoDialogue,
      pauseOnly,
      captions,
      words,
      style,
      burn: as.burn,
      trim: kept,
      runs,
      leadIn,
      size: exportSize(framed ?? videoSize, heightOf(as), larger),
      quality: as.quality,
      format: as,
      name: (into?.name ?? name).replace(/\.(mp4|mov|webm)$/i, ''),
      folder: into ? into.folderPath : folder.trim() || null,
      replace: Boolean(into) && replace,
      tracks,
      texts,
      looks,
      cutFx,
      v1Fades,
      transform,
      transformKeys,
      crop: framed && frame ? { width: framed.width, height: framed.height, path: cropPath(frame, videoSize, framed, kept) } : null,
      duck: mix.duck,
      duckDb: mix.duckDb,
      master: mix.master,
      sound: mix.sound,
      originalDb: mix.original ? mix.originalDb : null,
      signal,
      onProgress: report,
    });
    if (into) await loggedToArchive('output', result.path, result.bytes);
    const lips = result.autoDialogue;
    return {
      result,
      name: result.path.split(/[\\/]/).pop(),
      reveal: () => (into ? revealInArchive(result.path) : revealExportedVideo(result.path)),
      note: [
        into ? 'In the archive' : null,
        megabytes(result.bytes),
        clock(result.duration),
        `${result.width}×${result.height}`,
        result.format,
        result.loudness ? `${result.loudness.target} LUFS (was ${result.loudness.measured.toFixed(1)})` : null,
        result.encoder === 'Copied' ? 'picture copied as it was' : `made on ${result.encoder === 'Processor' ? 'the processor' : `the ${result.encoder} card`}`,
        lips && lips.state !== 'off'
          ? lips.reason || `lip sync: ${lips.adjusted} of ${lips.checked} phrases adjusted, peak ${lips.peakSpeedPercent}%${lips.reviewCount ? `, review ${lips.reviewCount} long phrases` : ''}`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
      more: /\.(mp4|mov)$/i.test(result.path) ? <RenderedTimeline key={result.path} file={result.path} /> : undefined,
    };
  };

  const files: ExportFile[] = videos.map((v, i) => {
    const ext = codecExt(v.settings.codec);
    return {
      id: v.id,
      tag: ext.toUpperCase(),
      title: v.name,
      name: (base) => `${base}${several ? ` (${v.name.replace(/:/g, 'x')})` : ''}.${ext}`,
      make: (at) => {
        keepExportSettings(settings);
        return makeVideo(v.settings, at, Boolean(archived) && i === 0);
      },
    };
  });

  // An AI app's export, or the render queue's, starts once the dub and the video are ready, once.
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
    const name = `${auto.name?.trim() || defaultName}.${codecExt(settings.codec)}`;
    let result: VideoExportResult | undefined;
    const making = startRun([
      {
        kind: 'video',
        name,
        make: async (ctx) => {
          const made = await makeVideo({ ...settings, burn }, { ...ctx, name, folder: auto.folder?.trim() || exportPlace().folder }, Boolean(archived));
          result = made.result;
          return made;
        },
      },
    ]);
    if (!making) {
      auto.onDone({ error: 'Another export is still being made.' });
      return;
    }
    void making.then(({ items }) => {
      const error = result ? undefined : items[0]?.error ?? 'The user stopped the MP4.';
      auto.onDone(error ? { error } : { result });
      // The queue shows its own list; an AI app's file stays on screen.
      if (auto.queueItemId) clearRun();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, blocked, layoutError]);
  // Stop in the render queue stops the one it is making.
  useEffect(() => {
    if (!auto?.queueItemId) return;
    window.addEventListener('dhvani:queue-stop', stopRun);
    return () => window.removeEventListener('dhvani:queue-stop', stopRun);
  }, [auto?.queueItemId]);

  const queueVideos = () => {
    if (!queueInfo) return '';
    const { name, folder } = exportPlace();
    const base = name.trim() || defaultName;
    for (const v of videos)
      addToQueue({ jobId: queueInfo.jobId, project: queueInfo.project, presetName: v.name, settings: v.settings, autoDialogue, name: several ? `${base} (${v.name.replace(/:/g, 'x')})` : base, folder: folder.trim() });
    keepExportSettings(settings);
    return several ? `${videos.length} videos are in the queue.` : `${base}.${codecExt(videos[0].settings.codec)} is in the queue.`;
  };

  const sound = editOnly
    ? withTracks && trackCount > 0 ? `the video's own and ${trackCount} track${trackCount === 1 ? '' : 's'}` : "the video's own"
    : withTracks && trackCount > 0 ? `the dub and ${trackCount} track${trackCount === 1 ? '' : 's'}` : mix.original ? 'the dub over the original' : 'the dub, as you hear it';
  const mixed =
    (editOnly ? "The video's own sound" : 'The dub') +
    (withTracks && trackCount > 0 ? ` + ${trackCount} track${trackCount === 1 ? '' : 's'}` : '') +
    (mix.original && !editOnly ? ` + the video's own at ${mix.originalDb} dB` : '') +
    (dips.length > 0 ? `, ${dips.map((t) => (t === 'music' ? 'music' : 'original')).join(' and ')} dipping under speech` : '');
  const shape = framed ?? videoSize;
  const size = videoSize ? exportSize(framed ?? videoSize, heightOf(settings), larger) : null;
  const proRes = isMasterCodec(settings.codec);
  const one = several ? null : presets.find((p) => p.id === picked[0]) ?? null;
  const wantsReel = presets.some((p) => picked.includes(p.id) && p.shape === '9:16') && frame?.ratio !== '9:16';
  const described = `${describeSettings({ ...settings, burn })}`;

  return (
    <ExportPage
      kind="video"
      files={files}
      about={several ? `${videos.length} videos` : `${videos[0]?.name ?? 'Custom'} · ${burn ? 'captions on it' : 'no captions'}`}
      blocked={auto ? null : blocked}
      queue={queueInfo && dub && !auto ? queueVideos : undefined}
      onClose={onClose}
    >
      <div className="flex items-center gap-4 pt-1.5 pb-1">
        {videoUrl && (
          <span
            className="xw-still"
            style={{ width: shape && shape.height > shape.width ? 58 : 160, aspectRatio: shape ? `${shape.width} / ${shape.height}` : '16 / 9' }}
            aria-hidden="true"
          >
            <video src={`${videoUrl}#t=${Math.min(kept.start + 1, Math.max(kept.start, kept.end - 0.1)).toFixed(2)}`} muted playsInline preload="metadata" tabIndex={-1} />
          </span>
        )}
        <dl className="xw-facts">
          <dt>Length</dt>
          <dd>
            <span className="tabular-nums">{clock(keptLength(kept) + leadIn)}</span>
            {trim && (
              <span className="text-amber-300">
                {' · '}
                {trim.removed?.length ? `${trim.removed.length} piece${trim.removed.length === 1 ? '' : 's'} cut out` : 'trimmed'}
              </span>
            )}
          </dd>
          {size && !several && (
            <>
              <dt>Size</dt>
              <dd className="tabular-nums">
                {size.width}×{size.height}
              </dd>
            </>
          )}
          <dt>Sound</dt>
          <dd>{sound}</dd>
        </dl>
      </div>
      {/* Presets (pack 3): where the file goes, in one click; the user's own after the ready-made ones. */}
      <Group title="Where is it going?" end="Tick more than one for several videos">
        <div className="xw-presets" role="group" aria-label="Presets">
          {[...presets, ...(custom && picked.includes(CUSTOM) ? [{ id: CUSTOM, name: 'Custom', note: described, settings: custom } as ExportPreset] : [])].map((p) => {
            const on = ticks.on.includes('video') && picked.includes(p.id);
            return (
              <span key={p.id} className={`xw-preset ${on ? 'on' : ''}`}>
                <button type="button" role="checkbox" aria-checked={on} title={p.note} onClick={() => flip(p.id)}>
                  <span className="xw-shape" aria-hidden="true">
                    <i style={p.shape === '9:16' ? { width: 12, height: 21 } : { width: 23, height: 13 }} />
                  </span>
                  <span>{p.name}</span>
                </button>
                {p.own && (
                  <button type="button" onClick={() => dropOwnPreset(p.id)} title={`Delete the preset “${p.name}”`} aria-label={`Delete the preset ${p.name}`} className="drop">
                    <X className="w-3 h-3" />
                  </button>
                )}
                <Tick on={on} />
              </span>
            );
          })}
        </div>
        {wantsReel && (
          <p className="mt-2 flex items-start gap-1.5 text-[12px] text-amber-300">
            <TriangleAlert className="w-4 h-4 shrink-0" />
            The picture is {frame && frame.ratio !== 'source' ? frame.ratio : 'the video’s own shape'}: set the Frame to 9:16 (the shape chip over the picture) for a reel.
          </p>
        )}
      </Group>
      <Group title={several ? 'On every video' : editOnly ? 'Captions' : 'Captions and lip sync'}>
        <div className="xw-box">
          <Row name="Captions" title="Drawn over the picture, as the Look tab sets them">
            {several ? (
              <Choice
                label="Captions"
                value={captionsOn}
                onChange={(v) => setCaptionsOn(v as typeof captionsOn)}
                options={[
                  { value: 'own', label: 'As each preset', title: 'Master ProRes, UHD HEVC and Broadcast have none; the others do' },
                  { value: 'on', label: 'On the picture', disabled: captions.length === 0 },
                  { value: 'off', label: 'None' },
                ]}
              />
            ) : (
              <Choice
                label="Captions"
                value={burn ? 'on' : 'off'}
                onChange={(v) => setSettings((now) => ({ ...now, burn: v === 'on' }))}
                options={[
                  { value: 'on', label: 'On the picture', disabled: captions.length === 0 },
                  { value: 'off', label: 'None' },
                ]}
              />
            )}
          </Row>
          {!editOnly && (
            <Row name={pauseOnly ? 'Match pauses only' : 'Auto dialogue sync'} title={pauseOnly ? 'The dialogue is already retimed' : 'Phrases at 100–110 % to meet the lips'}>
              <Switch label="Lip sync" on={autoDialogue} onChange={setAutoDialogue} />
            </Row>
          )}
          {autoDialogue && tools && tools.state !== 'unmanaged' && (tools.state !== 'ready' || toolsAsked.current) && (
            <Row
              name={
                tools.state === 'ready'
                  ? 'The lip sync tools are ready'
                  : tools.state === 'installing'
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
              ) : tools.state === 'ready' ? (
                <Check className="w-4 h-4 mr-1.5 text-emerald-300 shrink-0" aria-hidden="true" />
              ) : (
                <button type="button" onClick={() => void installTools()} className="xw-b small">
                  {tools.state === 'failed' ? 'Retry' : 'Download'}
                </button>
              )}
            </Row>
          )}
        </div>
      </Group>
      <More value={several ? 'Each video uses its own preset’s settings' : one ? one.note : described} disabled={several}>
        <div className="xw-two">
          <Group
            title="Picture"
            end={
              presetName === null ? (
                <button type="button" onClick={() => setPresetName(one ? `${one.name} (mine)` : '')} title="Keep these settings as a preset of your own" className="xw-b plain small">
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
                    className="xw-field w-32"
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
            <div className="xw-box">
              <Row name="Format">
                <Pick label="Format" value={settings.codec} onChange={(v) => change({ codec: v as ExportSettings['codec'] })} menuWidth={320} options={CODECS.map((c) => ({ value: c.value, label: c.label, description: c.note }))} />
              </Row>
              <Row name="Size">
                <Pick
                  label="Size"
                  value={heightOf(settings) === null ? 'same' : String(heightOf(settings))}
                  onChange={(v) => change({ height: v === 'same' ? null : Number(v) })}
                  options={[{ value: 'same', label: shape ? `Same as the video · ${shape.width}×${shape.height}` : 'Same as the video' }, ...heights.map((h) => ({ value: String(h), label: `${h}p` }))]}
                />
              </Row>
              <Row name="Frame rate">
                <Pick label="Frame rate" value={settings.fps === null ? 'same' : String(settings.fps)} onChange={(v) => change({ fps: v === 'same' ? null : Number(v) })} options={[{ value: 'same', label: 'Same as the video' }, ...FRAME_RATES.map((f) => ({ value: String(f), label: `${f} fps` }))]} />
              </Row>
              <Row name="Quality">
                <Choice low label="Quality" value={settings.quality} onChange={(q) => change({ quality: q })} options={[{ value: 'small', label: 'Small' }, { value: 'standard', label: 'Standard' }, { value: 'high', label: 'High' }]} />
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
              <Row name="Mix" title={`${mixed}. Set in the Audio panel.`}>
                <span className="value truncate">{mixed}</span>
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
              {host && (
                <Row name="Sound plug-in (VST3)" hint={plugin ? 'Dub only · plugin defaults · not in the queue' : undefined}>
                  {plugin && (
                    <label className="flex items-center gap-2 text-[12px]">
                      Wet <input type="range" min={0} max={1} step={0.01} value={wet} onChange={(e) => setWet(+e.target.value)} className="w-16 accent-indigo-500" />
                      <span className="w-9 text-right tabular-nums">{Math.round(wet * 100)}%</span>
                    </label>
                  )}
                  <button type="button" className="xw-b small" onClick={() => host.choose().then((p) => p && selectPlugin(p)).catch(onError)}>
                    {plugin?.name ?? 'Choose…'}
                  </button>
                  {plugin && (
                    <button type="button" className="xw-i" aria-label="Remove the plug-in" title="Remove" onClick={() => selectPlugin(null)}>
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </Row>
              )}
            </div>
          </Group>
        </div>
      </More>
    </ExportPage>
  );
};

import { PlainSelect } from './PlainSelect';
import { useExportSide } from './ExportNav';
import { stillTracks, type ScreenStill } from '../services/screenTextStills';
import type { VideoFrame } from '../services/videoFrame';
import { archiveFolderFor, prepareArchive } from '../services/archive';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Flag, FolderOpen, FolderOutput, Loader2, RefreshCw, X } from 'lucide-react';
import { CenteredPanel } from './CenteredPanel';
import { DhvaniApiError } from '../services/apiClient';
import { Select } from './Select';
import type { SyncReport } from '../services/syncService';
import type { SyncEdits } from '../services/syncEditModel';
import {
  DAVINCI_FPS,
  type DavinciExportResult,
  type DavinciInserts,
  type DavinciVideoTransform,
  type DavinciFps,
  type DavinciPrefs,
  type ResolveStatus,
  davinciTracks,
  defaultDavinciFolder,
  exportForDavinci,
  freshDavinciFolder,
  isTimecode,
  isVideoFile,
  lineNote,
  loadDavinciPrefs,
  RESOLVE_PAGES, type ResolvePage,
  openInResolveFree,
  openInResolveStudio,
  openResolve,
  originalFileName,
  pickDavinciInserts,
  resolveStatus,
  resolveFolderParts,
  resolveFolders,
  revealDavinciFolder,
  saveDavinciPrefs,
} from '../services/davinciExport';

/** The desktop shell's folder picker; absent in a browser, where the path is typed. */
const NO_STILLS: ScreenStill[] = [];
const NO_NOTES: string[] = [];
const desktopFiles = (window as unknown as { dhvaniFiles?: { platform?: string; pickFolder: (start?: string) => Promise<string | null> } }).dhvaniFiles;
const pickFolder = desktopFiles?.pickFolder;

/** Puts text on the clipboard; false when the browser refuses. */
const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
};

/**
 * What each project keeps for this window: the folder picked for it and the
 * name its Resolve project gets. Kept on this computer, by project.
 */
type PerProject = Record<string, { folder?: string; name?: string }>;
const PER_PROJECT_KEY = 'dhvani.davinci.perProject';
const readPerProject = (): PerProject => {
  try {
    const saved = JSON.parse(localStorage.getItem(PER_PROJECT_KEY) || '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
};
const savePerProject = (id: string, patch: { folder?: string; name?: string }) => {
  const all = readPerProject();
  const { [id]: was, ...rest } = all;
  const next = { ...was, ...patch };
  // Newest last; the oldest projects go once there are more than 300.
  const kept = Object.entries(rest).slice(-299);
  try {
    localStorage.setItem(PER_PROJECT_KEY, JSON.stringify(Object.fromEntries([...kept, [id, next]])));
  } catch {
    /* storage full: the window still works, it only forgets */
  }
};

const sectionLabel = 'text-[10.5px] uppercase tracking-wider font-semibold text-slate-500';

/**
 * Export for DaVinci Resolve: the synced dub as a folder Resolve's free
 * version imports with no scripts. An FCPXML timeline (each line a clip in
 * place, a track per speaker, problem lines marked), the dub as a WAV that
 * says its start timecode, and the subtitles as SRT.
 *
 * The window (Mock D · Expert) shows no timeline: Resolve opens its own. It
 * shows the package as a table of tracks, what Resolve gets, and the lines to
 * check with a thin strip of where they fall.
 */
export const DavinciExportWindow: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  fileStem: string;
  report: SyncReport;
  dub: Blob | null;
  stems?: { speaker: string; blob: Blob }[] | null;
  colorOf?: (speaker: string) => string | undefined;
  /** The subtitles timed to the synced dub, built when the export runs; null when there are none. */
  buildSrt: () => string | null;
  subtitleLanguage: string;
  /** Lines changed since the last Sync: the export is the dub as synced, without them. */
  pendingCount?: number;
  /** False when the synced dub has no subtitles to export: the Subtitles choice is off. */
  hasSubtitles?: boolean;
  /** The project's original media: its picture goes on V1, its sound on the guide track. */
  source?: File | null;
  /** The review video's name, when the original has no picture but one was added for review. */
  reviewVideoName?: string | null;
  /** Reads the review video when the export runs. */
  loadReviewVideo?: () => Promise<File | null>;
  /** Video edit's clips on V2 and up and their sound, and the audio tracks added in Edit timing. */
  inserts?: DavinciInserts | null;
  /** V1's picture is off in Video edit: it goes to Resolve turned off. */
  videoOff?: boolean;
  /** The Screen page's replacements in Video edit. */
  screenStills?: ScreenStill[];
  /** Seconds of nothing before the video (the project's lead-in): on the timeline, and before the subtitles. */
  leadIn?: number;
  /** Video edit's V1 Transform (zoom, place, turn, keyframes on the dub's clock): Resolve gets it on V1. */
  videoTransform?: DavinciVideoTransform | null;
  /** Video edit's Frame (9:16, 1:1, 4:5 and where its window sits): Resolve's timeline gets that shape. */
  frame?: VideoFrame | null;
  /** What else of Video edit Resolve won't get (looks, cut effects…): listed after the export. */
  leftOut?: string[];
  /** Video edit's cut of the original (V1 trim): only that stretch goes on the timeline. */
  cut?: { start: number; end: number; removed?: { start: number; end: number }[] } | null;
  /** Edit timing's edits: the clips of the original put on the dub get clips of their own. */
  edits?: SyncEdits | null;
  /** The project's id: its folder and its Resolve name are kept for it. Absent = kept by file name. */
  projectKey?: string;
  /** Opens a line to check on the Dub page (the window closes); absent = no Open. */
  onOpenLine?: (key: string) => void;
  onError: (err: unknown) => void;
  /** An AI app's export (dhvani_app_export_davinci): runs by itself once the window is ready, into `folder` when given, and answers with the files. */
  auto?: { requestId: string; folder?: string; onDone: (outcome: { result?: unknown; error?: string }) => void } | null;
}> = ({ open, onClose, title, fileStem, report, dub, stems, colorOf, buildSrt, subtitleLanguage, pendingCount = 0, hasSubtitles = true, source = null, reviewVideoName = null, loadReviewVideo, inserts = null, videoOff = false, screenStills: stillsGiven = NO_STILLS, leadIn = 0, videoTransform = null, frame = null, leftOut = NO_NOTES, cut = null, edits = null, projectKey, onOpenLine, onError, auto = null }) => {
  const [prefs, setPrefs] = useState<DavinciPrefs>(loadDavinciPrefs);
  const set = (patch: Partial<DavinciPrefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      saveDavinciPrefs(next);
      return next;
    });
  const [folder, setFolder] = useState('');
  const keyOf = projectKey || `file:${fileStem}`;
  const defaultName = `${title} dub`;
  /** The Resolve project's name: the project's own plus " dub", until it is changed here. */
  const [resolveName, setResolveName] = useState(defaultName);
  /** The folder picked or typed by hand: kept for this project. */
  const pickFolderFor = (f: string) => {
    setFolder(f);
    savePerProject(keyOf, { folder: f.trim() });
  };
  const nameResolve = (name: string) => {
    setResolveName(name);
    savePerProject(keyOf, { name: name.trim() === defaultName ? '' : name });
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<DavinciExportResult | null>(null);
  /** What happened after the export: the path copied, Resolve started. */
  const [after, setAfter] = useState<string | null>(null);
  /** Resolve's own import (Studio or free) did not finish: the steps by hand are shown. */
  const [oneClickFailed, setOneClickFailed] = useState(false);
  /** Where a one-click export is: writing the files, then Resolve making the project. */
  const [phase, setPhase] = useState<'idle' | 'files' | 'resolve'>('idle');
  /** What Resolve made, once a one-click export is done. */
  const [page, setPage] = useState<ResolvePage>('edit');
  const [opened, setOpened] = useState<{ page?: string | null; project: string; subtitles: 'timeline' | 'pool' | 'failed' | 'none'; saved?: boolean; folder?: string; newFolder?: string } | null>(null);
  /** After a one-click export, its steps opened under the green line. */
  const [stepsOpen, setStepsOpen] = useState(false);
  const [resolve, setResolve] = useState<ResolveStatus | null>(null);
  /** Resolve's Project Manager folders, read from its library on disk; null while they are read. */
  const [pmFolders, setPmFolders] = useState<{ found: boolean; folders: string[] } | null>(null);
  /** The folder being typed for "New folder…" (or with no library to read); null when not typing. */
  const [typedFolder, setTypedFolder] = useState<string | null>(null);
  const readFolders = () => {
    setPmFolders(null);
    return resolveFolders()
      .then(setPmFolders)
      .catch(() => setPmFolders({ found: false, folders: [] }));
  };
  const abort = useRef<AbortController | null>(null);
  /** True once the look for Resolve came back, found or not; false while it runs. */
  const [resolveChecked, setResolveChecked] = useState(false);
  const checkResolve = () => {
    setResolveChecked(false);
    return resolveStatus()
      .then(setResolve)
      .catch(() => setResolve(null))
      .finally(() => setResolveChecked(true));
  };

  // A fresh window each time it opens: the default folder for this project, nothing left from before.
  useEffect(() => {
    if (!open) return;
    setDone(null);
    setAfter(null);
    setOneClickFailed(false);
    setPhase('idle');
    setOpened(null);
    setStepsOpen(false);
    setTypedFolder(null);
    checkResolve();
    readFolders();
    let live = true;
    // This project's own: the folder picked for it, else its default; never the last project's.
    const kept = readPerProject()[keyOf];
    setResolveName(kept?.name?.trim() || defaultName);
    setFolder(kept?.folder || '');
    // Archive on: into the archive's Video Project folder.
    const archived = archiveFolderFor('Video Project');
    if (kept?.folder) {
      /* picked for this project before */
    } else if (archived) setFolder(`${archived}${archived.includes('/') && !archived.includes('\\') ? '/' : '\\'}DaVinci`);
    else
      defaultDavinciFolder(fileStem)
        .then((f) => live && setFolder((now) => now || f))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, fileStem, keyOf, defaultName]);
  useEffect(() => () => abort.current?.abort(), []);

  const { tracks, perSpeakerPossible } = useMemo(
    () =>
      dub
        ? davinciTracks({ report, dub, stems, fileStem, perSpeaker: prefs.perSpeaker, colorOf, edits })
        : { tracks: [], perSpeakerPossible: false },
    [report, dub, stems, fileStem, prefs.perSpeaker, colorOf, edits]
  );
  const problemCount = useMemo(() => report.units.filter((u) => u.placedStart !== null && lineNote(u)).length, [report]);
  const dubFileName = dub ? `${fileStem} - dub.${/wav|wave/i.test(dub.type) ? 'wav' : 'mp3'}` : '';
  const srtFileName = `${fileStem} - ${subtitleLanguage || 'subtitles'}.srt`;
  const timelineName = `${fileStem}.fcpxml`;
  /** One track reads the whole dub, so the whole dub goes in with the timeline. */
  const dubForTimeline = prefs.timeline && tracks.some((t) => t.blob === dub);
  const fullDub = prefs.fullDub || dubForTimeline;
  const tcOk = isTimecode(prefs.timecode, prefs.fps);
  // The original: its picture from itself, or from the review video when it has none.
  const sourceIsVideo = isVideoFile(source);
  const videoName = sourceIsVideo ? source?.name || null : reviewVideoName;
  /** Subtitles go in only when the synced dub has some. */
  const subtitlesOn = prefs.subtitles && hasSubtitles;
  const videoOn = prefs.timeline && prefs.video && Boolean(videoName);
  const guideOn = prefs.timeline && prefs.guide && Boolean(source);
  const insertsOn = prefs.timeline && prefs.inserts && Boolean(inserts?.clips.length);
  /** The tracks added in Edit timing: every clip, and every piece cut from one, where it plays. */
  const addedSounds = inserts?.sounds.filter((s) => s.kind === 'track') ?? [];
  const addedTrackCount = new Set(addedSounds.map((s) => s.lane)).size;
  const addedOn = prefs.timeline && prefs.addedTracks && addedSounds.length > 0;
  const picked = useMemo(() => pickDavinciInserts(inserts, { video: insertsOn, tracks: addedOn }), [inserts, insertsOn, addedOn]);
  /** The Screen page's replacements: a PNG each on a track over the clips. */
  const stillsOn = prefs.timeline && prefs.screenText && stillsGiven.length > 0;
  const stills = stillsOn ? stillsGiven : NO_STILLS;
  const stillTrack = 1 + Math.max(1, ...(insertsOn && picked ? picked.clips.map((c) => c.track) : [1]));
  /** The tracks the texts take: one more for each that overlaps another. */
  const textTrackCount = useMemo(() => 1 + Math.max(0, ...stillTracks(stillsGiven)), [stillsGiven]);
  const insertTracks = picked ? [...new Set(picked.clips.map((c) => c.track))].sort((a, b) => b - a) : [];
  const soundLanes = picked ? [...new Set(picked.sounds.map((p) => p.lane))].sort((a, b) => a - b) : [];
  /** The name the video is saved under (and shown on its row), not the imported file's name. */
  const videoSavedName = videoName ? (sourceIsVideo && source ? originalFileName(fileStem, source, 'original') : originalFileName(fileStem, { name: reviewVideoName || '', type: 'video/mp4' }, 'video')) : null;
  const videoFileName = videoOn ? videoSavedName : null;
  const guideFileName = guideOn && source ? originalFileName(fileStem, source, 'original') : null;
  const fpsAuto = videoOn && prefs.fpsAuto;
  const canOpenResolve = Boolean(resolve?.installed);
  const freeBridgeOffered = Boolean(resolve?.installed && resolve.studio === false && desktopFiles?.platform === 'win32');
  /** Studio, or a Resolve that can't be told apart (macOS): the one-click open is offered, as beta. */
  const studioOffered = Boolean(resolve?.installed && resolve.studio !== false);
  /** "Open DaVinci Resolve" on, with a timeline: Resolve also makes the project and imports it (Studio by outside script, free by the Dhvani script in Workspace › Scripts). Off = files only. */
  /** The Project Manager folder Resolve puts the new project in; [] = the folder open there. */
  const resolveFolder = useMemo(() => resolveFolderParts(prefs.resolveFolder), [prefs.resolveFolder]);
  const oneClickMode: 'studio' | 'free' | null = !prefs.timeline || !prefs.openResolve || !prefs.oneClick ? null : freeBridgeOffered ? 'free' : studioOffered ? 'studio' : null;
  const files = [
    ...(videoFileName ? [videoFileName] : []),
    ...(guideFileName ? [guideFileName] : []),
    ...(prefs.timeline ? [timelineName, ...tracks.map((t) => t.fileName), ...(picked?.files.map((f) => f.fileName) ?? []), ...stills.map((st) => (prefs.screenTextAs === 'clip' ? st.fileName.replace(/\.png$/i, '.mov') : st.fileName))] : []),
    ...(fullDub ? [dubFileName] : []),
    ...(subtitlesOn ? [srtFileName] : []),
  ].filter((f, i, all) => f && all.indexOf(f) === i);
  const blocked = !dub
    ? 'The synced dub is not loaded yet.'
    : !resolveName.trim()
      ? 'Name the project for Resolve.'
    : !folder.trim()
      ? 'Pick a folder.'
      : !tcOk
        ? `Start timecode must be HH:MM:SS:FF at ${prefs.fps} fps.`
        : files.length === 0
          ? 'Pick at least one file.'
          : null;

  /** How an AI app's export ended, answered once the run is over. */
  const autoOutcome = useRef<{ result?: unknown; error?: string } | null>(null);
  const autoStarted = useRef<string | null>(null);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  const run = async (mode: 'studio' | 'free' | null = null) => {
    if (blocked || !dub) return;
    const srtText = subtitlesOn ? buildSrt() : null;
    abort.current = new AbortController();
    setBusy('Starting…');
    setAfter(null);
    setOneClickFailed(false);
    setOpened(null);
    setStepsOpen(false);
    setPhase('files');
    try {
      const videoBlob = videoOn ? (sourceIsVideo ? source : await (loadReviewVideo?.() ?? Promise.resolve(null))) : null;
      if (videoOn && !videoBlob) throw new Error('The review video could not be read. Add it again on the Dub page, or export without the video.');
      // Into the archive: its folder and template are made first, as every archive save does.
      const archived = archiveFolderFor('Video Project');
      if (archived && folder.trim().startsWith(archived)) await prepareArchive();
      // Off: this export gets a folder of its own, and the files of the one before stay as they were.
      const target = prefs.sameFiles ? folder.trim() : await freshDavinciFolder(folder.trim());
      if (target !== folder.trim()) setFolder(target);
      const notes: string[] = [];
      const exportTo = (into: string) => exportForDavinci({
        folder: into,
        title: resolveName.trim(),
        fileStem,
        fps: prefs.fps,
        fpsAuto,
        video: videoBlob && videoFileName ? { fileName: videoFileName, blob: videoBlob } : null,
        videoOff,
        guide: guideOn && source && guideFileName ? { fileName: guideFileName, blob: source } : null,
        inserts: picked,
        stills,
        stillsAs: prefs.screenTextAs,
        leadIn,
        cut,
        videoTransform: videoOn ? videoTransform : null,
        frame: prefs.timeline ? frame : null,
        notes: leftOut,
        timecode: prefs.timecode.trim(),
        tracks,
        timeline: prefs.timeline,
        markers: prefs.markers,
        audio: fullDub ? [{ fileName: dubFileName, blob: dub }] : [],
        srt: srtText ? { fileName: srtFileName, text: srtText } : null,
        onStep: setBusy,
        signal: abort.current?.signal,
      });
      let result: DavinciExportResult;
      try {
        result = await exportTo(target);
      } catch (err) {
        // Resolve holds a file of the last export open, so it can't be written over:
        // this export goes to a new folder beside it, and the one Resolve has stays as it was.
        if (!(err instanceof DhvaniApiError && err.code === 'file_in_use')) throw err;
        setBusy('A file is open in Resolve: exporting to a new folder…');
        const fresh = await freshDavinciFolder(target);
        setFolder(fresh);
        result = await exportTo(fresh);
        notes.push(`A file was open in Resolve, so this export went to a new folder: ${fresh.split(/[\\/]/).pop()}`);
      }
      setDone(result);
      autoOutcome.current = { result: { folder: result.folder, timeline: result.timeline, files: result.files, fps: result.fps, notes: result.notes } };
      if (result.fpsFromVideo && result.fps !== prefs.fps) set({ fps: result.fps });
      if (mode === 'studio' && result.timeline) {
        setBusy('Opening in Resolve Studio… (it may take a minute while Resolve starts)');
        setPhase('resolve');
        try {
          const opened = await openInResolveStudio({
            timeline: result.timeline, page,
            srt: result.files.find((f) => /\.srt$/i.test(f)) || null,
            name: resolveName.trim(),
            fps: result.fps,
            folder: resolveFolder,
          });
          setOpened(opened);
          if (opened.page !== page) notes.push('Select ' + page + ' in Resolve to continue.');
          notes.push(
            `Opened in Resolve as "${opened.project}"${opened.folder ? ` in ${opened.folder.split('/').join(' › ')}` : ''}`,
            opened.subtitles === 'timeline' ? 'subtitles on ST1' : opened.subtitles === 'pool' ? 'subtitles in the Media Pool: drag them to the start' : opened.subtitles === 'failed' ? 'subtitles not imported' : ''
          );
        } catch (err) {
          notes.push('Not opened in Resolve');
          setOneClickFailed(true);
          onError(err);
        }
        setAfter(notes.filter(Boolean).join(' · ') || null);
        return;
      }
      if (mode === 'free' && result.timeline) {
        setBusy('Opening in DaVinci Resolve… leave Resolve alone until this finishes');
        setPhase('resolve');
        try {
          const opened = await openInResolveFree({
            timeline: result.timeline, page,
            srt: result.files.find((f) => /\.srt$/i.test(f)) || null,
            name: resolveName.trim(),
            fps: result.fps,
            folder: resolveFolder,
          });
          setOpened(opened);
          if (opened.page !== page) notes.push('Select ' + page + ' in Resolve to continue.');
          notes.push(
            `Opened in Resolve as "${opened.project}"${opened.folder ? ` in ${opened.folder.split('/').join(' › ')}` : ''}`,
            opened.subtitles === 'timeline' ? 'subtitles on ST1' : opened.subtitles === 'pool' ? 'subtitles in the Media Pool: drag them to the start' : opened.subtitles === 'failed' ? 'subtitles not imported' : '',
            opened.saved ? '' : 'save the project in Resolve'
          );
        } catch (err) {
          notes.push('Not opened in Resolve: the files are exported, so File › Import › Timeline works by hand');
          setOneClickFailed(true);
          onError(err);
        }
        setAfter(notes.filter(Boolean).join(' · ') || null);
        return;
      }
      if (prefs.copyPath && result.timeline) {
        const copied = await copyText(result.timeline);
        notes.push(copied ? 'Timeline path copied' : 'Could not copy the path');
      }
      if (prefs.openResolve && canOpenResolve) {
        const opened = await openResolve().catch(() => null);
        notes.push(!opened ? 'Resolve did not start' : opened.running ? 'Resolve is already open' : 'Resolve is starting');
      }
      setAfter(notes.join(' · ') || null);
    } catch (err) {
      if (autoStarted.current) autoOutcome.current = { error: err instanceof Error ? err.message : String(err) };
      if ((err as Error)?.name !== 'AbortError' && !autoStarted.current) onError(err);
    } finally {
      setBusy(null);
      setPhase('idle');
      abort.current = null;
      if (autoStarted.current && autoRef.current?.requestId === autoStarted.current) {
        autoRef.current.onDone(autoOutcome.current ?? { error: 'The DaVinci export stopped.' });
        autoStarted.current = null;
        autoOutcome.current = null;
      }
    }
  };
  // An AI app's export: into its folder, then run once everything it needs is there (or say what is missing).
  useEffect(() => {
    if (!open || !auto || autoStarted.current === auto.requestId) return;
    if (auto.folder && folder !== auto.folder) {
      setFolder(auto.folder);
      return;
    }
    if (!folder.trim()) return;
    const timer = window.setTimeout(() => {
      if (autoStarted.current === auto.requestId) return;
      if (blocked || !dub) {
        autoStarted.current = auto.requestId;
        auto.onDone({ error: blocked || 'The synced dub is not loaded yet.' });
        return;
      }
      autoStarted.current = auto.requestId;
      void run(null);
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, auto, folder, blocked, dub]);

  const close = () => {
    abort.current?.abort();
    onClose();
  };

  // ── After export: files only, open Resolve, or a new project in Resolve (one click).
  const oneClickAvailable = prefs.timeline && (freeBridgeOffered || studioOffered);
  const afterMode: 'files' | 'open' | 'project' = !prefs.openResolve || !canOpenResolve ? 'files' : prefs.oneClick && oneClickAvailable ? 'project' : 'open';
  const edition = resolve?.studio === true ? ' · Studio' : resolve?.studio === false ? ' · Free' : '';

  // ── Numbers for the cards: the length, timecodes in Resolve, the tracks it gets.
  const duration = Math.max(report.duration || 0, ...(picked?.sounds.map((p) => p.start + (p.to - p.from) / (p.speed || 1)) ?? []), ...(picked?.clips.map((c) => c.start + c.length) ?? []), 0.001);
  const pct = (s: number) => `${Math.max(0, Math.min(100, (s / duration) * 100))}%`;
  const rate = Math.round(parseFloat(prefs.fps)) || 25;
  const startFrames = (() => {
    const m = /^(\d{1,2})[:.](\d{2})[:.](\d{2})[:;.](\d{2,3})$/.exec(prefs.timecode.trim());
    return m ? ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * rate + Number(m[4]) : 3600 * rate;
  })();
  const tcAt = (seconds: number) => {
    const f = startFrames + Math.round(seconds * rate);
    return [Math.floor(f / (3600 * rate)), Math.floor(f / (60 * rate)) % 60, Math.floor(f / rate) % 60, f % rate].map((x) => String(x).padStart(2, '0')).join(':');
  };
  const placedCount = report.units.filter((u) => u.placedStart !== null).length;
  const speakerCount = new Set(report.units.map((u) => u.speaker).filter(Boolean)).size;
  const length = `${Math.floor(duration / 60)}:${String(Math.round(duration % 60)).padStart(2, '0')}`;
  const tc = tcOk ? tcAt : () => '—';

  // ── The lines to check (Mock D · Expert): every placed line the Dub page flags, with its kind and by how much.
  type CheckKind = 'Silent' | 'Too long' | 'Short' | 'Late' | 'Early' | 'Timing';
  const checks = useMemo(
    () =>
      report.units
        .filter((u) => u.placedStart !== null && lineNote(u))
        .map((u) => {
          const kind: CheckKind = u.silent ? 'Silent' : u.exceeded ? 'Too long' : u.short ? 'Short' : u.offset !== null && Number.isFinite(u.offset) ? (u.offset > 0 ? 'Late' : 'Early') : 'Timing';
          const delta = u.silent
            ? ''
            : u.exceeded
              ? `+${(u.exceededBy || 0).toFixed(2)} s`
              : u.short
                ? `−${(u.shortBy || 0).toFixed(2)} s`
                : u.offset !== null && Number.isFinite(u.offset)
                  ? `${u.offset > 0 ? '+' : '−'}${Math.abs(u.offset).toFixed(2)} s`
                  : '';
          return { key: u.key, line: u.index + 1, at: u.placedStart as number, kind, issue: (lineNote(u) || '').replace(/^Line \d+:\s*/, ''), delta, speaker: u.speaker };
        }),
    [report]
  );
  const kindStyle: Record<CheckKind, string> = {
    Silent: 'bg-rose-500/15 text-rose-300',
    'Too long': 'bg-fuchsia-500/15 text-fuchsia-300',
    Short: 'bg-sky-500/15 text-sky-300',
    Late: 'bg-blue-500/15 text-blue-300',
    Early: 'bg-blue-500/15 text-blue-300',
    Timing: 'bg-blue-500/15 text-blue-300',
  };
  const kinds = [...new Set(checks.map((c) => c.kind))];
  const [checkFilter, setCheckFilter] = useState<CheckKind | null>(null);
  const [pickedCheck, setPickedCheck] = useState<string | null>(null);
  /** Lines marked as looked at (Space), for this window only: the export is not changed by them. */
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!open) return;
    setCheckFilter(null);
    setPickedCheck(null);
    setChecked(new Set());
  }, [open]);
  const shownChecks = checks.filter((c) => !checkFilter || c.kind === checkFilter);
  const leftToCheck = checks.filter((c) => !checked.has(c.key)).length;
  const checkTable = useRef<HTMLDivElement | null>(null);
  const pickCheck = (key: string) => {
    setPickedCheck(key);
    checkTable.current?.querySelector(`[data-check="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const openCheck = (key: string) => {
    if (!onOpenLine) return;
    onOpenLine(key);
    close();
  };
  const onCheckKey = (e: React.KeyboardEvent) => {
    if (!shownChecks.length) return;
    const at = shownChecks.findIndex((c) => c.key === pickedCheck);
    if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown') {
      e.preventDefault();
      pickCheck(shownChecks[Math.min(shownChecks.length - 1, at + 1)].key);
    } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp') {
      e.preventDefault();
      pickCheck(shownChecks[Math.max(0, at < 0 ? 0 : at - 1)].key);
    } else if (e.key === 'Enter' && pickedCheck) {
      e.preventDefault();
      openCheck(pickedCheck);
    } else if (e.key === ' ' && pickedCheck) {
      e.preventDefault();
      setChecked((now) => {
        const next = new Set(now);
        if (next.has(pickedCheck)) next.delete(pickedCheck);
        else next.add(pickedCheck);
        return next;
      });
    }
  };
  const kbd = (k: string) => <span className="font-mono text-[10px] px-1 rounded border border-b-2 border-edge text-slate-400">{k}</span>;
  const allLines = tracks.flatMap((t) => t.lines);
  const checksView =
    checks.length === 0 ? (
      <p className="flex items-center gap-2 text-[12px] text-slate-400">
        <Check className="w-3.5 h-3.5 text-emerald-400" />
        No line to check: every line sits in its place.
      </p>
    ) : (
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${sectionLabel} !text-amber-300 flex items-center gap-1`}>
            <Flag className="w-3 h-3" />
            {leftToCheck} to check
          </span>
          <span className="inline-flex gap-1 ml-2">
            {[null, ...kinds].map((k) => (
              <button
                key={k ?? 'all'}
                type="button"
                onClick={() => setCheckFilter(k)}
                className={`px-2 py-0.5 rounded-full border text-[11px] cursor-default ${checkFilter === k ? 'bg-slate-700 border-slate-600 text-slate-100' : 'border-edge text-slate-400 hover:bg-slate-800'}`}
              >
                {k ?? 'All'} {k ? checks.filter((c) => c.kind === k).length : checks.length}
              </button>
            ))}
          </span>
          <span className="ml-auto flex items-center gap-1 text-[11px] text-slate-500">
            {kbd('J')} {kbd('K')} next · {onOpenLine ? <>{kbd('Enter')} open line · </> : null}
            {kbd('Space')} looked at
          </span>
        </div>
        {/* The whole length, with the lines as bars and the checks as flags. */}
        <div className="relative h-2.5 rounded-[3px] bg-slate-800/70 mt-1">
          {allLines.map((l, i) => (
            <span key={i} className="absolute top-[2px] bottom-[2px] rounded-[1px] bg-slate-600/70" style={{ left: pct(l.start), width: `max(1px, calc(${pct(l.end)} - ${pct(l.start)}))` }} />
          ))}
          {checks.map((c) => (
            <button
              key={c.key}
              type="button"
              title={`Line ${c.line} · ${c.issue}`}
              aria-label={`Line ${c.line}: ${c.issue}`}
              onClick={() => pickCheck(c.key)}
              className={`absolute -top-0.5 -bottom-0.5 w-[3px] -translate-x-1/2 rounded-[1px] cursor-default ${checked.has(c.key) ? 'bg-emerald-400/70' : 'bg-amber-400'} ${pickedCheck === c.key ? 'ring-2 ring-amber-300/50' : ''}`}
              style={{ left: pct(c.at) }}
            />
          ))}
        </div>
        <div className="flex justify-between font-mono text-[10px] text-slate-500">
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <span key={f}>{tc(f * duration)}</span>
          ))}
        </div>
        <div ref={checkTable} tabIndex={0} onKeyDown={onCheckKey} className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-edge focus:outline-none focus:border-slate-600">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-slate-900">
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-slate-500">
                <th className="font-medium px-2.5 py-1.5">Timecode</th>
                <th className="font-medium px-2.5 py-1.5">Line</th>
                {speakerCount > 1 && <th className="font-medium px-2.5 py-1.5">Speaker</th>}
                <th className="font-medium px-2.5 py-1.5">Kind</th>
                <th className="font-medium px-2.5 py-1.5">Issue</th>
                <th className="font-medium px-2.5 py-1.5 text-right">Δ</th>
                <th className="px-2.5 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {shownChecks.map((c) => (
                <tr
                  key={c.key}
                  data-check={c.key}
                  onClick={() => {
                    setPickedCheck(c.key);
                    checkTable.current?.focus();
                  }}
                  onDoubleClick={() => openCheck(c.key)}
                  className={`border-t border-edge/60 ${pickedCheck === c.key ? 'bg-indigo-500/15' : 'hover:bg-slate-800/50'} ${checked.has(c.key) ? 'opacity-45' : ''}`}
                >
                  <td className="px-2.5 py-1.5 font-mono text-[11.5px] text-slate-200 whitespace-nowrap">{tc(c.at)}</td>
                  <td className="px-2.5 py-1.5 text-slate-100 whitespace-nowrap">
                    {checked.has(c.key) && <Check className="inline w-3 h-3 mr-1 text-emerald-400" />}
                    Line {c.line}
                  </td>
                  {speakerCount > 1 && <td className="px-2.5 py-1.5 text-slate-400 truncate max-w-[8rem]">{c.speaker}</td>}
                  <td className="px-2.5 py-1.5">
                    <span className={`text-[10.5px] px-1.5 py-px rounded ${kindStyle[c.kind]}`}>{c.kind}</span>
                  </td>
                  <td className={`px-2.5 py-1.5 text-slate-300 ${checked.has(c.key) ? 'line-through' : ''}`}>{c.issue}</td>
                  <td className="px-2.5 py-1.5 text-right font-mono text-[11.5px] text-slate-200 whitespace-nowrap">{c.delta}</td>
                  <td className="px-2.5 py-1.5 text-right">
                    {onOpenLine && (
                      <button type="button" onClick={() => openCheck(c.key)} className="text-[11.5px] text-indigo-300 hover:text-indigo-200 cursor-default whitespace-nowrap">
                        Open ›
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );

  // ── Package (Mock D · Expert): each track as a row, its switch, the file it reads and what it is.
  const sw = (on: boolean, onChange: (() => void) | null, label: string) => (
    <input type="checkbox" checked={on} disabled={!onChange} onChange={() => onChange?.()} aria-label={label} className="accent-indigo-500 w-3.5 h-3.5 disabled:opacity-40" />
  );
  const segment = <T extends string>(options: { value: T; label: string; disabled?: boolean; title?: string }[], value: T, onPick: (v: T) => void) => (
    <span className="inline-flex rounded-md border border-edge overflow-hidden shrink-0">
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          title={o.title}
          aria-pressed={o.value === value}
          onClick={() => onPick(o.value)}
          className={`px-2 py-0.5 text-[11px] cursor-default disabled:opacity-40 ${i ? 'border-l border-edge' : ''} ${o.value === value ? 'bg-indigo-500/20 text-indigo-100' : 'text-slate-400 hover:bg-slate-800'}`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
  const badge = (code: string, tone: string) => <span className={`font-mono text-[10.5px] px-1.5 py-px rounded ${tone}`}>{code}</span>;
  const dubAudio = dub && /wav|wave/i.test(dub.type) ? 'WAV' : 'MP3';
  const insertMax = inserts?.clips.length ? Math.max(...inserts.clips.map((c) => c.track)) : 0;
  const firstSoundTrack = tracks.length + 1;
  type PackRow = { key: string; on: boolean; toggle: (() => void) | null; code: React.ReactNode; name: string; file: string; detail: React.ReactNode };
  const packRows: PackRow[] = [
    {
      key: 'timeline',
      on: prefs.timeline,
      toggle: () => set({ timeline: !prefs.timeline }),
      code: badge('TL', 'bg-indigo-500/20 text-indigo-200'),
      name: 'Timeline',
      file: timelineName,
      detail: 'FCPXML · each line a clip in place, named by its number and first words',
    },
    ...(hasSubtitles || prefs.subtitles
      ? [{ key: 'st1', on: subtitlesOn, toggle: hasSubtitles ? () => set({ subtitles: !prefs.subtitles }) : null, code: badge('ST1', 'bg-[#c8bc9a]/20 text-[#e3d9b8]'), name: `Subtitles · ${subtitleLanguage || 'dub'}`, file: srtFileName, detail: hasSubtitles ? 'SRT · timed to the dub' : 'None for the synced dub yet' }]
      : []),
    ...(videoName
      ? [{ key: 'v1', on: videoOn, toggle: prefs.timeline ? () => set({ video: !prefs.video }) : null, code: badge('V1', 'bg-[#3e6b96]/30 text-blue-200'), name: 'Video', file: videoSavedName || '', detail: `${sourceIsVideo ? 'The original' : 'The review video'}, copied as is${videoOff ? ' · off, as in Video edit' : ''}` }]
      : []),
    ...(inserts?.clips.length
      ? [
          {
            key: 'v2',
            on: insertsOn,
            toggle: prefs.timeline ? () => set({ inserts: !prefs.inserts }) : null,
            code: badge(`V2${insertMax > 2 ? `–V${insertMax}` : ''}`, 'bg-indigo-500/20 text-indigo-200'),
            name: 'Video clips',
            file: `${inserts.files.filter((f) => f.kind === 'video').length} files`,
            detail: `${inserts.clips.length} clip${inserts.clips.length === 1 ? '' : 's'} with their in points${inserts.sounds.some((s) => s.kind === 'video') ? '; their sound under the dub' : ''}`,
          },
        ]
      : []),
    ...(stillsGiven.length
      ? [
          {
            key: 'screen',
            on: stillsOn,
            toggle: prefs.timeline ? () => set({ screenText: !prefs.screenText }) : null,
            code: badge(`V${stillTrack}${textTrackCount > 1 ? `–V${stillTrack + textTrackCount - 1}` : ''}`, 'bg-indigo-500/20 text-indigo-200'),
            name: stillsGiven.every((st) => st.item.screen) ? 'Screen text' : stillsGiven.some((st) => st.item.screen) ? 'Texts and screen text' : 'Texts',
            file: `${stillsGiven.length} ${prefs.screenTextAs === 'clip' ? '.mov' : '.png'}`,
            detail: (
              <span className="flex items-center gap-2">
                {segment(
                  [
                    { value: 'clip' as const, label: 'Animated', title: 'The same motion as in Dhvani, each a .mov with a clear background (ProRes 4444)' },
                    { value: 'still' as const, label: 'Stills', title: 'One picture each that fades in and out: quicker to export' },
                  ],
                  prefs.screenTextAs,
                  (v) => set({ screenTextAs: v })
                )}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'dub',
      on: prefs.timeline,
      toggle: null,
      code: badge(`A1${prefs.timeline && tracks.length > 1 ? `–A${tracks.length}` : ''}`, 'bg-emerald-500/20 text-emerald-200'),
      name: prefs.timeline && tracks.length > 1 ? `Dub · ${tracks.length} speakers` : 'Dub',
      file: prefs.timeline ? (tracks.length > 1 ? `${tracks.length} files` : tracks[0]?.fileName || dubFileName) : dubFileName,
      detail: (
        <span className="flex items-center gap-2">
          {segment(
            [
              { value: 'one', label: 'One track' },
              { value: 'speaker', label: 'Per speaker', disabled: !perSpeakerPossible, title: perSpeakerPossible ? undefined : 'Needs 2 or more speakers with their own stems' },
            ],
            perSpeakerPossible && prefs.perSpeaker ? 'speaker' : 'one',
            (v) => set({ perSpeaker: v === 'speaker' })
          )}
          <span>{dubAudio}</span>
        </span>
      ),
    },
    ...(addedSounds.length
      ? [
          {
            key: 'added',
            on: addedOn,
            toggle: prefs.timeline ? () => set({ addedTracks: !prefs.addedTracks }) : null,
            code: badge(`A${firstSoundTrack}${soundLanes.length > 1 ? `–A${firstSoundTrack + soundLanes.length - 1}` : ''}`, 'bg-sky-500/20 text-sky-200'),
            name: addedTrackCount === 1 ? addedSounds[0].name : `Added tracks (${addedTrackCount})`,
            file: `${new Set(addedSounds.map((s) => s.file)).size} files`,
            detail: `${addedSounds.length} clip${addedSounds.length === 1 ? '' : 's'} where they play, cut pieces too`,
          },
        ]
      : []),
    ...(source
      ? [{ key: 'guide', on: guideOn, toggle: prefs.timeline ? () => set({ guide: !prefs.guide }) : null, code: badge(`A${firstSoundTrack + soundLanes.length}`, 'bg-slate-700 text-slate-300'), name: 'Original guide', file: guideFileName || originalFileName(fileStem, source, 'original'), detail: 'Last track, muted in Resolve' }]
      : []),
    {
      key: 'full',
      on: fullDub,
      toggle: dubForTimeline ? null : () => set({ fullDub: !prefs.fullDub }),
      code: badge('—', 'bg-slate-800 text-slate-400'),
      name: 'Full dub file',
      file: dubFileName,
      detail: dubForTimeline ? 'The timeline reads it' : `${dubAudio} · its start timecode inside`,
    },
  ];
  const packageView = (
    <div className="rounded-xl border border-edge bg-slate-950/40 p-1.5 min-w-0">
      <div className="flex items-center px-2 pt-1 pb-1.5">
        <span className={sectionLabel}>Package</span>
        <span className="ml-auto text-[11px] text-slate-500">
          {files.length} {files.length === 1 ? 'file' : 'files'}
        </span>
      </div>
      <table className="w-full text-[12px] table-fixed">
        <colgroup>
          <col className="w-7" />
          <col className="w-[11.5rem]" />
          <col className="w-[13rem]" />
          <col />
        </colgroup>
        <tbody>
          {packRows.map((r) => (
            <tr key={r.key} className={`border-t border-edge/60 ${r.on ? '' : 'text-slate-500'}`}>
              <td className="pl-2 py-1.5">{sw(r.on, r.toggle, r.name)}</td>
              <td className="px-1.5 py-1.5">
                <span className="flex items-center gap-2 min-w-0">
                  <span className={r.on ? '' : 'opacity-50'}>{r.code}</span>
                  <span className={`truncate ${r.on ? 'text-slate-100' : ''}`}>{r.name}</span>
                </span>
              </td>
              <td className="px-1.5 py-1.5 font-mono text-[11px] truncate" title={r.file}>
                {r.file}
              </td>
              <td className="px-1.5 py-1.5 text-[11.5px] text-slate-400 truncate">{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  // ── Resolve: what it gets, to match against its project settings.
  const small = 'h-7 w-full px-2 rounded-md bg-slate-950/70 border text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500';
  const kv = (k: string, v: React.ReactNode) => (
    <div className="flex items-center justify-between gap-3 py-[3px] min-w-0">
      <span className="text-slate-400 shrink-0">{k}</span>
      <span className="font-mono text-[11.5px] text-slate-100 truncate text-right min-w-0">{v}</span>
    </div>
  );
  const resolveCard = (
    <div className="rounded-xl border border-edge bg-slate-950/40 p-3 flex flex-col text-[12px] min-w-0">
      <span className={`${sectionLabel} mb-1`}>Resolve</span>
      <label className="flex flex-col gap-1 pb-1">
        <span className="flex items-center text-[10.5px] text-slate-500">
          Project name
          {resolveName !== defaultName && (
            <button type="button" onClick={() => nameResolve(defaultName)} title={`Back to "${defaultName}"`} className="ml-auto text-indigo-300 hover:text-indigo-200 cursor-default">
              Reset
            </button>
          )}
        </span>
        <input
          value={resolveName}
          onChange={(e) => nameResolve(e.target.value)}
          spellCheck={false}
          aria-label="Project name in Resolve"
          title="The project and timeline get this name in Resolve. Kept for this project."
          className={`${small} ${resolveName.trim() ? 'border-edge' : 'border-rose-500/70'}`}
        />
        {opened && opened.project !== resolveName.trim() && <span className="text-[10.5px] text-slate-500">Made as "{opened.project}": the name was taken in that folder</span>}
      </label>
      {afterMode === 'project' && kv('Folder', (opened?.folder ? opened.folder.split('/') : resolveFolder).join(' › ') || 'Where Resolve is')}
      {kv('Timeline', `${tc(0)} – ${tc(duration)}`)}
      <div className="grid grid-cols-2 gap-2 py-1.5">
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-slate-500">Start TC</span>
          <input
            value={prefs.timecode}
            onChange={(e) => set({ timecode: e.target.value })}
            spellCheck={false}
            title="Resolve's default is 01:00:00:00"
            className={`${small} font-mono ${tcOk ? 'border-edge' : 'border-rose-500/70'}`}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10.5px] text-slate-500">Frame rate</span>
          <Select
            value={fpsAuto ? 'auto' : prefs.fps}
            onChange={(v) => (v === 'auto' ? set({ fpsAuto: true }) : set({ fps: v as DavinciFps, fpsAuto: false }))}
            title={done?.fpsFromVideo ? `${done.fps} fps, read from the video` : fpsAuto ? 'Read from the video when exporting' : 'Match your Resolve timeline'}
            ariaLabel="Frame rate"
            size="sm"
            className="w-full"
            options={[...(videoOn ? [{ value: 'auto', label: 'From the video' }] : []), ...DAVINCI_FPS.map((f) => ({ value: f, label: `${f} fps` }))]}
          />
        </label>
      </div>
      {kv(
        'Tracks',
        [subtitlesOn ? 'ST1' : '', videoOn ? 'V1' : '', insertsOn && insertTracks.length ? `V2${insertTracks[0] > 2 ? `–V${insertTracks[0]}` : ''}` : '', stillsOn ? `V${stillTrack}` : '', prefs.timeline ? `A1${tracks.length > 1 ? `–A${tracks.length}` : ''}` : '', guideOn ? `A${firstSoundTrack + soundLanes.length} off` : '']
          .filter(Boolean)
          .join(' · ') || '—'
      )}
      {kv('Audio', `${dubAudio}${dub && /wav|wave/i.test(dub.type) ? ' · 48 kHz' : ''}`)}
      {leadIn > 0 && kv('Lead-in', `${leadIn.toFixed(2)} s`)}
      {kv('Version', resolve?.installed ? `Resolve${edition}` : '—')}
      <label className={`flex items-center gap-2 pt-2 mt-1 border-t border-edge/60 ${prefs.timeline ? '' : 'opacity-50'}`} title="Each line to check becomes a marker on the timeline, its note the issue">
        {sw(prefs.markers && prefs.timeline, prefs.timeline ? () => set({ markers: !prefs.markers }) : null, 'Checks as markers in Resolve')}
        <span className="text-slate-200">Checks as markers in Resolve</span>
        {problemCount > 0 && <span className="ml-auto font-mono text-[10.5px] text-amber-300">{problemCount}</span>}
      </label>
    </div>
  );

  const afterNote =
    afterMode === 'project'
      ? freeBridgeOffered
        ? 'Free Resolve: Dhvani runs its script from Workspace › Scripts. Your open project is saved first. Beta.'
        : 'Resolve Studio: needs Preferences › System › General › External scripting using: Local. Beta.'
      : afterMode === 'open'
        ? 'Then File › Import › Timeline in Resolve.'
        : 'The files only; import them yourself.';
  const afterRow = (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className={sectionLabel}>After export</span>
        {segment(
          [
            { value: 'files' as const, label: 'Files only' },
            { value: 'open' as const, label: 'Open Resolve', disabled: !canOpenResolve, title: canOpenResolve ? undefined : 'DaVinci Resolve is not installed in its usual place' },
            {
              value: 'project' as const,
              label: 'New project in Resolve',
              disabled: !canOpenResolve || !oneClickAvailable,
              title: !prefs.timeline ? 'Needs the timeline' : oneClickAvailable ? undefined : 'Free Resolve: in the Dhvani desktop app on Windows',
            },
          ],
          afterMode,
          (v) => set(v === 'files' ? { openResolve: false } : v === 'open' ? { openResolve: true, oneClick: false } : { openResolve: true, oneClick: true })
        )}
        <span className="text-[11.5px] text-slate-500 min-w-0">{afterNote}</span>
      </div>
      {afterMode === 'project' && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs">Open page
            <PlainSelect className="rounded border border-edge bg-slate-900 p-1 capitalize" disabled={!!busy} value={page} onChange={e => setPage(e.target.value as ResolvePage)}>
              {RESOLVE_PAGES.map(p => <option key={p} value={p}>{p[0].toUpperCase()+p.slice(1)}</option>)}
            </PlainSelect>
          </label>
          {page === 'fairlight' && <span className="text-xs text-slate-400">Use separate tracks for mixing. Dolby Atmos mastering requires Resolve Studio.</span>}
          <span className={sectionLabel}>Folder in Resolve</span>
          {typedFolder !== null || (pmFolders && !pmFolders.found) ? (
            <>
              <input
                autoFocus={typedFolder !== null}
                value={typedFolder ?? prefs.resolveFolder.split('/').join(' / ')}
                onChange={(e) => setTypedFolder(e.target.value)}
                onBlur={() => {
                  if (typedFolder === null) return;
                  set({ resolveFolder: resolveFolderParts(typedFolder).join('/') });
                  setTypedFolder(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setTypedFolder(null);
                  }
                }}
                placeholder="Hindi / Reel"
                spellCheck={false}
                aria-label="Folder in Resolve"
                title="Use / for a folder inside a folder. Made in Resolve's Project Manager if it isn't there."
                className="h-7 flex-1 min-w-[12rem] max-w-[24rem] px-2.5 rounded-md bg-slate-950/70 border border-edge text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11.5px] text-slate-500 min-w-0">
                {pmFolders && !pmFolders.found ? "Dhvani can't read this Resolve's folders: type one. Empty = the folder open in Resolve." : 'Use / for a folder inside a folder. Enter to keep it.'}
              </span>
            </>
          ) : (
            <>
              <Select
                value={prefs.resolveFolder}
                onChange={(v) => (v === '\u0000new' ? setTypedFolder(prefs.resolveFolder ? `${prefs.resolveFolder.split('/').join(' / ')} / ` : '') : set({ resolveFolder: v }))}
                options={[
                  { value: '', label: 'Where Resolve is', description: "The folder open in Resolve's Project Manager" },
                  ...(prefs.resolveFolder && !pmFolders?.folders.includes(prefs.resolveFolder) ? [{ value: prefs.resolveFolder, label: prefs.resolveFolder.split('/').join(' › '), hint: 'new' }] : []),
                  ...(pmFolders?.folders ?? []).map((f) => ({ value: f, label: f.split('/').join(' › ') })),
                  { value: '\u0000new', label: 'New folder…', description: prefs.resolveFolder ? `Inside ${prefs.resolveFolder.split('/').join(' › ')}, or anywhere` : 'Made in Resolve when the export runs' },
                ]}
                disabled={!pmFolders}
                placeholder="Reading Resolve's folders…"
                ariaLabel="Folder in Resolve"
                size="sm"
                className="w-72"
                menuWidth={340}
              />
              <button
                type="button"
                onClick={() => readFolders()}
                title="Read Resolve's folders again"
                aria-label="Read Resolve's folders again"
                className="h-7 w-7 grid place-items-center rounded-md border border-edge text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-default"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${pmFolders ? '' : 'animate-spin'}`} />
              </button>
              <span className="text-[11.5px] text-slate-500 min-w-0">
                {!prefs.resolveFolder ? 'Open the folder you want in Resolve first' : pmFolders?.folders.includes(prefs.resolveFolder) ? 'From Resolve\'s Project Manager' : "New: made in Resolve's Project Manager"}
              </span>
            </>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-slate-400">
        <label className="flex items-center gap-2 cursor-default" title={prefs.sameFiles ? 'Same names, so Resolve keeps its links.' : 'Each export gets a new folder beside this one.'}>
          <input type="checkbox" checked={prefs.sameFiles} onChange={() => set({ sameFiles: !prefs.sameFiles })} className="accent-indigo-500 w-3.5 h-3.5" />
          Export again writes over the same files
        </label>
        {prefs.timeline && afterMode !== 'project' && (
          <label className="flex items-center gap-2 cursor-default">
            <input type="checkbox" checked={prefs.copyPath} onChange={() => set({ copyPath: !prefs.copyPath })} className="accent-indigo-500 w-3.5 h-3.5" />
            Copy the timeline's path
          </label>
        )}
      </div>
    </div>
  );

  // ── A one-click export's steps, and what Resolve made.
  type StepState = 'done' | 'run' | 'wait' | 'off';
  const stepRows: { name: string; detail?: string; state: StepState }[] = [
    { name: 'Files written', detail: done ? `${done.files.length} files${done.kept.length ? `, ${done.kept.length} unchanged` : ''}` : busy || undefined, state: done ? 'done' : 'run' },
    ...(resolveFolder.length > 0
      ? [
          {
            name: 'Folder in Resolve',
            detail: `${(opened?.folder ? opened.folder.split('/') : resolveFolder).join(' › ')}${opened?.newFolder ? ` · ${opened.newFolder.split('/').join(' › ')} made new` : ''}`,
            state: (opened ? 'done' : phase === 'resolve' ? 'run' : 'wait') as StepState,
          },
        ]
      : []),
    {
      name: oneClickMode === 'free' ? 'Dhvani script in Resolve: new project, timeline and media' : 'Resolve Studio: new project, timeline and media',
      detail: opened ? `"${opened.project}"` : phase === 'resolve' ? 'Leave Resolve alone until this finishes' : undefined,
      state: opened ? 'done' : phase === 'resolve' ? 'run' : 'wait',
    },
    ...(subtitlesOn
      ? [
          {
            name: opened?.subtitles === 'pool' ? 'Subtitles in the Media Pool: drag them to the start' : opened?.subtitles === 'failed' ? 'Subtitles not imported' : 'Subtitles on ST1',
            state: (opened ? (opened.subtitles === 'timeline' ? 'done' : 'off') : 'wait') as StepState,
          },
        ]
      : []),
    { name: opened && opened.saved === false ? 'Save the project in Resolve' : opened?.page ? opened.page + ' page open, project saved' : 'Project saved', state: opened ? (opened.saved === false ? 'off' : 'done') : 'wait' },
  ];
  const stepList = (
    <div className="rounded-xl border border-edge bg-slate-950/40 px-3 py-2 grid grid-cols-1 md:grid-cols-2 gap-x-4">
      {stepRows.map((st) => (
        <div key={st.name} className="flex items-start gap-2.5 py-1">
          <span className={`mt-0.5 w-4 h-4 shrink-0 ${st.state === 'done' ? 'text-emerald-400' : st.state === 'run' ? 'text-indigo-300' : st.state === 'off' ? 'text-amber-300' : 'text-slate-600'}`}>
            {st.state === 'done' ? (
              <Check className="w-4 h-4" />
            ) : st.state === 'run' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : st.state === 'off' ? (
              <Flag className="w-4 h-4" />
            ) : (
              <span className="block w-2 h-2 m-1 rounded-full bg-current" />
            )}
          </span>
          <span className="min-w-0">
            <span className={`block text-[12.5px] ${st.state === 'wait' ? 'text-slate-500' : 'text-slate-200'}`}>{st.name}</span>
            {st.detail && st.state !== 'wait' && <span className="block text-[11px] text-slate-500 truncate">{st.detail}</span>}
          </span>
        </div>
      ))}
    </div>
  );
  /** A one-click export running: its steps; done: one green line, the steps behind "Steps ▾". */
  const running = Boolean(oneClickMode) && phase !== 'idle';
  const openedOk = Boolean(oneClickMode) && phase === 'idle' && done !== null && opened !== null && !oneClickFailed;
  const doneBar = openedOk && opened && (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[12.5px]">
        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
        <span className="text-slate-100">
          Opened in Resolve as <b>"{opened.project}"</b>
        </span>
        <span className="text-[11.5px] text-emerald-200/80 min-w-0 truncate">
          {[opened.folder ? opened.folder.split('/').join(' › ') : '', done ? `${done.files.length} files` : '', opened.subtitles === 'timeline' ? 'subtitles on ST1' : '', opened.saved === false ? 'save the project in Resolve' : 'project saved'].filter(Boolean).join(' · ')}
        </span>
        <span className="ml-auto flex items-center gap-3">
          {done && (
            <button type="button" onClick={() => revealDavinciFolder(done.folder).catch(onError)} className="text-[11.5px] text-indigo-300 hover:text-indigo-200 cursor-default">
              Show the package folder
            </button>
          )}
          <button type="button" onClick={() => setStepsOpen((v) => !v)} aria-expanded={stepsOpen} className="flex items-center gap-1 text-[11.5px] text-slate-300 hover:text-slate-100 cursor-default">
            {stepRows.length} steps
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${stepsOpen ? 'rotate-180' : ''}`} />
          </button>
        </span>
      </div>
      {stepsOpen && stepList}
    </div>
  );

  const side = useExportSide('davinci', busy ? 'The DaVinci export is being made' : null);
  const resolveChip = !resolve
    ? resolveChecked
      ? 'Could not check for Resolve'
      : 'Looking for Resolve…'
    : !resolve.installed
      ? 'Resolve not found'
      : `Resolve${edition} · ${resolve.running ? 'open' : 'closed'}`;
  const status = busy
    ? busy
    : done
      ? [`Exported ${done.files.length} ${done.files.length === 1 ? 'file' : 'files'}${done.kept.length ? `, ${done.kept.length} unchanged` : ''}`, done.fpsNote, ...done.notes, after].filter(Boolean).join(' · ')
      : blocked;
  const primary = done && !busy ? 'Export again' : afterMode === 'project' ? 'Export to Resolve' : afterMode === 'open' ? 'Export and open' : 'Export package';

  return (
    <CenteredPanel open={open} onClose={close} side={side} label="Export for DaVinci Resolve" className="max-w-[64rem]">
      <header className="flex items-center gap-3 px-5 py-3.5 border-b border-edge">
        <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-indigo-500/15 text-indigo-300">
          <FolderOutput className="w-5 h-5" />
        </span>
        <span className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-100">Export for DaVinci Resolve</h2>
          <p className="text-[12px] text-slate-400 truncate">
            {title} · {placedCount} {placedCount === 1 ? 'line' : 'lines'} · {length}
            {speakerCount > 1 ? ` · ${speakerCount} speakers` : ''}
          </p>
        </span>
        <span
          className={`hidden sm:flex items-center gap-1.5 text-[11.5px] px-2 py-1 rounded-md border ${
            resolve?.installed ? (resolve.running ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' : 'bg-slate-800 text-slate-300 border-edge') : 'bg-slate-800 text-slate-400 border-edge'
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-current" />
          {resolveChip}
          {resolveChecked && (
            <button type="button" onClick={checkResolve} className="ml-1 text-indigo-300 hover:text-indigo-200 cursor-default">
              Check again
            </button>
          )}
        </span>
        <button type="button" onClick={close} aria-label="Close" className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default">
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="px-5 py-4 flex flex-col gap-4 overflow-y-auto">
        {pendingCount > 0 && (
          <p className="text-[12px] leading-snug text-amber-300">
            {pendingCount === 1 ? '1 line changed' : `${pendingCount} lines changed`} since the last Sync. The export is the dub as synced; Sync again first to take the change{pendingCount === 1 ? '' : 's'} in.
          </p>
        )}

        {running && stepList}
        {doneBar}

        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_18rem] gap-3">
          {packageView}
          {resolveCard}
        </div>

        {checksView}

        {!running && afterRow}

        {done && !busy && (afterMode !== 'project' || oneClickFailed) && (
          <div className="rounded-xl bg-slate-800/50 px-4 py-3 text-[12px] leading-relaxed text-slate-300">
            <div className="font-semibold text-slate-200 mb-0.5">Then in Resolve</div>
            {prefs.timeline ? (
              <>
                <div>
                  1. File › Import › Timeline, pick <span className="font-mono text-slate-200">{timelineName}</span>
                </div>
                <div>2. Keep "Automatically import source clips into media pool" on</div>
                <div>{videoOn ? '3. Your video is already on V1, under the dub' : '3. Put your video on V1 at the start, or copy the dub tracks into your edit'}</div>
                {subtitlesOn && (
                  <div>
                    4. Subtitles: File › Import › Subtitle, pick <span className="font-mono text-slate-200">{srtFileName}</span>, then drag it to the timeline's very start ({prefs.timecode}).
                  </div>
                )}
              </>
            ) : (
              <>
                <div>1. Import the files into the Media Pool</div>
                <div>2. Right-click the dub › Insert Selected Clips to Timeline Using Timecode</div>
                {subtitlesOn && (
                  <div>
                    3. Subtitles: File › Import › Subtitle, pick <span className="font-mono text-slate-200">{srtFileName}</span>, then drag it to the timeline's very start.
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {status && (
          <p className={`flex items-center gap-2 text-[12px] leading-snug ${blocked && !busy && !done ? 'text-amber-300' : 'text-slate-400'}`}>
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {done && !busy && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            <span className="min-w-0">{status}</span>
          </p>
        )}
      </div>

      <footer className="mt-auto flex items-center gap-3 px-5 py-3 border-t border-edge">
        <FolderOpen className="w-4 h-4 text-slate-500 shrink-0" />
        <input
          value={folder}
          onChange={(e) => pickFolderFor(e.target.value)}
          spellCheck={false}
          aria-label="Export folder"
          className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-slate-950/60 border border-edge font-mono text-[11.5px] text-slate-300 focus:outline-none focus:border-indigo-500"
        />
        {pickFolder && (
          <button
            type="button"
            onClick={() => pickFolder(folder).then((f) => f && pickFolderFor(f)).catch(() => {})}
            className="h-9 px-3 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default shrink-0"
          >
            Change
          </button>
        )}
        {done && !busy && (
          <button type="button" onClick={() => revealDavinciFolder(done.folder).catch(onError)} className="shrink-0 text-[12px] text-indigo-300 hover:text-indigo-200 cursor-default">
            Open folder
          </button>
        )}
        <span className="hidden md:inline shrink-0 text-[11.5px] text-slate-500">
          {files.length} {files.length === 1 ? 'file' : 'files'}
        </span>
        <button type="button" onClick={close} className="h-9 px-4 rounded-lg border border-slate-700 text-[13px] text-slate-200 hover:bg-slate-800 cursor-default shrink-0">
          {done ? 'Close' : 'Cancel'}
        </button>
        <button
          type="button"
          onClick={() => run(oneClickMode)}
          disabled={Boolean(blocked) || Boolean(busy)}
          className="h-9 px-5 flex items-center gap-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[13px] font-semibold whitespace-nowrap transition-colors disabled:bg-slate-800 disabled:text-slate-500 cursor-default shrink-0"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {primary}
        </button>
      </footer>
    </CenteredPanel>
  );
};

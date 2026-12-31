import { ExportPage, closeExport, flipListed, useExportTicks, type ExportFile } from './ExportNav';
import { Choice, Group, More, Pick, Row, Switch, Tick } from './ExportParts';
import { startRun, type Made } from '../services/exportRun';
import type { MakeAt } from '../services/exportPlace';
import { stillTracks, type ScreenStill } from '../services/screenTextStills';
import type { VideoFrame } from '../services/videoFrame';
import { archiveFolderFor, prepareArchive } from '../services/archive';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FolderOpen, RefreshCw, TriangleAlert } from 'lucide-react';
import { DhvaniApiError } from '../services/apiClient';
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
import { makeForDavinci, type V1Source } from '../services/renderMake';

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

/**
 * Export for DaVinci Resolve: the synced dub as a folder Resolve's free
 * version imports with no scripts. An FCPXML timeline (each line a clip in
 * place, a track per speaker, problem lines marked), the dub as a WAV that
 * says its start timecode, and the subtitles as SRT.
 *
 * It shows no timeline: Resolve opens its own. It shows the package as a list of
 * tracks, what Resolve gets, and the lines to check with a thin strip of where
 * they fall. The files go in a folder of their own, kept for the project, so
 * that exporting again writes over the same ones and Resolve keeps its links.
 */
export const DavinciExportWindow: React.FC<{
  open: boolean;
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
  /** What V1's masked stretches are made from. */
  v1Source?: V1Source | null;
  /** Video edit's cut of the original (V1 trim): only that stretch goes on the timeline. */
  cut?: { start: number; end: number; removed?: { start: number; end: number }[] } | null;
  /** V1's pieces where the user put them; null while V1 is whole. */
  runs?: { at: number; from: number; to: number }[] | null;
  /** Edit timing's edits: the clips of the original put on the dub get clips of their own. */
  edits?: SyncEdits | null;
  /** The project's id: its folder and its Resolve name are kept for it. Absent = kept by file name. */
  projectKey?: string;
  /** Opens a line to check on the Dub page (the window closes); absent = no Open. */
  onOpenLine?: (key: string) => void;
  onError: (err: unknown) => void;
  /** An AI app's export (dhvani_app_export_davinci): runs by itself once the window is ready, into `folder` when given, and answers with the files. */
  auto?: { requestId: string; folder?: string; onDone: (outcome: { result?: unknown; error?: string }) => void } | null;
}> = ({ open, title, fileStem, report, dub, stems, colorOf, buildSrt, subtitleLanguage, pendingCount = 0, hasSubtitles = true, source = null, reviewVideoName = null, loadReviewVideo, inserts = null, videoOff = false, screenStills: stillsGiven = NO_STILLS, leadIn = 0, videoTransform = null, frame = null, leftOut = NO_NOTES, v1Source = null, cut = null, runs = null, edits = null, projectKey, onOpenLine, onError, auto = null }) => {
  const ticked = useExportTicks().on.includes('davinci');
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
  const [done, setDone] = useState<DavinciExportResult | null>(null);
  /** What Resolve made, once a one-click export is done. */
  const [page, setPage] = useState<ResolvePage>('edit');
  const [opened, setOpened] = useState<{ page?: string | null; project: string; subtitles: 'timeline' | 'pool' | 'failed' | 'none'; saved?: boolean; folder?: string; newFolder?: string } | null>(null);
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
    setOpened(null);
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
    ...(prefs.timeline ? [timelineName, ...tracks.map((t) => t.fileName), ...(picked?.files.map((f) => f.fileName) ?? []), ...(picked?.clips.flatMap((c) => (c.masked || c.maskedV1 ? [c.file] : [])) ?? []), ...stills.map((st) => (prefs.screenTextAs === 'clip' ? st.fileName.replace(/\.png$/i, '.mov') : st.fileName))] : []),
    ...(fullDub ? [dubFileName] : []),
    ...(subtitlesOn ? [srtFileName] : []),
  ].filter((f, i, all) => f && all.indexOf(f) === i);
  const blocked = !dub
    ? 'The synced dub is not loaded yet.'
    : !resolveName.trim()
      ? 'Name the project for Resolve.'
    : !folder.trim()
      ? 'Give its files a folder.'
      : !tcOk
        ? `Start timecode must be HH:MM:SS:FF at ${prefs.fps} fps.`
        : files.length === 0
          ? 'Pick at least one file.'
          : null;

  /** Writes the package, then opens Resolve or makes the project in it, as picked. */
  const run = async (mode: 'studio' | 'free' | null, { signal, step }: { signal: MakeAt['signal']; step: MakeAt['step'] }): Promise<Made & { result: DavinciExportResult }> => {
    if (blocked || !dub) throw new Error(blocked ?? 'The synced dub is not loaded yet.');
    const srtText = subtitlesOn ? buildSrt() : null;
    step('Starting…');
    setOpened(null);
    const videoBlob = videoOn ? (sourceIsVideo ? source : await (loadReviewVideo?.() ?? Promise.resolve(null))) : null;
    if (videoOn && !videoBlob) throw new Error('The review video could not be read. Add it again on the Dub page, or export without the video.');
    // Into the archive: its folder and template are made first, as every archive save does.
    const archived = archiveFolderFor('Video Project');
    if (archived && folder.trim().startsWith(archived)) await prepareArchive();
    // Off: this export gets a folder of its own, and the files of the one before stay as they were.
    const target = prefs.sameFiles ? folder.trim() : await freshDavinciFolder(folder.trim());
    if (target !== folder.trim()) setFolder(target);
    const notes: string[] = [];
    // Clips with masks are made with them cut out: Resolve has nothing like them to take over.
    const ready = picked && (await makeForDavinci(picked, videoBlob ?? (sourceIsVideo ? source : await (loadReviewVideo?.() ?? Promise.resolve(null))), v1Source, { signal: signal ?? new AbortController().signal, onStep: step }));
    const exportTo = (into: string) => exportForDavinci({
      folder: into,
      title: resolveName.trim(),
      fileStem,
      fps: prefs.fps,
      fpsAuto,
      video: videoBlob && videoFileName ? { fileName: videoFileName, blob: videoBlob } : null,
      videoOff,
      guide: guideOn && source && guideFileName ? { fileName: guideFileName, blob: source } : null,
      inserts: ready,
      stills,
      stillsAs: prefs.screenTextAs,
      leadIn,
      cut,
      runs,
      videoTransform: videoOn ? videoTransform : null,
      frame: prefs.timeline ? frame : null,
      notes: leftOut,
      timecode: prefs.timecode.trim(),
      tracks,
      timeline: prefs.timeline,
      markers: prefs.markers,
      audio: fullDub ? [{ fileName: dubFileName, blob: dub }] : [],
      srt: srtText ? { fileName: srtFileName, text: srtText } : null,
      onStep: step,
      signal,
    });
    let result: DavinciExportResult;
    try {
      result = await exportTo(target);
    } catch (err) {
      // Resolve holds a file of the last export open, so it can't be written over:
      // this export goes to a new folder beside it, and the one Resolve has stays as it was.
      if (!(err instanceof DhvaniApiError && err.code === 'file_in_use')) throw err;
      step('A file is open in Resolve: exporting to a new folder…');
      const fresh = await freshDavinciFolder(target);
      setFolder(fresh);
      result = await exportTo(fresh);
      notes.push(`A file was open in Resolve, so this export went to a new folder: ${fresh.split(/[\\/]/).pop()}`);
    }
    setDone(result);
    if (result.fpsFromVideo && result.fps !== prefs.fps) set({ fps: result.fps });
    /** Resolve has the project already: nothing is left to import by hand. */
    let imported = false;
    if (mode && result.timeline) {
      step(mode === 'studio' ? 'Opening in Resolve Studio… (it may take a minute while Resolve starts)' : 'Opening in DaVinci Resolve… leave Resolve alone until this finishes');
      try {
        const made = await (mode === 'studio' ? openInResolveStudio : openInResolveFree)({
          timeline: result.timeline,
          page,
          srt: result.files.find((f) => /\.srt$/i.test(f)) || null,
          name: resolveName.trim(),
          fps: result.fps,
          folder: resolveFolder,
        });
        setOpened(made);
        imported = true;
        notes.push(
          `Opened in Resolve as "${made.project}"${made.folder ? ` in ${made.folder.split('/').join(' › ')}` : ''}`,
          made.subtitles === 'timeline' ? 'subtitles on ST1' : made.subtitles === 'pool' ? 'subtitles in the Media Pool: drag them to the start' : made.subtitles === 'failed' ? 'subtitles not imported' : '',
          made.page !== page ? `select ${page} in Resolve to continue` : '',
          'saved' in made && !made.saved ? 'save the project in Resolve' : ''
        );
      } catch (err) {
        notes.push('Not opened in Resolve: the files are exported, so File › Import › Timeline works by hand');
        onError(err);
      }
    } else {
      if (prefs.copyPath && result.timeline) notes.push((await copyText(result.timeline)) ? 'Timeline path copied' : 'Could not copy the path');
      if (prefs.openResolve && canOpenResolve) {
        const started = await openResolve().catch(() => null);
        notes.push(!started ? 'Resolve did not start' : started.running ? 'Resolve is already open' : 'Resolve is starting');
      }
    }
    return {
      result,
      name: `${result.folder.split(/[\\/]/).pop()} (${result.files.length} files)`,
      note: [result.kept.length ? `${result.kept.length} unchanged` : '', result.fpsNote, ...result.notes, ...notes].filter(Boolean).join(' · '),
      reveal: () => revealDavinciFolder(result.folder),
      more: imported ? undefined : byHand,
    };
  };
  // An AI app's export: into its folder, then run once everything it needs is there (or say what is missing).
  const autoStarted = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !auto || autoStarted.current === auto.requestId) return;
    if (auto.folder && folder !== auto.folder) {
      setFolder(auto.folder);
      return;
    }
    if (!folder.trim()) return;
    const timer = window.setTimeout(() => {
      if (autoStarted.current === auto.requestId) return;
      autoStarted.current = auto.requestId;
      let result: DavinciExportResult | undefined;
      const making =
        blocked || !dub
          ? null
          : startRun([
              {
                kind: 'davinci',
                name: folderName,
                make: async (ctx) => {
                  const made = await run(null, ctx);
                  result = made.result;
                  return made;
                },
              },
            ]);
      if (!making) {
        auto.onDone({ error: blocked || 'Another export is still being made.' });
        return;
      }
      void making.then(({ items }) =>
        auto.onDone(
          result
            ? { result: { folder: result.folder, timeline: result.timeline, files: result.files, fps: result.fps, notes: result.notes } }
            : { error: items[0]?.error ?? 'The DaVinci export stopped.' }
        )
      );
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, auto, folder, blocked, dub]);

  // ── After export: files only, open Resolve, or a new project in Resolve (one click).
  const oneClickAvailable = prefs.timeline && (freeBridgeOffered || studioOffered);
  const afterMode: 'files' | 'open' | 'project' = !prefs.openResolve || !canOpenResolve ? 'files' : prefs.oneClick && oneClickAvailable ? 'project' : 'open';
  /** Until Resolve is looked for, the rows are those of the choice kept from last time: they do not come in a second later. */
  const shownAfter = !resolveChecked ? (!prefs.openResolve ? 'files' : prefs.oneClick ? 'project' : 'open') : afterMode;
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
    closeExport();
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
  const checksView =
    checks.length === 0 ? (
      <p className="mt-4 flex items-center gap-2 text-[12.5px] text-slate-400">
        <Check className="w-4 h-4 text-emerald-400" />
        No line to check: every line sits in its place.
      </p>
    ) : (
      <section aria-label="Lines to check" className="mt-3 flex flex-col gap-2">
        <div className="min-h-[34px] flex flex-wrap items-center gap-2">
          <h3 className="text-[12px] font-semibold text-amber-300">{leftToCheck} to check</h3>
          <span className="inline-flex gap-0.5">
            {[null, ...kinds].map((k) => (
              <button
                key={k ?? 'all'}
                type="button"
                onClick={() => setCheckFilter(k)}
                aria-pressed={checkFilter === k}
                className={`h-6 px-2.5 rounded-full text-[12px] cursor-default ${checkFilter === k ? 'bg-white/12 text-white' : 'text-slate-400 hover:bg-white/7'}`}
              >
                {k ?? 'All'} {k ? checks.filter((c) => c.kind === k).length : checks.length}
              </button>
            ))}
          </span>
          <span className="xw-hide ml-auto flex items-center gap-1 text-[11.5px] text-slate-500">
            {kbd('J')} {kbd('K')} next · {onOpenLine ? <>{kbd('Enter')} open line · </> : null}
            {kbd('Space')} looked at
          </span>
        </div>
        {/* The whole length, with a flag where each line to check falls. */}
        <div className="relative h-2 rounded-full bg-white/7">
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
        <div ref={checkTable} tabIndex={0} onKeyDown={onCheckKey} className="xw-box max-h-64 overflow-y-auto outline-none focus-visible:ring-1 focus-visible:ring-slate-600">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 z-[1] bg-[#1f2023]">
              <tr className="text-left text-[11.5px] text-slate-500">
                <th className="font-medium px-3 py-1.5">Timecode</th>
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
                  <td className="px-3 py-1.5 font-mono text-[12px] text-slate-200 whitespace-nowrap">{tc(c.at)}</td>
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
                      <button type="button" onClick={() => openCheck(c.key)} className="px-2 h-6 rounded-md text-[12px] text-slate-400 hover:bg-white/8 hover:text-white cursor-default whitespace-nowrap">
                        Open
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );

  // ── Package: each track as a row, its tick and what it is; the file it reads is in its tip.
  const dubAudio = dub && /wav|wave/i.test(dub.type) ? 'WAV' : 'MP3';
  const insertMax = inserts?.clips.length ? Math.max(...inserts.clips.map((c) => c.track)) : 0;
  const firstSoundTrack = tracks.length + 1;
  type PackRow = { key: string; on: boolean; toggle: (() => void) | null; code: string; name: string; file: string; detail: string };
  const packRows: PackRow[] = [
    {
      key: 'timeline',
      on: prefs.timeline,
      toggle: () => set({ timeline: !prefs.timeline }),
      code: 'TL',
      name: 'Timeline',
      file: timelineName,
      detail: 'FCPXML · each line a clip in place',
    },
    ...(hasSubtitles || prefs.subtitles
      ? [{ key: 'st1', on: subtitlesOn, toggle: hasSubtitles ? () => set({ subtitles: !prefs.subtitles }) : null, code: 'ST1', name: `Subtitles · ${subtitleLanguage || 'dub'}`, file: srtFileName, detail: hasSubtitles ? 'SRT · timed to the dub' : 'None for the synced dub yet' }]
      : []),
    ...(videoName
      ? [{ key: 'v1', on: videoOn, toggle: prefs.timeline ? () => set({ video: !prefs.video }) : null, code: 'V1', name: 'Video', file: videoSavedName || '', detail: `${sourceIsVideo ? 'The original' : 'The review video'}, copied as is${videoOff ? ' · off, as in Video edit' : ''}` }]
      : []),
    ...(inserts?.clips.length
      ? [
          {
            key: 'v2',
            on: insertsOn,
            toggle: prefs.timeline ? () => set({ inserts: !prefs.inserts }) : null,
            code: `V2${insertMax > 2 ? `–V${insertMax}` : ''}`,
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
            code: `V${stillTrack}${textTrackCount > 1 ? `–V${stillTrack + textTrackCount - 1}` : ''}`,
            name: stillsGiven.every((st) => st.item.screen) ? 'Screen text' : stillsGiven.some((st) => st.item.screen) ? 'Texts and screen text' : 'Texts',
            file: `${stillsGiven.length} ${prefs.screenTextAs === 'clip' ? '.mov' : '.png'}`,
            detail: prefs.screenTextAs === 'clip' ? 'The same motion, each with a clear background' : 'A picture each that fades in and out',
          },
        ]
      : []),
    {
      key: 'dub',
      on: prefs.timeline,
      toggle: null,
      code: `A1${prefs.timeline && tracks.length > 1 ? `–A${tracks.length}` : ''}`,
      name: prefs.timeline && tracks.length > 1 ? `Dub · ${tracks.length} speakers` : 'Dub',
      file: prefs.timeline ? (tracks.length > 1 ? `${tracks.length} files` : tracks[0]?.fileName || dubFileName) : dubFileName,
      detail: tracks.length > 1 ? 'A track per speaker, each line a clip' : 'One track, each line a clip',
    },
    ...(addedSounds.length
      ? [
          {
            key: 'added',
            on: addedOn,
            toggle: prefs.timeline ? () => set({ addedTracks: !prefs.addedTracks }) : null,
            code: `A${firstSoundTrack}${soundLanes.length > 1 ? `–A${firstSoundTrack + soundLanes.length - 1}` : ''}`,
            name: addedTrackCount === 1 ? addedSounds[0].name : `Added tracks (${addedTrackCount})`,
            file: `${new Set(addedSounds.map((s) => s.file)).size} files`,
            detail: `${addedSounds.length} clip${addedSounds.length === 1 ? '' : 's'} where they play, cut pieces too`,
          },
        ]
      : []),
    ...(source
      ? [{ key: 'guide', on: guideOn, toggle: prefs.timeline ? () => set({ guide: !prefs.guide }) : null, code: `A${firstSoundTrack + soundLanes.length}`, name: 'Original guide', file: guideFileName || originalFileName(fileStem, source, 'original'), detail: 'Last track, muted in Resolve' }]
      : []),
    {
      key: 'full',
      on: fullDub,
      toggle: dubForTimeline ? null : () => set({ fullDub: !prefs.fullDub }),
      code: '—',
      name: 'Full dub file',
      file: dubFileName,
      detail: dubForTimeline ? 'The timeline reads it' : `${dubAudio} · its start timecode inside`,
    },
  ];
  const resolveChip = !resolve
    ? resolveChecked
      ? 'Could not check for Resolve'
      : 'Looking for Resolve…'
    : !resolve.installed
      ? 'Resolve not found'
      : `Resolve${edition} · ${resolve.running ? 'open' : 'closed'}`;
  const packageView = (
    <Group title="Package" end={`${files.length} ${files.length === 1 ? 'file' : 'files'}`}>
      <div className="xw-box">
        {packRows.map((row) => {
          const on = ticked && row.on;
          return (
            <button
              key={row.key}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={ticked && !row.toggle}
              title={row.file}
              className={`xw-file ${on ? 'on' : ''}`}
              onClick={() => {
                // Nothing of it was asked for yet: the package is, with this in it.
                if (!ticked) flipListed('davinci');
                if (!ticked && row.on) return;
                row.toggle?.();
              }}
            >
              <Tick on={on} />
              <span className="tag">{row.code}</span>
              <span className="words">
                <b>{row.name}</b>
                <small>{row.detail}</small>
              </span>
            </button>
          );
        })}
      </div>
    </Group>
  );

  // ── Resolve: what it gets, to match against its project settings.
  const resolveView = (
    <Group
      title="Resolve"
      end={
        <>
          <span className="flex items-center gap-2 text-slate-300">
            <span className={`w-[7px] h-[7px] rounded-full ${resolve?.installed ? (resolve.running ? 'bg-emerald-400' : 'bg-slate-400') : 'bg-slate-600'}`} />
            {resolveChip}
          </span>
          {resolveChecked && (
            <button type="button" onClick={checkResolve} title="Look for Resolve again" aria-label="Look for Resolve again" className="xw-i">
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </>
      }
    >
      <div className="xw-box">
        <Row
          name="Project name"
          title="The project and timeline get this name in Resolve. Kept for this project."
          hint={
            opened && opened.project !== resolveName.trim() ? (
              `Made as "${opened.project}": the name was taken`
            ) : resolveName !== defaultName ? (
              <button type="button" onClick={() => nameResolve(defaultName)} title={`Back to "${defaultName}"`} className="text-indigo-300 hover:text-indigo-200 cursor-default">
                Reset
              </button>
            ) : undefined
          }
        >
          <input value={resolveName} onChange={(e) => nameResolve(e.target.value)} spellCheck={false} aria-label="Project name in Resolve" className={`xw-field w-[156px] ${resolveName.trim() ? '' : 'bad'}`} />
        </Row>
        <Row name="Start TC" title="Resolve's default is 01:00:00:00">
          <input value={prefs.timecode} onChange={(e) => set({ timecode: e.target.value })} spellCheck={false} aria-label="Start timecode" className={`xw-field w-[112px] font-mono ${tcOk ? '' : 'bad'}`} />
        </Row>
        <Row name="Frame rate" title={done?.fpsFromVideo ? `${done.fps} fps, read from the video` : fpsAuto ? 'Read from the video when exporting' : 'Match your Resolve timeline'}>
          <Pick
            label="Frame rate"
            value={fpsAuto ? 'auto' : prefs.fps}
            onChange={(v) => (v === 'auto' ? set({ fpsAuto: true }) : set({ fps: v as DavinciFps, fpsAuto: false }))}
            options={[...(videoOn ? [{ value: 'auto', label: 'From the video' }] : []), ...DAVINCI_FPS.map((f) => ({ value: f, label: `${f} fps` }))]}
          />
        </Row>
        <Row name="Dub tracks" title={perSpeakerPossible ? undefined : 'Needs 2 or more speakers with their own stems'}>
          <Choice
            low
            label="The dub's tracks"
            value={perSpeakerPossible && prefs.perSpeaker ? 'speaker' : 'one'}
            onChange={(v) => set({ perSpeaker: v === 'speaker' })}
            options={[
              { value: 'one', label: 'One track' },
              { value: 'speaker', label: 'Per speaker', disabled: !perSpeakerPossible },
            ]}
          />
        </Row>
        {stillsOn && (
          <Row name="Texts as">
            <Choice
              low
              label="Texts as"
              value={prefs.screenTextAs}
              onChange={(v) => set({ screenTextAs: v })}
              options={[
                { value: 'clip', label: 'Animated', title: 'The same motion as in Dhvani, each a .mov with a clear background (ProRes 4444)' },
                { value: 'still', label: 'Stills', title: 'One picture each that fades in and out: quicker to export' },
              ]}
            />
          </Row>
        )}
        <Row name="Checks as markers" title="Each line to check becomes a marker on the timeline, its note the issue">
          {problemCount > 0 && <span className="text-[12px] tabular-nums text-amber-300">{problemCount}</span>}
          <Switch label="Checks as markers in Resolve" on={prefs.markers && prefs.timeline} onChange={prefs.timeline ? (markers) => set({ markers }) : undefined} />
        </Row>
      </div>
    </Group>
  );

  // ── What it comes to there, to match against its project settings.
  const gets = (
    <More title="What Resolve gets" value={`ends at ${tc(duration)}`}>
      <div className="xw-box">
        <Row name="Ends at">
          <span className="value font-mono text-[12px]">{tc(duration)}</span>
        </Row>
        <Row name="Tracks">
          <span className="value font-mono text-[12px] leading-snug">
            {[subtitlesOn ? 'ST1' : '', videoOn ? 'V1' : '', insertsOn && insertTracks.length ? `V2${insertTracks[0] > 2 ? `–V${insertTracks[0]}` : ''}` : '', stillsOn ? `V${stillTrack}` : '', prefs.timeline ? `A1${tracks.length > 1 ? `–A${tracks.length}` : ''}` : '', guideOn ? `A${firstSoundTrack + soundLanes.length} off` : '']
              .filter(Boolean)
              .join(' · ') || '—'}
          </span>
        </Row>
        <Row name="Audio">
          <span className="value">
            {dubAudio}
            {dub && /wav|wave/i.test(dub.type) ? ' · 48 kHz' : ''}
          </span>
        </Row>
        {leadIn > 0 && (
          <Row name="Lead-in">
            <span className="value">{leadIn.toFixed(2)} s</span>
          </Row>
        )}
      </div>
    </More>
  );

  const afterNote =
    shownAfter === 'project'
      ? freeBridgeOffered
        ? 'Free Resolve: Dhvani runs its script from Workspace › Scripts. Your open project is saved first. Beta.'
        : 'Resolve Studio: needs Preferences › System › General › External scripting using: Local. Beta.'
      : shownAfter === 'open'
        ? 'Then File › Import › Timeline in Resolve.'
        : 'The files only; import them yourself.';
  const after3 = [
    { value: 'files', label: 'Files only' },
    { value: 'open', label: 'Open Resolve', disabled: !canOpenResolve, description: canOpenResolve ? undefined : 'DaVinci Resolve is not installed in its usual place' },
    {
      value: 'project',
      label: 'New project in Resolve',
      disabled: !canOpenResolve || !oneClickAvailable,
      description: !prefs.timeline ? 'Needs the timeline' : oneClickAvailable ? undefined : 'Free Resolve: in the Dhvani desktop app on Windows',
    },
  ];
  const typing = typedFolder !== null || Boolean(pmFolders && !pmFolders.found);
  const folderHint = typing
    ? pmFolders && !pmFolders.found
      ? "Dhvani can't read this Resolve's folders: type one. Empty = the folder open in Resolve."
      : 'Use / for a folder inside a folder. Enter to keep it.'
    : !prefs.resolveFolder
      ? 'Open the folder you want in Resolve first'
      : pmFolders?.folders.includes(prefs.resolveFolder)
        ? '\u00a0' // its line stays
        : "New: made in Resolve's Project Manager";
  const afterView = (
    <Group title="After export">
      <div className="xw-box">
        <Row name="Then">
          <Pick
            label="After export"
            value={shownAfter}
            onChange={(v) => set(v === 'files' ? { openResolve: false } : v === 'open' ? { openResolve: true, oneClick: false } : { openResolve: true, oneClick: true })}
            options={after3}
          />
        </Row>
        {shownAfter === 'project' && (
          <>
            <Row name="Open page" hint={page === 'fairlight' ? 'Use separate tracks for mixing. Dolby Atmos mastering requires Resolve Studio.' : undefined}>
              <Pick label="Page to open in Resolve" value={page} onChange={(v) => setPage(v as ResolvePage)} menuWidth={160} options={RESOLVE_PAGES.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))} />
            </Row>
            <Row name="Folder" title="The folder in Resolve's Project Manager the new project goes in" hint={folderHint}>
              {typing ? (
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
                  className="xw-field w-[160px]"
                />
              ) : (
                <>
                  <Pick
                    label="Folder in Resolve"
                    value={prefs.resolveFolder}
                    onChange={(v) => (v === '\u0000new' ? setTypedFolder(prefs.resolveFolder ? `${prefs.resolveFolder.split('/').join(' / ')} / ` : '') : set({ resolveFolder: v }))}
                    options={[
                      { value: '', label: 'Where Resolve is', description: "The folder open in Resolve's Project Manager" },
                      ...(prefs.resolveFolder && !pmFolders?.folders.includes(prefs.resolveFolder) ? [{ value: prefs.resolveFolder, label: prefs.resolveFolder.split('/').join(' › '), hint: 'new' }] : []),
                      ...(pmFolders?.folders ?? []).map((f) => ({ value: f, label: f.split('/').join(' › ') })),
                      { value: '\u0000new', label: 'New folder…', description: prefs.resolveFolder ? `Inside ${prefs.resolveFolder.split('/').join(' › ')}, or anywhere` : 'Made in Resolve when the export runs' },
                    ]}
                    disabled={!pmFolders}
                    placeholder="Reading…"
                    menuWidth={340}
                  />
                  <button type="button" onClick={() => readFolders()} title="Read Resolve's folders again" aria-label="Read Resolve's folders again" className="xw-i -ml-2">
                    <RefreshCw className={`w-4 h-4 ${pmFolders ? '' : 'animate-spin'}`} />
                  </button>
                </>
              )}
            </Row>
          </>
        )}
        <div className="xw-row wide" title={folder}>
          <span className="name">Files in</span>
          <input value={folder} onChange={(e) => pickFolderFor(e.target.value)} spellCheck={false} aria-label="Folder of the DaVinci files" className={`xw-field flex-1 min-w-0 !text-[12px] ${folder.trim() ? '' : 'bad'}`} />
          {pickFolder && (
            <button type="button" onClick={() => pickFolder(folder).then((f) => f && pickFolderFor(f)).catch(() => {})} title="Pick its folder" aria-label="Pick its folder" className="xw-i">
              <FolderOpen className="w-4 h-4" />
            </button>
          )}
        </div>
        <Row name="Write over the same files" title={prefs.sameFiles ? 'Export again writes over the same files. Same names, so Resolve keeps its links.' : 'Each export gets a new folder beside this one.'}>
          <Switch label="Export again writes over the same files" on={prefs.sameFiles} onChange={(sameFiles) => set({ sameFiles })} />
        </Row>
        {prefs.timeline && shownAfter !== 'project' && (
          <Row name="Copy the timeline's path">
            <Switch label="Copy the timeline's path" on={prefs.copyPath} onChange={(copyPath) => set({ copyPath })} />
          </Row>
        )}
      </div>
      <p className="xw-note mt-2">{afterNote}</p>
    </Group>
  );

  // ── What is left to do in Resolve once the files are there, when Dhvani does not do it itself.
  const mono = (name: string) => <span className="font-mono text-slate-200">{name}</span>;
  const byHand = (
    <div className="text-[12.5px] leading-relaxed text-slate-300">
      <div className="font-semibold text-slate-200 mb-0.5">Then in Resolve</div>
      {prefs.timeline ? (
        <>
          <div>1. File › Import › Timeline, pick {mono(timelineName)}</div>
          <div>2. Keep "Automatically import source clips into media pool" on</div>
          <div>{videoOn ? '3. Your video is already on V1, under the dub' : '3. Put your video on V1 at the start, or copy the dub tracks into your edit'}</div>
          {subtitlesOn && (
            <div>
              4. Subtitles: File › Import › Subtitle, pick {mono(srtFileName)}, then drag it to the timeline's very start ({prefs.timecode}).
            </div>
          )}
        </>
      ) : (
        <>
          <div>1. Import the files into the Media Pool</div>
          <div>2. Right-click the dub › Insert Selected Clips to Timeline Using Timecode</div>
          {subtitlesOn && (
            <div>
              3. Subtitles: File › Import › Subtitle, pick {mono(srtFileName)}, then drag it to the timeline's very start.
            </div>
          )}
        </>
      )}
    </div>
  );

  const folderName = folder.trim().split(/[\\/]/).pop() || title;
  /** The whole package is one line of the export: its files belong together. */
  const packed: ExportFile[] = [{ id: 'package', tag: 'Folder', title: 'DaVinci Resolve', count: files.length, name: () => `${folderName} (${files.length} files)`, make: (at) => run(oneClickMode, at) }];

  if (!open) return null;
  return (
    <ExportPage
      kind="davinci"
      files={packed}
      about={`${files.length} ${files.length === 1 ? 'file' : 'files'}, ${afterMode === 'project' ? 'then a project in Resolve' : afterMode === 'open' ? 'then opens Resolve' : 'a folder of its own'}`}
      blocked={auto ? null : blocked}
    >
      {pendingCount > 0 && (
        <p className="mt-2 text-[12.5px] leading-snug text-amber-300">
          {pendingCount === 1 ? '1 line changed' : `${pendingCount} lines changed`} since the last Sync. The export is the dub as synced; Sync again first to take the change{pendingCount === 1 ? '' : 's'} in.
        </p>
      )}
      <div className="xw-two">
        <div>{packageView}</div>
        <div>
          {resolveView}
          {afterView}
          {gets}
        </div>
      </div>
      {checks.length === 0 ? (
        checksView
      ) : (
        <More
          title={
            <>
              <TriangleAlert className="w-4 h-4 text-amber-300" /> {leftToCheck} {leftToCheck === 1 ? 'line' : 'lines'} to check
            </>
          }
          value="Shown in Resolve as markers, if that is on"
        >
          {checksView}
        </More>
      )}
    </ExportPage>
  );
};

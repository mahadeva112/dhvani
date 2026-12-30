import { apiGet, apiJson, apiPutBlob } from './apiClient.ts';
import type { SyncReport, SyncUnitReport } from './syncService';
import { AUDIO_CLIP_PREFIX, ORIGINAL_SPEAKER, isOriginalClip, type AudioFileRecord, type AudioTrack, type SyncEdits } from './syncEditModel.ts';
import { soundRuns } from './v1Runs.ts';
import type { PlacedFade } from './v1Fades.ts';
import { clipBefore, clipCrop, cleanKeys, hasKeys, keyBase, shiftKeys, transitionKind, clipOpacity, clipTransform, insertFrom, insertSpeed, insertTrack, isImageFile, videoInsertEnd, type ClipCrop, type ClipKeys, type ClipTransform, type VideoInsert, type VideoTracks } from './videoEdit.ts';
import { cleanMasks, masksOn } from './clipMasks.ts';
import { asPng } from './stillFiles.ts';
import { underTrackLine } from './volumeLine.ts';
import { cropSize, type VideoFrame } from './videoFrame.ts';
import { videoInsertClipKey } from './videoInsertAudio.ts';
import { renderScreenStill, stillTracks, type ScreenStill } from './screenTextStills.ts';
import { makeScreenClip } from './screenTextClips.ts';

/**
 * Export for DaVinci Resolve: the dub as files Resolve's free version
 * imports with no scripts (server/routes/davinci.js writes them). The
 * timeline is FCPXML: each dub line a clip in place, one track per speaker,
 * problem lines marked. The audio is the synced dub's own files, samples
 * untouched.
 */

/** A picture Resolve may not open (WebP, GIF, BMP, or one without a .png/.jpg name): sent as a PNG. */
const needsPng = (file: Blob) => isImageFile(file as File) && !/\.(png|jpe?g)$/i.test((file as File).name || '');

/** The extensions the export folder takes for media (server/routes/davinci.js FILE_TYPES), all Resolve opens. */
const MEDIA_EXT = /\.(mp4|mov|mkv|m4v|mxf|avi|webm|mts|m2ts|mpe?g|ts|wmv|3gp|flv|wav|mp3|m4a|aac|flac|aiff?|ogg|opus|wma|png|jpe?g)$/i;
/** A file's extension from its type, for a file named without one Resolve knows. */
const EXT_OF_TYPE: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'video/mpeg': 'mpg',
  'video/mp2t': 'ts',
  'video/3gpp': '3gp',
  'video/x-ms-wmv': 'wmv',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/webm': 'webm',
  'audio/aiff': 'aiff',
  'audio/x-aiff': 'aiff',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

/**
 * The name a clip's file goes to Resolve under: its own when Resolve knows
 * its extension, a PNG for any other picture, its type's extension when its
 * name has none Resolve knows; null for a file Resolve can't open (left out).
 */
export const resolveFileName = (name: string, type: string, picture: boolean): string | null => {
  const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  if (picture) return /\.(png|jpe?g)$/i.test(clean) ? clean : `${clean.replace(/\.[^.\s]{1,5}$/, '')}.png`;
  if (MEDIA_EXT.test(clean)) return clean;
  const ext = EXT_OF_TYPE[(type || '').toLowerCase().split(';')[0].trim()];
  return ext ? `${clean.replace(/\.[^.\s]{1,5}$/, '')}.${ext}` : null;
};

export const DAVINCI_FPS = ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'] as const;
export type DavinciFps = (typeof DAVINCI_FPS)[number];

const BASE: Record<DavinciFps, number> = { '23.976': 24, '24': 24, '25': 25, '29.97': 30, '30': 30, '50': 50, '59.94': 60, '60': 60 };

/** True for a non-drop timecode HH:MM:SS:FF that exists at this rate. */
export const isTimecode = (tc: string, fps: DavinciFps): boolean => {
  const m = /^(\d{1,2})[:.](\d{2})[:.](\d{2})[:;.](\d{2,3})$/.exec(tc.trim());
  if (!m) return false;
  const [h, min, s, f] = m.slice(1).map(Number);
  return h <= 23 && min <= 59 && s <= 59 && f < BASE[fps];
};

/** What a line's marker says in Resolve; null for a line that needs no look (the Dub page's own "to check" rule). */
export const lineNote = (unit: SyncUnitReport): string | null => {
  const n = unit.index + 1;
  if (unit.silent) return `Line ${n}: came back silent`;
  if (unit.exceeded) return `Line ${n}: too long by ${(unit.exceededBy || 0).toFixed(1)} s`;
  if (unit.short) return `Line ${n}: ends ${(unit.shortBy || 0).toFixed(1)} s before the speaker`;
  if (!unit.inSync) return unit.offset !== null && Number.isFinite(unit.offset) ? `Line ${n}: ${unit.offset > 0 ? 'late' : 'early'} by ${Math.abs(unit.offset).toFixed(1)} s` : `Line ${n}: off its timing`;
  return null;
};

/** A clip's name in Resolve: the line's number and its first words. */
export const clipName = (unit: SyncUnitReport): string => {
  const words = (unit.text || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  const short = words.length > 36 ? `${words.slice(0, 35).trimEnd()}…` : words;
  return short ? `${unit.index + 1} ${short}` : `Line ${unit.index + 1}`;
};

export interface DavinciLine {
  start: number;
  end: number;
  name: string;
  note?: string;
}

export interface DavinciTrack {
  /** Shown in the window; the speaker's name, or "Dub". */
  name: string;
  /** The file it reads, in the export folder. */
  fileName: string;
  blob: Blob;
  color?: string;
  lines: DavinciLine[];
}

/** File names a speaker's name is safe in. */
const part = (text: string) => text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'speaker';

const extensionOf = (blob: Blob) => (/wav|wave/i.test(blob.type) ? 'wav' : 'mp3');

/**
 * The tracks of the timeline. One per speaker reads each speaker's stem
 * (same length as the dub, so every file starts at the timeline's start);
 * it is possible only when every placed line's speaker has a stem. Otherwise,
 * or when asked, one track reads the whole dub.
 */
export const davinciTracks = ({
  report,
  dub,
  stems,
  fileStem,
  perSpeaker,
  colorOf = () => undefined,
  edits = null,
}: {
  report: Pick<SyncReport, 'units'>;
  dub: Blob;
  stems?: { speaker: string; blob: Blob }[] | null;
  fileStem: string;
  perSpeaker: boolean;
  colorOf?: (speaker: string) => string | undefined;
  /** Edit timing's edits: the clips of the original put on the dub become clips of their own. */
  edits?: SyncEdits | null;
}): { tracks: DavinciTrack[]; perSpeakerPossible: boolean } => {
  const placed = report.units.filter((u) => u.placedStart !== null && u.placedEnd !== null);
  const toLine = (u: SyncUnitReport): DavinciLine => {
    const note = lineNote(u);
    return { start: u.placedStart as number, end: u.placedEnd as number, name: clipName(u), ...(note ? { note } : {}) };
  };
  const originals = originalClipLines(edits);
  const bySpeaker = new Map((stems || []).map((s) => [s.speaker, s]));
  const perSpeakerPossible = bySpeaker.size > 1 && placed.length > 0 && placed.every((u) => u.speaker && bySpeaker.has(u.speaker));
  if (perSpeaker && perSpeakerPossible) {
    const tracks = (stems || [])
      .map((stem) => ({
        name: stem.speaker,
        fileName: `${fileStem} - ${part(stem.speaker)}.${extensionOf(stem.blob)}`,
        blob: stem.blob,
        color: colorOf(stem.speaker),
        // The original's own stem holds the clips of it put on the dub: no line is its, but it plays.
        lines: stem.speaker === ORIGINAL_SPEAKER ? originals : placed.filter((u) => u.speaker === stem.speaker).map(toLine),
      }))
      .filter((t) => t.lines.length > 0);
    return { tracks, perSpeakerPossible };
  }
  return { tracks: [{ name: 'Dub', fileName: `${fileStem} - dub.${extensionOf(dub)}`, blob: dub, lines: [...placed.map(toLine), ...originals] }], perSpeakerPossible };
};

/** Where the clips of the original put on the dub play, each a clip of its own named for what it is. */
export const originalClipLines = (edits: SyncEdits | null | undefined): DavinciLine[] =>
  Object.entries(edits ?? {})
    .filter(([key]) => isOriginalClip(key))
    .flatMap(([, edit]) => edit.parts)
    .filter((p) => !p.muted && p.to > p.from)
    .map((p) => ({ start: p.start, end: p.start + (p.to - p.from) / (p.rate || 1), name: 'Original audio' }))
    .sort((a, b) => a.start - b.start);

/**
 * What Video edit has that Resolve's timeline won't, and what to do there: the
 * export window lists these after an export, so nothing goes missing unsaid.
 */
export const davinciLeftOut = ({
  looks,
  cutFx,
  mix,
  texts,
  captionStyle,
  v1Fx,
  v1Fades,
  nests,
  masksGo = false,
}: {
  /** V1's masked stretches go in made (services/renderMake.ts makeForDavinci). */
  masksGo?: boolean;
  /** Nested timelines with something of their own on the clip that plays them, by name. */
  nests?: string[] | null;
  looks?: { start: number; end: number }[] | null;
  cutFx?: { at: number }[] | null;
  mix?: { original?: boolean; sound?: object; master?: object } | null;
  texts?: { behind?: boolean; screen?: unknown; end: number; start: number }[] | null;
  captionStyle?: object | null;
  /** V1's fades: Resolve has them, but for the masked stretches that lie over V1. */
  v1Fades?: unknown[] | null;
  /** V1's own effects (services/v1Fx.ts). */
  v1Fx?: { effects?: unknown; chroma?: unknown; ramp?: unknown; stabilise?: boolean; glitch?: unknown; motionBlur?: number }[] | null;
}): string[] => {
  const out: string[] = [];
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  if (looks?.length) out.push(`${n(looks.length, 'look')} (colour) stay in Dhvani: grade those stretches on Resolve's Color page`);
  if (nests?.length) out.push(`${nests.map((name) => `“${name.replace(/\.webm$/, '')}”`).join(', ')} ${nests.length === 1 ? 'goes' : 'go'} in as the clips inside, without the speed, colour, size or fades set on the whole: make it a compound clip in Resolve and set them there`);
  if (cutFx?.length) out.push(`${n(cutFx.length, 'cut effect')} on V1 (whip, flash, dip…) stay in Dhvani: add Resolve's own transitions there`);
  if (masksGo && v1Fades?.length) out.push('V1\'s fades are on V1 only: fade the masked stretches on V2 in Resolve too, where they overlap');
  if (mix?.original) out.push("The original's sound under the dub is in Dhvani's MP4 only: turn on the guide track in Resolve and set its level");
  if (mix?.sound || mix?.master) out.push("Your sound settings (Clean up, EQ, compressor, master) are in Dhvani's MP4 only: set them on Resolve's Fairlight page");
  const v1Kinds = [...(masksGo ? [] : [['masks', 'masks']]), ['Motion effects', 'effects'], ['green screen', 'chroma'], ['glitch', 'glitch'], ['motion blur', 'motionBlur'], ['a speed ramp', 'ramp'], ['stabilise', 'stabilise']].filter(([, k]) => v1Fx?.some((e) => e[k as keyof typeof e])).map(([name]) => name);
  if (v1Kinds.length) out.push(`Effects on V1 (${v1Kinds.join(', ')}) are in Dhvani's MP4 only: Resolve gets the video plain`);
  const behind = texts?.filter((t) => t.behind && !t.screen && t.end > t.start).length ?? 0;
  if (behind) out.push(`${n(behind, 'text')} behind the person come in front of them in Resolve: cut the person out with Magic Mask`);
  if (captionStyle && Object.keys(captionStyle).length) out.push("Captions come in as subtitles in Resolve's own look: set the font and colour in its Subtitle settings");
  return out;
};

/** What the window remembers between exports: the Resolve timeline's settings and the user's picks. */
export interface DavinciPrefs {
  fps: DavinciFps;
  timecode: string;
  perSpeaker: boolean;
  timeline: boolean;
  fullDub: boolean;
  subtitles: boolean;
  markers: boolean;
  /** The original's picture on V1. */
  video: boolean;
  /** The frame rate read from the video, not the one picked. */
  fpsAuto: boolean;
  /** The original's sound on a track of its own, turned off. */
  guide: boolean;
  /** Video edit's clips on V2 and up, with their sound. */
  inserts: boolean;
  /** The Screen page's replacements, as stills on a track over the clips. */
  screenText: boolean;
  /** How the replacements go: 'clip' = animated B-roll with a clear background (.mov); 'still' = a PNG that fades. */
  screenTextAs: 'clip' | 'still';
  /** The audio tracks added in Edit timing (music, room tone…), every clip where it plays. */
  addedTracks: boolean;
  /** Start Resolve when the export is done. */
  openResolve: boolean;
  /** With openResolve: Resolve also makes a new project and imports the export (Studio by script, free by the Dhvani menu script). */
  oneClick: boolean;
  /** Put the timeline's path on the clipboard, for File › Import › Timeline. */
  copyPath: boolean;
  /** Export again writes over the same files; off, each export gets a new folder. */
  sameFiles: boolean;
  /** The Project Manager folder a new project goes in, like "Hindi/Reel"; empty = the folder open in Resolve. */
  resolveFolder: string;
}

/** A folder path in Resolve's Project Manager as folder names, top first: "Dubs / Hindi", "Dubs\\Hindi" and "Dubs › Hindi" all give ["Dubs", "Hindi"]. */
export const resolveFolderParts = (text: string) =>
  String(text || '')
    .split(/[\\/›>]/)
    .map((part) => part.replace(/[\u0000-\u001f]/g, '').trim())
    .filter(Boolean)
    .slice(0, 8)
    .map((part) => part.slice(0, 80));

/** Resolve's Project Manager folders, read from its library on disk ("Hindi/Reel", top first); found false when there is none here. */
export const resolveFolders = () => apiGet<{ found: boolean; folders: string[] }>('/davinci/resolve-folders');

const PREFS_KEY = 'dhvani_davinci_export';
export const DEFAULT_DAVINCI_PREFS: DavinciPrefs = { fps: '25', timecode: '01:00:00:00', perSpeaker: true, timeline: true, fullDub: true, subtitles: true, markers: true, video: true, fpsAuto: true, guide: true, inserts: true, screenText: true, screenTextAs: 'clip', addedTracks: true, openResolve: true, oneClick: true, copyPath: true, sameFiles: true, resolveFolder: '' };

export const loadDavinciPrefs = (): DavinciPrefs => {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return DEFAULT_DAVINCI_PREFS;
    const prefs = { ...DEFAULT_DAVINCI_PREFS, ...saved };
    if (!DAVINCI_FPS.includes(prefs.fps)) prefs.fps = DEFAULT_DAVINCI_PREFS.fps;
    if (prefs.screenTextAs !== 'still') prefs.screenTextAs = 'clip';
    prefs.resolveFolder = typeof prefs.resolveFolder === 'string' ? resolveFolderParts(prefs.resolveFolder).join('/') : '';
    return prefs;
  } catch {
    return DEFAULT_DAVINCI_PREFS;
  }
};

export const saveDavinciPrefs = (prefs: DavinciPrefs) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
};

/** Where the export goes unless the user picks another folder. */
export const defaultDavinciFolder = (name: string) => apiGet<{ folder: string }>(`/davinci/folder?name=${encodeURIComponent(name)}`).then((r) => r.folder);

export const revealDavinciFolder = (folder: string) => apiJson('/davinci/reveal', { body: { folder } });

/** The folder itself when it is new or empty, else the next "folder 2", "folder 3"… */
export const freshDavinciFolder = (folder: string) => apiJson<{ folder: string }>('/davinci/fresh-folder', { body: { folder } }).then((r) => r.folder);

export interface ResolveStatus {
  installed: boolean;
  /** True for Resolve Studio, false for the free version, null when it can't be told. */
  studio: boolean | null;
  running: boolean;
}

export const resolveStatus = () => apiGet<ResolveStatus>('/davinci/resolve');

/** Starts Resolve unless it is open already; `running` says it was. */
export const openResolve = () => apiJson<{ opened: boolean; running: boolean }>('/davinci/open-resolve', { body: {} });

/**
 * Open in DaVinci, one click (beta, Resolve Studio): Resolve makes a new
 * project, imports the exported timeline and subtitles, and opens the Edit
 * page. `subtitles` says where the subtitles ended up.
 */
export const RESOLVE_PAGES = ['edit', 'fusion', 'color', 'fairlight', 'deliver'] as const;
export type ResolvePage = typeof RESOLVE_PAGES[number];
export const exportChannelWavs = (path: string) =>
  apiJson<{ folder: string; files: string[] }>('/video-export/channel-wavs', { body: { path }, retry: false });

export const makeRenderedTimeline = (path: string) =>
  apiJson<{ timeline: string; fps: DavinciFps }>('/video-export/resolve-master', { body: { path }, retry: false });

export const openInResolveStudio = (body: { timeline: string; page?: ResolvePage; srt?: string | null; name: string; fps: DavinciFps; folder?: string[] }) =>
  apiJson<{ project: string; page?: string | null; subtitles: 'timeline' | 'pool' | 'failed' | 'none'; folder?: string; newFolder?: string }>('/davinci/open-in-studio', { body });

/** Free Resolve: the Dhvani script in Workspace › Scripts makes a new project and imports the timeline and subtitles. */
export const openInResolveFree = (body: { timeline: string; page?: ResolvePage; srt?: string | null; name: string; fps: DavinciFps; folder?: string[] }) =>
  apiJson<{ project: string; page?: string | null; subtitles: 'timeline' | 'pool' | 'failed' | 'none'; saved: boolean; folder?: string; newFolder?: string }>('/davinci/open-in-free', { body });

const VIDEO_EXT = /\.(mp4|mov|mkv|m4v|mxf|avi|webm|mts|m2ts|mpe?g|ts|wmv|3gp|flv)$/i;

/** True for a file with a picture: a video by its type or its name. */
export const isVideoFile = (file: { type?: string; name?: string } | null | undefined) =>
  Boolean(file && (/^video\//i.test(file.type || '') || VIDEO_EXT.test(file.name || '')));

/** The name the original's copy gets in the export folder: the project's name, the file's own extension. */
export const originalFileName = (fileStem: string, file: { name?: string; type?: string }, role: 'video' | 'original') => {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(file.name || '')?.[1]?.toLowerCase() || (/wav/i.test(file.type || '') ? 'wav' : isVideoFile(file) ? 'mp4' : 'mp3');
  return `${fileStem} - ${role}.${ext}`;
};

/**
 * Video edit's clips on V2 and up for Resolve, and the audio tracks added in
 * Edit timing: their files, the clips, and their sound where Dhvani plays it.
 */
export interface DavinciInserts {
  /** `kind`: a video clip's file, or an added track's. */
  files: { fileName: string; blob: Blob; kind: 'video' | 'track' }[];
  clips: {
    file: string;
    track: number;
    start: number;
    from: number;
    length: number;
    enabled: boolean;
    /** Its file plays this many times as fast; a freeze holds the frame at `from`. */
    speed: number;
    freeze: boolean;
    opacity: number;
    transform: ClipTransform;
    crop: ClipCrop;
    /** Seconds it fades in from clear and out to clear (0 = none): Resolve gets a Cross Dissolve at that edge. */
    fadeIn: number;
    fadeOut: number;
    /** Seconds of cross dissolve from the clip right before it on its track (0 = a cut). */
    dissolve: number;
    /** Its keyframes, seconds from its start on the timeline. */
    keys?: ClipKeys | null;
    /** With `dissolve`: a dip to this colour instead (Resolve's Dip To Color Dissolve). */
    dip?: 'black' | 'white';
    /** A text clip drawn at the Frame's window size: it stays on the window, not moving with the picture. */
    onWindow?: boolean;
    /** Has masks, which Resolve has no word for: `file` is made of this clip with them cut out, as the export starts (services/renderMake.ts makeMaskedClip). */
    masked?: VideoInsert;
    /** A stretch of V1 with its masks and effects, made as the export starts, over the plain video. */
    maskedV1?: { start: number; end: number };
  }[];
  /**
   * Sound clips on tracks under the dub's, one track per `lane`; `kind` says
   * whether a video clip's sound or an added track's. `from`/`to` are seconds
   * of its file; `speed` how much faster than the file it plays (1 = as is).
   */
  sounds: { file: string; lane: number; name: string; start: number; from: number; to: number; speed: number; gainDb: number; enabled: boolean; kind: 'video' | 'track'; vol?: { t: number; db: number }[] }[];
  /** What Resolve won't get as Dhvani has it, and what to do there (the export window lists them). */
  notes: string[];
}

/** A wipe's name in a note. */
const WIPE_NAMES: Partial<Record<string, string>> = {
  wipeLeft: 'a wipe',
  wipeRight: 'a wipe',
  wipeUp: 'a wipe',
  wipeDown: 'a wipe',
  slideLeft: 'a slide',
  slideRight: 'a slide',
  slideUp: 'a slide',
  slideDown: 'a slide',
  iris: 'an iris',
  whipLeft: 'a whip',
  whipRight: 'a whip',
  zoomBlur: 'a zoom blur',
  lightLeak: 'a light leak',
};

/**
 * The clips and their sound as the timeline has them. Each video file is
 * copied once as "<project> - insert N - <its name>", each added track's file
 * as "<project> - track N - <its name>"; a clip on a track turned off goes in
 * turned off, and so does sound on a muted track or part. Sound follows its
 * parts in Edit timing (moved, cut, sped up, turned up or down), each track
 * of it its own audio track under the dub's: the video clips' sound first,
 * then the added tracks in their order.
 */
export const davinciInserts = ({
  fileStem,
  inserts,
  videoTracks,
  limit,
  edits,
  audioTracks,
  audioFiles,
  v1 = null,
}: {
  fileStem: string;
  /** V1's stretches with masks, and how V1 lies in the frame: each goes in as a clip over V1. */
  v1?: { masked: { start: number; end: number }[]; transform: ClipTransform; keys: ClipKeys | null } | null;
  inserts: VideoInsert[] | null | undefined;
  videoTracks?: VideoTracks | null;
  limit: number;
  edits?: SyncEdits | null;
  audioTracks?: AudioTrack[] | null;
  /** The files dropped on Edit timing, which the added tracks' clips are cut from. */
  audioFiles?: AudioFileRecord[] | null;
}): DavinciInserts | null => {
  const clips = inserts ?? [];
  const names = new Map<Blob, { fileName: string; kind: 'video' | 'track' }>();
  const used = new Set<string>();
  const counts = { video: 0, track: 0 };
  /** Files Resolve can't open: left out, each said once. */
  const refused = new Set<Blob>();
  const leftOut: string[] = [];
  const nameOf = (file: Blob, fallback: string, kind: 'video' | 'track' = 'video'): string | null => {
    if (refused.has(file)) return null;
    let name = names.get(file)?.fileName;
    if (!name) {
      const own = (file as File).name || fallback;
      // Resolve gets PNG or JPEG: any other picture is sent as a PNG.
      const safe = resolveFileName(own, file.type, isImageFile(file as File));
      if (!safe) {
        refused.add(file);
        leftOut.push(`${own} is left out: Resolve can't open that kind of file. Make it an MP4 (or a WAV for sound) and export again`);
        return null;
      }
      for (let n = ++counts[kind]; ; n++) {
        name = `${fileStem} - ${kind === 'video' ? 'insert' : 'track'} ${n} - ${safe}`;
        if (!used.has(name.toLowerCase())) break;
      }
      names.set(file, { fileName: name, kind });
      used.add(name.toLowerCase());
    }
    return name;
  };
  const hidden = new Set(videoTracks?.hidden ?? []);
  const out: DavinciInserts = { files: [], clips: [], sounds: [], notes: [] };
  // The file each sound recording came from: the clip it was read with, or a half cut from it.
  const fileOfSound = new Map<string, File>();
  const at = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  let maskedCount = 0;
  // V1's masked stretches lie right over V1, so every clip goes up a track.
  // Other files on V1 go on a track of their own over it, as V1 there is the one video.
  const lifted = clips.some((c) => insertTrack(c) === 1) ? 1 : 0;
  const over = (v1?.masked.length ? 1 : 0) + lifted;
  if (lifted) leftOut.push(`The other files on V1 come in on V${1 + over}, right over V1; ${clips.some((c) => insertTrack(c) > 1) ? 'the tracks above it are higher by one' : 'they cover the video there, as in Dhvani'}`);
  for (const [n, span] of (v1?.masked ?? []).entries()) {
    const length = Math.min(limit, span.end) - span.start;
    if (!(length > 0.04)) continue;
    out.clips.push({
      file: `${fileStem} - V1 masked ${n + 1}.mp4`, maskedV1: { start: span.start, end: span.start + length }, track: 2, start: span.start, from: 0, length, enabled: !videoTracks?.v1Off, speed: 1, freeze: false, opacity: 1,
      transform: v1!.transform, crop: { left: 0, right: 0, top: 0, bottom: 0 }, fadeIn: 0, fadeOut: 0, dissolve: 0, ...(hasKeys(v1!.keys) && { keys: shiftKeys(v1!.keys, -span.start) }),
    });
    leftOut.push(`V1 from ${at(span.start)} to ${at(span.start + length)} has masks: that stretch goes in made, with its effects, as a clip on V2; the other clips are a track higher`);
  }
  for (const clip of clips) {
    const end = videoInsertEnd(clip, limit);
    const masked = Boolean(clip.mask || masksOn(cleanMasks(clip.masks)));
    const file = end > clip.start ? (masked ? `${fileStem} - masked ${++maskedCount} - ${clip.file.name.replace(/\.[^.]+$/, '')}.mov` : nameOf(clip.file, 'video.mp4')) : null;
    if (file) {
      // Resolve gets a cross dissolve, a dip to black or white as its Dip To Color Dissolve; a wipe, slide or iris goes as a cross dissolve.
      const kind = clipBefore(clip, clips, limit) ? transitionKind(clip) : null;
      const dissolve = kind ? clip.dissolve! : 0;
      const where = `The clip at ${at(clip.start)} on V${insertTrack(clip)}`;
      if (kind && kind !== 'dissolve' && kind !== 'black' && kind !== 'white') leftOut.push(`${where} comes in with ${WIPE_NAMES[kind] ?? 'a wipe'}: Resolve gets a cross dissolve there`);
      if (masked) leftOut.push(`${where} goes in with its masks cut out already (ProRes 4444), and its speed, colours and effects in it: change those in Dhvani; its size, place and fades can be changed in Resolve`);
      // Effects Dhvani draws itself (server/lib/clipFx.js): Resolve gets the clip plain, with a note of Resolve's own tool for each.
      if (!masked && clip.ramp?.length) leftOut.push(`${where} has a speed ramp: Resolve plays it at one speed. Ramp it there with Retime Curve`);
      if (!masked && clip.chroma) leftOut.push(`${where} has its ${clip.chroma.color} taken out (green screen): key it in Resolve with the 3D Keyer`);
      if (!masked && clip.effects?.length) leftOut.push(`${where} has Motion effects on it (${clip.effects.map((e) => e.made?.name ?? e.type).join(', ')}): add Resolve's own there`);
      if (!masked && clip.glitch) leftOut.push(`${where} glitches: add Resolve's own glitch (Fusion or an OpenFX) there`);
      if (!masked && clip.look) leftOut.push(`${where} has a look of its own: grade it on Resolve's Color page`);
      if (!masked && clip.slow) leftOut.push(`${where} has smooth slow motion: set Retime Process to Optical Flow in Resolve's Inspector`);
      if (!masked && clip.motionBlur) leftOut.push(`${where} has motion blur: turn on Motion Blur in Resolve's Inspector`);
      if (clip.transform?.tiltX || clip.transform?.tiltY || clip.keys?.tiltX?.length || clip.keys?.tiltY?.length) leftOut.push(`${where} is tilted in 3D: Resolve shows it flat. Use a 3D transform in Fusion there`);
      out.clips.push({
        file,
        ...(masked && { masked: clip }),
        track: insertTrack(clip) + over,
        start: clip.start,
        from: masked ? 0 : insertFrom(clip),
        length: end - clip.start,
        enabled: !clip.off && !hidden.has(insertTrack(clip)) && !(videoTracks?.v1Off && insertTrack(clip) === 1),
        speed: masked ? 1 : insertSpeed(clip),
        freeze: !masked && Boolean(clip.freeze),
        opacity: clipOpacity(clip),
        transform: clipTransform(clip),
        crop: clipCrop(clip),
        fadeIn: Math.max(0, clip.fadeIn ?? 0),
        fadeOut: Math.max(0, clip.fadeOut ?? 0),
        dissolve,
        ...((kind === 'black' || kind === 'white') && { dip: kind }),
        ...(hasKeys(clip.keys) && { keys: shiftKeys(cleanKeys(clip.keys), keyBase(clip) - clip.start) }),
        // Pack 5: what Resolve gets a note about (a blur box is left out; a blend mode and stabilise are set there).
        ...(clip.still && !masked && { still: clip.still }),
        ...(clip.blend && clip.blend !== 'normal' && { blend: clip.blend }),
        ...(clip.stabilise && !masked && { stabilise: true }),
      });
    }
    const audio = edits?.[videoInsertClipKey(clip.id)]?.audio;
    if (audio && !fileOfSound.has(audio.file)) fileOfSound.set(audio.file, clip.file);
  }
  const soundTracks = (audioTracks ?? []).filter((track) => track.videoInsertId);
  const laneOf = new Map<string, number>();
  for (const [key, edit] of Object.entries(edits ?? {})) {
    if (!edit.audio || !key.startsWith(videoInsertClipKey(''))) continue;
    const track = soundTracks.find((t) => t.id === edit.audio!.track);
    const file = fileOfSound.get(edit.audio.file);
    if (!track || !file) continue;
    if (!laneOf.has(track.id)) laneOf.set(track.id, laneOf.size);
    const name = nameOf(file, 'video.mp4');
    if (!name) continue;
    for (const own of edit.parts) {
      if (!(own.to > own.from)) continue;
      const part = underTrackLine(own, track.line);
      out.sounds.push({
        file: name,
        lane: laneOf.get(track.id)!,
        name: track.name,
        start: part.start,
        from: part.from,
        to: part.to,
        speed: part.rate || 1,
        gainDb: (part.gainDb || 0) + (track.gainDb || 0),
        enabled: !part.muted && !track.muted,
        kind: 'video',
        ...(part.vol?.length && { vol: part.vol }),
      });
    }
  }
  // The tracks added in Edit timing (music, room tone, a recorded line): every clip, and every piece cut from one.
  const filesById = new Map((audioFiles ?? []).map((f) => [f.id, f]));
  const added = (audioTracks ?? []).filter((track) => !track.videoInsertId);
  const pieces: { trackId: string; sound: DavinciInserts['sounds'][number] }[] = [];
  for (const [key, edit] of Object.entries(edits ?? {})) {
    if (!edit.audio || !key.startsWith(AUDIO_CLIP_PREFIX) || key.startsWith(videoInsertClipKey(''))) continue;
    const track = added.find((t) => t.id === edit.audio!.track);
    const record = filesById.get(edit.audio.file);
    if (!track || !record?.blob) continue;
    const length = record.duration > 0 ? record.duration : Infinity;
    const name = nameOf(record.blob, record.name || 'audio.wav', 'track');
    if (!name) continue;
    for (const own of edit.parts) {
      const part = underTrackLine(own, track.line);
      const from = Math.max(0, Math.min(part.from, length));
      const to = Math.max(from, Math.min(part.to, length));
      if (!(to > from)) continue;
      pieces.push({
        trackId: track.id,
        sound: {
          file: name,
          lane: 0,
          name: track.name,
          start: part.start,
          from,
          to,
          speed: part.rate || 1,
          gainDb: (part.gainDb || 0) + (track.gainDb || 0),
          enabled: !part.muted && !track.muted,
          kind: 'track',
          ...(part.vol?.length && { vol: part.vol }),
        },
      });
    }
  }
  // One audio track each, in the tracks' own order, under the video clips' sound.
  const lanes = added.filter((t) => pieces.some((p) => p.trackId === t.id)).map((t) => t.id);
  for (const { trackId, sound } of pieces) out.sounds.push({ ...sound, lane: laneOf.size + lanes.indexOf(trackId) });
  for (const [blob, { fileName, kind }] of names) out.files.push({ fileName, blob, kind });
  out.notes = leftOut;
  return out.clips.length || out.sounds.length || leftOut.length ? out : null;
};

/**
 * What of `inserts` goes in: the video clips (with their sound) and the
 * added tracks, each only when asked; the sound tracks numbered again from
 * the first under the dub, and only the files still used. Null when nothing.
 */
export const pickDavinciInserts = (inserts: DavinciInserts | null | undefined, { video, tracks }: { video: boolean; tracks: boolean }): DavinciInserts | null => {
  if (!inserts) return null;
  const clips = video ? inserts.clips : [];
  const sounds = inserts.sounds.filter((s) => (s.kind === 'video' ? video : tracks));
  if (clips.length === 0 && sounds.length === 0) return inserts.notes.length ? { files: [], clips: [], sounds: [], notes: inserts.notes } : null;
  const lanes = [...new Set(sounds.map((s) => s.lane))].sort((a, b) => a - b);
  const used = new Set([...clips.map((c) => c.file), ...sounds.map((s) => s.file)]);
  return {
    files: inserts.files.filter((f) => used.has(f.fileName)),
    clips,
    sounds: sounds.map((s) => ({ ...s, lane: lanes.indexOf(s.lane) })),
    notes: inserts.notes,
  };
};

/** Video edit's V1 Transform as the export takes it: zoom, place, turn, and keyframes in seconds on the dub's clock. */
export type DavinciVideoTransform = Partial<ClipTransform> & { keys?: ClipKeys | null; /** Its fades as they play (services/v1Fades.ts): Resolve gets them as opacity keyframes. */ placed?: PlacedFade[] };

/** What the server read in a video or audio file. */
export interface MediaInfo {
  duration: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number | null;
  height: number | null;
  fps: number | null;
  /** The Resolve timeline rate it matches, or null when none does. */
  rate: DavinciFps | null;
}

export interface DavinciExportResult {
  folder: string;
  timeline: string | null;
  files: string[];
  /** The frame rate the timeline and timecodes used. */
  fps: DavinciFps;
  /** True when that rate was read from the video. */
  fpsFromVideo: boolean;
  /** Set when the rate was to come from the video and couldn't: what was used instead, and why. */
  fpsNote: string | null;
  /** What the timeline left out, and why (a video with no sound has no guide track). */
  notes: string[];
  /** Files already in the folder as they were, not copied again. */
  kept: string[];
}

/**
 * Writes the export: the original (video and guide sound) as it is, each
 * audio file (a WAV gets its start timecode in a `bext` chunk), then the
 * FCPXML and the SRT. `onStep` says what is being written, for the window's
 * progress line. With `fpsAuto`, the timeline takes the video's frame rate.
 */
export const exportForDavinci = async ({
  folder,
  title,
  fileStem,
  fps,
  fpsAuto = false,
  timecode,
  tracks,
  timeline,
  markers,
  audio,
  srt,
  video = null,
  videoOff = false,
  guide = null,
  inserts = null,
  stills = [],
  stillsAs = 'still',
  leadIn = 0,
  cut = null,
  runs = null,
  videoTransform = null,
  frame = null,
  notes = [],
  onStep = () => {},
  signal,
}: {
  folder: string;
  title: string;
  fileStem: string;
  fps: DavinciFps;
  fpsAuto?: boolean;
  timecode: string;
  /** The timeline's tracks; their files are written whether or not `audio` lists them. */
  tracks: DavinciTrack[];
  timeline: boolean;
  markers: boolean;
  /** More audio files to write beside the timeline's own (the whole dub). */
  audio: { fileName: string; blob: Blob }[];
  srt: { fileName: string; text: string } | null;
  /** The original's picture, for V1. */
  video?: { fileName: string; blob: Blob } | null;
  /** V1's picture is off in Video edit: its clip goes in turned off. */
  videoOff?: boolean;
  /** The original's sound, for the guide track; may be the same file as the video. */
  guide?: { fileName: string; blob: Blob } | null;
  /** Video edit's clips on V2 and up, and their sound. */
  inserts?: DavinciInserts | null;
  /** The Screen page's replacements: drawn at the video's size, each a PNG on a track over the clips. */
  stills?: ScreenStill[];
  /** 'clip': each replacement a clip with a clear background and its own animation (B-roll, ProRes 4444 .mov); 'still': a PNG that fades. */
  stillsAs?: 'still' | 'clip';
  /** Seconds of nothing before the video on the timeline (the project's lead-in). */
  leadIn?: number;
  /** Video edit's cut of the original, in its seconds: only that stretch, from its own start. */
  cut?: { start: number; end: number; removed?: { start: number; end: number }[] } | null;
  /** V1's pieces where the user put them (services/v1Runs.ts); null while V1 is whole. */
  runs?: { at: number; from: number; to: number }[] | null;
  /** Video edit's V1 Transform: Resolve gets it on V1's clips. */
  videoTransform?: DavinciVideoTransform | null;
  /** Video edit's Frame: the timeline takes its shape (9:16…), every picture moved as its window is. */
  frame?: VideoFrame | null;
  /** What else Resolve won't get as Dhvani has it (Video edit's looks, cut effects…): listed with the export's own notes. */
  notes?: string[];
  onStep?: (text: string) => void;
  signal?: AbortSignal;
}): Promise<DavinciExportResult> => {
  const written: string[] = [];
  const kept: string[] = [];
  const put = (fileName: string, blob: Blob, rate: DavinciFps) => {
    const query = new URLSearchParams({ folder, name: fileName, fps: rate, tc: timecode });
    return apiPutBlob<{ path: string; media: MediaInfo | null }>(`/davinci/file?${query}`, blob.type ? blob : new Blob([blob], { type: 'application/octet-stream' }), { signal });
  };

  /** Copies one of the original's files, unless the same one is there already; what it holds. */
  const copyOriginal = async (fileName: string, blob: Blob, rate: DavinciFps): Promise<MediaInfo | null> => {
    const isWav = /\.wav$/i.test(fileName);
    // An unchanged video is already there: a file of the same size isn't sent again. A WAV is, for its start timecode.
    const there = isWav ? null : await apiGet<{ exists: boolean; size?: number; path?: string; media?: MediaInfo | null }>(`/davinci/probe?${new URLSearchParams({ folder, name: fileName })}`, { signal });
    if (there?.exists && there.size === blob.size) {
      kept.push(there.path || fileName);
      return there.media ?? null;
    }
    onStep(`Copying ${fileName}…`);
    const res = await put(fileName, blob, rate);
    written.push(res.path);
    return res.media;
  };

  // The video first: its frame rate decides every timecode after it.
  const videoInfo = timeline && video ? await copyOriginal(video.fileName, video.blob, fps) : null;
  let rate = fps;
  let fpsNote: string | null = null;
  const fpsFromVideo = Boolean(timeline && video && fpsAuto && videoInfo?.rate);
  if (fpsFromVideo) rate = videoInfo!.rate as DavinciFps;
  else if (timeline && video && fpsAuto)
    fpsNote = videoInfo?.fps ? `The video runs at ${Math.round(videoInfo.fps * 1000) / 1000} fps, which Resolve has no timeline for: used ${fps} fps.` : `Dhvani could not read the video's frame rate: used ${fps} fps.`;
  if (timeline && guide && guide.fileName !== video?.fileName) await copyOriginal(guide.fileName, guide.blob, rate);
  // A picture that can't be made a PNG here is left out, and said so; the rest go on.
  const dropped = new Set<string>();
  const leftOut: string[] = [...(inserts?.notes ?? [])];
  if (timeline && inserts)
    for (const file of inserts.files) {
      let blob = file.blob;
      if (needsPng(blob)) {
        try {
          blob = await asPng(blob);
        } catch {
          dropped.add(file.fileName);
          leftOut.push(`${(file.blob as File).name || file.fileName} is left out: Dhvani could not turn that picture into a PNG for Resolve. Save it as a PNG or JPEG and export again`);
          continue;
        }
      }
      await copyOriginal(file.fileName, blob, rate);
    }
  const keptClips = inserts?.clips.filter((c) => !dropped.has(c.file)) ?? [];
  const keptSounds = inserts?.sounds.filter((p) => !dropped.has(p.file)) ?? [];
  // The Screen page's replacements, drawn at the video's own size (the words sit where they did on it).
  // With a Frame (9:16…) the texts sit on its window, as in Dhvani's MP4: drawn at the window's size, which is Resolve's timeline.
  const videoSize = videoInfo?.width && videoInfo?.height ? { width: videoInfo.width, height: videoInfo.height } : { width: 1920, height: 1080 };
  const framed = frame && frame.ratio !== 'source' ? frame : null;
  const stillSize = framed ? cropSize(videoSize, framed.ratio) : videoSize;
  // As animated clips: each made into the folder and laid on a track over Video edit's clips.
  const screenClips: DavinciInserts['clips'] = [];
  // Each text on the lowest track over the clips that is free all its time.
  const textTracks = stillTracks(stills);
  if (timeline && stillsAs === 'clip') {
    const top = Math.max(1, ...(inserts?.clips.map((c) => c.track) ?? [1])) + 1;
    for (const [i, still] of stills.entries()) {
      const made = await makeScreenClip({
        item: still.item,
        name: still.fileName.replace(/\.png$/i, ''),
        fps: Number(rate),
        width: stillSize.width - (stillSize.width % 2),
        height: stillSize.height - (stillSize.height % 2),
        cover: true,
        folder,
        replace: true,
        signal,
        onProgress: (share) => onStep(`Making text clip ${i + 1} of ${stills.length}… ${Math.round(share * 100)}%`),
      });
      written.push(made.path);
      const file = made.path.split(/[\\/]/).pop() || made.path;
      screenClips.push({ ...(framed && { onWindow: true }), file, track: top + textTracks[i], start: still.start, from: 0, length: still.length, enabled: true, speed: 1, freeze: false, opacity: 1, transform: { zoom: 1, x: 0, y: 0, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 }, fadeIn: 0, fadeOut: 0, dissolve: 0 });
    }
  }
  if (timeline && stillsAs !== 'clip')
    for (const [i, still] of stills.entries()) {
      onStep(`Drawing text ${i + 1} of ${stills.length}…`);
      const res = await put(still.fileName, await renderScreenStill(still, stillSize.width, stillSize.height), rate);
      written.push(res.path);
    }

  const files = new Map<string, Blob>();
  if (timeline) for (const t of tracks) files.set(t.fileName, t.blob);
  for (const a of audio) files.set(a.fileName, a.blob);
  for (const [fileName, blob] of files) {
    onStep(`Writing ${fileName}…`);
    const res = await put(fileName, blob, rate);
    written.push(res.path);
  }
  if (!timeline && !srt) return { folder, timeline: null, files: written, fps: rate, fpsFromVideo, fpsNote, notes: [], kept };
  onStep(timeline ? 'Writing the timeline…' : 'Writing the subtitles…');
  const res = await apiJson<{ folder: string; timeline: string | null; written: string[]; notes?: string[] }>('/davinci/timeline', {
    signal,
    body: {
      folder,
      title,
      fileName: fileStem,
      fps: rate,
      startTimecode: timecode,
      tracks: timeline
        ? tracks.map((t) => ({
            name: t.name,
            file: t.fileName,
            lines: t.lines.map((l) => (markers ? l : { start: l.start, end: l.end, name: l.name })),
          }))
        : [],
      video: timeline && video ? { file: video.fileName, ...(videoOff && { off: true }) } : undefined,
      guide: timeline && guide ? { file: guide.fileName } : undefined,
      inserts: timeline && (keptClips.length || screenClips.length) ? [...keptClips, ...screenClips] : undefined,
      insertSounds: timeline && keptSounds.length ? keptSounds : undefined,
      stills: timeline && stills.length && stillsAs !== 'clip' ? stills.map((st, i) => ({ file: st.fileName, name: st.name, start: st.start, length: st.length, fadeIn: st.fadeIn, fadeOut: st.fadeOut, track: textTracks[i] })) : undefined,
      srt: srt && { name: srt.fileName, text: srt.text },
      leadIn: timeline && leadIn > 0 ? leadIn : undefined,
      cut: timeline && cut ? { start: cut.start, end: cut.end, ...(cut.removed?.length && { removed: cut.removed }) } : undefined,
      runs: timeline && runs ? runs : undefined,
      // The original's sound cut apart from its picture, for the guide track.
      soundRuns: timeline && runs && soundRuns(runs) !== runs ? soundRuns(runs) : undefined,
      videoTransform: timeline && video && videoTransform ? videoTransform : undefined,
      frame: timeline && framed ? { ratio: framed.ratio, x: framed.x, y: framed.y, keys: framed.keys } : undefined,
    },
  });
  return { folder: res.folder, timeline: res.timeline, files: [...written, ...res.written], fps: rate, fpsFromVideo, fpsNote, notes: [...(timeline ? [...leftOut, ...notes] : []), ...(res.notes || [])], kept };
};

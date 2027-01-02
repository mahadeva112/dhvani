import type { BatchJob } from '../types';
import type { JobSignoff } from './signoffService';
import { compactBank } from './syncTakes.ts';
import { hasEdits, withoutAudioClips } from './syncEditModel.ts';
import { shareWithHistory } from './projectHistory.ts';
import { trimWithout } from './endSlide.ts';
import type { HistoryBank } from './storageService';
import { readZip, writeZip } from './zipStore.ts';

/**
 * A whole project in one file, to open again later or on another computer:
 * the source media, the transcript and translation, the dub, Sync's bank with
 * every take, the Edit timing edits, the stems, the undo history, the review
 * video and the sign-offs. Opening it makes a new project that carries on from where this
 * one was, without voicing anything again.
 *
 * The file is a zip: `project.json` holds the project with each file in it
 * swapped for a reference into `media/`, where the bytes are stored as they
 * are. A file the project holds in several places is stored once.
 */

export const PROJECT_FILE_KIND = 'dhvani-project';
export const PROJECT_FILE_VERSION = 1;
export const PROJECT_FILE_EXTENSION = '.dhvani';

const MANIFEST = 'project.json';
const MEDIA_KEY = '__dhvaniMedia';

interface MediaRef {
  [MEDIA_KEY]: string;
  type: string;
  /** Set for a File: its name and date come back with it. */
  name?: string;
  lastModified?: number;
}

interface ProjectManifest {
  kind: typeof PROJECT_FILE_KIND;
  version: number;
  exportedAt: number;
  job: unknown;
  signoffs: JobSignoff[];
  /** Light export: the source media is not in the file; this says which file to ask for. */
  light?: SourceMedia;
}

/** What the page rebuilds from the files on load; stored as the IndexedDB save stores them. */
const NOT_KEPT: Partial<Record<keyof BatchJob, null>> = {
  audioBuffer: null,
  synthAudioBuffer: null,
  syncedAudioBuffer: null,
  synthesizedAudioUrl: null,
  syncedAudioUrl: null,
  srtUrl: null,
};

const EXTENSIONS: Record<string, string> = {
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/webm': '.webm',
  'audio/flac': '.flac',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/x-subrip': '.srt',
  'text/plain': '.txt',
};

const isPlainObject = (v: object) => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const safeName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(-120) || 'file';

/**
 * The project as plain data, every Blob and File in it swapped for a reference,
 * with the files to store under those references. Anything else that isn't
 * data (an AudioBuffer) is left out, as the IndexedDB save leaves it.
 */
export const packJob = (job: BatchJob): { data: unknown; media: Map<string, Blob> } => {
  const paths = new Map<Blob, string>();
  const media = new Map<string, Blob>();
  const walk = (value: unknown, key: string): unknown => {
    if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value;
    if (value instanceof Blob) {
      let path = paths.get(value);
      if (!path) {
        const fileName = value instanceof File ? value.name : '';
        const label = fileName ? safeName(fileName) : `${safeName(key)}${EXTENSIONS[value.type.split(';')[0]] ?? '.bin'}`;
        path = `media/${paths.size}-${label}`;
        paths.set(value, path);
        media.set(path, value);
      }
      const ref: MediaRef = { [MEDIA_KEY]: path, type: value.type };
      if (value instanceof File) {
        ref.name = value.name;
        ref.lastModified = value.lastModified;
      }
      return ref;
    }
    if (Array.isArray(value)) return value.map((item) => walk(item, key));
    if (!isPlainObject(value)) return undefined;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const packed = walk(v, k);
      if (packed !== undefined) out[k] = packed;
    }
    return out;
  };
  return { data: walk({ ...job, ...NOT_KEPT }, 'project'), media };
};

/** The project back from `packJob`'s data, each reference given its file; one stored once comes back as one Blob. */
export const unpackJob = (data: unknown, fileAt: (path: string) => Blob | undefined): BatchJob => {
  const revived = new Map<string, Blob>();
  const walk = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(walk);
    const ref = value as Partial<MediaRef>;
    if (typeof ref[MEDIA_KEY] === 'string') {
      const path = ref[MEDIA_KEY];
      let blob = revived.get(path);
      if (!blob) {
        const bytes = fileAt(path);
        if (!bytes) throw new Error(`This project file is missing ${path.replace(/^media\/\d+-/, '')}.`);
        blob =
          typeof ref.name === 'string'
            ? new File([bytes], ref.name, { type: ref.type ?? '', lastModified: ref.lastModified })
            : new Blob([bytes], { type: ref.type ?? '' });
        revived.set(path, blob);
      }
      return blob;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = walk(v);
    return out;
  };
  return walk(data) as BatchJob;
};

const newBankId = () =>
  globalThis.crypto?.randomUUID?.() ?? `bank-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * The project as Light export keeps it: the dub as it plays, without the
 * source media (whoever opens it has the original), the takes not playing,
 * the undo history or the dub from before a voice change. Every sample kept
 * is copied as it is; nothing is re-encoded.
 */
export const lightJob = async (job: BatchJob, bankId = newBankId()): Promise<BatchJob> => {
  // A bank not in the form takes use (an old one) goes as it is, with all its takes.
  const compact =
    job.syncBank && job.syncBankBlob ? await compactBank(job.syncBank, job.syncBankBlob, job.syncTakes, bankId, job.syncEdits).catch(() => null) : null;
  const edits = compact ? compact.edits : job.syncEdits;
  return {
    ...job,
    file: null as unknown as File,
    history: { past: [], future: [] },
    reviewHistory: null,
    // Its steps point at takes and Syncs a light file doesn't carry.
    projectHistory: null,
    syncBeforeVoiceChange: null,
    // Tracks of outside audio are the full project's: their files stay out, and so do their clips.
    syncAudioTracks: null,
    syncAudioFiles: null,
    videoInserts: null,
    // The user's end slide is media too; V1 ends where it did without it.
    ...(job.endSlide?.on && { endSlide: null, videoTrim: trimWithout(job, job.endSlide.on) }),
    videoGenerations: null,
    videoStory: null,
    videoTracks: null,
    videoMedia: null,
    syncEdits: edits && hasEdits(withoutAudioClips(edits)) ? withoutAudioClips(edits) : null,
    ...(compact && { syncBank: compact.bank, syncBankBlob: compact.bankBlob, syncTakes: compact.takes }),
  };
};

/**
 * The project and its sign-offs as one `.dhvani` file. `light` leaves out
 * what Light export does (see lightJob); opening it asks for the original.
 */
export const exportProject = async (
  job: BatchJob,
  signoffs: JobSignoff[] = [],
  {
    light = false,
    historyBanks = [],
    reviewVideo = null,
  }: { light?: boolean; historyBanks?: HistoryBank[]; reviewVideo?: File | null } = {}
): Promise<Blob> => {
  // The banks of earlier Syncs go with the undo history, so it can go back past them on the other computer too.
  // The review video goes with a full project only; a light one carries no media of the original.
  const { data, media } = packJob(
    light
      ? await lightJob(job)
      : ({
          ...job,
          ...(historyBanks.length > 0 && { [HISTORY_BANKS]: historyBanks }),
          ...(reviewVideo && { [REVIEW_VIDEO]: reviewVideo }),
        } as BatchJob)
  );
  const manifest: ProjectManifest = {
    kind: PROJECT_FILE_KIND,
    version: PROJECT_FILE_VERSION,
    exportedAt: Date.now(),
    job: data,
    signoffs,
    ...(light && { light: sourceMediaOf(job) }),
  };
  // Media is stored as it is: it is already compressed, and a render stays bit-exact.
  // Each file goes into the zip as the Blob it is, never read into memory whole,
  // so a project of gigabytes saves as easily as a small one.
  return writeZip([
    { name: MANIFEST, data: new Blob([JSON.stringify(manifest)], { type: 'application/json' }), deflate: true },
    ...[...media].map(([path, blob]) => ({ name: path, data: blob })),
  ]);
};

const notAProject = () => new Error("This isn't a Dhvani project file.");

/** Where a project file keeps the banks of earlier Syncs, beside the project. */
const HISTORY_BANKS = '__historyBanks';
/** Where a project file keeps the video added for review, beside the project. */
const REVIEW_VIDEO = '__reviewVideo';

const isHistoryBank = (value: unknown): value is HistoryBank =>
  Boolean(value) && typeof (value as HistoryBank).epoch === 'string' && (value as HistoryBank).blob instanceof Blob && ['bank', 'file'].includes((value as HistoryBank).kind);

/**
 * The project in a `.dhvani` file, given `newId` so it never replaces a project
 * already here, with its sign-offs moved to that id.
 */
export const importProject = async (
  file: Blob,
  newId: string
): Promise<{
  job: BatchJob;
  signoffs: JobSignoff[];
  needsMedia: SourceMedia | null;
  historyBanks: HistoryBank[];
  reviewVideo: File | null;
}> => {
  // Each file in it is a slice of the project file, read only when used.
  let zip: Map<string, () => Promise<Blob>>;
  try {
    zip = await readZip(file);
  } catch {
    throw notAProject();
  }
  const entry = zip.get(MANIFEST);
  if (!entry) throw notAProject();
  let manifest: Partial<ProjectManifest>;
  try {
    manifest = JSON.parse(await (await entry()).text());
  } catch {
    throw notAProject();
  }
  if (manifest?.kind !== PROJECT_FILE_KIND || !manifest.job || typeof manifest.job !== 'object') throw notAProject();
  if (typeof manifest.version !== 'number' || manifest.version > PROJECT_FILE_VERSION) {
    throw new Error('This project was saved by a newer Dhvani. Update Dhvani to open it.');
  }

  const files = new Map<string, Blob>();
  await Promise.all(
    [...zip]
      .filter(([name]) => name.startsWith('media/'))
      .map(async ([name, open]) => files.set(name, await open()))
  );
  const {
    [HISTORY_BANKS]: banks,
    [REVIEW_VIDEO]: video,
    ...rest
  } = unpackJob(manifest.job, (path) => files.get(path)) as BatchJob & { [HISTORY_BANKS]?: unknown; [REVIEW_VIDEO]?: unknown };
  const job = rest as BatchJob;
  const historyBanks = Array.isArray(banks) ? banks.filter(isHistoryBank) : [];
  const reviewVideo = video instanceof File ? video : null;
  const needsMedia = manifest.light && typeof manifest.light === 'object' ? manifest.light : null;
  if ((!needsMedia && !(job.file instanceof Blob)) || !Array.isArray(job.segments)) throw notAProject();

  const oldId = job.id;
  const signoffs = (Array.isArray(manifest.signoffs) ? manifest.signoffs : [])
    .filter((s) => s && s.jobId === oldId)
    .map((s) => ({ ...s, jobId: newId, key: `${newId}::${s.key.split('::').pop()}` }));
  // Read from the file, the script and dub are copies of what its history holds: they share it again, as when it was saved.
  let shared: Partial<BatchJob> = {};
  try {
    if (job.projectHistory) shared = shareWithHistory(job, job.projectHistory);
  } catch (err) {
    console.warn("The project's undo history could not be shared with its script:", err);
  }
  // Begun on another computer, with that one's memory: this one's settings are not put over the work in it.
  return { job: { ...job, ...shared, id: newId, memory: undefined }, signoffs, needsMedia, historyBanks, reviewVideo };
};

/** The name a project's file is saved under. */
export const projectFileName = (name: string) => `${name.trim() ? safeName(name.trim()) : 'Dhvani project'}${PROJECT_FILE_EXTENSION}`;

/*
 * The project as a JSON file, without its media: the transcript (its cut, ids,
 * times, word timings, speakers and language), any translation, and the
 * settings that steer Translation and Review. Opening it makes a new project
 * once the user picks the original audio again; nothing is transcribed or
 * translated again. Dub audio, takes and timing edits live only in `.dhvani`.
 */

export const PROJECT_JSON_VERSION = 1;
export const PROJECT_JSON_EXTENSION = '.dhvani.json';

/** What a JSON project keeps of a project: plain data the next steps read, and nothing tied to this computer. */
const JSON_KEPT = [
  'name',
  'createdAt',
  'updatedAt',
  'script',
  'language',
  'sourceLanguage',
  'detectedLanguage',
  'manualDuration',
  'expression',
  'pronunciations',
  'customPrompt',
  'promptPresetId',
  'segments',
  'analysisSensitivity',
  'analysisGate',
  'originalSrt',
  'translatedSrt',
  'targetSource',
  'transcriptCuts',
  'cast',
  'untranslatedCueIds',
  'translationTerms',
  'translationDoubts',
  'scriptCheck',
  'threeStepRun',
] as const satisfies readonly (keyof BatchJob)[];

export type ProjectJsonData = Pick<BatchJob, (typeof JSON_KEPT)[number]>;

/** The audio the project was made on, to find it again. */
export interface SourceMedia {
  name: string;
  type: string;
  size: number;
  duration?: number;
}

interface ProjectJson {
  kind: typeof PROJECT_FILE_KIND;
  version: number;
  /** The media is not in the file: the user picks it when opening. */
  media: 'external';
  exportedAt: string;
  sourceMedia: SourceMedia;
  /** The id the project had, which its sign-offs are keyed on. */
  projectId: string;
  project: ProjectJsonData;
  signoffs: JobSignoff[];
}

/** The audio a project was made on, to ask for it when a file comes without it. */
const sourceMediaOf = (job: BatchJob): SourceMedia => ({
  name: job.file?.name || job.audioMetadata?.fileName || '',
  type: job.file?.type || job.audioMetadata?.fileType || '',
  size: job.file?.size ?? 0,
  ...(job.audioMetadata?.duration || job.audioBuffer?.duration ? { duration: job.audioMetadata?.duration || job.audioBuffer?.duration } : {}),
});

/** The project and its sign-offs as a JSON file, without any media. */
export const exportProjectJson = (job: BatchJob, signoffs: JobSignoff[] = []): string => {
  const project: Record<string, unknown> = {};
  for (const key of JSON_KEPT) if (job[key] !== undefined) project[key] = job[key];
  // Not translated yet: the target lines are empty, never a copy of the source.
  if (job.targetSource === 'pending') {
    project.segments = job.segments.map(({ targetText: _alias, ...seg }) => ({ ...seg, textTarget: '' }));
  }
  const file: ProjectJson = {
    kind: PROJECT_FILE_KIND,
    version: PROJECT_JSON_VERSION,
    media: 'external',
    exportedAt: new Date().toISOString(),
    sourceMedia: sourceMediaOf(job),
    projectId: job.id,
    project: project as ProjectJsonData,
    signoffs,
  };
  // Numbers are written as they are held, so every time keeps its full precision.
  return JSON.stringify(file, (_key, value) => (value instanceof Blob ? undefined : value), 2);
};

/** Whether a file is a JSON project rather than a `.dhvani` zip, by its name or its first byte. */
export const isProjectJson = async (file: Blob & { name?: string }): Promise<boolean> => {
  if (file.name && /\.json$/i.test(file.name)) return true;
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const first = [...head].find((b) => b !== 0xef && b !== 0xbb && b !== 0xbf && b > 0x20);
  return first === 0x7b; // "{"
};

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/**
 * The project in a JSON project file, given `newId`, with its sign-offs moved
 * to that id. The source media is not in the file; `sourceMedia` says which
 * file to ask for.
 */
export const readProjectJson = (
  text: string,
  newId: string
): { project: ProjectJsonData; signoffs: JobSignoff[]; sourceMedia: SourceMedia; projectId: string } => {
  let data: Partial<ProjectJson> & { cues?: unknown };
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw notAProject();
  }
  if ((data?.kind as string) === 'dhvani-script' || (data && Array.isArray(data.cues))) {
    throw new Error(
      "This is a script file, not a project. Open the audio, transcribe it, then choose Use my translated script and paste or open this file there."
    );
  }
  if (data?.kind !== PROJECT_FILE_KIND || data.media !== 'external' || !data.project || typeof data.project !== 'object') throw notAProject();
  if (typeof data.version !== 'number' || data.version > PROJECT_JSON_VERSION) {
    throw new Error('This project was saved by a newer Dhvani. Update Dhvani to open it.');
  }
  const raw = data.project as Record<string, unknown>;
  if (!Array.isArray(raw.segments)) throw notAProject();

  const project: Record<string, unknown> = {};
  for (const key of JSON_KEPT) if (raw[key] !== undefined) project[key] = raw[key];
  // A time JSON could not hold (NaN is written as null) comes back as missing, to be flagged, never as 0.
  const revive = (list: unknown) =>
    Array.isArray(list)
      ? list
          .filter((s) => s && typeof s === 'object' && (s as { id?: unknown }).id !== undefined)
          .map((s: any) => ({ ...s, startTime: finite(s.startTime), endTime: finite(s.endTime), duration: finite(s.duration) }))
      : list;
  project.segments = revive(raw.segments);
  if (raw.transcriptCuts) project.transcriptCuts = revive(raw.transcriptCuts);

  const oldId = typeof data.projectId === 'string' ? data.projectId : '';
  const signoffs = (Array.isArray(data.signoffs) ? data.signoffs : [])
    .filter((s) => s && oldId && s.jobId === oldId && typeof s.key === 'string')
    .map((s) => ({ ...s, jobId: newId, key: `${newId}::${s.key.split('::').pop()}` }));

  const media = (data.sourceMedia || {}) as Partial<SourceMedia>;
  return {
    project: project as ProjectJsonData,
    signoffs,
    projectId: oldId,
    sourceMedia: {
      name: typeof media.name === 'string' ? media.name : '',
      type: typeof media.type === 'string' ? media.type : '',
      size: typeof media.size === 'number' ? media.size : 0,
      ...(typeof media.duration === 'number' && media.duration > 0 ? { duration: media.duration } : {}),
    },
  };
};

/** The name a JSON project is saved under. */
export const projectJsonFileName = (name: string) => `${name.trim() ? safeName(name.trim()) : 'Dhvani project'}${PROJECT_JSON_EXTENSION}`;

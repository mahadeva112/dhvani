import { apiGet, apiGetAudio, apiJson, apiPutBlob } from './apiClient.ts';
import type { PipelineCue } from './subtitleService';
import type { SyncTakes } from './syncTakes';
import type { AudioSegment, BatchJob, DubStem, ProcessingStatus, SpeakerVoice } from '../types';

/**
 * Dubs an AI app started through Dhvani's MCP server (server/lib/agentDub.js).
 * The window follows them for the header chip, and makes each finished one a
 * project here, the same as one made by hand, so it can be reviewed and fixed.
 */

export interface AgentJobStep {
  phase: string;
  label: string;
  done: boolean;
}

export interface AgentJob {
  jobId: string;
  client: string;
  name: string;
  targetLanguage: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  phase: string;
  percent: number;
  message: string;
  steps: AgentJobStep[];
  startedAt: number;
  finishedAt: number | null;
  outputFolder: string;
  files: { audio?: string; subtitles?: string; video?: string; project?: string; videoError?: string };
  summary: { lines: number; inSync: number | null; tooLong: number; outputFormat: string; speakers: string[] } | null;
  error: string | null;
  imported: boolean;
  projectId: string | null;
}

export interface AgentImportData {
  job: AgentJob;
  plan: {
    name: string;
    fileName: string;
    isVideo: boolean;
    size: number;
    duration: number;
    sourceLanguage: string;
    detectedLanguage: string;
    targetLanguage: string;
    originalSrt: string;
  };
  cues: (PipelineCue & { translatedText?: string; pausedText?: string })[];
  translatedSrt: string;
  voices: Record<string, string>;
  sync: {
    report: NonNullable<BatchJob['syncReport']>;
    /** Dub many ran Auto-fix: Sync's own report, and what was changed since. */
    baseReport?: NonNullable<BatchJob['syncReport']>;
    edits?: BatchJob['syncEdits'];
    takes?: SyncTakes | null;
    bank: NonNullable<BatchJob['syncBank']>;
    bankContentType: string | null;
    mix: { file: string; contentType: string };
    stems: { speaker: string; file: string; contentType: string }[];
    outputFormat: string;
    modelId: string;
    mainVoice: string;
  };
}

const path = (id: string, rest = '') => `/agent/jobs/${encodeURIComponent(id)}${rest}`;

/** Every dub the backend knows; null where the backend has no such routes (a browser away from the machine, an old engine). */
export const listAgentJobs = async (): Promise<AgentJob[] | null> => {
  try {
    const { jobs } = await apiGet<{ jobs: AgentJob[] }>('/agent/jobs', { retry: false });
    return Array.isArray(jobs) ? jobs : [];
  } catch {
    return null;
  }
};

export const cancelAgentJob = (id: string) => apiJson<AgentJob>(path(id, '/cancel'), { body: {} });

const fileOf = (id: string, kind: string) => apiGetAudio(path(id, `/file/${kind}`));

const newSyncId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `id-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** The project a finished dub makes: its source, transcript, translation, voices and synced dub. */
export const agentProject = (
  data: AgentImportData,
  files: { source: File; mix: Blob; bank: Blob; stems: DubStem[] },
  id: string,
  now = Date.now()
): BatchJob => {
  // As subtitleService's cuesToSegments makes them from a transcription and its translation.
  const segments: AudioSegment[] = data.cues.map((cue, index) => ({
    id: cue.id ?? `cue-${index + 1}`,
    startTime: cue.startTime,
    endTime: cue.endTime,
    duration: Math.max(0.05, cue.endTime - cue.startTime),
    speaker: cue.speaker || 'Speaker',
    textSource: cue.text || '',
    textTarget: cue.translatedText ?? cue.text ?? '',
    ...(cue.pausedText && { pausedTarget: cue.pausedText }),
    words: cue.words || [],
    timingSource: 'elevenlabs',
  }));
  const cast: Record<string, SpeakerVoice> = Object.fromEntries(Object.entries(data.voices).map(([speaker, voiceId]) => [speaker, { voiceId }]));
  const several = new Set(segments.map((s) => s.speaker)).size > 1;
  return {
    id,
    createdAt: now,
    updatedAt: now,
    lastStep: 3,
    file: files.source,
    // ProcessingStatus.COMPLETED; types.ts's enum cannot load where the tests strip types.
    status: 'COMPLETED' as ProcessingStatus,
    script: segments.map((s) => s.textTarget).filter(Boolean).join(' '),
    language: data.plan.targetLanguage,
    sourceLanguage: data.plan.sourceLanguage,
    detectedLanguage: data.plan.detectedLanguage,
    manualDuration: '',
    expression: 'Warm, conversational studio tone',
    pronunciations: [],
    customPrompt: '',
    history: { past: [], future: [] },
    audioMetadata: null,
    audioBuffer: null,
    segments,
    originalSrt: data.plan.originalSrt,
    translatedSrt: data.translatedSrt,
    targetSource: 'translated',
    cast,
    xmlOutput: '',
    validationResult: null,
    synthesizedAudioUrl: null,
    synthesizedBlob: null,
    srtUrl: null,
    srtBlob: null,
    synthAudioBuffer: null,
    syncedAudioUrl: null,
    syncedBlob: files.mix,
    syncedAudioBuffer: null,
    syncReport: data.sync.report,
    syncBaseReport: data.sync.baseReport ?? data.sync.report,
    syncBank: data.sync.bank,
    syncBankBlob: files.bank,
    syncEpoch: newSyncId(),
    syncEdits: data.sync.edits ?? null,
    syncTakes: data.sync.takes ?? null,
    syncedStems: several ? files.stems : null,
    syncMix: several ? data.sync.report.mix || null : null,
    agent: { client: data.job.client, jobId: data.job.jobId },
    errorMsg: null,
  } as BatchJob;
};

/**
 * Makes the finished dub a project: claims it (one window only), fetches its
 * files and builds the project. Null when another window claimed it first.
 */
export const fetchAgentProject = async (jobId: string, id: string): Promise<BatchJob | null> => {
  const { claimed } = await apiJson<{ claimed: boolean }>(path(jobId, '/claim'), { body: {} });
  if (!claimed) return null;
  const data = await apiGet<AgentImportData>(path(jobId, '/import'));
  const sourceBlob = await fileOf(jobId, 'source');
  const source = new File([sourceBlob], data.plan.fileName, { type: sourceBlob.type || (data.plan.isVideo ? 'video/mp4' : 'audio/wav') });
  const mix = await fileOf(jobId, 'mix');
  const bank = await fileOf(jobId, 'bank');
  const stems: DubStem[] = [];
  for (const [n, stem] of data.sync.stems.entries()) stems.push({ speaker: stem.speaker, blob: await fileOf(jobId, `stem-${n}`) });
  return agentProject(data, { source, mix, bank, stems }, id);
};

export const markAgentImported = (jobId: string, projectId: string) => apiJson(path(jobId, '/imported'), { body: { projectId } });

/** The project file, written into the dub's folder beside its other files. */
export const saveAgentProjectFile = (jobId: string, file: Blob) => apiPutBlob(path(jobId, '/project'), file);

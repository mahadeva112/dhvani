import type { AudioSegment, BatchJob, ProcessingStatus } from '../types.ts';

/** ProcessingStatus.READY, written out: the enum cannot be loaded where only types are stripped (node --test). */
const READY = 'READY' as unknown as ProcessingStatus;

/**
 * Simple Mode's "Add a language", as ElevenLabs Dubbing Studio has it: the
 * same video dubbed into another language, as a project of its own beside
 * the first. It starts from the first one's file and transcript (who speaks
 * when, and what they say) and its voices, with no translation and no dub;
 * the Simple run then translates it (the user asked for it by adding the
 * language), stops for the script to be read, and dubs it. Projects of one
 * video share a family id: the first one's id.
 */

/** The family a project belongs to: its family id, or its own id when it is the first. */
export const familyKey = (job: Pick<BatchJob, 'id' | 'familyId'>) => job.familyId ?? job.id;

/** The projects dubbing the same video as `job` (itself included), oldest first, each with its language. */
export const languageFamily = (jobs: Pick<BatchJob, 'id' | 'familyId' | 'language' | 'createdAt'>[], job: Pick<BatchJob, 'id' | 'familyId'>) => {
  const key = familyKey(job);
  return jobs
    .filter((j) => familyKey(j) === key)
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map((j) => ({ id: j.id, language: j.language }));
};

/** A cue as transcribed: its time, speaker and original words, nothing of a translation or a dub. */
export const sourceCue = (cue: AudioSegment): AudioSegment => {
  const { id, startTime, endTime, duration, speaker, textSource, originalText, words, timingSource } = cue;
  return {
    id,
    startTime,
    endTime,
    duration,
    ...(speaker !== undefined ? { speaker } : {}),
    ...(textSource !== undefined ? { textSource } : {}),
    ...(originalText !== undefined ? { originalText } : {}),
    ...(words ? { words } : {}),
    ...(timingSource ? { timingSource } : {}),
  };
};

/** Characters of the original's words: what the new language's dub will cost, near enough, in ElevenLabs characters. */
export const sourceCharacters = (cues: AudioSegment[]) => cues.reduce((sum, cue) => sum + (cue.textSource ?? cue.originalText ?? '').trim().length, 0);

/**
 * A new project dubbing `parent`'s video into `language`: the same file,
 * transcript and voices, a translation still to make (the Simple run makes
 * it), in `parent`'s family.
 */
export const sisterJob = (parent: BatchJob, language: string, id: string, now = Date.now()): BatchJob => ({
  id,
  createdAt: now,
  updatedAt: now,
  ...(parent.name ? { name: parent.name } : {}),
  familyId: familyKey(parent),
  file: parent.file,
  // A smaller copy being made belongs to the first project; this one takes the copy once it is there.
  ...(parent.smallerVideo && parent.smallerVideo.state !== 'running' ? { smallerVideo: parent.smallerVideo } : {}),
  status: READY,
  script: '',
  language,
  ...(parent.sourceLanguage ? { sourceLanguage: parent.sourceLanguage } : {}),
  ...(parent.detectedLanguage ? { detectedLanguage: parent.detectedLanguage } : {}),
  manualDuration: parent.manualDuration,
  expression: parent.expression,
  // Pronunciations are words of the old language: none carried.
  pronunciations: [],
  customPrompt: parent.customPrompt,
  promptPresetId: parent.promptPresetId,
  history: { past: [], future: [] },
  audioMetadata: parent.audioMetadata,
  audioBuffer: parent.audioBuffer,
  segments: parent.segments.map(sourceCue),
  ...(parent.analysisSensitivity !== undefined ? { analysisSensitivity: parent.analysisSensitivity } : {}),
  ...(parent.analysisGate !== undefined ? { analysisGate: parent.analysisGate } : {}),
  xmlOutput: '',
  validationResult: null,
  synthesizedAudioUrl: null,
  synthesizedBlob: null,
  synthAudioBuffer: null,
  srtUrl: null,
  srtBlob: null,
  ...(parent.originalSrt ? { originalSrt: parent.originalSrt } : {}),
  errorMsg: null,
  targetSource: 'pending',
  ...(parent.cast ? { cast: parent.cast } : {}),
  ...(parent.speakerProfiles ? { speakerProfiles: parent.speakerProfiles } : {}),
  // Dub only part: the new language dubs the same part.
  ...(parent.dubPart ? { dubPart: parent.dubPart } : {}),
  lastStep: parent.lastStep !== undefined ? Math.min(parent.lastStep, 2) : 2,
  simpleRun: { script: 'translate', startedAt: now, voicesOk: true },
});

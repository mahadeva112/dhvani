/**
 * What the app learned from the user's corrected scripts, and the calls that
 * teach it. The backend keeps it (server/lib/learnedLines.js), so Review,
 * Dub many and AI apps all translate with the same corrections. None of these
 * calls uses a model or costs credits.
 */
import type { AudioSegment, BatchJob } from '../types';
import { apiGet, apiJson, type RequestOptions } from './apiClient.ts';

export interface LearnedPair {
  id: string;
  english: string;
  /** The line as the user approved it. */
  line: string;
  /** What had been written first; absent for a line from the user's own script. */
  was?: string;
  project?: string;
  at?: number;
}

export interface LearnedWord {
  word: string;
  say: string;
}

export interface Learned {
  language: string;
  /** Whether translations into the language use it. */
  on: boolean;
  pairs: LearnedPair[];
  words: LearnedWord[];
  /** Words the user keeps changing the same way, waiting for a yes or a no. */
  proposals: (LearnedWord & { times: number })[];
}

/** Opens the Learned window (it lives with the open project, in ExpressDubWizard). */
export const OPEN_LEARNED_EVENT = 'dhvani:open-learned';
export const openLearned = () => window.dispatchEvent(new CustomEvent(OPEN_LEARNED_EVENT));

type Script = Pick<BatchJob, 'targetSource' | 'reviewHistory'>;

const cuesOf = (segments: AudioSegment[]) =>
  segments.map((s) => ({
    id: String(s.id),
    text: s.textSource || '',
    line: s.textTarget || s.targetText || '',
    startTime: s.startTime,
    endTime: s.endTime,
    speaker: s.speaker || 'Speaker',
  }));

/**
 * What a script is sent as to be learned from: its lines, and the same script
 * as the app first wrote it (where Review's undo stops). The user's own pasted
 * script is theirs from the first line, so all of it teaches.
 */
export const scriptToTeach = (segments: AudioSegment[], { targetSource, reviewHistory }: Script) => {
  const all = targetSource === 'custom';
  const first = all ? null : reviewHistory?.steps[0]?.cues.map((i) => reviewHistory.pool[i]).filter(Boolean);
  // With no history nothing was changed yet: the script beside itself teaches nothing.
  return { cues: cuesOf(segments), written: all ? [] : cuesOf(first ?? segments), all };
};

export const fetchLearned = (language: string, options: RequestOptions = {}) =>
  apiGet<Learned>(`/translation/learned?language=${encodeURIComponent(language)}`, options);

/** How many sentences the script could teach (`ready`), and how many of those are not known yet (`fresh`). */
export const checkScript = (language: string, script: ReturnType<typeof scriptToTeach>, options: RequestOptions = {}) =>
  apiJson<{ ready: number; fresh: number }>('/translation/learned', { ...options, body: { language, ...script, check: true } });

export const learnScript = (language: string, script: ReturnType<typeof scriptToTeach>, project: string) =>
  apiJson<Learned & { added: number }>('/translation/learned', { body: { language, ...script, project } });

export const forgetLine = (language: string, id: string) =>
  apiJson<Learned & { removed: LearnedPair | null }>('/translation/learned/forget', { body: { language, id } });

export const restoreLine = (language: string, pair: LearnedPair) =>
  apiJson<Learned>('/translation/learned/restore', { body: { language, pair } });

export const settleWord = (language: string, { word, say }: LearnedWord, accept: boolean) =>
  apiJson<Learned>('/translation/learned/words', { body: { language, word, say, accept } });

export const setLearnedUse = (language: string, on: boolean) =>
  apiJson<Learned>('/translation/learned/use', { body: { language, on } });

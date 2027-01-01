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
  /** Whose sentences these are: the language's, or one of the user's own styles (its id). */
  book: string;
  /** Whether translations into the language use it. */
  on: boolean;
  pairs: LearnedPair[];
  words: LearnedWord[];
  /** Words the user keeps changing the same way, waiting for a yes or a no. */
  proposals: (LearnedWord & { times: number })[];
}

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
 * script is theirs from the first line, so all of it teaches; what they
 * changed in it since goes with its first wording.
 */
export const scriptToTeach = (segments: AudioSegment[], { targetSource, reviewHistory }: Script) => {
  const all = targetSource === 'custom';
  const first = reviewHistory?.steps[0]?.cues.map((i) => reviewHistory.pool[i]).filter(Boolean);
  // With no history nothing was changed yet: the script beside itself teaches nothing.
  return { cues: cuesOf(segments), written: first ? cuesOf(first) : all ? [] : cuesOf(segments), all };
};

/** Every call is about the language's sentences, or with `book` about those of an own style (services/ownStyles.ts). */
const body = (language: string, book: string | undefined, rest: object) => ({ body: { language, ...(book && book !== language && { book }), ...rest } });

export const fetchLearned = (language: string, { book, ...options }: RequestOptions & { book?: string } = {}) =>
  apiGet<Learned>(`/translation/learned?language=${encodeURIComponent(language)}${book && book !== language ? `&book=${encodeURIComponent(book)}` : ''}`, options);

/** How many sentences the script could teach (`ready`), how many of those are not known yet (`fresh`), and how many of them the user changed (`corrected`). */
export const checkScript = (language: string, script: ReturnType<typeof scriptToTeach>, { book, ...options }: RequestOptions & { book?: string } = {}) =>
  apiJson<{ ready: number; fresh: number; corrected: number }>('/translation/learned', { ...options, ...body(language, book, { ...script, check: true }) });

/** `undo` takes it back (unlearnScript), until something else changes. */
export const learnScript = (language: string, script: ReturnType<typeof scriptToTeach>, project: string, book?: string) =>
  apiJson<Learned & { added: number; undo?: string }>('/translation/learned', body(language, book, { ...script, project }));
export const unlearnScript = (language: string, token: string) => apiJson<Learned>('/translation/learned/undo', { body: { language, token } });

export const forgetLine = (language: string, id: string, book?: string) =>
  apiJson<Learned & { removed: LearnedPair | null }>('/translation/learned/forget', body(language, book, { id }));

export const restoreLine = (language: string, pair: LearnedPair, book?: string) =>
  apiJson<Learned>('/translation/learned/restore', body(language, book, { pair }));

export const settleWord = (language: string, { word, say }: LearnedWord, accept: boolean, book?: string) =>
  apiJson<Learned>('/translation/learned/words', body(language, book, { word, say, accept }));

export const setLearnedUse = (language: string, on: boolean, book?: string) =>
  apiJson<Learned>('/translation/learned/use', body(language, book, { on }));

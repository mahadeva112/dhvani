/**
 * Sample scripts: a script the user likes, for translations into its language
 * to be written like. The backend keeps them (server/lib/sampleScripts.js), so
 * Review, Dub many and AI apps write alike. None of these calls uses a model
 * or costs credits.
 */
import type { BatchJob } from '../types';
import { ownScriptShare } from '../server/lib/scriptLetters.js';
import { apiGet, apiJson, type RequestOptions } from './apiClient.ts';
import { readDhvaniScript } from './scriptShare.ts';
import { cleanPastedScript } from './scriptAlignService.ts';

export interface SampleScript {
  id: string;
  name: string;
  text: string;
  at?: number;
}

export interface Samples {
  language: string;
  /** Whose samples these are: the language's, or one of the user's own styles (its id). */
  book: string;
  /** The one translations are written like, or null for none. */
  chosen: string | null;
  samples: SampleScript[];
}

/** Every call is about the language's samples, or with `book` about those of an own style (services/ownStyles.ts). */
const body = (language: string, book: string, rest: object) => ({ body: { language, ...(book !== language && { book }), ...rest } });

export const fetchSamples = (language: string, { book = language, ...options }: RequestOptions & { book?: string } = {}) =>
  apiGet<Samples>(`/translation/samples?language=${encodeURIComponent(language)}${book !== language ? `&book=${encodeURIComponent(book)}` : ''}`, options);

/** Keeps a script and puts it in use. */
export const addSample = (language: string, sample: { name: string; text: string }, book = language) =>
  apiJson<Samples>('/translation/samples', body(language, book, sample));

export const chooseSample = (language: string, id: string | null, book = language) =>
  apiJson<Samples>('/translation/samples/use', body(language, book, { id }));

export const removeSample = (language: string, id: string, book = language) =>
  apiJson<Samples>('/translation/samples/remove', body(language, book, { id }));

export const sampleInUse = (samples: Samples | null) => samples?.samples.find((s) => s.id === samples.chosen) ?? null;

const count = (text: string) => (text.match(/\S+/g) || []).length;
export const wordCount = (text: string) => {
  const words = count(text);
  return `${words.toLocaleString('en')} ${words === 1 ? 'word' : 'words'}`;
};

/** Subtitle lines as running text, a new line after each sentence: where a subtitle breaks is not a way of writing. */
const running = (lines: string[]) =>
  lines
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => (/[.!?।॥]["”’')]*$/u.test(line) ? `${line}\n` : `${line} `))
    .join('')
    .trim();

/** The script in a pasted text or an opened file: subtitle timings and Dhvani's own file format are left out. Null for a file that is no script. */
export const scriptIn = (raw: string): string | null => {
  const saved = readDhvaniScript(raw);
  if (saved?.kind === 'cues') return running(saved.file.cues.map((cue) => cue.target));
  if (/^\s*[{[]\s*["{]/.test(raw)) return null;
  const { text, subtitleBlocks } = cleanPastedScript(raw);
  return subtitleBlocks === null ? text : running(text.split('\n'));
};

/** The projects with a script in `language`, the last worked on first: `{ id, lines, text }`. */
export const projectScripts = (projects: BatchJob[], language: string) =>
  projects
    .filter((job) => job.language === language)
    .map((job) => {
      const lines = (job.segments || []).map((s) => (s.textTarget || s.targetText || '').trim()).filter(Boolean);
      return { job, lines: lines.length, text: running(lines) };
    })
    .filter(({ lines, text }) => lines > 0 && ownScriptShare(text, language) >= 0.5)
    .sort((a, b) => (b.job.updatedAt ?? b.job.createdAt ?? 0) - (a.job.updatedAt ?? a.job.createdAt ?? 0));

/** Fewer words than this show little of a style. */
const FEW_WORDS = 60;

/** What to say under the box a new sample is written in, and whether it can be kept. */
export const sampleState = (text: string, language: string): { ok: boolean; warn: boolean; text: string } => {
  if (!/\p{L}/u.test(text)) return { ok: false, warn: false, text: 'Timings in a subtitle file are left out.' };
  if (ownScriptShare(text, language) < 0.5) return { ok: false, warn: true, text: `This is not written in ${language}. A sample has to be in the language you dub into.` };
  if (count(text) < FEW_WORDS) return { ok: true, warn: true, text: `${wordCount(text)}. It works, but a page or more shows the style better.` };
  return { ok: true, warn: false, text: wordCount(text) };
};

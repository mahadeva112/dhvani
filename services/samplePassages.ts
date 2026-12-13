// The passages live in plain JavaScript, so the server reads the same ones (server/lib/samplePassages.js).
import { SAMPLE_PASSAGES as PASSAGES } from '../server/lib/samplePassages.js';

export const SAMPLE_PASSAGES: Record<string, string> = PASSAGES;

/** The sample passage for a dub language, or null when there is none to read. */
export const samplePassage = (language: string): string | null => SAMPLE_PASSAGES[language] ?? null;

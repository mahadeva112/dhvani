import type { AudioSegment } from '../types';
import { wordsOf } from '../server/lib/sourceSections.js';

/**
 * Tagging a line by hand on Review (Mock A): the line as words and tags, a
 * tag put before any word, and what the original speaker did at each spot
 * (a tag heard there, a pause) to offer first. The words never change.
 */

const TAG = /^\[([^\]\n]{1,120})\]$/;
const PAUSE = /^pause\s+(\d+(?:\.\d+)?)\s*s$/i;

export type LinePiece = { kind: 'word'; text: string; word: number } | { kind: 'tag'; tag: string; index: number; at: number };

/**
 * The line as it reads, word by word: `word` counts the words before it;
 * a tag's `index` counts the tags before it and `at` is the word it comes
 * before (the word count at the end).
 */
export const linePieces = (tagged: string): LinePiece[] => {
  const pieces: LinePiece[] = [];
  let words = 0;
  let tags = 0;
  for (const part of tagged.split(/(\[[^\]\n]{1,120}\])|\s+/).filter(Boolean)) {
    const tag = TAG.exec(part);
    if (tag) pieces.push({ kind: 'tag', tag: tag[1].trim(), index: tags++, at: words });
    else pieces.push({ kind: 'word', text: part, word: words++ });
  }
  return pieces;
};

const join = (parts: string[]) => parts.join(' ').replace(/[^\S\n]+/g, ' ').trim();

/** The line with `[tag]` put before word `at` (after any tags already there), or at its end. */
export const insertTagAt = (tagged: string, at: number, tag: string): string => {
  const parts: string[] = [];
  let placed = false;
  for (const piece of linePieces(tagged)) {
    if (!placed && piece.kind === 'word' && piece.word === at) {
      parts.push(`[${tag}]`);
      placed = true;
    }
    parts.push(piece.kind === 'word' ? piece.text : `[${piece.tag}]`);
  }
  if (!placed) parts.push(`[${tag}]`);
  return join(parts);
};

/** The line without its `index`-th tag. */
export const removeTagAt = (tagged: string, index: number): string =>
  join(linePieces(tagged).flatMap((piece) => (piece.kind === 'word' ? [piece.text] : piece.index === index ? [] : [`[${piece.tag}]`])));

/** A pause tag's seconds, or null. */
export const pauseSeconds = (tag: string): number | null => {
  const match = PAUSE.exec(tag.trim());
  return match ? Number(match[1]) : null;
};

export const pauseTag = (seconds: number) => `pause ${Number(seconds.toFixed(1))}s`;

/** The tags a tagged line has before each word, by word (the word count = the end). */
const tagsByWord = (tagged: string): Map<number, string[]> => {
  const at = new Map<number, string[]>();
  for (const piece of linePieces(tagged)) if (piece.kind === 'tag') at.set(piece.at, [...(at.get(piece.at) || []), piece.tag]);
  return at;
};

/** Pauses in the original shorter than this are breaths, not pauses. */
export const SOURCE_PAUSE_MIN = 0.3;

/** Where the original speaker paused in this line: after which source word, for how long. */
export const sourcePauses = (segment: AudioSegment, min = SOURCE_PAUSE_MIN): { after: number; seconds: number }[] => {
  const words = (segment.words || []).filter((w) => w.end > segment.startTime - 0.05 && w.start < segment.endTime + 0.05 && String(w.text).trim());
  const out: { after: number; seconds: number }[] = [];
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    if (gap >= min) out.push({ after: i - 1, seconds: Math.round(gap * 10) / 10 });
  }
  return out;
};

/** The original line, word by word, with the pause after each word that has one. */
export const sourceLinePieces = (segment: AudioSegment): { text: string; pause: number | null }[] => {
  const words = String(segment.textSource || '').trim().split(/\s+/).filter(Boolean);
  const timed = (segment.words || []).filter((w) => w.end > segment.startTime - 0.05 && w.start < segment.endTime + 0.05 && String(w.text).trim());
  // The pauses are placed by word only when the timed words are the line's own.
  const pauses = timed.length === words.length ? new Map(sourcePauses(segment).map((p) => [p.after, p.seconds])) : new Map<number, number>();
  return words.map((text, i) => ({ text, pause: pauses.get(i) ?? null }));
};

/**
 * What the original did at each spot of the dub line, to offer first there:
 * the tags heard before that word (`heard`, the line as Natural heard it) and
 * the pause the original made there (`pausedTarget`, the translation with
 * the original's pauses marked), each only while its words are the line's.
 */
export const originalAt = (line: string, heard: string | null | undefined, paused: string | null | undefined): Map<number, string[]> => {
  const out = new Map<number, string[]>();
  const add = (from: string | null | undefined) => {
    if (!from || wordsOf(from) !== wordsOf(line)) return;
    for (const [at, tags] of tagsByWord(from)) out.set(at, [...new Set([...(out.get(at) || []), ...tags])]);
  };
  add(heard);
  add(paused);
  return out;
};

/** The tags of the line as heard from the original, in order, without repeats. */
export const heardTags = (heard: string | null | undefined): string[] => [
  ...new Set(linePieces(heard || '').flatMap((piece) => (piece.kind === 'tag' ? [piece.tag] : []))),
];

import type { AudioSegment } from '../types';
import { stripPauses } from '../server/lib/linePauses.js';
import { pacedText, type LinePaceInfo } from './linePace.ts';

/**
 * The whole dub script as the voice reads it (Tags window → Script, Mock A of
 * docs/tagged-script-view-mocks.html): each line's Natural delivery tags, and
 * with Match pace and pauses on, its pace tag and the pause after it, in the
 * same order Dub & sync puts them together (see pacedVoiceTexts). Only to look
 * at and copy: the script, subtitles and exports never carry tags.
 */

export interface TaggedLine {
  segment: AudioSegment;
  /** Its number on Review, from 0. */
  index: number;
  /** What the voice reads. */
  text: string;
  /** Tags in it, pause marks included. */
  tags: number;
  /** Its Natural tags were heard with older rules: shown faded until heard again. */
  old: boolean;
}

export interface TaggedScriptSources {
  /** A line's Natural text with its tags, heard with the rules of now. */
  deliveryOf?: (segment: AudioSegment) => string | null;
  /** A line's Natural text heard with older rules. */
  oldDeliveryOf?: (segment: AudioSegment) => string | null;
  /** Each line's pace and pause by cue id, when Match pace and pauses is on. */
  pace?: Map<string, LinePaceInfo> | null;
}

const TAG = /\[([^\]\n]{1,120})\]/g;

const wordsOf = (segment: AudioSegment) => String(segment.textTarget || segment.targetText || '').trim();

export const taggedScript = (segments: AudioSegment[], { deliveryOf, oldDeliveryOf, pace }: TaggedScriptSources): TaggedLine[] =>
  segments.flatMap((segment, index) => {
    const words = wordsOf(segment);
    if (!words) return [];
    const heard = deliveryOf?.(segment)?.trim();
    const older = heard ? null : oldDeliveryOf?.(segment)?.trim();
    let text = heard || older || words;
    const info = pace?.get(String(segment.id));
    if (info) {
      // As pacedVoiceTexts: with no Natural tags, the speaker's pauses the translation kept.
      const paused = String(segment.pausedTarget || '').trim();
      const from = heard || older || (paused && stripPauses(paused) === words ? paused : words);
      text = pacedText(from, info.pace, info.pause);
    }
    return [{ segment, index, text, tags: text.match(TAG)?.length ?? 0, old: Boolean(older) }];
  });

/** A piece of a tagged line, to draw: words, a delivery tag, a pause tag or mark, or a "..." the voice breathes at. */
export type ScriptPiece = { kind: 'words' | 'tag' | 'pause' | 'dots'; text: string };

const isPause = (inner: string) => /\bpause\b/i.test(inner);

export const scriptPieces = (text: string): ScriptPiece[] => {
  const out: ScriptPiece[] = [];
  let at = 0;
  const words = (chunk: string) => {
    // "..." and "…" stand apart from the words around them.
    for (const part of chunk.split(/(\.{2,}|…)/)) {
      if (!part) continue;
      out.push({ kind: /^(\.{2,}|…)$/.test(part) ? 'dots' : 'words', text: part });
    }
  };
  for (const match of text.matchAll(TAG)) {
    const start = match.index ?? 0;
    if (start > at) words(text.slice(at, start));
    out.push({ kind: isPause(match[1]) ? 'pause' : 'tag', text: match[1].trim() });
    at = start + match[0].length;
  }
  if (at < text.length) words(text.slice(at));
  return out;
};

/** The script to copy: one line each, tags in brackets, ready to paste into ElevenLabs. */
export const taggedScriptText = (lines: TaggedLine[]) => lines.map((line) => line.text).join('\n');

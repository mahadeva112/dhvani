import type { ScriptLine, ScriptWord } from './scriptCuts';
import { captionsFromSrt } from './videoEdit.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';

/*
 * A second subtitle track under the dub's captions (ST2, Mock A,
 * 2026-12-24): the original's own words, or an .srt in any language. They are
 * texts with one look, so the preview, the MP4 and DaVinci draw them with
 * what already draws texts, and each can be moved, trimmed or reworded.
 */

export interface PlainCue {
  start: number;
  end: number;
  text: string;
}

/** Letters a second subtitle runs to, and the quiet that ends one. */
const MAX_CHARS = 42;
const PAUSE = 0.6;
const MIN_SECONDS = 0.8;
const ms = (v: number) => Math.round(v * 1000) / 1000;
const ENDS = /[.!?…।॥。！？]["'”’)\]]*$/;

/** Words said in one go cut into as few cues as fit, of about the same length: never a last word left on its own. */
const evenParts = (words: ScriptWord[], gap: number): ScriptWord[][] => {
  const size = (list: ScriptWord[]) => list.reduce((n, w) => n + w.text.trim().length + gap, -gap);
  if (words.length < 2) return words.length ? [words] : [];
  const total = size(words);
  for (let count = Math.ceil(total / MAX_CHARS); count < words.length; count++) {
    const parts: ScriptWord[][] = [[]];
    let before = 0;
    for (const word of words) {
      // A word goes on in the part its middle falls in.
      const length = word.text.trim().length + gap;
      const at = Math.min(count - 1, Math.floor(((before + length / 2) / (total + gap)) * count));
      while (parts.length <= at) parts.push([]);
      parts[at].push(word);
      before += length;
    }
    const kept = parts.filter((p) => p.length);
    if (kept.every((p) => size(p) <= MAX_CHARS)) return kept;
  }
  return words.map((w) => [w]);
};

/** The original's words as subtitles: a new one at a sentence's end, a pause, another line's start once it is long, or when it is full. */
export const cuesFromWords = (lines: ScriptLine[]): PlainCue[] => {
  const cues: PlainCue[] = [];
  for (const line of lines) {
    let held: ScriptWord[] = [];
    const gap = line.tight ? 0 : 1;
    const flush = () => {
      for (const part of evenParts(held, gap)) cues.push({ start: part[0].start, end: part[part.length - 1].end, text: part.map((w) => w.text.trim()).join(line.tight ? '' : ' ') });
      held = [];
    };
    for (const word of line.original) {
      if (!word.text.trim()) continue;
      const last = held[held.length - 1];
      if (last && (word.start - last.end > PAUSE || ENDS.test(last.text.trim()))) flush();
      held.push(word);
    }
    flush();
  }
  return tidyCues(cues);
};

/** In time order, none over the next, each on screen long enough to read where there is room. */
export const tidyCues = (cues: PlainCue[]): PlainCue[] => {
  const list = cues.filter((c) => c.text.trim() && c.end > c.start).sort((a, b) => a.start - b.start);
  return list.map((cue, n) => {
    const next = list[n + 1]?.start ?? Infinity;
    const end = Math.min(next, Math.max(cue.end, cue.start + MIN_SECONDS));
    return { start: ms(cue.start), end: ms(Math.max(cue.start + 0.05, end)), text: cue.text.trim() };
  });
};

export const cuesFromSrtText = (srt: string): PlainCue[] => tidyCues(captionsFromSrt(srt).map(({ start, end, text }) => ({ start, end, text })));

/** What a look for all of them is made of: everything but the words, the times and what it is. */
export type SecondLook = Omit<TextItem, 'id' | 'text' | 'start' | 'end' | 'sub2' | 'twin'>;
export const lookOfText = ({ id: _id, text: _text, start: _start, end: _end, sub2: _sub2, twin: _twin, ...look }: TextItem): SecondLook => look;

/** How a new second track looks: small, light yellow, outlined, under the captions. */
const FIRST_LOOK: Partial<TextItem> = { size: 3.4, x: 0.5, y: 0.955, font: 'Nirmala UI', bold: false, color: '#ffe58f', accent: '#000000', effect: 'shadow', animIn: 'none', animOut: 'none', loop: 'none' };

/** The cues as texts of the second track, in `look` when there was one before. */
export const secondSubtitles = (cues: PlainCue[], look: SecondLook | null = null): TextItem[] =>
  cues.map((cue) => {
    const base = newTextItem(cue.start, cue.end + 1);
    return { ...base, ...(look ?? FIRST_LOOK), id: base.id, text: cue.text, start: cue.start, end: cue.end, sub2: true } as TextItem;
  });

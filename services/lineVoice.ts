import type { AudioSegment, WordTimestamp } from '../types.ts';
import { alignWords } from './reword.ts';
import { GAP_CLOSE_SECONDS } from './subtitleCues.ts';
import type { SyncBank, SyncBankLine } from './syncEditModel.ts';
import type { SyncUnitReport } from './syncService';
import { knownWords, sayWords, takesOf, type SpokenWord, type SyncTakes } from './syncTakes.ts';
import { lineCuesOf, type LineCues, type VoiceWordStore } from './voiceWords.ts';

/*
 * Where a line's take says each of its words, for captions that go from one
 * take to another (services/captionFollow.ts). Two takes of the same words
 * pause in different places, so a caption belongs on its words, never on its
 * share of the line's length.
 */

/** A line's spoken words and where its take says them, one for one, seconds into the take. */
export interface SaidWords {
  tokens: string[];
  words: SpokenWord[];
}

/** Where the lines of a dub say their words; null for a line whose words are not timed (yet). */
export type LineVoices = (key: string) => SaidWords | null;

/** The dub before a change and after it. */
export interface VoicesOver {
  was: LineVoices;
  now: LineVoices;
}

/** What the words of a dub are known from. */
export interface VoiceSource {
  bank: SyncBank | null | undefined;
  units: SyncUnitReport[] | null | undefined;
  takes: SyncTakes | null | undefined;
  segments: AudioSegment[] | null | undefined;
  store: VoiceWordStore | null | undefined;
}

const isSpoken = (token: string) => /[\p{L}\p{N}]/u.test(token);
const tokensOf = (text: string) => text.split(/\s+/).filter(Boolean);
const bare = (word: string) => word.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** What the take `line` plays says, from the times kept with the take (the voice's own, or Sync's alignment). */
const fromTake = (line: SyncBankLine, unit: SyncUnitReport, takes: SyncTakes | null | undefined, sampleRate: number): SaidWords | null => {
  const take = takesOf(takes, line, unit, sampleRate).takes.find((t) => t.bankStart === line.bankStart && t.length === line.length);
  const words = take ? knownWords(take, unit, sampleRate) : null;
  const tokens = take ? sayWords(take.text) : [];
  return words && words.length === tokens.length ? { tokens, words } : null;
};

/** The words measured on the voice (services/voiceWords.ts), those that are said. */
const fromStore = (item: LineCues | undefined, store: VoiceWordStore | null | undefined): SaidWords | null => {
  const known = item && store?.[item.key];
  if (!item || !known) return null;
  const tokens: string[] = [];
  const words: SpokenWord[] = [];
  for (const [n, cue] of item.cues.entries()) {
    const said = tokensOf(cue.text);
    if (known[n]?.length !== said.length) return null;
    said.forEach((token, i) => {
      if (!isSpoken(token)) return;
      tokens.push(token);
      words.push({ start: known[n][i].start, end: known[n][i].end });
    });
  }
  return words.length > 0 ? { tokens, words } : null;
};

/** Where each line of a dub says its words: as measured on the voice, else as its take came with them. Worked out only for the lines asked about. */
export const lineVoices = ({ bank, units, takes, segments, store }: VoiceSource): LineVoices => {
  const found = new Map<string, SaidWords | null>();
  let items: Map<string, LineCues> | null = null;
  return (key) => {
    if (found.has(key)) return found.get(key)!;
    const line = bank?.lines.find((l) => l.key === key);
    const unit = units?.find((u) => u.key === key);
    let said: SaidWords | null = null;
    if (bank && line && unit) {
      items ??= new Map(lineCuesOf(bank, units!, segments ?? []).map((item) => [item.line.key, item]));
      said = fromStore(items.get(key), store) ?? fromTake(line, unit, takes, bank.sampleRate);
    }
    found.set(key, said);
    return said;
  };
};

/**
 * `store` with the lines not lined up yet timed by the words their takes came
 * with, so the automatic captions are on a new take at once, and stay on it
 * when the lining up fails. A line lined up already keeps what was measured.
 */
export const withTakeWords = (
  store: VoiceWordStore | null | undefined,
  list: LineCues[],
  units: SyncUnitReport[] | null | undefined,
  takes: SyncTakes | null | undefined,
  sampleRate: number
): VoiceWordStore => {
  const out: VoiceWordStore = { ...(store ?? {}) };
  const unitOf = new Map((units ?? []).map((unit) => [unit.key, unit]));
  for (const { line, cues, key } of list) {
    const unit = unitOf.get(line.key);
    if (out[key] || !unit) continue;
    const said = fromTake(line, unit, takes, sampleRate);
    const written = cues.map((cue) => tokensOf(cue.text));
    const spoken = written.flat().filter(isSpoken);
    // Only for the very words the captions show: the script may have changed since the take.
    if (!said || spoken.length !== said.tokens.length || spoken.some((token, n) => bare(token) !== bare(said.tokens[n]))) continue;
    let w = 0;
    let end = said.words[0].start;
    out[key] = written.map((tokens) =>
      tokens.map((text): WordTimestamp => {
        // A lone mark takes no time, after the word before it.
        if (!isSpoken(text)) return { text, start: end, end };
        const word = said.words[w++];
        end = word.end;
        return { text, start: word.start, end };
      })
    );
  }
  return out;
};

/** A caption's stretch of a take: from its first word until it gives way to the next caption, and where its last word ends. */
export interface Stretch {
  from: number;
  to: number;
  heardTo: number;
}

const middle = (word: SpokenWord) => (word.start + word.end) / 2;

/** The first and last of `words` said between `from` and `to` seconds (by their middles); null when none is. */
export const wordsWithin = (words: SpokenWord[], from: number, to: number): [number, number] | null => {
  const first = words.findIndex((word) => middle(word) >= from && middle(word) <= to);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < words.length && middle(words[last + 1]) <= to) last++;
  return [first, last];
};

/** Words `first` to `last` as a caption shows them: a short pause after them is closed, as the automatic captions close it. */
export const stretchOf = (words: SpokenWord[], first: number, last: number): Stretch => {
  const { end } = words[last];
  const next = words[last + 1]?.start;
  return { from: words[first].start, to: next !== undefined && next > end && next - end <= GAP_CLOSE_SECONDS ? next : end, heardTo: end };
};

/** Seconds a caption may reach short of the next word and still count as running up to it. */
const CLOSE = 0.05;

/**
 * The stretch `from`–`to` of the old take on the new one: from the same first
 * word to the same last one. A caption put a little before or after its word
 * by hand stays so, never into another word. Null when it has no word both
 * takes say.
 */
export const carryStretch = (was: SaidWords, now: SaidWords, from: number, to: number): Stretch | null => {
  const span = wordsWithin(was.words, from, to);
  if (!span) return null;
  const same = was.tokens.length === now.tokens.length && was.tokens.every((token, n) => token === now.tokens[n]);
  const pairs: [number, number][] = same
    ? was.tokens.map((_, n) => [n, n])
    : alignWords(was.tokens, now.tokens).steps.flatMap(({ i, j }): [number, number][] => (i !== null && j !== null ? [[i, j]] : []));
  const mine = pairs.filter(([i]) => i >= span[0] && i <= span[1]);
  if (mine.length === 0) return null;
  const [oldFirst, first] = mine[0];
  const [oldLast, last] = mine[mine.length - 1];
  const a = now.words[first];
  const b = now.words[last];
  // Words taken out at its edges leave no distance to keep.
  const before = oldFirst === span[0] ? from - was.words[oldFirst].start : 0;
  const after = oldLast === span[1] ? to - was.words[oldLast].end : 0;
  const start = before < 0 ? Math.max(a.start + before, Math.min(a.start, now.words[first - 1]?.end ?? 0)) : a.start + Math.min(before, (a.end - a.start) / 2);
  if (after < 0) {
    const end = b.end + Math.max(after, -(b.end - b.start) / 2);
    return { from: start, to: end, heardTo: end };
  }
  const closed = stretchOf(now.words, first, last);
  const oldNext = was.words[oldLast + 1]?.start;
  // It ran up to the next word, or stopped only because the pause there was a long one: a short pause now is closed.
  if (oldNext !== undefined && (to >= oldNext - CLOSE || oldNext - was.words[oldLast].end > GAP_CLOSE_SECONDS) && closed.to > closed.heardTo) return { ...closed, from: start };
  const room = now.words[last + 1] ? Math.max(0, now.words[last + 1].start - b.end) : Infinity;
  return { from: start, to: b.end + Math.min(after, room), heardTo: b.end };
};

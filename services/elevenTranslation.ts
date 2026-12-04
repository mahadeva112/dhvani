/**
 * ElevenLabs' translation, placed on Dhvani's lines.
 *
 * ElevenLabs Dubbing cuts the speech into its own lines and times them on its
 * own. Its translated transcript (SRT) is read back and each of its lines is
 * given to the Dhvani cues it overlaps in time; a line that spans several cues
 * is cut between words, in proportion to how long each cue overlaps it, at a
 * full stop or comma where one is near. Nothing here asks a model: the words
 * are ElevenLabs', only cut and placed.
 */

export interface ElevenEntry {
  start: number;
  end: number;
  text: string;
}

export interface PlaceCue {
  id: number | string;
  startTime: number;
  endTime: number;
}

/** Why a cue's ElevenLabs line needs a look: 'missing' = no words fell on it; 'split' = cut from a longer line. */
export type ElevenFlag = 'missing' | 'split';

export interface ElevenPlacement {
  /** The ElevenLabs line for each cue (by String(id)); '' when none fell on it. */
  lines: Record<string, string>;
  flags: Record<string, ElevenFlag>;
}

const clock = (value: string): number | null => {
  const m = /(\d+):(\d{1,2}):(\d{1,2})(?:[,.](\d{1,3}))?/.exec(value);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4].padEnd(3, '0')) / 1000 : 0);
};

/** Reads SRT (or WebVTT) text into timed lines, in time order. Tags and speaker labels are dropped. */
export const parseSrt = (text: string): ElevenEntry[] => {
  const entries: ElevenEntry[] = [];
  const blocks = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  for (const block of blocks) {
    const rows = block.split('\n').map((row) => row.trim()).filter(Boolean);
    const at = rows.findIndex((row) => row.includes('-->'));
    if (at < 0) continue;
    const [from, to] = rows[at].split('-->');
    const start = clock(from);
    const end = clock(to);
    if (start == null || end == null) continue;
    const body = rows
      .slice(at + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/^\s*\[[^\]]{1,40}\]\s*:?\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!body) continue;
    entries.push({ start, end: Math.max(end, start), text: body });
  }
  return entries.sort((a, b) => a.start - b.start);
};

const ENDS_SENTENCE = /[.!?।॥。？！]["'”’)]*$/;
const ENDS_CLAUSE = /[,;:،、，]["'”’)]*$/;

/**
 * Cuts `text` into `weights.length` parts between words, each about as long
 * (in letters) as its share of the weights, moving a cut to a nearby full stop
 * or comma. Every part gets at least one word while there are enough.
 */
export const splitByWeights = (text: string, weights: number[]): string[] => {
  const words = text.split(/\s+/).filter(Boolean);
  const parts = weights.length;
  if (parts <= 1) return [words.join(' ')];
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0) || parts;
  // Letters up to the end of each word.
  const ends: number[] = [];
  let letters = 0;
  for (const word of words) {
    letters += word.length + (ends.length ? 1 : 0);
    ends.push(letters);
  }
  const cuts: number[] = []; // a cut k = after words[k - 1]
  let share = 0;
  for (let p = 0; p < parts - 1; p += 1) {
    share += Math.max(0, weights[p]) / total;
    const aim = share * letters;
    const lowest = (cuts.at(-1) ?? 0) + 1;
    const highest = words.length - (parts - 1 - p);
    if (lowest > highest) {
      cuts.push(Math.min(lowest, words.length));
      continue;
    }
    let best = lowest;
    let bestScore = Infinity;
    for (let k = lowest; k <= highest; k += 1) {
      const word = words[k - 1];
      const bonus = ENDS_SENTENCE.test(word) ? 0.18 : ENDS_CLAUSE.test(word) ? 0.1 : 0;
      const score = Math.abs(ends[k - 1] - aim) / Math.max(1, letters) - bonus;
      if (score < bestScore) {
        bestScore = score;
        best = k;
      }
    }
    cuts.push(best);
  }
  const out: string[] = [];
  let from = 0;
  for (const cut of [...cuts, words.length]) {
    out.push(words.slice(from, Math.max(from, cut)).join(' '));
    from = Math.max(from, cut);
  }
  return out;
};

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * Gives each ElevenLabs line to the cues it overlaps. A line that only grazes
 * a cue (under a tenth of a second and under a fifth of the line) leaves it
 * alone; a line that overlaps no cue goes to the nearest one.
 */
export const placeElevenLines = (cues: PlaceCue[], entries: ElevenEntry[]): ElevenPlacement => {
  const order = [...cues].sort((a, b) => a.startTime - b.startTime);
  const pieces = new Map<string, Array<{ at: number; text: string }>>();
  const split = new Set<string>();
  const give = (id: string, at: number, text: string) => {
    if (!text) return;
    if (!pieces.has(id)) pieces.set(id, []);
    pieces.get(id)!.push({ at, text });
  };

  for (const entry of entries) {
    const length = Math.max(0.001, entry.end - entry.start);
    const touched = order
      .map((cue) => ({ cue, seconds: overlap(entry.start, entry.end, cue.startTime, cue.endTime) }))
      .filter((hit) => hit.seconds > 0);
    const real = touched.filter((hit) => hit.seconds >= 0.1 || hit.seconds / length >= 0.2);
    const hits = real.length ? real : touched.length ? [touched.reduce((a, b) => (b.seconds > a.seconds ? b : a))] : [];

    if (!hits.length) {
      if (!order.length) continue;
      const mid = (entry.start + entry.end) / 2;
      const nearest = order.reduce((a, b) => {
        const gap = (cue: PlaceCue) => (mid < cue.startTime ? cue.startTime - mid : mid > cue.endTime ? mid - cue.endTime : 0);
        return gap(b) < gap(a) ? b : a;
      });
      give(String(nearest.id), entry.start, entry.text);
      continue;
    }
    if (hits.length === 1) {
      give(String(hits[0].cue.id), entry.start, entry.text);
      continue;
    }
    const parts = splitByWeights(entry.text, hits.map((hit) => hit.seconds));
    hits.forEach((hit, i) => {
      const id = String(hit.cue.id);
      split.add(id);
      give(id, Math.max(entry.start, hit.cue.startTime), parts[i]);
    });
  }

  const lines: Record<string, string> = {};
  const flags: Record<string, ElevenFlag> = {};
  for (const cue of order) {
    const id = String(cue.id);
    const text = (pieces.get(id) ?? [])
      .sort((a, b) => a.at - b.at)
      .map((piece) => piece.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    lines[id] = text;
    if (!text) flags[id] = 'missing';
    else if (split.has(id)) flags[id] = 'split';
  }
  return { lines, flags };
};

/** Credits ElevenLabs Dubbing is thought to take per minute before Dhvani has measured it (the most it charges without a watermark). */
export const DEFAULT_CREDITS_PER_MINUTE = 3000;

/** Rough credits for `seconds` of source, from a measured per-minute rate when there is one. */
export const estimateDubCredits = (seconds: number, perMinute = DEFAULT_CREDITS_PER_MINUTE) =>
  Math.max(0, Math.ceil((Math.max(0, seconds) / 60) * perMinute / 100) * 100);

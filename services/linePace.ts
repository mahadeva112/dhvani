import type { AudioSegment } from '../types';
import { syllablesIn } from './speechTiming.ts';
import { MAX_PAUSE_SECONDS, stripPauses } from '../server/lib/linePauses.js';

/**
 * Match the original's pace and pauses (off unless the user turns it on for a
 * project): each line's pace and the pause after it, measured from the
 * original's timing, no AI. Pace compares how fast the speaker says the line
 * (syllables a second of speech) with how fast they speak in the whole video:
 * clearly slower is Slow, clearly faster is Brisk, the rest Natural. The pause
 * is the silence after the line, before the same speaker goes on.
 *
 * The voice hears them as a pace tag at the line's start ([slow], [fast]) and
 * a pause mark at its end ([pause 0.6s]). They live beside the script, never
 * in it: the script, the subtitles and every export keep the words alone. A
 * line changed by hand is kept by its times, so it is measured again only
 * when its timing changes.
 */

export type LinePace = 'slow' | 'natural' | 'brisk';

/** Under this share of the speaker's usual rate a line is Slow; over BRISK_SHARE, Brisk. */
export const SLOW_SHARE = 0.85;
export const BRISK_SHARE = 1.15;
/** A line shorter than this, in syllables or seconds of speech, is too short to judge: Natural. */
export const MIN_PACE_SYLLABLES = 4;
export const MIN_PACE_SECONDS = 0.8;
/** A silence after the line this long or more is a pause; LONG_PAUSE or more, a long one. */
export const MIN_LINE_PAUSE = 0.3;
export const LONG_PAUSE = 0.8;
/** A gap inside a line this long is a pause, not speech: it does not count toward its rate. */
const INNER_PAUSE = 0.3;
/** Lines a speaker needs before their own usual rate is used; else everyone's together. */
const MIN_SPEAKER_LINES = 3;

/** A change made by hand to a line's pace or pause. */
export interface PaceEdit {
  pace?: LinePace;
  /** Seconds; 0 for no pause. */
  pause?: number;
}

/** Hand changes, by paceLineKey. */
export type PaceEdits = Record<string, PaceEdit>;

/** A line's pace and pause: what is used, what the original measured, and why. */
export interface LinePaceInfo {
  pace: LinePace;
  /** Seconds of pause after the line; 0 for none. */
  pause: number;
  measuredPace: LinePace;
  measuredPause: number;
  /** Syllables a second the speaker said this line at, and their usual rate; null when not measured. */
  rate: number | null;
  usualRate: number | null;
  /** Changed by hand. */
  mine: boolean;
}

/** Hand changes belong to a line's timing: re-timed, it is measured afresh. */
export const paceLineKey = (segment: Pick<AudioSegment, 'startTime' | 'endTime'>) => `${segment.startTime.toFixed(2)}|${segment.endTime.toFixed(2)}`;

const sourceTextOf = (segment: AudioSegment) => String(segment.textSource || segment.originalText || '').trim();
const dubTextOf = (segment: AudioSegment) => String(segment.textTarget || segment.targetText || '').trim();
const speakerKey = (segment: AudioSegment) => segment.speaker || '';
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Seconds the speaker is actually speaking in a line: its words' span without the pauses inside it, else the line's length. */
export const speechSeconds = (segment: AudioSegment): number => {
  const words = (segment.words || []).filter(
    (w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start && w.end > segment.startTime - 0.05 && w.start < segment.endTime + 0.05
  );
  if (words.length < 2) return Math.max(0, segment.endTime - segment.startTime);
  let seconds = words[words.length - 1].end - words[0].start;
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    if (gap >= INNER_PAUSE) seconds -= gap;
  }
  return Math.max(0, seconds);
};

/** How fast the original says a line, in syllables a second of speech; null when the line is too short to tell. */
export const sourceRate = (segment: AudioSegment): number | null => {
  const syllables = sourceTextOf(segment)
    .split(/\s+/)
    .reduce((sum, word) => sum + syllablesIn(word), 0);
  const seconds = speechSeconds(segment);
  if (syllables < MIN_PACE_SYLLABLES || seconds < MIN_PACE_SECONDS) return null;
  return syllables / seconds;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const paceOfShare = (share: number): LinePace => (share < SLOW_SHARE ? 'slow' : share > BRISK_SHARE ? 'brisk' : 'natural');

/**
 * Every line's pace and pause, in the order given (by id). The pause after a
 * line is the silence before the next line in time, when the same speaker
 * says it; a change of speaker is not a pause of this line.
 */
export const measureLines = (segments: AudioSegment[], edits?: PaceEdits | null): Map<string, LinePaceInfo> => {
  const timed = segments.filter((s) => Number.isFinite(s.startTime) && Number.isFinite(s.endTime)).sort((a, b) => a.startTime - b.startTime);
  const rates = new Map(timed.map((s) => [String(s.id), sourceRate(s)]));
  const all = [...rates.values()].filter((r): r is number => r !== null);
  const usualOf = new Map<string, number | null>();
  const usual = (speaker: string) => {
    if (!usualOf.has(speaker)) {
      const own = timed.filter((s) => speakerKey(s) === speaker).map((s) => rates.get(String(s.id))).filter((r): r is number => r != null);
      usualOf.set(speaker, own.length >= MIN_SPEAKER_LINES ? median(own) : all.length >= MIN_SPEAKER_LINES ? median(all) : null);
    }
    return usualOf.get(speaker)!;
  };
  const out = new Map<string, LinePaceInfo>();
  timed.forEach((segment, i) => {
    const rate = rates.get(String(segment.id)) ?? null;
    const usualRate = usual(speakerKey(segment));
    const measuredPace = rate !== null && usualRate ? paceOfShare(rate / usualRate) : 'natural';
    const next = timed[i + 1];
    const gap = next && speakerKey(next) === speakerKey(segment) ? next.startTime - segment.endTime : 0;
    const measuredPause = gap >= MIN_LINE_PAUSE ? Math.min(MAX_PAUSE_SECONDS, round1(gap)) : 0;
    const edit = edits?.[paceLineKey(segment)];
    const pace = edit?.pace ?? measuredPace;
    const pause = edit?.pause !== undefined ? Math.max(0, Math.min(MAX_PAUSE_SECONDS, round1(edit.pause))) : measuredPause;
    out.set(String(segment.id), {
      pace,
      pause,
      measuredPace,
      measuredPause,
      rate: rate === null ? null : round1(rate),
      usualRate: usualRate ? round1(usualRate) : null,
      mine: Boolean(edit && (edit.pace !== undefined || edit.pause !== undefined)),
    });
  });
  return out;
};

/**
 * The edits with one line's change: `edit` replaces what it names; a value
 * equal to the measured one, or null for the whole line, goes back to the original.
 */
export const withPaceEdit = (edits: PaceEdits | null | undefined, segment: AudioSegment, info: LinePaceInfo, edit: PaceEdit | null): PaceEdits => {
  const key = paceLineKey(segment);
  const { [key]: old, ...rest } = edits || {};
  if (!edit) return rest;
  const next: PaceEdit = { ...old, ...edit };
  if (next.pace === info.measuredPace) delete next.pace;
  if (next.pause !== undefined && round1(next.pause) === info.measuredPause) delete next.pause;
  return next.pace === undefined && next.pause === undefined ? rest : { ...rest, [key]: next };
};

/** Only the lines the script still has, by their timing. */
export const keepCurrentEdits = (edits: PaceEdits | null | undefined, segments: AudioSegment[]): PaceEdits => {
  const keys = new Set(segments.map(paceLineKey));
  return Object.fromEntries(Object.entries(edits || {}).filter(([key]) => keys.has(key)));
};

/** Pace parts of a delivery tag, which a line's own pace replaces. */
const PACE_PARTS = new Set(['slow', 'fast', 'normal pace']);
const TAG = /\[([^\]\n]{1,120})\]/g;
const isPauseMark = (inner: string) => /^pause\s+\d/i.test(inner.trim());

/** The tag the voice hears for a pace; none for Natural, which leaves the voice its own pace. */
export const paceTag = (pace: LinePace) => (pace === 'slow' ? 'slow' : pace === 'brisk' ? 'fast' : null);

/**
 * A line as the voice reads it with its pace and pause: the pace joins the
 * line's opening delivery tag ([explaining, calm] → [slow, explaining, calm])
 * or opens the line, any pace that tag had giving way to it; the pause goes
 * at the end. The words are never touched.
 */
export const pacedText = (text: string, pace: LinePace, pause: number, { pauses = true } = {}) => {
  const tag = paceTag(pace);
  // Pace parts of every delivery tag give way to the line's own pace; a tag left empty goes.
  let out = String(text || '').replace(TAG, (whole, inner: string) => {
    if (isPauseMark(inner)) return whole;
    const kept = inner
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part && !PACE_PARTS.has(part.toLowerCase()));
    return kept.length > 0 ? `[${kept.join(', ')}]` : ' ';
  });
  out = out.replace(/[^\S\n]+/g, ' ').trim();
  if (tag) {
    const opening = out.match(/^\[([^\]\n]{1,120})\]/);
    out = opening && !isPauseMark(opening[1]) ? `[${tag}, ${opening[1]}]${out.slice(opening[0].length)}` : `[${tag}] ${out}`;
  }
  if (pauses && pause >= 0.1) out = `${out} [pause ${Math.min(MAX_PAUSE_SECONDS, round1(pause)).toFixed(1)}s]`;
  return out;
};

/**
 * Each cue's voice text with its pace and pause: over its Natural delivery
 * tags (`base`, by id) when there are any, else over the speaker's pauses its
 * translation kept, else its words. Cues with no words are left out.
 */
export const pacedVoiceTexts = (
  segments: AudioSegment[],
  edits: PaceEdits | null | undefined,
  base?: Record<string, string>,
  { pauses = true } = {}
): Record<string, string> => {
  const lines = measureLines(segments, edits);
  const out: Record<string, string> = {};
  for (const segment of segments) {
    const words = dubTextOf(segment);
    const info = lines.get(String(segment.id));
    if (!words || !info) continue;
    const paused = String(segment.pausedTarget || '').trim();
    const from = base?.[String(segment.id)]?.trim() || (paused && stripPauses(paused) === words ? paused : words);
    out[String(segment.id)] = pacedText(from, info.pace, info.pause, { pauses });
  }
  return out;
};

/** A short key for voice texts: a read voiced from other ones is not the same read. */
export const voiceTextsKey = (texts: Record<string, string>) => {
  let h = 0x811c9dc5;
  const all = Object.keys(texts)
    .sort()
    .map((id) => `${id}\u0001${texts[id]}`)
    .join('\u0002');
  for (let i = 0; i < all.length; i++) {
    h ^= all.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
};

/** How many lines are Slow, Brisk and Natural, have a pause, and were changed by hand. */
export const paceCounts = (lines: Iterable<LinePaceInfo>) => {
  const counts = { slow: 0, brisk: 0, natural: 0, pauses: 0, mine: 0 };
  for (const line of lines) {
    counts[line.pace] += 1;
    if (line.pause > 0) counts.pauses += 1;
    if (line.mine) counts.mine += 1;
  }
  return counts;
};

export const PACE_LABEL: Record<LinePace, string> = { slow: 'Slow', natural: 'Natural', brisk: 'Brisk' };

import type { SrtOptions } from './srtService.ts';
import { vlen } from './subtitleCues.ts';

/*
 * Subtitles an AI app asks for (dhvani_app_export_srt): the size it gives is
 * laid over the app's subtitle settings, and the cut file is measured so the
 * AI can check each subtitle keeps to that size before it hands the file on.
 */

/** What the MCP tool sends; every key is optional. */
export interface AiSrtArgs {
  preset?: string;
  maxCharsPerLine?: number;
  maxLinesPerCue?: number;
  maxWordsPerLine?: number;
  maxDurationSeconds?: number;
  frameRate?: number;
  minGapFrames?: number;
  includePunctuation?: boolean;
  format?: 'srt' | 'vtt';
  name?: string;
  folder?: string;
}

export interface AiSrtAsk {
  jobId: string;
  args: AiSrtArgs;
}

/** The preset list and the line-count rule from srtService, passed in so this file stays free of the app's types. */
export interface SrtRules {
  presets: { id: string; options: SrtOptions }[];
  withLineCount: (options: SrtOptions, lines: number) => SrtOptions;
  frameRates: number[];
}

const num = (value: unknown, min: number, max: number): number | undefined => {
  const n = Number(value);
  return value === undefined || value === null || value === '' || !Number.isFinite(n) ? undefined : Math.min(max, Math.max(min, n));
};

/**
 * The settings to cut with: the preset's limits (if one is named) over the
 * current settings, then each size the AI gave. Punctuation, speaker names,
 * frame rate and gap stay as they are unless given, as picking a preset by
 * hand leaves them.
 */
export const aiSrtOptions = (current: SrtOptions, args: AiSrtArgs, rules: SrtRules): SrtOptions => {
  let next: SrtOptions = { ...current };
  if (args.preset) {
    const preset = rules.presets.find((p) => p.id === args.preset);
    if (!preset) throw new Error(`No subtitle preset ${args.preset}. Use one of: ${rules.presets.map((p) => p.id).join(', ')}.`);
    const { maxWordsPerLine, maxLinesPerCue, maxCharsPerLine, maxDurationSeconds, fillLines } = preset.options;
    next = { ...next, maxWordsPerLine, maxLinesPerCue, maxCharsPerLine, maxDurationSeconds, ...(fillLines !== undefined && { fillLines }) };
  }
  const lines = num(args.maxLinesPerCue, 1, 3);
  if (lines !== undefined) next = rules.withLineCount(next, Math.round(lines));
  const chars = num(args.maxCharsPerLine, 10, 60);
  if (chars !== undefined) next.maxCharsPerLine = Math.round(chars);
  const words = num(args.maxWordsPerLine, 1, 20);
  if (words !== undefined) next.maxWordsPerLine = Math.round(words);
  const seconds = num(args.maxDurationSeconds, 1, 10);
  if (seconds !== undefined) next.maxDurationSeconds = Math.round(seconds * 10) / 10;
  if (args.frameRate !== undefined) {
    const fps = Number(args.frameRate);
    if (fps !== 0 && !rules.frameRates.includes(fps)) throw new Error(`Frame rate ${args.frameRate} is not offered; use 0 (off) or one of ${rules.frameRates.join(', ')}.`);
    next.frameRate = fps;
  }
  const gap = num(args.minGapFrames, 0, 10);
  if (gap !== undefined) next.minGapFrames = Math.round(gap);
  if (typeof args.includePunctuation === 'boolean') next.includePunctuation = args.includePunctuation;
  return next;
};

const stamp = (text: string) => {
  const m = /(\d+):(\d{2}):(\d{2})[,.](\d{3})/.exec(text);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : NaN;
};

/**
 * How the cut subtitles measure against the size asked for: the longest line
 * (in letters as they show, so a Hindi conjunct counts once), the most lines,
 * the longest and shortest time on screen, the fastest reading speed, and the
 * subtitles that break the size (at most 50 listed).
 */
export const srtStats = (srt: string, options: Pick<SrtOptions, 'maxCharsPerLine' | 'maxLinesPerCue' | 'maxDurationSeconds'>) => {
  const blocks = srt.replace(/\r/g, '').split(/\n{2,}/).map((b) => b.split('\n').filter(Boolean)).filter((b) => b.length >= 2);
  let longestLine = 0;
  let mostLines = 0;
  let longestSeconds = 0;
  let shortestSeconds = Infinity;
  let fastestCps = 0;
  const tooLong: { cue: number; why: string; text: string }[] = [];
  blocks.forEach((block, i) => {
    const timeAt = block.findIndex((line) => line.includes('-->'));
    if (timeAt < 0) return;
    const [from, to] = block[timeAt].split('-->');
    const seconds = Math.max(0, stamp(to) - stamp(from));
    const text = block.slice(timeAt + 1);
    const widths = text.map(vlen);
    const widest = Math.max(0, ...widths);
    const letters = widths.reduce((a, b) => a + b, 0);
    longestLine = Math.max(longestLine, widest);
    mostLines = Math.max(mostLines, text.length);
    if (Number.isFinite(seconds)) {
      longestSeconds = Math.max(longestSeconds, seconds);
      shortestSeconds = Math.min(shortestSeconds, seconds);
      if (seconds > 0) fastestCps = Math.max(fastestCps, letters / seconds);
    }
    const why = [
      widest > options.maxCharsPerLine && `${widest} letters on a line (most ${options.maxCharsPerLine})`,
      text.length > options.maxLinesPerCue && `${text.length} lines (most ${options.maxLinesPerCue})`,
      seconds > options.maxDurationSeconds + 0.05 && `${seconds.toFixed(2)} s on screen (most ${options.maxDurationSeconds})`,
    ].filter(Boolean) as string[];
    if (why.length && tooLong.length < 50) tooLong.push({ cue: i + 1, why: why.join('; '), text: text.join(' / ') });
  });
  return {
    cues: blocks.length,
    longestLine,
    mostLines,
    longestSeconds: Math.round(longestSeconds * 100) / 100,
    shortestSeconds: Number.isFinite(shortestSeconds) ? Math.round(shortestSeconds * 100) / 100 : 0,
    fastestCharsPerSecond: Math.round(fastestCps * 10) / 10,
    tooLong,
  };
};

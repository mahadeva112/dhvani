import type { AudioSegment } from '../types.ts';

/**
 * Dub only part of the video, as ElevenLabs Dubbing Studio offers it: the
 * project has a stretch picked (old Simple Mode projects), and only the lines said in it are
 * translated and voiced; the transcript outside it is kept, untranslated,
 * so nothing is lost. The downloads (MP4, audio, subtitles) are cut to the
 * stretch, its edges moved out to the lines it holds so no line is cut off.
 */

export interface DubPart {
  start: number;
  end: number;
}

/** The shortest part that can be picked, seconds. */
export const MIN_PART = 1;

/** A cue is in the part when most of it is: its middle inside. */
export const inPart = (cue: Pick<AudioSegment, 'startTime' | 'endTime'>, part: DubPart) => {
  const middle = (cue.startTime + cue.endTime) / 2;
  return middle >= part.start && middle < part.end;
};

/** The cues said in `part`; every cue without one. */
export const cuesInPart = <T extends Pick<AudioSegment, 'startTime' | 'endTime'>>(cues: T[], part: DubPart | null | undefined): T[] =>
  part ? cues.filter((cue) => inPart(cue, part)) : cues;

/** `part` held inside a video `length` seconds long, at least MIN_PART, rounded to the millisecond; null when it is the whole video. */
export const clampPart = (part: Partial<DubPart> | null | undefined, length: number): DubPart | null => {
  if (!part || !(length > 0)) return null;
  const ms = (n: number) => Math.round(n * 1000) / 1000;
  const start = ms(Math.min(Math.max(0, Number(part.start) || 0), Math.max(0, length - MIN_PART)));
  const end = ms(Math.min(length, Math.max(start + MIN_PART, Number.isFinite(Number(part.end)) ? Number(part.end) : length)));
  return start <= 0.001 && end >= length - 0.001 ? null : { start, end };
};

/** The stretch the downloads are cut to: `part` widened to hold all of every cue in it. */
export const partSpan = (cues: Pick<AudioSegment, 'startTime' | 'endTime'>[], part: DubPart): DubPart => {
  const held = cuesInPart(cues, part);
  return {
    start: Math.min(part.start, ...held.map((cue) => cue.startTime)),
    end: Math.max(part.end, ...held.map((cue) => cue.endTime)),
  };
};

/** Cues moved onto the part's own clock (0 at its start), those outside it left out: for subtitles of the cut video. */
export const shiftToPart = (cues: AudioSegment[], span: DubPart): AudioSegment[] =>
  cues
    .filter((cue) => cue.endTime > span.start && cue.startTime < span.end)
    .map((cue) => {
      const startTime = Math.max(0, cue.startTime - span.start);
      const endTime = Math.min(span.end, cue.endTime) - span.start;
      return { ...cue, startTime, endTime, duration: endTime - startTime };
    });

/** "m:ss" for a time in seconds. */
export const partClock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** A time typed as "m:ss", "h:mm:ss" or seconds; null when it is not one. */
export const parseClock = (text: string): number | null => {
  const t = text.trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((sum, p) => sum * 60 + Number(p), 0);
};

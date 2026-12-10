import type { AudioSegment } from '../types';
import type { DubProgress } from './elevenLabsService';

/**
 * How far a one-take read has got, 0–1.
 *
 * The backend counts characters only when a whole passage is back, and a short
 * script is one passage: counted that way the bar sat at 0% for the whole read
 * and only jumped at the end. Audio streams in all the while, so the seconds
 * generated so far, against how long the original takes to say the same lines,
 * move the bar from the first second. That guess stops short of the end
 * (`SECONDS_CAP`) because the dub may run longer than the original; the
 * character count, exact once passages finish, wins whenever it is further.
 */
const SECONDS_CAP = 0.95;

/** Seconds the original speaks for these lines: about how long their read will be. */
export const spokenSeconds = (segments: AudioSegment[]): number =>
  segments.reduce((sum, segment) => {
    const text = String(segment.textTarget || segment.targetText || '').trim();
    return text ? sum + Math.max(0, segment.endTime - segment.startTime) : sum;
  }, 0);

export const readShare = (progress: Pick<DubProgress, 'totalChars' | 'charsDone' | 'secondsGenerated'>, expectedSeconds: number): number => {
  const byChars = progress.totalChars > 0 ? Math.min(1, progress.charsDone / progress.totalChars) : 0;
  const bySeconds = expectedSeconds > 0 ? Math.min(SECONDS_CAP, (progress.secondsGenerated || 0) / expectedSeconds) : 0;
  return Math.max(byChars, bySeconds);
};

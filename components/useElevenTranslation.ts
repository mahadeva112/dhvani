import { useCallback, useEffect, useRef } from 'react';
import type { AudioSegment, BatchJob, ElevenTranslation } from '../types';
import {
  creditsUsedNow,
  deleteElevenTranslate,
  getElevenTranslate,
  startElevenTranslate,
} from '../services/elevenLabsService';
import { DEFAULT_CREDITS_PER_MINUTE, estimateDubCredits, parseSrt, placeElevenLines, type ElevenPlacement } from '../services/elevenTranslation';
import { recordReviewStep } from '../services/reviewHistory';
import { isStreamedAudio } from '../services/waveform';
import { syncPendingAfter } from '../services/syncPending';

/** How often a running ElevenLabs dub is asked about. */
const POLL_MS = 5000;
/** Polls that may fail in a row (network, a restart) before the dub is given up on here. */
const MAX_POLL_FAILURES = 8;
/** The per-minute credits measured on the last ElevenLabs translation, for the next estimate. */
const RATE_KEY = 'dhvani.elevenTranslateCreditsPerMinute';

export const elevenCreditsPerMinute = (): number => {
  try {
    const value = Number(localStorage.getItem(RATE_KEY));
    return value > 0 ? value : DEFAULT_CREDITS_PER_MINUTE;
  } catch {
    return DEFAULT_CREDITS_PER_MINUTE;
  }
};
/** True once a real ElevenLabs translation was measured on this computer. */
export const elevenRateMeasured = (): boolean => {
  try {
    return Number(localStorage.getItem(RATE_KEY)) > 0;
  } catch {
    return false;
  }
};

/** Seconds of a project's source. */
export const sourceSecondsOf = (job: BatchJob): number =>
  job.audioBuffer?.duration ?? job.audioMetadata?.duration ?? job.segments.reduce((end, s) => Math.max(end, s.endTime), 0);

export const elevenEstimate = (job: BatchJob) => estimateDubCredits(sourceSecondsOf(job), elevenCreditsPerMinute());

const textOf = (seg: AudioSegment) => seg.textTarget || seg.targetText || '';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });

/**
 * ElevenLabs' translation for Pro and Simple: starts one ElevenLabs dub,
 * waits for it (also after a reload, by its id: it is never paid for twice),
 * places its lines on the cues and, for 'apply', writes them into the script.
 * For 'compare', the lines are only kept for the Compare window.
 */
export function useElevenTranslation({
  jobs,
  updateJob,
  updateJobWith,
  apiKey,
  applyLines,
  onError,
  onDone,
}: {
  jobs: BatchJob[];
  updateJob: (id: string, patch: Partial<BatchJob>) => void;
  updateJobWith: (id: string, change: (job: BatchJob) => Partial<BatchJob>, step?: { label?: string }) => void;
  apiKey: string;
  /** The job's fields once ElevenLabs' lines become its script (a fresh translation). */
  applyLines: (job: BatchJob, placement: ElevenPlacement, srt: string) => Partial<BatchJob>;
  onError: (error: unknown, jobId: string) => void;
  /** Told when a dub's lines arrive. */
  onDone?: (jobId: string, run: ElevenTranslation) => void;
}) {
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  /** Work this page runs, by project: its sending or polling. */
  const running = useRef(new Map<string, AbortController>());
  const keyRef = useRef(apiKey);
  keyRef.current = apiKey;
  const applyRef = useRef(applyLines);
  applyRef.current = applyLines;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const errorRef = useRef(onError);
  errorRef.current = onError;

  /** Writes to the project's run only while it is still this dub. */
  const patchRun = useCallback(
    (jobId: string, dubbingId: string | undefined, change: (run: ElevenTranslation, job: BatchJob) => Partial<BatchJob>) =>
      updateJobWith(jobId, (job) => {
        const run = job.elevenTranslation;
        if (!run || run.dubbingId !== dubbingId) return {};
        return change(run, job);
      }),
    [updateJobWith]
  );

  const finish = useCallback(
    async (jobId: string, run: ElevenTranslation, srt: string) => {
      const job = jobsRef.current.find((j) => j.id === jobId);
      if (!job) return;
      const placement = placeElevenLines(job.segments, parseSrt(srt));
      const after = await creditsUsedNow(keyRef.current).catch(() => null);
      const used = run.creditsBefore != null && after && after.used >= run.creditsBefore ? after.used - run.creditsBefore : null;
      if (used && run.seconds > 0) {
        try {
          localStorage.setItem(RATE_KEY, String(Math.round(used / (run.seconds / 60))));
        } catch {
          /* the estimate stays the default */
        }
      }
      const done: ElevenTranslation = { ...run, status: 'done', lines: placement.lines, flags: placement.flags, creditsUsed: used, error: null };
      patchRun(jobId, run.dubbingId, (current, now) => {
        const next = { ...current, ...done };
        if (next.use === 'apply' && !next.applied) return { ...applyRef.current(now, placement, srt), elevenTranslation: { ...next, applied: true } };
        return { elevenTranslation: next };
      });
      doneRef.current?.(jobId, done);
    },
    [patchRun]
  );

  const poll = useCallback(
    (jobId: string, run: ElevenTranslation) => {
      if (!run.dubbingId || running.current.has(jobId)) return;
      const controller = new AbortController();
      running.current.set(jobId, controller);
      const { signal } = controller;
      void (async () => {
        let failures = 0;
        try {
          while (!signal.aborted) {
            try {
              const state = await getElevenTranslate(run.dubbingId!, run.targetCode || '', keyRef.current, signal);
              failures = 0;
              if (signal.aborted) return;
              if (state.status === 'failed') {
                patchRun(jobId, run.dubbingId, (current) => ({ elevenTranslation: { ...current, status: 'failed', error: state.error || 'ElevenLabs could not dub this file.' } }));
                return;
              }
              if (state.status === 'dubbed' && state.srt) {
                await finish(jobId, run, state.srt);
                return;
              }
            } catch (error) {
              if (signal.aborted) return;
              failures += 1;
              // Gone from ElevenLabs (deleted there): waiting longer cannot bring it back.
              const gone = (error as { status?: number })?.status === 404;
              if (gone || failures >= MAX_POLL_FAILURES) {
                const message = error instanceof Error ? error.message : String(error);
                patchRun(jobId, run.dubbingId, (current) => ({
                  elevenTranslation: {
                    ...current,
                    status: 'failed',
                    error: gone
                      ? 'This dub is no longer in your ElevenLabs account, so its translation cannot be read.'
                      : `Could not reach ElevenLabs to see how the dub is going (${message}). It may still finish in your ElevenLabs Dubbing list.`,
                  },
                }));
                return;
              }
            }
            await sleep(POLL_MS, signal);
          }
        } finally {
          if (running.current.get(jobId) === controller) running.current.delete(jobId);
        }
      })();
    },
    [finish, patchRun]
  );

  /** Sends the project's source to ElevenLabs Dubbing. Only on the user's click, after they saw the cost. */
  const start = useCallback(
    async (job: BatchJob, use: ElevenTranslation['use']) => {
      if (running.current.has(job.id)) return;
      // ElevenLabs' lines for these same cues are already here: used again, never paid for twice.
      const kept = job.elevenTranslation;
      if (kept?.status === 'done' && kept.lines && kept.targetLanguage === job.language && kept.cueCount === job.segments.length) {
        const again: ElevenTranslation = { ...kept, use };
        if (use === 'apply')
          updateJobWith(job.id, (now) => ({
            ...applyRef.current(now, { lines: kept.lines!, flags: kept.flags || {} }, now.translatedSrt || ''),
            elevenTranslation: { ...again, applied: true },
          }));
        else {
          updateJob(job.id, { elevenTranslation: again });
          doneRef.current?.(job.id, again);
        }
        return;
      }
      const controller = new AbortController();
      running.current.set(job.id, controller);
      const targetLanguage = job.language;
      const run: ElevenTranslation = {
        status: 'sending',
        use,
        targetLanguage,
        startedAt: Date.now(),
        seconds: sourceSecondsOf(job),
        cueCount: job.segments.length,
      };
      updateJob(job.id, { elevenTranslation: run });
      let started: ElevenTranslation | null = null;
      try {
        const before = await creditsUsedNow(keyRef.current).catch(() => null);
        const answer = await startElevenTranslate(job.file, {
          sourceLanguage: job.detectedLanguage || job.sourceLanguage || '',
          targetLanguage,
          apiKey: keyRef.current,
          signal: controller.signal,
          // A big video's sound the server already keeps: not uploaded again.
          originalId: isStreamedAudio(job.audioBuffer) ? job.audioBuffer.serverOriginal : undefined,
        });
        started = {
          ...run,
          status: 'dubbing',
          dubbingId: answer.dubbingId,
          targetCode: answer.targetCode,
          expectedSeconds: answer.expectedSeconds,
          creditsBefore: before?.used ?? null,
        };
        updateJobWith(job.id, (now) => (now.elevenTranslation?.startedAt === run.startedAt ? { elevenTranslation: started } : {}));
      } catch (error) {
        if (controller.signal.aborted) return;
        updateJobWith(job.id, (now) =>
          now.elevenTranslation?.startedAt === run.startedAt
            ? { elevenTranslation: { ...run, status: 'failed', error: error instanceof Error ? error.message : String(error) } }
            : {}
        );
        errorRef.current(error, job.id);
        return;
      } finally {
        if (running.current.get(job.id) === controller) running.current.delete(job.id);
      }
      if (started) poll(job.id, started);
    },
    [poll, updateJob, updateJobWith]
  );

  /** Stops waiting and removes the dub from the user's ElevenLabs list. Credits it already took may not come back. */
  const cancel = useCallback(
    (jobId: string) => {
      running.current.get(jobId)?.abort();
      running.current.delete(jobId);
      const run = jobsRef.current.find((j) => j.id === jobId)?.elevenTranslation;
      if (run?.dubbingId && run.status === 'dubbing') void deleteElevenTranslate(run.dubbingId, keyRef.current).catch(() => {});
      updateJob(jobId, { elevenTranslation: null });
    },
    [updateJob]
  );

  // After a reload: a dub this page did not start is waited for again (never sent again).
  // One the page lost while sending has no id to come back for.
  useEffect(() => {
    for (const job of jobs) {
      const run = job.elevenTranslation;
      if (!run || running.current.has(job.id)) continue;
      if (run.status === 'dubbing' && run.dubbingId) poll(job.id, run);
      else if (run.status === 'sending')
        updateJob(job.id, {
          elevenTranslation: {
            ...run,
            status: 'failed',
            error: 'The page closed while the sound was being sent. If it reached ElevenLabs, the dub is in your ElevenLabs Dubbing list.',
          },
        });
    }
  }, [jobs, poll, updateJob]);

  useEffect(() => () => running.current.forEach((controller) => controller.abort()), []);

  /**
   * Compare: puts the ElevenLabs line (eleven) or the line it replaced (dhvani)
   * on these cues, as one Undo step. A cue whose text the user changed by hand
   * since keeps it when going back.
   */
  const pick = useCallback(
    (jobId: string, cueIds: string[], which: 'eleven' | 'dhvani') =>
      updateJobWith(jobId, (job) => {
        const run = job.elevenTranslation;
        if (!run?.lines) return {};
        const ids = new Set(cueIds);
        const picked = { ...(run.picked || {}) };
        let changed = false;
        const next = job.segments.map((seg) => {
          const id = String(seg.id);
          if (!ids.has(id)) return seg;
          const line = run.lines?.[id] || '';
          const now = textOf(seg);
          if (which === 'eleven') {
            if (!line || now === line) return seg;
            picked[id] = { text: now, paused: seg.pausedTarget };
            changed = true;
            return { ...seg, textTarget: line, targetText: line, pausedTarget: undefined };
          }
          const back = picked[id];
          if (!back || now !== line) return seg;
          delete picked[id];
          changed = true;
          return { ...seg, textTarget: back.text, targetText: back.text, pausedTarget: back.paused };
        });
        if (!changed) return {};
        const label = which === 'eleven'
          ? cueIds.length > 1 ? "Use ElevenLabs' lines" : "Use ElevenLabs' line"
          : cueIds.length > 1 ? "Use Dhvani's lines" : "Use Dhvani's line";
        const step = recordReviewStep(job.reviewHistory, job.segments, next, { label });
        return {
          segments: step.segments,
          reviewHistory: step.history,
          script: step.segments.map(textOf).filter(Boolean).join(' '),
          ...syncPendingAfter(job, step.segments),
          elevenTranslation: { ...run, picked },
        };
      }),
    [updateJobWith]
  );

  return { start, cancel, pick, isRunning: (jobId: string) => running.current.has(jobId) };
}

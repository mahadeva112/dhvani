import React, { useEffect, useRef } from 'react';
import { makeStills, type StillParts } from '../services/videoStills';
import { stillTimes, type StillSide } from '../services/videoStillPlan';

/** Frames an AI app asked for (dhvani_app_frames). */
export interface FramesAsk {
  requestId: string;
  jobId: string;
  times: unknown;
  side: StillSide;
}

/** Shorter than the AI app's call waits, so it hears why. */
const LIMIT_MS = 110_000;

/** Makes them once the page has the video's size, and shows nothing: the user works on. */
export const AiFrames: React.FC<StillParts & { ask: FramesAsk; onDone: (outcome: { result?: unknown; error?: string }) => void }> = ({ ask, onDone, ...parts }) => {
  const started = useRef(false);
  const ready = Boolean(parts.videoSize);
  const latest = useRef({ parts, onDone });
  latest.current = { parts, onDone };
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const abort = new AbortController();
    controller.current = abort;
    const timer = window.setTimeout(() => abort.abort(new Error('The frames took too long. Ask for fewer at once; the video is with the picture maker now, so the next call is quicker.')), LIMIT_MS);
    const { parts: now } = latest.current;
    void (async () => makeStills(now, stillTimes(ask.times, now.length), ask.side, abort.signal))()
      .then(
        (result) => latest.current.onDone({ result }),
        (err) => {
          const why = abort.signal.aborted ? abort.signal.reason : err;
          latest.current.onDone({ error: why instanceof Error ? why.message : String(why) });
        }
      )
      .finally(() => window.clearTimeout(timer));
  }, [ready, ask]);
  return null;
};

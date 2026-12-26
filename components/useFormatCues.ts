import { useEffect, useRef } from 'react';
import type { BatchJob } from '../types';
import { cuesAfter } from '../services/formats';
import { cuesNow, putCues } from '../services/formatStore';
import { SRT_OPTIONS_EVENT } from './useAppMemory';

/**
 * A format's words a line are the app's caption limits, not the project's:
 * they follow the format on the open project, by whatever way it came or went
 * (its page, an AI app, Undo). Opening another project changes nothing.
 */
export const useFormatCues = (job: BatchJob | null) => {
  const seen = useRef({ id: job?.id, format: job?.videoFormat });
  useEffect(() => {
    const was = seen.current;
    seen.current = { id: job?.id, format: job?.videoFormat };
    if (!job || was.id !== job.id || was.format === job.videoFormat) return;
    const cues = cuesAfter(was.format, job.videoFormat, cuesNow());
    if (!cues) return;
    putCues(cues);
    window.dispatchEvent(new Event(SRT_OPTIONS_EVENT));
  }, [job?.id, job?.videoFormat]);
};

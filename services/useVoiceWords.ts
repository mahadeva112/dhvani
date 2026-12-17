import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioSegment, WordTimestamp } from '../types';
import { apiUpload } from './apiClient';
import type { SyncBank, SyncEdits } from './syncEditModel';
import {
  batchesOf,
  keptStore,
  lineCuesOf,
  missingLines,
  requestCues,
  takesWav,
  wordsByLine,
  wordsOnTimeline,
  type VoiceWord,
  type VoiceWordStore,
} from './voiceWords';

/** Quiet time after a change before new takes are lined up, so a run of retakes goes in one request. */
const SETTLE_MS = 1500;

/**
 * Lines that could not be lined up with their words this session (the dub
 * says something else): not asked again until the app starts again.
 */
const refused = new Set<string>();

export type VoiceWordsStatus = 'idle' | 'timing' | 'done' | 'failed';

/**
 * The dub's words where they are heard on the timeline, by cue id
 * (services/voiceWords.ts). Takes whose words are not known yet are lined up
 * in the background, a few minutes of audio a request, and kept with the
 * project through `onStore`, so each take is lined up once.
 */
export const useVoiceWords = ({
  projectId,
  bank,
  bankBlob,
  units,
  segments,
  edits,
  store,
  onStore,
  enabled,
  apiKey,
}: {
  projectId: string | null | undefined;
  bank: SyncBank | null | undefined;
  bankBlob: Blob | null | undefined;
  units: { key: string; cueIds: (string | number)[] }[] | null | undefined;
  segments: AudioSegment[];
  edits: SyncEdits | null | undefined;
  store: VoiceWordStore | null | undefined;
  /** Saves the words found, with what is kept already. */
  onStore: (next: VoiceWordStore) => void;
  enabled: boolean;
  apiKey?: string;
}) => {
  const list = useMemo(() => (bank && units ? lineCuesOf(bank, units, segments) : []), [bank, units, segments]);
  const [attempt, setAttempt] = useState(0);
  const unknown = useMemo(() => missingLines(list, store), [list, store]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const missing = useMemo(() => unknown.filter((item) => !refused.has(item.key)), [unknown, attempt]);
  const words = useMemo(() => (bank ? wordsOnTimeline(list, store, edits, bank.sampleRate) : new Map<string, (VoiceWord | null)[]>()), [list, store, edits, bank]);
  const [status, setStatus] = useState<VoiceWordsStatus>('idle');

  const latest = useRef({ store, onStore, list, projectId });
  latest.current = { store, onStore, list, projectId };
  const missingKey = missing.map((item) => item.key).join('|');

  useEffect(() => {
    if (!enabled || !bank || !bankBlob || missing.length === 0) {
      setStatus((s) => (s === 'timing' ? 'idle' : s));
      return;
    }
    const controller = new AbortController();
    const forProject = projectId;
    const timer = setTimeout(async () => {
      setStatus('timing');
      let failed = false;
      for (const batch of batchesOf(missing, bank.sampleRate)) {
        if (controller.signal.aborted) return;
        try {
          const { wav, offsets } = await takesWav(bankBlob, bank, batch);
          const form = new FormData();
          form.append('file', wav, 'takes.wav');
          form.append('cues', JSON.stringify(requestCues(batch)));
          const answer = await apiUpload<{ cues: { id: string; words: WordTimestamp[] }[] }>('/subtitles/dub-timing', form, {
            signal: controller.signal,
            keys: apiKey ? { elevenLabsKey: apiKey } : undefined,
          });
          if (controller.signal.aborted || latest.current.projectId !== forProject) return;
          const now = latest.current;
          now.onStore(keptStore({ ...(now.store || {}), ...wordsByLine(batch, offsets, answer.cues) }, now.list));
        } catch (err) {
          if (controller.signal.aborted) return;
          failed = true;
          // A take that does not say its words is not asked again; a network or key error may pass.
          if ((err as { code?: string })?.code === 'dub_alignment_failed') batch.forEach((item) => refused.add(item.key));
          console.warn('Captions keep their estimated times for these lines:', err);
        }
      }
      if (!controller.signal.aborted) setStatus(failed ? 'failed' : 'done');
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `missingKey` stands for `missing`; the blob and bank go with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, missingKey, bankBlob, projectId, attempt]);

  /** Asks again for lines that could not be lined up. */
  const retry = useCallback(() => {
    for (const item of latest.current.list) refused.delete(item.key);
    setAttempt((n) => n + 1);
  }, []);

  const shown: VoiceWordsStatus = missing.length > 0 && enabled ? (status === 'failed' ? 'failed' : 'timing') : status === 'timing' ? 'done' : status;
  return { words, retry, status: shown, missing: missing.length };
};

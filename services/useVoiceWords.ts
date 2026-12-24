import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AudioSegment, WordTimestamp } from '../types';
import { apiUpload } from './apiClient';
import type { SyncBank, SyncEdits } from './syncEditModel';
import type { SyncTakes } from './syncTakes';
import type { SyncUnitReport } from './syncService';
import { withTakeWords } from './lineVoice';
import {
  batchesOf,
  copyCuesOf,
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
  takes,
  store,
  onStore,
  enabled,
  apiKey,
}: {
  projectId: string | null | undefined;
  bank: SyncBank | null | undefined;
  bankBlob: Blob | null | undefined;
  units: SyncUnitReport[] | null | undefined;
  segments: AudioSegment[];
  edits: SyncEdits | null | undefined;
  /** Every line's takes: a copy retaken on its own is told by its take. */
  takes?: SyncTakes | null;
  store: VoiceWordStore | null | undefined;
  /** Saves the words found, with what is kept already. */
  onStore: (next: VoiceWordStore) => void;
  enabled: boolean;
  apiKey?: string;
}) => {
  const lines = useMemo(() => (bank && units ? lineCuesOf(bank, units, segments) : []), [bank, units, segments]);
  /** What is lined up: the lines, and the copies that alone say some of a line's words. */
  const list = useMemo(() => (bank ? [...lines, ...copyCuesOf(lines, store, edits, bank.sampleRate, takes)] : lines), [bank, lines, store, edits, takes]);
  const [attempt, setAttempt] = useState(0);
  /** Set by Retry: lines with a cue that got no words, asked once more (each key leaves once its request is answered). */
  const [again, setAgain] = useState<ReadonlySet<string>>(() => new Set());
  const unknown = useMemo(() => {
    const out = missingLines(list, store);
    if (again.size === 0) return out;
    const keys = new Set(out.map((item) => item.key));
    return [...out, ...list.filter((item) => !keys.has(item.key) && again.has(item.key))];
  }, [list, store, again]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const missing = useMemo(() => unknown.filter((item) => !refused.has(item.key)), [unknown, attempt]);
  // A new take not lined up yet is timed by the words it came with: its captions are on the voice from the start.
  const words = useMemo(
    () => (bank ? wordsOnTimeline(lines, withTakeWords(store, lines, units, takes, bank.sampleRate), edits, bank.sampleRate, takes) : new Map<string, (VoiceWord | null)[]>()),
    [lines, store, edits, bank, takes, units]
  );
  const [status, setStatus] = useState<VoiceWordsStatus>('idle');
  /** Why the last lining up failed, as the server or ElevenLabs said it (a key without credits, no network…). */
  const [error, setError] = useState<string | null>(null);

  /** Whose words are kept: every line's and every copy's, needed now or not, so Undo never lines one up twice. */
  const keep = useMemo(() => (bank ? [...lines, ...copyCuesOf(lines, store, edits, bank.sampleRate, takes, { needed: false })] : lines), [bank, lines, store, edits, takes]);
  const latest = useRef({ store, onStore, list, keep, projectId });
  latest.current = { store, onStore, list, keep, projectId };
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
      setError(null);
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
          now.onStore(keptStore({ ...(now.store || {}), ...wordsByLine(batch, offsets, answer.cues) }, now.keep));
        } catch (err) {
          if (controller.signal.aborted) return;
          failed = true;
          setError(String((err as { message?: string })?.message || 'The dub could not be timed.'));
          // A take that does not say its words is not asked again; a network or key error may pass.
          if ((err as { code?: string })?.code === 'dub_alignment_failed') batch.forEach((item) => refused.add(item.key));
          console.warn('Captions keep their estimated times for these lines:', err);
        }
        // Asked once after Retry: a line that still can't be matched is not asked again in a loop.
        if (!controller.signal.aborted) {
          setAgain((keys) => (batch.some((item) => keys.has(item.key)) ? new Set([...keys].filter((key) => !batch.some((item) => item.key === key))) : keys));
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
    const { list: lines, store: kept } = latest.current;
    for (const item of lines) refused.delete(item.key);
    setAgain(new Set(lines.filter((item) => kept?.[item.key]?.some((words) => words.length === 0)).map((item) => item.key)));
    setAttempt((n) => n + 1);
  }, []);

  const shown: VoiceWordsStatus = missing.length > 0 && enabled ? (status === 'failed' ? 'failed' : 'timing') : status === 'timing' ? 'done' : status;
  return { words, retry, status: shown, missing: missing.length, error: shown === 'failed' ? error : null };
};

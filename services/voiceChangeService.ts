import { apiGetAudio, apiJson, apiPutBlob, DhvaniApiError } from './apiClient.ts';
import { sendBankAgain } from './bankUpload.ts';
import { partsOf, type SyncBank, type SyncBankLine, type SyncEdits } from './syncEditModel.ts';
import { appendManyToBank, knownWords, sayWords, takesOf, wavHeader, type SyncTake, type SyncTakes } from './syncTakes.ts';
import { takeBefore, takeToChange, type ChangedVoice } from './changedVoices.ts';
import { takeSamples } from './autoRetake.ts';
import { sentLength } from '../server/lib/voiceChange.js';
import { applyVoiceEffect, type VoiceEffect } from './voiceEffects.ts';

export * from './changedVoices.ts';
import type { SyncReport } from './syncService';
import type { ElevenLabsVoiceSettings } from './elevenLabsService';

/**
 * Voice change line by line (server/lib/voiceChange.js): each synced line put
 * through the voice changer on its own, fitted back to its old length, and
 * put in the bank as a take of that line. Every edit of a line names samples
 * inside it, so a line that keeps its length keeps its place, trims, splits
 * and fades exactly; the old voice stays in the line's takes. An effect goes
 * on a line the same way, made on this computer.
 */

/** A line whose new take was off by more than this share is flagged (as the server's FLAG_SHARE). */
export const VOICE_CHANGE_FLAG_SHARE = 0.05;

/** Lines changed at once; ElevenLabs limits how many requests a plan runs together. */
const CONCURRENCY = 2;
/** Changed lines go into the dub this often while a run goes on, so little is lost if the app is closed in the middle. */
const COMMIT_MS = 45_000;
/** A line ElevenLabs was too busy for is tried again after these waits. */
const RETRY_MS = [3000, 10_000];
/** So many lines failing one after another is no accident: the run stops. */
const FAILS_IN_A_ROW = 3;

/** ElevenLabs' voice changer models, newest first. */
export const VOICE_CHANGER_MODELS = [
  { id: 'eleven_voice_changer_v2', label: 'Voice Changer v2', hint: 'Newest' },
  { id: 'eleven_multilingual_sts_v2', label: 'Voice Changer v1', hint: 'Older' },
] as const;
/** Whether a model has the Accent and Melody controls. */
export const hasControls = (modelId: string) => modelId.startsWith('eleven_voice_changer_v2');

/** What voice changing costs: ElevenLabs bills by the minute of sound, the same for both models. */
const CREDITS_PER_MINUTE = 1000;
export const voiceChangeCredits = (seconds: number) => Math.ceil((seconds / 60) * CREDITS_PER_MINUTE);

/** One line of the dub as the voice changer lists it. */
export interface VoiceLine {
  key: string;
  /** As everywhere else in the app: its place among all lines. */
  number: number;
  speaker: string;
  /** Seconds on the timeline where it is now. */
  start: number;
  /** Seconds of sound the voice changer takes and gives back. */
  seconds: number;
  /** Seconds sent to it, and paid for: a very short line goes with some of the speech around it. */
  sent: number;
  text: string;
  /** The voice it was changed into, when it was. */
  voice?: { id?: string; name: string };
  effect?: string;
  check?: { change?: number; missing?: [number, number]; word?: string };
  /** The take before the change, and the one in the dub, when they differ. */
  before: SyncTake;
  after: SyncTake | null;
}

/** Each line's neighbours: what the same speaker says before and after it, sent along with a very short line. */
const neighboursOf = (bank: SyncBank, report: SyncReport) => {
  const units = new Set(report.units.map((u) => u.key));
  const last = new Map<string, SyncBankLine>();
  const near = new Map<string, { before?: SyncBankLine; after?: SyncBankLine }>();
  for (const line of bank.lines) {
    if (line.original || !(line.length > 0)) continue;
    const before = last.get(line.speaker);
    near.set(line.key, before && units.has(before.key) ? { before } : {});
    if (before && units.has(line.key)) near.get(before.key)!.after = line;
    last.set(line.speaker, line);
  }
  return near;
};

/** The lines the voice changer can change: every one heard in the dub, where Audio edit has it now. */
export const voiceLines = (bank: SyncBank, edits: SyncEdits | null | undefined, takes: SyncTakes | null | undefined, report: SyncReport): VoiceLine[] => {
  const near = neighboursOf(bank, report);
  return bank.lines.flatMap((line) => {
    const unit = report.units.find((u) => u.key === line.key);
    if (line.original || !unit || unit.silent || !(line.length > 0)) return [];
    const parts = partsOf(edits, line, bank.sampleRate).filter((part) => !part.muted);
    if (parts.length === 0) return [];
    const kept = takesOf(takes, line, unit, bank.sampleRate);
    const playing = kept.takes.find((t) => t.id === kept.active) ?? kept.takes[0];
    const before = takeBefore(kept.takes, playing);
    const missing = playing.check?.missing;
    return [
      {
        key: line.key,
        number: unit.index + 1,
        speaker: line.speaker,
        start: Math.min(...parts.map((p) => p.start)),
        seconds: line.length / bank.sampleRate,
        sent: sentLength(line.length, { before: near.get(line.key)?.before?.length, after: near.get(line.key)?.after?.length }, bank.sampleRate) / bank.sampleRate,
        text: playing.text || unit.text,
        ...((playing.voiceId || playing.voice) && { voice: { id: playing.voiceId, name: playing.voice || 'Another voice' } }),
        ...(playing.effect && { effect: playing.effect }),
        ...(playing.check && { check: { ...playing.check, ...(missing && { word: wordAt(before ?? playing, unit, bank.sampleRate, missing) }) } }),
        before: before ?? playing,
        after: before ? playing : null,
      },
    ];
  });
};

/** The word a take says at `[start, end]` seconds, when its words are timed: the one most of the stretch falls on. */
const wordAt = (take: SyncTake, unit: SyncReport['units'][number], sampleRate: number, [start, end]: [number, number]) => {
  const times = knownWords(take, unit, sampleRate);
  const words = sayWords(take.text);
  if (!times || times.length !== words.length) return undefined;
  let best = -1;
  let most = 0;
  times.forEach((time, n) => {
    const shared = Math.min(end, time.end) - Math.max(start, time.start);
    if (shared > most) {
      most = shared;
      best = n;
    }
  });
  return best < 0 ? undefined : words[best].replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
};

/** The speakers of `lines` in the order they first speak, each with how many lines they have. */
export const speakersOf = (lines: Pick<VoiceLine, 'speaker'>[]) => {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line.speaker, (counts.get(line.speaker) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, lines: count }));
};

/** The voice each speaker is changed into; a speaker left out keeps their voice. `settings` are that speaker's own, when they differ from the run's. */
export type SpeakerVoices = Record<string, { voiceId: string; name: string; settings?: VoiceChangeSettings }>;

export interface VoiceChangeSettings {
  modelId: string;
  voiceSettings: ElevenLabsVoiceSettings;
  removeBackgroundNoise: boolean;
  seed?: number;
  /** Voice Changer v2's own: how much of the voice's accent (or `accent`'s) and melody the reading takes on, 0 to 1. */
  controls?: { accentStrength?: number; accent?: string; melodyStrength?: number };
}

export type LineState = 'waiting' | 'changing' | 'done' | 'flag' | 'silent' | 'error';

export interface LineProgress {
  state: LineState;
  /** Why a line was not changed. */
  message?: string;
}

/** One line changed: its new take's samples (a WAV in the bank's format) and what the bank line needs to play them. */
export interface ChangedLine {
  key: string;
  wav: Blob;
  length: number;
  gain: number;
  hash: string;
  /** The take it was changed from. */
  from: SyncTake;
  /** Where the line's samples were when it was sent: the new take plays only if they still are. */
  playedAt: number;
  voice?: string;
  voiceId?: string;
  effect?: VoiceEffect;
  check?: SyncTake['check'];
}

type Region = { bankStart: number; length: number };
type Changed = { silent?: boolean; audioId: string; length: number; change: number; missing?: { start: number; end: number } | null; gain: number; hash: string };

/** Some samples of the bank (a line, or a take of it) put through the voice changer and fitted back to their length; nothing in the bank changes. */
const changeRegion = (
  bankId: string,
  region: Region & { gain: number },
  voiceId: string,
  settings: VoiceChangeSettings,
  { apiKey, signal, near }: { apiKey?: string; signal?: AbortSignal; near?: { before?: Region; after?: Region } }
) =>
  apiJson<Changed>('/sync/voice-change', {
    body: {
      bankId,
      line: { bankStart: region.bankStart, length: region.length, gain: region.gain },
      voiceId,
      modelId: settings.modelId,
      voiceSettings: settings.voiceSettings,
      removeBackgroundNoise: settings.removeBackgroundNoise,
      ...(settings.seed !== undefined && { seed: settings.seed }),
      ...(settings.controls && { controls: settings.controls }),
      ...(near && { near }),
      // Each line stays at the level it had in the dub.
      matchLoudness: true,
    },
    keys: { elevenLabsKey: apiKey },
    signal,
  });

const checkOf = (data: Pick<Changed, 'change' | 'missing'>): SyncTake['check'] | undefined => {
  const off = Math.abs(data.change) > VOICE_CHANGE_FLAG_SHARE;
  if (!off && !data.missing) return undefined;
  return { ...(off && { change: data.change }), ...(data.missing && { missing: [data.missing.start, data.missing.end] as [number, number] }) };
};

/** An error every other line would meet too (the key, the plan, the credits, the voice): no use going on. */
const stopsAll = (err: unknown) => {
  if (!(err instanceof DhvaniApiError)) return false;
  return [401, 402, 403, 404, 501].includes(err.status) || err.code === 'sts_sample_rate' || err.code === 'sts_cartesia' || /quota|credits/i.test(err.message);
};

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });

export interface LineRunOptions {
  signal?: AbortSignal;
  onLine?: (key: string, progress: LineProgress) => void;
  /** Puts finished lines in the dub: called every so often while the run goes on, and at its end. Gives back the lines (keys) it could not put in. */
  commit: (changed: ChangedLine[]) => Promise<string[] | void>;
  commitEvery?: number;
  retryAfter?: number[];
}

/**
 * Runs `change` over the lines, `together` at a time. A line that fails
 * doesn't stop the others, unless they would all fail the same way. What is
 * finished is put in the dub as the run goes on; a stop keeps it too.
 */
const runLines = async (
  lines: SyncBankLine[],
  together: number,
  change: (line: SyncBankLine) => Promise<ChangedLine | null>,
  { signal, onLine, commit, commitEvery = COMMIT_MS, retryAfter = RETRY_MS }: LineRunOptions
): Promise<{ changed: number; failed: number; error: Error | null }> => {
  let error: Error | null = null;
  let stopped = false;
  let failed = 0;
  let inARow = 0;
  let next = 0;
  let changed = 0;
  let ready: ChangedLine[] = [];
  let lastCommit = Date.now();
  let committing: Promise<void> = Promise.resolve();
  const put = () => {
    const batch = ready;
    ready = [];
    lastCommit = Date.now();
    if (batch.length === 0) return committing;
    committing = committing.then(async () => {
      try {
        const lost = (await commit(batch)) || [];
        changed += batch.length - lost.length;
        failed += lost.length;
        if (lost.length > 0) error ??= new Error('Some lines were changed in the dub meanwhile. Change them again.');
        for (const key of lost) onLine?.(key, { state: 'error', message: 'The line was changed in the dub meanwhile' });
      } catch (err: any) {
        error ??= err instanceof Error ? err : new Error(String(err));
        failed += batch.length;
        for (const line of batch) onLine?.(line.key, { state: 'error', message: error.message });
      }
    });
    return committing;
  };
  const worker = async () => {
    while (next < lines.length && !stopped && !signal?.aborted) {
      const line = lines[next++];
      onLine?.(line.key, { state: 'changing' });
      for (let attempt = 0; ; attempt++) {
        try {
          const made = await change(line);
          if (made) {
            ready.push(made);
            onLine?.(line.key, { state: made.check ? 'flag' : 'done' });
          } else onLine?.(line.key, { state: 'silent' });
          inARow = 0;
          break;
        } catch (err: any) {
          if (signal?.aborted) return;
          if (err instanceof DhvaniApiError && err.retryable && attempt < retryAfter.length && !stopped) {
            await wait(retryAfter[attempt], signal);
            if (signal?.aborted) return;
            continue;
          }
          const failure = err instanceof Error ? err : new Error(String(err));
          error ??= failure;
          failed++;
          inARow++;
          if (stopsAll(err) || inARow >= FAILS_IN_A_ROW) stopped = true;
          onLine?.(line.key, { state: 'error', message: failure.message });
          break;
        }
      }
      if (Date.now() - lastCommit >= commitEvery) void put();
    }
  };
  await Promise.all(Array.from({ length: Math.min(together, lines.length) }, worker));
  await put();
  return { changed, failed, error };
};

/** The take a line is changed from (takeToChange), from its takes in the project. */
const sourceTake = (line: SyncBankLine, takes: SyncTakes | null | undefined, report: SyncReport, keepVoice: boolean, sampleRate: number): SyncTake => {
  const unit = report.units.find((u) => u.key === line.key);
  if (!unit) throw new Error('This line is no longer in the dub.');
  const kept = takesOf(takes, line, unit, sampleRate);
  const playing = kept.takes.find((t) => t.id === kept.active);
  const from = playing ? takeToChange(kept.takes, playing, keepVoice) : null;
  // The line's own samples as it plays them, when its takes can't say.
  return from && from.length === line.length ? from : { ...(playing ?? kept.takes[0]), bankStart: line.bankStart, length: line.length, gain: line.gain, hash: line.hash };
};

/**
 * Changes the voice of `lines`, a few at a time, each from the take it was
 * voiced as. A line the voice changer gives back silent keeps its old take.
 */
export const voiceChangeLines = async (
  {
    bank,
    bankBlob,
    lines,
    takes,
    report,
    voices,
    settings,
  }: { bank: SyncBank; bankBlob: Blob; lines: SyncBankLine[]; takes: SyncTakes | null | undefined; report: SyncReport; voices: SpeakerVoices; settings: VoiceChangeSettings },
  { apiKey, ...options }: { apiKey?: string } & LineRunOptions
) => {
  const { signal } = options;
  let resent: Promise<unknown> | null = null;
  const neighbours = neighboursOf(bank, report);
  const nearOf = (line: SyncBankLine) => {
    const region = (l: SyncBankLine | undefined): Region | undefined => {
      if (!l) return undefined;
      const { bankStart, length } = sourceTake(l, takes, report, false, bank.sampleRate);
      return { bankStart, length };
    };
    return { before: region(neighbours.get(line.key)?.before), after: region(neighbours.get(line.key)?.after) };
  };
  return runLines(
    lines,
    CONCURRENCY,
    async (line) => {
      const voice = voices[line.speaker];
      const from = sourceTake(line, takes, report, false, bank.sampleRate);
      const send = () => changeRegion(bank.bankId, from, voice.voiceId, voice.settings ?? settings, { apiKey, signal, near: nearOf(line) });
      let data: Changed;
      try {
        data = await send();
      } catch (err) {
        // The server keeps a bank a few hours, and not across a restart: send it again, once for all lines.
        if (!(err instanceof DhvaniApiError) || err.code !== 'edit_bank_missing') throw err;
        resent ??= sendBankAgain(bank.bankId, bankBlob, { signal });
        await resent;
        data = await send();
      }
      if (data.silent) return null;
      if (data.length !== line.length) throw new Error('A changed line came back at another length. Try again.');
      const wav = await apiGetAudio(`/sync/audio/${encodeURIComponent(data.audioId)}`, { signal });
      return { key: line.key, wav, length: data.length, gain: data.gain, hash: data.hash, from, playedAt: line.bankStart, voice: voice.name, voiceId: voice.voiceId, check: checkOf(data) };
    },
    options
  );
};

/** `samples` with an effect on them, in a worker where there is one. */
export const withEffect = (samples: Float32Array, rate: number, effect: VoiceEffect, signal?: AbortSignal): Promise<Float32Array> => {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return Promise.resolve(applyVoiceEffect(samples, rate, effect));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./voiceEffects.worker.ts', import.meta.url), { type: 'module' });
    const end = () => {
      worker.terminate();
      signal?.removeEventListener('abort', stop);
    };
    const stop = () => {
      end();
      reject(new DOMException('Stopped', 'AbortError'));
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop);
    worker.onmessage = (e: MessageEvent<Float32Array>) => {
      end();
      resolve(e.data);
    };
    // It could not start: made here instead.
    worker.onerror = (e) => {
      e.preventDefault();
      end();
      resolve(applyVoiceEffect(samples, rate, effect));
    };
    worker.postMessage({ samples, rate, effect });
  });
};

/** Mono samples as a WAV file, 16-bit or float. */
export const samplesToWav = (samples: Float32Array, sampleRate: number, float: boolean): Blob => {
  if (float) return new Blob([wavHeader(samples.length * 4, sampleRate, true), samples as Float32Array<ArrayBuffer>], { type: 'audio/wav' });
  const ints = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) ints[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768)));
  return new Blob([wavHeader(ints.byteLength, sampleRate, false), ints], { type: 'audio/wav' });
};

/** A line's samples named as the server names them (clipHash in server/lib/syncDub.js), read back as the bank holds them. */
const hashOf = async (samples: Float32Array, float: boolean) => {
  const held = float ? samples.slice() : samples.map((s) => Math.max(-32768, Math.min(32767, Math.round(s * 32768))) / 32768);
  const digest = await crypto.subtle.digest('SHA-1', held.buffer as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** Puts an effect on `lines`, made here and free: on the voice each has now, without any effect it had. */
export const effectOnLines = (
  {
    bank,
    bankBlob,
    lines,
    takes,
    report,
    effect,
  }: { bank: SyncBank; bankBlob: Blob; lines: SyncBankLine[]; takes: SyncTakes | null | undefined; report: SyncReport; effect: VoiceEffect },
  options: LineRunOptions
) =>
  runLines(
    lines,
    1,
    async (line) => {
      const from = sourceTake(line, takes, report, true, bank.sampleRate);
      const samples = await takeSamples(bankBlob, from, bank.float);
      const made = await withEffect(samples, bank.sampleRate, effect, options.signal);
      return {
        key: line.key,
        wav: samplesToWav(made, bank.sampleRate, bank.float),
        length: made.length,
        // The effect keeps the level, so the line's gain fits it as it is.
        gain: from.gain,
        hash: await hashOf(made, bank.float),
        from,
        playedAt: line.bankStart,
        effect,
        ...(from.voice && { voice: from.voice }),
        ...(from.voiceId && { voiceId: from.voiceId }),
      };
    },
    options
  );

const newBankId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `bank-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * The bank with the changed lines in it: their samples after the bank's own,
 * each line pointed at its new take, same length, so every edit still fits.
 * Each new take joins the line's takes and plays; the old voice stays there
 * to go back to. The dub may have changed since the lines were sent: a line
 * that plays something else now gets its take to pick, and one that is gone,
 * or another length, is left out (`lost`). The server gets the new bank under
 * a new id.
 */
export const putChangedLines = async (
  { bank, bankBlob, takes, report, changed }: { bank: SyncBank; bankBlob: Blob; takes: SyncTakes | null | undefined; report: SyncReport; changed: ChangedLine[] },
  { signal, send = (id: string, blob: Blob) => apiPutBlob(`/sync/edit/banks/${encodeURIComponent(id)}`, blob, { signal }) }: { signal?: AbortSignal; send?: (bankId: string, blob: Blob) => Promise<unknown> } = {}
): Promise<{ bank: SyncBank; bankBlob: Blob; takes: SyncTakes | null; lost: string[] }> => {
  const placed = changed.filter((c) => bank.lines.some((line) => line.key === c.key && line.length === c.length) && report.units.some((u) => u.key === c.key));
  const lost = changed.filter((c) => !placed.includes(c)).map((c) => c.key);
  if (placed.length === 0) return { bank, bankBlob, takes: takes ?? null, lost };
  const bytes = bank.float ? 4 : 2;
  const baseLength = Math.round((bankBlob.size - 44) / bytes);
  const blob = await appendManyToBank(bankBlob, placed.map((c) => c.wav), { sampleRate: bank.sampleRate, float: bank.float, baseLength });
  const nextTakes: SyncTakes = { ...(takes ?? {}) };
  let at = baseLength;
  const starts = new Map<ChangedLine, number>();
  for (const c of placed) {
    starts.set(c, at);
    at += c.length;
  }
  const lines = bank.lines.map((line) => {
    const c = placed.find((each) => each.key === line.key);
    if (!c) return line;
    const bankStart = starts.get(c)!;
    const unit = report.units.find((u) => u.key === line.key)!;
    const kept = takesOf(takes, line, unit, bank.sampleRate);
    const plays = line.bankStart === c.playedAt;
    const take: SyncTake = {
      id: `voice-${bankStart.toString(36)}`,
      kind: 'line',
      bankStart,
      length: c.length,
      lead: line.lead,
      speech: line.speech,
      gain: c.gain,
      hash: c.hash,
      cutOff: false,
      // The same length as the take it was changed from, so the pauses that take had cut fit it too.
      cuts: line.cuts,
      crossfade: line.crossfade,
      dropped: line.dropped,
      ...(line.maxStartShift !== undefined && { maxStartShift: line.maxStartShift }),
      ...(line.chunks?.length && { chunks: line.chunks }),
      ...(c.from.words?.length && { words: c.from.words }),
      ...(c.from.gaps && { gaps: c.from.gaps }),
      ...(c.from.speaker && { speaker: c.from.speaker }),
      ...(c.from.spoken && { spoken: c.from.spoken }),
      ...(c.voice && { voice: c.voice }),
      ...(c.voiceId && { voiceId: c.voiceId }),
      ...(c.effect && { effect: c.effect }),
      ...(c.check && { check: c.check }),
      was: c.from.hash,
      text: c.from.text,
    };
    nextTakes[line.key] = { takes: [...kept.takes, take], active: plays ? take.id : kept.active };
    return plays ? { ...line, bankStart, gain: c.gain, hash: c.hash } : line;
  });
  const bankId = newBankId();
  await send(bankId, blob);
  return { bank: { ...bank, bankId, lines }, bankBlob: blob, takes: nextTakes, lost };
};

/** Lines put back in the take they were changed from: the same length, so every edit stays. Lines that were never changed are left as they are. */
export const putLinesBack = (bank: SyncBank, takes: SyncTakes | null | undefined, keys: string[]): { bank: SyncBank; takes: SyncTakes | null } => {
  const nextTakes: SyncTakes = { ...(takes ?? {}) };
  const lines = bank.lines.map((line) => {
    const kept = keys.includes(line.key) ? takes?.[line.key] : undefined;
    const playing = kept?.takes.find((t) => t.id === kept.active);
    const before = kept && playing ? takeToChange(kept.takes, playing) : null;
    if (!kept || !before || before === playing || before.length !== line.length) return line;
    nextTakes[line.key] = { ...kept, active: before.id };
    return { ...line, bankStart: before.bankStart, gain: before.gain, hash: before.hash };
  });
  return { bank: { ...bank, lines }, takes: Object.keys(nextTakes).length > 0 ? nextTakes : null };
};

/** Lines listened to and kept: no longer among those to check. */
export const keepCheckedLines = (takes: SyncTakes | null | undefined, keys: string[]): SyncTakes | null => {
  if (!takes) return null;
  const out = { ...takes };
  for (const key of keys) {
    if (!out[key]) continue;
    out[key] = {
      ...out[key],
      takes: out[key].takes.map((take) => {
        if (take.id !== out[key].active || !take.check) return take;
        const { check: _check, ...rest } = take;
        return rest;
      }),
    };
  }
  return out;
};

/**
 * Takes of a line put through the voice changer into `voice`, each fitted to
 * its own length, so it plays exactly as the take it was changed from. They
 * come back as new takes after the bank's samples (a new bank, sent to the
 * server under a new id); a take the voice changer gives back silent comes
 * back as it was. The first failure stops them all.
 */
export const voiceChangeTakes = async (
  { bank, bankBlob, takes, voice }: { bank: SyncBank; bankBlob: Blob; takes: SyncTake[]; voice: Pick<ChangedVoice, 'voiceId' | 'name' | 'settings'> },
  { apiKey, signal }: { apiKey?: string; signal?: AbortSignal } = {}
): Promise<{ bank: SyncBank; bankBlob: Blob; takes: SyncTake[] }> => {
  let resent = false;
  const send = async (take: SyncTake) => {
    try {
      return await changeRegion(bank.bankId, take, voice.voiceId, voice.settings, { apiKey, signal });
    } catch (err) {
      // The server keeps a bank a few hours, and not across a restart: send it again, once.
      if (resent || !(err instanceof DhvaniApiError) || err.code !== 'edit_bank_missing') throw err;
      resent = true;
      await sendBankAgain(bank.bankId, bankBlob, { signal });
      return changeRegion(bank.bankId, take, voice.voiceId, voice.settings, { apiKey, signal });
    }
  };
  const changed: { take: SyncTake; wav: Blob; data: Changed }[] = [];
  for (const take of takes) {
    const data = await send(take);
    if (data.silent) continue;
    if (data.length !== take.length) throw new Error('A changed take came back at another length. Try again.');
    changed.push({ take, wav: await apiGetAudio(`/sync/audio/${encodeURIComponent(data.audioId)}`, { signal }), data });
  }
  if (changed.length === 0) return { bank, bankBlob, takes };
  const bytes = bank.float ? 4 : 2;
  const baseLength = Math.round((bankBlob.size - 44) / bytes);
  const blob = await appendManyToBank(bankBlob, changed.map((c) => c.wav), { sampleRate: bank.sampleRate, float: bank.float, baseLength });
  let at = baseLength;
  const byTake = new Map<SyncTake, SyncTake>();
  for (const { take, data } of changed) {
    const bankStart = at;
    at += data.length;
    byTake.set(take, { ...take, id: `voice-${bankStart.toString(36)}`, bankStart, gain: data.gain, hash: data.hash, voice: voice.name, voiceId: voice.voiceId, ...(checkOf(data) && { check: checkOf(data) }) });
  }
  const bankId = newBankId();
  await apiPutBlob(`/sync/edit/banks/${encodeURIComponent(bankId)}`, blob, { signal });
  return { bank: { ...bank, bankId }, bankBlob: blob, takes: takes.map((take) => byTake.get(take) ?? take) };
};

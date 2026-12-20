import type { BatchJob } from '../types';
import type { SyncBank, SyncEdits } from './syncEditModel';
import { withoutAudioClips } from './syncEditModel.ts';
import type { SyncReport } from './syncService';
import { SYNC_JOIN_PRESETS } from './syncPresets.ts';

/**
 * Edit only: a video worked on in Video edit with no transcript and no dub.
 * Video edit and Export MP4 are built round a synced dub, so the project gets
 * one with no lines in it: a silent track as long as the video. The picture's
 * own sound plays at full level as the bed, under nothing, and every tool of
 * Video edit (texts, clips, transitions, looks, export) works as on a dub.
 * Transcribing and dubbing later replace it like any earlier dub.
 */

/**
 * The silent track's format: 48 kHz stereo, the app's dub format. The MP4's
 * sound takes the dub's rate and channels, so a smaller one would make the
 * video's own sound mono or dull in the file.
 */
const SILENT_RATE = 48000;
const SILENT_CHANNELS = 2;

/** A silent 16-bit WAV `seconds` long, made from one reused block of zeros (no big buffer). */
export const silentWav = (seconds: number, sampleRate = SILENT_RATE, channels = SILENT_CHANNELS): Blob => {
  const frames = Math.max(1, Math.round(Math.max(0, seconds) * sampleRate));
  const dataBytes = frames * 2 * channels;
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, channels, true);
  head.setUint32(24, sampleRate, true);
  head.setUint32(28, sampleRate * 2 * channels, true);
  head.setUint16(32, 2 * channels, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, dataBytes, true);
  const block = new Uint8Array(Math.min(dataBytes, 1 << 20));
  const parts: BlobPart[] = [head.buffer];
  for (let left = dataBytes; left > 0; left -= block.length) parts.push(left >= block.length ? block : block.subarray(0, left));
  return new Blob(parts, { type: 'audio/wav' });
};

/** A sync report with no lines, `duration` long. */
export const emptySyncReport = (duration: number): SyncReport => ({
  precision: 'phrase',
  join: SYNC_JOIN_PRESETS.natural,
  tolerance: 0.15,
  duration,
  summary: {
    lines: 0, inSync: 0, medianError: 0, p90Error: 0, maxError: 0, overlaps: 0, exceeded: 0, short: 0,
    suggestionsAsked: 0, suggested: 0, meaningRejected: 0, suggestionError: null, pauseTrimmed: 0,
    late: 0, tightJoins: 0, silent: 0,
  },
  units: [],
});

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `edit-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** Whether a project is in Edit only: it has its silent dub and no lines of its own. */
export const isEditOnly = (job: Pick<BatchJob, 'editOnly' | 'syncReport'> | null | undefined) =>
  Boolean(job?.editOnly && job.syncReport && job.syncReport.units.length === 0);

/**
 * Whether the synced dub has anything to render from its bank: a line of its
 * own, or an edit that is not an audio clip on a track (those play beside
 * the dub's file, never in it). An Edit only project has neither, so its
 * silent dub stays as it is: undoing a text or a cut renders nothing.
 */
export const dubHasAudioToRender = (bank: Pick<SyncBank, 'lines'> | null | undefined, edits: SyncEdits | null | undefined) =>
  Boolean(bank && (bank.lines.length > 0 || Object.keys(withoutAudioClips(edits)).length > 0));

/**
 * What turns a project into Edit only: the silent dub, its empty bank and
 * report, and the picture's own sound at full level in Video edit's mix.
 * `duration` is the video's length in seconds.
 */
export const editOnlyUpdates = (job: Pick<BatchJob, 'videoMix'>, duration: number): Partial<BatchJob> => {
  const seconds = Math.max(0.5, duration);
  const blob = silentWav(seconds);
  const bank: SyncBank = { bankId: newId(), sampleRate: SILENT_RATE, float: false, lines: [], speakerGains: {} };
  const report = emptySyncReport(seconds);
  return {
    editOnly: true,
    syncedAudioUrl: URL.createObjectURL(blob),
    syncedBlob: blob,
    syncedAudioBuffer: null,
    syncReport: report,
    syncBaseReport: report,
    syncBank: bank,
    // The bank is read as a sync's is: mono, as the server reads banks.
    syncBankBlob: silentWav(0.1, SILENT_RATE, 1),
    syncEdits: null,
    syncTakes: null,
    syncEpoch: newId(),
    // The video's own sound is the whole soundtrack: at full level, never ducked (there is nothing to duck under).
    videoMix: { ...(job.videoMix ?? {}), original: true, originalDb: 0, duck: false },
  };
};

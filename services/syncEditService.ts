import { apiJson, DhvaniApiError } from './apiClient';
import { underTrackLine, volumeFrom } from './volumeLine.ts';
import { sendBankAgain } from './bankUpload';
import { fetchMixed } from './castService';
import { DubMixReport, DubStem } from '../types';
import type { SyncReport } from './syncService';
import { isStreamedAudio, type WaveAudio } from './waveform.ts';
import { readRange } from './audioService.ts';
import { sideBySide } from './stereoWav.ts';
import { audioParts, ORIGINAL_SPEAKER, originalParts, renderPayload, trackLane, type AudioFileInfo, type AudioTrack, type SyncBank, type SyncEditPart, type SyncEdits } from './syncEditModel.ts';

/** The bank, the edits and what they do to the report (syncEditModel.ts); here, rendering them on the server. */
export * from './syncEditModel.ts';

/** Seconds read either side of a clip of an original held as its peaks, so the resampler sees what it would in the whole file. */
const CLIP_MARGIN = 0.05;

/** `from` to `to` seconds of `source` as one channel at `sampleRate`: the dub's own rate; `side` (0 left, 1 right) of a stereo one, else its channels folded into one. */
const originalSamples = async (source: WaveAudio, from: number, to: number, sampleRate: number, side?: 0 | 1) => {
  const length = Math.max(1, Math.round((to - from) * sampleRate));
  const own = side !== undefined && source.numberOfChannels === 2 ? side : null;
  if (!isStreamedAudio(source) && source.sampleRate === sampleRate && (source.numberOfChannels === 1 || own !== null)) {
    const at = Math.round(from * sampleRate);
    return source.getChannelData(own ?? 0).slice(at, at + length);
  }
  // Held as its peaks: only this stretch is read from its file.
  const lead = isStreamedAudio(source) ? Math.min(from, CLIP_MARGIN) : 0;
  const buffer = isStreamedAudio(source) ? await readRange(source, from - lead, to + CLIP_MARGIN) : source;
  const at = isStreamedAudio(source) ? Math.round((from - lead) * source.sampleRate) / source.sampleRate : 0;
  // Another rate or more channels: the browser resamples it, and folds it to one channel, as the dub is, unless one side is asked for.
  const ctx = new OfflineAudioContext(own === null ? 1 : 2, length, sampleRate);
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.connect(ctx.destination);
  node.start(0, from - at, to - from);
  return (await ctx.startRendering()).getChannelData(own ?? 0);
};

/** One channel of 32-bit float samples as a WAV, as the server reads a bank. */
const floatWav = (samples: Float32Array, sampleRate: number) => {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 4));
  const text = (at: number, value: string) => [...value].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 4, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 4, true);
  for (let i = 0; i < samples.length; i++) view.setFloat32(44 + i * 4, samples[i], true);
  return new Blob([view], { type: 'audio/wav' });
};

/** A name for these samples, so the server keeps one copy of them however often they render. */
const samplesId = (samples: Float32Array) => {
  const words = new Uint32Array(samples.buffer, samples.byteOffset, samples.length);
  let a = 0x811c9dc5;
  let b = 0x9747b28c ^ samples.length;
  for (let i = 0; i < words.length; i++) {
    a = Math.imul(a ^ words[i], 0x01000193);
    b = Math.imul(b ^ words[i], 0x5bd1e995) ^ (b >>> 13);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `original-${hex(a)}${hex(b)}-${samples.length.toString(36)}`;
};

/** Outside audio for the "Dub + tracks" file: the tracks, and each file decoded. */
export interface TrackAudio {
  tracks: AudioTrack[];
  files: Record<string, AudioFileInfo>;
  buffers: Record<string, AudioBuffer>;
}

/**
 * The clips as the server renders them: each part's stretch of the original
 * (or, with `audio`, of its file), one after another as a bank of their own,
 * and the parts to play from it, numbered after the bank's lines. Each line
 * says the speaker it renders as, so every track gets a stem of its own.
 */
const clipsRender = async (
  bank: SyncBank,
  edits: SyncEdits | null | undefined,
  source: WaveAudio | null | undefined,
  audio?: TrackAudio | null,
  /** How many lines the dub renders (the bank's, and copies' own samples): the clips are numbered after them. */
  dubLines = bank.lines.length,
  /** The side of stereo files on tracks to take; the original's clips stay one channel, as the dub is. */
  side?: 0 | 1
) => {
  const rate = bank.sampleRate;
  type Clip = { part: SyncEditPart; buffer: WaveAudio | null | undefined; speaker: string; gainDb: number };
  const clips: Clip[] = originalParts(edits, source?.duration ?? Infinity).map((part) => ({ part, buffer: source, speaker: ORIGINAL_SPEAKER, gainDb: 0 }));
  if (clips.length > 0 && !source) throw new DhvaniApiError('The original audio is still loading. Try again in a moment.', { code: 'original_not_loaded' });
  if (audio) {
    const tracks = new Map(audio.tracks.map((track) => [track.id, track]));
    for (const { part, file, track } of audioParts(edits, audio.tracks, audio.files)) {
      const buffer = audio.buffers[file];
      if (!buffer) throw new DhvaniApiError(`${audio.files[file]?.name || 'A file on a track'} is still loading. Try again in a moment.`, { code: 'track_not_loaded' });
      clips.push({ part: underTrackLine(part, tracks.get(track)?.line), buffer, speaker: trackLane(track), gainDb: tracks.get(track)?.gainDb ?? 0 });
    }
  }
  if (clips.length === 0) return null;
  const lines: { bankStart: number; length: number; speaker: string }[] = [];
  const pieces: Float32Array[] = [];
  let at = 0;
  for (const { part, buffer, speaker } of clips) {
    const piece = await originalSamples(buffer as WaveAudio, part.from, part.to, rate, speaker === ORIGINAL_SPEAKER ? undefined : side);
    pieces.push(piece);
    lines.push({ bankStart: at, length: piece.length, speaker });
    at += piece.length;
  }
  const samples = new Float32Array(at);
  pieces.forEach((piece, n) => samples.set(piece, lines[n].bankStart));
  return {
    bankId: samplesId(samples),
    blob: () => floatWav(samples, rate),
    lines,
    parts: clips.map(({ part, gainDb }, n) => ({
      line: dubLines + n,
      from: 0,
      to: lines[n].length,
      startSample: Math.max(0, Math.round(part.start * rate)),
      rate: part.rate,
      gainDb: part.gainDb + gainDb,
      fadeIn: part.fadeIn,
      fadeOut: part.fadeOut,
      // The volume line, in seconds of this piece (its file's time less `from`).
      ...(part.vol?.length && { vol: volumeFrom(part.vol, part.from) }),
    })),
  };
};

export interface SyncEditRender {
  blob: Blob;
  stems: DubStem[];
  mix: DubMixReport | null;
}

interface RenderInput {
  bank: SyncBank;
  bankBlob: Blob | null | undefined;
  edits: SyncEdits | null | undefined;
  report: SyncReport;
  sourceDuration: number;
  /** The original, for the clips of it on the dub. */
  source?: WaveAudio | null;
  /**
   * The tracks of outside audio, for the "Dub + tracks" file: mixed in, each
   * as a stem of its own, at full precision. Without it, the dub alone.
   */
  tracks?: TrackAudio | null;
}

/**
 * The dub, and the tracks with it when given. The server renders one channel,
 * as the voice is; with a stereo file on a track it is asked for each side, so
 * music stays as wide as it came (2026-12-30; it was folded to one channel).
 */
export const renderSyncEdits = async (input: RenderInput, options: { signal?: AbortSignal } = {}): Promise<SyncEditRender> => {
  const { tracks, edits } = input;
  const stereo = new Set(tracks ? audioParts(edits, tracks.tracks, tracks.files).filter(({ file }) => tracks.buffers[file]?.numberOfChannels === 2).map(({ track }) => trackLane(track)) : []);
  if (stereo.size === 0) return renderOnce(input, options);
  const left = await renderOnce(input, options, 0);
  const right = await renderOnce(input, options, 1);
  return {
    blob: await sideBySide(left.blob, right.blob),
    stems: await Promise.all(left.stems.map(async (stem) => {
      const other = stereo.has(stem.speaker) ? right.stems.find((r) => r.speaker === stem.speaker) : null;
      return other ? { ...stem, blob: await sideBySide(stem.blob, other.blob) } : stem;
    })),
    mix: left.mix,
  };
};

/**
 * Renders the edited dub on the server. When the server no longer has the
 * bank (it keeps banks a few hours, and not across a restart) the copy saved
 * with the project is sent again first.
 */
const renderOnce = async (
  {
    bank,
    bankBlob,
    edits,
    report,
    sourceDuration,
    source,
    tracks,
  }: RenderInput,
  { signal }: { signal?: AbortSignal } = {},
  side?: 0 | 1
): Promise<SyncEditRender> => {
  const dub = renderPayload(bank, edits);
  const original = await clipsRender(bank, edits, source, tracks, dub.lines.length, side);
  // With tracks the file is a mix of several sources: one stem each, kept at full precision so nothing clips.
  const several = Boolean(report.mix) || Boolean(tracks);
  const body = {
    bankId: bank.bankId,
    sampleRate: bank.sampleRate,
    lines: dub.lines,
    speakerGains: bank.speakerGains,
    parts: [...dub.parts, ...(original?.parts ?? [])],
    ...(original && { original: { bankId: original.bankId, lines: original.lines } }),
    sourceDuration,
    edgeFade: report.join?.edgeFade ?? 0,
    multiSpeaker: several,
    peak: report.mix?.peak ?? (tracks ? 'float' : undefined),
  };
  type Rendered = { audioId: string; contentType: string; stems: { speaker: string; audioId: string; contentType: string }[]; report: { mix?: DubMixReport } };
  let data: Rendered | null = null;
  // A bank the server doesn't have (it went, or the clips of the original are new) is sent, and the render tried again.
  for (let attempt = 0; !data; attempt++) {
    try {
      data = await apiJson<Rendered>('/sync/edit/render', { body, signal });
    } catch (err) {
      if (!(err instanceof DhvaniApiError) || attempt >= 2) throw err;
      if (err.code === 'edit_bank_missing') {
        if (!bankBlob) throw new DhvaniApiError('The lines of this sync were not saved with the project. Sync again to edit its timing.', { code: 'edit_bank_lost' });
        await sendBankAgain(bank.bankId, bankBlob, { signal });
      } else if (err.code === 'edit_original_missing' && original) {
        await sendBankAgain(original.bankId, original.blob(), { signal });
      } else throw err;
    }
  }
  const { blob, stems, report: rendered } = await fetchMixed(data, signal);
  return { blob, stems, mix: rendered?.mix ?? null };
};

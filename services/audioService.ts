

import type { AudioMetadata, AudioSegment, PauseGate } from '../types';
import { GATE_FRAME_SECONDS, gateSounds, peakLevels } from '../server/lib/silenceGate.js';
import { computePeaks, detailPeaks, isStreamedAudio, peaksBuilder, type Peaks, type SampleSource, type StreamedAudio, type WaveAudio } from './waveform.ts';

export type { PauseGate };

export interface AudioAnalysisOptions {
  sensitivity?: number; // 0 to 100 (Default: 50)
  /** The gate as set by hand in Pause detection's Advanced gate; wins over `sensitivity`. */
  gate?: PauseGate | null;
  /** False when only the audio is wanted (a project opened again keeps its lines): no speech detection over the whole file. */
  detect?: boolean;
}

export interface SensitivityProfile {
  sensitivity: number;
  label: string;
  category: 'Coarse' | 'Balanced' | 'Sensitive' | 'Micro-Pauses';
  silenceThreshold: number;
  minSilenceDuration: number;
  minSpeechDuration: number;
  description: string;
}

/**
 * Calculates acoustic VAD thresholds from a 0-100 sensitivity value.
 * - Higher sensitivity = lower silence threshold (fainter audio counted) + shorter pause duration required to trigger a split.
 * - Lower sensitivity = higher threshold + longer silence required before breaking dialogue.
 */
export const getSensitivityProfile = (sensitivity: number = 50): SensitivityProfile => {
  const s = Math.max(0, Math.min(100, Math.round(sensitivity)));
  const t = s / 100; // 0.0 to 1.0

  // 1. Silence amplitude threshold (logarithmic scale):
  // At 0: ~0.022 (high barrier, ignores faint sounds/breaths)
  // At 50: ~0.008 (standard studio dialogue threshold)
  // At 100: ~0.0022 (ultra-sensitive to subtle speech drops)
  const silenceThreshold = Number((0.022 * Math.pow(0.1, t * 0.95)).toFixed(4));

  // 2. Minimum pause duration required to trigger a split (seconds):
  // At 0: ~0.42s (420ms - only long dramatic pauses cause cuts)
  // At 50: ~0.13s (130ms - natural sentence breaks and breath pauses)
  // At 100: ~0.05s (50ms - splits at virtually any vocal pause / micro-break)
  const minSilenceDuration = Number((0.05 + 0.37 * Math.pow(1 - t, 1.3)).toFixed(3));

  // 3. Minimum speech duration for a valid segment (seconds):
  // At 0: ~0.25s
  // At 50: ~0.14s
  // At 100: ~0.06s (catches 1-syllable interjections)
  const minSpeechDuration = Number((0.06 + 0.19 * (1 - t)).toFixed(3));

  let category: SensitivityProfile['category'] = 'Balanced';
  let label = 'Balanced (Natural Pauses)';
  let description = 'Default dialogue threshold (~130ms pause). Ideal for standard podcasts, narrations, and conversations.';

  if (s <= 25) {
    category = 'Coarse';
    label = 'Coarse (Long Pauses Only)';
    description = `Long pause threshold (~${Math.round(minSilenceDuration * 1000)}ms). Groups sentences and phrases into continuous blocks.`;
  } else if (s >= 80) {
    category = 'Micro-Pauses';
    label = 'Micro-Pauses (Fine Cuts)';
    description = `Ultra-fine pause threshold (~${Math.round(minSilenceDuration * 1000)}ms). Catches micro-pauses, short breaths, and rapid exchanges.`;
  } else if (s > 55) {
    category = 'Sensitive';
    label = 'Sensitive (Short Pauses)';
    description = `Short pause threshold (~${Math.round(minSilenceDuration * 1000)}ms). Catches fast cadence dialogue and short breath stops.`;
  }

  return {
    sensitivity: s,
    label,
    category,
    silenceThreshold,
    minSilenceDuration,
    minSpeechDuration,
    description,
  };
};

/** What each Advanced gate control can be set to: [min, max, step]. */
export const PAUSE_GATE_RANGES = {
  openDb: [-60, -20, 1],
  hysteresisDb: [0, 30, 1],
  minSilence: [0.03, 0.6, 0.01],
  minSlice: [0.03, 0.5, 0.01],
  leadPad: [0, 0.08, 0.005],
} as const;

/**
 * The gate a sensitivity stands for. Its open and close levels sit 6 dB
 * either side of the single level pause detection used before the gate had
 * hysteresis, so a sensitivity still splits about where it used to.
 */
export const gateFromSensitivity = (sensitivity: number = 50): PauseGate => {
  const profile = getSensitivityProfile(sensitivity);
  const levelDb = 20 * Math.log10(profile.silenceThreshold);
  return {
    openDb: Math.round(levelDb + 6),
    hysteresisDb: 12,
    minSilence: profile.minSilenceDuration,
    minSlice: profile.minSpeechDuration,
    leadPad: 0.01,
    trailPad: 0.02,
  };
};

/**
 * The most bytes the page reads whole to decode with the browser. Decoding
 * holds the file and its sound in memory at once: a 9 GB video read so froze
 * the whole computer on a low-end PC. Bigger files are read a stretch at a
 * time (readPcmWav, readPcmPeaks through ffmpeg) or not at all.
 */
export const WHOLE_DECODE_MAX_BYTES = 1024 ** 3;

/** A file too big to decode whole in the page (WHOLE_DECODE_MAX_BYTES); the error popup says what to do (errorPopup.ts). */
export class TooBigToDecodeError extends Error {
  code = 'too_big_to_decode';
  details: { bytes: number };
  constructor(bytes: number) {
    super(`This file is ${(bytes / 1e9).toFixed(1)} GB, too big for Dhvani to read in one piece.`);
    this.name = 'TooBigToDecodeError';
    this.details = { bytes };
  }
}

export const tooBigToDecodeWhole = (bytes: number) => bytes > WHOLE_DECODE_MAX_BYTES;

/**
 * Decodes an audio file and detects speech segments based on silence and sensitivity.
 * Uses an energy-based Voice Activity Detection (VAD) algorithm.
 */
export const analyzeAudio = async (
  file: File,
  options?: AudioAnalysisOptions
): Promise<{ segments: AudioSegment[]; buffer: AudioBuffer; metadata: AudioMetadata }> => {
  // 1. Basic type check
  if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
    throw new Error("Invalid file type. Please upload an audio (MP3, WAV, etc.) or video file.");
  }
  if (tooBigToDecodeWhole(file.size)) {
    throw new TooBigToDecodeError(file.size);
  }

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch (e) {
    throw new Error("Failed to read the file. It may be corrupt or inaccessible.");
  }

  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
  
  try {
    // 2. Decode Audio
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    
    // 3. Detect Segments with configurable sensitivity
    const segments = options?.detect === false ? [] : detectSpeechSegments(audioBuffer, options);
    
    const metadata: AudioMetadata = {
      duration: audioBuffer.duration,
      fileName: file.name,
      fileType: file.type || 'audio/wav',
    };

    return { segments, buffer: audioBuffer, metadata };
  } catch (error: any) {
    // Handle specific decoding errors
    console.error("Audio Analysis Error:", error);
    if (error.name === 'EncodingError' || error.message?.includes('Unable to decode')) {
      throw new Error("Browser unable to decode audio. Try converting to MP3 or WAV.");
    }
    throw new Error(error.message || "Failed to analyze audio file.");
  } finally {
    if (audioContext.state !== 'closed') {
      await audioContext.close();
    }
  }
};

/** Where a plain PCM WAV keeps its samples: 16-bit or 32-bit float, any channel count. */
export type PcmWavLayout = { offset: number; frames: number; channels: number; sampleRate: number; float: boolean };

/**
 * The layout of a plain PCM WAV (16-bit integer or 32-bit float, the kinds
 * Dhvani writes), from the start of the file; null for anything else, which
 * goes to the browser's decoder. `fileSize` bounds a data chunk whose size
 * was never filled in.
 */
export const pcmWavLayout = (head: ArrayBuffer, fileSize: number): PcmWavLayout | null => {
  const view = new DataView(head);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(head, at, 4));
  if (head.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number; align: number } | null = null;
  for (let at = 12; at + 8 <= head.byteLength; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ' && at + 24 <= head.byteLength) {
      fmt = {
        format: view.getUint16(at + 8, true),
        channels: view.getUint16(at + 10, true),
        sampleRate: view.getUint32(at + 12, true),
        align: view.getUint16(at + 20, true),
        bits: view.getUint16(at + 22, true),
      };
    } else if (id === 'data') {
      if (!fmt || fmt.channels < 1 || fmt.sampleRate <= 0) return null;
      const float = fmt.format === 3 && fmt.bits === 32;
      if (!float && !(fmt.format === 1 && fmt.bits === 16)) return null;
      if (fmt.align !== fmt.channels * (fmt.bits / 8)) return null;
      const offset = at + 8;
      const bytes = Math.min(size, Math.max(0, fileSize - offset));
      const frames = Math.floor(bytes / fmt.align);
      return frames > 0 ? { offset, frames, channels: fmt.channels, sampleRate: fmt.sampleRate, float } : null;
    }
    at += 8 + size + (size % 2); // chunks are padded to an even length
  }
  return null;
};

/** Chromium's 16-bit scale: a single-precision reciprocal (the product is exact in a double, then rounded once into the buffer). */
const FROM_POSITIVE = Math.fround(1 / 32767);
const FROM_NEGATIVE = Math.fround(1 / 32768);

/** Bytes of a WAV read before its layout is known: room for any header Dhvani or an editor writes. */
const WAV_HEAD_BYTES = 64 * 1024;

/** Bytes read at a time: small next to any audio worth worrying about, large enough to be quick. */
const WAV_SLICE_BYTES = 4 << 20;

/**
 * A plain PCM WAV straight into an AudioBuffer, a slice of the file at a
 * time: neither the file nor a copy of it is ever held whole, where the
 * browser's decoder needs the file, a copy for it to take, and the result,
 * at once. Measured on an hour's 16-bit dub (691 MB of samples): the decoder
 * took up to 1.8-2.6 GB more memory on top of what it kept, this about
 * 0.15 GB. (Streaming the file instead buffered all of it, twice.) The
 * samples are the decoder's: 32-bit float as stored, 16-bit as Chromium
 * scales it (times the single-precision reciprocal of 32767, or of 32768
 * below zero; checked against its decoder for all 65,536 values).
 */
const readPcmWav = async (blob: Blob, layout: PcmWavLayout): Promise<AudioBuffer> => {
  const { offset, frames, channels, sampleRate, float } = layout;
  const buffer = new AudioBuffer({ numberOfChannels: channels, length: frames, sampleRate });
  const out = Array.from({ length: channels }, (_, ch) => buffer.getChannelData(ch));
  const frameBytes = channels * (float ? 4 : 2);
  // Whole frames per slice, so each slice starts on a frame and its typed view is aligned.
  const framesPerSlice = Math.max(1, Math.floor(WAV_SLICE_BYTES / frameBytes));
  for (let frame = 0; frame < frames; frame += framesPerSlice) {
    const count = Math.min(framesPerSlice, frames - frame);
    const from = offset + frame * frameBytes;
    const bytes = await blob.slice(from, from + count * frameBytes).arrayBuffer();
    if (bytes.byteLength < count * frameBytes) throw new Error('The audio file ended before its samples did.');
    if (float) {
      const samples = new Float32Array(bytes, 0, count * channels);
      if (channels === 1) out[0].set(samples, frame);
      else for (let i = 0; i < count; i++) for (let ch = 0; ch < channels; ch++) out[ch][frame + i] = samples[i * channels + ch];
    } else {
      const samples = new Int16Array(bytes, 0, count * channels);
      for (let i = 0; i < count; i++) {
        for (let ch = 0; ch < channels; ch++) {
          const v = samples[i * channels + ch];
          out[ch][frame + i] = v * (v < 0 ? FROM_NEGATIVE : FROM_POSITIVE);
        }
      }
    }
  }
  return buffer;
};

/** The sample rate in a WAV file's header, or null for anything that isn't a readable WAV. */
export const wavSampleRate = (bytes: ArrayBuffer): number | null => {
  const view = new DataView(bytes);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (bytes.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ' && at + 16 <= bytes.byteLength) {
      const rate = view.getUint32(at + 12, true);
      return rate > 0 ? rate : null;
    }
    at += 8 + size + (size % 2); // chunks are padded to an even length
  }
  return null;
};

/**
 * Decodes a blob URL into an AudioBuffer. A WAV (every joined dub is one) is
 * decoded at its own sample rate, so its samples are the file's, not resampled
 * to the sound card's rate: written back with audioBufferToWav, it is the same
 * audio. Anything else is decoded at the device's rate.
 *
 * A plain PCM WAV (the bank after each take, the dub after each render) is
 * read straight into the buffer a slice at a time (readPcmWav); before
 * 1.4.68 each of those held the whole file and a copy of it beside the
 * result, and with an hour's project the page reached 10 GB.
 */
export const decodeAudioBlobUrl = async (blobUrl: string): Promise<AudioBuffer> => {
    const blob = await (await fetch(blobUrl)).blob();
    if (typeof AudioBuffer !== 'undefined') {
      const layout = pcmWavLayout(await blob.slice(0, WAV_HEAD_BYTES).arrayBuffer(), blob.size);
      if (layout) {
        try {
          return await readPcmWav(blob, layout);
        } catch (err) {
          // A rate or length AudioBuffer can't hold: the browser's decoder below.
          if (!(err instanceof DOMException) || err.name !== 'NotSupportedError') throw err;
        }
      }
    }
    return decodeWithBrowser(blob);
};

/** The browser's decoder: a WAV at its own rate, anything else at the device's. */
const decodeWithBrowser = async (blob: Blob): Promise<AudioBuffer> => {
    if (tooBigToDecodeWhole(blob.size)) throw new TooBigToDecodeError(blob.size);
    let arrayBuffer = await blob.arrayBuffer();
    const rate = wavSampleRate(arrayBuffer);
    if (rate && typeof OfflineAudioContext !== 'undefined') {
      try {
        // An offline context decodes at the rate it is made with and needs no audio device.
        // It takes the bytes; the device decode below reads them again if it has to.
        return await new OfflineAudioContext(1, 1, rate).decodeAudioData(arrayBuffer);
      } catch {
        // A rate the browser can't make a context at: decode at the device's rate below.
        arrayBuffer = await blob.arrayBuffer();
      }
    }
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    try {
      return await audioContext.decodeAudioData(arrayBuffer);
    } finally {
      if (audioContext.state !== 'closed') {
        await audioContext.close();
      }
    }
};

/** Where a file's bytes are, as a Worker can be told: a Blob, or a file the server keeps (`url`, `size` bytes). */
export type ByteOrigin = { blob: Blob } | { url: string; size: number };

/** Where a file's bytes come from: a Blob in the page, or a file the server keeps (read with a Range). */
export type ByteSource = { size: number; bytes(start: number, end: number): Promise<ArrayBuffer>; origin?: ByteOrigin };

export const blobBytes = (blob: Blob): ByteSource => ({ size: blob.size, bytes: (start, end) => blob.slice(start, end).arrayBuffer(), origin: { blob } });

/** The bytes `origin` names. */
export const bytesOf = (origin: ByteOrigin): ByteSource => ('blob' in origin ? blobBytes(origin.blob) : httpBytes(origin.url, origin.size));

/** A file on the server that could not be read; `status` 404 when the server no longer has it. */
export class HttpBytesError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`The original could not be read (${status}).`);
    this.name = 'HttpBytesError';
    this.status = status;
  }
}

/** A file on the server, `size` bytes long, read a Range at a time. */
export const httpBytes = (url: string, size: number): ByteSource => ({
  size,
  origin: { url, size },
  async bytes(start, end) {
    if (end <= start) return new ArrayBuffer(0);
    const response = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
    if (!response.ok) throw new HttpBytesError(response.status);
    const body = await response.arrayBuffer();
    // A server that ignores the Range sends the whole file: take the part asked for.
    return response.status === 206 ? body : body.slice(start, end);
  },
});

/** `count` frames of interleaved PCM as one array per channel (the first `only`), as readPcmWav would put them in a buffer. */
const deinterleave = (bytes: ArrayBuffer, count: number, channels: number, float: boolean, only = channels): Float32Array[] => {
  const out = Array.from({ length: only }, () => new Float32Array(count));
  if (float) {
    const samples = new Float32Array(bytes, 0, count * channels);
    for (let i = 0; i < count; i++) for (let ch = 0; ch < only; ch++) out[ch][i] = samples[i * channels + ch];
  } else {
    const samples = new Int16Array(bytes, 0, count * channels);
    for (let i = 0; i < count; i++) {
      for (let ch = 0; ch < only; ch++) {
        const v = samples[i * channels + ch];
        out[ch][i] = v * (v < 0 ? FROM_NEGATIVE : FROM_POSITIVE);
      }
    }
  }
  return out;
};

/**
 * A plain PCM WAV's samples, a stretch at a time, each read a slice of the
 * file: as readPcmWav would put them in a buffer, so what plays from here
 * is what played from the decoded file.
 */
export const wavSamples = (file: Blob | ByteSource, layout: PcmWavLayout): SampleSource => {
  const source = file instanceof Blob ? blobBytes(file) : file;
  const { offset, frames, channels, sampleRate, float } = layout;
  const frameBytes = channels * (float ? 4 : 2);
  return {
    sampleRate,
    length: frames,
    numberOfChannels: channels,
    async read(from: number, to: number) {
      const a = Math.max(0, Math.min(frames, Math.floor(from)));
      const b = Math.max(a, Math.min(frames, Math.ceil(to)));
      const count = b - a;
      if (count === 0) return Array.from({ length: channels }, () => new Float32Array(0));
      const start = offset + a * frameBytes;
      const bytes = await source.bytes(start, start + count * frameBytes);
      if (bytes.byteLength < count * frameBytes) throw new Error('The audio file ended before its samples did.');
      return deinterleave(bytes, count, channels, float);
    },
  };
};

/** What one pass through a plain PCM WAV gives: where its samples are, its peaks, and (asked for) its gate levels. */
export interface PcmScan {
  layout: PcmWavLayout;
  peaks: Peaks;
  levels: { levels: Float32Array; hop: number } | null;
}

/**
 * Reads a plain PCM WAV through once, a slice at a time, for its peaks and,
 * with `levels`, the gate levels speech is found by (the loudest channel in
 * each GATE_FRAME_SECONDS). Null for a file that isn't plain PCM WAV.
 */
export const scanPcm = async (file: ByteSource, { levels = false }: { levels?: boolean } = {}): Promise<PcmScan | null> => {
  const layout = pcmWavLayout(await file.bytes(0, Math.min(file.size, WAV_HEAD_BYTES)), file.size);
  if (!layout) return null;
  const { offset, frames, channels, sampleRate, float } = layout;
  const builder = peaksBuilder(sampleRate, frames);
  const hop = Math.max(1, Math.round(GATE_FRAME_SECONDS * sampleRate));
  const gate = levels ? new Float32Array(Math.ceil(frames / hop)) : null;
  const frameBytes = channels * (float ? 4 : 2);
  // Whole gate frames per slice, so no frame's level is split between two reads.
  const framesPerSlice = Math.max(hop, Math.floor(WAV_SLICE_BYTES / frameBytes / hop) * hop);
  for (let frame = 0; frame < frames; frame += framesPerSlice) {
    const count = Math.min(framesPerSlice, frames - frame);
    const from = offset + frame * frameBytes;
    const bytes = await file.bytes(from, from + count * frameBytes);
    if (bytes.byteLength < count * frameBytes) throw new Error('The audio file ended before its samples did.');
    const data = deinterleave(bytes, count, channels, float, gate ? channels : 1);
    builder.add(data[0]);
    if (gate) {
      // The loudest channel in each frame, as levelsOf reads a decoded buffer.
      for (let i = 0; i < count; i++) {
        const k = ((frame + i) / hop) | 0;
        for (let ch = 0; ch < data.length; ch++) {
          const v = data[ch][i] < 0 ? -data[ch][i] : data[ch][i];
          if (v > gate[k]) gate[k] = v;
        }
      }
    }
  }
  return { layout, peaks: builder.done(), levels: gate && { levels: gate, hop } };
};

/**
 * scanPcm in a Worker, so a long file's minutes of reading leave the page
 * free (2.5 hours of stereo kept the page about 90% busy for ten seconds).
 * Null when there is no Worker here or it could not run, and the page reads
 * the file itself; an error reading the file is the file's, and is thrown.
 */
const scanInWorker = (origin: ByteOrigin, levels: boolean): Promise<PcmScan | null> | null => {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./pcmScanWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  return new Promise<PcmScan | null>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<{ scan?: PcmScan | null; error?: string }>) => {
      worker.terminate();
      if (event.data.error !== undefined) reject(new Error(event.data.error));
      else resolve(event.data.scan ?? null);
    };
    // The Worker itself failed (it could not load): the page reads the file instead.
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      resolve(null);
    };
    worker.postMessage({ origin, levels });
  });
};

/**
 * Audio known by its length and peaks, its samples left in the file: read a
 * slice at a time, each slice's first channel folded into the peaks and let
 * go, so two hours of it never take more than a slice and about 30 MB of
 * peaks (as an AudioBuffer: 1.4 GB). With `levels`, the loudest channel's
 * level per gate frame is kept too, for finding the speech in it
 * (detectSpeechSegments). Null when the file isn't plain PCM WAV.
 */
export const readPcmPeaks = async (
  file: ByteSource,
  { levels = false, blob }: { levels?: boolean; blob?: Blob } = {}
): Promise<StreamedAudio | null> => {
  // Not a WAV the page reads as it is: nothing for a Worker to do.
  if (!pcmWavLayout(await file.bytes(0, Math.min(file.size, WAV_HEAD_BYTES)), file.size)) return null;
  const inWorker = file.origin ? scanInWorker(file.origin, levels) : null;
  const scan = (inWorker && (await inWorker)) ?? (await scanPcm(file, { levels }));
  if (!scan) return null;
  const { layout } = scan;
  const audio: StreamedAudio = {
    kind: 'streamed',
    ...(blob && { blob }),
    duration: layout.frames / layout.sampleRate,
    sampleRate: layout.sampleRate,
    length: layout.frames,
    numberOfChannels: layout.channels,
    peaks: scan.peaks,
    samples: wavSamples(file, layout),
    ...(scan.levels && { levels: scan.levels }),
  };
  // Zoomed in past the finest blocks, a wave asks for the samples it shows.
  audio.peaks.detail = (from, to) => detailPeaks(audio, from, to);
  return audio;
};

/**
 * A dub held as its peaks (readPcmPeaks), its samples left in `blob`. A file
 * that isn't plain PCM WAV (an MP3 dub) is decoded once for its peaks, and
 * the samples let go.
 */
export const readStreamedAudio = async (blob: Blob): Promise<StreamedAudio> => {
  const streamed = await readPcmPeaks(blobBytes(blob), { blob });
  if (streamed) return streamed;
  const buffer = await decodeWithBrowser(blob);
  const { data: _samples, ...peaks } = computePeaks(buffer);
  return {
    kind: 'streamed',
    blob,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    length: buffer.length,
    numberOfChannels: buffer.numberOfChannels,
    peaks: { ...peaks, data: null },
  };
};

/**
 * Audio to play and draw: a plain PCM WAV (the bank, as Sync writes it) is
 * held as its peaks and read in slices (readStreamedAudio); anything else (an
 * MP3 bank, kept in the format the plan allowed) is decoded whole, as before.
 */
export const readWaveAudio = async (blob: Blob): Promise<WaveAudio> => {
  const streamed = await readPcmPeaks(blobBytes(blob), { blob });
  if (streamed) return streamed;
  const url = URL.createObjectURL(blob);
  try {
    return await decodeAudioBlobUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** readStreamedAudio for a blob URL. */
export const readStreamedAudioUrl = async (blobUrl: string): Promise<StreamedAudio> => readStreamedAudio(await (await fetch(blobUrl)).blob());

/** The samples of `audio`, decoded from its file when only its peaks are held: for the few things that need them (the voice changer, a save). */
export const decodeWaveAudio = async (audio: WaveAudio): Promise<AudioBuffer> => {
  if (!isStreamedAudio(audio)) return audio;
  if (!audio.blob) throw new Error('This audio is read from the server a stretch at a time and cannot be decoded whole.');
  const url = URL.createObjectURL(audio.blob);
  try {
    return await decodeAudioBlobUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
};

/**
 * [start, end) seconds of `audio`, every channel, at its own rate, as a
 * small AudioBuffer: read from its file when only its peaks are held. For
 * whatever needs a stretch of the original (a speaker's clip, a render's
 * clip of the original) without the rest of it.
 */
export const readRange = async (audio: WaveAudio, start: number, end: number): Promise<AudioBuffer> => {
  const rate = audio.sampleRate;
  const a = Math.max(0, Math.min(audio.length, Math.floor(start * rate)));
  const b = Math.max(a + 1, Math.min(audio.length, Math.ceil(end * rate)));
  const out = new AudioBuffer({ numberOfChannels: audio.numberOfChannels, length: Math.max(1, b - a), sampleRate: rate });
  if (!isStreamedAudio(audio)) {
    for (let ch = 0; ch < audio.numberOfChannels; ch++) out.copyToChannel(audio.getChannelData(ch).subarray(a, b), ch);
    return out;
  }
  if (!audio.samples) throw new Error('This audio cannot be read a stretch at a time.');
  const channels = await audio.samples.read(a, b);
  channels.forEach((data, ch) => out.copyToChannel(data, ch));
  return out;
};

/** The file extension for an audio blob, from its type: a WAV is saved as .wav and an MP3 as .mp3. */
export const audioFileExtension = (blob: Blob): string =>
  /wav|wave/i.test(blob.type) ? 'wav' : /flac/i.test(blob.type) ? 'flac' : /ogg|opus/i.test(blob.type) ? 'ogg' : 'mp3';

/**
 * Converts an AudioBuffer to a WAV Blob.
 */
export const audioBufferToWav = (buffer: AudioBuffer): Blob => {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const bufferArr = new ArrayBuffer(length);
  const view = new DataView(bufferArr);
  const channels = [];
  let i;
  let sample;
  let offset = 0;
  let pos = 0;

  // write RIFF chunk descriptor
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + buffer.length * numOfChan * 2, true);
  writeString(view, 8, 'WAVE');

  // write fmt sub-chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numOfChan, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2 * numOfChan, true);
  view.setUint16(32, numOfChan * 2, true);
  view.setUint16(34, 16, true);

  // write data sub-chunk
  writeString(view, 36, 'data');
  view.setUint32(40, buffer.length * numOfChan * 2, true);

  // write the PCM samples
  for(i = 0; i < buffer.numberOfChannels; i++)
    channels.push(buffer.getChannelData(i));

  offset = 44;
  while(pos < buffer.length){
    for(i = 0; i < numOfChan; i++){
      // Chromium decodes a 16-bit sample as n / 32768 below zero and n / 32767 above it;
      // this is the exact inverse, rounded (truncating moved a quarter of all samples by
      // one step), so decoded 16-bit audio is written back bit for bit.
      sample = Math.max(-1, Math.min(1, channels[i][pos]));
      sample = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
      view.setInt16(offset, sample, true);
      offset += 2;
    }
    pos++;
  }

  return new Blob([view], { type: 'audio/wav' });
};

/**
 * Creates a WAV Blob from raw PCM 16-bit data.
 * Used for Gemini TTS output which provides raw PCM.
 */
export const createWavBlobFromPcm = (pcmData: Uint8Array, sampleRate: number = 24000, numChannels: number = 1): Blob => {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  
  // RIFF identifier
  writeString(view, 0, 'RIFF');
  // file length
  view.setUint32(4, 36 + pcmData.length, true);
  // RIFF type
  writeString(view, 8, 'WAVE');
  // format chunk identifier
  writeString(view, 12, 'fmt ');
  // format chunk length
  view.setUint32(16, 16, true);
  // sample format (1 is PCM)
  view.setUint16(20, 1, true);
  // channel count
  view.setUint16(22, numChannels, true);
  // sample rate
  view.setUint32(24, sampleRate, true);
  // byte rate (sampleRate * blockAlign)
  view.setUint32(28, sampleRate * numChannels * 2, true);
  // block align (channel count * bytes per sample)
  view.setUint16(32, numChannels * 2, true);
  // bits per sample
  view.setUint16(34, 16, true);
  // data chunk identifier
  writeString(view, 36, 'data');
  // data chunk length
  view.setUint32(40, pcmData.length, true);

  // Combine header and data
  return new Blob([view, pcmData], { type: 'audio/wav' });
};

function writeString(view: DataView, offset: number, string: string){
  for (let i = 0; i < string.length; i++){
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

/** Each AudioBuffer's 5 ms peaks, read once: moving a slider re-runs only the gate. */
const levelCache = new WeakMap<AudioBuffer, { levels: Float32Array; hop: number }>();

const levelsOf = (audio: WaveAudio) => {
  // An original held as its peaks had its levels read with them.
  if (isStreamedAudio(audio)) return audio.levels ?? { levels: new Float32Array(0), hop: 1 };
  const buffer = audio;
  const cached = levelCache.get(buffer);
  if (cached) return cached;
  let merged: { levels: Float32Array; hop: number } | null = null;
  // The loudest channel in each frame, so a voice panned to one side still opens the gate.
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const read = peakLevels(buffer.getChannelData(channel), buffer.sampleRate, GATE_FRAME_SECONDS);
    if (!merged) merged = read;
    else for (let i = 0; i < merged.levels.length; i++) merged.levels[i] = Math.max(merged.levels[i], read.levels[i]);
  }
  const result = merged ?? { levels: new Float32Array(0), hop: 1 };
  levelCache.set(buffer, result);
  return result;
};

/**
 * Splits the audio into speech segments with REAPER's Dynamic split gate
 * (server/lib/silenceGate.js): a segment opens above `openDb`, closes once the
 * level stays `hysteresisDb` below that for `minSilence`, anything shorter
 * than `minSlice` is dropped, and each segment keeps its pads where they
 * don't run into the next one.
 */
export const detectSpeechSegments = (
  buffer: WaveAudio,
  options?: AudioAnalysisOptions
): AudioSegment[] => {
  const gate = options?.gate ?? gateFromSensitivity(options?.sensitivity ?? 50);
  const { levels, hop } = levelsOf(buffer);
  const frameSeconds = hop / buffer.sampleRate;
  const sounds = gateSounds(levels, {
    openDb: gate.openDb,
    hysteresisDb: gate.hysteresisDb,
    minSilenceFrames: gate.minSilence / frameSeconds,
  })
    .map(({ from, to }) => ({ start: from * frameSeconds, end: Math.min(buffer.duration, to * frameSeconds) }))
    .filter((sound) => sound.end - sound.start >= gate.minSlice);

  return sounds.map((sound, index) => {
    const before = index > 0 ? sounds[index - 1].end : 0;
    const after = index < sounds.length - 1 ? sounds[index + 1].start : buffer.duration;
    const startTime = Number(Math.max(before, sound.start - gate.leadPad).toFixed(3));
    const endTime = Number(Math.min(after, sound.end + gate.trailPad).toFixed(3));
    return { id: index + 1, startTime, endTime, duration: Number((endTime - startTime).toFixed(3)) };
  });
};

/**
 * Re-analyzes an existing AudioBuffer at a new sensitivity setting,
 * preserving any already transcribed / translated dialogue text from previous segments.
 */
export const resegmentAudioBuffer = (
  buffer: WaveAudio,
  sensitivity: number,
  previousSegments: AudioSegment[] = [],
  gate: PauseGate | null = null
): AudioSegment[] => {
  // Transcribed cues are timed by ElevenLabs word timestamps. Re-cutting them
  // on local VAD boundaries keeps only one cue's text per new segment and
  // silently drops the rest of the transcript, so they are never re-cut here.
  const hasTranscript = previousSegments.some(
    (seg) => (seg.textSource || seg.textTarget || '').trim().length > 0
  );
  if (hasTranscript) return previousSegments;

  const newSegments = detectSpeechSegments(buffer, { sensitivity, gate });

  if (previousSegments.length === 0 || newSegments.length === 0) {
    return newSegments;
  }

  // Smart text mapping: transfer existing textSource, textTarget, emotion, and speaker
  return newSegments.map((newSeg) => {
    const newMid = (newSeg.startTime + newSeg.endTime) / 2;

    // Find previous segment that contains the midpoint of this new segment
    const matchedPrev = previousSegments.find(
      (prev) => newMid >= prev.startTime && newMid <= prev.endTime
    ) || previousSegments.find(
      // Or has greatest overlap
      (prev) =>
        Math.max(0, Math.min(newSeg.endTime, prev.endTime) - Math.max(newSeg.startTime, prev.startTime)) > 0.1
    );

    if (matchedPrev) {
      return {
        ...newSeg,
        textSource: matchedPrev.textSource,
        textTarget: matchedPrev.textTarget,
        emotion: matchedPrev.emotion,
        speaker: matchedPrev.speaker,
        speedRate: matchedPrev.speedRate,
      };
    }

    return newSeg;
  });
};

export type VoiceEffectPreset = 'deep' | 'high' | 'robot' | 'radio' | 'studio' | 'whisper';

/**
 * Applies client-side audio DSP voice modulation to an AudioBuffer
 * using Web Audio OfflineAudioContext.
 */
export const applyVoiceEffectToBuffer = async (
  sourceBuffer: AudioBuffer,
  effect: VoiceEffectPreset
): Promise<AudioBuffer> => {
  const sampleRate = sourceBuffer.sampleRate;
  const numChannels = sourceBuffer.numberOfChannels;

  // For pitch-shifting via playback rate resampling:
  let rate = 1.0;
  if (effect === 'deep') rate = 0.82; // Lower pitch
  if (effect === 'high') rate = 1.22; // Higher pitch

  const targetLength = Math.ceil(sourceBuffer.length / rate);
  const offlineCtx = new OfflineAudioContext(numChannels, targetLength, sampleRate);

  // Buffer source
  const source = offlineCtx.createBufferSource();
  source.buffer = sourceBuffer;
  source.playbackRate.value = rate;

  let lastNode: AudioNode = source;

  if (effect === 'deep') {
    // Warm low-shelf boost + gentle high rolloff
    const bass = offlineCtx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 220;
    bass.gain.value = 7.0;

    const highRolloff = offlineCtx.createBiquadFilter();
    highRolloff.type = 'lowpass';
    highRolloff.frequency.value = 5500;

    lastNode.connect(bass);
    bass.connect(highRolloff);
    lastNode = highRolloff;
  } else if (effect === 'high') {
    // High-shelf boost for crisp youthful timbre
    const treble = offlineCtx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 2800;
    treble.gain.value = 6.0;

    const lowCut = offlineCtx.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 180;

    lastNode.connect(treble);
    treble.connect(lowCut);
    lastNode = lowCut;
  } else if (effect === 'radio') {
    // Telephone / Vintage Transceiver bandpass (350Hz - 3400Hz)
    const hp = offlineCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;

    const lp = offlineCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;

    const peak = offlineCtx.createBiquadFilter();
    peak.type = 'peaking';
    peak.frequency.value = 1600;
    peak.gain.value = 5;

    lastNode.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    lastNode = peak;
  } else if (effect === 'robot') {
    // Metallic vocoder / ring modulation emulation
    const comb = offlineCtx.createBiquadFilter();
    comb.type = 'peaking';
    comb.frequency.value = 440;
    comb.Q.value = 12;
    comb.gain.value = 12;

    const comb2 = offlineCtx.createBiquadFilter();
    comb2.type = 'peaking';
    comb2.frequency.value = 880;
    comb2.Q.value = 10;
    comb2.gain.value = 8;

    lastNode.connect(comb);
    comb.connect(comb2);
    lastNode = comb2;
  } else if (effect === 'studio') {
    // Broadcast voice: rumble cut + air presence
    const rumble = offlineCtx.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 75;

    const air = offlineCtx.createBiquadFilter();
    air.type = 'peaking';
    air.frequency.value = 3400;
    air.gain.value = 4.0;
    air.Q.value = 1.0;

    lastNode.connect(rumble);
    rumble.connect(air);
    lastNode = air;
  } else if (effect === 'whisper') {
    // Breath airy texture
    const hp = offlineCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;

    const air = offlineCtx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 4500;
    air.gain.value = 7.0;

    lastNode.connect(hp);
    hp.connect(air);
    lastNode = air;
  }

  // Master compressor to prevent clipping
  const compressor = offlineCtx.createDynamicsCompressor();
  compressor.threshold.value = -12;
  compressor.knee.value = 20;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;

  lastNode.connect(compressor);
  compressor.connect(offlineCtx.destination);

  source.start(0);
  return await offlineCtx.startRendering();
};


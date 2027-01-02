import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { config } from '../env.js';
import { logger } from '../logger.js';
import { ApiError } from '../errors.js';
import { cancelledError } from './http.js';

/** Container/codec extensions ElevenLabs accepts directly. */
export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wma', '.aiff', '.aif', '.amr',
]);

export const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mov', '.mkv', '.webm', '.avi', '.wmv', '.flv', '.m4v', '.mpeg', '.mpg', '.3gp', '.ts', '.mxf', '.mts', '.m2ts',
]);

export const isVideoFile = (filename = '', mimetype = '') =>
  SUPPORTED_VIDEO_EXTENSIONS.has(path.extname(filename).toLowerCase()) ||
  String(mimetype).startsWith('video/');

export const isSupportedMedia = (filename = '', mimetype = '') => {
  const ext = path.extname(filename).toLowerCase();
  if (SUPPORTED_AUDIO_EXTENSIONS.has(ext) || SUPPORTED_VIDEO_EXTENSIONS.has(ext)) return true;
  return String(mimetype).startsWith('audio/') || String(mimetype).startsWith('video/');
};

/**
 * Resolves the ffmpeg binary. `ffmpeg-static` ships one, but the package is an
 * optional dependency, so a system ffmpeg on PATH is accepted as a fallback and
 * "no ffmpeg at all" is a supported (degraded) state rather than a failure.
 */
let ffmpegPathPromise = null;

const resolveFfmpeg = async () => {
  if (ffmpegPathPromise) return ffmpegPathPromise;

  ffmpegPathPromise = (async () => {
    try {
      const mod = await import('ffmpeg-static');
      const binary = mod.default || mod;
      if (binary && fs.existsSync(binary)) return binary;
    } catch {
      // ffmpeg-static not installed — fall through to PATH lookup.
    }

    const onPath = await new Promise((resolve) => {
      const probe = spawn('ffmpeg', ['-version'], { stdio: 'ignore' });
      probe.on('error', () => resolve(false));
      probe.on('close', (code) => resolve(code === 0));
    });

    return onPath ? 'ffmpeg' : null;
  })();

  return ffmpegPathPromise;
};

export const ffmpegAvailable = async () => Boolean(await resolveFfmpeg());

/** The ffmpeg binary's path, or null when there is none. */
export const ffmpegBinary = () => resolveFfmpeg();

/** Runs ffmpeg; aborting `signal` stops it at once and rejects with a cancelled error. */
const run = (binary, args, { signal } = {}) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelledError('ffmpeg'));
    const child = spawn(binary, args);
    const onAbort = () => {
      child.kill('SIGKILL');
      reject(cancelledError('ffmpeg'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('close', () => signal?.removeEventListener('abort', onAbort));
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-600)}`));
    });
  });

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const stillFit = (size, contain = false) => {
  if (!size) return 'pad=ceil(iw/2)*2:ceil(ih/2)*2';
  const width = even(size.width);
  const height = even(size.height);
  // Contain: the whole picture shows (a screen shot keeps its edges), on black.
  if (contain) return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`;
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
};

/**
 * Encode a still as a silent, seekable clip that the editor and exports can use directly.
 * With `size`, the still is scaled and cropped to fill exactly that picture (the timeline's shape).
 */
export const stillToMp4 = async ({ bytes, type }, seconds, { binary, signal, size, contain = false }) => {
  const id = randomUUID();
  const input = path.join(os.tmpdir(), `dhvani-${id}.${type.split('/')[1]}`);
  const output = path.join(os.tmpdir(), `dhvani-${id}.mp4`);
  try {
    await fs.promises.writeFile(input, bytes, { signal });
    await run(binary, [
      '-hide_banner', '-loglevel', 'error', '-i', input,
      '-vf', `trim=end_frame=1,${stillFit(size, contain)},setsar=1,tpad=stop_mode=clone:stop_duration=${seconds}`,
      '-t', String(seconds), '-r', '30', '-an', '-c:v', 'libx264', '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output,
    ], { signal });
    return await fs.promises.readFile(output, { signal });
  } finally {
    await Promise.all([input, output].map((file) => fs.promises.rm(file, { force: true }).catch(() => {})));
  }
};

/** Runs ffmpeg with `input` on stdin and resolves with everything it wrote to stdout. */
const pipe = (binary, args, input, { signal } = {}) =>
  new Promise((resolve, reject) => {
    // An aborted `signal` ends ffmpeg too, and rejects with an AbortError.
    const child = spawn(binary, args, { signal });
    const out = [];
    let stderr = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    // ffmpeg can exit before reading all of stdin; the exit code reports why.
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-600)}`));
    });
    child.stdin.end(input);
  });

/**
 * Reads an ElevenLabs `output_format` such as `mp3_44100_128`, `pcm_24000`
 * or `ulaw_8000`. Returns null for formats Dhvani cannot decode and re-encode.
 */
export const parseOutputFormat = (outputFormat = '') => {
  const match = /^(mp3|pcm|ulaw|alaw)_(\d+)(?:_(\d+))?$/.exec(String(outputFormat));
  if (!match) return null;
  return { codec: match[1], sampleRate: Number(match[2]), bitrate: match[3] ? Number(match[3]) : null };
};

/** ffmpeg's raw format name for the headerless codecs. */
const RAW_FORMAT = { pcm: 's16le', ulaw: 'mulaw', alaw: 'alaw' };

const pcm16ToFloat = (buffer) => {
  const samples = new Float32Array(Math.floor(buffer.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = buffer.readInt16LE(i * 2) / 32768;
  return samples;
};

/**
 * The inverse of pcm16ToFloat, so 16-bit audio decoded and written back is
 * the same audio bit for bit: one scale for both signs, clamped to the range.
 */
const floatToPcm16 = (samples) => {
  const buffer = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), i * 2);
  }
  return buffer;
};

const floatBytes = (samples) => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);

/**
 * Decodes one ElevenLabs audio response to mono float samples at the format's
 * sample rate. 16-bit PCM needs no ffmpeg; everything else does, and without
 * it this throws so the caller can fall back.
 */
export const decodeAudio = async (buffer, outputFormat) => {
  const format = parseOutputFormat(outputFormat);
  if (!format) throw new Error(`Cannot decode the ${outputFormat} format.`);
  if (format.codec === 'pcm') return pcm16ToFloat(buffer);

  const binary = await resolveFfmpeg();
  if (!binary) throw new Error('ffmpeg is not available.');

  const inputArgs = format.codec === 'mp3' ? [] : ['-f', RAW_FORMAT[format.codec], '-ar', String(format.sampleRate), '-ac', '1'];
  const raw = await pipe(
    binary,
    ['-hide_banner', '-loglevel', 'error', ...inputArgs, '-i', 'pipe:0', '-ac', '1', '-ar', String(format.sampleRate), '-f', 'f32le', 'pipe:1'],
    buffer
  );
  // Copy out of the pooled Buffer so the Float32Array is aligned.
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
};

/** Any audio file in memory (MP3, WAV) as float samples with its `channels` interleaved, at `sampleRate`. */
export const decodeInterleaved = async (buffer, { sampleRate, channels }) => {
  const binary = await resolveFfmpeg();
  if (!binary) throw new Error('ffmpeg is not available.');
  const raw = await pipe(binary, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-ac', String(channels), '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1'], buffer);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
};

/** The sound of any audio or video file as mono float samples at `sampleRate`. The file is only read. */
export const decodeFile = async (inputPath, sampleRate) => {
  const binary = await resolveFfmpeg();
  if (!binary) throw new Error('ffmpeg is not available.');
  const raw = await pipe(binary, ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1']);
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
};

/** Encodes mono float samples back to the ElevenLabs `outputFormat` they were decoded from. */
export const encodeAudio = async (samples, outputFormat) => {
  const format = parseOutputFormat(outputFormat);
  if (!format) throw new Error(`Cannot encode the ${outputFormat} format.`);
  if (format.codec === 'pcm') return floatToPcm16(samples);

  const binary = await resolveFfmpeg();
  if (!binary) throw new Error('ffmpeg is not available.');

  const inputArgs = ['-f', 'f32le', '-ar', String(format.sampleRate), '-ac', '1', '-i', 'pipe:0'];
  const common = ['-hide_banner', '-loglevel', 'error'];

  if (format.codec !== 'mp3') {
    return pipe(binary, [...common, ...inputArgs, '-f', RAW_FORMAT[format.codec], 'pipe:1'], floatBytes(samples));
  }

  // MP3 goes through a file rather than stdout: ffmpeg can only write the
  // Xing/LAME header (exact duration, gapless trim) to a seekable output.
  const outputPath = path.join(os.tmpdir(), `dhvani-${randomUUID()}.mp3`);
  try {
    await pipe(
      binary,
      [
        ...common, ...inputArgs,
        '-c:a', 'libmp3lame',
        '-b:a', `${format.bitrate || 128}k`,
        '-map_metadata', '-1',
        '-id3v2_version', '0',
        '-write_id3v1', '0',
        '-y', outputPath,
      ],
      floatBytes(samples)
    );
    return await fs.promises.readFile(outputPath);
  } finally {
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
  }
};

/** A WAV's sample rate, read from its fmt chunk; null when the buffer isn't a WAV. */
const wavSampleRate = (buffer) => {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  for (let at = 12; at + 16 <= buffer.length; at += 8 + buffer.readUInt32LE(at + 4) + (buffer.readUInt32LE(at + 4) % 2)) {
    if (buffer.toString('ascii', at, at + 4) === 'fmt ') return buffer.readUInt32LE(at + 12);
  }
  return null;
};

/**
 * A finished dub as MP3, for the user who asked to save it that way: its own
 * sample rate and channels, nothing resampled or remixed, at the highest
 * bitrate MP3 has for that rate (320 kbps from 32 kHz up, else 160).
 */
export const wavToMp3 = async (wav, { signal } = {}) => {
  const sampleRate = wavSampleRate(wav);
  if (!sampleRate) throw new ApiError('That is not a WAV file.', { status: 400, code: 'bad_wav' });
  const binary = await resolveFfmpeg();
  if (!binary) throw new ApiError('Saving as MP3 needs ffmpeg. Install ffmpeg and try again.', { status: 503, code: 'ffmpeg_missing' });
  const id = randomUUID();
  const inputPath = path.join(os.tmpdir(), `dhvani-${id}.wav`);
  const outputPath = path.join(os.tmpdir(), `dhvani-${id}.mp3`);
  try {
    await fs.promises.writeFile(inputPath, wav);
    // A file, not stdout: ffmpeg can only write the Xing/LAME header (exact duration) to a seekable output.
    await run(
      binary,
      [
        '-hide_banner', '-loglevel', 'error',
        '-i', inputPath,
        '-c:a', 'libmp3lame',
        '-b:a', sampleRate >= 32000 ? '320k' : '160k',
        '-map_metadata', '-1',
        '-y', outputPath,
      ],
      { signal }
    );
    return await fs.promises.readFile(outputPath);
  } finally {
    await fs.promises.rm(inputPath, { force: true }).catch(() => {});
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
  }
};

/**
 * Plays mono float samples at `rate` times their speed with their pitch kept
 * (ffmpeg's atempo), for a line the user stretched in Edit timing. Nothing is
 * resampled: the samples go in and come out at `sampleRate`, as 32-bit float.
 */
export const timeStretch = async (samples, sampleRate, rate, { signal } = {}) => {
  const binary = await resolveFfmpeg();
  if (!binary) throw new Error('Stretching a line needs ffmpeg. Install ffmpeg and try again.');
  const raw = await pipe(
    binary,
    [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'f32le', '-ar', String(sampleRate), '-ac', '1', '-i', 'pipe:0',
      '-af', `atempo=${Number(rate).toFixed(6)}`,
      '-f', 'f32le', '-ar', String(sampleRate), '-ac', '1', 'pipe:1',
    ],
    floatBytes(samples),
    { signal }
  );
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
};

/**
 * How each upload format is written. FLAC and WAV hold the very same 16 kHz
 * samples (FLAC is lossless, about half the size) and start at the same
 * instant; MP3 is smaller but lossy, and its encoder delay can move word
 * times by a few hundredths of a second.
 */
const UPLOAD_CODECS = {
  // 16-bit like the WAV: left alone, ffmpeg's FLAC picks 24-bit and the samples no longer match.
  flac: { ext: '.flac', mime: 'audio/flac', args: ['-sample_fmt', 's16', '-c:a', 'flac', '-compression_level', '5'] },
  wav: { ext: '.wav', mime: 'audio/wav', args: ['-c:a', 'pcm_s16le'] },
  mp3: { ext: '.mp3', mime: 'audio/mpeg', args: ['-c:a', 'libmp3lame', '-b:a', '64k'] },
};

/** The most bytes Node reads whole into one Buffer (fs.readFile refuses more). */
export const WHOLE_READ_MAX_BYTES = 2 ** 31 - 1;

/**
 * A file read whole, to send to a provider. Only an original whose sound
 * could not be taken out first is ever this big (a 9 GB video): Node cannot
 * read it whole, so it is refused with what to do (errorPopup.ts
 * too_big_to_send) in place of Node's own "greater than 2 GiB".
 */
export const readWholeToSend = async (filePath) => {
  const { size } = await fs.promises.stat(filePath);
  if (size > WHOLE_READ_MAX_BYTES) {
    throw new ApiError(`This file is ${(size / 1e9).toFixed(1)} GB, too big to send as it is.`, {
      status: 413,
      code: 'too_big_to_send',
      details: { bytes: size },
    });
  }
  return fs.promises.readFile(filePath);
};

/** The file type of an extracted track, from its path. */
export const uploadMimeOf = (filePath) =>
  Object.values(UPLOAD_CODECS).find((codec) => filePath.toLowerCase().endsWith(codec.ext))?.mime || 'audio/wav';

/**
 * Extracts a mono 16 kHz track from a video, for transcription only: FLAC
 * (default), WAV or MP3, as config.elevenlabs.uploadFormat says.
 *
 * The source file is opened read-only and never rewritten, so the user's
 * original video is untouched. Returns `null` when ffmpeg is unavailable or
 * extraction fails, letting the caller upload the original container instead.
 */
export const extractAudioTrack = async (inputPath, { onStatus, signal, format = config.elevenlabs.uploadFormat } = {}) => {
  if (!config.extractAudioFromVideo) return null;

  const binary = await resolveFfmpeg();
  if (!binary) {
    logger.warn('ffmpeg not found — uploading the original media file to ElevenLabs instead.');
    return null;
  }

  const codec = UPLOAD_CODECS[format] || UPLOAD_CODECS.flac;
  const outputPath = path.join(os.tmpdir(), `dhvani-${randomUUID()}${codec.ext}`);

  try {
    onStatus?.('Extracting audio track from video...');
    await run(binary, [
      '-hide_banner',
      '-loglevel', 'error',
      '-i', inputPath,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      ...codec.args,
      '-y', outputPath,
    ], { signal });

    const stats = await fs.promises.stat(outputPath);
    if (stats.size < 1024) throw new Error('extracted audio track is empty');

    return outputPath;
  } catch (err) {
    // A cancelled transcription stops here; it never falls back to uploading the video.
    if (signal?.aborted) {
      await fs.promises.rm(outputPath, { force: true }).catch(() => {});
      throw cancelledError('ffmpeg');
    }
    logger.warn(`Audio extraction failed (${err.message}); falling back to the original file.`);
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
    return null;
  }
};

/**
 * The sound of `inputPath` as a FLAC at its own rate (at most 48 kHz) and
 * channels (at most stereo), for stem separation: music needs the full
 * band, unlike transcription's 16 kHz mono. Lossless, so nothing is lost
 * on the way. The source file is opened read-only. Null when there is no
 * ffmpeg (the caller then sends the file as it is).
 */
export const extractMusicTrack = async (inputPath, { signal } = {}) => {
  const binary = await resolveFfmpeg();
  if (!binary) return null;
  const outputPath = path.join(os.tmpdir(), `dhvani-${randomUUID()}.flac`);
  try {
    await run(binary, ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-ac', '2', '-c:a', 'flac', '-sample_fmt', 's16', '-y', outputPath], { signal });
    const stats = await fs.promises.stat(outputPath);
    if (stats.size < 1024) throw new Error('the extracted sound is empty');
    return outputPath;
  } catch (err) {
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
    if (signal?.aborted) throw cancelledError('ffmpeg');
    throw new ApiError(`The video's sound could not be read for separation (${err.message}).`, { status: 422, code: 'extract_failed' });
  }
};

/**
 * The first audio track of `inputPath` as a 16-bit PCM WAV at `outputPath`,
 * at its own sample rate and with its own channels: for the app to read the
 * original a stretch at a time instead of decoding all of it. Nothing else
 * is done to it. Null when there is no ffmpeg.
 */
export const extractOriginalWav = async (inputPath, outputPath, { signal, clipDuration } = {}) => {
  const binary = await resolveFfmpeg();
  if (!binary) return null;
  // Timeline audio starts at the video's time zero, including any leading silence.
  const timing = clipDuration === undefined ? [] : ['-af', 'aresample=async=1:first_pts=0', '-t', String(clipDuration)];
  try {
    await run(binary, ['-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-map', '0:a:0', ...timing, '-c:a', 'pcm_s16le', '-f', 'wav', '-y', outputPath], { signal });
  } catch (err) {
    if (clipDuration !== undefined && /Stream map .* matches no streams/.test(err.message)) {
      throw new ApiError('The video has no audio track.', { status: 422, code: 'no_audio' });
    }
    throw err;
  }
  return outputPath;
};

/**
 * The stretch of `inputPath` from `start` to `end` seconds as a small mono MP3,
 * for a model to listen to. It is only heard, never played or kept.
 */
export const cutAudioClip = async (inputPath, start, end, { signal } = {}) => {
  const binary = await resolveFfmpeg();
  if (!binary) {
    throw new ApiError('ffmpeg is needed to cut the source audio and was not found.', {
      status: 501,
      code: 'ffmpeg_missing',
    });
  }

  const outputPath = path.join(os.tmpdir(), `dhvani-clip-${randomUUID()}.mp3`);
  try {
    await run(binary, [
      '-hide_banner',
      '-loglevel', 'error',
      '-ss', String(Math.max(0, start)),
      '-t', String(Math.max(0.1, end - start)),
      '-i', inputPath,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      '-b:a', '64k',
      '-y', outputPath,
    ], { signal });
    return await fs.promises.readFile(outputPath);
  } finally {
    await fs.promises.rm(outputPath, { force: true }).catch(() => {});
  }
};

/**
 * ffmpeg's own report on a file (`-i` with no output): its streams, rates,
 * length and tags, as text. Reads the header only, never decodes. Null when
 * there is no ffmpeg.
 */
export const mediaReport = async (inputPath) => {
  const binary = await resolveFfmpeg();
  if (!binary) return null;
  return new Promise((resolve) => {
    const child = spawn(binary, ['-hide_banner', '-i', inputPath]);
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      if (stderr.length < 64000) stderr += chunk.toString();
    });
    child.on('error', () => resolve(null));
    // It exits 1 ("At least one output file must be specified"); the report is all that's wanted.
    child.on('close', () => resolve(stderr));
  });
};

/** Reads the media duration in seconds, or null when ffmpeg cannot report it. */
export const probeDuration = async (inputPath) => {
  const binary = await resolveFfmpeg();
  if (!binary) return null;

  try {
    const stderr = await run(binary, ['-hide_banner', '-i', inputPath, '-f', 'null', '-']).catch(
      (err) => err.message
    );
    const match = /Duration:\s*(\d+):(\d+):(\d+\.\d+)/.exec(stderr);
    if (!match) return null;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  } catch {
    return null;
  }
};

/**
 * Peak-loudness envelope of `inputPath`: one value per `hopSeconds`, normalised
 * to the file's own peak. Read-only analysis for subtitle timing — the audio is
 * decoded to a pipe and never written anywhere. Resolves null when ffmpeg is
 * missing or the file cannot be decoded, so callers must work without it.
 */
export const loudnessEnvelope = async (inputPath, { hopSeconds = 0.005, sampleRate = 8000, signal } = {}) => {
  const binary = await resolveFfmpeg();
  if (!binary) return null;

  const hop = Math.max(1, Math.round(sampleRate * hopSeconds));
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null);
    const child = spawn(binary, [
      '-v', 'quiet',
      '-i', inputPath,
      '-vn',
      '-ac', '1',
      '-ar', String(sampleRate),
      '-f', 's16le',
      '-',
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    const onAbort = () => child.kill('SIGKILL');
    signal?.addEventListener('abort', onAbort, { once: true });

    const peaks = [];
    let carry = Buffer.alloc(0);
    let top = 0;
    child.stdout.on('data', (chunk) => {
      const data = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const full = Math.floor(data.length / (hop * 2));
      for (let k = 0; k < full; k += 1) {
        let peak = 0;
        for (let i = 0; i < hop; i += 1) {
          const sample = Math.abs(data.readInt16LE((k * hop + i) * 2));
          if (sample > peak) peak = sample;
        }
        peaks.push(peak);
        if (peak > top) top = peak;
      }
      carry = data.subarray(full * hop * 2);
    });
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (code !== 0 || top === 0) return resolve(null);
      const envelope = new Float32Array(peaks.length);
      for (let i = 0; i < peaks.length; i += 1) envelope[i] = peaks[i] / top;
      resolve(envelope);
    });
  });
};

export const assertSupportedMedia = (file) => {
  if (!file) throw new ApiError('No media file was uploaded.', { status: 400, code: 'no_file' });
  if (!isSupportedMedia(file.originalname, file.mimetype)) {
    throw new ApiError(
      `Unsupported file type "${path.extname(file.originalname) || file.mimetype || 'unknown'}". ` +
        'Upload an audio file (mp3, wav, m4a, flac, ogg, opus, aac) or a video file (mp4, mov, mkv, webm, avi).',
      { status: 415, code: 'unsupported_media' }
    );
  }
};

/** Best-effort cleanup of temp files; never throws. */
export const cleanupFiles = async (...paths) => {
  await Promise.all(
    paths.filter(Boolean).map((target) => fs.promises.rm(target, { force: true }).catch(() => {}))
  );
};

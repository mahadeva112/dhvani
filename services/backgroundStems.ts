import JSZip from 'jszip';
import { apiAudioUpload } from './apiClient.ts';
import { AUDIO_CLIP_PREFIX, type AudioFileRecord, type AudioTrack, type SyncEdits } from './syncEditModel.ts';

/**
 * Keep background, as ElevenLabs Dubbing keeps a video's music:
 * ElevenLabs Stem Separation splits the original's sound into stems; the
 * voice stem is left out and the rest (music, sounds) summed into one
 * Background, which goes under the dub as a track. Paid in ElevenLabs
 * credits, so it runs only when the user turns Keep background on, after
 * being told; the credits it took are measured and kept to estimate the
 * next one. Nothing is done to the sound beyond the sum: no ducking, no
 * fades, no level change (see the No hidden audio DSP rule).
 */

/** A stem is the voice when its name says so ("vocals", "voice", "speech", "dialogue"). */
export const isVoiceStem = (name: string) => /vocal|voice|speech|dialog|vox|singing/i.test(name.split('/').pop() ?? name);

/** Audio files in a stems zip: everything but folders and hidden files. */
export const stemFiles = (names: string[]) =>
  names.filter((name) => !name.endsWith('/') && !/(^|\/)(\.|__MACOSX)/.test(name) && /\.(wav|mp3|flac|ogg|opus|m4a|pcm|raw)$/i.test(name));

/** The stems split into the voice and the rest. Throws when none can be told to be the voice, so the voice is never kept under the dub by mistake. */
export const splitStems = (names: string[]) => {
  const files = stemFiles(names);
  const voice = files.filter(isVoiceStem);
  const background = files.filter((name) => !isVoiceStem(name));
  if (voice.length === 0) throw new Error(`ElevenLabs sent ${files.length} stem(s) (${files.join(', ') || 'none'}) and none is named as the voice, so the background could not be kept apart from it.`);
  if (background.length === 0) throw new Error('ElevenLabs sent only the voice: there is no background to keep.');
  return { voice, background };
};

/** Channels summed sample by sample, as long as the longest; a mono stem goes into every channel. Nothing else is done to them. */
export const sumChannels = (stems: Float32Array[][], channels: number): Float32Array[] => {
  const length = Math.max(0, ...stems.flatMap((stem) => stem.map((ch) => ch.length)));
  const out = Array.from({ length: channels }, () => new Float32Array(length));
  for (const stem of stems) {
    for (let c = 0; c < channels; c++) {
      const from = stem[Math.min(c, stem.length - 1)];
      if (!from) continue;
      const to = out[c];
      for (let i = 0; i < from.length; i++) to[i] += from[i];
    }
  }
  return out;
};

/** How many credits a minute of separation took last time (measured), kept on this computer. */
const COST_KEY = 'dhvani_stem_credits_per_minute';
export const savedStemCost = (): number | null => {
  try {
    const n = Number(localStorage.getItem(COST_KEY));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
};
export const saveStemCost = (credits: number, seconds: number) => {
  if (!(credits > 0) || !(seconds > 0)) return;
  try {
    localStorage.setItem(COST_KEY, String(Math.round((credits / (seconds / 60)) * 10) / 10));
  } catch {
    // Not kept: the next estimate says it is not known yet.
  }
};

export interface SeparatedBackground {
  /** The stems that are not the voice, summed: what goes under the dub. */
  background: AudioBuffer;
  stems: string[];
  /** The format ElevenLabs sent the stems in (a plan may refuse WAV). */
  format: string;
}

/**
 * Sends `file` (the project's video or sound) to ElevenLabs Stem Separation
 * once, and sums the stems that are not the voice. `decode` reads a stem
 * file (the app's AudioContext). Never retried by itself: it is paid.
 */
export const separateBackground = async (
  file: Blob,
  fileName: string,
  { apiKey, signal, decode }: { apiKey?: string; signal?: AbortSignal; decode: (data: ArrayBuffer) => Promise<AudioBuffer> }
): Promise<SeparatedBackground> => {
  const form = new FormData();
  form.append('file', file, fileName);
  let format = '';
  const zipBlob = await apiAudioUpload('/elevenlabs/stem-separation', form, {
    keys: { elevenLabsKey: apiKey },
    signal,
    retry: false,
    onHeaders: (headers) => {
      format = headers.get('X-Dhvani-Stem-Format') || '';
    },
  });
  const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
  const names = Object.keys(zip.files);
  const { background } = splitStems(names);
  const buffers: AudioBuffer[] = [];
  for (const name of background) buffers.push(await decode(await zip.file(name)!.async('arraybuffer')));
  const rate = buffers[0].sampleRate;
  if (buffers.some((b) => b.sampleRate !== rate)) throw new Error('The stems came at different sample rates; they were not mixed.');
  const channels = Math.max(...buffers.map((b) => b.numberOfChannels));
  const summed = sumChannels(
    buffers.map((b) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c))),
    channels
  );
  const out = new AudioBuffer({ length: Math.max(1, summed[0]?.length ?? 1), numberOfChannels: channels, sampleRate: rate });
  summed.forEach((data, c) => out.copyToChannel(data, c));
  return { background: out, stems: stemFiles(names), format };
};

/**
 * The kept background is one of Pro's tracks of outside audio (Add Track), so
 * Edit timing, Dub + tracks, Video edit's MP4 and DaVinci have it too: the
 * track `background`, its one clip under this key, the whole file from 0.
 */
export const BACKGROUND_TRACK = 'background';
export const BACKGROUND_KEY = `${AUDIO_CLIP_PREFIX}${BACKGROUND_TRACK}`;
const BACKGROUND_COLOR = '#34d399';

type WithTracks = { syncEdits?: SyncEdits | null; syncAudioTracks?: AudioTrack[] | null; syncAudioFiles?: AudioFileRecord[] | null };

/** The background kept under the dub: its sound, level and mute; null when none is kept. */
export const backgroundOf = (job: WithTracks | null | undefined) => {
  const track = job?.syncAudioTracks?.find((t) => t.id === BACKGROUND_TRACK);
  const edit = job?.syncEdits?.[BACKGROUND_KEY];
  const file = edit?.audio ? job?.syncAudioFiles?.find((f) => f.id === edit.audio!.file) : undefined;
  if (!track || !edit || !file || edit.parts.length === 0) return null;
  return { blob: file.blob, fileId: file.id, gainDb: track.gainDb, muted: edit.parts.every((p) => p.muted) };
};

/** The edits and tracks with the file `file` kept as the background, under the dub from its start, at 0 dB. */
export const keepBackground = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined, file: { id: string; duration: number }, /** V1's pieces, when they were moved: the background plays in them, as the original does. */ runs?: { at: number; from: number; to: number }[] | null) => ({
  edits: {
    ...(edits ?? {}),
    [BACKGROUND_KEY]: {
      audio: { file: file.id, track: BACKGROUND_TRACK },
      locked: true,
      parts: (runs ?? [{ at: 0, from: 0, to: file.duration }]).filter((r) => r.from < file.duration).map((r, n) => ({ id: `${BACKGROUND_KEY}#${n}`, start: r.at, from: r.from, to: Math.min(r.to, file.duration), rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false })),
    },
  } as SyncEdits,
  tracks: [...(tracks ?? []).filter((t) => t.id !== BACKGROUND_TRACK), { id: BACKGROUND_TRACK, name: 'Background', color: BACKGROUND_COLOR, gainDb: 0 }],
});

/** Its level (the track's) or mute (its parts'); null when there is no background or nothing changes. */
export const changeBackground = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined, patch: { gainDb?: number; muted?: boolean }) => {
  const edit = edits?.[BACKGROUND_KEY];
  const track = tracks?.find((t) => t.id === BACKGROUND_TRACK);
  if (!edit || !track) return null;
  const gainDb = patch.gainDb ?? track.gainDb;
  const muted = patch.muted ?? edit.parts.every((p) => p.muted);
  if (gainDb === track.gainDb && muted === edit.parts.every((p) => p.muted)) return null;
  return {
    edits: { ...edits, [BACKGROUND_KEY]: { ...edit, parts: edit.parts.map((p) => ({ ...p, muted })) } } as SyncEdits,
    tracks: tracks!.map((t) => (t.id === BACKGROUND_TRACK ? { ...t, gainDb } : t)),
  };
};

/** Without the background; its file stays with the project, so Undo brings it back. */
export const dropBackground = (edits: SyncEdits | null | undefined, tracks: AudioTrack[] | null | undefined) => {
  const { [BACKGROUND_KEY]: _gone, ...rest } = edits ?? {};
  return { edits: rest as SyncEdits, tracks: (tracks ?? []).filter((t) => t.id !== BACKGROUND_TRACK) };
};

/** Channels as a 32-bit float WAV, interleaved: nothing clips, nothing is turned down. */
export const floatWav = (channels: Float32Array[], sampleRate: number): Blob => {
  const count = channels.length;
  const frames = Math.max(0, ...channels.map((c) => c.length));
  const bytes = frames * count * 4;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * 4, true);
  view.setUint16(32, count * 4, true);
  view.setUint16(34, 32, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0, at = 44; i < frames; i++) for (let c = 0; c < count; c++, at += 4) view.setFloat32(at, channels[c][i] ?? 0, true);
  return new Blob([view.buffer], { type: 'audio/wav' });
};

export const bufferChannels = (buffer: AudioBuffer) => Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));

/**
 * The dub with the background under it at `gainDb`, as long as the dub and
 * at its rate: the two summed, the background's level the only change (the
 * one the user set). The browser resamples the background if its rate differs.
 */
export const mixBackground = async (dub: AudioBuffer, background: AudioBuffer, gainDb: number): Promise<AudioBuffer> => {
  const ctx = new OfflineAudioContext(Math.max(dub.numberOfChannels, background.numberOfChannels), dub.length, dub.sampleRate);
  const voice = ctx.createBufferSource();
  voice.buffer = dub;
  voice.connect(ctx.destination);
  const music = ctx.createBufferSource();
  music.buffer = background;
  const level = ctx.createGain();
  level.gain.value = 10 ** (gainDb / 20);
  music.connect(level).connect(ctx.destination);
  voice.start(0);
  music.start(0);
  return ctx.startRendering();
};

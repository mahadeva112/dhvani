import { floatWav, bufferChannels } from './backgroundStems';
import { normalizeCaptionStyle } from './captionStyle';
import { exportVideoMp4 } from './videoExport';
import { contentSpan, nestKey, shiftFields, soundsOf, type NestMade } from './nested';
import type { AudioFileInfo } from './syncEditModel';
import type { TimelineFields } from './timelines';
import { volumeGainAt } from './volumeLine';
import type { VideoInsertAudio } from './videoInsertAudio';

/*
 * A nested timeline made into the file its clip plays (services/nested.ts):
 * its clips, looks and texts drawn on a clear ground by the MP4's own maker,
 * and its sounds mixed into one beside it.
 */

const RATE = 48000;

/** The timeline's sounds as one, `seconds` long; null when it has none. */
const mixed = async (fields: TimelineFields, files: Record<string, AudioFileInfo>, load: (file: string) => Promise<AudioBuffer | null>, start: number, end: number): Promise<AudioBuffer | null> => {
  const sounds = soundsOf(fields, files, start, end);
  const buffers = new Map(await Promise.all([...new Set(sounds.map((s) => s.file))].map(async (id) => [id, await load(id).catch(() => null)] as const)));
  const list = sounds.filter((s) => buffers.get(s.file));
  if (!list.length) return null;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((end - start) * RATE)), RATE);
  for (const s of list) {
    const node = ctx.createBufferSource();
    const level = ctx.createGain();
    node.buffer = buffers.get(s.file)!;
    node.playbackRate.value = s.rate;
    const [a, b] = [Math.max(0, s.at), s.at + s.seconds];
    level.gain.setValueAtTime(s.fadeIn > 0 && s.at >= 0 ? 0 : s.gain, a);
    if (s.fadeIn > 0 && s.at >= 0) level.gain.linearRampToValueAtTime(s.gain, a + s.fadeIn);
    if (s.fadeOut > 0) {
      level.gain.setValueAtTime(s.gain, Math.max(a, b - s.fadeOut));
      level.gain.linearRampToValueAtTime(0, b);
    }
    let last: AudioNode = level;
    if (s.vol) {
      // Its volume line, and its track's, at the file's own seconds.
      const line = ctx.createGain();
      const steps = Math.max(2, Math.ceil((b - a) * 200));
      const curve = Float32Array.from({ length: steps }, (_, n) => volumeGainAt(s.vol, s.from + (a - s.at + ((b - a) * n) / (steps - 1)) * s.rate));
      line.gain.setValueCurveAtTime(curve, a, Math.max(0.001, b - a));
      last = level.connect(line);
    }
    node.connect(level);
    last.connect(ctx.destination);
    // One that starts before the timeline's own start is joined part way in.
    const skip = Math.max(0, -s.at);
    node.start(a, s.from + skip * s.rate, (s.seconds - skip) * s.rate);
  }
  return ctx.startRendering();
};

/** The timeline `fields` as a file and a sound, `size` big. */
export const makeNest = async (
  fields: TimelineFields,
  name: string,
  { size, fps, files, load }: { size: { width: number; height: number }; fps: number; files: Record<string, AudioFileInfo>; /** A sound of the project, decoded. */ load: (file: string) => Promise<AudioBuffer | null> },
  { signal, onProgress }: { signal: AbortSignal; onProgress: (share: number) => void }
): Promise<NestMade & { audio: VideoInsertAudio | null }> => {
  const span = contentSpan(fields);
  if (!span) throw new Error('there is nothing on that timeline');
  const key = nestKey(fields);
  // From nought: where it lies on its own timeline does not matter to the file.
  const own = shiftFields(fields, -span.start);
  const seconds = Math.round((span.end - span.start) * 1000) / 1000;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const [made, sound] = await Promise.all([
    exportVideoMp4({
      video: new Blob([]), videoName: 'none.mp4', nothingUnder: { fps },
      inserts: own.videoInserts ?? [], videoTracks: { ...own.videoTracks, v1Off: true }, insertLimit: seconds,
      // Nobody stands on a clear ground for a text to go behind.
      texts: (own.videoTexts ?? []).map((t) => (t.behind ? { ...t, behind: false } : t)),
      looks: own.videoLooks ?? [],
      dub: floatWav([new Float32Array(Math.ceil((seconds + 0.2) * 8000))], 8000), autoDialogue: false,
      captions: [], words: [], style: normalizeCaptionStyle(own.captionStyle), burn: false,
      trim: { start: 0, end: seconds }, size: { width: even(size.width), height: even(size.height) }, quality: 'high', name: 'made', keepHere: true,
      signal,
      onProgress: (p) => onProgress(p.phase === 'encode' ? 0.4 + p.share * 0.6 : p.share * 0.4),
    }),
    mixed(fields, files, load, span.start, span.end),
  ]);
  const file = new File([made.file!], `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Timeline'}.webm`, { type: 'video/webm' });
  const audio = sound && { buffer: sound, record: { id: '', name, blob: floatWav(bufferChannels(sound), RATE), duration: sound.duration, sampleRate: RATE, channels: 2 } };
  return { file, start: span.start, end: span.end, key, sound: audio?.record ?? null, audio };
};

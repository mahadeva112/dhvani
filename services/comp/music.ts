import { audioKeys } from './media.ts';
import { storeFile } from './stream.ts';
import { audioBufferToWav, decodeWaveAudio } from '../audioService.ts';
import { isStreamedAudio } from '../waveform.ts';
import type { Comp } from './model.ts';
import { soundUnder, type ProjectSound } from './heard.ts';

export async function soundtrack(comp: Comp, source: File | string) {
  let buffer: AudioBuffer;
  let id: string, name: string;
  if (typeof source === 'string') {
    id = source;
    name = source.slice(5);
    buffer = new AudioBuffer({ length: 12 * 24000, sampleRate: 24000, numberOfChannels: 1 });
    const data = buffer.getChannelData(0);
    const freq = { 'Low Pulse': 65.41, 'Deep Space': 82.41, Shimmer: 196 }[name] ?? 110;
    for (let i = 0; i < data.length; i++) {
      const t = i / 24000;
      const fade = Math.min(1, t * 2, (12 - t) * 2);
      const pulse = name === 'Low Pulse' ? Math.exp(-4 * (t % 0.5)) : 0.55 + 0.32 * Math.sin(t * 2) + 0.12 * Math.cos(t * 5);
      data[i] = fade * pulse * [1, 1.498, 2.002, 2.52].reduce((x, m) => x + 0.09 * Math.sin(t * 2 * Math.PI * m), 0);
    }
  } else {
    id = 'audio-' + crypto.randomUUID();
    name = source.name;
    const ctx = new AudioContext();
    try {
      buffer = await ctx.decodeAudioData(await source.arrayBuffer());
    } finally {
      await ctx.close();
    }
  }
  const keys = audioKeys(
    Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
    buffer.sampleRate,
    comp.fps,
    comp.duration,
  );
  const file = new File([audioBufferToWav(buffer)], 'music.wav', { type: 'audio/wav' });
  if (typeof source !== 'string') await storeFile(id, file);
  return { file, keys, track: { id, name, levels: keys.map((k) => k.v), fps: comp.fps } };
}
export async function musicFile(comp: Comp) {
  const id = comp.soundtrack!.id;
  return id.startsWith('tone:') ? (await soundtrack(comp, id)).file : storeFile(id);
}
/** The project's music and voice between two seconds of its timeline as one file to listen to; null when nothing sounds. */
export async function mixUnder(sound: ProjectSound, from: number, to: number): Promise<Blob | null> {
  if (!soundUnder(sound, from, to) || to <= from) return null;
  const rate = 24000;
  const ctx = new OfflineAudioContext(2, Math.ceil(Math.min(600, to - from) * rate), rate);
  for (const p of [...sound.music, ...sound.voice]) {
    const start = Math.max(from, p.start);
    const end = Math.min(to, p.start + p.length);
    if (end <= start) continue;
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    const rate = p.rate ?? 1;
    const first = p.offset + (start - p.start) * rate;
    let skip = first;
    if (isStreamedAudio(p.wave) && p.wave.samples) {
      // A long dub stays in its file: only this stretch of it is read.
      const { samples } = p.wave;
      const [i0, i1] = [Math.max(0, Math.floor(first * samples.sampleRate)), Math.min(samples.length, Math.ceil((first + (end - start) * rate) * samples.sampleRate))];
      if (i1 <= i0) continue;
      const data = await samples.read(i0, i1);
      node.buffer = ctx.createBuffer(data.length, data[0].length, samples.sampleRate);
      data.forEach((channel, c) => node.buffer!.copyToChannel(channel as Float32Array<ArrayBuffer>, c));
      skip = 0;
    } else node.buffer = await decodeWaveAudio(p.wave);
    gain.gain.value = p.gain ?? 1;
    node.connect(gain).connect(ctx.destination);
    node.playbackRate.value = rate;
    node.start(start - from, skip, (end - start) * rate);
  }
  return audioBufferToWav(await ctx.startRendering());
}

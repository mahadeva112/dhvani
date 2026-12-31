import { pcmWavLayout } from './audioService.ts';

/*
 * Two one-channel WAVs as the left and right of one: how sound tracks keep
 * their stereo through a render that makes one channel at a time
 * (services/syncEditService.ts). Joined a few megabytes at a time, sample
 * bytes as they are, so two hours never stand in memory whole.
 */

const HEAD = 64 * 1024;
const SLICE = 1 << 20;

const header = (frames: number, sampleRate: number, float: boolean) => {
  const wide = float ? 4 : 2;
  const bytes = Math.min(frames * 2 * wide, 0xffffffff - 44);
  const view = new DataView(new ArrayBuffer(44));
  const text = (at: number, value: string) => [...value].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2 * wide, true);
  view.setUint16(32, 2 * wide, true);
  view.setUint16(34, 8 * wide, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  return view.buffer;
};

/** Left and right side by side; `left` alone when the two are not the same kind of plain one-channel WAV. */
export const sideBySide = async (left: Blob, right: Blob): Promise<Blob> => {
  const [a, b] = await Promise.all([left, right].map(async (blob) => pcmWavLayout(await blob.slice(0, HEAD).arrayBuffer(), blob.size)));
  if (!a || !b || a.channels !== 1 || b.channels !== 1 || a.float !== b.float || a.sampleRate !== b.sampleRate) return left;
  const frames = Math.max(a.frames, b.frames);
  const wide = a.float ? 4 : 2;
  const parts: BlobPart[] = [header(frames, a.sampleRate, a.float)];
  const Kind = a.float ? Uint32Array : Uint16Array;
  for (let at = 0; at < frames; at += SLICE) {
    const count = Math.min(SLICE, frames - at);
    const sides = await Promise.all(
      ([[left, a], [right, b]] as const).map(async ([blob, layout]) => {
        const to = Math.min(layout.frames, at + count);
        return new Kind(to > at ? await blob.slice(layout.offset + at * wide, layout.offset + to * wide).arrayBuffer() : new ArrayBuffer(0));
      })
    );
    const out = new Kind(count * 2);
    sides.forEach((x, ch) => {
      for (let i = 0; i < x.length; i++) out[2 * i + ch] = x[i];
    });
    parts.push(out.buffer);
  }
  return new Blob(parts, { type: 'audio/wav' });
};

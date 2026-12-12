import JSZip from 'jszip';

/**
 * Extra downloads, as ElevenLabs Dubbing Studio offers them:
 * each speaker's track and every line of the dub, each as its own file in
 * one zip. The audio is the dub as it plays now; nothing is rendered again.
 */

/** A name safe in a file name on every system: letters (with their vowel signs) and digits kept, the rest one underscore. */
export const fileSafe = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'untitled';

/** `names` made unique, a repeat getting " (2)", " (3)" before its extension. */
export const uniqueNames = (names: string[]): string[] => {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const key = name.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
  });
};

/** The samples of seconds `from`–`to` with `before` and `after` seconds of room, held inside a sound `length` samples long. */
export const sampleRange = (sampleRate: number, length: number, from: number, to: number, before = 0.03, after = 0.08) => {
  const a = Math.min(Math.max(0, length - 1), Math.max(0, Math.floor((from - before) * sampleRate)));
  const b = Math.min(length, Math.ceil((to + after) * sampleRate));
  return { start: a, end: Math.max(a + 1, b) };
};

/** Seconds `from`–`to` of `whole` (a breath of room either side) as a sound of its own. */
export const sliceSeconds = (whole: AudioBuffer, from: number, to: number): AudioBuffer => {
  const { start, end } = sampleRange(whole.sampleRate, whole.length, from, to);
  const clip = new AudioBuffer({ length: end - start, numberOfChannels: whole.numberOfChannels, sampleRate: whole.sampleRate });
  for (let c = 0; c < whole.numberOfChannels; c++) clip.copyToChannel(whole.getChannelData(c).subarray(start, end), c);
  return clip;
};

/** One zip holding `files`, stored (audio does not shrink), names made unique. */
export const zipFiles = async (files: { name: string; blob: Blob }[]): Promise<Blob> => {
  const zip = new JSZip();
  const names = uniqueNames(files.map((file) => file.name));
  files.forEach((file, i) => zip.file(names[i], file.blob));
  return zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
};

/**
 * A WAV with `seconds` of silence before its first sample (the project's
 * lead-in): its samples copied as they are, never decoded or converted, so the
 * rest stays bit for bit the same. Null when it is not a WAV this can read.
 */
export const wavWithSilenceBefore = async (file: Blob, seconds: number): Promise<Blob | null> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let blockAlign = 0;
  let sampleRate = 0;
  let bits = 0;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ') {
      sampleRate = view.getUint32(at + 12, true);
      blockAlign = view.getUint16(at + 20, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === 'data') {
      if (!blockAlign || !sampleRate) return null;
      const frames = Math.round(Math.max(0, seconds) * sampleRate);
      const pad = new Uint8Array(frames * blockAlign);
      // 8-bit WAV is unsigned: its silence is the middle value.
      if (bits === 8) pad.fill(128);
      const dataStart = at + 8;
      const dataSize = Math.min(size, bytes.length - dataStart);
      const head = bytes.slice(0, dataStart);
      const headView = new DataView(head.buffer);
      headView.setUint32(at + 4, dataSize + pad.length, true);
      const rest = bytes.subarray(dataStart);
      headView.setUint32(4, head.length + pad.length + rest.length - 8, true);
      return new Blob([head, pad, rest], { type: 'audio/wav' });
    }
    at += 8 + size + (size % 2);
  }
  return null;
};

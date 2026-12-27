/** A mono 16-bit WAV of `length` samples, `at(n)` each, made a minute at a time so hours of it never sit in memory as one array. */
export const pcmToWav = (length: number, rate: number, at: (n: number) => number, type = 'audio/wav') => {
  const head = new DataView(new ArrayBuffer(44));
  const text = (o: number, v: string) => [...v].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + length * 2, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, length * 2, true);
  const parts: BlobPart[] = [head.buffer];
  const size = 60 * rate;
  for (let from = 0; from < length; from += size) {
    const part = new Int16Array(Math.min(size, length - from));
    for (let i = 0; i < part.length; i++) part[i] = Math.round(at(from + i) * 32767);
    parts.push(new Blob([part]));
  }
  return new Blob(parts, { type });
};

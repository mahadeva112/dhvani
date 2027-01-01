/**
 * Minimal RIFF/WAVE writer.
 *
 * Gemini returns bare PCM frames; browsers need a container before they will
 * decode or play the result.
 */
export const pcmToWav = (pcmBuffer, { sampleRate = 24000, channels = 1, bitsPerSample = 16 } = {}) => {
  const header = Buffer.alloc(HEADER_BYTES);
  writeHeader(header, { code: 1, channels, bitsPerSample, sampleRate, dataBytes: pcmBuffer.length });
  return Buffer.concat([header, pcmBuffer]);
};

const HEADER_BYTES = 44;

/** The header of a WAV file, `code` 1 for whole numbers and 3 for float, in the first 44 bytes of `file`. */
const writeHeader = (file, { code, channels, bitsPerSample, sampleRate, dataBytes }) => {
  const blockAlign = (channels * bitsPerSample) / 8;
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + dataBytes, 4);
  file.write('WAVE', 8);
  file.write('fmt ', 12);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(code, 20);
  file.writeUInt16LE(channels, 22);
  file.writeUInt32LE(sampleRate, 24);
  file.writeUInt32LE(sampleRate * blockAlign, 28);
  file.writeUInt16LE(blockAlign, 32);
  file.writeUInt16LE(bitsPerSample, 34);
  file.write('data', 36);
  file.writeUInt32LE(dataBytes, 40);
};

/**
 * Reads a mono WAV that pcmToWav (16-bit) or floatToWav (32-bit float) wrote,
 * back to float samples exactly as they were written: 16-bit as pcm16ToFloat
 * reads it, one scale for both signs. Returns `{ sampleRate, float, samples }`;
 * throws on anything else.
 */
export const parseWav = (buffer) => {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a WAV file.');
  }
  let format = null;
  for (let at = 12; at + 8 <= buffer.length; ) {
    const id = buffer.toString('ascii', at, at + 4);
    const size = buffer.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') {
      format = {
        code: buffer.readUInt16LE(body),
        channels: buffer.readUInt16LE(body + 2),
        sampleRate: buffer.readUInt32LE(body + 4),
        bits: buffer.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      if (!format || format.channels !== 1) throw new Error('Only mono WAV is read here.');
      const end = Math.min(buffer.length, body + size);
      if (format.code === 1 && format.bits === 16) {
        const samples = new Float32Array(Math.floor((end - body) / 2));
        for (let i = 0; i < samples.length; i++) samples[i] = buffer.readInt16LE(body + i * 2) / 32768;
        return { sampleRate: format.sampleRate, float: false, samples };
      }
      if (format.code === 3 && format.bits === 32) {
        const samples = new Float32Array(Math.floor((end - body) / 4));
        for (let i = 0; i < samples.length; i++) samples[i] = buffer.readFloatLE(body + i * 4);
        return { sampleRate: format.sampleRate, float: true, samples };
      }
      throw new Error('Only 16-bit PCM or 32-bit float WAV is read here.');
    }
    at = body + size + (size % 2);
  }
  throw new Error('The WAV file has no audio.');
};

/** Samples from wavSamples: the bytes before them are theirs alone, for the header of their file. */
const headed = new WeakSet();

/**
 * `length` silent samples with room for a WAV header in front of them, so
 * floatToWav makes the file of them where they are. A long dub is hundreds of
 * MB, and every copy of it made on the way to its file is one the engine can
 * run out of memory on (2027-01-01).
 */
export const wavSamples = (length) => {
  const samples = new Float32Array(new ArrayBuffer(HEADER_BYTES + length * 4), HEADER_BYTES, length);
  headed.add(samples);
  return samples;
};

/**
 * Mono 32-bit float WAV, written straight from the samples: nothing is
 * rounded, scaled or clipped, so a mix that peaks above full scale is kept
 * exactly as summed. Samples from wavSamples are not copied: the file is
 * their own memory, so they must not be changed afterwards.
 */
export const floatToWav = (samples, { sampleRate }) => {
  const own = headed.has(samples) ? samples : wavSamples(samples.length);
  if (own !== samples) own.set(samples);
  const file = Buffer.from(own.buffer);
  writeHeader(file, { code: 3, channels: 1, bitsPerSample: 32, sampleRate, dataBytes: own.byteLength });
  return file;
};

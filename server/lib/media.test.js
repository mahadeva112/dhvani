import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  readWholeToSend,
  WHOLE_READ_MAX_BYTES,
  parseOutputFormat,
  decodeAudio,
  encodeAudio,
  ffmpegAvailable,
  wavToMp3,
  extractAudioTrack,
  uploadMimeOf,
  cleanupFiles,
} from './media.js';
import { floatToWav } from './wav.js';

const tone = (rate, secondsLong) => {
  const samples = new Float32Array(Math.round(rate * secondsLong));
  for (let i = 0; i < samples.length; i++) samples[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate);
  return samples;
};

test('ElevenLabs output formats are parsed', () => {
  assert.deepEqual(parseOutputFormat('mp3_44100_128'), { codec: 'mp3', sampleRate: 44100, bitrate: 128 });
  assert.deepEqual(parseOutputFormat('pcm_24000'), { codec: 'pcm', sampleRate: 24000, bitrate: null });
  assert.equal(parseOutputFormat('opus_48000_64'), null);
});

test('16-bit PCM round-trips without ffmpeg', async () => {
  const samples = tone(24000, 0.1);
  const decoded = await decodeAudio(await encodeAudio(samples, 'pcm_24000'), 'pcm_24000');
  assert.equal(decoded.length, samples.length);
  for (let i = 0; i < samples.length; i++) assert.ok(Math.abs(decoded[i] - samples[i]) < 1e-4);
});

test('16-bit PCM decoded and written back is the same audio, bit for bit', async () => {
  const pcm = Buffer.alloc(8 * 2);
  [-32768, -20000, -1, 0, 1, 16385, 20000, 32767].forEach((v, i) => pcm.writeInt16LE(v, i * 2));
  const again = await encodeAudio(await decodeAudio(pcm, 'pcm_44100'), 'pcm_44100');
  assert.deepEqual([...again], [...pcm]);
});

test('MP3 round-trips through ffmpeg at the same length', { skip: !(await ffmpegAvailable()) }, async () => {
  const samples = tone(44100, 1);
  const mp3 = await encodeAudio(samples, 'mp3_44100_128');
  assert.equal(mp3.subarray(0, 3).toString('latin1') === 'ID3', false, 'no ID3 tag');
  const decoded = await decodeAudio(mp3, 'mp3_44100_128');
  // The LAME header lets the decoder drop the encoder padding.
  assert.ok(Math.abs(decoded.length - samples.length) < 1200, `decoded ${decoded.length} of ${samples.length}`);
});

test('a dub saved as MP3 keeps its sample rate and length', { skip: !(await ffmpegAvailable()) }, async () => {
  const samples = tone(48000, 2);
  const mp3 = await wavToMp3(floatToWav(samples, { sampleRate: 48000 }));
  // MPEG-1 Layer III frame header; bits 10-11 of the header pick 44.1/48/32 kHz.
  const at =
    mp3.subarray(0, 3).toString('latin1') === 'ID3'
      ? 10 + ((mp3[6] << 21) | (mp3[7] << 14) | (mp3[8] << 7) | mp3[9])
      : 0;
  assert.equal(mp3[at + 1] & 0xfe, 0xfa, 'MPEG-1 Layer III');
  assert.equal((mp3[at + 2] >> 2) & 3, 1, '48 kHz');
  assert.equal(mp3[at + 2] >> 4, 14, '320 kbps');
  const decoded = await decodeAudio(mp3, 'mp3_48000_320');
  assert.ok(Math.abs(decoded.length - samples.length) < 1200, `decoded ${decoded.length} of ${samples.length}`);
});

test('the FLAC sent to ElevenLabs holds the same samples as the WAV', { skip: !(await ffmpegAvailable()) }, async () => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dhvani-upload-'));
  const source = path.join(dir, 'source.wav');
  await fs.promises.writeFile(source, floatToWav(tone(48000, 1.5), { sampleRate: 48000 }));
  const wav = await extractAudioTrack(source, { format: 'wav' });
  const flac = await extractAudioTrack(source, { format: 'flac' });
  try {
    assert.ok(wav.endsWith('.wav') && flac.endsWith('.flac'));
    assert.equal(uploadMimeOf(flac), 'audio/flac');
    const { default: ffmpeg } = await import('ffmpeg-static');
    const pcm = (file) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 's16le', 'pipe:1'], { maxBuffer: 1 << 26 });
    const a = pcm(wav);
    const b = pcm(flac);
    assert.ok(a.length > 40000);
    assert.ok(a.equals(b), 'FLAC decodes to the very same 16-bit samples');
    assert.ok((await fs.promises.stat(flac)).size < (await fs.promises.stat(wav)).size);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
    await cleanupFiles(wav, flac);
  }
});

test('saving as MP3 refuses what is not a WAV', async () => {
  await assert.rejects(wavToMp3(Buffer.from('not audio')), /not a WAV/);
});

test('a file Node cannot read whole is refused with a code the popup explains, not Node\'s "greater than 2 GiB"', async () => {
  const stat = fs.promises.stat;
  fs.promises.stat = async () => ({ size: 9.2e9 });
  try {
    await assert.rejects(readWholeToSend('C:/videos/big.mp4'), (err) => err.code === 'too_big_to_send' && err.status === 413 && err.details.bytes === 9.2e9 && /9\.2 GB/.test(err.message));
  } finally {
    fs.promises.stat = stat;
  }
  const file = path.join(os.tmpdir(), `dhvani-read-${process.pid}.bin`);
  fs.writeFileSync(file, Buffer.from([1, 2, 3]));
  try {
    assert.deepEqual([...(await readWholeToSend(file))], [1, 2, 3]);
    assert.equal(WHOLE_READ_MAX_BYTES, 2 ** 31 - 1);
  } finally {
    fs.rmSync(file, { force: true });
  }
});

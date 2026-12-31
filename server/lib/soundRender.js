import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SOUND_TRACKS, SoundMixer, voiceCleanNeeded } from './soundMix.js';
import { setVoiceProgram, voiceProgramReady } from './voiceClean.js';

/*
 * The MP4's sound when Video edit's sound settings are used: ffmpeg only
 * decodes the files, soundMix.js (the preview's own sums) mixes them, and the
 * finished sound is written beside the job as one WAV, exactly as long as
 * the stretch exported. With no sound setting on, the export never comes here
 * and its sound is mixed as it always was.
 */

export const MIX_RATE = 48000;
/** Samples mixed at a time: a third of a second, so the server answers in between. */
const BLOCK = 16384;

/** The AI voice clean-up's program, read once. */
export const loadVoiceClean = async () => {
  if (!voiceProgramReady()) setVoiceProgram(await WebAssembly.compile(await fs.promises.readFile(new URL('./voiceClean.wasm', import.meta.url))));
};

/** A file's sound as 48 kHz floats, read a block at a time; silence after its end. */
class Reader {
  constructor(binary, file, start, seconds, mono) {
    this.channels = mono ? 1 : 2;
    this.child = spawn(
      binary,
      ['-hide_banner', '-loglevel', 'error', '-nostdin', ...(start > 0 ? ['-ss', start.toFixed(3)] : []), '-i', file, '-t', seconds.toFixed(3), '-vn', '-map', '0:a:0', ...(mono ? [] : ['-ac', '2']), '-ar', String(MIX_RATE), '-f', 'f32le', 'pipe:1'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    this.error = '';
    this.child.stderr.on('data', (d) => (this.error = (this.error + d).slice(-2000)));
    this.closed = new Promise((resolve) => {
      this.child.on('error', (err) => {
        this.error = err.message;
        resolve(-1);
      });
      this.child.on('close', resolve);
    });
    this.chunks = this.child.stdout[Symbol.asyncIterator]();
    this.held = [];
    this.size = 0;
    this.ended = false;
  }
  /** Fills left and right with the next `n` samples. */
  async read([left, right], n) {
    const need = n * this.channels * 4;
    while (this.size < need && !this.ended) {
      const { value, done } = await this.chunks.next();
      if (done) {
        this.ended = true;
        const code = await this.closed;
        if (code !== 0) throw new Error(`The sound could not be read: ${this.error.trim() || `ffmpeg stopped (${code})`}`);
      } else {
        this.held.push(value);
        this.size += value.length;
      }
    }
    const all = this.held.length === 1 ? this.held[0] : Buffer.concat(this.held);
    const take = Math.min(need, all.length - (all.length % (this.channels * 4)));
    const count = take / 4 / this.channels;
    // A copy, so the floats start on a whole number of bytes.
    const bytes = new Uint8Array(take);
    bytes.set(all.subarray(0, take));
    const x = new Float32Array(bytes.buffer);
    if (this.channels === 1) {
      left.set(x);
      right.set(x);
    } else {
      for (let i = 0; i < count; i++) {
        left[i] = x[2 * i];
        right[i] = x[2 * i + 1];
      }
    }
    left.fill(0, count, n);
    right.fill(0, count, n);
    const rest = all.subarray(take);
    this.held = rest.length ? [rest] : [];
    this.size = rest.length;
  }
  stop() {
    this.child.kill();
  }
}

/**
 * Whether a file's sound is one channel, from its `-i` report. The ffmpeg that
 * comes with Dhvani says "1 channels" of a WAV that names no speaker, as every
 * dub is: read as two, the voice came out 3 dB too quiet (found 2026-12-30).
 */
export const isMono = (report = '') => /Audio:[^\n]*?\b(?:mono|1 channels)\b/.test(report);

/**
 * Mixes the sound of [start, start + duration] into `output` (a 32-bit WAV).
 * `dub`, `original` (the video, or null) and `tracks` are { file, mono }.
 * `mix` is Video edit's mix; its `strips` say each track's bus and own sound,
 * in the tracks' order. `onShare` hears how much is done, 0..1.
 */
export const renderSoundMix = async ({ binary, dub, original = null, tracks = [], mix, start = 0, duration, output, signal, onShare }) => {
  const layout = mix.master?.layout === '5.1' || mix.master?.layout === '7.1.4' ? mix.master.layout : null;
  if (voiceCleanNeeded(mix)) await loadVoiceClean();
  const mixer = new SoundMixer(MIX_RATE, { layout, instant: true });
  const strips = tracks.map((_, n) => ({ id: `t${n}`, bus: mix.strips?.[n]?.bus, sound: mix.strips?.[n]?.sound }));
  mixer.set({ ...mix, original: Boolean(original), tracks: tracks.length > 0 }, { span: { start, end: start + duration }, strips });
  const open = (input) => new Reader(binary, input.file, start, duration + mixer.latency / MIX_RATE, input.mono);
  const readers = { dub: [open(dub)], original: original ? [open(original)] : [], music: [] };
  const stripReaders = tracks.map(open);
  const out = Array.from({ length: mixer.channels }, () => new Float32Array(BLOCK));
  const writer = spawn(
    binary,
    ['-hide_banner', '-loglevel', 'error', '-f', 'f32le', '-ar', String(MIX_RATE), '-ac', String(mixer.channels), '-channel_layout', layout ?? 'stereo', '-i', 'pipe:0', '-c:a', 'pcm_f32le', '-rf64', 'auto', '-y', output],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] }
  );
  let trouble = '';
  writer.stderr.on('data', (d) => (trouble = (trouble + d).slice(-2000)));
  // A write after ffmpeg stopped fails here too; the close below says why.
  writer.stdin.on('error', () => {});
  const written = new Promise((resolve) => {
    writer.on('error', (err) => {
      trouble = err.message;
      resolve(-1);
    });
    writer.on('close', resolve);
  });
  const all = [...Object.values(readers).flat(), ...stripReaders];
  try {
    const pair = () => [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    const buses = { dub: pair(), original: pair(), music: pair(), strips: stripReaders.map(pair) };
    const one = pair();
    const total = Math.round(duration * MIX_RATE);
    // The mixer's sound comes out a little late (noise, echo and the limiter look ahead): that much is cut from the start and read past the end.
    let skip = mixer.latency;
    let done = 0;
    for (let at = 0; done < total; at += BLOCK) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      for (const track of SOUND_TRACKS) {
        const bus = buses[track];
        bus[0].fill(0);
        bus[1].fill(0);
        for (const reader of readers[track]) {
          await reader.read(one, BLOCK);
          for (let ch = 0; ch < 2; ch++) for (let i = 0; i < BLOCK; i++) bus[ch][i] += one[ch][i];
        }
      }
      for (const [k, reader] of stripReaders.entries()) await reader.read(buses.strips[k], BLOCK);
      mixer.run(buses, out, BLOCK, start + at / MIX_RATE);
      const from = Math.min(skip, BLOCK);
      skip -= from;
      const count = Math.min(BLOCK - from, total - done);
      if (count <= 0) continue;
      const data = new Float32Array(count * out.length);
      for (let ch = 0; ch < out.length; ch++) for (let i = 0; i < count; i++) data[i * out.length + ch] = out[ch][from + i];
      if (writer.exitCode !== null) break;
      if (!writer.stdin.write(Buffer.from(data.buffer))) {
        await Promise.race([new Promise((resolve) => writer.stdin.once('drain', resolve)), written]);
      }
      done += count;
      onShare?.(done / total);
    }
    writer.stdin.end();
    const code = await written;
    if (code !== 0) throw new Error(`The sound of ${path.basename(output)} could not be written: ${trouble.trim() || `ffmpeg stopped (${code})`}`);
    return output;
  } catch (err) {
    writer.kill();
    await written;
    throw err;
  } finally {
    for (const reader of all) reader.stop();
  }
};

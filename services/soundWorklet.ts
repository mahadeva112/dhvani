import { LoudnessMeter, SoundMixer } from '../server/lib/soundMix.js';
import type { LevelsOut, WorkletIn, WorkletOut } from './soundMonitor';

/*
 * Video edit's sound while it plays: the three buses (dub, original, music)
 * through the MP4's own sums (server/lib/soundMix.js), and its loudness every
 * 100 ms, with the meters' levels in between. Runs on the audio thread (an AudioWorklet).
 */

declare const sampleRate: number;
declare const currentTime: number;
declare const registerProcessor: (name: string, processor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const BUSES = ['dub', 'original', 'music'] as const;

class DhvaniSound extends AudioWorkletProcessor {
  private mixer = new SoundMixer(sampleRate);
  private meter = new LoudnessMeter(sampleRate);
  private clock = { t: 0, at: 0, rate: 0 };
  private buses = Object.fromEntries(BUSES.map((b) => [b, [new Float32Array(128), new Float32Array(128)]])) as Record<(typeof BUSES)[number], Float32Array[]>;
  private peaks = { dub: 0, original: 0, music: 0 };
  /** The meters': left, right, and each track since the last time they were told. */
  private levels: LevelsOut = { sides: [0, 0], tracks: { dub: 0, original: 0, music: 0 } };
  private since = 0;
  private told = false;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<WorkletIn>) => {
      if (data.clock) this.clock = data.clock;
      // The preview is stereo: a surround layout is only in the file.
      if (data.mix) this.mixer.set(data.mix, { span: data.span, listen: data.listen });
    };
  }

  process(inputs: Float32Array[][], [out]: Float32Array[][]) {
    const n = out[0].length;
    BUSES.forEach((name, i) => {
      const input = inputs[i];
      this.buses[name].forEach((bus, ch) => {
        const from = input?.[ch] ?? input?.[0];
        if (from) bus.set(from);
        else bus.fill(0);
      });
    });
    const t = this.clock.t + (currentTime - this.clock.at) * this.clock.rate;
    const pair = out.length > 1 ? out : [out[0], new Float32Array(n)];
    this.mixer.run(this.buses, pair, n, t);
    for (const name of BUSES) {
      for (const bus of this.buses[name]) {
        for (let i = 0; i < n; i++) {
          const a = Math.abs(bus[i]);
          if (a > this.peaks[name]) this.peaks[name] = a;
          if (a > this.levels.tracks[name]) this.levels.tracks[name] = a;
        }
      }
    }
    pair.forEach((side, ch) => {
      for (let i = 0; i < n; i++) {
        const a = Math.abs(side[i]);
        if (a > this.levels.sides[ch]) this.levels.sides[ch] = a;
      }
    });
    this.since += n;
    if (this.since >= sampleRate / 30) {
      this.since = 0;
      const { sides, tracks } = this.levels;
      const heard = sides[0] + sides[1] + tracks.dub + tracks.original + tracks.music > 1e-5;
      // Silence is told once: a stopped player sends nothing on.
      if (heard || this.told) this.port.postMessage(this.levels);
      this.told = heard;
      this.levels = { sides: [0, 0], tracks: { dub: 0, original: 0, music: 0 } };
    }
    this.meter.run(pair, n, (power: number, peak: number) => {
      const message: WorkletOut = { t, power, peak, playing: this.clock.rate > 0, buses: this.peaks };
      this.port.postMessage(message);
      this.peaks = { dub: 0, original: 0, music: 0 };
    });
    return true;
  }
}

registerProcessor('dhvani-sound', DhvaniSound);

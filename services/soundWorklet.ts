import { LoudnessMeter, SoundMixer } from '../server/lib/soundMix.js';
import type { WorkletIn, WorkletOut } from './soundMonitor';

/*
 * Video edit's sound while it plays: the three buses (dub, original, music)
 * through the MP4's own sums (server/lib/soundMix.js), and its loudness every
 * 100 ms. Runs on the audio thread (an AudioWorklet).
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
        }
      }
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

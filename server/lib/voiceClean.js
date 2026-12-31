/**
 * AI voice clean-up: takes out what is not the voice (a crowd, traffic, a
 * keyboard, music, a fan) with RNNoise, a small network that comes with Dhvani
 * and runs on this computer. One copy of the sums for the preview (in the
 * AudioWorklet) and the MP4, as all of soundMix.js.
 *
 * voiceClean.wasm is RNNoise as Shiguredo built it (@shiguredo/rnnoise-wasm
 * 2025.1.5, Apache-2.0; RNNoise itself BSD-3-Clause), taken out of its wrapper.
 *
 * Left to itself the network can lose words: after a pause with somebody
 * faint in the background, it takes the faint one for the voice and holds the
 * real one down for a second or more. Two things keep that from happening.
 * It hears everything at one level (the level is put back afterwards), and
 * where it says "a voice" and still turns that voice down, the sound as it was
 * is kept.
 */

/** RNNoise works on 10 ms at 48 kHz. */
const FRAME = 480;
/** The network's own delay, two frames, and the one that has to be filled first. */
export const VOICE_LATENCY = FRAME * 3;
/** The level the network hears speech at, dB, and how fast it is let up again after it, dB a frame. */
const HEARD_AT = -24;
const LET_UP = 0.25;
const MOST_UP = 40;
/** What stays of the noise at 100: nothing is gated to dead silence. */
const FLOOR_DB = -36;

const toDb = (power) => 10 * Math.log10(power + 1e-10);
const fromDb = (db) => 10 ** (db / 20);
/** 0 at `a`, 1 at `b`, smooth between. */
const rise = (v, a, b) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

let program = null;
/** Hands over the compiled voiceClean.wasm: a file in the server, a message in the AudioWorklet. */
export const setVoiceProgram = (module) => {
  program = module;
};
export const voiceProgramReady = () => Boolean(program);

/** The network in memory of its own, with a state for each channel. */
class Network {
  constructor() {
    let memory;
    const none = () => 0;
    const { exports } = new WebAssembly.Instance(program, {
      env: {
        __assert_fail: () => {
          throw new Error('The voice clean-up stopped');
        },
        emscripten_resize_heap: (size) => {
          try {
            memory.grow(Math.ceil((size - memory.buffer.byteLength) / 65536));
            return 1;
          } catch {
            return 0;
          }
        },
      },
      wasi_snapshot_preview1: { fd_write: none },
    });
    memory = exports.memory;
    exports.emscripten_stack_init();
    exports.__wasm_call_ctors();
    this.memory = memory;
    this.run = exports.rnnoise_process_frame;
    this.states = [exports.rnnoise_create(0), exports.rnnoise_create(0)];
    this.into = exports.malloc(FRAME * 4);
    this.from = exports.malloc(FRAME * 4);
  }
  /** One frame, changed in place; how sure the network is that somebody speaks, 0 to 1. */
  frame(channel, x) {
    if (this.view?.buffer !== this.memory.buffer) this.view = new Float32Array(this.memory.buffer);
    this.view.set(x, this.into >> 2);
    const sure = this.run(this.states[channel], this.from, this.into);
    x.set(this.view.subarray(this.from >> 2, (this.from >> 2) + FRAME));
    return sure;
  }
}

/** One channel's level and memory of what went in. */
class Channel {
  constructor() {
    this.dry = [new Float32Array(FRAME), new Float32Array(FRAME), new Float32Array(FRAME)];
    this.lift = [1, 1, 1, 1];
    /** The loudest of late, for the lift; and how loud the voice itself is, for the guard. */
    this.top = -90;
    this.voice = -90;
    /** How much of the sound as it was is kept, 0 to 1. */
    this.kept = 0;
    this.power = [0, 0, 0];
    this.sure = [0, 0, 0];
  }
}

/** The clean-up of one sound, left and right. */
export class VoiceClean {
  /** `turn`: which one of the mix's this is, so that several do not all work in the same instant. */
  constructor(turn = 0) {
    this.network = null;
    this.in = [new Float32Array(FRAME), new Float32Array(FRAME)];
    this.out = [new Float32Array(FRAME), new Float32Array(FRAME)];
    this.at = (turn * 128) % FRAME;
    this.quiet = 0;
    this.channels = [new Channel(), new Channel()];
    this.work = new Float32Array(FRAME);
    this.twin = true;
  }
  /** Changes `n` samples in place; they come out VOICE_LATENCY late. `amount` 0 to 1. */
  run([left, right], n, amount) {
    const { in: held, out } = this;
    for (let i = 0; i < n; i++) {
      const at = this.at;
      const l = left[i];
      const r = right[i];
      left[i] = out[0][at];
      right[i] = out[1][at];
      held[0][at] = l;
      held[1][at] = r;
      if (++this.at === FRAME) {
        this.at = 0;
        this.frame(amount);
      }
    }
  }
  frame(amount) {
    // Digital silence, as between a dub's lines and while the player stands: nothing to clean once the last sound is out.
    const sound = this.in.some((x) => x.some((v) => v !== 0));
    this.quiet = sound ? 0 : this.quiet + 1;
    if (this.quiet > 4) {
      for (const y of this.out) y.fill(0);
      return;
    }
    if (!this.network && program) this.network = new Network();
    // One voice on both sides, as most are: cleaned once.
    if (this.twin) for (let i = 0; i < FRAME && this.twin; i++) if (this.in[0][i] !== this.in[1][i]) this.twin = false;
    this.clean(0, amount);
    if (this.twin) this.out[1].set(this.out[0]);
    else this.clean(1, amount);
  }
  clean(n, amount) {
    const c = this.channels[n];
    const x = this.in[n];
    const y = this.work;
    let power = 0;
    for (let i = 0; i < FRAME; i++) power += x[i] * x[i];
    const level = toDb(power / FRAME);
    c.top = Math.max(level, c.top - LET_UP);
    const lift = fromDb(Math.min(MOST_UP, Math.max(-20, HEARD_AT - c.top)));
    // Two frames on, what comes out is this one: its level, its lift and itself are kept until then.
    const dry = c.dry.shift();
    c.dry.push(dry);
    const was = c.dry[0];
    c.lift.push(lift);
    c.lift.shift();
    c.power.push(level);
    c.power.shift();
    const [a, b, , d] = c.lift;
    const from = c.lift[2];
    for (let i = 0; i < FRAME; i++) y[i] = x[i] * (from + ((d - from) * i) / FRAME) * 32768;
    const sure = this.network ? this.network.frame(n, y) : 1;
    dry.set(x);
    const out = this.out[n];
    if (!this.network) {
      // Not loaded yet: the sound as it is, as late as it will be.
      out.set(was);
      return;
    }
    c.sure.push(sure);
    c.sure.shift();
    let left = 0;
    for (let i = 0; i < FRAME; i++) {
      y[i] /= 32768 * (a + ((b - a) * i) / FRAME);
      left += y[i] * y[i];
    }
    const level0 = c.power[0];
    // Sure of it before, now and after: the end of a word is not taken for one held down.
    const said = Math.min(c.sure[0], c.sure[1], sure);
    if (said > 0.5) c.voice = Math.max(level0, c.voice - 0.05);
    const cut = level0 - toDb(left / FRAME);
    const doubt = rise(said, 0.4, 0.7) * rise(cut, 8, 14) * rise(level0, c.voice - 14, c.voice - 8);
    const keptWas = c.kept;
    c.kept = Math.max(doubt, c.kept - 0.2);
    const floor = fromDb(FLOOR_DB * amount);
    for (let i = 0; i < FRAME; i++) {
      const kept = Math.max(floor, keptWas + ((c.kept - keptWas) * i) / FRAME);
      out[i] = y[i] + (was[i] - y[i]) * kept;
    }
  }
}

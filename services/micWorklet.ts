/* Voice-over recording: the microphone's samples as they come, untouched, sent off the audio thread in blocks. */

declare const currentTime: number;
declare const registerProcessor: (name: string, processor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface MicBlock {
  samples: Float32Array;
  /** The audio clock at the block's first sample. */
  at: number;
}

const BLOCK = 1024;

class DhvaniMic extends AudioWorkletProcessor {
  private block = new Float32Array(BLOCK);
  private filled = 0;
  private at = 0;

  process(inputs: Float32Array[][]) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    if (this.filled === 0) this.at = currentTime;
    this.block.set(input, this.filled);
    this.filled += input.length;
    if (this.filled >= BLOCK) {
      this.port.postMessage({ samples: this.block, at: this.at } satisfies MicBlock, [this.block.buffer]);
      this.block = new Float32Array(BLOCK);
      this.filled = 0;
    }
    return true;
  }
}

registerProcessor('dhvani-mic', DhvaniMic);

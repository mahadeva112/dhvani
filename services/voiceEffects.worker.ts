import { applyVoiceEffect, type VoiceEffect } from './voiceEffects.ts';

/** Effects off the main thread: a long recording would hold the window still for seconds. */
self.onmessage = (e: MessageEvent<{ samples: Float32Array<ArrayBuffer>; rate: number; effect: VoiceEffect }>) => {
  const { samples, rate, effect } = e.data;
  const out = applyVoiceEffect(samples, rate, effect) as Float32Array<ArrayBuffer>;
  self.postMessage(out, { transfer: [out.buffer] });
};

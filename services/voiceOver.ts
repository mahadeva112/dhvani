import type { MicBlock } from './micWorklet';

/*
 * Voice-over: the microphone recorded while the timeline plays, and put where
 * it was said. Nothing is done to the sound: the browser's own noise and level
 * tools are off, and the samples are kept as they came (48 kHz, 32-bit float).
 */

export interface Take {
  samples: Float32Array;
  sampleRate: number;
  /** Where its first sample goes on the timeline, seconds. */
  start: number;
}

/**
 * The recording laid on the timeline. `pairs` are moments seen while it ran:
 * the audio clock and the timeline's time then; what lies between them is the
 * same all along, so the middle one is taken (a late frame can't pull it).
 * `late` is how much later a sound comes in than it was said. What was said
 * before `from` (the playhead at Record) is left out.
 */
export const layTake = (blocks: MicBlock[], sampleRate: number, pairs: { audio: number; timeline: number }[], late: number, from: number): Take | null => {
  if (blocks.length === 0 || pairs.length === 0) return null;
  const gaps = pairs.map((p) => p.timeline - p.audio).sort((a, b) => a - b);
  const first = blocks[0].at + gaps[Math.floor(gaps.length / 2)] - late;
  const all = new Float32Array(blocks.reduce((n, b) => n + b.samples.length, 0));
  let at = 0;
  for (const b of blocks) {
    all.set(b.samples, at);
    at += b.samples.length;
  }
  const skip = Math.max(0, Math.round((Math.max(0, from) - first) * sampleRate));
  if (skip >= all.length) return null;
  return { samples: all.subarray(skip), sampleRate, start: Math.max(0, first + skip / sampleRate) };
};

export interface Mic {
  /** The loudest sample of the last moments, 0 to 1. */
  level: () => number;
  start: () => void;
  /** Called on each frame while the timeline plays, with its time now. */
  mark: (timeline: number) => void;
  stop: (from: number) => Take | null;
  close: () => void;
}

export const openMic = async (deviceId: string | undefined, workletUrl: string): Promise<Mic> => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { ...(deviceId && { deviceId: { exact: deviceId } }), echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  const ctx = new AudioContext({ sampleRate: 48000 });
  const close = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => {});
  };
  try {
    await ctx.audioWorklet.addModule(workletUrl);
    await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'dhvani-mic', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    source.connect(node);
    let blocks: MicBlock[] | null = null;
    let pairs: { audio: number; timeline: number }[] = [];
    let peak = 0;
    node.port.onmessage = ({ data }: MessageEvent<MicBlock>) => {
      let top = 0;
      for (let i = 0; i < data.samples.length; i++) top = Math.max(top, Math.abs(data.samples[i]));
      peak = Math.max(top, peak * 0.85);
      blocks?.push(data);
    };
    const track = stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
    return {
      level: () => peak,
      start: () => {
        blocks = [];
        pairs = [];
      },
      mark: (timeline) => void pairs.push({ audio: ctx.currentTime, timeline }),
      stop: (from) => {
        const got = blocks ?? [];
        blocks = null;
        // Heard late by the speakers, taken in late by the microphone.
        return layTake(got, ctx.sampleRate, pairs, (track?.latency ?? 0) + (ctx.outputLatency || ctx.baseLatency || 0), from);
      },
      close,
    };
  } catch (err) {
    close();
    throw err;
  }
};

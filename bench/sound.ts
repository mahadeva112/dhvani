import { SoundMixer } from '../server/lib/soundMix.js';
import { studioOutput } from '../components/useTrackMixer';
import { loudnessLog, setMonitorClock, setMonitorSound } from '../services/soundMonitor';
import { DEFAULT_VIDEO_MIX, type VideoMix } from '../services/videoEdit';

/* The player's own graph (studioOutput and its AudioWorklet) rendered offline, against the sums the MP4 uses. */
const RATE = 48000;
const SECONDS = 3;
const n = RATE * SECONDS;
const tone = (hz: number, amp: number) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE) * (Math.floor(i / 12000) % 2 ? 1 : 0.05));
const sounds = { dub: tone(440, 0.4), original: tone(180, 0.3), music: tone(300, 0.2) };
const mix: VideoMix = { ...DEFAULT_VIDEO_MIX, original: true, sound: { dub: { noise: 20, eq: [0, 0, 4, 0, 0] }, music: { gain: -3, pan: 30 } }, master: { ceilingDb: -3, voice: 0, bass: 0, mid: 0, treble: 0, threshold: 0, startDb: 0, endDb: 0, bed: 0 } };

const through = async (on: boolean) => {
  const ctx = new OfflineAudioContext(2, n, RATE);
  const out = studioOutput(ctx);
  if (on) {
    setMonitorSound({ mix, span: { start: 0, end: SECONDS }, listen: {} });
    setMonitorClock({ t: 0, rate: 1 });
    out.apply({ mix, span: { start: 0, end: SECONDS }, listen: {} });
    // The worklet's script loads before anything plays.
    await new Promise((r) => setTimeout(r, 1500));
  }
  for (const [bus, data] of [[out.voice, sounds.dub], [out.input, sounds.original], [out.music, sounds.music]] as const) {
    const buffer = ctx.createBuffer(1, n, RATE);
    buffer.copyToChannel(data, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(bus);
    source.start(0);
  }
  return ctx.startRendering();
};

const run = async () => {
  const plain = await through(false);
  let worst = 0;
  for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(plain.getChannelData(0)[i] - (sounds.dub[i] + sounds.original[i] + sounds.music[i])));
  const straight = worst;
  const heard = await through(true);
  const mixer = new SoundMixer(RATE);
  mixer.set(mix, { span: { start: 0, end: SECONDS } });
  const mine = [new Float32Array(n), new Float32Array(n)];
  for (let at = 0; at < n; at += 128) {
    const part = (x: Float32Array) => [x.slice(at, at + 128), x.slice(at, at + 128)];
    const o = [new Float32Array(128), new Float32Array(128)];
    mixer.run({ dub: part(sounds.dub), original: part(sounds.original), music: part(sounds.music) }, o, 128, at / RATE);
    o.forEach((b, ch) => mine[ch].set(b, at));
  }
  worst = 0;
  let peak = 0;
  for (const ch of [0, 1]) {
    const got = heard.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      worst = Math.max(worst, Math.abs(got[i] - mine[ch][i]));
      peak = Math.max(peak, Math.abs(got[i]));
    }
  }
  return { straightOff: straight, workletOff: worst, peak, whole: loudnessLog.integrated, now: loudnessLog.now };
};
run().then(
  (r) => {
    document.getElementById('out')!.textContent = JSON.stringify(r);
  },
  (e) => {
    document.getElementById('out')!.textContent = `failed: ${e?.stack ?? e}`;
  }
);

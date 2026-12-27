// A made-up synced dub for benches: six lines by two speakers, a sync report
// and an original with sound where they speak. Shared by the benches that draw
// the real Edit timing. Nothing here reaches the app's build.
import type { SyncBank } from '../services/syncEditModel';
import type { SyncReport } from '../services/syncService';

export const RATE = 8000;
const SIX = [
  [0.8, 3.2, 'Priya', 'नमस्ते, मैं प्रिया हूँ'],
  [3.6, 6.4, 'Arjun', 'आज हम बात करेंगे'],
  [7.0, 10.2, 'Priya', 'आवाज़ के बारे में'],
  [11.0, 14.0, 'Arjun', 'एक अच्छी डबिंग'],
  [15.2, 18.6, 'Priya', 'कैसे बनती है'],
  [20.0, 24.5, 'Arjun', 'चलिए शुरू करते हैं'],
] as const;
/** ?long: the six lines again every 25 s for ten minutes, to time scrolling and zooming a long project. */
const REPEATS = new URLSearchParams(location.search).has('long') ? 24 : 1;
export const TOTAL = REPEATS > 1 ? REPEATS * 25 : 30;
export const LINES: (readonly [number, number, string, string])[] = Array.from({ length: REPEATS }, (_, r) =>
  SIX.map(([s, e, who, text]) => [s + r * 25, e + r * 25, who, text] as const)
).flat();

export const bank: SyncBank = {
  bankId: 'bench',
  sampleRate: RATE,
  float: true,
  speakerGains: {},
  lines: LINES.map(([s, e, speaker], i) => ({
    key: `u${i}`,
    speaker,
    bankStart: Math.round(i * 5 * RATE),
    length: Math.round((e - s) * RATE),
    startSample: Math.round(s * RATE),
    lead: 0.05,
    speech: e - s - 0.1,
    gain: 1,
    hash: `h${i}`,
    cuts: [],
    crossfade: 0,
    dropped: 0,
    locked: false,
  })),
};

/** The bank's own sound, made up: words that rise and fall, so the dub's clips have a wave to draw. */
export const bankWav = (() => {
  const n = LINES.length * 5 * RATE;
  const view = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i += 1) {
    const t = i / RATE;
    const word = Math.abs(Math.sin(t * 7.3)) ** 1.5 * (0.35 + 0.65 * Math.abs(Math.sin(t * 1.9)));
    view.setInt16(44 + i * 2, 24000 * word * Math.sin(t * 1100) * (0.7 + 0.3 * Math.sin(t * 173)), true);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
})();

export const report = {
  tolerance: 0.3,
  duration: TOTAL,
  precision: 'standard',
  join: {},
  summary: { lines: LINES.length, inSync: LINES.length, medianError: 0, p90Error: 0, maxError: 0, overlaps: 0, exceeded: 0, short: 0, suggestionsAsked: 0, suggested: 0, meaningRejected: 0, suggestionError: null, pauseTrimmed: 0, late: 0, tightJoins: 0, silent: 0 },
  units: LINES.map(([s, e, speaker, text], i) => ({
    index: i,
    key: `u${i}`,
    cueIds: [i],
    speaker,
    text,
    sourceText: text,
    srcStart: s - 0.1,
    srcEnd: e + 0.1,
    placedStart: s,
    placedEnd: e,
    offset: 0,
    overrun: 0,
    inSync: true,
    silent: false,
    exceeded: false,
    exceededBy: 0,
    short: false,
    shortBy: 0,
    speech: e - s,
    targetChars: null,
    suggestion: null,
    pauseTrimmed: 0,
  })),
} as unknown as SyncReport;

export const makeOriginal = () => {
  const buffer = new AudioBuffer({ length: TOTAL * RATE, sampleRate: RATE });
  const data = buffer.getChannelData(0);
  for (const [s, e] of LINES) for (let n = Math.round(s * RATE); n < e * RATE; n++) data[n] = Math.sin(n / 7) * (0.3 + 0.3 * Math.sin(n / 900));
  return buffer;
};

export const speakerLanes = {
  colors: { Priya: '#14b8a6', Arjun: '#c084fc' },
  captions: { Priya: 'Priya', Arjun: 'Arjun' },
  levels: { Priya: 0, Arjun: 0 },
  monitor: {},
  onLevel: () => {},
  onMonitor: () => {},
};

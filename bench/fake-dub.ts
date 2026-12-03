// A made-up synced dub for benches: six lines by two speakers, a sync report
// and an original with sound where they speak. Shared by the benches that draw
// the real Edit timing. Nothing here reaches the app's build.
import type { SyncBank } from '../services/syncEditModel';
import type { SyncReport } from '../services/syncService';

export const RATE = 8000;
export const TOTAL = 30;
export const LINES = [
  [0.8, 3.2, 'Priya', 'नमस्ते, मैं प्रिया हूँ'],
  [3.6, 6.4, 'Arjun', 'आज हम बात करेंगे'],
  [7.0, 10.2, 'Priya', 'आवाज़ के बारे में'],
  [11.0, 14.0, 'Arjun', 'एक अच्छी डबिंग'],
  [15.2, 18.6, 'Priya', 'कैसे बनती है'],
  [20.0, 24.5, 'Arjun', 'चलिए शुरू करते हैं'],
] as const;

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

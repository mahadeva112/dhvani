// Timeline bench: the real Edit timing (SyncEditTimeline) in Video edit's
// compact form, on made-up lines and a made-up original, to look at the lane
// groups and the tool row without a synced project. Open bench/timeline.html
// on the "bench" server. Nothing here reaches the app's build.
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SyncEditTimeline, type ExtraLane, type LaneClock } from '../components/SyncEditTimeline';
import type { SyncBank, SyncEdits } from '../services/syncEditModel';
import type { SyncReport } from '../services/syncService';

const PLAIN = new URLSearchParams(location.search).has('plain');
const RATE = 8000;
const TOTAL = 30;
const LINES = [
  [0.8, 3.2, 'Priya', 'नमस्ते, मैं प्रिया हूँ'],
  [3.6, 6.4, 'Arjun', 'आज हम बात करेंगे'],
  [7.0, 10.2, 'Priya', 'आवाज़ के बारे में'],
  [11.0, 14.0, 'Arjun', 'एक अच्छी डबिंग'],
  [15.2, 18.6, 'Priya', 'कैसे बनती है'],
  [20.0, 24.5, 'Arjun', 'चलिए शुरू करते हैं'],
] as const;

const bank: SyncBank = {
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

const report = {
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

const original = (() => {
  const buffer = new AudioBuffer({ length: TOTAL * RATE, sampleRate: RATE });
  const data = buffer.getChannelData(0);
  for (const [s, e] of LINES) for (let n = Math.round(s * RATE); n < e * RATE; n++) data[n] = Math.sin(n / 7) * (0.3 + 0.3 * Math.sin(n / 900));
  return buffer;
})();

const bar = (clock: LaneClock, from: number, to: number, label: string, cls: string) => (
  <span key={`${from}`} className={`absolute top-1 bottom-1 rounded px-1 text-[10px] truncate ${cls}`} style={{ left: `${clock.pct(from)}%`, width: `${((to - from) / clock.windowSeconds) * 100}%` }}>
    {label}
  </span>
);
const GROUP = { id: 'textPerson', label: 'Text & person' };

const Bench = () => {
  const [edits, setEdits] = useState<SyncEdits | null>(null);
  const [t, setT] = useState(2);
  const lanes = useMemo<ExtraLane[]>(
    () => [
      { key: 'video', height: 40, head: <span>V1 Video</span>, render: (c) => bar(c, 0, 29.5, 'clip.mp4', 'bg-violet-700/70 text-white') },
      { key: 'texts', height: 26, group: GROUP, color: '#e879f9', bars: [{ start: 1.2, end: 6.4 }], head: <span>T1 Text</span>, render: (c) => bar(c, 1.2, 6.4, 'नमस्कार', 'bg-fuchsia-500/50 text-white') },
      { key: 'person', height: 26, group: GROUP, color: '#34d399', bars: [{ start: 14.8, end: 18.6 }], head: <span>Person</span>, render: (c) => bar(c, 14.8, 18.6, 'Person found', 'bg-emerald-700/50 text-white') },
      { key: 'textsBehind', height: 26, group: GROUP, color: '#a78bfa', bars: [{ start: 14.8, end: 18.6 }], head: <span>T2 Behind</span>, render: (c) => bar(c, 14.8, 18.6, 'आवाज़', 'bg-violet-500/50 text-white') },
      { key: 'captions', height: 30, head: <span>ST1 Captions</span>, render: (c) => <>{LINES.map(([s, e, , text]) => bar(c, s, e, text, 'bg-amber-900/60 text-amber-100'))}</> },
    ],
    []
  );
  return (
    <div className="h-screen p-3 flex flex-col bg-[#08090a]">
      <SyncEditTimeline
        bank={bank}
        bankBlob={null}
        baseReport={report}
        edits={edits}
        onChange={(next) => setEdits(next)}
        status={{ state: 'ready' }}
        onRetry={() => {}}
        sourceBuffer={original}
        total={TOTAL}
        targetLanguage="Hindi"
        currentTime={t}
        isPlaying={false}
        onSeek={setT}
        onPlayFrom={setT}
        onClose={() => {}}
        speakerLanes={{
          colors: { Priya: '#14b8a6', Arjun: '#c084fc' },
          captions: { Priya: 'Priya', Arjun: 'Arjun' },
          levels: { Priya: 0, Arjun: 0 },
          monitor: {},
          onLevel: () => {},
          onMonitor: () => {},
        }}
        // ?plain: the Dub step's Edit timing, with no Video edit lanes.
        extraLanes={PLAIN ? undefined : lanes}
        onDropVideo={PLAIN ? undefined : () => {}}
        title={PLAIN ? undefined : 'Video edit'}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);

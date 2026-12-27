// The Dub page's timeline on a made-up dub, to see it from afar: open with ?talk (an hour, 700 lines).
// ?data=/tmp/far-view.json: a real project's own lines and levels instead, kept out of the repo
// ({ rate, total, peaks: { source, synced }: [up, down] as base64 bytes, lines: [n, from, to, dubFrom, dubTo, …, source, dub] }).
// Nothing here reaches the app's build.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SyncAlignmentView } from '../components/SyncAlignmentView';
import { TrackStrip } from '../components/TrackStrip';
import type { SyncReport } from '../services/syncService';
import { LINES, RATE, TOTAL, makeOriginal, report } from './fake-dub';

const file = new URLSearchParams(location.search).get('data');

const madeUp = () => {
  const dub = new AudioBuffer({ length: TOTAL * RATE, sampleRate: RATE });
  const data = dub.getChannelData(0);
  LINES.forEach(([s, e], i) => {
    if (report.units[i].placedStart === null) return;
    const loud = 0.3 + 0.6 * Math.abs(Math.sin(i * 12.9898));
    for (let n = Math.round(s * RATE); n < e * RATE; n++) data[n] = loud * Math.abs(Math.sin((n / RATE) * 7.3)) * Math.sin(n / 5);
  });
  return { report, source: makeOriginal(), dub };
};

const real = async (path: string) => {
  const d = await (await fetch(path)).json();
  const R = 8000;
  const sound = ([up, down]: string[]) => {
    const [a, b] = [up, down].map((s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
    const buffer = new AudioBuffer({ length: Math.ceil(d.total * R), sampleRate: R });
    const data = buffer.getChannelData(0);
    const per = R / d.rate;
    for (let i = 0; i < data.length; i++) {
      const k = Math.floor(i / per);
      data[i] = (i % 2 ? (a[k] ?? 0) : -(b[k] ?? 0)) / 255;
    }
    return buffer;
  };
  const units = d.lines.map((l: any[], index: number) => ({
    ...report.units[0], index, key: `r${index}`, srcStart: l[1], srcEnd: l[2], placedStart: l[3], placedEnd: l[4], offset: l[3] === null ? null : l[3] - l[1], sourceText: l[6], text: l[7],
  }));
  return { report: { ...report, duration: d.total, units } as SyncReport, source: sound(d.peaks.source), dub: sound(d.peaks.synced) };
};

const dub = file ? await real(file) : madeUp();

const Bench = () => {
  const [t, setT] = useState(dub.report.duration * 0.8);
  return (
    <main className="p-6">
      <SyncAlignmentView
        report={dub.report} reportedTime={t} onSeek={setT} isPlaying={false} onTogglePlay={() => {}} sourceBuffer={dub.source} dubBuffer={dub.dub}
        trackHead={(track) => <TrackStrip label={track === 'source' ? 'Original' : 'Synced'} dot={track === 'source' ? 'bg-[#7eadbd]' : 'bg-[#aaabfb]'} level={{ db: track === 'source' ? -24.5 : 1, muted: false }} soloed={false} heard onLevelChange={() => {}} onSolo={() => {}} isPlaying={false} />}
      />
    </main>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);

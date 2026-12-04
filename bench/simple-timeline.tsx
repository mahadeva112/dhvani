// Simple timeline bench: Simple Mode's Check timeline (SimpleTimeline) on
// made-up lines, a made-up original and a fake clock, to try its zoom,
// playhead and scroll bar without a dubbed project. Open
// bench/simple-timeline.html on the "bench" server. Nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SimpleTimeline } from '../components/simple/SimpleTimeline';

const RATE = 8000;
const TOTAL = 74;
const SPEAKERS = [
  { name: 'Speaker 1', color: '#a78bfa' },
  { name: 'Speaker 2', color: '#34d399' },
];
const cues = Array.from({ length: 22 }, (_, i) => {
  const start = 0.3 + i * 3.3;
  return { id: `c${i}`, speaker: i % 5 === 2 ? 'Speaker 2' : 'Speaker 1', start, end: start + 2.4 + (i % 3) * 0.3 };
});
const dubs = cues.map((c, i) => ({
  key: c.id,
  cueIds: [c.id],
  speaker: c.speaker,
  start: c.start + 0.1,
  end: c.end + (i === 20 ? 0.9 : 0),
  roomEnd: c.end + 0.2,
  long: i === 20,
  trimmed: i === 7,
  stale: i === 4,
  muted: i === 9,
}));

const ctx = new OfflineAudioContext(1, RATE * TOTAL, RATE);
const wave = ctx.createBuffer(1, RATE * TOTAL, RATE);
const data = wave.getChannelData(0);
for (const c of cues) for (let i = Math.floor(c.start * RATE); i < c.end * RATE && i < data.length; i++) data[i] = Math.sin(i / 3) * 0.5 * (0.4 + 0.6 * Math.abs(Math.sin(i / 900)));

const App = () => {
  const [time, setTime] = useState(11.84);
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState<string | null>('c0');
  const t0 = useRef({ at: 0, from: 0 });
  useEffect(() => {
    if (!playing) return;
    t0.current = { at: performance.now(), from: time };
    const id = setInterval(() => setTime(t0.current.from + (performance.now() - t0.current.at) / 1000), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const live = () => (playing ? t0.current.from + (performance.now() - t0.current.at) / 1000 : null);
  return (
    <div className="p-6 text-slate-200 flex flex-col gap-3">
      <button type="button" className="self-start h-8 px-3 rounded-lg border border-edge" onClick={() => setPlaying((p) => !p)}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <SimpleTimeline
        duration={TOTAL}
        cues={cues}
        dubs={dubs}
        speakers={SPEAKERS}
        wave={wave}
        pickedCueId={picked}
        pickedKey={picked}
        currentTime={time}
        isPlaying={playing}
        getLiveTime={live}
        targetLanguage="Hindi"
        onSeek={(t) => {
          t0.current = { at: performance.now(), from: t };
          setTime(t);
        }}
        onPick={setPicked}
        onMoveDub={() => {}}
        onTrimDub={() => {}}
        onLineMenu={() => {}}
        onVoice={() => {}}
        inspector={<div className="text-[12px] text-slate-400">Inspector</div>}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);

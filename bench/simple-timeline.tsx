// Simple timeline bench: Simple Mode's Check timeline (SimpleTimeline) on
// made-up lines, a made-up original, a made-up take bank and a fake clock, to
// try its zoom, playhead, scroll bar and every edit (move, trim, stretch,
// fade, volume, slip, copy, cut, roll, join, snap, ripple, lane heights,
// mute / solo) without a dubbed project. Open bench/simple-timeline.html on
// the "bench" server. Nothing here reaches the app's build.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SimpleTimeline } from '../components/simple/SimpleTimeline';
import { joinAt, splitLine } from '../services/simpleLineParts';
import { partEnd, partsOf, type SyncBank, type SyncBankLine, type SyncEdits } from '../services/syncEditModel';
import { computePeaks } from '../services/waveform';
import type { SpeakerMonitor } from '../services/speakerLevels';

const RATE = 8000;
const TOTAL = 74;
const SPEAKERS = [
  { name: 'Speaker 1', color: '#a78bfa' },
  { name: 'Speaker 2', color: '#34d399' },
];
const WORDS = ['यह सवाल हर किसी के मन में आता है', 'जब आप सुबह उठते हैं', 'तो सबसे पहले क्या करते हैं?', 'मैं पहले चाय पीता हूँ', 'देखिए, शरीर को समय चाहिए'];
const cues = Array.from({ length: 22 }, (_, i) => {
  const start = 0.3 + i * 3.3;
  return { id: `c${i}`, speaker: i % 5 === 2 ? 'Speaker 2' : 'Speaker 1', start, end: start + 2.4 + (i % 3) * 0.3 };
});

/** A word-like sound: bursts with short gaps, quiet at the ends. */
const speech = (data: Float32Array, from: number, seconds: number, seed: number, level = 0.6) => {
  for (let i = 0; i < seconds * RATE && from + i < data.length; i++) {
    const t = i / RATE;
    const f = (t * 2.6 + seed) % 1;
    const gate = f < 0.82 ? Math.sin((Math.PI * f) / 0.82) : 0;
    const edge = Math.min(1, t / 0.08, (seconds - t) / 0.12);
    data[from + i] = Math.sin(i / (2.2 + (seed % 3))) * level * gate * edge * (0.5 + 0.5 * Math.abs(Math.sin(t * 17 + seed)));
  }
};

// The original: each cue spoken.
const wave = new OfflineAudioContext(1, RATE * TOTAL, RATE).createBuffer(1, RATE * TOTAL, RATE);
for (const [i, c] of cues.entries()) speech(wave.getChannelData(0), Math.floor(c.start * RATE), c.end - c.start, i);

// The bank: each line's take one after another, 0.2 s of room either side of its words.
const lines: SyncBankLine[] = [];
const lengths = cues.map((c, i) => c.end - c.start + 0.4 + (i === 20 ? 0.9 : 0) + (i % 4 === 1 ? -0.3 : 0));
const bankLength = Math.ceil(lengths.reduce((a, b) => a + b, 0) * RATE) + RATE;
const bankBuffer = new OfflineAudioContext(1, bankLength, RATE).createBuffer(1, bankLength, RATE);
let at = 0;
cues.forEach((c, i) => {
  const length = Math.round(lengths[i] * RATE);
  speech(bankBuffer.getChannelData(0), at + 0.2 * RATE, lengths[i] - 0.4, i * 1.7, 0.75);
  lines.push({
    key: c.id,
    speaker: c.speaker,
    bankStart: at,
    length,
    startSample: Math.round((c.start - 0.1) * RATE),
    lead: 0.2,
    speech: lengths[i] - 0.4,
    gain: 1,
    hash: `h${i}`,
    cuts: [],
    crossfade: 0,
    dropped: 0,
    locked: false,
  });
  at += length;
});
const bank: SyncBank = { bankId: 'bench', sampleRate: RATE, float: true, lines, speakerGains: {} };

const App = () => {
  const [time, setTime] = useState(11.84);
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState<string | null>('c0');
  const [edits, setEdits] = useState<SyncEdits>({});
  const [history, setHistory] = useState<string[]>([]);
  const [snap, setSnap] = useState(true);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [monitor, setMonitor] = useState<Record<string, SpeakerMonitor>>({});
  const t0 = useRef({ at: 0, from: 0 });
  useEffect(() => {
    if (!playing) return;
    t0.current = { at: performance.now(), from: time };
    const id = setInterval(() => setTime(t0.current.from + (performance.now() - t0.current.at) / 1000), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const live = () => (playing ? t0.current.from + (performance.now() - t0.current.at) / 1000 : null);
  const peaks = useMemo(() => computePeaks(bankBuffer), []);
  const change = (next: SyncEdits | null, label: string) => {
    if (!next) return;
    setEdits(next);
    setHistory((h) => [label, ...h].slice(0, 8));
  };
  const dubs = cues.map((c, i) => {
    const line = lines[i];
    const parts = partsOf(edits, line, RATE);
    const own = parts.filter((p) => !p.copy);
    const start = Math.min(...own.map((p) => p.start)) + line.lead;
    const end = Math.max(...own.map(partEnd)) - 0.2;
    return {
      key: c.id,
      cueIds: [c.id],
      speaker: c.speaker,
      start,
      end,
      roomEnd: c.end + 0.2,
      long: end > c.end + 0.35,
      stale: i === 4,
      muted: i === 9,
      text: WORDS[i % WORDS.length],
      parts,
      bankStart: line.bankStart,
      length: line.length,
    };
  });
  return (
    <div className="p-6 text-slate-200 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <button type="button" className="h-8 px-3 rounded-lg border border-edge" onClick={() => setPlaying((p) => !p)}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <span className="text-[12px] text-slate-400" data-testid="history">
          {history.length ? history.join(' · ') : 'No edits yet'}
        </span>
      </div>
      <SimpleTimeline
        duration={TOTAL}
        cues={cues}
        dubs={dubs}
        speakers={SPEAKERS}
        wave={wave}
        bank={{ peaks, sampleRate: RATE }}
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
        onEditLines={(changes, action, key) => {
          const next = { ...edits };
          for (const [k, parts] of Object.entries(changes)) next[k] = { ...edits[k], parts, locked: edits[k]?.locked ?? false };
          change(next, action.replace('{n}', String(Number(key.slice(1)) + 1)));
        }}
        onTrimDub={(key, box) => change(edits, `Stretch ${key} to ${box.start.toFixed(2)}–${box.end.toFixed(2)}`)}
        onSplitAt={(key, t) => change(splitLine(edits, key, t, bank), `Cut ${key}`)}
        onJoinClips={(key, clipId) => change(joinAt(edits, key, clipId, bank), `Join ${key}`)}
        snap={snap}
        onSnapChange={setSnap}
        speakerLevels={{
          levels,
          monitor,
          onLevel: (s, db) => setLevels((l) => ({ ...l, [s]: db })),
          onMonitor: (s, patch) => setMonitor((m) => ({ ...m, [s]: { muted: false, solo: false, ...m[s], ...patch } })),
        }}
        onLineMenu={() => {}}
        onVoice={() => {}}
        inspector={<div className="text-[12px] text-slate-400">Inspector</div>}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);

// Simple Check bench: Simple Mode's whole Check page (cards, timeline,
// inspector, bottom row) on made-up lines with a fake clock, to look at its
// layout without a dubbed project. Open bench/simple-check.html on the
// "bench" server. Nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SimpleCheckPage } from '../components/simple/SimpleCheckPage';
import type { SimpleModeProps } from '../components/simple/SimpleMode';
import type { AudioSegment, BatchJob } from '../types';
import type { SyncUnitReport } from '../services/syncService';
import type { SyncBank, SyncEditPart, SyncEdits } from '../services/syncEditModel';
import { joinAt, lineClips, moveClip, splitLine } from '../services/simpleLineParts';
import { useReviewUndoKeys } from '../components/review/CueEditBar';

const RATE = 8000;
const TOTAL = 40;
const LINES: [number, number, string, string, string][] = [
  [0.13, 2.2, 'Speaker 1', "I don't know how Vicky Yash became Ravana.", 'पता नहीं विक्की यश रावण कैसे बने।'],
  [2.36, 4.3, 'Speaker 1', 'I know him very well.', 'मैं उन्हें अच्छी तरह जानता हूँ।'],
  [4.7, 8.0, 'Speaker 2', 'The idea was that there had to be a lot of shades of', 'मकसद यह था कि रावण के कई पहलू दिखें'],
  [8.2, 11.34, 'Speaker 2', 'Ravana in terms of why he was who he was.', 'इस बारे में कि वो ऐसे क्यों थे जैसे वो थे।'],
  [11.7, 13.88, 'Speaker 1', "Ravana, he's a great scholar,", 'रावण, वो एक महान विद्वान हैं,'],
  [15.0, 16.26, 'Speaker 1', 'a very accomplished', 'कई मायनों में'],
  [17.12, 20.92, 'Speaker 1', 'king in various ways, and a very just administrator,', 'एक बहुत ही निपुण राजा, और एक बेहद न्यायप्रिय शासक,'],
  [22.4, 29.56, 'Speaker 1', 'and yet he did what he did, and that is the story we wanted to tell.', 'फिर भी उन्होंने जो किया, वही कहानी हम कहना चाहते थे।'],
];

const segments = LINES.map(([s, e, speaker, en, hi], i) => ({
  id: `c${i}`,
  startTime: s,
  endTime: e,
  duration: e - s,
  speaker,
  originalText: en,
  textSource: en,
  targetText: hi,
  textTarget: hi,
})) as unknown as AudioSegment[];

// Cues 0+1 and 2+3 are voiced as one line each, as Sync joins cues said in one go.
const GROUPS = [[0, 1], [2, 3], [4], [5], [6], [7]];
const units = GROUPS.map((group) => {
  const first = LINES[group[0]];
  const last = LINES[group[group.length - 1]];
  const i = group[0];
  return {
    index: i,
    key: `c${i}`,
    cueIds: group.map((g) => `c${g}`),
    speaker: first[2],
    text: group.map((g) => LINES[g][4]).join(' '),
    sourceText: group.map((g) => LINES[g][3]).join(' '),
    srcStart: first[0],
    srcEnd: last[1],
    placedStart: first[0] + 0.05,
    placedEnd: last[1] + (i === 7 ? 1.6 : 0),
  };
}) as unknown as SyncUnitReport[];

// A made-up bank, one take per line, so the bench can cut, move and join clips as the app does.
const BANK_RATE = 1000;
const bank = {
  bankId: 'bench',
  sampleRate: BANK_RATE,
  float: false,
  speakerGains: {},
  lines: (units as unknown as { key: string; placedStart: number; placedEnd: number }[]).map((u) => ({
    key: u.key,
    speaker: 'A',
    bankStart: 0,
    length: Math.round((u.placedEnd - u.placedStart) * BANK_RATE),
    startSample: Math.round(u.placedStart * BANK_RATE),
    lead: 0,
    speech: u.placedEnd - u.placedStart,
    gain: 1,
    hash: u.key,
    cuts: [],
    crossfade: 0,
    dropped: 0,
    locked: false,
  })),
} as unknown as SyncBank;

const ctx = new OfflineAudioContext(1, RATE * TOTAL, RATE);
const audio = ctx.createBuffer(1, RATE * TOTAL, RATE);
const data = audio.getChannelData(0);
for (const [s, e] of LINES) for (let i = Math.floor(s * RATE); i < e * RATE; i++) data[i] = Math.sin(i / 3) * 0.5 * (0.4 + 0.6 * Math.abs(Math.sin(i / 900)));
const job = { id: 'bench', audioBuffer: audio, language: 'Hindi' } as unknown as BatchJob;

const App = () => {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [segs, setSegs] = useState(segments);
  const [edits, setEdits] = useState<SyncEdits>({});
  const [bg, setBg] = useState<{ blob: Blob; gainDb: number; muted: boolean } | null>(null);
  const [mode, setMode] = useState<'source' | 'synth' | 'both'>('synth');
  const [levels, setLevels] = useState({ source: { db: 0, muted: false }, synth: { db: 0, muted: false } });
  const clips = Object.fromEntries(
    Object.keys(edits)
      .map((key) => [key, lineClips(edits, key, bank)] as const)
      .filter(([, c]) => c.length > 1)
  );
  const placed = units.map((u) => {
    const c = edits[u.key] ? lineClips(edits, u.key, bank) : null;
    return c?.length ? { ...u, placedStart: Math.min(...c.map((x) => x.start)), placedEnd: Math.max(...c.map((x) => x.end)) } : u;
  });
  // A small history, as the app's: every edit is one step; Ctrl+Z / Ctrl+Shift+Z step it.
  const [steps, setSteps] = useState<{ past: { segs: AudioSegment[]; edits: SyncEdits; label: string }[]; future: { segs: AudioSegment[]; edits: SyncEdits; label: string }[] }>({ past: [], future: [] });
  const record = (label: string) => setSteps((h) => ({ past: [...h.past, { segs, edits, label }], future: [] }));
  const undo = () => {
    const last = steps.past[steps.past.length - 1];
    if (!last) return;
    setSteps({ past: steps.past.slice(0, -1), future: [{ segs, edits, label: last.label }, ...steps.future] });
    setSegs(last.segs);
    setEdits(last.edits);
  };
  const redo = () => {
    const next = steps.future[0];
    if (!next) return;
    setSteps({ past: [...steps.past, { segs, edits, label: next.label }], future: steps.future.slice(1) });
    setSegs(next.segs);
    setEdits(next.edits);
  };
  useReviewUndoKeys(true, { undoLabel: null, redoLabel: null, baseLabel: null, undo, redo, backToBase: () => {} } as never);
  const change = (next: SyncEdits | null, label = 'Edit') => {
    if (!next) return;
    record(label);
    setEdits(next);
  };
  const t0 = useRef({ at: 0, from: 0 });
  useEffect(() => {
    if (!playing) return;
    t0.current = { at: performance.now(), from: time };
    const id = setInterval(() => setTime(t0.current.from + (performance.now() - t0.current.at) / 1000), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const props = {
    // The bank and the edits, so the timeline edits clips as in the app.
    job: { ...job, syncBank: bank, syncEdits: edits },
    onEditLines: (changes: Record<string, SyncEditPart[]>, label: string) => {
      record(label);
      setEdits((all) => {
        const next = { ...all };
        for (const [key, parts] of Object.entries(changes)) next[key] = { ...all[key], parts, locked: all[key]?.locked ?? false };
        return next;
      });
    },
    segments: segs,
    units: placed,
    lineClips: clips,
    onSplitLine: (key: string, t: number) => change(splitLine(edits, key, t, bank), `Cut ${key}`),
    onJoinClips: (key: string, id: string) => change(joinAt(edits, key, id, bank), `Join ${key}`),
    onMoveClip: (key: string, id: string, delta: number) => change(moveClip(edits, key, id, delta, bank), `Move part of ${key}`),
    player: {
      currentTime: time,
      isPlaying: playing,
      getLiveTime: () => (playing ? t0.current.from + (performance.now() - t0.current.at) / 1000 : null),
      playbackRate: 1,
      duration: TOTAL,
      onSeek: (t: number) => {
        t0.current = { at: performance.now(), from: t };
        setTime(t);
      },
      onTogglePlay: () => setPlaying((p) => !p),
      trackMode: mode,
      onTrackModeChange: (m: 'source' | 'synth' | 'both') => setMode(m),
      levels,
      onLevelChange: (track: 'source' | 'synth', patch: Partial<{ db: number; muted: boolean }>) => setLevels((all) => ({ ...all, [track]: { ...all[track], ...patch } })),
    },
    video: null,
    onUpdateSegment: (id: string | number, u: Partial<AudioSegment>) => {
      record(`Words ${id}`);
      setSegs((all) => all.map((s) => (s.id === id ? { ...s, ...u } : s)));
    },
    onRedoLine: () => {},
    onRetranslateCues: (cues: AudioSegment[], signal: AbortSignal) =>
      new Promise<AudioSegment[]>((resolve, reject) => {
        const timer = setTimeout(() => resolve(cues.map((c) => ({ ...c, textTarget: `(नया) ${c.textSource}`, targetText: `(नया) ${c.textSource}` }))), 1500);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('stopped'));
        });
      }),
    onHearOriginal: (start: number, end: number) => console.log('hear', start, end),
    lockedKeys: new Set(['c4']),
    onToggleLock: () => {},
    onMoveLine: () => {},
    onTrimLine: () => {},
    trimmedKeys: new Set(['c5']),
    onRegenerateTrim: async () => {},
    pendingWordKeys: new Set(['c2']),
    mutedKeys: new Set<string>(),
    lineGains: {},
    onSetLineGain: () => {},
    onSetLineMuted: () => {},
    onDownloadLine: async () => {},
    loadCredits: async () => ({ used: 880_818, limit: 14_000_000 }),
    background: bg,
    onKeepBackground: (signal: AbortSignal) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          // A fake background: soft noise the whole length, louder in the gaps.
          const n = RATE * TOTAL;
          const pcm = new Int16Array(n);
          for (let i = 0; i < n; i++) pcm[i] = (Math.random() - 0.5) * 6000 * (0.5 + 0.5 * Math.sin(i / (RATE * 2)));
          const head = new DataView(new ArrayBuffer(44));
          const w = (o: number, t: string) => [...t].forEach((c, k) => head.setUint8(o + k, c.charCodeAt(0)));
          w(0, 'RIFF'); head.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); head.setUint32(16, 16, true); head.setUint16(20, 1, true);
          head.setUint16(22, 1, true); head.setUint32(24, RATE, true); head.setUint32(28, RATE * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true);
          w(36, 'data'); head.setUint32(40, n * 2, true);
          setBg({ blob: new Blob([head.buffer, pcm.buffer], { type: 'audio/wav' }), gainDb: 0, muted: false });
          resolve({ credits: 412, format: 'mp3_44100_192' });
        }, 1500);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('stopped'));
        });
      }),
    onSetBackground: (patch: { gainDb?: number; muted?: boolean }) => setBg((b) => b && { ...b, ...patch }),
    onRemoveBackground: () => setBg(null),
    onDownloadBackground: async () => console.log('M&E'),
    history: { undoLabel: steps.past[steps.past.length - 1]?.label ?? null, redoLabel: steps.future[0]?.label ?? null, onUndo: undo, onRedo: redo },
    speakers: [
      { name: 'Speaker 1', color: '#a78bfa', cues: 6, seconds: 20, voiceName: 'Sadhguru Hindi', firstLine: null },
      { name: 'Speaker 2', color: '#2dd4bf', cues: 2, seconds: 6, voiceName: 'Rachel', firstLine: null },
    ],
    renderSpeakerVoicePicker: () => null,
    targetLanguage: 'Hindi',
    languages: ['Hindi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Kannada'],
    languageFamily: [
      { id: 'bench', language: 'Hindi' },
      { id: 'bench-ta', language: 'Tamil' },
    ],
    onOpenProject: (id: string) => console.log('open', id),
    onAddLanguage: async (language: string) => console.log('add', language),
    onOpenPro: () => {},
    onDownload: () => {},
  } as unknown as SimpleModeProps & { job: BatchJob; onDownload: () => void };
  return (
    <div className="h-screen p-4 flex flex-col text-slate-200">
      <SimpleCheckPage {...props} />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);

// Mock, not wired: Video edit's timeline when a text page (Text, Titles, Motion) is open.
// The text lanes stay open and bigger; V1–Vn fold into one row; under the bar only the dub shows,
// the other sound tracks fold into one row. A dropdown picks All tracks, Text and captions, Video or Audio;
// text pages start on Text and captions, Clip on Video, Media on All tracks.
// Open bench/text-focus-mock.html on the "bench" server. Nothing here reaches the app's build.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { Select } from '../components/Select';
import { ChevronDown, ChevronRight, Clapperboard, Eye, FolderOpen, Layers, Lock, LockOpen, Move, Orbit, Pause, Play, Rows3, Type, LayoutTemplate } from 'lucide-react';

type Page = 'media' | 'clip' | 'text' | 'titles' | 'motion';
const PAGES: { id: Page; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'media', label: 'Media', icon: FolderOpen },
  { id: 'clip', label: 'Clip', icon: Clapperboard },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'titles', label: 'Titles', icon: LayoutTemplate },
  { id: 'motion', label: 'Motion', icon: Orbit },
];
const TEXT_PAGES: Page[] = ['text', 'titles', 'motion'];
type View = 'all' | 'captions' | 'text' | 'video' | 'audio';

const SPAN = 30;
const pct = (t: number) => (t / SPAN) * 100;
const CAPTIONS: [number, number, string][] = [
  [0.4, 2.6, 'नमस्ते, मैं प्रिया हूँ'],
  [2.9, 5.6, 'आज हम बात करेंगे'],
  [6.0, 8.9, 'आवाज़ के बारे में'],
  [9.3, 12.4, 'हर भाषा की अपनी लय है'],
  [12.9, 15.8, 'और हर लय का अर्थ'],
  [16.3, 19.6, 'सुनिए ध्यान से'],
  [20.1, 23.5, 'यही असली बात है'],
  [24.0, 27.2, 'धन्यवाद'],
];
const LINES: [number, number, string][] = [
  [0.3, 5.7, '26b'],
  [6.0, 12.5, '26c'],
  [12.8, 19.8, '27'],
  [20.0, 27.4, '28a'],
];

/** A waveform drawn from a seed, the app's DaVinci-like look. */
const Wave: React.FC<{ seed: number; className?: string }> = ({ seed, className = '' }) => {
  const bars = Array.from({ length: 90 }, (_, i) => {
    const v = Math.abs(Math.sin(i * 0.37 + seed) * Math.cos(i * 0.11 + seed * 2)) * 0.85 + 0.08;
    return i % 23 > 19 ? 0.05 : v;
  });
  return (
    <svg viewBox="0 0 90 20" preserveAspectRatio="none" className={`absolute inset-0 w-full h-full ${className}`} aria-hidden="true">
      {bars.map((v, i) => (
        <rect key={i} x={i + 0.15} width={0.7} y={10 - v * 9} height={v * 18} fill="currentColor" />
      ))}
    </svg>
  );
};

const Mock = () => {
  const [page, setPage] = useState<Page>('text');
  // What the timeline shows: every track, or one kind open and the rest folded. Each page starts on its own.
  const [view, setView] = useState<View>('text');
  const [playing, setPlaying] = useState(false);
  // Bench only: the track heads as they are now, or the calmer ones.
  const [clean, setClean] = useState(true);
  const goTo = (p: Page) => {
    setPage(p);
    setView(p === 'motion' ? 'captions' : TEXT_PAGES.includes(p) ? 'text' : p === 'clip' ? 'video' : 'all');
  };
  const captionsOpen = view === 'all' || view === 'captions';
  const textOpen = view === 'all' || view === 'text';
  const videoOpen = view === 'all' || view === 'video';
  const audioOpen = view === 'all' || view === 'audio';
  const focused = view === 'text' || view === 'captions';
  const textPage = TEXT_PAGES.includes(page);
  const t = 10.6;

  const head = (children: React.ReactNode, height: number, extra = '') => (
    <div className={`px-2 flex items-center gap-1.5 overflow-hidden border-b border-edge text-[11.5px] text-slate-300 ${extra}`} style={{ height }}>
      {children}
    </div>
  );
  const lane = (children: React.ReactNode, height: number, extra = '') => (
    <div className={`relative border-b border-edge bg-slate-950/40 overflow-hidden ${extra}`} style={{ height }}>
      {children}
    </div>
  );
  const iconBtn = (Icon: React.ComponentType<{ className?: string }>, label: string) => (
    <span title={label} className="shrink-0 grid place-items-center w-6 h-6 rounded text-slate-500">
      <Icon className="w-3.5 h-3.5" />
    </span>
  );
  /**
   * The calmer head: a thin colour edge instead of dots, the short code muted, one line of name.
   * Counts and the voice go in the hover tip; the buttons show on hover (or when on).
   */
  const quiet = (o: { code?: string; name: string; color: string; height: number; dim?: boolean; tip?: string; icons?: React.ReactNode; ms?: boolean }) => (
    <div className="group relative pl-3 pr-1.5 flex items-center gap-2 overflow-hidden border-b border-edge" style={{ height: o.height }} title={o.tip}>
      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r" style={{ background: o.color }} />
      {o.code && <span className="w-6 shrink-0 font-mono text-[10px] text-slate-500">{o.code}</span>}
      <span className={`flex-1 truncate text-[11.5px] ${o.dim ? 'text-slate-500' : 'text-slate-300'}`}>{o.name}</span>
      <span className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100">
        {o.ms && ['M', 'S'].map((k) => <span key={k} className="w-5 h-5 rounded border border-slate-700 grid place-items-center text-[10px] text-slate-400">{k}</span>)}
        {o.icons}
      </span>
    </div>
  );
  const quietGroup = (label: string, count: number) => (
    <div className="h-5 px-2 flex items-center gap-1 border-b border-edge bg-slate-900/30 text-[10.5px] text-slate-500">
      <ChevronDown className="w-3 h-3" />
      <span className="font-medium text-slate-400">{label}</span>
      <span className="tabular-nums">· {count}</span>
    </div>
  );
  /** A folded row: name, what it holds, the clips as thin bars; click opens it. */
  const folded = (label: string, tag: string, bars: { from: number; to: number; color: string }[]) => (
    <>
      {head(
        <button type="button" onClick={() => setView('all')} className="flex items-center gap-1.5 min-w-0 text-left cursor-default hover:text-white" title="Folded: click to show every track">
          <ChevronRight className="w-3 h-3 text-slate-500" />
          <span className="font-mono text-[10.5px] font-semibold text-slate-400">{tag}</span>
          <span className="truncate text-slate-500">{label}</span>
        </button>,
        22
      )}
    </>
  );
  const foldedLane = (bars: { from: number; to: number; color: string }[]) =>
    lane(
      bars.map((b, i) => <span key={i} className="absolute top-[7px] bottom-[7px] rounded-sm" style={{ left: `${pct(b.from)}%`, width: `${pct(b.to - b.from)}%`, background: b.color }} />),
      22
    );

  const capH = focused ? 40 : 26;
  const tH = focused ? 40 : 28;

  // The rows, as head + lane pairs, in order.
  const video: [React.ReactNode, React.ReactNode][] = [];
  const audio: [React.ReactNode, React.ReactNode][] = [];

  const v2Head = head(<><span className="font-mono text-[10.5px] font-semibold text-violet-300">V2</span><span className="flex-1 truncate">Video 2</span>{iconBtn(LockOpen, 'Lock')}{iconBtn(Eye, 'Hide')}</>, 30);
  const v2Lane = lane(<span className="absolute top-1 bottom-1 rounded border border-violet-300/60 bg-violet-600/50 text-[10.5px] text-white px-1.5 flex items-center" style={{ left: `${pct(13)}%`, width: `${pct(6)}%` }}>b-roll.mp4</span>, 30);
  const v1Head = head(<><span className="font-mono text-[10.5px] font-semibold text-slate-200">V1</span><span className="flex-1 truncate">Video</span>{iconBtn(Move, 'Size and place')}{iconBtn(Rows3, 'Shows')}</>, 46);
  const v1Lane = lane(
    <div className="absolute inset-y-0 left-0 right-0 flex">
      {Array.from({ length: 16 }, (_, i) => (
        <img key={i} src="/docs/mock-assets/review-video-demo.webp" alt="" className="h-full flex-1 min-w-0 object-cover border-r border-black/50" draggable={false} />
      ))}
    </div>,
    46
  );
  const captionsHead = head(<><span className="font-mono text-[10.5px] font-semibold text-amber-300 pl-3">ST1</span><span className={`flex-1 truncate ${focused ? 'text-amber-100' : ''}`}>Captions</span></>, capH);
  const captionsLane = lane(
    CAPTIONS.map(([a, b, text], i) => (
      <span key={i} className={`absolute top-1.5 bottom-1.5 rounded border px-1.5 flex items-center truncate ${focused ? 'text-[12px]' : 'text-[11px]'} ${i === 3 ? 'border-amber-200 bg-amber-500/45 text-white' : 'border-amber-400/40 bg-amber-500/20 text-amber-50'}`} style={{ left: `${pct(a)}%`, width: `${pct(b - a)}%` }}>
        {text}
      </span>
    )),
    capH
  );
  const groupHead = (label: string, count: number, color: string, open = true) =>
    head(<><ChevronDown className={`w-3 h-3 text-slate-500 ${open ? '' : '-rotate-90'}`} /><span className="w-2 h-2 rounded-full" style={{ background: color }} /><span className="font-semibold text-slate-100">{label}</span><span className="text-[10px] text-slate-500 border border-slate-700 rounded px-1">{count}</span></>, 20, 'bg-slate-900/40');
  const t1Head = head(<><span className="font-mono text-[10.5px] font-semibold text-fuchsia-300 pl-3">T1</span><span className="flex-1 truncate">Front</span></>, tH);
  const t1Lane = lane(<span className="absolute top-1.5 bottom-1.5 rounded border border-fuchsia-300/60 bg-fuchsia-600/45 text-[11px] text-white px-1.5 flex items-center" style={{ left: `${pct(1)}%`, width: `${pct(5)}%` }}>Sadhguru · lower third</span>, tH);
  const personHead = head(<><span className="pl-3 text-teal-300">●</span><span className="flex-1 truncate">Person</span>{iconBtn(Eye, 'Show cut-out')}</>, focused ? 30 : 26);
  const personLane = lane(<span className="absolute top-2 bottom-2 left-0 right-0 rounded-sm bg-teal-700/35" />, focused ? 30 : 26);
  const t2Head = head(<><span className="font-mono text-[10.5px] font-semibold text-fuchsia-300 pl-3">T2</span><span className="flex-1 truncate">Behind</span></>, tH);
  const t2Lane = lane(<span className="absolute top-1.5 bottom-1.5 rounded border border-fuchsia-300/60 bg-fuchsia-800/50 text-[11px] text-white px-1.5 flex items-center" style={{ left: `${pct(16)}%`, width: `${pct(7)}%` }}>ध्यान</span>, tH);

  // Captions are their own lane, over the texts; both sit above the video, as titles sit over pictures in Resolve.
  if (captionsOpen) {
    video.push([clean ? quiet({ code: 'ST1', name: 'Captions', color: '#f59e0b', height: capH }) : captionsHead, captionsLane]);
  } else {
    video.push([folded('8 captions', 'ST1', []), foldedLane(CAPTIONS.map(([a, b]) => ({ from: a, to: b, color: '#d97706aa' })))]);
  }
  if (textOpen) {
    video.push([clean ? quietGroup('Text', 3) : groupHead('Text', 3, '#e879f9'), lane(null, 20, 'bg-slate-900/40')]);
    video.push([clean ? quiet({ code: 'T1', name: 'Front', color: '#e879f9', height: tH }) : t1Head, t1Lane]);
    video.push([clean ? quiet({ name: 'Person', color: '#2dd4bf', height: focused ? 30 : 26, icons: iconBtn(Eye, 'Show cut-out') }) : personHead, personLane]);
    video.push([clean ? quiet({ code: 'T2', name: 'Behind', color: '#c026d3', height: tH }) : t2Head, t2Lane]);
  } else {
    video.push([folded('T1, Person, T2', 'Text', []), foldedLane([{ from: 1, to: 6, color: '#c026d3' }, { from: 16, to: 23, color: '#a21caf' }])]);
  }
  if (videoOpen) {
    video.push([clean ? quiet({ code: 'V2', name: 'Video 2', color: '#8b5cf6', height: 30, icons: <>{iconBtn(LockOpen, 'Lock')}{iconBtn(Eye, 'Hide')}</> }) : v2Head, v2Lane]);
    video.push([clean ? quiet({ code: 'V1', name: 'Video', color: '#94a3b8', height: 46, icons: <>{iconBtn(Move, 'Size and place')}{iconBtn(Rows3, 'Shows')}</> }) : v1Head, v1Lane]);
  } else {
    video.push([folded('2 tracks', 'V1–V2', []), foldedLane([{ from: 0, to: 30, color: '#4b4436' }, { from: 13, to: 19, color: '#7c3aed' }])]);
  }

  const dubHead = head(
    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-indigo-400" /><span className="truncate">{audioOpen ? 'Speaker 2' : 'Hindi dub'}</span><span className="ml-auto text-[10px] text-slate-500">112 lines</span></span>
      {audioOpen && <span className="text-[10.5px] text-slate-500 truncate">Sadhguru Hindi · 5.8 syllables/s</span>}
    </div>,
    audioOpen && !clean ? 64 : 44
  );
  const dubLane = lane(
    LINES.map(([a, b, id], i) => (
      <span key={id} className="absolute top-1 bottom-1 rounded-md bg-indigo-500/45 border border-indigo-300/30 overflow-hidden" style={{ left: `${pct(a)}%`, width: `${pct(b - a)}%` }}>
        <Wave seed={i * 3 + 1} className="text-indigo-100/90" />
        <span className="absolute left-1 bottom-0.5 text-[10px] text-white/90 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />{id}<Lock className="w-2.5 h-2.5" /></span>
      </span>
    )),
    audioOpen && !clean ? 64 : 44
  );

  if (!audioOpen) {
    // All the sound in one folded row: the dub's lines as bars, so where it speaks still shows. Audio or All tracks opens it.
    audio.push([folded('Hindi dub, Original, 3 more', 'Audio', []), foldedLane([{ from: 0, to: 30, color: '#155e7566' }, ...LINES.map(([a, b]) => ({ from: a, to: b, color: '#6366f1' }))])]);
  } else {
    audio.push([clean ? quietGroup('Hindi dub', 4) : groupHead('Hindi dub', 4, '#818cf8'), lane(null, 20, 'bg-slate-900/40')]);
    audio.push([
      clean ? quiet({ name: 'Original', color: '#22d3ee', height: 30, tip: 'Original · locked', icons: <Lock className="w-3 h-3 text-slate-600" /> }) : head(<><span className="pl-3 w-2 h-2 rounded-sm bg-cyan-400" /><span className="flex-1 truncate pl-1">Original</span><Lock className="w-3 h-3 text-slate-600" /></>, 30),
      lane(<span className="absolute inset-y-1 left-0 right-0 text-cyan-300/40"><Wave seed={9} /></span>, 30),
    ]);
    audio.push([clean ? quiet({ name: 'Speaker 2', color: '#818cf8', height: 44, tip: 'Speaker 2 · 112 lines · Sadhguru Hindi · 5.8 syllables/s', ms: true }) : dubHead, dubLane]);
    audio.push([clean ? quiet({ name: 'Speaker 3', color: '#2dd4bf', height: 40, tip: 'Speaker 3 · 3 lines', ms: true }) : head(<><span className="pl-3 w-2 h-2 rounded-full bg-teal-400" /><span className="flex-1 truncate pl-1">Speaker 3</span><span className="text-[10px] text-slate-500">3 lines</span></>, 40), lane(null, 40)]);
    audio.push([clean ? quiet({ name: 'Original clips', color: '#38bdf8', height: 36, dim: true, tip: 'Original clips · empty' }) : head(<><span className="pl-3 w-2 h-2 rounded-full bg-sky-400" /><span className="flex-1 truncate pl-1">Original clips</span><span className="text-[10px] text-slate-500">0</span></>, 36), lane(<span className="absolute inset-0 flex items-center pl-2 text-[11px] text-slate-600">Drag a stretch of the original down here</span>, 36)]);
  }

  const folds = { captions: 1, text: 3, video: 2, audio: 5 };
  const hidden = (captionsOpen ? 0 : folds.captions) + (textOpen ? 0 : folds.text) + (videoOpen ? 0 : folds.video) + (audioOpen ? 0 : folds.audio);
  const viewOptions = [
    { value: 'all', label: 'All tracks', hint: '11' },
    { value: 'captions', label: 'Captions', hint: '1', description: 'The captions open; texts, video and audio fold' },
    { value: 'text', label: 'Text', hint: '3', description: 'T1, Person, T2 open; captions, video and audio fold' },
    { value: 'video', label: 'Video', hint: '2', description: 'V1, V2… open; captions, texts and audio fold' },
    { value: 'audio', label: 'Audio', hint: '5', description: 'The dub and every audio track open; captions, texts and video fold' },
  ];
  const rows = (list: [React.ReactNode, React.ReactNode][]) => (
    <div className={`grid ${clean ? 'grid-cols-[9.5rem_minmax(0,1fr)]' : 'grid-cols-[12.5rem_minmax(0,1fr)]'}`}>
      <div className="flex flex-col border-r border-edge">{list.map(([h], i) => <React.Fragment key={i}>{h}</React.Fragment>)}</div>
      <div className="relative flex flex-col">
        {list.map(([, l], i) => <React.Fragment key={i}>{l}</React.Fragment>)}
        <span className="absolute top-0 bottom-0 w-px bg-red-500 pointer-events-none" style={{ left: `${pct(t)}%` }} />
      </div>
    </div>
  );

  return (
    <div className="h-screen flex flex-col gap-2 p-2 text-slate-200 text-[12px]">
      {/* Top: rail, the page's panel, the picture */}
      <div className="flex gap-2 min-h-0" style={{ height: 300 }}>
        <nav className="w-14 shrink-0 rounded-[13px] border border-edge bg-[#141518] flex flex-col items-center gap-1 py-2">
          {PAGES.map((p) => (
            <button key={p.id} type="button" onClick={() => goTo(p.id)} aria-pressed={page === p.id} className={`w-11 h-12 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] cursor-default ${page === p.id ? 'bg-violet-500/20 text-violet-100' : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'}`}>
              <p.icon className="w-4 h-4" />
              {p.label}
            </button>
          ))}
        </nav>
        <aside className="w-[340px] shrink-0 rounded-[13px] border border-edge bg-[#141518] p-3 flex flex-col gap-2">
          <div className="text-[13px] font-semibold text-slate-100">{PAGES.find((p) => p.id === page)?.label}</div>
          <div className="text-[11.5px] text-slate-500 leading-snug">
            {textPage ? 'The timeline below shows the text lanes only; video and sound fold into one row each.' : 'Every track is open on this page.'}
          </div>
          <div className="grid grid-cols-2 gap-2 mt-1">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="aspect-[16/10] rounded-lg border border-edge bg-[radial-gradient(120%_90%_at_50%_0%,#2a2c33,#121316)] grid place-items-center text-slate-500 text-[11px]">
                {textPage ? ['Pop in', 'Typewriter', 'Lower third', 'Glow'][i] : ['clip 1', 'clip 2', 'clip 3', 'clip 4'][i]}
              </div>
            ))}
          </div>
        </aside>
        <section className="flex-1 min-w-0 rounded-[13px] border border-edge bg-black relative overflow-hidden">
          <img src="/docs/mock-assets/review-video-demo.webp" alt="Sadhguru" className="absolute inset-0 w-full h-full object-contain" />
          <span className="absolute left-1/2 -translate-x-1/2 bottom-6 px-3 py-1 rounded bg-black/60 text-[18px] text-white">हर भाषा की अपनी लय है</span>
        </section>
      </div>

      {/* The timeline */}
      <div className="flex-1 min-h-0 flex flex-col gap-2 rounded-xl border border-edge bg-slate-950/70 p-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-xl border border-edge bg-slate-950 p-0.5">
            <span className="pl-1.5 pr-1 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Edit</span>
            {[Layers, Move].map((I, i) => (
              <span key={i} className="h-8 w-8 rounded-lg grid place-items-center text-slate-400"><I className="w-4 h-4" /></span>
            ))}
          </div>
          <button type="button" data-bench="heads" onClick={() => setClean((c) => !c)} className="h-8 px-2.5 rounded-lg border border-dashed border-slate-600 text-[11px] text-slate-400 cursor-default">Bench: heads {clean ? 'calm' : 'now'}</button>
          <div className="flex-1 flex items-center justify-center gap-2">
            <button type="button" onClick={() => setPlaying((p) => !p)} className="h-9 w-9 rounded-full bg-white text-black grid place-items-center cursor-default">{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}</button>
            <span className="h-8 px-3 rounded-lg border border-edge bg-slate-950 flex items-center font-mono text-[12px] text-amber-200">00:00:10:15 <span className="text-slate-500 ml-2">/ 00:07:34:00</span></span>
          </div>
          <span className="flex items-center gap-1.5">
            {hidden > 0 && <span className="text-[11px] text-slate-500 tabular-nums">{hidden} folded</span>}
            <Select value={view} onChange={(v) => setView(v as View)} options={viewOptions} ariaLabel="Tracks shown" title="Which tracks the timeline shows" size="sm" searchable={false} className="w-[170px]" menuWidth={290} />
          </span>
        </div>

        <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-edge bg-slate-900/50 overflow-hidden">
          <div className={`overflow-y-auto custom-scrollbar ${audioOpen ? 'shrink-0' : 'flex-1 min-h-0'}`} style={audioOpen ? { maxHeight: '58%' } : undefined}>
            <div className={`grid ${clean ? 'grid-cols-[9.5rem_minmax(0,1fr)]' : 'grid-cols-[12.5rem_minmax(0,1fr)]'} sticky top-0 z-10 bg-[#0e0f12]`}>
              <div className="h-6 px-2 flex items-center font-mono text-[11px] font-semibold text-slate-200 border-b border-r border-edge">0:10.600</div>
              <div className="h-6 relative border-b border-edge text-[10px] text-slate-500 font-mono">
                {[0, 5, 10, 15, 20, 25].map((s) => <span key={s} className="absolute top-1 border-l border-slate-700 pl-1" style={{ left: `${pct(s)}%` }}>0:{String(s).padStart(2, '0')}</span>)}
                <span className="absolute -bottom-0 w-0 h-0 border-x-[6px] border-x-transparent border-t-[8px] border-t-red-500 -translate-x-1/2" style={{ left: `${pct(t)}%` }} />
              </div>
            </div>
            {rows(video)}
          </div>
          <div className="group shrink-0 h-[7px] cursor-row-resize border-y border-[#2c2e35] bg-[#08090b] flex items-center justify-center hover:bg-indigo-500/25">
            <span className="w-10 h-[3px] rounded-full bg-slate-700 group-hover:bg-indigo-300" />
          </div>
          {/* Audio folded: its one row sits at the foot and the video gets the room */}
          <div className={`overflow-y-auto custom-scrollbar ${audioOpen ? 'flex-1 min-h-0' : 'shrink-0'}`}>{rows(audio)}</div>
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Mock />);

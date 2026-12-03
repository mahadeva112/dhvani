// Mock: Video edit's timeline toolbar now, and a compact one with the duplicates taken out.
// Open bench/toolbar-mock.html on the "bench" server. Nothing here reaches the app's build.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import {
  ArrowRightToLine,
  AudioLines,
  Blend,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CircleHelp,
  Ellipsis,
  FoldHorizontal,
  History,
  Layers,
  Link2,
  Magnet,
  Maximize2,
  Play,
  RotateCcw,
  ScanSearch,
  Scissors,
  ScissorsLineDashed,
  SlidersHorizontal,
  Snowflake,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

const btn = 'h-8 w-8 rounded-lg grid place-items-center text-slate-300';
const box = 'flex items-center gap-0.5 rounded-xl border border-edge bg-slate-950 p-0.5';
const on = 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-400/50';
const X: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="relative inline-flex">
    {children}
    <span className="absolute inset-0 rounded-lg ring-2 ring-rose-500/80 pointer-events-none" />
  </span>
);

/** The toolbar as it is today (from the screenshot), with the duplicates ringed in red. */
const Now = () => (
  <div className="flex items-center gap-2 rounded-xl border border-edge bg-slate-950/70 p-2">
    <div className={box}>
      <span className="pl-1.5 pr-1 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Edit</span>
      <span className={`${btn} ${on}`}><Magnet className="w-4 h-4" /></span>
      <span className={btn}><ArrowRightToLine className="w-4 h-4" /></span>
      <span className={btn}><Scissors className="w-4 h-4" /></span>
      <X><span className={btn}><Blend className="w-4 h-4" /></span></X>
      <X><span className={btn}><Snowflake className="w-4 h-4" /></span></X>
      <span className={`${btn} ${on}`}><Link2 className="w-4 h-4" /></span>
    </div>
    <div className={box}>
      <span className={btn}><Undo2 className="w-4 h-4" /></span>
      <span className="h-8 px-1.5 rounded-lg flex items-center gap-1 text-slate-300"><History className="w-4 h-4" /><ChevronDown className="w-3.5 h-3.5 text-slate-500" /></span>
    </div>
    <span className="mx-auto flex items-center gap-2">
      <ChevronsLeft className="w-4 h-4 text-slate-400" />
      <span className="w-9 h-9 rounded-full bg-white grid place-items-center"><Play className="w-4 h-4 text-black fill-black" /></span>
      <ChevronsRight className="w-4 h-4 text-slate-400" />
      <span className="ml-1 rounded-lg border border-edge px-2 py-1 font-mono text-[12px] text-slate-200">00:00:00:00 <span className="text-slate-500">/ 00:00:30:00</span></span>
    </span>
    <div className={box}>
      <span className="pl-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">View</span>
      <X><span className="px-1 text-[11px] text-slate-500">3 folded</span></X>
      <span className="h-7 w-[132px] px-2 rounded-lg border border-edge flex items-center justify-between text-[12px] text-slate-100">Audio <span className="text-slate-500">4</span><ChevronDown className="w-3.5 h-3.5 text-slate-500" /></span>
      <span className={btn}><ZoomOut className="w-4 h-4" /></span>
      <span className="px-2 font-mono text-[11px] text-slate-400">20 s</span>
      <span className={btn}><ZoomIn className="w-4 h-4" /></span>
      <span className={btn}><Maximize2 className="w-3.5 h-3.5" /></span>
      <X><span className={`${btn} opacity-40`}><ScanSearch className="w-3.5 h-3.5" /></span></X>
    </div>
    <span className={`${btn} border border-edge`}><AudioLines className="w-4 h-4" /></span>
    <X><span className={`${btn} border border-edge`}><SlidersHorizontal className="w-4 h-4" /></span></X>
    <span className={`${btn} border border-edge`}><CircleHelp className="w-4 h-4" /></span>
    <X><span className="w-8 h-8 grid place-items-center"><Check className="w-3.5 h-3.5 text-emerald-400" /></span></X>
    <X><span className={`${btn} border border-slate-700 opacity-50`}><RotateCcw className="w-3.5 h-3.5" /></span></X>
    <X><span className="w-8 h-8 rounded-lg bg-indigo-500 grid place-items-center"><Check className="w-3.5 h-3.5 text-white" /></span></X>
  </div>
);

const ib = 'h-7 w-7 rounded-md grid place-items-center text-slate-400 hover:text-white hover:bg-slate-800';
const ibOn = 'h-7 w-7 rounded-md grid place-items-center text-indigo-200 bg-indigo-500/20';
const bar = <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-1" />;

/** Compact: one quiet row, no group boxes or labels; the rarely used things in ⋯. */
const Compact: React.FC<{ tracksOpen?: boolean; moreOpen?: boolean }> = ({ tracksOpen, moreOpen }) => (
  <div className="relative flex items-center h-10 px-1.5 rounded-xl border border-edge bg-slate-950/70">
    <span className="flex items-center">
      <span className={ibOn} title="Snap (N)"><Magnet className="w-4 h-4" /></span>
      <span className={ib} title="Ripple"><ArrowRightToLine className="w-4 h-4" /></span>
      <span className={ibOn} title="Linked"><Link2 className="w-4 h-4" /></span>
      {bar}
      <span className={ib} title="Cut at the playhead (Ctrl B)"><Scissors className="w-4 h-4" /></span>
      {bar}
      <span className={ib} title="Undo"><Undo2 className="w-4 h-4" /></span>
      <span className="h-7 px-1 rounded-md flex items-center text-slate-400"><History className="w-4 h-4" /><ChevronDown className="w-3 h-3 text-slate-600" /></span>
    </span>
    <span className="absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5">
      <span className={ib}><ChevronsLeft className="w-4 h-4" /></span>
      <span className="w-8 h-8 rounded-full bg-white grid place-items-center"><Play className="w-3.5 h-3.5 text-black fill-black ml-px" /></span>
      <span className={ib}><ChevronsRight className="w-4 h-4" /></span>
      <span className="ml-1 font-mono text-[12px] tabular-nums text-sky-200">00:00:00:00<span className="text-slate-600"> / 00:00:30:00</span></span>
    </span>
    <span className="ml-auto flex items-center">
      <span className="relative">
        <span className={`h-7 pl-1.5 pr-1 rounded-md flex items-center gap-1 text-[12px] ${tracksOpen ? 'bg-slate-800 text-white' : 'text-slate-300'}`}>
          <Layers className="w-3.5 h-3.5 text-slate-400" /> Audio <ChevronDown className="w-3 h-3 text-slate-500" />
        </span>
        {tracksOpen && (
          <div className={`absolute right-0 top-full mt-1.5 w-64 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-2xl shadow-black/60 text-[12px] z-10 ${moreOpen ? '-translate-x-[110px]' : ''}`}>
            <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Tracks open</div>
            {[
              ['All tracks', '7'],
              ['Captions', '1'],
              ['Text', '3'],
              ['Video', '2'],
              ['Audio', '4'],
            ].map(([l, n]) => (
              <div key={l} className={`h-7 px-2 rounded-md flex items-center gap-2 ${l === 'Audio' ? 'bg-indigo-500/15 text-white' : 'text-slate-200'}`}>
                <span className={`w-3 h-3 rounded-full border ${l === 'Audio' ? 'border-indigo-400 bg-indigo-400 shadow-[inset_0_0_0_2px_#0f172a]' : 'border-slate-600'}`} />
                <span className="flex-1">{l}</span>
                <span className="text-[10.5px] text-slate-500 tabular-nums">{n}</span>
              </div>
            ))}
            <div className="mt-1 border-t border-white/10 px-2 pt-1.5 pb-1 text-[10.5px] leading-snug text-slate-500">Texts and looks show by themselves when there is one. Click a folded row to open it.</div>
          </div>
        )}
      </span>
      {bar}
      <span className={ib}><ZoomOut className="w-4 h-4" /></span>
      <span className="w-9 text-center font-mono text-[11px] text-slate-500">20 s</span>
      <span className={ib}><ZoomIn className="w-4 h-4" /></span>
      <span className={ib} title="Fit (Shift Z)"><Maximize2 className="w-3.5 h-3.5" /></span>
      {bar}
      <span className="relative">
        <span className={moreOpen ? 'h-7 w-7 rounded-md grid place-items-center bg-slate-800 text-white' : ib}><Ellipsis className="w-4 h-4" /></span>
        {moreOpen && (
          <div className="absolute right-0 top-full mt-1.5 w-60 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-2xl shadow-black/60 text-[12px] z-10">
            <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Whole dub</div>
            <div className="h-8 px-2 rounded-md flex items-center gap-2 text-slate-200"><ScissorsLineDashed className="w-3.5 h-3.5 text-slate-400" /><span className="flex-1">Split at pauses</span><kbd className="text-[10px] text-slate-500">D</kbd></div>
            <div className="h-8 px-2 rounded-md flex items-center gap-2 text-slate-200"><FoldHorizontal className="w-3.5 h-3.5 text-slate-400" /><span className="flex-1">Tighten</span><kbd className="text-[10px] text-slate-500">Q</kbd></div>
            <div className="my-1 border-t border-white/10" />
            <div className="h-8 px-2 rounded-md flex items-center gap-2 text-slate-200"><CircleHelp className="w-3.5 h-3.5 text-slate-400" /><span className="flex-1">Shortcuts</span><kbd className="text-[10px] text-slate-500">?</kbd></div>
            <div className="h-8 px-2 rounded-md flex items-center gap-2 text-rose-300"><RotateCcw className="w-3.5 h-3.5" /><span className="flex-1">Reset all timing edits…</span></div>
          </div>
        )}
      </span>
    </span>
  </div>
);

const Row: React.FC<{ title: string; note: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section className="flex flex-col gap-2">
    <div className="flex items-baseline gap-3">
      <h2 className="text-[13px] font-semibold text-slate-100">{title}</h2>
      <span className="text-[11.5px] text-slate-500">{note}</span>
    </div>
    {children}
  </section>
);

const Mock = () => (
  <div className="min-h-screen p-6 flex flex-col gap-8 text-slate-200" style={{ width: 1480 }}>
    <Row title="Now" note="17 controls in 6 boxes · ringed red: duplicates or useless here (⚙ = lane checkboxes)">
      <Now />
    </Row>
    <Row title="Compact" note="11 controls in one row, no boxes or labels · rare ones in ⋯ · no lane checkboxes">
      <Compact />
    </Row>
    <Row title="Compact, menus open" note="Tracks ▾ (which tracks are open) and ⋯ (whole-dub tools, Shortcuts, Reset)">
      <div className="pb-[220px]">
        <Compact tracksOpen moreOpen />
      </div>
    </Row>
  </div>
);

createRoot(document.getElementById('root')!).render(<Mock />);

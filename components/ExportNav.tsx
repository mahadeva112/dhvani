import React, { useSyncExternalStore } from 'react';
import { AudioLines, Captions, Film, FolderOutput, ListVideo, Package, Scissors } from 'lucide-react';
import { Select } from './Select';

/*
 * One Export window (2026-12-22, docs/final-ui-mock.html). Every way a dub
 * leaves the app (the MP4, DaVinci Resolve, subtitles, the audio, the cut
 * list, the project, the render queue) shows the same list at its left, in a
 * window of the same size: picking another swaps what is beside the list.
 * Each keeps its own component; this holds which are on offer and who opens
 * them, set by the Dub step while it has a dub.
 */

export type ExportKind = 'video' | 'davinci' | 'srt' | 'audio' | 'edl' | 'project' | 'queue';

const KINDS: { id: ExportKind; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'video', label: 'Video (MP4)', icon: Film },
  { id: 'davinci', label: 'DaVinci Resolve', icon: FolderOutput },
  { id: 'srt', label: 'Subtitles', icon: Captions },
  { id: 'audio', label: 'Dub audio', icon: AudioLines },
  { id: 'edl', label: 'Cut list (EDL)', icon: Scissors },
  { id: 'project', label: 'Project and script', icon: Package },
  { id: 'queue', label: 'Render queue', icon: ListVideo },
];

export interface ExportNav {
  /** Why a kind cannot be opened now; one left out can be. */
  off: Partial<Record<ExportKind, string>>;
  go: (kind: ExportKind) => void;
}

let current: ExportNav | null = null;
const listeners = new Set<() => void>();
/** The Dub step sets this while it has a dub, and null when it goes. */
export const setExportNav = (next: ExportNav | null) => {
  current = next;
  listeners.forEach((tell) => tell());
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

/** The window's size with the list in it: the same for every kind but Subtitles, which is as large as the screen lets it and has OtherExports in place of the list. */
export const EXPORT_SIZE = 'max-w-[76rem] h-full max-h-[48rem]';

/**
 * The list for an export window's left side, or undefined where there is none
 * (no dub on screen, as the render queue opened from Tools). `locked` says why
 * the others cannot be picked now, such as a file being made.
 */
export const useExportSide = (kind: ExportKind, locked?: string | null): React.ReactNode | undefined => {
  const nav = useSyncExternalStore(subscribe, () => current);
  if (!nav) return undefined;
  return (
    <nav aria-label="Export" className="shrink-0 w-[196px] max-lg:w-[52px] flex flex-col gap-0.5 p-2 border-r border-edge bg-slate-950/50">
      <span className="h-8 px-2.5 flex items-center text-[13px] font-semibold text-slate-100 max-lg:sr-only">Export</span>
      {KINDS.map(({ id, label, icon: Icon }) => {
        const on = id === kind;
        const why = on ? null : (locked ?? nav.off[id] ?? null);
        return (
          <button
            key={id}
            type="button"
            aria-current={on ? 'page' : undefined}
            disabled={Boolean(why)}
            onClick={() => !on && nav.go(id)}
            title={why ?? label}
            className={`h-9 px-2.5 max-lg:px-0 max-lg:justify-center rounded-lg flex items-center gap-2.5 text-left text-[12.5px] whitespace-nowrap cursor-default disabled:opacity-40 ${
              on ? 'bg-slate-800 text-white' : 'text-slate-300 enabled:hover:bg-slate-800/60 enabled:hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="max-lg:sr-only">{label}</span>
          </button>
        );
      })}
    </nav>
  );
};

/**
 * The other exports in one small menu, for a window whose own work needs the
 * room (Export subtitles, 2026-12-23). Nothing where there is no list.
 */
export const OtherExports: React.FC<{ kind: ExportKind }> = ({ kind }) => {
  const nav = useSyncExternalStore(subscribe, () => current);
  if (!nav) return null;
  return (
    <Select
      size="sm"
      value=""
      placeholder="Other exports"
      ariaLabel="Other exports"
      className="shrink-0 w-[136px]"
      menuWidth={240}
      onChange={(id) => nav.go(id as ExportKind)}
      options={KINDS.filter((k) => k.id !== kind).map((k) => ({ value: k.id, label: k.label, disabled: Boolean(nav.off[k.id]), description: nav.off[k.id] }))}
    />
  );
};

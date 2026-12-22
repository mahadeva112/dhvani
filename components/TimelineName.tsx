import React, { useRef, useState } from 'react';
import { Check, ChevronDown, Copy, FileInput, Pencil, Plus, Trash2 } from 'lucide-react';
import { PopupMenu } from './VideoInsertLane';
import type { VideoInsert } from '../services/videoEdit';

export interface TimelineControls {
  current: string;
  list: { id: string; name: string }[];
  onSwitch: (id: string) => void;
  /** A new one, opened: empty, or a copy of the open one. */
  onAdd: (copy: boolean) => void;
  onRename: (name: string) => void;
  onRemove: () => void;
  onBringIn: (name: string, clips: VideoInsert[]) => void;
}

/** The open timeline's name over the picture; a click lists the project's timelines and what can be done with them. */
export const TimelineName: React.FC<{ name: string; timelines?: TimelineControls; onImport: () => void }> = ({ name, timelines, onImport }) => {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const middle = 'flex-1 min-w-0 px-2 text-center text-[11px] font-semibold text-slate-200';
  if (!timelines) return <span className={`${middle} truncate`}>{name}</span>;
  if (renaming)
    return (
      <span className={middle}>
        <input
          autoFocus
          aria-label="Timeline name"
          defaultValue={name}
          maxLength={80}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            setRenaming(false);
            const next = e.currentTarget.value.trim();
            if (next && next !== name) timelines.onRename(next);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = name;
              e.currentTarget.blur();
            }
          }}
          className="w-full max-w-[220px] h-5 rounded bg-slate-900 border border-indigo-500 px-1.5 text-center text-[11px] text-slate-100 focus:outline-none"
        />
      </span>
    );
  return (
    <span className={middle}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        title="The project's timelines: open another, make a new one, or bring one in"
        onClick={() => {
          const r = button.current!.getBoundingClientRect();
          setMenu((m) => (m ? null : { x: r.left, y: r.bottom + 4 }));
        }}
        className="max-w-full h-5 px-1.5 rounded inline-flex items-center gap-1 hover:bg-white/10 cursor-default"
      >
        <span className="truncate">{name}</span>
        <ChevronDown className="w-3 h-3 shrink-0 opacity-70" />
      </button>
      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          title="Timelines"
          label="Timelines"
          onClose={() => setMenu(null)}
          groups={[
            timelines.list.map((t) => ({ label: t.name, icon: t.id === timelines.current ? Check : undefined, on: () => timelines.onSwitch(t.id), disabled: t.id === timelines.current })),
            [
              { label: 'New timeline', icon: Plus, on: () => timelines.onAdd(false) },
              { label: 'Duplicate', icon: Copy, on: () => timelines.onAdd(true) },
              { label: 'Rename…', icon: Pencil, on: () => setRenaming(true) },
              { label: 'Bring in XML or EDL…', icon: FileInput, on: onImport },
            ],
            [{ label: 'Delete this timeline', icon: Trash2, on: timelines.onRemove, disabled: timelines.list.length < 2, danger: true }],
          ]}
        />
      )}
    </span>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Columns2, GripVertical, Loader2, Pencil, Trash2 } from 'lucide-react';
import type { GradeStill } from '../services/gallery';
import { PopupMenu } from './VideoInsertLane';

/** Each still's picture as an address, given back when it is no longer shown. */
const usePictures = (stills: GradeStill[]) => {
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const made = new Map(stills.map((s) => [s.id, URL.createObjectURL(s.picture)]));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [stills]);
  return urls;
};

/** The Color page's Gallery: a click shows a still beside the shot, a double-click puts its colours on it. */
export const GalleryPage: React.FC<{
  stills: GradeStill[];
  project: string;
  /** The still shown beside the shot. */
  shown: string | null;
  onShow: (id: string | null) => void;
  onGrab: () => void;
  grabbing: boolean;
  /** Why there is nothing to take or to put on; null when there is. */
  cannot: string | null;
  onWear: (still: GradeStill) => void;
  onRename: (still: GradeStill, name: string) => void;
  onDelete: (still: GradeStill) => void;
  note: string | null;
}> = ({ stills, project, shown, onShow, onGrab, grabbing, cannot, onWear, onRename, onDelete, note }) => {
  const [every, setEvery] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; still: GradeStill } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const own = stills.filter((s) => s.project === project);
  const list = every ? stills : own;
  const pictures = usePictures(stills);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onGrab} disabled={grabbing || Boolean(cannot)} title={cannot ?? 'Keep this shot: its picture and all of its colours'} className="h-[26px] px-2.5 rounded-[3px] bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap cursor-default">
          {grabbing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />} Keep this shot
        </button>
        <span role="group" aria-label="Which stills" className="ml-auto flex items-center gap-2 text-[11px]">
          {([[false, 'This project', own.length], [true, 'All', stills.length]] as const).map(([v, label, n]) => (
            <button key={label} type="button" aria-pressed={every === v} onClick={() => setEvery(v)} className={`whitespace-nowrap cursor-default ${every === v ? 'text-white' : 'text-slate-500 hover:text-slate-300'}`}>
              {label} <span className="tabular-nums text-slate-500">{n}</span>
            </button>
          ))}
        </span>
      </div>
      {note && <p role="status" className="text-[11px] text-slate-300">{note}</p>}
      {list.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-slate-500">Colour a shot, then keep it here. A click shows a still beside the shot you are on; a double-click puts its colours on that shot.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          {list.map((s) => (
            <li key={s.id} className="group min-w-0">
              <div
                role="button"
                tabIndex={0}
                aria-pressed={shown === s.id}
                aria-label={`${s.name}: beside the shot`}
                title={`${s.name}${s.projectName ? ` · ${s.projectName}` : ''}\nClick: beside this shot · double-click: put its colours on it · right-click for more`}
                onClick={(e) => e.detail < 2 && onShow(shown === s.id ? null : s.id)}
                onDoubleClick={() => onWear(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onWear(s);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, still: s });
                }}
                className={`relative aspect-video rounded-[3px] bg-black bg-contain bg-center bg-no-repeat outline-offset-0 cursor-default ${shown === s.id ? 'outline outline-2 outline-indigo-400' : 'outline outline-1 outline-white/10 group-hover:outline-slate-500'}`}
                style={{ backgroundImage: `url(${pictures.get(s.id)})` }}
              />
              {naming === s.id ? (
                <input
                  autoFocus
                  defaultValue={s.name}
                  maxLength={40}
                  aria-label="Name of the still"
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setNaming(null);
                  }}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim();
                    if (naming === s.id && name && name !== s.name) onRename(s, name);
                    setNaming(null);
                  }}
                  className="mt-1 w-full h-5 px-1 rounded-[2px] bg-[#0b0c0e] border border-indigo-400/70 text-[11px] text-white outline-none"
                />
              ) : (
                <span onDoubleClick={() => setNaming(s.id)} className="block mt-1 px-0.5 truncate text-[11px] text-slate-300">{s.name}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          title={menu.still.name}
          label="Still: menu"
          groups={[
            [
              { label: 'Put its colours on this shot', icon: Check, on: () => onWear(menu.still) },
              { label: shown === menu.still.id ? 'Take it from beside the shot' : 'Show it beside the shot', icon: Columns2, on: () => onShow(shown === menu.still.id ? null : menu.still.id) },
              { label: 'Rename', icon: Pencil, on: () => setNaming(menu.still.id) },
            ],
            [{ label: 'Delete', icon: Trash2, danger: true, on: () => onDelete(menu.still) }],
          ]}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
};

/** A still over the left of the picture, with a line to drag between the two. */
export const StillWipe: React.FC<{ still: GradeStill; /** The picture's width over its height. */ aspect: number; onClose: () => void }> = ({ still, aspect, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0.5);
  const list = useMemo(() => [still], [still]);
  const url = usePictures(list).get(still.id);
  return (
    <div className="absolute inset-0 z-20 grid place-items-center pointer-events-none [container-type:size]">
    <div ref={box} data-still-wipe="" className="relative" style={{ width: `min(100cqw, ${aspect * 100}cqh)`, aspectRatio: String(aspect) }}>
      <img src={url} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" style={{ clipPath: `inset(0 ${(1 - at) * 100}% 0 0)` }} />
      <button type="button" onClick={onClose} title="Take the still away" className="absolute left-2 bottom-2 h-6 px-2 rounded bg-black/75 hover:bg-black text-[11px] text-slate-100 whitespace-nowrap pointer-events-auto cursor-default">{still.name} ×</button>
      <span
        role="slider"
        tabIndex={0}
        aria-label="Where the still ends"
        aria-valuenow={Math.round(at * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        title="Drag: the still on the left, the shot on the right"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId) || !box.current) return;
          const r = box.current.getBoundingClientRect();
          setAt(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
        }}
        className="absolute top-0 bottom-0 w-4 -ml-2 grid place-items-center cursor-ew-resize touch-none pointer-events-auto outline-none"
        style={{ left: `${at * 100}%` }}
      >
        <span className="absolute inset-y-0 left-1/2 w-px bg-white shadow-[0_0_0_1px_rgba(0,0,0,.5)]" />
        <span className="relative w-4 h-6 rounded bg-white text-slate-700 grid place-items-center shadow"><GripVertical className="w-3 h-3" /></span>
      </span>
    </div>
    </div>
  );
};

import { playFile } from '../services/playFile';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Images, Plus, X } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import { VIDEO_ACCEPT, draggedMedia, droppedFiles, droppedSpan } from '../services/timelineMedia';
import { MAX_TAKES, type ClipTake, type ClipTakes } from '../services/clipTakes';

/*
 * The take selector: under its clip on the timeline, and in the Inspector's
 * File tab, every file kept for that place, the one that plays lit.
 */

const stills = new Map<string, string>();
/** A frame of a take a little after where it starts, as a small picture. */
const useStill = (take: ClipTake): string | null => {
  const key = `${take.file.name}|${take.file.size}|${take.file.lastModified}|${take.from.toFixed(2)}`;
  const [url, setUrl] = useState<string | null>(stills.get(key) ?? null);
  useEffect(() => {
    const known = stills.get(key);
    if (known) return setUrl(known);
    let gone = false;
    const source = URL.createObjectURL(playFile(take.file));
    const keep = (picture: CanvasImageSource, w: number, h: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = 144;
      canvas.height = 81;
      const k = Math.max(144 / w, 81 / h);
      canvas.getContext('2d')?.drawImage(picture, (144 - w * k) / 2, (81 - h * k) / 2, w * k, h * k);
      const made = canvas.toDataURL('image/jpeg', 0.8);
      if (stills.size > 200) stills.clear();
      stills.set(key, made);
      if (!gone) setUrl(made);
      URL.revokeObjectURL(source);
    };
    if (take.still) {
      const img = new Image();
      img.onload = () => keep(img, img.naturalWidth, img.naturalHeight);
      img.src = source;
    } else {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.onloadedmetadata = () => (v.currentTime = Math.min(take.from + 0.5, Math.max(0, v.duration - 0.05)));
      v.onseeked = () => {
        keep(v, v.videoWidth, v.videoHeight);
        v.removeAttribute('src');
        v.load();
      };
      v.src = source;
    }
    return () => {
      gone = true;
    };
  }, [key]);
  return url;
};

export interface TakesHost {
  /** The clip whose takes these are. */
  id: string;
  takes: ClipTakes;
  busy: boolean;
  onUse: (n: number) => void;
  onDrop: (n: number) => void;
  /** Files (and, for a subclip, where each starts) added as takes. */
  onAdd: (files: File[], from: number[]) => void;
  onKeepOnly: () => void;
}

const TakeRow: React.FC<{ host: TakesHost; n: number; small?: boolean }> = ({ host, n, small = false }) => {
  const take = host.takes.list[n];
  const url = useStill(take);
  const on = n === host.takes.at;
  return (
    <div className={`group/take flex items-center rounded-[4px] ${on ? 'bg-violet-700 ring-1 ring-inset ring-amber-300' : 'bg-[#26194f] hover:bg-[#33236a]'}`}>
      <button type="button" aria-pressed={on} disabled={host.busy} onClick={() => !on && host.onUse(n)} title={on ? 'Playing now' : `Play ${take.file.name} here instead`} className="flex-1 min-w-0 flex items-center gap-2 p-0.5 text-left cursor-default disabled:cursor-progress">
        <span className={`shrink-0 aspect-video rounded-[3px] bg-black/60 bg-cover bg-center ${small ? 'h-6' : 'h-9'}`} style={url ? { backgroundImage: `url(${url})` } : undefined} />
        <span className="min-w-0 flex-1 text-[11.5px] leading-tight text-slate-100">
          <span className="whitespace-nowrap">Take {n + 1}</span>
          <span className={`${small ? 'ml-1.5' : 'block'} truncate text-violet-200/70 text-[11px]`}>{take.file.name}</span>
        </span>
        {on && <Check className="w-3.5 h-3.5 mr-1 shrink-0 text-white" aria-label="Playing now" />}
      </button>
      {!on && (
        <button type="button" disabled={host.busy} aria-label={`Take out take ${n + 1}`} title="Take it out of this clip (the file stays in Media)" onClick={() => host.onDrop(n)} className="shrink-0 w-5 h-5 mr-0.5 grid place-items-center rounded text-violet-200/60 hover:text-white hover:bg-black/40 opacity-0 group-hover/take:opacity-100 focus-visible:opacity-100 cursor-default">
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

/** Adding: a file picked, or dropped from Media or the desktop. */
const AddTake: React.FC<{ host: TakesHost }> = ({ host }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = host.takes.list.length >= MAX_TAKES;
  return (
    <>
      <button
        type="button"
        disabled={host.busy || full}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const files = droppedFiles(e.dataTransfer, (id) => (draggedMedia.current?.id === id ? draggedMedia.current.file : undefined));
          host.onAdd(files, files.map((f) => droppedSpan(f)?.from ?? 0));
        }}
        className={`w-full h-7 rounded-[4px] border border-dashed flex items-center justify-center gap-1.5 text-[11.5px] whitespace-nowrap cursor-default disabled:opacity-40 ${over ? 'border-amber-300 bg-amber-300/15 text-amber-100' : 'border-violet-400/50 text-violet-200 hover:bg-white/5'}`}
      >
        <Plus className="w-3.5 h-3.5" /> {full ? `${MAX_TAKES} takes, the most a clip keeps` : 'Drop a file here, or choose'}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={VIDEO_ACCEPT}
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          host.onAdd(files, files.map(() => 0));
        }}
      />
    </>
  );
};

/** Open under its clip on the timeline, moving with it. */
export const TakesUnderClip: React.FC<{ host: TakesHost; onClose: () => void }> = ({ host, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const follow = () => {
      raf = requestAnimationFrame(follow);
      const el = box.current;
      const clip = document.querySelector<HTMLElement>(`[data-insert-clip="${CSS.escape(host.id)}"]`);
      if (!el) return;
      const r = clip?.getBoundingClientRect();
      const lane = clip?.closest<HTMLElement>('[data-insert-lane]')?.getBoundingClientRect();
      const off = !r || !lane || r.right < lane.left || r.left > lane.right;
      el.style.visibility = off ? 'hidden' : 'visible';
      if (off || !r || !lane) return;
      const width = Math.max(230, Math.min(520, r.width));
      const h = el.offsetHeight;
      const under = r.bottom + 2 + h <= window.innerHeight - 4;
      el.style.width = `${width}px`;
      el.style.left = `${Math.max(4, Math.min(window.innerWidth - width - 4, Math.max(lane.left, r.left)))}px`;
      el.style.top = `${under ? r.bottom + 2 : Math.max(4, r.top - 2 - h)}px`;
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [host.id]);
  return createPortal(
    <div ref={box} data-takes="" role="group" aria-label="Takes" className="fixed z-[70] flex flex-col gap-0.5 p-1 rounded-md border border-violet-400/40 bg-[#17102f] shadow-2xl" style={{ visibility: 'hidden' }}>
      <div className="flex items-center gap-1.5 px-1 h-5 text-[11px] text-violet-200/80">
        <Images className="w-3 h-3" />
        <span className="flex-1">Takes</span>
        <button type="button" aria-label="Close takes" title="Close (Alt + T, Esc)" onClick={onClose} className="w-5 h-5 grid place-items-center rounded hover:bg-white/10 hover:text-white cursor-default">
          <X className="w-3 h-3" />
        </button>
      </div>
      <div className="flex flex-col gap-0.5 max-h-[220px] overflow-y-auto custom-scrollbar">
        {host.takes.list.map((take, n) => (
          <TakeRow key={`${take.file.name}${n}`} host={host} n={n} small />
        ))}
      </div>
      <AddTake host={host} />
    </div>,
    document.body
  );
};

/** The Inspector's card: the same takes, or how to start them. */
export const TakesCard: React.FC<{ host: TakesHost | null; onStart: () => void; locked: boolean }> = ({ host, onStart, locked }) => (
  <InspectorCard icon={Images} title="Takes" value={host ? `${host.takes.at + 1} of ${host.takes.list.length}` : 'one file'} foldable={false}>
    {host ? (
      <>
        <div className="flex flex-col gap-0.5">
          {host.takes.list.map((take, n) => (
            <TakeRow key={`${take.file.name}${n}`} host={host} n={n} />
          ))}
        </div>
        <AddTake host={host} />
        <button type="button" disabled={host.busy || host.takes.list.length < 2} onClick={host.onKeepOnly} title="The others leave this clip; their files stay in Media" className="self-start h-7 px-2.5 rounded-md bg-white/5 hover:bg-white/10 disabled:opacity-40 text-[11.5px] text-slate-200 cursor-default">
          Keep only this one
        </button>
      </>
    ) : (
      <button type="button" disabled={locked} onClick={onStart} title="Keep several files for this place and pick between them (Alt + T)" className="self-start h-7 px-2.5 rounded-md bg-white/5 hover:bg-white/10 disabled:opacity-40 text-[11.5px] text-slate-200 cursor-default">
        Add takes
      </button>
    )}
  </InspectorCard>
);

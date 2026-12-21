import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ListEnd, AudioLines, Droplets, Film, Image as ImageIcon, Loader2, Plus, Square, Trash2, Upload } from 'lucide-react';
import { STILL_SECONDS, mediaKey, type MediaItem, type VideoInsert } from '../services/videoEdit';

import { AUDIO_ACCEPT, VIDEO_ACCEPT, MEDIA_DRAG_TYPE, droppedFiles, kindOf } from '../services/timelineMedia';
export { MEDIA_DRAG_TYPE, kindOf };

/*
 * Video edit's Media bin: the videos and sound brought into the project,
 * each once. Drag one onto the timeline (a V track for a video, an audio lane
 * or empty space for sound) or use the + button to put it at the
 * playhead. The bin only holds files; nothing in it plays until it is placed.
 */

/** 62.4 -> "1:02", 3725 -> "1:02:05" */
const length = (seconds: number) => {
  const t = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** A picture's size and a small still of it; null when it can't be read. */
const readImage = (file: File): Promise<Omit<MediaItem, 'id' | 'file' | 'kind'> | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let thumb: string | null = null;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = Math.max(1, Math.round((240 * img.naturalHeight) / Math.max(1, img.naturalWidth)));
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        thumb = canvas.toDataURL('image/png');
      } catch {
        thumb = null;
      }
      URL.revokeObjectURL(url);
      resolve(img.naturalWidth > 0 ? { duration: STILL_SECONDS, thumb, width: img.naturalWidth, height: img.naturalHeight } : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });

/** Reads a file's length (and, for a video, its size and one small still); null when it cannot play here. */
export const readMedia = (file: File, kind: MediaItem['kind']): Promise<Omit<MediaItem, 'id' | 'file' | 'kind'> | null> =>
  kind === 'image' ? readImage(file) : new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video');
    let settled = false;
    const finish = (value: Omit<MediaItem, 'id' | 'file' | 'kind'> | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.onloadedmetadata = el.onerror = null;
      (el as HTMLMediaElement).onseeked = null;
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 15000);
    el.preload = 'metadata';
    el.muted = true;
    el.onerror = () => finish(null);
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) ? el.duration : 0;
      if (duration <= 0) return finish(null);
      if (kind === 'audio') return finish({ duration });
      const video = el as HTMLVideoElement;
      if (!video.videoWidth) return finish(null);
      video.onseeked = () => {
        let thumb: string | null = null;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 240;
          canvas.height = Math.max(1, Math.round((240 * video.videoHeight) / video.videoWidth));
          canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
          thumb = canvas.toDataURL('image/jpeg', 0.7);
        } catch {
          thumb = null;
        }
        finish({ duration, thumb, width: video.videoWidth, height: video.videoHeight });
      };
      video.currentTime = Math.min(1, duration / 10);
    };
    el.src = url;
  });

/**
 * Hover skim: moving over a video's picture shows the frame at that point of
 * the file, left edge to right edge, with a thin line where it is. The video is
 * read only while the pointer is on it.
 */
const MediaSkim: React.FC<{ file: File; duration: number }> = ({ file, duration }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [share, setShare] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const want = useRef<number | null>(null);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  const seek = () => {
    const v = video.current;
    if (!v || want.current === null || v.seeking || v.readyState < 1) return;
    const t = want.current;
    want.current = null;
    v.currentTime = t;
  };
  const leave = () => {
    setShare(null);
    setReady(false);
    want.current = null;
    setUrl(null);
  };
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0"
      onPointerMove={(e) => {
        if (e.pointerType === 'touch' || !(duration > 0)) return;
        const box = e.currentTarget.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
        setShare(x);
        if (!url) setUrl(URL.createObjectURL(file));
        want.current = Math.min(duration - 0.05, x * duration);
        seek();
      }}
      onPointerLeave={leave}
    >
      {url && (
        <video
          ref={video}
          src={url}
          muted
          playsInline
          preload="auto"
          onLoadedMetadata={seek}
          onSeeked={() => {
            setReady(true);
            seek();
          }}
          className={`absolute inset-0 w-full h-full object-contain bg-black pointer-events-none ${ready ? '' : 'opacity-0'}`}
        />
      )}
      {share !== null && <span className="absolute inset-y-0 w-px bg-amber-300 pointer-events-none" style={{ left: `${share * 100}%` }} />}
    </div>
  );
};

export const MediaBin: React.FC<{
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
  /** The clips on V2 and up: how often each file is used, and files dropped straight on the timeline. */
  inserts: VideoInsert[];
  /** The dub's own video, on V1. */
  source: { name: string; duration: number; thumb: string | null; size: { width: number; height: number } | null };
  /** Puts a video at the playhead, on the first video track with room. */
  onAddVideo: (file: File) => void;
  onAppend: (item: MediaItem) => void;
  onAddAudio: (file: File) => void;
  /** Opens a video in the Source viewer, to mark In and Out (double-click). */
  onOpen?: (item: MediaItem) => void;
  /** Only the music and sounds (the Effects Library's Music & sound). */
  only?: 'audio';
  /** The Effects Library's one search: files by name. */
  query?: string;
  /** Makes a solid colour or a blur box at the playhead. */
  optimize?:React.ReactNode;
  onOriginal?:()=>void;
  onRelink?:(pairs:{old:MediaItem;next:MediaItem}[])=>void;
  onAddMade?: (kind: 'solid' | 'blur') => void;
}> = ({ items, onChange, inserts, source, onAddVideo, onAddAudio, onAppend, onOpen, only, query, onAddMade,onOriginal,onRelink,optimize }) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [bin,pickBin]=useState('All')
  const [list,setList]=useState(false)
  const [sort,setSort]=useState('Added')
  const [newFolder,folder]=useState<string|null>(null)
  const [moveItem,move]=useState<string|null>(null)
  const files=Array.from(new Set(items.map(x=>x.bin).filter((x):x is string=>!!x)))
  const replacement=useRef<HTMLInputElement>(null)
  const relinking=useRef<MediaItem|null>(null)
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // How often each file is on the timeline, and the timeline's files the bin doesn't hold (dropped there directly).
  const { used, loose } = useMemo(() => {
    const count = new Map<string, number>();
    const firstOf = new Map<string, VideoInsert>();
    for (const clip of inserts) {
      const key = mediaKey(clip.file);
      count.set(key, (count.get(key) ?? 0) + 1);
      if (!firstOf.has(key)) firstOf.set(key, clip);
    }
    const held = new Set(items.map((item) => mediaKey(item.file)));
    const extra: MediaItem[] = [...firstOf.entries()]
      .filter(([key]) => !held.has(key))
      .filter(([, clip]) => clip.still !== 'solid' && clip.still !== 'blur')
      .map(([key, clip]) => ({ id: `on:${key}`, file: clip.file, kind: clip.still === 'image' ? ('image' as const) : ('video' as const), duration: clip.still ? STILL_SECONDS : clip.duration, thumb: null }));
    return { used: count, loose: extra };
  }, [inserts, items]);

  const waiting = useRef<{ files: File[]; bin: string }[]>([]);
  const currentItems = useRef(items);
  currentItems.current = items;
  useEffect(() => {
    if (busy) return;
    const next = waiting.current.shift();
    if (next) void bringIn(next.files, next.bin);
  }, [busy]);

  const bringIn = async (files: File[], destination = bin) => {
    if (!files.length) return;
    if (busy) {
      waiting.current.push({ files, bin: destination });
      return;
    }
    setBusy(true);
    setMessage(null);
    const held = new Set(items.map((item) => mediaKey(item.file)));
    const added: MediaItem[] = [];
    const notes: string[] = [];
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) {
        notes.push(`${file.name} is not a video, picture or sound file.`);
        continue;
      }
      if (held.has(mediaKey(file))) {
        notes.push(`${file.name} is in the bin already.`);
        continue;
      }
      const read = await readMedia(file, kind).catch(() => null);
      if (!read) {
        notes.push(`${file.name} cannot play here.${kind === 'video' ? ' Try an H.264 MP4 or WebM.' : ''}`);
        continue;
      }
      held.add(mediaKey(file));
      added.push({ id: crypto.randomUUID(), file, kind, ...read,...(destination.startsWith('bin:')?{bin:destination.slice(4)}:{}) });
    }
    if (added.length > 0) onChange([...currentItems.current, ...added]);
    setMessage(notes.length > 0 ? notes.join(' ') : null);
    setBusy(false);
  };

  const fromOutside = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files') && ![...e.dataTransfer.types].includes(MEDIA_DRAG_TYPE);

  const startDrag = (e: React.DragEvent, item: MediaItem) => {
    // The file itself goes with the drag, so the timeline takes it as it takes a file from the desktop.
    try {
      e.dataTransfer.items.add(item.file);
    } catch {
      // The timeline can also resolve the bin ID below.
    }
    e.dataTransfer.setData(MEDIA_DRAG_TYPE, item.id);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const q = (query ?? '').trim().toLowerCase();
  const all = [...items, ...loose].filter((item) => (!only || item.kind === only) && (!q || [item.file.name,item.keywords,item.bin,item.kind,item.width&&item.height?item.width+'x'+item.height:''].join(' ').toLowerCase().includes(q)));
  // The dub's own video: in the whole bin only.
  const showSource = !only && !q && (bin==='All'||bin==='video'||bin==='Used');
  const filtered=all.filter(x=>bin==='All'||x.kind===bin||(bin==='Used'&&used.has(mediaKey(x.file)))||(bin==='Unused'&&!used.has(mediaKey(x.file)))||(bin==='4K'&&(x.width??0)>=3840)||bin==='bin:'+x.bin)
  if(sort==='Name')filtered.sort((a,b)=>a.file.name.localeCompare(b.file.name))
  if(sort==='Duration')filtered.sort((a,b)=>b.duration-a.duration)
  const moveTo=(id:string|null,name:string)=>{
    if(id)onChange(items.map(m=>m.id===id?{...m,bin:name||undefined}:m))
    pickBin(name?'bin:'+name:'All');folder(null);move(null)
  }
  return (
    <div
      className={`relative flex-1 min-h-0 flex flex-col gap-3 rounded-xl ${over ? 'outline outline-2 outline-dashed outline-violet-400/70 outline-offset-2' : ''}`}
      onDragOver={(e) => {
        if (!fromOutside(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!fromOutside(e)) return;
        e.preventDefault();
        setOver(false);
        void bringIn(droppedFiles(e.dataTransfer));
      }}
    >
      <div className="flex items-center gap-2">
        <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">{only === 'audio' ? 'Music & sound' : 'In the bin'}</span>
        <span className="h-6 px-2 rounded-md border border-[#2a2c32] bg-[#16171b] flex items-center text-[11px] text-slate-300 tabular-nums">{all.length + (showSource ? 1 : 0)}</span>
        {busy && (
          <span className="flex items-center gap-1.5 text-[11px] text-violet-200">
            <Loader2 className="w-3 h-3 animate-spin" /> Reading…
          </span>
        )}
        <span className="flex-1" />
        <input
          ref={input}
          type="file"
          multiple
          accept={only === 'audio' ? AUDIO_ACCEPT : VIDEO_ACCEPT + "," + AUDIO_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            void bringIn(files);
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          title={only === 'audio' ? 'Bring music or sounds into the bin. You can also drop files here.' : 'Bring videos, pictures (PNG, JPEG: a logo, a watermark) or sound into the bin. You can also drop files here.'}
          className="h-7 px-2.5 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-white text-[12px] font-medium flex items-center gap-1.5 cursor-default"
        >
          <Upload className="w-3.5 h-3.5" /> Import
        </button>
      </div>
      {!only&&optimize}
      {!only&&<div className="vs-bins">
        <select aria-label="Media bin" value={bin} onChange={e=>pickBin(e.target.value)}>
          {['All','video','image','audio','Used','Unused','4K'].map(b=><option key={b} value={b}>{b==='All'?'All media':b}</option>)}
          {Array.from(new Set([...files,...(bin.startsWith('bin:')?[bin.slice(4)]:[])])).map(n=><option key={n} value={'bin:'+n}>▸ {n}</option>)}
        </select>
        <select aria-label="Sort media" value={sort} onChange={e=>setSort(e.target.value)}>{['Added','Name','Duration'].map(n=><option key={n}>{n}</option>)}</select>
        <button title="Create bin" onClick={()=>{move(null);folder('')}}>+ Bin</button>
        <button onClick={()=>setList(!list)}>{list?'Grid':'List'}</button>
        {newFolder!==null&&<div><input autoFocus value={newFolder} placeholder="Bin name" onChange={e=>folder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&newFolder.trim())moveTo(moveItem,newFolder.trim());if(e.key==='Escape')folder(null)}}/>
          <button disabled={!newFolder.trim()} onClick={()=>moveTo(moveItem,newFolder.trim())}>OK</button><button onClick={()=>folder(null)}>×</button></div>}
        {onRelink&&<label title="Select replacements for picture clips by filename. Audio is unchanged." className="cursor-pointer text-xs">Auto relink
          <input hidden multiple type="file" accept="image/*,video/*" disabled={busy} onChange={async e=>{
            const selected=Array.from(e.target.files??[])
            e.target.value=''
            setBusy(true)
            try{
              const pairs:{old:MediaItem;next:MediaItem}[]=[]
              for(const file of selected){
                const same=(f:File)=>f.name.toLowerCase()===file.name.toLowerCase()
                const matches=items.filter(m=>m.kind!=='audio'&&same(m.file))
                if(!matches.length)continue
                if(matches.length!==1||selected.filter(same).length!==1)throw new Error('Ambiguous filename. Relink separately: '+file.name)
                const old=matches[0]
                const info=kindOf(file)===old.kind&&await readMedia(file,old.kind)
                if(!info)throw new Error('Cannot decode '+file.name)
                pairs.push({old,next:{...old,...info,file}})
              }
              if(!pairs.length)throw new Error('No matching picture filenames.')
              onRelink(pairs)
              setMessage('Relinked '+pairs.length+' files. Skipped '+(selected.length-pairs.length)+'.')
            }catch(err){setMessage(String(err))}finally{setBusy(false)}
          }}/>
        </label>}
        <input ref={replacement} hidden type="file" onChange={async e=>{
          const file=e.target.files?.[0],old=relinking.current;e.target.value=''
          if(!file||!old)return
          try{if(kindOf(file)!==old.kind)throw new Error('Choose the same media type.')
            const info=await readMedia(file,old.kind)
            if(!info)throw new Error('Cannot decode replacement.')
            onRelink?.([{old,next:{...old,...info,file}}]);setMessage(null)
          }catch(error){setMessage(String(error))}
        }}/>
      </div>}
      {onAddMade && !only && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Make at the playhead">
          <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold mr-1">Make</span>
          <button
            type="button"
            onClick={() => onAddMade('solid')}
            title="A solid colour clip at the playhead, on the first video track with room: pick its colour in the Inspector"
            className="h-7 px-2 rounded-lg border border-[#2a2c32] bg-[#16171b] hover:border-violet-400/60 text-[11.5px] text-slate-200 flex items-center gap-1.5 cursor-default whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5 fill-slate-300 text-slate-300" /> Solid colour
          </button>
          <button
            type="button"
            onClick={() => onAddMade('blur')}
            title="A blur box at the playhead: it blurs a face or a name under it. Drag it on the picture, size it in the Inspector, key its place to follow"
            className="h-7 px-2 rounded-lg border border-[#2a2c32] bg-[#16171b] hover:border-violet-400/60 text-[11.5px] text-slate-200 flex items-center gap-1.5 cursor-default whitespace-nowrap"
          >
            <Droplets className="w-3.5 h-3.5 text-sky-300" /> Blur box
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="text-[11.5px] text-amber-200">
          {message}
        </p>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar -mr-1 pr-1">
        <ul className={'grid gap-2 '+(list?'vs-list':'')} style={{ gridTemplateColumns: list?'1fr':'repeat(auto-fill, minmax(114px, 1fr))' }}>
          {/* The dub's own video: always on V1, so it can't be placed or removed. */}
          {showSource && (
          <li onClick={onOriginal} className="rounded-xl border border-edge bg-[#0f1013] overflow-hidden cursor-pointer" title={`${source.name} · the dub's own video, always on V1`}>
            <div className="relative bg-black" style={{ aspectRatio: '16 / 9' }}>
              {source.thumb ? <img src={source.thumb} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain" /> : <Film className="absolute inset-0 m-auto w-6 h-6 text-slate-600" />}
              <span className="absolute left-1.5 top-1.5 h-5 px-1.5 rounded bg-sky-500/80 text-[10px] font-mono font-semibold text-white flex items-center">V1</span>
              <span className="absolute right-1.5 bottom-1.5 h-5 px-1.5 rounded bg-black/70 text-[10.5px] font-mono text-slate-100 flex items-center tabular-nums">{length(source.duration)}</span>
            </div>
            <div className="px-2 py-1.5 flex flex-col">
              <span className="text-[12px] text-slate-100 truncate">{source.name}</span>
              <span className="text-[10.5px] text-slate-500">{source.size ? `${source.size.width}×${source.size.height} · ` : ''}the dub's video</span>
            </div>
          </li>
          )}
          {filtered.map((item) => {
            const n = used.get(mediaKey(item.file)) ?? 0;
            const inBin = !item.id.startsWith('on:');
            const video = item.kind === 'video';
            const picture = item.kind === 'image';
            return (
              <li
                key={item.id}
                draggable
                onClick={e=>{if(video&&!(e.target as HTMLElement).closest('button,select,input'))onOpen?.(item)}}
                onDragStart={(e) => startDrag(e, item)}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('button,select,input')) return;
                  if (item.kind === 'audio') onAddAudio(item.file);
                  else if (video && onOpen) onOpen(item);
                  else onAddVideo(item.file);
                }}
                title={`${item.file.name} · Drag onto the timeline${picture ? ' (a video track), or double-click to put it at the playhead' : video ? onOpen ? ', or double-click to open it in Source and mark In and Out' : ', or double-click to put it at the playhead' : ' (an audio lane), or double-click to add a new track at the playhead'}`}
                className="group rounded-xl border border-edge bg-[#0f1013] hover:border-violet-400/60 overflow-hidden cursor-grab active:cursor-grabbing select-none"
              >
                <div className="relative bg-black" style={{ aspectRatio: '16 / 9' }}>
                  {(video || picture) && item.thumb ? (
                    <img src={item.thumb} alt="" draggable={false} className={`absolute inset-0 w-full h-full object-contain ${picture ? 'bg-[repeating-conic-gradient(#222_0_25%,#2c2c2c_0_50%)] [background-size:12px_12px]' : ''}`} />
                  ) : picture ? (
                    <ImageIcon className="absolute inset-0 m-auto w-6 h-6 text-slate-600" />
                  ) : video ? (
                    <Film className="absolute inset-0 m-auto w-6 h-6 text-slate-600" />
                  ) : (
                    <span className="absolute inset-0 grid place-items-center bg-gradient-to-br from-emerald-500/15 to-transparent">
                      <AudioLines className="w-7 h-7 text-emerald-300/80" />
                    </span>
                  )}
                  {video && <MediaSkim file={item.file} duration={item.duration} />}
                  {n > 0 && (
                    <span className="absolute left-1.5 top-1.5 h-5 px-1.5 rounded bg-violet-500/85 text-[10px] font-semibold text-white flex items-center" title={`On the timeline ${n} time${n === 1 ? '' : 's'}`}>
                      Used{n > 1 ? ` ×${n}` : ''}
                    </span>
                  )}
                  {!picture && <span className="absolute right-1.5 bottom-1.5 h-5 px-1.5 rounded bg-black/70 text-[10.5px] font-mono text-slate-100 flex items-center tabular-nums">{length(item.duration)}</span>}
                  <span className="absolute right-1 top-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => item.kind === 'audio' ? onAddAudio(item.file) : onAddVideo(item.file)}
                      aria-label={`Put ${item.file.name} at the playhead`}
                      title={item.kind === 'audio' ? 'Add a new audio track at the playhead' : 'Put it at the playhead, on the first video track with room'}
                      className="w-6 h-6 rounded-md bg-black/70 text-slate-100 hover:bg-violet-500 grid place-items-center cursor-default"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onAppend(item)}
                      aria-label={`Append ${item.file.name} to timeline`}
                      title="Append to end of timeline"
                      className="w-6 h-6 rounded-md bg-black/70 text-slate-100 hover:bg-violet-500 grid place-items-center cursor-default"
                    >
                      <ListEnd className="w-3.5 h-3.5" />
                    </button>
                    {inBin && (
                      <button
                        type="button"
                        onClick={() => onChange(items.filter((x) => x.id !== item.id))}
                        aria-label={`Remove ${item.file.name} from the bin`}
                        title={n > 0 ? 'Remove from the bin: its clips on the timeline stay' : 'Remove from the bin'}
                        className="w-6 h-6 rounded-md bg-black/70 text-slate-300 hover:text-rose-200 hover:bg-rose-500/60 grid place-items-center cursor-default"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                </div>
                <div className="px-2 py-1.5 flex flex-col">
                  <span className="text-[12px] text-slate-100 truncate">{item.file.name}</span>
                  {inBin&&!only&&<input className="w-full min-w-0 bg-zinc-900 text-xs px-1" placeholder="Keywords" aria-label={'Keywords for '+item.file.name} key={item.id+'-'+item.keywords} defaultValue={item.keywords??''} maxLength={200} onDoubleClick={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{const keywords=e.target.value.trim();if(keywords!==(item.keywords??''))onChange(items.map(m=>m.id===item.id?{...m,keywords}:m))}}/>}
                  {inBin&&!only&&<div className="vs-file"><select aria-label={'Move '+item.file.name+' to bin'} value={item.bin??''} onDoubleClick={e=>e.stopPropagation()} onChange={e=>{if(e.target.value==='__new'){move(item.id);folder('')}else moveTo(item.id,e.target.value)}}>
                    <option value="">Root</option>{files.map(n=><option key={n}>{n}</option>)}<option value="__new">+ Bin</option></select>
                    {onRelink&&item.kind!=='audio'&&<button title="Replace pictures in the pool and timeline. Linked audio stays unchanged." onDoubleClick={e=>e.stopPropagation()} onClick={()=>{relinking.current=item;replacement.current?.click()}}>Relink</button>}</div>}
                  <span className="text-[10.5px] text-slate-500 truncate">
                    {picture ? (item.width && item.height ? `Picture · ${item.width}×${item.height}` : 'Picture') : video ? (item.width && item.height ? `${item.width}×${item.height}` : 'Video') : 'Sound'}
                    {!inBin ? ' · on the timeline' : ''}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {all.length === 0 && q && <p className="mt-3 text-[12px] text-slate-500">No file by that name.</p>}
        {all.length === 0 && !q && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="mt-3 w-full rounded-xl border border-dashed border-slate-700 hover:border-violet-400/60 px-4 py-6 flex flex-col items-center gap-1.5 text-center cursor-default"
          >
            <Upload className="w-5 h-5 text-slate-500" />
            <span className="text-[12.5px] text-slate-200">{only === 'audio' ? 'Import music or sounds, or drop them here' : 'Import videos or sound, or drop them here'}</span>
            <span className="text-[11px] text-slate-500">
              {only === 'audio' ? 'Drag onto an audio lane or use + for a new track at the playhead' : 'Then drag one onto the timeline, or double-click a video to open it in Source'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

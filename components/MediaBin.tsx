import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ListFilter, SlidersHorizontal } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { ArrowDownUp, AudioLines, Check, Film, FolderInput, FolderPlus, Gauge, Image as ImageIcon, LayoutGrid, List, ListEnd, Loader2, MoreHorizontal, Plus, RefreshCw, Square, SquarePlay, Tag, Trash2, Upload, X } from 'lucide-react';
import { Select } from './Select';
import { PopupMenu, type MenuItem } from './VideoInsertLane';
import type { PoolOptimize } from './useLightCopy';
import { SmartBinWindow } from './SmartBinWindow';
import { inSmartBin, isUsed, newRule, readSmartBins, saveSmartBins, sayRules, type SmartBin } from '../services/smartBins';
import { STILL_SECONDS, mediaKey, mediaLength, mediaName, type MediaItem, type VideoInsert } from '../services/videoEdit';

import { binWorkOf } from '../services/binWork';
import { makeSequence, picturesApart, type PictureSequence } from '../services/pictureSequence';
import { fpsLabel, timecodeFps } from '../services/timecode';
import { ownSize, playFile } from '../services/playFile';
import { cannotPlay, makingCopy, readPlayable } from '../services/readPlayable';
import { AUDIO_ACCEPT, VIDEO_ACCEPT, MEDIA_DRAG_TYPE, draggedMedia, droppedFiles, kindOf } from '../services/timelineMedia';
export { MEDIA_DRAG_TYPE, kindOf };

/*
 * Video edit's Media bin: the videos and sound brought into the project,
 * each once. Drag one onto the timeline (a V track for a video, an audio lane
 * or empty space for sound) or use the + button to put it at the
 * playhead. The bin only holds files; nothing in it plays until it is placed.
 *
 * As Resolve's Media Pool (user, 2026-12-22): one bar over the files, and a
 * file is its picture, its name and one quiet line. Everything else a file can
 * do is in its menu (right-click, or its ⋯).
 */

const VIEW_KEY = 'dhvani.videoEdit.mediaView';
const readView = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list';
  } catch {
    return false;
  }
};

const KINDS: [string, string][] = [
  ['All', 'All media'],
  ['video', 'Videos'],
  ['image', 'Pictures'],
  ['audio', 'Sounds'],
  ['Used', 'On the timeline'],
  ['Unused', 'Not used yet'],
  ['4K', '4K'],
];
const SORTS: [string, string][] = [
  ['Added', 'As added'],
  ['Name', 'Name'],
  ['Duration', 'Longest first'],
];

/** What a search finds a file by: its name, keywords, bin, kind and size. */
export const mediaWords = (item: MediaItem) => [item.name, item.file.name, item.keywords, item.bin, item.kind, item.width && item.height ? `${item.width}x${item.height}` : ''].join(' ').toLowerCase();

/** A small square button of the bin's bar. */
const tool = 'w-[26px] h-[26px] shrink-0 rounded-[3px] grid place-items-center text-slate-400 hover:text-slate-100 hover:bg-white/[0.07] disabled:opacity-40 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400';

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
export const readMedia = async (file: File, kind: MediaItem['kind'], onShare?: (share: number) => void): Promise<MediaRead | null> => {
  if (kind === 'image') return readImage(file);
  if (kind === 'audio') return readPlayed(file, kind);
  const read = await readPlayable(file, (from) => readPlayed(from, kind), { onShare });
  // A light copy is smaller than the file it stands in for.
  return read?.width && read.height ? { ...read, ...ownSize(file, { width: read.width, height: read.height }) } : read;
};
type MediaRead = Omit<MediaItem, 'id' | 'file' | 'kind'>;
const readPlayed = (file: Blob, kind: 'audio' | 'video'): Promise<MediaRead | null> =>
  new Promise((resolve) => {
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
const MediaSkim: React.FC<{ file: File; duration: number; from?: number }> = ({ file, duration, from = 0 }) => {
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
        if (!url) setUrl(URL.createObjectURL(playFile(file)));
        want.current = from + Math.min(duration - 0.05, x * duration);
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
  /** What it is bringing in goes on under this name while the panel is away. */
  project: string;
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
  /** Puts files in beside what is there by then, which may be minutes after they were given. */
  onAdd: (added: MediaItem[]) => void;
  /** The clips on V2 and up: how often each file is used, and files dropped straight on the timeline. */
  inserts: VideoInsert[];
  /** The dub's own video, on V1. */
  source: { name: string; duration: number; thumb: string | null; size: { width: number; height: number } | null };
  /** Puts a video at the playhead, on the first video track with room. */
  onAddVideo: (file: File, sub?: { from: number; to: number }) => void;
  onAppend: (item: MediaItem) => void;
  onAddAudio: (file: File) => void;
  /** Opens a video in the Source viewer, to mark In and Out (double-click). */
  onOpen?: (item: MediaItem) => void;
  /** Only the music and sounds (the Effects Library's Music & sound). */
  only?: 'audio';
  /** The Effects Library's one search: files by name. */
  query?: string;
  /** Makes a solid colour at the playhead. */
  onAddMade?: (kind: 'solid') => void;
  /** Lighter copies of the big videos, for smooth playing. */
  optimize?: PoolOptimize;
  onOriginal?:()=>void;
  onRelink?:(pairs:{old:MediaItem;next:MediaItem}[])=>void;
}> = ({ project, items, onChange, onAdd, inserts, source, onAddVideo, onAddAudio, onAppend, onOpen, only, query, onAddMade,onOriginal,onRelink,optimize }) => {
  const work = binWorkOf(project);
  const { busy, message, asked: questions } = useSyncExternalStore(work.subscribe, work.get);
  const setMessage = (text: string | null) => work.set({ message: text });
  const asked = questions[0] ?? null;
  const [bin,pickBin]=useState('All')
  const [list, setList] = useState(readView);
  const showAs = (asList: boolean) => {
    setList(asList);
    try {
      localStorage.setItem(VIEW_KEY, asList ? 'list' : 'cards');
    } catch {
      // Kept for this window only.
    }
  };
  /** The file last clicked, lit. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The file whose keywords are being typed. */
  const [tagging, setTagging] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; of: MediaItem | 'bin' | 'sort' } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const relinkMany = useRef<HTMLInputElement>(null);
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

  /** Done with one: the next that came meanwhile. */
  const freed = () => {
    const [next, ...rest] = work.get().waiting;
    work.set({ busy: false, waiting: rest });
    if (next) void bringIn(next.files, next.bin, next);
  };
  const bringIn = async (given: File[], destination = bin, { asOne = [] as PictureSequence[], asPictures = false } = {}) => {
    const apart = asPictures ? { sure: [], ask: [], rest: given } : picturesApart(given);
    const sequences = [...apart.sure, ...asOne];
    if (apart.ask.length > 0) work.set({ asked: [...work.get().asked, { sequences: apart.ask, bin: destination }] });
    let files = apart.rest;
    if (!files.length && !sequences.length) return;
    if (work.get().busy) {
      // What was asked about is asked about once: only the rest waits.
      work.set({ waiting: [...work.get().waiting, { files, bin: destination, asOne: sequences, asPictures: true }] });
      return;
    }
    work.set({ busy: true, message: null });
    const held = new Set(items.map((item) => mediaKey(item.file)));
    const added: MediaItem[] = [];
    const notes: string[] = [];
    for (const sequence of sequences) {
      const what = sequence.frames === 1 ? sequence.name : `${sequence.name}: ${sequence.frames} pictures`;
      try {
        files = [...files, await makeSequence(sequence, timecodeFps(), { onShare: (share) => setMessage(`${what}, making ${sequence.frames === 1 ? 'it ready' : 'one video of them'} · ${Math.round(share * 100)}%`) })];
      } catch (err) {
        notes.push(`${what} could not be brought in: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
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
      const read = await readMedia(file, kind, (share) => setMessage(makingCopy(file, share))).catch(() => null);
      if (!read) {
        notes.push(kind === 'video' ? cannotPlay(file) : `${file.name} cannot play here.`);
        continue;
      }
      held.add(mediaKey(file));
      added.push({ id: crypto.randomUUID(), file, kind, ...read,...(destination.startsWith('bin:')?{bin:destination.slice(4)}:{}) });
    }
    if (added.length > 0) onAdd(added);
    setMessage(notes.length > 0 ? notes.join(' ') : null);
    freed();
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
    draggedMedia.current = item;
  };

  /** Smart bins: rules kept on this computer, for every project. */
  const [smart, setSmart] = useState(readSmartBins);
  const [editing, setEditing] = useState<SmartBin | null>(null);
  const keepSmart = (bins: SmartBin[]) => {
    setSmart(bins);
    saveSmartBins(bins);
  };
  const smartHolds = (x: MediaItem, kind: string) => {
    const rules = smart.find((b) => `smart:${b.id}` === kind);
    return Boolean(rules) && inSmartBin(rules!, x, isUsed(used, x));
  };
  const smartNow = smart.find((b) => `smart:${b.id}` === bin);
  const q = (query ?? '').trim().toLowerCase();
  const all = [...items, ...loose].filter((item) => (!only || item.kind === only) && (!q || mediaWords(item).includes(q)));
  // The dub's own video: in the whole bin only.
  const showSource = !only && !q && (bin==='All'||bin==='video'||bin==='Used');
  const inKind = (x: MediaItem, kind: string) => kind.startsWith('smart:') ? smartHolds(x, kind) : kind === 'All' || x.kind === kind || (kind === 'Used' && used.has(mediaKey(x.file))) || (kind === 'Unused' && !used.has(mediaKey(x.file))) || (kind === '4K' && (x.width ?? 0) >= 3840) || kind === `bin:${x.bin}`;
  const filtered = all.filter((x) => inKind(x, bin));
  // The dub's own video counts where it shows
  const countOf = (kind: string) => all.filter((x) => inKind(x, kind)).length + (!only && !q && (kind === 'All' || kind === 'video' || kind === 'Used') ? 1 : 0);
  const binNames = [...new Set([...files, ...(bin.startsWith('bin:') ? [bin.slice(4)] : [])])];
  if(sort==='Name')filtered.sort((a,b)=>mediaName(a).localeCompare(mediaName(b)))
  if(sort==='Duration')filtered.sort((a,b)=>mediaLength(b)-mediaLength(a))
  const moveTo=(id:string|null,name:string)=>{
    // A file put in a bin leaves the view where it is, so the next one can follow; a new empty bin opens
    if(id)onChange(items.map(m=>m.id===id?{...m,bin:name||undefined}:m))
    else pickBin(name?'bin:'+name:'All')
    folder(null);move(null)
  }
  const relinkFiles = async (selected: File[]) => {
    if (!selected.length || !onRelink || work.get().busy) return;
    work.set({ busy: true });
    try {
      const pairs: { old: MediaItem; next: MediaItem }[] = [];
      for (const file of selected) {
        const same = (f: File) => f.name.toLowerCase() === file.name.toLowerCase();
        const matches = items.filter((m) => m.kind !== 'audio' && same(m.file));
        if (!matches.length) continue;
        if (matches.length !== 1 || selected.filter(same).length !== 1) throw new Error(`More than one file is called ${file.name}. Relink it by itself.`);
        const old = matches[0];
        const info = kindOf(file) === old.kind && (await readMedia(file, old.kind, (share) => setMessage(makingCopy(file, share))));
        if (!info) throw new Error(`${file.name} cannot play here.`);
        pairs.push({ old, next: { ...old, ...info, file } });
      }
      if (!pairs.length) throw new Error('None of these files has the name of one in the bin.');
      onRelink(pairs);
      const skipped = selected.length - pairs.length;
      setMessage(`${pairs.length} relinked${skipped ? `, ${skipped} skipped` : ''}.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      freed();
    }
  };
  const relinkOne = async (file: File | undefined) => {
    const old = relinking.current;
    if (!file || !old) return;
    try {
      if (kindOf(file) !== old.kind) throw new Error('Choose the same kind of file.');
      const info = await readMedia(file, old.kind, (share) => setMessage(makingCopy(file, share)));
      if (!info) throw new Error(`${file.name} cannot play here.`);
      onRelink?.([{ old, next: { ...old, ...info, file } }]);
      setMessage(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const place = (item: MediaItem) => (item.kind === 'audio' ? onAddAudio(item.file) : onAddVideo(item.file, item.sub));
  const heldHere = (item: MediaItem) => !item.id.startsWith('on:');
  const openMenu = (e: React.MouseEvent, of: MediaItem | 'bin' | 'sort') => {
    e.preventDefault();
    e.stopPropagation();
    // From a button: under it; from a right-click: at the pointer
    const box = e.type === 'contextmenu' ? null : e.currentTarget.getBoundingClientRect();
    setMenu({ x: box ? box.left : e.clientX, y: box ? box.bottom + 4 : e.clientY, of });
  };
  const fileMenu = (item: MediaItem): { groups: MenuItem[][]; headings: (string | undefined)[] } => {
    const groups: MenuItem[][] = [
      [
        { label: 'Put at the playhead', icon: Plus, on: () => place(item) },
        { label: 'Add to the end', icon: ListEnd, on: () => onAppend(item) },
        ...(item.kind === 'video' && onOpen ? [{ label: 'Open in Source', icon: SquarePlay, on: () => onOpen(item) }] : []),
      ],
    ];
    const headings: (string | undefined)[] = [undefined];
    if (heldHere(item)) {
      if (!only) {
        groups.push([
          { label: 'No bin', checked: !item.bin, on: () => moveTo(item.id, '') },
          ...files.map((name) => ({ label: name, checked: item.bin === name, on: () => moveTo(item.id, name) })),
          { label: 'New bin…', icon: FolderInput, on: () => { move(item.id); folder(''); } },
        ]);
        headings.push('Move to bin');
        groups.push([
          { label: 'Keywords…', icon: Tag, on: () => setTagging(item.id) },
          ...(onRelink && item.kind !== 'audio' ? [{ label: 'Relink to another file…', icon: RefreshCw, on: () => { relinking.current = item; replacement.current?.click(); } }] : []),
        ]);
        headings.push(undefined);
      }
      groups.push([{ label: 'Remove from the bin', icon: Trash2, danger: true, on: () => onChange(items.filter((x) => x.id !== item.id)) }]);
      headings.push(undefined);
    }
    return { groups, headings };
  };
  const binMenu: MenuItem[][] = [
    [
      { label: 'New bin…', icon: FolderPlus, on: () => { move(null); folder(''); } },
      { label: 'New smart bin…', icon: ListFilter, on: () => setEditing({ id: crypto.randomUUID(), name: '', match: 'all', rules: [newRule()] }) },
      ...(smartNow ? [{ label: `Rules of ${smartNow.name}…`, icon: SlidersHorizontal, on: () => setEditing(smartNow) }] : []),
      ...(onAddMade ? [{ label: 'Solid colour at the playhead', icon: Square, on: () => onAddMade('solid') }] : []),
    ],
    [
      ...(onRelink ? [{ label: 'Relink files by name…', icon: RefreshCw, on: () => relinkMany.current?.click(), disabled: busy }] : []),
      ...(optimize
        ? [
            { label: optimize.running ? 'Stop making light copies' : optimize.pending ? `Make light copies of ${optimize.pending} big video${optimize.pending === 1 ? '' : 's'}` : 'Make light copies of big videos', icon: Gauge, on: optimize.run, disabled: !optimize.running && !optimize.pending },
            ...(optimize.ready ? [{ label: `Play the light copies (${optimize.ready})`, checked: optimize.enabled, on: optimize.toggle }] : []),
          ]
        : []),
    ],
  ];

  /** A file's one quiet line: what it is, and its size. */
  const about = (item: MediaItem) => {
    const size = item.width && item.height ? `${item.width}×${item.height}` : '';
    const what = item.sub ? `Part of ${item.file.name}` : item.kind === 'audio' ? 'Sound' : size || (item.kind === 'image' ? 'Picture' : 'Video');
    return `${what}${heldHere(item) ? '' : ' · on the timeline'}`;
  };
  const badge = 'h-4 px-1 rounded-[2px] bg-black/75 text-[10px] leading-4 text-slate-100 tabular-nums flex items-center gap-0.5';

  /** One file, as a card or a row. */
  const entry = (e: {
    key: string;
    name: string;
    line: string;
    seconds: number | null;
    title: string;
    picture: React.ReactNode;
    mark?: React.ReactNode;
    on?: boolean;
    keywords?: React.ReactNode;
    actions?: React.ReactNode;
    li: React.LiHTMLAttributes<HTMLLIElement> & { 'data-media-id'?: string };
  }) =>
    list ? (
      <li key={e.key} {...e.li} title={e.title} className={`group relative h-[34px] min-w-0 px-1.5 flex items-center gap-2 rounded-[3px] select-none cursor-default ${e.on ? 'bg-indigo-500/25' : 'hover:bg-white/[0.06]'}`}>
        <span className="relative shrink-0 w-[46px] h-[26px] rounded-[2px] border border-white/[0.08] bg-black overflow-hidden">{e.picture}</span>
        {e.keywords ?? (
          <>
            <span className={`flex-1 min-w-0 truncate text-[11px] ${e.on ? 'text-white' : 'text-slate-200'}`}>{e.name}</span>
            {e.mark}
            <span className="ve-small max-w-[34%] shrink truncate text-[10px] text-slate-500 tabular-nums">{e.line}</span>
            {e.seconds !== null && <span className="ve-small shrink-0 min-w-[30px] text-right text-[10px] text-slate-400 tabular-nums">{length(e.seconds)}</span>}
          </>
        )}
        {/* Over the row's right end, taking no room: nothing in the row moves under the pointer */}
        {e.actions && <span className="absolute right-1 inset-y-0 pl-2 flex items-center gap-0.5 rounded-r-[3px] bg-slate-800 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto">{e.actions}</span>}
      </li>
    ) : (
      <li key={e.key} {...e.li} title={e.title} className="group min-w-0 select-none cursor-default">
        <div className={`relative aspect-video rounded-[3px] border bg-black overflow-hidden ${e.on ? 'border-indigo-400' : 'border-white/[0.08] group-hover:border-slate-500'}`}>
          {e.picture}
          {e.mark && <span className="absolute left-1 top-1 pointer-events-none">{e.mark}</span>}
          {e.seconds !== null && <span className={`absolute right-1 bottom-1 pointer-events-none ${badge}`}>{length(e.seconds)}</span>}
          {e.actions && <span className="absolute right-1 top-1 flex gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">{e.actions}</span>}
        </div>
        <div className="px-0.5 pt-1 flex flex-col min-w-0">
          <span className={`truncate text-[11px] ${e.on ? 'text-white' : 'text-slate-200'}`}>{e.name}</span>
          {e.keywords ?? <span className="ve-small truncate text-[10px] text-slate-500 tabular-nums">{e.line}</span>}
        </div>
      </li>
    );
  const cardButton = 'w-5 h-5 rounded-[2px] bg-black/75 text-slate-200 hover:text-white hover:bg-slate-600 grid place-items-center cursor-default';

  return (
    <div
      ref={root}
      className={`relative flex-1 min-h-0 flex flex-col gap-2.5 rounded-[3px] ${over ? 'outline outline-1 outline-dashed outline-indigo-400/80 outline-offset-4' : ''}`}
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
      <input
        ref={input}
        type="file"
        multiple
        accept={only === 'audio' ? AUDIO_ACCEPT : VIDEO_ACCEPT + ',' + AUDIO_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const chosen = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void bringIn(chosen);
        }}
      />
      <input
        ref={relinkMany}
        hidden
        multiple
        type="file"
        accept={VIDEO_ACCEPT}
        onChange={(e) => {
          const chosen = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void relinkFiles(chosen);
        }}
      />
      <input
        ref={replacement}
        hidden
        type="file"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          void relinkOne(file);
        }}
      />

      {/* A search has its own words over it: only the files it finds show */}
      {!q && (
        // Narrow, Import is its icon; narrower still, the buttons go under the name
        <div className="@container shrink-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 min-w-0">
          {only ? (
            <span className="flex-[1_1_120px] min-w-0 truncate text-[11px] font-semibold text-slate-200">
              Music and sounds <span className="ml-1 font-normal text-slate-500 tabular-nums">{all.length}</span>
            </span>
          ) : (
            <Select
              value={bin}
              onChange={pickBin}
              options={[
                ...KINDS.map(([value, label]) => ({ value, label, hint: String(countOf(value)) })),
                ...binNames.map((name) => ({ value: `bin:${name}`, label: name, hint: String(countOf(`bin:${name}`)), group: 'Bins' })),
                ...smart.map((b) => ({ value: `smart:${b.id}`, label: b.name, hint: String(countOf(`smart:${b.id}`)), group: 'Smart bins' })),
              ]}
              ariaLabel="Media bin"
              title="What shows: a kind of file, or a bin"
              size="sm"
              searchable={false}
              menuWidth={190}
              className="flex-[1_1_120px] min-w-0"
            />
          )}
          <span className="flex-[0_1_auto] ml-auto flex items-center gap-1">
          {smartNow && !only && (
            <button type="button" onClick={() => setEditing(smartNow)} title={`${sayRules(smartNow)}: change the rules`} aria-label={`Rules of ${smartNow.name}`} className={tool}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
          <button type="button" onClick={(e) => openMenu(e, 'sort')} aria-haspopup="menu" title={`Sorted: ${SORTS.find(([id]) => id === sort)?.[1]}`} aria-label="Sort" className={tool}>
            <ArrowDownUp className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => showAs(!list)} title={list ? 'Show as cards' : 'Show as a list'} aria-label={list ? 'Show as cards' : 'Show as a list'} className={tool}>
            {list ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
          </button>
          {!only && (
            <button type="button" onClick={(e) => openMenu(e, 'bin')} aria-haspopup="menu" title="New bin, solid colour, relink, light copies" aria-label="More for the bin" className={tool}>
              <MoreHorizontal className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            aria-label="Import"
            title={only === 'audio' ? 'Import: bring music or sounds into the bin. You can also drop files here.' : 'Import: bring videos, pictures (PNG, JPEG: a logo, a watermark) or sound into the bin. You can also drop files here.'}
            className="ml-1 h-[26px] px-1.5 @[300px]:px-2.5 shrink-0 rounded-[3px] bg-violet-500 hover:bg-violet-400 disabled:opacity-60 text-white text-[11px] font-medium flex items-center gap-1.5 cursor-default"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} <span className="hidden @[300px]:inline"><StableLabel at={busy ? 1 : 0}>{['Import', 'Reading…']}</StableLabel></span>
          </button>
          </span>
        </div>
        </div>
      )}
      {editing && (
        <SmartBinWindow
          bin={editing}
          fresh={!smart.some((b) => b.id === editing.id)}
          bins={files}
          find={(rules) => [...items, ...loose].filter((x) => inSmartBin(rules, x, isUsed(used, x))).map(mediaName)}
          onSave={(next) => {
            keepSmart(smart.some((b) => b.id === next.id) ? smart.map((b) => (b.id === next.id ? next : b)) : [...smart, next]);
            pickBin(`smart:${next.id}`);
            setEditing(null);
          }}
          onDelete={() => {
            keepSmart(smart.filter((b) => b.id !== editing.id));
            if (bin === `smart:${editing.id}`) pickBin('All');
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {newFolder !== null && (
        <div className="shrink-0 flex items-center gap-1">
          <input
            autoFocus
            value={newFolder}
            maxLength={40}
            placeholder="Name of the new bin"
            aria-label="Name of the new bin"
            onChange={(e) => folder(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && newFolder.trim()) moveTo(moveItem, newFolder.trim());
              if (e.key === 'Escape') folder(null);
            }}
            className="flex-1 min-w-0 h-[26px] px-2 rounded-[3px] border border-edge bg-[#0b0c0e] text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400/70"
          />
          <button type="button" disabled={!newFolder.trim()} onClick={() => moveTo(moveItem, newFolder.trim())} title="Make the bin" aria-label="Make the bin" className={tool}>
            <Check className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => folder(null)} title="Cancel" aria-label="Cancel" className={tool}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* At the foot, over the files and clear of the last ones: a file being picked or dragged stays where it is */}
      {((!only && !q && optimize?.status) || message || asked) && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-1.5 rounded-[3px] border border-edge bg-slate-900 px-2 py-1.5">
          {!only && !q && optimize?.status && (
            <p role="status" className="shrink-0 flex items-center gap-1.5 text-[11px] text-slate-300">
              {optimize.running && <Loader2 className="w-3 h-3 shrink-0 animate-spin" />}
              <span className="flex-1 min-w-0 truncate" title={optimize.status}>{optimize.status}</span>
              {optimize.running && <button type="button" onClick={optimize.run} className="shrink-0 text-slate-400 hover:text-white cursor-default">Stop</button>}
            </p>
          )}
          {asked && (
            <div role="status" className="shrink-0 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-200">
              <span className="w-full break-words">
                {asked.sequences.map((s) => `${s.name}: ${s.files.length} numbered pictures`).join(' · ')}. One video at {fpsLabel(timecodeFps())} a second?
              </span>
              {([['One video', true], ['Separate pictures', false]] as const).map(([label, one]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    const { sequences, bin: into } = asked;
                    work.set({ asked: questions.slice(1) });
                    void bringIn(one ? [] : sequences.flatMap((s) => s.files), into, one ? { asOne: sequences } : { asPictures: true });
                  }}
                  className={`h-7 px-2.5 shrink-0 whitespace-nowrap rounded-md text-[11px] font-medium cursor-default ${one ? 'bg-indigo-600 hover:bg-indigo-500 text-white' : 'border border-slate-700 text-slate-200 hover:bg-slate-800'}`}
                >
                  {label}
                </button>
              ))}
              <button type="button" onClick={() => work.set({ asked: questions.slice(1) })} title="Leave them out" aria-label="Leave these pictures out" className="h-7 w-7 shrink-0 grid place-items-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {message && (
            <p role="status" className="shrink-0 flex items-start gap-1.5 text-[11px] text-amber-200">
              <span className="flex-1 min-w-0 break-words">{message}</span>
              <button type="button" onClick={() => setMessage(null)} title="Close" aria-label="Close this note" className="shrink-0 text-amber-200/70 hover:text-amber-100 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            </p>
          )}
        </div>
      )}
      <div className={`flex-1 min-h-0 overflow-y-auto custom-scrollbar -mr-2 pr-2 ${asked ? 'pb-24' : message || (!only && !q && optimize?.status) ? 'pb-16' : ''}`}>
        <ul className={list ? 'flex flex-col -mx-1.5' : 'grid gap-x-2 gap-y-2.5'} style={list ? undefined : { gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' }}>
          {/* The dub's own video: always on V1, so it can't be placed or removed. */}
          {showSource &&
            entry({
              key: 'source',
              name: source.name,
              line: source.size ? `${source.size.width}×${source.size.height}` : "The dub's video",
              seconds: source.duration,
              title: `${source.name} · the dub's own video, always on V1`,
              picture: source.thumb ? <img src={source.thumb} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain" /> : <Film className="absolute inset-0 m-auto w-5 h-5 text-slate-600" />,
              mark: <span className={`${badge} font-mono font-semibold text-sky-300`}>V1</span>,
              on: picked === 'source',
              li: {
                onClick: () => {
                  setPicked('source');
                  onOriginal?.();
                },
              },
            })}
          {filtered.map((item) => {
            const n = used.get(mediaKey(item.file)) ?? 0;
            const video = item.kind === 'video';
            const picture = item.kind === 'image';
            const how = picture ? 'Drag onto a video track, or double-click to put it at the playhead' : video ? (onOpen ? 'Drag onto the timeline, or click to open it in Source and mark In and Out' : 'Drag onto the timeline, or double-click to put it at the playhead') : 'Drag onto an audio lane, or double-click for a new track at the playhead';
            const KindIcon = picture ? ImageIcon : video ? Film : AudioLines;
            return entry({
              key: item.id,
              name: mediaName(item),
              line: about(item),
              seconds: picture ? null : mediaLength(item),
              title: `${mediaName(item)}${item.keywords ? `\nKeywords: ${item.keywords}` : ''}\n${how}. Right-click for more.`,
              on: picked === item.id,
              picture: (
                <>
                  {item.kind !== 'audio' && item.thumb ? (
                    <img src={item.thumb} alt="" draggable={false} className={`absolute inset-0 w-full h-full object-contain ${picture ? 'bg-[repeating-conic-gradient(#131416_0_25%,#1a1b1e_0_50%)] [background-size:10px_10px]' : ''}`} />
                  ) : (
                    <span className={`absolute inset-0 grid place-items-center ${item.kind === 'audio' ? 'bg-[#14251c] text-emerald-300/80' : 'text-slate-600'}`}>
                      <KindIcon className={list ? 'w-4 h-4' : 'w-6 h-6'} />
                    </span>
                  )}
                  {video && <MediaSkim file={item.file} duration={mediaLength(item)} from={item.sub?.from ?? 0} />}
                </>
              ),
              mark:
                n > 0 ? (
                  <span className={badge} title={`On the timeline ${n} time${n === 1 ? '' : 's'}`}>
                    <Check className="w-3 h-3 text-emerald-300" />
                    {n > 1 ? n : ''}
                  </span>
                ) : undefined,
              keywords:
                tagging === item.id ? (
                  <input
                    autoFocus
                    defaultValue={item.keywords ?? ''}
                    maxLength={200}
                    placeholder="Keywords"
                    aria-label={`Keywords for ${item.file.name}`}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Escape') e.currentTarget.value = item.keywords ?? '';
                      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                    }}
                    onBlur={(e) => {
                      const keywords = e.target.value.trim();
                      setTagging(null);
                      if (keywords !== (item.keywords ?? '')) onChange(items.map((m) => (m.id === item.id ? { ...m, keywords } : m)));
                    }}
                    className="flex-1 w-full min-w-0 h-[20px] px-1 rounded-[2px] border border-indigo-400/70 bg-[#0b0c0e] text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                  />
                ) : undefined,
              actions: (
                <>
                  <button
                    type="button"
                    onClick={() => place(item)}
                    aria-label={`Put ${item.file.name} at the playhead`}
                    title={item.kind === 'audio' ? 'Add a new audio track at the playhead' : 'Put it at the playhead, on the first video track with room'}
                    className={cardButton}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={(e) => openMenu(e, item)} aria-haspopup="menu" aria-label={`More for ${item.file.name}`} title="More" className={cardButton}>
                    <MoreHorizontal className="w-3.5 h-3.5" />
                  </button>
                </>
              ),
              li: {
                'data-media-id': item.id,
                draggable: tagging !== item.id,
                onClick: (e) => {
                  if ((e.target as HTMLElement).closest('button,input')) return;
                  setPicked(item.id);
                  if (video) onOpen?.(item);
                },
                onDragStart: (e) => startDrag(e, item),
                onDragEnd: () => {
                  draggedMedia.current = null;
                },
                onDoubleClick: (e) => {
                  if ((e.target as HTMLElement).closest('button,input')) return;
                  if (video && onOpen) onOpen(item);
                  else place(item);
                },
                onContextMenu: (e) => {
                  setPicked(item.id);
                  openMenu(e, item);
                },
              },
            });
          })}
        </ul>
        {all.length === 0 && q && <p className="mt-1 text-[11px] text-slate-500">No file by that name.</p>}
        {all.length > 0 && !q && filtered.length === 0 && !showSource && <p className="mt-1 text-[11px] text-slate-500">Nothing here yet.</p>}
        {all.length === 0 && !q && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="mt-3 w-full rounded-[3px] border border-dashed border-slate-700 hover:border-slate-500 px-4 py-5 flex flex-col items-center gap-1 text-center cursor-default"
          >
            <Upload className="w-4 h-4 text-slate-500" />
            <span className="text-[11px] text-slate-200">{only === 'audio' ? 'Drop music or sounds here' : 'Drop videos, pictures or sounds here'}</span>
            <span className="ve-small text-[10px] text-slate-500">or click to choose files</span>
          </button>
        )}
      </div>
      {menu &&
        createPortal(
          menu.of === 'sort' ? (
            <PopupMenu x={menu.x} y={menu.y} title="Sort" label="Sort the bin" groups={[SORTS.map(([id, label]) => ({ label, checked: sort === id, on: () => setSort(id) }))]} onClose={() => setMenu(null)} />
          ) : menu.of === 'bin' ? (
            <PopupMenu x={menu.x} y={menu.y} title="Media bin" label="Media bin: menu" groups={binMenu.filter((g) => g.length > 0)} onClose={() => setMenu(null)} />
          ) : (
            <PopupMenu x={menu.x} y={menu.y} title={mediaName(menu.of)} label={`${mediaName(menu.of)}: menu`} {...fileMenu(menu.of)} onClose={() => setMenu(null)} />
          ),
          // Over the whole window, in whichever window the Library is
          root.current?.closest<HTMLElement>('.ve-pro') ?? root.current?.ownerDocument.body ?? document.body
        )}
    </div>
  );
};

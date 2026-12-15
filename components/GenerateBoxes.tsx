import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Film, Image as ImageIcon, LoaderCircle, RotateCw, Trash2, X } from 'lucide-react';
import { generateTimelineClip, getMediaGenerationSettings, type ClipProgress, type GenerationProfile } from '../services/mediaGeneration';
import { boxAtPlayhead, boxInGap, dragBox, insertTrack, MIN_BOX_SECONDS, openStretchAt, videoInsertEnd, BOX_SECONDS, type HeldSpan, type VideoInsert } from '../services/videoEdit';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';

/*
 * Generate boxes (Mock A): a picture or video made right on the video tracks.
 * A double-click in a gap (or Shift + G at the playhead) holds the spot with a
 * dashed box; a small form on the box takes the prompt; the box then shows the
 * work while the editing goes on, and the clip lands in it when it is ready.
 * A clip made this way keeps its takes: generate again and flip between them.
 */

export interface GenerateBox extends HeldSpan {
  id: string;
  kind: GenerationProfile;
  prompt: string;
  /** Video: start from the timeline's frame at the box's start. */
  useFrame: boolean;
  /** Video: a picture of the user's own to start from (instead of the frame). */
  reference: File | null;
  state: 'draft' | 'running' | 'failed';
  progress: ClipProgress | null;
  error: string;
  /** Generate again on a clip: the clip whose next take this is. The box sits over it. */
  retake?: string;
}

/** A generated clip's takes, by its clip id (this window only). */
interface Takes {
  prompt: string;
  kind: GenerationProfile;
  useFrame: boolean;
  reference: File | null;
  files: File[];
  shown: number;
}

const SNAP_PX = 8;
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'The request failed.');
const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/** One frame of a video file at `t` seconds, as a JPEG no wider or taller than `maxSide`. */
export const frameFromVideo = async (url: string, t: number, maxSide = 1280): Promise<File> => {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = url;
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('The video did not answer in time.')), 15000);
      video.addEventListener(event, () => { window.clearTimeout(timer); resolve(); }, { once: true });
      video.addEventListener('error', () => { window.clearTimeout(timer); reject(new Error('The video could not be read.')); }, { once: true });
    });
  try {
    if (video.readyState < 1) await once('loadedmetadata');
    video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.05));
    await once('seeked');
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('The frame could not be taken.');
    return new File([blob], `frame-${t.toFixed(2)}.jpg`, { type: 'image/jpeg' });
  } finally {
    video.removeAttribute('src');
    video.load();
  }
};

/** The picture size a generated still is made in: the timeline's shape, at most 1920 on its long side. */
const stillSize = (size: { width: number; height: number } | null) => {
  if (!size || !(size.width > 0 && size.height > 0)) return undefined;
  const scale = Math.min(1, 1920 / Math.max(size.width, size.height));
  const even = (n: number) => Math.max(16, Math.round((n * scale) / 2) * 2);
  return { width: even(size.width), height: even(size.height) };
};

export const useGenerateBoxes = ({
  clips,
  limit,
  top,
  locked,
  pictureSize,
  frameAt,
  now,
  snapOn,
  land,
  retake,
  flip,
  onMessage,
}: {
  clips: VideoInsert[];
  limit: number;
  top: number;
  locked: ReadonlySet<number>;
  /** The timeline's picture (after the Frame), for a still's shape. */
  pictureSize: { width: number; height: number } | null;
  /** V1's frame at a timeline time, to start a video from; null when there is no video to take it from. */
  frameAt: ((t: number) => Promise<File>) | null;
  now: () => number;
  snapOn: boolean;
  /** Puts a finished file where the box is (or on a free track over it); its new clip id. */
  land: (file: File, box: GenerateBox, hasAudio: boolean, signal: AbortSignal) => Promise<string>;
  /** Plays a new take in a clip's place; the clip's new id. */
  retake: (clipId: string, file: File) => Promise<string | null>;
  /** Shows another take in a clip's place, without a message; the clip's new id. */
  flip: (clipId: string, file: File) => Promise<string | null>;
  onMessage: (text: string) => void;
}) => {
  const [boxes, setBoxes] = useState<GenerateBox[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [takes, setTakes] = useState<Record<string, Takes>>({});
  const work = useRef(new Map<string, AbortController>());
  const latest = useRef({ boxes, land, retake, flip, takes });
  latest.current = { boxes, land, retake, flip, takes };
  useEffect(() => () => work.current.forEach((task) => task.abort()), []);

  /** Boxes that hold room on a track: a retake box sits over its clip and holds nothing. */
  const held = (except?: string): HeldSpan[] => boxes.filter((box) => !box.retake && box.id !== except);
  const update = (id: string, patch: Partial<GenerateBox>) => setBoxes((list) => list.map((box) => (box.id === id ? { ...box, ...patch } : box)));
  const drop = (id: string) => {
    work.current.get(id)?.abort();
    work.current.delete(id);
    setBoxes((list) => list.filter((box) => box.id !== id));
    setOpen((was) => (was === id ? null : was));
  };
  const add = (span: HeldSpan, extra?: Partial<GenerateBox>) => {
    const box: GenerateBox = { id: crypto.randomUUID(), ...span, kind: 'image', prompt: '', useFrame: false, reference: null, state: 'draft', progress: null, error: '', ...extra };
    setBoxes((list) => [...list, box]);
    setOpen(box.id);
    onMessage('');
    return box.id;
  };

  /** A double-click on a video track. */
  const addInGap = (track: number, at: number) => {
    if (locked.has(track)) {
      onMessage(`V${track} is locked: unlock it to generate on it.`);
      return;
    }
    const span = boxInGap(clips, held(), at, limit, track);
    if (span) add(span);
  };

  /** Shift + G, the toolbar button, a track's menu: a box at the playhead, on `track` or the lowest one with room. */
  const addAtPlayhead = (track?: number) => {
    const at = now();
    if (at < 0) return onMessage('Move the playhead past the lead-in to generate there.');
    if (at >= limit) return onMessage('Move the playhead before the end of the video to generate there.');
    if (track !== undefined && locked.has(track)) return onMessage(`V${track} is locked: unlock it to generate on it.`);
    let span: HeldSpan | null;
    if (track === undefined) span = boxAtPlayhead(clips, held(), at, limit, top, locked);
    else {
      const room = openStretchAt(clips, held(), at, limit, track);
      span = room && room.end - at >= MIN_BOX_SECONDS ? { track, start: at, end: Math.min(room.end, at + BOX_SECONDS) } : null;
    }
    if (!span) return onMessage(track === undefined ? 'No room at the playhead on any video track.' : `V${track} has a clip or a box at the playhead: move the playhead to a gap.`);
    add(span);
  };

  /** ↻ on a generated clip: a box over it with the same prompt; what it makes is the clip's next take. */
  const generateAgain = (clip: VideoInsert) => {
    const info = takes[clip.id];
    const existing = boxes.find((box) => box.retake === clip.id);
    if (existing) return setOpen(existing.id);
    add(
      { track: insertTrack(clip), start: clip.start, end: videoInsertEnd(clip, limit) },
      { retake: clip.id, kind: info?.kind ?? 'image', prompt: info?.prompt ?? '', useFrame: info?.useFrame ?? false, reference: info?.reference ?? null }
    );
  };

  const run = async (id: string) => {
    const box = latest.current.boxes.find((b) => b.id === id);
    if (!box || box.state === 'running' || !box.prompt.trim()) return;
    const task = new AbortController();
    work.current.set(id, task);
    update(id, { state: 'running', progress: { text: 'Starting', percent: null }, error: '' });
    setOpen((was) => (was === id ? null : was));
    try {
      let reference: File | null = null;
      if (box.kind === 'video') {
        if (box.reference) reference = box.reference;
        else if (box.useFrame && frameAt) {
          update(id, { progress: { text: 'Taking the frame', percent: null } });
          reference = await frameAt(box.start);
        }
      }
      const file = await generateTimelineClip(
        { kind: box.kind, prompt: box.prompt.trim(), seconds: box.end - box.start, size: stillSize(pictureSize), reference },
        task.signal,
        (progress) => update(id, { progress })
      );
      update(id, { progress: { text: 'Placing', percent: 100 } });
      const now = latest.current;
      const keep = { prompt: box.prompt.trim(), kind: box.kind, useFrame: box.useFrame, reference: box.reference };
      if (box.retake) {
        const before = now.takes[box.retake];
        const placed = await now.retake(box.retake, file);
        if (!placed) throw new Error('The clip is gone or busy: the new take could not go in its place.');
        const files = [...(before?.files ?? []), file];
        setTakes(({ [box.retake]: _, ...rest }) => ({ ...rest, [placed]: { ...keep, files, shown: files.length - 1 } }));
        onMessage(`Take ${files.length} of ${files.length} is in the clip's place. Click the take number to go back to another.`);
      } else {
        const placed = await now.land(file, box, box.kind === 'video', task.signal);
        setTakes((all) => ({ ...all, [placed]: { ...keep, files: [file], shown: 0 } }));
      }
      work.current.delete(id);
      setBoxes((list) => list.filter((b) => b.id !== id));
    } catch (error) {
      work.current.delete(id);
      if (task.signal.aborted || aborted(error)) return;
      update(id, { state: 'failed', progress: null, error: errorText(error) });
    }
  };

  /** A click on a clip's take number: the next take plays in its place. */
  const nextTake = async (clipId: string) => {
    const info = takes[clipId];
    if (!info || info.files.length < 2) return;
    const shown = (info.shown + 1) % info.files.length;
    const placed = await latest.current.flip(clipId, info.files[shown]);
    if (!placed) return;
    setTakes(({ [clipId]: _, ...rest }) => ({ ...rest, [placed]: { ...info, shown } }));
  };

  /* ---- dragging a box along or by an edge ---- */
  const drag = useRef<{ id: string; edge: 'start' | 'end' | null; x: number; from: GenerateBox; moved: boolean } | null>(null);
  const snapped = (box: GenerateBox, edge: 'start' | 'end' | null, lane: LaneClock, x: number): GenerateBox => {
    if (!snapOn) return box;
    const perPx = Math.abs(lane.timeAt(x + 1) - lane.timeAt(x)) || 0.01;
    const marks = [0, now(), limit, ...clips.flatMap((c) => [c.start, videoInsertEnd(c, limit)]), ...held(box.id).flatMap((b) => [b.start, b.end])];
    const near = (t: number) => {
      let best: number | null = null;
      let gap = SNAP_PX * perPx;
      for (const m of marks) if (Math.abs(m - t) < gap) { gap = Math.abs(m - t); best = m; }
      return best;
    };
    const others = held(box.id);
    if (edge) {
      const at = near(edge === 'start' ? box.start : box.end);
      return at === null ? box : dragBox(box, edge, at - (edge === 'start' ? box.start : box.end), clips, others, limit);
    }
    const head = near(box.start);
    const tail = near(box.end);
    const dt = head !== null ? head - box.start : tail !== null ? tail - box.end : 0;
    return dt ? dragBox(box, null, dt, clips, others, limit) : box;
  };
  const handlers = (box: GenerateBox, edge: 'start' | 'end' | null, lane: LaneClock) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (box.state === 'running') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: box.id, edge, x: e.clientX, from: box, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (!from || from.id !== box.id || from.edge !== edge || box.retake) return;
      if (!from.moved && Math.abs(e.clientX - from.x) < 3) return;
      from.moved = true;
      const dt = lane.timeAt(e.clientX) - lane.timeAt(from.x);
      const next = snapped(dragBox(from.from, edge, dt, clips, held(box.id), limit), edge, lane, e.clientX);
      update(box.id, { start: next.start, end: next.end });
    },
    onPointerUp: () => {
      const from = drag.current;
      drag.current = null;
      if (from?.id === box.id && !from.moved && edge === null) setOpen(box.id);
    },
    onLostPointerCapture: () => {
      drag.current = null;
    },
  });

  /** The boxes on one track, drawn in its lane. */
  const render = (track: number, lane: LaneClock) =>
    boxes
      .filter((box) => box.track === track && lane.onScreen(box.start, box.end))
      .map((box) => {
        const length = box.end - box.start;
        const running = box.state === 'running';
        const failed = box.state === 'failed';
        const percent = box.progress?.percent;
        const label = running
          ? `${box.progress?.text ?? 'Working'}${percent != null ? ` ${Math.round(percent)}%` : ''}`
          : failed
            ? 'Failed: click to see why'
            : box.retake
              ? 'Generate again'
              : `Generate · ${length.toFixed(1)} s`;
        return (
          <div
            key={box.id}
            data-gen-box={box.id}
            data-no-gap=""
            onDoubleClick={(e) => e.stopPropagation()}
            className={`absolute top-1 bottom-1 z-20 rounded-[3px] pointer-events-auto touch-none select-none flex items-center overflow-hidden text-[11px] ${
              running
                ? 'border border-indigo-400/70 text-indigo-100 cursor-default'
                : failed
                  ? 'border border-dashed border-rose-400 bg-rose-500/15 text-rose-200 cursor-pointer'
                  : `border-[1.5px] border-dashed text-indigo-100 cursor-pointer ${open === box.id ? 'border-indigo-300 bg-indigo-500/25' : 'border-indigo-400/80 bg-indigo-500/12 hover:bg-indigo-500/20'}`
            } ${box.retake && !running ? 'bg-[#1c2040]' : ''}`}
            style={{
              left: `${lane.pct(box.start)}%`,
              width: `${lane.pct(box.end) - lane.pct(box.start)}%`,
              // Solid under the stripes: a new take's box covers its clip's name.
              ...(running && { background: 'repeating-linear-gradient(135deg, rgba(99,102,241,.32) 0 8px, rgba(99,102,241,.14) 8px 16px), #171a30' }),
            }}
            title={
              running
                ? `${box.kind === 'image' ? 'Image' : 'Video'}: ${box.prompt}. Keep editing; the clip lands here when it is ready.`
                : failed
                  ? box.error
                  : 'Click to write what to make · drag to move · drag an edge to change the length'
            }
            {...handlers(box, null, lane)}
          >
            {!running && !box.retake && (
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-indigo-400/70 hover:bg-indigo-300" {...handlers(box, 'start', lane)} />
            )}
            <span className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 truncate">
              {running ? <LoaderCircle className="shrink-0 w-3 h-3 animate-spin" aria-hidden="true" /> : box.kind === 'video' ? <Film className="shrink-0 w-3 h-3" aria-hidden="true" /> : <ImageIcon className="shrink-0 w-3 h-3" aria-hidden="true" />}
              <span className="truncate">{label}</span>
            </span>
            {(running || failed) && (
              <button
                type="button"
                aria-label={running ? 'Stop generating' : 'Remove the box'}
                title={running ? 'Stop: the box goes and nothing is placed' : 'Remove the box'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => drop(box.id)}
                className="shrink-0 grid place-items-center w-5 h-full hover:bg-black/30 cursor-default"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            {!running && !box.retake && (
              <span aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-indigo-400/70 hover:bg-indigo-300" {...handlers(box, 'end', lane)} />
            )}
            {running && percent != null && <span aria-hidden="true" className="absolute left-0 bottom-0 h-[3px] bg-indigo-300" style={{ width: `${percent}%` }} />}
          </div>
        );
      });

  /** On a generated clip's name band: its take number (click for the next) and ↻ to generate again. */
  const badge = (clip: VideoInsert) => {
    const info = takes[clip.id];
    if (!info) return null;
    const busy = boxes.some((box) => box.retake === clip.id && box.state === 'running');
    return (
      <span className="relative z-10 self-start shrink-0 h-[15px] px-0.5 flex items-center gap-0.5 bg-violet-800" onPointerDown={(e) => e.stopPropagation()}>
        {info.files.length > 1 && (
          <button
            type="button"
            title={`Take ${info.shown + 1} of ${info.files.length}: click for the next`}
            onClick={() => void nextTake(clip.id)}
            className="rounded px-1 text-[9.5px] font-semibold leading-[14px] bg-black/50 text-indigo-200 hover:bg-black/70 cursor-default"
          >
            {info.shown + 1}/{info.files.length}
          </button>
        )}
        <button
          type="button"
          aria-label="Generate again"
          title={busy ? 'A new take is being made' : 'Generate again: a new take in this place, the old ones kept'}
          disabled={busy}
          onClick={() => generateAgain(clip)}
          className="grid place-items-center w-4 h-[14px] rounded bg-black/50 text-indigo-200 hover:bg-black/70 disabled:opacity-50 cursor-default"
        >
          <RotateCw className={`w-2.5 h-2.5 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </span>
    );
  };

  const openBox = boxes.find((box) => box.id === open && box.state !== 'running') ?? null;
  const popover = openBox
    ? createPortal(
        <GenerateForm
          key={openBox.id}
          box={openBox}
          canUseFrame={Boolean(frameAt)}
          pictureSize={stillSize(pictureSize) ?? null}
          onChange={(patch) => update(openBox.id, patch)}
          onGenerate={() => void run(openBox.id)}
          onRemove={() => drop(openBox.id)}
          onClose={() => {
            setOpen(null);
            // A retake box nobody wrote in goes away again; a box in a gap stays as a held spot.
            if (openBox.retake && openBox.state === 'draft') drop(openBox.id);
          }}
        />,
        document.body
      )
    : null;

  const runningCount = boxes.filter((box) => box.state === 'running').length;
  return {
    boxes,
    /** Room the boxes hold on their tracks. */
    held: held(),
    addInGap,
    addAtPlayhead,
    render,
    badge,
    popover,
    runningCount,
    /** Whether a track has boxes (its empty-lane hint hides). */
    hasBoxes: (track: number) => boxes.some((box) => box.track === track),
  };
};

/* ---------- the small form on a box ---------- */

const readiness = new Map<GenerationProfile, Promise<string>>();
/** '' when the gateway for `kind` is set, else what to set. Asked once per window. */
const settingsGap = (kind: GenerationProfile) => {
  let ask = readiness.get(kind);
  if (!ask) {
    ask = getMediaGenerationSettings(kind, new AbortController().signal).then(
      (s) => {
        const model = kind === 'image' ? s.imageModel : s.videoModel;
        if (s.url && model) return '';
        readiness.delete(kind);
        return `Set ${s.url ? `a ${kind} model` : `the ${kind} gateway address and model`} in API settings → ${kind === 'image' ? 'Image' : 'Video'} generation.`;
      },
      (error) => {
        readiness.delete(kind);
        return errorText(error);
      }
    );
    readiness.set(kind, ask);
  }
  return ask;
};

const GenerateForm: React.FC<{
  box: GenerateBox;
  canUseFrame: boolean;
  pictureSize: { width: number; height: number } | null;
  onChange: (patch: Partial<GenerateBox>) => void;
  onGenerate: () => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ box, canUseFrame, pictureSize, onChange, onGenerate, onRemove, onClose }) => {
  const panel = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const length = box.end - box.start;

  // Into the prompt once open: after the click that opened it, which the timeline answers by taking the focus.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const field = prompt.current;
      if (!field || document.activeElement === field) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let live = true;
    setGap(null);
    settingsGap(box.kind).then((text) => live && setGap(text));
    return () => {
      live = false;
    };
  }, [box.kind]);

  // Kept over its box while the timeline scrolls and zooms: above it, or under it near the top of the screen.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      const anchor = document.querySelector(`[data-gen-box="${CSS.escape(box.id)}"]`)?.getBoundingClientRect();
      const height = panel.current?.offsetHeight ?? 260;
      const width = panel.current?.offsetWidth ?? 380;
      if (anchor) {
        const above = anchor.top - height - 8;
        const top = above >= 8 ? above : Math.min(window.innerHeight - height - 8, anchor.bottom + 8);
        const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + Math.min(anchor.width, 120) / 2 - 40));
        setPlace((was) => (was && Math.abs(was.left - left) < 0.5 && Math.abs(was.top - top) < 0.5 ? was : { left, top }));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [box.id]);

  // A press anywhere else closes the form; the box stays where it is.
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.(`[data-gen-box="${CSS.escape(box.id)}"]`)) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [box.id, onClose]);

  const ready = gap === '' && box.prompt.trim().length > 0;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Generate a clip here"
      className="fixed z-[90] w-[380px] rounded-xl border border-slate-700 bg-[#15171d] shadow-2xl shadow-black/60 text-[12px] text-slate-200"
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 text-slate-400">
        <span className="font-semibold text-slate-100">{box.retake ? 'Generate again' : 'Generate'}</span>
        <span className="font-mono text-[11px] tabular-nums truncate">
          V{box.track} · {formatTimecode(box.start)} → {formatTimecode(box.end)}
        </span>
        <span className="ml-auto font-mono text-[11px] tabular-nums">{length.toFixed(1)} s</span>
      </div>
      <form
        className="grid gap-2.5 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onGenerate();
        }}
      >
        <div className="flex items-center gap-2">
          <div role="group" aria-label="What to make" className="inline-flex rounded-md border border-slate-700 overflow-hidden">
            {(['image', 'video'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={box.kind === kind}
                onClick={() => onChange({ kind })}
                className={`h-6 px-3 inline-flex items-center gap-1.5 ${box.kind === kind ? 'bg-indigo-500/25 text-indigo-100' : 'text-slate-400 hover:bg-slate-800'}`}
              >
                {kind === 'image' ? <ImageIcon className="w-3 h-3" aria-hidden="true" /> : <Film className="w-3 h-3" aria-hidden="true" />}
                {kind === 'image' ? 'Image' : 'Video'}
              </button>
            ))}
          </div>
          {pictureSize && (
            <span className="ml-auto text-[11px] text-slate-500" title="The timeline's picture: a still is cropped to fill it">
              {pictureSize.width} × {pictureSize.height}
            </span>
          )}
        </div>
        <textarea
          ref={prompt}
          value={box.prompt}
          maxLength={8000}
          rows={3}
          placeholder="What to show: the scene, the light, how the camera moves"
          onChange={(e) => onChange({ prompt: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (ready) onGenerate();
            }
          }}
          className="w-full resize-none rounded-lg border border-slate-700 bg-[#0e1015] px-2.5 py-2 text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
        />
        {box.kind === 'video' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {canUseFrame && !box.reference && (
              <button
                type="button"
                aria-pressed={box.useFrame}
                onClick={() => onChange({ useFrame: !box.useFrame })}
                title="The video starts from V1's picture at the box's start"
                className={`h-6 px-2 rounded-md border ${box.useFrame ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-100' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`}
              >
                Start from the frame at {formatTimecode(box.start)}
              </button>
            )}
            {box.reference ? (
              <span className="h-6 px-2 inline-flex items-center gap-1.5 rounded-md border border-indigo-400/70 bg-indigo-500/20 text-indigo-100 max-w-[220px]">
                <span className="truncate">{box.reference.name}</span>
                <button type="button" aria-label="Do not use this picture" onClick={() => onChange({ reference: null })} className="hover:text-white">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => picker.current?.click()} className="h-6 px-2 rounded-md border border-slate-700 text-slate-400 hover:bg-slate-800">
                Your picture…
              </button>
            )}
            <input
              ref={picker}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0] ?? null;
                e.currentTarget.value = '';
                if (file && file.size <= 8 * 1024 * 1024) onChange({ reference: file });
              }}
            />
          </div>
        )}
        <p className="text-[11px] leading-snug text-slate-400">
          {box.kind === 'image'
            ? `A still, exactly ${length.toFixed(1)} s${pictureSize ? ', cropped to fill the picture' : ''}.`
            : `Trimmed to ${length.toFixed(1)} s if it comes back longer; the rest stays as handle to drag out.`}
          {box.retake ? ' The clip keeps its old takes.' : ' Keep editing while it is made.'}
        </p>
        {gap && <p className="text-[11px] text-amber-300">{gap}</p>}
        {box.error && <p role="alert" className="text-[11px] text-rose-300">{box.error}</p>}
        <div className="flex items-center gap-2 pt-0.5">
          {!box.retake && (
            <button type="button" onClick={onRemove} title="Remove the box" aria-label="Remove the box" className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <span className="ml-auto text-[11px] text-slate-500">Esc closes</span>
          <button
            type="submit"
            disabled={!ready}
            className="h-7 px-3 inline-flex items-center gap-1.5 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-500 disabled:opacity-50 disabled:hover:bg-indigo-600"
          >
            {gap === null ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
            {box.state === 'failed' ? 'Try again' : 'Generate'}
            <kbd className="font-mono text-[10px] opacity-75">Enter</kbd>
          </button>
        </div>
      </form>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Clapperboard, Eye, EyeOff, Film, LayersPlus, Link2, Plus, Scissors, Unlink2, X } from 'lucide-react';
import { loadTimelineAudio } from '../services/originalAudio';
import {
  freeVideoTrack,
  insertAt,
  insertFrom,
  insertLength,
  insertTrack,
  placeVideoInsert,
  splitVideoInsert,
  topVideoTrack,
  trimVideoInsert,
  videoInsertEnd,
  type VideoInsert,
  type VideoTracks,
} from '../services/videoEdit';
import type { ChangeVideoInserts, VideoInsertAudio } from '../services/videoInsertAudio';
import { ReviewPicture, type ReviewClock } from './ReviewVideoPanel';
import { VideoInsertFilmStrip } from './VideoInsertFilmStrip';
import { ToolButton, type ExtraLane, type LaneClock } from './SyncEditTimeline';
import { useLiveFrame } from './useLiveTime';

const readDuration = (file: File, signal: AbortSignal) =>
  new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const finish = (duration: number) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', fail);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    const fail = () => finish(0);
    const timeout = window.setTimeout(fail, 15000);
    signal.addEventListener('abort', fail, { once: true });
    video.onloadedmetadata = () => finish(video.videoWidth && Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = fail;
    video.preload = 'metadata';
    video.src = url;
  });

/** The longest stretch of a clip's sound read in, seconds; trimming past it is silent. */
const MAX_SOUND_SECONDS = 3600;
const LINKED_KEY = 'dhvani.videoEdit.linked';
const LANE_HEIGHT = 38;
/** How near, in pixels, an edge comes before it snaps to the playhead or another clip's edge. */
const SNAP_PX = 8;

type DragMode = 'move' | 'start' | 'end';
interface Drag {
  id: string;
  mode: DragMode;
  x: number;
  y: number;
  start: number;
  moved: boolean;
}

/**
 * Video edit's video tracks above V1, as Resolve has them: V2, V3, … as many
 * as wanted, a higher one covering a lower one. A clip moves along and between
 * tracks (above the top one makes a new track), its edges trim its in and
 * out points, and its own sound comes along while Linked is on.
 */
export const useVideoInsertLanes = (
  clips: VideoInsert[],
  onChange: ChangeVideoInserts,
  limit: number,
  clock: ReviewClock,
  onSeek: (time: number) => void,
  tracks: VideoTracks | null | undefined,
  onTracksChange: (tracks: VideoTracks | null) => void,
  /** How V1 draws its picture (Filmstrip, Head and tail, Name only): the added clips follow it. */
  view: 'film' | 'ends' | 'name' = 'film'
) => {
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<number | undefined>(undefined);
  const importTask = useRef<AbortController | null>(null);
  const latest = useRef({ clips, onChange, limit });
  latest.current = { clips, onChange, limit };
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [linked, setLinkedState] = useState(() => {
    try {
      return localStorage.getItem(LINKED_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const setLinked = (on: boolean) => {
    setLinkedState(on);
    try {
      localStorage.setItem(LINKED_KEY, on ? 'on' : 'off');
    } catch {
      // Kept for this window only.
    }
  };
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<{ clip: VideoInsert; ok: boolean } | null>(null);
  useEffect(() => () => importTask.current?.abort(), []);

  const top = topVideoTrack(clips, tracks);
  const hidden = new Set(tracks?.hidden ?? []);
  const now = () => clock.getLiveTime?.() ?? clock.currentTime;
  const change = (next: VideoInsert[], extra?: { splitFrom?: Record<string, string> }, audio?: VideoInsertAudio[]) =>
    onChange(next, limit, audio, { linked, ...extra });

  const importFiles = async (files: File[], at: number, track?: number) => {
    if (files.length === 0 || importTask.current) return;
    const task = new AbortController();
    importTask.current = task;
    setImporting(true);
    setMessage('');
    const ready: { clip: VideoInsert; audio: VideoInsertAudio | null }[] = [];
    const errors: string[] = [];
    const notes: string[] = [];
    try {
      for (const file of files) {
        const duration = await readDuration(file, task.signal);
        if (task.signal.aborted) return;
        if (!(duration > 0)) {
          errors.push(`${file.name} cannot play here. Try an H.264 MP4 or WebM.`);
          continue;
        }
        const { clips: current, limit: end } = latest.current;
        const taken = [...current, ...ready.map(({ clip }) => clip)];
        const fresh: VideoInsert = { id: crypto.randomUUID(), file, duration, start: Math.max(0, Math.round(at * 1000) / 1000), track: track ?? 2 };
        if (!(videoInsertEnd(fresh, end) > fresh.start)) {
          errors.push(`No room for ${file.name}: the playhead is at the end of the video.`);
          continue;
        }
        // Where it was dropped when there is room; else the first track above with room, as a new one if need be.
        const onTrack = freeVideoTrack(fresh, taken, end, track ?? 2);
        if (track !== undefined && onTrack !== track) notes.push(`${file.name} went on V${onTrack}: V${track} has a clip there.`);
        const clip = { ...fresh, track: onTrack };
        let audio: VideoInsertAudio | null = null;
        try {
          const extracted = await loadTimelineAudio(file, Math.min(duration, MAX_SOUND_SECONDS), task.signal);
          if (extracted) {
            const { buffer, blob } = extracted;
            audio = {
              buffer,
              record: { id: clip.id, name: file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels },
            };
          }
        } catch (err) {
          if (task.signal.aborted) return;
          console.warn(`Could not read the audio of ${file.name}:`, err);
          errors.push(`Could not read the audio from ${file.name}.`);
        }
        if (task.signal.aborted) return;
        ready.push({ clip, audio });
        at = videoInsertEnd(clip, end);
        track = onTrack;
      }
      const current = latest.current;
      const next = [...current.clips];
      const importedAudio: VideoInsertAudio[] = [];
      for (const { clip, audio } of ready) {
        const placed = placeVideoInsert(clip, clip.start, next, current.limit) ?? placeVideoInsert(clip, clip.start, next, current.limit, freeVideoTrack(clip, next, current.limit));
        if (!placed) {
          errors.push(`No room for ${clip.file.name} here.`);
          continue;
        }
        next.push(placed);
        if (audio) importedAudio.push(audio);
      }
      if (next.length > current.clips.length) {
        current.onChange(next, current.limit, importedAudio, { linked: true });
        setPicked(next[next.length - 1].id);
        onSeek(next[current.clips.length].start);
      }
      setMessage([...notes, ...errors].join(' '));
    } finally {
      importTask.current = null;
      if (!task.signal.aborted) setImporting(false);
    }
  };

  /** Cuts every clip under the playhead on a shown track, with its sound when Linked is on. */
  const cutAtPlayhead = () => {
    const at = now();
    const splitFrom: Record<string, string> = {};
    const next = clips.flatMap((clip) => {
      if (hidden.has(insertTrack(clip))) return [clip];
      const halves = splitVideoInsert(clip, at, limit, crypto.randomUUID());
      if (!halves) return [clip];
      splitFrom[halves[1].id] = clip.id;
      return halves;
    });
    if (next.length === clips.length) {
      setMessage('No video clip under the playhead to cut.');
      return;
    }
    setMessage('');
    change(next, linked ? { splitFrom } : undefined);
  };

  const addTrack = () => onTracksChange({ ...tracks, count: top });
  const removeTopTrack = () => {
    if (top <= 2 || clips.some((clip) => insertTrack(clip) === top)) return;
    onTracksChange({ ...tracks, count: top - 2, hidden: (tracks?.hidden ?? []).filter((t) => t !== top) });
  };
  const toggleHidden = (track: number) => {
    const list = hidden.has(track) ? [...hidden].filter((t) => t !== track) : [...hidden, track];
    onTracksChange({ ...tracks, hidden: list.length > 0 ? list.sort((a, b) => a - b) : undefined });
  };
  const pick = (track?: number) => {
    pickFor.current = track;
    picker.current?.click();
  };

  /** The track under the pointer: above the top lane is a new track, below V2 is V2. */
  const trackAtY = (y: number): number => {
    const lanes = [...document.querySelectorAll<HTMLElement>('[data-insert-lane]')];
    if (lanes.length === 0) return 2;
    for (const lane of lanes) {
      const box = lane.getBoundingClientRect();
      if (y >= box.top && y < box.bottom) return Number(lane.dataset.insertLane);
    }
    const highest = Math.min(...lanes.map((lane) => lane.getBoundingClientRect().top));
    return y < highest ? top + 1 : 2;
  };

  const snap = (time: number, lane: LaneClock, ignore: string, x: number) => {
    const perPx = Math.abs(lane.timeAt(x + 1) - lane.timeAt(x)) || 0.01;
    const marks = [0, now(), limit];
    for (const other of clips) if (other.id !== ignore) marks.push(other.start, videoInsertEnd(other, limit));
    let best = time;
    let gap = SNAP_PX * perPx;
    for (const mark of marks) {
      if (Math.abs(mark - time) < gap) {
        gap = Math.abs(mark - time);
        best = mark;
      }
    }
    return best;
  };

  /** Where the drag puts the clip: measured from the clip as saved, not as the drag last drew it. */
  const dragged = (drawn: VideoInsert, from: Drag, e: React.PointerEvent, lane: LaneClock): { clip: VideoInsert; ok: boolean } => {
    const clip = clips.find((item) => item.id === drawn.id) ?? drawn;
    const dt = lane.timeAt(e.clientX) - lane.timeAt(from.x);
    if (from.mode === 'move') {
      let start = Math.max(0, from.start + dt);
      const end = start + (videoInsertEnd(clip, limit) - clip.start);
      const snappedStart = snap(start, lane, clip.id, e.clientX);
      const snappedEnd = snap(end, lane, clip.id, e.clientX);
      if (snappedStart !== start) start = snappedStart;
      else if (snappedEnd !== end) start = Math.max(0, start + snappedEnd - end);
      const track = trackAtY(e.clientY);
      const placed = placeVideoInsert(clip, start, clips, limit, track);
      return placed ? { clip: placed, ok: true } : { clip: { ...clip, start: Math.round(start * 1000) / 1000, track }, ok: false };
    }
    const edgeAt = from.mode === 'start' ? clip.start : clip.start + insertLength(clip);
    return { clip: trimVideoInsert(clip, from.mode, snap(edgeAt + dt, lane, clip.id, e.clientX), clips, limit), ok: true };
  };

  const pointerHandlers = (clip: VideoInsert, mode: DragMode, lane: LaneClock) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setPicked(clip.id);
      drag.current = { id: clip.id, mode, x: e.clientX, y: e.clientY, start: clip.start, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (from?.id !== clip.id) return;
      if (!from.moved && Math.abs(e.clientX - from.x) < 3 && Math.abs(e.clientY - from.y) < 6) return;
      from.moved = true;
      setDraft(dragged(clip, from, e, lane));
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      drag.current = null;
      setDraft(null);
      if (from?.id !== clip.id) return;
      if (!from.moved) {
        if (mode === 'move') onSeek(clip.start);
        return;
      }
      const result = dragged(clip, from, e, lane);
      if (!result.ok) {
        setMessage(`V${insertTrack(result.clip)} has another clip there: drop it on an open spot or another track.`);
        return;
      }
      setMessage('');
      change(clips.map((item) => (item.id === clip.id ? result.clip : item)));
    },
    onLostPointerCapture: () => {
      drag.current = null;
      setDraft(null);
    },
  });

  const renderClip = (clip: VideoInsert, lane: LaneClock, ghost: false | 'ok' | 'bad' = false, leaving = false) => {
    const end = videoInsertEnd(clip, limit);
    if (end <= clip.start || !lane.onScreen(clip.start, end)) return null;
    const isPicked = picked === clip.id && !ghost;
    const from = insertFrom(clip);
    return (
      <div
        key={ghost ? `ghost-${clip.id}` : clip.id}
        className={`absolute top-1 bottom-1 min-w-1 flex rounded overflow-hidden pointer-events-auto ${
          ghost
            ? `border border-dashed ${ghost === 'ok' ? 'border-violet-300 bg-violet-500/25' : 'border-rose-400 bg-rose-500/20'} pointer-events-none`
            : `border bg-violet-950 text-violet-100 ${isPicked ? 'border-amber-300 ring-1 ring-amber-300/70 z-10' : 'border-violet-400/60'} ${leaving ? 'opacity-40' : ''}`
        }`}
        style={{ left: `${lane.pct(clip.start)}%`, width: `${lane.pct(end) - lane.pct(clip.start)}%` }}
      >
        {!ghost && (
          <>
            <VideoInsertFilmStrip file={clip.file} start={clip.start} end={end} from={from} lane={lane} view={view} />
            <span
              aria-hidden="true"
              title="Drag to trim the start"
              className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize touch-none hover:bg-amber-300/60"
              {...pointerHandlers(clip, 'start', lane)}
            />
            <button
              type="button"
              title={`${clip.file.name}${from > 0 ? ` · from ${from.toFixed(2)} s` : ''} · Drag to move, up or down to change track; drag an edge to trim`}
              className="relative flex-1 min-w-0 flex items-center gap-1.5 pl-2 pr-1 text-[11px] text-left cursor-grab active:cursor-grabbing touch-none select-none hover:bg-white/10"
              onClick={(e) => { if (e.detail === 0) onSeek(clip.start); }}
              {...pointerHandlers(clip, 'move', lane)}
            >
              <span className={`relative min-w-0 inline-flex items-center gap-1.5 ${view === 'name' ? '' : 'rounded bg-black/60 px-1 py-px'}`}>
                {linked && <Link2 className="shrink-0 w-3 h-3 text-violet-300" aria-label="Linked to its sound" />}
                <Film className="shrink-0 w-3.5 h-3.5" aria-hidden="true" />
                <span className="truncate">{clip.file.name}</span>
              </span>
            </button>
            <button
              type="button"
              title="Remove clip"
              aria-label={`Remove ${clip.file.name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => change(clips.filter((item) => item.id !== clip.id))}
              className="relative w-5 shrink-0 grid place-items-center bg-black/40 text-violet-100/80 hover:bg-violet-800/80 hover:text-white"
            >
              <X className="w-3 h-3" />
            </button>
            <span
              aria-hidden="true"
              title="Drag to trim the end"
              className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize touch-none hover:bg-amber-300/60"
              {...pointerHandlers(clip, 'end', lane)}
            />
          </>
        )}
      </div>
    );
  };

  // A clip being dragged stays drawn in its own lane (it holds the pointer); on another track,
  // or where it can't go, a dashed ghost shows where it would land.
  const dragFrom = draft ? clips.find((clip) => clip.id === draft.clip.id) : undefined;
  const sameLane = Boolean(draft && dragFrom && insertTrack(draft.clip) === insertTrack(dragFrom));
  const trackLane = (track: number): ExtraLane => {
    const isHidden = hidden.has(track);
    const onTrack = clips.filter((clip) => insertTrack(clip) === track);
    const empty = onTrack.length === 0;
    const ghostHere = draft && insertTrack(draft.clip) === track && (!draft.ok || !sameLane) ? draft.clip : null;
    // A drag above the top track is drawn on it, dashed, until it lands on its new track.
    const ghostAbove = draft && track === top && insertTrack(draft.clip) > top ? draft.clip : null;
    return {
      key: `video-track-${track}`,
      height: LANE_HEIGHT,
      fileDrop: 'video',
      videoTrack: track,
      head: (
        <>
          <span className="font-mono text-[10.5px] font-semibold text-violet-300">V{track}</span>
          <span className={`flex-1 truncate ${isHidden ? 'text-slate-600' : ''}`} title={`Video ${track}: covers the tracks under it`}>
            Video {track}
          </span>
          {track === top && track > 2 && empty && (
            <button
              type="button"
              aria-label={`Remove V${track}`}
              title={`Remove V${track}: it has no clips`}
              onClick={removeTopTrack}
              className="shrink-0 grid place-items-center w-6 h-6 rounded text-slate-500 hover:text-white hover:bg-slate-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-pressed={!isHidden}
            aria-label={isHidden ? `Show V${track}` : `Hide V${track}`}
            title={isHidden ? `V${track} is off: not shown, not in the MP4, off in Resolve. Click to turn it on` : `Turn V${track} off: hidden here, left out of the MP4, off in Resolve`}
            onClick={() => toggleHidden(track)}
            className={`shrink-0 grid place-items-center w-6 h-6 rounded hover:bg-slate-800 ${isHidden ? 'text-slate-600' : 'text-slate-300 hover:text-white'}`}
          >
            {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            disabled={importing || limit <= 0}
            aria-label={`Add video on V${track} at the playhead`}
            title={`Add video on V${track} at the playhead`}
            onClick={() => pick(track)}
            className="shrink-0 grid place-items-center w-6 h-6 rounded text-violet-300 hover:bg-slate-800 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </>
      ),
      render: (lane) => (
        <div data-insert-lane={track} className={`absolute inset-0 pointer-events-none ${isHidden ? 'opacity-35' : ''}`}>
          {onTrack.length === 0 && !ghostHere && !ghostAbove && (
            <span className="absolute inset-y-0 left-2 flex items-center text-[11px] text-slate-500">
              {track === 2 && clips.length === 0 ? 'Drop videos here, as many as you like' : 'Drop a video here'}
            </span>
          )}
          {onTrack.map((clip) =>
            draft?.clip.id === clip.id && draft.ok && sameLane ? renderClip(draft.clip, lane) : renderClip(clip, lane, false, draft?.clip.id === clip.id)
          )}
          {ghostHere && renderClip(ghostHere, lane, draft?.ok ? 'ok' : 'bad')}
          {ghostAbove && (
            <>
              {renderClip(ghostAbove, lane, 'ok')}
              <span className="absolute right-2 inset-y-0 flex items-center text-[11px] font-medium text-violet-200">New track V{top + 1}</span>
            </>
          )}
        </div>
      ),
    };
  };

  const lanes: ExtraLane[] = [];
  for (let track = top; track >= 2; track--) lanes.push(trackLane(track));

  const tools = (
    <>
      <input
        ref={picker}
        type="file"
        hidden
        accept="video/*,.mkv,.m4v,.mov,.mxf,.mts,.m2ts,.avi"
        multiple
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void importFiles(files, now(), pickFor.current);
        }}
      />
      <ToolButton label="Add video" hint="Puts videos at the playhead, on the first video track with room. Or drop files on any track." onClick={() => pick(undefined)} disabled={importing || limit <= 0}>
        <Clapperboard className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Add video track" hint={`Adds V${top + 1} on top. Dragging a clip above the top track makes one too.`} onClick={addTrack}>
        <LayersPlus className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Cut video at the playhead" hint="Cuts every video clip under the playhead in two, with its sound while Linked is on." onClick={cutAtPlayhead} disabled={clips.length === 0}>
        <Scissors className="w-4 h-4" />
      </ToolButton>
      <ToolButton
        label={linked ? 'Linked' : 'Not linked'}
        hint={linked ? "A clip's own sound moves, trims and cuts with it. Click to move pictures alone." : "Pictures move alone; their sound stays where it is. Click to link them again."}
        pressed={linked}
        onClick={() => setLinked(!linked)}
      >
        {linked ? <Link2 className="w-4 h-4" /> : <Unlink2 className="w-4 h-4" />}
      </ToolButton>
    </>
  );

  return { lanes, tools, importFiles, status: importing ? 'Reading video and audio…' : message };
};

/** The picture on top at the playhead: the highest shown track's clip, played from its in point. */
export const VideoInsertPicture: React.FC<{ clips: VideoInsert[]; limit: number; clock: ReviewClock; tracks?: VideoTracks | null }> = ({ clips, limit, clock, tracks }) => {
  const activeAt = (time: number) => insertAt(clips, time, limit, tracks);
  const [active, setActive] = useState(() => activeAt(clock.currentTime));
  const [media, setMedia] = useState<{ file: File; url: string } | null>(null);
  const latestTime = useRef(clock.currentTime);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (time) => {
    latestTime.current = time;
    setActive(activeAt(time));
  });
  useEffect(() => setActive(activeAt(clock.getLiveTime?.() ?? clock.currentTime)), [clips, limit, tracks, clock.currentTime, clock.getLiveTime]);
  const file = active?.file;
  useEffect(() => {
    if (!file) {
      setMedia(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setMedia({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!active || !media || media.file !== file) return null;
  const inPoint = insertFrom(active);
  const offset = (time: number) => Math.max(0, time - active.start) + inPoint;
  return (
    <ReviewPicture
      key={active.id}
      video={{ url: media.url, name: active.file.name }}
      {...clock}
      currentTime={offset(clock.isPlaying ? latestTime.current : clock.currentTime)}
      getLiveTime={clock.getLiveTime ? () => {
        const time = clock.getLiveTime?.();
        return time == null ? null : offset(time);
      } : undefined}
      className="absolute inset-0"
    />
  );
};

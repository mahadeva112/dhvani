import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Blend, Clapperboard, Eye, EyeOff, Film, LayersPlus, Link2, Lock, LockOpen, Plus, Scissors, Snowflake, Unlink2, X } from 'lucide-react';
import { loadTimelineAudio } from '../services/originalAudio';
import {
  DISSOLVE_SECONDS,
  clipAfter,
  clipBefore,
  freeVideoTrack,
  freezeAt,
  insertFrom,
  insertLayers,
  insertVideoInsertRipple,
  overwriteVideoInsert,
  insertLength,
  insertSpeed,
  insertTrack,
  layerAlpha,
  placeVideoInsert,
  rippleDeleteVideoInsert,
  rippleTrimVideoInsert,
  rollVideoInserts,
  setInsertSpeed,
  slideVideoInsert,
  slipVideoInsert,
  splitVideoInsert,
  topVideoTrack,
  trimVideoInsert,
  videoInsertEnd,
  type InsertLayer,
  type VideoInsert,
  type VideoTracks,
} from '../services/videoEdit';
import type { ChangeVideoInserts, VideoInsertAudio } from '../services/videoInsertAudio';
import type { ReviewClock } from './ReviewVideoPanel';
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
const ms = (t: number) => Math.round(t * 1000) / 1000;

/**
 * What a press on a clip does, from where it lands (no modal tools, as in a
 * DAW): the top half moves it (with Alt it slides between its neighbours), the
 * bottom half slips what it plays, an edge trims (at a cut it rolls; with
 * Shift it ripples), and the white corner handles set its fades.
 */
type DragMode = 'move' | 'start' | 'end' | 'slip' | 'fadeIn' | 'fadeOut';
interface Drag {
  id: string;
  mode: DragMode;
  x: number;
  y: number;
  start: number;
  moved: boolean;
  alt: boolean;
  shift: boolean;
}
/** The clips as a drag has them: `plain` is an ordinary move, drawn with a ghost where it would land. */
interface Draft {
  list: VideoInsert[];
  clip: VideoInsert;
  ok: boolean;
  plain: boolean;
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
  view: 'film' | 'ends' | 'name' = 'film',
  /** A clip was picked on its lane (the Clip page opens). */
  onPick?: (id: string) => void
) => {
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<number | undefined>(undefined);
  const importTask = useRef<AbortController | null>(null);
  const latest = useRef({ clips, onChange, limit });
  latest.current = { clips, onChange, limit };
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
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
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => () => importTask.current?.abort(), []);

  const top = topVideoTrack(clips, tracks);
  const hidden = new Set(tracks?.hidden ?? []);
  const locked = new Set(tracks?.locked ?? []);
  const isLocked = (clip: VideoInsert) => locked.has(insertTrack(clip));
  const trackName = (track: number) => tracks?.names?.[track]?.trim() || `Video ${track}`;
  const now = () => clock.getLiveTime?.() ?? clock.currentTime;
  const change = (next: VideoInsert[], extra?: { splitFrom?: Record<string, string> }, audio?: VideoInsertAudio[]) =>
    onChange(next, limit, audio, { linked, ...extra });
  const pick = (id: string) => {
    setPicked(id);
    onPick?.(id);
  };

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
        pick(next[next.length - 1].id);
        onSeek(next[current.clips.length].start);
      }
      setMessage([...notes, ...errors].join(' '));
    } finally {
      importTask.current = null;
      if (!task.signal.aborted) setImporting(false);
    }
  };

  /**
   * From the Source viewer: the part `from`–`to` of a file at the playhead.
   * Insert pushes later clips on the track along, Overwrite covers what is
   * there, Place on top goes on the first track with room. The track is the
   * picked clip's, else V2.
   */
  const placeFromSource = async (file: File, from: number, to: number, mode: 'insert' | 'overwrite' | 'top') => {
    if (importTask.current) return;
    const task = new AbortController();
    importTask.current = task;
    setImporting(true);
    setMessage('');
    try {
      const duration = await readDuration(file, task.signal);
      if (task.signal.aborted) return;
      if (!(duration > 0)) {
        setMessage(`${file.name} cannot play here. Try an H.264 MP4 or WebM.`);
        return;
      }
      const at = ms(now());
      const inPoint = Math.max(0, Math.min(from, duration - 0.1));
      const length = Math.max(0.1, Math.min(to, duration) - inPoint);
      const { clips: current, limit: end } = latest.current;
      const chosen = current.find((c) => c.id === picked);
      let track = chosen ? insertTrack(chosen) : 2;
      if (locked.has(track) && mode !== 'top') {
        setMessage(`V${track} is locked: unlock it, or use Place on top.`);
        return;
      }
      const fresh: VideoInsert = { id: crypto.randomUUID(), file, duration, start: at, from: ms(inPoint), length: ms(length), track };
      if (!(videoInsertEnd(fresh, end) > fresh.start)) {
        setMessage('No room: the playhead is at the end of the video.');
        return;
      }
      let list: VideoInsert[];
      let splitFrom: Record<string, string> = {};
      if (mode === 'top') {
        const busy = (t: number) => locked.has(t) || !placeVideoInsert({ ...fresh, track: t }, at, current, end, t);
        track = freeVideoTrack(fresh, current, end, 2);
        while (busy(track) && track < 64) track++;
        list = [...current, { ...fresh, track }];
      } else {
        const made = (mode === 'insert' ? insertVideoInsertRipple : overwriteVideoInsert)(fresh, current, end, () => crypto.randomUUID());
        list = made.list;
        splitFrom = made.splitFrom;
      }
      let audio: VideoInsertAudio[] = [];
      try {
        const extracted = await loadTimelineAudio(file, Math.min(duration, MAX_SOUND_SECONDS), task.signal);
        if (extracted) {
          const { buffer, blob } = extracted;
          audio = [{ buffer, record: { id: fresh.id, name: file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels } }];
        }
      } catch (err) {
        if (task.signal.aborted) return;
        console.warn(`Could not read the audio of ${file.name}:`, err);
      }
      if (task.signal.aborted) return;
      latest.current.onChange(list, latest.current.limit, audio, { linked: true, splitFrom });
      pick(fresh.id);
    } finally {
      importTask.current = null;
      if (!task.signal.aborted) setImporting(false);
    }
  };

  /** Cuts every clip under the playhead on a shown, unlocked track, with its sound when Linked is on. */
  const cutAtPlayhead = () => {
    const at = now();
    const splitFrom: Record<string, string> = {};
    const next = clips.flatMap((clip) => {
      if (hidden.has(insertTrack(clip)) || isLocked(clip)) return [clip];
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

  /** The picked clip when the playhead is on it, else the top clip under the playhead (unlocked, shown). */
  const clipUnderPlayhead = (): VideoInsert | undefined => {
    const at = now();
    const on = (c: VideoInsert) => at >= c.start && at < videoInsertEnd(c, limit) && !isLocked(c) && !hidden.has(insertTrack(c));
    const chosen = clips.find((c) => c.id === picked);
    if (chosen && on(chosen)) return chosen;
    return [...clips].filter(on).sort((a, b) => insertTrack(b) - insertTrack(a))[0];
  };

  const updateClip = (clip: VideoInsert) => {
    if (isLocked(clip)) return;
    change(clips.map((c) => (c.id === clip.id ? clip : c)));
  };

  const setSpeed = (id: string, speed: number) => {
    const clip = clips.find((c) => c.id === id);
    if (!clip || clip.freeze || isLocked(clip)) return;
    const next = setInsertSpeed(clip, speed, clips, limit);
    const wanted = (insertLength(clip) * insertSpeed(clip)) / Math.max(0.01, speed);
    setMessage(insertLength(next) < wanted - 0.05 ? `${clip.file.name} stops at the next clip on V${insertTrack(clip)}: trim or move that to see the rest.` : '');
    change(clips.map((c) => (c.id === id ? next : c)));
  };

  /** Shift + R: a 2 s still of the frame at the playhead, the rest of the clip after it. */
  const freezeAtPlayhead = () => {
    const clip = clipUnderPlayhead();
    if (!clip || clip.freeze) {
      setMessage('Put the playhead on a video clip on V2 or above to freeze its frame.');
      return;
    }
    const ids: [string, string] = [crypto.randomUUID(), crypto.randomUUID()];
    const next = freezeAt(clip, now(), clips, limit, ids);
    if (!next) return;
    setMessage('');
    change(next, linked ? { splitFrom: { [ids[1]]: clip.id } } : undefined);
    pick(ids[0]);
  };

  /** Ctrl + T: a cross dissolve at the cut nearest the playhead (or into the picked clip). */
  const dissolveAtPlayhead = () => {
    const at = now();
    const cuts = clips.filter((c) => !isLocked(c) && !hidden.has(insertTrack(c)) && clipBefore(c, clips, limit));
    const chosen = cuts.find((c) => c.id === picked) ?? [...cuts].sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0];
    if (!chosen || (chosen.id !== picked && Math.abs(chosen.start - at) > 1)) {
      setMessage('A cross dissolve goes where two clips touch on a track: put the playhead on that cut.');
      return;
    }
    setMessage('');
    change(clips.map((c) => (c.id === chosen.id ? { ...c, dissolve: c.dissolve ? undefined : DISSOLVE_SECONDS } : c)));
    pick(chosen.id);
  };

  /** Delete (Shift: ripple delete) the picked clip. */
  const deletePicked = (ripple: boolean) => {
    const clip = clips.find((c) => c.id === picked);
    if (!clip || isLocked(clip)) return false;
    change(ripple ? rippleDeleteVideoInsert(clip, clips, limit) : clips.filter((c) => c.id !== clip.id));
    setPicked(null);
    return true;
  };

  /** ↑ / ↓: the playhead to the previous or next video cut. */
  const cutTimes = () => [...new Set(clips.flatMap((c) => [c.start, videoInsertEnd(c, limit)]))].sort((a, b) => a - b);
  const stepCut = (dir: 1 | -1) => {
    const at = now();
    const times = cutTimes();
    const to = dir > 0 ? times.find((t) => t > at + 0.01) : [...times].reverse().find((t) => t < at - 0.01);
    if (to !== undefined) onSeek(to);
    return to !== undefined;
  };

  const setTracks = (patch: Partial<VideoTracks>) => onTracksChange({ ...tracks, ...patch });
  const addTrack = () => setTracks({ count: top });
  const removeTopTrack = () => {
    if (top <= 2 || clips.some((clip) => insertTrack(clip) === top)) return;
    setTracks({ count: top - 2, hidden: (tracks?.hidden ?? []).filter((t) => t !== top), locked: (tracks?.locked ?? []).filter((t) => t !== top) });
  };
  const toggleIn = (key: 'hidden' | 'locked', track: number) => {
    const set = new Set(tracks?.[key] ?? []);
    if (set.has(track)) set.delete(track);
    else set.add(track);
    setTracks({ [key]: set.size > 0 ? [...set].sort((a, b) => a - b) : undefined });
  };
  const rename = (track: number, name: string | null) => {
    setRenaming(null);
    if (name === null) return;
    const names = { ...(tracks?.names ?? {}) };
    const clean = name.trim();
    if (!clean || clean === `Video ${track}`) delete names[track];
    else names[track] = clean.slice(0, 40);
    setTracks({ names: Object.keys(names).length > 0 ? names : undefined });
  };
  const choose = (track?: number) => {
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

  /** Where the drag puts the clips: measured from the clips as saved, not as the drag last drew them. */
  const dragged = (drawn: VideoInsert, from: Drag, e: React.PointerEvent, lane: LaneClock): Draft => {
    const clip = clips.find((item) => item.id === drawn.id) ?? drawn;
    const dt = lane.timeAt(e.clientX) - lane.timeAt(from.x);
    const swap = (c: VideoInsert): Draft => ({ list: clips.map((o) => (o.id === c.id ? c : o)), clip: c, ok: true, plain: false });
    const of = (list: VideoInsert[]): Draft => ({ list, clip: list.find((o) => o.id === clip.id) ?? clip, ok: true, plain: false });
    const end = videoInsertEnd(clip, limit);
    const length = end - clip.start;
    switch (from.mode) {
      case 'move': {
        if (from.alt) return of(slideVideoInsert(clip, dt, clips, limit));
        let start = Math.max(0, from.start + dt);
        const stop = start + length;
        const snappedStart = snap(start, lane, clip.id, e.clientX);
        const snappedEnd = snap(stop, lane, clip.id, e.clientX);
        if (snappedStart !== start) start = snappedStart;
        else if (snappedEnd !== stop) start = Math.max(0, start + snappedEnd - stop);
        const track = trackAtY(e.clientY);
        const placed = locked.has(track) ? null : placeVideoInsert(clip, start, clips, limit, track);
        return placed
          ? { list: clips.map((o) => (o.id === clip.id ? placed : o)), clip: placed, ok: true, plain: true }
          : { list: clips, clip: { ...clip, start: ms(start), track }, ok: false, plain: true };
      }
      case 'slip':
        return swap(slipVideoInsert(clip, dt));
      case 'fadeIn': {
        const v = Math.min(length, Math.max(0, lane.timeAt(e.clientX) - clip.start));
        return swap({ ...clip, fadeIn: v > 0.02 ? ms(v) : undefined });
      }
      case 'fadeOut': {
        const v = Math.min(length, Math.max(0, end - lane.timeAt(e.clientX)));
        return swap({ ...clip, fadeOut: v > 0.02 ? ms(v) : undefined });
      }
      default: {
        const edge = from.mode;
        const edgeAt = edge === 'start' ? clip.start : clip.start + insertLength(clip);
        const to = snap(edgeAt + dt, lane, clip.id, e.clientX);
        const d = to - edgeAt;
        if (from.shift) return of(rippleTrimVideoInsert(clip, edge, d, clips));
        const neighbour = edge === 'end' ? clipAfter(clip, clips, limit) : clipBefore(clip, clips, limit);
        if (neighbour) return of(edge === 'end' ? rollVideoInserts(clip, neighbour, d, clips) : rollVideoInserts(neighbour, clip, d, clips));
        return swap(trimVideoInsert(clip, edge, to, clips, limit));
      }
    }
  };

  const pointerHandlers = (clip: VideoInsert, mode: DragMode, lane: LaneClock) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      pick(clip.id);
      if (isLocked(clip)) {
        setMessage(`V${insertTrack(clip)} is locked: unlock it to change its clips.`);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: clip.id, mode, x: e.clientX, y: e.clientY, start: clip.start, moved: false, alt: e.altKey, shift: e.shiftKey };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (from?.id !== clip.id || from.mode !== mode) return;
      if (!from.moved && Math.abs(e.clientX - from.x) < 3 && Math.abs(e.clientY - from.y) < 6) return;
      from.moved = true;
      setDraft(dragged(clip, from, e, lane));
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      drag.current = null;
      setDraft(null);
      if (from?.id !== clip.id || from.mode !== mode) return;
      if (!from.moved) {
        if (mode === 'move' || mode === 'slip') onSeek(clip.start);
        return;
      }
      const result = dragged(clip, from, e, lane);
      if (!result.ok) {
        setMessage(
          locked.has(insertTrack(result.clip))
            ? `V${insertTrack(result.clip)} is locked.`
            : `V${insertTrack(result.clip)} has another clip there: drop it on an open spot or another track.`
        );
        return;
      }
      setMessage('');
      change(result.list);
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
    const speed = insertSpeed(clip);
    const length = end - clip.start;
    const lock = isLocked(clip);
    const fadeIn = Math.min(length, clip.fadeIn ?? 0);
    const fadeOut = Math.min(length, clip.fadeOut ?? 0);
    const share = (s: number) => `${Math.min(100, Math.max(0, (s / length) * 100))}%`;
    return (
      <div
        key={ghost ? `ghost-${clip.id}` : clip.id}
        className={`group absolute top-1 bottom-1 min-w-1 flex rounded overflow-visible pointer-events-auto ${
          ghost
            ? `border border-dashed ${ghost === 'ok' ? 'border-violet-300 bg-violet-500/25' : 'border-rose-400 bg-rose-500/20'} pointer-events-none`
            : `border bg-violet-950 text-violet-100 ${isPicked ? 'border-amber-300 ring-1 ring-amber-300/70 z-10' : 'border-violet-400/60'} ${leaving ? 'opacity-40' : ''}`
        }`}
        style={{ left: `${lane.pct(clip.start)}%`, width: `${lane.pct(end) - lane.pct(clip.start)}%` }}
      >
        {!ghost && (
          <>
            <div className="absolute inset-0 rounded overflow-hidden pointer-events-none">
              <VideoInsertFilmStrip file={clip.file} start={clip.start} end={end} from={from} lane={lane} view={view} />
              {clip.freeze && (
                <span className="absolute inset-0" style={{ background: 'repeating-linear-gradient(90deg, rgba(56,189,248,.38) 0 2px, transparent 2px 6px)' }} />
              )}
              {fadeIn > 0 && (
                <svg className="absolute inset-y-0 left-0 h-full" style={{ width: share(fadeIn) }} viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">
                  <polygon points="0,10 10,0 0,0" fill="rgba(0,0,0,.55)" />
                  <line x1="0" y1="10" x2="10" y2="0" stroke="#fff" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                </svg>
              )}
              {fadeOut > 0 && (
                <svg className="absolute inset-y-0 right-0 h-full" style={{ width: share(fadeOut) }} viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">
                  <polygon points="0,0 10,0 10,10" fill="rgba(0,0,0,.55)" />
                  <line x1="0" y1="0" x2="10" y2="10" stroke="#fff" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                </svg>
              )}
            </div>
            {!lock && (
              <span
                aria-hidden="true"
                title="Drag to trim the start · at a cut it rolls the cut · Shift + drag ripples the clips after it"
                className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize touch-none hover:bg-amber-300/60"
                {...pointerHandlers(clip, 'start', lane)}
              />
            )}
            <button
              type="button"
              title={`${clip.file.name}${from > 0 ? ` · from ${from.toFixed(2)} s` : ''}${speed !== 1 ? ` · ${Math.round(speed * 100)} %` : ''}${lock ? ' · on a locked track' : ' · Drag to move (Alt: slide between its neighbours), up or down to change track; the lower half slips; edges trim'}`}
              className="relative flex-1 min-w-0 flex items-start gap-1.5 pl-2 pr-1 pt-[3px] text-[11px] text-left cursor-grab active:cursor-grabbing touch-none select-none hover:bg-white/10"
              onClick={(e) => {
                if (e.detail === 0) onSeek(clip.start);
              }}
              {...pointerHandlers(clip, 'move', lane)}
            >
              <span className={`relative min-w-0 inline-flex items-center gap-1.5 ${view === 'name' ? '' : 'rounded bg-black/60 px-1 py-px'}`}>
                {linked && !clip.freeze && <Link2 className="shrink-0 w-3 h-3 text-violet-300" aria-label="Linked to its sound" />}
                {clip.freeze ? <Snowflake className="shrink-0 w-3.5 h-3.5 text-sky-300" aria-label="Freeze frame" /> : <Film className="shrink-0 w-3.5 h-3.5" aria-hidden="true" />}
                <span className="truncate">{clip.file.name}</span>
              </span>
              {speed !== 1 && (
                <span className="relative ml-auto shrink-0 rounded px-1 text-[9.5px] font-bold leading-[14px] bg-amber-500 text-[#1a1300]" title={`Plays at ${Math.round(speed * 100)} %`}>
                  {Math.round(speed * 100)}%
                </span>
              )}
            </button>
            {!lock && (
              // The lower half slips: the clip stays put, what it plays moves.
              <span
                aria-hidden="true"
                title="Drag to slip: the clip stays put and plays an earlier or later part of its file"
                className="absolute left-1.5 right-6 bottom-0 h-[42%] z-[5] cursor-col-resize touch-none hover:bg-violet-300/10"
                {...pointerHandlers(clip, 'slip', lane)}
              />
            )}
            {!lock && (
              <button
                type="button"
                title="Remove clip (Delete · Shift + Delete closes the gap)"
                aria-label={`Remove ${clip.file.name}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => change(clips.filter((item) => item.id !== clip.id))}
                className="relative w-5 shrink-0 grid place-items-center bg-black/40 text-violet-100/80 hover:bg-violet-800/80 hover:text-white rounded-r"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            {!lock && (
              <span
                aria-hidden="true"
                title="Drag to trim the end · at a cut it rolls the cut · Shift + drag ripples the clips after it"
                className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize touch-none hover:bg-amber-300/60"
                {...pointerHandlers(clip, 'end', lane)}
              />
            )}
            {!lock &&
              (['fadeIn', 'fadeOut'] as const).map((mode) => (
                <span
                  key={mode}
                  aria-hidden="true"
                  title={mode === 'fadeIn' ? 'Drag to fade in' : 'Drag to fade out'}
                  className={`absolute -top-[5px] z-20 w-[9px] h-[9px] -ml-[4.5px] rounded-[2px] bg-white border-[1.5px] border-violet-500 cursor-ew-resize touch-none ${
                    isPicked || (mode === 'fadeIn' ? fadeIn : fadeOut) > 0 ? '' : 'opacity-0 group-hover:opacity-100'
                  }`}
                  style={{ left: mode === 'fadeIn' ? share(fadeIn) : `calc(100% - ${share(fadeOut)})` }}
                  {...pointerHandlers(clip, mode, lane)}
                />
              ))}
          </>
        )}
      </div>
    );
  };

  // A plain move keeps the clip drawn in its own lane (it holds the pointer); on another track,
  // or where it can't go, a dashed ghost shows where it would land. Other drags redraw the clips they change.
  const drawn = draft && !draft.plain ? draft.list : clips;
  const moving = draft?.plain ? draft : null;
  const dragFrom = moving ? clips.find((clip) => clip.id === moving.clip.id) : undefined;
  const sameLane = Boolean(moving && dragFrom && insertTrack(moving.clip) === insertTrack(dragFrom));
  const trackLane = (track: number): ExtraLane => {
    const isHidden = hidden.has(track);
    const isLockedTrack = locked.has(track);
    const onTrack = drawn.filter((clip) => insertTrack(clip) === track);
    const empty = clips.every((clip) => insertTrack(clip) !== track);
    const ghostHere = moving && insertTrack(moving.clip) === track && (!moving.ok || !sameLane) ? moving.clip : null;
    // A drag above the top track is drawn on it, dashed, until it lands on its new track.
    const ghostAbove = moving && track === top && insertTrack(moving.clip) > top ? moving.clip : null;
    const name = trackName(track);
    return {
      key: `video-track-${track}`,
      height: LANE_HEIGHT,
      fileDrop: 'video',
      videoTrack: track,
      head: (
        <>
          <span className="font-mono text-[10.5px] font-semibold text-violet-300">V{track}</span>
          {renaming === track ? (
            <input
              autoFocus
              defaultValue={name}
              aria-label={`Name of V${track}`}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') rename(track, e.currentTarget.value);
                else if (e.key === 'Escape') rename(track, null);
              }}
              onBlur={(e) => rename(track, e.currentTarget.value)}
              className="flex-1 min-w-0 h-6 px-1.5 rounded bg-[#0b0c0e] border border-violet-400/60 text-[11.5px] text-white outline-none"
            />
          ) : (
            <span
              className={`flex-1 truncate ${isHidden ? 'text-slate-600' : ''}`}
              title={`${name}: covers the tracks under it · double-click to rename`}
              onDoubleClick={() => setRenaming(track)}
            >
              {name}
            </span>
          )}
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
            aria-pressed={isLockedTrack}
            aria-label={isLockedTrack ? `Unlock V${track}` : `Lock V${track}`}
            title={isLockedTrack ? `V${track} is locked: nothing on it moves, trims or cuts. Click to unlock` : `Lock V${track}: nothing on it moves, trims or cuts`}
            onClick={() => toggleIn('locked', track)}
            className={`shrink-0 grid place-items-center w-6 h-6 rounded hover:bg-slate-800 ${isLockedTrack ? 'text-amber-300' : 'text-slate-500 hover:text-white'}`}
          >
            {isLockedTrack ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            aria-pressed={!isHidden}
            aria-label={isHidden ? `Show V${track}` : `Hide V${track}`}
            title={isHidden ? `V${track} is off: not shown, not in the MP4, off in Resolve. Click to turn it on` : `Turn V${track} off: hidden here, left out of the MP4, off in Resolve`}
            onClick={() => toggleIn('hidden', track)}
            className={`shrink-0 grid place-items-center w-6 h-6 rounded hover:bg-slate-800 ${isHidden ? 'text-slate-600' : 'text-slate-300 hover:text-white'}`}
          >
            {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            disabled={importing || limit <= 0 || isLockedTrack}
            aria-label={`Add video on V${track} at the playhead`}
            title={`Add video on V${track} at the playhead`}
            onClick={() => choose(track)}
            className="shrink-0 grid place-items-center w-6 h-6 rounded text-violet-300 hover:bg-slate-800 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </>
      ),
      render: (lane) => (
        <div
          data-insert-lane={track}
          className={`absolute inset-0 pointer-events-none ${isHidden ? 'opacity-35' : ''}`}
          style={isLockedTrack ? { background: 'repeating-linear-gradient(135deg, rgba(251,191,36,.06) 0 6px, transparent 6px 12px)' } : undefined}
        >
          {onTrack.length === 0 && !ghostHere && !ghostAbove && (
            <span className="absolute inset-y-0 left-2 flex items-center text-[11px] text-slate-500">
              {track === 2 && clips.length === 0 ? 'Drop videos here, as many as you like' : 'Drop a video here'}
            </span>
          )}
          {onTrack.map((clip) =>
            moving?.clip.id === clip.id && moving.ok && sameLane ? renderClip(moving.clip, lane) : renderClip(clip, lane, false, moving?.clip.id === clip.id)
          )}
          {/* Cross dissolves, over the cut they cross */}
          {onTrack.map((clip) => {
            const d = clip.dissolve ?? 0;
            if (!(d > 0) || !clipBefore(clip, onTrack, limit) || !lane.onScreen(clip.start - d / 2, clip.start + d / 2)) return null;
            return (
              <button
                key={`x-${clip.id}`}
                type="button"
                title={`Cross dissolve, ${d.toFixed(2)} s: click to set it on the Clip page · Ctrl + T at the cut removes it`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => pick(clip.id)}
                className="absolute top-1.5 bottom-1.5 z-20 rounded border border-white/80 pointer-events-auto grid place-items-center text-[9.5px] font-bold text-white cursor-default"
                style={{
                  left: `${lane.pct(clip.start - d / 2)}%`,
                  width: `${lane.pct(clip.start + d / 2) - lane.pct(clip.start - d / 2)}%`,
                  background: 'repeating-linear-gradient(135deg, rgba(255,255,255,.3) 0 4px, rgba(255,255,255,.12) 4px 8px)',
                  textShadow: '0 1px 2px #000',
                }}
              >
                <Blend className="w-3 h-3" />
              </button>
            );
          })}
          {ghostHere && renderClip(ghostHere, lane, moving?.ok ? 'ok' : 'bad')}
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
      <ToolButton label="Add video" hint="Puts videos at the playhead, on the first video track with room. Or drop files on any track." onClick={() => choose(undefined)} disabled={importing || limit <= 0}>
        <Clapperboard className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Add video track" hint={`Adds V${top + 1} on top. Dragging a clip above the top track makes one too.`} onClick={addTrack}>
        <LayersPlus className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Cut video at the playhead" shortcut="Ctrl B" hint="Cuts every video clip under the playhead in two, with its sound while Linked is on." onClick={cutAtPlayhead} disabled={clips.length === 0}>
        <Scissors className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Cross dissolve" shortcut="Ctrl T" hint="Adds a 1 s cross dissolve where two clips touch, at the playhead (or into the picked clip); again removes it." onClick={dissolveAtPlayhead} disabled={clips.length < 2}>
        <Blend className="w-4 h-4" />
      </ToolButton>
      <ToolButton label="Freeze frame" shortcut="Shift R" hint="Holds the frame at the playhead for 2 s; the rest of the clip moves later." onClick={freezeAtPlayhead} disabled={clips.length === 0}>
        <Snowflake className="w-4 h-4" />
      </ToolButton>
      <ToolButton
        label={linked ? 'Linked' : 'Not linked'}
        hint={linked ? "A clip's own sound moves, trims and cuts with it. Click to move pictures alone." : 'Pictures move alone; their sound stays where it is. Click to link them again.'}
        pressed={linked}
        onClick={() => setLinked(!linked)}
      >
        {linked ? <Link2 className="w-4 h-4" /> : <Unlink2 className="w-4 h-4" />}
      </ToolButton>
    </>
  );

  return {
    lanes,
    tools,
    importFiles,
    placeFromSource,
    status: importing ? 'Reading video and audio…' : message,
    picked: clips.find((c) => c.id === picked) ?? null,
    pick,
    updateClip,
    setSpeed,
    freezeAtPlayhead,
    dissolveAtPlayhead,
    cutAtPlayhead,
    deletePicked,
    stepCut,
  };
};

/** A file's object URL for as long as it is shown. */
const useObjectUrl = (file: File) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
};

/** One clip's picture over the frame: fitted, cropped, zoomed, turned, moved, and faded as the clock goes. */
const ClipLayer: React.FC<{ layer: InsertLayer; clock: ReviewClock }> = ({ layer, clock }) => {
  const url = useObjectUrl(layer.file);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const lastSeek = useRef(0);
  const follow = (t: number) => {
    const b = box.current;
    const v = video.current;
    if (!b || !v) return;
    const alpha = layerAlpha(layer, t);
    b.style.opacity = String(alpha);
    b.style.visibility = alpha > 0 ? 'visible' : 'hidden';
    if (v.readyState < 1 || v.seeking) return;
    const inside = t >= layer.start && t < layer.end;
    const duration = v.duration || 0;
    const raw = layer.freeze ? layer.from : layer.from + Math.max(0, t - layer.start) * layer.speed;
    // Past its file's end (a dissolve's tail) it holds the last frame.
    const target = Math.max(0, Math.min(raw, duration > 0 ? duration - 0.04 : raw));
    const playing = clock.isPlaying && inside && !layer.freeze && raw < duration - 0.05;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    const tolerance = playing ? 0.2 : 1 / 60;
    if (Math.abs(v.currentTime - target) <= tolerance) return;
    if (playing && performance.now() - lastSeek.current < 500) return;
    lastSeek.current = performance.now();
    v.currentTime = target;
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, follow);
  // A change of fades, opacity or timing while paused shows at once.
  useEffect(() => follow(clock.getLiveTime?.() ?? clock.currentTime));
  useEffect(() => {
    if (video.current) video.current.playbackRate = Math.min(16, Math.max(0.0625, clock.playbackRate * layer.speed));
  }, [clock.playbackRate, layer.speed, url]);
  if (!url) return null;
  const { zoom, x, y, rotation } = layer.transform;
  const c = layer.crop;
  return (
    <div ref={box} className="absolute inset-0 grid place-items-center pointer-events-none" style={{ visibility: 'hidden' }}>
      <video
        ref={video}
        src={url}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.muted = true;
          if (v.videoWidth) setSize({ w: v.videoWidth, h: v.videoHeight });
          follow(clock.getLiveTime?.() ?? clock.currentTime);
        }}
        onSeeked={() => follow(clock.getLiveTime?.() ?? clock.currentTime)}
        className="block max-w-none"
        style={{
          width: size ? `min(100cqw, ${(size.w / size.h) * 100}cqh)` : '100cqw',
          aspectRatio: size ? `${size.w} / ${size.h}` : undefined,
          objectFit: 'fill',
          clipPath: c.left || c.right || c.top || c.bottom ? `inset(${c.top * 100}% ${c.right * 100}% ${c.bottom * 100}% ${c.left * 100}%)` : undefined,
          transform: zoom !== 1 || x || y || rotation ? `translate(${x * 100}cqw, ${y * 100}cqh) rotate(${rotation}deg) scale(${zoom})` : undefined,
        }}
      />
    </div>
  );
};

/** How far ahead (and behind) of the playhead a clip's picture is made ready, seconds. */
const MOUNT_AHEAD = 2;

/**
 * The clips over the source picture, as the MP4 draws them: every shown clip
 * near the playhead in a layer of its own, bottom track first, so a smaller,
 * see-through or fading clip shows the ones under it.
 */
export const VideoInsertPicture: React.FC<{ clips: VideoInsert[]; limit: number; clock: ReviewClock; tracks?: VideoTracks | null }> = ({ clips, limit, clock, tracks }) => {
  const layers = useMemo(() => insertLayers(clips, limit, tracks), [clips, limit, tracks]);
  const near = (t: number) =>
    layers
      .filter((l) => l.end > t - 0.5 && l.start < t + MOUNT_AHEAD)
      .map((l) => l.id)
      .join(',');
  const [mounted, setMounted] = useState(() => near(clock.currentTime));
  const last = useRef(mounted);
  const update = (t: number) => {
    const ids = near(t);
    if (ids === last.current) return;
    last.current = ids;
    setMounted(ids);
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, update);
  useEffect(() => update(clock.getLiveTime?.() ?? clock.currentTime));
  const shown = new Set(mounted.split(',').filter(Boolean));
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none [container-type:size]">
      {layers.filter((l) => shown.has(l.id)).map((l) => (
        <ClipLayer key={l.id} layer={l} clock={clock} />
      ))}
    </div>
  );
};

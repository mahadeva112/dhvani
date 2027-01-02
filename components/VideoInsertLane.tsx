import { ClipboardCopy, Contrast, Crosshair, FolderOpen, Images, Layers2, Rewind, SquareSplitHorizontal, Undo2, Zap } from 'lucide-react';
import { makeReversed } from '../services/videoAnalyse';
import { droppedSpan } from '../services/timelineMedia';
import { maskCss } from '../services/clipMask';
import { timecodeFps } from '../services/timecode';
import { FadeNote } from './V1Fades';
import { KeyHint } from './KeysWindow';
import { onV1, ownStretches, type Span, type V1Change } from '../services/v1Clips';
import { MEDIA_DRAG_TYPE, VIDEO_ACCEPT, draggedMedia } from '../services/timelineMedia';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fillLabel, fillSpot, fitClip, fitSpeed, replaceClip } from '../services/clipFill';
import { addTakes, dropTake, keepTake, playTake, takesOf, type ClipTake } from '../services/clipTakes';
import { TakesUnderClip, type TakesHost } from './ClipTakes';
import { isHeavy, renderState } from '../services/rendered';
import type { PlaceMode } from './SourceViewer';
import { nearestMark, rippleDeleteClips, swapClips, type SnapMark } from '../services/clipEdit';
import { ArrowLeftRight, ArrowLeftToLine, ArrowRightToLine, Droplets, Layers, Image as ImageIcon, ArrowDown, ArrowUp, ArrowUpToLine, Blend, ChevronDown, ChevronUp, ClipboardX, Copy, Eye, EyeOff, Film, FileVideo, Gauge, ImagePlus, Languages, Link2, Lock, LockOpen, Plus, Scissors, Snowflake, Trash2, Unlink2, X } from 'lucide-react';
import { useGenerateBoxes, type DirectorSource, type GenerateBox, type RegenerateHost } from './GenerateBoxes';
import type { TextItem } from '../services/textOverlay';
import { boxLook } from '../services/visualDirector';
import { loadTimelineAudio } from '../services/originalAudio';
import { ClipFxSvg, fxFilter, hasFx } from './ClipFxSvg';
import { PersonGrade } from './PersonGrade';
import { VideoEffects, type EffectSpan, type VideoEffectsHandle } from './VideoEffects';
import { heldFrame } from '../services/joinStills';
import { layUnder, type Join } from '../services/joins';
import { makeCanvas } from '../services/comp/canvas';
import { rampSource, rampSpeedAt, rampSteps } from '../server/lib/clipFx.js';
import {
  isTilted,
  tiltCss,
  DISSOLVE_SECONDS,
  clipAfter,
  clipBefore,
  freeVideoTrack,
  videoTimelineEnd,
  freezeAt,
  insertFileTime,
  insertFrom,
  insertLayers,
  insertVideoInsertRipple,
  overwriteVideoInsert,
  insertLength,
  insertSpeed,
  insertTrack,
  layerAlpha,
  hasKeys,
  transformAt,
  TRANSFORM_KEYS,
  CROP_KEYS,
  cropAt,
  BLEND_CSS,
  DEFAULT_BLUR_BOX,
  blurSigma,
  blurBox as blurBoxOf,
  withKey,
  isImageFile,
  stillClip,
  STILL_FILE_SECONDS,
  STILL_SECONDS,
  cleanKeys,
  easeAt,
  keyBase,
  keyTimes,
  moveKeyTime,
  withEase,
  type KeyEase,
  layerDip,
  dipCss,
  revealCss,
  transitionKind,
  withTransition,
  withJoin,
  type TransitionKind,
  pasteVideoInserts,
  placeVideoInsert,
  shiftVideoInserts,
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
  videoInsertRoomAt,
  type InsertLayer,
  type VideoGenerations,
  type VideoInsert,
  type VideoTracks, joinVideoInserts, mediaKey, turnedClip } from '../services/videoEdit';
import type { ChangeVideoInserts, VideoInsertAudio, VideoInsertChange } from '../services/videoInsertAudio';
import type { ReviewClock } from './ReviewVideoPanel';
import { VideoInsertFilmStrip } from './VideoInsertFilmStrip';
import { ToolButton, type ExtraLane, type LaneClock } from './SyncEditTimeline';
import { ROLL_CURSOR, TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';
import { TrimIcon } from './icons/railIcons';
import { EdgeLight, TrimReach, TrimTip, useEdgePick, type TrimTold } from './TrimMarks';
import { litSide, pickEdge, type EdgePick } from '../services/edgePick';
import { useLiveFrame } from './useLiveTime';
import { KeyEaseMenu } from './KeyedRange';
import { blurBoxFile, solidFile } from '../services/stillFiles';
import { clockStalled, createFollowState, followClock, seekLanded } from '../services/videoFollow';
import { noteVideo, videoErrorText } from '../services/videoWatch';
import { getKeptCopy } from '../services/storageService';
import { useOpenAgain } from './useOpenAgain';
import { useLightCopy } from './useLightCopy';
import { makeSequence, picturesApart } from '../services/pictureSequence';
import { playFile } from '../services/playFile';
import { cannotPlay, makingCopy, readPlayable } from '../services/readPlayable';
import { lightCopies } from '../services/lightCopiesApp';
import { revive } from '../services/mediaRevive';
import { useVideoWatch } from './useVideoWatch';
import { useFrameCanvas } from './useFrameCanvas';
import { GradeContext, type GradeNow } from './GradePicture';
import { gradeGl } from '../services/gradeGl';
import { ownPassOf, placeIn } from '../services/gradePreview';

const pageDuration = (file: Blob, signal: AbortSignal) =>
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
/** A video's length, 0 when it cannot be edited here. One the page cannot show gets its light copy first (services/playFile.ts). */
export const readDuration = async (file: File, signal: AbortSignal, onShare?: (share: number) => void) =>
  (await readPlayable(file, async (from) => (await pageDuration(from, signal)) || null, { signal, onShare }).catch((err) => {
    console.warn(`No light copy of ${file.name}:`, err);
    return null;
  })) ?? 0;

export const readInsertAudio = async ({ id, file, duration }: VideoInsert, signal: AbortSignal): Promise<VideoInsertAudio | null> => {
  const extracted = await loadTimelineAudio(file, duration, signal);
  if (!extracted) return null;
  const { buffer, blob } = extracted;
  return { buffer, record: { id, name: file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels } };
};
const LINKED_KEY = 'dhvani.videoEdit.linked';
/** A video track's own height (px), as thin as Resolve's; drag its bottom edge for more. */
const LANE_HEIGHT = 26;
/** How near, in pixels, an edge comes before it snaps to the playhead or another clip's edge. */
const SNAP_PX = 8;
const ms = (t: number) => Math.round(t * 1000) / 1000;
/** An edge's grip beside a cut: 10 px, and never more than a quarter of a short clip. */
const BESIDE_CUT = 'min(10px, 25%)';
const ROLL_TIP = 'Drag to move the cut: one clip grows as the other shrinks · a little to the side trims that clip alone';

/**
 * What a press on a clip does, from where it lands (no modal tools, as in a
 * DAW): the top half moves it (with Alt a copy goes, as in Resolve; with
 * Shift + Alt it slides between its neighbours), the bottom half slips what it plays, an edge trims (with Shift it ripples;
 * pulled over the clip it meets, that one gives way), the middle of a cut moves the cut, and the white corner handles set
 * its fades.
 */
type DragMode = 'move' | 'start' | 'end' | 'rollStart' | 'rollEnd' | 'slip' | 'fadeIn' | 'fadeOut';
interface Drag {
  id: string;
  mode: DragMode;
  x: number;
  y: number;
  start: number;
  moved: boolean;
  alt: boolean;
  shift: boolean;
  /** Alt + drag: a copy goes along, the clip stays; the copy's id. */
  copy?: string;
}
/** The clips as a drag has them: `plain` is an ordinary move, drawn with a ghost where it would land. */
interface Draft {
  list: VideoInsert[];
  clip: VideoInsert;
  ok: boolean;
  plain: boolean;
  /** An edge or a cut being dragged: where it is now, how far it can go, and what is told beside the pointer. */
  trim?: { at: number; reach: { from: number; to: number } | null; told: TrimTold };
}

/** Clips picked together with texts and looks (Video edit's one selection): how this lane takes part. */
export interface LaneGroup {
  /** Every clip picked together (two or more things picked), drawn picked. */
  ids: ReadonlySet<string>;
  /** While the picked things are dragged together: how far they have gone, seconds. */
  shift: number;
  /** A press on a picked clip's body while several are picked: true when the group drag took it. */
  grab: (id: string, e: React.PointerEvent<HTMLElement>, lane: LaneClock) => boolean;
  /** Ctrl + click: the clip in or out of what is picked. */
  toggle: (id: string) => void;
  /** Ctrl + X from the clip's menu: it, or everything picked with it. */
  cut?: (id: string) => void;
  /** Copies the clip, or everything picked with it. */
  copy?: (id: string) => void;
  /** What a dragged edge lands on besides clips and the playhead: markers, V1's cuts, the dub's lines, captions, texts. */
  marks?: () => SnapMark[];
}

/**
 * Video edit's video tracks above V1, as Resolve has them: V2, V3, … as many
 * as wanted, a higher one covering a lower one. A clip moves along and between
 * tracks (above the top one makes a new track), its edges trim its in and
 * out points, and its own sound comes along while Linked is on.
 */
export interface ClipBin {
  fileByKey: (key: string) => File | undefined;
  /** Keeps a file in the bin (a clip's own, once a turned-round one plays in its place). */
  keepFile: (file: File) => void;
  /** Video edit closed while these were on their way to the timeline. */
  onLeft?: (files: File[]) => void;
  onMatchFrame: (clip: VideoInsert) => void;
  onFindInMedia: (clip: VideoInsert) => void;
  /** An adjustment clip over the same stretch. */
  onAdjust?: (clip: VideoInsert) => void;
  /** Trim mode on the cut before this clip. */
  onTrimCut?: (clip: VideoInsert) => void;
  /** The stretches where V1 shows nothing, for Fit to Fill. */
  gaps?: () => { start: number; end: number }[];
  /** Whether a video track (1: V1) is in sight on the timeline: keys and drags leave the others alone. */
  seen?: (track: number) => boolean;
  /** The video tracks get new numbers (null: gone), before they have them. */
  onRenumber?: (to: (track: number) => number | null) => void;
  /** V1's own video, for clips put on it; none inside a nested timeline. */
  v1?: { pieces: Span[]; how: Omit<V1Change, 'open' | 'close'>; swap: (span: Span, way: 1 | -1) => boolean };
  /** Edits of every track, in a clip's menu. */
  whole?: () => MenuItem[];
  /** Nested timelines: a clip that plays one, by its file, and what its menu does. */
  nest?: { of: (file: File) => VideoInsert['nest']; canOpen: (clip: VideoInsert) => boolean; open: (clip: VideoInsert) => void; apart: (clip: VideoInsert) => void; make: (clip: VideoInsert) => void; count: (clip: VideoInsert) => number };
  /** Render in place: how far each clip's is, and starting, stopping or taking one off. */
  render?: { share: (id: string) => number | null; start: (clip: VideoInsert) => void; stop: (id: string) => void };
  /** Trim mode's button, beside the Blade. */
  trim?: { on: boolean; flip: () => void };
  /** The Chat's pictures that are not kept yet, drawn dashed over the tracks. */
  drafts?: { id: string; track: number; start: number; end: number; label: string; picked: boolean; onPick: () => void }[];
}

/** A track's number; a click makes new video go there (Resolve's destination control), another lets go. */
const DestBadge: React.FC<{ track: number; on: boolean; pick?: () => void }> = ({ track, on, pick }) =>
  pick ? (
    <button
      type="button"
      data-dest={on || undefined}
      aria-pressed={on}
      aria-label={on ? `New video goes on V${track}` : `Put new video on V${track}`}
      title={on ? `New video goes on V${track}: Insert, Overwrite and what you add. Click to let go` : `Click: new video goes on V${track} (Insert, Overwrite and what you add)`}
      onClick={pick}
      className="font-mono text-[10.5px] font-semibold text-violet-300 cursor-default"
    >
      V{track}
    </button>
  ) : (
    <span className="font-mono text-[10.5px] font-semibold text-slate-200">V{track}</span>
  );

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
  onPick?: (id: string) => void,
  /** Blade (B): a click on a clip cuts it there instead of picking it up. */
  blade = false,
  /** Snap (the magnet): off, a clip's edges go exactly where they are dragged. */
  snapOn = true,
  /** Video edit's one selection over clips, texts and looks. */
  group?: LaneGroup,
  /** Generate boxes: the timeline's picture size, and V1's frame at a time to start a video from. */
  generation?: {
    pictureSize: { width: number; height: number } | null;
    frameAt: ((t: number) => Promise<File>) | null;
    director?: DirectorSource | null;
    /** The boxes and takes the project kept, read when Video edit opens; and where to keep them. */
    saved?: unknown;
    onSave?: (generations: VideoGenerations | null) => void;
    /** Regenerate in the dub language: the language, V1's video, the picture's shape, and where new words go. */
    regenerate?: { language: string; videoUrl: string | null; /** The moment of the video's file V1 plays at a time of the timeline. */ fileTime?: (t: number) => number; aspect: number; onTexts: (add: TextItem[], remove: string[]) => void } | null;
  },
  /** The Media bin beside it: the files a clip can go back to, and what a clip's menu opens. */
  bin?: ClipBin,
  /** Where the Blade's line is, as the timeline drew it: the cut goes there. */
  bladeT?: { current: number | null }
) => {
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<number | undefined>(undefined);
  const importTask = useRef<AbortController | null>(null);
  const latest = useRef({ clips, onChange, limit, tracks });
  latest.current = { clips, onChange, limit, tracks };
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
  /** What the dragged edge is on now: a line there, with its name. */
  const snapHit = useRef<SnapMark | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** The fade under the hand, `clip:side`, which says how long it is. */
  const [fading, setFading] = useState<string | null>(null);
  /** The right-click menu: where, and for which clip. */
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  /** A keyframe diamond under a clip being dragged: which clip, its time (keyframes' clock) and where it is going. */
  const keyDrag = useRef<{ id: string; from: number; x: number; moved: boolean } | null>(null);
  const [keyDraft, setKeyDraft] = useState<{ id: string; from: number; to: number } | null>(null);
  /** The ease menu of a keyframe diamond under a clip. */
  const [keyMenu, setKeyMenu] = useState<{ x: number; y: number; id: string; t: number } | null>(null);
  const replacer = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<string | null>(null);
  /** The files being read for the timeline, which may be minutes for a camera's. */
  const coming = useRef<File[]>([]);
  const closed = useRef(false);
  const onLeft = useRef(bin?.onLeft);
  onLeft.current = bin?.onLeft;
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      importTask.current?.abort();
      const left = [...coming.current, ...pendingDrops.current.flatMap((drop) => drop.files)];
      if (left.length) onLeft.current?.(left);
    };
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menu]);

  const top = topVideoTrack(clips, tracks);
  /** Nothing on V2 and no track added (count unset): no V2 lane until a video or a track is added. */
  const above = clips.filter((c) => !onV1(c));
  const v2Hidden = above.length === 0 && top <= 2 && tracks?.count == null && !tracks?.names?.[2] && !tracks?.hidden?.length && !tracks?.locked?.length;
  const hidden = new Set(tracks?.hidden ?? []);
  const locked = new Set(tracks?.locked ?? []);
  const isLocked = (clip: VideoInsert) => locked.has(insertTrack(clip));
  /** Where new video goes: the track whose number is lit, while it is there. */
  const dest = tracks?.dest !== undefined && tracks.dest <= top && (tracks.dest > 1 || bin?.v1) ? tracks.dest : undefined;
  const setDest = (track: number) => {
    setTracks({ dest: dest === track ? undefined : track });
    setMessage(
      dest === track
        ? "New video goes on the picked clip's track, else V2."
        : `New video goes on V${track}.${track === 1 ? ' Overwrite covers the video there; Insert moves what comes after it.' : ''}`
    );
  };
  // V1's head is drawn with the video's lane, not with these: its press takes the tracks as they are now.
  const destNow = useRef(setDest);
  destNow.current = setDest;
  const trackName = (track: number) => tracks?.names?.[track]?.trim() || `Video ${track}`;
  const now = () => clock.getLiveTime?.() ?? clock.currentTime;
  const change = (next: VideoInsert[], extra?: Pick<VideoInsertChange, 'splitFrom' | 'sounds' | 'v1'>, audio?: VideoInsertAudio[]) =>
    onChange(next, videoTimelineEnd(next, limit), audio, { linked, ...extra });
  const pick = (id: string) => {
    setPicked(id);
    onPick?.(id);
  };

  const pendingDrops = useRef<{ files: File[]; at: number; track?: number; subs?: ({ from: number; to: number } | null)[] }[]>([]);
  useEffect(() => {
    if (importing || importTask.current) return;
    const next = pendingDrops.current.shift();
    if (next) void importFiles(next.files, next.at, next.track, next.subs);
  }, [importing]);
  /** `subs`: the stretch of each file meant, for a subclip; read from what is being dragged when not given. */
  const importFiles = async (files: File[], at: number, track?: number, subs: ({ from: number; to: number } | null)[] = files.map(droppedSpan)) => {
    if (!files.length) return;
    if (importTask.current) {
      pendingDrops.current.push({ files, at, track, subs });
      return;
    }
    const task = new AbortController();
    importTask.current = task;
    coming.current = files;
    track ??= dest;
    setImporting(true);
    setMessage('');
    const ready: { clip: VideoInsert; audio: VideoInsertAudio | null }[] = [];
    const errors: string[] = [];
    const notes: string[] = [];
    try {
      // Numbered pictures of a film's own kinds (EXR, DPX, TIFF) come as one video; photographs stay photographs here (the Media bin asks).
      const film = picturesApart(files).sure;
      if (film.length > 0) {
        const taken = new Set(film.flatMap((s) => s.files));
        files = files.filter((f) => !taken.has(f));
        subs = [];
        for (const sequence of film) {
          const what = sequence.frames === 1 ? sequence.name : `${sequence.name}: ${sequence.frames} pictures`;
          try {
            files = [...files, await makeSequence(sequence, timecodeFps(), { signal: task.signal, onShare: (share) => setMessage(`${what}, making ${sequence.frames === 1 ? 'it ready' : 'one video of them'} · ${Math.round(share * 100)}%`) })];
          } catch (err) {
            if (task.signal.aborted) return;
            errors.push(`${what} could not be brought in: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        if (task.signal.aborted) return;
        coming.current = files;
      }
      for (const [n, file] of files.entries()) {
        if (isImageFile(file)) {
          // A picture (logo, watermark, poster): held for a few seconds, no sound; drag its edge for longer.
          const { clips: current } = latest.current;
          const taken = [...current, ...ready.map(({ clip }) => clip)];
          const fresh = stillClip(crypto.randomUUID(), file, at, track ?? 2, 'image');
          const end = videoTimelineEnd([fresh], latest.current.limit);
          if (!(videoInsertEnd(fresh, end) > fresh.start)) {
            errors.push(`No room for ${file.name}: the playhead is at the end of the video.`);
            continue;
          }
          const onTrack = freeVideoTrack(fresh, taken, end, track ?? 2, latest.current.tracks?.locked);
          if (track !== undefined && onTrack !== track) notes.push(`${file.name} went on V${onTrack}: V${track} is occupied or locked.`);
          const clip = { ...fresh, track: onTrack };
          ready.push({ clip, audio: null });
          at = videoInsertEnd(clip, end);
          track = onTrack;
          continue;
        }
        const duration = await readDuration(file, task.signal, (share) => setMessage(makingCopy(file, share)));
        if (task.signal.aborted) return;
        if (!(duration > 0)) {
          errors.push(cannotPlay(file));
          continue;
        }
        const { clips: current } = latest.current;
        const taken = [...current, ...ready.map(({ clip }) => clip)];
        const nest = bin?.nest?.of(file);
        const fresh: VideoInsert = { id: crypto.randomUUID(), file, duration, start: Math.max(0, Math.round(at * 1000) / 1000), track: track ?? 2, ...(nest && { nest }), ...(subs[n] && { from: ms(subs[n]!.from), length: ms(subs[n]!.to - subs[n]!.from) }) };
        const end = videoTimelineEnd([fresh], latest.current.limit);
        if (!(videoInsertEnd(fresh, end) > fresh.start)) {
          errors.push(`No room for ${file.name}: the playhead is at the end of the video.`);
          continue;
        }
        // Where it was dropped when there is room; else the first track above with room, as a new one if need be.
        const onTrack = freeVideoTrack(fresh, taken, end, track ?? 2, latest.current.tracks?.locked);
        if (track !== undefined && onTrack !== track) notes.push(`${file.name} went on V${onTrack}: V${track} is occupied or locked.`);
        const clip = { ...fresh, track: onTrack };
        let audio: VideoInsertAudio | null = null;
        try {
          audio = await readInsertAudio(clip, task.signal);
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
      const end = videoTimelineEnd(ready.map(({ clip }) => clip), current.limit);
      const next = [...current.clips];
      const importedAudio: VideoInsertAudio[] = [];
      for (const { clip, audio } of ready) {
        const placed = placeVideoInsert(clip, clip.start, next, end, freeVideoTrack(clip, next, end, insertTrack(clip), current.tracks?.locked));
        if (!placed) {
          errors.push(`No room for ${clip.file.name} here.`);
          continue;
        }
        next.push(placed);
        if (audio) importedAudio.push(audio);
      }
      if (next.length > current.clips.length) {
        current.onChange(next, end, importedAudio, { linked: true });
        pick(next[next.length - 1].id);
        onSeek(next[current.clips.length].start);
      }
      setMessage([...notes, ...errors].join(' '));
    } finally {
      importTask.current = null;
      coming.current = [];
      if (!task.signal.aborted) setImporting(false);
    }
  };

  /** A solid colour or a blur box at the playhead, on the first video track with room (the picked clip's track first). */
  const addMade = async (kind: 'solid' | 'blur') => {
    const size = generation?.pictureSize;
    const file = kind === 'solid' ? await solidFile('#101014', size && size.height > 0 ? size.width / size.height : 16 / 9) : await blurBoxFile();
    const { clips: current } = latest.current;
    const chosen = current.find((c) => c.id === picked);
    const at = ms(now());
    const fresh = stillClip(crypto.randomUUID(), file, at, Math.max(2, dest ?? (chosen ? insertTrack(chosen) : 2)), kind, STILL_SECONDS, kind === 'solid' ? { color: '#101014' } : {});
    const end = videoTimelineEnd([fresh], latest.current.limit);
    if (!(videoInsertEnd(fresh, end) > fresh.start)) {
      setMessage('No room: the playhead is at the end of the video.');
      return;
    }
    const track = freeVideoTrack(fresh, current, end, insertTrack(fresh), latest.current.tracks?.locked);
    const placed = placeVideoInsert({ ...fresh, track }, at, current, end, track);
    if (!placed) {
      setMessage('No room for it at the playhead.');
      return;
    }
    change([...current, placed]);
    pick(placed.id);
    setMessage(kind === 'blur' ? `Blur box on V${track}: drag it on the picture, size it in the Inspector.` : `Solid colour on V${track}: pick its colour in the Inspector.`);
  };

  /** A generated clip into its box: at the box's place, or on a free track over it when something moved in meanwhile. */
  const landGenerated = async (file: File, box: GenerateBox, hasAudio: boolean, signal: AbortSignal): Promise<string> => {
    const duration = await readDuration(file, signal);
    signal.throwIfAborted();
    if (!(duration > 0)) throw new Error('The generated clip could not be played. Try an H.264 MP4 or WebM.');
    const length = ms(box.end - box.start);
    const fresh: VideoInsert = {
      id: crypto.randomUUID(), file, duration, start: box.start, track: box.track, ...(duration > length + 0.001 && { length }),
      ...boxLook(box.placement, box.asIs === true, Math.min(duration, length), box.motion),
    };
    let audio: VideoInsertAudio | null = null;
    if (hasAudio) {
      try {
        audio = await readInsertAudio(fresh, signal);
      } catch (error) {
        signal.throwIfAborted();
        console.warn(`Could not read the audio of ${file.name}:`, error);
      }
    }
    signal.throwIfAborted();
    const current = latest.current;
    const lockedNow = new Set(current.tracks?.locked ?? []);
    let placed = lockedNow.has(box.track) ? null : placeVideoInsert(fresh, box.start, current.clips, current.limit, box.track);
    if (!placed) {
      let track = freeVideoTrack(fresh, current.clips, current.limit, box.track + 1);
      while (lockedNow.has(track)) track = freeVideoTrack(fresh, current.clips, current.limit, track + 1);
      placed = placeVideoInsert(fresh, box.start, current.clips, current.limit, track);
    }
    if (!placed) throw new Error('No room for the generated clip on any video track.');
    current.onChange([...current.clips, placed], current.limit, audio ? [audio] : [], { linked: true });
    const short = duration < length - 0.05;
    setMessage(
      `${file.name} is on V${insertTrack(placed)}${insertTrack(placed) !== box.track ? ` (V${box.track} had a clip there by then)` : ''}${short ? `; it came back ${duration.toFixed(1)} s long, shorter than the box` : ''}.`
    );
    return placed.id;
  };

  /**
   * From the Source viewer: the part `from`–`to` of a file at the playhead.
   * Insert pushes later clips on the track along, Overwrite covers what is
   * there, Place on top goes on the first track with room. The track is the
   * one whose number is lit, else the picked clip's, else V2. Replace puts it where the picked clip is, Fit to
   * Fill there or in the gap at the playhead, at the speed that fills it.
   */
  const placeFromSource = async (file: File, from: number, to: number, mode: PlaceMode) => {
    if (importTask.current) return setMessage(`${file.name} did not go in: another file is still being read. Place it again after that.`);
    setFill(null);
    if (mode === 'replace') {
      const old = latest.current.clips.find((c) => c.id === picked);
      if (!old || isLocked(old)) return setMessage(old ? `V${insertTrack(old)} is locked: unlock it to replace its clips.` : 'Pick the clip to replace first.');
      await replaceWith(old.id, file, false, false, from);
      return;
    }
    const task = new AbortController();
    importTask.current = task;
    coming.current = [file];
    setImporting(true);
    setMessage('');
    try {
      const duration = await readDuration(file, task.signal, (share) => setMessage(makingCopy(file, share)));
      if (task.signal.aborted) return;
      setMessage('');
      if (!(duration > 0)) {
        setMessage(cannotPlay(file));
        return;
      }
      const at = ms(now());
      const inPoint = Math.max(0, Math.min(from, duration - 0.1));
      const length = Math.max(0.1, Math.min(to, duration) - inPoint);
      const { clips: current } = latest.current;
      const end = Math.max(latest.current.limit, ms(at + length));
      const chosen = current.find((c) => c.id === picked);
      let track = dest ?? (chosen ? insertTrack(chosen) : 2);
      if (locked.has(track) && mode !== 'top') {
        setMessage(`V${track} is locked: unlock it, or use Place on top.`);
        return;
      }
      const nest = bin?.nest?.of(file);
      const fresh: VideoInsert = { id: crypto.randomUUID(), file, duration, start: at, from: ms(inPoint), length: ms(length), track, ...(nest && { nest }) };
      if (!(videoInsertEnd(fresh, end) > fresh.start)) {
        setMessage('No room: the playhead is at the end of the video.');
        return;
      }
      let list: VideoInsert[];
      let splitFrom: Record<string, string> = {};
      let v1: V1Change | undefined;
      if (mode === 'fit') {
        const spot = spotNow();
        if (!spot) return setMessage('Fit to Fill needs a picked clip, or the playhead in a gap between two clips.');
        const made = fitClip(fresh.id, file, duration, inPoint, Math.min(to, duration), spot);
        if (!made) return setMessage(`That would play at ${Math.round(fitSpeed(inPoint, Math.min(to, duration), spot).speed * 100)} %: a clip can go from 25 to 400 %. Move In or Out.`);
        // Its speed was set to fill the place, so its look is its own.
        Object.assign(fresh, made);
        list = [...current.filter((c) => c !== spot.clip), fresh];
      } else if (mode === 'top') {
        track = freeVideoTrack(fresh, current, end, 2, latest.current.tracks?.locked);
        list = [...current, { ...fresh, track }];
      } else if (mode === 'insert' && track === 1 && bin?.v1) {
        // Into V1 itself: the video opens there, and everything after it goes along.
        list = [...current, fresh];
        v1 = { ...bin.v1.how, open: { at, by: ms(videoInsertEnd(fresh, Infinity) - at) } };
      } else {
        const made = (mode === 'insert' ? insertVideoInsertRipple : overwriteVideoInsert)(fresh, current, end, () => crypto.randomUUID());
        list = made.list;
        splitFrom = made.splitFrom;
      }
      let audio: VideoInsertAudio[] = [];
      try {
        const extracted = await readInsertAudio(fresh, task.signal);
        if (extracted) audio = [extracted];
      } catch (err) {
        if (task.signal.aborted) return;
        console.warn(`Could not read the audio of ${file.name}:`, err);
      }
      if (task.signal.aborted) return;
      if (latest.current.clips !== current && (current.length || latest.current.clips.length)) {
        setMessage('The timeline changed while reading the clip. Place it again.');
        return;
      }
      latest.current.onChange(list, videoTimelineEnd(list, end) + (v1?.open?.by ?? 0), audio, { linked: true, splitFrom, ...(v1 && { v1 }) });
      pick(fresh.id);
      if (track === 1 && mode !== 'fit') setMessage(v1 ? `${file.name} is in V1; everything after it is ${v1.open!.by.toFixed(1)} s later.` : `${file.name} is on V1. It covers the video there: its sound and the dub play on, and the picture is back when you move it.`);
    } finally {
      importTask.current = null;
      coming.current = [];
      if (!task.signal.aborted) setImporting(false);
    }
  };

  /** Cuts every clip under the playhead on a shown, unlocked track, with its sound when Linked is on. */
  /** Cuts every clip under the playhead; whether any was cut (`quiet`: no message when none, for Ctrl + B that cuts V1 too). */
  const cutAtPlayhead = (opts?: { quiet?: boolean }): boolean => {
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
      if (opts?.quiet !== true) setMessage('No video clip under the playhead to cut.');
      return false;
    }
    setMessage('');
    change(next, linked ? { splitFrom } : undefined);
    return true;
  };

  /** Cuts one clip at `at`, with its sound while Linked is on. */
  const cutClipAt = (clip: VideoInsert, at: number) => {
    if (isLocked(clip)) {
      setMessage(`V${insertTrack(clip)} is locked: unlock it to cut its clips.`);
      return false;
    }
    const id = crypto.randomUUID();
    const halves = splitVideoInsert(clip, at, limit, id);
    if (!halves) {
      setMessage('Too close to the edge of the clip to cut there.');
      return false;
    }
    setMessage('');
    change(clips.flatMap((c) => (c.id === clip.id ? halves : [c])), linked ? { splitFrom: { [id]: clip.id } } : undefined);
    return true;
  };

  /** S: cuts the picked clip at the playhead. */
  const splitPicked = (): boolean => {
    const clip = clips.find((c) => c.id === picked);
    if (!clip) return false;
    const at = now();
    if (!(at > clip.start && at < videoInsertEnd(clip, limit))) {
      setMessage('Put the playhead inside the picked clip to cut it there.');
      return true;
    }
    cutClipAt(clip, at);
    return true;
  };

  /** G: joins the picked clip with the one it was cut from (after it, else before it). */
  const joinPicked = (): boolean => {
    const clip = clips.find((c) => c.id === picked);
    if (!clip) return false;
    if (isLocked(clip)) {
      setMessage(`V${insertTrack(clip)} is locked: unlock it to join its clips.`);
      return true;
    }
    const after = clipAfter(clip, clips, limit);
    const before = clipBefore(clip, clips, limit);
    const pair = after && joinVideoInserts(clip, after, limit) ? [clip, after] : before && joinVideoInserts(before, clip, limit) ? [before, clip] : null;
    if (!pair) {
      setMessage('Only two halves of one cut join: this clip has no other half next to it.');
      return true;
    }
    const joined = joinVideoInserts(pair[0], pair[1], limit)!;
    setMessage('');
    change(clips.filter((c) => c.id !== pair[1].id).map((c) => (c.id === pair[0].id ? joined : c)));
    pick(joined.id);
    return true;
  };

  /** Ctrl + Shift + , and . : a clip in the place of its neighbour on the track, and that one in its. */
  const swapClip = (id: string | null, way: 1 | -1): boolean => {
    const clip = clips.find((c) => c.id === id);
    if (!clip) return false;
    if (isLocked(clip)) {
      setMessage(`V${insertTrack(clip)} is locked: unlock it to move its clips.`);
      return true;
    }
    if (onV1(clip) && bin?.v1) {
      const [own] = ownStretches([clip], bin.v1.pieces);
      if (own) return bin.v1.swap(own, way);
    }
    const next = swapClips(clips, clip.id, way);
    if (!next) {
      setMessage(`There is no clip ${way === 1 ? 'after' : 'before'} it on V${insertTrack(clip)}.`);
      return true;
    }
    setMessage(`Swapped with the clip ${way === 1 ? 'after' : 'before'} it.`);
    change(next);
    pick(clip.id);
    return true;
  };

  /** The picked clip when the playhead is on it, else the top clip under the playhead (unlocked, shown). */
  const clipUnderPlayhead = (): VideoInsert | undefined => {
    const at = now();
    const on = (c: VideoInsert) => at >= c.start && at < videoInsertEnd(c, limit) && !isLocked(c) && !hidden.has(insertTrack(c)) && (bin?.seen?.(insertTrack(c)) ?? true);
    const chosen = clips.find((c) => c.id === picked);
    if (chosen && on(chosen)) return chosen;
    return [...clips].filter(on).sort((a, b) => insertTrack(b) - insertTrack(a))[0];
  };

  const updateClip = (clip: VideoInsert) => {
    if (isLocked(clip)) return;
    change(clips.map((c) => (c.id === clip.id ? clip : c)));
  };

  /** D: the clips `ids` off, or on again when the first is off already. */
  const switchClips = (ids: ReadonlySet<string>): boolean => {
    const own = clips.filter((c) => ids.has(c.id) && !isLocked(c));
    if (own.length === 0) {
      if (ids.size > 0) setMessage('That track is locked: unlock it to turn its clips off.');
      return ids.size > 0;
    }
    const off = !own[0].off;
    change(clips.map((c) => {
      if (!own.includes(c)) return c;
      const { off: _was, ...rest } = c;
      return off ? { ...rest, off: true } : rest;
    }));
    const what = own.length === 1 ? own[0].file.name : `${own.length} clips`;
    setMessage(off ? `${what} turned off: not in the picture or the MP4. D turns ${own.length === 1 ? 'it' : 'them'} on again.` : '');
    return true;
  };

  /** Shift + [ or ]: the picked clip (else the top one under the playhead) starts or ends at the playhead. False with no clip there. */
  const trimToPlayhead = (edge: 'start' | 'end'): boolean => {
    const clip = clipUnderPlayhead();
    if (!clip) return false;
    const at = now();
    if (at - clip.start < 0.1 || videoInsertEnd(clip, limit) - at < 0.1) {
      setMessage('The playhead is on the edge of the clip already.');
      return true;
    }
    setMessage('');
    change(clips.map((c) => (c.id === clip.id ? trimVideoInsert(clip, edge, at, clips, limit) : c)));
    pick(clip.id);
    return true;
  };

  /** Where Replace and Fit to Fill would go now. */
  const spotNow = () => fillSpot(latest.current.clips, picked, now(), latest.current.limit, { locked: latest.current.tracks?.locked, gaps: bin?.gaps?.() });
  /** The place shown on the timeline while the pointer is on Replace or Fit to Fill. */
  const [fill, setFill] = useState<{ track: number; start: number; end: number; label: string; ok: boolean } | null>(null);
  const previewFill = (mode: PlaceMode | null, from = 0, to = 0) => {
    const spot = mode === 'fit' || mode === 'replace' ? spotNow() : null;
    if (!spot || (mode === 'replace' && !spot.clip)) return setFill(null);
    setFill({ track: spot.track, start: spot.start, end: spot.end, label: fillLabel(mode as 'fit' | 'replace', from, to, spot), ok: mode === 'replace' || fitSpeed(from, to, spot).ok });
  };
  const setSpeed = (id: string, speed: number) => {
    const clip = clips.find((c) => c.id === id);
    if (!clip || clip.freeze || isLocked(clip)) return;
    const next = setInsertSpeed(clip, speed, clips, Infinity);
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

  /** The clip after the cut nearest the playhead (or the picked clip, when it starts at a cut); null with no cut within 1 s. */
  const cutNear = (at = now(), track?: number) => {
    const cuts = clips.filter((c) => !isLocked(c) && !hidden.has(insertTrack(c)) && clipBefore(c, clips, limit) && (track === undefined || insertTrack(c) === track));
    // Given a time (a card dropped there), the cut nearest it; else the picked clip's, or the one nearest the playhead.
    const chosen = (track === undefined ? cuts.find((c) => c.id === picked) : undefined) ?? [...cuts].sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0];
    return !chosen || (chosen.id !== picked && Math.abs(chosen.start - at) > 1) ? null : chosen;
  };
  /** A transition dropped at `at` on video track `track`: on the cut nearest there; false when there is none within a second. */
  const transitionAt = (kind: TransitionKind, at: number, track?: number) => {
    const chosen = cutNear(at, track);
    if (!chosen) return false;
    change(clips.map((c) => (c.id === chosen.id ? withTransition(c, kind) : c)));
    pick(chosen.id);
    return true;
  };
  /** One drawn from both pictures on the cut nearest `at` (the playhead's when left out); false when there is none within a second. */
  const joinAt = (join: Join, at?: number, track?: number) => {
    const chosen = cutNear(at ?? now(), track);
    if (!chosen) return false;
    change(clips.map((c) => (c.id === chosen.id ? withJoin(c, join) : c)));
    pick(chosen.id);
    return true;
  };
  /** The clips as they would be with it, and that cut's time; nothing is saved. */
  const joinPreview = (join: Join) => {
    const chosen = cutNear();
    return chosen ? { clips: clips.map((c) => (c.id === chosen.id ? withJoin(c, join) : c)), at: chosen.start } : null;
  };
  /** How far the cut a transition would go on is from the playhead; null with none near. */
  const cutDistance = () => {
    const chosen = cutNear();
    return chosen ? Math.abs(chosen.start - now()) : null;
  };
  /** A transition (or none) at the cut nearest the playhead; false when there is no cut there. */
  const transitionAtPlayhead = (kind: TransitionKind | null) => {
    const chosen = cutNear();
    if (!chosen) {
      setMessage('A transition goes where two clips touch on a track: put the playhead on that cut, or pick the clip after it.');
      return false;
    }
    setMessage('');
    change(clips.map((c) => (c.id === chosen.id ? withTransition(c, kind) : c)));
    pick(chosen.id);
    return true;
  };
  /** The clips as they would be with `kind` on the cut nearest the playhead, and that cut's time; nothing is saved (the Library's preview). */
  const transitionPreview = (kind: TransitionKind) => {
    const chosen = cutNear();
    return chosen ? { clips: clips.map((c) => (c.id === chosen.id ? withTransition(c, kind) : c)), at: chosen.start } : null;
  };
  /** Ctrl + T: a cross dissolve at the cut nearest the playhead (or into the picked clip); again takes it off. */
  const dissolveAtPlayhead = () => {
    const chosen = cutNear();
    transitionAtPlayhead(chosen && transitionKind(chosen) === 'dissolve' ? null : 'dissolve');
  };

  /** Clips gone, and with `ripple` their places closed: on V1 the whole of it moves up, as for a piece of its own. */
  const takeOff = (gone: VideoInsert[], ripple: boolean) => {
    const out = new Set(gone.map((c) => c.id));
    const close = ripple && bin?.v1 ? ownStretches(gone, bin.v1.pieces) : [];
    setMessage('');
    const rest = ripple ? rippleDeleteClips(clips, new Set(gone.filter((c) => !(bin?.v1 && onV1(c))).map((c) => c.id)), limit) : clips;
    change(rest.filter((c) => !out.has(c.id)), close.length > 0 ? { v1: { ...bin!.v1!.how, close } } : undefined);
  };
  /** The clips `ids` (those on unlocked tracks) taken away together. */
  /** `ripple`: what comes after them on their tracks moves up (Shift + Delete). */
  const removeClips = (ids: ReadonlySet<string>, ripple = false) => {
    const gone = clips.filter((c) => ids.has(c.id) && !isLocked(c));
    if (gone.length === 0) return false;
    takeOff(gone, ripple);
    if (picked && gone.some((c) => c.id === picked)) setPicked(null);
    return true;
  };
  /** The clips `ids` moved together by `by` seconds; false (and why) when one is locked or would cover another clip. */
  const shiftClips = (ids: ReadonlySet<string>, by: number): boolean => {
    if (ids.size === 0 || Math.abs(by) < 0.0005) return true;
    const lockedOne = clips.find((c) => ids.has(c.id) && isLocked(c));
    if (lockedOne) {
      setMessage(`V${insertTrack(lockedOne)} is locked: unlock it to move its clips.`);
      return false;
    }
    const next = shiftVideoInserts(clips, ids, by, limit);
    if (!next) {
      setMessage('No room there: a clip that is not picked is in the way.');
      return false;
    }
    setMessage('');
    change(next);
    return true;
  };
  /** Copies of `sources` laid from `at`, gaps kept, each with its own copy of the sound; returns the copies' ids. */
  const pasteClips = (sources: VideoInsert[], at: number, cutSounds: NonNullable<VideoInsertChange['sounds']> = {}): string[] => {
    const made = pasteVideoInserts(sources, at, clips, Infinity, () => crypto.randomUUID(), tracks?.locked);
    if (made.length === 0) {
      if (sources.length > 0) setMessage('No room to paste the clips at the playhead.');
      return [];
    }
    setMessage(made.length < sources.length ? `${sources.length - made.length} of the clips had no room at the playhead.` : '');
    const splitFrom: Record<string, string> = {};
    const sounds: NonNullable<VideoInsertChange['sounds']> = {};
    for (const { clip, from } of made) {
      const source = sources.find((c) => c.id === from);
      // Cut, so no longer there to copy the sound from: it comes from what was cut.
      if (source && !source.detached && cutSounds[from] && !clips.some((c) => c.id === from)) sounds[clip.id] = cutSounds[from];
      else if (linked && source && !source.detached) splitFrom[clip.id] = from;
    }
    change([...clips, ...made.map(({ clip }) => clip)], Object.keys(splitFrom).length + Object.keys(sounds).length > 0 ? { splitFrom, sounds } : undefined);
    return made.map(({ clip }) => clip.id);
  };

  /** Delete (Shift: ripple delete) the picked clip. */
  const deletePicked = (ripple: boolean) => {
    const clip = clips.find((c) => c.id === picked);
    if (!clip || isLocked(clip)) return false;
    takeOff([clip], ripple);
    setPicked(null);
    return true;
  };

  /** A copy of the clip just after it on its track (else on the first track above with room), with its own copy of the sound. */
  const duplicate = (id: string) => {
    const clip = clips.find((c) => c.id === id);
    if (!clip) return;
    const copy: VideoInsert = { ...clip, id: crypto.randomUUID(), dissolve: undefined, dip: undefined, wipe: undefined };
    const after = videoInsertEnd(clip, limit);
    const placed =
      (!isLocked(clip) ? placeVideoInsert(copy, after, clips, Infinity) : null) ??
      placeVideoInsert(copy, clip.start, clips, Infinity, freeVideoTrack(copy, clips, Infinity, insertTrack(clip) + 1, tracks?.locked));
    if (!placed || !(videoInsertEnd(placed, Infinity) > placed.start)) {
      setMessage(`No room for a copy of ${clip.file.name}.`);
      return;
    }
    setMessage(insertTrack(placed) !== insertTrack(clip) ? `The copy went on V${insertTrack(placed)}: no room after it on V${insertTrack(clip)}.` : '');
    change([...clips, placed], linked && !clip.detached ? { splitFrom: { [placed.id]: clip.id } } : undefined);
    pick(placed.id);
  };

  /** Detach sound: the clip's own sound stays where it is from now on; again links it back. */
  const toggleDetach = (id: string) => {
    const clip = clips.find((c) => c.id === id);
    if (!clip || isLocked(clip)) return;
    const { detached: _, ...rest } = clip;
    change(clips.map((c) => (c.id === id ? (clip.detached ? rest : { ...clip, detached: true }) : c)));
  };

  /** Replace: another file plays in the clip's place, keeping its place, length, look and fades. The clip's new id. */
  /** A picture of a film's own kinds (EXR, DPX, TIFF), which the page cannot show, as a PNG; any other file as it is. */
  const shownFile = async (file: File, signal?: AbortSignal): Promise<File> => {
    const [film] = picturesApart([file]).sure;
    return film ? makeSequence(film, timecodeFps(), { signal, onShare: (share) => setMessage(`${film.name}, making it ready · ${Math.round(share * 100)}%`) }) : file;
  };
  const notIn = (file: File, err: unknown) => `${file.name} could not be brought in: ${err instanceof Error ? err.message : String(err)}`;
  const replaceWith = async (id: string, given: File, quiet = false, silent = false, fromAt = 0): Promise<string | null> => {
    if (importTask.current) {
      if (!quiet) setMessage(`${given.name} did not go in: another file is still being read. Replace it again after that.`);
      return null;
    }
    const task = new AbortController();
    importTask.current = task;
    coming.current = [given];
    setImporting(true);
    setMessage('');
    try {
      let file = given;
      try {
        file = await shownFile(given, task.signal);
      } catch (err) {
        if (!task.signal.aborted) setMessage(notIn(given, err));
        return null;
      }
      if (task.signal.aborted) return null;
      if (file !== given) setMessage('');
      if (isImageFile(file)) {
        // A picture in the clip's place: held for the clip's whole length, no sound.
        const { clips: current, limit: end } = latest.current;
        const old = current.find((c) => c.id === id);
        if (!old) return null;
        const { detached: _d, speed: _s, color: _c, box: _b, blur: _bl, stabilise: _st, ...kept } = old;
        const fresh: VideoInsert = { ...kept, id: crypto.randomUUID(), file, duration: STILL_FILE_SECONDS, from: 0, length: ms(videoInsertEnd(old, end) - old.start), freeze: true, still: 'image' };
        latest.current.onChange(current.map((c) => (c.id === id ? fresh : c)), end, [], { linked: true });
        pick(fresh.id);
        return fresh.id;
      }
      const duration = await readDuration(file, task.signal, (share) => setMessage(makingCopy(file, share)));
      if (task.signal.aborted) return null;
      setMessage('');
      const { clips: current, limit: end } = latest.current;
      const old = current.find((c) => c.id === id);
      if (!old) return null;
      if (!(duration > 0)) {
        setMessage(cannotPlay(file));
        return null;
      }
      const length = videoInsertEnd(old, end) - old.start;
      const fresh = replaceClip(old, crypto.randomUUID(), file, duration, fromAt, end);
      let audio: VideoInsertAudio[] = [];
      try {
        // A silent clip (a regenerated shot) keeps no sound of its own.
        const extracted = silent ? null : await loadTimelineAudio(file, duration, task.signal);
        if (extracted) {
          const { buffer, blob } = extracted;
          audio = [{ buffer, record: { id: fresh.id, name: file.name, blob, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels } }];
        }
      } catch (err) {
        if (task.signal.aborted) return null;
        console.warn(`Could not read the audio of ${file.name}:`, err);
      }
      if (task.signal.aborted) return null;
      const live = latest.current;
      if (!live.clips.some((c) => c.id === id)) return null;
      live.onChange(live.clips.map((c) => (c.id === id ? fresh : c)), live.limit, audio, { linked: true });
      const short = ms(length) - (fresh.length ?? 0) > 0.05;
      if (!quiet || short) setMessage(short ? `${file.name} is shorter than the clip it replaced: the clip ends with it.` : '');
      pick(fresh.id);
      return fresh.id;
    } finally {
      importTask.current = null;
      coming.current = [];
      if (!task.signal.aborted) setImporting(false);
    }
  };
  /**
   * Play backwards, on or off: the clip's stretch of its file (all of a short
   * file, so it can still be trimmed longer) is made again the other way
   * round, sound too, and takes its place. Off puts the file it came from
   * back when the project still has it, else turns this one round again.
   */
  const reverse = async (id: string) => {
    const clip = latest.current.clips.find((c) => c.id === id);
    if (!clip || clip.still || clip.freeze || isLocked(clip) || importTask.current) return;
    const task = new AbortController();
    importTask.current = task;
    setImporting(true);
    try {
      const back = clip.reversed ? bin?.fileByKey?.(clip.reversed.of) ?? latest.current.clips.find((c) => mediaKey(c.file) === clip.reversed!.of)?.file : undefined;
      let next: VideoInsert;
      if (back) {
        const duration = await readDuration(back, task.signal);
        if (!(duration > 0)) throw new Error('The file it came from cannot be read any more.');
        next = turnedClip(clip, { back, duration });
      } else {
        const from = insertFrom(clip);
        const to = from + insertLength(clip) * insertSpeed(clip);
        const whole = clip.duration <= 60;
        setMessage('Turning the clip round…');
        const made = await makeReversed(clip.file, whole ? 0 : Math.max(0, from - 5), whole ? clip.duration : Math.min(clip.duration, to + 5), {
          signal: task.signal,
          onProgress: (p) => setMessage(p.phase === 'upload' ? 'Turning the clip round…' : `Turning the clip round… ${Math.round(p.share * 100)} %`),
        });
        const duration = await readDuration(made.file, task.signal);
        next = turnedClip(clip, { ...made, duration: duration || made.to - made.from });
        bin?.keepFile?.(clip.file);
      }
      const fresh = { ...next, id: crypto.randomUUID() };
      let audio: VideoInsertAudio[] = [];
      try {
        const read = await readInsertAudio(fresh, task.signal);
        if (read) audio = [read];
      } catch (err) {
        console.warn(`Could not read the audio of ${fresh.file.name}:`, err);
      }
      const live = latest.current;
      // Changed or gone meanwhile: what the user did stays.
      if (task.signal.aborted || live.clips.find((c) => c.id === id) !== clip) return setMessage(task.signal.aborted ? '' : 'The clip changed while it was being turned round. Try again.');
      live.onChange(live.clips.map((c) => (c.id === id ? fresh : c)), live.limit, audio, { linked: true });
      pick(fresh.id);
      setMessage('');
    } catch (err) {
      if (!task.signal.aborted) setMessage(err instanceof Error ? err.message : 'The clip could not be turned round.');
    } finally {
      importTask.current = null;
      coming.current = [];
      if (!task.signal.aborted) setImporting(false);
    }
  };
  /** The clip plays from its own file again; the render goes. */
  const renderOff = (id: string) =>
    change(clips.map((c) => {
      if (c.id !== id) return c;
      const { rendered: _r, ...own } = c;
      return own;
    }));
  /** The clip whose takes are open under it. */
  const [takesOpen, setTakesOpen] = useState<string | null>(null);
  /** Take `n` plays in the clip's place, with its own sound. */
  const useTake = async (id: string, n: number) => {
    const clip = latest.current.clips.find((c) => c.id === id);
    if (!clip || importTask.current) return;
    if (isLocked(clip)) return setMessage(`V${insertTrack(clip)} is locked: unlock it to change its clips.`);
    const next = playTake(clip, n, crypto.randomUUID(), latest.current.limit);
    if (!next) return;
    const task = new AbortController();
    importTask.current = task;
    setImporting(true);
    setMessage('');
    try {
      let audio: VideoInsertAudio[] = [];
      try {
        const read = next.still ? null : await readInsertAudio(next, task.signal);
        if (read) audio = [read];
      } catch (err) {
        if (task.signal.aborted) return;
        console.warn(`Could not read the audio of ${next.file.name}:`, err);
      }
      const live = latest.current;
      // Changed or gone meanwhile: what was done stays.
      if (task.signal.aborted || live.clips.find((c) => c.id === id) !== clip) return;
      live.onChange(live.clips.map((c) => (c.id === id ? next : c)), live.limit, audio, { linked: true });
      setTakesOpen((open) => (open === id ? next.id : open));
      pick(next.id);
      if (next.takes?.span) setMessage(`${next.file.name} is shorter than the clip: it ends with it. Another take fills the place again.`);
    } finally {
      importTask.current = null;
      coming.current = [];
      if (!task.signal.aborted) setImporting(false);
    }
  };
  /** Files added to a clip as takes; what plays does not change. */
  const addTakeFiles = async (id: string, files: File[], from: number[]) => {
    const found: ClipTake[] = [];
    const bad: File[] = [];
    const signal = new AbortController().signal;
    for (const [n, given] of files.entries()) {
      const file = await shownFile(given).catch(() => given);
      if (isImageFile(file)) found.push({ file, duration: STILL_FILE_SECONDS, from: 0, still: 'image' });
      else {
        const duration = await readDuration(file, signal, (share) => setMessage(makingCopy(file, share)));
        if (duration > 0) found.push({ file, duration, from: Math.min(from[n] ?? 0, Math.max(0, duration - 0.1)) });
        else bad.push(file);
      }
    }
    // The timeline as it was when Video edit closed is not the one there is now.
    if (closed.current) return onLeft.current?.(files);
    const { clips: now, limit: end, onChange: save } = latest.current;
    if (found.length && now.some((c) => c.id === id)) {
      save(now.map((c) => (c.id === id ? addTakes(c, found) : c)), end, undefined, { linked: true });
      found.forEach((t) => bin?.keepFile(t.file));
      setMessage(`${found.length === 1 ? `${found[0].file.name} is` : `${found.length} files are`} kept as ${found.length === 1 ? 'a take' : 'takes'} here: click one to play it.`);
    }
    if (bad.length) setMessage(bad.map(cannotPlay).join(' '));
  };
  /** Alt + T: the takes of a clip open under it, or closed again. */
  const openTakes = (id: string | null = picked): boolean => {
    const clip = clips.find((c) => c.id === id);
    if (!clip || clip.still === 'blur' || clip.still === 'solid') return false;
    if (takesOpen === clip.id) {
      setTakesOpen(null);
      return true;
    }
    if (!clip.takes && !isLocked(clip)) {
      // A generated clip starts with everything made for its spot.
      const made = gen.filesOf(clip.id).slice(1);
      if (made.length) void addTakeFiles(clip.id, made, made.map(() => 0));
    }
    pick(clip.id);
    setTakesOpen(clip.id);
    return true;
  };
  const takesHost = (id: string | null): TakesHost | null => {
    const clip = clips.find((c) => c.id === id);
    if (!clip) return null;
    const lock = isLocked(clip);
    return {
      id: clip.id,
      takes: takesOf(clip) ?? { list: [{ file: clip.file, duration: clip.duration, from: insertFrom(clip), ...(clip.still && { still: clip.still }) }], at: 0 },
      busy: importing || lock,
      onUse: (n) => void useTake(clip.id, n),
      onDrop: (n) => updateClip(dropTake(clip, n)),
      onAdd: (files, from) => void addTakeFiles(clip.id, files, from),
      onKeepOnly: () => updateClip(keepTake(clip)),
    };
  };
  const replace = (id: string) => {
    if (importing) return;
    replaceFor.current = id;
    replacer.current?.click();
  };

  /** Regenerate: each clip's file opened once to read its frames. */
  const fileUrls = useRef(new Map<File, string>());
  useEffect(() => () => fileUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const urlOf = (file: File) => {
    let url = fileUrls.current.get(file);
    if (!url) {
      url = URL.createObjectURL(playFile(file));
      fileUrls.current.set(file, url);
    }
    return url;
  };
  const regenHost = generation?.regenerate;
  const regenerate: RegenerateHost | null = regenHost?.language
    ? {
        language: regenHost.language,
        aspect: regenHost.aspect,
        source: (from) => {
          if (from === 'v1') return regenHost.videoUrl ? { url: regenHost.videoUrl, fileTime: regenHost.fileTime ?? ((t) => t) } : null;
          const clip = latest.current.clips.find((c) => c.id === from);
          return clip ? { url: urlOf(clip.file), fileTime: (t) => insertFileTime(clip, t) } : null;
        },
        onTexts: regenHost.onTexts,
        removeClip: (id) => {
          const live = latest.current;
          if (live.clips.some((c) => c.id === id)) live.onChange(live.clips.filter((c) => c.id !== id), live.limit, undefined, { linked: true });
        },
        clipFile: (id) => latest.current.clips.find((c) => c.id === id)?.file,
      }
    : null;

  /** Generate boxes: a picture or video made right where a box holds the spot. */
  const gen = useGenerateBoxes({
    clips,
    limit,
    top,
    locked,
    pictureSize: generation?.pictureSize ?? null,
    frameAt: generation?.frameAt ?? null,
    now,
    snapOn,
    land: landGenerated,
    retake: (id, file, silent) => replaceWith(id, file, false, silent),
    flip: (id, file, silent) => replaceWith(id, file, true, silent),
    onMessage: setMessage,
    director: generation?.director ?? null,
    saved: generation?.saved,
    onSave: generation?.onSave,
    regenerate,
  });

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
  const removeTopTrack = () => {
    if (top <= 2 || clips.some((clip) => insertTrack(clip) === top)) return;
    setTracks({ count: top - 2, hidden: (tracks?.hidden ?? []).filter((t) => t !== top), locked: (tracks?.locked ?? []).filter((t) => t !== top) });
  };
  /** Every track number kept by track (hidden, locked, names) renumbered as `map` says; V1's name stays. */
  const renumbered = (map: (track: number) => number, drop?: number): Partial<VideoTracks> => {
    const list = (key: 'hidden' | 'locked') => {
      const next = (tracks?.[key] ?? []).filter((t) => t !== drop).map(map).sort((a, b) => a - b);
      return next.length > 0 ? next : undefined;
    };
    const names: Record<number, string> = {};
    for (const [key, name] of Object.entries(tracks?.names ?? {})) {
      const t = Number(key);
      if (t === drop) continue;
      names[t >= 2 ? map(t) : t] = name;
    }
    return { hidden: list('hidden'), locked: list('locked'), names: Object.keys(names).length > 0 ? names : undefined, dest: tracks?.dest === undefined || tracks.dest === drop ? undefined : tracks.dest < 2 ? tracks.dest : map(tracks.dest) };
  };
  const moveClips = (map: (track: number) => number) => {
    if (clips.some((clip) => map(insertTrack(clip)) !== insertTrack(clip))) {
      change(clips.map((clip) => (map(insertTrack(clip)) !== insertTrack(clip) ? { ...clip, track: map(insertTrack(clip)) } : clip)));
    }
  };
  /** A new empty track numbered `at` (2 = just above V1); the tracks from `at` up move one higher, as in Resolve. */
  const addTrackAt = (at: number) => {
    // With no V2 lane drawn yet, adding a track brings V2 alone.
    if (v2Hidden) {
      setTracks({ count: 1 });
      return;
    }
    const n = Math.max(2, Math.min(top + 1, at));
    const map = (t: number) => (t >= n ? t + 1 : t);
    bin?.onRenumber?.(map);
    moveClips(map);
    setTracks({ count: top, ...renumbered(map) });
  };
  const trackEmpty = (track: number) => clips.every((clip) => insertTrack(clip) !== track);
  /** An empty track taken out; the ones above it move down. A lone empty V2 goes too: the lane is gone until a video or track is added. */
  const deleteTrack = (track: number) => {
    if (top <= 2 && above.length === 0) {
      const names = { ...tracks?.names };
      delete names[2];
      onTracksChange(Object.keys(names).length > 0 ? { names } : null);
      return;
    }
    if (top <= 2 || !trackEmpty(track)) return;
    const map = (t: number) => (t > track ? t - 1 : t);
    bin?.onRenumber?.((t) => (t === track ? null : map(t)));
    moveClips(map);
    setTracks({ count: top - 2, ...renumbered(map, track) });
  };
  const deleteEmptyTracks = () => {
    const keep = Array.from({ length: top - 1 }, (_, i) => i + 2).filter((t) => !trackEmpty(t));
    if (keep.length === 0) keep.push(2);
    if (keep.length === top - 1) return;
    const dropped = Array.from({ length: top - 1 }, (_, i) => i + 2).filter((t) => !keep.includes(t));
    const map = (t: number) => (t < 2 ? t : 2 + Math.max(0, keep.indexOf(t)));
    bin?.onRenumber?.((t) => (dropped.includes(t) ? null : map(t)));
    moveClips(map);
    const kept = (key: 'hidden' | 'locked') => {
      const next = (tracks?.[key] ?? []).filter((t) => keep.includes(t)).map(map).sort((a, b) => a - b);
      return next.length > 0 ? next : undefined;
    };
    const names: Record<number, string> = {};
    for (const [key, name] of Object.entries(tracks?.names ?? {})) {
      const t = Number(key);
      if (t < 2) names[t] = name;
      else if (!dropped.includes(t)) names[map(t)] = name;
    }
    setTracks({ count: keep.length, hidden: kept('hidden'), locked: kept('locked'), dest: tracks?.dest === undefined || dropped.includes(tracks.dest) ? undefined : map(tracks.dest), names: Object.keys(names).length > 0 ? names : undefined });
  };
  /** A track swapped with the one above (+1) or below (−1), clips, name, lock and all. */
  const moveTrack = (track: number, dir: 1 | -1) => {
    const other = track + dir;
    if (other < 2 || other > top) return;
    const map = (t: number) => (t === track ? other : t === other ? track : t);
    bin?.onRenumber?.(map);
    moveClips(map);
    setTracks(renumbered(map));
  };
  /** The right-click menu on a track's name. */
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number; track: number; sight?: MenuItem[] } | null>(null);
  /** A file is being dragged over the window (from the desktop or the Media bin). */
  const [draggingFile, setDraggingFile] = useState(false);
  useEffect(() => {
    let depth = 0;
    // From the Media bin some browsers tell only the bin's own type, and no file.
    const files = (e: DragEvent) => {
      const types = [...(e.dataTransfer?.types ?? [])];
      return types.includes(MEDIA_DRAG_TYPE) ? draggedMedia.current?.kind !== 'audio' : types.includes('Files');
    };
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      depth++;
      setDraggingFile(true);
    };
    const leave = (e: DragEvent) => {
      if (!files(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDraggingFile(false);
    };
    const end = () => {
      depth = 0;
      setDraggingFile(false);
    };
    // The V2 a file is dropped on may be there for the drag alone. Taken away at once, as this hears the drop first, the
    // drop found nothing under it and the file never came (2027-01-01): it goes when the drop is over.
    const dropped = () => void window.setTimeout(end);
    window.addEventListener('dragenter', enter, true);
    window.addEventListener('dragleave', leave, true);
    window.addEventListener('drop', dropped, true);
    window.addEventListener('dragend', end, true);
    return () => {
      window.removeEventListener('dragenter', enter, true);
      window.removeEventListener('dragleave', leave, true);
      window.removeEventListener('drop', dropped, true);
      window.removeEventListener('dragend', end, true);
    };
  }, []);
  useEffect(() => {
    if (!trackMenu) return;
    const close = () => setTrackMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('resize', close);
    };
  }, [trackMenu]);
  /** `sight`: what the timeline says of seeing this track alone or not at all. */
  const openTrackMenu = (e: React.MouseEvent, track: number, sight?: MenuItem[]) => {
    e.preventDefault();
    setMenu(null);
    setTrackMenu({ x: e.clientX, y: e.clientY, track, sight });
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

  /** The track under the pointer: above the top lane is a new track; under them all is V2, or V1 for a clip that was on it. */
  const trackAtY = (y: number, was: number): number => {
    const lanes = [...document.querySelectorAll<HTMLElement>('[data-insert-lane]')];
    for (const lane of lanes) {
      const box = lane.getBoundingClientRect();
      if (y >= box.top && y < box.bottom) return Number(lane.dataset.insertLane);
    }
    const upper = lanes.filter((lane) => lane.dataset.insertLane !== '1');
    const highest = Math.min(...lanes.map((lane) => lane.getBoundingClientRect().top));
    if (upper.length > 0 && y < highest) return top + 1;
    const to = was === 1 && !(y < highest) ? 1 : 2;
    // Never onto a track nobody sees.
    return bin?.seen && !bin.seen(to) ? was : to;
  };

  /** How far to move so the nearest of `edges` lands on something; 0 when nothing is near. `snapHit` says what it is on. */
  const snapBy = (edges: number[], lane: LaneClock, ignore: string, x: number, was?: number): number => {
    snapHit.current = null;
    if (!snapOn) return 0;
    const perPx = Math.abs(lane.timeAt(x + 1) - lane.timeAt(x)) || 0.01;
    const marks: SnapMark[] = [{ t: 0, name: 'start' }, { t: now(), name: 'playhead' }, { t: limit, name: 'end' }];
    for (const other of clips) if (other.id !== ignore) marks.push({ t: other.start, name: 'clip start' }, { t: videoInsertEnd(other, limit), name: 'clip end' });
    // An edge does not stick to where it was: a trim of a frame or two has to go.
    const all = [...marks, ...(group?.marks?.() ?? [])].filter((m) => was === undefined || Math.abs(m.t - was) > 1e-3);
    const hit = nearestMark(edges, all, SNAP_PX * perPx);
    snapHit.current = hit?.mark ?? null;
    return hit?.by ?? 0;
  };

  /** Where the drag puts the clips: measured from the clips as saved, not as the drag last drew them. */
  const dragged = (drawn: VideoInsert, from: Drag, e: React.PointerEvent, lane: LaneClock): Draft => {
    const clip = clips.find((item) => item.id === drawn.id) ?? drawn;
    const dt = lane.timeAt(e.clientX) - lane.timeAt(from.x);
    const swap = (c: VideoInsert): Draft => ({ list: clips.map((o) => (o.id === c.id ? c : o)), clip: c, ok: true, plain: false });
    const of = (list: VideoInsert[]): Draft => ({ list, clip: list.find((o) => o.id === clip.id) ?? clip, ok: true, plain: false });
    const end = videoInsertEnd(clip, limit);
    const length = end - clip.start;
    switch (from.copy ? 'move' : from.mode) {
      case 'move': {
        if (from.alt && !from.copy) return of(slideVideoInsert(clip, dt, clips, Infinity));
        let start = Math.max(0, from.start + dt);
        start = Math.max(0, start + snapBy([start, start + length], lane, from.copy ? '' : clip.id, e.clientX));
        const track = trackAtY(e.clientY, insertTrack(clip));
        if (from.copy) {
          // The copy, not the clip: its transitions belong to the cut it was made from.
          const copy: VideoInsert = { ...clip, id: from.copy, dissolve: undefined, dip: undefined, wipe: undefined };
          const laid = locked.has(track) ? null : placeVideoInsert(copy, start, clips, Math.max(limit, start + length), track);
          return laid ? { list: [...clips, laid], clip: laid, ok: true, plain: true } : { list: clips, clip: { ...copy, start: ms(start), track }, ok: false, plain: true };
        }
        const placed = locked.has(track) ? null : placeVideoInsert(clip, start, clips, Infinity, track);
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
        const edge = from.mode === 'start' || from.mode === 'rollStart' ? 'start' : 'end';
        const edgeAt = edge === 'start' ? clip.start : clip.start + insertLength(clip);
        const by = snapBy([edgeAt + dt], lane, clip.id, e.clientX, edgeAt);
        const rate = timecodeFps();
        const to = snapHit.current ? edgeAt + dt + by : Math.round((edgeAt + dt) * rate) / rate;
        const d = to - edgeAt;
        const neighbour = edge === 'end' ? clipAfter(clip, clips, limit) : clipBefore(clip, clips, limit);
        // At a cut: its middle moves it, and so does a side pulled over the other clip. A side pulled in trims, and leaves a gap.
        const roll = from.mode === 'rollStart' || from.mode === 'rollEnd' || (edge === 'end' ? d > 0 : d < 0);
        // The timeline's end holds no edge: past it the timeline grows, as Resolve's does.
        const attempt = (by: number, rolls: boolean) =>
          from.shift
            ? of(rippleTrimVideoInsert(clip, edge, by, clips))
            : neighbour && rolls
              ? of(edge === 'end' ? rollVideoInserts(clip, neighbour, by, clips) : rollVideoInserts(neighbour, clip, by, clips))
              : swap(trimVideoInsert(clip, edge, edgeAt + by, clips, Infinity));
        const done = attempt(d, roll);
        const now = done.clip;
        const grew = insertLength(now) - insertLength(clip);
        const short = (edge === 'end' ? d : -d) - grew > 0.5 / rate;
        // Its file has no more to give, or another clip is in the way.
        const out = clip.freeze ? false : edge === 'end' ? insertFrom(now) + insertLength(now) * insertSpeed(now) > now.duration - 0.01 : insertFrom(now) < 0.01;
        if (short) snapHit.current = null;
        const whole = from.mode === 'rollStart' || from.mode === 'rollEnd';
        const placeOf = (c: VideoInsert) => (edge === 'start' ? c.start : c.start + insertLength(c));
        const at = placeOf(now);
        // As far as it can go: a cut both ways, an edge out. A picture has no end of its own: as far as is seen.
        const most = lane.windowSeconds * 2;
        const ways = whole && !from.shift ? [-most, most] : [edge === 'end' ? most : -most];
        const ends = [...ways.map((by) => placeOf(attempt(by, true).clip)), ...(ways.length === 1 ? [at] : [])];
        const stuck = !short ? null : out ? `its file ${edge === 'end' ? 'ends' : 'starts'} here` : edge === 'start' && now.start < 0.001 ? 'the timeline starts here' : 'the next clip is here';
        return {
          ...done,
          trim: {
            at,
            reach: Math.max(...ends) - Math.min(...ends) > 1e-3 ? { from: Math.min(...ends), to: Math.max(...ends) } : null,
            told: {
              x: e.clientX,
              y: e.clientY,
              side: whole ? 'cut' : edge,
              by: edge === 'end' ? grew : -grew,
              ...(!whole && { length: insertLength(now) }),
              note: stuck ?? snapHit.current?.name ?? null,
              stuck: Boolean(stuck),
            },
          },
        };
      }
    }
  };

  /** The edge or cut picked on the clips, moved by frames or taken out. */
  const edgeNow = useEdgePick('clip', {
    step: ({ left, right }, frames) => {
      const clip = clips.find((c) => c.id === (left ?? right));
      if (!clip || (picked !== left && picked !== right) || drag.current || isLocked(clip)) return false;
      const d = frames / timecodeFps();
      const other = right && left ? clips.find((c) => c.id === right) : left ? clipAfter(clip, clips, limit) : clipBefore(clip, clips, limit);
      if (left && right && (!other || clipAfter(clip, clips, limit)?.id !== other.id)) return false;
      const out = left ? d > 0 : d < 0;
      const was = left ? clip.start + insertLength(clip) : clip.start;
      const next =
        other && (right && left ? true : out)
          ? left ? rollVideoInserts(clip, other, d, clips) : rollVideoInserts(other, clip, d, clips)
          : clips.map((c) => (c.id === clip.id ? trimVideoInsert(clip, left ? 'end' : 'start', was + d, clips, Infinity) : c));
      const now = next.find((c) => c.id === clip.id)!;
      if (Math.abs((left ? now.start + insertLength(now) : now.start) - was) < 1e-3) setMessage(`${left && right ? 'The cut' : left ? 'The end' : 'The start'} cannot go further that way.`);
      else {
        setMessage('');
        change(next);
      }
      return true;
    },
    join: ({ left, right }) => {
      const clip = clips.find((c) => c.id === left);
      const after = clip && clipAfter(clip, clips, limit);
      if (!clip || !after || (picked !== left && picked !== right) || drag.current || isLocked(clip)) return false;
      const joined = joinVideoInserts(clip, after, limit);
      if (!joined) {
        setMessage('Only two halves of one cut join: these two clips do not go on from each other.');
        return true;
      }
      setMessage('');
      change(clips.filter((c) => c.id !== after.id).map((c) => (c.id === clip.id ? joined : c)));
      // Nothing stays picked: a second Delete would take the whole clip.
      setPicked(null);
      pickEdge(null);
      return true;
    },
  });
  /** What a press on an edge picks: that side, or both at the middle of a cut. */
  const edgeOf = (clip: VideoInsert, mode: DragMode): EdgePick | null =>
    mode === 'start' ? { owner: 'clip', left: null, right: clip.id }
      : mode === 'end' ? { owner: 'clip', left: clip.id, right: null }
        : mode === 'rollStart' ? { owner: 'clip', left: clipBefore(clip, clips, limit)?.id ?? null, right: clip.id }
          : mode === 'rollEnd' ? { owner: 'clip', left: clip.id, right: clipAfter(clip, clips, limit)?.id ?? null }
            : null;

  const pointerHandlers = (clip: VideoInsert, mode: DragMode, lane: LaneClock) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      // Ctrl + click: in or out of what is picked; a press on a clip picked with others drags them all.
      if (group && !blade && (e.ctrlKey || e.metaKey)) {
        group.toggle(clip.id);
        return;
      }
      if (group && !blade && mode === 'move' && !e.altKey && !e.shiftKey && group.ids.size > 0 && group.ids.has(clip.id) && group.grab(clip.id, e, lane)) return;
      pick(clip.id);
      if (blade) {
        cutClipAt(clip, bladeT?.current ?? lane.timeAt(e.clientX));
        return;
      }
      if (isLocked(clip)) {
        setMessage(`V${insertTrack(clip)} is locked: unlock it to change its clips.`);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      pickEdge(edgeOf(clip, mode));
      snapHit.current = null;
      const body = mode === 'move' || mode === 'slip';
      drag.current = { id: clip.id, mode, x: e.clientX, y: e.clientY, start: clip.start, moved: false, alt: e.altKey, shift: e.shiftKey, ...(body && e.altKey && !e.shiftKey && { copy: crypto.randomUUID() }) };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (from?.id !== clip.id || from.mode !== mode) return;
      if (!from.moved && Math.abs(e.clientX - from.x) < 3 && Math.abs(e.clientY - from.y) < 6) return;
      from.moved = true;
      if (mode === 'fadeIn' || mode === 'fadeOut') setFading(`${clip.id}:${mode}`);
      setDraft(dragged(clip, from, e, lane));
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      drag.current = null;
      setDraft(null);
      setFading(null);
      snapHit.current = null;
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
      // A copy has its own copy of the sound.
      change(result.list, from.copy && linked && !clip.detached ? { splitFrom: { [from.copy]: clip.id } } : undefined);
      if (from.copy) pick(from.copy);
    },
    onLostPointerCapture: () => {
      drag.current = null;
      snapHit.current = null;
      setDraft(null);
      setFading(null);
    },
  });

  const renderClip = (shown: VideoInsert, lane: LaneClock, ghost: false | 'ok' | 'bad' = false, leaving = false) => {
    // Dragged along with the other picked things: drawn where it is going.
    const inGroup = Boolean(group?.ids.has(shown.id));
    const clip = !ghost && inGroup && group?.shift ? { ...shown, start: shown.start + group.shift } : shown;
    const end = videoInsertEnd(clip, Infinity);
    if (end <= clip.start || !lane.onScreen(clip.start, end)) return null;
    const light = ghost ? null : litSide(edgeNow, 'clip', clip.id);
    // A cut picked, or an edge held, is that alone: no frame round the whole clip.
    const isPicked = (picked === clip.id || inGroup) && !ghost && !(light && !inGroup && ((edgeNow?.left && edgeNow.right) || draft?.trim));
    const from = insertFrom(clip);
    const speed = insertSpeed(clip);
    const length = end - clip.start;
    const lock = isLocked(clip);
    const fadeIn = Math.min(length, clip.fadeIn ?? 0);
    const fadeOut = Math.min(length, clip.fadeOut ?? 0);
    // Where it meets another clip, 4 px either side of the cut move the cut and the edges are beside that.
    const cutIn = !ghost && Boolean(clipBefore(clip, drawn, Infinity));
    const cutOut = !ghost && Boolean(clipAfter(clip, drawn, Infinity));
    const share = (s: number) => `${Math.min(100, Math.max(0, (s / length) * 100))}%`;
    return (
      <div
        key={ghost ? `ghost-${clip.id}` : clip.id}
        data-insert-clip={ghost ? undefined : clip.id}
        data-blade={ghost || lock ? undefined : ''}
        className={`fade-host group @container absolute top-1 bottom-1 min-w-1 flex rounded-[3px] overflow-visible pointer-events-auto ${
          ghost
            ? `border border-dashed ${ghost === 'ok' ? 'border-violet-300 bg-violet-500/25' : 'border-rose-400 bg-rose-500/20'} pointer-events-none`
            : `border bg-violet-950 text-violet-100 ${isPicked ? 'border-amber-400 outline outline-2 -outline-offset-1 outline-amber-400 z-10' : 'border-violet-400/60'} ${leaving ? 'opacity-40' : clip.off ? 'opacity-45 grayscale' : ''}`
        }`}
        style={{ left: `${lane.pct(clip.start)}%`, width: `${lane.pct(end) - lane.pct(clip.start)}%` }}
      >
        {!ghost && (
          <>
            {/* The pictures under the name band (Resolve's look); the band itself is the button's label */}
            <div className={`absolute inset-x-0 bottom-0 ${view === 'name' ? 'top-0' : 'top-[15px]'} rounded-b-[3px] overflow-hidden pointer-events-none`}>
              {clip.still ? (
                <StillStrip clip={clip} view={view} />
              ) : (
                <VideoInsertFilmStrip file={clip.file} start={clip.start} end={end} from={from} lane={lane} view={view} />
              )}
              {clip.freeze && !clip.still && (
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
                title="Drag to trim the start · Shift + drag ripples the clips after it"
                // A little outside the clip too, so the edge of a short one is as easy to hold; at a cut, beside the cut's middle.
                className={`absolute inset-y-0 z-10 touch-none ${cutIn ? 'left-1' : '-left-1 w-[10px]'}`}
                style={{ cursor: TRIM_START_CURSOR, ...(cutIn && { width: BESIDE_CUT }) }}
                {...pointerHandlers(clip, 'start', lane)}
              />
            )}
            {!lock && cutIn && <span aria-hidden="true" data-clip-roll="" title={ROLL_TIP} className="absolute inset-y-0 -left-px z-10 w-[5px] touch-none" style={{ cursor: ROLL_CURSOR }} {...pointerHandlers(clip, 'rollStart', lane)} />}
            <button
              type="button"
              title={`${clip.file.name}${from > 0 ? ` · from ${from.toFixed(2)} s` : ''}${speed !== 1 ? ` · ${Math.round(speed * 100)} %` : ''}${lock ? ' · on a locked track' : ' · Drag to move (Alt: a copy; Shift + Alt: slide between its neighbours), up or down to change track; the lower half slips; edges trim'}`}
              className="relative flex-1 min-w-0 overflow-hidden flex items-start text-[11px] text-left cursor-default touch-none select-none hover:bg-white/10"
              onClick={(e) => {
                if (e.detail === 0) onSeek(clip.start);
              }}
              onDoubleClick={(e) => {
                if (!bin?.nest?.canOpen(clip)) return;
                e.stopPropagation();
                bin.nest.open(clip);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                pick(clip.id);
                setMenu({ x: e.clientX, y: e.clientY, id: clip.id });
              }}
              {...pointerHandlers(clip, 'move', lane)}
            >
              <span className={`relative min-w-0 flex-1 flex items-center gap-1.5 px-1.5 ${view === 'name' ? 'h-full' : `h-[15px] rounded-t-[2px] ${clip.nest ? 'bg-teal-700' : 'bg-violet-800'}`}`}>
                {linked && !clip.freeze && !clip.detached && <Link2 className="shrink-0 w-3 h-3 text-violet-300" aria-label="Linked to its sound" />}
                {clip.detached && <Unlink2 className="shrink-0 w-3 h-3 text-slate-400" aria-label="Its sound is detached" />}
                {clip.nest ? (
                  <Layers2 className="shrink-0 w-3.5 h-3.5 text-teal-100" aria-label="Plays a timeline" />
                ) : clip.still === 'image' ? (
                  <ImageIcon className="shrink-0 w-3.5 h-3.5 text-emerald-300" aria-label="Picture" />
                ) : clip.still === 'solid' ? (
                  <span className="shrink-0 w-3 h-3 rounded-[2px] border border-white/40" style={{ background: clip.color ?? '#000' }} aria-label="Solid colour" />
                ) : clip.still === 'blur' ? (
                  <Droplets className="shrink-0 w-3.5 h-3.5 text-sky-300" aria-label="Blur box" />
                ) : clip.freeze ? (
                  <Snowflake className="shrink-0 w-3.5 h-3.5 text-sky-300" aria-label="Freeze frame" />
                ) : (
                  <Film className="shrink-0 w-3.5 h-3.5" aria-hidden="true" />
                )}
                {clip.blend && clip.blend !== 'normal' && <span className="shrink-0 text-[9px] uppercase tracking-wide text-violet-300" title={`Blend: ${clip.blend}`}>{clip.blend}</span>}
                {clip.stabilise && <span className="shrink-0 text-[9px] uppercase tracking-wide text-emerald-300" title="Steadied in the MP4">Stab</span>}
                {clip.compound && (
                  <span className="shrink-0 max-w-[50%] inline-flex items-center gap-0.5 rounded-[2px] bg-amber-400 px-1 text-[9px] font-semibold leading-[12px] text-[#1a1300]" title={`Compound clip "${clip.compound.name}": picked and moved as one`}>
                    <Layers className="shrink-0 w-2.5 h-2.5" aria-hidden="true" />
                    <span className="truncate">{clip.compound.name}</span>
                  </span>
                )}
                <span className="truncate">{clip.nest ? clip.file.name.replace(/\.webm$/, '') : clip.file.name}</span>
              </span>
              {speed !== 1 && (
                <span className="relative ml-auto shrink-0 rounded px-1 text-[9.5px] font-bold leading-[14px] bg-amber-500 text-[#1a1300]" title={`Plays at ${Math.round(speed * 100)} %`}>
                  {Math.round(speed * 100)}%
                </span>
              )}
            </button>
            {/* A cut: where this clip meets the one before it, the white line V1's cuts have. */}
            {light && <EdgeLight side={light} />}
            {cutIn && <span aria-hidden="true" data-clip-cut="" className="absolute inset-y-0 -left-px z-[9] w-[2px] -ml-px bg-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] pointer-events-none" />}
            {/* Heavy to play: an amber line along its top, green once a render plays in its stead. */}
            {(clip.rendered || isHeavy(clip)) && (
              <span
                data-render={renderState(clip)}
                aria-hidden="true"
                title={renderState(clip) === 'ready' ? 'Plays from its render' : clip.rendered ? 'Changed since it was rendered: it plays as it is' : 'Heavy to play: right-click, Render in place'}
                className={`absolute inset-x-0 -top-[3px] h-[3px] rounded-t ${renderState(clip) === 'ready' ? 'bg-emerald-400' : 'bg-orange-400'}`}
              />
            )}
            {(bin?.render?.share(clip.id) ?? null) !== null && (
              <span className="absolute inset-0 z-[12] bg-slate-950/70 pointer-events-none overflow-hidden rounded-[3px]">
                <span className="absolute inset-y-0 left-0 bg-emerald-400/35 border-r-2 border-emerald-300" style={{ width: `${bin!.render!.share(clip.id)! * 100}%` }} />
                <span className="absolute inset-0 grid place-items-center text-[10.5px] font-mono whitespace-nowrap text-emerald-50">Rendering {Math.round(bin!.render!.share(clip.id)! * 100)} %</span>
              </span>
            )}
            {clip.takes && (
              <button type="button" aria-expanded={takesOpen === clip.id} title={`Take ${clip.takes.at + 1} of ${clip.takes.list.length}: click to see them (Alt + T)`} onPointerDown={(e) => e.stopPropagation()} onClick={() => openTakes(clip.id)} className="relative z-10 self-start shrink-0 h-[15px] px-1 text-[9.5px] font-semibold leading-[15px] bg-black/60 text-violet-100 hover:bg-black/80 whitespace-nowrap cursor-default @max-[70px]:hidden">
                {clip.takes.at + 1}/{clip.takes.list.length}
              </button>
            )}
            {/* A generated clip: its take number and Generate again, at the end of the name band */}
            {!clip.takes && gen.badge(clip)}
            {!lock && !clip.still && (
              // The lower half slips: the clip stays put, what it plays moves.
              <span
                aria-hidden="true"
                title="Drag to slip: the clip stays put and plays an earlier or later part of its file"
                className="absolute left-1.5 right-[34px] bottom-0 h-[42%] z-[5] cursor-col-resize touch-none hover:bg-violet-300/10"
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
                // Clear of the edge's grip, which goes 14 px in at a cut.
                className="relative mr-2.5 w-5 shrink-0 grid @max-[94px]:hidden place-items-center bg-black/40 text-violet-100/80 hover:bg-violet-800/80 hover:text-white rounded-[2px]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            {!lock && (
              <span
                aria-hidden="true"
                title="Drag to trim the end · Shift + drag ripples the clips after it"
                className={`absolute inset-y-0 z-10 touch-none ${cutOut ? 'right-1' : '-right-1 w-[10px]'}`}
                style={{ cursor: TRIM_END_CURSOR, ...(cutOut && { width: BESIDE_CUT }) }}
                {...pointerHandlers(clip, 'end', lane)}
              />
            )}
            {!lock && cutOut && <span aria-hidden="true" data-clip-roll="" title={ROLL_TIP} className="absolute inset-y-0 -right-px z-10 w-[5px] touch-none" style={{ cursor: ROLL_CURSOR }} {...pointerHandlers(clip, 'rollEnd', lane)} />}
            {(() => {
              // Keyframes: a diamond under the clip at each time any setting has one; drag along to move them all, right-click to ease.
              const keys = cleanKeys(clip.keys);
              if (!keys) return null;
              const base = keyBase(clip);
              const drafting = keyDraft?.id === clip.id ? keyDraft : null;
              return keyTimes(keys).map((k) => {
                const shownAt = drafting && Math.abs(drafting.from - k) < 1e-6 ? drafting.to : k;
                const at = base + shownAt;
                if (at < clip.start - 1e-6 || at > end + 1e-6) return null;
                const ease = easeAt(keys, k);
                return (
                  <span
                    key={k}
                    role="button"
                    aria-label={`Keyframe at ${at.toFixed(2)} s`}
                    title={`Keyframe at ${at.toFixed(2)} s · ${ease === 'mixed' ? 'mixed eases' : ease === 'linear' || !ease ? 'Linear' : ease === 'inOut' ? 'Ease in-out' : ease === 'in' ? 'Ease in' : ease === 'out' ? 'Ease out' : 'Hold'}${lock ? '' : ' · drag to move it · right-click to ease · double-click to open it'}`}
                    className={`absolute bottom-[3px] z-20 w-[9px] h-[9px] -ml-[4.5px] rotate-45 rounded-[1px] border touch-none cursor-ew-resize ${
                      ease && ease !== 'linear' ? 'bg-sky-300 border-sky-900' : 'bg-amber-300 border-amber-900'
                    } ${drafting && Math.abs(drafting.from - k) < 1e-6 ? 'ring-2 ring-white/70' : ''}`}
                    style={{ left: share(at - clip.start) }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      if (lock) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      keyDrag.current = { id: clip.id, from: k, x: e.clientX, moved: false };
                    }}
                    onPointerMove={(e) => {
                      const d = keyDrag.current;
                      if (!d || d.id !== clip.id || d.from !== k) return;
                      if (!d.moved && Math.abs(e.clientX - d.x) < 3) return;
                      d.moved = true;
                      const to = Math.min(end, Math.max(clip.start, lane.timeAt(e.clientX))) - base;
                      setKeyDraft({ id: clip.id, from: k, to: moveKeyTime(keys, k, to).at });
                    }}
                    onPointerUp={(e) => {
                      const d = keyDrag.current;
                      keyDrag.current = null;
                      setKeyDraft(null);
                      if (!d || d.id !== clip.id) return;
                      if (!d.moved) {
                        onSeek(at);
                        return;
                      }
                      const to = Math.min(end, Math.max(clip.start, lane.timeAt(e.clientX))) - base;
                      const moved = moveKeyTime(keys, k, to);
                      change(clips.map((c) => (c.id === clip.id ? { ...c, keys: moved.keys ?? undefined } : c)));
                      onSeek(base + moved.at);
                    }}
                    onLostPointerCapture={() => {
                      keyDrag.current = null;
                      setKeyDraft(null);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      pick(clip.id);
                      onSeek(at);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (lock) return;
                      pick(clip.id);
                      setKeyMenu({ x: e.clientX, y: e.clientY, id: clip.id, t: k });
                    }}
                  />
                );
              });
            })()}
            {!lock &&
              (['fadeIn', 'fadeOut'] as const).map((mode) => (
                <span
                  key={mode}
                  aria-hidden="true"
                  title={mode === 'fadeIn' ? 'Drag to fade in' : 'Drag to fade out'}
                  data-on={isPicked || (mode === 'fadeIn' ? fadeIn : fadeOut) > 0 || undefined}
                  className={`fade-handle absolute -top-[4px] z-20 cursor-ew-resize touch-none ${mode === 'fadeOut' ? '-translate-x-full' : ''} ${
                    lane.pct(end) - lane.pct(clip.start) < 1.6 && !isPicked ? 'hidden' : ''
                  }`}
                  style={{ left: mode === 'fadeIn' ? share(fadeIn) : `calc(100% - ${share(fadeOut)})` }}
                  {...pointerHandlers(clip, mode, lane)}
                >
                  {fading === `${clip.id}:${mode}` && <FadeNote side={mode === 'fadeIn' ? 'in' : 'out'} seconds={mode === 'fadeIn' ? fadeIn : fadeOut} />}
                </span>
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
      kind: 'video',
      label: `V${track}`,
      height: LANE_HEIGHT,
      // For the navigator: where this track has clips.
      bars: clips.filter((clip) => insertTrack(clip) === track).map((clip) => ({ start: clip.start, end: videoInsertEnd(clip, limit), id: clip.id })),
      // A box over empty lanes picks them (Video edit's one selection).
      ...(group ? { pick: 'c' } : {}),
      color: '#a78bfa',
      fileDrop: 'video',
      videoTrack: track,
      onEmptyDoubleClick: (at) => gen.addInGap(track, at),
      onHeadMenu: (e, sight) => openTrackMenu(e, track, sight),
      head: (
        <>
          <DestBadge track={track} on={dest === track} pick={() => setDest(track)} />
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
              className={`flex-1 truncate ${isHidden ? 'text-slate-600' : empty ? 'text-slate-500' : ''}`}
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
            data-on={isLockedTrack || undefined}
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
            data-on={isHidden || undefined}
            aria-label={isHidden ? `Show V${track}` : `Hide V${track}`}
            title={isHidden ? `V${track} is off: not shown, not in the MP4, off in Resolve. Click to turn it on` : `Turn V${track} off: hidden here, left out of the MP4, off in Resolve`}
            onClick={() => toggleIn('hidden', track)}
            className={`shrink-0 grid place-items-center w-6 h-6 rounded hover:bg-slate-800 ${isHidden ? 'text-slate-600' : 'text-slate-300 hover:text-white'}`}
          >
            {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </>
      ),
      render: (lane) => (
        <div
          data-insert-lane={track}
          className={`absolute inset-0 pointer-events-none ${isHidden ? 'opacity-35' : ''}`}
          style={isLockedTrack ? { background: 'repeating-linear-gradient(135deg, rgba(251,191,36,.06) 0 6px, transparent 6px 12px)' } : undefined}
        >
          {track > 1 && onTrack.length === 0 && !ghostHere && !ghostAbove && !gen.hasBoxes(track) && (
            <span className="absolute inset-y-0 left-2 flex items-center text-[11px] text-slate-500">
              {track === 2 && above.length === 0 ? 'Drop videos here, as many as you like · double-click to generate one' : 'Drop a video here · double-click to generate one'}
            </span>
          )}
          {onTrack.map((clip) =>
            moving?.clip.id === clip.id && moving.ok && sameLane ? renderClip(moving.clip, lane) : renderClip(clip, lane, false, moving?.clip.id === clip.id)
          )}
          {/* Where Replace or Fit to Fill would put the source, and at what speed */}
          {fill?.track === track && (
            <span data-fill-spot="" className={`absolute inset-y-0.5 z-20 rounded-[3px] border-[1.5px] border-dashed grid place-items-center overflow-hidden text-[11px] font-semibold whitespace-nowrap ${fill.ok ? 'border-amber-300 bg-[#3a2c0c]/95 text-amber-100' : 'border-rose-400 bg-[#4a1018]/95 text-rose-100'}`} style={{ left: `${lane.pct(fill.start)}%`, width: `${lane.pct(fill.end) - lane.pct(fill.start)}%` }}>
              {fill.label}
            </span>
          )}
          {bin?.drafts?.map((d) => d.track === track && lane.onScreen(d.start, d.end) && (
            <button
              key={d.id}
              type="button"
              data-chat-draft={d.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={d.onPick}
              title="A draft of the Chat, not in the project yet"
              className={`absolute inset-y-0.5 z-20 min-w-[3px] rounded-[3px] border-[1.5px] border-dashed px-1.5 text-left text-[11px] text-white truncate cursor-default ${d.picked ? 'border-white bg-indigo-600' : 'border-indigo-300 bg-indigo-800'}`}
              style={{ left: `${lane.pct(d.start)}%`, width: `${lane.pct(d.end) - lane.pct(d.start)}%` }}
            >
              Draft · {d.label}
            </button>
          ))}
          {/* What the dragged edge is on, named: a dub line, a caption, a marker, V1's cut… */}
          {draft?.trim && insertTrack(draft.clip) === track && (
            <>
              {draft.trim.reach && <TrimReach className="top-1 bottom-1" style={{ left: `${lane.pct(draft.trim.reach.from)}%`, width: `${lane.pct(draft.trim.reach.to) - lane.pct(draft.trim.reach.from)}%` }} />}
              {(draft.trim.told.stuck || snapHit.current) && <span className={`absolute inset-y-0 z-20 w-px pointer-events-none ${draft.trim.told.stuck ? 'bg-rose-500' : 'bg-cyan-300'}`} style={{ left: `${lane.pct(draft.trim.at)}%` }} />}
              <TrimTip {...draft.trim.told} />
            </>
          )}
          {draft && !draft.trim && snapHit.current && insertTrack(draft.clip) === track && (
            <span className="absolute inset-y-0 z-20 w-px bg-cyan-300 pointer-events-none" style={{ left: `${lane.pct(snapHit.current.t)}%` }}>
              <span className="absolute left-1 bottom-0.5 px-1 rounded bg-[#0b0b0d] text-[11px] leading-[16px] text-cyan-100 whitespace-nowrap">{snapHit.current.name}</span>
            </span>
          )}
          {/* Transitions (cross dissolves, dips), over the cut they cross */}
          {onTrack.map((clip) => {
            const d = clip.dissolve ?? 0;
            const kind = transitionKind(clip);
            if (!kind || !clipBefore(clip, onTrack, limit) || !lane.onScreen(clip.start - d / 2, clip.start + d / 2)) return null;
            const name =
              kind === 'dissolve' ? 'Cross dissolve' : kind === 'black' ? 'Dip to black' : kind === 'white' ? 'Dip to white'
                : kind.startsWith('whip') ? 'Whip pan' : kind === 'zoomBlur' ? 'Zoom blur' : kind === 'lightLeak' ? 'Light leak'
                  : kind.startsWith('wipe') ? 'Wipe' : kind.startsWith('slide') ? 'Slide' : 'Iris';
            return (
              <button
                key={`x-${clip.id}`}
                type="button"
                title={`${name}, ${d.toFixed(2)} s: click to set it in the inspector · Ctrl + T at the cut ${kind === 'dissolve' ? 'removes it' : 'makes it a cross dissolve'}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => pick(clip.id)}
                className="absolute top-1.5 bottom-1.5 z-20 rounded border border-white/80 pointer-events-auto grid place-items-center text-[9.5px] font-bold text-white cursor-default"
                style={{
                  left: `${lane.pct(clip.start - d / 2)}%`,
                  width: `${lane.pct(clip.start + d / 2) - lane.pct(clip.start - d / 2)}%`,
                  background:
                    kind === 'black'
                      ? 'linear-gradient(90deg, rgba(0,0,0,.15), #000 50%, rgba(0,0,0,.15))'
                      : kind === 'white'
                        ? 'linear-gradient(90deg, rgba(255,255,255,.15), rgba(255,255,255,.85) 50%, rgba(255,255,255,.15))'
                        : kind === 'lightLeak'
                          ? 'linear-gradient(90deg, rgba(255,179,71,.25), rgba(255,111,97,.85) 50%, rgba(255,179,71,.25))'
                          : 'repeating-linear-gradient(135deg, rgba(255,255,255,.3) 0 4px, rgba(255,255,255,.12) 4px 8px)',
                  textShadow: '0 1px 2px #000',
                }}
              >
                <Blend className="w-3 h-3" />
              </button>
            );
          })}
          {gen.render(track, lane)}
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

  // No V2 lane while it is bare: dropping or putting a video brings it, and a file
  // dragged over the window shows it as somewhere to drop.
  // A Generate box shows its track too, even a new one above the top.
  const drafts = bin?.drafts ?? [];
  const bare = v2Hidden && !draggingFile && gen.boxes.length === 0 && !fill && drafts.length === 0;
  const highest = Math.max(top, fill?.track ?? 2, ...gen.boxes.map((box) => box.track), ...drafts.map((d) => d.track));
  const lanes: ExtraLane[] = [];
  if (!bare) for (let track = highest; track >= 2; track--) lanes.push(trackLane(track));

  const tools = (
    <>
      <input
        ref={replacer}
        type="file"
        hidden
        accept={VIDEO_ACCEPT}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          const id = replaceFor.current;
          replaceFor.current = null;
          if (file && id) void replaceWith(id, file);
        }}
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept={VIDEO_ACCEPT}
        multiple
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          void importFiles(files, now(), pickFor.current);
        }}
      />
      {bin?.trim && (
        <ToolButton label="Trim mode" shortcut="T" hint="The cut nearest the playhead, both its frames in the Viewer: J K L run it, comma and full stop move it a frame, U picks the side." pressed={bin.trim.on} onClick={bin.trim.flip}>
          <TrimIcon className="w-[20px] h-[20px]" />
        </ToolButton>
      )}
      {/* Linked sits with Snap and Ripple; then the blade. Cross dissolve (Ctrl T) is on Transitions and the clip's menu, Freeze (Shift R) on the clip's menu. */}
      <ToolButton
        label={linked ? 'Linked' : 'Not linked'}
        hint={linked ? "A clip's own sound moves, trims and cuts with it. Click to move pictures alone." : 'Pictures move alone; their sound stays where it is. Click to link them again.'}
        pressed={linked}
        onClick={() => setLinked(!linked)}
      >
        {linked ? <Link2 className="w-4 h-4" /> : <Unlink2 className="w-4 h-4" />}
      </ToolButton>
      <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-1" />
      <ToolButton label="Cut video at the playhead" shortcut="Ctrl B" hint="Cuts every video clip under the playhead in two, with its sound while Linked is on." onClick={() => cutAtPlayhead()} disabled={clips.length === 0}>
        <Scissors className="w-4 h-4" />
      </ToolButton>
    </>
  );

  const menuClip = menu ? clips.find((c) => c.id === menu.id) : undefined;
  const contextMenu =
    menu && menuClip
      ? createPortal(
          <ClipMenu
            x={menu.x}
            y={menu.y}
            clip={menuClip}
            locked={isLocked(menuClip)}
            linked={linked}
            atCut={Boolean(clipBefore(menuClip, clips, limit))}
            playheadOn={(() => {
              const at = now();
              return at > menuClip.start + 0.02 && at < videoInsertEnd(menuClip, limit) - 0.02;
            })()}
            onClose={() => setMenu(null)}
            onSplit={() => cutAtPlayhead()}
            onDuplicate={() => duplicate(menuClip.id)}
            onSwitch={() => switchClips(group && group.ids.has(menuClip.id) ? group.ids : new Set([menuClip.id]))}
            onTrimTo={(edge) => {
              const at = now();
              change(clips.map((c) => (c.id === menuClip.id ? trimVideoInsert(menuClip, edge, at, clips, limit) : c)));
            }}
            onDetach={() => toggleDetach(menuClip.id)}
            onReplace={() => replace(menuClip.id)}
            onReverse={() => void reverse(menuClip.id)}
            onMatchFrame={bin && (() => bin.onMatchFrame(menuClip))}
            onFindInMedia={bin && (() => bin.onFindInMedia(menuClip))}
            onAdjust={bin?.onAdjust && (() => bin.onAdjust!(menuClip))}
            nest={bin?.nest && { count: bin.nest.count(menuClip), make: () => bin.nest!.make(menuClip), ...(bin.nest.canOpen(menuClip) && { open: () => bin.nest!.open(menuClip), apart: () => bin.nest!.apart(menuClip) }) }}
            onRender={bin?.render && !menuClip.still ? () => (bin.render!.share(menuClip.id) !== null ? bin.render!.stop(menuClip.id) : bin.render!.start(menuClip)) : undefined}
            onRenderOff={() => renderOff(menuClip.id)}
            rendering={(bin?.render?.share(menuClip.id) ?? null) !== null}
            onTakes={menuClip.still === 'blur' || menuClip.still === 'solid' ? undefined : () => openTakes(menuClip.id)}
            onTrimCut={bin?.onTrimCut && (() => bin.onTrimCut!(menuClip))}
            onSwap={(way) => swapClip(menuClip.id, way)}
            whole={bin?.whole?.() ?? []}
            regenLanguage={gen.regen.language}
            onRegenerate={() => {
              const page = gen.regen.pageFor(menuClip.id);
              if (page) gen.regen.openPage(page);
              else gen.regen.start(menuClip);
            }}
            regenMade={Boolean(gen.regen.pageFor(menuClip.id))}
            onFreeze={freezeAtPlayhead}
            onSpeedReset={() => setSpeed(menuClip.id, 1)}
            onTransition={(kind) => {
              change(clips.map((c) => (c.id === menuClip.id ? withTransition(c, kind) : c)));
            }}
            onCut={group?.cut && (() => group.cut!(menuClip.id))}
            onCopy={group?.copy && (() => group.copy!(menuClip.id))}
            onDelete={(ripple) => {
              removeClips(group && group.ids.has(menuClip.id) ? group.ids : new Set([menuClip.id]), ripple);
              setPicked(null);
            }}
          />,
          document.body
        )
      : null;

  // A track's name right-clicked, as in Resolve: add tracks above or below, move it up or down, delete it.
  const menuTrack = trackMenu?.track ?? 0;
  const trackContextMenu = trackMenu
    ? createPortal(
        <PopupMenu
          x={trackMenu.x}
          y={trackMenu.y}
          title={menuTrack === 1 ? 'V1 · Video' : `V${menuTrack} · ${trackName(menuTrack)}`}
          label={`V${menuTrack}: track menu`}
          groups={[
            ...(trackMenu.sight?.length ? [trackMenu.sight] : []),
            [
              { label: 'Add track above', icon: ArrowUp, on: () => addTrackAt(menuTrack + 1) },
              ...(menuTrack >= 2 ? [{ label: 'Add track below', icon: ArrowDown, on: () => addTrackAt(menuTrack) }] : []),
              { label: 'Add track on top', icon: ArrowUpToLine, on: () => addTrackAt(top + 1), disabled: menuTrack === top },
              ...(menuTrack >= 2 || bin?.v1 ? [{ label: 'Add video here…', icon: Plus, on: () => choose(menuTrack), disabled: importing || limit <= 0 || locked.has(menuTrack) }] : []),
              ...(menuTrack >= 2 || bin?.v1 ? [{ label: dest === menuTrack ? 'New video goes here: turn off' : 'New video goes here', icon: ArrowRightToLine, on: () => setDest(menuTrack) }] : []),
              ...(menuTrack >= 2 ? [{ label: 'Generate at the playhead…', icon: ImagePlus, shortcut: 'Shift G', on: () => gen.addAtPlayhead(menuTrack), disabled: locked.has(menuTrack) }] : []),
              ...(menuTrack === 1 && gen.regen.language
                ? [{ label: `Regenerate in ${gen.regen.language} at the playhead…`, icon: Languages, on: () => gen.regen.start('v1'), disabled: !regenHost?.videoUrl }]
                : []),
            ],
            ...(menuTrack >= 2
              ? [
                  [
                    { label: 'Move track up', icon: ChevronUp, on: () => moveTrack(menuTrack, 1), disabled: menuTrack >= top },
                    { label: 'Move track down', icon: ChevronDown, on: () => moveTrack(menuTrack, -1), disabled: menuTrack <= 2 },
                  ],
                  [
                    { label: 'Delete track', icon: Trash2, on: () => deleteTrack(menuTrack), disabled: (top <= 2 && above.length > 0) || !trackEmpty(menuTrack), danger: true },
                    { label: 'Delete empty tracks', on: deleteEmptyTracks, disabled: top <= 2 || Array.from({ length: top - 1 }, (_, i) => i + 2).every((t) => !trackEmpty(t)), danger: true },
                  ],
                ]
              : []),
          ]}
          onClose={() => setTrackMenu(null)}
        />,
        document.body
      )
    : null;

  return {
    lanes,
    /** V1's own clips of other files, over its video on its lane; and its number, lit while new video goes there. */
    onV1: bin?.v1 ? trackLane(1).render : null,
    v1Badge: <DestBadge track={1} on={dest === 1} pick={bin?.v1 ? () => destNow.current(1) : undefined} />,
    dest,
    tools,
    /** The clips' and tracks' right-click menus (in a portal): render them anywhere. */
    contextMenu: (
      <>
        {contextMenu}
        {trackContextMenu}
        {takesHost(takesOpen) && <TakesUnderClip host={takesHost(takesOpen)!} onClose={() => setTakesOpen(null)} />}
        {keyMenu &&
          (() => {
            const clip = clips.find((c) => c.id === keyMenu.id);
            const keys = clip ? cleanKeys(clip.keys) : null;
            if (!clip || !keys) return null;
            return (
              <KeyEaseMenu
                at={keyMenu}
                current={easeAt(keys, keyMenu.t)}
                title="All settings here: to the next keyframe"
                onClose={() => setKeyMenu(null)}
                onPick={(e: KeyEase) => change(clips.map((c) => (c.id === clip.id ? { ...c, keys: withEase(keys, keyMenu.t, e) ?? undefined } : c)))}
              />
            );
          })()}
        {gen.popover}
        {gen.director.boardPanel}
      </>
    ),
    /** Opens a track's right-click menu (1 = V1, which only adds tracks above it). */
    openTrackMenu,
    duplicate,
    switchClips,
    trimToPlayhead,
    toggleDetach,
    replace,
    reverse,
    importFiles,
    addMade,
    /** Shift + G: a Generate box at the playhead. */
    generateAtPlayhead: () => gen.addAtPlayhead(),
    /** How many pictures and videos are being made now. */
    generating: gen.runningCount,
    /** Visual Director, for the Suggestions panel. */
    director: gen.director,
    placeFromSource,
    previewFill,
    renderOff,
    openTakes,
    /** The picked clip's takes, for the Inspector; null when it plays one file only. */
    pickedTakes: clips.find((c) => c.id === picked)?.takes ? takesHost(picked) : null,
    closeTakes: () => (takesOpen ? (setTakesOpen(null), true) : false),
    importing,
    status: message || (importing ? 'Reading video and audio…' : ''),
    picked: clips.find((c) => c.id === picked) ?? null,
    pick,
    /** Nothing picked on the video tracks. */
    unpick: () => setPicked(null),
    updateClip,
    removeClips,
    shiftClips,
    pasteClips,
    setSpeed,
    freezeAtPlayhead,
    dissolveAtPlayhead,
    transitionAtPlayhead,
    transitionAt,
    joinAt,
    joinPreview,
    cutDistance,
    transitionPreview,
    cutAtPlayhead,
    linked,
    swapPicked: (way: 1 | -1) => swapClip(picked, way),
    splitPicked,
    joinPicked,
    deletePicked,
    stepCut,
  };
};

export type MenuItem = { label: string; icon?: React.ComponentType<{ className?: string }>; shortcut?: string; on: () => void; disabled?: boolean; danger?: boolean; checked?: boolean };

/** A video clip's right-click menu, as Resolve has it: what the clip can do, without the toolbar. */
const ClipMenu: React.FC<{
  x: number;
  y: number;
  clip: VideoInsert;
  locked: boolean;
  linked: boolean;
  atCut: boolean;
  playheadOn: boolean;
  onClose: () => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onSwitch: () => void;
  onTrimTo: (edge: 'start' | 'end') => void;
  onDetach: () => void;
  onReplace: () => void;
  onReverse: () => void;
  onMatchFrame?: () => void;
  onFindInMedia?: () => void;
  onAdjust?: () => void;
  onTrimCut?: () => void;
  nest?: { count: number; make?: () => void; open?: () => void; apart?: () => void };
  onTakes?: () => void;
  onRender?: () => void;
  onRenderOff?: () => void;
  rendering?: boolean;
  onSwap: (way: 1 | -1) => void;
  whole: MenuItem[];
  regenLanguage: string;
  onRegenerate: () => void;
  /** Made again already (or being): the item opens its shots. */
  regenMade: boolean;
  onFreeze: () => void;
  onSpeedReset: () => void;
  onTransition: (kind: TransitionKind | null) => void;
  onCut?: () => void;
  onCopy?: () => void;
  onDelete: (ripple: boolean) => void;
}> = ({ x, y, clip, locked, linked, atCut, playheadOn, onClose, onSplit, onDuplicate, onSwitch, onTrimTo, onDetach, onReplace, onReverse, onMatchFrame, onFindInMedia, onAdjust, onTrimCut, nest, onTakes, onRender, onRenderOff, rendering = false, onSwap, whole, regenLanguage, onRegenerate, regenMade, onFreeze, onSpeedReset, onTransition, onCut, onCopy, onDelete }) => {
  const kind = transitionKind(clip);
  const groups: MenuItem[][] = [
    ...(nest && (nest.open || nest.make)
      ? [[
          ...(nest.open ? [{ label: 'Open its timeline', icon: FolderOpen, shortcut: 'Double-click', on: nest.open }] : []),
          ...(nest.apart ? [{ label: 'Take the timeline apart', icon: SquareSplitHorizontal, on: nest.apart, disabled: locked }] : []),
          ...(nest.make ? [{ label: nest.count > 1 ? `New timeline from these ${nest.count}` : 'New timeline from this', icon: Layers2, shortcut: 'Ctrl Shift G', on: nest.make, disabled: locked }] : []),
        ] as MenuItem[]]
      : []),
    [
      { label: 'Trim start to playhead', icon: ArrowRightToLine, shortcut: 'Shift [', on: () => onTrimTo('start'), disabled: locked || !playheadOn },
      { label: 'Trim end to playhead', icon: ArrowLeftToLine, shortcut: 'Shift ]', on: () => onTrimTo('end'), disabled: locked || !playheadOn },
      { label: 'Split at playhead', icon: Scissors, shortcut: 'Ctrl B', on: onSplit, disabled: locked || !playheadOn },
      ...(onCut ? [{ label: 'Cut', icon: ClipboardX, shortcut: 'Ctrl X', on: onCut, disabled: locked }] : []),
      ...(onCopy ? [{ label: 'Copy', icon: ClipboardCopy, shortcut: 'Ctrl C', on: onCopy }] : []),
      { label: 'Duplicate', icon: Copy, shortcut: 'Ctrl D', on: onDuplicate },
      { label: 'Swap with the one before', icon: ArrowLeftRight, shortcut: 'Ctrl Shift ,', on: () => onSwap(-1), disabled: locked },
      { label: 'Swap with the one after', icon: ArrowLeftRight, shortcut: 'Ctrl Shift .', on: () => onSwap(1), disabled: locked },
      ...whole,
      { label: clip.off ? 'Turn on' : 'Turn off', icon: clip.off ? Eye : EyeOff, shortcut: 'D', on: onSwitch, disabled: locked },
      { label: clip.detached ? 'Link sound' : 'Detach sound', icon: clip.detached ? Link2 : Unlink2, on: onDetach, disabled: locked || clip.freeze || (!linked && !clip.detached) },
      { label: 'Replace…', icon: FileVideo, on: onReplace, disabled: locked },
      ...(onTakes ? [{ label: clip.takes ? 'Takes' : 'Add takes', icon: Images, shortcut: 'Alt T', on: onTakes, disabled: locked && !clip.takes }] : []),
      ...(onRender ? [{ label: rendering ? 'Stop rendering' : clip.rendered ? (renderState(clip) === 'old' ? 'Render in place again' : 'Rendered in place') : 'Render in place', icon: Zap, on: onRender, disabled: !rendering && renderState(clip) === 'ready' }] : []),
      ...(clip.rendered && onRenderOff ? [{ label: 'Back to the original', icon: Undo2, on: onRenderOff }] : []),
      ...(onAdjust ? [{ label: 'Adjustment clip over it', icon: Contrast, on: onAdjust }] : []),
      ...(regenLanguage ? [{ label: regenMade ? `Regenerate in ${regenLanguage}: shots…` : `Regenerate in ${regenLanguage}…`, icon: Languages, on: onRegenerate }] : []),
    ],
    [
      { label: 'Freeze frame', icon: Snowflake, shortcut: 'Shift R', on: onFreeze, disabled: locked || clip.freeze || !playheadOn },
      { label: 'Speed 100 %', icon: Gauge, on: onSpeedReset, disabled: locked || clip.freeze || insertSpeed(clip) === 1 },
      { label: 'Play backwards', icon: Rewind, on: onReverse, checked: Boolean(clip.reversed), disabled: locked || clip.freeze || Boolean(clip.still) },
    ],
    ...(onMatchFrame && !clip.still
      ? [[
          { label: 'Match frame', icon: Crosshair, shortcut: 'F', on: onMatchFrame, disabled: !playheadOn },
          ...(onFindInMedia ? [{ label: 'Find in Media', icon: FolderOpen, on: onFindInMedia }] : []),
        ] as MenuItem[]]
      : []),
    ...(atCut
      ? [
          [
            ...(onTrimCut ? [{ label: 'Trim this cut', icon: TrimIcon, shortcut: 'T', on: onTrimCut, disabled: locked }] : []),
            { label: 'Cut', on: () => onTransition(null), checked: kind === null, disabled: locked },
            { label: 'Cross dissolve', on: () => onTransition('dissolve'), checked: kind === 'dissolve', disabled: locked },
            { label: 'Dip to black', on: () => onTransition('black'), checked: kind === 'black', disabled: locked },
            { label: 'Dip to white', on: () => onTransition('white'), checked: kind === 'white', disabled: locked },
            { label: 'Whip pan', on: () => onTransition('whipLeft'), checked: kind === 'whipLeft' || kind === 'whipRight', disabled: locked },
            { label: 'Zoom blur', on: () => onTransition('zoomBlur'), checked: kind === 'zoomBlur', disabled: locked },
            { label: 'Light leak', on: () => onTransition('lightLeak'), checked: kind === 'lightLeak', disabled: locked },
          ] as MenuItem[],
        ]
      : []),
    [
      { label: 'Delete', icon: Trash2, shortcut: 'Del', on: () => onDelete(false), disabled: locked, danger: true },
      { label: 'Ripple delete', shortcut: 'Shift Del', on: () => onDelete(true), disabled: locked, danger: true },
    ],
  ];
  return <PopupMenu x={x} y={y} title={clip.file.name} label={`${clip.file.name}: clip menu`} groups={groups} headings={atCut ? [undefined, undefined, ...(onMatchFrame && !clip.still ? [undefined] : []), 'Transition in'] : undefined} onClose={onClose} />;
};

/** A right-click menu in groups, kept inside the window, moved through with the arrow keys. */
export const PopupMenu: React.FC<{
  x: number;
  y: number;
  title: string;
  label: string;
  groups: MenuItem[][];
  /** A small heading over a group, by its place. */
  headings?: (string | undefined)[];
  onClose: () => void;
}> = ({ x, y, title, label, groups, headings, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setAt({ left: Math.max(4, Math.min(x, window.innerWidth - width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - height - 4)) });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);
  // Esc closes the menu and nothing under it, wherever the focus is
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const win = box.current?.ownerDocument.defaultView ?? window;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    win.addEventListener('keydown', key, true);
    return () => win.removeEventListener('keydown', key, true);
  }, []);
  return (
    <div className="fixed inset-0 z-[80]" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div
        ref={box}
        role="menu"
        aria-label={label}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const items = [...(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
          const i = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
        }}
        className="fixed min-w-[220px] max-h-[calc(100vh-8px)] overflow-y-auto custom-scrollbar py-1 rounded-lg border border-edge bg-[#17181c] shadow-2xl text-[12.5px] text-slate-200"
        style={at}
      >
        <div className="px-3 pt-1 pb-1.5 text-[11px] text-slate-500 truncate max-w-[260px]">{title}</div>
        {groups.map((items, n) => (
          <div key={n} className="py-1 border-t border-edge" role={headings?.[n] ? 'group' : undefined} aria-label={headings?.[n]}>
            {headings?.[n] && <div className="px-3 pb-0.5 text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">{headings[n]}</div>}
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={item.checked}
                disabled={item.disabled}
                onClick={() => {
                  onClose();
                  item.on();
                }}
                className={`w-full h-7 px-3 flex items-center gap-2 text-left cursor-default disabled:opacity-40 focus:outline-none ${
                  item.danger ? 'hover:bg-rose-500/15 focus:bg-rose-500/15 hover:text-rose-200' : 'hover:bg-white/10 focus:bg-white/10'
                }`}
              >
                <span className="w-4 h-4 shrink-0 grid place-items-center">
                  {item.checked !== undefined ? item.checked && <span className="w-1.5 h-1.5 rounded-full bg-violet-300" /> : item.icon && <item.icon className="w-3.5 h-3.5" />}
                </span>
                <span className="flex-1">{item.label}</span>
                <KeyHint keys={item.shortcut} className="font-sans text-[11px] text-slate-500" />
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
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

/** The same for a video, and a way to open it from the copy the project keeps when its own file can no longer be read. */
const useVideoUrl = (file: File) => {
  const [kept, setKept] = useState<{ of: File; copy: File } | null>(null);
  // One the page cannot show is seen by its light copy, in every viewer.
  const light = useLightCopy(file);
  const standIn = light.only ? light.copy : null;
  const url = useObjectUrl(standIn ?? (kept?.of === file ? kept.copy : file));
  const reopen = async () => {
    if (kept?.of === file) return false;
    const copy = await getKeptCopy(file).catch(() => null);
    if (copy) setKept({ of: file, copy });
    return copy !== null;
  };
  const making = light.only && !standIn && (light.state === 'waiting' || light.state === 'making');
  return { url, reopen, making: making ? light.share : null };
};

/**
 * A blur box: what is under it blurred, inside its box, moving with its
 * position keyframes and fading with its opacity and fades (as the MP4 draws it).
 */
const BlurLayer: React.FC<{ layer: InsertLayer; clock: ReviewClock }> = ({ layer, clock }) => {
  const box = useRef<HTMLDivElement>(null);
  const size = layer.box ?? DEFAULT_BLUR_BOX;
  const follow = (t: number) => {
    const b = box.current;
    if (!b) return;
    const alpha = layerAlpha(layer, t);
    b.style.opacity = String(alpha);
    b.style.visibility = alpha > 0 ? 'visible' : 'hidden';
    const { x, y } = transformAt(layer.transform, layer.keys, t);
    b.style.left = `${(0.5 + x - size.w / 2) * 100}%`;
    b.style.top = `${(0.5 + y - size.h / 2) * 100}%`;
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, follow);
  useEffect(() => follow(clock.getLiveTime?.() ?? clock.currentTime));
  // Its strength in cqh: the MP4's sigma at 1080 lines, as a share of the frame's height.
  const blur = `blur(${(blurSigma(layer.blur, 1080) / 1080) * 100}cqh)`;
  return (
    <div
      ref={box}
      className="absolute pointer-events-none"
      style={{ width: `${size.w * 100}%`, height: `${size.h * 100}%`, visibility: 'hidden', backdropFilter: blur, WebkitBackdropFilter: blur }}
    />
  );
};

/**
 * A layer's picture at `t`: its move, turn, size and depth turn (the same
 * CSS for a still and a video), and its effects' filter (green screen,
 * glitch, motion blur along its keyframed move).
 */
const pictureAt = (layer: InsertLayer, t: number, frame: HTMLElement, svg: SVGSVGElement | null, id: string) => {
  const tr = transformAt(layer.transform, layer.keys, t);
  const css = `translate(${tr.x * 100}cqw, ${tr.y * 100}cqh) rotate(${tr.rotation}deg) scale(${tr.zoom})${tiltCss(tr)}`;
  if (!hasFx(layer)) return { css, filter: '' };
  const next = transformAt(layer.transform, layer.keys, t + 1 / 30);
  const w = frame.offsetWidth || 1;
  const h = frame.offsetHeight || 1;
  return { css, filter: fxFilter(svg, id, layer, t, w, tr.zoom, { x: (next.x - tr.x) * w, y: (next.y - tr.y) * h }) };
};

const NO_EFFECTS: EffectSpan['effects'] = [];
/** A clip's masks and its effects of Motion's, for the preview; null without any. */
const useEffectSpan = ({ effects, effectsFrom = 0, masks, masksFrom, start, end, speed, freeze, ramp, join, transform, keys }: InsertLayer, shape: () => { size: { width: number; height: number } | null; frame: { width: number; height: number } }): EffectSpan[] | null => {
  const shapeNow = useRef(shape);
  shapeNow.current = shape;
  return useMemo(() => {
    const own = { effects: effects ?? NO_EFFECTS, masks, ...(!freeze && !ramp && { speed }) };
    const rest = (from: number): EffectSpan[] => (effects || masks ? [{ ...own, start: from, end, from: effectsFrom + from - start, masksFrom: masks && (masksFrom ?? 0) + from - start }] : []);
    const held = join?.held;
    if (!join || !held) return effects || masks ? rest(start) : null;
    const until = Math.min(end, start + join.seconds);
    /** The clip before, as it lies under this one: made once for each size it is asked in. */
    let laid: { key: string; canvas: CanvasImageSource } | null = null;
    return [
      {
        ...own,
        start,
        end: until,
        from: effectsFrom,
        masksFrom,
        join: {
          join,
          at: (t) => {
            const progress = Math.min(1, Math.max(0, (t - start) / Math.max(0.01, join.seconds)));
            return { progress, after: true, time: t - start };
          },
          held: (w, h) => {
            const frame = heldFrame({ file: held.file, still: held.still, t: held.t });
            const now = shapeNow.current();
            if (!frame || !now.size || w < 4) return null;
            const key = `${w}x${h}|${now.frame.width}x${now.frame.height}`;
            if (laid?.key === key) return laid.canvas;
            const pic = makeCanvas(w, h);
            if (!pic) return null;
            layUnder(pic, frame, { size: { width: frame.width, height: frame.height }, transform: held.transform }, { size: now.size, transform: transformAt(transform, keys, start) }, now.frame);
            laid = { key, canvas: pic.canvas as HTMLCanvasElement };
            return laid.canvas;
          },
        },
      },
      ...rest(until),
    ];
  }, [effects, effectsFrom, masks, masksFrom, start, end, speed, freeze, ramp, join?.made, join?.p, join?.seconds, join?.held?.t, join?.held?.file, transform, keys]);
};

/** What the graphics card draws of a clip: its own look when only a table can say it (the page's filter then leaves it out), and the looks over it. */
const useCard = (layer: InsertLayer, grade: GradeNow | null) => {
  const { chroma, glitch, motionBlur, effects, masks, person, join, look } = layer;
  const more = Boolean(chroma || glitch?.length || motionBlur || effects?.length || masks?.length || person || join);
  const own = useMemo(() => (more || !gradeGl() ? null : ownPassOf(look, Boolean(grade))), [more, look, Boolean(grade)]);
  const byCard = Boolean(grade) && !more && (!look || Boolean(own));
  /** A frame (`w` by `h`, of a picture `natural`) coloured onto `ctx`; false leaves it to the page. */
  const paint = (ctx: CanvasRenderingContext2D, frame: CanvasImageSource & TexImageSource, natural: [number, number], w: number, h: number, t: number): boolean => {
    const card = own || byCard ? gradeGl() : null;
    const over = byCard ? grade!.passes(t) : null;
    if (!card || (!own && !over)) return false;
    let from: TexImageSource = frame;
    for (const [passes, how] of [[own, {}], [over, over && { place: placeIn(natural[0], natural[1], grade!.shape[0], grade!.shape[1], transformAt(layer.transform, layer.keys, t)), split: grade!.split }]] as const) {
      if (!passes) continue;
      if (!card.draw(from, w, h, passes, how ?? {})) return false;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(card.canvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      from = ctx.canvas;
    }
    return true;
  };
  return { own, byCard, paint, fx: own ? { ...layer, look: undefined } : layer };
};

/** An image or solid colour clip: one picture, placed, cropped, keyed and faded like a video clip's. */
const StillLayer: React.FC<{ layer: InsertLayer; clock: ReviewClock }> = ({ layer, clock }) => {
  const url = useObjectUrl(layer.file);
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const grade = useContext(GradeContext);
  const card = useCard(layer, grade);
  const picture = useRef<HTMLCanvasElement>(null);
  const drawnWith = useRef<unknown[]>([]);
  const fxId = `fx-${layer.id}`;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const spans = useEffectSpan(layer, () => ({ size: size && { width: size.w, height: size.h }, frame: { width: box.current?.offsetWidth || 1600, height: box.current?.offsetHeight || 900 } }));
  const moving = hasKeys(layer.keys, TRANSFORM_KEYS) || isTilted(layer.transform) || hasFx(card.fx);
  const cropKeyed = hasKeys(layer.keys, CROP_KEYS);
  const onCard = Boolean(card.own || card.byCard);
  /** The picture through the card, on a canvas laid as the image is; drawn again only when what it does has changed. */
  const colour = (t: number): boolean => {
    const v = img.current;
    const c = picture.current;
    if (!onCard || !v?.complete || !v.naturalWidth || !c) return false;
    const over = card.byCard ? grade!.passes(t) : null;
    if (!card.own && !over) return false;
    const follows = over?.some((p) => p.steps.some((s) => s.kind === 'merge' && s.window)) ? t : 0;
    const now = [url, card.own, card.byCard && grade, over && grade!.filter(t), follows, layer.transform];
    if (now.every((x, i) => x === drawnWith.current[i]) && c.width > 1) return true;
    const w = Math.min(1920, v.naturalWidth);
    const h = Math.max(1, Math.round((w * v.naturalHeight) / v.naturalWidth));
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    const ctx = c.getContext('2d');
    if (!ctx) return false;
    // At the canvas's own size first: the card takes its source as large as it draws.
    ctx.globalCompositeOperation = 'copy';
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(v, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    if (!card.paint(ctx, c, [v.naturalWidth, v.naturalHeight], w, h, t)) return false;
    drawnWith.current = now;
    return true;
  };
  const follow = (t: number) => {
    const b = box.current;
    const v = img.current;
    if (!b || !v) return;
    const coloured = colour(t);
    const styled = picture.current ? [v.style, picture.current.style] : [v.style];
    if (picture.current) {
      const shown = coloured ? 'inherit' : 'hidden';
      if (picture.current.style.visibility !== shown) picture.current.style.visibility = shown;
    }
    const bare = coloured ? 'hidden' : '';
    if (v.style.visibility !== bare) v.style.visibility = bare;
    const shownPart = revealCss(layer, t, b.offsetWidth || undefined);
    const alpha = layerAlpha(layer, t) * (shownPart.opacity ?? 1);
    b.style.opacity = String(alpha);
    b.style.visibility = alpha > 0 ? 'visible' : 'hidden';
    const dip = [dipCss(layerDip(layer, t)), shownPart.filter ?? '', !(coloured && card.byCard) && grade?.passes(t) ? grade.filter(t) : ''].filter(Boolean).join(' ');
    if (b.style.filter !== dip) b.style.filter = dip;
    if (b.style.clipPath !== shownPart.clipPath) b.style.clipPath = shownPart.clipPath;
    if (b.style.transform !== shownPart.transform) b.style.transform = shownPart.transform;
    if (moving) {
      const p = pictureAt(card.fx, t, b, svg.current, fxId);
      for (const s of styled) {
        s.transform = p.css;
        if (s.filter !== p.filter) s.filter = p.filter;
      }
    }
    if (cropKeyed) {
      const k = cropAt(layer.crop, layer.keys, t);
      for (const s of styled) s.clipPath = `inset(${k.top * 100}% ${k.right * 100}% ${k.bottom * 100}% ${k.left * 100}%)`;
    }
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, follow);
  useEffect(() => follow(clock.getLiveTime?.() ?? clock.currentTime));
  if (!url) return null;
  const { zoom, x, y, rotation } = layer.transform;
  const c = layer.crop;
  const place: React.CSSProperties = {
    width: size ? `min(100cqw, ${(size.w / size.h) * 100}cqh)` : '100cqw',
    aspectRatio: size ? `${size.w} / ${size.h}` : undefined,
    objectFit: 'fill',
    // A mask: the same shape the MP4 cuts (a small picture of it, stretched over the clip's picture).
    ...(layer.mask && { WebkitMaskImage: maskCss(layer.mask).maskImage, maskImage: maskCss(layer.mask).maskImage, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }),
    clipPath: cropKeyed ? undefined : c.left || c.right || c.top || c.bottom ? `inset(${c.top * 100}% ${c.right * 100}% ${c.bottom * 100}% ${c.left * 100}%)` : undefined,
    transform: moving ? undefined : zoom !== 1 || x || y || rotation ? `translate(${x * 100}cqw, ${y * 100}cqh) rotate(${rotation}deg) scale(${zoom})` : undefined,
    ...((spans || onCard) && { gridArea: '1 / 1' }),
  };
  return (
    <div ref={box} className="absolute inset-0 grid place-items-center pointer-events-none" style={{ visibility: 'hidden', mixBlendMode: layer.blend ? (BLEND_CSS[layer.blend] as React.CSSProperties['mixBlendMode']) : undefined }}>
      <ClipFxSvg id={fxId} layer={card.fx} svgRef={svg} aspect={size ? size.w / size.h : undefined} />
      {spans && <VideoEffects spans={spans} clock={clock} video={() => img.current} follow />}
      <img
        ref={img}
        src={url}
        alt=""
        draggable={false}
        onLoad={(e) => {
          const v = e.currentTarget;
          if (v.naturalWidth) setSize({ w: v.naturalWidth, h: v.naturalHeight });
          follow(clock.getLiveTime?.() ?? clock.currentTime);
        }}
        className="block max-w-none"
        style={place}
      />
      {onCard && <canvas ref={picture} data-still-frame="" aria-hidden="true" className="block max-w-none" style={place} />}
    </div>
  );
};

/** One clip's picture over the frame: fitted, cropped, zoomed, turned, moved, and faded as the clock goes. */
const ClipLayer: React.FC<{ layer: InsertLayer; clock: ReviewClock }> = ({ layer, clock }) => {
  const { url, reopen, making } = useVideoUrl(layer.file);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Its light copy, when that is what plays, is let go: then the clip itself plays.
  const opening = useOpenAgain(url, { load: () => video.current?.load(), reopen, gaveUp: () => void lightCopies.refuse(layer.file) });
  // The video plays hidden; what is seen is its frames on a canvas (components/useFrameCanvas.ts), each styled the same.
  // While the graphics card draws the looks, a clip's own frames go through it; one with effects of its own is coloured by the page's filter, which comes near.
  const grade = useContext(GradeContext);
  const live = useRef(clock.currentTime);
  const card = useCard(layer, grade);
  const { own, byCard } = card;
  const { canvas: picture, draw: drawFrame } = useFrameCanvas(video, clock.isPlaying, url, (ctx, frame, w, h) => card.paint(ctx, frame, [frame.videoWidth, frame.videoHeight], w, h, live.current));
  const drawnWith = useRef('');
  // The look itself was changed while it stands.
  useEffect(() => {
    if (!clock.isPlaying) drawFrame();
  }, [grade, byCard, own]);
  const svg = useRef<SVGSVGElement>(null);
  const fxId = `fx-${layer.id}`;
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const followState = useRef(createFollowState());
  const spans = useEffectSpan(layer, () => ({ size: size && { width: size.w, height: size.h }, frame: { width: box.current?.offsetWidth || 1600, height: box.current?.offsetHeight || 900 } }));
  const drawn = useRef<VideoEffectsHandle>(null);
  const watch = useVideoWatch('a clip on a track', url, () => video.current);
  const moving = hasKeys(layer.keys, TRANSFORM_KEYS) || isTilted(layer.transform) || hasFx(card.fx);
  const cropKeyed = hasKeys(layer.keys, CROP_KEYS);
  // A speed ramp: its file's time at each moment, in the same steps the MP4 takes.
  const passes = useMemo(() => (layer.person ? [{ ...layer.person, id: layer.id, start: layer.start, end: layer.end }] : null), [layer.person, layer.id, layer.start, layer.end]);
  const steps = useMemo(() => (layer.ramp ? rampSteps(layer.ramp, Math.max(0.01, layer.end - layer.start)) : null), [layer.ramp, layer.start, layer.end]);
  const follow = (t: number) => {
    const b = box.current;
    const v = video.current;
    if (!b || !v) return;
    live.current = t;
    const styled = picture.current ? [v.style, picture.current.style] : [v.style];
    const shownPart = revealCss(layer, t, b.offsetWidth || undefined);
    const alpha = layerAlpha(layer, t) * (shownPart.opacity ?? 1);
    b.style.opacity = String(alpha);
    b.style.visibility = alpha > 0 ? 'visible' : 'hidden';
    const near = grade?.passes(t) ? grade.filter(t) : '';
    // Another look on, or none any more: the frame that stands is drawn again.
    if (byCard && near !== drawnWith.current) {
      drawnWith.current = near;
      if (!clock.isPlaying) drawFrame();
    }
    const dip = [dipCss(layerDip(layer, t)), shownPart.filter ?? '', byCard ? '' : near].filter(Boolean).join(' ');
    if (b.style.filter !== dip) b.style.filter = dip;
    // A wipe, slide or iris coming in: what of the frame it shows, and where it is.
    if (b.style.clipPath !== shownPart.clipPath) b.style.clipPath = shownPart.clipPath;
    if (b.style.transform !== shownPart.transform) b.style.transform = shownPart.transform;
    if (moving) {
      // Keyframed (or turned in depth, or with effects): its size, place and filter at this frame.
      const p = pictureAt(card.fx, t, b, svg.current, fxId);
      for (const s of styled) {
        s.transform = p.css;
        if (s.filter !== p.filter) s.filter = p.filter;
      }
    }
    if (cropKeyed) {
      const k = cropAt(layer.crop, layer.keys, t);
      for (const s of styled) s.clipPath = `inset(${k.top * 100}% ${k.right * 100}% ${k.bottom * 100}% ${k.left * 100}%)`;
    }
    const inside = t >= layer.start && t < layer.end;
    const duration = v.duration || 0;
    const raw = layer.freeze ? layer.from : steps ? layer.from + rampSource(steps, Math.max(0, t - layer.start)) : layer.from + Math.max(0, t - layer.start) * layer.speed;
    // For the watch: a speed ramp may hold a frame on purpose, so one is not expected to move.
    watch.expected.current = { playing: clock.isPlaying && inside && !layer.freeze && !steps && layer.speed > 0.1 && !(duration && raw >= duration - 0.05), clock: t };
    opening.moved(t);
    if (v.readyState < 1 || v.seeking) return;
    // Past its file's end (a dissolve's tail) it holds the last frame.
    const target = Math.max(0, Math.min(raw, duration > 0 ? duration - 0.04 : raw));
    // The clock stopped while playing (its audio is waiting): hold this frame, no seek, until it moves.
    if (clockStalled(followState.current, t, clock.isPlaying && inside)) {
      if (!v.paused) v.pause();
      return;
    }
    const playing = clock.isPlaying && inside && !layer.freeze && raw < duration - 0.05;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    // Small drift: a touch faster or slower, as an editor's viewer does; a seek only for a jump.
    const base = Math.min(16, Math.max(0.0625, clock.playbackRate * (layer.ramp ? rampSpeedAt(layer.ramp, t - layer.start) : layer.speed)));
    followClock(v, target, playing, base, followState.current, performance.now(), duration > 0 ? duration - 0.04 : Number.POSITIVE_INFINITY);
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
  const place: React.CSSProperties = {
    width: size ? `min(100cqw, ${(size.w / size.h) * 100}cqh)` : '100cqw',
    aspectRatio: size ? `${size.w} / ${size.h}` : undefined,
    objectFit: 'fill',
    // A mask: the same shape the MP4 cuts (a small picture of it, stretched over the clip's picture).
    ...(layer.mask && { WebkitMaskImage: maskCss(layer.mask).maskImage, maskImage: maskCss(layer.mask).maskImage, WebkitMaskSize: '100% 100%', maskSize: '100% 100%' }),
    clipPath: cropKeyed ? undefined : c.left || c.right || c.top || c.bottom ? `inset(${c.top * 100}% ${c.right * 100}% ${c.bottom * 100}% ${c.left * 100}%)` : undefined,
    // Keyframed, follow() sets it every frame.
    transform: moving ? undefined : zoom !== 1 || x || y || rotation ? `translate(${x * 100}cqw, ${y * 100}cqh) rotate(${rotation}deg) scale(${zoom})` : undefined,
    gridArea: '1 / 1',
  };
  return (
    <div ref={box} className="absolute inset-0 grid place-items-center pointer-events-none" style={{ visibility: 'hidden', mixBlendMode: layer.blend ? (BLEND_CSS[layer.blend] as React.CSSProperties['mixBlendMode']) : undefined }}>
      <ClipFxSvg id={fxId} layer={card.fx} svgRef={svg} aspect={size ? size.w / size.h : undefined} />
      <video
        ref={video}
        src={url}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (opening.opened()) noteVideo('a clip on a track', url, 'it was opened again and plays', v);
          v.muted = true;
          if (v.videoWidth) setSize({ w: v.videoWidth, h: v.videoHeight });
          follow(clock.getLiveTime?.() ?? clock.currentTime);
        }}
        onSeeked={() => {
          seekLanded(followState.current);
          follow(clock.getLiveTime?.() ?? clock.currentTime);
        }}
        onError={(e) => {
          noteVideo('a clip on a track', url, videoErrorText(e.currentTarget.error), e.currentTarget);
          // It had opened, and a jump in it failed: opened again, it comes back to the clock by itself.
          if (revive(e.currentTarget)) followState.current = createFollowState();
          else opening.failed(e.currentTarget.readyState >= 1 ? clock.getLiveTime?.() ?? clock.currentTime : null);
        }}
        className="clip-video invisible block max-w-none"
        style={place}
      />
      <canvas ref={picture} data-clip-frame="" aria-hidden="true" className="block max-w-none" style={place} />
      {making !== null && (
        <p role="status" className="[grid-area:1/1] max-w-full truncate rounded bg-black/80 px-3 py-1.5 text-[12px] text-slate-200">
          Making a light copy to show it · {Math.round(making * 100)}%
        </p>
      )}
      {spans && <VideoEffects ref={drawn} spans={spans} clock={clock} video={() => video.current} follow />}
      {passes && <PersonGrade passes={passes} clock={clock} video={() => video.current} over={() => drawn.current?.picture() ?? null} follow aspect={size ? size.w / size.h : undefined} />}
    </div>
  );
};

/** A still's look on its lane: the picture repeated (an image, a colour), or a blur box's soft stripes. */
const StillStrip: React.FC<{ clip: VideoInsert; view: 'film' | 'ends' | 'name' }> = ({ clip, view }) => {
  const url = useObjectUrl(clip.file);
  if (view === 'name') return null;
  if (clip.still === 'blur')
    return <span className="absolute inset-0" style={{ background: 'repeating-linear-gradient(135deg, rgba(125,211,252,.28) 0 6px, rgba(125,211,252,.08) 6px 12px)' }} />;
  if (clip.still === 'solid') return <span className="absolute inset-0" style={{ background: clip.color ?? '#000' }} />;
  return url ? <span className="absolute inset-0 bg-black/60" style={{ backgroundImage: `url(${url})`, backgroundSize: 'auto 100%', backgroundRepeat: view === 'ends' ? 'no-repeat' : 'repeat-x' }} /> : null;
};

/** How far ahead (and behind) of the playhead a clip's picture is made ready, seconds. */
const MOUNT_AHEAD = 2;

/**
 * The clips over the source picture, as the MP4 draws them: every shown clip
 * near the playhead in a layer of its own, bottom track first, so a smaller,
 * see-through or fading clip shows the ones under it.
 */
/**
 * The picked blur box on the picture: a dashed frame to drag (its place; a
 * keyframe at the playhead once its place is keyed) and a corner to size it.
 */
const BlurBoxEditor: React.FC<{ clip: VideoInsert; clock: ReviewClock; limit: number; onChange: (clip: VideoInsert) => void }> = ({ clip, clock, limit, onChange }) => {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'size'; x: number; y: number; w: number; h: number; px: number; py: number; rect: DOMRect } | null>(null);
  const t = clock.getLiveTime?.() ?? clock.currentTime;
  const end = videoInsertEnd(clip, limit);
  if (!(t >= clip.start && t < end)) return null;
  const keys = cleanKeys(clip.keys);
  const kt = t - keyBase(clip);
  const at = transformAt({ zoom: 1, x: clip.transform?.x ?? 0, y: clip.transform?.y ?? 0, rotation: 0 }, keys, kt);
  const size = blurBoxOf(clip);
  const place = (x: number, y: number, w: number, h: number) => {
    const el = frame.current;
    if (!el) return;
    el.style.left = `${(0.5 + x - w / 2) * 100}%`;
    el.style.top = `${(0.5 + y - h / 2) * 100}%`;
    el.style.width = `${w * 100}%`;
    el.style.height = `${h * 100}%`;
  };
  const next = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return null;
    const dx = (e.clientX - d.px) / d.rect.width;
    const dy = (e.clientY - d.py) / d.rect.height;
    if (d.mode === 'move') return { x: Math.min(0.5, Math.max(-0.5, d.x + dx)), y: Math.min(0.5, Math.max(-0.5, d.y + dy)), w: d.w, h: d.h };
    return { x: d.x, y: d.y, w: Math.min(1, Math.max(0.02, d.w + dx * 2)), h: Math.min(1, Math.max(0.02, d.h + dy * 2)) };
  };
  const start = (mode: 'move' | 'size') => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = frame.current?.parentElement?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, x: at.x, y: at.y, w: size.w, h: size.h, px: e.clientX, py: e.clientY, rect };
  };
  const move = (e: React.PointerEvent) => {
    const n = next(e);
    if (n) place(n.x, n.y, n.w, n.h);
  };
  const up = (e: React.PointerEvent) => {
    const n = next(e);
    drag.current = null;
    if (!n) return;
    let out: VideoInsert = { ...clip, box: { w: n.w, h: n.h } };
    if (keys?.x?.length || keys?.y?.length) {
      // Its place is keyed: the move goes into a keyframe at the playhead.
      let k = keys;
      if (keys?.x?.length) k = withKey(k, 'x', kt, n.x);
      if (keys?.y?.length) k = withKey(k, 'y', kt, n.y);
      out = { ...out, keys: k ?? undefined, transform: { ...clip.transform, ...(keys?.x?.length ? {} : { x: n.x }), ...(keys?.y?.length ? {} : { y: n.y }) } };
    } else out = { ...out, transform: { ...clip.transform, x: n.x, y: n.y } };
    onChange(out);
  };
  return (
    <div
      ref={frame}
      role="button"
      aria-label="Blur box: drag to move it, drag its corner to size it"
      title="Blur box: drag to move it (a keyframe at the playhead once its place is keyed) · drag the corner to size it"
      className="absolute pointer-events-auto border-[1.5px] border-dashed border-amber-300 rounded-[3px] cursor-move touch-none"
      style={{ left: `${(0.5 + at.x - size.w / 2) * 100}%`, top: `${(0.5 + at.y - size.h / 2) * 100}%`, width: `${size.w * 100}%`, height: `${size.h * 100}%` }}
      onPointerDown={start('move')}
      onPointerMove={move}
      onPointerUp={up}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span
        aria-hidden="true"
        className="absolute -right-[5px] -bottom-[5px] w-[10px] h-[10px] bg-amber-300 border border-amber-900 rounded-[2px] cursor-nwse-resize"
        onPointerDown={start('size')}
        onPointerMove={move}
        onPointerUp={up}
      />
    </div>
  );
};

export const VideoInsertPicture: React.FC<{
  clips: VideoInsert[];
  limit: number;
  clock: ReviewClock;
  tracks?: VideoTracks | null;
  /** The clip picked on its lane, and how to save it: a blur box gets a frame to drag on the picture. */
  picked?: { id: string; onChange: (clip: VideoInsert) => void } | null;
  /** Only the clips that keep their own colour, or only the others: the first go over the picture's colour, the rest under it. */
  own?: boolean;
}> = ({ clips, limit, clock, tracks, picked = null, own }) => {
  const layers = useMemo(() => insertLayers(clips, limit, tracks).filter((l) => own === undefined || Boolean(l.ownColor) === own), [clips, limit, tracks, own]);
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
        l.still === 'blur' ? <BlurLayer key={l.id} layer={l} clock={clock} /> : l.still ? <StillLayer key={l.id} layer={l} clock={clock} /> : <ClipLayer key={l.id} layer={l} clock={clock} />
      ))}
      {(() => {
        const clip = picked ? clips.find((c) => c.id === picked.id) : null;
        return clip?.still === 'blur' && picked ? <BlurBoxEditor key={`${clip.id}`} clip={clip} clock={clock} limit={limit} onChange={picked.onChange} /> : null;
      })()}
    </div>
  );
};


import {AudioWaveform,Undo2,Redo2,Sparkles,Languages,PanelTop,Folder,Settings2} from 'lucide-react'
import {Angles,CompoundTimeline} from './StudioTimeline'
import {StudioBar,StudioMixer,type Workspace,type StudioMonitor} from './VideoStudio'
import {CompEditor} from './CompEditor'
import {buildPreset} from '../services/comp/presets'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTextPart } from '../services/textPartPick';
import { createPortal } from 'react-dom';
import { Activity, Layers, ArrowDownToLine, ArrowRightToLine, Eye, EyeOff, Captions, CaptionsOff, AudioLines, ScanText, Check, Ellipsis, ZoomIn, Merge, Trash2, Lock, Music, Columns2, Film, Tag, Loader2, Maximize, Minimize, Minus, Palette, SquareDashed, Plus, RotateCcw, Scissors, SlidersHorizontal, Subtitles, TriangleAlert, Type, X, Crop, LayoutTemplate, PersonStanding, ChevronDown, FolderOpen, Contrast, Camera, Blend, Move, Grid3x3, Copy, Link2, Unlink2, FileVideo, Orbit, Smartphone, MousePointer2, Slice, MapPin, Clock, WholeWord, Search, Star, ArrowLeft, PanelLeft, PanelRight, SlidersVertical, SkipBack, SkipForward, Play, Pause, ArrowUp, ArrowDown, ClipboardPaste, CopyPlus, ListChecks, Pencil } from 'lucide-react';
import type { SrtOptions } from '../services/srtService';
import { CaptionPresetBar } from './CaptionPresetBar';
import { TextPanel } from './TextPanel';
import { TitlesPanel, TITLE_BEHIND, findTitles, titleKindCounts, titleMaker, type MakeText, type TitleKind } from './TitlesPanel';
import { LibrarySubBar, LibrarySubList, SUB_LIST_WIDTH, type LibrarySub } from './LibrarySubList';
import { MotionInspector, MotionLibrary, MOTION_KINDS, findMotions, motionKindCounts, type MotionTarget } from './MotionPanel';
import { CaptionWordsCard } from './CaptionWordsCard';
import { captionTune, MotionTuneCards, withCaptionTune, type MotionTune } from './MotionTuneCards';
import { presetById } from '../services/motion/play';
import { FramePanel, FramedPicture } from './FramePanel';
import { MediaBin } from './MediaBin';
import { ClipPanel } from './ClipPanel';
import { MultiClipPanel } from './MultiClipPanel';
import { AttributeBar, ClipAttributeBar, ClipFilePanel, ClipLooksPanel, copyClipAttributes, type ClipAttributes } from './ClipExtras';
import { FiltersPage, LookInspector, LookLaneBody, findLooks } from './LookPanels';
import { TransitionsPage, V1CutFxList, findTransitions } from './TransitionsPage';
import { draggingCard, idsOf, useLibraryMarks, type MarkKind } from './LibraryMarks';
import { MainTransformPanel } from './MainTransformPanel';
import { EASES, KeyEaseMenu } from './KeyedRange';
import { ColourScopes } from './ColourScopes';
import { markerHue, markerName, newMarker, sortMarkers } from './TimelineMarkers';
import { lookAt, lookDef, lookMath, newLook, type LookId, type VideoLook } from '../services/videoLooks';
import { setCutFx, type CutFx, type CutFxKind } from '../services/cutFx';
import { TextMotionCanvas } from './TextMotionCanvas';
import { snapshotName, snapshotPng } from '../services/videoSnapshot';
import { saveFileAs } from '../services/saveFile';
import { SourceViewer, type SourceMarks } from './SourceViewer';
import { centreAt, cropOrigin, cropSize, type VideoFrame } from '../services/videoFrame';
import { flatMaster } from '../services/videoEdit'
import { clearPreviewCache } from '../services/comp/item'
import { newTextItem, setTextKey, TEXT_EFFECTS, TEXT_TITLES, type TextItem } from '../services/textOverlay';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { useLiveFrame } from './useLiveTime';
import { PageScrollLock } from './usePageScrollLock';
import { useDubDrag, type DubDragFeed } from './useDubDrag';
import type { SyncEdits } from '../services/syncEditModel';
import { shadeOf } from './lineColors';
import type { DubLineActions, ExtraLane, LaneClock, PickedDubLine, TrackView, VideoTimelineBridge } from './SyncEditTimeline';
import { formatTimecode, PLAYHEAD_RED, TimecodeField, useTimecodeFps } from './TimelineControls';
import { Select } from './Select';
import { MixMeters } from './MixMeters';
import { fpsLabel } from '../services/timecode';
import { nextShuttleSpeed, stepFrames, timecodeFps } from '../services/timecode';
import { DubLineHeadActions, DubLineInspector } from './DubLineInspector';
import { easeAt, keyTimes, moveKeyTime, withEase } from '../services/videoEdit';
import { joinV1, keptLength as keptSeconds, skipRemoved, splitV1, splitV1AtShots, toggleV1Piece, v1Pieces, compoundMembers, makeCompound, breakCompound, tidyCompounds, type VideoSpan } from '../services/videoEdit';
import {pictureEdl} from '../services/editWorkspace'
import { useDetachedPanel,useOptimizedMedia } from './EditTools'
import { ProxyChip, ShotsCard, useReframer, useShotFinder, useTextTracker, useVideoProxy } from './AutoTools';
import { openHiddenVideo, seekVideo } from '../services/personCutout';
import { DEFAULT_VIDEO_MIX, insertFrom, type TransitionKind, mediaKey, captionIndexAt, captionWordTimes, holdCaptionGaps, DEFAULT_BRIDGE_SECONDS, type CaptionHold, fitCaptionsToVoice, captionsOutsideTrim, captionZoneAt, clampTrim, dragCaption, isTrimmed, isMoved, hasKeys, transformAt, MIN_TRIM_SECONDS, thumbTimes, insertTrack, videoInsertEnd, type ClipTransform, type ClipKeys, type CaptionZone, type MediaItem, type VideoInsert, type VideoMix, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import { PopupMenu, useVideoInsertLanes, VideoInsertPicture, type MenuItem } from './VideoInsertLane';
import { MOTION_LABEL, PLACEMENT_LABEL, TITLE_ANIM_LABEL } from '../services/visualDirector';
import { PersonLaneBody, PersonLaneHead, useBehindSpans, usePersonPrepare } from './PersonLane';
import type { PersonCut } from './CaptionLook';
import type { ChangeVideoInserts } from '../services/videoInsertAudio';
import { SubtitleEditor, loadMaxCps } from './SubtitleEditor';
import type { EditedSubtitle, TimelineNote } from '../types';
import { mergeSubtitles, splitSubtitleAt, subtitleStats, type WordTime } from '../services/subtitleEdits';
import { CaptionOverlay, SAFE_PLATFORMS, type SafePlatform, type WordTimingState } from './CaptionLook';
import { ScreenBoxes, ScreenTextInspector, ScreenTextPanel, useScreenText } from './ScreenTextPanel';
import { CopyAnimationCard, languageName } from './CopyAnimationCard';
import { ReferenceViewer } from './ReferenceViewer';
import { copyLanes } from '../services/motionCopy';
import type { ScreenTextState, ScriptPair } from '../services/screenText';
import { StylePanel, findCaptionLooks } from './StylePanel';
import { ChangedNote, InspectorCard, InspectorIdentity, InspectorRange, InspectorTabs, useChangedCount } from './InspectorCard';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { CAPTION_PRESETS, captionPresets, lookPatch, styleForCue, type CaptionStyle } from '../services/captionStyle';
import type { SaidWord, VideoGenerations } from '../services/videoEdit';
import { KineticFromSpeech } from './KineticFromSpeech';
import { spacingRem, type AppSpacing } from '../services/appSpacing';
import { useAppSpacing } from './AppSize';
import { frameFromVideo } from './GenerateBoxes';

/** Where a right-click on the caption or text tracks was, and on what: a caption, a text, or a track (its name or an empty spot). */
type LaneMenuAt = { x: number; y: number; t: number; head?: boolean } & (
  | { kind: 'caption'; index: number }
  | { kind: 'text'; id: string }
  | { kind: 'captions' }
  | { kind: 'texts'; lane: 'front' | 'behind' | 'screen'; copy?: string }
);

/*
 * Video edit: the dubbed video, its audio and its captions in one window over
 * the Dub step. The picture plays on the player's clock like the review
 * video; the audio is Edit timing itself, handed in as `timeline`; the video
 * and the captions are two more lanes on that timeline's clock.
 */

/** 125.4 -> "2:05", 3725 -> "1:02:05" */
const formatClock = (seconds: number) => {
  const t = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** 62.5 -> "1:02.5", for caption times. */
const formatCaptionTime = (seconds: number) => {
  const t = Math.max(0, seconds);
  const m = Math.floor(t / 60);
  return `${m}:${(t % 60).toFixed(1).padStart(4, '0')}`;
};

/** Waits for `event` on `el`, or gives up after `ms` so one stuck seek never stops the rest. */
const once = (el: HTMLElement, event: string, ms = 4000) =>
  new Promise<void>((resolve) => {
    const done = () => {
      el.removeEventListener(event, done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    el.addEventListener(event, done);
  });

type Thumb = { t: number; src: string };

/** Each lane's own height (px), as Resolve's Edit page: thin picture tracks, captions a little taller. Dragging a track's bottom edge changes it. */
const VIDEO_LANE_HEIGHT = 54;
const CAPTION_LANE_HEIGHT = 48;
const TEXT_LANE_HEIGHT = 26;
/** The speeds [ and ] step through, as the speed list had them. */
const PLAY_RATES = [0.75, 1, 1.25, 1.5];
/** How tall the video's stills are taken (px): sharp up to a track dragged about this tall. */
const THUMB_HEIGHT = 180;
/** T1, Person and T2 fold into one row on the timeline while texts stand behind the person. */
const TEXT_GROUP = { id: 'textPerson', label: 'Text & person' };

/**
 * Stills along the video for its lane, taken once per video from a hidden
 * copy of it, a few at a time so the lane fills in as they come. Small JPEGs,
 * so even a long video's strip stays light.
 */
const useVideoThumbs = (url: string) => {
  const [thumbs, setThumbs] = useState<Thumb[]>([]);
  const [duration, setDuration] = useState(0);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    let live = true;
    setThumbs([]);
    setDuration(0);
    setSize(null);
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    video.src = url;
    const canvas = document.createElement('canvas');
    const run = async () => {
      if (video.readyState < 1) await once(video, 'loadedmetadata', 15000);
      if (!live || !Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) return;
      setDuration(video.duration);
      setSize({ width: video.videoWidth, height: video.videoHeight });
      const h = THUMB_HEIGHT;
      canvas.height = h;
      canvas.width = Math.round((h * video.videoWidth) / video.videoHeight) || Math.round((h * 16) / 9);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const out: Thumb[] = [];
      for (const t of thumbTimes(video.duration)) {
        if (!live) return;
        video.currentTime = t;
        await once(video, 'seeked');
        if (!live) return;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          out.push({ t, src: canvas.toDataURL('image/jpeg', 0.75) });
        } catch {
          return;
        }
        if (out.length % 6 === 0) setThumbs([...out]);
      }
      if (live) setThumbs(out);
    };
    run().catch((err) => console.warn('Could not take stills from the video:', err));
    return () => {
      live = false;
      video.removeAttribute('src');
      video.load();
    };
  }, [url]);
  return { thumbs, duration, size };
};

/** How the V1 lane draws the video: stills all along, the first and last only, or its name only. */
type LaneView = 'film' | 'ends' | 'name';
const LANE_VIEW_KEY = 'dhvani.videoEdit.laneView';
const LANE_VIEWS: { id: LaneView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'film', label: 'Filmstrip', icon: Film },
  { id: 'ends', label: 'Head and tail', icon: Columns2 },
  { id: 'name', label: 'Name only', icon: Tag },
];

/**
 * The video's clip on V1. Stills keep the video's own shape, side by side as
 * many as fit, each the one nearest its place: zooming in shows more of them,
 * never a stretched one.
 */
const FilmStrip: React.FC<{
  clock: LaneClock;
  thumbs: Thumb[];
  duration: number;
  aspect: number;
  name: string;
  view: LaneView;
}> = ({ clock, thumbs, duration, aspect, name, view }) => {
  const { pct, windowStart, windowSeconds, ahead, behind = 0 } = clock;
  const ref = useRef<HTMLDivElement>(null);
  const [laneWidth, setLaneWidth] = useState(0);
  // The lane's height too: a track dragged taller draws bigger stills.
  const [laneHeight, setLaneHeight] = useState(VIDEO_LANE_HEIGHT);
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      setLaneWidth(box.width);
      if (box.height > 0) setLaneHeight(box.height);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // The clip's box: from 0 to the video's end, cut by the lane's edges.
  const left = pct(0);
  const right = pct(duration);
  const tileHeight = Math.max(8, laneHeight - 19);
  const tileWidth = Math.max(16, tileHeight * (aspect || 16 / 9));
  const nearest = (t: number) => {
    let best = thumbs[0];
    for (const th of thumbs) if (Math.abs(th.t - t) < Math.abs(best.t - t)) best = th;
    return best;
  };
  const tiles: { t: number; src: string }[] = [];
  if (view === 'film' && thumbs.length > 0 && laneWidth > 0 && duration > 0) {
    const tileSeconds = (tileWidth / laneWidth) * windowSeconds;
    // What a wheel scroll can move into is drawn too: `behind` and `ahead` of the window.
    const first = Math.max(0, Math.floor((windowStart - behind) / tileSeconds));
    const last = Math.ceil((windowStart + windowSeconds + ahead) / tileSeconds);
    for (let k = first; k <= last && k * tileSeconds < duration; k++) tiles.push({ t: k * tileSeconds, src: nearest(k * tileSeconds + tileSeconds / 2).src });
  }
  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none">
      {duration > 0 && (
        <div
          className="absolute top-0.5 bottom-0.5 rounded-[1px] overflow-hidden border border-black/70 bg-[#2a3d52]"
          style={{ left: `${left}%`, width: `${right - left}%` }}
        >
          {tiles.map((tile) => (
            <span
              key={tile.t}
              className="absolute top-0 bottom-[15px] bg-cover bg-center border-r border-black/60"
              style={{ left: `${((tile.t / duration) * 100).toFixed(4)}%`, width: tileWidth, backgroundImage: `url(${tile.src})` }}
            />
          ))}
          {view === 'ends' && thumbs.length > 0 && (
            <>
              <span className="absolute left-0 top-0 bottom-[15px] bg-cover bg-center border-r border-black/60" style={{ width: tileWidth, backgroundImage: `url(${thumbs[0].src})` }} />
              <span className="absolute right-0 top-0 bottom-[15px] bg-cover bg-center border-l border-black/60" style={{ width: tileWidth, backgroundImage: `url(${thumbs[thumbs.length - 1].src})` }} />
            </>
          )}
          <span
            // The clip's name on a blue band under its pictures, as Resolve's Edit page shows it (Mock A, 2026-12-10).
            className={`absolute left-0 right-0 bottom-0 px-1.5 text-[11px] leading-[15px] truncate text-[#e3edff] bg-[#2f62b3] ${view === 'name' ? 'top-0 flex items-center' : 'h-[15px]'}`}
          >
            {name}
          </span>
        </div>
      )}
      {thumbs.length === 0 && view !== 'name' && <span className="absolute inset-0 flex items-center px-2 text-[10.5px] text-slate-500">Reading the video…</span>}
    </div>
  );
};

/** The Program's zoom: z times the fitted picture, its middle moved by x/y shares of the stage. */
type ProgramView = { z: number; x: number; y: number };
const FIT: ProgramView = { z: 1, x: 0, y: 0 };
const MAX_ZOOM = 8;
/** Smaller than Fit too, as a grading viewer zooms out: the picture shrinks inside the stage. */
const MIN_ZOOM = 0.1;
const isFit = (v: ProgramView) => v.z === 1 && v.x === 0 && v.y === 0;
/**
 * Bigger than Fit: never moved so far that the stage shows past the picture's edge.
 * Smaller: never moved past the stage's edge. Fitted again at 1×.
 */
const clampView = (v: ProgramView): ProgramView => {
  if (Math.abs(v.z - 1) <= 0.001) return FIT;
  const room = Math.abs(v.z - 1) / 2;
  return { z: v.z, x: Math.max(-room, Math.min(room, v.x)), y: Math.max(-room, Math.min(room, v.y)) };
};

/**
 * The caption on screen as the player plays: its index, re-rendering only when
 * it changes. (A time rounded to 0.05 s re-rendered the whole window twenty
 * times a second while playing, which shook the picture and the playhead.)
 */
const useCaptionAt = (captions: EditedSubtitle[], clock: ReviewClock) => {
  const [index, setIndex] = useState(() => captionIndexAt(captions, clock.currentTime));
  const lastTime = useRef(clock.currentTime);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    lastTime.current = t;
    const i = captionIndexAt(captions, t);
    setIndex((prev) => (prev === i ? prev : i));
  });
  // Captions edited while paused: the index follows at once.
  useLayoutEffect(() => {
    const i = captionIndexAt(captions, lastTime.current);
    setIndex((prev) => (prev === i ? prev : i));
  }, [captions]);
  return index;
};

/** A caption being dragged on its lane. */
type CaptionDrag = { index: number; zone: CaptionZone; t0: number; x0: number; moved: boolean; snapWithin: number };

type PanelId = 'fav' | 'media' | 'captions' | 'style' | 'text' | 'motion' | 'titles' | 'filters' | 'transitions' | 'audio' | 'screen';
/** The tracks each page opens the timeline on: its own kind open, the rest in a row each. */
const VIEW_FOR_PANEL: Record<PanelId, TrackView> = {
  fav: 'all',
  media: 'all',
  audio: 'audio',
  captions: 'captions',
  style: 'captions',
  motion: 'captions',
  text: 'text',
  titles: 'text',
  screen: 'text',
  transitions: 'video',
  filters: 'video',
};
/** Top to bottom on the timeline: captions, then texts, then the video tracks, as titles sit over pictures in Resolve. */
const KIND_RANK: Record<string, number> = { captions: 0, text: 1, video: 2 };
/** What the right-hand inspector shows: the thing picked last, or the project when nothing is. */
type Focus = 'clip' | 'text' | 'caption' | 'look' | 'main' | 'audio' | null;
/** The Effects Library's tree, as Resolve's: Favourites, then a group for each kind of thing that goes on the video. */
const LIBRARY_TREE: { heading: string | null; items: PanelId[] }[] = [
  { heading: null, items: ['fav'] },
  { heading: 'Media', items: ['media'] },
  // The captions themselves are the Captions panel's (top bar); their looks stay here, as something put on.
  { heading: 'Captions', items: ['style'] },
  { heading: 'Text', items: ['titles', 'text', 'motion'] },
  { heading: 'Video', items: ['transitions', 'filters'] },
];
type MotionKind = (typeof MOTION_KINDS)[number];
/** The kinds whose own kinds list beside the rail (Mock D). */
type TreeParent = 'titles' | 'motion';
/** What the one search lists, top to bottom (Music & sound is in Media; the tree narrows to it). */
const SEARCH_ORDER: PanelId[] = ['media', 'captions', 'style', 'titles', 'text', 'motion', 'transitions', 'filters'];
/** Favourites and Recently used: each kind of mark, and the page that shows it. */
const MARK_PAGES: [MarkKind, PanelId][] = [
  ['title', 'titles'],
  ['motion', 'motion'],
  ['style', 'style'],
  ['transition', 'transitions'],
  ['look', 'filters'],
];
/** No script lines given (a project without a translation). */
const NO_PAIRS: ScriptPair[] = [];
const NO_TEXTS: TextItem[] = [];
/** The icon rail of kinds down the Library's left side; folded, the Library is only this. */
const TREE_WIDTH = 68;
/** The rail's width at the app's Spacing: it follows the gaps, but never below the room its longest name needs. */
const railWidthAt = (spacing: AppSpacing) => Math.max(60, Math.round((TREE_WIDTH * spacingRem(spacing)) / 0.25));
/** Each kind's name under its icon on the rail. */
const RAIL_NAMES: Partial<Record<PanelId, string>> = {
  fav: 'Favourites',
  media: 'Media',
  audio: 'Sound',
  captions: 'Captions',
  style: 'Styles',
  titles: 'Titles',
  text: 'Texts',
  motion: 'Effects',
  screen: 'Screen',
  transitions: 'Transitions',
  filters: 'Looks',
};
/** What the Inspector's tabs are for each kind of thing picked (and for the project, with nothing picked). */
type InspectorTab = { id: string; label: string; icon: React.ComponentType<{ className?: string }>; hint: string };
const INSPECTOR_TABS: Record<'clip' | 'text' | 'caption' | 'project' | 'main', InspectorTab[]> = {
  main: [
    { id: 'video', label: 'Video', icon: Film, hint: 'V1, the video itself: its size, place and pieces' },
    { id: 'cuts', label: 'Cuts', icon: Blend, hint: 'The effects on V1’s own cuts, where two shots meet' },
  ],
  clip: [
    { id: 'video', label: 'Video', icon: Move, hint: 'Transform, crop, opacity, speed' },
    { id: 'effects', label: 'Looks', icon: Contrast, hint: 'The looks that colour this clip (the Library’s Effects are animations for texts and captions)' },
    { id: 'transition', label: 'Transition', icon: Blend, hint: 'Fades, and the transition from the clip before' },
    { id: 'file', label: 'File', icon: FileVideo, hint: 'The file this clip plays, and how much of it' },
  ],
  text: [
    { id: 'text', label: 'Text', icon: Type, hint: 'The words, their effect, font and colour' },
    { id: 'position', label: 'Position', icon: MapPin, hint: 'Where it sits, and its layer' },
    { id: 'animation', label: 'Animation', icon: Orbit, hint: 'How it comes in, loops and goes' },
    { id: 'time', label: 'Time', icon: Clock, hint: 'When it shows' },
  ],
  caption: [
    { id: 'caption', label: 'Caption', icon: Subtitles, hint: 'Its time, and joining or removing it' },
    { id: 'words', label: 'Words', icon: WholeWord, hint: 'A look for single words' },
    { id: 'style', label: 'Style', icon: Palette, hint: 'The look of every caption' },
    { id: 'motion', label: 'Motion', icon: Orbit, hint: 'How it comes in and goes: length, letter gap, order, curves' },
  ],
  project: [
    { id: 'mp4', label: 'Output', icon: Film, hint: 'What the MP4 will be, what goes in, markers' },
    { id: 'mix', label: 'Mix', icon: SlidersHorizontal, hint: 'The music, the video’s own sound, the dip under the dub' },
    { id: 'captions', label: 'All captions', icon: Subtitles, hint: 'Every caption: how they are cut, how they look and come in (the Captions panel lists them)' },
  ],
};

/** The Effects Library: one width for every kind (drag its edge), kept on this computer; the picture takes the rest. */
const PAGE_WIDTH = 304;
const PAGE_MIN = 245;
const PAGE_MAX = 720;
const PAGE_WIDTH_KEY = 'dhvani.videoEdit.libraryWidth';
/** How captions hold between them, kept on this computer when there are no subtitle settings to keep it in; hold unless changed. */
const HOLD_CAPTIONS_KEY = 'dhvani.videoEdit.holdCaptions';
const readHoldCaptions = (): CaptionHold => {
  try {
    const saved = localStorage.getItem(HOLD_CAPTIONS_KEY);
    return saved === 'off' || saved === 'voice' ? 'voice' : saved === 'bridge' ? 'bridge' : 'hold';
  } catch {
    return 'hold';
  }
};
const writeHoldCaptions = (mode: CaptionHold) => {
  try {
    localStorage.setItem(HOLD_CAPTIONS_KEY, mode === 'voice' ? 'off' : mode);
  } catch {
    // Kept for this session only.
  }
};
const HOLD_NEXT: Record<CaptionHold, CaptionHold> = { voice: 'bridge', bridge: 'hold', hold: 'voice' };
export const HOLD_LABEL: Record<CaptionHold, string> = { voice: 'End with voice', bridge: 'Bridge short gaps', hold: 'Hold till next' };
const readPageWidth = () => {
  try {
    const n = Number(localStorage.getItem(PAGE_WIDTH_KEY));
    return Number.isFinite(n) && n >= PAGE_MIN && n <= PAGE_MAX ? n : PAGE_WIDTH;
  } catch {
    return PAGE_WIDTH;
  }
};
/**
 * The Inspector: one width for everything picked. Unless dragged it has its
 * default width, which follows the window (about a fifth of it, 340–420 px,
 * as DaVinci's). Dragging its left edge sets a width of its own, kept on this
 * computer, until double-click or ↺ gives it the default again (user, 2026-12-19).
 */
const INSPECTOR_WIDTH = 340;
const INSPECTOR_WIDE = 420;
const inspectorDefault = (windowWidth: number) => Math.round(Math.min(INSPECTOR_WIDE, Math.max(INSPECTOR_WIDTH, windowWidth * 0.22)));
const INSPECTOR_MIN = 300;
const INSPECTOR_MAX = 560;
const INSPECTOR_WIDTH_KEY = 'dhvani.videoEdit.inspectorWidth';
/** On a narrow window: the Inspector never narrower than this, the picture never narrower than VIEWER_MIN. */
const INSPECTOR_NARROW = 260;
const VIEWER_MIN = 360;
/** The width dragged to, or null for the default one. */
const readInspectorWidth = (): number | null => {
  try {
    const raw = localStorage.getItem(INSPECTOR_WIDTH_KEY);
    const n = Number(raw);
    return raw !== null && Number.isFinite(n) && n >= INSPECTOR_MIN && n <= INSPECTOR_MAX ? n : null;
  } catch {
    return null;
  }
};
/**
 * Mock C (2026-12-18), as DaVinci's top bar: the Library, the Inspector and the Mix meters each
 * open from a button, kept on this computer. The Library starts closed so the picture has the room;
 * the Inspector starts open; the meters start closed (Mix shows them).
 */
/** The Captions panel (2026-12-19, docs/captions-panel-mocks.html) takes the Library's place on the left, as Resolve's Index does: one or the other. */
/** Screen text (2026-12-19, docs/library-inspector-fix-mock.html) shares the left too: a job of its own, not a thing to add. */
type PanelsShown = { library: boolean; captions: boolean; screen: boolean; suggest: boolean; inspector: boolean; mix: boolean };
const PANELS_KEY = 'dhvani.videoEdit.panels';
const PANELS_START: PanelsShown = { library: true, captions: false, screen: false, suggest: false, inspector: true, mix: true };
const readPanels = (): PanelsShown => {
  try {
    const kept = JSON.parse(localStorage.getItem(PANELS_KEY) ?? 'null') as Partial<PanelsShown> | null;
    return { ...PANELS_START, ...(kept && typeof kept === 'object' ? kept : {}) };
  } catch {
    return PANELS_START;
  }
};
/** As DaVinci's: the Library (left) and the Inspector (right) may run full height, down beside the timeline (user, 2026-12-21). */
type TallPanels = { library: boolean; inspector: boolean };
const TALL_KEY = 'dhvani.videoEdit.tallPanels';
const readTall = (): TallPanels => {
  try {
    const kept = JSON.parse(localStorage.getItem(TALL_KEY) ?? 'null') as Partial<TallPanels> | null;
    return { library: kept?.library === true, inspector: kept?.inspector === true };
  } catch {
    return { library: false, inspector: false };
  }
};
/** DaVinci's own two marks for it: a box with a chevron down (run it full height), a screen over a caret (back up). */
const TallIcon = ({ tall, className }: { tall: boolean; className?: string }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {tall ? (
      <>
        <rect x="2.5" y="2" width="11" height="7" rx="1" />
        <path d="M5.5 14 8 11.5 10.5 14" />
      </>
    ) : (
      <>
        <rect x="2" y="2" width="12" height="12" rx="2" />
        <path d="M5.5 6.75 8 9.25 10.5 6.75" />
      </>
    )}
  </svg>
);
/** V1 as it always was: filling the frame. */
const MAIN_FILL: ClipTransform = { zoom: 1, x: 0, y: 0, rotation: 0 };
/** The inspector beside the rail takes what the picture leaves, between these. */

/** Where the timeline's dragged height is kept, and the least room each part keeps. */
const TIMELINE_HEIGHT_KEY = 'dhvani.videoEdit.timelineHeight';
const MIN_TIMELINE_HEIGHT = 200;
const MIN_STAGE_HEIGHT = 260;

/** How far (px) a press must travel before it is a drag and not a click. */
const DRAG_PX = 3;
/** How near (px) an edge must come to the playhead to land on it. */
const SNAP_PX = 8;

export const VideoEditWindow: React.FC<{
  video: ReviewVideo;
  clock: ReviewClock;
  /** The project's name, under the title. */
  projectName: string;
  targetLanguage: string;
  /** The captions timed to the dub: the edited list, or the automatic cuts until the first edit. */
  captions: EditedSubtitle[];
  /** A drag of the dub on the timeline, frame by frame: the captions go with it while it lasts. */
  dubDrag?: DubDragFeed;
  /** The captions where that drag is taking them; null when they stay as they are. */
  followDubDrag?: (captions: EditedSubtitle[], edits: SyncEdits) => EditedSubtitle[] | null;
  /** The captions were edited by hand: they no longer follow the automatic cuts. */
  captionsEdited: boolean;
  /** Saves a new list of captions (the first save starts the edited list). */
  onCaptionsChange: (cues: EditedSubtitle[]) => void;
  /** Captions moved with the dub lines under them: saved with the dub's change that follows at once, in one step. */
  onCaptionsWithDub?: (cues: EditedSubtitle[]) => void;
  /** Drops the edited list: the captions are cut automatically again. */
  onCaptionsReset: () => void;
  /** Link on (unset): moving a caption moves the dub under it, and moving the dub moves its captions. Off, each moves on its own. */
  captionsLinked?: boolean;
  onCaptionsLinkedChange?: (linked: boolean) => void;
  /** Seconds a caption is off its voice (later +, earlier −), or null when it is on it. */
  captionVoiceOffset?: (cue: EditedSubtitle) => number | null;
  /** `next` with the captions at `moved` keeping where they belonged on the voice in `before`. */
  keepCaptionVoice?: (before: EditedSubtitle[], next: EditedSubtitle[], moved: number[]) => EditedSubtitle[];
  /** Puts the caption at `index` back on its voice. */
  onCaptionBackOnVoice?: (index: number) => void;
  /** The project's Undo and Redo: one history for the captions, the texts and everything else here. */
  onUndo: () => void;
  onRedo: () => void;
  /** How long a caption's lines may be, from the subtitle settings. */
  captionLimits: { maxChars: number; maxLines: number };
  /** The subtitle settings (how captions are cut, and how they hold between them): the Captions page's preset bar changes them. */
  srtOptions?: SrtOptions;
  onSrtOptionsChange?: (options: SrtOptions) => void;
  /** Measured word times, so a split by hand lands on a said word. */
  captionWords: WordTime[];
  /** How the captions look over the picture (and in the MP4). */
  captionStyle: CaptionStyle;
  onCaptionStyleChange: (style: CaptionStyle) => void;
  /** The dub's words in time order, for lighting the word being said. */
  captionSaidWords: SaidWord[];
  /** Where measuring the dub's words stands, while the highlight is on. */
  wordTiming: WordTimingState;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  /** The dub's length, for the clock. */
  total: number;
  /** Controls on the transport's right: the playback speed. */
  /** How fast it plays, and a change to it ([ slower, ] faster, \ back to 1×). */
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  /** Snap (the magnet), the project's: off, captions and the trimmed ends no longer jump to the playhead, nor clips to their neighbours. */
  snap?: boolean;
  /** The project's lead-in: seconds of black and silence before the original's 0. */
  leadIn?: number;
  /** The player's level right now (0 to 1) for the original and the dub, for the Mix meters. */
  trackPeaks?: { source?: () => number; synth?: () => number };
  /** A new lead-in; with `trim`, V1's cut changed in the same drag and is saved in the same step. */
  onLeadInChange?: (seconds: number, trim?: VideoTrim | null) => void;
  /** Edit timing, built with `lanes` as its extra lanes. */
  renderTimeline: (
    lanes: ExtraLane[],
    onDropVideo: (files: File[], time: number, track?: number) => void,
    extraTools?: React.ReactNode,
    transport?: React.ReactNode,
    trackView?: { value: TrackView; onChange: (view: TrackView) => void },
    videoBridge?: VideoTimelineBridge,
    /** A title dragged from the Titles page and dropped on the timeline at `time`. */
    onDropTitle?: (id: string, time: number) => void
  ) => React.ReactNode;
  inserts: VideoInsert[];
  onInsertsChange: ChangeVideoInserts;
  /** The video tracks above V1: how many, which are off. */
  videoTracks?: VideoTracks | null;
  onVideoTracksChange: (tracks: VideoTracks | null) => void;
  fullscreenBlocked?: boolean;
  /** The stretch of the video kept; null keeps all of it. */
  trim: VideoTrim | null;
  onTrimChange: (trim: VideoTrim | null) => void;
  /** Tracks of outside audio Edit timing has, for the Mix tab. */
  audioTracks?: { name: string; gainDb: number; color: string }[];
  /** How the MP4 mixes its sound, set in the Mix tab. */
  mix: VideoMix;
  onMixChange: (mix: VideoMix) => void;
  /** Whether Edit timing has saved every edit into the dub. */
  saveState?: 'saved' | 'saving' | 'error';
  /** Text over the picture (the Text tab), in time order. */
  texts: TextItem[];
  onTextsChange: (texts: TextItem[]) => void;
  /** The MP4's shape and where its window sits (the Frame dropdown on the picture). */
  frame: VideoFrame;
  onFrameChange: (frame: VideoFrame) => void;
  /** Looks (the Filters page): colour grades on the Look lane, in time order. */
  looks?: VideoLook[];
  onLooksChange?: (looks: VideoLook[]) => void;
  /** Effects on V1's cuts (whip, zoom blur, light leak, flash, dip). */
  cutFx?: CutFx[];
  onCutFxChange?: (list: CutFx[]) => void;
  /** V1 Transform: the main video's size, place and turn in the frame. */
  mainTransform?: ClipTransform;
  /** V1's keyframes (the dub's clock), from its Video inspector's diamonds. */
  mainKeys?: ClipKeys | null;
  onMainTransformChange?: (t: ClipTransform, keys: ClipKeys | null) => void;
  /** The timeline's markers (Shift + M), listed in the Project inspector. */
  markers?: TimelineNote[];
  onMarkersChange?: (markers: TimelineNote[]) => void;
  /** The Media bin: files brought in to drag onto the timeline. */
  media?: MediaItem[];
  onMediaChange?: (items: MediaItem[]) => void;
  /** The export buttons, given what an export needs from here. */
  renderExport?: (info: { trim: VideoTrim | null; length: number; insertLimit: number; videoSize: { width: number; height: number } | null; captions: EditedSubtitle[] }) => React.ReactNode;
  onClose: () => void;
  /** The Screen page's saved state (words found in the video, what replaces each). */
  screenText?: unknown;
  onScreenTextChange?: (state: ScreenTextState | null) => void;
  /** Generate boxes and the takes of generated clips, kept with the project. */
  generations?: unknown;
  onGenerationsChange?: (generations: VideoGenerations | null) => void;
  /** The script, line by line (what was said and its translation): where the Screen page's replacements come from. */
  scriptPairs?: ScriptPair[];
  /** The script's dub words of these cues, for the picked dub line's Inspector to edit. */
  lineTexts?: (cueIds: string[]) => { id: string; text: string }[];
  /** A cue's dub words typed in the Inspector, as Review saves them. */
  onLineTextChange?: (id: string, text: string) => void;
  /** The project, for its proxy (pack 8). */
  projectId?: string;
  /** The project's video file itself (the review video or the upload), for the proxy and Scene detect. */
  videoFile?: () => Promise<Blob | null>;
  monitor?: StudioMonitor;
  onDeliver?: ()=>void;
  /** An AI app's Copy animation look (dhvani_app_copy_animation): find and watch the texts on this video or a reference from the Media bin. */
  aiCopyLook?: { requestId: string; ref: string; watch: boolean } | null;
  onAiCopyLookDone?: (requestId: string, outcome: { result?: unknown; error?: string }) => void;
}> = ({
  projectId,
  videoFile,monitor,onDeliver,aiCopyLook,onAiCopyLookDone,
  screenText,
  onScreenTextChange,
  generations,
  onGenerationsChange,
  scriptPairs = NO_PAIRS,
  lineTexts,
  onLineTextChange,
  video,
  clock,
  projectName,
  targetLanguage,
  captions: captionsGiven,
  dubDrag,
  followDubDrag,
  captionsEdited,
  onCaptionsChange,
  onCaptionsWithDub,
  onCaptionsReset,
  captionsLinked = true,
  onCaptionsLinkedChange,
  captionVoiceOffset,
  keepCaptionVoice,
  onCaptionBackOnVoice,
  onUndo,
  onRedo,
  captionLimits,
  srtOptions,
  onSrtOptionsChange,
  captionWords,
  captionStyle,
  onCaptionStyleChange,
  captionSaidWords,
  wordTiming,
  onSeek,
  onTogglePlay,
  total,
  playbackRate = 1,
  onPlaybackRateChange,
  snap = true,
  leadIn = 0,
  trackPeaks,
  onLeadInChange,
  renderTimeline,
  inserts,
  onInsertsChange: onInsertsChangeGiven,
  videoTracks = null,
  onVideoTracksChange,
  fullscreenBlocked = false,
  trim,
  onTrimChange,
  renderExport,
  audioTracks = [],
  mix,
  onMixChange,
  saveState = 'saved',
  texts,
  onTextsChange,
  frame,
  onFrameChange,
  looks = [],
  onLooksChange,
  cutFx = [],
  onCutFxChange,
  mainTransform: v1 = MAIN_FILL,
  mainKeys: v1Keys = null,
  onMainTransformChange,
  markers = [],
  onMarkersChange,
  media = [],
  onMediaChange,
  onClose,
}) => {
  /** Every change of the clips, with a compound left with one clip made single again (pack 8). */
  const onInsertsChange: ChangeVideoInserts = useCallback(
    (clips, limit, audio, change) => onInsertsChangeGiven(tidyCompounds(clips), limit, audio, change),
    [onInsertsChangeGiven]
  );
  /** The Frame dropdown under the shape chip on the picture. */
  const [frameOpen, setFrameOpen] = useState(false);
  /** The Media bin's file shown in the Source viewer, whether the viewer shows it, and each file's In and Out. */
  const [source, setSource] = useState<MediaItem | null>(null);
  const [viewer, setViewer] = useState<'program' | 'source'>('program');
  const [sourceMarks, setSourceMarks] = useState<Record<string, SourceMarks>>({});
  /** Keys go to the Source viewer: the one picked of the two, or the one on screen with a single viewer. */
  const [workspace, setWorkspace] = useState<Workspace>('Edit')
  const [dual,setDual]=useState(()=>localStorage.getItem('dhvani.edit.dual')!=='off')
  const [angles,setAngles]=useState(false)
  useEffect(()=>{
    window.dispatchEvent(new CustomEvent('dhvani:monitor-master',{detail:mix.master}))
  },[mix.master])
  useEffect(()=>()=>{clearPreviewCache();window.dispatchEvent(new CustomEvent('dhvani:monitor-master'))},[])
  const [fusionId,setFusionId]=useState<string|null>(null)
  const sourceShown = !angles && viewer === 'source' && (dual || !!source)
  const useDual=(next:boolean)=>{
    setDual(next);setViewer('program')
    try{localStorage.setItem('dhvani.edit.dual',next?'on':'off')}catch{}
  }
  const focusSource=()=>{if(clock.isPlaying)onTogglePlay();setViewer('source')}
  const showProgram=()=>setViewer('program')
  const sourceId=source?.id??'__original'
  const placeSource=async(mode:'insert'|'overwrite'|'top',from:number,to:number)=>{
    try{
      const blob=source?.file??await videoFile?.()
      if(!blob)throw new Error('The original file is unavailable')
      await insertLane.placeFromSource(blob instanceof File?blob:new File([blob],video.name,{type:blob.type}),from,to,mode)
      showProgram()
    }catch(error){setEditNote(String(error))}
  }

  const frameChipRef = useRef<HTMLButtonElement>(null);
  const framePopRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!frameOpen) return;
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (framePopRef.current?.contains(target) || frameChipRef.current?.contains(target)) return;
      // The keyframe diamonds on V1 open it: a press on one keeps it open.
      if ((target as HTMLElement).closest?.('[data-frame-key]')) return;
      setFrameOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setFrameOpen(false);
      frameChipRef.current?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [frameOpen]);
  /** The text picked in the Text tab, and the texts as a drag (on the lane or the picture) has them while it lasts. */
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  /** The look picked on the Look lane. */
  const [selectedLookId, setSelectedLookId] = useState<string | null>(null);
  /** What the last Snapshot did, shown in the … menu. */
  const [snapNote, setSnapNote] = useState<{ ok: boolean; text: string } | null>(null);
  const looksRef = useRef({ looks, change: onLooksChange });
  looksRef.current = { looks, change: onLooksChange };
  const changeLooks = useCallback((next: VideoLook[]) => looksRef.current.change?.([...next].sort((a, b) => a.start - b.start)), []);
  /** A text's bar clicked in the folded Text & person row: that text, in the inspector. */
  const pickTextBar = useCallback((id: string) => {
    setSelectedTextId(id);
    setFocus('text');
  }, []);
  const pickLook = useCallback((id: string) => {
    setSelectedLookId(id);
    setFocus('look');
  }, []);
  /*
   * Video edit's one selection, as Resolve's: clips, texts and looks picked
   * together (Ctrl + click, or a box dragged over empty lane), moved together
   * by a drag on any of them, nudged with , and . , copied, pasted and
   * deleted together. Keys: `c:` a clip, `t:` a text, `l:` a look. Empty
   * while one thing (or nothing) is picked: that is the usual pick.
   */
  const [multi, setMulti] = useState<string[]>([]);
  const multiRef = useRef(multi);
  multiRef.current = multi;
  /** While the picked things are dragged together: how far they have gone, seconds. */
  const [groupShift, setGroupShift] = useState(0);
  const groupIds = useMemo(() => {
    const of = (kind: string) => new Set(multi.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(2)));
    return { clips: of('c'), texts: of('t'), looks: of('l'), captions: of('s') };
  }, [multi]);
  /** Ctrl + click and a press on a picked thing, read by the lanes through this ref (they are drawn once per change). */
  const groupApi = useRef({
    toggle: (_key: string) => {},
    grab: (_key: string, _e: React.PointerEvent<HTMLElement>, _lane: { timeAt: (x: number) => number; windowSeconds: number }): boolean => false,
    pickMany: (_keys: string[]) => {},
    marquee: (_keys: string[], _additive: boolean) => {},
  });
  const [textDraft, setTextDraft] = useState<TextItem[] | null>(null);
  const textsBefore = textDraft ?? texts;
  const textsNow = useMemo(
    () => (groupShift && groupIds.texts.size > 0 ? textsBefore.map((t) => (groupIds.texts.has(t.id) ? { ...t, start: t.start + groupShift, end: t.end + groupShift } : t)) : textsBefore),
    [textsBefore, groupShift, groupIds]
  );
  const textsRef = useRef(texts);
  textsRef.current = texts;
  const textDraftRef = useRef<TextItem[] | null>(null);
  textDraftRef.current = textDraft;
  const textDrag = useRef<{ id: string; zone: CaptionZone; t0: number; x0: number; y0: number; behind: boolean; moved: boolean } | null>(null);
  /** A text being dragged up or down between T1 and T2: how far, in px, and where it would land. */
  const [textLift, setTextLift] = useState<{ id: string; dy: number; behind: boolean } | null>(null);
  const onTextDrag = (id: string, x: number, y: number, done: boolean) => {
    // A text with place keyframes: the drag sets its keyframes at the playhead, not its place for all time.
    const at = (t: TextItem) => Math.round(Math.min(t.end - t.start, Math.max(0, (clock.getLiveTime?.() ?? clock.currentTime) - t.start)) * 1000) / 1000;
    const next = textsRef.current.map((t) =>
      t.id !== id ? t : t.keys?.x || t.keys?.y ? { ...t, keys: setTextKey(setTextKey(t.keys, 'x', at(t), x, 'inOut'), 'y', at(t), y, 'inOut'), tracked: undefined } : { ...t, x, y }
    );
    if (done) {
      setTextDraft(null);
      onTextsChange(next);
    } else setTextDraft(next);
  };
  const onTextChange = (id: string, patch: Partial<TextItem>, done: boolean) => {
    const next = textsRef.current.map((t) => (t.id === id ? { ...t, ...patch } : t));
    if (done) {
      setTextDraft(null);
      onTextsChange(next);
    } else setTextDraft(next);
  };
  /** The captions dragged on the picture: shown as they move, saved when let go. */
  const [styleDraft, setStyleDraft] = useState<CaptionStyle | null>(null);
  const onCaptionMove = (place: CaptionStyle['place'], margin: number, done: boolean) => {
    const next = { ...captionStyle, place, margin };
    if (done) {
      setStyleDraft(null);
      onCaptionStyleChange(next);
    } else setStyleDraft(next);
  };
  /** Texts on T2 cut round the person (the Person lane's eye), and the person tinted where the cut falls (the Program's Person chip). */
  const [personOn, setPersonOn] = useState(true);
  const [showCut, setShowCut] = useState(false);
  const anyBehind = textsNow.some((t) => t.behind && !t.screen && !t.copy);
  const anyScreen = textsNow.some((t) => t.screen);
  /** Captions over the preview (CC), and the safe area guides; the guides' choice is kept. */
  const [showCaptions, setShowCaptions] = useState(true);
  /** Pack 7: A|B (the look on the right half only) and the scopes, preview only. */
  const [compare, setCompare] = useState(false);
  const [scopesOpen, setScopesOpen] = useState(false);
  /** What the scopes read: V1's video and the live time (stable, so they keep one timer). */
  const scopeVideo = useCallback(() => stageRef.current?.querySelector('video') ?? null, []);
  const scopeClock = useRef(clock);
  scopeClock.current = clock;
  const scopeTime = useCallback(() => scopeClock.current.getLiveTime?.() ?? scopeClock.current.currentTime, []);
  const [safe, setSafeState] = useState(() => localStorage.getItem('dhvani.videoEdit.safeArea') === '1');
  const setSafe = (next: (on: boolean) => boolean) =>
    setSafeState((on) => {
      const value = next(on);
      localStorage.setItem('dhvani.videoEdit.safeArea', value ? '1' : '0');
      return value;
    });
  /** Where a phone app's buttons sit over the picture (Reels, Shorts, TikTok), shown in the preview only; the choice is kept. */
  const [platform, setPlatformState] = useState<SafePlatform | null>(() => {
    try {
      const kept = localStorage.getItem('dhvani.videoEdit.platform');
      return SAFE_PLATFORMS.some((p) => p.id === kept) ? (kept as SafePlatform) : null;
    } catch {
      return null;
    }
  });
  const nextPlatform = () =>
    setPlatformState((now) => {
      const n = now ? SAFE_PLATFORMS.findIndex((p) => p.id === now) + 1 : 0;
      const next = n < SAFE_PLATFORMS.length ? SAFE_PLATFORMS[n].id : null;
      try {
        localStorage.setItem('dhvani.videoEdit.platform', next ?? '');
      } catch {
        // Kept for this window only.
      }
      return next;
    });
  /** Rule-of-thirds lines over the picture; the choice is kept. */
  const [thirds, setThirdsState] = useState(() => {
    try {
      return localStorage.getItem('dhvani.videoEdit.thirds') === '1';
    } catch {
      return false;
    }
  });
  const toggleThirds = () =>
    setThirdsState((on) => {
      try {
        localStorage.setItem('dhvani.videoEdit.thirds', on ? '0' : '1');
      } catch {
        // Kept for this window only.
      }
      return !on;
    });
  // The timeline's height, dragged from the border above it and kept; the window always fits the screen.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [timelineHeight, setTimelineHeight] = useState(() => {
    const kept = Number(localStorage.getItem(TIMELINE_HEIGHT_KEY));
    return Number.isFinite(kept) && kept > 0 ? kept : Math.round(window.innerHeight * 0.42);
  });
  // Until the border is dragged the timeline is as tall as its tracks; a drag makes it exactly that tall,
  // even with few tracks (room under them, like Resolve). A double-click on the border fits it to its tracks again.
  const [timelineDragged, setTimelineDragged] = useState(() => {
    const kept = Number(localStorage.getItem(TIMELINE_HEIGHT_KEY));
    return Number.isFinite(kept) && kept > 0;
  });
  const fitTimeline = (h: number) => {
    const room = (bodyRef.current?.clientHeight ?? window.innerHeight - 48) - MIN_STAGE_HEIGHT;
    return Math.round(Math.max(MIN_TIMELINE_HEIGHT, Math.min(h, room)));
  };
  useEffect(() => {
    const onResize = () => setTimelineHeight((h) => fitTimeline(h));
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const timelineBoxRef = useRef<HTMLElement>(null);
  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const y0 = e.clientY;
    // From the height it is drawn at: fewer tracks than the room kept draw it shorter.
    const h0 = timelineBoxRef.current?.getBoundingClientRect().height ?? timelineHeight;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (ev: PointerEvent) => {
      moved = true;
      setTimelineDragged(true);
      setTimelineHeight(fitTimeline(h0 + (y0 - ev.clientY)));
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      if (!moved) return;
      setTimelineHeight((h) => {
        try {
          localStorage.setItem(TIMELINE_HEIGHT_KEY, String(h));
        } catch {
          // Kept for this window only.
        }
        return h;
      });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };
  const fitTimelineToTracks = () => {
    setTimelineDragged(false);
    setTimelineHeight(fitTimeline(Math.round(window.innerHeight * 0.42)));
    try {
      localStorage.removeItem(TIMELINE_HEIGHT_KEY);
    } catch {
      // Kept for this window only.
    }
  };
  const { thumbs, duration, size: videoSize } = useVideoThumbs(video.url);
  /** Pack 8: the proxy the Program plays in place of a big video (exports read the original). */
  const poolTools=useOptimizedMedia(media)
  const detachedInspector=useDetachedPanel('Inspector')
  const detachedLibrary=useDetachedPanel('Library')
  const proxy = useVideoProxy(projectId, videoFile, videoSize?.height ?? null);
  const programVideo = useMemo(() => (proxy.url ? { url: proxy.url, name: video.name } : video), [proxy.url, video]);
  // The Program's zoom, like a grading viewer's: z times the fitted picture, moved x/y (shares of the stage) from the middle.
  const [view, setView] = useState<ProgramView>(FIT);
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }, []);
  // Full screen always shows the whole picture, fitted (user, 2026-12-18): the zoom set before it comes back on the way out.
  const viewBeforeFullscreen = useRef<ProgramView | null>(null);
  useEffect(() => {
    const changed = () => {
      const on = document.fullscreenElement === stageRef.current;
      setFullscreen(on);
      if (on) {
        viewBeforeFullscreen.current = viewRef.current;
        setView(FIT);
      } else if (viewBeforeFullscreen.current) {
        setView(viewBeforeFullscreen.current);
        viewBeforeFullscreen.current = null;
      }
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    if (fullscreenBlocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      const escape = e.key === 'Escape' && document.fullscreenElement === stageRef.current;
      const shortcut = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
      if (!escape && !shortcut) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) void toggleFullscreen();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fullscreenBlocked, toggleFullscreen]);
  const zoomAround = (factor: number, u = 0, v = 0) =>
    setView((now) => {
      let z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, now.z * factor));
      // Passing through Fit stops on it, so the whole picture is one scroll away from either side.
      if ((now.z < 1 && z > 1) || (now.z > 1 && z < 1)) z = 1;
      // The point under the pointer (u, v from the middle) stays where it is.
      return clampView({ z, x: u - (z * (u - now.x)) / now.z, y: v - (z * (v - now.y)) / now.z });
    });
  const zoomBy = (factor: number) => zoomAround(factor);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // In full screen the picture stays fitted: the wheel neither zooms it nor scrolls anything.
      if (document.fullscreenElement === el) return;
      const box = el.getBoundingClientRect();
      zoomAround(Math.exp(-e.deltaY * 0.0015), (e.clientX - box.left) / box.width - 0.5, (e.clientY - box.top) / box.height - 0.5);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // Shift + Z with the pointer over a zoomed Program fits it again, as a grading viewer does; elsewhere it fits the timeline.
  const overStage = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (!overStage.current || isFit(viewRef.current)) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setView(FIT);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    // A text being dragged on the picture keeps its own drag.
    if (view.z === 1 || e.defaultPrevented || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const from = { cx: e.clientX, cy: e.clientY, x: view.x, y: view.y };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) =>
      setView((now) => clampView({ ...now, x: from.x + (ev.clientX - from.cx) / box.width, y: from.y + (ev.clientY - from.cy) / box.height }));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const [laneView, setLaneViewState] = useState<LaneView>(() => {
    const kept = localStorage.getItem(LANE_VIEW_KEY);
    return kept === 'ends' || kept === 'name' ? kept : 'film';
  });
  const setLaneView = (view: LaneView) => {
    setLaneViewState(view);
    localStorage.setItem(LANE_VIEW_KEY, view);
  };
  const length = Math.max(duration, total);
  const insertLimit = length;
  const [appendQueue, setAppendQueue] = useState<MediaItem[]>([]);
  const appending = useRef(false);
  const screen = useScreenText({
    videoUrl: video.url,
    duration: duration || total,
    aspect: videoSize ? videoSize.width / videoSize.height : 16 / 9,
    videoSize,
    projectName,
    pairs: scriptPairs,
    language: targetLanguage,
    saved: screenText,
    onSave: (state) => onScreenTextChange?.(state),
    texts,
    onTextsChange,
    onSeek,
  });
  /**
   * The Screen page can look in a video from the Media bin brought in only as
   * a reference (to copy its animations): its finds are kept with this
   * video's, by the file's key. '' = this video.
   */
  const [refKey, setRefKey] = useState('');
  const refVideos = media.filter((m) => m.kind === 'video');
  const refItem = refKey ? (refVideos.find((m) => mediaKey(m.file) === refKey) ?? null) : null;
  const refFile = refItem?.file ?? null;
  const refUrl = useMemo(() => (refFile ? URL.createObjectURL(refFile) : ''), [refFile]);
  useEffect(() => () => {
    if (refUrl) URL.revokeObjectURL(refUrl);
  }, [refUrl]);
  /** Moves the reference viewer's playhead (set by the viewer while it shows). */
  const refSeek = useRef<(t: number) => void>(() => undefined);
  const refScreen = useScreenText({
    videoUrl: refUrl,
    duration: refItem?.duration ?? 0,
    aspect: refItem?.width && refItem.height ? refItem.width / refItem.height : 16 / 9,
    pairs: NO_PAIRS,
    language: targetLanguage,
    saved: refKey ? screen.state.refs?.[refKey] : null,
    onSave: (state) => refKey && screen.saveRef(refKey, state),
    texts: NO_TEXTS,
    onTextsChange: () => undefined,
    onSeek: (t) => refSeek.current(t),
  });
  /** The Screen page's video now: this one, or the reference. */
  const shownScreen = refItem ? refScreen : screen;
  /**
   * An AI app's Copy animation look: the reference picked (by its file name or key), its texts found
   * as the Screen page's Find does, measured, and each watched coming in (traceFind), as the card does.
   * Read through refs: the hooks are new each render, and the reference's only once its video is in.
   */
  const lookLive = useRef({ screen, refScreen, refKey });
  lookLive.current = { screen, refScreen, refKey };
  useEffect(() => {
    if (!aiCopyLook || !onAiCopyLookDone) return;
    const { requestId, ref, watch } = aiCopyLook;
    let gone = false;
    const until = async (ready: () => boolean, ms: number) => {
      const end = Date.now() + ms;
      while (!gone && !ready() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
      return ready();
    };
    void (async () => {
      try {
        const want = ref.trim().toLowerCase();
        const hit = want ? refVideos.find((m) => mediaKey(m.file).toLowerCase() === want || m.file.name.toLowerCase() === want) : null;
        if (want && !hit) throw new Error(`No video "${ref}" in the Media bin. Add it there first (dhvani_app_add_media), or leave ref out for this video.`);
        const key = hit ? mediaKey(hit.file) : '';
        setRefKey(key);
        const live = () => (key ? lookLive.current.refScreen : lookLive.current.screen);
        if (!(await until(() => lookLive.current.refKey === key && Boolean(live().videoUrl) && live().duration > 0, 20000)))
          throw new Error('The video did not open in Video edit to be read.');
        if (!live().state.done) await live().find();
        if (gone) return;
        const open = () => live().state.finds.filter((f) => !f.skipped && f.text.trim());
        await until(() => !live().running && open().every((f) => f.measured), 10 * 60_000);
        let watched = 0;
        if (watch)
          for (const f of open()) {
            if (gone) return;
            const now = live().latestFind(f.id) ?? f;
            if (!now.trace) await live().traceFind(now);
            if (live().latestFind(f.id)?.trace) watched += 1;
          }
        const finds = open();
        onAiCopyLookDone(requestId, {
          result: { ref: key, name: hit?.file.name ?? 'this video', found: finds.length, watched: watch ? watched : finds.filter((f) => f.trace).length, next: 'action list gives each text and its matches.' },
        });
      } catch (err) {
        if (!gone) onAiCopyLookDone(requestId, { error: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      gone = true;
    };
    // Once per ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiCopyLook?.requestId]);
  /** Blade (B): a click on any clip, line or caption cuts it there; Select (A) is the usual pointer. One for every track. */
  const [blade, setBlade] = useState(false);
  /** What a cut, join or blade click could not do, said under the toolbar for a moment. */
  const [editNote, setEditNote] = useState('');
  useEffect(() => {
    if (!editNote) return;
    const id = window.setTimeout(() => setEditNote(''), 3500);
    return () => window.clearTimeout(id);
  }, [editNote]);
  /** The dub line picked on the timeline, for the Inspector, and what its keys and Inspector do to it. */
  const [dubLine, setDubLine] = useState<PickedDubLine | null>(null);
  const dubActions = useRef<DubLineActions | null>(null);
  const lastDubId = useRef<string | null>(null);
  const onDubPicked = useCallback((line: PickedDubLine | null) => {
    const was = lastDubId.current;
    lastDubId.current = line?.id ?? null;
    setDubLine(line);
    // A new pick opens its Inspector; a change to the same line (gain, a move) leaves the Inspector as it is.
    if (line && line.id !== was) {
      setFocus('audio');
      // Some of the dub picked lets a group of clips, texts and captions go; all of it (Ctrl + A) keeps it.
      if (multiRef.current.length > 0 && !dubActions.current?.allPicked()) setMulti([]);
    }
  }, []);
  const clipGroup = useMemo(
    () => ({
      ids: groupIds.clips,
      shift: groupShift,
      grab: (id: string, e: React.PointerEvent<HTMLElement>, lane: LaneClock) => groupApi.current.grab(`c:${id}`, e, lane),
      toggle: (id: string) => groupApi.current.toggle(`c:${id}`),
    }),
    [groupIds, groupShift]
  );
  // Generate boxes: a still fills the picture as framed; a video can start from V1's frame there.
  const generatePicture = videoSize ? (frame.ratio !== 'source' ? cropSize(videoSize, frame.ratio) : videoSize) : null;
  // Visual Director reads the captions (what is said, on the timeline) when asked, never before.
  // Read once when the window opens (it opens again for another project); saved through a ref, so a save never rebuilds the lanes.
  const generationsAtOpen = useRef(generations).current;
  // Regenerate puts its words in as texts; read through a ref so a new handler never rebuilds the lanes.
  const textsChange = useRef(onTextsChange);
  textsChange.current = onTextsChange;
  const saveGenerations = useRef(onGenerationsChange);
  saveGenerations.current = onGenerationsChange;
  const generation = useMemo(
    () => ({
      saved: generationsAtOpen,
      onSave: (value: VideoGenerations | null) => saveGenerations.current?.(value),
      pictureSize: generatePicture,
      frameAt: video.url ? (t: number) => frameFromVideo(video.url, t) : null,
      director: {
        lines: () => captionsRef.current.map(({ start, end, text }) => ({ start, end, text })),
        language: targetLanguage,
        projectKey: projectName || 'project',
        texts: () => textsRef.current,
        addTexts: (items: TextItem[]) => textsChange.current([...textsRef.current, ...items]),
      },
      regenerate: {
        language: targetLanguage,
        videoUrl: video.url || null,
        aspect: generatePicture ? generatePicture.width / generatePicture.height : 16 / 9,
        onTexts: (add: TextItem[], remove: string[]) => {
          const gone = new Set(remove);
          textsChange.current([...textsRef.current.filter((t) => !gone.has(t.id)), ...add]);
        },
      },
    }),
    [generatePicture?.width, generatePicture?.height, video.url, targetLanguage, projectName]
  );
  /** V1's picture off (the eye on its head): black under the clips; read through a ref so the lane's button never writes old tracks back. */
  const v1Off = Boolean(videoTracks?.v1Off);
  const tracksNow = useRef({ videoTracks, onVideoTracksChange });
  tracksNow.current = { videoTracks, onVideoTracksChange };
  const toggleV1 = useCallback(() => {
    const { videoTracks: was, onVideoTracksChange: change } = tracksNow.current;
    const { v1Off: off, ...rest } = was ?? {};
    const next = off ? rest : { ...rest, v1Off: true };
    change(Object.keys(next).length > 0 ? next : null);
  }, []);
  /** ST1 off (the captions button on its head), as DaVinci's subtitle track: no captions in the preview or the MP4. */
  const captionsOff = Boolean(videoTracks?.captionsOff);
  const toggleCaptionsTrack = useCallback(() => {
    const { videoTracks: was, onVideoTracksChange: change } = tracksNow.current;
    const { captionsOff: off, ...rest } = was ?? {};
    const next = off ? rest : { ...rest, captionsOff: true };
    change(Object.keys(next).length > 0 ? next : null);
  }, []);
  const insertLane = useVideoInsertLanes(inserts, onInsertsChange, insertLimit, clock, onSeek, videoTracks, onVideoTracksChange, laneView, () => setFocus('clip'), blade, snap, clipGroup, generation);
  // Re-read the timeline end between appends, even for rapid clicks across audio and video.
  useEffect(() => {
    const item = appendQueue[0];
    if (!item || appending.current || insertLane.importing) return;
    appending.current = true;
    const pending = item.kind === 'audio'
      ? dubActions.current?.addAudio(item.file, length)
      : insertLane.importFiles([item.file], length);
    Promise.resolve(pending).catch((error) => setEditNote(String(error))).finally(() => {
      appending.current = false;
      setAppendQueue(queue => queue.slice(1));
    });
  }, [appendQueue, length, insertLane.importing]);
  /*
   * Resolve's keys for the video clips, never while typing: Ctrl + B cuts,
   * Ctrl + T dissolves, Shift + R freezes, Ctrl + R puts the picked clip back
   * to 100 %, J / K / L go back, stop and play, ↑ / ↓ go to the previous or
   * next video cut, Delete (Shift: ripple) removes the picked clip while the
   * inspector shows it. L inside the timeline stays its own (lock a line).
   */
  /** S, G, M, T, B, A and Delete on what is picked, filled in further down once the captions' tools exist. */
  /** Link for its key (Ctrl + Shift + L), read when the key comes. */
  const linkKeys = useRef<{ linked: boolean; change?: (linked: boolean) => void }>({ linked: true });
  linkKeys.current = { linked: captionsLinked, change: onCaptionsLinkedChange };
  const editKeys = useRef({ blade: false, setBlade: (_on: boolean) => {}, split: (): boolean => false, join: (): boolean => false, mute: (): boolean => false, retake: (): boolean => false, remove: (): boolean => false });
  /** Ctrl + A / C / V, , and . , Delete and Esc on what is picked: filled in further down. */
  const groupKeys = useRef({ selectAll: () => {}, copy: () => {}, paste: () => {}, canPaste: (): boolean => false, nudge: (_frames: number) => {}, remove: () => {}, clear: () => {}, count: (): number => 0 });
  /**
   * J/K/L as Resolve's shuttle (pack 2, 2026-12-17). L plays, and again 2×, 4×, 8× (on the player's own speed);
   * J plays backwards the same way, by putting the playhead back a little every frame (the sound stays quiet,
   * as the audio can't play backwards); K stops both and puts the speed back. K held with J or L steps a frame.
   */
  const [shuttleShown, setShuttleShown] = useState<{ dir: 1 | -1; speed: number } | null>(null);
  const shuttle = useRef({ dir: 0 as -1 | 0 | 1, speed: 1, base: null as number | null, raf: 0, kDown: false });
  const shuttleApi = useRef({
    restoreRate: () => {},
    stopReverse: () => {},
    stop: () => {},
    forward: () => {},
    reverse: () => {},
    step: (_frames: number) => {},
  });
  shuttleApi.current = (() => {
    const sh = shuttle.current;
    const keys = () => clipKeys.current;
    const restoreRate = () => {
      if (sh.base === null) return;
      const base = sh.base;
      sh.base = null;
      rateKeys.current.set?.(base);
    };
    const stopReverse = () => {
      if (sh.raf) cancelAnimationFrame(sh.raf);
      sh.raf = 0;
      if (sh.dir === -1) {
        sh.dir = 0;
        setShuttleShown(null);
      }
    };
    const stop = () => {
      stopReverse();
      if (keys().isPlaying) keys().toggle();
      restoreRate();
      sh.dir = 0;
      sh.speed = 1;
      setShuttleShown(null);
    };
    const forward = () => {
      const { isPlaying, toggle } = keys();
      const rate = rateKeys.current.rate || 1;
      if (sh.dir === -1 || !isPlaying) {
        stopReverse();
        restoreRate();
        sh.dir = 1;
        sh.speed = rateKeys.current.rate || 1;
        if (!keys().isPlaying) toggle();
        setShuttleShown(null);
        return;
      }
      if (!rateKeys.current.set) return;
      if (sh.base === null) sh.base = rate;
      sh.dir = 1;
      sh.speed = nextShuttleSpeed(Math.max(sh.speed, rate));
      rateKeys.current.set(sh.speed);
      setShuttleShown({ dir: 1, speed: sh.speed });
    };
    const reverse = () => {
      if (sh.dir === -1) {
        sh.speed = nextShuttleSpeed(sh.speed);
        setShuttleShown({ dir: -1, speed: sh.speed });
        return;
      }
      if (keys().isPlaying) keys().toggle();
      restoreRate();
      sh.dir = -1;
      sh.speed = 1;
      setShuttleShown({ dir: -1, speed: 1 });
      let pos = keys().at();
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        pos = skipRemoved(Math.max(0, pos - dt * sh.speed), { start: 0, end: Infinity, removed: removedRef.current }, true);
        keys().seek(pos);
        if (pos <= 0) {
          stopReverse();
          return;
        }
        sh.raf = requestAnimationFrame(tick);
      };
      sh.raf = requestAnimationFrame(tick);
    };
    const step = (frames: number) => {
      const at = keys().at();
      stop();
      keys().seek(stepFrames(at, frames, timecodeFps()));
    };
    return { restoreRate, stopReverse, stop, forward, reverse, step };
  })();
  // Playing stopped some other way (Space, the end, a click on Play): the speed J/L raised goes back.
  useEffect(() => {
    if (clock.isPlaying) return;
    const sh = shuttle.current;
    if (sh.dir !== 1) return;
    sh.dir = 0;
    sh.speed = 1;
    shuttleApi.current.restoreRate();
    setShuttleShown(null);
  }, [clock.isPlaying]);
  // A click anywhere ends a backwards run (it would take the playhead back from where the click put it); K's hold is let go on key up.
  useEffect(() => {
    const click = () => {
      if (shuttle.current.dir === -1) shuttleApi.current.stopReverse();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k') shuttle.current.kDown = false;
    };
    const blur = () => {
      shuttle.current.kDown = false;
    };
    document.addEventListener('pointerdown', click, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('pointerdown', click, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
      shuttleApi.current.stopReverse();
      shuttleApi.current.restoreRate();
    };
  }, []);
  /** I and O set the MP4's range (the trim), Alt + X clears it: read at the press. */
  const rangeKeys = useRef({ setIn: () => {}, setOut: () => {}, clear: () => {} });
  const clipKeys = useRef({ lane: insertLane, focus: null as Focus, isPlaying: clock.isPlaying, toggle: onTogglePlay, seek: onSeek, at: () => clock.currentTime, sourceShown: false, flipViewer: () => {}, dropLook: (): boolean => false });
  clipKeys.current = {
    lane: insertLane,
    focus: clipKeys.current.focus,
    isPlaying: clock.isPlaying,
    toggle: onTogglePlay,
    seek: onSeek,
    at: () => clock.getLiveTime?.() ?? clock.currentTime,
    sourceShown,
    flipViewer: () => {if(source||dual){if(sourceShown)showProgram();else focusSource()}},
    dropLook: () => {
      if (!selectedLookId || !looks.some((l) => l.id === selectedLookId)) return false;
      changeLooks(looks.filter((l) => l.id !== selectedLookId));
      setSelectedLookId(null);
      setFocus(null);
      return true;
    },
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-label="Video edit"])')) return;
      const { lane, focus: picking, toggle, seek, at, sourceShown: inSource, flipViewer, dropLook } = clipKeys.current;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const inTimeline = Boolean(t?.closest?.('section[aria-label="Timeline"]'));
      // Clips, texts and looks: picked together or one at a time (a dub line keeps the timeline's own keys).
      const group = groupKeys.current;
      const onVideoThings = picking === 'clip' || picking === 'text' || picking === 'look';
      // Captions picked together move and nudge as the others do.
      const onGroup = onVideoThings || (picking === 'caption' && group.count() > 1);
      let done = true;
      // Ctrl + A, as in Resolve: everything on the timeline, whatever was picked before.
      if (mod && !e.shiftKey && !e.altKey && k === 'a') {
        // The dub's lines first: picking them puts the Inspector on Audio, which would let a group picked before it go.
        dubActions.current?.selectAll();
        group.selectAll();
      }
      else if (onVideoThings && mod && !e.shiftKey && !e.altKey && k === 'c') group.copy();
      else if (group.canPaste() && picking !== 'audio' && picking !== 'caption' && mod && !e.shiftKey && !e.altKey && k === 'v') group.paste();
      else if (onGroup && !mod && !e.altKey && (e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>')) group.nudge((e.key === ',' || e.key === '<' ? -1 : 1) * (e.shiftKey ? 10 : 1));
      else if (group.count() > 1 && !mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) group.remove();
      else if (group.count() > 1 && e.key === 'Escape') group.clear();
      else if (!mod && e.altKey && !e.shiftKey && k === 'x' && !inSource) rangeKeys.current.clear();
      else if (mod && !e.shiftKey && !e.altKey && k === 'b') {
        // Every track at the playhead, as Resolve's Ctrl + B: the clips over V1, and V1 itself.
        const clipsCut = lane.cutAtPlayhead({ quiet: true });
        if (!v1Ops.current.split(at()) && !clipsCut) lane.cutAtPlayhead();
      }
      // Ctrl + T: a dissolve on the video clips; with a sound clip picked, Edit timing's crossfade (pack 6) has it.
      else if (mod && !e.shiftKey && !e.altKey && k === 't' && picking !== 'audio') lane.dissolveAtPlayhead();
      else if (mod && !e.shiftKey && !e.altKey && k === 'r') {
        if (lane.picked && !lane.picked.freeze) lane.setSpeed(lane.picked.id, 1);
      } else if (!mod && !e.altKey && e.shiftKey && k === 'r') lane.freezeAtPlayhead();
      else if (!mod && !e.altKey && e.shiftKey && k === 'g') lane.generateAtPlayhead();
      // Shift + C: the Captions panel, open or closed (it takes the Library's place).
      else if (!mod && !e.altKey && e.shiftKey && k === 'c') showPanel('captions', 'flip');
      // Ctrl + Shift + L: Link, as Resolve's linked selection: the dub and its captions move together, or each on its own.
      else if (mod && e.shiftKey && !e.altKey && k === 'l' && linkKeys.current.change) linkKeys.current.change(!linkKeys.current.linked);
      else if (mod || e.altKey) done = false;
      // ← → step a frame on the program (Shift: a second), as Resolve's; with a dub line picked they still go from line to line.
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inSource && picking !== 'audio') {
        const back = e.key === 'ArrowLeft';
        if (e.shiftKey) {
          const now = at();
          shuttleApi.current.stop();
          seek(Math.max(0, now + (back ? -1 : 1)));
        } else shuttleApi.current.step(back ? -1 : 1);
      }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'clip' && lane.picked) done = lane.deletePicked(e.shiftKey);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'look') done = dropLook();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'main' && v1Ops.current.picked) done = v1Ops.current.toggle();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'audio') done = editKeys.current.remove();
      else if (e.shiftKey) done = false;
      else if (k === 'b') editKeys.current.setBlade(!editKeys.current.blade);
      else if (k === 'a') editKeys.current.setBlade(false);
      else if (e.key === 'Escape' && editKeys.current.blade) editKeys.current.setBlade(false);
      else if (k === 's') done = editKeys.current.split();
      else if (k === 'g') done = editKeys.current.join();
      else if (k === 'm') done = editKeys.current.mute();
      else if (k === 't') done = editKeys.current.retake();
      else if (k === 'q' && !inTimeline) flipViewer();
      else if (inSource) done = false;
      else if (k === 'i') rangeKeys.current.setIn();
      else if (k === 'o') rangeKeys.current.setOut();
      // Space plays or pauses the timeline wherever the focus is, as in Resolve: a button or a dropdown
      // the mouse last used (Tracks shown, Snap…) never takes it (2026-12-15: after picking Audio in
      // Tracks shown, Space opened that list again and the open list ate every Space after it).
      else if (e.key === ' ') {
        if (e.repeat) {
          // Held: nothing more.
        } else if (shuttle.current.dir === -1) shuttleApi.current.stop();
        else toggle();
      } else if (k === 'k') {
        shuttle.current.kDown = true;
        if (!e.repeat) shuttleApi.current.stop();
      } else if (k === 'l' && !(inTimeline && picking === 'audio')) {
        if (shuttle.current.kDown) shuttleApi.current.step(1);
        else if (!e.repeat) shuttleApi.current.forward();
      } else if (k === 'j') {
        if (shuttle.current.kDown) shuttleApi.current.step(-1);
        else if (!e.repeat) shuttleApi.current.reverse();
      }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') done = lane.stepCut(e.key === 'ArrowDown' ? 1 : -1);
      else done = false;
      // A dub line picked: the rest of Edit timing's keys (D, Q, L, N, /, ← →, F2, ?…) reach it with the focus anywhere in the window.
      if (!done && !inTimeline && !inSource && picking === 'audio' && (!mod || (k === 't' && !e.shiftKey)) && !e.altKey && e.key !== 'Escape' && dubActions.current) done = dubActions.current.key(e);
      if (!done) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  /** The trim as a drag of the whole timeline past its start has it, while it lasts. */
  const [trimDraft, setTrimDraft] = useState<VideoTrim | null>(null);
  const trimNow = clampTrim(trimDraft ?? trim, length);
  const trimmed = length > 0 && isTrimmed(trimNow, length);
  rangeKeys.current = {
    // I: the MP4 starts at the playhead (an Out before it goes back to the end), as Resolve's In.
    setIn: () => {
      if (!(length > 0)) return;
      const at = Math.min(Math.max(0, clipKeys.current.at()), length - MIN_TRIM_SECONDS);
      const end = trimNow.end - at >= MIN_TRIM_SECONDS ? trimNow.end : length;
      const next = clampTrim({ start: at, end }, length);
      onTrimChange(isTrimmed(next, length) ? next : null);
      setEditNote(`In at ${formatTimecode(next.start)}: the MP4 starts here (Alt + X clears In and Out).`);
    },
    setOut: () => {
      if (!(length > 0)) return;
      const at = Math.min(length, Math.max(MIN_TRIM_SECONDS, clipKeys.current.at()));
      const start = at - trimNow.start >= MIN_TRIM_SECONDS ? trimNow.start : 0;
      const next = clampTrim({ start, end: at }, length);
      onTrimChange(isTrimmed(next, length) ? next : null);
      setEditNote(`Out at ${formatTimecode(next.end)}: the MP4 ends here (Alt + X clears In and Out).`);
    },
    clear: () => {
      if (!trimmed) return;
      onTrimChange(null);
      setEditNote('In and Out cleared: the MP4 is the whole video.');
    },
  };
  // Captions take their times from the voice (Mock A, 2026-12-12): each starts on its first said word and ends on its last.
  const captions = useMemo(() => fitCaptionsToVoice(captionsGiven, captionWords), [captionsGiven, captionWords]);
  /**
   * Between captions, on screen and in the exports: end with the voice, bridge short gaps, or hold till the next
   * (a caption trimmed by hand keeps its end). Kept in the subtitle settings (and so in SRT presets) when given.
   */
  const [localHold, setLocalHold] = useState(readHoldCaptions);
  const holdMode: CaptionHold = srtOptions?.captionHold ?? localHold;
  const holdCaptions = holdMode !== 'voice';
  const bridgeSeconds = srtOptions?.bridgeSeconds ?? DEFAULT_BRIDGE_SECONDS;
  const gapSeconds = srtOptions && srtOptions.frameRate ? Math.max(0, Math.round(srtOptions.minGapFrames || 0)) / srtOptions.frameRate : 0;
  const holdWith = useMemo(() => ({ mode: holdMode, bridgeSeconds, gapSeconds }), [holdMode, bridgeSeconds, gapSeconds]);
  // Read through a ref: the lane's button is drawn in a memo that does not follow every settings change.
  const holdState = useRef({ srtOptions, onSrtOptionsChange, holdMode });
  holdState.current = { srtOptions, onSrtOptionsChange, holdMode };
  const setHold = useCallback((patch: { mode?: CaptionHold; bridgeSeconds?: number }) => {
    const { srtOptions: options, onSrtOptionsChange: change, holdMode: was } = holdState.current;
    const mode = patch.mode ?? was;
    if (options && change) {
      change({ ...options, captionHold: mode, ...(patch.bridgeSeconds !== undefined && { bridgeSeconds: patch.bridgeSeconds }) });
    } else {
      setLocalHold(mode);
    }
    writeHoldCaptions(mode);
  }, []);
  /** The captions as a drag on their lane has them, while it lasts. */
  const [draft, setDraft] = useState<EditedSubtitle[] | null>(null);
  /** The captions as a drag of the dub has them, while it lasts: only this window draws again on each frame, not the Dub page. */
  const dubDragEdits = useDubDrag(dubDrag);
  const followed = useMemo(() => {
    return dubDragEdits && followDubDrag ? followDubDrag(captions, dubDragEdits) : null;
  }, [dubDragEdits, captions, followDubDrag]);
  const cues = draft ?? followed ?? captions;
  /** The captions as the picture and the exports show them: held until the next one when Hold is on. */
  const heldCues = useMemo(() => holdCaptionGaps(cues, holdWith), [holdWith, cues]);
  const active = useCaptionAt(heldCues, clock);
  const [picked, setPicked] = useState(-1);
  const [maxCps] = useState(loadMaxCps);
  const editorListRef = useRef<HTMLDivElement | null>(null);
  /** The Effects Library kind open, and whether the Library is open (a click on the lit kind folds it to its list). */
  const [panel, setPanel] = useState<PanelId>('media');
  const [pageOpen, setPageOpenState] = useState(true);
  const [panels, setPanels] = useState<PanelsShown>(readPanels);
  /** The Inspector's settings, and how many of them differ from how they start (its foot says it). */
  const inspectorBodyRef = useRef<HTMLDivElement | null>(null);
  const inspectorChanged = useChangedCount(inspectorBodyRef);
  /**
   * What the pointer rests on in the Effects Library (a title, a look, a caption look), shown on the
   * picture at the playhead under a "Preview" tag and saved nowhere: nothing in the project changes
   * until a click (2026-12-19, docs/library-inspector-veteran-mock.html).
   */
  const [libPreview, setLibPreview] = useState<{ label: string; text?: TextItem; look?: VideoLook; style?: CaptionStyle; motionText?: TextItem; hideText?: string; inserts?: VideoInsert[]; cutFx?: CutFx[]; plays?: number } | null>(null);
  const libPreviewOff = useRef<number | null>(null);
  /** Shows a preview at once; takes it away a moment later, so going from one tile to the next never flashes the plain picture. */
  const showLibPreview = (next: { label: string; text?: TextItem; look?: VideoLook; style?: CaptionStyle; motionText?: TextItem; hideText?: string; inserts?: VideoInsert[]; cutFx?: CutFx[]; plays?: number } | null) => {
    if (libPreviewOff.current !== null) {
      window.clearTimeout(libPreviewOff.current);
      libPreviewOff.current = null;
    }
    if (next) setLibPreview(next);
    else
      libPreviewOff.current = window.setTimeout(() => {
        libPreviewOff.current = null;
        setLibPreview(null);
      }, 90);
  };
  useEffect(() => () => {
    if (libPreviewOff.current !== null) window.clearTimeout(libPreviewOff.current);
  }, []);
  // Another page, or the Library shut: whatever was previewed goes.
  useEffect(() => {
    setLibPreview(null);
  }, [panel, pageOpen, panels.library]);
  /** Opens or closes a panel (`'flip'`: the other way); the Library and the Captions panel share the left, so one closes the other. */
  const showPanel = (name: keyof PanelsShown, want: boolean | 'flip') =>
    setPanels((was) => {
      const on = want === 'flip' ? !was[name] : want;
      if (was[name] === on) return was;
      const next = { ...was, [name]: on };
      // The Library, the Captions panel, Screen text and Suggestions share the left: one at a time.
      if (on && (name === 'library' || name === 'captions' || name === 'screen' || name === 'suggest')) {
        next.library = name === 'library';
        next.captions = name === 'captions';
        next.screen = name === 'screen';
        next.suggest = name === 'suggest';
      }
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {
        // Kept for this window only.
      }
      return next;
    });
  /** Opening a Library page opens the Library itself when it is closed. */
  const setPageOpen = (open: boolean) => {
    setPageOpenState(open);
    if (open) showPanel('library', true);
  };
  /** The kind picked under Titles and under Text effects in the tree (null: all of them), and which of the two are opened out. */
  const [librarySub, setLibrarySub] = useState<{ titles: TitleKind | null; motion: MotionKind | null }>({ titles: null, motion: null });
  /*
   * Titles and Effects as Mock D (2026-12-19, docs/library-subsections-mock.html): every kind in one
   * scroll under heads that stay at the top, and beside the rail a list of the kinds with their counts
   * that jumps there and lights the one in view; a double-click (or a head's Only these) shows one alone.
   */
  const libScrollRef = useRef<HTMLDivElement | null>(null);
  // Another kind opens at its top, not where the last one was scrolled to.
  useEffect(() => {
    if (libScrollRef.current) libScrollRef.current.scrollTop = 0;
  }, [panel]);
  /** The list folded into a dropdown over the cards, by hand (kept for every project). */
  const [subFolded, setSubFolded] = useState(() => {
    try {
      return localStorage.getItem(SUB_FOLD_KEY) === '1';
    } catch {
      return false;
    }
  });
  const foldSubs = (folded: boolean) => {
    setSubFolded(folded);
    try {
      localStorage.setItem(SUB_FOLD_KEY, folded ? '1' : '0');
    } catch {
      // Kept for this window only.
    }
  };
  /** Mine and Recent change as cards are used or kept: the list counts them again. */
  const [kindTick, setKindTick] = useState(0);
  useEffect(() => {
    const again = () => setKindTick((n) => n + 1);
    window.addEventListener('dhvani-motion-mine', again);
    window.addEventListener('dhvani-motion-recent', again);
    return () => {
      window.removeEventListener('dhvani-motion-mine', again);
      window.removeEventListener('dhvani-motion-recent', again);
    };
  }, []);
  /** The Library's one search, and the kind it is narrowed to (null: every kind with a match). */
  const [libraryQuery, setLibraryQuery] = useState('');
  const [searchKind, setSearchKind] = useState<PanelId | null>(null);
  /** Searching inside Titles or Effects (its kind picked in the rail): the list counts what the search finds in each kind. */
  const kindQuery = searchKind === 'titles' || searchKind === 'motion' ? libraryQuery.trim() : '';
  const titleSubs = useMemo<LibrarySub[]>(() => titleKindCounts(kindQuery).map(({ id, count }) => ({ id, label: id, count, gapBefore: id === TITLE_BEHIND })), [kindQuery]);
  const motionSubs = useMemo<LibrarySub[]>(
    () => motionKindCounts(kindQuery).map(({ id, count }, i) => ({ id, label: id, count, gapBefore: i === 2 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kindTick, kindQuery]
  );
  /** The Captions panel: only the too-fast ones, and its search (null: closed). */
  const [onlyFast, setOnlyFast] = useState(false);
  const [captionQuery, setCaptionQuery] = useState<string | null>(null);
  /** Favourites and Recently used, kept on this computer. */
  const marks = useLibraryMarks();
  /** The Inspector's tab for each kind of thing picked, kept while the window is open. */
  const [inspectorTab, setInspectorTab] = useState<Partial<Record<keyof typeof INSPECTOR_TABS, string>>>({});
  /** Copy attributes in the Clip inspector: what Paste puts on another clip, while the window is open. */
  const [copiedAttributes, setCopiedAttributes] = useState<ClipAttributes | null>(null);
  /** A text's look and animation, and a caption's own look, copied to paste on another (Inspector, 2026-12-19). */
  const [copiedTextLook, setCopiedTextLook] = useState<Partial<TextItem> | null>(null);
  const [copiedCaptionLook, setCopiedCaptionLook] = useState<Pick<EditedSubtitle, 'look' | 'motion' | 'chunk'> | null>(null);
  // Tracks shown: the page picks it when it opens; the timeline's dropdown changes it until the next page.
  const [trackView, setTrackView] = useState<TrackView>(VIEW_FOR_PANEL.captions);
  useEffect(() => {
    setTrackView(VIEW_FOR_PANEL[panel]);
  }, [panel]);
  useEffect(() => {
    if (panels.captions) setTrackView(VIEW_FOR_PANEL.captions);
  }, [panels.captions]);
  useEffect(() => {
    if (panels.screen) setTrackView(VIEW_FOR_PANEL.screen);
  }, [panels.screen]);
  const pickTrackView = setTrackView;
  /** Where a click on a Motion card puts its animation. */
  const [pageWidth, setPageWidth] = useState(readPageWidth);
  const [inspectorWidth, setInspectorWidth] = useState(readInspectorWidth);
  /** The window's width for the three columns: on a narrow one the Library and the Inspector give way so the picture keeps room. */
  const [bodyWidth, setBodyWidth] = useState(() => window.innerWidth);
  /** The whole row under the top bar: its width is what the three columns share, wherever the side panels stand. */
  const outerRef = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(readTall);
  const flipTall = (name: keyof TallPanels) =>
    setTall((was) => {
      const next = { ...was, [name]: !was[name] };
      try {
        localStorage.setItem(TALL_KEY, JSON.stringify(next));
      } catch {
        // Kept for this window only.
      }
      return next;
    });
  /** The button in a panel's head that runs it full height, beside the timeline, or back above it. */
  const tallButton = (name: keyof TallPanels) => {
    const on = tall[name];
    const what = name === 'library' ? 'Library' : 'Inspector';
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => flipTall(name)}
        title={on ? `${what} back above the timeline` : `${what} full height, down beside the timeline`}
        aria-label={`${what} full height`}
        className={`w-6 h-6 shrink-0 rounded flex items-center justify-center cursor-default ${on ? 'text-violet-300 bg-violet-500/15' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
      >
        <TallIcon tall={on} className="w-4 h-4" />
      </button>
    );
  };
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const measure = () => setBodyWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  /** Room the picture always keeps between the side columns. */
  const railWidth = railWidthAt(useAppSpacing());
  const room = Math.max(0, bodyWidth - 24 - 24 - VIEWER_MIN);
  /** The width it wants: dragged, or the default for this window. */
  const inspectorWant = inspectorWidth ?? inspectorDefault(bodyWidth);
  const inspectorShown = Math.round(Math.min(inspectorWant, Math.max(INSPECTOR_NARROW, room * 0.5)));
  const resetInspectorWidth = () => {
    setInspectorWidth(null);
    keepInspectorWidth(null);
  };
  const rightShown = panels.inspector && !detachedInspector.detached ? inspectorShown : 0;
  const libraryShown = Math.round(Math.min(workspace==='Media'&&panel==='media'?Math.max(pageWidth,bodyWidth*.36):pageOpen || panels.captions || panels.screen || panels.suggest ? pageWidth : railWidth, Math.max(railWidth, room - rightShown)));
  const keepInspectorWidth = (w: number | null) => {
    try {
      if (w === null) localStorage.removeItem(INSPECTOR_WIDTH_KEY);
      else localStorage.setItem(INSPECTOR_WIDTH_KEY, String(w));
    } catch {
      // Kept for this window only.
    }
  };
  /** Dragging the Inspector's left edge: wider to the left, the picture takes the rest. */
  const dragInspectorEdge = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = e.clientX;
    const was = inspectorShown;
    let now: number | null = null;
    const move = (ev: PointerEvent) => {
      now = Math.round(Math.min(INSPECTOR_MAX, Math.max(INSPECTOR_MIN, was - (ev.clientX - from))));
      setInspectorWidth(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      // A click without a drag keeps whatever width it had (the default stays the default).
      if (now !== null) keepInspectorWidth(now);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** Apply to in a caption's Style tab: the look of all captions, or the picked caption's own. */
  const [captionScope, setCaptionScope] = useState<'all' | 'this'>('all');
  /** Dragging the page's right edge: every page opens at the width it is left at. */
  const dragPageEdge = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = e.clientX;
    const was = pageWidth;
    let now = was;
    const move = (ev: PointerEvent) => {
      now = Math.round(Math.min(PAGE_MAX, Math.max(PAGE_MIN, was + ev.clientX - from)));
      setPageWidth(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try {
        localStorage.setItem(PAGE_WIDTH_KEY, String(now));
      } catch {
        // Kept for this window only.
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** What was picked last: the right-hand inspector shows it. */
  const [focus, setFocus] = useState<Focus>(null);
  // V1 cut by the Blade (pack 1, 2026-12-17): its pieces, the one picked, and what the keys do to them.
  // A piece cut out stays on the timeline (struck through); playback jumps over it and the exports leave it out.
  const [v1Pick, setV1Pick] = useState<VideoSpan | null>(null);
  const v1PickNow = focus === 'main' && v1Pick && v1Pieces(trimNow).some((p) => Math.abs(p.start - v1Pick.start) < 1e-6 && Math.abs(p.end - v1Pick.end) < 1e-6) ? v1Pick : null;
  /** The cut pieces as a key, so the lanes draw again only when they change. */
  const v1CutKey = JSON.stringify([trimNow.splits ?? [], trimNow.removed ?? []]);
  const saveTrim = (next: VideoTrim) => onTrimChange(isTrimmed(next, length) ? next : null);
  /** Pack 8: Scene detect cuts V1 at every shot change (read from the proxy when there is one). */
  const shotFinder = useShotFinder(
    async () => proxy.file ?? (await videoFile?.()) ?? null,
    (cuts) => {
      const { trim: next, added } = splitV1AtShots(trimNow, cuts, length);
      if (added > 0) saveTrim(next);
      return added;
    }
  );
  /** Track: a text follows the person in the picture. */
  const gradeTracker=useTextTracker()
  const textTracker = useTextTracker();
  /** Pack 8: Auto reframe sets the Frame's keyframes so its window follows the speaker; V1's cuts are where it may jump. */
  const reframer = useReframer(
    () => {
      if (!videoSize || frame.ratio === 'source') return null;
      const win = cropSize(videoSize, frame.ratio);
      return {
        url: proxy.url ?? video.url,
        span: { start: trimNow.start, end: trimNow.end },
        removed: trimNow.removed ?? [],
        shots: trimNow.splits ?? [],
        share: { across: win.width / videoSize.width, down: win.height / videoSize.height },
      };
    },
    (keys) => onFrameChange({ ...frame, keys })
  );
  const v1Ops = useRef({ split: (_at: number): boolean => false, toggle: (): boolean => false, join: (_at?: number): boolean => false, pickAt: (_t: number) => {}, picked: null as VideoSpan | null });
  v1Ops.current = {
    picked: v1PickNow,
    split: (at) => {
      const rate = timecodeFps();
      const t = Math.round(at * rate) / rate;
      const next = splitV1(trimNow, t, length);
      if (!next) return false;
      saveTrim(next);
      setEditNote(`V1 cut at ${formatTimecode(t)}: click a piece of V1 and press Delete to leave it out of the MP4.`);
      return true;
    },
    toggle: () => {
      const piece = v1PickNow;
      if (!piece) return false;
      const wasOut = (trimNow.removed ?? []).some((r) => (piece.start + piece.end) / 2 > r.start && (piece.start + piece.end) / 2 < r.end);
      const next = toggleV1Piece(trimNow, piece, length);
      if (!next) {
        setEditNote('At least a second of the video has to stay in.');
        return true;
      }
      saveTrim(next);
      setEditNote(
        wasOut
          ? `Put back: ${formatTimecode(piece.start)} – ${formatTimecode(piece.end)} is in the MP4 again.`
          : `Cut out: ${formatTimecode(piece.start)} – ${formatTimecode(piece.end)} is left out of the MP4 and DaVinci (the timeline keeps it; Delete again puts it back).`
      );
      return true;
    },
    join: (at) => {
      // The cut asked for, else the picked piece's right edge, else its left one.
      const tries = at !== undefined ? [at] : v1PickNow ? [v1PickNow.end, v1PickNow.start] : [];
      for (const t of tries) {
        const next = joinV1(trimNow, t, length);
        if (next) {
          saveTrim(next);
          if (v1PickNow) setV1Pick(null);
          setEditNote('V1 joined again at that cut.');
          return true;
        }
      }
      if (tries.length > 0) setEditNote('Only two pieces both kept, or both cut out, can be joined: put the cut-out one back first.');
      return tries.length > 0;
    },
    pickAt: (t) => {
      if (!trimNow.splits?.length) return;
      const piece = v1Pieces(trimNow).find((p) => t >= p.start && t < p.end);
      if (!piece) return;
      setV1Pick({ start: piece.start, end: piece.end });
      setFocus('main');
    },
  };
  // Playing (or J going back), the playhead jumps over a piece cut out, as the MP4 will.
  const removedRef = useRef(trimNow.removed);
  removedRef.current = trimNow.removed;
  const lastSkip = useRef(0);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    if (!clock.isPlaying || !removedRef.current?.length) return;
    const to = skipRemoved(t, { start: 0, end: Infinity, removed: removedRef.current });
    if (to === t || performance.now() - lastSkip.current < 250) return;
    lastSkip.current = performance.now();
    onSeek(to);
  });
  clipKeys.current.focus = focus;
  const [aspect, setAspect] = useState<number | null>(null);
  /** The … menu on the picture: its zoom and guides. */
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const away = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setMoreOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [moreOpen]);

  // Captions are a step of the project's one history, like everything else here: Ctrl + Z anywhere undoes the last change.
  const saveCaptions = (next: EditedSubtitle[]) => onCaptionsChange(next);
  /**
   * Captions `moved` (by place in the list) went `by` seconds, giving `next`: the dub lines under them go too,
   * as moving the dub takes its captions. When Snap stops the dub short, the captions stop with it.
   */
  const moveCaptionsWithDub = (next: EditedSubtitle[], moved: number[], by: number) => {
    const dub = dubActions.current;
    const before = captionsRef.current;
    // Link off: only the captions move, each keeping where it belongs on the voice.
    if (!captionsLinked) {
      saveCaptions(keepCaptionVoice && moved.length > 0 ? keepCaptionVoice(before, next, moved) : next);
      return;
    }
    if (dub && onCaptionsWithDub && moved.length > 0) {
      const ids = new Set(moved);
      const spans = moved.filter((n) => before[n]).map((n) => ({ from: before[n].start, to: before[n].end }));
      const went = dub.shiftUnder(spans, by, (got) => {
        const round = (t: number) => Math.round(t * 1000) / 1000;
        onCaptionsWithDub(Math.abs(got - by) < 0.0005 ? next : before.map((c, n) => (ids.has(n) ? { ...c, start: round(c.start + got), end: round(c.end + got) } : c)));
      });
      if (went) return;
    }
    saveCaptions(next);
  };

  // A drag on the caption lane: kept in refs, since the lane is drawn again on every move.
  const drag = useRef<CaptionDrag | null>(null);
  const captionsRef = useRef(captions);
  captionsRef.current = captions;
  const captionWordsRef = useRef(captionWords);
  captionWordsRef.current = captionWords;
  const draftRef = useRef<EditedSubtitle[] | null>(null);
  draftRef.current = draft;
  const playheadRef = useRef(clock.currentTime);
  playheadRef.current = clock.currentTime;
  /** Splitting and joining captions, for the Blade and the keys: always with the newest captions and limits. */
  const captionOps = useRef({ split: (_index: number, _at: number): boolean => false, join: (_index: number): boolean => false });
  const actions = useRef({ saveCaptions, moveCaptionsWithDub, onSeek, onMainTransformChange });
  actions.current = { saveCaptions, moveCaptionsWithDub, onSeek, onMainTransformChange };
  /** The ease menu of a V1 keyframe diamond (right-click on it). */
  const [v1KeyMenu, setV1KeyMenu] = useState<{ x: number; y: number; t: number } | null>(null);
  /** A right-click on a caption, a text, a lane's name or an empty spot of those lanes, as Resolve's. */
  const [laneMenu, setLaneMenu] = useState<LaneMenuAt | null>(null);
  /** A Library card's right-click menu (2026-12-19): the card, its kind and id, where to draw the menu. */
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; kind: string; id: string; el: HTMLElement } | null>(null);
  /** Opens it, the thing under it picked first (one of a group keeps the group); read through a ref from the lanes' memo. */
  const openLaneMenu = useRef((_menu: LaneMenuAt) => {});
  // Read at a press, which may come from an older render's handler.
  const snapRef = useRef(snap);
  snapRef.current = snap;

  // The speed, from the keyboard (there is no speed button): [ slower, ] faster, \ back to 1×; never while typing.
  const rateKeys = useRef({ rate: playbackRate, set: onPlaybackRateChange });
  rateKeys.current = { rate: playbackRate, set: onPlaybackRateChange };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== '[' && e.key !== ']' && e.key !== '\\') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const { rate, set } = rateKeys.current;
      if (!set) return;
      e.preventDefault();
      const at = PLAY_RATES.indexOf(rate);
      const here = at < 0 ? PLAY_RATES.indexOf(1) : at;
      set(e.key === '\\' ? 1 : PLAY_RATES[Math.max(0, Math.min(PLAY_RATES.length - 1, here + (e.key === ']' ? 1 : -1)))]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Delete (or Backspace) removes the picked text, picked on the picture, its lane or the Text tab; never while typing.
  // It is caught before Edit timing's own Delete, so a dub line is not removed with it.
  const textKeys = useRef({ focus: null as Focus, selectedTextId, remove: (_id: string) => {} });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.ms-root')) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { focus: now, selectedTextId: id, remove } = textKeys.current;
      if (now !== 'text' || !id) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      remove(id);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  textKeys.current = {
    focus,
    selectedTextId,
    remove: (id) => {
      onTextsChange(textsRef.current.filter((t) => t.id !== id));
      setSelectedTextId(null);
      setFocus(null);
    },
  };

  // Texts behind the person: where they are, whether a person is there, and what the picture cuts them from.
  const personSpans = useBehindSpans(textsNow);
  const { checks: personChecks, version: personVersion } = usePersonPrepare(video.url, personSpans, playheadRef.current);
  const personCut = useMemo<PersonCut>(
    () => ({ video: () => stageRef.current?.querySelector('video') ?? null, url: video.url, version: personVersion, videoSize, frame, on: personOn, showCut, move: v1, moveKeys: v1Keys }),
    [video.url, personVersion, videoSize, frame, personOn, showCut, v1, v1Keys]
  );

  const lanes = useMemo<ExtraLane[]>(() => {
    const videoLane = (laneClock: LaneClock) => {
      const { pct, windowSeconds, onScreen, timeAt } = laneClock;
      const cutLook = { background: 'repeating-linear-gradient(135deg, rgba(10,11,13,0.82) 0 6px, rgba(10,11,13,0.6) 6px 12px)' };
      return (
      <>
        <FilmStrip clock={laneClock} thumbs={thumbs} duration={duration} aspect={videoSize ? videoSize.width / videoSize.height : 16 / 9} name={video.name} view={laneView} />
        {duration > 0 && (
          // V1 is the original, with its sound, the dub and the captions lined up on it: dragging it moves all of them, as
          // linked clips move in Resolve (the lead-in to the right; past none to the left cuts its start). A click does nothing more.
          <div
            className="absolute top-0 bottom-0 z-[5] touch-none"
            style={{ left: `${pct(0)}%`, width: `${pct(duration) - pct(0)}%` }}
            title={trimNow.splits?.length ? 'Click a piece to pick it (Delete cuts it out of the MP4, again puts it back) · drag to move the whole timeline' : 'Drag to move the whole timeline: the video, its sound, the dub and the captions together · B or Ctrl + B cuts V1'}
            onPointerDown={(e) => {
              if (e.button !== 0 || blade) return;
              // A click (no drag) lets go of whatever is picked, as a click off it anywhere does.
              const x0 = e.clientX;
              const up = (ev: PointerEvent) => {
                window.removeEventListener('pointerup', up);
                if (Math.abs(ev.clientX - x0) < DRAG_PX) {
                  groupApi.current.marquee([], false);
                  // V1 cut by the Blade: the click picks the piece under it.
                  v1Ops.current.pickAt(timeAt(ev.clientX));
                }
              };
              window.addEventListener('pointerup', up);
              dubActions.current?.leadDrag(e.clientX);
            }}
          />
        )}
        {blade && (
          // The Blade cuts V1 where it is clicked (pack 1): a piece then picks, and Delete leaves it out of the MP4.
          <div
            className="absolute inset-0 z-[8] cursor-crosshair"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!v1Ops.current.split(timeAt(e.clientX))) setEditNote('V1 is cut there already, or that is its end.');
            }}
          />
        )}
        {/* V1's pieces cut out: struck through where they stay on the timeline. */}
        {v1Pieces(trimNow).filter((p) => p.removed && onScreen(p.start, p.end)).map((p) => (
          <span
            key={`out${p.start}`}
            className="absolute top-0 bottom-0 z-[6] pointer-events-none flex items-center justify-center overflow-hidden"
            style={{ ...cutLook, left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%`, boxShadow: 'inset 0 0 0 1px rgba(244,63,94,0.55)' }}
          >
            <span className="px-1 rounded bg-black/70 text-[10px] font-semibold text-rose-200 whitespace-nowrap">Cut out</span>
          </span>
        ))}
        {/* The picked piece, outlined. */}
        {v1Pick && focus === 'main' && onScreen(v1Pick.start, v1Pick.end) && (
          <span
            className="absolute top-0 bottom-0 z-[7] pointer-events-none rounded-[3px] ring-2 ring-inset ring-amber-300"
            style={{ left: `${pct(v1Pick.start)}%`, width: `${pct(v1Pick.end) - pct(v1Pick.start)}%` }}
          />
        )}
        {/* The cuts: a white line each; a double-click joins the two pieces again. */}
        {(trimNow.splits ?? []).filter((t) => onScreen(t - 0.5, t + 0.5)).map((t) => (
          <span
            key={`cut${t}`}
            className="absolute top-0 bottom-0 z-[7] w-2 -ml-1 flex justify-center cursor-default group/cut"
            style={{ left: `${pct(t)}%` }}
            title={`V1 cut at ${formatTimecode(t)}. Double-click to join the two pieces (both kept, or both cut out).`}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              v1Ops.current.join(t);
            }}
          >
            <span className="w-[2px] h-full bg-white/85 group-hover/cut:bg-amber-200 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />
          </span>
        ))}
        {duration > 0 && onScreen(duration, duration + 1) && (
          <span className="absolute top-0 bottom-0 right-0 bg-slate-950/80" style={{ left: `${pct(duration)}%` }} title="The video ends here" />
        )}
        {/* V1 Transform's keyframes: drag along to move one, right-click to ease it, double-click opens V1's inspector. */}
        {keyTimes(v1Keys).map((k) => {
          if (!onScreen(k - 0.2, k + 0.2)) return null;
          const ease = easeAt(v1Keys, k);
          return (
            <span
              key={`v1k${k}`}
              role="button"
              aria-label={`V1 keyframe at ${formatCaptionTime(k)}`}
              title={`V1 keyframe at ${formatCaptionTime(k)} · ${EASES.find((x) => x.e === ease)?.label ?? 'mixed eases'} · drag to move it · right-click to ease · double-click to open V1`}
              className={`absolute z-10 w-2.5 h-2.5 -ml-[5px] rotate-45 rounded-[1px] border touch-none cursor-ew-resize ${frame.ratio !== 'source' && frame.keys.length > 0 ? 'bottom-[18px]' : 'bottom-1'} ${
                ease && ease !== 'linear' ? 'bg-sky-300 border-sky-900' : 'bg-amber-300 border-amber-900'
              }`}
              style={{ left: `${pct(k)}%` }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.dataset.x = String(e.clientX);
              }}
              onPointerMove={(e) => {
                const el = e.currentTarget;
                if (!el.hasPointerCapture(e.pointerId)) return;
                if (!el.dataset.moved && Math.abs(e.clientX - Number(el.dataset.x)) < 3) return;
                el.dataset.moved = '1';
                el.style.left = `${pct(moveKeyTime(v1Keys, k, Math.max(0, timeAt(e.clientX))).at)}%`;
              }}
              onPointerUp={(e) => {
                const el = e.currentTarget;
                const moved = el.dataset.moved === '1';
                delete el.dataset.moved;
                if (!moved) {
                  actions.current.onSeek(k);
                  return;
                }
                const next = moveKeyTime(v1Keys, k, Math.max(0, timeAt(e.clientX)));
                actions.current.onMainTransformChange?.(v1, next.keys);
                actions.current.onSeek(next.at);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setFocus('main');
                actions.current.onSeek(k);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setV1KeyMenu({ x: e.clientX, y: e.clientY, t: k });
              }}
            />
          );
        })}
        {frame.ratio !== 'source' &&
          frame.keys.map((k) =>
            onScreen(k.t - 0.2, k.t + 0.2) ? (
              <button
                key={k.t}
                type="button"
                onClick={() => {
                  actions.current.onSeek(k.t);
                  setFrameOpen(true);
                }}
                data-frame-key=""
                title={`Frame keyframe at ${formatCaptionTime(k.t)}: click to go there`}
                className="absolute bottom-1 z-10 w-2.5 h-2.5 -ml-[5px] rotate-45 bg-amber-400 border border-amber-900 cursor-default"
                style={{ left: `${pct(k.t)}%` }}
              />
            ) : null
          )}
        {length > 0 && (
          <>
            {trimNow.start > 0 && (
              <span className="absolute top-0 bottom-0" style={{ ...cutLook, left: `${pct(0)}%`, width: `${pct(trimNow.start) - pct(0)}%` }} title="Cut off: left out of the MP4" />
            )}
            {trimNow.end < length && (
              <span className="absolute top-0 bottom-0" style={{ ...cutLook, left: `${pct(trimNow.end)}%`, width: `${pct(length) - pct(trimNow.end)}%` }} title="Cut off: left out of the MP4" />
            )}
          </>
        )}
      </>
      );
    };
    // Captions that animate show the animation's name under their words.
    const moving = Boolean(captionStyle.motion || captionStyle.smart.on || captionStyle.pattern.ids.length || cues.some((c) => c.motion));
    const captionLane = ({ pct, windowSeconds, onScreen, timeAt, dubHueAt }: LaneClock) => {
      const press = (index: number) => (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (blade) {
          captionOps.current.split(index, timeAt(e.clientX));
          return;
        }
        // Ctrl + click adds a caption to what is picked, or takes it out, as for clips and texts.
        if (e.ctrlKey || e.metaKey) {
          groupApi.current.toggle(`s:${index}`);
          return;
        }
        const box = e.currentTarget.getBoundingClientRect();
        if (captionZoneAt(e.clientX - box.left, box.width) === 'move' && !e.altKey && !e.shiftKey && groupApi.current.grab(`s:${index}`, e, { timeAt, windowSeconds })) return;
        const laneWidth = e.currentTarget.parentElement?.getBoundingClientRect().width || box.width || 1;
        drag.current = {
          index,
          zone: captionZoneAt(e.clientX - box.left, box.width),
          t0: timeAt(e.clientX),
          x0: e.clientX,
          moved: false,
          snapWithin: snapRef.current ? (SNAP_PX / laneWidth) * windowSeconds : 0,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      };
      const move = (e: React.PointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (!d) return;
        if (!d.moved && Math.abs(e.clientX - d.x0) < DRAG_PX) return;
        d.moved = true;
        setDraft(dragCaption(captionsRef.current, d.index, d.zone, timeAt(e.clientX) - d.t0, { snaps: [playheadRef.current], snapWithin: d.snapWithin, total, words: captionWordsRef.current }));
      };
      const release = () => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const next = draftRef.current;
        setDraft(null);
        setPicked(d.index);
        setFocus('caption');
        if (!d.moved) actions.current.onSeek(captionsRef.current[d.index]?.start ?? 0);
        else if (next && next !== captionsRef.current) {
          // A caption moved whole takes the dub under it along; a trimmed edge moves only the caption.
          const was = captionsRef.current[d.index];
          const now = next[d.index];
          if (d.zone === 'move' && was && now) actions.current.moveCaptionsWithDub(next, [d.index], now.start - was.start);
          else actions.current.saveCaptions(next);
        }
      };
      const names = captionPresets(captionStyle, cues);
      // While the picked things are dragged together, the picked captions go with them.
      const shown = groupShift && groupIds.captions.size > 0 ? cues.map((c, n) => (groupIds.captions.has(String(n)) ? { ...c, start: c.start + groupShift, end: c.end + groupShift } : c)) : cues;
      const held = holdCaptionGaps(shown, holdWith);
      return (
        <div
          className="absolute inset-0"
          onContextMenu={(e) => {
            e.preventDefault();
            openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'captions' });
          }}
        >
          {/* Held on screen until the next caption, with no voice under it: drawn hatched, behind the captions. */}
          {held.map((h, n) =>
            h.end > shown[n].end + 0.01 && onScreen(shown[n].end, h.end) ? (
              <span
                key={`hold-${n}`}
                aria-hidden="true"
                className="absolute top-1 bottom-1 rounded-r-[4px] border border-l-0 border-dashed border-sky-400/35 pointer-events-none"
                style={{
                  left: `${pct(shown[n].end)}%`,
                  width: `${((h.end - shown[n].end) / windowSeconds) * 100}%`,
                  background: 'repeating-linear-gradient(135deg, rgba(56,189,248,0.16) 0 5px, rgba(56,189,248,0.05) 5px 10px)',
                }}
              />
            ) : null
          )}
          {shown.map((cue, n) => {
            if (!onScreen(cue.start, cue.end)) return null;
            // Link off: a caption moved off its voice (or left behind by it) says by how much; a click on that puts it back.
            const off = captionVoiceOffset?.(cue) ?? null;
            // The colour of its dub line, as the clip under it is drawn (Clip colours: By line).
            const hue = dubHueAt?.(cue.start, cue.end);
            const lit = n === active || n === picked || groupIds.captions.has(String(n));
            return (
              <div
                key={n}
                role="button"
                tabIndex={-1}
                onPointerDown={press(n)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'caption', index: n });
                }}
                onPointerMove={move}
                onPointerUp={release}
                onPointerCancel={() => {
                  drag.current = null;
                  setDraft(null);
                }}
                title={`${formatCaptionTime(cue.start)} – ${formatCaptionTime(cue.end)}\n${cue.text}\n\n${
                  off !== null
                    ? `${Math.abs(off).toFixed(2)} s ${off > 0 ? 'after' : 'before'} its voice`
                    : 'On the voice: starts on its first word, ends on its last'
                }\n\n${captionsLinked ? 'Drag to move it with its voice' : 'Drag to move it on its own (Link is off)'} · drag an edge to go word by word · click to go there`}
                className={`@container group absolute top-1 bottom-1 min-w-[3px] rounded-[3px] border px-1.5 text-[10.5px] ${moving ? 'leading-[15px] pt-0.5' : 'leading-[20px]'} truncate cursor-default touch-none select-none ${
                  hue
                    ? `text-white hover:brightness-125 ${lit ? '!border-slate-200' : ''}`
                    : lit
                      ? 'bg-[#55585f] border-slate-200 text-white'
                      : 'bg-[#3a3c42] border-[#4b4e56] text-slate-200 hover:bg-[#45474e]'
                } ${off !== null ? '!border-amber-400' : ''}`}
                style={{
                  left: `${pct(cue.start)}%`,
                  width: `${((cue.end - cue.start) / windowSeconds) * 100}%`,
                  ...(hue && { background: shadeOf(hue, lit ? 0.6 : 0.45), borderColor: shadeOf(hue, 0.3) }),
                }}
              >
                <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-white/25" />
                {/* Mock C: grey boxes as DaVinci's subtitles; the words only where a box has room for them (the tip always has them) */}
                <span className="@max-[72px]:invisible">{cue.text.replace(/\n/g, ' ')}</span>
                {moving && <span className="block truncate text-[9.5px] leading-[12px] text-violet-200/90">{presetById(names.get(cue) ?? '')?.name ?? ''}</span>}
                <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-white/25" />
                {off !== null && (
                  <span
                    role="button"
                    tabIndex={-1}
                    title={`${Math.abs(off).toFixed(2)} s ${off > 0 ? 'after' : 'before'} its voice. Click to put it back on its voice.`}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      onCaptionBackOnVoice?.(n);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-1 rounded-[3px] bg-amber-500/25 hover:bg-amber-500/45 text-amber-100 font-mono text-[9.5px] leading-[14px] cursor-default"
                  >
                    {off > 0 ? '+' : '−'}
                    {Math.abs(off).toFixed(2)} s
                  </span>
                )}
              </div>
            );
          })}
        </div>
      );
    };
    /**
     * T1 (in front of everything) or T2 (behind the person): drag a text down or up past its lane to move it to the other.
     * SC: the Screen page's replacements of words on the video, moved only in time.
     */
    const textLane = (which: 'front' | 'behind' | 'screen', copyLane?: string, kineticRow?: number) => ({ pct, windowSeconds, onScreen, timeAt }: LaneClock) => {
      const behindLane = which === 'behind';
      // A copied text's lane (one per language) and a kinetic row move only in time, as Screen text does.
      const screenLane = which === 'screen' || Boolean(copyLane) || kineticRow !== undefined;
      return (
      <div
        className="absolute inset-0"
        onContextMenu={(e) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'texts', lane: which, ...(copyLane ? { copy: copyLane } : {}) });
        }}
      >
        {textsNow.map((item) => {
          const here =
            kineticRow !== undefined
              ? item.kinetic?.row === kineticRow
              : copyLane
                ? item.copy?.lane === copyLane
                : which === 'screen'
                  ? Boolean(item.screen)
                  : !item.screen && !item.copy && !item.kinetic && item.behind === behindLane;
          if (!here || !onScreen(item.start, item.end)) return null;
          const lift = textLift?.id === item.id ? textLift : null;
          return (
            <div
              key={item.id}
              role="button"
              tabIndex={-1}
              title={`${formatCaptionTime(item.start)} – ${formatCaptionTime(item.end)}\n${item.text}\n\nDrag to move it · drag an edge to change when it shows · click to edit it\n${
                copyLane ? `Copies the animation of "${item.copy?.from.replace(/\n/g, ' / ')}"${item.copy?.ref ? ` (${item.copy.ref})` : ''}${item.copy?.auto ? ' · Automatic words' : ''}` : screenLane ? 'Replaces words on the video (Screen page)' : behindLane ? 'Drag it up to T1 to bring it in front of the person' : 'Drag it down to T2 to put it behind the person'
              }`}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'text', id: item.id });
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                if ((e.ctrlKey || e.metaKey) && !blade) {
                  groupApi.current.toggle(`t:${item.id}`);
                  return;
                }
                const box = e.currentTarget.getBoundingClientRect();
                const zone = captionZoneAt(e.clientX - box.left, box.width);
                if (zone === 'move' && !e.altKey && !e.shiftKey && groupApi.current.grab(`t:${item.id}`, e, { timeAt, windowSeconds })) return;
                textDrag.current = { id: item.id, zone, t0: timeAt(e.clientX), x0: e.clientX, y0: e.clientY, behind: item.behind, moved: false };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = textDrag.current;
                if (!d) return;
                const dy = e.clientY - d.y0;
                if (!d.moved && Math.abs(e.clientX - d.x0) < DRAG_PX && Math.abs(dy) < DRAG_PX) return;
                d.moved = true;
                // Past most of a lane's height down from T1 (or up from T2), it lands on the other lane when let go. Screen text stays on its own lane.
                if (d.zone === 'move' && !screenLane) {
                  const flip = d.behind ? dy < -TEXT_LANE_HEIGHT * 0.8 : dy > TEXT_LANE_HEIGHT * 0.8;
                  setTextLift(Math.abs(dy) >= DRAG_PX ? { id: d.id, dy, behind: flip ? !d.behind : d.behind } : null);
                }
                const dt = timeAt(e.clientX) - d.t0;
                setTextDraft(
                  textsRef.current.map((t) => {
                    if (t.id !== d.id) return t;
                    const len = t.end - t.start;
                    if (d.zone === 'start') return { ...t, start: Math.max(0, Math.min(t.end - 0.2, t.start + dt)) };
                    if (d.zone === 'end') return { ...t, end: Math.min(length, Math.max(t.start + 0.2, t.end + dt)) };
                    const start = Math.max(0, Math.min(length - len, t.start + dt));
                    return { ...t, start, end: start + len };
                  })
                );
              }}
              onPointerUp={() => {
                const d = textDrag.current;
                textDrag.current = null;
                if (!d) return;
                const landed = textLift?.id === d.id ? textLift.behind : d.behind;
                setTextLift(null);
                const draft = textDraftRef.current;
                setTextDraft(null);
                setSelectedTextId(d.id);
                setFocus('text');
                if (!d.moved) return;
                const next = (draft ?? textsRef.current).map((t) => (t.id === d.id && t.behind !== landed ? { ...t, behind: landed } : t));
                onTextsChange([...next].sort((a, b) => a.start - b.start));
              }}
              onPointerCancel={() => {
                textDrag.current = null;
                setTextDraft(null);
                setTextLift(null);
              }}
              className={`group absolute top-1 bottom-1 min-w-[3px] rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] truncate cursor-default touch-none select-none ${behindLane ? 'border-dashed' : ''} ${
                lift && lift.behind !== item.behind
                  ? 'bg-violet-500/45 border-violet-200 text-white z-20 shadow-lg shadow-black/50'
                  : item.id === selectedTextId || groupIds.texts.has(item.id)
                    ? screenLane
                      ? 'bg-teal-400/35 border-teal-200 text-white'
                      : 'bg-fuchsia-400/35 border-fuchsia-200 text-white'
                    : screenLane
                      ? 'bg-teal-500/15 border-teal-400/40 text-teal-100 hover:bg-teal-500/25'
                      : 'bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-100 hover:bg-fuchsia-500/25'
              }`}
              style={{ left: `${pct(item.start)}%`, width: `${((item.end - item.start) / windowSeconds) * 100}%`, transform: lift ? `translateY(${lift.dy}px)` : undefined }}
            >
              <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-fuchsia-200/40" />
              {lift && lift.behind !== item.behind && <span className="mr-1 font-semibold">{lift.behind ? '→ T2 · behind the person ·' : '→ T1 · in front ·'}</span>}
              {item.title !== 'none' && <span className="mr-1 opacity-70">{TEXT_TITLES.find((d) => d.id === item.title)?.label} ·</span>}
              {item.text.replace(/\n/g, ' ') || 'Empty'}
              <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize group-hover:bg-fuchsia-200/40" />
            </div>
          );
        })}
      </div>
      );
    };
    return [
      {
        key: 'video',
        label: 'V1',
        kind: 'video' as const,
        visibility: { label: 'Video strip', shownByDefault: true },
        height: VIDEO_LANE_HEIGHT,
        mediaEnd: length,
        // Folded, and in the navigator: the video's own span.
        bars: [{ start: 0, end: length }],
        color: '#8b5cf6',
        // Right-click: add a track above V1 (the menu only sets state, so an older copy of it is as good).
        onHeadMenu: (e) => insertLane.openTrackMenu(e, 1),
        head: (
          <>
            <span className="font-mono text-[10.5px] font-semibold text-slate-200">V1</span>
            <span className={`truncate flex-1 ${v1Off ? 'text-slate-500' : ''}`} title={video.name}>Video</span>
            <button
              type="button"
              onClick={() => setFocus('main')}
              data-on={isMoved(v1) || hasKeys(v1Keys) || undefined}
              aria-label="Size and place of the video (V1)"
              title={hasKeys(v1Keys) ? 'V1 moves with keyframes: click to set them' : isMoved(v1) ? `V1 is zoomed ${Math.round(v1.zoom * 100)} %, moved or turned: click to set it` : 'Zoom, move or turn the video in the frame'}
              className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center hover:bg-slate-800 cursor-default ${hasKeys(v1Keys) ? 'text-amber-300' : isMoved(v1) ? 'text-violet-300' : 'text-slate-400 hover:text-slate-100'}`}
            >
              <Move className="w-3.5 h-3.5" />
            </button>
            {(() => {
              const at = LANE_VIEWS.findIndex((v) => v.id === laneView);
              const now = LANE_VIEWS[at];
              const next = LANE_VIEWS[(at + 1) % LANE_VIEWS.length];
              const Icon = now.icon;
              return (
                <button
                  type="button"
                  onClick={() => setLaneView(next.id)}
                  aria-label={`Video lane shows: ${now.label}. Show ${next.label}`}
                  title={`Shows: ${now.label} · click for ${next.label}`}
                  className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })()}
            <button
              type="button"
              data-on={v1Off || undefined}
              aria-label={v1Off ? 'Show V1' : 'Hide V1'}
              title={v1Off ? "V1 is off: black under the clips, here, in the MP4 and in Resolve; its sound and the dub play on. Click to turn it on" : "Turn V1's picture off: black under the clips, here, in the MP4 and in Resolve; its sound and the dub play on"}
              onClick={() => toggleV1()}
              className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center hover:bg-slate-800 cursor-default ${v1Off ? 'text-slate-600' : 'text-slate-400 hover:text-slate-100'}`}
            >
              {v1Off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </>
        ),
        render: (lane: LaneClock) => <div className={`absolute inset-0 ${v1Off ? 'opacity-35' : ''}`}>{videoLane(lane)}</div>,
      },
      // FX: only while a look is on it (Filters adds one).
      ...(looks.length > 0
        ? [
            {
              key: 'looks',
              label: 'Looks',
              kind: 'video' as const,
              visibility: { label: 'Looks', shownByDefault: true },
              height: TEXT_LANE_HEIGHT,
              bars: looks.map((l) => ({ start: l.start, end: l.end, id: l.id })),
              pick: 'l',
              color: '#fb923c',
              head: (
                <>
                  <span className="font-mono text-[10.5px] font-semibold text-orange-300">FX</span>
                  <span className="truncate" title="Looks: colour grades over the video and its clips">Look</span>
                </>
              ),
              render: (laneClock: LaneClock) => (
                <LookLaneBody
                  clock={laneClock}
                  looks={looks}
                  pickedId={selectedLookId}
                  length={length}
                  onPick={pickLook}
                  onChange={changeLooks}
                  marked={groupIds.looks}
                  shift={groupShift}
                  onToggle={(id) => groupApi.current.toggle(`l:${id}`)}
                  onGrab={(id, e) => groupApi.current.grab(`l:${id}`, e, laneClock)}
                />
              ),
            },
          ]
        : []),
      // SC: the Screen page's replacements of words on the video, only while there are some.
      ...(anyScreen
        ? [
            {
              key: 'screenText',
              label: 'SC',
              kind: 'text' as const,
              height: TEXT_LANE_HEIGHT,
              group: TEXT_GROUP,
              bars: textsNow.filter((t) => t.screen).map((t) => ({ start: t.start, end: t.end, id: t.id })),
              pick: 't',
              color: '#2dd4bf',
              onPickBar: pickTextBar,
              head: (
                <>
                  <span className="font-mono text-[10.5px] font-semibold text-teal-300">SC</span>
                  <span className="truncate" title="Screen text: your words over the video's own words (the Screen page made them)">
                    Screen text
                  </span>
                </>
              ),
              render: textLane('screen'),
              onHeadMenu: (e: React.MouseEvent) => {
                e.preventDefault();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, kind: 'texts', lane: 'screen' });
              },
            },
          ]
        : []),
      // T3, T4…: texts that copy a reference's animation, one lane per language (Copy animation on the Screen page).
      ...copyLanes(textsNow).map(({ lane, label }) => ({
        key: `copy:${lane}`,
        label,
        kind: 'text' as const,
        height: TEXT_LANE_HEIGHT,
        group: TEXT_GROUP,
        bars: textsNow.filter((t) => t.copy?.lane === lane).map((t) => ({ start: t.start, end: t.end, id: t.id })),
        pick: 't',
        color: '#818cf8',
        onPickBar: pickTextBar,
        head: (
          <>
            <span className="font-mono text-[10.5px] font-semibold text-indigo-300">{label}</span>
            <span className="truncate" title={`${lane}: texts that copy a reference's animation (Screen page · Copy animation)`}>
              {languageName(lane)}
            </span>
          </>
        ),
        render: textLane('front', lane),
        onHeadMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, kind: 'texts', lane: 'front', copy: lane });
        },
      })),
      // K1, K2…: kinetic text from speech, its blocks taking turns so none overlap on a lane.
      ...[...new Set(textsNow.flatMap((t) => (t.kinetic ? [t.kinetic.row] : [])))]
        .sort((a, b) => a - b)
        .map((row) => ({
          key: `kinetic:${row}`,
          label: `K${row + 1}`,
          kind: 'text' as const,
          height: TEXT_LANE_HEIGHT,
          group: TEXT_GROUP,
          bars: textsNow.filter((t) => t.kinetic?.row === row).map((t) => ({ start: t.start, end: t.end, id: t.id })),
          pick: 't',
          color: '#a78bfa',
          onPickBar: pickTextBar,
          head: (
            <>
              <span className="font-mono text-[10.5px] font-semibold text-violet-300">K{row + 1}</span>
              <span className="truncate" title="Kinetic text from speech: blocks that build word by word as said">
                Kinetic
              </span>
            </>
          ),
          render: textLane('front', undefined, row),
        })),
      {
        key: 'texts',
        label: 'T1',
        kind: 'text' as const,
        visibility: { label: 'Text overlays', shownByDefault: textsNow.some((t) => !t.screen && !t.copy) },
        height: TEXT_LANE_HEIGHT,
        group: TEXT_GROUP,
        bars: textsNow.filter((t) => !t.behind && !t.screen && !t.copy && !t.kinetic).map((t) => ({ start: t.start, end: t.end, id: t.id })),
        pick: 't',
        color: '#e879f9',
        onPickBar: pickTextBar,
        head: (
          <>
            <span className="font-mono text-[10.5px] font-semibold text-fuchsia-300">T1</span>
            <span className="truncate">Text</span>
          </>
        ),
        render: textLane('front'),
        onHeadMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, kind: 'texts', lane: 'front' });
        },
      },
      // Behind the person: only while some text is there (a text dragged down from T1 lands on T2).
      ...(anyBehind
        ? [
            {
              key: 'person',
              label: 'Person',
              kind: 'text' as const,
              height: TEXT_LANE_HEIGHT,
              group: TEXT_GROUP,
              bars: personSpans,
              color: '#34d399',
              head: <PersonLaneHead on={personOn} onToggle={() => setPersonOn((v) => !v)} />,
              render: (laneClock: LaneClock) => <PersonLaneBody clock={laneClock} spans={personSpans} checks={personChecks} on={personOn} />,
            },
            {
              key: 'textsBehind',
              label: 'T2',
              kind: 'text' as const,
              height: TEXT_LANE_HEIGHT,
              group: TEXT_GROUP,
              bars: textsNow.filter((t) => t.behind && !t.screen && !t.copy && !t.kinetic).map((t) => ({ start: t.start, end: t.end, id: t.id })),
              pick: 't',
              color: '#a78bfa',
              onPickBar: pickTextBar,
              head: (
                <>
                  <span className="font-mono text-[10.5px] font-semibold text-fuchsia-300">T2</span>
                  <span className="truncate" title="Texts behind the person: the speaker stands in front of them">
                    Behind
                  </span>
                </>
              ),
              render: textLane('behind'),
              onHeadMenu: (e: React.MouseEvent) => {
                e.preventDefault();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, kind: 'texts', lane: 'behind' });
              },
            },
          ]
        : []),
      {
        key: 'captions',
        label: 'Captions',
        kind: 'captions' as const,
        visibility: { label: 'Captions', shownByDefault: true },
        height: moving ? CAPTION_LANE_HEIGHT + 10 : CAPTION_LANE_HEIGHT,
        bars: cues.map((c, n) => ({ start: c.start, end: c.end, id: String(n) })),
        pick: 's',
        color: '#38bdf8',
        head: (
          <>
            <span className="font-mono text-[10.5px] font-semibold text-sky-300">ST1</span>
            <span className={`truncate ${captionsOff ? 'text-slate-500' : ''}`}>Captions</span>
            <button
              type="button"
              data-on={captionsOff || undefined}
              aria-pressed={!captionsOff}
              aria-label={captionsOff ? 'Turn the captions on' : 'Turn the captions off'}
              title={captionsOff ? 'Captions are off: not in the preview and not in the MP4, as a DaVinci subtitle track turned off. Click to turn them on' : 'Turn the captions off: the MP4 is made without them, as a DaVinci subtitle track turned off'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                toggleCaptionsTrack();
              }}
              className={`shrink-0 w-6 h-6 rounded-md flex items-center justify-center hover:bg-white/10 cursor-default ${captionsOff ? 'text-rose-400' : 'text-slate-100'}`}
            >
              {/* Both head icons the same size and weight, bright so they read at a glance (user, 2026-12-19) */}
              {captionsOff ? <CaptionsOff className="w-[17px] h-[17px]" strokeWidth={2.2} /> : <Captions className="w-[17px] h-[17px]" strokeWidth={2.2} />}
            </button>
            <button
              type="button"
              aria-pressed={holdCaptions}
              aria-label={`Between captions: ${HOLD_LABEL[holdMode]}`}
              title={
                holdMode === 'hold'
                  ? 'Hold till next: each caption stays until the next starts (hatched). Click: end with the voice'
                  : holdMode === 'bridge'
                    ? `Bridge short gaps: gaps up to ${bridgeSeconds} s are held over (hatched), longer pauses stay empty. Click: hold till next`
                    : 'End with voice: each caption ends with its last word. Click: bridge short gaps'
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setHold({ mode: HOLD_NEXT[holdMode] });
              }}
              className={`ml-auto shrink-0 h-6 min-w-6 px-1 rounded-md flex items-center justify-center gap-0.5 cursor-default ${holdCaptions ? 'text-sky-300 bg-sky-400/20' : 'text-slate-100 hover:bg-white/10'}`}
            >
              <ArrowRightToLine className="w-[17px] h-[17px]" strokeWidth={2.2} />
              {holdMode === 'bridge' && <span className="text-[9px] font-semibold leading-none">{bridgeSeconds}s</span>}
            </button>
          </>
        ),
        render: (lane: LaneClock) => <div className={`absolute inset-0 ${captionsOff ? 'opacity-35' : ''}`}>{captionLane(lane)}</div>,
        onHeadMenu: (e: React.MouseEvent) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, kind: 'captions' });
        },
      },
    ];
    // The lanes read the texts' drag handlers through refs; these say when they are drawn again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumbs, duration, videoSize, laneView, cues, active, picked, video.name, total, length, trimNow.start, trimNow.end, trimmed, v1CutKey, v1Pick, focus, textsNow, selectedTextId, frame, textLift, anyBehind, anyScreen, personOn, personSpans, personChecks, looks, selectedLookId, v1, v1Keys, captionStyle, blade, groupIds, groupShift, holdWith, v1Off, captionsOff, toggleCaptionsTrack]);

  // On the page's own layer, above the app's header, whatever the Dub step sits in.
  const tabs: { id: PanelId; label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number; absoluteStrokeWidth?: boolean }>; hint: string }[] = [
    { id: 'fav', label: 'Favourites', icon: Star, hint: 'What you starred, and what you used last' },
    { id: 'media', label: 'Media', icon: FolderOpen, hint: 'Videos and sound brought in: drag one onto the timeline' },
    { id: 'captions', label: 'Captions', icon: Subtitles, hint: 'Fine-tune a caption, or retype, retime, split and merge them all' },
    { id: 'style', label: 'Styles', icon: Palette, hint: 'Ready looks for captions: click one to use it; fine-tune it in the Inspector' },
    { id: 'text', label: 'Texts', icon: Type, hint: 'Words of your own over the picture: effects, and how each comes in, moves and goes' },
    { id: 'motion', label: 'Effects', icon: Orbit, hint: 'Animations for texts and captions: click one to use it, Ctrl + click to take turns' },
    { id: 'titles', label: 'Titles', icon: LayoutTemplate, hint: 'Ready-made titles, names and labels: click one to add it at the playhead' },
    { id: 'screen', label: 'Screen text', icon: ScanText, hint: 'Find English words burned into the video and put your translation in their place' },
    { id: 'transitions', label: 'Transitions', icon: Blend, hint: 'Dissolves, dips, wipes, slides and an iris: on a cut between two clips' },
    { id: 'filters', label: 'Looks', icon: Contrast, hint: 'Looks: colour the video from the playhead; each lands on the Look lane' },
  ];
  // The caption picked; else the one being said; else the next one after the playhead (or the last).
  const upcoming = cues.findIndex((c) => c.start >= clock.currentTime);
  const selected = picked >= 0 && picked < cues.length ? picked : active >= 0 ? active : upcoming >= 0 ? upcoming : cues.length - 1;
  // The list's own measure (letters as read, Indian scripts by akshara), so the count and the amber rows agree.
  const fast = useMemo(() => cues.filter((c) => subtitleStats(c, { maxChars: Infinity, maxLines: Infinity, maxCps }).overCps).length, [cues, maxCps]);
  // The still nearest the playhead, under the Frame's small picture and the zoom navigator.
  const stillNow = thumbs.length ? thumbs.reduce((a, b) => (Math.abs(b.t - clock.currentTime) < Math.abs(a.t - clock.currentTime) ? b : a)).src : null;
  const framed = frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : null;
  const shape = framed ? frame.ratio : videoSize ? ratioLabel(videoSize.width, videoSize.height) : aspect ? ratioLabel(aspect, 1) : '16:9';
  // What the inspector shows: the thing picked last while it is still there, else the project.
  const pickedText = textsNow.find((t) => t.id === selectedTextId) ?? null;
  const pickedLook = looks.find((l) => l.id === selectedLookId) ?? null;
  /** Snapshot: the picture at the playhead through the Frame, with its look, saved as a PNG. */
  const takeSnapshot = async () => {
    const t = clock.getLiveTime?.() ?? clock.currentTime;
    // With the proxy playing, the still comes from the original, at its full size.
    const el = proxy.url ? await openHiddenVideo(video.url).then(async (v) => (await seekVideo(v, t), v)).catch(() => null) : stageRef.current?.querySelector('video');
    setSnapNote(null);
    try {
      if (!el) throw new Error('The video is not showing yet.');
      const size = el.videoWidth && el.videoHeight ? { width: el.videoWidth, height: el.videoHeight } : null;
      const win = size && frame.ratio !== 'source' ? cropSize(size, frame.ratio) : null;
      const crop = size && win ? { ...cropOrigin(size, win, centreAt(frame, t)), ...win } : null;
      const look = lookAt(looks, t);
      const blob = await snapshotPng(el, crop, look && look.strength > 0 ? lookMath(look) : null, transformAt(v1, v1Keys, t));
      const outcome = await saveFileAs(blob, snapshotName(projectName, t), { description: 'PNG picture', mime: 'image/png', extension: '.png' });
      if (outcome.status === 'saved') setSnapNote({ ok: true, text: `Saved ${outcome.name}` });
    } catch (err) {
      setSnapNote({ ok: false, text: `The snapshot could not be saved: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  const captionLimitsNow = { maxChars: captionLimits.maxChars || 25, maxLines: captionLimits.maxLines || 1, maxCps };
  captionOps.current = {
    split: (index, at) => {
      const cue = captions[index];
      if (!cue) return false;
      const halves = splitSubtitleAt(cue, at, captionLimitsNow, captionWords);
      if (!halves) {
        setEditNote('A caption of one word has nowhere to cut.');
        return true;
      }
      saveCaptions([...captions.slice(0, index), halves.first, halves.second, ...captions.slice(index + 1)]);
      setPicked(index + 1);
      setFocus('caption');
      return true;
    },
    join: (index) => {
      if (!captions[index]) return false;
      if (!captions[index + 1]) {
        setEditNote('The last caption has no next one to join.');
        return true;
      }
      saveCaptions([...captions.slice(0, index), mergeSubtitles(captions[index], captions[index + 1], captionLimitsNow), ...captions.slice(index + 2)]);
      return true;
    },
  };
  // What the picked thing is: the keys act on it, as Resolve's do on the clip picked.
  const dubPicked = focus === 'audio' && dubLine !== null;
  const captionPicked = focus === 'caption' && picked >= 0 && picked < captions.length;
  editKeys.current = {
    blade,
    setBlade,
    split: () => {
      if (dubPicked) dubActions.current?.split();
      else if (focus === 'clip' && insertLane.picked) insertLane.splitPicked();
      else if (v1Ops.current.picked) {
        if (!v1Ops.current.split(clock.getLiveTime?.() ?? clock.currentTime)) setEditNote('Put the playhead inside V1, away from a cut, to cut it there.');
      }
      else if (captionPicked) {
        const t = clock.getLiveTime?.() ?? clock.currentTime;
        const cue = captions[picked];
        if (t > cue.start && t < cue.end) captionOps.current.split(picked, t);
        else setEditNote('Put the playhead inside the picked caption to cut it there.');
      } else if (dubActions.current) dubActions.current.split();
      else return false;
      return true;
    },
    join: () => {
      if (dubPicked) dubActions.current?.join();
      else if (focus === 'clip' && insertLane.picked) insertLane.joinPicked();
      else if (v1Ops.current.picked) v1Ops.current.join();
      else if (captionPicked) captionOps.current.join(picked);
      else return false;
      return true;
    },
    mute: () => {
      if (!dubPicked) return false;
      dubActions.current?.mute();
      return true;
    },
    retake: () => {
      if (!dubPicked) return false;
      dubActions.current?.retake();
      return true;
    },
    remove: () => {
      if (!dubPicked) return false;
      dubActions.current?.remove();
      return true;
    },
  };
  const shown: Focus =
    focus === 'audio' && dubLine ? 'audio' :
    focus === 'clip' && insertLane.picked ? 'clip' : focus === 'text' && pickedText ? 'text' : focus === 'caption' && picked >= 0 && picked < cues.length ? 'caption' : focus === 'look' && pickedLook ? 'look' : focus === 'main' ? 'main' : null;
  /** What is picked as a key (`c:` / `t:` / `l:`), when it is one clip, text or look. */
  const primaryKey = focus === 'clip' && insertLane.picked ? `c:${insertLane.picked.id}` : focus === 'text' && pickedText ? `t:${pickedText.id}` : focus === 'look' && pickedLook ? `l:${pickedLook.id}` : focus === 'caption' && picked >= 0 ? `s:${picked}` : null;
  // One thing picked some other way (a click, the picture, a list) lets the group go;
  // every dub line picked with it (Ctrl + A) keeps it, though the Inspector goes to Audio.
  useEffect(() => {
    if (focus === 'audio' && dubActions.current?.allPicked()) return;
    if (multiRef.current.length > 0 && (!primaryKey || !multiRef.current.includes(primaryKey))) setMulti([]);
  }, [primaryKey]);
  /** Pack 8: a compound clip's one clip opened on its own (from the compound bar), so a click picks just it. */
  const [openCompound, setOpenCompound] = useState<string | null>(null);
  // A click on a clip of a compound picks the whole compound, as one clip.
  useEffect(() => {
    const clip = focus === 'clip' ? insertLane.picked : null;
    if (!clip?.compound) {
      if (openCompound) setOpenCompound(null);
      return;
    }
    if (clip.compound.id === openCompound) return;
    const keys = compoundMembers(inserts, clip.compound.id).map((c) => `c:${c.id}`);
    if (keys.length < 2 || keys.every((k) => multiRef.current.includes(k))) return;
    setPickedKeys([...keys.filter((k) => k !== `c:${clip.id}`), `c:${clip.id}`]);
  }, [primaryKey]);
  /** The compound clip picked whole, when what is picked is exactly one. */
  const compoundPicked = (() => {
    const clips = inserts.filter((c) => groupIds.clips.has(c.id));
    const first = clips[0]?.compound;
    if (clips.length < 2 || !first || clips.some((c) => c.compound?.id !== first.id) || multi.length !== clips.length) return null;
    const members = compoundMembers(inserts, first.id);
    return members.length === clips.length ? { id: first.id, name: first.name, members } : null;
  })();
  const nestedClips=openCompound?compoundMembers(inserts,openCompound):[]
  const compoundCount = new Set(inserts.flatMap((c) => (c.compound ? [c.compound.id] : []))).size;
  /** Picks the thing a key names, as a click on it would. */
  const pickKey = (key: string) => {
    const id = key.slice(2);
    if (key.startsWith('c:')) insertLane.pick(id);
    else if (key.startsWith('t:')) {
      setSelectedTextId(id);
      setFocus('text');
    } else if (key.startsWith('s:')) {
      setPicked(Number(id));
      setFocus('caption');
    } else pickLook(id);
  };
  /** What is picked now, as keys: the group, else the one thing picked. */
  const pickedKeys = () => (multiRef.current.length > 1 ? multiRef.current : primaryKey ? [primaryKey] : []);
  /** Sets what is picked: two or more go together; the last is the one the Inspector shows. */
  const setPickedKeys = (keys: string[]) => {
    const known = new Set([...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`), ...looks.map((l) => `l:${l.id}`), ...captionsRef.current.map((_, n) => `s:${n}`)]);
    const kept = [...new Set(keys)].filter((k) => known.has(k) || k.startsWith('c:') || k.startsWith('t:') || k.startsWith('l:'));
    setMulti(kept.length > 1 ? kept : []);
    if (kept.length > 0) pickKey(kept[kept.length - 1]);
  };
  /** The things `keys` name, by kind. */
  const membersOf = (keys: string[]) => {
    const ids = new Set(keys);
    return {
      clips: inserts.filter((c) => ids.has(`c:${c.id}`)),
      texts: textsRef.current.filter((t) => ids.has(`t:${t.id}`)),
      looks: looks.filter((l) => ids.has(`l:${l.id}`)),
      /** Captions, by their place in the list (a caption has no id of its own). */
      captions: captionsRef.current.map((_, n) => n).filter((n) => ids.has(`s:${n}`)),
    };
  };
  /** How far `keys` can move together: none starts before 0 or ends past the video (or, for clips, past where clips may go). */
  const shiftRange = (keys: string[]) => {
    const m = membersOf(keys);
    const caps = captionsRef.current;
    const capsIn = new Set(m.captions);
    const starts = [...m.clips.map((c) => c.start), ...m.texts.map((t) => t.start), ...m.looks.map((l) => l.start), ...m.captions.map((n) => caps[n].start)];
    const room = [...m.clips.map((c) => insertLimit - videoInsertEnd(c, insertLimit)), ...m.texts.map((t) => length - t.end), ...m.looks.map((l) => length - l.end)];
    // A caption stops at the next caption not moving with it, and at the end, so the captions keep their order and never overlap.
    let lo = starts.length ? -Math.min(...starts) : 0;
    for (const n of m.captions) {
      let before = n - 1;
      while (before >= 0 && capsIn.has(before)) before--;
      if (before >= 0) lo = Math.max(lo, caps[before].end - caps[n].start);
      let after = n + 1;
      while (after < caps.length && capsIn.has(after)) after++;
      room.push((after < caps.length ? caps[after].start : Math.max(total, caps[n].end)) - caps[n].end);
    }
    return { lo: Math.min(0, lo), hi: room.length ? Math.max(0, Math.min(...room)) : 0, edges: [...starts, ...m.clips.map((c) => videoInsertEnd(c, insertLimit)), ...m.texts.map((t) => t.end), ...m.looks.map((l) => l.end), ...m.captions.map((n) => caps[n].end)] };
  };
  const msOf = (t: number) => Math.round(t * 1000) / 1000;
  /** Moves `keys` together by `by` seconds (held inside shiftRange); clips that cannot go keep everything where it was. */
  const shiftKeysBy = (keys: string[], by: number) => {
    const { lo, hi } = shiftRange(keys);
    const d = Math.max(lo, Math.min(hi, by));
    if (Math.abs(d) < 0.0005) return;
    const m = membersOf(keys);
    if (m.clips.length > 0 && !insertLane.shiftClips(new Set(m.clips.map((c) => c.id)), d)) return;
    if (m.texts.length > 0) {
      const ids = new Set(m.texts.map((t) => t.id));
      onTextsChange(textsRef.current.map((t) => (ids.has(t.id) ? { ...t, start: msOf(t.start + d), end: msOf(t.end + d) } : t)).sort((a, b) => a.start - b.start));
    }
    if (m.looks.length > 0) {
      const ids = new Set(m.looks.map((l) => l.id));
      changeLooks(looks.map((l) => (ids.has(l.id) ? { ...l, start: msOf(l.start + d), end: msOf(l.end + d) } : l)));
    }
    if (m.captions.length > 0) {
      const ids = new Set(m.captions);
      // The dub under them goes too, as the dub takes its captions when it moves.
      moveCaptionsWithDub(captionsRef.current.map((c, n) => (ids.has(n) ? { ...c, start: msOf(c.start + d), end: msOf(c.end + d) } : c)), m.captions, d);
    }
  };
  /** Copied clips, texts and looks, for Ctrl + V at the playhead. */
  const copiedThings = useRef<{ clips: VideoInsert[]; texts: TextItem[]; looks: VideoLook[] } | null>(null);
  const copyKeys = (keys: string[]) => {
    const { clips, texts: copiedTexts, looks: copiedLooks } = membersOf(keys);
    const m = { clips, texts: copiedTexts, looks: copiedLooks };
    if (m.clips.length + m.texts.length + m.looks.length === 0) return;
    copiedThings.current = m;
    const n = m.clips.length + m.texts.length + m.looks.length;
    setEditNote(`Copied ${n === 1 ? 'it' : `${n} things`}: Ctrl + V puts ${n === 1 ? 'it' : 'them'} at the playhead.`);
  };
  const pasteCopied = () => {
    const c = copiedThings.current;
    if (!c) return;
    const at = clock.getLiveTime?.() ?? clock.currentTime;
    const first = Math.min(...[...c.clips.map((x) => x.start), ...c.texts.map((x) => x.start), ...c.looks.map((x) => x.start)]);
    const made: string[] = [];
    if (c.clips.length > 0) {
      const clipFirst = Math.min(...c.clips.map((x) => x.start));
      made.push(...insertLane.pasteClips(c.clips, at + clipFirst - first).map((id) => `c:${id}`));
    }
    if (c.texts.length > 0) {
      const fresh = c.texts.map((t) => {
        const len = t.end - t.start;
        const start = msOf(Math.max(0, at + t.start - first));
        return { ...t, id: crypto.randomUUID(), start, end: msOf(start + len) };
      });
      onTextsChange([...textsRef.current, ...fresh].sort((a, b) => a.start - b.start));
      made.push(...fresh.map((t) => `t:${t.id}`));
    }
    if (c.looks.length > 0) {
      const fresh = c.looks.map((l) => {
        const len = l.end - l.start;
        const start = msOf(Math.max(0, at + l.start - first));
        return { ...l, id: crypto.randomUUID(), start, end: msOf(start + len) };
      });
      changeLooks([...looks, ...fresh]);
      made.push(...fresh.map((l) => `l:${l.id}`));
    }
    // Picked once they are in the lists (next draw).
    if (made.length > 0) window.setTimeout(() => groupApi.current.pickMany(made), 0);
  };
  const removeKeys = (keys: string[]) => {
    const m = membersOf(keys);
    if (m.clips.length > 0) insertLane.removeClips(new Set(m.clips.map((c) => c.id)));
    if (m.texts.length > 0) {
      const ids = new Set(m.texts.map((t) => t.id));
      onTextsChange(textsRef.current.filter((t) => !ids.has(t.id)));
      if (selectedTextId && ids.has(selectedTextId)) setSelectedTextId(null);
    }
    if (m.looks.length > 0) {
      const ids = new Set(m.looks.map((l) => l.id));
      changeLooks(looks.filter((l) => !ids.has(l.id)));
      if (selectedLookId && ids.has(selectedLookId)) setSelectedLookId(null);
    }
    if (m.captions.length > 0) {
      const ids = new Set(m.captions);
      saveCaptions(captionsRef.current.filter((_, n) => !ids.has(n)));
      setPicked(-1);
    }
    setMulti([]);
    setFocus(null);
  };
  /** Every clip, text, look and caption picked (Ctrl + A). */
  const wholePicked = () => {
    const all = [...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`), ...looks.map((l) => `l:${l.id}`), ...captionsRef.current.map((_, n) => `s:${n}`)];
    const have = new Set(multiRef.current);
    return all.length > 0 && all.every((k) => have.has(k));
  };
  /** A drag of everything picked, started on one of them. */
  const startGroupDrag = (key: string, e: React.PointerEvent<HTMLElement>, lane: { timeAt: (x: number) => number; windowSeconds: number }) => {
    const keys = multiRef.current;
    if (keys.length < 2 || !keys.includes(key) || blade) return false;
    // Everything picked, the dub too: the whole timeline moves, by the lead-in (see the timeline's startLeadDrag).
    if (onLeadInChange && wholePicked() && dubActions.current?.allPicked()) {
      dubActions.current.leadDrag(e.clientX);
      return true;
    }
    const { lo, hi, edges } = shiftRange(keys);
    const laneWidth = (e.currentTarget.closest('[data-lane-key]') as HTMLElement | null)?.getBoundingClientRect().width || 1;
    const snapWithin = snapRef.current ? (SNAP_PX / laneWidth) * lane.windowSeconds : 0;
    const t0 = lane.timeAt(e.clientX);
    const x0 = e.clientX;
    let moved = false;
    let by = 0;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      by = Math.max(lo, Math.min(hi, lane.timeAt(ev.clientX) - t0));
      // An edge of any of them lands on the playhead when near it.
      const at = playheadRef.current;
      const near = edges.find((edge) => Math.abs(edge + by - at) <= snapWithin);
      if (near !== undefined) by = Math.max(lo, Math.min(hi, at - near));
      setGroupShift(by);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setGroupShift(0);
      // A click on one of them (no drag) picks just that one.
      if (!moved) setPickedKeys([key]);
      else shiftKeysBy(keys, by);
    };
    const cancel = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      setGroupShift(0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return true;
  };
  groupApi.current = {
    toggle: (key: string) => {
      const base = multiRef.current.length > 0 ? multiRef.current : primaryKey ? [primaryKey] : [];
      if (base.includes(key)) {
        const rest = base.filter((k) => k !== key);
        if (rest.length > 0) setPickedKeys(rest);
        else {
          setMulti([]);
          unpick();
        }
      } else setPickedKeys([...base, key]);
    },
    grab: startGroupDrag,
    pickMany: (keys: string[]) => setPickedKeys(keys),
    marquee: (keys: string[], additive: boolean) => {
      const base = additive ? pickedKeys() : [];
      const next = [...base, ...keys.filter((k) => !base.includes(k))];
      if (next.length > 0) setPickedKeys(next);
      else if (!additive) letGoOfAll();
    },
  };
  groupKeys.current = {
    selectAll: () => setPickedKeys([...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`), ...looks.map((l) => `l:${l.id}`), ...captionsRef.current.map((_, n) => `s:${n}`)]),
    copy: () => copyKeys(pickedKeys()),
    paste: pasteCopied,
    canPaste: () => copiedThings.current !== null,
    nudge: (frames: number) => shiftKeysBy(pickedKeys(), frames * FRAME_SECONDS),
    remove: () => removeKeys(multiRef.current),
    clear: () => {
      setMulti([]);
      unpick();
    },
    count: () => multiRef.current.length,
  };
  /** A caption with words to fill in, at `t` in the gap it is in (up to 2 s, not over the next); none where a caption is or there is no room. */
  const addCaptionAt = (t: number) => {
    const list = captionsRef.current;
    if (list.some((c) => t >= c.start && t < c.end)) return setEditNote('A caption is there already: right-click an empty spot of the Captions track.');
    const after = list.findIndex((c) => c.start > t);
    const at = after < 0 ? list.length : after;
    const start = Math.max(t, list[at - 1]?.end ?? 0);
    const end = Math.min(start + 2, list[at]?.start ?? length, length);
    if (end - start < 0.3) return setEditNote('No room for a caption here: trim or move the one next to it first.');
    saveCaptions([...list.slice(0, at), { start, end, text: 'New caption' }, ...list.slice(at)]);
    setPicked(at);
    setFocus('caption');
    setEditNote('Caption added: type its words in the Inspector.');
  };
  /** A new text at `t`, on T1 or behind the person (T2), picked for its words. */
  const addTextAt = (t: number, behind: boolean) => {
    const made = { ...newTextItem(t, length), behind };
    onTextsChange([...textsRef.current, made].sort((a, b) => a.start - b.start));
    setSelectedTextId(made.id);
    setFocus('text');
  };
  /** What a right-click acts on: the group, when the thing is one of it; else just the thing. */
  const keysFor = (key: string) => (multiRef.current.length > 1 && multiRef.current.includes(key) ? multiRef.current : [key]);
  openLaneMenu.current = (menu: LaneMenuAt) => {
    const key = menu.kind === 'caption' ? `s:${menu.index}` : menu.kind === 'text' ? `t:${menu.id}` : null;
    if (key && !(multiRef.current.length > 1 && multiRef.current.includes(key))) pickKey(key);
    setLaneMenu(menu);
  };
  /** The right-click menu's title and entries, as Resolve groups them: edit, add, move, delete. */
  const laneMenuOf = (menu: LaneMenuAt): { title: string; groups: MenuItem[][] } | null => {
    const paste: MenuItem = { label: 'Paste at playhead', icon: ClipboardPaste, shortcut: 'Ctrl V', on: pasteCopied, disabled: copiedThings.current === null };
    const playHere: MenuItem = { label: 'Move the playhead here', icon: Play, on: () => actions.current.onSeek(menu.t) };
    /** Opened on the track's name: things go at the playhead. */
    const where = menu.head ? 'at the playhead' : 'here';
    if (menu.kind === 'caption') {
      const cue = captionsRef.current[menu.index];
      if (!cue) return null;
      const keys = keysFor(`s:${menu.index}`);
      const inside = menu.t > cue.start + 0.05 && menu.t < cue.end - 0.05;
      return {
        title: cue.text.replace(/\n/g, ' ') || 'Caption',
        groups: [
          [
            { label: 'Split here', icon: Scissors, on: () => captionOps.current.split(menu.index, menu.t), disabled: !inside },
            { label: 'Join with the next', icon: Merge, on: () => captionOps.current.join(menu.index), disabled: menu.index >= captionsRef.current.length - 1 },
          ],
          [
            { label: 'Add a caption after', icon: Plus, on: () => addCaptionAt(cue.end) },
            { label: 'Pick every caption', icon: ListChecks, on: () => setPickedKeys(captionsRef.current.map((_, n) => `s:${n}`)) },
          ],
          [{ label: keys.length > 1 ? `Delete ${keys.length} picked` : 'Delete', icon: Trash2, shortcut: 'Del', on: () => removeKeys(keys), danger: true }],
        ],
      };
    }
    if (menu.kind === 'text') {
      const item = textsRef.current.find((t) => t.id === menu.id);
      if (!item) return null;
      const keys = keysFor(`t:${item.id}`);
      const moveTo = (behind: boolean) => {
        const ids = new Set(membersOf(keys).texts.filter((t) => !t.screen && !t.copy).map((t) => t.id));
        onTextsChange(textsRef.current.map((t) => (ids.has(t.id) ? { ...t, behind } : t)));
      };
      const duplicate = () => {
        const len = item.end - item.start;
        const start = msOf(Math.max(0, Math.min(length - len, item.end)));
        const copy = { ...item, id: crypto.randomUUID(), start, end: msOf(start + len) };
        onTextsChange([...textsRef.current, copy].sort((a, b) => a.start - b.start));
        setSelectedTextId(copy.id);
        setFocus('text');
      };
      return {
        title: item.text.replace(/\n/g, ' ') || 'Text',
        groups: [
          [
            { label: 'Edit text', icon: Pencil, on: () => pickKey(`t:${item.id}`) },
            { label: 'Duplicate after it', icon: CopyPlus, on: duplicate },
            { label: 'Copy', icon: Copy, shortcut: 'Ctrl C', on: () => copyKeys(keys) },
            paste,
          ],
          ...(item.screen || item.copy
            ? []
            : [[item.behind
                ? { label: 'Move up to T1 (in front)', icon: ArrowUp, on: () => moveTo(false) }
                : { label: 'Move down to T2 (behind the person)', icon: ArrowDown, on: () => moveTo(true) }]]),
          [{ label: keys.length > 1 ? `Delete ${keys.length} picked` : 'Delete', icon: Trash2, shortcut: 'Del', on: () => removeKeys(keys), danger: true }],
        ],
      };
    }
    if (menu.kind === 'captions') {
      return {
        title: `Captions · ${formatCaptionTime(menu.t)}`,
        groups: [
          [{ label: `Add a caption ${where}`, icon: Plus, on: () => addCaptionAt(menu.t) }, ...(menu.head ? [] : [playHere])],
          [{ label: 'Pick every caption', icon: ListChecks, on: () => setPickedKeys(captionsRef.current.map((_, n) => `s:${n}`)), disabled: captionsRef.current.length === 0 }],
        ],
      };
    }
    const onLane = textsRef.current.filter((t) =>
      menu.copy ? t.copy?.lane === menu.copy : menu.lane === 'screen' ? t.screen : !t.screen && !t.copy && Boolean(t.behind) === (menu.lane === 'behind')
    );
    const name = menu.copy ? `${languageName(menu.copy)} · copied` : menu.lane === 'screen' ? 'Screen text' : menu.lane === 'behind' ? 'T2 · behind' : 'T1 · text';
    return {
      title: `${name} · ${formatCaptionTime(menu.t)}`,
      groups: [
        [...(menu.lane === 'screen' || menu.copy ? [] : [{ label: `Add a text ${where}`, icon: Plus, on: () => addTextAt(menu.t, menu.lane === 'behind') }]), paste, ...(menu.head ? [] : [playHere])],
        [{ label: 'Pick every text on this track', icon: ListChecks, on: () => setPickedKeys(onLane.map((t) => `t:${t.id}`)), disabled: onLane.length === 0 }],
      ],
    };
  };
  /** A click on empty lane: nothing stays picked, the group (Ctrl + A), the captions and the dub lines included. */
  const letGoOfAll = () => {
    setMulti([]);
    dubActions.current?.unpick();
    if (shown && shown !== 'main') unpick();
  };
  const unpick = () => {
    if (shown === 'audio') dubActions.current?.unpick();
    if (shown === 'clip') insertLane.unpick();
    if (shown === 'text') setSelectedTextId(null);
    if (shown === 'caption') setPicked(-1);
    if (shown === 'look') setSelectedLookId(null);
    setFocus(null);
  };
  // The Motion page: where a click lands, and what is there now.
  // Only while the Library shows it: the Captions panel in its place, or the Library closed, puts the Inspector back.
  const motionOpen = panels.library && pageOpen && panel === 'motion';
  // The Effects page open: the Inspector stays on what is picked, on the tab where its animation is set
  // (a text's Animation, a caption's Motion; nothing picked, every caption's under Captions).
  const motionKind = !motionOpen ? null : shown === 'text' ? 'text' : shown === 'caption' ? 'caption' : shown === null ? 'project' : null;
  useEffect(() => {
    if (!motionKind) return;
    setInspectorTab((was) => ({ ...was, [motionKind]: motionKind === 'text' ? 'animation' : motionKind === 'caption' ? 'motion' : 'captions' }));
  }, [motionKind]);
  // The Screen page with a find picked: the Inspector sets that find.
  const screenOpen = panels.screen;
  const screenFind = screenOpen ? shownScreen.picked : null;
  // Drawing on the picture ends when the Screen page is put away.
  const { drawing: screenDrawing, setDrawing: setScreenDrawing } = screen;
  useEffect(() => {
    if (!screenOpen && screenDrawing) setScreenDrawing(false);
  }, [screenOpen, screenDrawing, setScreenDrawing]);
  // The Inspector's tabs: by what is picked (the project with nothing picked); the Motion page and a dub line have their own.
  const tabKind: keyof typeof INSPECTOR_TABS | null = screenFind || (multi.length > 1 && groupIds.clips.size === multi.length) ? null : shown === null ? 'project' : shown === 'clip' || shown === 'text' || shown === 'caption' || shown === 'main' ? shown : null;
  const tabNow = tabKind ? (inspectorTab[tabKind] ?? INSPECTOR_TABS[tabKind][0].id) : '';
  // A part of the picked text clicked on the Viewer (a bar, its box): the Inspector shows the text's own look, where that part's rows are.
  const pickedTextPart = useTextPart(selectedTextId);
  useEffect(() => {
    if (pickedTextPart) setInspectorTab((was) => (was.text === 'text' || !was.text ? was : { ...was, text: 'text' }));
  }, [pickedTextPart?.n]);
  /** Each tab with how many are on it, or ◆ when it holds keyframes (Inspector, 2026-12-19). */
  const tabsShown = tabKind
    ? INSPECTOR_TABS[tabKind].map((tab) => {
        let badge: string | undefined;
        if (tabKind === 'clip' && tab.id === 'effects' && insertLane.picked) {
          const c = insertLane.picked;
          const end = videoInsertEnd(c, insertLimit);
          const n = looks.filter((l) => l.start < end && l.end > c.start).length;
          if (n) badge = String(n);
        } else if (tabKind === 'clip' && tab.id === 'video' && insertLane.picked?.keys && Object.values(insertLane.picked.keys).some((k) => k?.length)) badge = '◆';
        else if (tabKind === 'main' && tab.id === 'cuts' && cutFx.length) badge = String(cutFx.length);
        else if (tabKind === 'text' && tab.id === 'position' && pickedText?.keys && Object.values(pickedText.keys).some((k) => k?.length)) badge = '◆';
        else if (tabKind === 'caption' && tab.id === 'words' && picked >= 0) {
          const n = Object.keys(cues[picked]?.words ?? {}).length;
          if (n) badge = String(n);
        }
        return badge ? { ...tab, badge } : tab;
      })
    : [];
  /** Several clips picked, and nothing else: the Inspector sets them all at once. */
  const multiClips = multi.length > 1 && !compoundPicked && groupIds.clips.size === multi.length ? inserts.filter((c) => groupIds.clips.has(c.id)) : null;
  /** Who is picked, for the Inspector's top: its kind, name, where it sits and when. */
  const span = (a: number, b: number) => `${formatTimecode(a)} → ${formatTimecode(b)} · ${(Math.max(0, b - a)).toFixed(1)} s`;
  const identity: { icon: React.ComponentType<{ className?: string }>; name: string; where: string; at: number } | null =
    screenFind || multi.length > 1
      ? null
      : shown === 'clip' && insertLane.picked
        ? (() => {
            const c = insertLane.picked;
            const what = c.still === 'image' ? ' · picture' : c.still === 'solid' ? ' · solid colour' : c.still === 'blur' ? ' · blur box' : c.freeze ? ' · freeze frame' : insertFrom(c) > 0 ? ` · from ${formatTimecode(insertFrom(c))} of the file` : '';
            return { icon: Film, name: c.file.name, where: `V${insertTrack(c)} · ${span(c.start, videoInsertEnd(c, insertLimit))}${what}`, at: c.start };
          })()
        : shown === 'text' && pickedText
          ? {
              icon: Type,
              name: pickedText.text.replace(/\n/g, ' / ') || 'Empty',
              where: `${pickedText.copy ? 'Copy' : pickedText.screen ? 'Screen' : pickedText.behind ? 'T2' : 'T1'} · ${span(pickedText.start, pickedText.end)}`,
              at: pickedText.start,
            }
          : shown === 'caption' && cues[picked]
            ? { icon: Subtitles, name: cues[picked].text.replace(/\n/g, ' / ') || 'Empty', where: `ST1 · ${picked + 1} of ${cues.length} · ${span(cues[picked].start, cues[picked].end)}`, at: cues[picked].start }
            : shown === 'look' && pickedLook
              ? { icon: Contrast, name: lookDef(pickedLook.look).label, where: `Look · ${span(pickedLook.start, pickedLook.end)}`, at: pickedLook.start }
              : shown === 'main'
                ? { icon: Film, name: video.name, where: `V1 · ${span(0, length)}${cutFx.length ? ` · ${cutFx.length} cut effect${cutFx.length === 1 ? '' : 's'}` : ''}`, at: 0 }
                : shown === 'audio' && dubLine && dubLine.count <= 1
                  ? {
                      icon: AudioLines,
                      name: dubLine.clip ?? `Line ${dubLine.label}${dubLine.speaker ? ` · ${dubLine.speaker}` : ''}`,
                      where: `${dubLine.clip ? 'Clip' : 'Dub'} · ${span(dubLine.start, dubLine.end)}${dubLine.text ? ` · ${dubLine.text.replace(/\n/g, ' / ')}` : ''}`,
                      at: dubLine.start,
                    }
                  : null;
  const motionCaption = cues[selected] ?? null;
  // The caption the style's fonts are tried on: the picked one, else the first few (their script decides the font list).
  const captionSample = cues[selected]?.text ?? cues.slice(0, 6).map((c) => c.text).join(' ');
  /** The Library's preview as the picture draws it: none while playing, as the playhead runs away from it. */
  const preview = clock.isPlaying && libPreview?.plays === undefined ? null : libPreview;
  /** The captions on the picture; previewing a caption look, one shows even in a gap or with captions off. */
  const pictureCaptions = (() => {
    const shown = showCaptions && !captionsOff ? heldCues : [];
    // An effect previewed on the captions: its sample stands in for them.
    if (preview?.motionText && !preview.hideText) return [];
    if (!preview?.style) return shown;
    const t = clock.currentTime;
    if (heldCues.some((c) => c.start <= t && t < c.end)) return heldCues;
    const text = cues[selected]?.text || cues.find((c) => c.start >= t)?.text || cues[0]?.text || 'Captions look like this';
    return [...heldCues, { start: t - 1, end: t + 1, text }].sort((a, b) => a.start - b.start);
  })();
  // Where an effect card puts its animation follows what is picked: a text, one caption, else every caption (2026-12-19).
  const motionWhere: MotionTarget = shown === 'text' && pickedText ? 'text' : shown === 'caption' && motionCaption ? 'caption' : 'all';
  const motionNow = motionWhere === 'text' ? (pickedText?.preset ?? '') : motionWhere === 'caption' ? (motionCaption?.motion ?? '') : captionStyle.motion;
  const handPicked = captions.filter((c) => c.motion).length;
  const applyMotion = (id: string) => {
    if (motionWhere === 'text' && pickedText) {
      onTextsChange(textsRef.current.map((t) => (t.id === pickedText.id ? { ...t, preset: id || undefined } : t)));
    } else if (motionWhere === 'caption' && motionCaption) {
      saveCaptions(captions.map((c, n) => (n === selected ? { ...c, motion: id || undefined } : c)));
    } else {
      // Every caption: the one for all, with hand picks, Smart Auto and Take turns let go.
      onCaptionStyleChange({ ...captionStyle, motion: id, smart: { ...captionStyle.smart, on: false }, pattern: { ...captionStyle.pattern, ids: [] } });
      if (handPicked) saveCaptions(captions.map((c) => (c.motion ? { ...c, motion: undefined } : c)));
    }
  };
  /** The animation's length, letter gap, order, way out and curves: the picked text's own, else every caption's. */
  const applyTune = (tune: MotionTune) => {
    if (motionWhere === 'text' && pickedText) onTextsChange(textsRef.current.map((t) => (t.id === pickedText.id ? { ...t, tune: Object.keys(tune).length ? tune : undefined } : t)));
    else onCaptionStyleChange(withCaptionTune(captionStyle, tune));
  };
  /** Every caption gets this animation: hand picks, Smart Auto and Take turns let go. */
  const applyMotionToAll = (id: string) => {
    onCaptionStyleChange({ ...captionStyle, motion: id, smart: { ...captionStyle.smart, on: false }, pattern: { ...captionStyle.pattern, ids: [] } });
    if (captions.some((c) => c.motion)) saveCaptions(captions.map((c) => (c.motion ? { ...c, motion: undefined } : c)));
  };
  // The Effects Library: counts by each kind in the tree (the matches while searching), and what each kind shows.
  const libraryWords = libraryQuery.trim().toLowerCase();
  const searching = libraryWords.length > 0;
  /** Titles or Effects open, not searching: their kinds show beside the rail, or as a dropdown when there is no room. */
  const subPage: TreeParent | null = pageOpen && (!searching || searchKind === panel) && !panels.captions && !panels.screen && (panel === 'titles' || panel === 'motion') ? panel : null;
  /** Room for the list beside the rail and still two cards across (a title card is 128 px at least, an effect 96). */
  const listFits = libraryShown - railWidth - SUB_LIST_WIDTH >= (panel === 'titles' ? 290 : 226);
  const subsShown: 'list' | 'bar' = !subFolded && listFits ? 'list' : 'bar';
  const subProps = {
    title: subPage === 'titles' ? 'Titles' : 'Effects',
    subs: subPage === 'titles' ? titleSubs : motionSubs,
    total: subPage === 'titles' ? titleSubs.reduce((n, s) => n + s.count, 0) : motionSubs.slice(2).reduce((n, s) => n + s.count, 0),
    scrollRef: libScrollRef,
    only: subPage && !searching ? (librarySub[subPage] as string | null) : null,
    onAll: () => {
      if (subPage) setLibrarySub((was) => ({ ...was, [subPage]: null }));
    },
    onOnly: (id: string) => {
      // While searching, every kind shows what was found: no kind alone.
      if (!subPage || searching) return;
      setLibrarySub((was) => ({ ...was, [subPage]: id }));
      libScrollRef.current?.scrollTo({ top: 0 });
    },
  };
  const audioItems = media.filter((m) => m.kind === 'audio');
  const named = (name: string) => name.toLowerCase().includes(libraryWords);
  const libCount: Partial<Record<PanelId, number>> = searching
    ? {
        media: media.filter((m) => named(m.file.name)).length,
        audio: audioItems.filter((m) => named(m.file.name)).length,
        captions: cues.filter((c) => named(c.text)).length,
        style: findCaptionLooks(libraryWords).length,
        titles: findTitles(libraryWords).length,
        text: textsNow.filter((t) => named(t.text)).length,
        motion: findMotions(libraryWords).length,
        transitions: findTransitions(libraryWords).length,
        filters: findLooks(libraryWords).length,
      }
    : {
        fav: marks.favourites.length,
        media: media.length + 1,
        captions: cues.length,
        text: textsNow.length,
        transitions: inserts.filter((c) => (c.dissolve ?? 0) > 0).length,
        filters: looks.length,
        audio: audioItems.length,
      };
  const openKind = (id: PanelId) => {
    if (searching) {
      // While searching, a kind narrows the matches to it; a second click shows them all again.
      const narrow = !(pageOpen && searchKind === id);
      setSearchKind(narrow ? id : null);
      if (narrow) setPanel(id);
      setPageOpen(true);
      return;
    }
    const parent = id === 'titles' || id === 'motion' ? id : null;
    if (pageOpen && panel === id && !(parent && librarySub[parent])) {
      setPageOpen(false);
      return;
    }
    setPanel(id);
    setPageOpen(true);
    if (parent) setLibrarySub((was) => ({ ...was, [parent]: null }));
  };
  // MotionCaption's templates are sized by the picture's width: they need its shape.
  const pictureShape = () => (framed ? framed.width / framed.height : videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9);
  /** A title the pointer rests on, as it would be added: placed so the playhead is a little way in, past its coming in. */
  const previewTitle = (title: { make: MakeText; label: string } | null) => {
    if (!title) return showLibPreview(null);
    const at = clock.currentTime;
    const made = title.make(at, length, pictureShape());
    const long = Math.max(0.1, made.end - made.start);
    const into = Math.min(1.2, long * 0.4);
    // A behind-the-person title: cutting the person out takes a pass over the frames, too slow for a pointer resting
    // on a card, so the preview shows it in front and says where it goes.
    showLibPreview({ label: made.behind ? `${title.label} · goes behind the person once added` : title.label, text: { ...made, id: 'library-preview', start: at - into, end: at - into + long } });
  };
  // Where a dragged card is over the timeline, for what it lands on (the drop itself only says when).
  const dragAt = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const note = (e: DragEvent) => {
      dragAt.current = { x: e.clientX, y: e.clientY };
    };
    // A card picked up: its preview goes (the pointer leaves the card without a pointerleave while dragging).
    const lift = () => setLibPreview(null);
    window.addEventListener('dragover', note, true);
    window.addEventListener('dragstart', lift, true);
    return () => {
      window.removeEventListener('dragover', note, true);
      window.removeEventListener('dragstart', lift, true);
    };
  }, []);
  /**
   * A Library card dropped on the timeline (2026-12-19, docs/library-inspector-polish-mock.html), as Resolve's:
   * an effect on the text or caption it lands on, a caption look on a caption, a look where it lands,
   * a transition on the cut nearest there, a text of a look at that time.
   */
  /**
   * What a Library card would do landing at `time` with the pointer at (x, y): a line saying so, the lane
   * row to light, and the change itself. The drop makes it; while dragging, the line and the light show.
   */
  const cardTarget = (card: string, time: number, x: number, y: number): { label: string; ok: boolean; el: HTMLElement | null; apply: () => void } => {
    const cut = card.indexOf(':');
    const kind = card.slice(0, cut);
    const id = card.slice(cut + 1);
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const row = el?.closest<HTMLElement>('[data-lane-key]') ?? null;
    const lane = row?.getAttribute('data-lane-key') ?? '';
    const vTrack = Number(el?.closest('[data-video-track]')?.getAttribute('data-video-track'));
    const onLane = (t: TextItem) =>
      lane === 'texts' ? !t.screen && !t.copy && !t.behind : lane === 'textsBehind' ? !t.screen && !t.copy && t.behind : lane === 'screenText' ? Boolean(t.screen) : lane.startsWith('copy:') ? t.copy?.lane === lane.slice(5) : false;
    const textHere = textsRef.current.find((t) => onLane(t) && t.start <= time && time < t.end) ?? null;
    const captionHere = lane === 'captions' ? captions.findIndex((c) => c.start <= time && time < c.end) : -1;
    const name = (t: TextItem) => `“${(t.text || 'Empty').replace(/\n/g, ' / ')}”`;
    const none = (label: string) => ({ label, ok: false, el: row, apply: () => setEditNote(label) });
    if (kind === 'motion') {
      const label = presetById(id)?.name ?? id;
      if (textHere)
        return {
          label: `Add ${label} to ${name(textHere)}`,
          ok: true,
          el: row,
          apply: () => {
            onTextsChange(textsRef.current.map((t) => (t.id === textHere.id ? { ...t, preset: id } : t)));
            setSelectedTextId(textHere.id);
            setFocus('text');
          },
        };
      if (captionHere >= 0)
        return {
          label: `Add ${label} to caption ${captionHere + 1}`,
          ok: true,
          el: row,
          apply: () => {
            saveCaptions(captions.map((c, n) => (n === captionHere ? { ...c, motion: id } : c)));
            setPicked(captionHere);
            setFocus('caption');
          },
        };
      return none('Drop an effect on a text (T lanes) or a caption (ST1).');
    }
    if (kind === 'style') {
      const preset = CAPTION_PRESETS.find((p) => p.id === id);
      if (!preset) return none('');
      const next = { ...captionStyle, ...preset.style, shade: undefined };
      if (captionHere >= 0)
        return {
          label: `${preset.label} on caption ${captionHere + 1}`,
          ok: true,
          el: row,
          apply: () => {
            saveCaptions(captions.map((c, n) => (n === captionHere ? { ...c, look: lookPatch(captionStyle, next) } : c)));
            setPicked(captionHere);
            setFocus('caption');
          },
        };
      return { label: `${preset.label} on every caption`, ok: true, el: row, apply: () => onCaptionStyleChange(next) };
    }
    if (kind === 'look')
      return {
        label: `${lookDef(id as LookId).label} from ${formatTimecode(time)}`,
        ok: true,
        el: row,
        apply: () => {
          const made = newLook(id as LookId, time, length);
          changeLooks([...looksRef.current.looks, made]);
          pickLook(made.id);
        },
      };
    if (kind === 'transition') {
      const track = Number.isFinite(vTrack) && vTrack >= 2 ? vTrack : undefined;
      return {
        label: track ? `On the cut nearest ${formatTimecode(time)} on V${track}` : 'Drop it on a cut between two clips (V2 and up)',
        ok: Boolean(track),
        el: row,
        apply: () => {
          if (!insertLane.transitionAt(id as TransitionKind, time, track)) setEditNote('Drop a transition on a cut between two clips (within a second of it).');
          else setFocus('clip');
        },
      };
    }
    if (kind === 'cutfx') {
      const cuts = trimNow.splits ?? [];
      const at = [...cuts].sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];
      if (at === undefined || Math.abs(at - time) > 1 || !onCutFxChange) return none('Drop it on a cut of V1 (within a second of it).');
      return { label: `On the V1 cut at ${formatTimecode(at)}`, ok: true, el: row, apply: () => onCutFxChange(setCutFx(cutFx, at, id as CutFxKind)) };
    }
    if (kind === 'textlook') {
      const look = TEXT_EFFECTS.find((e) => e.id === id);
      if (!look) return none('');
      return {
        label: `A ${look.label} text at ${formatTimecode(time)}`,
        ok: true,
        el: row,
        apply: () => {
          const made = { ...newTextItem(time, length), effect: look.id, color: look.color, accent: look.accent };
          onTextsChange([...textsRef.current, made].sort((a, b) => a.start - b.start));
          setSelectedTextId(made.id);
          setFocus('text');
        },
      };
    }
    return none('');
  };
  const dropCard = (card: string, time: number) => {
    setDragHint(null);
    cardTarget(card, time, dragAt.current.x, dragAt.current.y).apply();
  };
  /** While a card is dragged over the timeline: a line by the pointer saying where it goes, and its lane lit. */
  const [dragHint, setDragHint] = useState<{ x: number; y: number; label: string; ok: boolean } | null>(null);
  const lit = useRef<HTMLElement | null>(null);
  const cardTargetRef = useRef(cardTarget);
  cardTargetRef.current = cardTarget;
  useEffect(() => {
    let quiet = 0;
    const unlight = () => {
      if (lit.current) {
        lit.current.style.outline = '';
        lit.current.style.outlineOffset = '';
        lit.current = null;
      }
    };
    const over = (e: Event) => {
      const { at, x, y } = (e as CustomEvent<{ at: number; x: number; y: number }>).detail;
      const card = draggingCard();
      if (!card) return;
      const target = cardTargetRef.current(card, at, x, y);
      if (lit.current !== target.el) unlight();
      if (target.el && target.ok) {
        target.el.style.outline = '2px solid rgb(129 140 248)';
        target.el.style.outlineOffset = '-2px';
        lit.current = target.el;
      }
      setDragHint({ x, y, label: target.label, ok: target.ok });
      window.clearTimeout(quiet);
      // Off the timeline the events stop: the line and the light go a moment later.
      quiet = window.setTimeout(() => {
        unlight();
        setDragHint(null);
      }, 250);
    };
    const end = () => {
      window.clearTimeout(quiet);
      unlight();
      setDragHint(null);
    };
    window.addEventListener('dhvani-title-dragover', over);
    window.addEventListener('dragend', end, true);
    window.addEventListener('drop', end, true);
    return () => {
      window.removeEventListener('dhvani-title-dragover', over);
      window.removeEventListener('dragend', end, true);
      window.removeEventListener('drop', end, true);
      window.clearTimeout(quiet);
      unlight();
    };
  }, []);
  /** An effect pointed at: the picked text with it, else a caption's words with it, looping in the Viewer. */
  const previewMotion = (id: string | null) => {
    if (!id) return showLibPreview(null);
    const label = presetById(id)?.name ?? id;
    const base = shown === 'text' && pickedText ? pickedText : null;
    if (base) return showLibPreview({ label, motionText: { ...base, id: 'library-preview-motion', preset: id, start: 0, end: Math.max(1.6, base.end - base.start) }, hideText: base.id });
    const words = cues[picked]?.text ?? cues.find((c) => c.start <= clock.currentTime && clock.currentTime < c.end)?.text ?? cues.find((c) => c.start >= clock.currentTime)?.text ?? 'Motion';
    showLibPreview({
      label,
      motionText: { ...newTextItem(0, 10, 'library-preview-motion'), text: words, effect: 'plain', color: '#ffffff', size: 6, x: 0.5, y: 0.86, start: 0, end: 2.4, animIn: 'none', animOut: 'none', loop: 'none', preset: id },
    });
  };
  /** A transition pointed at: the cut nearest the playhead plays with it, a second either side, over and over. */
  const previewTransition = (p: { kind: TransitionKind; label: string } | { cutFx: CutFxKind; label: string } | null) => {
    if (!p) return showLibPreview(null);
    if ('kind' in p) {
      const made = insertLane.transitionPreview(p.kind);
      if (made) showLibPreview({ label: p.label, inserts: made.clips, plays: made.at });
      return;
    }
    const cuts = trimNow.splits ?? [];
    const t = clock.currentTime;
    const at = [...cuts].sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0];
    if (at === undefined || Math.abs(at - t) > 1.5) return;
    showLibPreview({ label: p.label, cutFx: setCutFx(cutFx, at, p.cutFx), plays: at });
  };
  // A transition preview plays its cut over and over; when it ends, playback stops and the playhead goes back.
  const previewBack = useRef<number | null>(null);
  const playRef = useRef({ playing: clock.isPlaying, toggle: onTogglePlay, seek: onSeek, at: clock.currentTime });
  playRef.current = { playing: clock.isPlaying, toggle: onTogglePlay, seek: onSeek, at: clock.currentTime };
  const playsAt = libPreview?.plays;
  useEffect(() => {
    if (playsAt === undefined) {
      if (previewBack.current !== null) {
        const back = previewBack.current;
        previewBack.current = null;
        if (playRef.current.playing) playRef.current.toggle();
        playRef.current.seek(back);
      }
      return;
    }
    if (previewBack.current === null) previewBack.current = playRef.current.at;
    const run = () => {
      playRef.current.seek(Math.max(0, playsAt - 0.8));
      if (!playRef.current.playing) playRef.current.toggle();
    };
    run();
    const timer = window.setInterval(run, 1700);
    return () => window.clearInterval(timer);
  }, [playsAt]);
  const addTitle = (make: MakeText) => {
    const made = make(clock.currentTime, length, pictureShape());
    onTextsChange([...textsRef.current, made].sort((a, b) => a.start - b.start));
    setSelectedTextId(made.id);
    setFocus('text');
    setPanel('text');
  };
  /** A kind's page; with `extra`, only its tiles: those a search finds, or those in Favourites or Recently used. */
  const libraryPage = (id: PanelId, extra?: { query?: string; only?: string[]; sectioned?: boolean }): React.ReactNode => {
    switch (id) {
      case 'media':
      case 'audio':
        return (
          <MediaBin
            optimize={poolTools.controls}
            items={media}
            onChange={(items) => onMediaChange?.(items)}
            onOriginal={()=>{setSource(null);setAngles(false);useDual(true)}}
            onRelink={pairs=>{
              const byKey=new Map(pairs.map(({old,next})=>[mediaKey(old.file),{old,next}]))
              const byId=new Map(pairs.map(({old,next})=>[old.id,next]))
              let count=0
              const updated=inserts.map(c=>{
                const pair=byKey.get(mediaKey(c.file))
                if(!pair)return c
                if(videoTracks?.locked?.includes(insertTrack(c)))throw new Error('Unlock all tracks using this media first.')
                const {old,next}=pair
                if(old.kind==='video'&&next.duration<old.duration-.01)throw new Error('Shorter replacement: '+next.file.name)
                count++
                return {...c,file:next.file,duration:c.still?c.duration:next.duration}
              })
              if(count)onInsertsChange(updated,insertLimit,undefined,{linked:true})
              onMediaChange?.(media.map(m=>byId.get(m.id)??m))
              if(source&&byId.has(source.id))setSource(byId.get(source.id)!)
              setEditNote('Relinked '+count+' picture clips. Existing audio stays in place.')
            }}
            inserts={inserts}
            source={{ name: video.name, duration: duration || total, thumb: thumbs[Math.min(1, thumbs.length - 1)]?.src ?? null, size: videoSize }}
            onAppend={(item) => setAppendQueue(queue => [...queue, item])}
            onAddAudio={(file) => dubActions.current?.addAudio(file)}
            onAddVideo={(file) => void insertLane.importFiles([file], clock.currentTime)}
            onOpen={(item) => {
              setAngles(false);setSource(item);
              focusSource();
              setFrameOpen(false);
            }}
            only={id === 'audio' ? 'audio' : undefined}
            query={extra?.query}
            onAddMade={(kind) => {
              void insertLane.addMade(kind).then(() => setFocus('clip'));
            }}
          />
        );
      case 'transitions':
        return (
          <TransitionsPage
            onPreview={previewTransition}
            note={insertLane.status}
            onAdd={(kind) => {
              if (insertLane.transitionAtPlayhead(kind)) setFocus('clip');
            }}
            query={extra?.query}
            only={extra?.only}
            marks={marks}
            cutFx={cutFx}
            v1Cuts={trimNow.splits ?? []}
            playhead={clock.currentTime}
            onCutFx={onCutFxChange}
            onSeek={onSeek}
          />
        );
      case 'filters':
        return (
          <FiltersPage
            still={stillNow}
            onAdd={(look) => {
              const made = newLook(look, clock.currentTime, length);
              changeLooks([...looksRef.current.looks, made]);
              pickLook(made.id);
            }}
            onPreview={(look) =>
              showLibPreview(look ? { label: look.label, look: { ...newLook(look.id, clock.currentTime, length), id: 'library-preview' } } : null)
            }
            query={extra?.query}
            only={extra?.only}
            marks={marks}
          />
        );
      case 'motion': {
        const kind = librarySub.motion;
        return (
          <MotionLibrary
            style={captionStyle}
            onStyleChange={onCaptionStyleChange}
            target={motionWhere}
            captionCount={cues.length}
            caption={motionCaption ? { label: `caption ${selected + 1}`, motion: motionCaption.motion ?? '' } : null}
            text={pickedText ? { label: pickedText.text || 'Empty', preset: pickedText.preset ?? '' } : null}
            onApply={applyMotion}
            kind={extra?.sectioned ? 'all' : extra ? undefined : kind === 'Recent' ? 'recent' : kind === 'Mine' ? 'mine' : (kind ?? 'all')}
            onApplyTune={applyTune}
            onPreview={previewMotion}
            onOnly={extra ? undefined : (k) => setLibrarySub((was) => ({ ...was, motion: k }))}
            // The Library's search is the one search: the page's own Find goes.
            query={extra ? extra.query : ''}
            only={extra?.only}
            marks={marks}
          />
        );
      }
      case 'titles':
        return <TitlesPanel onAdd={addTitle} onPreview={previewTitle} onOnly={extra ? undefined : (g) => setLibrarySub((was) => ({ ...was, titles: g }))} group={extra?.sectioned ? 'All' : extra ? undefined : (librarySub.titles ?? 'All')} query={extra ? extra.query : ''} only={extra?.only} marks={marks} />;
      case 'style':
        return (
          <>
          {!extra && (
            <div className="shrink-0 h-6 flex items-center gap-1.5 min-w-0 text-[11px] text-slate-400 border-b border-edge pb-1.5">
              <span className="shrink-0">Adds to</span>
              <span className="min-w-0 truncate font-semibold text-slate-100">{shown === 'caption' && cues[picked] ? `caption ${picked + 1}` : cues.length ? `all ${cues.length} captions` : 'every caption'}</span>
              <span className="flex-1" />
              {shown !== 'caption' && cues.length > 0 && <span className="shrink-0 text-[10px] text-slate-500">pick a caption for one</span>}
            </div>
          )}
          <StylePanel
            part="looks"
            style={shown === 'caption' && cues[picked] ? styleForCue(captionStyle, cues[picked].look) : captionStyle}
            onChange={(next) => {
              // One caption picked: the look is its own; else every caption's (as the Effects page does).
              if (shown === 'caption' && captions[picked]) {
                const look = lookPatch(captionStyle, next);
                saveCaptions(captions.map((c, n) => (n === picked ? { ...c, look } : c)));
              } else onCaptionStyleChange(next);
            }}
            wordTiming={wordTiming}
            sample={captionSample}
            query={extra?.query}
            only={extra?.only}
            marks={marks}
            onPreview={(look) => showLibPreview(look ? { label: look.label, style: look.style } : null)}
          />
          </>
        );
      default:
        return null;
    }
  };
  const libraryHeading = (label: string, count?: number, onOpen?: () => void) => (
    <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">
      <span>{label}</span>
      {count !== undefined && <span className="tabular-nums font-normal">{count}</span>}
      <span className="flex-1 h-px bg-edge" />
      {onOpen && (
        <button type="button" onClick={onOpen} className="normal-case tracking-normal font-normal text-[11px] text-violet-300 hover:text-violet-200 cursor-default">
          Only these
        </button>
      )}
    </div>
  );
  const rowButton = 'h-8 shrink-0 flex items-center gap-2 px-2 rounded-md hover:bg-white/5 text-left text-[12px] cursor-default';
  /** What the one search found: each kind with a match, or only the kind picked in the tree. */
  const librarySearchView = () => {
    const kinds = searchKind ? [searchKind] : SEARCH_ORDER.filter((id) => (libCount[id] ?? 0) > 0);
    const labelOf = (id: PanelId) => tabs.find((t) => t.id === id)?.label ?? id;
    return (
      <>
        {searchKind && (
          <button type="button" onClick={() => setSearchKind(null)} className="self-start h-7 px-2 -ml-1 rounded-md flex items-center gap-1.5 text-[11.5px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
            <ArrowLeft className="w-3.5 h-3.5" /> Everything found
          </button>
        )}
        {kinds.length === 0 && <p className="text-[12px] text-slate-500">Nothing in the Library is called “{libraryQuery.trim()}”.</p>}
        {/* Searching inside Titles or Effects: their kinds in one scroll, as browsing them, each with only what was found */}
        {searchKind === 'titles' || searchKind === 'motion' ? libraryPage(searchKind, { query: libraryQuery, sectioned: true }) : kinds.map((id) => (
          <section key={id} aria-label={labelOf(id)} className="flex flex-col gap-2">
            {libraryHeading(
              labelOf(id),
              libCount[id],
              searchKind
                ? undefined
                : () => {
                    setSearchKind(id);
                    if (id !== 'captions') setPanel(id);
                  }
            )}
            {id === 'captions' ? (
              <div className="flex flex-col">
                {cues
                  .map((c, i) => ({ c, i }))
                  .filter(({ c }) => named(c.text))
                  .slice(0, searchKind ? undefined : 8)
                  .map(({ c, i }) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setPicked(i);
                        setFocus('caption');
                        onSeek(c.start);
                      }}
                      className={rowButton}
                    >
                      <span className="w-7 shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">{i + 1}</span>
                      <span className="flex-1 min-w-0 truncate text-slate-200">{c.text}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">{formatTimecode(c.start)}</span>
                    </button>
                  ))}
              </div>
            ) : id === 'text' ? (
              <div className="flex flex-col">
                {textsNow
                  .filter((t) => named(t.text))
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTextId(t.id);
                        setFocus('text');
                        onSeek(t.start);
                      }}
                      className={rowButton}
                    >
                      <Type className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                      <span className="flex-1 min-w-0 truncate text-slate-200">{t.text || 'Empty'}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">{formatTimecode(t.start)}</span>
                    </button>
                  ))}
              </div>
            ) : (
              libraryPage(id, { query: libraryWords })
            )}
          </section>
        ))}
      </>
    );
  };
  /** Favourites, then Recently used: each kind's tiles together. */
  const libraryFavourites = () => {
    const block = (title: string, list: string[], empty: string) => {
      const parts = MARK_PAGES.map(([kind, page]) => [kind, page, idsOf(list, kind)] as const).filter(([, , ids]) => ids.length > 0);
      return (
        <section aria-label={title} className="flex flex-col gap-3">
          <span className="text-[12px] font-semibold text-slate-200">{title}</span>
          {parts.length === 0 && <p className="text-[12px] text-slate-500 -mt-1">{empty}</p>}
          {parts.map(([kind, page, ids]) => (
            <div key={kind} className="flex flex-col gap-2">
              {libraryHeading(tabs.find((t) => t.id === page)?.label ?? page, ids.length)}
              {libraryPage(page, { only: ids })}
            </div>
          ))}
        </section>
      );
    };
    return (
      <>
        {block('Favourites', marks.favourites, 'Point at a title, an animation, a caption look, a transition or a look, and click its star to keep it here.')}
        {block('Recently used', marks.recent, 'What you put on the video shows here, last used first.')}
      </>
    );
  };
  const keptLength = trimmed ? keptSeconds(trimNow) : length;
  const outSize = framed ?? videoSize;
  const chip = 'h-6 rounded-md flex items-center justify-center text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-default';
  /**
   * The Captions panel (2026-12-19, docs/captions-panel-mocks.html), as Resolve's Index: every caption
   * as a table filling the left, its search in the head and how many are too fast in the foot. How they
   * are cut and how they look are set in the Inspector (Captions, with nothing picked).
   */
  const headButton = (on: boolean) =>
    `w-[26px] h-[26px] rounded-[3px] grid place-items-center cursor-default ${on ? 'text-white bg-white/[0.08]' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]'}`;
  const captionsPanel = (
    <>
      <div className="vphead h-7 shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">Captions</span>
        <span className="text-[11px] text-slate-500 tabular-nums truncate">{onlyFast ? `${fast} of ${cues.length}` : cues.length}</span>
        <span className="flex-1" />
        {captionsEdited && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm('Go back to automatic captions? Every caption is cut again from the dub, and your edits here are dropped.')) onCaptionsReset();
            }}
            title="Back to automatic: cut the captions again from the dub, dropping the edits made by hand"
            aria-label="Back to automatic captions"
            className={headButton(false)}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          aria-pressed={captionQuery !== null}
          onClick={() => setCaptionQuery((was) => (was === null ? '' : null))}
          title="Find captions by their words"
          aria-label="Find captions"
          className={headButton(captionQuery !== null)}
        >
          <Search className="w-3.5 h-3.5" />
        </button>
      </div>
      {captionQuery !== null && (
        <div className="shrink-0 p-1.5 border-b border-black">
          <label className="h-7 flex items-center gap-2 px-2 rounded-[3px] border border-[#2a2c31] bg-[#0c0c0e] focus-within:border-violet-400/60">
            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <input
              autoFocus
              value={captionQuery}
              onChange={(e) => setCaptionQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCaptionQuery(null);
                }
              }}
              placeholder="Words in a caption"
              aria-label="Words in a caption"
              className="flex-1 min-w-0 bg-transparent text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </label>
        </div>
      )}
      <div className="flex-1 min-h-0 flex flex-col">
        {cues.length === 0 && !captionsEdited ? (
          <p className="p-4 text-[12px] text-slate-500">No captions yet: the dub has no lines to show.</p>
        ) : (
          <SubtitleEditor
            cues={cues}
            maxChars={Math.max(10, captionLimits.maxChars || 25)}
            maxLines={Math.max(1, captionLimits.maxLines || 1)}
            maxCps={maxCps}
            language={targetLanguage}
            words={captionWords}
            activeRow={selected}
            onPick={(i, seek) => {
              setPicked(i);
              setFocus('caption');
              if (seek && cues[i]) onSeek(cues[i].start);
            }}
            onChange={saveCaptions}
            onUndo={onUndo}
            onRedo={onRedo}
            listRef={editorListRef}
            compact
            panel
            onlyFast={onlyFast}
            query={captionQuery ?? ''}
          />
        )}
      </div>
      <div className="h-6 shrink-0 flex items-center gap-2 px-1.5 bg-slate-950/60 border-t border-black text-[11px] text-slate-400 min-w-0">
        {fast > 0 || onlyFast ? (
          <button
            type="button"
            aria-pressed={onlyFast}
            onClick={() => setOnlyFast((was) => !was)}
            title={onlyFast ? 'Show every caption again' : `Show only the captions faster than ${maxCps} characters a second`}
            className={`h-5 px-1.5 rounded-[2px] flex items-center gap-1.5 text-amber-300 cursor-default whitespace-nowrap ${onlyFast ? 'bg-amber-400/15' : 'hover:bg-amber-400/10'}`}
          >
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            {fast} too fast
            {onlyFast && <X className="w-3 h-3" />}
          </button>
        ) : (
          cues.length > 0 && <span className="px-1.5 text-slate-500">None too fast</span>
        )}
        <span className="flex-1" />
        <span className="truncate tabular-nums" title="How captions are cut: Inspector › Captions, with nothing picked">
          Max {maxCps} c/s · {Math.max(1, captionLimits.maxLines || 1)} line{Math.max(1, captionLimits.maxLines || 1) === 1 ? '' : 's'} · {Math.max(10, captionLimits.maxChars || 25)} chars
        </span>
      </div>
    </>
  );
  /** Screen text as its own panel on the left (2026-12-19): the finds as a list; a find picked is set in the Inspector. */
  /*
   * Suggestions (Mock A, 2026-12-19): Visual Director on the left. It reads
   * the dub and offers pictures (with a slow move each) and titles on key
   * lines in the dub's own words; Accept or Skip each, or Make all. Titles
   * go on at once (free); pictures go to the image model and land when ready.
   */
  const director = insertLane.director;
  const suggestRows = [
    ...director.titles.map((t) => ({ key: t.id, at: t.start, kind: 'Title' as const, what: t.text, why: t.reason, how: TITLE_ANIM_LABEL[t.anim] ?? t.anim, state: 'suggested' as const, title: t })),
    ...director.pictures.map((b) => ({
      key: b.id,
      at: b.start,
      kind: b.kind === 'video' ? ('Video' as const) : ('Picture' as const),
      what: b.prompt,
      why: b.reason ?? '',
      how: [b.placement && b.placement !== 'full' ? PLACEMENT_LABEL[b.placement] : '', b.motion ? MOTION_LABEL[b.motion] : ''].filter(Boolean).join(' · '),
      state: b.state === 'suggested' ? ('suggested' as const) : b.state === 'running' ? ('making' as const) : b.state === 'failed' ? ('failed' as const) : ('accepted' as const),
      title: null,
    })),
  ].sort((a, b) => a.at - b.at);
  const toMake = director.pictures.filter((b) => b.state === 'suggested' || (b.accepted && (b.state === 'draft' || b.state === 'failed'))).length + director.titles.length;
  const wantChip = (key: keyof typeof director.want, label: string, hint: string) => (
    <button
      type="button"
      aria-pressed={director.want[key]}
      onClick={() => director.setWant({ ...director.want, [key]: !director.want[key] })}
      title={hint}
      className={`h-6 px-2.5 rounded-full text-[11.5px] cursor-default ${director.want[key] ? 'bg-indigo-500/25 text-indigo-100' : 'border border-[#2a2c31] text-slate-400 hover:text-slate-200'}`}
    >
      {director.want[key] ? '✓ ' : ''}
      {label}
    </button>
  );
  const suggestPanel = (
    <>
      <div className="vphead h-7 shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">Suggestions</span>
        <span className="text-[11px] text-slate-500 tabular-nums truncate">{suggestRows.length || ''}</span>
        <span className="flex-1" />
        {director.available && (
          <button
            type="button"
            aria-pressed={director.boardOpen}
            onClick={director.toggleBoard}
            title={`Reference pictures: every picture takes their look${director.board.refs.length ? ` · ${director.board.refs.length} added` : ''}`}
            aria-label="Reference pictures"
            className={headButton(director.boardOpen)}
          >
            <Palette className="w-3.5 h-3.5" />
          </button>
        )}
        {suggestRows.some((r) => r.state === 'suggested') && (
          <button type="button" onClick={director.clearSuggestions} title="Remove the suggestions not accepted" aria-label="Clear suggestions" className={headButton(false)}>
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {!director.available ? (
        <p className="p-4 text-[12px] text-slate-500">Suggestions read what is said: open a project with a dub or captions.</p>
      ) : (
        <>
          <div className="shrink-0 flex flex-col gap-2.5 p-2.5 border-b border-black">
            <div className="flex flex-wrap gap-1.5">
              {wantChip('pictures', 'Pictures', 'Pictures where what is said can be shown: full, in a corner, or over the speaker')}
              {wantChip('titles', 'Titles on key lines', 'The talk’s key lines as animated text, in the dub’s own words')}
              {wantChip('motion', 'Motion on pictures', 'Every picture moves slowly: push in, pull out or pan')}
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-slate-400">
              <span className="shrink-0">How much</span>
              <span role="group" aria-label="How much" className="flex p-[2px] gap-[2px] rounded-md bg-[#0b0c0e] border border-[#2a2c31]">
                {(['low', 'medium', 'high'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={director.density === d}
                    onClick={() => director.setDensity(d)}
                    className={`h-6 px-2.5 rounded-[5px] text-[11.5px] cursor-default ${director.density === d ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {d === 'low' ? 'Low' : d === 'medium' ? 'Medium' : 'High'}
                  </button>
                ))}
              </span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                disabled={director.planning || (!director.want.pictures && !director.want.titles)}
                onClick={() => director.suggest()}
                title="Read what is said and suggest: the suggestions not accepted are replaced"
                className="h-7 px-3 rounded-md border border-[#2a2c31] text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-default"
              >
                {director.planning && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {director.planning ? 'Reading…' : suggestRows.length ? 'Suggest again' : 'Suggest'}
              </button>
              {toMake > 0 && (
                <button
                  type="button"
                  onClick={director.makeAll}
                  title="Every title on the timeline now; every picture made with the image model, each landing when ready"
                  className="h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white cursor-default"
                >
                  Make all {toMake}
                </button>
              )}
              <span className="text-[11px] text-slate-500 truncate">
                {director.pictures.some((b) => b.state === 'suggested') ? 'Pictures use the image model; titles and motion are free' : ''}
              </span>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {suggestRows.length === 0 ? (
              <p className="p-4 text-[12px] leading-relaxed text-slate-500">
                Suggest reads what is said in the dub and offers pictures where they help, titles on its key lines (in the dub’s own words), and a slow move on each picture. Nothing is made until you accept it.
              </p>
            ) : (
              suggestRows.map((r) => (
                <div key={r.key} className="grid grid-cols-[2.6rem_3.6rem_minmax(0,1fr)_auto] gap-x-1.5 items-start pl-2 pr-1.5 py-1.5 border-b border-[#101114]">
                  <button type="button" onClick={() => onSeek(r.at)} title="Go there" className="text-left font-mono text-[11px] leading-5 tabular-nums text-indigo-300 hover:text-indigo-100 cursor-default">
                    {formatCaptionTime(r.at)}
                  </button>
                  <span className={`text-[11px] leading-5 ${r.kind === 'Title' ? 'text-pink-300' : 'text-sky-300'}`}>{r.kind}</span>
                  <span className="min-w-0 flex flex-col">
                    <span className="text-[12px] leading-5 text-slate-100 truncate" title={r.what}>{r.what}</span>
                    <span className="text-[11px] leading-4 text-slate-500 truncate" title={r.why}>{[r.how, r.why].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="flex items-center gap-0.5">
                    {r.state === 'suggested' ? (
                      <>
                        <button type="button" onClick={() => (r.title ? director.acceptTitle(r.title.id) : director.acceptBox(r.key))} title={r.title ? 'Put this title on the timeline' : 'Accept: made with Make all'} aria-label="Accept" className="w-6 h-6 rounded flex items-center justify-center text-emerald-300 hover:bg-emerald-500/15 cursor-default">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => (r.title ? director.skipTitle(r.title.id) : director.skipBox(r.key))} title="Skip" aria-label="Skip" className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className={`px-1 text-[11px] leading-5 ${r.state === 'failed' ? 'text-amber-300' : r.state === 'making' ? 'text-indigo-300' : 'text-emerald-300'}`}>
                        {r.state === 'making' ? 'Making…' : r.state === 'failed' ? 'Failed' : 'Accepted'}
                      </span>
                    )}
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </>
  );
  const screenPanel = (
    <>
      <div className="vphead h-7 shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">Screen text</span>
      </div>
      <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-3 p-3 overflow-x-hidden overflow-y-auto custom-scrollbar">
        <ScreenTextPanel
          screen={shownScreen}
          reference={Boolean(refItem)}
          source={{
            value: refItem ? refKey : '',
            onChange: setRefKey,
            options: [{ value: '', label: 'This video' }, ...refVideos.map((m) => ({ value: mediaKey(m.file), label: `Reference · ${m.file.name}` }))],
          }}
        />
      </div>
    </>
  );
  // Share the app's stacking context so project dialogs can cover the editor.
  /** The top bar's panel buttons (Mock C): names, icons and what each opens. */

  const [draftFusion,setDraftFusion]=useState<TextItem|null>(null)
  const fusionItem=texts.find(x=>x.id===fusionId)??draftFusion
  const goLibrary=(id:PanelId)=>{
    setLibraryQuery('');setSearchKind(null);setPanel(id);showPanel('library',true);setPageOpen(true)
  }
  const openWorkspace=(name:Workspace)=>{
    if(name==='Deliver'){
      if(clock.isPlaying)onTogglePlay()
      if(onDeliver)onDeliver()
      else exportRef.current?.querySelector<HTMLButtonElement>('button:last-of-type')?.click()
      return
    }
    if(name==='Fusion'){
      if(clock.isPlaying)onTogglePlay()
      let item=pickedText??texts.find(x=>x.comp&&x.start<=clock.currentTime&&x.end>clock.currentTime)
      if(!item?.comp){
        const made=newTextItem(Math.min(clock.currentTime,Math.max(0,length-.2)),length)
        const sub=item?.sub||'TITLE'
        const comp=buildPreset('studio-metal',{text:sub,duration:Math.max(.2,made.end-made.start)})
        if(!comp)return
        item={...made,sub,comp}
        setDraftFusion(item);setFusionId(item.id);return
      }
      pickTextBar(item.id);setFusionId(item.id);return
    }
    setWorkspace(name);setAngles(false);showProgram();setMulti([]);setScopesOpen(name==='Color')
    setFocus(null);showPanel('inspector',name!=='Media')
    if(name==='Audio'){
      showPanel('mix',true);goLibrary('audio');setTrackView('audio')
      setInspectorTab(old=>({...old,project:'mix'}))
    }else if(name==='AI Dub'){
      showPanel('captions',true);setTrackView('captions')
      setInspectorTab(old=>({...old,project:'captions'}))
    }else if(name==='Color'){
      goLibrary('filters');setTrackView('video')
      if(insertLane.picked&&shown==='clip'){setFocus('clip');setInspectorTab(old=>({...old,clip:'effects'}))}
      else {
        const at=lookAt(looks,clock.currentTime)
        if(at)pickLook(at.id)
        else setEditNote('Choose a look or add a grade to start correcting V1.')
      }
    }else{
      goLibrary('media');setTrackView('all');setInspectorTab(old=>({...old,project:'mp4'}))
      if(name==='Media')useDual(true)
    }
  }
  const exportRef=useRef<HTMLSpanElement>(null)
  const PANEL_BUTTONS = {
    library: ['Library', PanelLeft, 'The Effects Library: media, caption styles, titles, texts, effects'],
    captions: ['Captions', Subtitles, 'Every caption as a list: type, retime, split and join (Shift + C)'],
    screen: ['Screen text', ScanText, 'Find English words burned into the video and put your translation in their place'],
    suggest: ['Suggestions', ListChecks, 'Suggest visuals: pictures, titles on key lines and motion where they help, from what is said'],
    inspector: ['Inspector', PanelRight, 'The Inspector: what is picked, or the MP4 with nothing picked'],
    mix: ['Mixer', SlidersVertical, 'The level meters beside the timeline (how loud each part sits: Inspector › Mix)'],
  } as const;
  const panelButtons = (names: (keyof typeof PANEL_BUTTONS)[]) =>
    names.map((name) => {
      const [label, Icon, hint] = PANEL_BUTTONS[name];
      return (
        <button
          key={name}
          type="button"
          aria-pressed={panels[name]}
          onClick={() => showPanel(name, !panels[name])}
          title={`${hint} · click to ${panels[name] ? 'close' : 'open'}`}
          className={`h-8 px-2.5 rounded-md flex items-center gap-2 text-[13px] cursor-default ${panels[name] ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
        >
          <Icon className="w-4 h-4" />
          {/* A narrow bar (small window, or the app made bigger) keeps the icon; the name stays in the tooltip and for screen readers. */}
          <span className="@max-[1120px]:sr-only">{label}</span>
          {name === 'captions' && cues.length > 0 && <span className="text-[11px] text-slate-500 tabular-nums">{cues.length}</span>}
          {name === 'screen' && shownScreen.state.finds.length > 0 && <span className="text-[11px] text-slate-500 tabular-nums">{shownScreen.state.finds.length}</span>}
        </button>
      );
    });

  /** The Library and the Inspector: beside the picture, or as DaVinci's full height, down beside the timeline too. */
  const libraryAside = (
            <aside
              aria-label="Effects Library" data-pool={panels.library&&pageOpen&&panel==='media'&&!libraryQuery}
              className={`${PANEL} relative shrink-0 min-h-0 flex-col ${panels.library || panels.captions || panels.screen || panels.suggest ? 'flex' : 'hidden'}`}
              style={detachedLibrary.detached?{width:"100%",flex:1}:{ width: libraryShown }}
            >
              {(pageOpen || panels.captions || panels.screen) && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Library width"
                aria-valuemin={PAGE_MIN}
                aria-valuemax={PAGE_MAX}
                aria-valuenow={pageWidth}
                tabIndex={0}
                title="Drag to make the Library wider or narrower · double-click for the usual width"
                onPointerDown={dragPageEdge}
                onDoubleClick={() => {
                  setPageWidth(PAGE_WIDTH);
                  try {
                    localStorage.removeItem(PAGE_WIDTH_KEY);
                  } catch {
                    // Nothing kept.
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const next = Math.min(PAGE_MAX, Math.max(PAGE_MIN, pageWidth + (e.key === 'ArrowRight' ? 20 : -20)));
                  setPageWidth(next);
                  try {
                    localStorage.setItem(PAGE_WIDTH_KEY, String(next));
                  } catch {
                    // Kept for this window only.
                  }
                }}
                className="absolute -right-[4px] top-0 bottom-0 z-20 w-[7px] cursor-col-resize focus:outline-none"
              />
              )}
              {panels.captions ? captionsPanel : panels.screen ? screenPanel : panels.suggest ? suggestPanel : (
              <>
              <div className={`vphead h-7 shrink-0 flex items-center gap-2 bg-slate-950/60 border-b border-black min-w-0 ${pageOpen ? 'pl-2.5 pr-1' : 'justify-center'}`}>
                {pageOpen && (
                  <>
                    <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">{panel==='media'?'Media Pool':'Effects Library'}</span>
                    <span className="flex-1" />
                  </>
                )}
                {/* No fold button here (user, 2026-12-18): a click on the lit kind in the rail folds or opens the list */}
                {tallButton('library')}
              </div>
              {pageOpen && (
                <div className="shrink-0 p-2 border-b border-edge">
                  <label className="h-8 flex items-center gap-2 px-2.5 rounded-lg border border-edge bg-[#0b0c0e] focus-within:border-violet-400/60">
                    <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      value={libraryQuery}
                      onChange={(e) => {
                        if (!libraryQuery) setSearchKind(null);
                        setLibraryQuery(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && libraryQuery) {
                          e.stopPropagation();
                          setLibraryQuery('');
                        }
                      }}
                      placeholder="Search titles, effects, looks, files"
                      aria-label="Search the Library"
                      className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
                    />
                    {libraryQuery && (
                      <button
                        type="button"
                        onClick={() => setLibraryQuery('')}
                        title="Clear the search"
                        aria-label="Clear the search"
                        className="w-5 h-5 rounded text-slate-400 hover:text-slate-100 hover:bg-white/10 grid place-items-center cursor-default"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </label>
                </div>
              )}
              <div className="flex-1 min-h-0 flex">
                {/* The kinds: what is put on the video; what was picked on the timeline is set in the Inspector */}
                <nav
                  role="tablist"
                  aria-label="Effects Library"
                  aria-orientation="vertical"
                  className={`shrink-0 flex flex-col gap-1 px-1 py-2 overflow-y-auto overflow-x-hidden [scrollbar-width:none] ${pageOpen ? 'border-r border-edge' : ''}`}
                  style={{ width: railWidth }}
                >
                  {LIBRARY_TREE.map((group, g) => (
                    <React.Fragment key={g}>
                      {g > 0 && <span aria-hidden="true" className="shrink-0 h-px mx-3 my-0.5 bg-edge" />}
                      {group.items.map((id) => {
                        const item = tabs.find((t) => t.id === id);
                        if (!item) return null;
                        const { label, icon: Icon, hint } = item;
                        const on = pageOpen && panel === id && (searching ? searchKind === id : true);
                        const count = libCount[id];
                        // The count shows on the icon for Favourites, and while searching for every kind it finds.
                        const badge = (searching || id === 'fav') && count ? count : undefined;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            aria-label={label}
                            title={on && !searching ? `${label}: click again to fold the Library` : `${label}${count !== undefined ? ` (${count})` : ''}: ${hint}`}
                            onClick={() => openKind(id)}
                            // One hit area for every kind; a pill behind the icon shows the page open, as a navigation rail does.
                            className={`group/rail relative h-12 shrink-0 flex flex-col items-center justify-center gap-1 cursor-default outline-none ${
                              on ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                            } ${searching && count === 0 ? 'opacity-40' : ''}`}
                          >
                            <span
                              className={`relative w-9 h-7 rounded-lg grid place-items-center transition-colors group-focus-visible/rail:ring-1 group-focus-visible/rail:ring-slate-400/70 ${
                                on ? 'bg-white/[0.12]' : 'group-hover/rail:bg-white/[0.06]'
                              }`}
                            >
                              <Icon className="w-[18px] h-[18px]" strokeWidth={1.75} absoluteStrokeWidth />
                              {badge !== undefined && (
                                <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[14px] px-[3px] rounded-full bg-slate-600 ring-2 ring-[#131418] text-[9px] leading-[14px] text-center tabular-nums text-white">{badge}</span>
                              )}
                            </span>
                            <span className={`max-w-full px-0.5 truncate text-[10px] leading-none tracking-tight ${on ? 'font-medium' : ''}`}>{RAIL_NAMES[id] ?? label}</span>
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </nav>
              {pageOpen && subPage && subsShown === 'list' && (
                <LibrarySubList {...subProps} onFold={() => foldSubs(true)} />
              )}
              {pageOpen && (
              <div
                className="flex-1 min-w-0 min-h-0 flex flex-col"
                onKeyDown={(e) => {
                  // Esc: every kind again, after one shown alone
                  if (e.key === 'Escape' && subPage && librarySub[subPage]) {
                    e.stopPropagation();
                    setLibrarySub((was) => ({ ...was, [subPage]: null }));
                  }
                }}
              >
              {subPage && subsShown === 'bar' && <LibrarySubBar {...subProps} onUnfold={subFolded && listFits ? () => foldSubs(false) : undefined} />}
              {/* The captions list scrolls as a whole here; the other kinds scroll inside, and the page scrolls too
                 whenever it is taller than the panel, so nothing is ever cut off (2026-12-18) */}
              <div
                ref={libScrollRef}
                onContextMenu={(e) => {
                  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-lib-card]');
                  const key = el?.dataset.libCard;
                  if (!el || !key) return;
                  e.preventDefault();
                  const cut = key.indexOf(':');
                  setCardMenu({ x: e.clientX, y: e.clientY, kind: key.slice(0, cut), id: key.slice(cut + 1), el });
                }}
                className={`flex-1 min-w-0 min-h-0 flex flex-col gap-3 p-3 overflow-x-hidden overflow-y-auto custom-scrollbar ${
                  searching || panel === 'captions' || panel === 'fav' || panel === 'titles' || panel === 'motion' ? '[&>*]:shrink-0' : ''
                }`}
              >
                {searching ? (
                  librarySearchView()
                ) : panel === 'fav' ? (
                  libraryFavourites()
                ) : panel === 'text' ? (
                  <>
                  <KineticFromSpeech
                    cues={cues}
                    words={captionSaidWords}
                    texts={textsNow}
                    playhead={clock.currentTime}
                    onChange={onTextsChange}
                    onSelect={(id) => {
                      setSelectedTextId(id);
                      setFocus('text');
                    }}
                  />
                  <TextPanel
                    part="list"
                    texts={textsNow}
                    selectedId={selectedTextId}
                    onSelect={(id) => {
                      setSelectedTextId(id);
                      setFocus(id ? 'text' : null);
                    }}
                    onChange={onTextsChange}
                    playhead={clock.currentTime}
                    total={length}
                    onSeek={onSeek}
                    onPlayFrom={(t) => {
                      onSeek(t);
                      if (!clock.isPlaying) onTogglePlay();
                    }}
                  />
                  </>
                ) : (
                  libraryPage(panel)
                )}
              </div>
              </div>
              )}
              </div>
              </>
              )}
            </aside>
  );
  const inspectorAside = (
            <aside
              aria-label="Inspector"
              className={`${PANEL} relative shrink-0 min-h-0 flex-col ${panels.inspector ? 'flex' : 'hidden'}`}
              style={detachedInspector.detached?{width:"100%",flex:1}:{ width: inspectorShown }}
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Inspector width"
                aria-valuemin={INSPECTOR_MIN}
                aria-valuemax={INSPECTOR_MAX}
                aria-valuenow={inspectorShown}
                tabIndex={0}
                title="Drag to make the Inspector wider or narrower · double-click for its default width"
                onPointerDown={dragInspectorEdge}
                onDoubleClick={resetInspectorWidth}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const next = Math.min(INSPECTOR_MAX, Math.max(INSPECTOR_MIN, inspectorShown + (e.key === 'ArrowLeft' ? 20 : -20)));
                  setInspectorWidth(next);
                  keepInspectorWidth(next);
                }}
                className="absolute -left-[4px] top-0 bottom-0 z-20 w-[7px] cursor-col-resize focus:outline-none"
              />
              <div className="vphead h-7 shrink-0 flex items-center gap-2 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
                {/* Mock D: no coloured kind icon; the name says what is picked */}
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">{screenFind ? 'Screen text' : shown === 'clip' ? 'Clip' : shown === 'text' ? 'Text' : shown === 'caption' ? 'Caption' : shown === 'look' ? 'Look' : shown === 'main' ? 'Video' : shown === 'audio' ? 'Audio' : 'Project'}</span>
                <span className={`text-[11px] text-slate-500 truncate ${identity ? 'hidden' : ''}`}>
                  {screenFind
                    ? `${shownScreen.state.finds.indexOf(screenFind) + 1} of ${shownScreen.state.finds.length}`
                    : shown === 'clip'
                    ? `${insertLane.picked?.file.name ?? ''} · V${insertLane.picked ? insertTrack(insertLane.picked) : 2}`
                    : shown === 'text'
                      ? pickedText?.text || 'Empty'
                      : shown === 'caption'
                        ? `${picked + 1} of ${cues.length}`
                        : shown === 'look' && pickedLook
                          ? `${lookDef(pickedLook.look).label} · ${Math.round(pickedLook.strength * 100)} %`
                          : shown === 'main'
                            ? `V1 · ${video.name}`
                            : shown === 'audio' && dubLine
                              ? dubLine.clip
                                ? dubLine.clip
                                : `Line ${dubLine.label}${dubLine.speaker ? ` · ${dubLine.speaker}` : ''}`
                              : 'Nothing picked: what the MP4 will have'}
                </span>
                <span className="flex-1" />
                {tallButton('inspector')}
                {inspectorWidth !== null && Math.abs(inspectorWidth - inspectorDefault(bodyWidth)) > 2 && (
                  <button
                    type="button"
                    onClick={resetInspectorWidth}
                    title={`Back to the default width (${inspectorDefault(bodyWidth)} px for this window) · or double-click the Inspector's edge`}
                    aria-label="Inspector default width"
                    className="w-6 h-6 shrink-0 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                {shown === 'audio' && dubLine && !screenFind && <DubLineHeadActions line={dubLine} actions={dubActions} />}
                {shown && !screenFind && (
                  <button type="button" onClick={unpick} title="Unpick, and see the project" aria-label="Unpick" className="w-6 h-6 shrink-0 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {multi.length > 1 && (
                <div role="status" className="shrink-0 flex items-center gap-2 px-3 py-1.5 border-b border-edge bg-sky-500/10 text-[11.5px] text-sky-100">
                  {compoundPicked ? (
                    <>
                      <Layers className="w-3.5 h-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                      <input
                        key={compoundPicked.id + compoundPicked.name}
                        defaultValue={compoundPicked.name}
                        aria-label="Compound clip name"
                        title="The compound clip's name: type to rename"
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter' || e.key === 'Escape') (e.currentTarget as HTMLInputElement).blur();
                        }}
                        onBlur={(e) => {
                          const name = e.currentTarget.value.trim();
                          if (name && name !== compoundPicked.name) onInsertsChange(inserts.map((c) => (c.compound?.id === compoundPicked.id ? { ...c, compound: { id: compoundPicked.id, name } } : c)), insertLimit, undefined, { linked: true });
                        }}
                        className="w-28 min-w-0 h-6 rounded bg-black/30 border border-sky-400/30 px-1.5 text-[11.5px] font-semibold text-sky-50 focus:outline-none focus:border-sky-300"
                      />
                      <span className="text-sky-200/70 whitespace-nowrap shrink-0">{compoundPicked.members.length} clips</span>
                      <button type="button" onClick={()=>{setOpenCompound(compoundPicked.id);setMulti([]);insertLane.pick(compoundPicked.members[0].id)}}>Open timeline</button>
                      <Select
                        value=""
                        placeholder="Open one"
                        size="sm"
                        ariaLabel="Open one clip of the compound on its own"
                        title="Pick one clip of the compound on its own, to change its settings"
                        menuWidth={220}
                        options={compoundPicked.members.map((c) => ({ value: c.id, label: c.file.name, hint: `V${insertTrack(c)} · ${formatTimecode(c.start)}` }))}
                        onChange={(id) => {
                          setOpenCompound(compoundPicked.id);
                          setMulti([]);
                          insertLane.pick(id);
                        }}
                        className="w-24 shrink-0"
                      />
                    </>
                  ) : (
                  <>
                  <span className="font-semibold whitespace-nowrap shrink-0">{multi.length} picked</span>
                  <span className="text-sky-200/70 truncate min-w-0" title="Drag one to move them all · , and . nudge a frame (Shift: 10) · Ctrl + C, Ctrl + V at the playhead · Delete removes them · Ctrl + click adds or takes one out">
                    {[groupIds.clips.size && `${groupIds.clips.size} clip${groupIds.clips.size > 1 ? 's' : ''}`, groupIds.texts.size && `${groupIds.texts.size} text${groupIds.texts.size > 1 ? 's' : ''}`, groupIds.looks.size && `${groupIds.looks.size} look${groupIds.looks.size > 1 ? 's' : ''}`, groupIds.captions.size && `${groupIds.captions.size} caption${groupIds.captions.size > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                    {' · drag one to move all'}
                  </span>
                  </>
                  )}
                  <span className="flex-1" />
                  {compoundPicked ? (
                    <button
                      type="button"
                      onClick={() => {
                        onInsertsChange(breakCompound(inserts, compoundPicked.id), insertLimit, undefined, { linked: true });
                        setEditNote(`"${compoundPicked.name}" broken apart: ${compoundPicked.members.length} clips restored to the previous level.`);
                      }}
                      title="Make these single clips again, where they are"
                      className="shrink-0 h-6 px-2 rounded-md text-amber-100 hover:bg-amber-500/15 cursor-default inline-flex items-center gap-1"
                    >
                      <Layers className="w-3 h-3" />
                      Break apart
                    </button>
                  ) : (
                    groupIds.clips.size >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const name = `Compound ${compoundCount + 1}`;
                          onInsertsChange(makeCompound(inserts, groupIds.clips, crypto.randomUUID(), name), insertLimit, undefined, { linked: true });
                          setEditNote(`${groupIds.clips.size} clips made one: "${name}". A click on any picks them all.`);
                        }}
                        title="Make the picked clips one compound clip: picked, moved, copied and deleted together (each still exports as itself)"
                        className="shrink-0 h-6 px-2 rounded-md text-amber-100 hover:bg-amber-500/15 cursor-default inline-flex items-center gap-1"
                      >
                        <Layers className="w-3 h-3" />
                        Make compound
                      </button>
                    )
                  )}
                  <button type="button" onClick={() => groupKeys.current.remove()} title="Delete all of them (Delete)" className="shrink-0 h-6 px-2 rounded-md text-rose-200 hover:bg-rose-500/15 cursor-default inline-flex items-center gap-1">
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </div>
              )}
              {identity && (
                <InspectorIdentity icon={identity.icon} name={identity.name} where={identity.where} onGo={() => onSeek(identity.at)} />
              )}
              {tabKind && (
                <InspectorTabs
                  label={`${tabKind === 'project' ? 'Project' : shown === 'clip' ? 'Clip' : shown === 'text' ? 'Text' : shown === 'main' ? 'Video' : 'Caption'} settings`}
                  tabs={tabsShown}
                  value={tabNow}
                  onChange={(id) => setInspectorTab((was) => ({ ...was, [tabKind]: id }))}
                  className="px-1"
                />
              )}
              <div ref={inspectorBodyRef} className={`flex-1 min-h-0 flex flex-col gap-3 p-3 ${shown === 'text' && !screenFind ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden custom-scrollbar [&>*]:shrink-0'}`}>
                {multiClips ? (
                  // Several clips picked: one set of settings for all of them (2026-12-19)
                  <MultiClipPanel clips={multiClips} onChange={(changed) => {
                    const byId = new Map(changed.map((c) => [c.id, c]));
                    onInsertsChange(inserts.map((c) => byId.get(c.id) ?? c), insertLimit, undefined, { linked: true });
                  }} />
                ) : screenFind ? (
                  <>
                    {!refItem && (
                      <ScreenTextInspector
                        screen={screen}
                        find={screenFind}
                        onEditText={(id) => {
                          setPanel('text');
                          setSelectedTextId(id);
                          setFocus('text');
                        }}
                      />
                    )}
                    <CopyAnimationCard
                      screen={shownScreen}
                      find={screenFind}
                      reference={refItem ? refItem.file.name : null}
                      dubLanguage={targetLanguage}
                      playhead={clock.currentTime}
                      length={length}
                      texts={texts}
                      onTextsChange={onTextsChange}
                      onEditText={(id) => {
                        setPanel('text');
                        setSelectedTextId(id);
                        setFocus('text');
                      }}
                    />
                  </>
                ) : shown === 'clip' ? (
                  <>
                  {insertLane.picked && (
                    <ClipActions
                      clip={insertLane.picked}
                      seconds={videoInsertEnd(insertLane.picked, insertLimit) - insertLane.picked.start}
                      locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))}
                      onDuplicate={() => insertLane.picked && insertLane.duplicate(insertLane.picked.id)}
                      onDetach={() => insertLane.picked && insertLane.toggleDetach(insertLane.picked.id)}
                      onReplace={() => insertLane.picked && insertLane.replace(insertLane.picked.id)}
                      onDelete={() => insertLane.deletePicked(false)}
                    />
                  )}
                  {tabNow === 'effects' && insertLane.picked ? (
                    <ClipLooksPanel
                      clip={insertLane.picked}
                      limit={insertLimit}
                      looks={looks}
                      onGo={(look) => {
                        onSeek(look.start);
                        pickLook(look.id);
                      }}
                      onOpenLooks={() => {
                        setPanel('filters');
                        setPageOpen(true);
                      }}
                    />
                  ) : tabNow === 'file' && insertLane.picked ? (
                    <ClipFilePanel
                      clip={insertLane.picked}
                      limit={insertLimit}
                      media={media.find((m) => insertLane.picked && mediaKey(m.file) === mediaKey(insertLane.picked.file)) ?? null}
                      locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))}
                      onShowInMedia={() => {
                        setPanel('media');
                        setPageOpen(true);
                      }}
                      onReplace={() => insertLane.picked && insertLane.replace(insertLane.picked.id)}
                    />
                  ) : (
                  <ClipPanel
                    part={tabNow === 'transition' ? 'transition' : 'video'}
                    clip={insertLane.picked}
                    clips={inserts}
                    limit={insertLimit}
                    playhead={clock.currentTime}
                    onChange={insertLane.updateClip}
                    onSpeed={(speed) => insertLane.picked && insertLane.setSpeed(insertLane.picked.id, speed)}
                    onFreeze={insertLane.freezeAtPlayhead}
                    onSeek={onSeek}
                    frameAspect={pictureShape()}
                    tracker={textTracker}
                    videoUrl={proxy.url ?? video.url}
                  />
                  )}
                  </>
                ) : shown === 'text' ? (
                  <TextPanel
                    part="editor"
                    tracker={textTracker}
                    videoUrl={proxy.url ?? video.url}
                    section={tabNow === 'animation' || tabNow === 'position' || tabNow === 'time' ? tabNow : 'text'}
                    texts={textsNow}
                    selectedId={selectedTextId}
                    onSelect={(id) => {
                      setSelectedTextId(id);
                      setFocus(id ? 'text' : null);
                    }}
                    onChange={onTextsChange}
                    playhead={clock.currentTime}
                    total={length}
                    onSeek={onSeek}
                    onPlayFrom={(t) => {
                      onSeek(t);
                      if (!clock.isPlaying) onTogglePlay();
                    }}
                  />
                ) : shown === 'caption' ? (
                cues[selected] && (
                  <>
                  {tabNow === 'style' && (
                    <StylePanel
                      style={captionScope === 'this' ? styleForCue(captionStyle, cues[selected].look) : captionStyle}
                      onChange={(next) => {
                        if (captionScope === 'all') return onCaptionStyleChange(next);
                        const look = lookPatch(captionStyle, next);
                        saveCaptions(captions.map((c, n) => (n === selected ? { ...c, look } : c)));
                      }}
                      wordTiming={wordTiming}
                      sample={cues[selected].text}
                      part="settings"
                      forAll={cues.length}
                      scope={{
                        value: captionScope,
                        onChange: setCaptionScope,
                        own: Boolean(cues[selected].look),
                        onClearOwn: () => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, look: undefined } : c))),
                        index: selected,
                      }}
                    />
                  )}
                  {tabNow === 'caption' && (
                  <CaptionCard
                    cue={cues[selected]}
                    index={selected}
                    count={cues.length}
                    words={captionWordTimes(cues[selected], captionSaidWords)}
                    maxCps={maxCps}
                    roomUntil={captions[selected + 1]?.start ?? total}
                    onStretch={(end) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, end } : c)))}
                    hasNext={selected + 1 < cues.length}
                    key={selected}
                    highlight={captionStyle.highlight}
                    language={targetLanguage}
                    onHighlight={(highlight) => onCaptionStyleChange({ ...captionStyle, highlight })}
                    onText={(text) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, text } : c)))}
                    onNudge={(edge, frames) => {
                      const next = dragCaption(captions, selected, edge, frames * FRAME_SECONDS, { total });
                      if (next !== captions) saveCaptions(next);
                    }}
                    onMerge={() => {
                      const merged = mergeSubtitles(captions[selected], captions[selected + 1], { maxChars: captionLimits.maxChars || 25, maxLines: captionLimits.maxLines || 1, maxCps });
                      saveCaptions([...captions.slice(0, selected), merged, ...captions.slice(selected + 2)]);
                    }}
                    onSplit={() => {
                      const c = captions[selected];
                      if (!c) return;
                      const t = clock.currentTime;
                      captionOps.current?.split(selected, t > c.start + 0.05 && t < c.end - 0.05 ? t : (c.start + c.end) / 2);
                    }}
                    onDelete={() => {
                      saveCaptions(captions.filter((_, n) => n !== selected));
                      setPicked(-1);
                    }}
                    onGoTo={onSeek}
                  />
                  )}
                  {tabNow === 'motion' && (() => {
                    const own = cues[selected].motion ?? '';
                    const now = own || captionPresets(captionStyle, cues).get(cues[selected]) || '';
                    return (
                      <MotionTuneCards
                        id={now}
                        where={`all ${cues.length} captions (the animation itself: ${own ? `this caption's own` : 'as for all'})`}
                        tune={captionTune(captionStyle)}
                        onTune={(tune) => onCaptionStyleChange(withCaptionTune(captionStyle, tune))}
                        onApply={(id) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, motion: id || undefined } : c)))}
                        onApplyAll={now ? () => applyMotionToAll(now) : undefined}
                      />
                    );
                  })()}
                  {tabNow === 'words' && (
                  <CaptionWordsCard
                    text={cues[selected].text}
                    times={captionWordTimes(cues[selected], captionSaidWords)}
                    looks={cues[selected].words}
                    onLooks={(words) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, words } : c)))}
                    style={captionStyle}
                    onStyleChange={onCaptionStyleChange}
                    canSay={wordTiming.status !== 'failed'}
                    chunk={captions[selected]?.chunk}
                    onChunk={(chunk) => saveCaptions(captions.map((c, n) => (n === selected ? (chunk === undefined ? (({ chunk: _drop, ...rest }) => rest)(c) : { ...c, chunk }) : c)))}
                  />
                  )}
                  </>
                )
                ) : shown === 'audio' && dubLine ? (
                  <DubLineInspector line={dubLine} actions={dubActions} onSeek={onSeek} language={targetLanguage} texts={lineTexts?.(dubLine.cueIds) ?? []} onTextChange={onLineTextChange} />
                ) : shown === 'main' ? (
                  <>
                    {/* V1's tabs (2026-12-19): the picture, and the effects on its own cuts */}
                    {tabNow === 'cuts' ? (
                      onCutFxChange ? (
                        <InspectorCard icon={Blend} title="Transitions on V1's cuts" value={cutFx.length ? String(cutFx.length) : 'none'} foldable={false}>
                          <V1CutFxList cutFx={cutFx} onCutFx={onCutFxChange} onSeek={onSeek} />
                        </InspectorCard>
                      ) : null
                    ) : (
                    <>

                    {v1PickNow && (() => {
                      const out = (trimNow.removed ?? []).some((r) => (v1PickNow.start + v1PickNow.end) / 2 > r.start && (v1PickNow.start + v1PickNow.end) / 2 < r.end);
                      return (
                        <div className={`mb-3 rounded-lg border px-3 py-2.5 ${out ? 'border-rose-500/40 bg-rose-500/[0.06]' : 'border-edge bg-slate-900/60'}`}>
                          <div className="flex items-center gap-2 text-[12px]">
                            <span className="font-semibold text-slate-100">V1 piece</span>
                            <span className={`text-[11px] ${out ? 'text-rose-300' : 'text-emerald-300'}`}>{out ? 'Cut out of the MP4' : 'In the MP4'}</span>
                          </div>
                          <div className="mt-1 font-mono text-[11.5px] tabular-nums text-slate-400">
                            {formatTimecode(v1PickNow.start)} – {formatTimecode(v1PickNow.end)}
                          </div>
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => v1Ops.current.toggle()}
                              title={out ? 'Put this piece back in the MP4 (Delete)' : 'Leave this piece out of the MP4 and DaVinci; the timeline keeps it (Delete)'}
                              className={`h-7 px-2.5 rounded-md text-[12px] font-medium border ${out ? 'border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/10' : 'border-rose-500/50 text-rose-200 hover:bg-rose-500/10'}`}
                            >
                              {out ? 'Put back' : 'Cut out'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onSeek(v1PickNow.start)}
                              title="Go to the start of this piece"
                              className="h-7 px-2.5 rounded-md text-[12px] text-slate-300 border border-edge hover:bg-white/5"
                            >
                              Go to start
                            </button>
                          </div>
                          <p className="mt-2 text-[11px] leading-snug text-slate-500">
                            MP4 length {formatTimecode(keptSeconds(trimNow) + leadIn).slice(3)} · nothing on the timeline moves: playback jumps over cut-out pieces.
                          </p>
                        </div>
                      );
                    })()}
                    <ShotsCard finder={shotFinder} cuts={trimNow.splits?.length ?? 0} />
                    <MainTransformPanel
                      transform={v1}
                      keys={v1Keys}
                      playhead={clock.currentTime}
                      onChange={(t, keys) => onMainTransformChange?.(t, keys)}
                      onSeek={onSeek}
                      span={v1Pieces(trimNow).find((p) => clock.currentTime >= p.start && clock.currentTime < p.end) ?? null}
                    />
                    </>
                    )}
                  </>
                ) : shown === 'look' && pickedLook ? (
                  <LookInspector
                    tracking={pickedLook.window&&<div><button onClick={()=>{
                      if(gradeTracker.progress!==null){gradeTracker.stop();return}
                      const win=pickedLook.window!
                      gradeTracker.run({url:proxy.url??video.url,start:pickedLook.start,end:pickedLook.end,x:win.x,y:win.y,mode:'spot'},keys=>{
                        const count=Math.min(32,keys.x.length,keys.y.length)
                        const points=Array.from({length:count},(_,i)=>{
                          const j=Math.round(i*(keys.x.length-1)/Math.max(1,count-1))
                          return {t:keys.x[j].t,x:keys.x[j].v,y:keys.y[j].v}
                        })
                        changeLooks(looksRef.current.looks.map(l=>l.id===pickedLook.id&&l.window?{...l,window:{...l.window,points}}:l))
                      })
                    }}>{gradeTracker.progress!==null?'Stop tracking':'Track centre on V1'} · {pickedLook.window.points?.length??0} keys</button>{gradeTracker.note}</div>}
                    look={pickedLook}
                    still={stillNow}
                    playhead={clock.currentTime}
                    length={length}
                    onChange={(next) => changeLooks(looks.map((l) => (l.id === next.id ? next : l)))}
                    onDelete={() => {
                      changeLooks(looks.filter((l) => l.id !== pickedLook.id));
                      setSelectedLookId(null);
                      setFocus(null);
                    }}
                  />
                ) : tabNow === 'mix' ? (
                  <MixPanel clock={clock} mix={mix} onChange={onMixChange} tracks={audioTracks} />
                ) : tabNow === 'captions' ? (
                  <>
                    {/* How every caption is cut sits with how they look (2026-12-19): the Captions panel holds only the captions */}
                    {srtOptions && onSrtOptionsChange && (
                      <div className="shrink-0">
                        <InspectorCard icon={Scissors} title="Cutting" value={`max ${maxCps} c/s`}>
                          <CaptionPresetBar
                            options={srtOptions}
                            hold={holdMode}
                            maxCps={maxCps}
                            edited={captionsEdited}
                            onChange={onSrtOptionsChange}
                            onRecut={onCaptionsReset}
                            flat
                          />
                        </InspectorCard>
                      </div>
                    )}
                    {/* How every caption comes in and goes, Smart Auto and Take turns: once on the Effects page's own Inspector (2026-12-19) */}
                    <div className="shrink-0">
                      <InspectorCard icon={Orbit} title="Animation of every caption" value={captionStyle.smart.on ? 'Smart Auto' : presetById(captionStyle.motion)?.name ?? 'None'} open={motionOpen}>
                        {/* Its parts under one line each, in the column's one scroll (2026-12-20: no scroll inside a scroll) */}
                        <div className="flex flex-col gap-2 [&>*]:shrink-0">
                        <MotionInspector
                          style={captionStyle}
                          onStyleChange={onCaptionStyleChange}
                          target="all"
                          captionCount={cues.length}
                          current={captionStyle.motion}
                          where={`all ${cues.length} captions`}
                          onApply={applyMotionToAll}
                          handPicked={handPicked}
                          onClearHand={() => saveCaptions(captions.map((c) => (c.motion ? { ...c, motion: undefined } : c)))}
                          tune={captionTune(captionStyle)}
                          onTune={(tune) => onCaptionStyleChange(withCaptionTune(captionStyle, tune))}
                          onApplyAll={applyMotionToAll}
                        />
                        </div>
                      </InspectorCard>
                    </div>
                    {/* Ready looks are the Library's Styles page only (2026-12-19): here the fine settings for every caption */}
                    <StylePanel part="settings" style={captionStyle} onChange={onCaptionStyleChange} wordTiming={wordTiming} sample={captionSample} />
                  </>
                ) : (
                  <ProjectPanel
                    length={keptLength}
                    leadIn={leadIn}
                    onLeadInChange={onLeadInChange}
                    trim={trimmed ? trimNow : null}
                    size={outSize}
                    shape={shape}
                    mix={mix}
                    tracks={audioTracks}
                    clips={inserts.length}
                    texts={textsNow.length}
                    captions={cues.length}
                    captionsShown={showCaptions}
                    looks={looks.length}
                    transitions={inserts.filter((c) => (c.dissolve ?? 0) > 0).length}
                    markers={markers}
                    onMarkersChange={onMarkersChange}
                    playhead={clock.currentTime}
                    onSeek={onSeek}
                    onFrame={() => setFrameOpen(true)}
                    onMix={() => setInspectorTab((was) => ({ ...was, project: 'mix' }))}
                  />
                )}
              </div>
              {shown === 'clip' && insertLane.picked && !multiClips && (
                <ClipAttributeBar
                  changed={inspectorChanged}
                  clip={insertLane.picked}
                  copied={copiedAttributes}
                  onCopy={() => insertLane.picked && setCopiedAttributes(copyClipAttributes(insertLane.picked))}
                  onChange={insertLane.updateClip}
                  locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))}
                />
              )}
              {shown === 'text' && pickedText && !screenFind && multi.length <= 1 && (
                <AttributeBar
                  what="text"
                  copyTip="Copy its look and animation: font, size, colours, effect, how it comes in, moves and goes (not its words, place or time)"
                  onCopy={() => {
                    // Everything but what makes it this text: its words, place, time, lane and keyframes.
                    const { id: _id, text: _text, sub: _sub, start: _start, end: _end, x: _x, y: _y, behind: _behind, screen: _screen, copy: _copy, keys: _keys, tracked: _tracked, lottie: _lottie, comp: _comp, words: _words, swaps: _swaps, ...look } = pickedText;
                    setCopiedTextLook(look);
                  }}
                  onPaste={copiedTextLook ? () => onTextsChange(textsRef.current.map((t) => (t.id === pickedText.id ? { ...t, ...copiedTextLook } : t))) : null}
                  onReset={
                    pickedText.animSeconds !== 0.4 || pickedText.outSeconds !== 0.4 || pickedText.loopSpeed !== 1
                      ? () => onTextsChange(textsRef.current.map((t) => (t.id === pickedText.id ? { ...t, animSeconds: 0.4, outSeconds: 0.4, loopSpeed: 1 } : t)))
                      : null
                  }
                  resetTip="Reset all: how long it takes to come in and go, and its loop speed, back to how a text starts"
                  changed={inspectorChanged}
                />
              )}
              {shown === 'caption' && captions[picked] && !screenFind && multi.length <= 1 && (
                <AttributeBar
                  what="caption"
                  copyTip="Copy this caption’s own look and animation (not its words or time)"
                  onCopy={() => setCopiedCaptionLook({ look: captions[picked].look, motion: captions[picked].motion, chunk: captions[picked].chunk })}
                  onPaste={copiedCaptionLook ? () => saveCaptions(captions.map((c, n) => (n === picked ? { ...c, ...copiedCaptionLook } : c))) : null}
                  onReset={
                    captions[picked].look || captions[picked].motion || captions[picked].chunk
                      ? () => saveCaptions(captions.map((c, n) => (n === picked ? { ...c, look: undefined, motion: undefined, chunk: undefined } : c)))
                      : null
                  }
                  resetTip="Reset all: this caption looks and comes in as every caption does again"
                  changed={inspectorChanged}
                />
              )}
              {/* How many settings differ from how they start: each changed row lights, and has its own ↺ */}
              {!(shown === 'clip' && insertLane.picked) && !(shown === 'text' && pickedText) && !(shown === 'caption' && captions[picked]) && inspectorChanged > 0 && (
                <div className="shrink-0 h-6 flex items-center px-3 border-t border-black bg-slate-950/60">
                  <ChangedNote count={inspectorChanged} />
                </div>
              )}
            </aside>
  );
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Video edit"
      data-workspace={workspace} className="ve-pro vs-studio fixed inset-0 z-[45] flex flex-col bg-[#0b0c0d] text-slate-100"
    >
      <PageScrollLock />

      {fusionItem?.comp&&<CompEditor initialMode="Fusion" comp={fusionItem.comp} words={fusionItem.sub} title={fusionItem.sub}
        onChange={comp=>{
         if(draftFusion&&!textsRef.current.some(t=>t.id===fusionItem.id)){
          onTextsChange([...textsRef.current,{...fusionItem,comp}].sort((a,b)=>a.start-b.start))
          setDraftFusion(null);pickTextBar(fusionItem.id)
         }else onTextChange(fusionItem.id,{comp},true)
        }} onClose={()=>{setFusionId(null);setDraftFusion(null)}}/>}
      <header className="vs-header @container">
        <div className="vs-brand"><AudioWaveform/>DHVANI</div>
        <button type="button" title="Undo" onClick={onUndo}><Undo2/></button>
        <button type="button" title="Redo" onClick={onRedo}><Redo2/></button>
        <select className="bg-zinc-900 text-xs" aria-label="External panels" value="" onChange={e=>{
          if(e.target.value==='library'){goLibrary('media');detachedLibrary.toggle()}
          else{showPanel('inspector',true);detachedInspector.toggle()}
        }}><option value="" disabled>Panels</option><option value="library">{detachedLibrary.detached?'Dock':'Detach'} library</option><option value="inspector">{detachedInspector.detached?'Dock':'Detach'} inspector</option></select>
        <select className="bg-zinc-900 text-xs" aria-label="Workspace layouts"  value="" onChange={e=>{
          const [op,id]=e.target.value.split('-'),key='dhvani.layout.'+id
          try{
            if(op==='save'){localStorage.setItem(key,JSON.stringify({panels,pageWidth,inspectorWidth,dual,pageOpen}));setEditNote('Saved layout '+id);return}
            const layout=JSON.parse(localStorage.getItem(key)??'null')
            if(!layout){setEditNote('Save layout '+id+' first');return}
            setPanels(layout.panels);setPageWidth(layout.pageWidth);setInspectorWidth(layout.inspectorWidth);useDual(layout.dual);setPageOpen(layout.pageOpen)
          }catch{setEditNote('Layout storage unavailable')}
        }}><option disabled value="">Layout</option>{[1,2,3].map(id=><optgroup key={id} label={'Layout '+id}><option value={'load-'+id}>Recall {id}</option><option value={'save-'+id}>Save {id}</option></optgroup>)}</select>
        <div className="vs-project"><strong>{projectName}</strong><span>{targetLanguage} dub</span>
        {trimmed && (
          <span className="ml-1 flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-lg border border-amber-400/30 bg-amber-400/10 text-[12px] text-amber-100 whitespace-nowrap">
            <Scissors className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            <span className="font-mono tabular-nums">
              {trimNow.start > 0.001 || trimNow.end < length - 0.001 ? `${formatCaptionTime(trimNow.start)} – ${formatCaptionTime(trimNow.end)}` : 'V1'}
              {trimNow.removed?.length ? ` · ${trimNow.removed.length} cut out` : trimNow.splits?.length ? ` · ${trimNow.splits.length} cut${trimNow.splits.length === 1 ? '' : 's'}` : ''}
            </span>
            <button
              type="button"
              onClick={() => onTrimChange(null)}
              title={trimNow.splits?.length ? 'Keep the whole video again: the ends, and every V1 cut and cut-out piece' : 'Keep the whole video again'}
              aria-label="Keep the whole video"
              className="w-5 h-5 rounded flex items-center justify-center text-amber-200/80 hover:text-white hover:bg-amber-400/20 cursor-default"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        )}
        {trimmed &&
          (() => {
            const { out, cut } = captionsOutsideTrim(heldCues, trimNow);
            if (out === 0 && cut === 0) return null;
            return (
              <span className="flex items-center gap-1.5 text-[11.5px] text-amber-300 whitespace-nowrap" title="Captions outside the kept stretch are left out of the MP4; ones across its edge are cut there.">
                <TriangleAlert className="w-3.5 h-3.5" aria-hidden="true" />
                {out > 0 && `${out} caption${out === 1 ? '' : 's'} left out`}
                {out > 0 && cut > 0 && ' · '}
                {cut > 0 && `${cut} cut at the edge`}
              </span>
            );
          })()}
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2.5">
        <select aria-label="Export CMX edit list" title="CMX 3600 · picture cuts only, before lead-in" className="bg-zinc-900 text-xs" value="" onChange={async e=>{
          const track=+e.target.value
          try{
            const text=pictureEdl(projectName,video.name,trimNow,inserts,track,timecodeFps())
            await saveFileAs(new Blob([text],{type:'text/plain'}), 'V'+track+'.edl',{description:'CMX 3600 picture cuts',mime:'text/plain',extension:'.edl'})
          }catch(err){setEditNote(String(err))}
        }}><option disabled value="">EDL</option>{[...new Set([1,...inserts.map(insertTrack)])].map(n=><option key={n} value={n}>V{n}</option>)}</select>
        <button type="button" title="Project settings"  onClick={()=>{setFocus(null);setMulti([]);showPanel('inspector',true);setInspectorTab(old=>({...old,project:'mp4'}))}}><Settings2/></button>
        <span className="vs-export flex shrink-0 items-center gap-2" ref={exportRef}>{renderExport?.({ trim: trimmed ? trimNow : null, length, insertLimit, videoSize, captions: captionsOff ? [] : heldCues })}</span>
        <span aria-hidden="true" className="w-px h-6 bg-slate-800 mx-0.5" />
            <button
              type="button"
              onClick={onClose}
              title="Close Video edit and go back to the Dub step"
              aria-label="Close"
              className="w-7 h-7 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
            >
              <X className="w-4 h-4" />
            </button>
        </div>
      </header>


      <div className="vs-panels @container">
        {(['media','motion','titles'] as const).map((id,i)=>{
          const Icon=[Folder,Sparkles,Type][i],label=['Media Pool','Effects','Titles'][i]
          const active=panels.library&&panel===id&&pageOpen
          return <button type="button" key={id} title={label} aria-pressed={active} onClick={()=>active?showPanel('library',false):goLibrary(id)}><Icon/>{label}</button>
        })}
        {panelButtons(['captions','screen','suggest'])}
        <div className="flex-1"/>
        {workspace==='Color'&&<button type="button" onClick={()=>{const grade=newLook('grade',clock.currentTime,length);changeLooks([...looks,grade]);pickLook(grade.id);showPanel('inspector',true)}}><Plus/>Grade</button>}
        <button type="button" title="Multicam · switch video angles" aria-pressed={angles} onClick={()=>{setAngles(!angles);if(!angles)goLibrary('media');showProgram()}}><Camera/>Multicam</button>
        <button type="button" aria-pressed={dual&&!angles} title="Dual viewer"  onClick={()=>{setAngles(false);useDual(angles||!dual)}}><Columns2/></button>
        <button type="button" title={proxy.error??'Use a lighter preview copy. Export uses original media.'} disabled={proxy.state==='none'&&proxy.smallAlready!==null} aria-pressed={!!proxy.url} onClick={()=>proxy.state==='making'?proxy.stop():proxy.state==='ready'?proxy.setOn(!proxy.on):proxy.make()}><PanelTop/>{proxy.state==='making'?'Cancel proxy':'Proxy'}</button>
        <button type="button" aria-pressed={workspace==='AI Dub'} onClick={()=>openWorkspace('AI Dub')}><Languages/>AI Dub</button>
        {panelButtons(['mix','inspector'])}
      </div>
      <div ref={outerRef} className="flex-1 min-h-0 flex" onPointerDownCapture={e=>{
        if(!(e.target as Element).closest('.vs-source,[aria-label="Viewer"]')&&dual)showProgram()
      }}>
        {tall.library && detachedLibrary.render(libraryAside)}
        <div ref={bodyRef} className="flex-1 min-w-0 min-h-0 flex flex-col">
          {/* The panels side by side with no line between them (user, 2026-12-18); their edges still drag */}
          <div className="flex-1 min-h-0 flex">
            {/* Effects Library, as Resolve's: the kinds down the left, what the picked one holds beside them; a click on the lit kind folds it to the list */}
            {!tall.library && detachedLibrary.render(libraryAside)}


             {angles&&<Angles items={media} live={clock.getLiveTime} time={clock.currentTime} play={clock.isPlaying} limit={insertLimit} inserts={inserts} tracks={videoTracks} close={()=>setAngles(false)}
              save={cuts=>{onInsertsChange([...inserts,...cuts],insertLimit,undefined,{linked:true});setEditNote(cuts.length+' camera cuts added on V'+insertTrack(cuts[0]))}}/>}
            {dual&&!angles&&<section aria-label="Source monitor"  className="vs-source" data-active={sourceShown} onPointerDownCapture={focusSource}>
              <div className="vs-source-title"><b>Source</b><span>{source?.file.name??video.name}</span>
              {source&&<button type="button" title="Return to original" onClick={()=>setSource(null)}><X/></button>}</div>
              <div className="relative flex-1 min-h-0"><SourceViewer key={sourceId} active={sourceShown&&!fusionItem} named file={source?.file} sourceUrl={programVideo.url}
                marks={sourceMarks[sourceId]??{in:0,out:null}} onMarks={value=>setSourceMarks(m=>({...m,[sourceId]:value}))}
                track={insertLane.picked?insertTrack(insertLane.picked):2} busy={insertLane.status==='Reading video and audio…'}
                onPlace={placeSource}/></div>
            </section>}
            {/* Program: the picture as the MP4 will show it; its controls sit in a bar over it, never on the picture */}
            <section
              aria-label="Program"
              className={`${PANEL} relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden`}
            >
              <div className="order-2 relative flex-1 min-h-0">
              <div
                ref={stageRef}
                className={`absolute inset-0 overflow-hidden bg-[#0b0c0d] fullscreen:bg-black ${view.z !== 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
                onPointerDown={(e) => {
                  // A click on the picture off every text lets go of the picked one (a text or its handles keep the click).
                  if (e.button === 0 && !e.defaultPrevented && shown === 'text' && selectedTextId) unpick();
                  startPan(e);
                }}
                onPointerEnter={() => {
                  overStage.current = true;
                }}
                onPointerLeave={() => {
                  overStage.current = false;
                }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('[role="button"]')) return;
                  setView(FIT);
                }}
              >
                <div className="absolute inset-0" style={{ transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.z})` }}>
                <FramedPicture
                  video={programVideo}
                  clock={clock}
                  frame={frame}
                  videoSize={videoSize}
                  onAspect={setAspect}
                  insert={
                    inserts.length > 0 ? (
                      <VideoInsertPicture
                        clips={poolTools.playback(preview?.inserts ?? inserts)}
                        limit={insertLimit}
                        clock={clock}
                        tracks={videoTracks}
                        picked={focus === 'clip' && insertLane.picked ? { id: insertLane.picked.id, onChange: insertLane.updateClip } : null}
                      />
                    ) : undefined
                  }
                  looks={preview?.look ? [...looks, preview.look] : looks}
                  cutFx={preview?.cutFx ?? cutFx}
                  move={v1}
                  moveKeys={v1Keys}
                  pictureOff={v1Off}
                  compare={compare}
                >
                  <CaptionOverlay
                    captions={pictureCaptions}
                    words={captionSaidWords}
                    style={styleDraft ?? preview?.style ?? captionStyle}
                    clock={clock}
                    aspect={framed ? framed.width / framed.height : aspect}
                    guides={safe}
                    platform={platform}
                    thirds={thirds}
                    texts={(() => {
                      const own = (screen.before ? textsNow.filter((t) => !t.screen) : textsNow).filter((t) => t.id !== preview?.hideText);
                      return preview?.text ? [...own, preview.text] : own;
                    })()}
                    selectedTextId={shown === 'text' ? selectedTextId : null}
                    onTextDrag={onTextDrag}
                    onTextPick={(id) => {
                      setSelectedTextId(id);
                      setFocus('text');
                    }}
                    onTextChange={onTextChange}
                    onCaptionMove={onCaptionMove}
                    zoom={view.z}
                    person={personCut}
                  />
                  {/* An effect pointed at in the Library: the picked text (or a caption's words) doing it, over and over */}
                  {preview?.motionText && <TextMotionCanvas bare item={preview.motionText} playing className="absolute inset-0 w-full h-full pointer-events-none" />}
                  {screenOpen && !framed && !refItem && <ScreenBoxes screen={screen} clock={clock} aspect={videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9} />}
                </FramedPicture>
                </div>
                {/* Before the original's 0, in the lead-in: black, as the MP4 starts */}
                {clock.currentTime < -0.001 && <div aria-hidden="true" className="absolute inset-0 bg-black pointer-events-none" />}
                {/* What the pointer rests on in the Library: shown, not added (a click adds it) */}
                {preview && (
                  <span
                    role="status"
                    className="absolute left-2 top-2 z-20 max-w-[60%] truncate px-1.5 h-5 leading-5 rounded-[2px] border border-white/25 bg-black/60 text-[10px] font-semibold uppercase tracking-[0.06em] text-white pointer-events-none"
                  >
                    Preview · {preview.label}
                  </span>
                )}
                {fullscreen && (
                  <button
                    type="button"
                    title="Exit full screen (Ctrl+F or Esc)"
                    aria-label="Exit full screen"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={() => void toggleFullscreen()}
                    className="absolute top-3 right-3 z-30 w-9 h-9 grid place-items-center rounded-md bg-black/60 text-white hover:bg-slate-800 focus-visible:outline-white"
                  >
                    <Minimize className="w-4 h-4" />
                  </button>
                )}
                {fullscreenError && (
                  <span role="status" className="absolute bottom-2 left-2 rounded bg-slate-900 px-2 py-1 text-xs text-amber-200">
                    Full screen is unavailable in this window.
                  </span>
                )}
                {view.z > 1 && (
                  // Where the zoomed view is on the whole picture; click or drag on it to look elsewhere.
                  <div
                    className="absolute right-2 bottom-2 w-[132px] rounded-md overflow-hidden border border-white/20 bg-black/70 shadow-lg shadow-black/60 cursor-default"
                    style={{ aspectRatio: `${stageRef.current ? stageRef.current.clientWidth / Math.max(1, stageRef.current.clientHeight) : 16 / 9}` }}
                    title="The whole picture: click or drag to look elsewhere"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const box = e.currentTarget.getBoundingClientRect();
                      const go = (cx: number, cy: number) => {
                        const u = (cx - box.left) / box.width;
                        const v = (cy - box.top) / box.height;
                        setView((now) => clampView({ ...now, x: (0.5 - u) * now.z, y: (0.5 - v) * now.z }));
                      };
                      go(e.clientX, e.clientY);
                      const target = e.currentTarget;
                      target.setPointerCapture(e.pointerId);
                      const move = (ev: PointerEvent) => go(ev.clientX, ev.clientY);
                      const up = () => {
                        target.removeEventListener('pointermove', move);
                        target.removeEventListener('pointerup', up);
                      };
                      target.addEventListener('pointermove', move);
                      target.addEventListener('pointerup', up);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    {stillNow && <img src={stillNow} alt="" className="absolute inset-0 w-full h-full object-contain opacity-80" draggable={false} />}
                    <span
                      className="absolute border-2 border-amber-300 rounded-[2px] shadow-[0_0_0_999px_rgba(0,0,0,0.35)]"
                      style={{
                        width: `${100 / view.z}%`,
                        height: `${100 / view.z}%`,
                        left: `${(0.5 - view.x / view.z - 0.5 / view.z) * 100}%`,
                        top: `${(0.5 - view.y / view.z - 0.5 / view.z) * 100}%`,
                      }}
                    />
                  </div>
                )}
              </div>
              {scopesOpen && (
                <ColourScopes
                  video={scopeVideo}
                  looks={looks}
                  time={scopeTime}
                  onClose={() => setScopesOpen(false)}
                />
              )}
              </div>
              <ViewerBar clock={clock} length={length} leadIn={leadIn} trim={trimmed ? trimNow : null} onSeek={onSeek} onTogglePlay={onTogglePlay} />
              <div
                className="vphead order-1 shrink-0 h-7 pl-2.5 pr-1 relative z-20 flex items-center gap-0.5 min-w-0 bg-slate-950/60 border-b border-black text-[11px]"
                onDoubleClick={(e) => e.stopPropagation()}
              >
                {/* Mock D (2026-12-18): every panel's head the same, its name at the left as the Library's and the Inspector's */}
                <span className="vs-timeline-title">Timeline</span>
                {/* What plays, in the middle of the head, as DaVinci's viewer names its timeline (2026-12-18) */}
                <span className="flex-1 min-w-0 px-2 text-center truncate text-[11px] font-semibold text-slate-200">{targetLanguage} dub</span>
                <button
                  ref={frameChipRef}
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={frameOpen}
                  onClick={() => setFrameOpen((v) => !v)}
                  title="Frame: the MP4's shape (9:16, 1:1, 4:5), where the window sits, keyframes"
                  className={`${chip} gap-1 pl-2 pr-1 ${frameOpen || framed ? 'text-white bg-white/10' : ''}`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span className="font-mono">{shape}</span>
                  <ChevronDown className={`w-3 h-3 opacity-70 transition-transform ${frameOpen ? 'rotate-180' : ''}`} />
                </button>
                {view.z !== 1 && (
                  <button type="button" onClick={() => setView(FIT)} title="Back to the whole picture (double-click it, or Shift + Z)" className={`${chip} px-1.5 font-mono tabular-nums text-slate-300`}>
                    {Math.round(view.z * 100)}%
                  </button>
                )}
                <span aria-hidden="true" className="w-px h-4 bg-white/15 mx-0.5" />
                {anyBehind && (
                  <button
                    type="button"
                    aria-pressed={showCut}
                    aria-label="Show the cut-out"
                    onClick={() => setShowCut((v) => !v)}
                    title={showCut ? 'Hide where the person is cut out' : 'Show where the person is cut out for texts on T2'}
                    className={`${chip} w-6 ${showCut ? 'text-violet-100 bg-violet-500/50' : ''}`}
                  >
                    <PersonStanding className="w-3.5 h-3.5" />
                  </button>
                )}
                {/* Mock C: a picture tool shows here only while it is on; each is in ⋯ to turn on */}
                {platform && (
                  <button
                    type="button"
                    aria-pressed
                    onClick={nextPlatform}
                    title={`Safe area: ${SAFE_PLATFORMS.find((p) => p.id === platform)?.label} · click for ${SAFE_PLATFORMS.map((p) => p.label).join(', ')} or Off: where the app's buttons cover the picture (preview only)`}
                    className={`${chip} gap-1 px-1.5`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>{SAFE_PLATFORMS.find((p) => p.id === platform)?.label}</span>
                  </button>
                )}
                {proxy.state !== 'none' && <ProxyChip proxy={proxy} className={chip} />}
                {compare && (
                  <button type="button" aria-pressed onClick={() => setCompare(false)} title="A|B on: the left half as it was, the right half with its look. Click to turn off" className={`${chip} px-1.5 text-[11px] font-bold`}>
                    A|B
                  </button>
                )}
                {scopesOpen && (
                  <button type="button" aria-pressed onClick={() => setScopesOpen(false)} title="Scopes are open: click to close them" aria-label="Scopes" className={`${chip} w-6`}>
                    <Activity className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={showCaptions}
                  onClick={() => setShowCaptions((v) => !v)}
                  title={showCaptions ? 'Hide the captions in the preview (the MP4 is set in Export)' : 'Show the captions in the preview'}
                  className={`${chip} px-1.5 text-[11px] font-bold ${showCaptions ? 'text-white' : 'text-slate-500'}`}
                >
                  CC
                </button>
                <button type="button" title="Full screen (Ctrl+F)" aria-label="Full screen" aria-keyshortcuts="Control+F Meta+F" onClick={() => void toggleFullscreen()} className={`${chip} w-6`}>
                  <Maximize className="w-3.5 h-3.5" />
                </button>
                <div ref={moreRef} className="relative">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                    aria-label="More for the picture"
                    onClick={() => setMoreOpen((v) => !v)}
                    title="More: zoom the picture, snapshot, safe area, thirds grid"
                    className={`${chip} w-6 ${moreOpen || safe || thirds ? 'text-white bg-white/15' : ''}`}
                  >
                    <Ellipsis className="w-3.5 h-3.5" />
                  </button>
                  {moreOpen && (
                    <div role="menu" aria-label="Picture" className="absolute right-0 top-full mt-2 w-60 rounded-xl border border-white/10 bg-[#17181e] p-1 shadow-2xl shadow-black/70 text-[12px]">
                      <div className="h-8 px-2 flex items-center gap-2 text-slate-200 whitespace-nowrap" title="Scroll on the picture to zoom · drag to move it · double-click or Shift + Z to fit">
                        <ZoomIn className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Picture zoom</span>
                        <button type="button" role="menuitem" onClick={() => zoomBy(1 / 1.5)} disabled={view.z <= MIN_ZOOM} aria-label="Zoom out" className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/10 grid place-items-center disabled:opacity-40 cursor-default">
                          <Minus className="w-3 h-3" />
                        </button>
                        <button type="button" role="menuitem" onClick={() => setView(FIT)} disabled={isFit(view)} title="Fit the whole picture" className="w-11 h-6 rounded-md font-mono tabular-nums text-white hover:bg-white/10 disabled:opacity-100 cursor-default">
                          {view.z === 1 ? 'Fit' : `${Math.round(view.z * 100)}%`}
                        </button>
                        <button type="button" role="menuitem" onClick={() => zoomBy(1.5)} disabled={view.z >= MAX_ZOOM} aria-label="Zoom in" className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/10 grid place-items-center disabled:opacity-40 cursor-default">
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <div aria-hidden="true" className="my-1 border-t border-white/10" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void takeSnapshot()}
                        title="Save the video's picture at the playhead as a PNG, with its look, its V1 Transform and through the Frame. Clips on V2 and up, captions and texts are left out."
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Camera className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Snapshot (PNG)</span>
                      </button>
                      {snapNote && <p className={`px-2 pb-1 text-[11px] leading-snug break-words ${snapNote.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{snapNote.text}</p>}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={safe}
                        onClick={() => setSafe((v) => !v)}
                        title="Keep captions inside the inner frame so no screen cuts them"
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <SquareDashed className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Safe area</span>
                        <span className={`w-4 h-4 rounded grid place-items-center border ${safe ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-600'}`}>{safe && <Check className="w-3 h-3" />}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={thirds}
                        onClick={toggleThirds}
                        title="Lines at a third of the way across and down, to place the speaker and texts by"
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Grid3x3 className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Thirds grid</span>
                        <span className={`w-4 h-4 rounded grid place-items-center border ${thirds ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-600'}`}>{thirds && <Check className="w-3 h-3" />}</span>
                      </button>
                      {/* Mock C: what sat in the bar all the time; each shows in the bar again while it is on */}
                      <div aria-hidden="true" className="my-1 border-t border-white/10" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={nextPlatform}
                        title={`Where a phone app's buttons cover the picture (preview only): ${SAFE_PLATFORMS.map((p) => p.label).join(', ')} or Off`}
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">App buttons</span>
                        <span className="text-slate-400">{platform ? SAFE_PLATFORMS.find((p) => p.id === platform)?.label : 'Off'}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={compare}
                        onClick={() => setCompare((v) => !v)}
                        title="A|B: the left half as it was, the right half with its look (preview only)"
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Columns2 className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Compare the look (A|B)</span>
                        <span className={`w-4 h-4 rounded grid place-items-center border ${compare ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-600'}`}>{compare && <Check className="w-3 h-3" />}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={scopesOpen}
                        onClick={() => setScopesOpen((v) => !v)}
                        title="Waveform, vectorscope and histogram of the picture at the playhead, through its look"
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Activity className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Scopes</span>
                        <span className={`w-4 h-4 rounded grid place-items-center border ${scopesOpen ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-600'}`}>{scopesOpen && <Check className="w-3 h-3" />}</span>
                      </button>
                      {proxy.state === 'none' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                            proxy.make();
                          }}
                          disabled={proxy.smallAlready !== null}
                          title={
                            proxy.error
                              ? `The proxy could not be made: ${proxy.error} · click to try again`
                              : proxy.smallAlready !== null
                                ? `This video is ${proxy.smallAlready}p: light enough to edit as it is`
                                : 'A light copy to edit with, so a big video plays and scrubs smoothly. Exports still use the original.'
                          }
                          className={`w-full h-8 px-2 rounded-md flex items-center gap-2 text-left hover:bg-white/5 disabled:opacity-40 disabled:hover:bg-transparent cursor-default ${proxy.error ? 'text-rose-200' : 'text-slate-200'}`}
                        >
                          <Film className="w-3.5 h-3.5 text-slate-400" />
                          <span className="flex-1">Make a proxy</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {screenOpen && refItem && !sourceShown && (
                <div className="absolute inset-0 z-[24]">
                  <ReferenceViewer url={refUrl} name={refItem.file.name} screen={refScreen} aspect={refItem.width && refItem.height ? refItem.width / refItem.height : 16 / 9} seekRef={refSeek} />
                </div>
              )}
              {!dual && sourceShown && source && (
                <div className="absolute inset-0 z-[25]">
                  <SourceViewer
                    file={source.file}
                    marks={sourceMarks[source.id] ?? { in: 0, out: null }}
                    onMarks={(marks) => setSourceMarks((all) => ({ ...all, [source.id]: marks }))}
                    track={insertLane.picked ? insertTrack(insertLane.picked) : 2}
                    busy={insertLane.status === 'Reading video and audio…'}
                    onPlace={(mode, from, to) => void insertLane.placeFromSource(source.file, from, to, mode)}
                  />
                </div>
              )}
              {!dual && source && (
                // Source | Program, as Resolve's single viewer: Q flips between them.
                <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-0.5 p-1 rounded-lg bg-black/70 backdrop-blur-sm border border-white/10 text-[11px]" role="group" aria-label="Viewer">
                  {(['source', 'program'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={viewer === v}
                      onClick={() => setViewer(v)}
                      title={v === 'source' ? `Source: ${source.file.name} from the Media bin, to mark In and Out (Q)` : 'Program: the video as the MP4 will show it (Q)'}
                      className={`h-6 px-2.5 rounded-md cursor-default ${viewer === v ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      {v === 'source' ? 'Source' : 'Program'}
                    </button>
                  ))}
                  <button type="button" onClick={() => { setSource(null); setViewer('program'); }} aria-label="Close the Source viewer" title="Close the Source viewer" className="h-6 w-6 rounded-md grid place-items-center text-slate-400 hover:text-white cursor-default">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
              {frameOpen && !sourceShown && (
                // The Frame, dropped down from the shape chip over the picture; it scrolls when the picture is short.
                <div
                  ref={framePopRef}
                  role="dialog"
                  aria-label="Frame"
                  className="absolute top-11 right-2.5 z-30 w-[400px] max-w-[calc(100%-1.25rem)] max-h-[calc(100%-3.5rem)] overflow-y-auto custom-scrollbar rounded-xl border border-white/10 bg-[#14151a]/95 backdrop-blur-md shadow-2xl shadow-black/70"
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <FramePanel frame={frame} onChange={onFrameChange} videoSize={videoSize} playhead={clock.currentTime} total={total} still={stillNow} onSeek={onSeek} follow={reframer} />
                </div>
              )}
            </section>

            {/* Inspector: what was picked last (a video clip, a text, a caption); with nothing picked, the project and what the MP4 will have */}
            {!tall.inspector && detachedInspector.render(inspectorAside)}
          </div>

          {/* The border between the top and the timeline: drag it to give either more room */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Timeline height"
            title="Drag to make the timeline taller or shorter · double-click to fit it to its tracks"
            onPointerDown={startSplitDrag}
            onDoubleClick={fitTimelineToTracks}
            className="relative h-[4px] shrink-0 cursor-row-resize bg-[#0b0c0d] focus:outline-none"
          >
            {/* As DaVinci's (user, 2026-12-18): a narrow dark gap between the two panels, the window's own black, no grip and no blue under the pointer; an unseen strip either side makes it easy to catch */}
            <span aria-hidden="true" className="absolute inset-x-0 -top-1 -bottom-1 z-10" />
          </div>

          {/* The timeline: the video, the captions and the dub's lanes; it scrolls inside, the window never does */}
          {/* As tall as its tracks until the border is dragged; then exactly the dragged height */}
          {/* Mock A (2026-12-17): the Mix meters stand right of it, outside its scroll */}
          <section
            ref={timelineBoxRef}
            aria-label="Timeline"
            className={`${PANEL} flex shrink-0 min-h-0`}
            style={timelineDragged ? { height: timelineHeight } : { maxHeight: timelineHeight }}
          >
            <div className="flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden custom-scrollbar">
            <div role="status" className={editNote || insertLane.status ? 'shrink-0 pb-2 text-xs text-violet-200' : 'sr-only'}>{editNote || insertLane.status}</div>
            {nestedClips.length>0&&<CompoundTimeline key={openCompound} clips={nestedClips} all={inserts} time={clock.currentTime} limit={insertLimit} tracks={videoTracks} selected={insertLane.picked}
              pick={id=>{setMulti([]);insertLane.pick(id)}} seek={onSeek} close={()=>{setOpenCompound(null);setMulti(nestedClips.map(x=>'c:'+x.id))}}
              split={()=>insertLane.splitPicked()} change={next=>onInsertsChange(next,insertLimit,undefined,{linked:true})}/>}
            {renderTimeline(
              [...insertLane.lanes, ...lanes]
                .map((lane, n) => ({ lane, n }))
                .sort((a, b) => (KIND_RANK[a.lane.kind ?? ''] ?? 3) - (KIND_RANK[b.lane.kind ?? ''] ?? 3) || a.n - b.n)
                .map(({ lane }) => lane),
              insertLane.importFiles,
              <>
                {/* Select (A) and Blade (B), for every track, as Resolve's edit tools */}
                <span role="group" aria-label="Edit tool" className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-pressed={!blade}
                    onClick={() => setBlade(false)}
                    title="Select (A): pick, move and trim"
                    aria-label="Select"
                    className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${!blade ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                  >
                    <MousePointer2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-pressed={blade}
                    onClick={() => setBlade(!blade)}
                    title="Blade (B): a click cuts a clip, a line of the dub or a caption there · Esc or A ends it"
                    aria-label="Blade"
                    className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${blade ? 'text-rose-300' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                  >
                    <Slice className="w-3.5 h-3.5" />
                  </button>
                </span>
                {onCaptionsLinkedChange && (
                  <button
                    type="button"
                    aria-pressed={captionsLinked}
                    onClick={() => onCaptionsLinkedChange(!captionsLinked)}
                    title={
                      captionsLinked
                        ? 'Link (Ctrl + Shift + L): on. Moving a caption moves the dub under it, and moving the dub moves its captions. Click to move each on its own.'
                        : 'Link (Ctrl + Shift + L): off. The dub and its captions move on their own; a caption moved off its voice shows by how much. Click to move them together again.'
                    }
                    aria-label="Link"
                    className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${captionsLinked ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                  >
                    {captionsLinked ? <Link2 className="w-3.5 h-3.5" /> : <Unlink2 className="w-3.5 h-3.5" />}
                  </button>
                )}
                {insertLane.tools}
              </>,
              undefined, // No transport row: Space plays, [ ] set the speed, the corner shows where and how fast
              { value: trackView, onChange: pickTrackView },
              { blade, setBlade, onPicked: onDubPicked, actions: dubActions,
                mediaFile: (id) => media.find((item) => item.id === id)?.file ??
                  inserts.find((clip) => 'on:' + mediaKey(clip.file) === id)?.file,
                corner: { length: total, rate: playbackRate, back: shuttleShown?.dir === -1 ? shuttleShown.speed : 0 }, onMarquee: (keys, additive) => groupApi.current.marquee(keys, additive),
                wholePicked,
                cutStart: {
                  at: () => clampTrim(trim, length).start,
                  most: () => Math.max(0, clampTrim(trim, length).end - MIN_TRIM_SECONDS),
                  preview: (start) => setTrimDraft(start === null ? null : clampTrim({ ...clampTrim(trim, length), start }, length)),
                  commit: (lead, start) => {
                    const kept = clampTrim({ ...clampTrim(trim, length), start }, length);
                    onLeadInChange?.(lead, isTrimmed(kept, length) ? kept : null);
                  },
                },
              },
              (id, time) => {
                if (id.startsWith('lib:')) return dropCard(id.slice(4), time);
                const make = titleMaker(id);
                if (make) addTitle((_, all, shape) => make(time, all, shape));
              }
            )}
            {insertLane.contextMenu}
            {dragHint && (
              <span
                role="status"
                className={`fixed z-[90] pointer-events-none px-1.5 h-5 leading-5 rounded-[2px] border text-[11px] whitespace-nowrap ${dragHint.ok ? 'border-indigo-400/60 bg-[#0b0b0d] text-indigo-100' : 'border-slate-600 bg-[#0b0b0d] text-slate-400'}`}
                style={{ left: dragHint.x + 14, top: dragHint.y - 26 }}
              >
                {dragHint.label}
              </span>
            )}
            {cardMenu && (() => {
              const { kind, id, el } = cardMenu;
              const markKind = (['title', 'motion', 'style', 'transition', 'look'] as const).find((k) => k === kind) ?? null;
              const fav = markKind ? marks.isFavourite(markKind, id) : false;
              const target = shown === 'text' && pickedText ? `“${(pickedText.text || 'Empty').replace(/\n/g, ' / ')}”` : shown === 'caption' && picked >= 0 ? `caption ${picked + 1}` : null;
              const add: MenuItem =
                kind === 'motion'
                  ? { label: target ? `Add to ${target}` : `Add to all ${cues.length} captions`, icon: Plus, on: () => el.click() }
                  : kind === 'style'
                    ? { label: shown === 'caption' && picked >= 0 ? `Use on caption ${picked + 1}` : 'Use on every caption', icon: Plus, on: () => el.click() }
                    : kind === 'transition'
                      ? { label: 'Add on the cut at the playhead', icon: Plus, on: () => el.click() }
                      : kind === 'cutfx'
                        ? { label: 'Add on the V1 cut at the playhead', icon: Plus, on: () => el.click() }
                        : { label: 'Add at the playhead', icon: Plus, on: () => el.click() };
              const more: MenuItem[] = [
                ...(kind === 'motion' && target ? [{ label: `Add to all ${cues.length} captions`, icon: Subtitles, on: () => applyMotionToAll(id), disabled: cues.length === 0 }] : []),
                ...(kind === 'cutfx' ? [{ label: 'Add on every V1 cut', icon: Scissors, on: () => el.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })) }] : []),
              ];
              const groups: MenuItem[][] = [[add, ...more], ...(markKind ? [[{ label: fav ? 'Take out of Favourites' : 'Add to Favourites', icon: Star, on: () => marks.toggleFavourite(markKind, id), checked: fav }]] : [])];
              return <PopupMenu x={cardMenu.x} y={cardMenu.y} title={el.title.split('\n')[0] || 'Card'} label="Library card: menu" groups={groups} onClose={() => setCardMenu(null)} />;
            })()}
            {laneMenu && (() => {
              const built = laneMenuOf(laneMenu);
              return built ? <PopupMenu x={laneMenu.x} y={laneMenu.y} title={built.title} label={`${built.title}: menu`} groups={built.groups} onClose={() => setLaneMenu(null)} /> : null;
            })()}
            {v1KeyMenu && hasKeys(v1Keys) && (
              <KeyEaseMenu
                at={v1KeyMenu}
                current={easeAt(v1Keys, v1KeyMenu.t)}
                title="V1 here: to the next keyframe"
                onClose={() => setV1KeyMenu(null)}
                onPick={(e) => onMainTransformChange?.(v1, withEase(v1Keys, v1KeyMenu.t, e))}
              />
            )}
            </div>
            {panels.mix && <StudioMixer monitor={monitor} mix={mix} setMix={onMixChange}><MixMeters source={trackPeaks?.source} synth={trackPeaks?.synth} isPlaying={clock.isPlaying} /></StudioMixer>}
          </section>
        </div>
        {tall.inspector && detachedInspector.render(inspectorAside)}
      </div>
      <StudioBar active={workspace} open={openWorkspace}/>
      <StatusBar
        name={projectName}
        language={targetLanguage}
        size={outSize}
        keptLength={trimmed ? keptLength + leadIn : null}
        snap={snap}
        saveState={saveState}
        fast={fast}
        maxCps={maxCps}
        onFast={() => {
          showPanel('captions', true);
          setOnlyFast(true);
        }}
      />
    </div>,
    document.getElementById('root') ?? document.body
  );
};

/** With nothing picked: what the MP4 will be, and what goes into it. */
/** The picked clip's actions over the Clip inspector: what its right-click menu has, and how long it is. */
const ClipActions: React.FC<{
  clip: VideoInsert;
  seconds: number;
  locked: boolean;
  onDuplicate: () => void;
  onDetach: () => void;
  onReplace: () => void;
  onDelete: () => void;
}> = ({ clip, seconds, locked, onDuplicate, onDetach, onReplace, onDelete }) => {
  const button = 'w-8 h-8 shrink-0 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent flex items-center justify-center cursor-default';
  return (
    <div className="flex items-center gap-0.5 -mt-1 rounded-xl border border-edge bg-[#0f1013] px-1 py-0.5">
      <button type="button" onClick={onDuplicate} title="Duplicate: a copy just after it, with its sound" aria-label="Duplicate" className={button}>
        <Copy className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={onDetach}
        disabled={locked || clip.freeze}
        aria-pressed={Boolean(clip.detached)}
        title={clip.detached ? 'Link sound: its own sound moves, trims and cuts with it again' : 'Detach sound: its own sound stays where it is, even when the clip moves or goes'}
        aria-label={clip.detached ? 'Link sound' : 'Detach sound'}
        className={button}
      >
        {clip.detached ? <Link2 className="w-4 h-4" /> : <Unlink2 className="w-4 h-4" />}
      </button>
      <button type="button" onClick={onReplace} disabled={locked} title="Replace: another file plays in its place, keeping its length, look and fades" aria-label="Replace" className={button}>
        <FileVideo className="w-4 h-4" />
      </button>
      <button type="button" onClick={onDelete} disabled={locked} title="Delete (Del · Shift + Del closes the gap)" aria-label="Delete" className={`${button} hover:text-rose-300 hover:bg-rose-500/10`}>
        <Trash2 className="w-4 h-4" />
      </button>
      <span className="flex-1" />
      <span className="pr-2 text-[11px] text-slate-500 tabular-nums" title="How long the picked clip plays on the timeline">
        Selected: <span className="text-slate-200">{seconds.toFixed(2)} s</span>
      </span>
    </div>
  );
};

/** Mock A (2026-12-17): the foot of Video edit, as Resolve's: what the timeline is, and whether the dub is saved. */
const StatusBar: React.FC<{
  name: string;
  language: string;
  size: { width: number; height: number } | null;
  /** The MP4's length when In/Out or V1 cuts leave some out. */
  keptLength: number | null;
  snap: boolean;
  saveState?: 'saved' | 'saving' | 'error';
  /** Captions read faster than the limit (Mock C: here, not over the caption list); a click opens Captions. */
  fast: number;
  maxCps: number;
  onFast: () => void;
}> = ({ name, language, size, keptLength, snap, saveState, fast, maxCps, onFast }) => {
  const fps = useTimecodeFps();
  return (
    <footer className="h-[24px] shrink-0 flex items-center gap-4 px-3 bg-slate-950 border-t border-black text-[10.5px] text-slate-500 whitespace-nowrap overflow-hidden">
      <span className="truncate min-w-0 text-slate-400">
        {name} <span className="text-slate-600">·</span> {language} dub
      </span>
      <span className="font-mono tabular-nums">
        {size ? `${size.width}×${size.height}` : '—'} · {fpsLabel(fps)} fps
      </span>
      {keptLength !== null && (
        <span className="font-mono tabular-nums" title="How long the MP4 is, with In/Out and V1's cut-out pieces left out">
          MP4 {formatTimecode(keptLength)}
        </span>
      )}
      <span className="flex-1" />
      {fast > 0 && (
        <button type="button" onClick={onFast} title={`Captions with more than ${maxCps} characters a second are hard to read · click to see them`} className="text-amber-300 hover:text-amber-200 cursor-default">
          {fast} too fast
        </button>
      )}
      <span className={snap ? 'text-slate-400' : 'text-slate-600'} title="Snap (N)">
        Snap {snap ? 'on' : 'off'}
      </span>
      <span aria-live="polite" className={`flex items-center gap-1 ${saveState === 'error' ? 'text-rose-300' : saveState === 'saving' ? 'text-slate-400' : 'text-emerald-300/90'}`}>
        {saveState === 'saving' ? <Loader2 className="w-3 h-3 animate-spin" /> : saveState === 'error' ? <TriangleAlert className="w-3 h-3" /> : <Check className="w-3 h-3" />}
        {saveState === 'saving' ? 'Saving the dub…' : saveState === 'error' ? 'The dub did not save' : 'Saved'}
      </span>
    </footer>
  );
};

/**
 * Mock A (2026-12-17): the bar under the picture, as Resolve's viewer. The
 * playhead's timecode (click it to type a time), a scrub line over the whole
 * timeline with the MP4's In–Out lit and V1's cut-out pieces struck, and the
 * length; under it (Mock C, 2026-12-18) start, play and end in the middle, as DaVinci's.
 */
const ViewerBar: React.FC<{ clock: ReviewClock; length: number; leadIn: number; trim: VideoTrim | null; onSeek: (t: number) => void; onTogglePlay: () => void }> = ({ clock, length, leadIn, trim, onSeek, onTogglePlay }) => {
  const head = useRef<HTMLSpanElement>(null);
  const from = -leadIn;
  const span = Math.max(0.001, length + leadIn);
  const at = (t: number) => Math.min(1, Math.max(0, (t - from) / span)) * 100;
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    if (head.current) head.current.style.left = `${at(t)}%`;
  });
  const timeAt = (el: HTMLElement, x: number) => {
    const box = el.getBoundingClientRect();
    return from + Math.min(1, Math.max(0, (x - box.left) / Math.max(1, box.width))) * span;
  };
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    onSeek(timeAt(el, e.clientX));
    const move = (ev: PointerEvent) => onSeek(timeAt(el, ev.clientX));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const ends = trim && (trim.start > 0.001 || trim.end < length - 0.001) ? trim : null;
  const cutOut = trim ? v1Pieces(trim).filter((p) => p.removed) : [];
  const band = (a: number, b: number) => ({ left: `${at(a)}%`, width: `${Math.max(0, at(b) - at(a))}%` });
  return (
    <div className="@container order-3 shrink-0 flex flex-col px-3 pb-1 bg-slate-950/60 border-t border-black text-[11px] text-slate-500" onDoubleClick={(e) => e.stopPropagation()}>
      <div role="presentation" title="Click or drag to move the playhead" className="relative h-5 cursor-default touch-none" onPointerDown={scrub}>
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-slate-700" />
        {ends && (
          <span aria-hidden="true" title="In – Out: what the MP4 keeps" className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-indigo-500/35 border-x-2 border-indigo-300" style={band(ends.start, ends.end)} />
        )}
        {cutOut.map((p) => (
          <span key={p.start} aria-hidden="true" title="Cut out of the MP4" className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-[repeating-linear-gradient(135deg,#5a5d66_0_2px,transparent_2px_5px)]" style={band(p.start, p.end)} />
        ))}
        <span ref={head} aria-hidden="true" className="absolute top-0.5 bottom-0.5 w-[2px] -ml-px rounded-full pointer-events-none" style={{ backgroundColor: PLAYHEAD_RED }} />
      </div>
      {/* Mock C: the play buttons in the middle under the picture, as DaVinci's viewer */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 h-[30px]">
        <TimecodeField time={clock.currentTime} isPlaying={clock.isPlaying} getLiveTime={clock.getLiveTime} offset={leadIn} onSeek={onSeek} className="justify-self-start text-[15px] text-white" />
        <span role="group" aria-label="Play" className="flex items-center gap-1 text-slate-300">
          <button type="button" onClick={() => onSeek(-leadIn)} title="Go to the start (Home)" aria-label="Go to the start" className="w-[26px] h-[26px] rounded-md grid place-items-center hover:text-white hover:bg-slate-800 cursor-default">
            <SkipBack className="w-4 h-4" />
          </button>
          <button type="button" onClick={onTogglePlay} title={clock.isPlaying ? 'Pause (Space)' : 'Play (Space)'} aria-label={clock.isPlaying ? 'Pause' : 'Play'} className="w-8 h-[26px] rounded-md grid place-items-center text-white hover:bg-slate-800 cursor-default">
            {clock.isPlaying ? <Pause className="w-[18px] h-[18px]" fill="currentColor" /> : <Play className="w-[18px] h-[18px]" fill="currentColor" />}
          </button>
          <button type="button" onClick={() => onSeek(length)} title="Go to the end (End)" aria-label="Go to the end" className="w-[26px] h-[26px] rounded-md grid place-items-center hover:text-white hover:bg-slate-800 cursor-default">
            <SkipForward className="w-4 h-4" />
          </button>
        </span>
        <span className="justify-self-end flex items-center gap-3 whitespace-nowrap">
          {ends && (
            <span className="hidden @[46rem]:inline font-mono tabular-nums">
              In <span className="text-slate-300">{formatTimecode(ends.start + leadIn)}</span> · Out <span className="text-slate-300">{formatTimecode(ends.end + leadIn)}</span>
            </span>
          )}
          <span className="font-mono tabular-nums text-[13px] text-slate-400" title="The timeline's length">{formatTimecode(length + leadIn)}</span>
        </span>
      </div>
    </div>
  );
};

const ProjectPanel: React.FC<{
  length: number;
  leadIn: number;
  onLeadInChange?: (seconds: number) => void;
  trim: VideoTrim | null;
  size: { width: number; height: number } | null;
  shape: string;
  mix: VideoMix;
  tracks: { name: string; gainDb: number; color: string }[];
  clips: number;
  texts: number;
  captions: number;
  captionsShown: boolean;
  looks: number;
  transitions: number;
  markers: TimelineNote[];
  onMarkersChange?: (markers: TimelineNote[]) => void;
  playhead: number;
  onSeek: (t: number) => void;
  onFrame: () => void;
  onMix: () => void;
}> = ({ length, leadIn, onLeadInChange, trim, size, shape, mix, tracks, clips, texts, captions, captionsShown, looks, transitions, markers, onMarkersChange, playhead, onSeek, onFrame, onMix }) => {
  const music = mix.tracks && tracks.length > 0;
  const parts: { label: string; color: string; on: boolean; hint: string }[] = [
    { label: 'Dubbed voice', color: '#8b5cf6', on: true, hint: 'Always in' },
    { label: tracks.length ? `Music and sounds · ${tracks.length}` : 'Music and sounds', color: '#38bdf8', on: music, hint: tracks.length ? (mix.tracks ? 'In: set in Mix' : 'Off in Mix') : 'No tracks yet: drop a sound file on the timeline' },
    { label: "The video's own sound", color: '#4ade80', on: mix.original, hint: mix.original ? `In at ${mix.originalDb.toFixed(1)} dB: set in Mix` : 'Off in Mix' },
    { label: clips ? `Video clips · ${clips}` : 'Video clips', color: '#c084fc', on: clips > 0, hint: clips ? `On V2 and up${transitions ? ` · ${transitions} transition${transitions > 1 ? 's' : ''}` : ''}` : 'None yet: drag one from Media' },
    { label: looks ? `Looks · ${looks}` : 'Looks', color: '#fb923c', on: looks > 0, hint: looks ? 'Colour over the picture: on the Look lane' : 'None yet: add one on Filters' },
    { label: texts ? `Texts · ${texts}` : 'Texts', color: '#e879f9', on: texts > 0, hint: texts ? 'Over the picture' : 'None yet: add one on Text or Titles' },
    { label: captions ? `Captions · ${captions}` : 'Captions', color: '#f59e0b', on: captions > 0, hint: 'Burned in or not is set in Export' },
  ];
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-baseline gap-3 text-[12px]">
      <span className="w-16 shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 text-slate-100">{value}</span>
    </div>
  );
  return (
    <>
      {/* Mock C (2026-12-18): names and values only; how-to sentences are on hover */}
      <div className="rounded-md border border-edge p-3 flex flex-col gap-2.5 bg-[#0f1013]" title="Export it from the top right: an MP4, or a DaVinci timeline">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-slate-100">The MP4</div>
        {row(
          'Length',
          <>
            <span className="font-mono tabular-nums">{formatClock(length + leadIn)}</span>
            {trim && (
              <span className="text-slate-500 font-mono tabular-nums">
                {' '}
                · {formatCaptionTime(trim.start)} → {formatCaptionTime(trim.end)}
              </span>
            )}
          </>
        )}
        {onLeadInChange &&
          row(
            'Lead-in',
            <span className="flex items-center gap-2" title="Black and silence before the video starts. Ctrl + A, then drag anything on the timeline, sets it too.">
              <input
                key={leadIn}
                type="number"
                min={0}
                step={0.5}
                defaultValue={Number(leadIn.toFixed(2))}
                aria-label="Lead-in in seconds"
                onBlur={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (isFinite(v) && Math.abs(Math.max(0, v) - leadIn) > 1e-6) onLeadInChange(Math.max(0, Math.round(v * 25) / 25));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="w-16 h-6 px-1.5 rounded-md bg-slate-950/60 border border-edge font-mono tabular-nums text-[12px] text-slate-100 focus:outline-none focus:border-violet-400"
              />
              <span className="text-slate-500">s</span>
            </span>
          )}
        {row(
          'Picture',
          <span className="flex items-center gap-2">
            <span className="font-mono tabular-nums">
              {shape}
              {size ? ` · ${size.width} × ${size.height}` : ''}
            </span>
            <button type="button" onClick={onFrame} title="Frame: the MP4's shape and where its window sits" className="h-6 px-2 rounded-md bg-white/5 hover:bg-white/10 text-[11px] text-violet-200 flex items-center gap-1 cursor-default">
              <Crop className="w-3 h-3" /> Frame
            </button>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 px-0.5 pt-1">
        <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">What goes in</span>
        <span className="flex-1" />
        <button type="button" onClick={onMix} title="Mix: the music, the video's own sound and the dip under the dub" className="h-6 px-2 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1 cursor-default">
          <SlidersHorizontal className="w-3 h-3" /> Mix
        </button>
      </div>
      <ul className="rounded-xl border border-edge bg-[#0f1013] overflow-hidden">
        {parts.map((p, n) => (
          <li key={p.label} title={p.hint} className={`flex items-center gap-2.5 px-3 h-8 text-[12px] ${n ? 'border-t border-edge' : ''}`}>
            <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ backgroundColor: p.on ? p.color : '#3a3b46' }} />
            <span className={`flex-1 min-w-0 truncate ${p.on ? 'text-slate-200' : 'text-slate-500'}`}>{p.label}</span>
          </li>
        ))}
      </ul>
      {!captionsShown && captions > 0 && <p className="px-1 text-[11px] text-slate-500">The captions are hidden in the preview only (CC on the picture).</p>}
      <div className="flex items-center gap-1.5 px-0.5 pt-1">
        <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold" title="Shift + M on the timeline marks the playhead, as in DaVinci: double-click a marker there for its name, notes, colour and duration; Shift + ↑ ↓ go from one to the next. Nothing renders or exports them.">Markers{markers.length ? ` · ${markers.length}` : ''}</span>
        <span className="flex-1" />
        {onMarkersChange && (
          <button
            type="button"
            onClick={() => onMarkersChange(sortMarkers([...markers, newMarker(playhead)]))}
            disabled={markers.some((m) => Math.abs(m.time - playhead) < 0.05)}
            title="Add a marker at the playhead (Shift + M on the timeline)"
            className="h-6 px-2 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1 cursor-default"
          >
            <Plus className="w-3 h-3" /> At playhead
          </button>
        )}
      </div>
      {markers.length > 0 && (
        <ul className="rounded-xl border border-edge bg-[#0f1013] overflow-hidden">
          {markers.map((m, n) => (
            <li key={m.id} className={`group flex items-center gap-2 px-2 h-9 text-[12px] ${n ? 'border-t border-edge' : ''}`}>
              <span aria-hidden="true" title={m.color ?? 'Blue'} className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: markerHue(m) }} />
              <button type="button" onClick={() => onSeek(m.time)} title={`Go to ${markerName(m, markers)}`} className="font-mono tabular-nums text-slate-400 hover:text-white cursor-default">
                {formatCaptionTime(m.time)}
              </button>
              {m.name && <span className="max-w-[6rem] truncate text-slate-300 font-medium">{m.name}</span>}
              <input
                key={m.note}
                defaultValue={m.note}
                placeholder="Note"
                aria-label={`Marker at ${formatCaptionTime(m.time)}: note`}
                readOnly={!onMarkersChange}
                onBlur={(e) => {
                  const note = e.currentTarget.value.trim();
                  if (note !== m.note) onMarkersChange?.(markers.map((o) => (o.id === m.id ? { ...o, note } : o)));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="flex-1 min-w-0 h-7 px-1.5 rounded-md bg-transparent text-slate-200 placeholder:text-slate-600 hover:bg-white/5 focus:bg-white/5 focus:outline-none"
              />
              {onMarkersChange && (
                <button
                  type="button"
                  onClick={() => onMarkersChange(markers.filter((o) => o.id !== m.id))}
                  aria-label={`Remove the marker at ${formatCaptionTime(m.time)}`}
                  title="Remove this marker"
                  className="w-6 h-6 shrink-0 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 opacity-0 group-hover:opacity-100 focus:opacity-100 flex items-center justify-center cursor-default"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

/** One frame at 25 fps: how far a nudge moves a caption's edge. */
const FRAME_SECONDS = 0.04;

/** A panel's look: a soft top light, a hairline border, rounded. */
/** Mock A (2026-12-17): flat panels edge to edge, as Resolve's Edit page; the 1 px dark line between them is the gap. */
const PANEL = 'bg-slate-900';
/** The Library's list of kinds folded into a dropdown by hand. */
const SUB_FOLD_KEY = 'dhvani.videoEdit.kindsFolded';

/** A picture's shape as people say it: 16:9, 9:16, 1:1, 4:5, or its own numbers. */
const ratioLabel = (width: number, height: number) => {
  const r = width / height;
  const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 5, '4:5'], [4 / 3, '4:3'], [21 / 9, '21:9']];
  const near = known.find(([k]) => Math.abs(k - r) < 0.03);
  return near ? near[1] : `${r.toFixed(2)}:1`;
};

/**
 * The caption picked (or being said), laid out as the Inspector's other tabs:
 * its words, typed phonetically (Roman letters become the dub's script as each
 * word ends; Ctrl + G turns it off), its edges a frame at a time, the word
 * highlight, and Merge next / Delete.
 */
const CaptionCard: React.FC<{
  cue: EditedSubtitle;
  index: number;
  count: number;
  words: SaidWord[];
  maxCps: number;
  /** Where the next caption starts (or the end): Stretch never runs into it. */
  roomUntil: number;
  /** A new end for the caption, so it reads slowly enough. */
  onStretch: (end: number) => void;
  hasNext: boolean;
  highlight: boolean;
  language: string;
  onHighlight: (on: boolean) => void;
  onText: (text: string) => void;
  onNudge: (edge: 'start' | 'end', frames: number) => void;
  onMerge: () => void;
  /** Cuts it in two: at the playhead when it is over the caption, else in the middle. */
  onSplit: () => void;
  onDelete: () => void;
  onGoTo: (time: number) => void;
}> = ({ cue, maxCps, roomUntil, onStretch, hasNext, highlight, language, onHighlight, onText, onNudge, onMerge, onSplit, onDelete, onGoTo }) => {
  /** What is typed and not saved yet; saved on Enter or leaving the box. */
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? cue.text;
  const area = useRef<HTMLTextAreaElement>(null);
  const save = (value = text) => {
    if (value !== cue.text) onText(value);
    setDraft(null);
  };
  // The box grows with its lines, wrapped ones too.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);
  const length = cue.end - cue.start;
  // Measured as the Captions list measures it, so both say the same.
  const stats = subtitleStats({ ...cue, text }, { maxChars: Infinity, maxLines: Infinity, maxCps });
  const cps = length > 0 ? stats.cps : 0;
  const fastNow = stats.overCps;
  /** As long as the words need at the limit, never past the next caption; whole frames. */
  const stretchTo = Math.min(roomUntil, Math.ceil((cue.start + (cps * length) / Math.max(1, maxCps)) / FRAME_SECONDS - 1e-6) * FRAME_SECONDS);
  const canStretch = fastNow && stretchTo > cue.end + FRAME_SECONDS / 2;
  // The meter runs to one and a half times the limit; the line marks the limit.
  const meterTop = maxCps * 1.5;
  const edgeRow = (edge: 'start' | 'end') => {
    const name = edge === 'start' ? 'Start' : 'End';
    const at = edge === 'start' ? cue.start : cue.end;
    const step = 'w-6 h-6 shrink-0 rounded-md bg-[#1d1f24] border border-[#2a2c32] text-slate-300 hover:text-white hover:border-slate-500 grid place-items-center cursor-default';
    return (
      <div className="flex items-center gap-2 text-[12px]">
        <span className="w-8 shrink-0 text-slate-400">{edge === 'start' ? 'In' : 'Out'}</span>
        <button type="button" onClick={() => onNudge(edge, -1)} title={`${name} one frame earlier`} aria-label={`${name} one frame earlier`} className={step}>
          <Minus className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => onGoTo(at)}
          title={`Go to the caption's ${edge === 'start' ? 'start' : 'end'}`}
          className="flex-1 min-w-0 h-6 rounded-md text-center font-mono text-[12.5px] tabular-nums text-slate-100 hover:bg-white/5 cursor-default"
        >
          {formatTimecode(at).slice(3)}
        </button>
        <button type="button" onClick={() => onNudge(edge, 1)} title={`${name} one frame later`} aria-label={`${name} one frame later`} className={step}>
          <Plus className="w-3 h-3" />
        </button>
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-2.5">
        <PhoneticTextarea
          ref={area}
          aria-label="Caption text"
          lang={language || undefined}
          language={language}
          spellCheck={false}
          rows={1}
          value={text}
          onChange={setDraft}
          onEnter={(value) => {
            save(value);
            area.current?.blur();
          }}
          onBlur={() => save()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setDraft(null);
              area.current?.blur();
            }
          }}
          title="Type in English letters for the dub's script · Enter saves · Shift + Enter a new line · Esc puts it back · Ctrl + G phonetic on or off"
          // Plain text until clicked: no box around it, a faint one on hover, the edit ring while typing.
          className="w-full resize-none overflow-hidden rounded-md bg-transparent border border-transparent px-1.5 py-1 text-[15px] leading-snug text-white whitespace-pre-wrap break-words cursor-text hover:bg-white/[0.04] focus:outline-none focus:bg-[#0b0c0e] focus:border-violet-500"
        />
      <InspectorCard
        icon={Clock}
        title="Timing"
        foldable={false}
        value={<span className="font-mono tabular-nums">{length.toFixed(2)} s</span>}
      >
        {edgeRow('start')}
        {edgeRow('end')}
      </InspectorCard>
      <InspectorCard
        icon={Activity}
        title="Speed"
        foldable={false}
        value={
          <span className={`font-mono tabular-nums ${fastNow ? 'text-amber-300' : ''}`}>
            {Math.round(cps)} c/s{fastNow ? ' · too fast' : ''}
          </span>
        }
      >
        <div className="flex items-center gap-2 text-[11px]" title={`${cps.toFixed(1)} characters a second; the line is the limit, ${maxCps}`}>
          <span className="relative flex-1 h-1.5 rounded-full bg-[#23252b]">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, (cps / meterTop) * 100)}%`, backgroundColor: fastNow ? '#f59e0b' : '#64748b' }} />
            <span aria-hidden="true" className="absolute -top-1 -bottom-1 w-px bg-slate-200" style={{ left: `${(maxCps / meterTop) * 100}%` }} />
          </span>
          <span className="shrink-0 font-mono tabular-nums text-slate-400">{maxCps} max</span>
        </div>
        {fastNow && (
          <button
            type="button"
            onClick={() => onStretch(stretchTo)}
            disabled={!canStretch}
            title={canStretch ? `End it at ${formatTimecode(stretchTo).slice(3)}: the words stay as they are` : 'No room: the next caption starts right after it. Merge next, or shorten the words.'}
            className="self-start h-6 px-2 rounded-[3px] bg-[#24262c] text-[11px] text-slate-100 hover:bg-[#2c2e35] disabled:opacity-40 flex items-center gap-1.5 cursor-default"
          >
            <ArrowRightToLine className="w-3 h-3" /> {canStretch ? `Stretch to ${(stretchTo - cue.start).toFixed(1)} s` : 'No room to stretch'}
          </button>
        )}
      </InspectorCard>
      <InspectorCard icon={WholeWord} title="Word highlight" foldable={false} on={highlight} onToggle={onHighlight} />
      {/* This caption: join, split, remove in one row (Inspector, 2026-12-19) */}
      <InspectorCard icon={Merge} title="This caption" foldable={false}>
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={onMerge}
            disabled={!hasNext}
            title="Join with the next caption (Ctrl + M in the list)"
            className="h-7 rounded-[3px] bg-[#24262c] text-slate-100 hover:bg-[#2c2e35] flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-default"
          >
            <Merge className="w-3.5 h-3.5" /> Join next
          </button>
          <button
            type="button"
            onClick={onSplit}
            title="Cut it in two at the playhead, or in the middle when the playhead is off it (S on the timeline)"
            className="h-7 rounded-[3px] bg-[#24262c] text-slate-100 hover:bg-[#2c2e35] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-default"
          >
            <Scissors className="w-3.5 h-3.5" /> Split
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Remove this caption (Ctrl + Del in the list)"
            className="h-7 rounded-[3px] bg-[#24262c] text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 flex items-center justify-center gap-1.5 whitespace-nowrap cursor-default"
          >
            <Trash2 className="w-3.5 h-3.5" /> Remove
          </button>
        </div>
      </InspectorCard>
    </div>
  );
};

/** The Mix tab: what the MP4's sound is made of, and how loud each part sits under the dub. */
const MixPanel: React.FC<{ clock:ReviewClock;mix: VideoMix; onChange: (mix: VideoMix) => void; tracks: { name: string; gainDb: number; color: string }[] }> = ({ clock,mix, onChange, tracks }) => {
  const [armed,arm]=useState(false)
  const points=mix.master?.automation??[]
  const bands=mix.master?.bands??[0,0,0]
  const writeGain=(v:number)=>{
    const t=Math.round((clock.getLiveTime?.()??clock.currentTime)*10)/10
    const next=points.filter(p=>Math.abs(p.t-t)>.05)
    if(next.length<48)set({master:{...flatMaster,...mix.master,automation:[...next,{t,v}].sort((a,b)=>a.t-b.t)}})
  }
  const set = (patch: Partial<VideoMix>) => onChange({ ...mix, ...patch });
  const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
  // A track's level as a bar: -30 dB and below empty, +6 dB full.
  const share = (v: number) => Math.min(100, Math.max(4, ((v + 30) / 36) * 100));
  const bed = (mix.tracks && tracks.length > 0) || mix.original;
  const layout = mix.master?.layout;
  const busRange = (key: 'voicePan' | 'bedPan' | 'rearDb' | 'heightDb' | 'highPass' | 'gateDb' | 'ceilingDb', label: string, min: number, max: number, fallback: number, unit: string) => {
    const value = mix.master?.[key] ?? fallback;
    return <label className="flex items-center gap-2 py-1">{label}
      <input className="min-w-0 flex-1" type="range" min={min} max={max} step={key === 'highPass' ? 20 : 1}
        value={value} onChange={e => set({master:{...flatMaster,...mix.master,[key]: Number(e.target.value)}})} />
      <span className="tabular-nums">{(max === 0 && min === -60 && value === -60) || (value === 0 && !key.endsWith('Pan')) ? 'Off' : value + unit}</span>
    </label>;
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 pr-0.5 [&>*]:shrink-0">
      <details className="p-2 rounded border border-edge text-xs" open>
       <summary className="cursor-pointer mb-2">Output routing · Export</summary>
       <select aria-label="Output layout" className="w-full rounded bg-slate-900 p-1 mb-1" value={layout ?? ''} onChange={e => {
         const mode = e.target.value;
         set({master:{...flatMaster,...mix.master, layout: mode === '5.1' || mode === '7.1.4' || mode === 'stereo' ? mode : undefined}});
       }}>
         <option value="">Original mix layout</option><option value="stereo">Stereo balance</option>
         <option value="5.1">5.1 surround</option><option value="7.1.4">7.1.4 PCM · ProRes MOV</option>
       </select>
       {layout === 'stereo' && <>{busRange('voicePan','Dub L/R',-100,100,0,'%')}{busRange('bedPan','Bed L/R',-100,100,0,'%')}</>}
       {(layout === '5.1' || layout === '7.1.4') && <>
         <p className="text-slate-400">Dub in centre. Stereo bed in front with copies sent to surrounds. LFE silent.</p>
         {busRange('rearDb','Surround send',-60,0,-12,' dB')}
         {layout === '7.1.4' && <>{busRange('heightDb','Height send',-60,0,-18,' dB')}<p>12 PCM channels at 48 kHz. No Atmos object metadata.</p></>}
       </>}
       {busRange('highPass','Voice high-pass',0,300,0,' Hz')}
       {busRange('gateDb','Voice gate',-80,0,0,' dB')}
       {busRange('ceilingDb','Limiter before loudness',-18,0,0,' dB')}
      </details>
      <details className="p-2 rounded border border-edge text-xs" open>
       <summary className="cursor-pointer mb-2">Export mix · Voice → Master</summary>
       {(Object.keys(flatMaster) as (keyof typeof flatMaster)[]).map((k,i)=>{
        const v=mix.master?.[k]??0
        return <label className="flex gap-1 items-center py-1" key={k}>
        {['Dub bus','120 Hz','1 kHz','8 kHz','Comp 3∶1','Start gain','End gain','Bed bus · export'][i]}
        <input type="range" className="min-w-0 flex-1" min={i===4?-48:i===0||i>4?-60:-12} max={i===4?0:12} step={.5} value={v} onChange={e=>set({master:{...flatMaster,...mix.master,[k]:Number(e.target.value)}})}/>
        {i===4&&!v?'Off':db(v)}</label>
       })}
       <details><summary>Multiband compression · export</summary>
       {['Below 200 Hz','200–4000 Hz','Above 4 kHz'].map((label,i)=><label key={label} className="flex gap-1">{label}
       <input className="min-w-0 flex-1" type="range" min="-48" max="0" value={bands[i]??0} onChange={e=>{const b=[...bands];b[i]=+e.target.value;set({master:{...flatMaster,...mix.master,bands:b}})}}/>{bands[i]?bands[i]+' dB':'Off'}</label>)}</details>
       <div className="flex gap-2"><button onClick={()=>arm(!armed)} className={armed?'text-orange-400':''}>{armed?'Stop writing':'Write gain'}</button>{points.length}/48
       <button onClick={()=>set({master:{...flatMaster,...mix.master,automation:[]}})}>Clear</button></div>
       {armed&&<label>Export automation · move during playback<input className="w-full" type="range" defaultValue="0" min="-60" max="12" step=".5" onChange={e=>writeGain(+e.target.value)}/></label>}
       <div>Monitor previews Dub gain, EQ and compression. Start and end gain apply on export.</div>
       <button className="text-orange-300" onClick={()=>set({master:undefined})}>Reset export mix</button>
      </details>
      <div className="rounded-xl border border-edge p-3 flex items-center gap-3 bg-[linear-gradient(135deg,rgba(139,92,246,.14),#0f1013_60%)]">
        <span className="w-9 h-9 rounded-xl bg-violet-500/20 text-violet-200 flex items-center justify-center shrink-0">
          <AudioLines className="w-4 h-4" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-semibold text-slate-50">Dubbed voice</div>
          <div className="text-[11px] text-slate-400">Always in, never changed · each speaker's level is on their lane below</div>
        </div>
        <Lock className="w-4 h-4 text-slate-500 shrink-0" aria-label="Never changed" />
      </div>

      <InspectorCard
        icon={Music}
        title="Music and sounds"
        value={tracks.length === 0 ? 'no tracks yet' : `${tracks.length} track${tracks.length === 1 ? '' : 's'}`}
        on={mix.tracks && tracks.length > 0}
        onToggle={(tracksOn) => set({ tracks: tracksOn })}
        toggleDisabled={tracks.length === 0}
      >
        {tracks.map((track) => (
          <div key={track.name} className="flex items-center gap-2.5 text-[12px]">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: track.color }} />
            <span className="w-[130px] truncate text-slate-200" title={track.name}>
              {track.name}
            </span>
            <span className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <span className="block h-full rounded-full" style={{ width: `${share(track.gainDb)}%`, backgroundColor: track.color }} />
            </span>
            <span className="w-16 text-right font-mono text-[11px] text-slate-400 tabular-nums">{db(track.gainDb)}</span>
          </div>
        ))}
        <p className="text-[11px] text-slate-500">Change a track's level on its lane in the timeline.</p>
      </InspectorCard>
      {tracks.length === 0 && <p className="-mt-1.5 px-1 text-[11px] text-slate-500">Drop music or a sound file on the timeline to add a track.</p>}

      <InspectorCard
        icon={Film}
        title="The video's own sound"
        value={mix.original ? db(mix.originalDb) : 'off'}
        on={mix.original}
        onToggle={(original) => set({ original })}
        onReset={() => set({ originalDb: DEFAULT_VIDEO_MIX.originalDb })}
        resetDisabled={mix.originalDb === DEFAULT_VIDEO_MIX.originalDb}
        resetTip={`Level ${db(DEFAULT_VIDEO_MIX.originalDb)} again`}
      >
        <p className="text-[11px] text-slate-500 -mt-0.5">Its ambience under the dub, so the room and the place are still heard.</p>
        <InspectorRange label="Level" value={mix.originalDb} min={-40} max={0} step={0.5} shown={db(mix.originalDb)} onChange={(originalDb) => set({ originalDb })} def={DEFAULT_VIDEO_MIX.originalDb} />
      </InspectorCard>

      <InspectorCard
        icon={ArrowDownToLine}
        title="Lower them while the dub speaks"
        value={mix.duck && bed ? `dip ${Math.abs(mix.duckDb).toFixed(0)} dB` : 'off'}
        on={mix.duck && Boolean(bed)}
        onToggle={(duck) => set({ duck })}
        toggleDisabled={!bed}
        onReset={() => set({ duckDb: DEFAULT_VIDEO_MIX.duckDb })}
        resetDisabled={mix.duckDb === DEFAULT_VIDEO_MIX.duckDb}
        resetTip={`Dip by ${Math.abs(DEFAULT_VIDEO_MIX.duckDb)} dB again`}
      >
        <div className="relative h-10 rounded-md bg-[#16171b] border border-edge overflow-hidden" aria-hidden="true">
          <svg viewBox="0 0 300 40" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
            <path d="M0 10 H60 L72 26 H130 L142 10 H180 L192 26 H250 L262 10 H300" fill="none" stroke="#fbbf24" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="absolute left-[25%] top-0.5 text-[9.5px] text-violet-300">dub</span>
          <span className="absolute left-[71%] top-0.5 text-[9.5px] text-violet-300">dub</span>
        </div>
        <InspectorRange label="Dip by about" value={mix.duckDb} min={-24} max={-3} step={0.5} shown={db(mix.duckDb)} onChange={(duckDb) => set({ duckDb })} def={DEFAULT_VIDEO_MIX.duckDb} />
      </InspectorCard>
      {!bed && <p className="-mt-1.5 px-1 text-[11px] text-slate-500">Turn on music or the video's own sound to dip them.</p>}

      <p className="text-[11px] text-slate-500 leading-snug px-1">
        The player here plays the dub as Edit timing does; the music, the video's own sound and the dip are mixed into the MP4.
      </p>
    </div>
  );
};
